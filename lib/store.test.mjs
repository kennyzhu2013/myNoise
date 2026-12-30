import assert from "node:assert/strict";
import test from "node:test";
import { getScene } from "./catalog.ts";
import { mixForScene } from "./mix.ts";
import { parsePrefs } from "./prefs.ts";
import { parseShareSearch } from "./share-mix.ts";
import {
  CUSTOM_PRESET_LIMIT,
  DEFAULT_STORE,
  EXPORT_FORMAT,
  STORE_KEY,
  STORE_VERSION,
  applyCustomPreset,
  customPresetIdFor,
  deleteCustomPreset,
  deleteNamedMix,
  exportLibrary,
  importLibrary,
  loadStoreFromRecords,
  migrateFromV1,
  parseStore,
  prefsFromStore,
  recordRecent,
  renameCustomPreset,
  renameNamedMix,
  restoreNamedMix,
  saveCustomPreset,
  saveNamedMix,
  serializeStore,
  serializeV1,
  toggleFavorite,
} from "./store.ts";

const scene = getScene("thunder-night");
const balanced = scene.presets.find((preset) => preset.id === "balanced");
const BALANCED_M = "64,30,60,32,50,18,46,24,28";

function v1Blob(overrides = {}) {
  return JSON.stringify({
    master: 41,
    muted: true,
    mixes: {
      "thunder-night": {
        gains: Object.fromEntries(scene.tracks.map((track) => [track.id, 12])),
        mutes: { rain: true, drips: true },
      },
      coast: {
        gains: { deep: 22 },
        mutes: { deep: true },
      },
    },
    ...overrides,
  });
}

function sampleMix() {
  return {
    gains: { ...balanced.gains, rain: 18 },
    mutes: { rain: true },
  };
}

test("the versioned store key is shengjing.v2 and defaults stay empty", () => {
  assert.equal(STORE_KEY, "shengjing.v2");
  assert.equal(STORE_VERSION, 2);
  assert.equal(DEFAULT_STORE.master, 68);
  assert.deepEqual(DEFAULT_STORE.favorites, []);
  assert.deepEqual(DEFAULT_STORE.namedMixes, []);
  assert.deepEqual(DEFAULT_STORE.recents, []);
  assert.deepEqual(DEFAULT_STORE.customPresets, []);
});

test("migrating shengjing.v1 keeps master volume, master mute, faders, and layer mutes", () => {
  const store = migrateFromV1(v1Blob());
  assert.equal(store.version, 2);
  assert.equal(store.master, 41);
  assert.equal(store.muted, true);
  assert.equal(store.mixes["thunder-night"].gains.rain, 12);
  assert.equal(store.mixes["thunder-night"].mutes.rain, true);
  assert.equal(store.mixes["thunder-night"].mutes.drips, true);
  assert.equal(store.mixes.coast.gains.deep, 22);
  assert.equal(store.mixes.coast.mutes.deep, true);
  assert.deepEqual(store.favorites, []);
  assert.deepEqual(store.namedMixes, []);
});

test("a missing v2 record migrates v1, and a valid v2 record wins over v1", () => {
  const migrated = loadStoreFromRecords(null, v1Blob());
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.store.master, 41);
  assert.equal(migrated.store.mixes["thunder-night"].mutes.rain, true);

  const current = {
    ...migrated.store,
    master: 55,
    muted: false,
    favorites: ["coast"],
  };
  const loaded = loadStoreFromRecords(serializeStore(current), v1Blob());
  assert.equal(loaded.migrated, false);
  assert.equal(loaded.store.master, 55);
  assert.equal(loaded.store.muted, false);
  assert.deepEqual(loaded.store.favorites, ["coast"]);
});

test("a corrupt v2 record falls back to shengjing.v1 instead of wiping the mix", () => {
  const loaded = loadStoreFromRecords("{", v1Blob());
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.store.master, 41);
  assert.equal(loaded.store.muted, true);
  assert.equal(loaded.store.mixes["thunder-night"].gains.rain, 12);
});

test("serializing the migrated store back to v1 keeps the playback fields", () => {
  const store = migrateFromV1(v1Blob());
  const parsed = parsePrefs(serializeV1(store));
  assert.equal(parsed.master, 41);
  assert.equal(parsed.muted, true);
  assert.equal(parsed.mixes["thunder-night"].gains.rain, 12);
  assert.equal(parsed.mixes["thunder-night"].mutes.rain, true);
});

test("favorites add and remove a scene without changing its saved mix", () => {
  const start = migrateFromV1(v1Blob());
  const starred = toggleFavorite(start, "thunder-night");
  assert.deepEqual(starred.favorites, ["thunder-night"]);
  assert.deepEqual(starred.mixes, start.mixes);

  const unstarred = toggleFavorite(starred, "thunder-night");
  assert.deepEqual(unstarred.favorites, []);
  assert.deepEqual(unstarred.mixes["thunder-night"], start.mixes["thunder-night"]);
  assert.equal(unstarred.master, 41);
  assert.equal(unstarred.muted, true);

  assert.deepEqual(toggleFavorite(start, "not-a-scene").favorites, []);
});

test("named mixes save, restore, rename, and delete without rewriting other scenes", () => {
  const start = migrateFromV1(v1Blob());
  const saved = saveNamedMix(start, {
    name: "  夜读  ",
    slug: "thunder-night",
    mix: sampleMix(),
    id: "mix-1",
    now: 100,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.store.namedMixes[0].name, "夜读");
  assert.equal(saved.store.namedMixes[0].gains.rain, 18);
  assert.equal(saved.store.namedMixes[0].mutes.rain, true);
  assert.equal(saved.store.mixes["thunder-night"].gains.rain, 12);

  const restored = restoreNamedMix(saved.store, "mix-1");
  assert.equal(restored.ok, true);
  assert.equal(restored.store.mixes["thunder-night"].gains.rain, 18);
  assert.equal(restored.store.mixes["thunder-night"].mutes.rain, true);
  assert.equal(restored.store.mixes.coast.gains.deep, 22);
  assert.equal(restored.store.namedMixes.length, 1);

  const renamed = renameNamedMix(restored.store, "mix-1", "雨夜", 200);
  assert.equal(renamed.ok, true);
  assert.equal(renamed.store.namedMixes[0].name, "雨夜");
  assert.equal(renamed.store.namedMixes[0].updatedAt, 200);
  assert.equal(renamed.store.mixes["thunder-night"].gains.rain, 18);

  const deleted = deleteNamedMix(renamed.store, "mix-1");
  assert.deepEqual(deleted.namedMixes, []);
  assert.equal(deleted.mixes["thunder-night"].gains.rain, 18);
  assert.equal(deleted.mixes.coast.gains.deep, 22);
});

test("named mix names are rejected when empty or too long", () => {
  const start = migrateFromV1(v1Blob());
  assert.equal(saveNamedMix(start, { name: "   ", slug: "thunder-night", mix: sampleMix() }).ok, false);
  assert.equal(saveNamedMix(start, { name: "x".repeat(33), slug: "thunder-night", mix: sampleMix() }).ok, false);
  assert.equal(renameNamedMix(start, "missing", "夜读").ok, false);
});

test("recents keep the latest visit first, drop unknown scenes, and stay capped", () => {
  let store = { ...DEFAULT_STORE };
  store = recordRecent(store, "coast", 1);
  store = recordRecent(store, "forest", 2);
  store = recordRecent(store, "coast", 3);
  store = recordRecent(store, "missing", 4);
  assert.deepEqual(
    store.recents.map((item) => item.slug),
    ["coast", "forest"],
  );
  assert.equal(store.recents[0].at, 3);

  for (const slug of ["eave-rain", "waterfall", "thunder-night", "creek", "wind", "night-insects", "campfire"]) {
    store = recordRecent(store, slug, 10);
  }
  store = recordRecent(store, "coast", 11);
  assert.equal(store.recents.length, 9);
  assert.equal(store.recents[0].slug, "coast");
});

test("custom presets save, apply, rename, and delete on one scene only", () => {
  const start = migrateFromV1(v1Blob());
  const saved = saveCustomPreset(start, {
    name: "写作",
    slug: "thunder-night",
    mix: sampleMix(),
    id: "preset-1",
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.store.customPresets[0].name, "写作");
  assert.equal(customPresetIdFor("thunder-night", sampleMix().gains, { rain: true }, saved.store.customPresets), "preset-1");

  const applied = applyCustomPreset(saved.store, "preset-1");
  assert.equal(applied.ok, true);
  assert.equal(applied.store.mixes["thunder-night"].gains.rain, 18);
  assert.equal(applied.store.mixes.coast.gains.deep, 22);

  const renamed = renameCustomPreset(applied.store, "preset-1", "夜读");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.store.customPresets[0].name, "夜读");

  const deleted = deleteCustomPreset(renamed.store, "preset-1");
  assert.deepEqual(deleted.customPresets, []);
  assert.equal(deleted.mixes["thunder-night"].gains.rain, 18);
});

test("custom presets stop at the per-scene limit", () => {
  let store = migrateFromV1(v1Blob());
  for (let index = 0; index < CUSTOM_PRESET_LIMIT; index += 1) {
    const saved = saveCustomPreset(store, {
      name: `预设${index}`,
      slug: "thunder-night",
      mix: sampleMix(),
      id: `preset-${index}`,
    });
    assert.equal(saved.ok, true);
    store = saved.store;
  }
  const overflow = saveCustomPreset(store, { name: "再来一条", slug: "thunder-night", mix: sampleMix() });
  assert.equal(overflow.ok, false);
});

test("export and import round-trip favorites, named mixes, recents, and custom presets", () => {
  let store = migrateFromV1(v1Blob());
  store = toggleFavorite(store, "coast");
  store = recordRecent(store, "forest", 9);
  const named = saveNamedMix(store, { name: "夜读", slug: "thunder-night", mix: sampleMix(), id: "mix-1", now: 5 });
  const preset = saveCustomPreset(named.store, { name: "写作", slug: "thunder-night", mix: sampleMix(), id: "preset-1" });
  const raw = exportLibrary(preset.store, "2026-12-30T00:00:00.000Z");
  const parsed = JSON.parse(raw);
  assert.equal(parsed.format, EXPORT_FORMAT);
  assert.equal(parsed.version, 2);

  const imported = importLibrary(raw);
  assert.equal(imported.ok, true);
  assert.equal(imported.store.master, 41);
  assert.equal(imported.store.muted, true);
  assert.deepEqual(imported.store.favorites, ["coast"]);
  assert.equal(imported.store.namedMixes[0].name, "夜读");
  assert.equal(imported.store.customPresets[0].name, "写作");
  assert.equal(imported.store.recents[0].slug, "forest");
  assert.equal(imported.store.mixes["thunder-night"].mutes.rain, true);
});

test("import accepts a raw v2 store and a v1 prefs blob", () => {
  const v2 = importLibrary(serializeStore(migrateFromV1(v1Blob())));
  assert.equal(v2.ok, true);
  assert.equal(v2.store.master, 41);

  const v1 = importLibrary(v1Blob());
  assert.equal(v1.ok, true);
  assert.equal(v1.store.version, 2);
  assert.equal(v1.store.mixes["thunder-night"].gains.rain, 12);
  assert.deepEqual(v1.store.favorites, []);
});

test("import rejects empty, invalid, and unknown-version files", () => {
  assert.equal(importLibrary("").ok, false);
  assert.equal(importLibrary("{").ok, false);
  assert.equal(importLibrary("[]").ok, false);
  assert.equal(importLibrary(JSON.stringify({ hello: "world" })).ok, false);
  assert.equal(importLibrary(JSON.stringify({ format: EXPORT_FORMAT, version: 9, data: DEFAULT_STORE })).ok, false);
  assert.equal(importLibrary(JSON.stringify({ version: 3, master: 40 })).ok, false);
});

test("import drops unknown scenes and broken named mixes, and keeps valid playback fields", () => {
  const imported = importLibrary(
    JSON.stringify({
      format: EXPORT_FORMAT,
      version: 2,
      data: {
        version: 2,
        master: 40,
        muted: false,
        mixes: {
          "thunder-night": { gains: { rain: 10, missing: 20 }, mutes: { rain: true, missing: true } },
          ghost: { gains: { rain: 1 }, mutes: {} },
        },
        favorites: ["coast", "ghost", "coast"],
        namedMixes: [
          { id: "ok", name: "夜读", slug: "thunder-night", gains: { rain: 11 }, mutes: { rain: true }, createdAt: 1, updatedAt: 1 },
          { id: "bad", name: "", slug: "thunder-night", gains: {}, mutes: {} },
          { id: "ghost", name: "无", slug: "ghost", gains: {}, mutes: {} },
        ],
        recents: [{ slug: "ghost", at: 1 }, { slug: "forest", at: 2 }],
        customPresets: [{ id: "p1", name: "写作", slug: "coast", gains: { deep: 30 }, mutes: {} }],
      },
    }),
  );
  assert.equal(imported.ok, true);
  assert.equal(imported.store.master, 40);
  assert.equal(imported.store.mixes["thunder-night"].gains.rain, 10);
  assert.equal(imported.store.mixes["thunder-night"].gains.missing, undefined);
  assert.equal(imported.store.mixes.ghost, undefined);
  assert.deepEqual(imported.store.favorites, ["coast"]);
  assert.equal(imported.store.namedMixes.length, 1);
  assert.equal(imported.store.namedMixes[0].id, "ok");
  assert.deepEqual(
    imported.store.recents.map((item) => item.slug),
    ["forest"],
  );
  assert.equal(imported.store.customPresets[0].gains.deep, 30);
});

test("parseStore ignores a blob that is not version 2", () => {
  assert.equal(parseStore(""), null);
  assert.equal(parseStore(v1Blob()), null);
  assert.equal(parseStore(JSON.stringify({ version: 2, master: 40, muted: true, mixes: {} })).master, 40);
});

test("opening a share URL still prefers m/v/u/s over a migrated shengjing.v1 mix", () => {
  const store = migrateFromV1(v1Blob());
  const prefs = prefsFromStore(store);
  const stored = mixForScene(scene, prefs);
  assert.equal(stored.gains.rain, 12);
  assert.equal(stored.mutes.rain, true);
  assert.equal(prefs.master, 41);
  assert.equal(prefs.muted, true);

  const shared = parseShareSearch(scene, `m=${BALANCED_M}&v=68`);
  const visit = {
    gains: shared?.mix?.gains ?? stored.gains,
    mutes: shared?.mix?.mutes ?? stored.mutes,
    master: shared?.master ?? prefs.master,
    muted: shared?.masterMuted ?? prefs.muted,
  };
  assert.deepEqual(visit.gains, balanced.gains);
  assert.equal(visit.mutes.rain, false);
  assert.equal(visit.master, 68);
  assert.equal(visit.muted, false);

  const badMix = parseShareSearch(scene, "m=1,2,3&v=90");
  const fallback = {
    gains: badMix?.mix?.gains ?? stored.gains,
    mutes: badMix?.mix?.mutes ?? stored.mutes,
    master: badMix?.master ?? prefs.master,
    muted: badMix?.masterMuted ?? prefs.muted,
  };
  assert.equal(fallback.gains.rain, 12);
  assert.equal(fallback.mutes.rain, true);
  assert.equal(fallback.master, 90);
  assert.equal(fallback.muted, false);
});
