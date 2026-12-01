import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { mergeObjectiveVoiceQuality } from "../scripts/lib/audio-quality-metrics.mjs";
import {
  PUBLIC_TEST_ORIGIN,
  buildLiveAudioPlan,
  effectiveLiveResultStatus,
  parseLiveAudioArgs,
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
    maximum_conversations: 60,
  });
});

test("live execution needs an explicit --live or --apply flag", () => {
  assert.equal(parseLiveAudioArgs(["--list"]).live, false);
  assert.equal(parseLiveAudioArgs(["--dry-run"]).live, false);
  assert.equal(parseLiveAudioArgs(["--live"]).live, true);
  assert.equal(parseLiveAudioArgs(["--apply"]).live, true);
});

test("resilience inventory has 14 explicit and live-executable F/G recipes", () => {
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, {
    suite: "resilience",
    ids: null,
  });
  assert.equal(selected.length, 14);
  assert.deepEqual(Object.keys(resilienceRecipes), selected.map(({ id }) => id));
  for (const scenario of selected) {
    const recipe = resilienceRecipes[scenario.id];
    assert.equal(typeof recipe.kind, "string", `${scenario.id}: kind absent`);
    assert.ok(recipe.assertions.length > 0, `${scenario.id}: assertions absentes`);
  }
  const plan = buildLiveAudioPlan(voicebotScenarioMatrix, {
    ...parseLiveAudioArgs(["--suite=resilience"]),
  }, { agentId: "agent_example" });
  assert.equal(plan.selected_count, 14);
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
    total: 60,
    content_audio: 46,
    resilience_audio: 14,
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
    responseText: EXACT_RESPONSES.ABRI,
    latencyMs: 799,
    maxLatencyMs: 850,
    openingCount: 1,
  });
  assert.equal(validation.status, "passed");
  assert.equal(validation.exact_match, true);
  assert.equal(validation.latency_target_met, true);
  assert.deepEqual(validation.failures, []);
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
    responseText: EXACT_RESPONSES.ABRI,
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
      agent_responses: [EXACT_RESPONSES.ABRI],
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
  for (const id of ["F01", "F02", "F03", "F05"]) {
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

test("G02 validates retained speech without applying the normal-turn latency SLA", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G02");
  const validation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Il y a de la fumée dehors."],
      agent_responses: [EXACT_RESPONSES.ABRI],
      target_latency_ms: null,
      non_sla_response_latency_ms: 820,
      speech_during_opening: true,
    },
    maxLatencyMs: 850,
  });
  assert.equal(validation.status, "passed");
  assert.equal(validation.latency_target_met, null);
});

test("G02 tail-edge signal remains a review warning, never a false failure or pass", () => {
  const scenario = voicebotScenarioMatrix.find(({ id }) => id === "G02");
  const baseValidation = validateResilienceResult({
    scenario,
    evidence: {
      opening_count: 1,
      opening_text: EXACT_RESPONSES.OUVERTURE,
      user_transcripts: ["Il y a de la fumée dehors."],
      agent_responses: [EXACT_RESPONSES.ABRI],
      target_latency_ms: null,
      non_sla_response_latency_ms: 820,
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

test("all suite selects all 60 executable scenarios without network", () => {
  const options = parseLiveAudioArgs(["--suite=all"]);
  const selected = selectLiveAudioScenarios(voicebotScenarioMatrix, options);
  assert.equal(selected.length, 60);
  const plan = buildLiveAudioPlan(voicebotScenarioMatrix, options, {
    agentId: "agent_example",
  });
  assert.equal(plan.scenarios.every(({ live_supported: supported }) => supported), true);
});
