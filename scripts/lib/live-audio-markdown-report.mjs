import { readFile, writeFile } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  posix,
  relative,
  resolve,
  win32,
} from "node:path";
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

const VOICE_STATUS_ORDER = Object.freeze([
  "not_measured",
  "passed",
  "review_required",
  "failed",
]);

function compact(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

function markdownCell(value) {
  const text = compact(value);
  return (text || "—").replaceAll("|", "\\|");
}

function finiteLatency(result) {
  for (const candidate of [
    result?.max_turn_latency_ms,
    result?.evidence?.max_turn_latency_ms,
    result?.validation?.max_turn_latency_ms,
    result?.client_latency_ms,
    result?.validation?.latency_ms,
  ]) {
    if (Number.isFinite(candidate) && candidate >= 0) return candidate;
  }
  return null;
}

function finiteTurnLatencies(result) {
  const candidates = [
    result?.turn_latency_ms,
    result?.evidence?.turn_latency_ms,
    result?.validation?.turn_latency_ms,
  ];
  const values = candidates.find(Array.isArray);
  if (!values) return [];
  return values.map((value) => Number.isFinite(value) && value >= 0 ? value : null);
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

function portablePath(value) {
  return String(value).replaceAll("\\", "/");
}

function pathStaysInside(relativePath, pathApi) {
  return relativePath !== ".." &&
    !relativePath.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relativePath);
}

function safePathBasename(value) {
  const portable = portablePath(value).replace(/\/+$/u, "");
  return posix.basename(portable) || null;
}

function relativeWavPath(file, reportDirectory) {
  const path = String(file ?? "").trim();
  if (!path) return null;

  if (/^file:/iu.test(path)) {
    try {
      return safePathBasename(decodeURIComponent(new URL(path).pathname));
    } catch {
      return safePathBasename(path);
    }
  }

  if (win32.isAbsolute(path)) {
    if (reportDirectory && win32.isAbsolute(reportDirectory)) {
      const relativePath = win32.relative(
        win32.resolve(reportDirectory),
        win32.resolve(path),
      );
      if (pathStaysInside(relativePath, win32)) {
        return portablePath(relativePath || win32.basename(path));
      }
    }
    return win32.basename(path) || null;
  }

  if (isAbsolute(path)) {
    if (reportDirectory) {
      const relativePath = relative(resolve(reportDirectory), resolve(path));
      if (pathStaysInside(relativePath, { isAbsolute, sep: "/" })) {
        return portablePath(relativePath || basename(path));
      }
    }
    return basename(path) || null;
  }

  const normalizedPath = posix.normalize(portablePath(path));
  if (
    normalizedPath === ".." ||
    normalizedPath.startsWith("../") ||
    posix.isAbsolute(normalizedPath)
  ) {
    return safePathBasename(normalizedPath);
  }
  if (reportDirectory) {
    const root = resolve(reportDirectory);
    const candidate = resolve(root, normalizedPath);
    const relativePath = relative(root, candidate);
    if (!pathStaysInside(relativePath, { isAbsolute, sep: "/" })) {
      return safePathBasename(normalizedPath);
    }
    return portablePath(relativePath || safePathBasename(normalizedPath));
  }
  return normalizedPath.replace(/^\.\//u, "");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizedVoiceStatus(quality) {
  if (!isRecord(quality)) return "not_measured";
  if ((quality.objective_failures?.length ?? 0) > 0) return "failed";
  if (quality.objective_status === "failed") return "failed";
  if ((quality.review_reasons?.length ?? 0) > 0) return "review_required";
  if (quality.objective_status === "review_required") return "review_required";
  if (quality.objective_status === "passed") return "passed";
  return "not_measured";
}

function topLevelVoiceEntries(result) {
  const voiceQuality = result?.voice_quality;
  if (Array.isArray(voiceQuality)) {
    return voiceQuality
      .filter(isRecord)
      .map((entry, index) => ({
        event_id: entry.event_id ?? null,
        response_ordinal: entry.response_ordinal ?? null,
        label: Number.isFinite(entry.response_ordinal)
          ? `audio ${entry.response_ordinal}`
          : `audio ${index + 1}`,
        quality: isRecord(entry.voice_quality) ? entry.voice_quality : entry,
      }));
  }
  if (!isRecord(voiceQuality)) return [];
  if (
    Object.hasOwn(voiceQuality, "objective_status") ||
    Object.hasOwn(voiceQuality, "audio_metrics")
  ) {
    return [{
      event_id: voiceQuality.event_id ?? null,
      response_ordinal: voiceQuality.response_ordinal ?? null,
      label: "audio 1",
      quality: voiceQuality,
    }];
  }
  return ["opening", "response"]
    .filter((key) => isRecord(voiceQuality[key]))
    .map((key, index) => ({
      event_id: null,
      response_ordinal: index + 1,
      label: key === "opening" ? "ouverture" : "réponse",
      quality: voiceQuality[key],
    }));
}

function matchingTopLevelEntry(entries, audio, index, audioCount) {
  const eventId = audio?.event_id;
  const ordinal = audio?.response_ordinal;
  const exactEvent = entries.find(({ event_id: candidate }) =>
    candidate !== null && String(candidate) === String(eventId));
  if (exactEvent) return exactEvent;
  const exactOrdinal = entries.find(({ response_ordinal: candidate }) =>
    candidate !== null && String(candidate) === String(ordinal));
  if (exactOrdinal) return exactOrdinal;
  const semantic = index === 0
    ? entries.find(({ label }) => label === "ouverture")
    : index === audioCount - 1
      ? entries.find(({ label }) => label === "réponse")
      : null;
  return semantic ?? entries[index] ?? null;
}

function voiceEvidence(result, reportDirectory) {
  const topEntries = topLevelVoiceEntries(result);
  const consumedTopEntries = new Set();
  const audioArtifacts = Array.isArray(result?.agent_audio)
    ? result.agent_audio.filter(isRecord)
    : [];
  const clips = audioArtifacts.map((audio, index) => {
    const fallback = matchingTopLevelEntry(
      topEntries,
      audio,
      index,
      audioArtifacts.length,
    );
    if (fallback) consumedTopEntries.add(fallback);
    const quality = isRecord(audio.voice_quality)
      ? audio.voice_quality
      : fallback?.quality ?? null;
    const metrics = isRecord(quality?.audio_metrics) ? quality.audio_metrics : null;
    const contour = isRecord(metrics?.pitch_contour) ? metrics.pitch_contour : null;
    const ordinal = audio.response_ordinal;
    return {
      label: Number.isFinite(ordinal) ? `audio ${ordinal}` : `audio ${index + 1}`,
      objective_status: normalizedVoiceStatus(quality),
      speech_rate_wpm: Number.isFinite(metrics?.speech_rate_wpm)
        ? metrics.speech_rate_wpm
        : null,
      f0_range_semitones: Number.isFinite(contour?.f0_range_semitones)
        ? contour.f0_range_semitones
        : null,
      voiced_frame_ratio: Number.isFinite(contour?.voiced_frame_ratio)
        ? contour.voiced_frame_ratio
        : null,
      flat_contour_review_signal:
        typeof contour?.flat_contour_review_signal === "boolean"
          ? contour.flat_contour_review_signal
          : null,
      unstable_contour_review_signal:
        typeof contour?.unstable_contour_review_signal === "boolean"
          ? contour.unstable_contour_review_signal
          : null,
      wav_path: relativeWavPath(audio.file ?? audio.wav ?? audio.path, reportDirectory),
    };
  });

  for (const entry of topEntries) {
    if (consumedTopEntries.has(entry)) continue;
    const metrics = isRecord(entry.quality?.audio_metrics)
      ? entry.quality.audio_metrics
      : null;
    const contour = isRecord(metrics?.pitch_contour) ? metrics.pitch_contour : null;
    clips.push({
      label: entry.label,
      objective_status: normalizedVoiceStatus(entry.quality),
      speech_rate_wpm: Number.isFinite(metrics?.speech_rate_wpm)
        ? metrics.speech_rate_wpm
        : null,
      f0_range_semitones: Number.isFinite(contour?.f0_range_semitones)
        ? contour.f0_range_semitones
        : null,
      voiced_frame_ratio: Number.isFinite(contour?.voiced_frame_ratio)
        ? contour.voiced_frame_ratio
        : null,
      flat_contour_review_signal:
        typeof contour?.flat_contour_review_signal === "boolean"
          ? contour.flat_contour_review_signal
          : null,
      unstable_contour_review_signal:
        typeof contour?.unstable_contour_review_signal === "boolean"
          ? contour.unstable_contour_review_signal
          : null,
      wav_path: null,
    });
  }

  const objectiveStatus = clips.reduce((worst, clip) =>
    VOICE_STATUS_ORDER.indexOf(clip.objective_status) > VOICE_STATUS_ORDER.indexOf(worst)
      ? clip.objective_status
      : worst, "not_measured");
  return { objective_status: objectiveStatus, clips };
}

export function buildLiveAudioMarkdownModel(
  report,
  scenarioMatrix,
  { reportDirectory = report?.output_directory ?? null } = {},
) {
  if (!report || typeof report !== "object") {
    throw new TypeError("Le rapport JSON doit être un objet.");
  }
  if (!Array.isArray(scenarioMatrix) || scenarioMatrix.length !== 80) {
    throw new Error("La matrice de référence doit contenir exactement 80 scénarios.");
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
      turn_latency_ms: finiteTurnLatencies(result),
      voice: voiceEvidence(result, reportDirectory),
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


function formatTurnLatencies(values) {
  if (!Array.isArray(values) || values.length === 0) return "—";
  return values.map((value, index) =>
    `T${index + 1} : ${Number.isFinite(value) ? `${formatNumber(value)} ms` : "non comparable"}`
  ).join("<br>");
}

function clipValues(clips, formatter) {
  if (clips.length === 0) return "—";
  const multiple = clips.length > 1;
  return clips.map((clip) => {
    const value = formatter(clip);
    return multiple ? `${clip.label} : ${value}` : value;
  }).join("<br>");
}

function formatVoiceRate(clips) {
  return clipValues(clips, ({ speech_rate_wpm: value }) =>
    Number.isFinite(value) ? formatNumber(value) : "—");
}

function formatF0Range(clips) {
  return clipValues(clips, ({ f0_range_semitones: value }) =>
    Number.isFinite(value) ? formatNumber(value) : "—");
}

function formatVoicedRatio(clips) {
  return clipValues(clips, ({ voiced_frame_ratio: value }) =>
    Number.isFinite(value) ? `${formatNumber(value * 100)} %` : "—");
}

function formatContourSignals(clips) {
  return clipValues(clips, (clip) => {
    const { flat_contour_review_signal: flat, unstable_contour_review_signal: unstable } = clip;
    if (typeof flat !== "boolean" && typeof unstable !== "boolean") return "—";
    return [
      `plat : ${typeof flat === "boolean" ? (flat ? "oui" : "non") : "—"}`,
      `instable : ${typeof unstable === "boolean" ? (unstable ? "oui" : "non") : "—"}`,
    ].join(" ; ");
  });
}

function formatWavPaths(clips) {
  const withWav = clips.filter(({ wav_path: path }) => path);
  if (withWav.length === 0) return "—";
  const multiple = withWav.length > 1;
  return withWav.map(({ label, wav_path: path }) =>
    `${multiple ? `${label} : ` : ""}\`${path}\``).join("<br>");
}

export function renderLiveAudioMarkdownReport(report, scenarioMatrix, options = {}) {
  const model = buildLiveAudioMarkdownModel(report, scenarioMatrix, options);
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
    "- Pour un parcours guidé, la latence affichée est le maximum de tous les tours ; chaque tour reste détaillé et un seul dépassement fait échouer le scénario.",
    "",
    `## Détail des ${model.inventory_count} scénarios`,
    "",
    "| ID | Groupe | Catégorie | Intitulé | Statut | Latence max | Latences par tour | Statut vocal objectif | Débit (mots/minute) | Étendue F0 (demi-tons) | Ratio trames voisées | Signaux contour F0 | WAV relatifs | Échecs / avertissements |",
    "| --- | --- | --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- | --- | --- |",
  );
  for (const row of model.rows) {
    lines.push(
      `| ${row.id} | ${row.group} | ${markdownCell(row.category)} | ${markdownCell(row.title)} | \`${row.status}\` | ${formatLatency(row.latency_ms)} | ${formatTurnLatencies(row.turn_latency_ms)} | \`${row.voice.objective_status}\` | ${formatVoiceRate(row.voice.clips)} | ${formatF0Range(row.voice.clips)} | ${formatVoicedRatio(row.voice.clips)} | ${formatContourSignals(row.voice.clips)} | ${formatWavPaths(row.voice.clips)} | ${markdownCell(row.issues.join(" ; "))} |`,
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
    "- Le statut vocal objectif agrège les clips du scénario selon la priorité `failed` > `review_required` > `passed` ; `not_measured` signifie qu’aucun contrôle vocal objectif exploitable n’est présent.",
    "- Le débit, l’étendue F0, le ratio de trames voisées et les signaux de contour sont des mesures par clip ; ils ne constituent pas une preuve perceptive de l’intonation.",
    "- Les chemins WAV sont relatifs au dossier du rapport. Les tableaux de trames brutes et les points du contour F0 ne sont jamais inclus.",
  );
  return `${lines.join("\n")}\n`;
}

export async function writeLiveAudioMarkdownReportFromJson(
  reportJsonPath,
  scenarioMatrix,
  markdownPath = resolve(dirname(reportJsonPath), "report.md"),
) {
  const report = JSON.parse(await readFile(reportJsonPath, "utf8"));
  const markdown = renderLiveAudioMarkdownReport(report, scenarioMatrix, {
    reportDirectory: dirname(markdownPath),
  });
  await writeFile(markdownPath, markdown);
  return markdownPath;
}

export { STATUS_LABELS, STATUS_ORDER };
