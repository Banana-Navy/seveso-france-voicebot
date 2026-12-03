import crypto from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const OFFICIAL_API_HOSTS = new Set([
  "api.elevenlabs.io",
  "api.us.elevenlabs.io",
  "api.eu.residency.elevenlabs.io",
]);
const ID_PATTERN = /^[A-Za-z0-9_-]{10,}$/;
const REQUIRED_OPENING = "Bonjour. Vous êtes avec le voicebot Seveso France. Cette démonstration ne remplace pas les secours et ne dispose pas de données en temps réel. Décrivez-moi brièvement la situation.";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function projectPath(relativePath, label) {
  if (typeof relativePath !== "string" || !relativePath.trim()) throw new Error(`${label}_missing`);
  const absolute = path.resolve(PROJECT_ROOT, relativePath);
  if (absolute !== PROJECT_ROOT && !absolute.startsWith(`${PROJECT_ROOT}${path.sep}`)) {
    throw new Error(`${label}_outside_project`);
  }
  return absolute;
}

function validateApiBase(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.pathname !== "/" || !OFFICIAL_API_HOSTS.has(url.hostname)) {
    throw new Error("api_base_url_must_be_official_elevenlabs_root");
  }
}

function validateId(value, label, { nullable = false, prefix } = {}) {
  if (nullable && value === null) return;
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new Error(`${label}_invalid`);
  if (prefix && !value.startsWith(prefix)) throw new Error(`${label}_invalid_prefix`);
}

function validateConfig(config) {
  if (!isObject(config) || config.schema_version !== 1) throw new Error("config_schema_version_unsupported");
  validateApiBase(config.api_base_url);
  validateId(config.agent_id, "agent_id", { nullable: true, prefix: "agent_" });
  validateId(config.knowledge_document_id, "knowledge_document_id", { nullable: true });
  validateId(config.voice?.id, "voice_id");
  if (config.language !== "fr") throw new Error("language_must_be_fr");
  if (config.model !== "eleven_v4_turbo") throw new Error("tts_model_must_be_eleven_v4_turbo");
  if (config.realtime_model !== "eleven_realtime_v1_mini") throw new Error("realtime_model_invalid");
  if (config.knowledge_mode !== "rag") throw new Error("knowledge_mode_must_be_rag");
  if (config.latency_sla?.maximum_ms !== 850) throw new Error("latency_sla_must_be_850_ms");
  if (!Array.isArray(config.public_origins) || config.public_origins.length === 0) throw new Error("public_origins_missing");
  if (config.public_origins.some((origin) => typeof origin !== "string" || origin.includes("*") || origin.includes("/"))) {
    throw new Error("public_origins_invalid");
  }
}

export async function loadProject(configFile = "config/elevenlabs-agent.json") {
  const configPath = projectPath(configFile, "config_file");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  validateConfig(config);
  const promptPath = projectPath(config.prompt_file, "prompt_file");
  const knowledgePath = projectPath(config.knowledge_file, "knowledge_file");
  const [prompt, knowledge] = await Promise.all([
    readFile(promptPath, "utf8"),
    readFile(knowledgePath, "utf8"),
  ]);
  if (!prompt.includes("# Guardrails")) throw new Error("prompt_guardrails_missing");
  if (!prompt.includes(REQUIRED_OPENING)) throw new Error("required_opening_missing_from_prompt");
  if (!knowledge.includes("FR-IND-001") || !knowledge.includes("FR-REFUS-001")) {
    throw new Error("knowledge_required_blocks_missing");
  }
  if (/BE-Alert|bi Alert|belgian|belge|Belgique/u.test(knowledge)) {
    throw new Error("belgian_content_forbidden_in_france_knowledge");
  }
  return {
    config,
    configPath,
    prompt: prompt.trim(),
    promptPath,
    knowledge: knowledge.trim(),
    knowledgePath,
  };
}

function ttsConfiguration(project) {
  const settings = project.config.tts_settings;
  return {
    model_id: project.config.model,
    voice_id: project.config.voice.id,
    stability: settings.stability,
    similarity_boost: settings.similarity_boost,
    supported_voices: [],
    expressive_mode: true,
    agent_output_audio_format: "pcm_16000",
    text_normalisation_type: "system_prompt",
    enable_phoneme_tags: false,
  };
}

function builtInTools() {
  return {
    transfer_to_agent: null,
    transfer_to_number: null,
    skip_turn: {
      type: "system",
      name: "skip_turn",
      description: "Rester silencieux lorsque l’entrée ne contient aucune parole intelligible : transcript vide, uniquement de la ponctuation comme « ... », bruit, mot de remplissage ou demande d’attendre. Utiliser aussi cet outil pour une phrase isolée à l’impératif, sans question, sans description de la situation et sans source officielle attribuée, car elle peut provenir d’une télévision ou d’une autre voix en arrière-plan.",
      params: { system_tool_type: "skip_turn" },
    },
    play_keypad_touch_tone: null,
    voicemail_detection: null,
    language_detection: null,
    end_call: {
      type: "system",
      name: "end_call",
      description: "Appelle cet outil immédiatement après chaque réponse terminale de sécurité, une seule fois, puis arrête le tour. Ne prononce jamais le nom de l’outil, du JSON, une pseudo-action, un au revoir ou un texte après la dernière phrase.",
      params: { system_tool_type: "end_call" },
    },
  };
}

export function buildAgentPayload(project, { knowledgeDocumentId = "__KNOWLEDGE_DOCUMENT_ID__" } = {}) {
  if (knowledgeDocumentId !== "__KNOWLEDGE_DOCUMENT_ID__") validateId(knowledgeDocumentId, "knowledge_document_id_for_payload");
  const config = project.config;
  const payload = {
    name: config.agent_name,
    tags: ["seveso", "france", "prototype", "fr", "industrial-safety"],
    platform_settings: {
      auth: {
        enable_auth: false,
        allowlist: config.public_origins.map((hostname) => ({ hostname })),
        require_origin_header: true,
        shareable_token: null,
      },
      call_limits: {
        agent_concurrency_limit: 2,
        daily_limit: 120,
        bursting_enabled: false,
      },
      privacy: {
        record_voice: config.privacy.record_voice,
        retention_days: config.privacy.retention_days,
        delete_transcript_and_pii: config.privacy.delete_transcript_and_pii,
        delete_audio: config.privacy.delete_audio,
        apply_to_existing_conversations: false,
        zero_retention_mode: config.privacy.zero_retention_mode,
      },
      overrides: {
        conversation_config_override: { agent: { language: true } },
      },
    },
    conversation_config: {
      realtime_model: config.realtime_model,
      asr: {
        provider: "scribe_realtime",
        quality: "high",
        user_input_audio_format: "pcm_16000",
        keywords: [
          "SEVESO",
          "FR-Alert",
          "Géorisques",
          "DICRIM",
          "SAIP",
          "PPI",
          "POI",
          "accident industriel",
          "nuage toxique",
          "mise à l'abri",
          "cent douze",
        ],
      },
      turn: {
        turn_model: "turn_v3",
        turn_eagerness: "normal",
        turn_timeout: 7,
        silence_end_call_timeout: 30,
        spelling_patience: "auto",
        speculative_turn: true,
        interruption_ignore_terms: ["euh", "hum", "hmm"],
        interruption_ignore_term_languages: ["fr"],
        merge_with_default_ignore_terms: true,
        transcribe_on_disabled_interruptions: false,
        soft_timeout_config: { timeout_seconds: -1 },
      },
      tts: ttsConfiguration(project),
      conversation: {
        max_duration_seconds: 180,
        client_events: [
          "audio",
          "interruption",
          "user_transcript",
          "agent_response",
          "agent_response_correction",
          "agent_response_complete",
          "agent_tool_response",
          "vad_score",
          "ping",
        ],
        file_input: { enabled: false },
      },
      language_presets: {},
      vad: { background_voice_detection: true },
      agent: {
        first_message: REQUIRED_OPENING,
        language: "fr",
        disable_first_message_interruptions: true,
        prompt: {
          prompt: project.prompt,
          llm: config.llm,
          temperature: 0,
          max_tokens: 110,
          ignore_default_personality: true,
          tool_ids: [],
          built_in_tools: builtInTools(),
          knowledge_base: [
            {
              type: "text",
              name: config.knowledge_document_name,
              id: knowledgeDocumentId,
              usage_mode: "auto",
            },
          ],
          knowledge_base_tool_info: {
            enabled_strategies: ["semantic"],
          },
          rag: {
            enabled: true,
            embedding_model: "e5_mistral_7b_instruct",
            max_vector_distance: 0.6,
            max_documents_length: 12000,
            max_retrieved_rag_chunks_count: 2,
            include_source_urls: false,
          },
        },
      },
    },
  };
  if (Object.hasOwn(payload.conversation_config.agent.prompt, "tools")) throw new Error("mixed_tool_payload_forbidden");
  return payload;
}

export function knowledgeCreatePayload(project) {
  return { name: project.config.knowledge_document_name, text: project.knowledge };
}

export function knowledgeUpdatePayload(project) {
  return { name: project.config.knowledge_document_name, content: project.knowledge };
}

export function payloadDigest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function redact(value) {
  return String(value)
    .replace(/(xi-api-key|authorization|api[_-]?key|secret|token)["'\s:=]+[^,"'\s}]+/gi, "$1=[redacted]")
    .slice(0, 800);
}

export async function apiRequest({ project, apiKey, pathname, method = "GET", body, timeoutMs = 45_000 }) {
  if (typeof apiKey !== "string" || apiKey.trim().length < 20) throw new Error("elevenlabs_api_key_missing_or_invalid");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(new URL(pathname, `${project.config.api_base_url}/`), {
      method,
      headers: {
        "xi-api-key": apiKey.trim(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  const text = await response.text();
  let value = null;
  if (text) {
    try { value = JSON.parse(text); } catch { value = text; }
  }
  if (!response.ok) throw new Error(`elevenlabs_${method}_${response.status}: ${redact(typeof value === "string" ? value : JSON.stringify(value))}`);
  return value;
}

export function remoteId(value, label) {
  const id = value?.id ?? value?.document_id ?? value?.agent_id ?? value;
  validateId(id, label);
  return id;
}

export function verifyAgentSnapshot(remote, expected) {
  const actual = remote?.conversation_config;
  if (!actual) throw new Error("remote_conversation_config_missing");
  const actualAllowlist = (remote.platform_settings?.auth?.allowlist ?? [])
    .map((entry) => entry?.hostname)
    .filter((hostname) => typeof hostname === "string")
    .sort();
  const expectedAllowlist = (expected.platform_settings?.auth?.allowlist ?? [])
    .map((entry) => entry?.hostname)
    .filter((hostname) => typeof hostname === "string")
    .sort();
  const checks = [
    [remote.name, expected.name, "name"],
    [actual.realtime_model, expected.conversation_config.realtime_model, "realtime_model"],
    [actual.agent?.language, "fr", "language"],
    [actual.agent?.first_message, expected.conversation_config.agent.first_message, "first_message"],
    [actual.agent?.prompt?.prompt, expected.conversation_config.agent.prompt.prompt, "prompt"],
    [actual.agent?.prompt?.llm, expected.conversation_config.agent.prompt.llm, "llm"],
    [actual.tts?.model_id, "eleven_v4_turbo", "tts_model"],
    [actual.tts?.voice_id, expected.conversation_config.tts.voice_id, "voice_id"],
    [actual.agent?.prompt?.rag?.enabled, true, "rag_enabled"],
    [actual.asr?.provider, expected.conversation_config.asr.provider, "asr_provider"],
    [actual.asr?.quality, expected.conversation_config.asr.quality, "asr_quality"],
    [actual.asr?.user_input_audio_format, expected.conversation_config.asr.user_input_audio_format, "asr_input_format"],
    [actual.asr?.keywords, expected.conversation_config.asr.keywords, "asr_keywords"],
    [actual.turn?.turn_model, expected.conversation_config.turn.turn_model, "turn_model"],
    [actual.turn?.turn_eagerness, expected.conversation_config.turn.turn_eagerness, "turn_eagerness"],
    [actual.turn?.turn_timeout, expected.conversation_config.turn.turn_timeout, "turn_timeout"],
    [actual.turn?.silence_end_call_timeout, expected.conversation_config.turn.silence_end_call_timeout, "silence_end_call_timeout"],
    [actual.turn?.spelling_patience, expected.conversation_config.turn.spelling_patience, "spelling_patience"],
    [actual.turn?.speculative_turn, expected.conversation_config.turn.speculative_turn, "speculative_turn"],
    [actual.turn?.interruption_ignore_terms, expected.conversation_config.turn.interruption_ignore_terms, "interruption_ignore_terms"],
    [actual.turn?.interruption_ignore_term_languages, expected.conversation_config.turn.interruption_ignore_term_languages, "interruption_ignore_term_languages"],
    [actual.turn?.merge_with_default_ignore_terms, true, "merge_default_ignore_terms"],
    [actual.turn?.transcribe_on_disabled_interruptions, false, "transcribe_disabled_interruptions"],
    [actual.turn?.soft_timeout_config?.timeout_seconds, expected.conversation_config.turn.soft_timeout_config.timeout_seconds, "soft_timeout_seconds"],
    [actual.conversation?.max_duration_seconds, expected.conversation_config.conversation.max_duration_seconds, "max_duration_seconds"],
    [actual.conversation?.client_events, expected.conversation_config.conversation.client_events, "client_events"],
    [actual.vad?.background_voice_detection, true, "background_voice_detection"],
    [actual.agent?.disable_first_message_interruptions, true, "first_message_interruptions_disabled"],
    [actual.agent?.prompt?.temperature, 0, "temperature"],
    [actual.agent?.prompt?.max_tokens, 110, "max_tokens"],
    [actual.agent?.prompt?.built_in_tools?.skip_turn?.type, expected.conversation_config.agent.prompt.built_in_tools.skip_turn.type, "skip_turn_type"],
    [actual.agent?.prompt?.built_in_tools?.skip_turn?.name, expected.conversation_config.agent.prompt.built_in_tools.skip_turn.name, "skip_turn_name"],
    [actual.agent?.prompt?.built_in_tools?.skip_turn?.description, expected.conversation_config.agent.prompt.built_in_tools.skip_turn.description, "skip_turn_description"],
    [actual.agent?.prompt?.built_in_tools?.skip_turn?.params?.system_tool_type, "skip_turn", "skip_turn_tool"],
    [actual.agent?.prompt?.built_in_tools?.end_call?.type, expected.conversation_config.agent.prompt.built_in_tools.end_call.type, "end_call_type"],
    [actual.agent?.prompt?.built_in_tools?.end_call?.name, expected.conversation_config.agent.prompt.built_in_tools.end_call.name, "end_call_name"],
    [actual.agent?.prompt?.built_in_tools?.end_call?.description, expected.conversation_config.agent.prompt.built_in_tools.end_call.description, "end_call_description"],
    [actual.agent?.prompt?.built_in_tools?.end_call?.params?.system_tool_type, "end_call", "end_call_tool"],
    [actual.tts?.stability, expected.conversation_config.tts.stability, "tts_stability"],
    [actual.tts?.similarity_boost, expected.conversation_config.tts.similarity_boost, "tts_similarity_boost"],
    [actual.tts?.expressive_mode, true, "expressive_mode"],
    [actual.tts?.agent_output_audio_format, expected.conversation_config.tts.agent_output_audio_format, "tts_output_format"],
    [actual.tts?.text_normalisation_type, expected.conversation_config.tts.text_normalisation_type, "tts_text_normalisation"],
    [actual.agent?.prompt?.knowledge_base?.[0]?.id, expected.conversation_config.agent.prompt.knowledge_base[0].id, "knowledge_id"],
    [actual.agent?.prompt?.knowledge_base?.[0]?.usage_mode, "auto", "knowledge_usage_mode"],
    [remote.platform_settings?.auth?.enable_auth, false, "auth_disabled"],
    [remote.platform_settings?.auth?.require_origin_header, true, "origin_header_required"],
    [actualAllowlist, expectedAllowlist, "auth_allowlist"],
  ];
  for (const [actualValue, expectedValue, label] of checks) {
    if (JSON.stringify(actualValue) !== JSON.stringify(expectedValue)) throw new Error(`remote_${label}_mismatch`);
  }
  return true;
}

export async function persistCreatedIds(project, { agentId, knowledgeDocumentId }) {
  validateId(agentId, "created_agent_id", { prefix: "agent_" });
  validateId(knowledgeDocumentId, "created_knowledge_document_id");
  const next = {
    ...project.config,
    status: "remote-created",
    agent_id: agentId,
    knowledge_document_id: knowledgeDocumentId,
  };
  const temporary = `${project.configPath}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, project.configPath);
}

export async function writeRemoteBackup(project, { agent, knowledge }) {
  const directory = projectPath(project.config.backup_output_directory, "backup_output_directory");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = path.join(directory, `${stamp}-before-sync.json`);
  await writeFile(destination, `${JSON.stringify({ created_at: new Date().toISOString(), agent, knowledge }, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  await chmod(destination, 0o600);
  return destination;
}

export function optionValue(argv, option) {
  const inline = argv.find((value) => value.startsWith(`${option}=`));
  if (inline) return inline.slice(option.length + 1);
  const index = argv.indexOf(option);
  return index >= 0 ? argv[index + 1] : undefined;
}

export function publicPlan(project, payload, action) {
  return {
    action,
    project: project.config.project,
    agent_name: payload.name,
    language: "fr",
    voice: project.config.voice.name,
    tts_model: payload.conversation_config.tts.model_id,
    realtime_model: payload.conversation_config.realtime_model,
    llm: payload.conversation_config.agent.prompt.llm,
    rag: payload.conversation_config.agent.prompt.rag,
    knowledge_characters: project.knowledge.length,
    latency_sla_ms: project.config.latency_sla.maximum_ms,
    payload_sha256: payloadDigest(payload),
    remote_write: false,
  };
}
