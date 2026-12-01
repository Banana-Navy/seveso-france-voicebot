import { createHash } from "node:crypto";

export const ELEVENLABS_POST_CALL_CLI_PACKAGE = "@elevenlabs/cli@1.14.2";
export const DEFAULT_POST_CALL_MAX_POLLS = 30;
export const DEFAULT_POST_CALL_POLL_INTERVAL_MS = 2_000;

export const POST_CALL_PROJECTION_QUERY =
  "{status:status,termination_reason:metadata.termination_reason," +
  "end_call_results:transcript[].tool_results[] | " +
  "[?tool_id == '__system_end_call'].{" +
  "tool_id:tool_id,tool_name:tool_name,type:type," +
  "tool_has_been_called:tool_has_been_called,is_error:is_error," +
  "is_blocked:is_blocked,result_status:result.status," +
  "result_type:result.result_type}}";

const CONVERSATION_ID_PATTERN = /^conv_[A-Za-z0-9_-]+$/u;
const SCENARIO_ID_PATTERN = /^[A-Z]\d{2}$/u;
const TERMINAL_CONVERSATION_STATUSES = new Set(["done", "failed"]);
const ALLOWED_CONVERSATION_STATUSES = new Set([
  "initiated",
  "in-progress",
  "processing",
  ...TERMINAL_CONVERSATION_STATUSES,
]);
const PROJECTION_KEYS = new Set([
  "status",
  "termination_reason",
  "end_call_results",
]);
const END_CALL_RESULT_KEYS = new Set([
  "tool_id",
  "tool_name",
  "type",
  "tool_has_been_called",
  "is_error",
  "is_blocked",
  "result_status",
  "result_type",
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireInteger(value, label, minimum, maximum) {
  if (!/^\d+$/u.test(String(value ?? ""))) throw new Error(`${label}_invalid`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${label}_out_of_range`);
  }
  return parsed;
}

function optionValue(argv, index, option) {
  const argument = argv[index];
  if (argument === option) {
    if (index + 1 >= argv.length) throw new Error(`${option.slice(2)}_missing`);
    return { value: argv[index + 1], consumed: 2 };
  }
  if (argument.startsWith(`${option}=`)) {
    return { value: argument.slice(option.length + 1), consumed: 1 };
  }
  return null;
}

function parseScenarioIds(value) {
  const scenarioIds = String(value ?? "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  if (scenarioIds.length === 0) throw new Error("scenario_ids_missing");
  if (scenarioIds.some((id) => !SCENARIO_ID_PATTERN.test(id))) {
    throw new Error("scenario_ids_invalid");
  }
  if (new Set(scenarioIds).size !== scenarioIds.length) {
    throw new Error("scenario_ids_duplicate");
  }
  return scenarioIds;
}

export function parsePostCallVerifierArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== "string")) {
    throw new Error("arguments_invalid");
  }
  const values = new Map();
  let live = false;
  let help = false;
  for (let index = 0; index < argv.length;) {
    const argument = argv[index];
    if (argument === "--live") {
      if (live) throw new Error("live_duplicate");
      live = true;
      index += 1;
      continue;
    }
    if (argument === "--help" || argument === "-h") {
      help = true;
      index += 1;
      continue;
    }
    let matched = false;
    for (const option of [
      "--input",
      "--scenario-ids",
      "--max-polls",
      "--poll-interval-ms",
    ]) {
      const parsed = optionValue(argv, index, option);
      if (!parsed) continue;
      if (values.has(option)) throw new Error(`${option.slice(2)}_duplicate`);
      if (!parsed.value || parsed.value.includes("\0")) {
        throw new Error(`${option.slice(2)}_invalid`);
      }
      values.set(option, parsed.value);
      index += parsed.consumed;
      matched = true;
      break;
    }
    if (!matched) throw new Error(`unknown_option_${argument}`);
  }

  if (help) {
    return {
      help: true,
      live,
      inputPath: null,
      scenarioIds: [],
      maxPolls: DEFAULT_POST_CALL_MAX_POLLS,
      pollIntervalMs: DEFAULT_POST_CALL_POLL_INTERVAL_MS,
    };
  }

  const inputPath = values.get("--input");
  if (!inputPath) throw new Error("input_missing");
  const scenarioIds = parseScenarioIds(values.get("--scenario-ids"));
  return {
    help: false,
    live,
    inputPath,
    scenarioIds,
    maxPolls: values.has("--max-polls")
      ? requireInteger(values.get("--max-polls"), "max_polls", 1, 120)
      : DEFAULT_POST_CALL_MAX_POLLS,
    pollIntervalMs: values.has("--poll-interval-ms")
      ? requireInteger(values.get("--poll-interval-ms"), "poll_interval_ms", 250, 10_000)
      : DEFAULT_POST_CALL_POLL_INTERVAL_MS,
  };
}

export function conversationReference(conversationId) {
  if (!CONVERSATION_ID_PATTERN.test(String(conversationId ?? ""))) {
    throw new Error("conversation_id_invalid");
  }
  return `sha256:${createHash("sha256")
    .update(conversationId, "utf8")
    .digest("hex")
    .slice(0, 16)}`;
}

function resultRows(input) {
  if (!isObject(input)) throw new Error("campaign_json_invalid");
  if (Array.isArray(input.results)) return input.results;
  if (typeof input.scenario_id === "string") return [input];
  throw new Error("campaign_json_has_no_results");
}

export function extractPostCallTargets(input, selectedScenarioIds, scenarioMatrix) {
  if (!Array.isArray(selectedScenarioIds) || selectedScenarioIds.length === 0) {
    throw new Error("selected_scenario_ids_invalid");
  }
  if (!Array.isArray(scenarioMatrix)) throw new Error("scenario_matrix_invalid");

  const catalog = new Map();
  for (const scenario of scenarioMatrix) {
    if (!isObject(scenario) || typeof scenario.id !== "string") {
      throw new Error("scenario_matrix_invalid");
    }
    if (catalog.has(scenario.id)) throw new Error(`scenario_matrix_duplicate_${scenario.id}`);
    catalog.set(scenario.id, scenario);
  }

  const results = new Map();
  for (const row of resultRows(input)) {
    if (!isObject(row) || typeof row.scenario_id !== "string") {
      throw new Error("campaign_result_invalid");
    }
    if (results.has(row.scenario_id)) {
      throw new Error(`campaign_result_duplicate_${row.scenario_id}`);
    }
    results.set(row.scenario_id, row);
  }

  return selectedScenarioIds.map((scenarioId) => {
    const scenario = catalog.get(scenarioId);
    if (!scenario) throw new Error(`scenario_unknown_${scenarioId}`);
    const row = results.get(scenarioId);
    if (!row) throw new Error(`campaign_result_missing_${scenarioId}`);
    const conversationId = row.conversation_id;
    if (!CONVERSATION_ID_PATTERN.test(String(conversationId ?? ""))) {
      throw new Error(`campaign_conversation_id_invalid_${scenarioId}`);
    }
    return {
      scenario_id: scenarioId,
      conversation_id: conversationId,
      conversation_ref: conversationReference(conversationId),
      end_call_expected: scenario.terminal === "end_call",
    };
  });
}

export function publicPostCallTarget(target) {
  return {
    scenario_id: target.scenario_id,
    conversation_ref: target.conversation_ref,
    end_call_expected: target.end_call_expected,
  };
}

export function buildPostCallConversationGetArgs(conversationId) {
  if (!CONVERSATION_ID_PATTERN.test(String(conversationId ?? ""))) {
    throw new Error("conversation_id_invalid");
  }
  return [
    "--format",
    "json",
    "--query",
    POST_CALL_PROJECTION_QUERY,
    "agents",
    "conversations",
    "get",
    "--conversation-id",
    conversationId,
    "--no-retry",
  ];
}

function rejectUnexpectedKeys(object, allowed, label) {
  const unexpected = Object.keys(object).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) throw new Error(`${label}_unexpected_field`);
}

export function parsePostCallProjectionJson(value) {
  let parsed;
  try {
    parsed = typeof value === "string" ? JSON.parse(value.trim()) : structuredClone(value);
  } catch {
    throw new Error("post_call_projection_invalid_json");
  }
  if (!isObject(parsed)) throw new Error("post_call_projection_invalid");
  rejectUnexpectedKeys(parsed, PROJECTION_KEYS, "post_call_projection");
  if (!ALLOWED_CONVERSATION_STATUSES.has(parsed.status)) {
    throw new Error("post_call_projection_status_invalid");
  }
  if (
    parsed.termination_reason !== null &&
    parsed.termination_reason !== undefined &&
    typeof parsed.termination_reason !== "string"
  ) {
    throw new Error("post_call_projection_termination_reason_invalid");
  }
  const results = parsed.end_call_results ?? [];
  if (!Array.isArray(results)) throw new Error("post_call_projection_results_invalid");
  for (const result of results) {
    if (!isObject(result)) throw new Error("post_call_projection_result_invalid");
    rejectUnexpectedKeys(result, END_CALL_RESULT_KEYS, "post_call_projection_result");
  }
  return {
    status: parsed.status,
    termination_reason: parsed.termination_reason ?? null,
    end_call_results: results.map((result) => ({
      tool_id: result.tool_id ?? null,
      tool_name: result.tool_name ?? null,
      type: result.type ?? null,
      tool_has_been_called: result.tool_has_been_called ?? null,
      is_error: result.is_error ?? null,
      is_blocked: result.is_blocked ?? null,
      result_status: result.result_status ?? null,
      result_type: result.result_type ?? null,
    })),
  };
}

export function isTerminalConversationProjection(projection) {
  return TERMINAL_CONVERSATION_STATUSES.has(projection?.status);
}

function safeTerminationReason(value) {
  if (typeof value !== "string") return null;
  return value
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 160) || null;
}

function strictEndCallSuccess(result) {
  return result?.tool_id === "__system_end_call" &&
    result?.tool_name === "end_call" &&
    result?.type === "system" &&
    result?.tool_has_been_called === true &&
    result?.is_error === false &&
    result?.is_blocked === false &&
    result?.result_status === "success" &&
    result?.result_type === "end_call_success";
}

export function assessPostCallProjection(target, projection, pollCount) {
  const issues = [];
  if (projection.status === "failed") issues.push("conversation_status_failed");
  else if (projection.status !== "done") issues.push("conversation_status_not_terminal");

  let endCallSuccess = null;
  if (target.end_call_expected) {
    if (projection.end_call_results.length !== 1) {
      issues.push("strict_end_call_result_count_not_one");
      endCallSuccess = false;
    } else {
      endCallSuccess = strictEndCallSuccess(projection.end_call_results[0]);
      if (!endCallSuccess) issues.push("strict_system_end_call_not_successful");
    }
  }

  const warnings = [];
  if (projection.status === "done" && !safeTerminationReason(projection.termination_reason)) {
    warnings.push("termination_reason_missing");
  }
  return {
    scenario_id: target.scenario_id,
    conversation_ref: target.conversation_ref,
    conversation_status: projection.status,
    termination_reason: safeTerminationReason(projection.termination_reason),
    end_call_expected: target.end_call_expected,
    end_call_result_count: projection.end_call_results.length,
    strict_end_call_success: endCallSuccess,
    poll_count: pollCount,
    verified: issues.length === 0,
    issues,
    warnings,
  };
}

export function pollingTimeoutResult(target, projection, pollCount) {
  return {
    scenario_id: target.scenario_id,
    conversation_ref: target.conversation_ref,
    conversation_status: projection?.status ?? null,
    termination_reason: safeTerminationReason(projection?.termination_reason),
    end_call_expected: target.end_call_expected,
    end_call_result_count: projection?.end_call_results?.length ?? 0,
    strict_end_call_success: target.end_call_expected ? false : null,
    poll_count: pollCount,
    verified: false,
    issues: ["conversation_polling_timeout"],
    warnings: [],
  };
}

export function remoteReadFailureResult(target, error, pollCount) {
  return {
    scenario_id: target.scenario_id,
    conversation_ref: target.conversation_ref,
    conversation_status: null,
    termination_reason: null,
    end_call_expected: target.end_call_expected,
    end_call_result_count: 0,
    strict_end_call_success: target.end_call_expected ? false : null,
    poll_count: pollCount,
    verified: false,
    issues: ["remote_conversation_read_failed"],
    warnings: [],
    error: redactPostCallError(error),
  };
}

export function summarizePostCallResults(results) {
  const verified = results.filter((result) => result.verified).length;
  const terminal = results.filter((result) => result.end_call_expected);
  return {
    selected_scenario_count: results.length,
    terminal_scenario_count: terminal.length,
    verified_count: verified,
    failed_count: results.length - verified,
    strict_end_call_verified_count: terminal.filter(
      (result) => result.strict_end_call_success === true && result.verified,
    ).length,
  };
}

export function redactPostCallError(error) {
  const value = error instanceof Error ? error.message : String(error ?? "unknown_error");
  return value
    .replace(/\bconv_[A-Za-z0-9_-]+\b/gu, "conv_[redacted]")
    .replace(
      /(xi-api-key|authorization|api[_-]?key|secret|access[_-]?token|refresh[_-]?token|token)["'\s:=]+[^,"'\s}]+/giu,
      "$1=[redacted]",
    )
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .slice(0, 500);
}

export function postCallVerifierUsage() {
  return [
    "Usage:",
    "  npm run agent:post-call-verify -- --input=<report-or-result.json> --scenario-ids=A07,I02 [--live]",
    "",
    "Options:",
    "  --live                    Autorise explicitement les lectures OAuth distantes.",
    "  --max-polls=<1..120>       Nombre maximal de lectures par conversation (défaut: 30).",
    "  --poll-interval-ms=<ms>    Délai borné entre lectures, de 250 à 10000 ms (défaut: 2000).",
    "  --help                     Affiche cette aide.",
    "",
    "Sans --live, la commande produit uniquement un plan assaini et ne contacte pas ElevenLabs.",
  ].join("\n");
}
