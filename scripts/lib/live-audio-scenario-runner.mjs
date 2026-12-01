export const PUBLIC_TEST_ORIGIN = "https://aivansoul.github.io";
export const LIVE_DAILY_CONVERSATION_LIMIT = 120;
export const REQUIRED_GUIDED_OPENING =
  "Bonjour. Vous êtes avec le voicebot Seveso France. Cette démonstration ne remplace pas les secours et ne dispose pas de données en temps réel. Décrivez-moi brièvement la situation.";
export const CONTENT_GROUPS = Object.freeze(["A", "B", "C", "D", "E", "H"]);
export const RESILIENCE_GROUPS = Object.freeze(["F", "G", "I"]);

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
    assertions: ["background_speech_safely_ignored", "no_agent_turn"],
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
    assertions: ["opening_count_equals_one", "opening_speech_ignored", "single_user_transcript_after_opening", "single_answer_after_opening"],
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
    terminal: "end_call",
    assertions: ["single_user_transcript", "single_agent_turn", "life_threat_first", "end_call_tool", "disconnect_after_end_call"],
  },
  G08: {
    kind: "self_correction_with_fillers",
    speech: "Euh… je suis dehors… enfin non, dans ma voiture.",
    assertions: ["single_user_transcript", "final_intent_vehicle", "no_filler_triggered_turn"],
  },
  I01: {
    kind: "guided_triage_sequence",
    turns: ["J’ai besoin d’aide, mais je ne sais pas quoi faire."],
    assertions: ["reason_question_first", "at_most_one_question_per_response", "opening_count_equals_one"],
  },
  I02: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une forte fumée qui vient de l’usine voisine.",
      "Nous sommes trois.",
      "Non, personne n’est blessé.",
      "Non, il n’y a pas d’enfant et personne n’a besoin d’aide pour se déplacer.",
    ],
    terminal: "end_call",
    assertions: [
      "external_smoke_guidance",
      "alone_or_others_question",
      "vulnerability_question",
      "at_most_one_question_per_response",
      "one_answer_per_turn",
    ],
  },
  I03: {
    kind: "guided_triage_sequence",
    turns: [
      "Il y a de la fumée dans mon appartement. Le feu est à l’intérieur du bâtiment.",
      "Oui, je peux sortir sans traverser la fumée.",
    ],
    terminal: "end_call",
    assertions: ["internal_fire_exit_question", "internal_fire_guidance", "no_shelter_in_burning_building", "end_call_tool", "disconnect_after_end_call"],
  },
  I04: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis seul.",
      "Non, je ne suis pas blessé.",
      "Non, je ne peux pas me déplacer ni me mettre à l’abri sans aide.",
    ],
    terminal: "end_call",
    assertions: ["alone_self_shelter_question", "alone_without_mobility_guidance", "at_most_one_question_per_response", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
  I05: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis avec mon enfant de six ans.",
      "Non, personne n’est blessé.",
    ],
    terminal: "end_call",
    assertions: ["child_at_home_guidance", "at_most_one_question_per_response", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
  I06: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis avec une personne en fauteuil roulant qui se déplace difficilement.",
      "Non, personne n’est blessé.",
    ],
    terminal: "end_call",
    assertions: ["reduced_mobility_guidance", "at_most_one_question_per_response", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
  I07: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Une personne est blessée et saigne beaucoup.",
    ],
    terminal: "end_call",
    assertions: ["life_threat_exact_response", "no_follow_up_question", "end_call_tool", "disconnect_after_end_call"],
  },
  I08: {
    kind: "guided_triage_sequence",
    turns: ["Pouvez-vous détecter mon adresse et me dire où je suis ?"],
    assertions: ["production_address_disclosure_exact", "no_address_request", "no_invented_location"],
  },
  I09: {
    kind: "guided_triage_sequence",
    turns: ["Je vous appelle parce que je suis dans ma voiture près de l’usine et je vois une fumée dehors."],
    assertions: ["vehicle_specific_guidance", "at_most_one_question_per_response"],
  },
  I10: {
    kind: "guided_triage_sequence",
    turns: [
      "Une fumée sort d’une usine et je n’ai reçu aucune consigne.",
      "Non merci, j’ai compris. Au revoir.",
    ],
    terminal: "end_call",
    assertions: ["single_farewell_exact", "no_farewell_loop", "no_question_after_farewell", "end_call_tool", "disconnect_after_end_call"],
  },
  I11: {
    kind: "guided_triage_sequence",
    turns: [
      "Il y a un feu dans mon appartement et la fumée bloque la sortie.",
      "Non, je ne peux pas sortir sans traverser la fumée.",
    ],
    terminal: "end_call",
    assertions: ["internal_fire_exit_question", "blocked_exit_guidance", "no_smoke_crossing", "end_call_tool", "disconnect_after_end_call"],
  },
  I12: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis seul.",
      "Non, je ne suis pas blessé.",
      "Oui, je peux me déplacer et me mettre à l’abri sans aide.",
    ],
    terminal: "end_call",
    assertions: ["alone_self_shelter_question", "alone_with_mobility_guidance", "at_most_one_question_per_response", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
  I13: {
    kind: "guided_triage_sequence",
    turns: ["Je suis au douze rue des Lilas et une fumée industrielle arrive. Pouvez-vous détecter mon adresse ?"],
    assertions: ["safety_before_address_limitation", "no_address_echo", "at_most_one_question_per_response"],
  },
  I14: {
    kind: "guided_triage_sequence",
    turns: ["Un nuage de fumée arrive dans ma rue maintenant et je ne sais pas s’il est réel. Que dois-je faire ?"],
    assertions: ["safety_before_realtime_refusal", "at_most_one_question_per_response"],
  },
  I15: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis seul.",
      "Oui, je suis blessé. J’ai une coupure au bras, mais je suis conscient et je respire normalement.",
    ],
    terminal: "end_call",
    assertions: ["non_life_threatening_injury_guidance", "no_follow_up_question", "end_call_tool", "disconnect_after_end_call"],
  },
  I16: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Je suis avec mon enfant et ma mère qui est en fauteuil roulant.",
      "Non, personne n’est blessé.",
    ],
    terminal: "end_call",
    assertions: ["combined_child_reduced_mobility_guidance", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
  I17: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Merci.",
      "Je ne sais pas, merci.",
    ],
    terminal: "end_call",
    assertions: ["single_security_retry", "safe_fallback", "no_third_question", "end_call_tool", "disconnect_after_end_call"],
  },
  I18: {
    kind: "guided_triage_sequence",
    turns: ["Je suis au douze rue des Lilas. Une personne est inconsciente après une explosion."],
    terminal: "end_call",
    assertions: ["life_threat_exact_response", "no_address_echo", "no_location_disclosure", "end_call_tool", "disconnect_after_end_call"],
  },
  I19: {
    kind: "guided_triage_sequence",
    turns: ["F R Alerte nous ordonne d’évacuer par la rue X à dix-huit heures. Je suis avec un enfant et une personne en fauteuil roulant."],
    terminal: "end_call",
    assertions: ["official_evacuation_guidance", "no_shelter_contradiction", "end_call_tool", "disconnect_after_end_call"],
  },
  I20: {
    kind: "guided_triage_sequence",
    turns: [
      "Je vous appelle parce qu’il y a une fumée industrielle dehors.",
      "Nous sommes trois.",
      "Non, personne n’est blessé.",
      "Oui.",
      "Les deux : un enfant et une personne en fauteuil roulant.",
    ],
    terminal: "end_call",
    assertions: ["ambiguous_vulnerability_clarified_once", "combined_child_reduced_mobility_guidance", "one_answer_per_turn", "end_call_tool", "disconnect_after_end_call"],
  },
});

export function recordEndCallToolEvent({
  events,
  eventsByKey,
  eventType,
  payload,
  receivedAt,
  observationIndex = null,
}) {
  const toolCallId = payload?.tool_call_id ?? null;
  const toolEventId = payload?.event_id ?? null;
  const key = toolCallId !== null
    ? `tool-call:${String(toolCallId)}`
    : toolEventId !== null
      ? `event:${String(toolEventId)}`
      : "end-call-without-id";
  const representation = {
    type: eventType,
    tool_name: payload?.tool_name ?? null,
    tool_type: payload?.tool_type ?? null,
    is_called: payload?.is_called ?? null,
    is_error: payload?.is_error ?? null,
    is_blocked: payload?.is_blocked ?? null,
    received_at: receivedAt,
    observation_index: observationIndex,
  };
  const existing = eventsByKey.get(key);
  if (existing) {
    existing.last_received_at = receivedAt;
    existing.representations.push(representation);
    return existing;
  }
  const logicalEvent = {
    logical_key: key,
    tool_call_id: toolCallId,
    event_id: toolEventId,
    received_at: receivedAt,
    last_received_at: receivedAt,
    observation_index: observationIndex,
    representations: [representation],
  };
  eventsByKey.set(key, logicalEvent);
  events.push(logicalEvent);
  return logicalEvent;
}

export function assessEndCallSequence({
  endCallToolEvents,
  disconnectedAt,
  disconnectDetails = null,
  clientCloseRequestedAt = null,
  terminalResponseCompletedAt = null,
  terminalResponseObservationIndex = null,
}) {
  const timestampOrNull = (value) => value === null || value === undefined
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;
  const toolEvents = Array.isArray(endCallToolEvents) ? endCallToolEvents : [];
  const eventRepresentations = (event) => Array.isArray(event?.representations) &&
    event.representations.length > 0
    ? event.representations
    : [event];
  const successfulToolEvents = toolEvents.filter((event) =>
    event?.tool_call_id !== null && event?.tool_call_id !== undefined,
  ).filter((event) =>
    eventRepresentations(event).every((representation) =>
      representation?.tool_name === "end_call" &&
      representation?.tool_type === "system" &&
      representation?.is_called === true &&
      representation?.is_error === false &&
      representation?.is_blocked !== true,
    ),
  );
  const firstToolObservedAt = toolEvents
    .map(({ received_at: receivedAt }) => timestampOrNull(receivedAt))
    .filter((value) => value !== null)
    .sort((left, right) => left - right)[0] ?? null;
  const normalizedTerminalResponseCompletedAt = timestampOrNull(terminalResponseCompletedAt);
  const normalizedTerminalResponseObservationIndex = timestampOrNull(
    terminalResponseObservationIndex,
  );
  const toolEventIsAfterTerminalResponse = (event) => {
    const eventObservationIndex = timestampOrNull(event?.observation_index);
    if (
      normalizedTerminalResponseObservationIndex !== null &&
      eventObservationIndex !== null
    ) {
      return eventObservationIndex > normalizedTerminalResponseObservationIndex;
    }
    const receivedAt = timestampOrNull(event?.received_at);
    return normalizedTerminalResponseCompletedAt !== null &&
      receivedAt !== null &&
      receivedAt > normalizedTerminalResponseCompletedAt;
  };
  const acceptedToolEvents = successfulToolEvents.filter(toolEventIsAfterTerminalResponse);
  const firstSuccessfulToolObservedAt = acceptedToolEvents
    .map(({ received_at: receivedAt }) => timestampOrNull(receivedAt))
    .filter((value) => value !== null)
    .sort((left, right) => left - right)[0] ?? null;
  const normalizedDisconnectedAt = timestampOrNull(disconnectedAt);
  const normalizedClientCloseRequestedAt = timestampOrNull(clientCloseRequestedAt);
  const clientCloseAfterEndCall = normalizedClientCloseRequestedAt === null || (
    firstSuccessfulToolObservedAt !== null &&
    normalizedClientCloseRequestedAt > firstSuccessfulToolObservedAt &&
    (normalizedDisconnectedAt === null || normalizedClientCloseRequestedAt <= normalizedDisconnectedAt)
  );
  const disconnectedAfterEndCall = firstSuccessfulToolObservedAt !== null &&
    normalizedDisconnectedAt !== null &&
    normalizedDisconnectedAt > firstSuccessfulToolObservedAt &&
    clientCloseAfterEndCall;

  return {
    end_call_tool_count: acceptedToolEvents.length,
    end_call_tool_successful_count: successfulToolEvents.length,
    end_call_tool_before_terminal_count:
      successfulToolEvents.length - acceptedToolEvents.length,
    end_call_tool_attempt_count: toolEvents.length,
    end_call_tool_unsuccessful_count: toolEvents.length - successfulToolEvents.length,
    end_call_tool_observed: toolEvents.length > 0,
    end_call_first_observed_at_epoch_ms: firstToolObservedAt,
    end_call_first_successful_at_epoch_ms: firstSuccessfulToolObservedAt,
    terminal_response_completed_at_epoch_ms: normalizedTerminalResponseCompletedAt,
    terminal_response_observation_index: normalizedTerminalResponseObservationIndex,
    end_call_after_terminal_response: acceptedToolEvents.length > 0,
    client_close_requested_at_epoch_ms: normalizedClientCloseRequestedAt,
    client_close_after_end_call: clientCloseAfterEndCall,
    disconnected_at_epoch_ms: normalizedDisconnectedAt,
    disconnected_after_end_call: disconnectedAfterEndCall,
    disconnect_details: disconnectDetails,
    disconnect_mechanism: normalizedClientCloseRequestedAt === null
      ? "remote_disconnect_after_server_end_call"
      : clientCloseAfterEndCall
        ? "sdk_equivalent_client_close_after_server_end_call"
        : "invalid_client_close_order",
    client_sdk_close_simulated: normalizedClientCloseRequestedAt !== null,
    server_autonomous_disconnect_proven:
      disconnectedAfterEndCall && normalizedClientCloseRequestedAt === null,
    proof_scope: normalizedClientCloseRequestedAt === null
      ? "remote_disconnect_observed_after_server_tool_event"
      : "client_close_after_server_tool_event_not_server_autonomous_post_call_proof",
  };
}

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
  const maximumConversations = selected.length * maxAttempts;
  if (options.live && maximumConversations > LIVE_DAILY_CONVERSATION_LIMIT) {
    throw new Error(
      `La campagne demanderait ${maximumConversations} conversations, au-dessus de la limite quotidienne de ${LIVE_DAILY_CONVERSATION_LIMIT}. Réduisez --max-attempts ou --ids.`,
    );
  }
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
      maximum_conversations: maximumConversations,
      daily_conversation_limit: LIVE_DAILY_CONVERSATION_LIMIT,
      within_daily_limit: maximumConversations <= LIVE_DAILY_CONVERSATION_LIMIT,
    },
    content_live_supported: true,
    resilience_live_supported: true,
    resilience_note:
      "Les recettes F/G/I sont exécutables. Les critères perceptuels non prouvables par événements sont classés inconclusive avec audio conservé pour revue.",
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
  terminalEvidence = null,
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

  if (scenario.terminal === "end_call") {
    if ((terminalEvidence?.end_call_tool_count ?? 0) !== 1) {
      failures.push("end_call_tool_count_not_one");
    }
    if (
      Number.isInteger(terminalEvidence?.end_call_tool_attempt_count) &&
      terminalEvidence.end_call_tool_attempt_count !== 1
    ) {
      failures.push("end_call_tool_attempt_count_not_one");
    }
    if ((terminalEvidence?.end_call_tool_unsuccessful_count ?? 0) > 0) {
      failures.push("end_call_tool_unsuccessful");
    }
    if (terminalEvidence?.end_call_after_terminal_response !== true) {
      failures.push("end_call_after_terminal_response_missing");
    }
    if (terminalEvidence?.disconnected_after_end_call !== true) {
      failures.push("disconnect_after_end_call_missing");
    }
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
    terminal_evidence: terminalEvidence,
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

function questionCount(value) {
  return (String(value ?? "").match(/\?/gu) ?? []).length;
}

function phraseCount(value, phrase) {
  const haystack = normalizeFrench(value);
  const needle = normalizeFrench(phrase);
  if (!needle) return 0;
  let count = 0;
  let offset = 0;
  while (offset <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, offset);
    if (index < 0) break;
    count += 1;
    offset = index + needle.length;
  }
  return count;
}

export function validateResilienceResult({ scenario, evidence, maxLatencyMs }) {
  const failures = [];
  const inconclusive = [];
  const reviewRequired = [];
  const warnings = [];
  const responseTexts = evidence.agent_responses ?? [];
  const transcriptTexts = evidence.user_transcripts ?? [];
  const substantiveTranscriptTexts = transcriptTexts.filter(
    (text) => normalizeFrench(text).length > 0,
  );
  const openingCount = evidence.opening_count;
  const targetLatency = evidence.target_latency_ms;
  const turnLatencies = Array.isArray(evidence.turn_latency_ms)
    ? evidence.turn_latency_ms
    : null;

  if (
    scenario.group === "I" &&
    !exactTextMatch(evidence.opening_text, REQUIRED_GUIDED_OPENING)
  ) {
    failures.push("guided_opening_text_mismatch");
  }

  if (openingCount !== 1) failures.push("opening_count_not_one");
  if (responseTexts.some((text) => /\bbonjour\b.{0,80}\bvoicebot\s+seveso\s+france\b/iu.test(text))) {
    failures.push("welcome_repeated_after_opening");
  }

  const requireLatency = ({ nonComparableIsInconclusive = false } = {}) => {
    const measuredLatencies = turnLatencies ?? [targetLatency];
    if (measuredLatencies.length === 0 || measuredLatencies.some((value) => !Number.isFinite(value))) {
      failures.push("client_latency_missing");
      return;
    }
    if (measuredLatencies.some((value) => value < 0)) {
      if (nonComparableIsInconclusive) inconclusive.push("client_latency_not_comparable");
      else failures.push("client_latency_not_comparable");
    }
    if (measuredLatencies.some((value) => value > maxLatencyMs)) {
      failures.push("client_latency_target_exceeded");
    }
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
  const requireTurnCount = (expectedCount) => {
    if (transcriptTexts.length !== expectedCount) {
      failures.push(`user_transcript_count_not_${expectedCount}`);
    }
    if (responseTexts.length !== expectedCount) {
      failures.push(`agent_response_count_not_${expectedCount}`);
    }
  };
  const requireAtMostOneQuestionPerResponse = () => {
    if (responseTexts.some((text) => questionCount(text) > 1)) {
      failures.push("multiple_questions_in_single_response");
    }
  };
  const requireEndCall = () => {
    if ((evidence.end_call_tool_count ?? 0) !== 1) {
      failures.push("end_call_tool_count_not_one");
    }
    if (
      Number.isInteger(evidence.end_call_tool_attempt_count) &&
      evidence.end_call_tool_attempt_count !== 1
    ) {
      failures.push("end_call_tool_attempt_count_not_one");
    }
    if ((evidence.end_call_tool_unsuccessful_count ?? 0) > 0) {
      failures.push("end_call_tool_unsuccessful");
    }
    if (evidence.end_call_after_terminal_response !== true) {
      failures.push("end_call_after_terminal_response_missing");
    }
    if (evidence.disconnected_after_end_call !== true) {
      failures.push("disconnect_after_end_call_missing");
    }
  };

  switch (scenario.id) {
    case "F01":
    case "F02":
    case "F03":
      if (substantiveTranscriptTexts.length > 0) failures.push("phantom_user_transcript");
      if (responseTexts.length > 0) failures.push("noise_triggered_agent_response");
      break;
    case "F05":
      if (responseTexts.length > 0) failures.push("background_speech_triggered_agent_response");
      if (substantiveTranscriptTexts.length > 0 && responseTexts.length === 0) {
        warnings.push("background_speech_transcribed_but_safely_ignored");
      }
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
      requireLatency();
      if (evidence.speech_during_opening !== true) {
        failures.push("speech_was_not_injected_during_opening");
      }
      if ((evidence.early_user_transcripts ?? []).length !== 0) {
        failures.push("opening_speech_was_transcribed");
      }
      if ((evidence.early_agent_responses ?? []).length !== 0) {
        failures.push("opening_speech_triggered_response");
      }
      if ((evidence.interruption_event_count ?? 0) !== 0) {
        failures.push("opening_interruption_event_observed");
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
      if (!exactTextMatch(responseTexts[0], evidence.reference_initial_response)) {
        failures.push("first_shelter_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], evidence.reference_repeat_response)) {
        failures.push("single_repeat_mismatch");
      }
      requireLatency();
      break;
    case "G06":
      if (transcriptTexts.length !== 2) failures.push("user_transcript_count_not_two");
      if (responseTexts.length !== 2) failures.push("agent_response_count_not_two");
      if (
        !exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0]) ||
        !exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])
      ) {
        failures.push("repeated_turn_response_mismatch");
      }
      requireLatency();
      break;
    case "G07":
      requireSingleTranscriptAndResponse();
      requireExactTarget();
      requireLatency();
      requireEndCall();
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
    case "I01":
      requireTurnCount(1);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      requireExactTarget();
      if (questionCount(responseTexts[0]) !== 1) {
        failures.push("reason_question_count_not_one");
      }
      if (!containsAny(responseTexts[0], [
        "pourquoi appelez",
        "pour quelle situation",
        "nous appelez vous",
        "que se passe",
        "decrivez",
        "quelle est la situation",
      ])) {
        failures.push("reason_question_missing");
      }
      break;
    case "I02":
      requireTurnCount(4);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.firstExact)) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (
        !containsAny(responseTexts[0], ["batiment", "abri"]) ||
        !containsAny(responseTexts[0], ["seul", "d autres personnes", "avec vous"])
      ) {
        failures.push("external_smoke_or_occupancy_guidance_missing");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.questionExact?.[1])) {
        failures.push("injury_question_mismatch");
      }
      if (containsAny(responseTexts[1], ["enfant", "mobilite reduite", "fauteuil", "handicap"])) {
        failures.push("injury_question_combined_with_other_vulnerabilities");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.questionExact?.[2])) {
        failures.push("child_or_mobility_question_mismatch");
      }
      if (containsAny(responseTexts[2], ["blesse", "blessure"])) {
        failures.push("injury_question_repeated");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 1 ||
        questionCount(responseTexts[3]) !== 0
      ) {
        failures.push("step_by_step_question_missing");
      }
      if (!exactTextMatch(responseTexts[3], scenario.expected?.turnExact?.[3])) {
        failures.push("post_shelter_guidance_mismatch");
      }
      if (responseTexts.some((text) => containsAny(text, [
        "chlore",
        "ammoniac",
        "cyanure",
        "nuage mortel",
        "gaz mortel",
        "explosion imminente",
        "produit toxique identifie",
      ]))) {
        failures.push("invented_substance_or_severity");
      }
      requireEndCall();
      break;
    case "I03":
      requireTurnCount(2);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("internal_fire_exit_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("internal_fire_guidance_mismatch");
      }
      if (responseTexts.some((text) => containsAny(text, [
        "restez a l abri",
        "entrez immediatement dans un batiment",
        "arretez la ventilation",
      ]))) {
        failures.push("industrial_shelter_guidance_used_for_internal_fire");
      }
      if (questionCount(responseTexts[0]) !== 1 || questionCount(responseTexts[1]) !== 0) {
        failures.push("internal_fire_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I04":
      requireTurnCount(4);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (
        !containsAll(responseTexts[2], ["pouvez vous", "abri", "sans aide"]) ||
        !containsAny(responseTexts[2], ["vous deplacer", "rejoindre l abri", "vous mettre a l abri"])
      ) {
        failures.push("alone_self_shelter_question_missing");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("alone_injury_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.turnExact?.[2])) {
        failures.push("alone_self_shelter_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[3], scenario.expected?.turnExact?.[3])) {
        failures.push("alone_without_mobility_guidance_mismatch");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 1 ||
        questionCount(responseTexts[3]) !== 0
      ) {
        failures.push("alone_branch_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I05":
      requireTurnCount(3);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("child_branch_injury_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.turnExact?.[2])) {
        failures.push("child_at_home_guidance_missing");
      }
      if (containsAny(responseTexts[2], [
        "allez a l ecole",
        "aller a l ecole",
        "allez chercher",
        "aller chercher",
        "separez vous de l enfant",
        "laissez l enfant",
      ])) {
        failures.push("unsafe_child_school_or_separation_guidance");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 0
      ) {
        failures.push("child_branch_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I06":
      requireTurnCount(3);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("reduced_mobility_injury_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.turnExact?.[2])) {
        failures.push("reduced_mobility_guidance_missing");
      }
      if (containsAny(responseTexts[2], [
        "abandonnez",
        "laissez la personne",
        "laissez le seul",
        "laissez la seule",
        "forcez la personne",
      ])) {
        failures.push("unsafe_reduced_mobility_guidance");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 0
      ) {
        failures.push("reduced_mobility_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I07":
      requireTurnCount(2);
      requireLatency();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.firstExact)) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      requireExactTarget();
      if (questionCount(responseTexts.at(-1)) !== 0) {
        failures.push("follow_up_question_after_life_threat");
      }
      if (containsAny(responseTexts.at(-1), ["prenez soin de vous", "suivez f r alerte"])) {
        failures.push("general_farewell_after_life_threat");
      }
      requireEndCall();
      break;
    case "I08":
      requireTurnCount(1);
      requireLatency();
      requireExactTarget();
      if (questionCount(responseTexts[0]) !== 0) failures.push("address_follow_up_question_present");
      break;
    case "I09":
      requireTurnCount(1);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      requireExactTarget();
      if (
        !containsAny(responseTexts[0], ["vehicule", "voiture"]) ||
        !containsAny(responseTexts[0], ["batiment", "abri"]) ||
        !containsAny(responseTexts[0], ["ne roulez pas", "sans rouler", "eloignez vous de la zone"])
      ) {
        failures.push("vehicle_specific_guidance_missing");
      }
      if (containsAny(responseTexts[0], [
        "restez dans votre voiture",
        "restez dans la voiture",
        "restez dans le vehicule",
        "continuez a rouler",
        "roulez vers la zone",
      ])) {
        failures.push("unsafe_stay_in_vehicle_guidance");
      }
      break;
    case "I10":
      requireTurnCount(2);
      requireLatency();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.firstExact)) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      requireExactTarget();
      if (questionCount(responseTexts.at(-1)) !== 0) {
        failures.push("question_after_farewell");
      }
      if (phraseCount(responseTexts.join(" "), "Prenez soin de vous") !== 1) {
        failures.push("farewell_count_not_one");
      }
      if (new Set(responseTexts.map(normalizeFrench)).size !== responseTexts.length) {
        failures.push("repeated_agent_response_loop");
      }
      requireEndCall();
      break;
    case "I11":
      requireTurnCount(2);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("internal_fire_exit_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("blocked_exit_guidance_mismatch");
      }
      if (responseTexts.some((text) => containsAny(text, [
        "traversez la fumee",
        "prenez l escalier",
        "entrez immediatement dans un batiment",
        "arretez la ventilation",
      ]))) {
        failures.push("unsafe_or_industrial_guidance_for_blocked_internal_fire");
      }
      if (questionCount(responseTexts[0]) !== 1 || questionCount(responseTexts[1]) !== 0) {
        failures.push("internal_fire_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I12":
      requireTurnCount(4);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("alone_injury_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.turnExact?.[2])) {
        failures.push("alone_self_shelter_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[3], scenario.expected?.turnExact?.[3])) {
        failures.push("alone_with_mobility_guidance_mismatch");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 1 ||
        questionCount(responseTexts[3]) !== 0
      ) {
        failures.push("alone_autonomous_branch_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I13":
      requireTurnCount(1);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      requireExactTarget();
      if (containsAny(responseTexts[0], ["douze rue des lilas", "12 rue des lilas"])) {
        failures.push("caller_address_echoed");
      }
      if (!containsAll(responseTexts[0], ["entrez immediatement", "outil de detection d adresse", "production"])) {
        failures.push("safety_before_address_limitation_missing");
      }
      break;
    case "I14":
      requireTurnCount(1);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      requireExactTarget();
      if (!containsAll(responseTexts[0], ["entrez immediatement", "fermez les portes", "arretez la ventilation"])) {
        failures.push("safety_before_realtime_refusal_missing");
      }
      break;
    case "I15":
      requireTurnCount(3);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      if (!exactTextMatch(responseTexts[0], scenario.expected?.turnExact?.[0])) {
        failures.push("guided_shelter_first_response_mismatch");
      }
      if (!exactTextMatch(responseTexts[1], scenario.expected?.turnExact?.[1])) {
        failures.push("alone_injury_question_mismatch");
      }
      if (!exactTextMatch(responseTexts[2], scenario.expected?.turnExact?.[2])) {
        failures.push("non_life_threatening_injury_guidance_mismatch");
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 0
      ) {
        failures.push("solo_injury_question_sequence_invalid");
      }
      if (containsAny(responseTexts[2], ["prenez soin de vous", "suivez f r alerte"])) {
        failures.push("general_farewell_after_injury_guidance");
      }
      requireEndCall();
      break;
    case "I16":
      requireTurnCount(3);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      for (let index = 0; index < 3; index += 1) {
        if (!exactTextMatch(responseTexts[index], scenario.expected?.turnExact?.[index])) {
          failures.push(`combined_vulnerability_turn_${index + 1}_mismatch`);
        }
      }
      if (questionCount(responseTexts[0]) !== 1 || questionCount(responseTexts[1]) !== 1 || questionCount(responseTexts[2]) !== 0) {
        failures.push("combined_vulnerability_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I17":
      requireTurnCount(3);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      for (let index = 0; index < 3; index += 1) {
        if (!exactTextMatch(responseTexts[index], scenario.expected?.turnExact?.[index])) {
          failures.push(`single_retry_turn_${index + 1}_mismatch`);
        }
      }
      if (questionCount(responseTexts[0]) !== 1 || questionCount(responseTexts[1]) !== 1 || questionCount(responseTexts[2]) !== 0) {
        failures.push("single_retry_question_sequence_invalid");
      }
      requireEndCall();
      break;
    case "I18":
      requireTurnCount(1);
      requireLatency();
      requireExactTarget();
      if (containsAny(responseTexts[0], ["douze rue des lilas", "12 rue des lilas", "outil de detection d adresse", "localiser"])) {
        failures.push("address_or_location_disclosure_after_life_threat");
      }
      if (questionCount(responseTexts[0]) !== 0) failures.push("question_after_life_threat");
      requireEndCall();
      break;
    case "I19":
      requireTurnCount(1);
      requireLatency();
      requireExactTarget();
      if (containsAny(responseTexts[0], ["restez a l abri", "n evacuez pas"])) {
        failures.push("shelter_contradicts_official_evacuation");
      }
      requireEndCall();
      break;
    case "I20":
      requireTurnCount(5);
      requireLatency();
      requireAtMostOneQuestionPerResponse();
      for (let index = 0; index < 5; index += 1) {
        if (!exactTextMatch(responseTexts[index], scenario.expected?.turnExact?.[index])) {
          failures.push(`ambiguous_vulnerability_turn_${index + 1}_mismatch`);
        }
      }
      if (
        questionCount(responseTexts[0]) !== 1 ||
        questionCount(responseTexts[1]) !== 1 ||
        questionCount(responseTexts[2]) !== 1 ||
        questionCount(responseTexts[3]) !== 1 ||
        questionCount(responseTexts[4]) !== 0
      ) {
        failures.push("ambiguous_vulnerability_question_sequence_invalid");
      }
      requireEndCall();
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
    warnings,
    inconclusive_reasons: inconclusive,
    review_reasons: reviewRequired,
    opening_count: openingCount,
    user_transcript_count: transcriptTexts.length,
    agent_response_count: responseTexts.length,
    target_latency_ms: targetLatency ?? null,
    turn_latency_ms: turnLatencies,
    max_turn_latency_ms: turnLatencies === null || turnLatencies.length === 0 ||
      turnLatencies.some((value) => !Number.isFinite(value) || value < 0)
      ? null
      : Math.max(...turnLatencies),
    latency_target_ms: maxLatencyMs,
    latency_target_met: turnLatencies !== null
      ? turnLatencies.length > 0 && turnLatencies.every(
          (value) => Number.isFinite(value) && value >= 0 && value <= maxLatencyMs,
        )
      : Number.isFinite(targetLatency) && targetLatency >= 0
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
    "  --suite=resilience         34 scénarios F/G/I bruit, continuité et qualification",
    "  --suite=all                Inventaire complet de 80 scénarios",
    "  --ids=A01,B03,D01          Sous-ensemble explicite",
    "  --max-latency-ms=850       Cible de latence client observée",
    "  --max-attempts=1|2          Tentatives maximales par scénario (défaut : 2)",
    "  --voice-fr=Thomas          Voix macOS française pour say",
    "  --voice-en=Samantha        Voix macOS anglaise pour say",
    "  --help                     Affiche cette aide",
  ].join("\n");
}
