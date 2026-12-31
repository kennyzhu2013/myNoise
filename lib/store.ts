import { getScene, SCENES } from "./catalog.ts";
import { DEFAULT_PREFS, parsePrefs, PREFS_KEY, type Prefs, type SavedMix } from "./prefs.ts";
import type { Mix } from "./mix.ts";

export const STORE_KEY = "shengjing.v2";
export const STORE_VERSION = 2;
export const EXPORT_FORMAT = "shengjing.local";
export const NAME_MAX = 32;
export const RECENTS_LIMIT = 9;
export const NAMED_MIX_LIMIT = 40;
export const CUSTOM_PRESET_LIMIT = 12;

const KNOWN_SLUGS = new Set(SCENES.map((scene) => scene.slug));

export type NamedMix = {
  id: string;
  name: string;
  slug: string;
  gains: Record<string, number>;
  mutes: Record<string, boolean>;
  createdAt: number;
  updatedAt: number;
};

export type CustomPreset = {
  id: string;
  name: string;
  slug: string;
  gains: Record<string, number>;
  mutes: Record<string, boolean>;
};

export type RecentScene = {
  slug: string;
  at: number;
};

export type Store = {
  version: typeof STORE_VERSION;
  master: number;
  muted: boolean;
  mixes: Record<string, SavedMix>;
  favorites: string[];
  namedMixes: NamedMix[];
  recents: RecentScene[];
  customPresets: CustomPreset[];
};

export type StoreResult = { ok: true; store: Store } | { ok: false; error: string };

export const DEFAULT_STORE: Store = {
  version: STORE_VERSION,
  master: DEFAULT_PREFS.master,
  muted: DEFAULT_PREFS.muted,
  mixes: {},
  favorites: [],
  namedMixes: [],
  recents: [],
  customPresets: [],
};

const listeners = new Set<() => void>();
let cached: string | null = null;

export function prefsFromStore(store: Store): Prefs {
  return { master: store.master, muted: store.muted, mixes: store.mixes };
}

export function storeFromPrefs(prefs: Prefs): Store {
  return {
    ...DEFAULT_STORE,
    master: prefs.master,
    muted: prefs.muted,
    mixes: prefs.mixes,
  };
}

export function migrateFromV1(raw: string): Store {
  return storeFromPrefs(parsePrefs(raw));
}

export function parseStore(raw: string): Store | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    return sanitizeStore(data);
  } catch {
    return null;
  }
}

export function loadStoreFromRecords(v2: string | null, v1: string | null): { store: Store; migrated: boolean } {
  if (v2) {
    const parsed = parseStore(v2);
    if (parsed) return { store: parsed, migrated: false };
  }
  if (v1) {
    const migrated = parseStore(serializeStore(migrateFromV1(v1))) ?? migrateFromV1(v1);
    return { store: migrated, migrated: true };
  }
  return { store: { ...DEFAULT_STORE, mixes: {}, favorites: [], namedMixes: [], recents: [], customPresets: [] }, migrated: Boolean(v2) };
}

export function serializeStore(store: Store): string {
  return JSON.stringify(store);
}

export function serializeV1(store: Store): string {
  return JSON.stringify(prefsFromStore(store));
}

export function normalizeName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_MAX) return null;
  return name;
}

export function isKnownSlug(slug: string): boolean {
  return KNOWN_SLUGS.has(slug);
}

export function toggleFavorite(store: Store, slug: string): Store {
  if (!isKnownSlug(slug)) return store;
  const has = store.favorites.includes(slug);
  return {
    ...store,
    favorites: has ? store.favorites.filter((item) => item !== slug) : [...store.favorites, slug],
  };
}

export function recordRecent(store: Store, slug: string, at = Date.now()): Store {
  if (!isKnownSlug(slug)) return store;
  const recents = [{ slug, at }, ...store.recents.filter((item) => item.slug !== slug)].slice(0, RECENTS_LIMIT);
  return { ...store, recents };
}

export function saveNamedMix(
  store: Store,
  input: { name: string; slug: string; mix: Mix; id?: string; now?: number },
): StoreResult {
  const name = normalizeName(input.name);
  if (!name) return { ok: false, error: "请给混音起一个不超过 32 个字的名字。" };
  if (!isKnownSlug(input.slug)) return { ok: false, error: "这处声景不在目录里。" };
  if (store.namedMixes.length >= NAMED_MIX_LIMIT) return { ok: false, error: "命名混音已经满了，先删掉一条再保存。" };
  const mix = sanitizeMix(input.slug, input.mix);
  if (!mix) return { ok: false, error: "这组推子没法保存。" };
  const now = input.now ?? Date.now();
  const named: NamedMix = {
    id: input.id ?? createId(),
    name,
    slug: input.slug,
    gains: mix.gains,
    mutes: mix.mutes,
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, store: { ...store, namedMixes: [named, ...store.namedMixes] } };
}

export function renameNamedMix(store: Store, id: string, name: string, now = Date.now()): StoreResult {
  const nextName = normalizeName(name);
  if (!nextName) return { ok: false, error: "请给混音起一个不超过 32 个字的名字。" };
  const index = store.namedMixes.findIndex((item) => item.id === id);
  if (index < 0) return { ok: false, error: "没有这条命名混音。" };
  const namedMixes = store.namedMixes.map((item) => (item.id === id ? { ...item, name: nextName, updatedAt: now } : item));
  return { ok: true, store: { ...store, namedMixes } };
}

export function deleteNamedMix(store: Store, id: string): Store {
  return { ...store, namedMixes: store.namedMixes.filter((item) => item.id !== id) };
}

export function restoreNamedMix(store: Store, id: string): StoreResult {
  const named = store.namedMixes.find((item) => item.id === id);
  if (!named) return { ok: false, error: "没有这条命名混音。" };
  return {
    ok: true,
    store: {
      ...store,
      mixes: { ...store.mixes, [named.slug]: { gains: { ...named.gains }, mutes: { ...named.mutes } } },
    },
  };
}

export function saveCustomPreset(
  store: Store,
  input: { name: string; slug: string; mix: Mix; id?: string },
): StoreResult {
  const name = normalizeName(input.name);
  if (!name) return { ok: false, error: "请给预设起一个不超过 32 个字的名字。" };
  if (!isKnownSlug(input.slug)) return { ok: false, error: "这处声景不在目录里。" };
  const existing = store.customPresets.filter((item) => item.slug === input.slug);
  if (existing.length >= CUSTOM_PRESET_LIMIT) return { ok: false, error: "这处声景的自定义预设已经满了。" };
  const mix = sanitizeMix(input.slug, input.mix);
  if (!mix) return { ok: false, error: "这组推子没法保存。" };
  const preset: CustomPreset = {
    id: input.id ?? createId(),
    name,
    slug: input.slug,
    gains: mix.gains,
    mutes: mix.mutes,
  };
  return { ok: true, store: { ...store, customPresets: [...store.customPresets, preset] } };
}

export function renameCustomPreset(store: Store, id: string, name: string): StoreResult {
  const nextName = normalizeName(name);
  if (!nextName) return { ok: false, error: "请给预设起一个不超过 32 个字的名字。" };
  if (!store.customPresets.some((item) => item.id === id)) return { ok: false, error: "没有这条自定义预设。" };
  return {
    ok: true,
    store: {
      ...store,
      customPresets: store.customPresets.map((item) => (item.id === id ? { ...item, name: nextName } : item)),
    },
  };
}

export function deleteCustomPreset(store: Store, id: string): Store {
  return { ...store, customPresets: store.customPresets.filter((item) => item.id !== id) };
}

export function applyCustomPreset(store: Store, id: string): StoreResult {
  const preset = store.customPresets.find((item) => item.id === id);
  if (!preset) return { ok: false, error: "没有这条自定义预设。" };
  return {
    ok: true,
    store: {
      ...store,
      mixes: { ...store.mixes, [preset.slug]: { gains: { ...preset.gains }, mutes: { ...preset.mutes } } },
    },
  };
}

export function customPresetIdFor(sceneSlug: string, gains: Record<string, number>, mutes: Record<string, boolean>, presets: CustomPreset[]) {
  const scene = getScene(sceneSlug);
  if (!scene) return null;
  for (const preset of presets) {
    if (preset.slug !== sceneSlug) continue;
    const sameGains = scene.tracks.every((track) => preset.gains[track.id] === gains[track.id]);
    const sameMutes = scene.tracks.every((track) => Boolean(preset.mutes[track.id]) === Boolean(mutes[track.id]));
    if (sameGains && sameMutes) return preset.id;
  }
  return null;
}

export function exportLibrary(store: Store, exportedAt = new Date().toISOString()): string {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: STORE_VERSION,
      exportedAt,
      data: store,
    },
    null,
    2,
  );
}

export function importLibrary(raw: string): StoreResult {
  if (!raw.trim()) return { ok: false, error: "文件是空的。" };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "这不是一份能读的 JSON。" };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "这份文件不是声境的本地数据。" };
  }
  const record = data as Record<string, unknown>;
  if (record.format === EXPORT_FORMAT) {
    if (record.version !== STORE_VERSION) return { ok: false, error: "这份备份的版本声境还不认识。" };
    const store = sanitizeStore(record.data);
    if (!store) return { ok: false, error: "这份备份里的数据不完整。" };
    return { ok: true, store };
  }
  if (record.version === STORE_VERSION) {
    const store = sanitizeStore(record);
    if (!store) return { ok: false, error: "这份备份里的数据不完整。" };
    return { ok: true, store };
  }
  if (record.version != null) return { ok: false, error: "这份备份的版本声境还不认识。" };
  if ("master" in record || "muted" in record || "mixes" in record) {
    return { ok: true, store: migrateFromV1(JSON.stringify(record)) };
  }
  return { ok: false, error: "这份文件不是声境的本地数据。" };
}

export function replaceStore(store: Store): Store {
  return sanitizeStore(store) ?? { ...DEFAULT_STORE };
}

function sanitizeStore(data: unknown): Store | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record.version !== STORE_VERSION) return null;
  const prefs = parsePrefs(
    JSON.stringify({
      master: record.master,
      muted: record.muted,
      mixes: record.mixes,
    }),
  );
  return {
    version: STORE_VERSION,
    master: prefs.master,
    muted: prefs.muted,
    mixes: sanitizeMixes(prefs.mixes),
    favorites: sanitizeFavorites(record.favorites),
    namedMixes: sanitizeNamedMixes(record.namedMixes),
    recents: sanitizeRecents(record.recents),
    customPresets: sanitizeCustomPresets(record.customPresets),
  };
}

function sanitizeMixes(mixes: Prefs["mixes"]): Prefs["mixes"] {
  const next: Prefs["mixes"] = {};
  for (const [slug, mix] of Object.entries(mixes)) {
    if (!isKnownSlug(slug)) continue;
    const cleaned = sanitizeMix(slug, mix);
    if (cleaned) next[slug] = cleaned;
  }
  return next;
}

function sanitizeMix(slug: string, mix: Mix | SavedMix | null | undefined): SavedMix | null {
  const scene = getScene(slug);
  if (!scene || !mix || typeof mix !== "object") return null;
  const gains: Record<string, number> = {};
  const mutes: Record<string, boolean> = {};
  for (const track of scene.tracks) {
    const gain = mix.gains?.[track.id];
    if (typeof gain === "number" && gain >= 0 && gain <= 100) gains[track.id] = gain;
    if (mix.mutes?.[track.id] === true) mutes[track.id] = true;
  }
  return { gains, mutes };
}

function sanitizeFavorites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const favorites: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !isKnownSlug(item) || seen.has(item)) continue;
    seen.add(item);
    favorites.push(item);
  }
  return favorites;
}

function sanitizeNamedMixes(value: unknown): NamedMix[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const namedMixes: NamedMix[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id || seen.has(record.id)) continue;
    if (typeof record.slug !== "string" || !isKnownSlug(record.slug)) continue;
    const name = typeof record.name === "string" ? normalizeName(record.name) : null;
    if (!name) continue;
    const mix = sanitizeMix(record.slug, {
      gains: isRecord(record.gains) ? (record.gains as Record<string, number>) : {},
      mutes: isRecord(record.mutes) ? (record.mutes as Record<string, boolean>) : {},
    });
    if (!mix) continue;
    seen.add(record.id);
    namedMixes.push({
      id: record.id,
      name,
      slug: record.slug,
      gains: mix.gains,
      mutes: mix.mutes,
      createdAt: typeof record.createdAt === "number" ? record.createdAt : 0,
      updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
    });
    if (namedMixes.length >= NAMED_MIX_LIMIT) break;
  }
  return namedMixes;
}

function sanitizeCustomPresets(value: unknown): CustomPreset[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  const customPresets: CustomPreset[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id || seen.has(record.id)) continue;
    if (typeof record.slug !== "string" || !isKnownSlug(record.slug)) continue;
    const name = typeof record.name === "string" ? normalizeName(record.name) : null;
    if (!name) continue;
    const count = counts.get(record.slug) ?? 0;
    if (count >= CUSTOM_PRESET_LIMIT) continue;
    const mix = sanitizeMix(record.slug, {
      gains: isRecord(record.gains) ? (record.gains as Record<string, number>) : {},
      mutes: isRecord(record.mutes) ? (record.mutes as Record<string, boolean>) : {},
    });
    if (!mix) continue;
    seen.add(record.id);
    counts.set(record.slug, count + 1);
    customPresets.push({
      id: record.id,
      name,
      slug: record.slug,
      gains: mix.gains,
      mutes: mix.mutes,
    });
  }
  return customPresets;
}

function sanitizeRecents(value: unknown): RecentScene[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const recents: RecentScene[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.slug !== "string" || !isKnownSlug(record.slug) || seen.has(record.slug)) continue;
    seen.add(record.slug);
    recents.push({ slug: record.slug, at: typeof record.at === "number" ? record.at : 0 });
    if (recents.length >= RECENTS_LIMIT) break;
  }
  return recents;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readRaw(): string {
  if (typeof window === "undefined") return "";
  if (cached == null) cached = hydrateFromStorage();
  return cached;
}

function hydrateFromStorage(): string {
  const v2 = window.localStorage.getItem(STORE_KEY);
  const v1 = window.localStorage.getItem(PREFS_KEY);
  const loaded = loadStoreFromRecords(v2, v1);
  const serialized = serializeStore(loaded.store);
  if (loaded.migrated || !v2 || v2 !== serialized) {
    window.localStorage.setItem(STORE_KEY, serialized);
  }
  if (v1 !== serializeV1(loaded.store) && (v1 || loaded.migrated || loaded.store.mixes)) {
    window.localStorage.setItem(PREFS_KEY, serializeV1(loaded.store));
  }
  return serialized;
}

export function subscribeStore(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORE_KEY && event.key !== PREFS_KEY) return;
    cached = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function getStoreSnapshot() {
  return readRaw();
}

export function getStoreServerSnapshot() {
  return "";
}

function emit() {
  for (const listener of listeners) listener();
}

export function readStore(): Store {
  return parseStore(readRaw()) ?? migrateFromV1("");
}

export function updateStore(mutator: (prev: Store) => Store) {
  if (typeof window === "undefined") return;
  const next = replaceStore(mutator(readStore()));
  cached = serializeStore(next);
  window.localStorage.setItem(STORE_KEY, cached);
  window.localStorage.setItem(PREFS_KEY, serializeV1(next));
  emit();
}

export function resetStoreCache() {
  cached = null;
}
