"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  type DisconnectionDetails,
  useConversationControls,
  useConversationInput,
  useConversationStatus,
} from "@elevenlabs/react";
import { PUBLIC_AGENT_ID } from "@/config/public-agent";
import {
  createVoicebotOpeningGuard,
  VOICEBOT_OPENING_TIMEOUT_MS,
} from "@/components/voicebot-opening-guard";
import { isTerminalVoicebotResponse } from "@/components/voicebot-terminal-guard";

type VoicebotModalContextValue = { openVoicebot: () => void };

const VoicebotModalContext = createContext<VoicebotModalContextValue | null>(null);

function sessionErrorMessage(message: string) {
  const permissionFailure = /microphone|permission|notallowed/i.test(message);
  const originFailure = /origin|domain.*not authorized|access denied|allowlist|403|unauthor/i.test(message);
  const capacityFailure = /429|limit|concurr|quota/i.test(message);
  const friendly = permissionFailure
    ? "Autorisez le microphone pour démarrer la conversation."
    : originFailure
      ? "Ce site n’est pas encore autorisé à se connecter au voicebot."
      : capacityFailure
        ? "Le voicebot est momentanément occupé. Réessayez dans un instant."
        : "La connexion vocale a été interrompue. Réessayez dans un instant.";
  return process.env.NODE_ENV === "development" ? `${friendly} (${message})` : friendly;
}

function describeDisconnect(details: DisconnectionDetails) {
  return details.reason === "error" ? details.message : `Session terminée par ${details.reason}`;
}

function VoicebotDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const endedRef = useRef(false);
  const startingRef = useRef(false);
  const receivedReplyRef = useRef(false);
  const openingGuardRef = useRef(createVoicebotOpeningGuard());
  const openingTimeoutRef = useRef<number | null>(null);
  const terminalCloseTimeoutRef = useRef<number | null>(null);
  const terminalClosePendingRef = useRef(false);
  const openingCompleteRef = useRef(false);
  const sessionSequenceRef = useRef(0);
  const { startSession, endSession, sendUserMessage } = useConversationControls();
  const { setMuted } = useConversationInput();
  const { status, message: remoteError } = useConversationStatus();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [hadConnected, setHadConnected] = useState(false);
  const [startPending, setStartPending] = useState(false);
  const [openingComplete, setOpeningComplete] = useState(false);

  const connected = status === "connected";
  const connecting = status === "connecting" || startPending;
  const configured = Boolean(PUBLIC_AGENT_ID);
  const displayedError = error || (remoteError ? sessionErrorMessage(remoteError) : "");

  useEffect(() => {
    dialogRef.current?.showModal();
    window.requestAnimationFrame(() => closeRef.current?.focus());
  }, []);

  const clearOpeningTimeout = useCallback(() => {
    if (openingTimeoutRef.current === null) return;
    window.clearTimeout(openingTimeoutRef.current);
    openingTimeoutRef.current = null;
  }, []);

  const clearTerminalCloseTimeout = useCallback(() => {
    if (terminalCloseTimeoutRef.current === null) return;
    window.clearTimeout(terminalCloseTimeoutRef.current);
    terminalCloseTimeoutRef.current = null;
  }, []);

  const closeAfterTerminalResponse = useCallback(() => {
    clearTerminalCloseTimeout();
    terminalClosePendingRef.current = false;
    if (endedRef.current) return;
    endedRef.current = true;
    endSession();
  }, [clearTerminalCloseTimeout, endSession]);

  useEffect(() => () => {
    clearOpeningTimeout();
    clearTerminalCloseTimeout();
    if (endedRef.current) return;
    endedRef.current = true;
    endSession();
  }, [clearOpeningTimeout, clearTerminalCloseTimeout, endSession]);

  const finish = useCallback(() => {
    clearOpeningTimeout();
    clearTerminalCloseTimeout();
    terminalClosePendingRef.current = false;
    if (!endedRef.current) {
      endedRef.current = true;
      endSession();
    }
    onClose();
  }, [clearOpeningTimeout, clearTerminalCloseTimeout, endSession, onClose]);

  function start() {
    if (!configured || !consent || connecting || connected || startingRef.current) return;
    startingRef.current = true;
    setStartPending(true);
    setError("");
    setHadConnected(false);
    endedRef.current = false;
    receivedReplyRef.current = false;
    terminalClosePendingRef.current = false;
    openingCompleteRef.current = false;
    openingGuardRef.current = createVoicebotOpeningGuard();
    clearOpeningTimeout();
    clearTerminalCloseTimeout();
    const sessionSequence = ++sessionSequenceRef.current;
    setOpeningComplete(false);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      startingRef.current = false;
      setStartPending(false);
      setError("Le microphone nécessite un navigateur compatible et une connexion sécurisée.");
      return;
    }

    try {
      startSession({
        agentId: PUBLIC_AGENT_ID,
        connectionType: "websocket",
        overrides: { agent: { language: "fr" } },
        onConnect: () => {
          try {
            setMuted(true);
          } catch (cause) {
            startingRef.current = false;
            setStartPending(false);
            endedRef.current = true;
            endSession();
            const message = cause instanceof Error ? cause.message : "Protection du message d’accueil impossible";
            setError(sessionErrorMessage(message));
            return;
          }
          startingRef.current = false;
          setStartPending(false);
          setError("");
          setHadConnected(true);
          openingTimeoutRef.current = window.setTimeout(() => {
            if (sessionSequence !== sessionSequenceRef.current || endedRef.current) return;
            if (!openingGuardRef.current.fail()) return;
            openingTimeoutRef.current = null;
            endedRef.current = true;
            endSession();
            setOpeningComplete(false);
            setError("Le message d’accueil n’a pas pu être lu. Relancez la conversation.");
          }, VOICEBOT_OPENING_TIMEOUT_MS);
        },
        onModeChange: ({ mode }) => {
          if (sessionSequence !== sessionSequenceRef.current || endedRef.current) return;
          if (mode === "listening" && terminalClosePendingRef.current && openingCompleteRef.current) {
            closeAfterTerminalResponse();
            return;
          }
          const transition = openingGuardRef.current.onMode(mode);
          if (!transition.completedNow) return;
          clearOpeningTimeout();
          try {
            setMuted(false);
            openingCompleteRef.current = true;
            setOpeningComplete(true);
          } catch (cause) {
            endedRef.current = true;
            endSession();
            const message = cause instanceof Error ? cause.message : "Activation du microphone impossible";
            setError(sessionErrorMessage(message));
          }
        },
        onMessage: ({ role, message }) => {
          if (role === "agent") receivedReplyRef.current = true;
          if (role !== "agent" || !openingCompleteRef.current || !isTerminalVoicebotResponse(message)) return;
          terminalClosePendingRef.current = true;
          clearTerminalCloseTimeout();
          terminalCloseTimeoutRef.current = window.setTimeout(() => {
            if (sessionSequence !== sessionSequenceRef.current || endedRef.current) return;
            closeAfterTerminalResponse();
          }, 12_000);
        },
        onDisconnect: (details) => {
          clearOpeningTimeout();
          clearTerminalCloseTimeout();
          terminalClosePendingRef.current = false;
          startingRef.current = false;
          setStartPending(false);
          if (endedRef.current) return;
          if (details.reason === "error" || !receivedReplyRef.current) {
            setError(sessionErrorMessage(describeDisconnect(details)));
          }
        },
        onError: (message) => {
          clearOpeningTimeout();
          clearTerminalCloseTimeout();
          terminalClosePendingRef.current = false;
          startingRef.current = false;
          setStartPending(false);
          if (!endedRef.current) {
            openingGuardRef.current.fail();
            endedRef.current = true;
            endSession();
          }
          setError(sessionErrorMessage(message));
        },
      });
    } catch (cause) {
      startingRef.current = false;
      setStartPending(false);
      const message = cause instanceof Error ? cause.message : "Connexion impossible";
      setError(sessionErrorMessage(message));
    }
  }

  function stop() {
    clearOpeningTimeout();
    clearTerminalCloseTimeout();
    terminalClosePendingRef.current = false;
    startingRef.current = false;
    setStartPending(false);
    if (!endedRef.current) {
      endedRef.current = true;
      endSession();
    }
  }

  function sendText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = question.trim();
    if (!connected || !openingComplete || !value) return;
    sendUserMessage(value);
    setQuestion("");
  }

  return (
    <dialog
      id="voicebot-dialog"
      ref={dialogRef}
      className="voice-modal"
      aria-labelledby="voice-modal-title"
      aria-describedby="voice-modal-description"
      onCancel={(event) => {
        event.preventDefault();
        finish();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) finish();
      }}
    >
      <div className="voice-modal-panel">
        <div className="voice-modal-topbar">
          <div className="voice-modal-brand" aria-label="SEVESO France, voicebot de démonstration">
            <strong>SEVESO</strong>
            <span>FRANCE / VOICEBOT DÉMO</span>
          </div>
          <span className="voice-modal-language">FR</span>
          <button ref={closeRef} className="voice-modal-close" type="button" aria-label="Fermer" onClick={finish}>
            <span /><span />
          </button>
        </div>

        <div className={`voice-modal-orb ${connected ? "is-live" : ""} ${connecting ? "is-connecting" : ""}`} aria-hidden="true">
          <i />
        </div>

        <div className="voice-modal-heading">
          <p className="eyebrow">Démonstration en français</p>
          <h2 id="voice-modal-title">Une voix claire,<br />même dans l’urgence.</h2>
          <p id="voice-modal-description">Décrivez une situation fictive ou posez une question sur les bons réflexes en cas d’accident industriel.</p>
        </div>

        <div className="voice-session-card">
          <p className="voice-session-greeting">« Bonjour. Vous êtes avec le voicebot Seveso France. Cette démonstration ne remplace pas les secours et ne dispose pas de données en temps réel. Décrivez-moi brièvement la situation. »</p>
          <p className="voice-session-status" aria-live="polite">
            {connected
              ? openingComplete
                ? "Micro actif — le voicebot vous écoute"
                : "Accueil en cours — le micro s’active juste après"
              : connecting
                ? "Connexion en cours…"
                : hadConnected
                  ? "Conversation terminée"
                  : "Prêt à démarrer"}
          </p>

          {!connected && !connecting ? (
            <label className="voice-consent-row">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>J’accepte l’usage du microphone et la conservation de cet essai jusqu’à trente jours.</span>
            </label>
          ) : null}

          {!connected ? (
            <button className="voice-session-button" type="button" disabled={!configured || !consent || connecting} onClick={start}>
              <span className="modal-mic" aria-hidden="true" />
              {connecting ? "Connexion en cours…" : configured ? "Démarrer la conversation" : "Agent en cours de configuration"}
            </button>
          ) : (
            <button className="voice-session-button is-stop" type="button" onClick={stop}>Terminer la conversation</button>
          )}
        </div>

        <form className="voice-text-form" onSubmit={sendText}>
          <label className="sr-only" htmlFor="voice-text-question">Question écrite</label>
          <input
            id="voice-text-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={openingComplete ? "Ou écrivez votre question…" : "Disponible après le message d’accueil…"}
            disabled={!connected || !openingComplete}
            autoComplete="off"
          />
          <button type="submit" aria-label="Envoyer la question" disabled={!connected || !openingComplete || !question.trim()}>→</button>
        </form>

        {displayedError ? <p className="voice-modal-error" role="alert">{displayedError}</p> : null}
        <p className="voice-modal-disclaimer">Prototype d’information uniquement. Ne communiquez aucune donnée sensible. Danger immédiat : appelez le cent douze.</p>
      </div>
    </dialog>
  );
}

export function VoicebotModalProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openVoicebot = useCallback(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  }, []);

  const closeVoicebot = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => returnFocusRef.current?.focus());
  }, []);

  const value = useMemo(() => ({ openVoicebot }), [openVoicebot]);

  return (
    <VoicebotModalContext.Provider value={value}>
      {children}
      {open ? <VoicebotDialog onClose={closeVoicebot} /> : null}
    </VoicebotModalContext.Provider>
  );
}

type VoicebotTriggerProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">;

export function VoicebotTrigger({ onClick, children, ...props }: VoicebotTriggerProps) {
  const context = useContext(VoicebotModalContext);
  if (!context) throw new Error("VoicebotTrigger must be rendered inside VoicebotModalProvider");

  return (
    <button
      {...props}
      type="button"
      aria-haspopup="dialog"
      aria-controls="voicebot-dialog"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) context.openVoicebot();
      }}
    >
      {children}
    </button>
  );
}
