import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  createVoicebotOpeningGuard,
  VOICEBOT_OPENING_TIMEOUT_MS,
} from "../components/voicebot-opening-guard.ts";

test("opening guard unlocks only after the protected greeting finishes", () => {
  const guard = createVoicebotOpeningGuard();

  assert.deepEqual(guard.onMode("listening"), { phase: "waiting", completedNow: false });
  assert.deepEqual(guard.onMode("speaking"), { phase: "playing", completedNow: false });
  assert.deepEqual(guard.onMode("speaking"), { phase: "playing", completedNow: false });
  assert.deepEqual(guard.onMode("listening"), { phase: "complete", completedNow: true });
});

test("later replies never reactivate the opening guard", () => {
  const guard = createVoicebotOpeningGuard();
  guard.onMode("speaking");
  guard.onMode("listening");

  assert.deepEqual(guard.onMode("speaking"), { phase: "complete", completedNow: false });
  assert.deepEqual(guard.onMode("listening"), { phase: "complete", completedNow: false });
  assert.equal(guard.phase, "complete");
});

test("a failed opening stays locked and a new session starts with a fresh guard", () => {
  const failedGuard = createVoicebotOpeningGuard();
  assert.equal(failedGuard.fail(), true);
  assert.equal(failedGuard.fail(), false);
  assert.deepEqual(failedGuard.onMode("speaking"), { phase: "failed", completedNow: false });
  assert.deepEqual(failedGuard.onMode("listening"), { phase: "failed", completedNow: false });

  const retryGuard = createVoicebotOpeningGuard();
  assert.equal(retryGuard.phase, "waiting");
  assert.ok(VOICEBOT_OPENING_TIMEOUT_MS >= 15_000 && VOICEBOT_OPENING_TIMEOUT_MS <= 30_000);
});

test("the displayed welcome exactly matches the authoritative protected opening", async () => {
  const [component, agentConfig] = await Promise.all([
    readFile(new URL("../components/voicebot-modal.tsx", import.meta.url), "utf8"),
    readFile(new URL("../scripts/lib/elevenlabs-agent.mjs", import.meta.url), "utf8"),
  ]);
  const displayed = component.match(/voice-session-greeting">« ([^»]+) »<\/p>/u)?.[1];
  const configured = agentConfig.match(/const REQUIRED_OPENING = "([^"]+)";/u)?.[1];

  assert.ok(displayed);
  assert.equal(displayed, configured);
});
