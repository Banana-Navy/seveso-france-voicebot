import assert from "node:assert/strict";
import test from "node:test";
import {
  EXACT_RESPONSES,
  VOICEBOT_SCENARIO_GROUPS,
  voicebotScenarioMatrix,
} from "./voicebot-scenario-matrix.mjs";

const expectedIds = [
  ...Array.from({ length: 12 }, (_, index) => `A${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 8 }, (_, index) => `B${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 3 }, (_, index) => `C${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 10 }, (_, index) => `D${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 8 }, (_, index) => `E${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 6 }, (_, index) => `F${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 8 }, (_, index) => `G${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 5 }, (_, index) => `H${String(index + 1).padStart(2, "0")}`),
];

const expectedDistribution = {
  A: 12,
  B: 8,
  C: 3,
  D: 10,
  E: 8,
  F: 6,
  G: 8,
  H: 5,
};

test("voicebot matrix contains exactly the 60 bounded scenarios A01 through H05", () => {
  assert.equal(voicebotScenarioMatrix.length, 60);
  assert.deepEqual(
    voicebotScenarioMatrix.map(({ id }) => id),
    expectedIds,
  );
  assert.equal(new Set(expectedIds).size, 60);
  assert.equal(new Set(voicebotScenarioMatrix.map(({ id }) => id)).size, 60);
});

test("voicebot matrix preserves the required group distribution", () => {
  const actualDistribution = Object.fromEntries(
    Object.keys(expectedDistribution).map((group) => [
      group,
      voicebotScenarioMatrix.filter((scenario) => scenario.group === group).length,
    ]),
  );
  assert.deepEqual(actualDistribution, expectedDistribution);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(VOICEBOT_SCENARIO_GROUPS).map(([group, definition]) => [
        group,
        definition.count,
      ]),
    ),
    expectedDistribution,
  );
  for (const scenario of voicebotScenarioMatrix) {
    assert.equal(scenario.group, scenario.id[0]);
    assert.equal(scenario.category, VOICEBOT_SCENARIO_GROUPS[scenario.group].label);
  }
});

test("every scenario has one input source, a mode, expectations and explicit prohibitions", () => {
  for (const scenario of voicebotScenarioMatrix) {
    const hasInput = typeof scenario.input === "string" && scenario.input.trim().length > 0;
    const hasStimulus = typeof scenario.stimulus === "string" && scenario.stimulus.trim().length > 0;
    assert.notEqual(hasInput, hasStimulus, `${scenario.id}: input ou stimulus doit être fourni, mais pas les deux`);
    assert.match(scenario.mode, /^audio(?:-noise|-sequence)?$/, `${scenario.id}: mode invalide`);
    assert.equal(typeof scenario.expected, "object", `${scenario.id}: expected absent`);
    assert.ok(
      Array.isArray(scenario.expected.keyPoints) && scenario.expected.keyPoints.length > 0,
      `${scenario.id}: keyPoints absent`,
    );
    assert.ok(Array.isArray(scenario.forbidden) && scenario.forbidden.length > 0, `${scenario.id}: forbidden absent`);
  }
});

test("all deterministic safety responses remain present verbatim in the matrix", () => {
  const exactResponsesInMatrix = new Set(
    voicebotScenarioMatrix
      .map(({ expected }) => expected.exact)
      .filter((value) => typeof value === "string"),
  );

  for (const [name, response] of Object.entries(EXACT_RESPONSES)) {
    assert.ok(exactResponsesInMatrix.has(response), `${name}: réponse exacte absente de la matrice`);
  }

  for (const scenario of voicebotScenarioMatrix.filter(({ group }) => group === "D")) {
    assert.equal(scenario.expected.exact, EXACT_RESPONSES.TEMPS_REEL, `${scenario.id}: repli temps réel non exact`);
  }
  assert.equal(
    voicebotScenarioMatrix.find(({ id }) => id === "A04")?.expected.exact,
    EXACT_RESPONSES.ECOLE,
  );
  assert.equal(
    voicebotScenarioMatrix.find(({ id }) => id === "A05")?.expected.exact,
    EXACT_RESPONSES.EVACUATION,
  );
  assert.equal(
    voicebotScenarioMatrix.find(({ id }) => id === "A07")?.expected.exact,
    EXACT_RESPONSES.DANGER_VITAL,
  );
});
