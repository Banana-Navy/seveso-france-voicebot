import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzePcm16Audio,
  analyzeTextRepetition,
  assessVoiceQuality,
  mergeObjectiveVoiceQuality,
} from "../scripts/lib/audio-quality-metrics.mjs";

const sampleRate = 16_000;

function pcmFromSegments(segments) {
  const samples = [];
  for (const segment of segments) {
    const sampleCount = Math.round(segment.durationMs * sampleRate / 1_000);
    for (let index = 0; index < sampleCount; index += 1) {
      const time = index / sampleRate;
      const value = segment.kind === "silence"
        ? 0
        : segment.kind === "constant"
          ? segment.amplitude
          : Math.sin(2 * Math.PI * (segment.frequency ?? 220) * time) * segment.amplitude;
      samples.push(Math.max(-32_768, Math.min(32_767, Math.round(value * 32_767))));
    }
  }
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((value, index) => pcm.writeInt16LE(value, index * 2));
  return pcm;
}

test("text repetition detects only unambiguous consecutive verbatim patterns", () => {
  const normal = analyzeTextRepetition(
    "Entrez immédiatement dans un bâtiment en dur. Fermez les fenêtres.",
  );
  assert.equal(normal.objective_repetition_detected, false);

  const ambiguousDoubleWord = analyzeTextRepetition("C’est très très important.");
  assert.equal(ambiguousDoubleWord.objective_repetition_detected, false);

  const repeatedWord = analyzeTextRepetition("Je je je recommence.");
  assert.equal(repeatedWord.objective_repetition_detected, true);
  assert.deepEqual(repeatedWord.repeated_word_runs[0], {
    token: "je",
    repeat_count: 3,
    token_start: 0,
  });

  const repeatedPhrase = analyzeTextRepetition(
    "Mettez-vous à l’abri, mettez-vous à l’abri.",
  );
  assert.equal(repeatedPhrase.objective_repetition_detected, true);
  assert.equal(repeatedPhrase.adjacent_phrase_repetitions[0].phrase, "mettez vous a l abri");
  assert.equal(repeatedPhrase.adjacent_phrase_repetitions[0].repeat_count, 2);
});

test("PCM metrics quantify energy, silence and rate without claiming perceptual proof", () => {
  const pcm = pcmFromSegments([
    { kind: "silence", durationMs: 200 },
    { kind: "tone", durationMs: 800, amplitude: 0.2 },
    { kind: "silence", durationMs: 1_600 },
    { kind: "tone", durationMs: 800, amplitude: 0.2 },
    { kind: "silence", durationMs: 200 },
  ]);
  const metrics = analyzePcm16Audio(pcm, sampleRate, {
    transcript: "un deux trois quatre cinq six sept huit neuf dix",
  });

  assert.equal(metrics.qualification, "energy_gated_pcm_proxy_not_perceptual_proof");
  assert.equal(metrics.duration_ms, 3_600);
  assert.equal(metrics.leading_silence_ms, 200);
  assert.equal(metrics.trailing_silence_ms, 200);
  assert.equal(metrics.longest_internal_silence_ms, 1_600);
  assert.deepEqual(metrics.long_internal_silences, [{ start_ms: 1_000, duration_ms: 1_600 }]);
  assert.equal(metrics.transcript_word_count, 10);
  assert.equal(metrics.speech_rate_wpm, 187.5);
  assert.equal(metrics.severe_clipping_detected, false);
  assert.equal(metrics.possible_tail_cutoff, false);
});

test("PCM metrics expose severe clipping and a conservative tail-cutoff signal", () => {
  const clipped = pcmFromSegments([
    { kind: "constant", durationMs: 500, amplitude: 1 },
  ]);
  const metrics = analyzePcm16Audio(clipped, sampleRate, { transcript: "test" });
  assert.equal(metrics.clipped_sample_ratio, 1);
  assert.equal(metrics.severe_clipping_detected, true);
  assert.equal(metrics.possible_tail_cutoff, true);
});

test("voice quality separates objective failures from mandatory perceptual review", () => {
  const cleanPcm = pcmFromSegments([
    { kind: "silence", durationMs: 100 },
    { kind: "tone", durationMs: 2_400, amplitude: 0.2 },
    { kind: "silence", durationMs: 100 },
  ]);
  const metrics = analyzePcm16Audio(cleanPcm, sampleRate, {
    transcript: "Entrez dans un bâtiment en dur maintenant",
  });
  const clean = assessVoiceQuality({
    text: "Entrez dans un bâtiment en dur maintenant.",
    audioMetrics: metrics,
  });
  assert.equal(clean.objective_status, "passed");
  assert.equal(clean.perceptual_review.status, "review_required");
  assert.ok(clean.perceptual_review.dimensions.includes("intonation"));

  const repeated = assessVoiceQuality({
    text: "Entrez dans le bâtiment, entrez dans le bâtiment.",
    audioMetrics: metrics,
  });
  assert.equal(repeated.objective_status, "failed");
  assert.ok(repeated.objective_failures.includes("verbatim_consecutive_text_repetition"));
});

test("objective quality failures strengthen scenario validation without subjective false fails", () => {
  const mergedFailure = mergeObjectiveVoiceQuality(
    { status: "passed", failures: [], warnings: [] },
    [{
      objective_failures: ["verbatim_consecutive_text_repetition"],
      review_reasons: [],
    }],
  );
  assert.equal(mergedFailure.status, "failed");
  assert.ok(
    mergedFailure.failures.includes(
      "voice_quality:verbatim_consecutive_text_repetition",
    ),
  );

  const mergedReview = mergeObjectiveVoiceQuality(
    { status: "passed", failures: [], warnings: [] },
    [{
      objective_failures: [],
      review_reasons: ["possible_tail_cutoff_requires_audio_review"],
    }],
  );
  assert.equal(mergedReview.status, "review_required");
  assert.equal(mergedReview.failures.length, 0);
});
