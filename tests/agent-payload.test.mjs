import assert from "node:assert/strict";
import test from "node:test";
import { buildAgentPayload, loadProject } from "../scripts/lib/elevenlabs-agent.mjs";

const project = await loadProject();
const payload = buildAgentPayload(project, { knowledgeDocumentId: "KnowledgeDocExample123" });
const prompt = payload.conversation_config.agent.prompt;

test("agent is French-only, public and latency-oriented", () => {
  assert.equal(payload.conversation_config.agent.language, "fr");
  assert.equal(payload.conversation_config.realtime_model, "eleven_realtime_v1_mini");
  assert.equal(payload.conversation_config.tts.model_id, "eleven_v4_turbo");
  assert.equal(payload.conversation_config.turn.turn_eagerness, "eager");
  assert.equal(payload.conversation_config.turn.speculative_turn, true);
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
