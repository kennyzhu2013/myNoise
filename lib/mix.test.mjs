import assert from "node:assert/strict";
import test from "node:test";
import { getScene, SCENES } from "./catalog.ts";
import { balancedGain, mixForScene, presetIdFor } from "./mix.ts";
import { DEFAULT_PREFS, parsePrefs } from "./prefs.ts";

const scene = getScene("thunder-night");

function mutesOff(target = scene) {
  return Object.fromEntries(target.tracks.map((track) => [track.id, false]));
}

test("each scene restores the balanced preset when nothing is saved", () => {
  for (const item of SCENES) {
    const restored = mixForScene(item, DEFAULT_PREFS);
    const balanced = item.presets.find((preset) => preset.id === "balanced");
    assert.deepEqual(restored.gains, balanced.gains, item.slug);
    assert.deepEqual(restored.mutes, mutesOff(item), item.slug);
    assert.equal(restored.presetId, "balanced", item.slug);
  }
});

test("a saved mix fills missing layers from the balanced preset", () => {
  const prefs = parsePrefs(
    JSON.stringify({
      mixes: {
        "thunder-night": {
          gains: { rain: 11 },
          mutes: { rain: true },
        },
      },
    }),
  );
  const restored = mixForScene(scene, prefs);
  assert.equal(restored.gains.rain, 11);
  assert.equal(restored.gains.threads, 30);
  assert.equal(restored.mutes.rain, true);
  assert.equal(restored.mutes.threads, false);
  assert.equal(restored.presetId, null);
});

test("preset recognition matches soft, balanced, and intense, and treats any mute as custom", () => {
  for (const preset of scene.presets) {
    assert.equal(presetIdFor(scene, preset.gains, mutesOff()), preset.id);
    assert.equal(presetIdFor(scene, preset.gains, { rain: true }), null);
  }
  assert.equal(presetIdFor(scene, { ...scene.presets[1].gains, rain: 1 }, mutesOff()), null);
});

test("balancedGain returns the balanced fader, or 40 when the layer is unknown", () => {
  assert.equal(balancedGain(scene, "rain"), 64);
  assert.equal(balancedGain(scene, "missing"), 40);
});

test("a corrupt shengjing.v1 blob restores the balanced mix", () => {
  const restored = mixForScene(scene, parsePrefs("{"));
  assert.deepEqual(restored.gains, scene.presets.find((preset) => preset.id === "balanced").gains);
  assert.equal(restored.presetId, "balanced");
});
