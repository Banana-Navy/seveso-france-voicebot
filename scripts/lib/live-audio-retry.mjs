const TRANSIENT_OPENING_PATTERNS = Object.freeze([
  /before session could be established/iu,
  /connection was closed due to a socket error/iu,
  /(?:aucune réponse audio complète reçue|aucun début de réponse audio reçu) pour [a-z]\d{2}-opening/iu,
  /déconnexion pendant [a-z]\d{2}-opening/iu,
  /(?:connection|connexion|metadata|métadonnées).{0,80}(?:timeout|délai dépassé)/iu,
  /(?:timeout|délai dépassé).{0,80}(?:connection|connexion|metadata|métadonnées)/iu,
]);

export function isTransientOpeningError(value) {
  const message = value instanceof Error ? value.message : String(value ?? "");
  return TRANSIENT_OPENING_PATTERNS.some((pattern) => pattern.test(message));
}

function attemptEvidence(result, attempt) {
  return {
    attempt,
    generated_at: result?.generated_at ?? new Date().toISOString(),
    status: result?.validation?.status ?? (result?.error ? "error" : "unknown"),
    error: result?.error ?? null,
    conversation_id: result?.conversation_id ?? null,
  };
}

export async function runWithTransientOpeningRetries(
  operation,
  {
    maximumAttempts = 3,
    retryDelayMilliseconds = 1_000,
    wait = (milliseconds) =>
      new Promise((resolveWait) => setTimeout(resolveWait, milliseconds)),
    onRetry = () => {},
  } = {},
) {
  if (typeof operation !== "function") {
    throw new TypeError("operation doit être une fonction.");
  }
  if (!Number.isInteger(maximumAttempts) || maximumAttempts < 1 || maximumAttempts > 10) {
    throw new RangeError("maximumAttempts doit être un entier entre 1 et 10.");
  }
  if (!Number.isFinite(retryDelayMilliseconds) || retryDelayMilliseconds < 0) {
    throw new RangeError("retryDelayMilliseconds doit être positif ou nul.");
  }

  const attempts = [];
  let result = null;
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    result = await operation(attempt);
    attempts.push(attemptEvidence(result, attempt));
    const shouldRetry =
      attempt < maximumAttempts &&
      Boolean(result?.error) &&
      isTransientOpeningError(result.error);
    if (!shouldRetry) break;

    const delayMilliseconds = retryDelayMilliseconds * attempt;
    await onRetry({
      attempt,
      next_attempt: attempt + 1,
      delay_ms: delayMilliseconds,
      error: result.error,
    });
    if (delayMilliseconds > 0) await wait(delayMilliseconds);
  }

  return {
    ...result,
    execution_attempts: attempts,
    execution_attempt_count: attempts.length,
    established_conversation_count: attempts.filter(
      ({ conversation_id: conversationId }) => Boolean(conversationId),
    ).length,
  };
}

export { TRANSIENT_OPENING_PATTERNS };
