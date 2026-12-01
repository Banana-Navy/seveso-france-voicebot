#!/usr/bin/env node

import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  ELEVENLABS_CLI_PACKAGE,
  createElevenLabsCliRunner,
} from "./lib/elevenlabs-oauth-sync.mjs";
import {
  ELEVENLABS_POST_CALL_CLI_PACKAGE,
  POST_CALL_PROJECTION_QUERY,
  assessPostCallProjection,
  buildPostCallConversationGetArgs,
  extractPostCallTargets,
  isTerminalConversationProjection,
  parsePostCallProjectionJson,
  parsePostCallVerifierArguments,
  pollingTimeoutResult,
  postCallVerifierUsage,
  publicPostCallTarget,
  redactPostCallError,
  remoteReadFailureResult,
  summarizePostCallResults,
} from "./lib/elevenlabs-post-call-verifier.mjs";
import { voicebotScenarioMatrix } from "../tests/voicebot-scenario-matrix.mjs";

const CLI_CALL_TIMEOUT_MS = 15_000;

async function defaultReadInput(inputPath) {
  let value;
  try {
    value = JSON.parse(await readFile(path.resolve(inputPath), "utf8"));
  } catch (error) {
    throw new Error(`input_json_unreadable: ${redactPostCallError(error)}`);
  }
  return value;
}

async function defaultMakeTemporaryDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), "seveso-post-call-"));
  await chmod(directory, 0o700);
  return directory;
}

const defaultRemoveTemporaryDirectory = (directory) =>
  rm(directory, { force: true, recursive: true });

const defaultWait = (milliseconds) =>
  new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));

function sourceLabel(inputPath) {
  return path.basename(inputPath);
}

function offlinePlan(options, targets) {
  return {
    generated_at: new Date().toISOString(),
    status: "offline_plan",
    remote_read: false,
    transcript_text_requested: false,
    source: sourceLabel(options.inputPath),
    selected_scenario_ids: options.scenarioIds,
    targets: targets.map(publicPostCallTarget),
    polling: {
      max_polls: options.maxPolls,
      interval_ms: options.pollIntervalMs,
    },
    cli: {
      package: ELEVENLABS_POST_CALL_CLI_PACKAGE,
      operation: "agents conversations get",
      query: POST_CALL_PROJECTION_QUERY,
    },
  };
}

export async function runPostCallVerifier({
  argv = process.argv.slice(2),
  cli,
  readInput = defaultReadInput,
  makeTemporaryDirectory = defaultMakeTemporaryDirectory,
  removeTemporaryDirectory = defaultRemoveTemporaryDirectory,
  wait = defaultWait,
  now = () => new Date(),
  scenarioMatrix = voicebotScenarioMatrix,
} = {}) {
  const options = parsePostCallVerifierArguments(argv);
  if (options.help) {
    return { help: postCallVerifierUsage(), report: null, exitCode: 0 };
  }
  const input = await readInput(options.inputPath);
  const targets = extractPostCallTargets(input, options.scenarioIds, scenarioMatrix);
  if (!options.live) {
    return { help: null, report: offlinePlan(options, targets), exitCode: 0 };
  }
  if (ELEVENLABS_CLI_PACKAGE !== ELEVENLABS_POST_CALL_CLI_PACKAGE) {
    throw new Error("elevenlabs_cli_version_mismatch");
  }

  const runCli = cli ?? createElevenLabsCliRunner({
    timeoutMs: CLI_CALL_TIMEOUT_MS,
  });
  const temporaryDirectory = await makeTemporaryDirectory();
  const results = [];
  try {
    for (const target of targets) {
      let projection = null;
      let terminal = false;
      let failedRead = null;
      let pollCount = 0;
      for (pollCount = 1; pollCount <= options.maxPolls; pollCount += 1) {
        try {
          const response = await runCli(
            buildPostCallConversationGetArgs(target.conversation_id),
            { cwd: temporaryDirectory },
          );
          projection = parsePostCallProjectionJson(response.stdout);
        } catch (error) {
          failedRead = error;
          break;
        }
        if (isTerminalConversationProjection(projection)) {
          terminal = true;
          break;
        }
        if (pollCount < options.maxPolls) await wait(options.pollIntervalMs);
      }

      if (failedRead) {
        results.push(remoteReadFailureResult(target, failedRead, pollCount));
      } else if (terminal) {
        results.push(assessPostCallProjection(target, projection, pollCount));
      } else {
        results.push(pollingTimeoutResult(target, projection, options.maxPolls));
      }
    }
  } finally {
    await removeTemporaryDirectory(temporaryDirectory);
  }

  const summary = summarizePostCallResults(results);
  const report = {
    generated_at: now().toISOString(),
    status: summary.failed_count === 0 ? "verified" : "failed",
    remote_read: true,
    transcript_text_requested: false,
    source: sourceLabel(options.inputPath),
    selected_scenario_ids: options.scenarioIds,
    polling: {
      max_polls: options.maxPolls,
      interval_ms: options.pollIntervalMs,
    },
    cli_package: ELEVENLABS_POST_CALL_CLI_PACKAGE,
    retrieved_fields: [
      "status",
      "metadata.termination_reason",
      "end_call tool result success fields",
    ],
    results,
    summary,
  };
  return {
    help: null,
    report,
    exitCode: summary.failed_count === 0 ? 0 : 2,
  };
}

async function main() {
  try {
    const result = await runPostCallVerifier();
    if (result.help) process.stdout.write(`${result.help}\n`);
    else process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
    process.exitCode = result.exitCode;
  } catch (error) {
    process.stderr.write(
      `Vérification post-appel interrompue: ${redactPostCallError(error)}\n`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
