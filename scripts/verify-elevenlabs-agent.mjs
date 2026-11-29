#!/usr/bin/env node
import { apiRequest, buildAgentPayload, loadProject, verifyAgentSnapshot } from "./lib/elevenlabs-agent.mjs";

const project = await loadProject();
const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
if (!apiKey) throw new Error("ELEVENLABS_API_KEY_missing");
if (!project.config.agent_id || !project.config.knowledge_document_id) throw new Error("remote_ids_missing");
const expected = buildAgentPayload(project, { knowledgeDocumentId: project.config.knowledge_document_id });
const remote = await apiRequest({ project, apiKey, pathname: `/v1/convai/agents/${encodeURIComponent(project.config.agent_id)}` });
verifyAgentSnapshot(remote, expected);
process.stdout.write(`${JSON.stringify({
  status: "verified",
  agent_id: project.config.agent_id,
  knowledge_document_id: project.config.knowledge_document_id,
  rag_enabled: true,
  knowledge_usage_mode: "auto",
  tts_model: project.config.model,
  realtime_model: project.config.realtime_model,
}, null, 2)}\n`);
