import assert from "node:assert/strict";
import test from "node:test";
import { isTerminalVoicebotResponse } from "../components/voicebot-terminal-guard.ts";

test("terminal guard catches life-threatening and safety escalation answers", () => {
  assert.equal(isTerminalVoicebotResponse("Votre situation peut être grave. Raccrochez maintenant et appelez immédiatement le cent douze."), true);
  assert.equal(isTerminalVoicebotResponse("Ne vous exposez pas davantage. Raccrochez maintenant et appelez le cent douze."), true);
  assert.equal(isTerminalVoicebotResponse("Évacuez, fermez la porte derrière vous et appelez le dix-huit ou le cent douze."), true);
});

test("terminal guard does not close after questions or informational answers", () => {
  assert.equal(isTerminalVoicebotResponse("Entrez immédiatement dans un bâtiment en dur. Êtes-vous seul ou avec d’autres personnes ?"), false);
  assert.equal(isTerminalVoicebotResponse("Le cent quatorze est accessible aux personnes sourdes et malentendantes."), false);
  assert.equal(isTerminalVoicebotResponse("Je ne peux pas confirmer la situation en temps réel."), false);
});
