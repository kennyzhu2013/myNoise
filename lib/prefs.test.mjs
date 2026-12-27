import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PREFS, PREFS_KEY, parsePrefs } from "./prefs.ts";

test("the storage key and defaults stay on shengjing.v1", () => {
  assert.equal(PREFS_KEY, "shengjing.v1");
  assert.deepEqual(DEFAULT_PREFS, { master: 68, muted: false, mixes: {} });
});

test("empty or unreadable shengjing.v1 falls back to defaults", () => {
  assert.deepEqual(parsePrefs(""), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs("{"), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs("null"), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs("[]"), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs("not-json"), DEFAULT_PREFS);
});

test("master and muted fall back when the stored types or ranges are wrong", () => {
  assert.equal(parsePrefs(JSON.stringify({ master: 101 })).master, 68);
  assert.equal(parsePrefs(JSON.stringify({ master: -1 })).master, 68);
  assert.equal(parsePrefs(JSON.stringify({ master: "68" })).master, 68);
  assert.equal(parsePrefs(JSON.stringify({ muted: 1 })).muted, false);
  assert.equal(parsePrefs(JSON.stringify({ muted: "true" })).muted, false);
  assert.deepEqual(parsePrefs(JSON.stringify({ master: 0, muted: true })), {
    master: 0,
    muted: true,
    mixes: {},
  });
  assert.equal(parsePrefs(JSON.stringify({ master: 68.5 })).master, 68.5);
});

test("saved mixes keep in-range gains and true mutes, and drop the rest", () => {
  const parsed = parsePrefs(
    JSON.stringify({
      master: 40,
      muted: false,
      mixes: {
        "thunder-night": {
          gains: { rain: 10, threads: 101, indoor: -1, drips: 20.5, far: "3", near: 0, pressure: 100 },
          mutes: { rain: true, threads: false, indoor: 1, drips: true },
        },
        broken: null,
        alsoBroken: "nope",
      },
    }),
  );
  assert.equal(parsed.master, 40);
  assert.deepEqual(parsed.mixes["thunder-night"], {
    gains: { rain: 10, drips: 20.5, near: 0, pressure: 100 },
    mutes: { rain: true, drips: true },
  });
  assert.equal(parsed.mixes.broken, undefined);
  assert.equal(parsed.mixes.alsoBroken, undefined);
});

test("a non-object mixes field is ignored", () => {
  assert.deepEqual(parsePrefs(JSON.stringify({ mixes: [] })).mixes, {});
  assert.deepEqual(parsePrefs(JSON.stringify({ mixes: "nope" })).mixes, {});
  assert.deepEqual(parsePrefs(JSON.stringify({ mixes: { "thunder-night": { gains: { rain: null } } } })).mixes, {
    "thunder-night": { gains: {}, mutes: {} },
  });
});
