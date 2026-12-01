import assert from "node:assert/strict";
import test from "node:test";

import {
  ELEVENLABS_POST_CALL_CLI_PACKAGE,
  POST_CALL_PROJECTION_QUERY,
  assessPostCallProjection,
  buildPostCallConversationGetArgs,
  extractPostCallTargets,
  parsePostCallProjectionJson,
  parsePostCallVerifierArguments,
  redactPostCallError,
} from "../scripts/lib/elevenlabs-post-call-verifier.mjs";
import { runPostCallVerifier } from "../scripts/verify-elevenlabs-post-call.mjs";
import { voicebotScenarioMatrix } from "./voicebot-scenario-matrix.mjs";

const strictSuccessProjection = {
  status: "done",
  termination_reason: "Agent initiated hangup",
  end_call_results: [{
    tool_id: "__system_end_call",
    tool_name: "end_call",
    type: "system",
    tool_has_been_called: true,
    is_error: false,
    is_blocked: false,
    result_status: "success",
    result_type: "end_call_success",
  }],
};

function inputReport() {
  return {
    results: [
      { scenario_id: "A07", conversation_id: "conv_terminalA07" },
      { scenario_id: "A01", conversation_id: "conv_nonterminalA01" },
    ],
  };
}

test("argument parsing is offline by default and bounds polling", () => {
  assert.deepEqual(
    parsePostCallVerifierArguments([
      "--input=report.json",
      "--scenario-ids=A07,A01",
      "--max-polls=4",
      "--poll-interval-ms=250",
    ]),
    {
      help: false,
      live: false,
      inputPath: "report.json",
      scenarioIds: ["A07", "A01"],
      maxPolls: 4,
      pollIntervalMs: 250,
    },
  );
  assert.equal(
    parsePostCallVerifierArguments([
      "--input",
      "report.json",
      "--scenario-ids",
      "A07",
      "--live",
    ]).live,
    true,
  );
  assert.throws(
    () => parsePostCallVerifierArguments(["--input=x", "--scenario-ids=A07", "--max-polls=0"]),
    /max_polls_out_of_range/u,
  );
  assert.throws(
    () => parsePostCallVerifierArguments(["--input=x", "--scenario-ids=A07,A07"]),
    /scenario_ids_duplicate/u,
  );
});

test("campaign and individual result JSON map selected scenarios to redacted targets", () => {
  const targets = extractPostCallTargets(
    inputReport(),
    ["A07", "A01"],
    voicebotScenarioMatrix,
  );
  assert.equal(targets[0].conversation_id, "conv_terminalA07");
  assert.equal(targets[0].end_call_expected, true);
  assert.equal(targets[1].end_call_expected, false);
  assert.match(targets[0].conversation_ref, /^sha256:[a-f0-9]{16}$/u);
  assert.doesNotMatch(targets[0].conversation_ref, /terminalA07/u);

  const single = extractPostCallTargets(
    { scenario_id: "A07", conversation_id: "conv_single" },
    ["A07"],
    voicebotScenarioMatrix,
  );
  assert.equal(single.length, 1);
  assert.throws(
    () => extractPostCallTargets(inputReport(), ["I20"], voicebotScenarioMatrix),
    /campaign_result_missing_I20/u,
  );
});

test("the pinned CLI query requests no transcript text and only the strict end-call projection", () => {
  const args = buildPostCallConversationGetArgs("conv_safe");
  assert.equal(ELEVENLABS_POST_CALL_CLI_PACKAGE, "@elevenlabs/cli@1.14.2");
  assert.deepEqual(args.slice(0, 4), ["--format", "json", "--query", POST_CALL_PROJECTION_QUERY]);
  assert.deepEqual(args.slice(4), [
    "agents",
    "conversations",
    "get",
    "--conversation-id",
    "conv_safe",
    "--no-retry",
  ]);
  assert.match(POST_CALL_PROJECTION_QUERY, /metadata\.termination_reason/u);
  assert.match(POST_CALL_PROJECTION_QUERY, /__system_end_call/u);
  assert.doesNotMatch(POST_CALL_PROJECTION_QUERY, /message|original_message|result_value/u);
});

test("the projection parser rejects fields outside the redacted allowlist", () => {
  assert.deepEqual(
    parsePostCallProjectionJson(JSON.stringify(strictSuccessProjection)),
    strictSuccessProjection,
  );
  assert.throws(
    () => parsePostCallProjectionJson(JSON.stringify({
      ...strictSuccessProjection,
      transcript: [{ message: "ne doit jamais sortir" }],
    })),
    /post_call_projection_unexpected_field/u,
  );
  assert.throws(
    () => parsePostCallProjectionJson(JSON.stringify({
      ...strictSuccessProjection,
      end_call_results: [{
        ...strictSuccessProjection.end_call_results[0],
        message: "ne doit jamais sortir",
      }],
    })),
    /post_call_projection_result_unexpected_field/u,
  );
});

test("terminal scenarios require exactly one strict successful __system_end_call result", () => {
  const [target] = extractPostCallTargets(
    inputReport(),
    ["A07"],
    voicebotScenarioMatrix,
  );
  const passed = assessPostCallProjection(target, strictSuccessProjection, 2);
  assert.equal(passed.verified, true);
  assert.equal(passed.strict_end_call_success, true);

  const duplicate = assessPostCallProjection(target, {
    ...strictSuccessProjection,
    end_call_results: [
      ...strictSuccessProjection.end_call_results,
      ...strictSuccessProjection.end_call_results,
    ],
  }, 1);
  assert.equal(duplicate.verified, false);
  assert.ok(duplicate.issues.includes("strict_end_call_result_count_not_one"));

  const errored = assessPostCallProjection(target, {
    ...strictSuccessProjection,
    end_call_results: [{
      ...strictSuccessProjection.end_call_results[0],
      is_error: true,
    }],
  }, 1);
  assert.equal(errored.verified, false);
  assert.ok(errored.issues.includes("strict_system_end_call_not_successful"));
});

test("offline mode reads the result but never creates a temp directory or calls the CLI", async () => {
  let cliCalls = 0;
  let tempCalls = 0;
  const execution = await runPostCallVerifier({
    argv: ["--input=report.json", "--scenario-ids=A07,A01"],
    readInput: async () => inputReport(),
    cli: async () => {
      cliCalls += 1;
      throw new Error("offline_cli_call");
    },
    makeTemporaryDirectory: async () => {
      tempCalls += 1;
      return "/tmp/must-not-exist";
    },
  });
  assert.equal(execution.exitCode, 0);
  assert.equal(execution.report.status, "offline_plan");
  assert.equal(execution.report.remote_read, false);
  assert.equal(execution.report.transcript_text_requested, false);
  assert.equal(cliCalls, 0);
  assert.equal(tempCalls, 0);
  assert.doesNotMatch(JSON.stringify(execution.report), /conv_terminalA07/u);
});

test("live mode polls in a fresh cwd until done and returns only redacted evidence", async () => {
  const calls = [];
  const waits = [];
  const removed = [];
  let poll = 0;
  const execution = await runPostCallVerifier({
    argv: [
      "--input=report.json",
      "--scenario-ids=A07",
      "--max-polls=3",
      "--poll-interval-ms=250",
      "--live",
    ],
    readInput: async () => inputReport(),
    makeTemporaryDirectory: async () => "/tmp/fresh-post-call-test",
    removeTemporaryDirectory: async (directory) => removed.push(directory),
    wait: async (milliseconds) => waits.push(milliseconds),
    now: () => new Date("2026-12-01T12:00:00.000Z"),
    cli: async (args, options) => {
      calls.push({ args, options });
      poll += 1;
      return {
        stdout: JSON.stringify(poll === 1
          ? { status: "processing", termination_reason: null, end_call_results: [] }
          : strictSuccessProjection),
        stderr: "",
        code: 0,
      };
    },
  });

  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ options }) => options.cwd === "/tmp/fresh-post-call-test"));
  assert.deepEqual(waits, [250]);
  assert.deepEqual(removed, ["/tmp/fresh-post-call-test"]);
  assert.equal(execution.exitCode, 0);
  assert.equal(execution.report.status, "verified");
  assert.equal(execution.report.summary.strict_end_call_verified_count, 1);
  assert.equal(execution.report.results[0].poll_count, 2);
  assert.doesNotMatch(JSON.stringify(execution.report), /conv_terminalA07/u);
});

test("polling is bounded and remote failures are redacted", async () => {
  let calls = 0;
  const timedOut = await runPostCallVerifier({
    argv: [
      "--input=report.json",
      "--scenario-ids=A07",
      "--max-polls=2",
      "--poll-interval-ms=250",
      "--live",
    ],
    readInput: async () => inputReport(),
    makeTemporaryDirectory: async () => "/tmp/fresh-timeout-test",
    removeTemporaryDirectory: async () => {},
    wait: async () => {},
    cli: async () => {
      calls += 1;
      return {
        stdout: JSON.stringify({
          status: "processing",
          termination_reason: null,
          end_call_results: [],
        }),
        stderr: "",
        code: 0,
      };
    },
  });
  assert.equal(calls, 2);
  assert.equal(timedOut.exitCode, 2);
  assert.deepEqual(timedOut.report.results[0].issues, ["conversation_polling_timeout"]);

  const failed = await runPostCallVerifier({
    argv: ["--input=report.json", "--scenario-ids=A07", "--live"],
    readInput: async () => inputReport(),
    makeTemporaryDirectory: async () => "/tmp/fresh-failure-test",
    removeTemporaryDirectory: async () => {},
    cli: async () => {
      throw new Error("request conv_terminalA07 authorization: simulated-sensitive-value");
    },
  });
  assert.equal(failed.exitCode, 2);
  assert.doesNotMatch(JSON.stringify(failed.report), /terminalA07|simulated-sensitive-value/u);
  assert.match(failed.report.results[0].error, /conv_\[redacted\]/u);
  assert.doesNotMatch(redactPostCallError("token=abc123"), /abc123/u);
});
