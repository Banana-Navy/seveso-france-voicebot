import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAgentPayload,
  loadProject,
  verifyAgentSnapshot,
} from "../scripts/lib/elevenlabs-agent.mjs";

const project = await loadProject();
const payload = buildAgentPayload(project, { knowledgeDocumentId: "KnowledgeDocExample123" });
const prompt = payload.conversation_config.agent.prompt;

test("agent is French-only, public and latency-oriented", () => {
  assert.equal(payload.conversation_config.agent.language, "fr");
  assert.equal(payload.conversation_config.realtime_model, "eleven_realtime_v1_mini");
  assert.equal(payload.conversation_config.tts.model_id, "eleven_v4_turbo");
  assert.equal(payload.conversation_config.turn.turn_eagerness, "normal");
  assert.equal(payload.conversation_config.turn.speculative_turn, true);
  assert.deepEqual(payload.conversation_config.turn.interruption_ignore_terms, ["euh", "hum", "hmm"]);
  assert.deepEqual(payload.conversation_config.turn.interruption_ignore_term_languages, ["fr"]);
  assert.equal(payload.conversation_config.turn.merge_with_default_ignore_terms, true);
  assert.equal(payload.conversation_config.turn.transcribe_on_disabled_interruptions, true);
  assert.equal(payload.conversation_config.vad.background_voice_detection, true);
  assert.equal(payload.conversation_config.agent.disable_first_message_interruptions, true);
  assert.equal(payload.conversation_config.tts.stability, 0.68);
  assert.equal(Object.hasOwn(payload.conversation_config.tts, "speed"), false);
  assert.equal(prompt.built_in_tools.skip_turn.type, "system");
  assert.equal(prompt.built_in_tools.skip_turn.params.system_tool_type, "skip_turn");
  assert.match(prompt.built_in_tools.skip_turn.description, /ponctuation comme « \.\.\. »/u);
  assert.ok(payload.conversation_config.conversation.client_events.includes("agent_response_correction"));
  assert.ok(payload.conversation_config.conversation.client_events.includes("agent_response_complete"));
  assert.ok(payload.conversation_config.conversation.client_events.includes("vad_score"));
  assert.equal(prompt.temperature, 0);
  assert.equal(prompt.max_tokens, 110);
  assert.equal(payload.platform_settings.auth.enable_auth, false);
  assert.equal(payload.platform_settings.auth.require_origin_header, true);
  assert.deepEqual(
    payload.platform_settings.auth.allowlist.map(({ hostname }) => hostname),
    project.config.public_origins,
  );
  assert.ok(project.config.public_origins.includes("aivansoul.github.io"));
  assert.ok(project.config.public_origins.includes("banana-navy.github.io"));
  assert.equal(project.config.latency_sla.maximum_ms, 850);
});

test("knowledge uses semantic RAG with a narrow retrieval window", () => {
  assert.equal(prompt.rag.enabled, true);
  assert.equal(prompt.rag.embedding_model, "e5_mistral_7b_instruct");
  assert.equal(prompt.rag.max_retrieved_rag_chunks_count, 2);
  assert.equal(prompt.knowledge_base[0].usage_mode, "auto");
  assert.deepEqual(prompt.knowledge_base_tool_info.enabled_strategies, ["semantic"]);
  assert.equal(Object.hasOwn(prompt.rag, "optional_rag_enabled"), false);
});

test("payload cannot mix inline tools with tool ids", () => {
  assert.deepEqual(prompt.tool_ids, []);
  assert.equal(Object.hasOwn(prompt, "tools"), false);
});

test("French safety base contains mandatory official-source guardrails", () => {
  assert.match(project.knowledge, /FR-IND-001/);
  assert.match(project.knowledge, /FR-ALERT-004/);
  assert.match(project.knowledge, /FR-REFUS-001/);
  assert.match(project.knowledge, /georisques\.gouv\.fr/);
  assert.match(project.knowledge, /service-public\.gouv\.fr/);
  assert.doesNotMatch(project.knowledge, /BE-Alert|bi Alert|Belgique|belge/u);
  assert.match(project.prompt, /N’évacuez pas de votre propre initiative/);
  assert.match(project.prompt, /Arrêtez la ventilation et la climatisation/);
  assert.match(project.prompt, /N’évacuez que sur ordre des autorités/);
  assert.match(project.prompt, /Je ne peux pas confirmer la situation en temps réel/);
});

test("remote verification rejects drift on voice stability and noise controls", () => {
  const remote = structuredClone(payload);
  remote.conversation_config.turn.soft_timeout_config = {
    ...remote.conversation_config.turn.soft_timeout_config,
    message: "Hhmmmm...yeah.",
    additional_soft_timeout_messages: [],
    use_llm_generated_message: false,
    randomize_fillers: false,
    max_soft_timeouts_per_generation: 1,
    pause_after_filler: false,
    llm_generated_message_prompt_override: null,
    disable_until_first_user_message: false,
  };
  assert.equal(verifyAgentSnapshot(remote, payload), true);

  const noisy = structuredClone(remote);
  noisy.conversation_config.vad.background_voice_detection = false;
  assert.throws(() => verifyAgentSnapshot(noisy, payload), /remote_background_voice_detection_mismatch/);

  const interruptibleOpening = structuredClone(remote);
  interruptibleOpening.conversation_config.agent.disable_first_message_interruptions = false;
  assert.throws(
    () => verifyAgentSnapshot(interruptibleOpening, payload),
    /remote_first_message_interruptions_disabled_mismatch/,
  );

  const unstableVoice = structuredClone(remote);
  unstableVoice.conversation_config.tts.stability = 0.2;
  assert.throws(() => verifyAgentSnapshot(unstableVoice, payload), /remote_tts_stability_mismatch/);

  const impatientTurn = structuredClone(remote);
  impatientTurn.conversation_config.turn.soft_timeout_config.timeout_seconds = 3;
  assert.throws(
    () => verifyAgentSnapshot(impatientTurn, payload),
    /remote_soft_timeout_seconds_mismatch/,
  );

  const nonSpeculativeTurn = structuredClone(remote);
  nonSpeculativeTurn.conversation_config.turn.speculative_turn = false;
  assert.throws(
    () => verifyAgentSnapshot(nonSpeculativeTurn, payload),
    /remote_speculative_turn_mismatch/,
  );

  const missingVadTelemetry = structuredClone(remote);
  missingVadTelemetry.conversation_config.conversation.client_events =
    missingVadTelemetry.conversation_config.conversation.client_events.filter(
      (event) => event !== "vad_score",
    );
  assert.throws(
    () => verifyAgentSnapshot(missingVadTelemetry, payload),
    /remote_client_events_mismatch/,
  );

  const vagueSkipTurn = structuredClone(remote);
  vagueSkipTurn.conversation_config.agent.prompt.built_in_tools.skip_turn.description =
    "Rester silencieux.";
  assert.throws(
    () => verifyAgentSnapshot(vagueSkipTurn, payload),
    /remote_skip_turn_description_mismatch/,
  );

  const wrongOutputFormat = structuredClone(remote);
  wrongOutputFormat.conversation_config.tts.agent_output_audio_format = "pcm_24000";
  assert.throws(
    () => verifyAgentSnapshot(wrongOutputFormat, payload),
    /remote_tts_output_format_mismatch/,
  );
});
