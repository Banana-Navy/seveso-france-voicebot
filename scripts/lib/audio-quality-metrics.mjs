const PCM16_FULL_SCALE = 32_768;
const DEFAULT_FRAME_MILLISECONDS = 20;
const DEFAULT_ACTIVE_THRESHOLD_DBFS = -50;
const PITCH_TARGET_SAMPLE_RATE = 4_000;
const PITCH_FRAME_MILLISECONDS = 50;
const PITCH_HOP_MILLISECONDS = 20;
const PITCH_MIN_HZ = 70;
const PITCH_MAX_HZ = 400;
const PITCH_CONFIDENCE_THRESHOLD = 0.72;

function finiteRound(value, digits = 3) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

function amplitudeToDbfs(amplitude) {
  if (!(amplitude > 0)) return null;
  return 20 * Math.log10(amplitude / PCM16_FULL_SCALE);
}

function rmsToDbfs(sumSquares, sampleCount) {
  if (!(sampleCount > 0) || !(sumSquares > 0)) return null;
  return amplitudeToDbfs(Math.sqrt(sumSquares / sampleCount));
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sorted[lowerIndex];
  const upper = sorted[upperIndex];
  return lower + ((upper - lower) * (position - lowerIndex));
}

function semitoneDistance(leftHz, rightHz) {
  if (!(leftHz > 0) || !(rightHz > 0)) return null;
  return Math.abs(12 * Math.log2(rightHz / leftHz));
}

function downsamplePcm16(pcm, sourceSampleRate) {
  const factor = Math.max(1, Math.floor(sourceSampleRate / PITCH_TARGET_SAMPLE_RATE));
  const targetSampleRate = sourceSampleRate / factor;
  const sourceSampleCount = pcm.length / 2;
  const targetSampleCount = Math.floor(sourceSampleCount / factor);
  const samples = new Float64Array(targetSampleCount);
  for (let targetIndex = 0; targetIndex < targetSampleCount; targetIndex += 1) {
    let total = 0;
    const sourceStart = targetIndex * factor;
    for (let offset = 0; offset < factor; offset += 1) {
      total += pcm.readInt16LE((sourceStart + offset) * 2) / PCM16_FULL_SCALE;
    }
    samples[targetIndex] = total / factor;
  }
  return { samples, sampleRate: targetSampleRate };
}

function frameRmsDbfsFloat(samples, start, end) {
  let sumSquares = 0;
  for (let index = start; index < end; index += 1) {
    sumSquares += samples[index] * samples[index];
  }
  if (!(sumSquares > 0)) return null;
  return 20 * Math.log10(Math.sqrt(sumSquares / (end - start)));
}

function autocorrelationPitch(frame, sampleRate) {
  const mean = frame.reduce((total, sample) => total + sample, 0) / frame.length;
  const centered = Float64Array.from(frame, (sample, index) => {
    const window = 0.5 - (0.5 * Math.cos((2 * Math.PI * index) / (frame.length - 1)));
    return (sample - mean) * window;
  });
  const minimumLag = Math.max(1, Math.floor(sampleRate / PITCH_MAX_HZ));
  const maximumLag = Math.min(
    centered.length - 2,
    Math.ceil(sampleRate / PITCH_MIN_HZ),
  );
  const scores = new Float64Array(maximumLag + 1);
  let bestLag = 0;
  let bestScore = -1;

  for (let lag = minimumLag; lag <= maximumLag; lag += 1) {
    let cross = 0;
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (let index = 0; index + lag < centered.length; index += 1) {
      const left = centered[index];
      const right = centered[index + lag];
      cross += left * right;
      leftEnergy += left * left;
      rightEnergy += right * right;
    }
    const denominator = Math.sqrt(leftEnergy * rightEnergy);
    const score = denominator > 0 ? cross / denominator : 0;
    scores[lag] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  if (bestLag === 0 || bestScore < PITCH_CONFIDENCE_THRESHOLD) return null;

  let refinedLag = bestLag;
  if (bestLag > minimumLag && bestLag < maximumLag) {
    const left = scores[bestLag - 1];
    const center = scores[bestLag];
    const right = scores[bestLag + 1];
    const denominator = left - (2 * center) + right;
    if (Math.abs(denominator) > 1e-9) {
      const offset = 0.5 * (left - right) / denominator;
      if (Math.abs(offset) <= 1) refinedLag += offset;
    }
  }

  return {
    f0_hz: sampleRate / refinedLag,
    confidence: bestScore,
  };
}

/**
 * Estimates a conservative F0 contour using normalized autocorrelation on
 * downsampled PCM. The result is a signal-level proxy, not a perceptual rating
 * of intonation, warmth or naturalness.
 */
export function analyzePitchContour(
  pcm,
  sampleRate,
  { activeThresholdDbfs = DEFAULT_ACTIVE_THRESHOLD_DBFS } = {},
) {
  if (!Buffer.isBuffer(pcm) || pcm.length === 0 || pcm.length % 2 !== 0) {
    throw new Error("Le PCM doit être un Buffer PCM16LE non vide et de longueur paire.");
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new Error("sampleRate doit être un entier strictement positif.");
  }

  const downsampled = downsamplePcm16(pcm, sampleRate);
  const frameSamples = Math.max(
    8,
    Math.round(downsampled.sampleRate * PITCH_FRAME_MILLISECONDS / 1_000),
  );
  const hopSamples = Math.max(
    1,
    Math.round(downsampled.sampleRate * PITCH_HOP_MILLISECONDS / 1_000),
  );
  const points = [];
  let eligibleFrameCount = 0;

  for (
    let start = 0, frameIndex = 0;
    start + frameSamples <= downsampled.samples.length;
    start += hopSamples, frameIndex += 1
  ) {
    const end = start + frameSamples;
    const rmsDbfs = frameRmsDbfsFloat(downsampled.samples, start, end);
    if (rmsDbfs === null || rmsDbfs < activeThresholdDbfs) continue;
    eligibleFrameCount += 1;
    const pitch = autocorrelationPitch(
      downsampled.samples.subarray(start, end),
      downsampled.sampleRate,
    );
    if (!pitch) continue;
    points.push({
      frame_index: frameIndex,
      at_ms: finiteRound((start / downsampled.sampleRate) * 1_000),
      f0_hz: finiteRound(pitch.f0_hz),
      confidence: finiteRound(pitch.confidence),
    });
  }

  const frequencies = points.map(({ f0_hz: frequency }) => frequency);
  const p10 = percentile(frequencies, 0.1);
  const median = percentile(frequencies, 0.5);
  const p90 = percentile(frequencies, 0.9);
  const rangeSemitones = semitoneDistance(p10, p90);
  const adjacentJumps = [];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    // Permit one rejected transition frame. Abrupt pitch changes often lower
    // autocorrelation confidence exactly at the boundary; ignoring that short
    // gap would hide the strongest instability signal.
    if (current.frame_index - previous.frame_index > 2) continue;
    const jump = semitoneDistance(previous.f0_hz, current.f0_hz);
    if (jump !== null) adjacentJumps.push(jump);
  }
  const adjacentJumpP95 = percentile(adjacentJumps, 0.95);
  const largeJumpRatio = adjacentJumps.length > 0
    ? adjacentJumps.filter((jump) => jump >= 9).length / adjacentJumps.length
    : null;
  const voicedRatio = eligibleFrameCount > 0 ? points.length / eligibleFrameCount : null;
  const minimumReliableFrames = 20;
  const flatReviewSignal =
    points.length >= minimumReliableFrames &&
    voicedRatio >= 0.5 &&
    rangeSemitones !== null &&
    rangeSemitones < 0.75;
  const unstableReviewSignal =
    points.length >= minimumReliableFrames &&
    adjacentJumps.length >= 10 &&
    adjacentJumpP95 !== null &&
    adjacentJumpP95 >= 12 &&
    largeJumpRatio !== null &&
    largeJumpRatio >= 0.12;

  return {
    method: "normalized_autocorrelation_downsampled_pcm",
    qualification: "f0_signal_proxy_not_perceptual_intonation_proof",
    analysis_sample_rate_hz: finiteRound(downsampled.sampleRate),
    frame_ms: PITCH_FRAME_MILLISECONDS,
    hop_ms: PITCH_HOP_MILLISECONDS,
    min_hz: PITCH_MIN_HZ,
    max_hz: PITCH_MAX_HZ,
    confidence_threshold: PITCH_CONFIDENCE_THRESHOLD,
    eligible_frame_count: eligibleFrameCount,
    voiced_frame_count: points.length,
    voiced_frame_ratio: finiteRound(voicedRatio),
    f0_median_hz: finiteRound(median),
    f0_p10_hz: finiteRound(p10),
    f0_p90_hz: finiteRound(p90),
    f0_range_semitones: finiteRound(rangeSemitones),
    adjacent_jump_p95_semitones: finiteRound(adjacentJumpP95),
    large_adjacent_jump_ratio: finiteRound(largeJumpRatio),
    flat_contour_review_signal: flatReviewSignal,
    unstable_contour_review_signal: unstableReviewSignal,
    points,
  };
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

function textTokens(value) {
  return normalizeText(value).split(" ").filter(Boolean);
}

function equalTokenSlices(tokens, leftStart, rightStart, length) {
  for (let offset = 0; offset < length; offset += 1) {
    if (tokens[leftStart + offset] !== tokens[rightStart + offset]) return false;
  }
  return true;
}

/**
 * Detects only verbatim, consecutive repetitions. It deliberately does not
 * infer acoustic stutter or flag two identical words (for example "très très")
 * because those cases are ambiguous without listening to the recording.
 */
export function analyzeTextRepetition(value) {
  const tokens = textTokens(value);
  const repeatedWordRuns = [];
  const adjacentPhraseRepetitions = [];

  for (let index = 0; index < tokens.length;) {
    let end = index + 1;
    while (tokens[end] === tokens[index]) end += 1;
    const repeatCount = end - index;
    if (repeatCount >= 3) {
      repeatedWordRuns.push({
        token: tokens[index],
        repeat_count: repeatCount,
        token_start: index,
      });
    }
    index = end;
  }

  for (let index = 0; index < tokens.length - 3;) {
    const maximumLength = Math.min(10, Math.floor((tokens.length - index) / 2));
    let matchedLength = 0;
    for (let length = maximumLength; length >= 2; length -= 1) {
      if (equalTokenSlices(tokens, index, index + length, length)) {
        matchedLength = length;
        break;
      }
    }
    if (matchedLength === 0) {
      index += 1;
      continue;
    }

    let repeatCount = 2;
    while (
      index + ((repeatCount + 1) * matchedLength) <= tokens.length &&
      equalTokenSlices(
        tokens,
        index,
        index + (repeatCount * matchedLength),
        matchedLength,
      )
    ) {
      repeatCount += 1;
    }
    adjacentPhraseRepetitions.push({
      phrase: tokens.slice(index, index + matchedLength).join(" "),
      phrase_token_count: matchedLength,
      repeat_count: repeatCount,
      token_start: index,
    });
    index += matchedLength * repeatCount;
  }

  return {
    qualification: "verbatim_consecutive_text_only_not_acoustic_stutter",
    token_count: tokens.length,
    repeated_word_runs: repeatedWordRuns,
    adjacent_phrase_repetitions: adjacentPhraseRepetitions,
    objective_repetition_detected:
      repeatedWordRuns.length > 0 || adjacentPhraseRepetitions.length > 0,
  };
}

function frameEnergy(pcm, startSample, endSample) {
  let sumSquares = 0;
  let peak = 0;
  for (let sampleIndex = startSample; sampleIndex < endSample; sampleIndex += 1) {
    const sample = pcm.readInt16LE(sampleIndex * 2);
    const absolute = Math.abs(sample);
    peak = Math.max(peak, absolute);
    sumSquares += sample * sample;
  }
  return {
    rms_dbfs: rmsToDbfs(sumSquares, endSample - startSample),
    peak,
  };
}

function silenceRuns(activeFrames, frameMilliseconds) {
  const runs = [];
  let start = null;
  for (let index = 0; index <= activeFrames.length; index += 1) {
    const isSilent = index < activeFrames.length && !activeFrames[index];
    if (isSilent && start === null) start = index;
    if (!isSilent && start !== null) {
      runs.push({
        start_ms: start * frameMilliseconds,
        duration_ms: (index - start) * frameMilliseconds,
        frame_start: start,
        frame_end_exclusive: index,
      });
      start = null;
    }
  }
  return runs;
}

/**
 * Computes reproducible PCM facts. Energy gating is intentionally labelled as
 * a proxy: it can quantify silence, clipping and rate, but cannot prove
 * intonation, warmth or the absence of perceptual stutter.
 */
export function analyzePcm16Audio(
  pcm,
  sampleRate,
  {
    transcript = "",
    frameMilliseconds = DEFAULT_FRAME_MILLISECONDS,
    activeThresholdDbfs = DEFAULT_ACTIVE_THRESHOLD_DBFS,
  } = {},
) {
  if (!Buffer.isBuffer(pcm) || pcm.length === 0 || pcm.length % 2 !== 0) {
    throw new Error("Le PCM doit être un Buffer PCM16LE non vide et de longueur paire.");
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new Error("sampleRate doit être un entier strictement positif.");
  }
  if (!(frameMilliseconds > 0)) {
    throw new Error("frameMilliseconds doit être strictement positif.");
  }

  const sampleCount = pcm.length / 2;
  const durationMilliseconds = (sampleCount / sampleRate) * 1_000;
  const frameSamples = Math.max(1, Math.round(sampleRate * frameMilliseconds / 1_000));
  const frameCount = Math.ceil(sampleCount / frameSamples);
  const activeFrames = [];
  const frameRmsDbfs = [];
  let totalSumSquares = 0;
  let peak = 0;
  let clippedSampleCount = 0;

  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    const sample = pcm.readInt16LE(sampleIndex * 2);
    const absolute = Math.abs(sample);
    peak = Math.max(peak, absolute);
    totalSumSquares += sample * sample;
    if (absolute >= 32_760) clippedSampleCount += 1;
  }

  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const startSample = frameIndex * frameSamples;
    const endSample = Math.min(sampleCount, startSample + frameSamples);
    const energy = frameEnergy(pcm, startSample, endSample);
    frameRmsDbfs.push(energy.rms_dbfs);
    activeFrames.push(
      energy.rms_dbfs !== null && energy.rms_dbfs >= activeThresholdDbfs,
    );
  }

  const firstActiveFrame = activeFrames.indexOf(true);
  const lastActiveFrame = activeFrames.lastIndexOf(true);
  const activeFrameCount = activeFrames.filter(Boolean).length;
  const allSilenceRuns = silenceRuns(activeFrames, frameMilliseconds);
  const internalSilenceRuns = firstActiveFrame < 0
    ? []
    : allSilenceRuns.filter(
        ({ frame_start: start, frame_end_exclusive: end }) =>
          start > firstActiveFrame && end - 1 < lastActiveFrame,
      );
  const speechSpanMilliseconds = firstActiveFrame < 0
    ? 0
    : Math.min(
        durationMilliseconds,
        ((lastActiveFrame + 1) * frameMilliseconds),
      ) - (firstActiveFrame * frameMilliseconds);
  const activeMilliseconds = Math.min(
    durationMilliseconds,
    activeFrameCount * frameMilliseconds,
  );
  const wordCount = textTokens(transcript).length;
  const speechRateWpm = wordCount > 0 && speechSpanMilliseconds > 0
    ? wordCount / (speechSpanMilliseconds / 60_000)
    : null;
  const articulationRateWpm = wordCount > 0 && activeMilliseconds > 0
    ? wordCount / (activeMilliseconds / 60_000)
    : null;
  const tailWindowSamples = Math.max(1, Math.min(sampleCount, Math.round(sampleRate * 0.02)));
  const tailEnergy = frameEnergy(pcm, sampleCount - tailWindowSamples, sampleCount);
  const finalSampleAmplitude = Math.abs(pcm.readInt16LE((sampleCount - 1) * 2));
  const clippingRatio = clippedSampleCount / sampleCount;
  const longInternalSilences = internalSilenceRuns.filter(
    ({ duration_ms: duration }) => duration >= 1_500,
  );
  const possibleTailCutoff =
    tailEnergy.rms_dbfs !== null &&
    tailEnergy.rms_dbfs >= -24 &&
    amplitudeToDbfs(finalSampleAmplitude) !== null &&
    amplitudeToDbfs(finalSampleAmplitude) >= -18;
  const pitchContour = analyzePitchContour(pcm, sampleRate, {
    activeThresholdDbfs,
  });

  return {
    qualification: "energy_gated_pcm_proxy_not_perceptual_proof",
    sample_rate_hz: sampleRate,
    sample_count: sampleCount,
    duration_ms: finiteRound(durationMilliseconds),
    frame_ms: frameMilliseconds,
    active_threshold_dbfs: activeThresholdDbfs,
    rms_dbfs: finiteRound(rmsToDbfs(totalSumSquares, sampleCount)),
    peak_dbfs: finiteRound(amplitudeToDbfs(peak)),
    clipped_sample_count: clippedSampleCount,
    clipped_sample_ratio: finiteRound(clippingRatio, 6),
    severe_clipping_detected: clippingRatio >= 0.001,
    active_frame_count: activeFrameCount,
    active_audio_ms: finiteRound(activeMilliseconds),
    speech_span_ms: finiteRound(speechSpanMilliseconds),
    leading_silence_ms: firstActiveFrame < 0
      ? finiteRound(durationMilliseconds)
      : finiteRound(firstActiveFrame * frameMilliseconds),
    trailing_silence_ms: lastActiveFrame < 0
      ? finiteRound(durationMilliseconds)
      : finiteRound(Math.max(
          0,
          durationMilliseconds - ((lastActiveFrame + 1) * frameMilliseconds),
        )),
    longest_internal_silence_ms: finiteRound(
      Math.max(0, ...internalSilenceRuns.map(({ duration_ms: duration }) => duration)),
    ),
    long_internal_silences: longInternalSilences.map(({ start_ms: start, duration_ms: duration }) => ({
      start_ms: finiteRound(start),
      duration_ms: finiteRound(duration),
    })),
    transcript_word_count: wordCount,
    speech_rate_wpm: finiteRound(speechRateWpm),
    articulation_rate_wpm: finiteRound(articulationRateWpm),
    rate_qualification: "transcript_words_over_energy_gated_audio_time",
    final_20ms_rms_dbfs: finiteRound(tailEnergy.rms_dbfs),
    final_sample_dbfs: finiteRound(amplitudeToDbfs(finalSampleAmplitude)),
    possible_tail_cutoff: possibleTailCutoff,
    pitch_contour: pitchContour,
    frame_rms_dbfs: frameRmsDbfs.map((value) => finiteRound(value)),
  };
}

export function assessVoiceQuality({ text, audioMetrics }) {
  const repetition = analyzeTextRepetition(text);
  const failures = [];
  const reviewReasons = [];

  if (repetition.objective_repetition_detected) {
    failures.push("verbatim_consecutive_text_repetition");
  }
  if (!audioMetrics || audioMetrics.active_frame_count === 0) {
    failures.push("agent_audio_has_no_detected_signal");
  }
  if (audioMetrics?.severe_clipping_detected) {
    failures.push("agent_audio_severe_clipping");
  }
  if (audioMetrics?.possible_tail_cutoff) {
    reviewReasons.push("possible_tail_cutoff_requires_audio_review");
  }
  if ((audioMetrics?.long_internal_silences?.length ?? 0) > 0) {
    reviewReasons.push("long_internal_silence_requires_contextual_review");
  }
  if (audioMetrics?.pitch_contour?.flat_contour_review_signal) {
    reviewReasons.push("pitch_contour_flat_requires_perceptual_review");
  }
  if (audioMetrics?.pitch_contour?.unstable_contour_review_signal) {
    reviewReasons.push("pitch_contour_unstable_requires_perceptual_review");
  }
  const speechRate = audioMetrics?.speech_rate_wpm;
  if (Number.isFinite(speechRate) && (speechRate < 75 || speechRate > 250)) {
    reviewReasons.push("speech_rate_outside_broad_review_band");
  }

  return {
    objective_status: failures.length > 0
      ? "failed"
      : reviewReasons.length > 0
        ? "review_required"
        : "passed",
    objective_failures: failures,
    review_reasons: reviewReasons,
    text_repetition: repetition,
    audio_metrics: audioMetrics ?? null,
    perceptual_review: {
      status: "review_required",
      dimensions: ["intonation", "naturalness", "acoustic_stutter_or_restart"],
      reason: "Ces dimensions ne peuvent pas être prouvées par la transcription et l’énergie PCM seules.",
    },
  };
}

export function mergeObjectiveVoiceQuality(validation, qualityChecks) {
  const failures = [...(validation.failures ?? [])];
  const warnings = [...(validation.warnings ?? [])];
  const qualityFailures = qualityChecks.flatMap(
    (check) => check?.objective_failures ?? [],
  );
  const reviewReasons = qualityChecks.flatMap(
    (check) => check?.review_reasons ?? [],
  );
  for (const failure of [...new Set(qualityFailures)]) {
    failures.push(`voice_quality:${failure}`);
  }
  for (const reason of [...new Set(reviewReasons)]) {
    warnings.push(`voice_quality:${reason}`);
  }
  let status = validation.status;
  if (qualityFailures.length > 0) status = "failed";
  else if (reviewReasons.length > 0 && status === "passed") status = "review_required";
  return {
    ...validation,
    status,
    failures: [...new Set(failures)],
    warnings: [...new Set(warnings)],
    objective_voice_quality_check_count: qualityChecks.length,
  };
}
