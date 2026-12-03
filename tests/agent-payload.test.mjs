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
  assert.equal(payload.conversation_config.turn.silence_end_call_timeout, 30);
  assert.equal(payload.conversation_config.conversation.max_duration_seconds, 180);
  assert.equal(payload.conversation_config.turn.speculative_turn, true);
  assert.deepEqual(payload.conversation_config.turn.interruption_ignore_terms, ["euh", "hum", "hmm"]);
  assert.deepEqual(payload.conversation_config.turn.interruption_ignore_term_languages, ["fr"]);
  assert.equal(payload.conversation_config.turn.merge_with_default_ignore_terms, true);
  assert.equal(payload.conversation_config.turn.transcribe_on_disabled_interruptions, false);
  assert.equal(payload.conversation_config.vad.background_voice_detection, true);
  assert.equal(payload.conversation_config.agent.disable_first_message_interruptions, true);
  assert.ok(payload.conversation_config.conversation.client_events.includes("interruption"));
  assert.equal(payload.conversation_config.tts.stability, 0.68);
  assert.equal(Object.hasOwn(payload.conversation_config.tts, "speed"), false);
  assert.equal(prompt.built_in_tools.skip_turn.type, "system");
  assert.equal(prompt.built_in_tools.skip_turn.params.system_tool_type, "skip_turn");
  assert.match(prompt.built_in_tools.skip_turn.description, /ponctuation comme « \.\.\. »/u);
  assert.match(prompt.built_in_tools.skip_turn.description, /télévision ou d’une autre voix en arrière-plan/u);
  assert.match(prompt.prompt, /consigne isolée non attribuée/u);
  assert.match(prompt.prompt, /Aucune application n’est nécessaire/u);
  assert.equal(prompt.built_in_tools.end_call.type, "system");
  assert.equal(prompt.built_in_tools.end_call.name, "end_call");
  assert.equal(prompt.built_in_tools.end_call.params.system_tool_type, "end_call");
  assert.match(prompt.built_in_tools.end_call.description, /Appelle cet outil immédiatement après chaque réponse terminale/u);
  assert.match(prompt.built_in_tools.end_call.description, /Ne prononce jamais le nom/u);
  assert.match(prompt.prompt, /Les outils sont invisibles pour l’appelant/u);
  assert.match(prompt.prompt, /N’écris jamais « Call ended », « default_api », un bloc JSON/u);
  assert.ok(payload.conversation_config.conversation.client_events.includes("agent_response_correction"));
  assert.ok(payload.conversation_config.conversation.client_events.includes("agent_response_complete"));
  assert.ok(payload.conversation_config.conversation.client_events.includes("agent_tool_response"));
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

test("prompt leads callers one question at a time and adapts only relevant triage", () => {
  assert.match(project.prompt, /Comprendre pourquoi la personne appelle/u);
  assert.match(project.prompt, /Pour quelle situation liée à un risque industriel nous appelez-vous \?/u);
  assert.match(project.prompt, /Êtes-vous seul ou avec d’autres personnes \?/u);
  assert.match(project.prompt, /Êtes-vous blessé, ou une personne avec vous est-elle blessée \?/u);
  assert.match(project.prompt, /Y a-t-il avec vous un enfant, une personne qui a besoin d’aide pour se déplacer, ou les deux \?/u);
  assert.match(project.prompt, /si l’appelant est seul, demande au tour suivant et seulement : « Êtes-vous blessé \? »/u);
  assert.match(project.prompt, /S’agit-il d’un enfant, d’une personne qui a besoin d’aide pour se déplacer, ou des deux \?/u);
  assert.match(project.prompt, /Pouvez-vous vous déplacer et vous mettre à l’abri sans aide \?/u);
  assert.match(project.prompt, /simple question documentaire, une définition, un test de sirène, une demande historique ou un ordre officiel d’évacuation/u);
  assert.match(project.prompt, /Ne pose jamais deux questions dans le même tour/u);
  assert.match(project.prompt, /Arrête la qualification dès que tu disposes des informations minimales/u);

  const aloneOrGroup = project.prompt.indexOf("Êtes-vous seul ou avec d’autres personnes ?");
  const injury = project.prompt.indexOf("Êtes-vous blessé, ou une personne avec vous est-elle blessée ?", aloneOrGroup);
  const vulnerability = project.prompt.indexOf("Y a-t-il avec vous un enfant, une personne qui a besoin d’aide pour se déplacer, ou les deux ?", injury);
  assert.ok(aloneOrGroup >= 0 && aloneOrGroup < injury && injury < vulnerability);
  assert.match(project.prompt, /Seulement si l’appelant confirme qu’il n’y a pas de personne blessée/u);
  assert.match(project.prompt, /Gardez l’enfant et la personne ayant besoin d’aide avec vous dans le même lieu sûr et accessible/u);
});

test("prompt pins the official French siren and monthly-test durations", () => {
  assert.match(
    project.prompt,
    /trois séquences d’une minute et quarante et une secondes, séparées par cinq secondes de silence/iu,
  );
  assert.match(
    project.prompt,
    /une seule séquence d’une minute et quarante et une secondes/iu,
  );
  assert.match(project.prompt, /N’invente jamais une séquence de quinze ou trente-cinq secondes/iu);
});

test("prompt keeps 114 restricted and pins documentary and relay fallbacks", () => {
  assert.match(project.prompt, /Le cent quatorze n’est jamais une ligne générale d’information/u);
  assert.match(project.prompt, /Ne le propose jamais comme ligne d’information, alternative générale au cent douze/u);
  assert.match(project.prompt, /Non\. Gardez les lignes d’urgence libres\. Appelez uniquement pour une urgence réelle/u);
  assert.match(project.prompt, /appelé di krim/u);
  assert.match(project.prompt, /Cette démonstration concerne uniquement les procédures et les numéros officiels en France/u);
  assert.match(project.prompt, /Cette question est hors du périmètre de la démonstration/u);
  assert.match(project.prompt, /Je ne peux pas vous transférer à un opérateur humain/u);
  assert.match(project.prompt, /Je ne peux ni prévenir la préfecture ni transmettre un signalement/u);
});

test("active external incident preserves the exact shelter instruction then asks one context question", () => {
  assert.match(
    project.prompt,
    /Commence toujours par ces trois phrases exactes[\s\S]*Entrez immédiatement dans un bâtiment en dur\. Fermez les portes, les fenêtres et les aérations\. Arrêtez la ventilation et la climatisation\./u,
  );
  assert.match(project.prompt, /incident extérieur qui l’affecte actuellement[\s\S]*ajoute immédiatement et uniquement : « Êtes-vous seul ou avec d’autres personnes \? »/u);
  assert.match(project.prompt, /la question contextuelle vient seulement après elles/u);
  assert.match(project.prompt, /Exception unique : pour un accident industriel extérieur[\s\S]*soit quatre phrases courtes au total/u);
  assert.match(project.prompt, /répète mot pour mot une situation industrielle déjà comprise[\s\S]*ne répète pas cette question/u);
});

test("an official evacuation order overrides the generic no-evacuation fallback", () => {
  assert.match(project.prompt, /Évacuation sans ordre officiel/u);
  assert.match(project.prompt, /Si l’appelant ne cite aucun ordre officiel d’évacuation/u);
  assert.match(
    project.prompt,
    /Si l’appelant cite au contraire un ordre d’évacuation provenant de F R Alerte, de la préfecture, du maire ou des secours/u,
  );
  assert.match(project.prompt, /ne donne jamais la réponse ci-dessus/u);
  assert.match(project.prompt, /Si une personne ne peut pas évacuer sans assistance, appelez le cent douze et signalez son besoin d’assistance/u);
  assert.match(project.prompt, /ne donne jamais ensuite une consigne de rester à l’abri/u);
  assert.match(project.prompt, /Puis appelle immédiatement `end_call`, sans autre phrase/u);
});

test("school and evacuation-rumor branches stay exclusive", () => {
  assert.match(
    project.prompt,
    /Cette réponse est exclusive[\s\S]*n’ajoute ensuite ni mise à l’abri, ni question sur les occupants, ni commentaire/u,
  );
  assert.match(
    project.prompt,
    /Un voisin, un proche, une rumeur ou un message non attribué n’est jamais une autorité/u,
  );
  assert.match(
    project.prompt,
    /prononce uniquement la réponse exacte d’évacuation sans ordre officiel/u,
  );
});

test("the guided shelter flow ends qualification with the official follow-up actions", () => {
  assert.match(
    project.prompt,
    /Si l’appelant confirme qu’il n’y a ni blessé, ni enfant, ni personne ayant besoin d’aide pour se déplacer, dis exactement/u,
  );
  assert.match(project.prompt, /ruban adhésif large, calfeutrez les ouvertures et les aérations/u);
  assert.match(project.prompt, /Éloignez-vous des fenêtres, ne fumez pas et évitez toute flamme ou étincelle/u);
});

test("prompt discloses the prototype address limitation without collecting location", () => {
  assert.match(
    project.prompt,
    /Cette démonstration ne peut ni vous localiser ni vérifier votre zone\. L’outil de détection d’adresse sera connecté une fois le bot mis en production\. Ne communiquez pas votre adresse ici\./u,
  );
  assert.match(project.prompt, /Ne demande et ne répète jamais une adresse/u);
  assert.match(project.prompt, /N’invente jamais une position, une commune, une distance, un itinéraire ou un périmètre/u);
  assert.match(project.prompt, /si le même message contient une adresse et un `danger_vital`, ne prononce aucune phrase sur l’adresse ou la localisation/u);
});

test("prompt distinguishes an internal fire from an external industrial shelter order", () => {
  assert.match(project.prompt, /La mise à l’abri contre un danger industriel extérieur ne s’applique jamais dans un local où le feu ou la fumée a pris naissance/u);
  assert.match(project.prompt, /pose exactement et uniquement : « Pouvez-vous sortir sans traverser la fumée \? » Attends sa réponse/u);
  assert.match(project.prompt, /« Évacuez, fermez la porte derrière vous et n’utilisez pas l’ascenseur\. Une fois en sécurité, appelez le dix-huit ou le cent douze\. » Puis appelle immédiatement `end_call`/u);
  assert.match(project.prompt, /N’entrez pas dans la fumée\. Restez derrière une porte fermée/u);
  assert.match(project.prompt, /signalez-vous à une fenêtre\. » Puis appelle immédiatement `end_call`/u);
  assert.match(project.prompt, /personne inconsciente.*reste un `danger_vital`/su);
});

test("life-threatening escalation remains exact and ends the session immediately", () => {
  assert.match(
    project.prompt,
    /Dis exactement : « Votre situation peut être grave\. Raccrochez maintenant et appelez immédiatement le cent douze, ou demandez à une personne près de vous de le faire\. Cette démonstration ne peut pas prévenir ni transférer les secours\. »/u,
  );
  assert.match(project.prompt, /Immédiatement après la réponse exacte, appelle `end_call`, sans formule d’au revoir ni message supplémentaire/u);
});

test("prompt closes exactly once and then invokes the end-call tool", () => {
  assert.match(
    project.prompt,
    /Suivez F R Alerte et la préfecture\. En danger immédiat, appelez le cent douze\. Prenez soin de vous\./u,
  );
  assert.match(project.prompt, /appelle immédiatement l’outil système `end_call`, sans lui fournir de message d’au revoir supplémentaire/u);
  assert.match(project.prompt, /n’attends pas un second au revoir et ne prononce plus rien/u);
  assert.match(project.prompt, /Si une question de sécurité attend encore une réponse, un simple « merci » n’est pas terminal/u);
  assert.match(project.prompt, /ne répète jamais une consigne déjà donnée/u);
  assert.match(project.prompt, /Si elle vient d’être donnée, applique directement la formule de clôture/u);
  assert.match(project.prompt, /Ne relance jamais une troisième fois/u);
  assert.match(project.prompt, /Restez dans le lieu sûr le plus proche sans traverser de fumée/u);
  assert.match(project.prompt, /Pour un `danger_vital`.*puis appelle `end_call`/su);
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

  const missingEndCall = structuredClone(remote);
  missingEndCall.conversation_config.agent.prompt.built_in_tools.end_call = null;
  assert.throws(
    () => verifyAgentSnapshot(missingEndCall, payload),
    /remote_end_call_type_mismatch/,
  );

  const loopingEndCall = structuredClone(remote);
  loopingEndCall.conversation_config.agent.prompt.built_in_tools.end_call.description =
    "Dire au revoir et continuer la conversation.";
  assert.throws(
    () => verifyAgentSnapshot(loopingEndCall, payload),
    /remote_end_call_description_mismatch/,
  );

  const wrongOutputFormat = structuredClone(remote);
  wrongOutputFormat.conversation_config.tts.agent_output_audio_format = "pcm_24000";
  assert.throws(
    () => verifyAgentSnapshot(wrongOutputFormat, payload),
    /remote_tts_output_format_mismatch/,
  );
});
