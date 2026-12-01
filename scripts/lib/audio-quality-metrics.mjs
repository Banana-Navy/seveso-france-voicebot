const PCM16_FULL_SCALE = 32_768;
const DEFAULT_FRAME_MILLISECONDS = 20;
const DEFAULT_ACTIVE_THRESHOLD_DBFS = -50;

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
