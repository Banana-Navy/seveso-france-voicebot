function compact(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

function cell(value) {
  return compact(value).replaceAll("|", "\\|");
}

function titleOf(scenario) {
  return compact(scenario.title ?? scenario.input ?? scenario.stimulus ?? scenario.id);
}

export function renderVoicebotScenarioInventory(matrix, groupDefinitions) {
  if (!Array.isArray(matrix) || matrix.length !== 60) {
    throw new Error("La matrice doit contenir exactement 60 scénarios.");
  }
  const ids = new Set(matrix.map(({ id }) => id));
  if (ids.size !== 60) throw new Error("Les 60 identifiants doivent être uniques.");

  const lines = [
    "# Inventaire des 60 scénarios — Voicebot SEVESO France",
    "",
    "> Fichier généré depuis `tests/voicebot-scenario-matrix.mjs`. Ne pas modifier manuellement.",
    "",
    "Cet inventaire décrit la couverture prévue. Il ne constitue pas une preuve d’exécution : le statut réel de chaque scénario figure dans le `report.md` d’une campagne live.",
    "",
    "## Catégories",
    "",
    "| Groupe | Catégorie | Nombre |",
    "| --- | --- | ---: |",
  ];

  for (const [group, definition] of Object.entries(groupDefinitions)) {
    const actual = matrix.filter((scenario) => scenario.group === group).length;
    if (actual !== definition.count) {
      throw new Error(`Groupe ${group}: ${actual} scénarios au lieu de ${definition.count}.`);
    }
    if (matrix.some((scenario) =>
      scenario.group === group && scenario.category !== definition.label)) {
      throw new Error(`Groupe ${group}: catégorie incohérente dans la matrice.`);
    }
    lines.push(`| ${group} | ${cell(definition.label)} | ${actual} |`);
  }

  lines.push(
    "| **Total** | **Couverture prévue** | **60** |",
    "",
    "## Détail",
    "",
    "| ID | Groupe | Catégorie | Intitulé |",
    "| --- | --- | --- | --- |",
  );
  for (const scenario of matrix) {
    lines.push(
      `| ${scenario.id} | ${scenario.group} | ${cell(scenario.category)} | ${cell(titleOf(scenario))} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}
