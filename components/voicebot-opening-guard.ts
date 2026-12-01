export type VoicebotOpeningPhase = "waiting" | "playing" | "complete" | "failed";
export type VoicebotConversationMode = "speaking" | "listening";

export const VOICEBOT_OPENING_TIMEOUT_MS = 20_000;

export function createVoicebotOpeningGuard() {
  let phase: VoicebotOpeningPhase = "waiting";

  return {
    get phase() {
      return phase;
    },
    onMode(mode: VoicebotConversationMode) {
      if (phase === "complete" || phase === "failed") {
        return { phase, completedNow: false } as const;
      }

      if (mode === "speaking") {
        phase = "playing";
        return { phase, completedNow: false } as const;
      }

      if (phase === "playing") {
        phase = "complete";
        return { phase, completedNow: true } as const;
      }

      return { phase, completedNow: false } as const;
    },
    fail() {
      if (phase === "complete" || phase === "failed") return false;
      phase = "failed";
      return true;
    },
  };
}
