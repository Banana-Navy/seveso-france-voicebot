import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  ELEVENLABS_CLI_PACKAGE,
  buildDiffSummary,
  canonicalJsonDigest,
  oauthOnlyEnvironment,
  parseOAuthSyncArguments,
  redactSyncError,
  runOAuthSync,
  verifyExpectedAgentSnapshot,
} from "../scripts/lib/elevenlabs-oauth-sync.mjs";
import {
  buildAgentPayload,
  loadProject,
} from "../scripts/lib/elevenlabs-agent.mjs";

const project = await loadProject();
const expectedAgent = buildAgentPayload(project, {
  knowledgeDocumentId: project.config.knowledge_document_id,
});

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "seveso-oauth-sync-test-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

function normalizedArgs(args) {
  if (args[0] !== "--base-url") return args;
  assert.equal(args[1], project.config.api_base_url);
  return args.slice(2);
}

function hasSequence(args, sequence) {
  return sequence.every((value, index) => args[index] === value);
}

function createFakeCli({
  initiallyLoggedIn = true,
  ignoreKnowledgeUpdate = false,
  mutateAgentAfterPush,
} = {}) {
  const remoteAgent = structuredClone(expectedAgent);
  remoteAgent.name = "Configuration distante précédente";
  const state = {
    agent: remoteAgent,
    calls: [],
    knowledge: "Ancienne base de connaissances.",
    loggedIn: initiallyLoggedIn,
  };

  const cli = async (rawArgs, { cwd, input } = {}) => {
    const args = normalizedArgs(rawArgs);
    state.calls.push({ args: [...args], cwd, input });

    if (hasSequence(args, ["auth", "status", "--json"])) {
      return {
        stdout: JSON.stringify({
          schemes: [{ scheme: "OAuth", logged_in: state.loggedIn }],
        }),
        stderr: "",
        code: 0,
      };
    }
    if (hasSequence(args, ["auth", "login", "--scheme", "OAuth"])) {
      state.loggedIn = true;
      return { stdout: "Connexion OAuth simulée.\n", stderr: "", code: 0 };
    }

    if (hasSequence(args, ["agents", "pull"])) {
      const configRelativePath = "agent_configs/seveso-france.json";
      await mkdir(path.join(cwd, "agent_configs"), { mode: 0o755, recursive: true });
      await writeFile(
        path.join(cwd, configRelativePath),
        `${JSON.stringify(state.agent, null, 2)}\n`,
      );
      await writeFile(
        path.join(cwd, "agents.json"),
        `${JSON.stringify({
          agents: [{ id: project.config.agent_id, config: configRelativePath }],
        }, null, 2)}\n`,
      );
      return { stdout: "Agent téléchargé.\n", stderr: "", code: 0 };
    }

    if (hasSequence(args, ["agents", "get"])) {
      return { stdout: JSON.stringify(state.agent), stderr: "", code: 0 };
    }

    if (hasSequence(args, ["agents", "knowledge-base", "documents", "get_content"])) {
      return { stdout: state.knowledge, stderr: "", code: 0 };
    }

    if (hasSequence(args, ["agents", "knowledge-base", "documents", "get"])) {
      return {
        stdout: JSON.stringify({
          id: project.config.knowledge_document_id,
          name: project.config.knowledge_document_name,
          type: "text",
        }),
        stderr: "",
        code: 0,
      };
    }

    if (hasSequence(args, ["agents", "knowledge-base", "documents", "update"])) {
      const body = JSON.parse(input);
      if (args.includes("--dry-run")) {
        return {
          stdout: JSON.stringify({
            method: "PATCH",
            url: `${project.config.api_base_url}/v1/convai/knowledge-base/${project.config.knowledge_document_id}`,
            body,
          }),
          stderr: "",
          code: 0,
        };
      }
      if (!ignoreKnowledgeUpdate) state.knowledge = body.content;
      return {
        stdout: JSON.stringify({
          id: project.config.knowledge_document_id,
          name: body.name,
        }),
        stderr: "",
        code: 0,
      };
    }

    if (hasSequence(args, ["agents", "push"])) {
      if (args.includes("--dry-run")) {
        return { stdout: "[DRY RUN] Agent update planned.\n", stderr: "", code: 0 };
      }
      const registry = JSON.parse(await readFile(path.join(cwd, "agents.json"), "utf8"));
      const entry = registry.agents.find(({ id }) => id === project.config.agent_id);
      state.agent = JSON.parse(await readFile(path.join(cwd, entry.config), "utf8"));
      mutateAgentAfterPush?.(state.agent);
      return { stdout: "Agent mis à jour.\n", stderr: "", code: 0 };
    }

    throw new Error(`unexpected_fake_cli_call: ${args.join(" ")}`);
  };

  return { cli, state };
}

test("the pinned OAuth command defaults to an entirely offline plan", async (t) => {
  const directory = await temporaryDirectory(t);
  const backupRoot = path.join(directory, "backups-that-must-not-exist");
  let cliCalls = 0;
  const result = await runOAuthSync({
    argv: [],
    backupRoot,
    project,
    cli: async () => {
      cliCalls += 1;
      throw new Error("offline_mode_called_cli");
    },
  });

  assert.equal(ELEVENLABS_CLI_PACKAGE, "@elevenlabs/cli@1.14.2");
  assert.equal(result.status, "offline_plan");
  assert.equal(result.remote_read, false);
  assert.equal(result.remote_write, false);
  assert.equal(result.local_write, false);
  assert.equal(cliCalls, 0);
  await assert.rejects(() => stat(backupRoot), { code: "ENOENT" });
});

test("argument parsing requires an explicit confirmation for every apply", () => {
  assert.equal(parseOAuthSyncArguments([]).mode, "plan");
  assert.equal(parseOAuthSyncArguments(["--prepare"]).mode, "prepare");
  assert.throws(
    () => parseOAuthSyncArguments(["--apply"]),
    /remote_sync_requires_--confirm-sync=SEVESO-FRANCE/u,
  );
  assert.deepEqual(
    parseOAuthSyncArguments([
      "--apply",
      "--confirm-sync=SEVESO-FRANCE",
      "--version-description",
      "Validation simulée",
    ]),
    { mode: "apply", versionDescription: "Validation simulée" },
  );
});

test("diffs and digests are deterministic and never expose changed values", () => {
  const first = { z: 1, nested: { beta: "secret-before", alpha: true } };
  const second = { nested: { alpha: false, beta: "secret-after", gamma: 2 }, z: 1 };
  const summary = buildDiffSummary(first, second);

  assert.equal(canonicalJsonDigest(first), canonicalJsonDigest({ nested: first.nested, z: 1 }));
  assert.deepEqual(summary.changes, [
    { path: "$.nested.alpha", change: "changed", before_type: "boolean", after_type: "boolean" },
    { path: "$.nested.beta", change: "changed", before_type: "string", after_type: "string" },
    { path: "$.nested.gamma", change: "added" },
  ]);
  assert.doesNotMatch(JSON.stringify(summary), /secret-before|secret-after/u);
});

test("the OAuth environment and error renderer remove API credentials", () => {
  const environment = oauthOnlyEnvironment({
    ELEVENLABS_API_KEY: "top-secret",
    ELEVENLABS_WIF_CONFIG: "wif-secret",
    XI_API_KEY: "xi-secret",
    PATH: "/usr/bin",
  });
  assert.deepEqual(environment, { PATH: "/usr/bin" });
  assert.doesNotMatch(
    redactSyncError("authorization: BearerSecret access_token=abcdef api_key: xyz123"),
    /BearerSecret|abcdef|xyz123/u,
  );
});

test("prepare authenticates, backs up full state and performs only dry runs", async (t) => {
  const directory = await temporaryDirectory(t);
  const { cli, state } = createFakeCli({ initiallyLoggedIn: false });
  const result = await runOAuthSync({
    argv: ["--prepare"],
    backupRoot: path.join(directory, "backups"),
    project,
    cli,
    now: () => new Date("2026-12-01T10:00:00.000Z"),
  });

  assert.equal(result.status, "prepared_read_only");
  assert.equal(result.remote_write, false);
  assert.equal(state.knowledge, "Ancienne base de connaissances.");
  assert.equal(state.agent.name, "Configuration distante précédente");
  assert.ok(state.calls.some(({ args }) => hasSequence(args, ["auth", "login"])));
  assert.ok(state.calls.some(({ args }) => hasSequence(args, ["agents", "pull"])));
  assert.ok(state.calls.some(({ args }) => hasSequence(args, ["agents", "push"]) && args.includes("--dry-run")));
  assert.equal(
    state.calls.some(({ args }) => hasSequence(args, ["agents", "push"]) && !args.includes("--dry-run")),
    false,
  );
  assert.equal(result.agent_change_count, 1);
  assert.deepEqual(result.agent_changed_paths, [{
    path: "$.name",
    change: "changed",
    before_type: "string",
    after_type: "string",
  }]);

  const runMode = (await stat(result.backup_directory)).mode & 0o777;
  const backupFile = path.join(result.backup_directory, "remote-agent-full-before.json");
  const fileMode = (await stat(backupFile)).mode & 0o777;
  assert.equal(runMode, 0o700);
  assert.equal(fileMode, 0o600);
  assert.deepEqual(JSON.parse(await readFile(backupFile, "utf8")), {
    ...expectedAgent,
    name: "Configuration distante précédente",
  });
  assert.ok((await readFile(path.join(result.backup_directory, "knowledge-content-before.txt"), "utf8")));
  assert.ok((await readFile(path.join(result.backup_directory, "agent-diff-summary.json"), "utf8")));
  assert.ok((await readFile(path.join(result.backup_directory, "dry-run-summary.json"), "utf8")));
});

test("apply updates knowledge before the agent and verifies both exact snapshots", async (t) => {
  const directory = await temporaryDirectory(t);
  const { cli, state } = createFakeCli();
  const result = await runOAuthSync({
    argv: [
      "--apply",
      "--confirm-sync=SEVESO-FRANCE",
      "--version-description=Test OAuth sans réseau",
    ],
    backupRoot: path.join(directory, "backups"),
    project,
    cli,
    now: () => new Date("2026-12-01T11:00:00.000Z"),
  });

  assert.equal(result.status, "applied_and_verified");
  assert.equal(result.remote_write, true);
  assert.equal(result.agent_snapshot_verified, true);
  assert.equal(result.knowledge_exact_content_verified, true);
  assert.equal(state.knowledge, project.knowledge);
  assert.deepEqual(state.agent, expectedAgent);

  const actualKnowledgeUpdateIndex = state.calls.findIndex(({ args }) =>
    hasSequence(args, ["agents", "knowledge-base", "documents", "update"])
      && !args.includes("--dry-run"));
  const actualAgentPushIndex = state.calls.findIndex(({ args }) =>
    hasSequence(args, ["agents", "push"]) && !args.includes("--dry-run"));
  assert.ok(actualKnowledgeUpdateIndex >= 0);
  assert.ok(actualAgentPushIndex > actualKnowledgeUpdateIndex);

  const verification = JSON.parse(
    await readFile(path.join(result.backup_directory, "verification.json"), "utf8"),
  );
  assert.equal(verification.status, "applied_and_verified");
  assert.equal(verification.knowledge_sha256, result.knowledge_sha256);
  assert.equal(
    await readFile(path.join(result.backup_directory, "knowledge-content-after.txt"), "utf8"),
    project.knowledge,
  );
});

test("agent verification covers every pushed leaf while allowing remote-only fields", () => {
  const enrichedRemote = structuredClone(expectedAgent);
  enrichedRemote.agent_id = project.config.agent_id;
  enrichedRemote.conversation_config.agent.prompt.knowledge_base[0].server_metadata = {
    indexed_at: "2026-12-01T11:00:00.000Z",
  };

  assert.equal(verifyExpectedAgentSnapshot(enrichedRemote, expectedAgent), true);

  enrichedRemote.platform_settings.privacy.retention_days += 1;
  assert.throws(
    () => verifyExpectedAgentSnapshot(enrichedRemote, expectedAgent),
    /remote_agent_snapshot_mismatch:changed:\$\.platform_settings\.privacy\.retention_days/u,
  );
});

test("apply fails closed when ElevenLabs changes an otherwise unchecked privacy field", async (t) => {
  const directory = await temporaryDirectory(t);
  const { cli } = createFakeCli({
    mutateAgentAfterPush(agent) {
      agent.platform_settings.privacy.zero_retention_mode =
        !agent.platform_settings.privacy.zero_retention_mode;
    },
  });

  await assert.rejects(
    runOAuthSync({
      argv: ["--apply", "--confirm-sync=SEVESO-FRANCE"],
      backupRoot: path.join(directory, "backups"),
      project,
      cli,
      now: () => new Date("2026-12-01T11:30:00.000Z"),
    }),
    /remote_agent_snapshot_mismatch:changed:\$\.platform_settings\.privacy\.zero_retention_mode/u,
  );
});

test("apply fails closed when the remote knowledge content does not match", async (t) => {
  const directory = await temporaryDirectory(t);
  const { cli } = createFakeCli({ ignoreKnowledgeUpdate: true });

  await assert.rejects(
    runOAuthSync({
      argv: ["--apply", "--confirm-sync=SEVESO-FRANCE"],
      backupRoot: path.join(directory, "backups"),
      project,
      cli,
      now: () => new Date("2026-12-01T12:00:00.000Z"),
    }),
    /remote_knowledge_content_mismatch/u,
  );
});
