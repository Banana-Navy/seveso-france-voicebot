import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { renderVoicebotScenarioInventory } from "../scripts/lib/voicebot-scenario-inventory.mjs";
import {
  VOICEBOT_SCENARIO_GROUPS,
  voicebotScenarioMatrix,
} from "./voicebot-scenario-matrix.mjs";

test("static scenario inventory is generated from all 80 authoritative scenarios", async () => {
  const rendered = renderVoicebotScenarioInventory(
    voicebotScenarioMatrix,
    VOICEBOT_SCENARIO_GROUPS,
  );
  const committed = await readFile(
    new URL("../docs/scenario-inventory.md", import.meta.url),
    "utf8",
  );
  assert.equal(committed, rendered);
  assert.equal((rendered.match(/^\| [A-I][0-9]{2} \|/gmu) ?? []).length, 80);
  for (const [group, { label }] of Object.entries(VOICEBOT_SCENARIO_GROUPS)) {
    assert.match(rendered, new RegExp(`\\| ${group} \\| ${label} \\|`, "u"));
  }
});
