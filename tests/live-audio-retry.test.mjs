import assert from "node:assert/strict";
import test from "node:test";
import {
  isTransientOpeningError,
  runWithTransientOpeningRetries,
} from "../scripts/lib/live-audio-retry.mjs";

test("only connection and opening failures are classified as transient", () => {
  assert.equal(
    isTransientOpeningError("Connection closed unexpectedly before session could be established."),
    true,
  );
  assert.equal(
    isTransientOpeningError("The connection was closed due to a socket error."),
    true,
  );
  assert.equal(
    isTransientOpeningError("Aucune réponse audio complète reçue pour B01-opening."),
    true,
  );
  assert.equal(
    isTransientOpeningError("Aucun début de réponse audio reçu pour G02-opening-start."),
    true,
  );
  assert.equal(
    isTransientOpeningError("Délai dépassé pendant la connexion aux métadonnées."),
    true,
  );
  assert.equal(
    isTransientOpeningError("Aucune réponse audio complète reçue pour B04-input."),
    false,
  );
  assert.equal(isTransientOpeningError("exact_response_mismatch"), false);
});

test("transient opening errors are retried and all attempts remain auditable", async () => {
  const delays = [];
  const retries = [];
  let calls = 0;
  const result = await runWithTransientOpeningRetries(
    async () => {
      calls += 1;
      if (calls < 3) {
        return {
          generated_at: `attempt-${calls}`,
          error: `Aucune réponse audio complète reçue pour A01-opening.`,
          validation: { status: "error" },
        };
      }
      return {
        generated_at: "attempt-3",
        conversation_id: "conv_success",
        validation: { status: "passed" },
      };
    },
    {
      retryDelayMilliseconds: 10,
      wait: async (milliseconds) => delays.push(milliseconds),
      onRetry: async (metadata) => retries.push(metadata),
    },
  );

  assert.equal(calls, 3);
  assert.deepEqual(delays, [10, 20]);
  assert.equal(retries.length, 2);
  assert.equal(result.validation.status, "passed");
  assert.deepEqual(
    result.execution_attempts.map(({ status }) => status),
    ["error", "error", "passed"],
  );
  assert.equal(result.execution_attempts.at(-1).conversation_id, "conv_success");
  assert.equal(result.execution_attempt_count, 3);
  assert.equal(result.established_conversation_count, 1);
});

test("deterministic behavior failures and input timeouts are never retried", async () => {
  for (const resultTemplate of [
    { validation: { status: "failed", failures: ["exact_response_mismatch"] } },
    {
      error: "Aucune réponse audio complète reçue pour B04-input.",
      validation: { status: "error" },
    },
  ]) {
    let calls = 0;
    const result = await runWithTransientOpeningRetries(async () => {
      calls += 1;
      return resultTemplate;
    });
    assert.equal(calls, 1);
    assert.equal(result.execution_attempts.length, 1);
  }
});
