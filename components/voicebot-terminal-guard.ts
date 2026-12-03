const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();

/** Detect only deterministic responses that are terminal in the safety flow. */
export function isTerminalVoicebotResponse(message: string) {
  const text = normalize(message);
  if (!text) return false;

  if (text.includes("raccrochez maintenant") && text.includes("cent douze")) return true;
  if (text.includes("ne vous exposez pas davantage") && text.includes("cent douze")) return true;
  if (text.includes("suivez exactement l'horaire") && text.includes("point de rassemblement")) return true;
  if (text.includes("appelez maintenant le cent douze") && text.includes("vous etes seul")) return true;
  if (text.includes("appelez le dix-huit ou le cent douze") && (text.includes("evacuez") || text.includes("restez derriere une porte fermee"))) return true;
  if (text.includes("signalez son besoin d'assistance") && text.includes("cent douze")) return true;
  if (text.includes("suivez f r alerte et la prefecture") && (text.includes("gardez l'enfant") || text.includes("ruban adhesif large") || text.includes("prenez soin de vous"))) return true;
  return false;
}
