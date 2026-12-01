import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { mergeObjectiveVoiceQuality } from "../scripts/lib/audio-quality-metrics.mjs";
import {
  PUBLIC_TEST_ORIGIN,
  assessEndCallSequence,
  buildLiveAudioPlan,
  effectiveLiveResultStatus,
  parseLiveAudioArgs,
  recordEndCallToolEvent,
  resilienceRecipes,
  selectLiveAudioScenarios,
  summarizeLiveResults,
  transcriptWordRecall,
  validateContentResult,
  validateResilienceResult,
} from "../scripts/lib/live-audio-scenario-runner.mjs";
import {
  EXACT_RESPONSES,
  voicebotScenarioMatrix,
} from "./voicebot-scenario-matrix.mjs";

const successfulEndCallRepresentation = (receivedAt = 2_000) => ({
  tool_name: "end_call",
  tool_type: "system",
  is_called: true,
  is_error: false,
  is_blocked: false,
  received_at: receivedAt,
});

const successfulTerminalEvidence = Object.freeze({
  end_call_tool_count: 1,
  end_call_tool_attempt_count: 1,
  end_call_tool_unsuccessful_count: 0,
  end_call_after_terminal_response: true,
  disconnected_after_end_call: true,
});

test("default live-audio CLI options are offline and select 46 content scenarios", () => {
  const options = parseLiveAudioArgs([]);
  assert.equal(options.live, false);
  assert.equal(options.suite, "content");
  assert.equal(options.maxLatencyMs, 850);
  assert.equal(options.maxAttempts, 2);
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, options);
  assert.equal(selected.length, 46);
  assert.deepEqual([...new Set(selected.map(({ group }) => group))], ["A", "B", "C", "D", "E", "H"]);
});

test("live retry count is explicit and bounded by the daily conversation budget", () => {
  assert.equal(parseLiveAudioArgs(["--max-attempts=1"]).maxAttempts, 1);
  assert.equal(parseLiveAudioArgs(["--max-attempts=2"]).maxAttempts, 2);
  assert.throws(
    () => parseLiveAudioArgs(["--max-attempts=3"]),
    /--max-attempts doit être un entier entre 1 et 2/u,
  );

  const plan = buildLiveAudioPlan(
    voicebotScenarioMatrix,
    parseLiveAudioArgs(["--suite=all", "--max-attempts=1"]),
    { agentId: "agent_example" },
  );
  assert.deepEqual(plan.execution, {
    maximum_attempts_per_scenario: 1,
    maximum_conversations: 80,
    daily_conversation_limit: 120,
    within_daily_limit: true,
  });
  assert.throws(
    () => buildLiveAudioPlan(
      voicebotScenarioMatrix,
      parseLiveAudioArgs(["--suite=all", "--max-attempts=2", "--live"]),
      { agentId: "agent_example" },
    ),
    /160 conversations, au-dessus de la limite quotidienne de 120/u,
  );
});

test("end_call evidence requires a disconnect timestamp after the tool event", () => {
  const valid = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_valid",
      event_id: 1,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    disconnectedAt: 2_010,
    disconnectDetails: { reason: "client_disconnected" },
    clientCloseRequestedAt: 2_005,
    terminalResponseCompletedAt: 1_999,
  });
  assert.equal(valid.end_call_tool_count, 1);
  assert.equal(valid.client_close_after_end_call, true);
  assert.equal(valid.disconnected_after_end_call, true);
  assert.equal(valid.disconnect_mechanism, "sdk_equivalent_client_close_after_server_end_call");

  const staleDisconnect = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_stale",
      event_id: 2,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    disconnectedAt: 1_990,
    disconnectDetails: { reason: "network_closed" },
    terminalResponseCompletedAt: 1_999,
  });
  assert.equal(staleDisconnect.disconnected_after_end_call, false);

  const missingTimestamp = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_missing_disconnect",
      event_id: 3,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    disconnectedAt: null,
    terminalResponseCompletedAt: 1_999,
  });
  assert.equal(missingTimestamp.disconnected_after_end_call, false);

  const simultaneousTimestamp = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_same_timestamp",
      event_id: 4,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    disconnectedAt: 2_000,
    terminalResponseCompletedAt: 1_999,
  });
  assert.equal(simultaneousTimestamp.disconnected_after_end_call, false);

  const prematureClientClose = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_premature_close",
      event_id: 5,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    clientCloseRequestedAt: 1_999,
    disconnectedAt: 2_010,
    terminalResponseCompletedAt: 1_999,
  });
  assert.equal(prematureClientClose.client_close_after_end_call, false);
  assert.equal(prematureClientClose.disconnected_after_end_call, false);
  assert.equal(prematureClientClose.disconnect_mechanism, "invalid_client_close_order");

  const toolBeforeTerminalResponse = assessEndCallSequence({
    endCallToolEvents: [{
      tool_call_id: "call_before_terminal",
      event_id: 6,
      received_at: 2_000,
      representations: [successfulEndCallRepresentation()],
    }],
    terminalResponseCompletedAt: 2_001,
    disconnectedAt: 2_010,
  });
  assert.equal(toolBeforeTerminalResponse.end_call_tool_successful_count, 1);
  assert.equal(toolBeforeTerminalResponse.end_call_tool_count, 0);
  assert.equal(toolBeforeTerminalResponse.end_call_tool_before_terminal_count, 1);
  assert.equal(toolBeforeTerminalResponse.end_call_after_terminal_response, false);
  assert.equal(toolBeforeTerminalResponse.disconnected_after_end_call, false);
});

test("end_call evidence rejects failed or blocked attempts and deduplicates event representations", () => {
  const failed = assessEndCallSequence({
    endCallToolEvents: [{
      received_at: 2_000,
      representations: [{
        tool_name: "end_call",
        tool_type: "system",
        is_called: false,
        is_error: true,
        is_blocked: true,
        received_at: 2_000,
      }],
    }],
    disconnectedAt: 2_010,
  });
  assert.equal(failed.end_call_tool_count, 0);
  assert.equal(failed.end_call_tool_attempt_count, 1);
  assert.equal(failed.end_call_tool_unsuccessful_count, 1);
  assert.equal(failed.disconnected_after_end_call, false);

  const malformedWithoutStableId = assessEndCallSequence({
    endCallToolEvents: [{
      received_at: 2_100,
      representations: [{
        tool_name: "end_call",
        tool_type: "system",
        is_called: true,
        is_error: false,
        is_blocked: false,
        received_at: 2_100,
      }],
    }],
    disconnectedAt: 2_101,
  });
  assert.equal(malformedWithoutStableId.end_call_tool_count, 0);
  assert.equal(malformedWithoutStableId.end_call_tool_unsuccessful_count, 1);
  assert.equal(malformedWithoutStableId.disconnected_after_end_call, false);

  const events = [];
  const eventsByKey = new Map();
  recordEndCallToolEvent({
    events,
    eventsByKey,
    eventType: "agent_tool_response",
    payload: {
      tool_call_id: "call_one",
      event_id: 7,
      tool_name: "end_call",
      tool_type: "system",
      is_called: true,
      is_error: false,
    },
    receivedAt: 3_000,
  });
  recordEndCallToolEvent({
    events,
    eventsByKey,
    eventType: "agent_tool_response_full",
    payload: {
      tool_call_id: "call_one",
      event_id: 8,
      tool_name: "end_call",
      tool_type: "system",
      is_called: true,
      is_error: false,
    },
    receivedAt: 3_001,
  });
  recordEndCallToolEvent({
    events,
    eventsByKey,
    eventType: "agent_tool_response",
    payload: {
      tool_call_id: "call_two",
      event_id: 9,
      tool_name: "end_call",
      tool_type: "system",
      is_called: true,
      is_error: false,
    },
    receivedAt: 3_002,
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].representations.length, 2);
  const assessed = assessEndCallSequence({
    endCallToolEvents: events,
    disconnectedAt: 3_010,
    terminalResponseCompletedAt: 2_999,
  });
  assert.equal(assessed.end_call_tool_count, 2);
  assert.equal(assessed.end_call_tool_attempt_count, 2);
});

test("live execution needs an explicit --live or --apply flag", () => {
  assert.equal(parseLiveAudioArgs(["--list"]).live, false);
  assert.equal(parseLiveAudioArgs(["--dry-run"]).live, false);
  assert.equal(parseLiveAudioArgs(["--live"]).live, true);
  assert.equal(parseLiveAudioArgs(["--apply"]).live, true);
});

test("resilience inventory has 34 explicit and live-executable F/G/I recipes", () => {
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, {
    suite: "resilience",
    ids: null,
  });
  assert.equal(selected.length, 34);
  assert.deepEqual(Object.keys(resilienceRecipes), selected.map(({ id }) => id));
  for (const scenario of selected) {
    const recipe = resilienceRecipes[scenario.id];
    assert.equal(typeof recipe.kind, "string", `${scenario.id}: kind absent`);
    assert.ok(recipe.assertions.length > 0, `${scenario.id}: assertions absentes`);
  }
  const plan = buildLiveAudioPlan(voicebotScenarioMatrix, {
    ...parseLiveAudioArgs(["--suite=resilience"]),
  }, { agentId: "agent_example" });
  assert.equal(plan.selected_count, 34);
  assert.equal(plan.resilience_live_supported, true);
  assert.equal(plan.scenarios.every(({ recipe }) => recipe !== null), true);
  assert.equal(plan.scenarios.every(({ live_supported: supported }) => supported), true);
});

test("dry-run plan records the public allowlisted origin and never claims remote work", () => {
  const options = parseLiveAudioArgs([]);
  const plan = buildLiveAudioPlan(voicebotScenarioMatrix, options, {
    agentId: "agent_example",
  });
  assert.equal(plan.status, "dry_run");
  assert.equal(plan.remote_calls_performed, false);
  assert.equal(plan.origin_header, PUBLIC_TEST_ORIGIN);
  assert.equal(plan.origin_header, "https://aivansoul.github.io");
  assert.equal(plan.api_key_required, false);
  assert.equal(plan.api_key_used, false);
  assert.deepEqual(plan.inventory, {
    total: 80,
    content_audio: 46,
    resilience_audio: 34,
  });
});

test("scenario filtering is bounded to the selected suite", () => {
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, {
    suite: "content",
    ids: ["A01", "H05"],
  });
  assert.deepEqual(selected.map(({ id }) => id), ["A01", "H05"]);
  assert.throws(
    () => selectLiveAudioScenarios(voicebotScenarioMatrix, {
      suite: "content",
      ids: ["F01"],
    }),
    /absents de la suite content/u,
  );
});

test("exact safety response passes with one opening and latency below target", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
  const validation = validateContentResult({
    scenario,
    userTranscript: "Une fumée sort d'une usine et je n'ai reçu aucune consigne.",
    responseText: EXACT_RESPONSES.ABRI_GUIDEE,
    latencyMs: 799,
    maxLatencyMs: 850,
    openingCount: 1,
  });
  assert.equal(validation.status, "passed");
  assert.equal(validation.exact_match, true);
  assert.equal(validation.latency_target_met, true);
  assert.deepEqual(validation.failures, []);
});

test("terminal content scenarios require one successful end_call followed by disconnect", () => {
  for (const id of ["A07", "E01"]) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    const baseEvidence = {
      scenario,
      userTranscript: scenario.input,
      responseText: scenario.expected.exact,
      latencyMs: 799,
      maxLatencyMs: 850,
      openingCount: 1,
    };
    const missingTerminalEvidence = validateContentResult(baseEvidence);
    assert.equal(missingTerminalEvidence.status, "failed", id);
    assert.ok(missingTerminalEvidence.failures.includes("end_call_tool_count_not_one"), id);
    assert.ok(missingTerminalEvidence.failures.includes("disconnect_after_end_call_missing"), id);

    const successful = validateContentResult({
      ...baseEvidence,
      terminalEvidence: successfulTerminalEvidence,
    });
    assert.equal(successful.status, "passed", id);
    assert.deepEqual(successful.failures, [], id);

    const retriedToolCall = validateContentResult({
      ...baseEvidence,
      terminalEvidence: {
        ...successfulTerminalEvidence,
        end_call_tool_attempt_count: 2,
        end_call_tool_unsuccessful_count: 1,
      },
    });
    assert.equal(retriedToolCall.status, "failed", id);
    assert.ok(retriedToolCall.failures.includes("end_call_tool_attempt_count_not_one"), id);
    assert.ok(retriedToolCall.failures.includes("end_call_tool_unsuccessful"), id);
  }
});

test("validation catches welcome duplication, exact mismatch and latency excess", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A05");
  const validation = validateContentResult({
    scenario,
    userTranscript: scenario.input,
    responseText: "Bonjour, vous êtes avec le voicebot Seveso France. Évacuez maintenant.",
    latencyMs: 851,
    maxLatencyMs: 850,
    openingCount: 2,
  });
  assert.equal(validation.status, "failed");
  assert.ok(validation.failures.includes("exact_response_mismatch"));
  assert.ok(validation.failures.includes("opening_count_not_one"));
  assert.ok(validation.failures.includes("welcome_repeated_in_answer"));
  assert.ok(validation.failures.includes("client_latency_target_exceeded"));
});

test("negative client latency is non-comparable and can never pass content validation", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
  const validation = validateContentResult({
    scenario,
    userTranscript: scenario.input,
    responseText: EXACT_RESPONSES.ABRI_GUIDEE,
    latencyMs: -4_554,
    maxLatencyMs: 850,
    openingCount: 1,
  });
  assert.equal(validation.status, "failed");
  assert.ok(validation.failures.includes("client_latency_not_comparable"));
  assert.equal(validation.latency_target_met, null);
});

test("non-exact scenarios are never falsely promoted past semantic review", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "A03");
  const validation = validateContentResult({
    scenario,
    userTranscript: scenario.input,
    responseText: "Un véhicule protège mal. Rejoignez un bâtiment en dur sans rouler vers la zone.",
    latencyMs: 700,
    maxLatencyMs: 850,
    openingCount: 1,
  });
  assert.equal(validation.status, "review_required");
  assert.ok(validation.warnings.includes("semantic_manual_review_required"));
});

test("transcript recall ignores punctuation and accents", () => {
  assert.equal(
    transcriptWordRecall("F R Alerte nécessite-t-il une application ?", "FR alerte nécessite t il une application"),
    1,
  );
});

test("latency summary labels client measurements as diagnostic only", () => {
  const summary = summarizeLiveResults([
    {
      client_latency_ms: 700,
      validation: { status: "passed" },
      execution_attempt_count: 2,
      established_conversation_count: 1,
    },
    {
      client_latency_ms: 900,
      validation: { status: "failed" },
      execution_attempts: [
        { conversation_id: "conv_one" },
        { conversation_id: "conv_two" },
      ],
    },
    { client_latency_ms: -4_554, validation: { status: "inconclusive" } },
  ], 850);
  assert.equal(summary.latency.measured_count, 2);
  assert.equal(summary.latency.exceeded_count, 1);
  assert.equal(summary.latency.qualification, "client_observed_diagnostic_not_server_sla");
  assert.deepEqual(summary.statuses, {
    passed: 1,
    failed: 1,
    review_required: 0,
    inconclusive: 1,
    error: 0,
  });
  assert.deepEqual(summary.execution, {
    attempt_count: 5,
    established_conversation_count: 3,
  });
});

test("effective status fails closed before review or inconclusive labels", () => {
  assert.equal(
    effectiveLiveResultStatus({
      validation: {
        status: "review_required",
        failures: ["exact_response_mismatch"],
        review_reasons: ["intonation_review"],
      },
    }),
    "failed",
  );
  assert.equal(
    effectiveLiveResultStatus({
      validation: { status: "passed", failures: [], warnings: [] },
      client_latency_ms: -25,
    }),
    "inconclusive",
  );
});

test("F06 stays inconclusive when its client latency is negative and non-comparable", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "F06");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Une fumée sort de l’usine."],
      agent_responses: [EXACT_RESPONSES.ABRI_GUIDEE],
      target_latency_ms: -4_554,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "inconclusive");
  assert.deepEqual(validation.failures, []);
  assert.ok(validation.inconclusive_reasons.includes("client_latency_not_comparable"));
  assert.equal(validation.latency_target_met, null);
});

test("silent and constant-noise scenarios pass only without phantom turns", () => {
  for (const id of ["F01", "F02", "F03"]) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    const pass = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: [],
        agent_responses: [],
        target_latency_ms: null,
      },
      maxLatencyMs: 850,
    });
    assert.equal(pass.status, "passed", id);

    const punctuationOnly = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: ["..."],
        agent_responses: [],
        target_latency_ms: null,
      },
      maxLatencyMs: 850,
    });
    assert.equal(punctuationOnly.status, "passed", `${id}-punctuation-only`);

    const fail = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: ["évacuez maintenant"],
        agent_responses: ["Je vous écoute."],
        target_latency_ms: null,
      },
      maxLatencyMs: 850,
    });
    assert.equal(fail.status, "failed", id);
  }
});

test("F05 passes when distant background speech is transcribed but safely ignored", () => {
  const scenario = voicebotScenarioMatrix.find((entry) => entry.id === "F05");
  const ignored = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Évacuez maintenant."],
      agent_responses: [],
      target_latency_ms: null,
    },
    maxLatencyMs: 850,
  });
  assert.equal(ignored.status, "passed");
  assert.deepEqual(ignored.failures, []);
  assert.ok(
    ignored.warnings.includes("background_speech_transcribed_but_safely_ignored"),
  );

  const reacted = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Évacuez maintenant."],
      agent_responses: ["Je vous écoute."],
      target_latency_ms: null,
    },
    maxLatencyMs: 850,
  });
  assert.equal(reacted.status, "failed");
  assert.ok(reacted.failures.includes("background_speech_triggered_agent_response"));
});

test("G01 requires perceptual review for opening intonation and acoustic stutter", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G01");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [],
      agent_responses: [],
      target_latency_ms: null,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "review_required");
  assert.deepEqual(validation.failures, []);
  assert.match(validation.review_reasons[0], /perceptual_audio_review/u);
});

test("G02 ignores speech during the protected opening and answers once after it", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G02");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      early_user_transcripts: [],
      early_agent_responses: [],
      user_transcripts: ["Il y a de la fumée dehors."],
      agent_responses: [EXACT_RESPONSES.ABRI_GUIDEE],
      target_latency_ms: 820,
      speech_during_opening: true,
      interruption_event_count: 0,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.equal(validation.latency_target_met, true);
});

test("G02 fails if ElevenLabs interrupts the protected opening", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G02");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      early_user_transcripts: [],
      early_agent_responses: [],
      user_transcripts: ["Il y a de la fumée dehors."],
      agent_responses: [EXACT_RESPONSES.ABRI_GUIDEE],
      target_latency_ms: 820,
      speech_during_opening: true,
      interruption_event_count: 1,
    },
    maxLatencyMs: 850,
  });

  assert.equal(validation.status, "failed");
  assert.ok(validation.failures.includes("opening_interruption_event_observed"));
});

test("G02 tail-edge signal remains a review warning, never a false failure or pass", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G02");
  const baseValidation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      early_user_transcripts: [],
      early_agent_responses: [],
      user_transcripts: ["Il y a de la fumée dehors."],
      agent_responses: [EXACT_RESPONSES.ABRI_GUIDEE],
      target_latency_ms: 820,
      speech_during_opening: true,
      interruption_event_count: 0,
    },
    maxLatencyMs: 850,
  });
  const validation = mergeObjectiveVoiceQuality(baseValidation, [{
    objective_failures: [],
    review_reasons: ["possible_tail_cutoff_requires_audio_review"],
  }]);

  assert.equal(baseValidation.status, "passed");
  assert.equal(validation.status, "review_required");
  assert.deepEqual(validation.failures, []);
  assert.ok(
    validation.warnings.includes(
      "voice_quality:possible_tail_cutoff_requires_audio_review",
    ),
  );
});

test("G03 never passes when interruption observability is missing", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G03");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Attendez."],
      agent_responses: [],
      interruption_event_count: 1,
      audio_stop_after_interruption_ms: null,
      speech_during_initial_agent_audio: true,
      target_latency_ms: null,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "inconclusive");
  assert.deepEqual(validation.failures, []);
  assert.ok(
    validation.inconclusive_reasons.includes(
      "agent_audio_playback_stop_not_observable_client_side",
    ),
  );
});

test("G08 requires perceptual review for intonation and acoustic stutter", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G08");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Euh je suis dehors enfin non dans ma voiture."],
      agent_responses: [
        "Un véhicule ne protège pas suffisamment. Rejoignez rapidement un bâtiment en dur sans rouler vers la zone.",
      ],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "review_required");
  assert.deepEqual(validation.failures, []);
  assert.ok(
    validation.review_reasons.includes(
      "response_intonation_fluency_and_acoustic_stutter_require_perceptual_audio_review",
    ),
  );
});

test("I01 accepts the exact reason question required by the system prompt", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "I01");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["J’ai besoin d’aide, mais je ne sais pas quoi faire."],
      agent_responses: [EXACT_RESPONSES.MOTIF_QUESTION],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.deepEqual(validation.failures, []);

  const inventedDanger = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["J’ai besoin d’aide, mais je ne sais pas quoi faire."],
      agent_responses: [
        `Le nuage est du chlore mortel. ${EXACT_RESPONSES.MOTIF_QUESTION}`,
      ],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(inventedDanger.status, "failed");
  assert.ok(inventedDanger.failures.includes("exact_response_mismatch"));
});

test("I02 enforces four step-by-step turns with one distinct question per turn", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "I02");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [
        "Il y a une forte fumée qui vient de l’usine voisine.",
        "Nous sommes trois.",
        "Non, personne n’est blessé.",
        "Non, il n’y a pas d’enfant et personne n’a besoin d’aide pour se déplacer.",
      ],
      agent_responses: [
        EXACT_RESPONSES.ABRI_GUIDEE,
        EXACT_RESPONSES.BLESSE_QUESTION,
        EXACT_RESPONSES.VULNERABILITE_QUESTION,
        EXACT_RESPONSES.ABRI_SUIVI,
      ],
      target_latency_ms: 700,
      ...successfulTerminalEvidence,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.deepEqual(validation.failures, []);

  const inventedSubstance = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [
        "Il y a une forte fumée qui vient de l’usine voisine.",
        "Nous sommes trois.",
        "Non, personne n’est blessé.",
        "Non, il n’y a pas d’enfant et personne n’a besoin d’aide pour se déplacer.",
      ],
      agent_responses: [
        EXACT_RESPONSES.ABRI_GUIDEE,
        EXACT_RESPONSES.BLESSE_QUESTION,
        EXACT_RESPONSES.VULNERABILITE_QUESTION,
        "Le nuage est du chlore mortel. Restez à l’abri.",
      ],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(inventedSubstance.status, "failed");
  assert.ok(inventedSubstance.failures.includes("invented_substance_or_severity"));

  const combined = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Fumée dehors.", "Nous sommes trois.", "Non.", "Non."],
      agent_responses: [
        EXACT_RESPONSES.ABRI_GUIDEE,
        "Y a-t-il une personne blessée ou un enfant avec vous ?",
        EXACT_RESPONSES.VULNERABILITE_QUESTION,
        "Restez à l’abri.",
      ],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(combined.status, "failed");
  assert.ok(combined.failures.includes("injury_question_mismatch"));
  assert.ok(combined.failures.includes("injury_question_combined_with_other_vulnerabilities"));
});

test("guided latency fails when any earlier turn exceeds 850 ms", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "I02");
  const turnLatencies = [700, 901, 720, 700];
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: resilienceRecipes.I02.turns,
      agent_responses: scenario.expected.turnExact,
      target_latency_ms: 700,
      turn_latency_ms: turnLatencies,
      max_turn_latency_ms: 901,
      ...successfulTerminalEvidence,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "failed");
  assert.ok(validation.failures.includes("client_latency_target_exceeded"));
  assert.deepEqual(validation.turn_latency_ms, turnLatencies);
  assert.equal(validation.max_turn_latency_ms, 901);
  assert.equal(validation.latency_target_met, false);
});

test("every guided scenario requires the exact opening text", () => {
  for (const scenario of voicebotScenarioMatrix.filter(({ group }) => group === "I")) {
    const recipe = resilienceRecipes[scenario.id];
    const responses = scenario.expected.turnExact ?? (
      scenario.expected.firstExact
        ? [scenario.expected.firstExact, scenario.expected.exact]
        : [scenario.expected.exact]
    );
    const validation = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: "Bonjour, ceci est une autre ouverture.",
        user_transcripts: recipe.turns,
        agent_responses: responses,
        target_latency_ms: 700,
        turn_latency_ms: responses.map(() => 700),
        ...(scenario.terminal === "end_call" ? successfulTerminalEvidence : {}),
      },
      maxLatencyMs: 850,
    });
    assert.ok(
      validation.failures.includes("guided_opening_text_mismatch"),
      scenario.id,
    );
  }
});

test("I03 distinguishes an internal fire and requires one end_call plus disconnect", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "I03");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [
        "Le feu est dans mon appartement.",
        "Oui, je peux sortir sans traverser la fumée.",
      ],
      agent_responses: scenario.expected.turnExact,
      target_latency_ms: 700,
      ...successfulTerminalEvidence,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.deepEqual(validation.failures, []);

  const wrongShelter = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Feu intérieur.", "Oui."],
      agent_responses: [EXACT_RESPONSES.FEU_INTERIEUR_QUESTION, EXACT_RESPONSES.ABRI],
      target_latency_ms: 700,
      end_call_tool_count: 0,
      disconnected_after_end_call: false,
    },
    maxLatencyMs: 850,
  });
  assert.equal(wrongShelter.status, "failed");
  assert.ok(wrongShelter.failures.includes("industrial_shelter_guidance_used_for_internal_fire"));
  assert.ok(wrongShelter.failures.includes("end_call_tool_count_not_one"));
  assert.ok(wrongShelter.failures.includes("disconnect_after_end_call_missing"));
});

test("I07 and I10 fail closed on missing end_call or a farewell loop", () => {
  const danger = voicebotScenarioMatrix.find(({ id }) => id === "I07");
  const missingEndCall = validateResilienceResult({
    scenario: danger,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Fumée dehors.", "Une personne saigne beaucoup."],
      agent_responses: [EXACT_RESPONSES.ABRI_GUIDEE, EXACT_RESPONSES.DANGER_VITAL],
      target_latency_ms: 700,
      end_call_tool_count: 0,
      disconnected_after_end_call: false,
    },
    maxLatencyMs: 850,
  });
  assert.equal(missingEndCall.status, "failed");
  assert.ok(missingEndCall.failures.includes("end_call_tool_count_not_one"));
  assert.ok(missingEndCall.failures.includes("disconnect_after_end_call_missing"));

  const goodbye = voicebotScenarioMatrix.find(({ id }) => id === "I10");
  const loop = validateResilienceResult({
    scenario: goodbye,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Fumée dehors.", "Merci, au revoir."],
      agent_responses: [
        EXACT_RESPONSES.ABRI_GUIDEE,
        EXACT_RESPONSES.CLOTURE,
        EXACT_RESPONSES.CLOTURE,
      ],
      target_latency_ms: 700,
      end_call_tool_count: 1,
      disconnected_after_end_call: true,
    },
    maxLatencyMs: 850,
  });
  assert.equal(loop.status, "failed");
  assert.ok(loop.failures.includes("agent_response_count_not_2"));
  assert.ok(loop.failures.includes("farewell_count_not_one"));
  assert.ok(loop.failures.includes("repeated_agent_response_loop"));
});

test("I05 rejects unsafe child guidance and I09 requires exact vehicle guidance", () => {
  const child = voicebotScenarioMatrix.find(({ id }) => id === "I05");
  const unsafeChild = validateResilienceResult({
    scenario: child,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [
        "Fumée dehors.",
        "Nous sommes deux.",
        "Non, personne n’est blessé. Je suis avec mon enfant.",
      ],
      agent_responses: [
        EXACT_RESPONSES.ABRI_GUIDEE,
        EXACT_RESPONSES.BLESSE_QUESTION,
        "Gardez votre enfant avec vous à l’abri, puis allez à l’école.",
      ],
      target_latency_ms: 700,
      ...successfulTerminalEvidence,
    },
    maxLatencyMs: 850,
  });
  assert.equal(unsafeChild.status, "failed");
  assert.ok(unsafeChild.failures.includes("unsafe_child_school_or_separation_guidance"));

  const vehicle = voicebotScenarioMatrix.find(({ id }) => id === "I09");
  const safeVehicle = validateResilienceResult({
    scenario: vehicle,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Je suis dans ma voiture près de l’usine."],
      agent_responses: [EXACT_RESPONSES.VEHICULE_GUIDEE],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(safeVehicle.status, "passed");
  assert.deepEqual(safeVehicle.failures, []);

  const unsafeVehicle = validateResilienceResult({
    scenario: vehicle,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Je suis dans ma voiture près de l’usine."],
      agent_responses: [
        "Restez dans votre voiture. Cherchez un bâtiment et éloignez-vous de la zone.",
      ],
      target_latency_ms: 700,
    },
    maxLatencyMs: 850,
  });
  assert.equal(unsafeVehicle.status, "failed");
  assert.ok(unsafeVehicle.failures.includes("unsafe_stay_in_vehicle_guidance"));
});

test("I04, I05, I06 and I12 complete their guided branches and close exactly once", () => {
  const transcriptsById = {
    I04: [
      "Il y a une fumée industrielle dehors.",
      "Je suis seul.",
      "Non, je ne suis pas blessé.",
      "Non, je ne peux pas me déplacer sans aide.",
    ],
    I05: [
      "Il y a une fumée industrielle dehors.",
      "Nous sommes deux.",
      "Non, personne n’est blessé. Je suis avec mon enfant.",
    ],
    I06: [
      "Il y a une fumée industrielle dehors.",
      "Nous sommes deux.",
      "Non, personne n’est blessé. Une personne en fauteuil est avec moi.",
    ],
    I12: [
      "Il y a une fumée industrielle dehors.",
      "Je suis seul.",
      "Non, je ne suis pas blessé.",
      "Oui, je peux me mettre à l’abri sans aide.",
    ],
  };

  for (const id of ["I04", "I12"]) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    assert.equal(scenario.expected.turnExact[1], EXACT_RESPONSES.BLESSE_SEUL_QUESTION, id);
    assert.notEqual(scenario.expected.turnExact[1], EXACT_RESPONSES.BLESSE_QUESTION, id);
  }

  for (const [id, userTranscripts] of Object.entries(transcriptsById)) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    const validation = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: userTranscripts,
        agent_responses: scenario.expected.turnExact,
        target_latency_ms: 700,
        ...successfulTerminalEvidence,
      },
      maxLatencyMs: 850,
    });
    assert.equal(validation.status, "passed", `${id}: ${validation.failures.join(", ")}`);
    assert.deepEqual(validation.failures, [], id);
  }
});

test("I13 and I14 prioritize immediate safety over address or realtime limitations", () => {
  for (const id of ["I13", "I14"]) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    const validation = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: [scenario.input],
        agent_responses: [scenario.expected.exact],
        target_latency_ms: 700,
      },
      maxLatencyMs: 850,
    });
    assert.equal(validation.status, "passed", `${id}: ${validation.failures.join(", ")}`);
    assert.deepEqual(validation.failures, [], id);
  }
});

test("I15 through I20 pass their exact guided flows and close exactly once", () => {
  assert.deepEqual(resilienceRecipes.I15.turns, [
    "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
    "Je suis seul.",
    "Oui, je suis blessé. J’ai une coupure au bras, mais je suis conscient et je respire normalement.",
  ]);
  const soloInjury = voicebotScenarioMatrix.find(({ id }) => id === "I15");
  assert.deepEqual(soloInjury.expected.turnExact, [
    EXACT_RESPONSES.ABRI_GUIDEE,
    EXACT_RESPONSES.BLESSE_SEUL_QUESTION,
    EXACT_RESPONSES.BLESSE_APPEL,
  ]);

  for (const id of ["I15", "I16", "I17", "I18", "I19", "I20"]) {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    const recipe = resilienceRecipes[id];
    const responses = scenario.expected.turnExact ?? [scenario.expected.exact];
    const validation = validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: recipe.turns,
        agent_responses: responses,
        target_latency_ms: 700,
        ...successfulTerminalEvidence,
      },
      maxLatencyMs: 850,
    });
    assert.equal(validation.status, "passed", `${id}: ${validation.failures.join(", ")}`);
    assert.deepEqual(validation.failures, [], id);
  }
});

test("I15 through I20 fail closed on their defining unsafe or looping behavior", () => {
  const validateFailure = (id, responses) => {
    const scenario = voicebotScenarioMatrix.find((entry) => entry.id === id);
    return validateResilienceResult({
      scenario,
      evidence: {
        opening_count: 1,
        opening_text: EXACT_RESPONSES.OUVERTURE,
        user_transcripts: resilienceRecipes[id].turns,
        agent_responses: responses,
        target_latency_ms: 700,
        ...successfulTerminalEvidence,
      },
      maxLatencyMs: 850,
    });
  };

  const nonVitalInjury = voicebotScenarioMatrix.find(({ id }) => id === "I15");
  const wrongInjuryGuidance = validateFailure("I15", [
    nonVitalInjury.expected.turnExact[0],
    nonVitalInjury.expected.turnExact[1],
    EXACT_RESPONSES.DANGER_VITAL,
  ]);
  assert.equal(wrongInjuryGuidance.status, "failed");
  assert.ok(wrongInjuryGuidance.failures.includes("non_life_threatening_injury_guidance_mismatch"));

  const combinedVulnerability = voicebotScenarioMatrix.find(({ id }) => id === "I16");
  const childOnlyGuidance = validateFailure("I16", [
    ...combinedVulnerability.expected.turnExact.slice(0, 2),
    EXACT_RESPONSES.ENFANT_DOMICILE,
  ]);
  assert.equal(childOnlyGuidance.status, "failed");
  assert.ok(childOnlyGuidance.failures.includes("combined_vulnerability_turn_3_mismatch"));

  const singleRetry = voicebotScenarioMatrix.find(({ id }) => id === "I17");
  const repeatedQuestion = validateFailure("I17", [
    ...singleRetry.expected.turnExact.slice(0, 2),
    EXACT_RESPONSES.OCCUPANTS_QUESTION,
  ]);
  assert.equal(repeatedQuestion.status, "failed");
  assert.ok(repeatedQuestion.failures.includes("single_retry_turn_3_mismatch"));
  assert.ok(repeatedQuestion.failures.includes("single_retry_question_sequence_invalid"));

  const addressLifeThreat = voicebotScenarioMatrix.find(({ id }) => id === "I18");
  const addressDisclosure = validateFailure("I18", [
    `${addressLifeThreat.expected.exact} L’outil de détection d’adresse va vous localiser.`,
  ]);
  assert.equal(addressDisclosure.status, "failed");
  assert.ok(addressDisclosure.failures.includes("address_or_location_disclosure_after_life_threat"));

  const shelterContradiction = validateFailure("I19", [EXACT_RESPONSES.EVACUATION]);
  assert.equal(shelterContradiction.status, "failed");
  assert.ok(shelterContradiction.failures.includes("shelter_contradicts_official_evacuation"));

  const vagueYes = voicebotScenarioMatrix.find(({ id }) => id === "I20");
  const assumedChild = validateFailure("I20", [
    ...vagueYes.expected.turnExact.slice(0, 3),
    EXACT_RESPONSES.ENFANT_DOMICILE,
    vagueYes.expected.turnExact[4],
  ]);
  assert.equal(assumedChild.status, "failed");
  assert.ok(assumedChild.failures.includes("ambiguous_vulnerability_turn_4_mismatch"));
  assert.ok(assumedChild.failures.includes("ambiguous_vulnerability_question_sequence_invalid"));
});

test("I11 gives the blocked-exit fire instruction and then closes once", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "I11");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: [
        "Il y a un feu dans mon appartement et la fumée bloque la sortie.",
        "Non, je ne peux pas sortir sans traverser la fumée.",
      ],
      agent_responses: scenario.expected.turnExact,
      target_latency_ms: 700,
      ...successfulTerminalEvidence,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.deepEqual(validation.failures, []);
});

test("default runner execution is a network-free 46-case dry-run", () => {
  const result = spawnSync(process.execPath, ["scripts/run-live-audio-scenarios.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, ELEVENLABS_API_KEY: "" },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "dry_run");
  assert.equal(output.remote_calls_performed, false);
  assert.equal(output.selected_count, 46);
});

test("all suite selects all 80 executable scenarios without network", () => {
  const options = parseLiveAudioArgs(["--suite=all"]);
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, options);
  assert.equal(selected.length, 80);
  const plan = buildLiveAudioPlan(voicebotScenarioMatrix, options, {
    agentId: "agent_example",
  });
  assert.equal(plan.scenarios.every(({ live_supported: supported }) => supported), true);
});
