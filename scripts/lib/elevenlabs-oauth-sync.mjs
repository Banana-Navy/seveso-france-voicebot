import crypto from "node:crypto";
import { spawn } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import {
  PROJECT_ROOT,
  buildAgentPayload,
  knowledgeUpdatePayload,
  loadProject,
  verifyAgentSnapshot,
} from "./elevenlabs-agent.mjs";

export const ELEVENLABS_CLI_PACKAGE = "@elevenlabs/cli@1.14.2";
export const REQUIRED_SYNC_CONFIRMATION = "SEVESO-FRANCE";
export const DEFAULT_VERSION_DESCRIPTION =
  "SEVESO France — qualité vocale, bruit de fond et robustesse des réponses";

const MAX_CLI_OUTPUT_BYTES = 16 * 1024 * 1024;
const SECRET_ENV_KEYS = new Set([
  "ELEVENLABS_API_KEY",
  "ELEVENLABS_WIF_CONFIG",
  "XI_API_KEY",
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function sha256Text(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function canonicalJsonDigest(value) {
  return sha256Text(canonicalJson(value));
}

export function redactSyncError(value) {
  return String(value)
    .replace(
      /(xi-api-key|authorization|api[_-]?key|secret|access[_-]?token|refresh[_-]?token|token)["'\s:=]+[^,"'\s}]+/giu,
      "$1=[redacted]",
    )
    .replace(/\bxi-[A-Za-z0-9_-]{12,}\b/gu, "xi-[redacted]")
    .slice(0, 1200);
}

export function oauthOnlyEnvironment(environment = process.env) {
  return Object.fromEntries(
    Object.entries(environment).filter(([key]) => !SECRET_ENV_KEYS.has(key)),
  );
}

function validateCliArguments(args) {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
    throw new Error("cli_arguments_invalid");
  }
  if (args.some((arg) => arg.includes("\0"))) throw new Error("cli_argument_contains_nul");
}

export function createElevenLabsCliRunner({
  command = "npx",
  prefixArgs = ["--yes", ELEVENLABS_CLI_PACKAGE],
  environment = process.env,
  timeoutMs = 300_000,
} = {}) {
  if (typeof command !== "string" || !command) throw new Error("cli_command_invalid");
  validateCliArguments(prefixArgs);
  const childEnvironment = oauthOnlyEnvironment(environment);

  return async function runCli(args, { cwd = PROJECT_ROOT, input } = {}) {
    validateCliArguments(args);
    if (input !== undefined && typeof input !== "string") throw new Error("cli_input_invalid");

    return new Promise((resolve, reject) => {
      const child = spawn(command, [...prefixArgs, ...args], {
        cwd,
        env: childEnvironment,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });
      const stdout = [];
      const stderr = [];
      let outputBytes = 0;
      let settled = false;

      const finish = (callback) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        callback();
      };
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        finish(() => reject(new Error("elevenlabs_cli_timeout")));
      }, timeoutMs);

      const collect = (target) => (chunk) => {
        outputBytes += chunk.length;
        if (outputBytes > MAX_CLI_OUTPUT_BYTES) {
          child.kill("SIGTERM");
          finish(() => reject(new Error("elevenlabs_cli_output_too_large")));
          return;
        }
        target.push(chunk);
      };

      child.stdout.on("data", collect(stdout));
      child.stderr.on("data", collect(stderr));
      child.on("error", (error) => {
        finish(() => reject(new Error(`elevenlabs_cli_spawn_failed: ${redactSyncError(error.message)}`)));
      });
      child.on("close", (code, signal) => {
        finish(() => {
          const stdoutText = Buffer.concat(stdout).toString("utf8");
          const stderrText = Buffer.concat(stderr).toString("utf8");
          if (code !== 0) {
            reject(
              new Error(
                `elevenlabs_cli_failed_${code ?? signal ?? "unknown"}: ${redactSyncError(stderrText || stdoutText)}`,
              ),
            );
            return;
          }
          resolve({ stdout: stdoutText, stderr: stderrText, code: 0 });
        });
      });

      child.stdin.on("error", (error) => {
        if (error.code !== "EPIPE") {
          finish(() => reject(new Error(`elevenlabs_cli_stdin_failed: ${redactSyncError(error.message)}`)));
        }
      });
      child.stdin.end(input);
    });
  };
}

function parseJson(text, label) {
  let value;
  try {
    value = JSON.parse(String(text).trim());
  } catch {
    throw new Error(`${label}_invalid_json`);
  }
  if (value?.error) throw new Error(`${label}_error: ${redactSyncError(value.error.message ?? value.error)}`);
  return value;
}

function optionValue(argv, option) {
  const inline = argv.find((value) => value.startsWith(`${option}=`));
  if (inline) return inline.slice(option.length + 1);
  const index = argv.indexOf(option);
  return index >= 0 ? argv[index + 1] : undefined;
}

export function parseOAuthSyncArguments(argv) {
  const allowed = new Set(["--prepare", "--apply"]);
  const valueOptions = new Set(["--confirm-sync", "--version-description"]);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (allowed.has(arg)) continue;
    if ([...valueOptions].some((option) => arg.startsWith(`${option}=`))) continue;
    if (valueOptions.has(arg)) {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg.slice(2)}_missing`);
      continue;
    }
    throw new Error(`unknown_option_${arg}`);
  }

  const apply = argv.includes("--apply");
  const prepare = argv.includes("--prepare") || apply;
  const confirmation = optionValue(argv, "--confirm-sync");
  if (apply && confirmation !== REQUIRED_SYNC_CONFIRMATION) {
    throw new Error("remote_sync_requires_--confirm-sync=SEVESO-FRANCE");
  }
  if (!apply && confirmation !== undefined) throw new Error("confirm_sync_requires_apply");

  const versionDescription = optionValue(argv, "--version-description") ?? DEFAULT_VERSION_DESCRIPTION;
  if (!versionDescription.trim() || versionDescription.length > 240 || /[\u0000-\u001f]/u.test(versionDescription)) {
    throw new Error("version_description_invalid");
  }
  return {
    mode: apply ? "apply" : prepare ? "prepare" : "plan",
    versionDescription,
  };
}

function valueKind(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

export function deterministicJsonDiff(before, after, currentPath = "$") {
  if (canonicalJson(before) === canonicalJson(after)) return [];
  if (isObject(before) && isObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((key) => {
      const nextPath = `${currentPath}.${key}`;
      if (!Object.hasOwn(before, key)) return [{ path: nextPath, change: "added" }];
      if (!Object.hasOwn(after, key)) return [{ path: nextPath, change: "removed" }];
      return deterministicJsonDiff(before[key], after[key], nextPath);
    });
  }
  return [{
    path: currentPath,
    change: "changed",
    before_type: valueKind(before),
    after_type: valueKind(after),
  }];
}

export function buildDiffSummary(before, after) {
  const changes = deterministicJsonDiff(before, after);
  const byKind = { added: 0, changed: 0, removed: 0 };
  for (const change of changes) byKind[change.change] += 1;
  return {
    before_sha256: canonicalJsonDigest(before),
    after_sha256: canonicalJsonDigest(after),
    change_count: changes.length,
    changes_by_kind: byKind,
    changes,
  };
}

function jsonPathForKey(currentPath, key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(key)
    ? `${currentPath}.${key}`
    : `${currentPath}[${JSON.stringify(key)}]`;
}

function findExpectedSubsetMismatch(actual, expected, currentPath = "$") {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return { path: currentPath, reason: "type" };
    // Arrays are pushed values, not server metadata containers. Keeping their
    // length exact prevents unnoticed additions to fields such as tool_ids.
    if (actual.length !== expected.length) {
      return { path: currentPath, reason: "array_length" };
    }
    for (let index = 0; index < expected.length; index += 1) {
      const mismatch = findExpectedSubsetMismatch(
        actual[index],
        expected[index],
        `${currentPath}[${index}]`,
      );
      if (mismatch) return mismatch;
    }
    return null;
  }

  if (isObject(expected)) {
    if (!isObject(actual)) return { path: currentPath, reason: "type" };
    for (const key of Object.keys(expected).sort()) {
      const nextPath = jsonPathForKey(currentPath, key);
      if (!Object.hasOwn(actual, key)) return { path: nextPath, reason: "missing" };
      const mismatch = findExpectedSubsetMismatch(actual[key], expected[key], nextPath);
      if (mismatch) return mismatch;
    }
    // Remote-only keys are intentionally preserved and ignored. ElevenLabs
    // may enrich a returned object with IDs, timestamps or other metadata that
    // were not part of the pushed configuration.
    return null;
  }

  if (!Object.is(actual, expected)) return { path: currentPath, reason: "changed" };
  return null;
}

export function verifyExpectedAgentSnapshot(remote, expected) {
  if (!isObject(remote) || !isObject(expected)) {
    throw new Error("remote_agent_snapshot_mismatch:type:$");
  }
  const mismatch = findExpectedSubsetMismatch(remote, expected);
  if (mismatch) {
    throw new Error(`remote_agent_snapshot_mismatch:${mismatch.reason}:${mismatch.path}`);
  }
  return true;
}

function resolveInside(root, relativePath, label) {
  if (typeof relativePath !== "string" || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error(`${label}_invalid`);
  }
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relativePath);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`${label}_outside_sync_directory`);
  }
  return resolved;
}

function backupRootFor(project, override) {
  const root = path.resolve(override ?? path.join(PROJECT_ROOT, project.config.backup_output_directory));
  if (override === undefined && root !== PROJECT_ROOT && !root.startsWith(`${PROJECT_ROOT}${path.sep}`)) {
    throw new Error("backup_output_directory_outside_project");
  }
  return root;
}

async function secureDirectory(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
}

async function secureWrite(filePath, content, { exclusive = true } = {}) {
  await secureDirectory(path.dirname(filePath));
  await writeFile(filePath, content, {
    encoding: "utf8",
    flag: exclusive ? "wx" : "w",
    mode: 0o600,
  });
  await chmod(filePath, 0o600);
}

async function secureWriteJson(filePath, value, options) {
  await secureWrite(filePath, `${JSON.stringify(value, null, 2)}\n`, options);
}

async function secureTree(directory) {
  await chmod(directory, 0o700);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    const stats = await lstat(entryPath);
    if (stats.isSymbolicLink()) throw new Error("sync_directory_symlink_forbidden");
    if (stats.isDirectory()) await secureTree(entryPath);
    else if (stats.isFile()) await chmod(entryPath, 0o600);
    else throw new Error("sync_directory_non_regular_entry");
  }
}

async function atomicSecureReplace(filePath, value) {
  const temporary = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  await secureWriteJson(temporary, value);
  await rename(temporary, filePath);
  await chmod(filePath, 0o600);
}

function baseUrlArgs(project, args) {
  return ["--base-url", project.config.api_base_url, ...args];
}

async function ensureOAuth(cli) {
  let status = parseJson((await cli(["auth", "status", "--json"])).stdout, "oauth_status");
  let oauth = status.schemes?.find((scheme) => scheme.scheme === "OAuth");
  if (!oauth?.logged_in) {
    await cli(["auth", "login", "--scheme", "OAuth"]);
    status = parseJson((await cli(["auth", "status", "--json"])).stdout, "oauth_status_after_login");
    oauth = status.schemes?.find((scheme) => scheme.scheme === "OAuth");
  }
  if (!oauth?.logged_in) throw new Error("elevenlabs_oauth_login_required");
  return true;
}

function findAgentRegistryEntry(registry, agentId) {
  const entry = registry?.agents?.find((agent) => agent.id === agentId);
  if (!entry || typeof entry.config !== "string") throw new Error("pulled_agent_registry_entry_missing");
  return entry;
}

export function decodeKnowledgeContent(raw) {
  const value = String(raw);
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === "string") return parsed;
    if (typeof parsed?.content === "string") return parsed.content;
  } catch {
    // The raw endpoint normally returns plain text, which is already exact.
  }
  return value;
}

export function buildOfflineOAuthPlan(project, expectedAgent) {
  return {
    status: "offline_plan",
    cli_package: ELEVENLABS_CLI_PACKAGE,
    project: project.config.project,
    agent_id: project.config.agent_id,
    knowledge_document_id: project.config.knowledge_document_id,
    expected_agent_sha256: canonicalJsonDigest(expectedAgent),
    expected_knowledge_sha256: sha256Text(project.knowledge),
    expected_knowledge_characters: project.knowledge.length,
    prepare: {
      oauth_may_open_browser: true,
      remote_reads: true,
      remote_writes: false,
      local_backups: true,
      cli_dry_runs: true,
    },
    apply: {
      confirmation: `--confirm-sync=${REQUIRED_SYNC_CONFIRMATION}`,
      update_order: ["knowledge_base", "agent"],
      verify_order: ["agent_snapshot", "knowledge_exact_content", "knowledge_sha256"],
    },
    remote_read: false,
    remote_write: false,
    local_write: false,
  };
}

async function createRunDirectory(project, backupRoot, now) {
  const root = backupRootFor(project, backupRoot);
  await secureDirectory(root);
  const stamp = now().toISOString().replace(/[:.]/gu, "-");
  const runDirectory = await mkdtemp(path.join(root, `${stamp}-oauth-sync-`));
  await chmod(runDirectory, 0o700);
  return runDirectory;
}

async function prepareOAuthSync({ project, expectedAgent, cli, backupRoot, now }) {
  await ensureOAuth(cli);
  const runDirectory = await createRunDirectory(project, backupRoot, now);
  const agentId = project.config.agent_id;
  const knowledgeId = project.config.knowledge_document_id;

  await cli(baseUrlArgs(project, [
    "agents",
    "pull",
    "--agent",
    agentId,
    "--all",
    "--output-dir",
    "agent_configs",
    "--config-format",
    "json",
    "--yes",
  ]), { cwd: runDirectory });
  await secureTree(runDirectory);

  const registryPath = path.join(runDirectory, "agents.json");
  const registry = JSON.parse(await readFile(registryPath, "utf8"));
  const registryEntry = findAgentRegistryEntry(registry, agentId);
  if (registryEntry.branches && Object.keys(registryEntry.branches).length > 0) {
    throw new Error("prepared_registry_must_not_include_agent_branches");
  }
  const pulledConfigPath = resolveInside(runDirectory, registryEntry.config, "pulled_agent_config");
  const pulledConfig = JSON.parse(await readFile(pulledConfigPath, "utf8"));

  const [fullAgentResult, knowledgeMetadataResult, knowledgeContentResult] = await Promise.all([
    cli(baseUrlArgs(project, ["agents", "get", "--agent-id", agentId, "--format", "json"])),
    cli(baseUrlArgs(project, [
      "agents",
      "knowledge-base",
      "documents",
      "get",
      "--documentation-id",
      knowledgeId,
      "--format",
      "json",
    ])),
    cli(baseUrlArgs(project, [
      "agents",
      "knowledge-base",
      "documents",
      "get_content",
      "--documentation-id",
      knowledgeId,
      "--format",
      "raw",
    ])),
  ]);
  const fullAgent = parseJson(fullAgentResult.stdout, "remote_agent_before");
  const knowledgeMetadata = parseJson(knowledgeMetadataResult.stdout, "remote_knowledge_metadata_before");
  const knowledgeContent = decodeKnowledgeContent(knowledgeContentResult.stdout);

  await Promise.all([
    secureWriteJson(path.join(runDirectory, "remote-agent-full-before.json"), fullAgent),
    secureWriteJson(path.join(runDirectory, "remote-agent-config-before.json"), pulledConfig),
    secureWriteJson(path.join(runDirectory, "knowledge-metadata-before.json"), knowledgeMetadata),
    secureWrite(path.join(runDirectory, "knowledge-content-before.txt"), knowledgeContent),
    secureWriteJson(path.join(runDirectory, "expected-agent.json"), expectedAgent),
  ]);

  const diffSummary = buildDiffSummary(pulledConfig, expectedAgent);
  await secureWriteJson(path.join(runDirectory, "agent-diff-summary.json"), diffSummary);
  await atomicSecureReplace(pulledConfigPath, expectedAgent);

  const knowledgePayload = knowledgeUpdatePayload(project);
  const kbDryRun = await cli(baseUrlArgs(project, [
    "agents",
    "knowledge-base",
    "documents",
    "update",
    "--documentation-id",
    knowledgeId,
    "--json",
    "-",
    "--dry-run",
    "--format",
    "json",
  ]), { input: JSON.stringify(knowledgePayload) });
  const kbDryRunValue = parseJson(kbDryRun.stdout, "knowledge_dry_run");
  if (kbDryRunValue.method !== "PATCH" || !String(kbDryRunValue.url).endsWith(`/${knowledgeId}`)) {
    throw new Error("knowledge_dry_run_target_mismatch");
  }
  if (canonicalJson(kbDryRunValue.body) !== canonicalJson(knowledgePayload)) {
    throw new Error("knowledge_dry_run_body_mismatch");
  }

  const agentDryRun = await cli(baseUrlArgs(project, [
    "agents",
    "push",
    "--agent",
    agentId,
    "--dry-run",
  ]), { cwd: runDirectory });
  if (!agentDryRun.stdout.includes("DRY RUN")) throw new Error("agent_dry_run_confirmation_missing");

  const dryRunSummary = {
    knowledge: {
      method: kbDryRunValue.method,
      url: kbDryRunValue.url,
      body_sha256: canonicalJsonDigest(kbDryRunValue.body),
    },
    agent: {
      output_sha256: sha256Text(agentDryRun.stdout),
      output: redactSyncError(agentDryRun.stdout.trim()),
    },
  };
  await secureWriteJson(path.join(runDirectory, "dry-run-summary.json"), dryRunSummary);
  await secureTree(runDirectory);

  const visibleChanges = diffSummary.changes.slice(0, 80);
  return {
    runDirectory,
    pulledConfigPath,
    expectedAgent,
    knowledgePayload,
    diffSummary,
    publicResult: {
      status: "prepared_read_only",
      cli_package: ELEVENLABS_CLI_PACKAGE,
      agent_id: agentId,
      knowledge_document_id: knowledgeId,
      backup_directory: runDirectory,
      expected_agent_sha256: canonicalJsonDigest(expectedAgent),
      expected_knowledge_sha256: sha256Text(project.knowledge),
      agent_change_count: diffSummary.change_count,
      agent_changes_by_kind: diffSummary.changes_by_kind,
      agent_changed_paths: visibleChanges,
      agent_changed_paths_truncated: diffSummary.changes.length > visibleChanges.length,
      dry_runs: dryRunSummary,
      remote_write: false,
    },
  };
}

async function applyPreparedSync({ project, prepared, cli, versionDescription, now }) {
  const agentId = project.config.agent_id;
  const knowledgeId = project.config.knowledge_document_id;

  const knowledgeUpdateResult = await cli(baseUrlArgs(project, [
    "agents",
    "knowledge-base",
    "documents",
    "update",
    "--documentation-id",
    knowledgeId,
    "--json",
    "-",
    "--format",
    "json",
  ]), { input: JSON.stringify(prepared.knowledgePayload) });
  parseJson(knowledgeUpdateResult.stdout, "knowledge_update");

  await cli(baseUrlArgs(project, [
    "agents",
    "push",
    "--agent",
    agentId,
    "--version-description",
    versionDescription,
  ]), { cwd: prepared.runDirectory });

  const [agentAfterResult, knowledgeMetadataAfterResult, knowledgeContentAfterResult] = await Promise.all([
    cli(baseUrlArgs(project, ["agents", "get", "--agent-id", agentId, "--format", "json"])),
    cli(baseUrlArgs(project, [
      "agents",
      "knowledge-base",
      "documents",
      "get",
      "--documentation-id",
      knowledgeId,
      "--format",
      "json",
    ])),
    cli(baseUrlArgs(project, [
      "agents",
      "knowledge-base",
      "documents",
      "get_content",
      "--documentation-id",
      knowledgeId,
      "--format",
      "raw",
    ])),
  ]);
  const agentAfter = parseJson(agentAfterResult.stdout, "remote_agent_after");
  const knowledgeMetadataAfter = parseJson(
    knowledgeMetadataAfterResult.stdout,
    "remote_knowledge_metadata_after",
  );
  const knowledgeContentAfter = decodeKnowledgeContent(knowledgeContentAfterResult.stdout);

  await Promise.all([
    secureWriteJson(path.join(prepared.runDirectory, "remote-agent-full-after.json"), agentAfter),
    secureWriteJson(
      path.join(prepared.runDirectory, "knowledge-metadata-after.json"),
      knowledgeMetadataAfter,
    ),
    secureWrite(path.join(prepared.runDirectory, "knowledge-content-after.txt"), knowledgeContentAfter),
  ]);

  verifyAgentSnapshot(agentAfter, prepared.expectedAgent);
  verifyExpectedAgentSnapshot(agentAfter, prepared.expectedAgent);
  const expectedKnowledgeDigest = sha256Text(project.knowledge);
  const actualKnowledgeDigest = sha256Text(knowledgeContentAfter);
  if (knowledgeContentAfter !== project.knowledge) throw new Error("remote_knowledge_content_mismatch");
  if (actualKnowledgeDigest !== expectedKnowledgeDigest) throw new Error("remote_knowledge_digest_mismatch");

  const verification = {
    status: "applied_and_verified",
    verified_at: now().toISOString(),
    agent_id: agentId,
    knowledge_document_id: knowledgeId,
    agent_sha256: canonicalJsonDigest(prepared.expectedAgent),
    knowledge_sha256: actualKnowledgeDigest,
    agent_snapshot_verified: true,
    knowledge_exact_content_verified: true,
    version_description: versionDescription,
  };
  await secureWriteJson(path.join(prepared.runDirectory, "verification.json"), verification);
  await secureTree(prepared.runDirectory);
  return {
    ...verification,
    backup_directory: prepared.runDirectory,
    remote_write: true,
  };
}

export async function runOAuthSync({
  argv = [],
  cli = createElevenLabsCliRunner(),
  project,
  backupRoot,
  now = () => new Date(),
} = {}) {
  const options = parseOAuthSyncArguments(argv);
  const loadedProject = project ?? await loadProject();
  const { agent_id: agentId, knowledge_document_id: knowledgeId } = loadedProject.config;
  if (!agentId || !knowledgeId) throw new Error("remote_ids_missing_run_agent_create_first");
  const expectedAgent = buildAgentPayload(loadedProject, { knowledgeDocumentId: knowledgeId });

  if (options.mode === "plan") return buildOfflineOAuthPlan(loadedProject, expectedAgent);
  const prepared = await prepareOAuthSync({
    project: loadedProject,
    expectedAgent,
    cli,
    backupRoot,
    now,
  });
  if (options.mode === "prepare") return prepared.publicResult;
  return applyPreparedSync({
    project: loadedProject,
    prepared,
    cli,
    versionDescription: options.versionDescription,
    now,
  });
}
