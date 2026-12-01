#!/usr/bin/env node
import {
  redactSyncError,
  runOAuthSync,
} from "./lib/elevenlabs-oauth-sync.mjs";

runOAuthSync({ argv: process.argv.slice(2) })
  .then((result) => {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  })
  .catch((error) => {
    process.stderr.write(`Synchronisation OAuth ElevenLabs interrompue: ${redactSyncError(error.message)}\n`);
    process.exitCode = 1;
  });
