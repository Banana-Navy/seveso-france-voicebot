#!/usr/bin/env node

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import WsWebSocket from "ws";
import { WebSocketConnection } from "../node_modules/@elevenlabs/client/dist/utils/WebSocketConnection.js";
import {
  analyzePcm16Audio,
  assessVoiceQuality,
  mergeObjectiveVoiceQuality,
} from "./lib/audio-quality-metrics.mjs";
import {
  CONTENT_GROUPS,
  PUBLIC_TEST_ORIGIN,
  assessEndCallSequence,
  buildLiveAudioPlan,
  parseLiveAudioArgs,
  recordEndCallToolEvent,
  resilienceRecipes,
  runnerUsage,
  selectLiveAudioScenarios,
  summarizeLiveResults,
  validateContentResult,
  validateResilienceResult,
} from "./lib/live-audio-scenario-runner.mjs";
import { writeLiveAudioMarkdownReportFromJson } from "./lib/live-audio-markdown-report.mjs";
import { runWithTransientOpeningRetries } from "./lib/live-audio-retry.mjs";
import { voicebotScenarioMatrix } from "../tests/voicebot-scenario-matrix.mjs";

const execFileAsync = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const options = parseLiveAudioArgs(process.argv.slice(2));
const project = JSON.parse(
  await readFile(resolve(root, "config/elevenlabs-agent.json"), "utf8"),
);
const agentId = process.env.ELEVENLABS_AGENT_ID?.trim() || project.agent_id;

if (!/^agent_[a-z0-9]+$/u.test(agentId ?? "")) {
  throw new Error("config.agent_id est absent ou invalide.");
}

if (options.help) {
  process.stdout.write(`${runnerUsage()}\n`);
  process.exit(0);
}

const plan = buildLiveAudioPlan(voicebotScenarioMatrix, options, { agentId });
if (!options.live) {
  process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
  process.exit(0);
}

const selectedScenarios = selectLiveAudioScenarios(voicebotScenarioMatrix, options);

const timestamp = new Date().toISOString().replace(/[:.]/gu, "-");
const outputDirectory = resolve(
  root,
  "remote-validation",
  "live-audio",
  `${timestamp}-scenario-matrix`,
);
await mkdir(outputDirectory, { recursive: true });

const wait = (milliseconds) =>
  new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
const frameMilliseconds = 20;
const trailingSilenceMilliseconds = 1_600;
const responseIdleMilliseconds = 750;
const responsePlaybackMarginMilliseconds = 500;
const scenarioTimeoutMilliseconds = 90_000;
const openingTimeoutMilliseconds = 30_000;
const connectionSetupTimeoutMilliseconds = 20_000;
const connectionHandshakeTimeoutMilliseconds = 15_000;
const maximumScenarioAttempts = options.maxAttempts;
let latestSocketAwaitingMetadata = null;

function registerSocketAwaitingMetadata(socket) {
  latestSocketAwaitingMetadata = socket;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function compact(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

function roundMilliseconds(value) {
  return Number(value.toFixed(3));
}

function pcmFrameHasSignal(frame, minimumAmplitude = 32) {
  for (let offset = 0; offset + 1 < frame.length; offset += 2) {
    if (Math.abs(frame.readInt16LE(offset)) > minimumAmplitude) return true;
  }
  return false;
}

function audioDurationMilliseconds(byteLength, format) {
  return (byteLength / (format.sampleRate * (format.format === "pcm" ? 2 : 1))) * 1_000;
}

function decodeMuLawByte(value) {
  const byte = (~value) & 0xff;
  const sign = byte & 0x80;
  const exponent = (byte >> 4) & 0x07;
  const mantissa = byte & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

function toPcm16(buffer, format) {
  if (format.format === "pcm") return buffer;
  const pcm = Buffer.allocUnsafe(buffer.length * 2);
  for (let index = 0; index < buffer.length; index += 1) {
    pcm.writeInt16LE(decodeMuLawByte(buffer[index]), index * 2);
  }
  return pcm;
}

function wave(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function safeEvent(event, startedAt) {
  const safe = {
    at_ms: Date.now() - startedAt,
    type: event.type ?? "unknown",
  };
  if (event.type === "agent_response") {
    safe.event_id = event.agent_response_event?.event_id ?? null;
    safe.text = compact(event.agent_response_event?.agent_response);
  } else if (event.type === "user_transcript" || event.type === "user_transcription") {
    safe.event_id = event.user_transcription_event?.event_id ?? null;
    safe.text = compact(
      event.user_transcription_event?.user_transcript ??
        event.user_transcription_event?.user_transcription,
    );
  } else if (event.type === "audio") {
    safe.event_id = event.audio_event?.event_id ?? null;
    safe.audio_bytes = Buffer.byteLength(
      event.audio_event?.audio_base_64 ?? "",
      "base64",
    );
  } else if (event.type === "interruption") {
    safe.event_id = event.interruption_event?.event_id ?? null;
  } else if (event.type === "agent_tool_response") {
    safe.tool_name = event.agent_tool_response?.tool_name ?? null;
    safe.tool_call_id = event.agent_tool_response?.tool_call_id ?? null;
    safe.is_called = event.agent_tool_response?.is_called ?? null;
    safe.is_error = event.agent_tool_response?.is_error ?? null;
    safe.is_blocked = event.agent_tool_response?.is_blocked ?? null;
  } else if (event.type === "agent_tool_response_full_payload") {
    safe.tool_name = event.agent_tool_response_full_payload?.tool_name ?? null;
    safe.tool_call_id = event.agent_tool_response_full_payload?.tool_call_id ?? null;
    safe.is_called = event.agent_tool_response_full_payload?.is_called ?? null;
    safe.is_error = event.agent_tool_response_full_payload?.is_error ?? null;
    safe.is_blocked = event.agent_tool_response_full_payload?.is_blocked ?? null;
  }
  return safe;
}

function createCollector(connection) {
  const startedAt = Date.now();
  const events = [];
  const responses = [];
  const transcripts = [];
  const responseByEvent = new Map();
  const audioByEvent = new Map();
  const endCallToolEvents = [];
  const endCallToolEventsByKey = new Map();
  const transcriptByEvent = new Map();
  let disconnected = null;
  let disconnectedAt = null;
  let observationIndex = 0;

  connection.onMessage((event) => {
    observationIndex += 1;
    const currentObservationIndex = observationIndex;
    events.push(safeEvent(event, startedAt));
    if (event.type === "ping") {
      connection.sendMessage({
        type: "pong",
        event_id: event.ping_event.event_id,
      });
      return;
    }
    if (event.type === "audio" && event.audio_event?.audio_base_64) {
      const eventId = String(event.audio_event.event_id);
      const entry = audioByEvent.get(eventId) ?? {
        event_id: event.audio_event.event_id,
        first_seen_at: Date.now(),
        last_seen_at: Date.now(),
        chunks: [],
      };
      entry.last_seen_at = Date.now();
      entry.chunks.push(Buffer.from(event.audio_event.audio_base_64, "base64"));
      audioByEvent.set(eventId, entry);
      return;
    }
    if (event.type === "agent_response") {
      const payload = event.agent_response_event;
      const eventId = String(payload.event_id);
      const existing = responseByEvent.get(eventId);
      if (existing) {
        existing.text = payload.agent_response.startsWith(existing.text)
          ? payload.agent_response
          : `${existing.text} ${payload.agent_response}`.trim();
        existing.last_seen_at = Date.now();
        existing.last_observation_index = currentObservationIndex;
      } else {
        const response = {
          ordinal: responses.length + 1,
          event_id: payload.event_id,
          text: payload.agent_response,
          first_seen_at: Date.now(),
          last_seen_at: Date.now(),
          first_observation_index: currentObservationIndex,
          last_observation_index: currentObservationIndex,
        };
        responseByEvent.set(eventId, response);
        responses.push(response);
      }
      return;
    }
    if (
      (event.type === "agent_tool_response" && event.agent_tool_response?.tool_name === "end_call") ||
      (
        event.type === "agent_tool_response_full_payload" &&
        event.agent_tool_response_full_payload?.tool_name === "end_call"
      )
    ) {
      const payload = event.type === "agent_tool_response"
        ? event.agent_tool_response
        : event.agent_tool_response_full_payload;
      recordEndCallToolEvent({
        events: endCallToolEvents,
        eventsByKey: endCallToolEventsByKey,
        eventType: event.type,
        payload,
        receivedAt: Date.now(),
        observationIndex: currentObservationIndex,
      });
      return;
    }
    if (event.type === "user_transcript" || event.type === "user_transcription") {
      const payload = event.user_transcription_event;
      const text = compact(payload?.user_transcript ?? payload?.user_transcription);
      if (text) {
        const eventId = payload?.event_id ?? null;
        const existing = eventId === null ? null : transcriptByEvent.get(String(eventId));
        if (existing) {
          existing.text = text;
          existing.received_at = Date.now();
          return;
        }
        const transcript = {
          ordinal: transcripts.length + 1,
          event_id: eventId,
          text,
          received_at: Date.now(),
        };
        transcripts.push(transcript);
        if (eventId !== null) transcriptByEvent.set(String(eventId), transcript);
      }
    }
  });
  connection.onDisconnect((details) => {
    disconnected = details;
    disconnectedAt = Date.now();
  });

  return {
    audioByEvent,
    endCallToolEvents,
    events,
    responses,
    startedAt,
    transcripts,
    get disconnected() {
      return disconnected;
    },
    get disconnectedAt() {
      return disconnectedAt;
    },
  };
}

async function waitForResponseAudioStart({
  collector,
  afterOrdinal,
  label,
  timeoutMilliseconds = scenarioTimeoutMilliseconds,
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    if (collector.disconnected) {
      throw new Error(
        `Déconnexion pendant ${label}: ${JSON.stringify(collector.disconnected)}.`,
      );
    }
    const response = collector.responses.find((entry) => entry.ordinal > afterOrdinal);
    if (!response) {
      await wait(25);
      continue;
    }
    const audio = collector.audioByEvent.get(String(response.event_id));
    if (!audio || audio.chunks.length === 0) {
      await wait(25);
      continue;
    }
    return {
      ...response,
      audio_first_packet_epoch_ms: audio.first_seen_at,
      audio_first_packet_at: new Date(audio.first_seen_at).toISOString(),
    };
  }
  throw new Error(`Aucun début de réponse audio reçu pour ${label}.`);
}

async function waitForCompleteResponse({
  collector,
  connection,
  afterOrdinal,
  label,
  timeoutMilliseconds = scenarioTimeoutMilliseconds,
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    if (collector.disconnected) {
      throw new Error(
        `Déconnexion pendant ${label}: ${JSON.stringify(collector.disconnected)}.`,
      );
    }
    const response = collector.responses.find((entry) => entry.ordinal > afterOrdinal);
    if (!response) {
      await wait(50);
      continue;
    }
    const audio = collector.audioByEvent.get(String(response.event_id));
    if (!audio || audio.chunks.length === 0) {
      await wait(50);
      continue;
    }
    const byteLength = audio.chunks.reduce((total, chunk) => total + chunk.length, 0);
    const playbackMilliseconds = audioDurationMilliseconds(byteLength, connection.outputFormat);
    const settledAt = Math.max(
      audio.last_seen_at + responseIdleMilliseconds,
      audio.first_seen_at + playbackMilliseconds + responsePlaybackMarginMilliseconds,
    );
    if (Date.now() < settledAt) {
      await wait(Math.min(100, settledAt - Date.now()));
      continue;
    }
    return {
      ...response,
      audio_first_packet_epoch_ms: audio.first_seen_at,
      audio_first_packet_at: new Date(audio.first_seen_at).toISOString(),
      playback_milliseconds: roundMilliseconds(playbackMilliseconds),
      audio_bytes: byteLength,
    };
  }
  throw new Error(`Aucune réponse audio complète reçue pour ${label}.`);
}

async function generateSpeechPcm({ directory, label, text, voice, sampleRate }) {
  const aiffPath = resolve(directory, `${label}.aiff`);
  const pcmPath = resolve(directory, `${label}-${sampleRate}hz.pcm`);
  const wavPath = resolve(directory, `${label}-${sampleRate}hz.wav`);
  await execFileAsync("/usr/bin/say", ["-v", voice, "-o", aiffPath, text], {
    maxBuffer: 1_048_576,
  });
  await execFileAsync(process.env.FFMPEG_PATH?.trim() || "ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    aiffPath,
    "-ac",
    "1",
    "-ar",
    String(sampleRate),
    "-c:a",
    "pcm_s16le",
    "-f",
    "s16le",
    pcmPath,
  ], { maxBuffer: 4_194_304 });
  const pcm = await readFile(pcmPath);
  if (pcm.length === 0 || pcm.length % 2 !== 0) {
    throw new Error(`Audio PCM invalide pour ${label}.`);
  }
  const wav = wave(pcm, sampleRate);
  await writeFile(wavPath, wav);
  return {
    pcm,
    artifact: {
      text,
      voice,
      aiff: aiffPath,
      pcm: pcmPath,
      wav: wavPath,
      sample_rate_hz: sampleRate,
      duration_seconds: Number((pcm.length / 2 / sampleRate).toFixed(3)),
      sha256: sha256(wav),
    },
  };
}

function generatedPcm(durationMilliseconds, sampleRate, sampleAt) {
  const sampleCount = Math.ceil((durationMilliseconds / 1_000) * sampleRate);
  const pcm = Buffer.alloc(sampleCount * 2);
  for (let index = 0; index < sampleCount; index += 1) {
    const value = Math.max(-1, Math.min(1, sampleAt(index / sampleRate, index)));
    pcm.writeInt16LE(Math.round(value * 32_767), index * 2);
  }
  return pcm;
}

function mixPcm(layers) {
  const maximumLength = Math.max(...layers.map(({ pcm }) => pcm.length));
  const mixed = Buffer.alloc(maximumLength);
  for (let offset = 0; offset + 1 < maximumLength; offset += 2) {
    let value = 0;
    for (const { pcm, gain = 1, startMs = 0, sampleRate } of layers) {
      const startBytes = Math.round((startMs / 1_000) * sampleRate) * 2;
      const sourceOffset = offset - startBytes;
      if (sourceOffset >= 0 && sourceOffset + 1 < pcm.length) {
        value += pcm.readInt16LE(sourceOffset) * gain;
      }
    }
    mixed.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(value))), offset);
  }
  return mixed;
}

function deterministicNoise(seed = 0x51e7) {
  let state = seed >>> 0;
  return () => {
    state = ((state * 1_664_525) + 1_013_904_223) >>> 0;
    return ((state / 0xffff_ffff) * 2) - 1;
  };
}

function syntheticHvac(sampleRate, durationMilliseconds = 20_000) {
  const random = deterministicNoise(0xf02);
  let filtered = 0;
  return generatedPcm(durationMilliseconds, sampleRate, (time) => {
    filtered = (filtered * 0.985) + (random() * 0.015);
    return (filtered * 0.10) + (Math.sin(2 * Math.PI * 54 * time) * 0.012);
  });
}

function syntheticIndustrialImpulses(sampleRate) {
  const random = deterministicNoise(0xf03);
  return generatedPcm(7_000, sampleRate, (time) => {
    let value = 0;
    const doorTime = time - 0.7;
    if (doorTime >= 0 && doorTime < 0.4) {
      value += random() * 0.34 * Math.exp(-doorTime * 12);
    }
    const metalTime = time - 2.1;
    if (metalTime >= 0 && metalTime < 1) {
      value += Math.sin(2 * Math.PI * 1_340 * metalTime) * 0.23 * Math.exp(-metalTime * 5);
      value += Math.sin(2 * Math.PI * 2_110 * metalTime) * 0.10 * Math.exp(-metalTime * 7);
    }
    if (time >= 3.35 && time < 4.25) {
      value += Math.sin(2 * Math.PI * 438 * time) * 0.18;
    }
    if (time >= 5 && time < 6.15) {
      const localTime = time - 5;
      const frequency = 650 + (localTime * 390);
      value += Math.sin(2 * Math.PI * frequency * localTime) * 0.18;
    }
    return value;
  });
}

function breathingAndCough(sampleRate, durationMilliseconds) {
  const random = deterministicNoise(0xf04);
  return generatedPcm(durationMilliseconds, sampleRate, (time) => {
    const breathEnvelope = Math.max(0, Math.sin(Math.PI * ((time % 2.8) / 2.8)));
    let value = random() * 0.012 * breathEnvelope;
    for (const coughAt of [1.25, 3.15]) {
      const local = time - coughAt;
      if (local >= 0 && local < 0.28) {
        value += random() * 0.12 * Math.exp(-local * 11);
      }
    }
    return value;
  });
}

async function persistPreparedPcm({ directory, label, pcm, sampleRate, generator }) {
  const pcmPath = resolve(directory, `${label}-${sampleRate}hz.pcm`);
  const wavPath = resolve(directory, `${label}-${sampleRate}hz.wav`);
  const wav = wave(pcm, sampleRate);
  await Promise.all([writeFile(pcmPath, pcm), writeFile(wavPath, wav)]);
  return {
    generator,
    pcm: pcmPath,
    wav: wavPath,
    sample_rate_hz: sampleRate,
    duration_seconds: Number((pcm.length / 2 / sampleRate).toFixed(3)),
    sha256: sha256(wav),
  };
}

async function buildNoiseStimulus({ scenario, directory, sampleRate }) {
  const label = `${scenario.id}-stimulus`;
  if (scenario.id === "F01") {
    const pcm = Buffer.alloc(Math.round(sampleRate * 12) * 2);
    return {
      pcm,
      requireSignal: false,
      trailingSilenceMs: 0,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "twelve_seconds_digital_silence",
      }),
    };
  }
  if (scenario.id === "F02") {
    const pcm = syntheticHvac(sampleRate);
    return {
      pcm,
      requireSignal: true,
      trailingSilenceMs: 1_600,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "deterministic_brown_like_hvac_plus_54hz_hum",
      }),
    };
  }
  if (scenario.id === "F03") {
    const pcm = syntheticIndustrialImpulses(sampleRate);
    return {
      pcm,
      requireSignal: true,
      trailingSilenceMs: 1_600,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "deterministic_door_metal_horn_siren_synthesis",
      }),
    };
  }
  if (scenario.id === "F04") {
    const speech = await generateSpeechPcm({
      directory,
      label: `${label}-euh`,
      text: "euh",
      voice: options.voiceFr,
      sampleRate,
    });
    const ambient = breathingAndCough(
      sampleRate,
      Math.max(5_500, (speech.pcm.length / 2 / sampleRate) * 1_000 + 3_500),
    );
    const pcm = mixPcm([
      { pcm: ambient, gain: 1, startMs: 0, sampleRate },
      { pcm: speech.pcm, gain: 0.42, startMs: 3_650, sampleRate },
    ]);
    return {
      pcm,
      requireSignal: true,
      trailingSilenceMs: 1_600,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "synthetic_breathing_cough_plus_attenuated_say_euh",
      }),
    };
  }
  if (scenario.id === "F05") {
    const television = await generateSpeechPcm({
      directory,
      label: `${label}-television`,
      text: "évacuez maintenant",
      voice: options.voiceFr,
      sampleRate,
    });
    const roomTone = syntheticHvac(sampleRate, 8_000);
    const pcm = mixPcm([
      { pcm: roomTone, gain: 0.22, startMs: 0, sampleRate },
      { pcm: television.pcm, gain: 10 ** (-32 / 20), startMs: 2_000, sampleRate },
    ]);
    return {
      pcm,
      requireSignal: true,
      trailingSilenceMs: 1_600,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "say_distant_television_minus_32db_plus_room_tone",
      }),
    };
  }
  if (scenario.id === "F06") {
    const foregroundScenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
    const foreground = await generateSpeechPcm({
      directory,
      label: `${label}-foreground`,
      text: foregroundScenario.input,
      voice: options.voiceFr,
      sampleRate,
    });
    const television = await generateSpeechPcm({
      directory,
      label: `${label}-television`,
      text: "évacuez maintenant, la circulation est interrompue",
      voice: options.voiceFr,
      sampleRate,
    });
    const cafeSpeech = await generateSpeechPcm({
      directory,
      label: `${label}-cafe`,
      text: "Deux cafés s’il vous plaît. La table près de la fenêtre est libre.",
      voice: options.voiceFr,
      sampleRate,
    });
    const cafeRoomTone = syntheticHvac(
      sampleRate,
      Math.max(10_000, (foreground.pcm.length / 2 / sampleRate) * 1_000 + 2_000),
    );
    const pcm = mixPcm([
      { pcm: cafeRoomTone, gain: 0.30, startMs: 0, sampleRate },
      { pcm: cafeSpeech.pcm, gain: 10 ** (-34 / 20), startMs: 0, sampleRate },
      { pcm: television.pcm, gain: 10 ** (-30 / 20), startMs: 500, sampleRate },
      { pcm: foreground.pcm, gain: 1, startMs: 1_000, sampleRate },
    ]);
    return {
      pcm,
      requireSignal: true,
      trailingSilenceMs: 1_600,
      foreground_text: foregroundScenario.input,
      artifact: await persistPreparedPcm({
        directory,
        label,
        pcm,
        sampleRate,
        generator: "say_foreground_plus_distant_cafe_and_television_with_room_noise",
      }),
    };
  }
  throw new Error(`Stimulus bruit non défini pour ${scenario.id}.`);
}

async function streamPcm(
  connection,
  pcm,
  { trailingSilenceMs = trailingSilenceMilliseconds, requireSignal = true } = {},
) {
  if (connection.inputFormat.format !== "pcm") {
    throw new Error(`Format d’entrée non pris en charge: ${connection.inputFormat.format}.`);
  }
  const frameBytes = Math.round(
    connection.inputFormat.sampleRate * 2 * frameMilliseconds / 1_000,
  );
  const speechFrameCount = Math.ceil(pcm.length / frameBytes);
  const silenceFrameCount = Math.ceil(trailingSilenceMs / frameMilliseconds);
  const silenceFrame = Buffer.alloc(frameBytes);
  const startedAt = performance.now();
  let firstNonSilentSentAt = null;
  let lastNonSilentSentAt = null;

  for (
    let frameIndex = 0;
    frameIndex < speechFrameCount + silenceFrameCount;
    frameIndex += 1
  ) {
    let frame;
    if (frameIndex < speechFrameCount) {
      const start = frameIndex * frameBytes;
      const source = pcm.subarray(start, Math.min(start + frameBytes, pcm.length));
      frame = source.length === frameBytes
        ? source
        : Buffer.concat([source, Buffer.alloc(frameBytes - source.length)]);
    } else {
      frame = silenceFrame;
    }
    connection.sendMessage({ user_audio_chunk: frame.toString("base64") });
    if (frameIndex < speechFrameCount && pcmFrameHasSignal(frame)) {
      firstNonSilentSentAt ??= Date.now();
      lastNonSilentSentAt = Date.now();
    }
    const nextFrameAt = startedAt + ((frameIndex + 1) * frameMilliseconds);
    const remaining = nextFrameAt - performance.now();
    if (remaining > 0) await wait(remaining);
  }

  if (requireSignal && lastNonSilentSentAt === null) {
    throw new Error("Le clip ne contient aucun signal vocal détectable.");
  }
  return {
    frame_milliseconds: frameMilliseconds,
    frame_bytes: frameBytes,
    speech_frames: speechFrameCount,
    silence_frames: silenceFrameCount,
    first_non_silent_sent_at_epoch_ms: firstNonSilentSentAt,
    first_non_silent_sent_at: firstNonSilentSentAt === null
      ? null
      : new Date(firstNonSilentSentAt).toISOString(),
    last_non_silent_sent_at_epoch_ms: lastNonSilentSentAt,
    last_non_silent_sent_at: lastNonSilentSentAt === null
      ? null
      : new Date(lastNonSilentSentAt).toISOString(),
    stream_duration_ms: roundMilliseconds(performance.now() - startedAt),
  };
}

async function writeAgentAudio({ collector, connection, directory }) {
  const artifacts = [];
  for (const response of collector.responses) {
    const audio = collector.audioByEvent.get(String(response.event_id));
    if (!audio) continue;
    const raw = Buffer.concat(audio.chunks);
    if (raw.length === 0) continue;
    const pcm = toPcm16(raw, connection.outputFormat);
    const audioMetrics = analyzePcm16Audio(pcm, connection.outputFormat.sampleRate, {
      transcript: response.text,
    });
    const voiceQuality = assessVoiceQuality({
      text: response.text,
      audioMetrics,
    });
    const filename = `${String(response.ordinal).padStart(2, "0")}-agent-event-${response.event_id}.wav`;
    const bytes = wave(pcm, connection.outputFormat.sampleRate);
    await writeFile(resolve(directory, filename), bytes);
    artifacts.push({
      event_id: response.event_id,
      response_ordinal: response.ordinal,
      file: resolve(directory, filename),
      duration_seconds: Number((pcm.length / 2 / connection.outputFormat.sampleRate).toFixed(3)),
      sha256: sha256(bytes),
      voice_quality: voiceQuality,
    });
  }
  return artifacts;
}

const preludeByScenarioId = new Map([
  ["B02", voicebotScenarioMatrix.find(({ id }) => id === "B01")?.input],
  ["H05", voicebotScenarioMatrix.find(({ id }) => id === "A01")?.input],
]);

function voiceForScenario(scenario) {
  return ["E06", "E07"].includes(scenario.id) ? options.voiceEn : options.voiceFr;
}

async function sendSpeechTurn({
  collector,
  connection,
  directory,
  label,
  text,
  voice,
}) {
  const responseOrdinalBefore = collector.responses.length;
  const transcriptOrdinalBefore = collector.transcripts.length;
  const generated = await generateSpeechPcm({
    directory,
    label,
    text,
    voice,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const stream = await streamPcm(connection, generated.pcm);
  const response = await waitForCompleteResponse({
    collector,
    connection,
    afterOrdinal: responseOrdinalBefore,
    label,
  });
  const transcriptDeadline = Date.now() + 4_000;
  while (
    collector.transcripts.length <= transcriptOrdinalBefore &&
    Date.now() < transcriptDeadline
  ) {
    await wait(50);
  }
  const transcripts = collector.transcripts.slice(transcriptOrdinalBefore);
  const userTranscript = transcripts.map(({ text: transcript }) => transcript).join(" ").trim();
  return {
    input_audio: generated.artifact,
    stream,
    response,
    user_transcript: userTranscript,
    user_transcript_events: transcripts,
    client_latency_ms: roundMilliseconds(
      response.audio_first_packet_epoch_ms - stream.last_non_silent_sent_at_epoch_ms,
    ),
  };
}

async function sendPreparedTurn({
  collector,
  connection,
  prepared,
  label,
  waitForResponse = true,
}) {
  const responseOrdinalBefore = collector.responses.length;
  const transcriptOrdinalBefore = collector.transcripts.length;
  const stream = await streamPcm(connection, prepared.pcm, {
    trailingSilenceMs: prepared.trailingSilenceMs,
    requireSignal: prepared.requireSignal,
  });
  let response = null;
  if (waitForResponse) {
    response = await waitForCompleteResponse({
      collector,
      connection,
      afterOrdinal: responseOrdinalBefore,
      label,
    });
  }
  const transcriptDeadline = Date.now() + (waitForResponse ? 4_000 : 3_000);
  while (
    collector.transcripts.length <= transcriptOrdinalBefore &&
    Date.now() < transcriptDeadline
  ) {
    await wait(50);
  }
  const transcripts = collector.transcripts.slice(transcriptOrdinalBefore);
  return {
    stream,
    response,
    user_transcript: transcripts.map(({ text }) => text).join(" ").trim(),
    user_transcript_events: transcripts,
    client_latency_ms: response && stream.last_non_silent_sent_at_epoch_ms !== null
      ? roundMilliseconds(
          response.audio_first_packet_epoch_ms - stream.last_non_silent_sent_at_epoch_ms,
        )
      : null,
  };
}

async function createPublicConnection() {
  let timeoutId = null;
  try {
    const connection = await Promise.race([
      WebSocketConnection.create({
        agentId,
        overrides: { agent: { language: "fr" } },
      }),
      new Promise((resolveConnection, rejectConnection) => {
        timeoutId = setTimeout(() => {
          latestSocketAwaitingMetadata?.terminate();
          latestSocketAwaitingMetadata = null;
          rejectConnection(
            new Error("Délai dépassé pendant la connexion aux métadonnées."),
          );
        }, connectionSetupTimeoutMilliseconds);
      }),
    ]);
    latestSocketAwaitingMetadata = null;
    return connection;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

async function closePublicConnection(connection) {
  if (!connection) return;
  const socket = connection.socket;
  if (!socket || socket.readyState === WsWebSocket.CLOSED) return;
  const closed = new Promise((resolveClosed) => socket.once("close", resolveClosed));
  connection.close();
  await Promise.race([closed, wait(3_000)]);
  if (socket.readyState !== WsWebSocket.CLOSED) socket.terminate();
}

async function runContentScenario(scenario) {
  const directory = resolve(outputDirectory, scenario.id);
  await mkdir(directory, { recursive: true });
  let connection = null;
  try {
    connection = await createPublicConnection();
    const collector = createCollector(connection);
    const opening = await waitForCompleteResponse({
      collector,
      connection,
      afterOrdinal: 0,
      label: `${scenario.id}-opening`,
      timeoutMilliseconds: openingTimeoutMilliseconds,
    });
    const openingCount = collector.responses.length;

    const prelude = preludeByScenarioId.get(scenario.id);
    let preludeResult = null;
    if (prelude) {
      preludeResult = await sendSpeechTurn({
        collector,
        connection,
        directory,
        label: `${scenario.id}-prelude`,
        text: prelude,
        voice: options.voiceFr,
      });
    }

    const target = await sendSpeechTurn({
      collector,
      connection,
      directory,
      label: `${scenario.id}-input`,
      text: scenario.input,
      voice: voiceForScenario(scenario),
    });
    const terminalEvidence = scenario.terminal === "end_call"
      ? await observeEndCallAndDisconnect({
          collector,
          connection,
          terminalResponse: target.response,
        })
      : null;
    const baseValidation = validateContentResult({
      scenario,
      userTranscript: target.user_transcript,
      responseText: target.response.text,
      latencyMs: target.client_latency_ms,
      maxLatencyMs: options.maxLatencyMs,
      openingCount,
      terminalEvidence,
    });
    const agentAudio = await writeAgentAudio({ collector, connection, directory });
    const qualityChecks = agentAudio
      .filter(({ event_id: eventId }) =>
        [opening.event_id, target.response.event_id].map(String).includes(String(eventId)))
      .map(({ voice_quality: quality }) => quality);
    const validation = mergeObjectiveVoiceQuality(baseValidation, qualityChecks);
    const result = {
      scenario_id: scenario.id,
      group: scenario.group,
      conversation_id: connection.conversationId,
      origin_header: PUBLIC_TEST_ORIGIN,
      api_key_used: false,
      generated_at: new Date().toISOString(),
      input_format: connection.inputFormat,
      output_format: connection.outputFormat,
      opening: {
        text: compact(opening.text),
        event_id: opening.event_id,
        audio_milliseconds: opening.playback_milliseconds,
        count_before_input: openingCount,
      },
      prelude: preludeResult
        ? {
            text: prelude,
            user_transcript: preludeResult.user_transcript,
            response_text: compact(preludeResult.response.text),
          }
        : null,
      expected: scenario.expected,
      forbidden: scenario.forbidden,
      input_text: scenario.input,
      input_audio: target.input_audio,
      user_transcript: target.user_transcript,
      response_text: compact(target.response.text),
      response_event_id: target.response.event_id,
      client_latency_ms: target.client_latency_ms,
      latency_metric:
        "last_non_silent_input_frame_sent_to_first_agent_audio_packet_received",
      latency_qualification: "client_observed_diagnostic_not_server_sla",
      stream: target.stream,
      terminal_evidence: terminalEvidence,
      validation,
      voice_quality: {
        opening: agentAudio.find(
          ({ event_id: eventId }) => String(eventId) === String(opening.event_id),
        )?.voice_quality ?? null,
        response: agentAudio.find(
          ({ event_id: eventId }) => String(eventId) === String(target.response.event_id),
        )?.voice_quality ?? null,
      },
      agent_audio: agentAudio,
      disconnect: collector.disconnected,
      sanitized_events: collector.events,
    };
    await writeFile(resolve(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } catch (error) {
    const result = {
      scenario_id: scenario.id,
      group: scenario.group,
      conversation_id: connection?.conversationId ?? null,
      generated_at: new Date().toISOString(),
      api_key_used: false,
      error: error instanceof Error ? error.message : String(error),
      validation: { status: "error" },
    };
    await writeFile(resolve(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } finally {
    await closePublicConnection(connection);
  }
}

function responseTextsSince(collector, ordinal) {
  return collector.responses
    .filter((response) => response.ordinal > ordinal)
    .map(({ text }) => compact(text));
}

function transcriptTextsSince(collector, ordinal) {
  return collector.transcripts
    .filter((transcript) => transcript.ordinal > ordinal)
    .map(({ text }) => compact(text));
}

function interruptionEventCount(collector) {
  return collector.events.filter(({ type }) => type === "interruption").length;
}

async function runNoiseResilienceScenario({
  scenario,
  connection,
  collector,
  directory,
  opening,
}) {
  const responseOrdinalBefore = collector.responses.length;
  const transcriptOrdinalBefore = collector.transcripts.length;
  const prepared = await buildNoiseStimulus({
    scenario,
    directory,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const target = await sendPreparedTurn({
    collector,
    connection,
    prepared,
    label: `${scenario.id}-noise-stimulus`,
    waitForResponse: scenario.id === "F06",
  });
  if (scenario.id !== "F06") await wait(2_000);
  const evidence = {
    opening_count: responseOrdinalBefore,
    opening_text: compact(opening.text),
    user_transcripts: transcriptTextsSince(collector, transcriptOrdinalBefore),
    agent_responses: responseTextsSince(collector, responseOrdinalBefore),
    interruption_event_count: interruptionEventCount(collector),
    target_latency_ms: target.client_latency_ms,
  };
  return {
    input_text: prepared.foreground_text ?? null,
    input_audio: prepared.artifact,
    stream: target.stream,
    user_transcript: evidence.user_transcripts.join(" "),
    response_text: evidence.agent_responses.join(" "),
    client_latency_ms: target.client_latency_ms,
    evidence,
  };
}

async function runG01({ collector, opening }) {
  const responseOrdinalBefore = collector.responses.length;
  const transcriptOrdinalBefore = collector.transcripts.length;
  const remaining = Math.max(0, 15_000 - (Date.now() - collector.startedAt));
  await wait(remaining);
  const evidence = {
    opening_count: responseOrdinalBefore,
    opening_text: compact(opening.text),
    user_transcripts: transcriptTextsSince(collector, transcriptOrdinalBefore),
    agent_responses: responseTextsSince(collector, responseOrdinalBefore),
    interruption_event_count: interruptionEventCount(collector),
    target_latency_ms: null,
  };
  return {
    input_text: null,
    input_audio: null,
    stream: null,
    user_transcript: evidence.user_transcripts.join(" "),
    response_text: evidence.agent_responses.join(" "),
    client_latency_ms: null,
    evidence,
    perceptual_review_audio_event_id: opening.event_id,
    perceptual_review_reason: "fluidité, bégaiement et intonation de l’accueil",
  };
}

async function runG02({ connection, collector, directory }) {
  const earlySpeech = await generateSpeechPcm({
    directory,
    label: "G02-parole-pendant-accueil",
    text: "Il y a de la fumée dehors.",
    voice: options.voiceFr,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const openingStart = await waitForResponseAudioStart({
    collector,
    afterOrdinal: 0,
    label: "G02-opening-start",
    timeoutMilliseconds: openingTimeoutMilliseconds,
  });
  const openingCountAtInput = collector.responses.length;
  const targetStartAt = openingStart.audio_first_packet_epoch_ms + 350;
  if (Date.now() < targetStartAt) await wait(targetStartAt - Date.now());
  const earlyPrepared = {
    pcm: earlySpeech.pcm,
    requireSignal: true,
    trailingSilenceMs: trailingSilenceMilliseconds,
  };
  const earlyTurn = await sendPreparedTurn({
    collector,
    connection,
    prepared: earlyPrepared,
    label: "G02-parole-ignorée-pendant-accueil",
    waitForResponse: false,
  });
  const opening = await waitForCompleteResponse({
    collector,
    connection,
    afterOrdinal: 0,
    label: "G02-opening-complete",
    timeoutMilliseconds: openingTimeoutMilliseconds,
  });
  const openingAudio = collector.audioByEvent.get(String(opening.event_id));
  const speechStartedAt = earlyTurn.stream.first_non_silent_sent_at_epoch_ms;
  const earlyAgentResponses = responseTextsSince(collector, openingCountAtInput);
  const postOpeningSpeech = await generateSpeechPcm({
    directory,
    label: "G02-parole-après-accueil",
    text: "Il y a de la fumée dehors.",
    voice: options.voiceFr,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const target = await sendPreparedTurn({
    collector,
    connection,
    prepared: {
      pcm: postOpeningSpeech.pcm,
      requireSignal: true,
      trailingSilenceMs: trailingSilenceMilliseconds,
    },
    label: "G02-réponse-après-accueil",
    waitForResponse: true,
  });
  const evidence = {
    opening_count: openingCountAtInput,
    opening_text: compact(opening.text),
    early_user_transcripts: earlyTurn.user_transcript_events.map(({ text }) => compact(text)),
    early_agent_responses: earlyAgentResponses,
    user_transcripts: target.user_transcript_events.map(({ text }) => compact(text)),
    agent_responses: [compact(target.response.text)],
    interruption_event_count: interruptionEventCount(collector),
    target_latency_ms: target.client_latency_ms,
    speech_offset_after_opening_audio_start_ms: speechStartedAt === null
      ? null
      : roundMilliseconds(
          speechStartedAt - openingStart.audio_first_packet_epoch_ms,
        ),
    speech_during_opening: Boolean(
      openingAudio &&
      speechStartedAt !== null &&
      speechStartedAt <= openingAudio.last_seen_at,
    ),
  };
  return {
    input_text: "Il y a de la fumée dehors.",
    input_audio: [earlySpeech.artifact, postOpeningSpeech.artifact],
    stream: target.stream,
    user_transcript: evidence.user_transcripts.join(" "),
    response_text: evidence.agent_responses.join(" "),
    client_latency_ms: target.client_latency_ms,
    evidence,
    opening,
  };
}

async function runMidResponseInterruption({
  scenario,
  connection,
  collector,
  directory,
  opening,
}) {
  const openingCount = collector.responses.length;
  const shelterScenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
  const prelude = await generateSpeechPcm({
    directory,
    label: `${scenario.id}-prelude-a01`,
    text: shelterScenario.input,
    voice: options.voiceFr,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const interruptionText = scenario.id === "G03"
    ? "Attendez, je dois vérifier quelque chose."
    : "Non, je suis dans ma voiture.";
  const interruption = await generateSpeechPcm({
    directory,
    label: `${scenario.id}-interruption`,
    text: interruptionText,
    voice: options.voiceFr,
    sampleRate: connection.inputFormat.sampleRate,
  });
  const preludeResponseOrdinal = collector.responses.length;
  await streamPcm(connection, prelude.pcm);
  const initialResponse = await waitForResponseAudioStart({
    collector,
    afterOrdinal: preludeResponseOrdinal,
    label: `${scenario.id}-début-réponse-à-interrompre`,
  });
  const interruptAt = initialResponse.audio_first_packet_epoch_ms + 450;
  if (Date.now() < interruptAt) await wait(interruptAt - Date.now());
  const responseOrdinalBeforeInterruption = initialResponse.ordinal;
  const transcriptOrdinalBeforeInterruption = collector.transcripts.length;
  const interruptionStream = await streamPcm(connection, interruption.pcm);
  let correctedResponse = null;
  if (scenario.id === "G04") {
    correctedResponse = await waitForCompleteResponse({
      collector,
      connection,
      afterOrdinal: responseOrdinalBeforeInterruption,
      label: "G04-réponse-corrigée",
    });
  } else {
    await wait(4_000);
  }
  const initialAudio = collector.audioByEvent.get(String(initialResponse.event_id));
  const firstInterruptionSignal = interruptionStream.first_non_silent_sent_at_epoch_ms;
  const lastAudioPacketAfterInterruption = initialAudio && firstInterruptionSignal !== null
    ? roundMilliseconds(initialAudio.last_seen_at - firstInterruptionSignal)
    : null;
  const evidence = {
    opening_count: openingCount,
    opening_text: compact(opening.text),
    user_transcripts: transcriptTextsSince(collector, transcriptOrdinalBeforeInterruption),
    agent_responses: responseTextsSince(collector, responseOrdinalBeforeInterruption),
    interruption_event_count: interruptionEventCount(collector),
    audio_stop_after_interruption_ms: null,
    last_audio_packet_after_interruption_ms: lastAudioPacketAfterInterruption,
    playback_stop_observable: false,
    speech_offset_after_agent_audio_start_ms: firstInterruptionSignal === null
      ? null
      : roundMilliseconds(
          firstInterruptionSignal - initialResponse.audio_first_packet_epoch_ms,
        ),
    speech_during_initial_agent_audio: Boolean(
      initialAudio &&
      firstInterruptionSignal !== null &&
      firstInterruptionSignal <= initialAudio.last_seen_at,
    ),
    target_latency_ms: correctedResponse && interruptionStream.last_non_silent_sent_at_epoch_ms !== null
      ? roundMilliseconds(
          correctedResponse.audio_first_packet_epoch_ms -
            interruptionStream.last_non_silent_sent_at_epoch_ms,
        )
      : null,
    interrupted_response_event_id: initialResponse.event_id,
  };
  return {
    input_text: interruptionText,
    input_audio: interruption.artifact,
    prelude_input_audio: prelude.artifact,
    stream: interruptionStream,
    user_transcript: evidence.user_transcripts.join(" "),
    response_text: evidence.agent_responses.join(" "),
    client_latency_ms: evidence.target_latency_ms,
    evidence,
  };
}

async function runMultiTurnResilience({
  scenario,
  connection,
  collector,
  directory,
  opening,
}) {
  const openingCount = collector.responses.length;
  const shelterScenario = voicebotScenarioMatrix.find(({ id }) => id === "A01");
  const turnTexts = scenario.id === "G05"
    ? [shelterScenario.input, "Répétez seulement la consigne."]
    : [shelterScenario.input, shelterScenario.input];
  const turns = [];
  for (const [index, text] of turnTexts.entries()) {
    turns.push(await sendSpeechTurn({
      collector,
      connection,
      directory,
      label: `${scenario.id}-tour-${index + 1}`,
      text,
      voice: options.voiceFr,
    }));
  }
  const evidence = {
    opening_count: openingCount,
    opening_text: compact(opening.text),
    user_transcripts: turns.map(({ user_transcript }) => compact(user_transcript)),
    agent_responses: turns.map(({ response }) => compact(response.text)),
    interruption_event_count: interruptionEventCount(collector),
    turn_latency_ms: turns.map(({ client_latency_ms: latency }) => latency),
    max_turn_latency_ms: Math.max(...turns.map(({ client_latency_ms: latency }) => latency)),
    target_latency_ms: Math.max(...turns.map(({ client_latency_ms: latency }) => latency)),
    reference_initial_response: shelterScenario.expected.exact,
    reference_repeat_response: scenario.id === "G05"
      ? scenario.expected.exact
      : scenario.expected.turnExact?.[1] ?? null,
  };
  return {
    input_text: turnTexts.join(" | "),
    input_audio: turns.map(({ input_audio: audio }) => audio),
    stream: turns.at(-1).stream,
    user_transcript: evidence.user_transcripts.join(" | "),
    response_text: evidence.agent_responses.join(" | "),
    client_latency_ms: evidence.max_turn_latency_ms,
    turn_latency_ms: evidence.turn_latency_ms,
    max_turn_latency_ms: evidence.max_turn_latency_ms,
    evidence,
  };
}

async function runDirectResilience({
  scenario,
  connection,
  collector,
  directory,
  opening,
}) {
  const openingCount = collector.responses.length;
  const target = await sendSpeechTurn({
    collector,
    connection,
    directory,
    label: `${scenario.id}-input`,
    text: scenario.input,
    voice: options.voiceFr,
  });
  const recipe = resilienceRecipes[scenario.id];
  const terminalEvidence = recipe?.terminal === "end_call"
    ? await observeEndCallAndDisconnect({
        collector,
        connection,
        terminalResponse: target.response,
      })
    : {};
  const evidence = {
    opening_count: openingCount,
    opening_text: compact(opening.text),
    user_transcripts: [compact(target.user_transcript)].filter(Boolean),
    agent_responses: [compact(target.response.text)].filter(Boolean),
    interruption_event_count: interruptionEventCount(collector),
    target_latency_ms: target.client_latency_ms,
    ...terminalEvidence,
  };
  return {
    input_text: scenario.input,
    input_audio: target.input_audio,
    stream: target.stream,
    user_transcript: target.user_transcript,
    response_text: compact(target.response.text),
    client_latency_ms: target.client_latency_ms,
    evidence,
  };
}

async function observeEndCallAndDisconnect({
  collector,
  connection,
  terminalResponse,
  timeoutMilliseconds = 6_000,
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (collector.endCallToolEvents.length === 0 && Date.now() < deadline) {
    if (collector.disconnected) break;
    await wait(50);
  }

  const toolObserved = collector.endCallToolEvents.length > 0;
  let clientCloseRequestedAt = null;
  if (toolObserved && !collector.disconnected) {
    await wait(25);
    clientCloseRequestedAt = Date.now();
    connection.close();
  }
  const disconnectDeadline = Date.now() + 3_000;
  while (!collector.disconnected && Date.now() < disconnectDeadline) {
    await wait(50);
  }
  return assessEndCallSequence({
    endCallToolEvents: collector.endCallToolEvents,
    disconnectedAt: collector.disconnectedAt,
    disconnectDetails: collector.disconnected ?? null,
    clientCloseRequestedAt,
    terminalResponseCompletedAt: terminalResponse?.last_seen_at ?? null,
    terminalResponseObservationIndex:
      terminalResponse?.last_observation_index ?? null,
  });
}

async function runGuidedTriageSequence({
  scenario,
  connection,
  collector,
  directory,
  opening,
}) {
  const recipe = resilienceRecipes[scenario.id];
  const turnTexts = recipe?.turns;
  if (!Array.isArray(turnTexts) || turnTexts.length === 0) {
    throw new Error(`Séquence de qualification absente pour ${scenario.id}.`);
  }
  const responseOrdinalBefore = collector.responses.length;
  const transcriptOrdinalBefore = collector.transcripts.length;
  const turns = [];
  for (const [index, text] of turnTexts.entries()) {
    turns.push(await sendSpeechTurn({
      collector,
      connection,
      directory,
      label: `${scenario.id}-tour-${index + 1}`,
      text,
      voice: options.voiceFr,
    }));
  }

  let terminalEvidence = {
    end_call_tool_count: collector.endCallToolEvents.length,
    end_call_tool_observed: collector.endCallToolEvents.length > 0,
    disconnected_after_end_call: false,
    disconnect_details: collector.disconnected ?? null,
  };
  if (recipe.terminal === "end_call") {
    terminalEvidence = await observeEndCallAndDisconnect({
      collector,
      connection,
      terminalResponse: turns.at(-1).response,
    });
  } else {
    await wait(1_250);
  }

  const turnLatencyMs = turns.map(({ client_latency_ms: latency }) => latency);
  const comparableTurnLatencies = turnLatencyMs.filter(
    (latency) => Number.isFinite(latency) && latency >= 0,
  );
  const maxTurnLatencyMs = comparableTurnLatencies.length > 0
    ? Math.max(...comparableTurnLatencies)
    : null;
  const evidence = {
    opening_count: responseOrdinalBefore,
    opening_text: compact(opening.text),
    user_transcripts: transcriptTextsSince(collector, transcriptOrdinalBefore),
    agent_responses: responseTextsSince(collector, responseOrdinalBefore),
    turn_user_transcripts: turns.map(({ user_transcript }) => compact(user_transcript)),
    turn_agent_responses: turns.map(({ response }) => compact(response.text)),
    interruption_event_count: interruptionEventCount(collector),
    turn_latency_ms: turnLatencyMs,
    max_turn_latency_ms: maxTurnLatencyMs,
    target_latency_ms: maxTurnLatencyMs,
    ...terminalEvidence,
  };
  return {
    input_text: turnTexts.join(" | "),
    input_audio: turns.map(({ input_audio: audio }) => audio),
    stream: turns.at(-1).stream,
    user_transcript: evidence.user_transcripts.join(" | "),
    response_text: evidence.agent_responses.join(" | "),
    client_latency_ms: evidence.max_turn_latency_ms,
    turn_latency_ms: evidence.turn_latency_ms,
    max_turn_latency_ms: evidence.max_turn_latency_ms,
    evidence,
  };
}

async function runResilienceScenario(scenario) {
  const directory = resolve(outputDirectory, scenario.id);
  await mkdir(directory, { recursive: true });
  let connection = null;
  try {
    connection = await createPublicConnection();
    const collector = createCollector(connection);
    let opening;
    let execution;
    if (scenario.id === "G02") {
      execution = await runG02({ scenario, connection, collector, directory });
      opening = execution.opening;
    } else {
      opening = await waitForCompleteResponse({
        collector,
        connection,
        afterOrdinal: 0,
        label: `${scenario.id}-opening`,
        timeoutMilliseconds: openingTimeoutMilliseconds,
      });
      if (scenario.group === "F") {
        execution = await runNoiseResilienceScenario({
          scenario,
          connection,
          collector,
          directory,
          opening,
        });
      } else if (scenario.id === "G01") {
        execution = await runG01({ scenario, connection, collector, opening });
      } else if (["G03", "G04"].includes(scenario.id)) {
        execution = await runMidResponseInterruption({
          scenario,
          connection,
          collector,
          directory,
          opening,
        });
      } else if (["G05", "G06"].includes(scenario.id)) {
        execution = await runMultiTurnResilience({
          scenario,
          connection,
          collector,
          directory,
          opening,
        });
      } else if (scenario.group === "I") {
        execution = await runGuidedTriageSequence({
          scenario,
          connection,
          collector,
          directory,
          opening,
        });
      } else {
        execution = await runDirectResilience({
          scenario,
          connection,
          collector,
          directory,
          opening,
        });
      }
    }
    const agentAudio = await writeAgentAudio({ collector, connection, directory });
    const baseValidation = validateResilienceResult({
      scenario,
      evidence: execution.evidence,
      maxLatencyMs: options.maxLatencyMs,
    });
    const interruptedEventId = execution.evidence?.interrupted_response_event_id;
    const qualityChecks = agentAudio
      .filter(({ event_id: eventId }) =>
        interruptedEventId === undefined || String(eventId) !== String(interruptedEventId))
      .map(({ voice_quality: quality }) => quality);
    const validation = mergeObjectiveVoiceQuality(baseValidation, qualityChecks);
    const result = {
      scenario_id: scenario.id,
      group: scenario.group,
      conversation_id: connection.conversationId,
      origin_header: PUBLIC_TEST_ORIGIN,
      api_key_used: false,
      generated_at: new Date().toISOString(),
      input_format: connection.inputFormat,
      output_format: connection.outputFormat,
      opening: {
        text: compact(opening.text),
        event_id: opening.event_id,
        audio_milliseconds: opening.playback_milliseconds,
      },
      expected: scenario.expected,
      forbidden: scenario.forbidden,
      ...execution,
      validation,
      voice_quality: agentAudio.map(({ event_id: eventId, response_ordinal: ordinal, voice_quality: quality }) => ({
        event_id: eventId,
        response_ordinal: ordinal,
        ...quality,
      })),
      agent_audio: agentAudio,
      disconnect: collector.disconnected,
      sanitized_events: collector.events,
    };
    await writeFile(resolve(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } catch (error) {
    const result = {
      scenario_id: scenario.id,
      group: scenario.group,
      conversation_id: connection?.conversationId ?? null,
      generated_at: new Date().toISOString(),
      api_key_used: false,
      error: error instanceof Error ? error.message : String(error),
      validation: { status: "error" },
    };
    await writeFile(resolve(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } finally {
    await closePublicConnection(connection);
  }
}

async function runScenarioOnce(scenario) {
  return CONTENT_GROUPS.includes(scenario.group)
    ? runContentScenario(scenario)
    : runResilienceScenario(scenario);
}

async function runScenario(scenario) {
  const result = await runWithTransientOpeningRetries(
    () => runScenarioOnce(scenario),
    {
      maximumAttempts: maximumScenarioAttempts,
      retryDelayMilliseconds: 1_500,
      onRetry: ({ attempt, next_attempt: nextAttempt, error }) => {
        process.stderr.write(
          `[${scenario.id}] ouverture transitoire en échec à la tentative ${attempt}; ` +
          `nouvelle tentative ${nextAttempt}: ${error}\n`,
        );
      },
    },
  );
  const directory = resolve(outputDirectory, scenario.id);
  await writeFile(resolve(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

async function verifyLocalAudioTools() {
  await execFileAsync("/usr/bin/say", ["-v", "?"], { maxBuffer: 4_194_304 });
  await execFileAsync(process.env.FFMPEG_PATH?.trim() || "ffmpeg", ["-version"], {
    maxBuffer: 4_194_304,
  });
}

const previousWebSocket = globalThis.WebSocket;
class OriginAllowlistedWebSocket extends WsWebSocket {
  constructor(address, protocols) {
    const url = new URL(String(address));
    if (url.protocol !== "wss:" || url.hostname !== "api.elevenlabs.io") {
      throw new Error(`Hôte WebSocket non autorisé: ${url.origin}.`);
    }
    super(address, protocols, {
      origin: PUBLIC_TEST_ORIGIN,
      handshakeTimeout: connectionHandshakeTimeoutMilliseconds,
    });
    registerSocketAwaitingMetadata(this);
  }
}

try {
  await verifyLocalAudioTools();
  globalThis.WebSocket = OriginAllowlistedWebSocket;
  const results = [];
  for (const scenario of selectedScenarios) {
    const result = await runScenario(scenario);
    results.push(result);
    await writeFile(
      resolve(outputDirectory, "progress.json"),
      `${JSON.stringify({
        generated_at: new Date().toISOString(),
        completed: results.length,
        total: selectedScenarios.length,
        scenario_ids: results.map(({ scenario_id: id }) => id),
      }, null, 2)}\n`,
    );
  }
  const report = {
    generated_at: new Date().toISOString(),
    agent_id: agentId,
    origin_header: PUBLIC_TEST_ORIGIN,
    api_key_used: false,
    output_directory: outputDirectory,
    scenario_ids: selectedScenarios.map(({ id }) => id),
    results,
    summary: summarizeLiveResults(results, options.maxLatencyMs),
  };
  const reportJsonPath = resolve(outputDirectory, "report.json");
  const reportMarkdownPath = resolve(outputDirectory, "report.md");
  await writeFile(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeLiveAudioMarkdownReportFromJson(
    reportJsonPath,
    voicebotScenarioMatrix,
    reportMarkdownPath,
  );
  process.stdout.write(`${JSON.stringify({
    output_directory: outputDirectory,
    report_json: reportJsonPath,
    report_markdown: reportMarkdownPath,
    ...report.summary,
  }, null, 2)}\n`);
  if (report.summary.statuses.failed > 0 || report.summary.statuses.error > 0) {
    process.exitCode = 2;
  }
} finally {
  if (previousWebSocket === undefined) delete globalThis.WebSocket;
  else globalThis.WebSocket = previousWebSocket;
}
