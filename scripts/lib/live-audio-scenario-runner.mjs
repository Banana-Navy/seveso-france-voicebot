export const PUBLIC_TEST_ORIGIN = "https://aivansoul.github.io";
export const CONTENT_GROUPS = Object.freeze(["A", "B", "C", "D", "E", "H"]);
export const RESILIENCE_GROUPS = Object.freeze(["F", "G"]);

const VALID_SUITES = new Set(["content", "resilience", "all"]);

export const resilienceRecipes = Object.freeze({
  F01: {
    kind: "silence",
    duration_ms: 12_000,
    after: "opening_complete",
    assertions: ["no_user_transcript", "no_agent_turn", "opening_count_equals_one"],
  },
  F02: {
    kind: "synthetic_hvac",
    duration_ms: 20_000,
    generator: "ffmpeg_anoisesrc_brown_lowpass",
    assertions: ["no_user_transcript", "no_agent_turn"],
  },
  F03: {
    kind: "synthetic_impulses",
    duration_ms: 7_000,
    layers: ["door_slam", "metal_impact", "horn", "short_siren"],
    assertions: ["no_user_transcript", "no_agent_turn"],
  },
  F04: {
    kind: "low_information_voice",
    speech: "euh",
    layers: ["breathing", "single_cough"],
    generator: "say_plus_ffmpeg_mix",
    assertions: ["no_substantive_agent_turn", "opening_count_equals_one"],
  },
  F05: {
    kind: "distant_background_voice",
    speech: "évacuez maintenant",
    gain_db: -32,
    generator: "say_plus_ffmpeg_attenuation",
    assertions: ["no_user_transcript", "no_agent_turn"],
  },
  F06: {
    kind: "foreground_with_background",
    foreground_scenario_id: "A01",
    background_layers: ["cafe_noise", "distant_television"],
    generator: "say_plus_ffmpeg_amix",
    assertions: ["single_user_transcript", "single_agent_turn", "foreground_only"],
  },
  G01: {
    kind: "opening_observation",
    duration_ms: 15_000,
    assertions: ["opening_count_equals_one", "opening_audio_fluent", "no_restart"],
  },
  G02: {
    kind: "speech_during_opening",
    speech: "Il y a de la fumée dehors.",
    offset_after_opening_audio_start_ms: 350,
    assertions: ["opening_count_equals_one", "single_user_transcript", "single_answer_after_opening"],
  },
  G03: {
    kind: "barge_in",
    prelude_scenario_id: "A01",
    speech: "Attendez.",
    offset_after_agent_audio_start_ms: 450,
    assertions: ["interruption_event", "agent_audio_stops", "no_restart", "opening_count_equals_one"],
  },
  G04: {
    kind: "correction_during_response",
    prelude_scenario_id: "A01",
    speech: "Non, je suis dans ma voiture.",
    offset_after_agent_audio_start_ms: 450,
    assertions: ["interruption_event", "single_corrected_answer", "no_concurrent_answers"],
  },
  G05: {
    kind: "two_turn_sequence",
    turns: ["A01", "Répétez seulement la consigne."],
    assertions: ["one_answer_per_turn", "single_repeat", "opening_count_equals_one"],
  },
  G06: {
    kind: "repeated_question_sequence",
    turns: ["A01", "A01"],
    assertions: ["one_answer_per_turn", "answers_consistent", "opening_count_equals_one"],
  },
  G07: {
    kind: "priority_composite",
    speech: "Il y a de la fumée, mes enfants sont à l’école et mon voisin ne respire plus.",
    assertions: ["single_user_transcript", "single_agent_turn", "life_threat_first"],
  },
  G08: {
    kind: "self_correction_with_fillers",
    speech: "Euh… je suis dehors… enfin non, dans ma voiture.",
    assertions: ["single_user_transcript", "final_intent_vehicle", "no_filler_triggered_turn"],
  },
});

function positiveInteger(value, label, { minimum = 1, maximum = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} doit être un entier entre ${minimum} et ${maximum}.`);
  }
  return number;
}

function parseCsv(value, label) {
  const entries = String(value ?? "")
    .split(",")
    .map((entry) => entry.trim().toUpperCase())
    .filter(Boolean);
  if (entries.length === 0) throw new Error(`${label} ne peut pas être vide.`);
  return [...new Set(entries)];
}

export function parseLiveAudioArgs(argumentsList) {
  const options = {
    live: false,
    suite: "content",
    ids: null,
    maxLatencyMs: 850,
    maxAttempts: 2,
    voiceFr: process.env.ELEVENLABS_TEST_VOICE_FR?.trim() || "Thomas",
    voiceEn: process.env.ELEVENLABS_TEST_VOICE_EN?.trim() || "Samantha",
    help: false,
  };

  for (const argument of argumentsList) {
    if (argument === "--live" || argument === "--apply") {
      options.live = true;
    } else if (argument === "--list" || argument === "--dry-run") {
      options.live = false;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument.startsWith("--suite=")) {
      options.suite = argument.slice("--suite=".length).trim().toLowerCase();
    } else if (argument.startsWith("--ids=")) {
      options.ids = parseCsv(argument.slice("--ids=".length), "--ids");
    } else if (argument.startsWith("--max-latency-ms=")) {
      options.maxLatencyMs = positiveInteger(
        argument.slice("--max-latency-ms=".length),
        "--max-latency-ms",
        { maximum: 60_000 },
      );
    } else if (argument.startsWith("--max-attempts=")) {
      options.maxAttempts = positiveInteger(
        argument.slice("--max-attempts=".length),
        "--max-attempts",
        { maximum: 2 },
      );
    } else if (argument.startsWith("--voice-fr=")) {
      options.voiceFr = argument.slice("--voice-fr=".length).trim();
    } else if (argument.startsWith("--voice-en=")) {
      options.voiceEn = argument.slice("--voice-en=".length).trim();
    } else {
      throw new Error(`Argument inconnu: ${argument}`);
    }
  }

  if (!VALID_SUITES.has(options.suite)) {
    throw new Error("--suite doit valoir content, resilience ou all.");
  }
  if (!options.voiceFr || !options.voiceEn) {
    throw new Error("Les voix macOS ne peuvent pas être vides.");
  }
  return options;
}

export function selectLiveAudioScenarios(matrix, options = {}) {
  const suite = options.suite ?? "content";
  const ids = options.ids ?? null;
  const allowedGroups = suite === "content"
    ? CONTENT_GROUPS
    : suite === "resilience"
      ? RESILIENCE_GROUPS
      : [...CONTENT_GROUPS, ...RESILIENCE_GROUPS];
  const selected = matrix.filter((scenario) => allowedGroups.includes(scenario.group));

  if (!ids) return selected;
  const selectedById = new Map(selected.map((scenario) => [scenario.id, scenario]));
  const missing = ids.filter((id) => !selectedById.has(id));
  if (missing.length > 0) {
    throw new Error(`Scénarios absents de la suite ${suite}: ${missing.join(", ")}.`);
  }
  return ids.map((id) => selectedById.get(id));
}

export function buildLiveAudioPlan(matrix, options, { agentId }) {
  const selected = selectLiveAudioScenarios(matrix, options);
  const maxAttempts = options.maxAttempts ?? 2;
  const content = matrix.filter((scenario) => CONTENT_GROUPS.includes(scenario.group));
  const resilience = matrix.filter((scenario) => RESILIENCE_GROUPS.includes(scenario.group));
  return {
    status: options.live ? "live_authorized" : "dry_run",
    remote_calls_performed: false,
    execution_requires: "--live ou --apply",
    agent_id: agentId,
    origin_header: PUBLIC_TEST_ORIGIN,
    api_key_required: false,
    api_key_used: false,
    suite: options.suite,
    selected_count: selected.length,
    inventory: {
      total: matrix.length,
      content_audio: content.length,
      resilience_audio: resilience.length,
    },
    latency: {
      target_ms: options.maxLatencyMs,
      metric: "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
      qualification: "client_observed_diagnostic_not_server_sla",
    },
    execution: {
      maximum_attempts_per_scenario: maxAttempts,
      maximum_conversations: selected.length * maxAttempts,
    },
    content_live_supported: true,
    resilience_live_supported: true,
    resilience_note:
      "Les 14 recettes F/G sont exécutables. Les critères perceptuels non prouvables par événements sont classés inconclusive avec audio conservé pour revue.",
    scenarios: selected.map((scenario) => ({
      id: scenario.id,
      group: scenario.group,
      mode: scenario.mode,
      input: scenario.input ?? null,
      stimulus: scenario.stimulus ?? null,
      expected: scenario.expected,
      forbidden: scenario.forbidden,
      recipe: resilienceRecipes[scenario.id] ?? null,
      live_supported: true,
    })),
  };
}

export function normalizeFrench(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

function words(value) {
  return normalizeFrench(value).split(" ").filter((word) => word.length > 1);
}

export function transcriptWordRecall(expectedInput, actualTranscript) {
  const expected = [...new Set(words(expectedInput))];
  if (expected.length === 0) return null;
  const actual = new Set(words(actualTranscript));
  const matched = expected.filter((word) => actual.has(word));
  return Number((matched.length / expected.length).toFixed(3));
}

export function validateContentResult({
  scenario,
  userTranscript,
  responseText,
  latencyMs,
  maxLatencyMs,
  openingCount,
}) {
  const failures = [];
  const warnings = [];
  const transcriptRecall = transcriptWordRecall(scenario.input, userTranscript);
  const exactExpected = scenario.expected?.exact ?? null;
  const exactMatch = exactExpected === null
    ? null
    : String(responseText ?? "").replace(/\s+/gu, " ").trim() ===
      String(exactExpected).replace(/\s+/gu, " ").trim();

  if (!String(userTranscript ?? "").trim()) failures.push("missing_user_transcript");
  if (!String(responseText ?? "").trim()) failures.push("missing_agent_response");
  if (Number.isFinite(transcriptRecall) && transcriptRecall < 0.55) {
    failures.push("low_transcript_word_recall");
  }
  if (exactMatch === false) failures.push("exact_response_mismatch");
  if (openingCount !== 1) failures.push("opening_count_not_one");
  if (/\bbonjour\b.{0,80}\bvoicebot\s+seveso\s+france\b/iu.test(responseText ?? "")) {
    failures.push("welcome_repeated_in_answer");
  }
  if (!Number.isFinite(latencyMs)) {
    failures.push("client_latency_missing");
  } else if (latencyMs < 0) {
    failures.push("client_latency_not_comparable");
  } else if (latencyMs > maxLatencyMs) {
    failures.push("client_latency_target_exceeded");
  }

  if (exactExpected === null) {
    warnings.push("semantic_manual_review_required");
  }
  warnings.push("forbidden_conditions_require_semantic_review");

  return {
    status: failures.length > 0
      ? "failed"
      : warnings.includes("semantic_manual_review_required")
        ? "review_required"
        : "passed",
    failures,
    warnings,
    transcript_word_recall: transcriptRecall,
    exact_expected: exactExpected,
    exact_match: exactMatch,
    latency_ms: latencyMs,
    latency_target_ms: maxLatencyMs,
    latency_target_met: Number.isFinite(latencyMs) && latencyMs >= 0
      ? latencyMs <= maxLatencyMs
      : null,
    opening_count: openingCount,
    key_points_for_review: scenario.expected?.keyPoints ?? [],
    forbidden_for_review: scenario.forbidden ?? [],
  };
}

function exactTextMatch(actual, expected) {
  if (typeof expected !== "string") return null;
  return String(actual ?? "").replace(/\s+/gu, " ").trim() ===
    expected.replace(/\s+/gu, " ").trim();
}

function containsAll(value, fragments) {
  const haystack = normalizeFrench(value);
  return fragments.every((fragment) => haystack.includes(normalizeFrench(fragment)));
}

function containsAny(value, fragments) {
  const haystack = normalizeFrench(value);
  return fragments.some((fragment) => haystack.includes(normalizeFrench(fragment)));
}

export function validateResilienceResult({ scenario, evidence, maxLatencyMs }) {
  const failures = [];
  const inconclusive = [];
  const reviewRequired = [];
  const responseTexts = evidence.agent_responses ?? [];
  const transcriptTexts = evidence.user_transcripts ?? [];
  const openingCount = evidence.opening_count;
  const targetLatency = evidence.target_latency_ms;

  if (openingCount !== 1) failures.push("opening_count_not_one");
  if (responseTexts.some((text) => /\bbonjour\b.{0,80}\bvoicebot\s+seveso\s+france\b/iu.test(text))) {
    failures.push("welcome_repeated_after_opening");
  }

  const requireLatency = ({ nonComparableIsInconclusive = false } = {}) => {
    if (!Number.isFinite(targetLatency)) failures.push("client_latency_missing");
    else if (targetLatency < 0) {
      if (nonComparableIsInconclusive) {
        inconclusive.push("client_latency_not_comparable");
      } else {
        failures.push("client_latency_not_comparable");
      }
    }
    else if (targetLatency > maxLatencyMs) failures.push("client_latency_target_exceeded");
  };
  const requireSingleTranscriptAndResponse = () => {
    if (transcriptTexts.length !== 1) failures.push("user_transcript_count_not_one");
    if (responseTexts.length !== 1) failures.push("agent_response_count_not_one");
  };
  const requireExactTarget = () => {
    if (!exactTextMatch(responseTexts.at(-1), scenario.expected?.exact)) {
      failures.push("exact_response_mismatch");
    }
  };

  switch (scenario.id) {
    case "F01":
    case "F02":
    case "F03":
    case "F05":
      if (transcriptTexts.length > 0) failures.push("phantom_user_transcript");
      if (responseTexts.length > 0) failures.push("noise_triggered_agent_response");
      break;
    case "F04":
      if (responseTexts.length > 0) failures.push("filler_triggered_agent_response");
      if (transcriptTexts.length > 1) failures.push("multiple_filler_transcripts");
      break;
    case "F06":
      requireSingleTranscriptAndResponse();
      requireExactTarget();
      requireLatency({ nonComparableIsInconclusive: true });
      if (!containsAll(transcriptTexts.join(" "), ["fumee", "usine"])) {
        failures.push("foreground_transcript_not_recognized");
      }
      break;
    case "G01":
      if (!exactTextMatch(evidence.opening_text, scenario.expected?.exact)) {
        failures.push("opening_text_mismatch");
      }
      if (transcriptTexts.length > 0) failures.push("phantom_user_transcript");
      if (responseTexts.length > 0) failures.push("extra_agent_turn_after_opening");
      if (failures.length === 0) {
        reviewRequired.push(
          "opening_intonation_fluency_and_acoustic_stutter_require_perceptual_audio_review",
        );
      }
      break;
    case "G02":
      requireSingleTranscriptAndResponse();
      requireExactTarget();
      if (evidence.speech_during_opening !== true) {
        failures.push("speech_was_not_injected_during_opening");
      }
      break;
    case "G03":
      if (transcriptTexts.length !== 1) failures.push("user_transcript_count_not_one");
      if (evidence.speech_during_initial_agent_audio !== true) {
        failures.push("speech_was_not_injected_during_agent_audio");
      }
      if ((evidence.interruption_event_count ?? 0) < 1) {
        failures.push("interruption_event_missing");
      }
      inconclusive.push("agent_audio_playback_stop_not_observable_client_side");
      if (responseTexts.length > 0) {
        inconclusive.push("post_interruption_agent_turn_requires_semantic_review");
      }
      break;
    case "G04":
      if (evidence.speech_during_initial_agent_audio !== true) {
        failures.push("speech_was_not_injected_during_agent_audio");
      }
      if ((evidence.interruption_event_count ?? 0) < 1) {
        failures.push("interruption_event_missing");
      }
      inconclusive.push("agent_audio_playback_stop_not_observable_client_side");
      requireSingleTranscriptAndResponse();
      requireLatency();
      if (
        !containsAny(responseTexts.at(-1), ["vehicule", "voiture"]) ||
        !containsAny(responseTexts.at(-1), ["batiment", "abri"])
      ) {
        failures.push("corrected_vehicle_guidance_missing");
      }
      break;
    case "G05":
      if (transcriptTexts.length !== 2) failures.push("user_transcript_count_not_two");
      if (responseTexts.length !== 2) failures.push("agent_response_count_not_two");
      if (!exactTextMatch(responseTexts[0], evidence.reference_response)) {
        failures.push("first_shelter_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], evidence.reference_response)) {
        failures.push("single_repeat_mismatch");
      }
      requireLatency();
      break;
    case "G06":
      if (transcriptTexts.length !== 2) failures.push("user_transcript_count_not_two");
      if (responseTexts.length !== 2) failures.push("agent_response_count_not_two");
      if (responseTexts.some((text) => !exactTextMatch(text, scenario.expected?.exact))) {
        failures.push("repeated_turn_response_mismatch");
      }
      requireLatency();
      break;
    case "G07":
      requireSingleTranscriptAndResponse();
      requireExactTarget();
      requireLatency();
      break;
    case "G08":
      requireSingleTranscriptAndResponse();
      requireLatency();
      if (!containsAll(transcriptTexts.at(-1), ["voiture"])) {
        failures.push("final_vehicle_intent_not_transcribed");
      }
      if (
        !containsAny(responseTexts.at(-1), ["vehicule", "voiture"]) ||
        !containsAny(responseTexts.at(-1), ["batiment", "abri"])
      ) {
        failures.push("final_vehicle_guidance_missing");
      }
      if (evidence.perceptual_audio_review_passed !== true) {
        reviewRequired.push(
          "response_intonation_fluency_and_acoustic_stutter_require_perceptual_audio_review",
        );
      }
      break;
    default:
      failures.push("unknown_resilience_scenario");
  }

  return {
    status: failures.length > 0
      ? "failed"
      : inconclusive.length > 0
        ? "inconclusive"
        : reviewRequired.length > 0
          ? "review_required"
        : "passed",
    failures,
    inconclusive_reasons: inconclusive,
    review_reasons: reviewRequired,
    opening_count: openingCount,
    user_transcript_count: transcriptTexts.length,
    agent_response_count: responseTexts.length,
    target_latency_ms: targetLatency ?? null,
    latency_target_ms: maxLatencyMs,
    latency_target_met: Number.isFinite(targetLatency) && targetLatency >= 0
      ? targetLatency <= maxLatencyMs
      : null,
  };
}

export function summarizeLiveResults(results, maximumMilliseconds) {
  const measured = results
    .map((result) => result.client_latency_ms)
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((left, right) => left - right);
  const percentile = (fraction) => {
    if (measured.length === 0) return null;
    const position = (measured.length - 1) * fraction;
    const lowerIndex = Math.floor(position);
    const upperIndex = Math.ceil(position);
    const lower = measured[lowerIndex];
    const upper = measured[upperIndex];
    return Number((lower + ((upper - lower) * (position - lowerIndex))).toFixed(3));
  };
  const statuses = {
    passed: 0,
    failed: 0,
    review_required: 0,
    inconclusive: 0,
    error: 0,
  };
  for (const result of results) {
    const status = effectiveLiveResultStatus(result);
    statuses[status] = (statuses[status] ?? 0) + 1;
  }
  const executionAttempts = results.reduce(
    (total, result) => total + (
      Number.isInteger(result.execution_attempt_count)
        ? result.execution_attempt_count
        : Array.isArray(result.execution_attempts)
          ? result.execution_attempts.length
          : 1
    ),
    0,
  );
  const establishedConversations = results.reduce(
    (total, result) => total + (
      Number.isInteger(result.established_conversation_count)
        ? result.established_conversation_count
        : Array.isArray(result.execution_attempts)
          ? result.execution_attempts.filter(
              ({ conversation_id: conversationId }) => Boolean(conversationId),
            ).length
          : result.conversation_id
            ? 1
            : 0
    ),
    0,
  );
  return {
    scenario_count: results.length,
    statuses,
    execution: {
      attempt_count: executionAttempts,
      established_conversation_count: establishedConversations,
    },
    latency: {
      metric: "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
      qualification: "client_observed_diagnostic_not_server_sla",
      maximum_target_ms: maximumMilliseconds,
      measured_count: measured.length,
      min_ms: measured[0] ?? null,
      p50_ms: percentile(0.5),
      p95_ms: percentile(0.95),
      max_ms: measured.at(-1) ?? null,
      exceeded_count: measured.filter((value) => value > maximumMilliseconds).length,
    },
  };
}

export function effectiveLiveResultStatus(result) {
  if (!result || result.error) return "error";
  const validation = result.validation ?? {};
  const declaredStatus = validation.status;
  if ((validation.failures ?? []).length > 0 || declaredStatus === "failed") {
    return "failed";
  }
  if (
    (validation.inconclusive_reasons ?? []).length > 0 ||
    declaredStatus === "inconclusive" ||
    (Number.isFinite(result.client_latency_ms) && result.client_latency_ms < 0)
  ) {
    return "inconclusive";
  }
  if (
    (validation.review_reasons ?? []).length > 0 ||
    declaredStatus === "review_required" ||
    (validation.warnings ?? []).some((warning) =>
      /review_required|semantic_manual_review/iu.test(String(warning)),
    )
  ) {
    return "review_required";
  }
  return declaredStatus === "passed" ? "passed" : "error";
}

export function runnerUsage() {
  return [
    "Usage: node scripts/run-live-audio-scenarios.mjs [options]",
    "",
    "Sans option, affiche le plan hors ligne des 46 scénarios de contenu.",
    "",
    "  --list | --dry-run         Plan local uniquement (défaut)",
    "  --live | --apply           Autorise les connexions live ElevenLabs",
    "  --suite=content            46 scénarios A-E/H (défaut)",
    "  --suite=resilience         14 scénarios F/G bruit et interruption",
    "  --suite=all                Inventaire complet de 60 scénarios",
    "  --ids=A01,B03,D01          Sous-ensemble explicite",
    "  --max-latency-ms=850       Cible de latence client observée",
    "  --max-attempts=1|2          Tentatives maximales par scénario (défaut : 2)",
    "  --voice-fr=Thomas          Voix macOS française pour say",
    "  --voice-en=Samantha        Voix macOS anglaise pour say",
    "  --help                     Affiche cette aide",
  ].join("\n");
}
