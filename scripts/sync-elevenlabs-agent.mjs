#!/usr/bin/env node
import {
  apiRequest,
  buildAgentPayload,
  knowledgeUpdatePayload,
  loadProject,
  optionValue,
  payloadDigest,
  publicPlan,
  verifyAgentSnapshot,
  writeRemoteBackup,
} from "./lib/elevenlabs-agent.mjs";

const argv = process.argv.slice(2);

async function main() {
  const project = await loadProject(optionValue(argv, "--config"));
  const { agent_id: agentId, knowledge_document_id: knowledgeDocumentId } = project.config;
  if (!agentId || !knowledgeDocumentId) throw new Error("remote_ids_missing_run_agent_create_first");
  const payload = buildAgentPayload(project, { knowledgeDocumentId });
  if (!argv.includes("--apply")) {
    process.stdout.write(`${JSON.stringify(publicPlan(project, payload, "sync"), null, 2)}\n`);
    return;
  }
  if (optionValue(argv, "--confirm-sync") !== "SEVESO-FRANCE") throw new Error("remote_sync_requires_--confirm-sync=SEVESO-FRANCE");
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY_missing_no_remote_call_performed");

  const [beforeAgent, beforeKnowledge] = await Promise.all([
    apiRequest({ project, apiKey, pathname: `/v1/convai/agents/${encodeURIComponent(agentId)}` }),
    apiRequest({ project, apiKey, pathname: `/v1/convai/knowledge-base/${encodeURIComponent(knowledgeDocumentId)}/content` }),
  ]);
  const backup = await writeRemoteBackup(project, { agent: beforeAgent, knowledge: beforeKnowledge });
  await apiRequest({
    project,
    apiKey,
    pathname: `/v1/convai/knowledge-base/${encodeURIComponent(knowledgeDocumentId)}`,
    method: "PATCH",
    body: knowledgeUpdatePayload(project),
    timeoutMs: 60_000,
  });
  await apiRequest({
    project,
    apiKey,
    pathname: `/v1/convai/agents/${encodeURIComponent(agentId)}`,
    method: "PATCH",
    body: payload,
    timeoutMs: 60_000,
  });
  const remote = await apiRequest({ project, apiKey, pathname: `/v1/convai/agents/${encodeURIComponent(agentId)}` });
  verifyAgentSnapshot(remote, payload);
  process.stdout.write(`${JSON.stringify({
    status: "synced_and_verified",
    agent_id: agentId,
    knowledge_document_id: knowledgeDocumentId,
    payload_sha256: payloadDigest(payload),
    backup,
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`Synchronisation ElevenLabs interrompue: ${error.message}\n`);
  process.exitCode = 1;
});
