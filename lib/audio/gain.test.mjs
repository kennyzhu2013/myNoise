import assert from "node:assert/strict";
import test from "node:test";
import { sliderToGain } from "./gain.ts";

test("the fader curve is silent at the bottom and unity at 100", () => {
  assert.equal(sliderToGain(0), 0);
  assert.equal(sliderToGain(-10), 0);
  assert.equal(sliderToGain(100), 1);
  assert.equal(sliderToGain(150), 1);
});

test("the fader curve keeps the quiet half below a linear map", () => {
  const half = sliderToGain(50);
  assert.equal(half, 0.5 ** 1.65);
  assert.ok(half < 0.5, `half ${half}`);
  assert.ok(sliderToGain(25) < 0.25);
  assert.ok(sliderToGain(75) < 0.75);
});

test("the fader curve stays silent through slider 0.1 and then rises", () => {
  assert.equal(sliderToGain(0.1), 0);
  assert.ok(sliderToGain(0.11) > 0);
  let previous = 0;
  for (let slider = 1; slider <= 100; slider++) {
    const gain = sliderToGain(slider);
    assert.ok(gain > previous, `slider ${slider} gain ${gain} previous ${previous}`);
    previous = gain;
  }
});
