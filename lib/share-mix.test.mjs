import assert from "node:assert/strict";
import test from "node:test";
import { getScene, SCENES } from "./catalog.ts";
import { mixForScene } from "./mix.ts";
import { parsePrefs } from "./prefs.ts";
import { encodeShareParams, parseShareSearch, replaceShareUrl, shareUrl } from "./share-mix.ts";

const scene = getScene("thunder-night");
const balanced = scene.presets.find((preset) => preset.id === "balanced");
const BALANCED_M = "64,30,60,32,50,18,46,24,28";

function unmutedMix(gains = balanced.gains) {
  return {
    gains: { ...gains },
    mutes: Object.fromEntries(scene.tracks.map((track) => [track.id, false])),
  };
}

function restoreVisit(target, search, rawPrefs) {
  const prefs = parsePrefs(rawPrefs);
  const stored = mixForScene(target, prefs);
  const shared = parseShareSearch(target, search);
  return {
    gains: shared?.mix?.gains ?? stored.gains,
    mutes: shared?.mix?.mutes ?? stored.mutes,
    master: shared?.master ?? prefs.master,
    muted: shared?.masterMuted ?? prefs.muted,
  };
}

function withWindow(href, run) {
  const url = new URL(href);
  const location = {
    get href() {
      return url.href;
    },
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
    get hash() {
      return url.hash;
    },
  };
  const history = {
    state: { keep: true },
    replaceState(_state, _title, next) {
      const resolved = new URL(next, url.origin);
      url.pathname = resolved.pathname;
      url.search = resolved.search;
      url.hash = resolved.hash;
    },
  };
  const previous = globalThis.window;
  globalThis.window = { location, history };
  try {
    return run({ url, history });
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

test("the README thunder-night share query restores the balanced mix", () => {
  const parsed = parseShareSearch(scene, `?m=${BALANCED_M}&v=68`);
  assert.deepEqual(parsed, {
    mix: unmutedMix(),
    master: 68,
    masterMuted: false,
  });
});

test("encode then parse round-trips every scene, including mutes and master mute", () => {
  for (const item of SCENES) {
    const preset = item.presets.find((entry) => entry.id === "intense");
    const mix = {
      gains: { ...preset.gains },
      mutes: Object.fromEntries(item.tracks.map((track, index) => [track.id, index === 0 || index === 8])),
    };
    const encoded = encodeShareParams(item, mix, 41, true);
    assert.equal(encoded.get("m"), item.tracks.map((track) => String(preset.gains[track.id])).join(","));
    assert.equal(encoded.get("v"), "41");
    assert.equal(encoded.get("u"), String(1 | (1 << 8)));
    assert.equal(encoded.get("s"), "1");
    const parsed = parseShareSearch(item, encoded.toString());
    assert.deepEqual(parsed.mix.gains, preset.gains);
    assert.equal(parsed.mix.mutes[item.tracks[0].id], true);
    assert.equal(parsed.mix.mutes[item.tracks[8].id], true);
    assert.equal(parsed.mix.mutes[item.tracks[1].id], false);
    assert.equal(parsed.master, 41);
    assert.equal(parsed.masterMuted, true);
  }
});

test("encode clamps and rounds levels, and omits u and s when nothing is muted", () => {
  const mix = {
    gains: Object.fromEntries(scene.tracks.map((track, index) => [track.id, [0, 100, 50.4, 50.6, -3, 140, 1, 2, 3][index]])),
    mutes: {},
  };
  const encoded = encodeShareParams(scene, mix, 68.4, false);
  assert.equal(encoded.get("m"), "0,100,50,51,0,100,1,2,3");
  assert.equal(encoded.get("v"), "68");
  assert.equal(encoded.get("u"), null);
  assert.equal(encoded.get("s"), null);
});

test("percent-encoded commas in m still restore the mix", () => {
  const parsed = parseShareSearch(scene, `m=${BALANCED_M.replaceAll(",", "%2C")}&v=68`);
  assert.deepEqual(parsed.mix.gains, balanced.gains);
  assert.equal(parsed.master, 68);
});

test("a missing share query is ignored", () => {
  assert.equal(parseShareSearch(scene, ""), null);
  assert.equal(parseShareSearch(scene, "?"), null);
  assert.equal(parseShareSearch(scene, "foo=1"), null);
});

test("a malformed or out-of-range m drops the layer mix", () => {
  const bad = [
    `m=${BALANCED_M.split(",").slice(0, 8).join(",")}`,
    `m=${BALANCED_M},1`,
    "m=64,30,60,32,50,18,46,24,101",
    "m=64,30,60,32,50,18,46,24,-1",
    "m=64,30,60,32,50,18,46,24,01",
    "m=64,30,60,32,50,18,46,24,00",
    "m=64,30,60,32,50,18,46,24,50.5",
    "m=",
    "m=bad",
  ];
  for (const search of bad) {
    assert.equal(parseShareSearch(scene, search), null, search);
  }
});

test("a bad m still lets a valid v or s through", () => {
  assert.deepEqual(parseShareSearch(scene, "m=1,2,3&v=68"), {
    mix: null,
    master: 68,
    masterMuted: false,
  });
  assert.deepEqual(parseShareSearch(scene, "m=1,2,3&s=1"), {
    mix: null,
    master: null,
    masterMuted: true,
  });
});

test("a bad v or u is ignored on its own", () => {
  assert.equal(parseShareSearch(scene, "v=101"), null);
  assert.equal(parseShareSearch(scene, "v=068"), null);
  assert.equal(parseShareSearch(scene, "v=68.0"), null);
  assert.equal(parseShareSearch(scene, "v=bad"), null);

  const withBadMaster = parseShareSearch(scene, `m=${BALANCED_M}&v=bad`);
  assert.deepEqual(withBadMaster.mix.gains, balanced.gains);
  assert.equal(withBadMaster.master, null);

  for (const mask of ["512", "-1", "1.5", "abc"]) {
    const parsed = parseShareSearch(scene, `m=${BALANCED_M}&u=${mask}`);
    assert.deepEqual(parsed.mix.gains, balanced.gains, mask);
    assert.equal(
      scene.tracks.every((track) => parsed.mix.mutes[track.id] === false),
      true,
      mask,
    );
  }
});

test("the mute bitmask maps bit i onto track i", () => {
  const parsed = parseShareSearch(scene, `m=${BALANCED_M}&u=5`);
  assert.equal(parsed.mix.mutes.rain, true);
  assert.equal(parsed.mix.mutes.threads, false);
  assert.equal(parsed.mix.mutes.indoor, true);
  assert.equal(parsed.mix.mutes.drips, false);

  const allMuted = parseShareSearch(scene, `m=${BALANCED_M}&u=511`);
  assert.equal(
    scene.tracks.every((track) => allMuted.mix.mutes[track.id] === true),
    true,
  );

  const leadingZero = parseShareSearch(scene, `m=${BALANCED_M}&u=01`);
  assert.equal(leadingZero.mix.mutes.rain, true);
  assert.equal(leadingZero.mix.mutes.threads, false);
});

test("u without a valid m does not restore a mix", () => {
  assert.equal(parseShareSearch(scene, "u=5"), null);
  assert.deepEqual(parseShareSearch(scene, "v=68&u=5"), {
    mix: null,
    master: 68,
    masterMuted: false,
  });
});

test("s=1 mutes the master and an omitted s leaves it audible when m or v is present", () => {
  assert.deepEqual(parseShareSearch(scene, "s=1"), { mix: null, master: null, masterMuted: true });
  assert.deepEqual(parseShareSearch(scene, "s=0"), { mix: null, master: null, masterMuted: false });
  assert.equal(parseShareSearch(scene, "s=true"), null);
  const parsed = parseShareSearch(scene, `m=${BALANCED_M}&s=1`);
  assert.equal(parsed.masterMuted, true);
  assert.equal(parseShareSearch(scene, `m=${BALANCED_M}`).masterMuted, false);
});

test("shareUrl writes readable commas and keeps unrelated query keys", () => {
  withWindow(`https://shengjing.test/scenes/thunder-night?foo=bar&m=1#player`, () => {
    const href = shareUrl(scene, unmutedMix(), 68, false);
    const url = new URL(href);
    assert.equal(url.searchParams.get("foo"), "bar");
    assert.equal(url.searchParams.get("m"), BALANCED_M);
    assert.equal(url.searchParams.get("v"), "68");
    assert.equal(url.searchParams.get("u"), null);
    assert.equal(url.searchParams.get("s"), null);
    assert.match(href, /m=64,30,60,32,50,18,46,24,28/);
    assert.equal(url.hash, "#player");
  });
});

test("replaceShareUrl updates m/v/u/s without dropping the path or hash", () => {
  withWindow("https://shengjing.test/scenes/thunder-night?foo=bar#player", ({ url }) => {
    const mix = unmutedMix();
    mix.mutes.rain = true;
    replaceShareUrl(scene, mix, 55, true);
    assert.equal(url.pathname, "/scenes/thunder-night");
    assert.equal(url.hash, "#player");
    assert.equal(url.searchParams.get("foo"), "bar");
    assert.equal(url.searchParams.get("m"), BALANCED_M);
    assert.equal(url.searchParams.get("v"), "55");
    assert.equal(url.searchParams.get("u"), "1");
    assert.equal(url.searchParams.get("s"), "1");
    assert.match(url.search, /m=64,30,60,32,50,18,46,24,28/);
  });
});

test("opening a share URL prefers the query over shengjing.v1 for that visit", () => {
  const saved = JSON.stringify({
    master: 40,
    muted: true,
    mixes: {
      "thunder-night": {
        gains: Object.fromEntries(scene.tracks.map((track) => [track.id, 12])),
        mutes: { rain: true },
      },
    },
  });

  const local = restoreVisit(scene, "", saved);
  assert.equal(local.gains.rain, 12);
  assert.equal(local.mutes.rain, true);
  assert.equal(local.master, 40);
  assert.equal(local.muted, true);

  const shared = restoreVisit(scene, `m=${BALANCED_M}&v=68`, saved);
  assert.deepEqual(shared.gains, balanced.gains);
  assert.equal(shared.mutes.rain, false);
  assert.equal(shared.master, 68);
  assert.equal(shared.muted, false);

  const badMix = restoreVisit(scene, "m=1,2,3&v=90", saved);
  assert.equal(badMix.gains.rain, 12);
  assert.equal(badMix.mutes.rain, true);
  assert.equal(badMix.master, 90);
  assert.equal(badMix.muted, false);

  const badMuteMask = restoreVisit(scene, `m=${BALANCED_M}&u=999`, saved);
  assert.deepEqual(badMuteMask.gains, balanced.gains);
  assert.equal(badMuteMask.mutes.rain, false);
  assert.equal(badMuteMask.master, 40);
});
