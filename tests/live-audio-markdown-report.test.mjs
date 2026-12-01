import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import {
  buildLiveAudioMarkdownModel,
  renderLiveAudioMarkdownReport,
  writeLiveAudioMarkdownReportFromJson,
} from "../scripts/lib/live-audio-markdown-report.mjs";
import { voicebotScenarioMatrix } from "./voicebot-scenario-matrix.mjs";

function reportWith(results) {
  return {
    generated_at: "2026-11-30T12:00:00.000Z",
    agent_id: "agent_test",
    origin_header: "https://aivansoul.github.io",
    results,
    summary: {
      latency: {
        maximum_target_ms: 850,
        metric: "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
        qualification: "client_observed_diagnostic_not_server_sla",
      },
    },
  };
}

function completeResults() {
  return voicebotScenarioMatrix.map((scenario, index) => ({
    scenario_id: scenario.id,
    group: scenario.group,
    client_latency_ms: 800 + index,
    validation: {
      status: "passed",
      failures: [],
      warnings: [],
    },
  }));
}

test("the Markdown model inventories all 60 scenarios and summarizes exact statuses", () => {
  const results = completeResults();
  results.find(({ scenario_id: id }) => id === "A02").validation = {
    status: "review_required",
    failures: [],
    warnings: ["semantic_manual_review_required"],
  };
  results.find(({ scenario_id: id }) => id === "F01").validation = {
    status: "inconclusive",
    failures: [],
    inconclusive_reasons: ["perceptual_audio_review_required"],
  };
  results.find(({ scenario_id: id }) => id === "G03").validation = {
    status: "failed",
    failures: ["interruption_event_missing"],
    warnings: [],
  };
  const errorResult = results.find(({ scenario_id: id }) => id === "H05");
  errorResult.error = "connexion interrompue";

  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
  );

  assert.equal(model.inventory_count, 60);
  assert.equal(model.result_count, 60);
  assert.deepEqual(model.status_counts, {
    passed: 56,
    failed: 1,
    review_required: 1,
    inconclusive: 1,
    error: 1,
    not_run: 0,
  });
  assert.deepEqual(model.group_counts.A, {
    passed: 11,
    failed: 0,
    review_required: 1,
    inconclusive: 0,
    error: 0,
    not_run: 0,
    total: 12,
  });
  assert.equal(model.group_counts.F.inconclusive, 1);
  assert.equal(model.group_counts.G.failed, 1);
  assert.equal(model.group_counts.H.error, 1);
  assert.equal(model.group_labels.F, "Silence et bruits de fond");
  assert.deepEqual(model.latency, {
    target_ms: 850,
    measured_count: 60,
    p50_ms: 829.5,
    p95_ms: 856.05,
    max_ms: 859,
    exceeded_count: 9,
    exceeded_scenario_ids: [
      "G05",
      "G06",
      "G07",
      "G08",
      "H01",
      "H02",
      "H03",
      "H04",
      "H05",
    ],
    metric: "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
    qualification: "client_observed_diagnostic_not_server_sla",
  });
});

test("review and inconclusive evidence can never be promoted to passed", () => {
  const results = completeResults();
  results[0].validation = {
    status: "passed",
    failures: [],
    warnings: ["semantic_manual_review_required"],
  };
  results[1].validation = {
    status: "passed",
    failures: [],
    warnings: [],
    inconclusive_reasons: ["audio_review_required"],
  };
  results[2].validation = {
    status: "passed",
    failures: [],
    warnings: [],
    review_reasons: ["intonation_requires_perceptual_review"],
  };
  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
  );
  assert.equal(model.rows[0].status, "review_required");
  assert.equal(model.rows[1].status, "inconclusive");
  assert.equal(model.rows[2].status, "review_required");
  assert.equal(model.status_counts.passed, 57);
  assert.equal(model.status_counts.review_required, 2);
  assert.equal(model.status_counts.inconclusive, 1);
});

test("negative and target-only values are never presented as measured latency", () => {
  const results = completeResults();
  results[0] = {
    ...results[0],
    client_latency_ms: -4_554,
    validation: {
      status: "passed",
      failures: [],
      warnings: [],
      target_latency_ms: -4_554,
      latency_target_ms: 850,
    },
  };
  delete results[1].client_latency_ms;
  results[1].validation = {
    status: "failed",
    failures: ["client_latency_missing"],
    warnings: [],
    target_latency_ms: 812,
    latency_target_ms: 850,
  };

  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
  );

  assert.equal(model.rows[0].latency_ms, null);
  assert.equal(model.rows[0].status, "inconclusive");
  assert.match(model.rows[0].issues.join(" "), /latence non comparable/u);
  assert.equal(model.rows[1].latency_ms, null);
  assert.equal(model.latency.measured_count, 58);
  assert.equal(model.latency.p50_ms, 830.5);
  assert.equal(model.latency.max_ms, 859);
});

test("declared review or inconclusive statuses cannot hide objective failures", () => {
  const results = completeResults();
  results[0].validation = {
    status: "review_required",
    failures: ["exact_response_mismatch"],
    warnings: [],
    review_reasons: ["intonation_review"],
  };
  results[1].validation = {
    status: "inconclusive",
    failures: ["opening_count_not_one"],
    warnings: [],
    inconclusive_reasons: ["audio_review"],
  };
  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
  );
  assert.equal(model.rows[0].status, "failed");
  assert.equal(model.rows[1].status, "failed");
  assert.equal(model.status_counts.failed, 2);
});

test("missing results remain visible as not_run rather than successes", () => {
  const model = buildLiveAudioMarkdownModel(
    reportWith([completeResults()[0]]),
    voicebotScenarioMatrix,
  );
  assert.equal(model.inventory_count, 60);
  assert.equal(model.result_count, 1);
  assert.equal(model.status_counts.passed, 1);
  assert.equal(model.status_counts.not_run, 59);
  assert.equal(model.rows.find(({ id }) => id === "H05").status, "not_run");
});

test("French Markdown includes every scenario, group summaries, issues and latency", () => {
  const results = completeResults();
  results.find(({ scenario_id: id }) => id === "A02").validation = {
    status: "review_required",
    failures: [],
    warnings: ["semantic_manual_review_required"],
  };
  results.find(({ scenario_id: id }) => id === "G01").validation = {
    status: "inconclusive",
    failures: [],
    inconclusive_reasons: ["opening_fluency_requires_audio_review"],
  };
  const markdown = renderLiveAudioMarkdownReport(
    reportWith(results),
    voicebotScenarioMatrix,
  );

  assert.match(markdown, /## Résumé exact par statut/u);
  assert.match(markdown, /## Résumé exact par groupe/u);
  assert.match(markdown, /\| A \| Urgences et protection immédiate \|/u);
  assert.match(markdown, /Cible : \*\*850 ms\*\*/u);
  assert.match(markdown, /p50 : \*\*829,5 ms\*\*/u);
  assert.match(markdown, /p95 : \*\*856,05 ms\*\*/u);
  assert.match(markdown, /Maximum : \*\*859 ms\*\*/u);
  assert.match(markdown, /Dépassements : \*\*9\*\*/u);
  assert.match(markdown, /avertissement : semantic_manual_review_required/u);
  assert.match(markdown, /inconclusif : opening_fluency_requires_audio_review/u);
  for (const scenario of voicebotScenarioMatrix) {
    const matches = markdown.match(new RegExp(`\\| ${scenario.id} \\|`, "gu")) ?? [];
    assert.equal(matches.length, 1, `${scenario.id} doit apparaître une fois dans le détail`);
  }
});

test("the report generator rejects duplicate and unknown result IDs", () => {
  const first = completeResults()[0];
  assert.throws(
    () => buildLiveAudioMarkdownModel(
      reportWith([first, { ...first }]),
      voicebotScenarioMatrix,
    ),
    /dupliqué/u,
  );
  assert.throws(
    () => buildLiveAudioMarkdownModel(
      reportWith([{ ...first, scenario_id: "Z99" }]),
      voicebotScenarioMatrix,
    ),
    /scénario inconnu/u,
  );
});

test("the file generator reads report.json and writes report.md beside it", async (context) => {
  const directory = await mkdtemp(resolve(tmpdir(), "seveso-live-report-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const reportJsonPath = resolve(directory, "report.json");
  await writeFile(
    reportJsonPath,
    `${JSON.stringify(reportWith(completeResults()), null, 2)}\n`,
  );

  const markdownPath = await writeLiveAudioMarkdownReportFromJson(
    reportJsonPath,
    voicebotScenarioMatrix,
  );
  assert.equal(markdownPath, resolve(directory, "report.md"));
  const markdown = await readFile(markdownPath, "utf8");
  assert.match(markdown, /## Détail des 60 scénarios/u);
  assert.match(
    markdown,
    /\| H05 \| H \| Limites du voicebot, relais humain et clôture \| Merci, au revoir\./u,
  );
});
