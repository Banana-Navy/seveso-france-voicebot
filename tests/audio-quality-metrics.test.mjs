import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzePcm16Audio,
  analyzePitchContour,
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

function pcmFromFrequencyFunction(durationMs, frequencyAt, amplitude = 0.25) {
  const sampleCount = Math.round(durationMs * sampleRate / 1_000);
  const pcm = Buffer.alloc(sampleCount * 2);
  let phase = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    phase += (2 * Math.PI * frequencyAt(index / sampleRate)) / sampleRate;
    const sample = Math.round(Math.sin(phase) * amplitude * 32_767);
    pcm.writeInt16LE(sample, index * 2);
  }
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

test("F0 contour exposes stable pitch statistics as a review-only flat signal", () => {
  const contour = analyzePitchContour(
    pcmFromFrequencyFunction(3_000, () => 180),
    sampleRate,
  );

  assert.ok(Math.abs(contour.f0_median_hz - 180) < 3);
  assert.ok(Math.abs(contour.f0_p10_hz - 180) < 3);
  assert.ok(Math.abs(contour.f0_p90_hz - 180) < 3);
  assert.ok(contour.f0_range_semitones < 0.75);
  assert.ok(contour.voiced_frame_ratio > 0.8);
  assert.equal(contour.flat_contour_review_signal, true);
  assert.equal(contour.unstable_contour_review_signal, false);
});

test("F0 contour preserves a smooth glissando without a false instability flag", () => {
  const contour = analyzePitchContour(
    pcmFromFrequencyFunction(3_000, (time) => 140 + ((80 * time) / 3)),
    sampleRate,
  );

  assert.ok(contour.f0_p10_hz < contour.f0_median_hz);
  assert.ok(contour.f0_median_hz < contour.f0_p90_hz);
  assert.ok(contour.f0_range_semitones > 5);
  assert.ok(contour.f0_range_semitones < 8);
  assert.equal(contour.flat_contour_review_signal, false);
  assert.equal(contour.unstable_contour_review_signal, false);
});

test("F0 contour marks repeated octave-scale jumps for perceptual review", () => {
  const contour = analyzePitchContour(
    pcmFromFrequencyFunction(
      3_000,
      (time) => (Math.floor(time / 0.16) % 2 === 0 ? 110 : 330),
    ),
    sampleRate,
  );

  assert.ok(contour.f0_range_semitones > 12);
  assert.ok(contour.adjacent_jump_p95_semitones > 12);
  assert.ok(contour.large_adjacent_jump_ratio >= 0.12);
  assert.equal(contour.flat_contour_review_signal, false);
  assert.equal(contour.unstable_contour_review_signal, true);

  const quality = assessVoiceQuality({
    text: "Consigne de test sans répétition.",
    audioMetrics: {
      active_frame_count: 1,
      severe_clipping_detected: false,
      possible_tail_cutoff: false,
      long_internal_silences: [],
      pitch_contour: contour,
    },
  });
  assert.equal(quality.objective_status, "review_required");
  assert.deepEqual(quality.objective_failures, []);
  assert.ok(
    quality.review_reasons.includes(
      "pitch_contour_unstable_requires_perceptual_review",
    ),
  );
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
  assert.equal(clean.objective_status, "review_required");
  assert.deepEqual(clean.objective_failures, []);
  assert.ok(
    clean.review_reasons.includes("pitch_contour_flat_requires_perceptual_review"),
  );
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
