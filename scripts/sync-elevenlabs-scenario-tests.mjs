#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
import { apiRequest, loadProject, remoteId } from "./lib/elevenlabs-agent.mjs";
import {
  buildDryRunPlan,
  buildElevenLabsTestPayload,
  matchExistingTests,
  parseScenarioTestArgs,
  selectConversationalScenarios,
  summarizeInvocation,
} from "./lib/elevenlabs-scenario-tests.mjs";
import { voicebotScenarioMatrix } from "../tests/voicebot-scenario-matrix.mjs";

const HELP = `Usage:
  node scripts/sync-elevenlabs-scenario-tests.mjs
  node scripts/sync-elevenlabs-scenario-tests.mjs --apply --confirm-tests=SEVESO-FRANCE
  node scripts/sync-elevenlabs-scenario-tests.mjs --apply --confirm-tests=SEVESO-FRANCE --run [--poll]

Le mode par défaut est un dry-run local sans aucun appel réseau.

Options:
  --apply                         Crée ou met à jour les tests distants.
  --confirm-tests=SEVESO-FRANCE  Confirmation obligatoire avant toute écriture distante.
  --run                           Lance les 46 tests après leur synchronisation (requiert --apply).
  --poll                          Attend le résultat final (requiert --run).
  --repeat-count=N                Répétitions par test, de 1 à 50 (défaut: 1).
  --poll-interval-ms=N            Intervalle de polling, de 500 à 30000 ms (défaut: 2000).
  --timeout-ms=N                  Délai total du polling, de 5000 à 900000 ms (défaut: 180000).
  --config=CHEMIN                 Configuration agent alternative.
  --help                          Affiche cette aide.
`;

function listPath(cursor) {
  const query = new URLSearchParams({
    page_size: "100",
    search: "SEVESO-FR-",
    types: "llm",
  });
  if (cursor) query.set("cursor", cursor);
  return `/v1/convai/agent-testing?${query}`;
}

async function listExistingTests({ project, apiKey }) {
  const all = [];
  const seenCursors = new Set();
  let cursor;
  for (let page = 0; page < 50; page += 1) {
    const response = await apiRequest({ project, apiKey, pathname: listPath(cursor) });
    if (!Array.isArray(response?.tests)) throw new Error("elevenlabs_test_list_invalid");
    all.push(...response.tests);
    if (!response.has_more) return all;
    if (typeof response.next_cursor !== "string" || !response.next_cursor || seenCursors.has(response.next_cursor)) {
      throw new Error("elevenlabs_test_list_cursor_invalid");
    }
    seenCursors.add(response.next_cursor);
    cursor = response.next_cursor;
  }
  throw new Error("elevenlabs_test_list_page_limit_exceeded");
}

async function reconcileTests({ project, apiKey, scenarios }) {
  const remoteTests = await listExistingTests({ project, apiKey });
  const { matches, duplicates } = matchExistingTests(remoteTests, scenarios);
  const synced = [];
  for (const scenario of scenarios) {
    const payload = buildElevenLabsTestPayload(scenario);
    const existing = matches.get(scenario.id);
    if (existing) {
      const updated = await apiRequest({
        project,
        apiKey,
        pathname: `/v1/convai/agent-testing/${encodeURIComponent(existing.id)}`,
        method: "PUT",
        body: payload,
      });
      synced.push({ scenario_id: scenario.id, test_id: remoteId(updated?.id ?? existing.id, "updated_test_id"), action: "updated" });
    } else {
      const created = await apiRequest({
        project,
        apiKey,
        pathname: "/v1/convai/agent-testing/create",
        method: "POST",
        body: payload,
      });
      synced.push({ scenario_id: scenario.id, test_id: remoteId(created, "created_test_id"), action: "created" });
    }
  }
  return { synced, duplicates };
}

async function runTests({ project, apiKey, agentId, synced, repeatCount }) {
  const response = await apiRequest({
    project,
    apiKey,
    pathname: `/v1/convai/agents/${encodeURIComponent(agentId)}/run-tests`,
    method: "POST",
    body: {
      tests: synced.map(({ test_id: testId }) => ({ test_id: testId })),
      name: `SEVESO France — matrice sémantique — ${new Date().toISOString()}`,
      repeat_count: repeatCount,
    },
    timeoutMs: 60_000,
  });
  return { response, invocationId: remoteId(response, "test_invocation_id") };
}

async function pollInvocation({ project, apiKey, invocationId, pollIntervalMs, timeoutMs }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const invocation = await apiRequest({
      project,
      apiKey,
      pathname: `/v1/convai/test-invocations/${encodeURIComponent(invocationId)}`,
    });
    const summary = summarizeInvocation(invocation);
    if (summary.complete) return { invocation, summary };
    await delay(pollIntervalMs);
  }
  throw new Error(`test_invocation_poll_timeout:${invocationId}`);
}

async function main() {
  const options = parseScenarioTestArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const project = await loadProject(options.configFile);
  const agentId = project.config.agent_id;
  if (!agentId) throw new Error("agent_id_missing");
  const scenarios = selectConversationalScenarios(voicebotScenarioMatrix);
  if (!options.apply) {
    process.stdout.write(`${JSON.stringify(buildDryRunPlan(voicebotScenarioMatrix, { agentId }), null, 2)}\n`);
    return;
  }
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY_missing_no_remote_call_performed");

  const reconciliation = await reconcileTests({ project, apiKey, scenarios });
  const output = {
    status: options.run ? "tests_synced_and_started" : "tests_synced",
    agent_id: agentId,
    selected_count: scenarios.length,
    created_count: reconciliation.synced.filter((item) => item.action === "created").length,
    updated_count: reconciliation.synced.filter((item) => item.action === "updated").length,
    duplicates_ignored: reconciliation.duplicates,
    tests: reconciliation.synced,
  };
  if (!options.run) {
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return;
  }

  const run = await runTests({
    project,
    apiKey,
    agentId,
    synced: reconciliation.synced,
    repeatCount: options.repeatCount,
  });
  output.invocation_id = run.invocationId;
  output.repeat_count = options.repeatCount;
  if (options.poll) {
    const result = await pollInvocation({
      project,
      apiKey,
      invocationId: run.invocationId,
      pollIntervalMs: options.pollIntervalMs,
      timeoutMs: options.timeoutMs,
    });
    output.status = "tests_completed";
    output.result = result.summary;
  }
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`Tests ElevenLabs interrompus: ${error.message}\n`);
  process.exitCode = 1;
});
