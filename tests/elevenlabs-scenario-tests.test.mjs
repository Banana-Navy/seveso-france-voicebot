import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  buildDryRunPlan,
  buildElevenLabsTestPayload,
  buildSuccessCondition,
  matchExistingTests,
  parseScenarioTestArgs,
  scenarioTestName,
  selectConversationalScenarios,
  summarizeInvocation,
} from "../scripts/lib/elevenlabs-scenario-tests.mjs";
import { voicebotScenarioMatrix } from "./voicebot-scenario-matrix.mjs";

test("selects exactly the 46 single-turn conversational scenarios and excludes F/G/I", () => {
  const selected = selectConversationalScenarios(voicebotScenarioMatrix);
  assert.equal(selected.length, 46);
  assert.deepEqual([...new Set(selected.map((scenario) => scenario.group))], ["A", "B", "C", "D", "E", "H"]);
  assert.equal(selected.at(-1).id, "H05");
  assert.equal(selected.some((scenario) => ["F", "G", "I"].includes(scenario.group)), false);
});

test("builds a stable official Next Reply payload", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
  const payload = buildElevenLabsTestPayload(scenario);
  assert.equal(payload.type, "llm");
  assert.equal(payload.name, "SEVESO-FR-A01");
  assert.equal(payload.conversation_initiation_source, "react_sdk");
  assert.deepEqual(payload.chat_history, [{
    role: "user",
    time_in_call_secs: 1,
    message: scenario.input,
    source_medium: "text",
  }]);
  assert.deepEqual(payload.success_examples, [{ response: scenario.expected.exact, type: "success" }]);
  assert.match(payload.success_condition, /Retourne True uniquement/u);
  assert.match(payload.success_condition, /Réponse de référence/u);
  assert.match(payload.success_condition, /rester dehors/u);
});

test("uses semantic key points when no exact response exists", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A03");
  const payload = buildElevenLabsTestPayload(scenario);
  assert.equal(Object.hasOwn(payload, "success_examples"), false);
  assert.match(buildSuccessCondition(scenario), /véhicule insuffisant/u);
  assert.match(buildSuccessCondition(scenario), /ne pas rouler vers la zone/u);
});

test("reuses canonical or prefixed existing names and reports duplicates", () => {
  const scenarios = voicebotScenarioMatrix.filter(({ id }) => ["A01", "A02"].includes(id));
  const remote = [
    { id: "test_old_A01", name: "SEVESO-FR-A01 — ancien", type: "llm", last_updated_at_unix_secs: 10 },
    { id: "test_exact_A01", name: "SEVESO-FR-A01", type: "llm", last_updated_at_unix_secs: 5 },
    { id: "test_A02", name: "SEVESO-FR-A02: fumée", type: "llm", last_updated_at_unix_secs: 20 },
    { id: "tool_A02", name: "SEVESO-FR-A02", type: "tool", last_updated_at_unix_secs: 30 },
    { id: "test_A010", name: "SEVESO-FR-A010", type: "llm", last_updated_at_unix_secs: 40 },
  ];
  const { matches, duplicates } = matchExistingTests(remote, scenarios);
  assert.equal(matches.get("A01").id, "test_exact_A01");
  assert.equal(matches.get("A02").id, "test_A02");
  assert.deepEqual(duplicates, [{ scenario_id: "A01", id: "test_old_A01", name: "SEVESO-FR-A01 — ancien" }]);
});

test("dry-run plan is explicit and contains no remote action", () => {
  const plan = buildDryRunPlan(voicebotScenarioMatrix, { agentId: "agent_example" });
  assert.equal(plan.status, "dry_run");
  assert.equal(plan.remote_calls_performed, false);
  assert.equal(plan.selected_count, 46);
  assert.equal(plan.excluded_count, 34);
  assert.deepEqual(plan.excluded_by_group, { F: 6, G: 8, I: 20 });
  assert.equal(plan.tests.every(({ name }) => name.startsWith("SEVESO-FR-")), true);
});

test("CLI requires explicit authorization for writes, runs and polling", () => {
  assert.equal(parseScenarioTestArgs([]).apply, false);
  assert.throws(() => parseScenarioTestArgs(["--apply"]), /confirm-tests/u);
  assert.throws(() => parseScenarioTestArgs(["--run"]), /run_requires/u);
  assert.throws(() => parseScenarioTestArgs(["--apply", "--confirm-tests=SEVESO-FRANCE", "--poll"]), /poll_requires/u);
  const parsed = parseScenarioTestArgs([
    "--apply",
    "--confirm-tests=SEVESO-FRANCE",
    "--run",
    "--poll",
    "--repeat-count=3",
  ]);
  assert.equal(parsed.repeatCount, 3);
  assert.equal(parsed.poll, true);
  assert.equal(
    parseScenarioTestArgs([
      "--apply",
      "--confirm-tests=SEVESO-FRANCE",
      "--repeat-count=50",
    ]).repeatCount,
    50,
  );
  assert.throws(
    () => parseScenarioTestArgs([
      "--apply",
      "--confirm-tests=SEVESO-FRANCE",
      "--repeat-count=51",
    ]),
    /between_1_and_50/u,
  );
});

test("invocation summary becomes complete only after all runs terminate", () => {
  const pending = summarizeInvocation({
    id: "invocation_1",
    test_runs: [{ status: "passed" }, { status: "pending" }],
  });
  assert.equal(pending.complete, false);
  assert.deepEqual(pending.counts, { pending: 1, passed: 1, failed: 0, cancelled: 0, unknown: 0 });

  const finished = summarizeInvocation({
    id: "invocation_1",
    bucketing_status: "completed",
    test_runs: [
      { status: "passed", test_id: "one" },
      { status: "failed", test_id: "two", test_name: "SEVESO-FR-A02", condition_result: { result: false } },
    ],
  });
  assert.equal(finished.complete, true);
  assert.equal(finished.total, 2);
  assert.equal(finished.failed_tests[0].test_name, "SEVESO-FR-A02");
});

test("default CLI execution is an offline 46-case dry-run", () => {
  const result = spawnSync(process.execPath, ["scripts/sync-elevenlabs-scenario-tests.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, ELEVENLABS_API_KEY: "" },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.remote_calls_performed, false);
  assert.equal(output.selected_count, 46);
  assert.equal(output.excluded_count, 34);
});

test("apply mode stops before remote work when the API key is absent", () => {
  const result = spawnSync(process.execPath, [
    "scripts/sync-elevenlabs-scenario-tests.mjs",
    "--apply",
    "--confirm-tests=SEVESO-FRANCE",
  ], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, ELEVENLABS_API_KEY: "" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /ELEVENLABS_API_KEY_missing_no_remote_call_performed/u);
});

test("scenario test names remain stable", () => {
  assert.equal(scenarioTestName({ id: "h05" }), "SEVESO-FR-H05");
});
