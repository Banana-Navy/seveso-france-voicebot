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

test("the Markdown model inventories all 80 scenarios and summarizes exact statuses", () => {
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

  assert.equal(model.inventory_count, 80);
  assert.equal(model.result_count, 80);
  assert.deepEqual(model.status_counts, {
    passed: 76,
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
    measured_count: 80,
    p50_ms: 839.5,
    p95_ms: 875.05,
    max_ms: 879,
    exceeded_count: 29,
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
      "I01",
      "I02",
      "I03",
      "I04",
      "I05",
      "I06",
      "I07",
      "I08",
      "I09",
      "I10",
      "I11",
      "I12",
      "I13",
      "I14",
      "I15",
      "I16",
      "I17",
      "I18",
      "I19",
      "I20",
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
  assert.equal(model.status_counts.passed, 77);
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
  assert.equal(model.latency.measured_count, 78);
  assert.equal(model.latency.p50_ms, 840.5);
  assert.equal(model.latency.max_ms, 879);
});

test("guided rows report every turn and use the slowest turn as scenario latency", () => {
  const results = completeResults();
  const guided = results.find(({ scenario_id: id }) => id === "I02");
  guided.client_latency_ms = 700;
  guided.turn_latency_ms = [700, 901, 720, 700];
  guided.max_turn_latency_ms = 901;
  guided.validation = {
    status: "failed",
    failures: ["client_latency_target_exceeded"],
    turn_latency_ms: guided.turn_latency_ms,
    max_turn_latency_ms: guided.max_turn_latency_ms,
  };

  const report = reportWith(results);
  const model = buildLiveAudioMarkdownModel(report, voicebotScenarioMatrix);
  const row = model.rows.find(({ id }) => id === "I02");
  assert.equal(row.latency_ms, 901);
  assert.deepEqual(row.turn_latency_ms, [700, 901, 720, 700]);
  assert.ok(model.latency.exceeded_scenario_ids.includes("I02"));

  const markdown = renderLiveAudioMarkdownReport(report, voicebotScenarioMatrix);
  assert.match(markdown, /Latences par tour/u);
  assert.match(markdown, /T1 : 700 ms<br>T2 : 901 ms<br>T3 : 720 ms<br>T4 : 700 ms/u);
  assert.match(markdown, /un seul dépassement fait échouer le scénario/u);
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
  assert.equal(model.inventory_count, 80);
  assert.equal(model.result_count, 1);
  assert.equal(model.status_counts.passed, 1);
  assert.equal(model.status_counts.not_run, 79);
  assert.equal(model.rows.find(({ id }) => id === "H05").status, "not_run");
});

test("voice evidence is concise, aggregated by scenario and excludes raw frame arrays", () => {
  const campaignDirectory = resolve(tmpdir(), "seveso-voice-campaign");
  const results = completeResults();
  results[0].agent_audio = [
    {
      event_id: "opening",
      response_ordinal: 1,
      file: resolve(campaignDirectory, "A01", "01-opening.wav"),
      voice_quality: {
        objective_status: "passed",
        objective_failures: [],
        review_reasons: [],
        audio_metrics: {
          speech_rate_wpm: 118.25,
          frame_rms_dbfs: ["RAW_FRAME_SENTINEL"],
          pitch_contour: {
            f0_range_semitones: 4.125,
            voiced_frame_ratio: 0.82,
            flat_contour_review_signal: false,
            unstable_contour_review_signal: false,
            points: [{ f0_hz: "RAW_POINT_SENTINEL" }],
          },
        },
      },
    },
    {
      event_id: "response",
      response_ordinal: 2,
      file: resolve(campaignDirectory, "A01", "02-response.wav"),
      voice_quality: {
        objective_status: "review_required",
        objective_failures: [],
        review_reasons: ["pitch_contour_flat_requires_perceptual_review"],
        audio_metrics: {
          speech_rate_wpm: 171.5,
          pitch_contour: {
            f0_range_semitones: 0.55,
            voiced_frame_ratio: 0.735,
            flat_contour_review_signal: true,
            unstable_contour_review_signal: false,
            points: [{ f0_hz: "SECOND_RAW_POINT_SENTINEL" }],
          },
        },
      },
    },
  ];

  const report = reportWith(results);
  const options = { reportDirectory: campaignDirectory };
  const model = buildLiveAudioMarkdownModel(
    report,
    voicebotScenarioMatrix,
    options,
  );
  const evidence = model.rows[0].voice;
  assert.equal(evidence.objective_status, "review_required");
  assert.deepEqual(evidence.clips, [
    {
      label: "audio 1",
      objective_status: "passed",
      speech_rate_wpm: 118.25,
      f0_range_semitones: 4.125,
      voiced_frame_ratio: 0.82,
      flat_contour_review_signal: false,
      unstable_contour_review_signal: false,
      wav_path: "A01/01-opening.wav",
    },
    {
      label: "audio 2",
      objective_status: "review_required",
      speech_rate_wpm: 171.5,
      f0_range_semitones: 0.55,
      voiced_frame_ratio: 0.735,
      flat_contour_review_signal: true,
      unstable_contour_review_signal: false,
      wav_path: "A01/02-response.wav",
    },
  ]);

  const markdown = renderLiveAudioMarkdownReport(
    report,
    voicebotScenarioMatrix,
    options,
  );
  assert.match(markdown, /Statut vocal objectif/u);
  assert.match(markdown, /Débit \(mots\/minute\)/u);
  assert.match(markdown, /Étendue F0 \(demi-tons\)/u);
  assert.match(markdown, /Ratio trames voisées/u);
  assert.match(markdown, /audio 1 : 118,25<br>audio 2 : 171,5/u);
  assert.match(markdown, /audio 1 : 4,125<br>audio 2 : 0,55/u);
  assert.match(markdown, /audio 1 : 82 %<br>audio 2 : 73,5 %/u);
  assert.match(markdown, /audio 2 : plat : oui ; instable : non/u);
  assert.match(markdown, /`A01\/01-opening\.wav`/u);
  assert.match(markdown, /`A01\/02-response\.wav`/u);
  assert.doesNotMatch(markdown, /RAW_FRAME_SENTINEL/u);
  assert.doesNotMatch(markdown, /RAW_POINT_SENTINEL/u);
  assert.doesNotMatch(markdown, /SECOND_RAW_POINT_SENTINEL/u);
  assert.doesNotMatch(markdown, new RegExp(campaignDirectory, "u"));
});

test("objective voice failures and review reasons override a declared passed status", () => {
  const results = completeResults();
  results[0].agent_audio = [
    {
      response_ordinal: 1,
      voice_quality: {
        objective_status: "passed",
        objective_failures: ["audio_decode_failed"],
        review_reasons: [],
      },
    },
    {
      response_ordinal: 2,
      voice_quality: {
        objective_status: "passed",
        objective_failures: [],
        review_reasons: ["pitch_contour_requires_perceptual_review"],
      },
    },
  ];
  results[1].voice_quality = {
    objective_status: "passed",
    objective_failures: [],
    review_reasons: ["intonation_requires_perceptual_review"],
  };

  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
  );

  assert.equal(model.rows[0].voice.objective_status, "failed");
  assert.deepEqual(
    model.rows[0].voice.clips.map(({ objective_status: status }) => status),
    ["failed", "review_required"],
  );
  assert.equal(model.rows[1].voice.objective_status, "review_required");
});

test("WAV evidence never exposes paths outside the report directory", () => {
  const reportDirectory = resolve(tmpdir(), "seveso-safe-report");
  const results = completeResults();
  results[0].agent_audio = [
    {
      response_ordinal: 1,
      file: resolve(tmpdir(), "private-user-home", "recordings", "outside.wav"),
    },
    {
      response_ordinal: 2,
      file: "../../private/secrets/traversal.wav",
    },
    {
      response_ordinal: 3,
      file: "A01/../../private/nested-traversal.wav",
    },
    {
      response_ordinal: 4,
      file: "C:\\Users\\svetlana\\private\\windows.wav",
    },
    {
      response_ordinal: 5,
      file: "file:///Users/svetlana/private/file-uri.wav",
    },
    {
      response_ordinal: 6,
      file: "A01/../A02/safe.wav",
    },
  ];

  const options = { reportDirectory };
  const model = buildLiveAudioMarkdownModel(
    reportWith(results),
    voicebotScenarioMatrix,
    options,
  );
  assert.deepEqual(
    model.rows[0].voice.clips.map(({ wav_path: path }) => path),
    [
      "outside.wav",
      "traversal.wav",
      "nested-traversal.wav",
      "windows.wav",
      "file-uri.wav",
      "A02/safe.wav",
    ],
  );

  const markdown = renderLiveAudioMarkdownReport(
    reportWith(results),
    voicebotScenarioMatrix,
    options,
  );
  assert.doesNotMatch(markdown, /private-user-home|Users|svetlana|\.\.|C:/u);
  assert.match(markdown, /`outside\.wav`/u);
  assert.match(markdown, /`A02\/safe\.wav`/u);
});

test("legacy results without agent audio or pitch contour stay reportable", () => {
  const results = completeResults();
  results[1].voice_quality = {
    response: {
      objective_status: "passed",
      audio_metrics: { speech_rate_wpm: 132 },
    },
  };
  results[2].agent_audio = [{
    response_ordinal: 1,
    file: "A03/legacy-response.wav",
  }];

  const report = reportWith(results);
  const model = buildLiveAudioMarkdownModel(report, voicebotScenarioMatrix);
  assert.deepEqual(model.rows[0].voice, {
    objective_status: "not_measured",
    clips: [],
  });
  assert.equal(model.rows[1].voice.objective_status, "passed");
  assert.equal(model.rows[1].voice.clips[0].speech_rate_wpm, 132);
  assert.equal(model.rows[1].voice.clips[0].f0_range_semitones, null);
  assert.equal(model.rows[1].voice.clips[0].voiced_frame_ratio, null);
  assert.equal(model.rows[2].voice.objective_status, "not_measured");
  assert.equal(model.rows[2].voice.clips[0].wav_path, "A03/legacy-response.wav");

  assert.doesNotThrow(() => renderLiveAudioMarkdownReport(
    report,
    voicebotScenarioMatrix,
  ));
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
  assert.match(markdown, /p50 : \*\*839,5 ms\*\*/u);
  assert.match(markdown, /p95 : \*\*875,05 ms\*\*/u);
  assert.match(markdown, /Maximum : \*\*879 ms\*\*/u);
  assert.match(markdown, /Dépassements : \*\*29\*\*/u);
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
  assert.match(markdown, /## Détail des 80 scénarios/u);
  assert.match(
    markdown,
    /\| H05 \| H \| Limites du voicebot, relais humain et clôture \| Merci, au revoir\./u,
  );
});
