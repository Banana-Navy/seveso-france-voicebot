#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { renderVoicebotScenarioInventory } from "./lib/voicebot-scenario-inventory.mjs";
import {
  VOICEBOT_SCENARIO_GROUPS,
  voicebotScenarioMatrix,
} from "../tests/voicebot-scenario-matrix.mjs";

const root = resolve(import.meta.dirname, "..");
const outputPath = resolve(root, "docs/scenario-inventory.md");
const rendered = renderVoicebotScenarioInventory(
  voicebotScenarioMatrix,
  VOICEBOT_SCENARIO_GROUPS,
);
const scenarioCount = voicebotScenarioMatrix.length;
const argument = process.argv[2] ?? "--stdout";

if (argument === "--write") {
  await writeFile(outputPath, rendered);
  process.stdout.write(`${outputPath}\n`);
} else if (argument === "--check") {
  const current = await readFile(outputPath, "utf8");
  if (current !== rendered) {
    throw new Error("docs/scenario-inventory.md est désynchronisé de la matrice.");
  }
  process.stdout.write(`Inventaire synchronisé : ${scenarioCount} scénarios.\n`);
} else if (argument === "--stdout") {
  process.stdout.write(rendered);
} else {
  throw new Error("Usage: node scripts/generate-scenario-inventory.mjs [--write|--check|--stdout]");
}
