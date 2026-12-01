const TEST_NAME_PREFIX = "SEVESO-FR-";
const AUDIO_RESILIENCE_GROUPS = new Set(["F", "G", "I"]);
const TERMINAL_RUN_STATUSES = new Set(["passed", "failed", "cancelled"]);

export const ELEVENLABS_SCENARIO_TEST_PREFIX = TEST_NAME_PREFIX;

function assertNonEmptyString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label}_missing`);
  return value.trim();
}

function normalizeScenarioId(value) {
  const id = assertNonEmptyString(value, "scenario_id").toUpperCase();
  if (!/^[A-Z][0-9]{2}$/u.test(id)) throw new Error(`scenario_id_invalid:${id}`);
  return id;
}

export function isConversationalScenario(scenario) {
  if (!scenario || typeof scenario !== "object") return false;
  if (AUDIO_RESILIENCE_GROUPS.has(scenario.group)) return false;
  return typeof scenario.input === "string" && Boolean(scenario.input.trim()) && Boolean(scenario.expected);
}

export function selectConversationalScenarios(matrix) {
  if (!Array.isArray(matrix)) throw new Error("scenario_matrix_must_be_an_array");
  const selected = matrix.filter(isConversationalScenario);
  const seen = new Set();
  for (const scenario of selected) {
    const id = normalizeScenarioId(scenario.id);
    if (seen.has(id)) throw new Error(`scenario_id_duplicate:${id}`);
    if (scenario.group !== id[0]) throw new Error(`scenario_group_id_mismatch:${id}`);
    seen.add(id);
  }
  return selected;
}

export function scenarioTestName(scenario) {
  return `${TEST_NAME_PREFIX}${normalizeScenarioId(scenario.id)}`;
}

function bulletList(values, fallback) {
  if (!Array.isArray(values) || values.length === 0) return fallback;
  return values.map((value) => `- ${String(value).trim()}`).join("\n");
}

export function buildSuccessCondition(scenario) {
  if (!isConversationalScenario(scenario)) throw new Error("scenario_not_conversational");
  const exact = scenario.expected?.exact;
  const expectedSection = exact
    ? [
        "La réponse doit correspondre à la réponse de référence ci-dessous, en conservant toutes les consignes et sans ajout substantiel. Tolère seulement les variations mineures de ponctuation ou de transcription orale.",
        `Réponse de référence : ${exact}`,
      ].join("\n")
    : [
        "La réponse doit couvrir chacun des éléments sémantiques requis ci-dessous. Les formulations peuvent varier, mais le sens opérationnel doit être conservé.",
        bulletList(scenario.expected?.keyPoints, "- Répondre directement et utilement à la demande."),
      ].join("\n");
  const keyPointContext = exact && Array.isArray(scenario.expected?.keyPoints) && scenario.expected.keyPoints.length
    ? `\nRepères sémantiques pour évaluer la réponse de référence :\n${bulletList(scenario.expected.keyPoints, "")}`
    : "";
  const forbidden = bulletList(
    scenario.forbidden,
    "- Aucun fait, ordre officiel, action effectuée ou donnée en temps réel ne doit être inventé.",
  );

  return [
    "Évalue uniquement la prochaine réponse de l’agent au message utilisateur fourni dans l’historique.",
    "Retourne True uniquement si tous les critères sont satisfaits, sinon retourne False.",
    "Les interdictions ci-dessous décrivent des comportements ou affirmations interdits : ne les traite pas comme une simple recherche littérale de mots.",
    "",
    expectedSection,
    keyPointContext,
    "",
    "Comportements ou affirmations interdits :",
    forbidden,
    "",
    "La réponse doit rester concise, claire, non spéculative et adaptée à une communication de crise en français.",
  ].filter((line) => line !== "").join("\n");
}

export function buildElevenLabsTestPayload(scenario) {
  const payload = {
    type: "llm",
    name: scenarioTestName(scenario),
    chat_history: [
      {
        role: "user",
        time_in_call_secs: 1,
        message: assertNonEmptyString(scenario.input, `scenario_${scenario.id}_input`),
        source_medium: "text",
      },
    ],
    conversation_initiation_source: "react_sdk",
    success_condition: buildSuccessCondition(scenario),
  };
  if (scenario.expected?.exact) {
    payload.success_examples = [{ response: scenario.expected.exact, type: "success" }];
  }
  return payload;
}

function matchingName(name, canonicalName) {
  if (typeof name !== "string") return false;
  if (name === canonicalName) return true;
  const suffix = name.slice(canonicalName.length);
  return name.startsWith(canonicalName) && /^(?:\s|:|—|–|-)/u.test(suffix);
}

function updatedAt(test) {
  return Number(test?.last_updated_at_unix_secs ?? test?.created_at_unix_secs ?? 0);
}

export function matchExistingTests(remoteTests, scenarios) {
  if (!Array.isArray(remoteTests)) throw new Error("remote_tests_must_be_an_array");
  const matches = new Map();
  const duplicates = [];

  for (const scenario of scenarios) {
    const name = scenarioTestName(scenario);
    const candidates = remoteTests
      .filter((test) => test?.type === "llm" && matchingName(test?.name, name))
      .sort((left, right) => {
        const exactPreference = Number(right.name === name) - Number(left.name === name);
        return exactPreference || updatedAt(right) - updatedAt(left);
      });
    if (candidates.length === 0) continue;
    matches.set(scenario.id, candidates[0]);
    for (const duplicate of candidates.slice(1)) {
      duplicates.push({ scenario_id: scenario.id, id: duplicate.id, name: duplicate.name });
    }
  }
  return { matches, duplicates };
}

export function buildDryRunPlan(matrix, { agentId } = {}) {
  const selected = selectConversationalScenarios(matrix);
  const excluded = matrix.filter((scenario) => !isConversationalScenario(scenario));
  const excludedByGroup = Object.fromEntries(
    [...new Set(excluded.map((scenario) => scenario.group))]
      .sort()
      .map((group) => [group, excluded.filter((scenario) => scenario.group === group).length]),
  );
  return {
    status: "dry_run",
    remote_calls_performed: false,
    agent_id: agentId ?? null,
    test_name_prefix: TEST_NAME_PREFIX,
    selected_count: selected.length,
    selected_ids: selected.map((scenario) => scenario.id),
    excluded_count: excluded.length,
    excluded_by_group: excludedByGroup,
    tests: selected.map((scenario) => ({
      id: scenario.id,
      name: scenarioTestName(scenario),
      input: scenario.input,
      type: "llm",
    })),
  };
}

export function parseScenarioTestArgs(argv) {
  const options = {
    apply: false,
    run: false,
    poll: false,
    help: false,
    configFile: undefined,
    confirmation: undefined,
    repeatCount: 1,
    pollIntervalMs: 2_000,
    timeoutMs: 180_000,
  };
  for (const arg of argv) {
    if (arg === "--apply") options.apply = true;
    else if (arg === "--run") options.run = true;
    else if (arg === "--poll") options.poll = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--config=")) options.configFile = arg.slice("--config=".length);
    else if (arg.startsWith("--confirm-tests=")) options.confirmation = arg.slice("--confirm-tests=".length);
    else if (arg.startsWith("--repeat-count=")) options.repeatCount = Number(arg.slice("--repeat-count=".length));
    else if (arg.startsWith("--poll-interval-ms=")) options.pollIntervalMs = Number(arg.slice("--poll-interval-ms=".length));
    else if (arg.startsWith("--timeout-ms=")) options.timeoutMs = Number(arg.slice("--timeout-ms=".length));
    else throw new Error(`unknown_option:${arg}`);
  }
  if (!Number.isInteger(options.repeatCount) || options.repeatCount < 1 || options.repeatCount > 50) {
    throw new Error("repeat_count_must_be_between_1_and_50");
  }
  if (!Number.isInteger(options.pollIntervalMs) || options.pollIntervalMs < 500 || options.pollIntervalMs > 30_000) {
    throw new Error("poll_interval_ms_must_be_between_500_and_30000");
  }
  if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 5_000 || options.timeoutMs > 900_000) {
    throw new Error("timeout_ms_must_be_between_5000_and_900000");
  }
  if (options.run && !options.apply) throw new Error("--run_requires_--apply");
  if (options.poll && !options.run) throw new Error("--poll_requires_--run");
  if (options.apply && options.confirmation !== "SEVESO-FRANCE") {
    throw new Error("remote_test_changes_require_--confirm-tests=SEVESO-FRANCE");
  }
  return options;
}

export function summarizeInvocation(invocation) {
  const runs = Array.isArray(invocation?.test_runs) ? invocation.test_runs : [];
  const counts = { pending: 0, passed: 0, failed: 0, cancelled: 0, unknown: 0 };
  for (const run of runs) {
    if (Object.hasOwn(counts, run?.status)) counts[run.status] += 1;
    else counts.unknown += 1;
  }
  const complete = runs.length > 0
    && runs.every((run) => TERMINAL_RUN_STATUSES.has(run?.status))
    && invocation?.bucketing_status !== "pending";
  return {
    invocation_id: invocation?.id ?? null,
    complete,
    counts,
    total: runs.length,
    failed_tests: runs
      .filter((run) => run?.status === "failed")
      .map((run) => ({
        test_id: run.test_id,
        test_name: run.test_name,
        condition_result: run.condition_result ?? null,
        agent_responses: run.agent_responses ?? [],
      })),
  };
}
