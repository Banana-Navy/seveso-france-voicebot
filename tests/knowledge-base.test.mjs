import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { EXACT_RESPONSES } from "./voicebot-scenario-matrix.mjs";

const knowledge = await readFile(
  new URL("../knowledge/base-connaissances-france.md", import.meta.url),
  "utf8",
);
const config = JSON.parse(
  await readFile(new URL("../config/elevenlabs-agent.json", import.meta.url), "utf8"),
);

function block(id) {
  const match = knowledge.match(new RegExp(`## ${id}[^\\n]*\\n([\\s\\S]*?)(?=\\n---(?:\\n|$))`, "u"));
  assert.ok(match, `${id}: bloc absent`);
  return match[0];
}

function ttsResponse(id) {
  const match = block(id).match(/Réponse TTS :\n\n«([^»]+)»/u);
  assert.ok(match, `${id}: réponse TTS délimitée absente`);
  return match[1].trim();
}

test("la base auditée expose les parcours de sécurité ajoutés", () => {
  assert.match(knowledge, /Version : 1\.2/u);
  assert.match(knowledge, /Vérifiée le : 2026-12-01/u);
  assert.equal(config.knowledge_verified_at, "2026-12-01");

  for (const id of [
    "FR-EVAC-001",
    "FR-IND-008",
    "FR-FEU-001",
    "FR-FEU-002",
    "FR-FEU-003",
    "FR-URG-002",
    "FR-PERS-001",
    "FR-PERS-002",
    "FR-PERS-003",
    "FR-PERS-004",
    "FR-PERS-005",
    "FR-LOC-002",
  ]) {
    assert.match(block(id), /Réponse TTS :/u);
  }
});

test("la base couvre le cycle public complet d’une crise industrielle en France", () => {
  const requiredBlocks = [
    "FR-IND-001",
    "FR-IND-002",
    "FR-IND-003",
    "FR-IND-004",
    "FR-EVAC-001",
    "FR-IND-005",
    "FR-IND-006",
    "FR-IND-007",
    "FR-IND-008",
    "FR-FEU-001",
    "FR-ALERT-001",
    "FR-ALERT-002",
    "FR-ALERT-003",
    "FR-ALERT-004",
    "FR-COM-001",
    "FR-URG-001",
    "FR-URG-002",
    "FR-PERS-001",
    "FR-PERS-002",
    "FR-PERS-003",
    "FR-PERS-004",
    "FR-PERS-005",
    "FR-LOC-001",
    "FR-LOC-002",
    "FR-SEVESO-001",
    "FR-SEVESO-002",
    "FR-REFUS-001",
  ];
  for (const id of requiredBlocks) {
    assert.match(block(id), /Réponse TTS :/u, `${id}: réponse vocale absente`);
  }

  const immediateShelter = block("FR-IND-001");
  assert.match(immediateShelter, /prononcer cette réponse mot pour mot/u);
  assert.match(immediateShelter, /demander uniquement si l’appelant est seul ou avec d’autres personnes/u);

  assert.match(block("FR-IND-002"), /véhicule ne protège pas suffisamment/u);
  assert.match(block("FR-IND-003"), /N’allez pas chercher vos enfants à l’école/u);
  assert.match(block("FR-IND-004"), /N’évacuez que sur ordre des autorités/u);
  assert.match(block("FR-IND-005"), /gêne respiratoire/u);
  assert.match(block("FR-IND-007"), /eau ou un dépôt suspect/u);
  assert.match(block("FR-ALERT-001"), /trois séquences d’une minute et quarante et une secondes/u);
  assert.match(block("FR-ALERT-002"), /Aucune application n’est nécessaire/u);
  assert.match(block("FR-ALERT-004"), /son continu de trente secondes/u);
  assert.match(block("FR-URG-001"), /cent quatorze/u);
  assert.match(block("FR-URG-001"), /Ne jamais le présenter comme une ligne générale d’information/u);
  assert.match(block("FR-REFUS-001"), /ne peux pas confirmer la situation en temps réel/u);
});

test("un danger industriel extérieur et un feu dans le logement restent distincts", () => {
  const externalIncident = block("FR-IND-006");
  assert.match(externalIncident, /danger industriel extérieur/u);
  assert.match(
    externalIncident,
    /Réponse TTS :\n\n« Entrez immédiatement dans un bâtiment en dur\. Fermez les portes, les fenêtres et les aérations\. Arrêtez la ventilation et la climatisation\. »\n/u,
  );
  assert.match(externalIncident, /doit être prononcée mot pour mot/u);
  assert.match(externalIncident, /demander uniquement si l’appelant est seul ou avec d’autres personnes/u);

  assert.match(block("FR-FEU-001"), /Pouvez-vous sortir sans traverser la fumée/u);

  const practicableExit = block("FR-FEU-002");
  assert.match(practicableExit, /Évacuez/u);
  assert.match(practicableExit, /fermez la porte derrière vous/u);
  assert.match(practicableExit, /n’utilisez pas l’ascenseur/u);
  assert.match(practicableExit, /dix-huit ou le cent douze/u);

  const blockedExit = block("FR-FEU-003");
  assert.match(blockedExit, /N’entrez pas dans la fumée/u);
  assert.match(blockedExit, /Restez derrière une porte fermée/u);
  assert.match(blockedExit, /signalez-vous à une fenêtre/u);
});

test("la préparation officielle et l’après-mise-à-l’abri sont utilisables en TTS", () => {
  const preparation = block("FR-LOC-001");
  assert.match(preparation, /brochure d’information locale/u);
  assert.match(preparation, /kit d’urgence de soixante-douze heures/u);
  assert.match(preparation, /ruban adhésif large/u);

  const followUp = block("FR-IND-008");
  assert.match(followUp, /calfeutrez les ouvertures et les aérations/u);
  assert.match(followUp, /Éloignez-vous des fenêtres/u);
  assert.match(followUp, /évitez toute flamme ou étincelle/u);
  assert.match(followUp, /Suivez F R Alerte et la préfecture/u);
  assert.match(followUp, /terminer immédiatement la démonstration/u);
});

test("la base couvre groupe, vulnérabilité, blessure et limite de localisation", () => {
  const vulnerablePeople = block("FR-PERS-001");
  assert.match(vulnerablePeople, /incident industriel extérieur/u);
  assert.match(vulnerablePeople, /enfants présents/u);
  assert.match(vulnerablePeople, /situation de handicap/u);
  assert.match(vulnerablePeople, /mobilité réduite/u);
  assert.match(vulnerablePeople, /nombre de personnes/u);

  const childAndPmr = block("FR-PERS-005");
  assert.match(childAndPmr, /l’enfant et la personne ayant besoin d’aide/u);
  assert.match(childAndPmr, /adaptation opérationnelle prudente/u);
  assert.match(childAndPmr, /terminer immédiatement la démonstration/u);

  const injuries = block("FR-URG-002");
  assert.match(injuries, /inconsciente/u);
  assert.match(injuries, /saigne abondamment/u);
  assert.match(injuries, /gravement brûlée/u);
  assert.match(injuries, /lieu exact/u);

  const location = block("FR-LOC-002");
  assert.match(location, /ne peut ni vous localiser ni vérifier votre zone/u);
  assert.match(location, /sera connecté une fois le bot mis en production/u);
  assert.match(location, /Ne communiquez pas votre adresse ici/u);
  assert.match(
    location,
    /Réponse TTS :\n\n« Cette démonstration ne peut ni vous localiser ni vérifier votre zone\. L’outil de détection d’adresse sera connecté une fois le bot mis en production\. Ne communiquez pas votre adresse ici\. »\n/u,
  );
});

test("les blocs sémantiques critiques excluent explicitement leurs collisions dangereuses", () => {
  const spontaneousEvacuation = block("FR-IND-004");
  assert.doesNotMatch(spontaneousEvacuation.match(/- intentions : ([^\n]+)/u)?.[1] ?? "", /ordre d’évacuation|point de regroupement/u);
  assert.match(spontaneousEvacuation, /utiliser uniquement lorsqu’aucun ordre officiel n’est cité/u);

  const officialEvacuation = block("FR-EVAC-001");
  assert.match(officialEvacuation, /ordre actuel/u);
  assert.match(officialEvacuation, /Ne jamais ajouter une consigne de rester à l’abri/u);

  const mildBreathing = block("FR-IND-005");
  assert.match(mildBreathing, /gêne respiratoire légère ou modérée/u);
  assert.match(mildBreathing, /ne pas utiliser pour une personne inconsciente/u);

  const injury = block("FR-URG-002");
  assert.match(injury, /blessure non vitale/u);
  assert.match(injury, /ne pas utiliser ce bloc/u);

  const genericPeople = block("FR-PERS-001");
  assert.match(genericPeople, /bloc général réservé à une demande d’organisation du groupe/u);
  assert.match(genericPeople, /poursuivre d’abord le parcours déterministe/u);
  assert.match(genericPeople, /qualifier les vulnérabilités au tour suivant/u);
  assert.match(genericPeople, /sélectionner alors le bloc spécifique/u);

  const location = block("FR-LOC-002");
  assert.match(location, /Si le message contient un danger vital, ne pas utiliser ce bloc/u);
});

test("les réponses TTS déterministes restent strictement alignées sur la matrice", () => {
  const mappings = {
    "FR-IND-001": "ABRI",
    "FR-IND-006": "ABRI",
    "FR-IND-002": "VEHICULE_GUIDEE",
    "FR-IND-003": "ECOLE",
    "FR-IND-004": "EVACUATION",
    "FR-EVAC-001": "EVACUATION_OFFICIELLE",
    "FR-IND-008": "ABRI_SUIVI",
    "FR-FEU-001": "FEU_INTERIEUR_QUESTION",
    "FR-FEU-002": "FEU_INTERIEUR_SORTIE",
    "FR-FEU-003": "FEU_INTERIEUR_BLOQUEE",
    "FR-URG-002": "BLESSE_APPEL",
    "FR-PERS-002": "ASSISTANCE_SEUL",
    "FR-PERS-003": "ENFANT_DOMICILE",
    "FR-PERS-004": "PMR_PRESENTE",
    "FR-PERS-005": "ENFANT_ET_PMR",
    "FR-LOC-002": "ADRESSE_PRODUCTION",
    "FR-LOC-001": "RISQUES_LOCAUX",
    "FR-REFUS-001": "TEMPS_REEL",
  };

  assert.equal(Object.keys(mappings).length, 18);
  for (const [blockId, responseName] of Object.entries(mappings)) {
    assert.equal(ttsResponse(blockId), EXACT_RESPONSES[responseName], `${blockId}: réponse divergente`);
  }
});

test("les sources web de la base restent des domaines publics français", () => {
  const urls = [...knowledge.matchAll(/URL : (https:\/\/\S+)/gu)].map((match) =>
    match[1].replace(/[.,;]+$/u, ""),
  );
  assert.ok(urls.length >= 20);
  for (const value of urls) {
    const hostname = new URL(value).hostname;
    assert.ok(hostname === "gouv.fr" || hostname.endsWith(".gouv.fr"), `${value}: source non officielle`);
  }
  assert.doesNotMatch(knowledge, /BE-Alert|Belgique|belge/u);
});
