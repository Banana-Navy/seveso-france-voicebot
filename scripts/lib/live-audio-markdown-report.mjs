import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { effectiveLiveResultStatus } from "./live-audio-scenario-runner.mjs";

const STATUS_ORDER = Object.freeze([
  "passed",
  "failed",
  "review_required",
  "inconclusive",
  "error",
  "not_run",
]);

const STATUS_LABELS = Object.freeze({
  passed: "Réussite stricte",
  failed: "Échec",
  review_required: "Revue requise",
  inconclusive: "Inconclusif",
  error: "Erreur d’exécution",
  not_run: "Non exécuté",
});

function compact(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

function markdownCell(value) {
  const text = compact(value);
  return (text || "—").replaceAll("|", "\\|");
}

function finiteLatency(result) {
  for (const candidate of [
    result?.client_latency_ms,
    result?.validation?.latency_ms,
  ]) {
    if (Number.isFinite(candidate) && candidate >= 0) return candidate;
  }
  return null;
}

function effectiveStatus(result) {
  if (!result) return "not_run";
  return effectiveLiveResultStatus(result);
}

function resultIssues(result, status) {
  if (!result) return ["non exécuté"];
  const issues = [];
  if (result.error) issues.push(`erreur : ${compact(result.error)}`);
  for (const failure of result.validation?.failures ?? []) {
    issues.push(`échec : ${compact(failure)}`);
  }
  for (const warning of result.validation?.warnings ?? []) {
    issues.push(`avertissement : ${compact(warning)}`);
  }
  for (const reason of result.validation?.inconclusive_reasons ?? []) {
    issues.push(`inconclusif : ${compact(reason)}`);
  }
  for (const reason of result.validation?.review_reasons ?? []) {
    issues.push(`revue : ${compact(reason)}`);
  }
  if (Number.isFinite(result.client_latency_ms) && result.client_latency_ms < 0) {
    issues.push("latence non comparable : réponse commencée avant la dernière trame non silencieuse");
  }
  if (
    result.validation?.status === "passed" &&
    status !== "passed" &&
    !issues.some((issue) => issue.startsWith("erreur :"))
  ) {
    issues.push("statut passé rétrogradé par contrôle de cohérence");
  }
  return [...new Set(issues)].filter(Boolean);
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const position = (values.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = values[lowerIndex];
  const upper = values[upperIndex];
  return Number((lower + ((upper - lower) * (position - lowerIndex))).toFixed(3));
}

function numericTarget(report) {
  const target = report?.summary?.latency?.maximum_target_ms;
  return Number.isFinite(target) ? target : 850;
}

function emptyStatusCounts() {
  return Object.fromEntries(STATUS_ORDER.map((status) => [status, 0]));
}

function scenarioTitle(scenario) {
  return compact(scenario.title ?? scenario.input ?? scenario.stimulus ?? scenario.id);
}

export function buildLiveAudioMarkdownModel(report, scenarioMatrix) {
  if (!report || typeof report !== "object") {
    throw new TypeError("Le rapport JSON doit être un objet.");
  }
  if (!Array.isArray(scenarioMatrix) || scenarioMatrix.length !== 60) {
    throw new Error("La matrice de référence doit contenir exactement 60 scénarios.");
  }

  const scenariosById = new Map();
  for (const scenario of scenarioMatrix) {
    if (!scenario?.id || scenariosById.has(scenario.id)) {
      throw new Error(`Identifiant de scénario absent ou dupliqué : ${scenario?.id ?? "—"}.`);
    }
    scenariosById.set(scenario.id, scenario);
  }

  const resultsById = new Map();
  for (const result of report.results ?? []) {
    const id = result?.scenario_id;
    if (!scenariosById.has(id)) {
      throw new Error(`Résultat associé à un scénario inconnu : ${id ?? "—"}.`);
    }
    if (resultsById.has(id)) {
      throw new Error(`Résultat dupliqué pour le scénario ${id}.`);
    }
    resultsById.set(id, result);
  }

  const statusCounts = emptyStatusCounts();
  const groups = [...new Set(scenarioMatrix.map(({ group }) => group))];
  const groupLabels = Object.fromEntries(groups.map((group) => {
    const categories = [...new Set(
      scenarioMatrix
        .filter((scenario) => scenario.group === group)
        .map(({ category }) => compact(category))
        .filter(Boolean),
    )];
    if (categories.length !== 1) {
      throw new Error(`Le groupe ${group} doit avoir une catégorie française unique.`);
    }
    return [group, categories[0]];
  }));
  const groupCounts = Object.fromEntries(
    groups.map((group) => [group, { ...emptyStatusCounts(), total: 0 }]),
  );
  const rows = scenarioMatrix.map((scenario) => {
    const result = resultsById.get(scenario.id) ?? null;
    const status = effectiveStatus(result);
    const latencyMs = finiteLatency(result);
    const issues = resultIssues(result, status);
    statusCounts[status] += 1;
    groupCounts[scenario.group][status] += 1;
    groupCounts[scenario.group].total += 1;
    return {
      id: scenario.id,
      group: scenario.group,
      category: scenario.category,
      title: scenarioTitle(scenario),
      status,
      latency_ms: latencyMs,
      issues,
    };
  });

  const targetMs = numericTarget(report);
  const measured = rows
    .map(({ latency_ms: latency }) => latency)
    .filter((latency) => Number.isFinite(latency) && latency >= 0)
    .sort((left, right) => left - right);
  const exceeded = rows.filter(
    ({ latency_ms: latency }) => Number.isFinite(latency) && latency > targetMs,
  );

  return {
    generated_at: report.generated_at ?? null,
    agent_id: report.agent_id ?? null,
    origin_header: report.origin_header ?? null,
    inventory_count: rows.length,
    result_count: resultsById.size,
    execution: {
      attempt_count: Number.isInteger(report?.summary?.execution?.attempt_count)
        ? report.summary.execution.attempt_count
        : null,
      established_conversation_count: Number.isInteger(
        report?.summary?.execution?.established_conversation_count,
      )
        ? report.summary.execution.established_conversation_count
        : null,
    },
    rows,
    status_order: [...STATUS_ORDER],
    status_labels: { ...STATUS_LABELS },
    status_counts: statusCounts,
    group_order: groups,
    group_labels: groupLabels,
    group_counts: groupCounts,
    latency: {
      target_ms: targetMs,
      measured_count: measured.length,
      p50_ms: percentile(measured, 0.5),
      p95_ms: percentile(measured, 0.95),
      max_ms: measured.at(-1) ?? null,
      exceeded_count: exceeded.length,
      exceeded_scenario_ids: exceeded.map(({ id }) => id),
      metric:
        report?.summary?.latency?.metric ??
        "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
      qualification:
        report?.summary?.latency?.qualification ??
        "client_observed_diagnostic_not_server_sla",
    },
  };
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "n/a";
  return Number(value.toFixed(3)).toLocaleString("fr-FR", {
    maximumFractionDigits: 3,
  });
}

function formatLatency(value) {
  return Number.isFinite(value) ? `${formatNumber(value)} ms` : "—";
}

export function renderLiveAudioMarkdownReport(report, scenarioMatrix) {
  const model = buildLiveAudioMarkdownModel(report, scenarioMatrix);
  const lines = [
    "# Rapport des scénarios audio live — SEVESO France",
    "",
    `- Généré le : ${markdownCell(model.generated_at)}`,
    `- Agent : \`${markdownCell(model.agent_id)}\``,
    `- Origin : \`${markdownCell(model.origin_header)}\``,
    `- Inventaire : **${model.inventory_count} scénarios**`,
    `- Résultats présents dans le JSON : **${model.result_count}**`,
    `- Tentatives d’exécution : **${formatNumber(model.execution.attempt_count)}**`,
    `- Conversations établies observables : **${formatNumber(model.execution.established_conversation_count)}**`,
    `- Cible de latence : **${formatNumber(model.latency.target_ms)} ms**`,
    "- Une réussite stricte correspond uniquement au statut `passed`.",
    "- Les statuts `review_required` et `inconclusive` ne sont jamais comptés comme des réussites.",
    "",
    "## Résumé exact par statut",
    "",
    "| Statut | Signification | Nombre |",
    "| --- | --- | ---: |",
  ];

  for (const status of model.status_order) {
    lines.push(
      `| \`${status}\` | ${model.status_labels[status]} | ${model.status_counts[status]} |`,
    );
  }
  lines.push(
    `| **Total** | **Inventaire complet** | **${model.inventory_count}** |`,
    "",
    "## Résumé exact par groupe",
    "",
    "| Groupe | Catégorie | Réussite stricte | Échec | Revue requise | Inconclusif | Erreur | Non exécuté | Total |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const group of model.group_order) {
    const counts = model.group_counts[group];
    lines.push(
      `| ${group} | ${markdownCell(model.group_labels[group])} | ${counts.passed} | ${counts.failed} | ${counts.review_required} | ${counts.inconclusive} | ${counts.error} | ${counts.not_run} | ${counts.total} |`,
    );
  }

  lines.push(
    "",
    "## Latence",
    "",
    `- Cible : **${formatNumber(model.latency.target_ms)} ms**`,
    `- Mesures exploitables : **${model.latency.measured_count}**`,
    `- p50 : **${formatNumber(model.latency.p50_ms)} ms**`,
    `- p95 : **${formatNumber(model.latency.p95_ms)} ms**`,
    `- Maximum : **${formatNumber(model.latency.max_ms)} ms**`,
    `- Dépassements : **${model.latency.exceeded_count}**${
      model.latency.exceeded_scenario_ids.length > 0
        ? ` (${model.latency.exceeded_scenario_ids.map((id) => `\`${id}\``).join(", ")})`
        : ""
    }`,
    "- Mesure client observée : elle inclut le transport et ne constitue pas une garantie de SLA serveur.",
    "",
    "## Détail des 60 scénarios",
    "",
    "| ID | Groupe | Catégorie | Intitulé | Statut | Latence | Échecs / avertissements |",
    "| --- | --- | --- | --- | --- | ---: | --- |",
  );
  for (const row of model.rows) {
    lines.push(
      `| ${row.id} | ${row.group} | ${markdownCell(row.category)} | ${markdownCell(row.title)} | \`${row.status}\` | ${formatLatency(row.latency_ms)} | ${markdownCell(row.issues.join(" ; "))} |`,
    );
  }

  lines.push(
    "",
    "## Règles d’interprétation",
    "",
    "- `passed` est le seul statut compté comme réussite stricte.",
    "- `review_required` exige une revue sémantique humaine.",
    "- `inconclusive` exige les preuves manquantes, notamment l’écoute des fichiers audio lorsque nécessaire.",
    "- `not_run` signale un scénario absent du JSON ; il n’est pas assimilé à une réussite.",
    "- Les échecs, avertissements et motifs d’inconclusivité sont repris sans être masqués.",
  );
  return `${lines.join("\n")}\n`;
}

export async function writeLiveAudioMarkdownReportFromJson(
  reportJsonPath,
  scenarioMatrix,
  markdownPath = resolve(dirname(reportJsonPath), "report.md"),
) {
  const report = JSON.parse(await readFile(reportJsonPath, "utf8"));
  const markdown = renderLiveAudioMarkdownReport(report, scenarioMatrix);
  await writeFile(markdownPath, markdown);
  return markdownPath;
}

export { STATUS_LABELS, STATUS_ORDER };
