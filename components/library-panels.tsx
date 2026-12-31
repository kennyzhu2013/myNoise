"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FavoriteButton } from "@/components/favorite-button";
import { Button } from "@/components/ui/button";
import { useStore } from "@/components/use-store";
import { getScene, summaries } from "@/lib/catalog";
import {
  deleteNamedMix,
  exportLibrary,
  importLibrary,
  renameNamedMix,
  restoreNamedMix,
  updateStore,
} from "@/lib/store";

export function LibraryStrip() {
  const store = useStore();
  if (store.recents.length === 0 && store.favorites.length === 0) return null;
  return (
    <div className="mt-8">
      <LibraryPanels compact />
    </div>
  );
}

export function LibraryPanels({ compact = false }: { compact?: boolean }) {
  const store = useStore();
  const recents = summaries(store.recents.map((item) => getScene(item.slug)).filter((scene): scene is NonNullable<typeof scene> => scene != null));
  const favorites = summaries(store.favorites.map((slug) => getScene(slug)).filter((scene): scene is NonNullable<typeof scene> => scene != null));
  if (compact && recents.length === 0 && favorites.length === 0) return null;

  return (
    <div className="flex flex-col gap-8">
      {recents.length > 0 ? (
        <section aria-labelledby="recents-heading">
          <h2 id="recents-heading" className="text-2xl">
            最近播放
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">打开过的声景会留在这里，直到清除站点数据。</p>
          <ul className="mt-4 flex gap-3 overflow-x-auto pb-2">
            {recents.map((scene) => (
              <li key={scene.slug} className="w-44 shrink-0">
                <Link href={`/scenes/${scene.slug}`} className="block rounded-2xl border border-border bg-card px-3 py-3 hover:border-primary/40">
                  <span className="block text-sm">{scene.title}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{scene.english}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {favorites.length > 0 ? (
        <section aria-labelledby="favorites-heading">
          <h2 id="favorites-heading" className="text-2xl">
            收藏
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">取消收藏不会改动这处声景已经调好的推子。</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {favorites.map((scene) => (
              <li key={scene.slug} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
                <Link href={`/scenes/${scene.slug}`} className="min-w-0">
                  <span className="block truncate">{scene.title}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{scene.english}</span>
                </Link>
                <FavoriteButton slug={scene.slug} title={scene.title} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {compact ? null : <NamedMixList />}
      {compact ? null : <ImportExportPanel />}
    </div>
  );
}

function NamedMixList() {
  const store = useStore();
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);

  if (store.namedMixes.length === 0) {
    return (
      <section aria-labelledby="named-mixes-heading">
        <h2 id="named-mixes-heading" className="text-2xl">
          命名混音
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">还没有保存过的混音。进入一处声景，调好推子后可以起个名字留下来。</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="named-mixes-heading">
      <h2 id="named-mixes-heading" className="text-2xl">
        命名混音
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">恢复会打开对应声景并套用当时的推子。删除只拿掉这条记录。</p>
      {note ? (
        <p role="status" className="mt-3 text-sm text-primary">
          {note}
        </p>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {store.namedMixes.map((mix) => {
          const scene = getScene(mix.slug);
          return (
            <li key={mix.id} className="rounded-2xl border border-border bg-card p-4">
              {editing === mix.id ? (
                <form
                  className="flex flex-col gap-3 sm:flex-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const result = renameNamedMix(store, mix.id, draft);
                    if (!result.ok) {
                      setNote(result.error);
                      return;
                    }
                    updateStore(() => result.store);
                    setEditing(null);
                    setNote("已改名");
                  }}
                >
                  <label className="sr-only" htmlFor={`rename-${mix.id}`}>
                    新的混音名字
                  </label>
                  <input
                    id={`rename-${mix.id}`}
                    name={`rename-${mix.id}`}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    className="h-10 min-w-0 flex-1 rounded-full border border-border bg-background px-4 text-sm"
                  />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm">
                      保存名字
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)}>
                      取消
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate">{mix.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{scene?.title ?? mix.slug}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const result = restoreNamedMix(store, mix.id);
                        if (!result.ok) {
                          setNote(result.error);
                          return;
                        }
                        updateStore(() => result.store);
                        router.push(`/scenes/${mix.slug}`);
                      }}
                    >
                      恢复
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditing(mix.id);
                        setDraft(mix.name);
                        setNote(null);
                      }}
                    >
                      改名
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        updateStore((prev) => deleteNamedMix(prev, mix.id));
                        setNote("已删除命名混音，声景本身没有改动");
                      }}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ImportExportPanel() {
  const store = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);

  function download() {
    const blob = new Blob([exportLibrary(store)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "shengjing-local.json";
    link.click();
    URL.revokeObjectURL(url);
    setNote("已导出本地数据");
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const result = importLibrary(text);
    if (!result.ok) {
      setNote(result.error);
      return;
    }
    updateStore(() => result.store);
    setNote("已导入本地数据");
  }

  return (
    <section aria-labelledby="import-heading" className="rounded-3xl border border-border bg-card p-5">
      <h2 id="import-heading" className="text-2xl">
        导入导出
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        收藏、命名混音、最近播放、自定义预设和当前推子都只存在这台设备上。导出一份 JSON，可以在清除站点数据前留底。导入会替换现在的本地记录。
      </p>
      {note ? (
        <p role="status" className="mt-3 text-sm text-primary">
          {note}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" onClick={download}>
          导出 JSON
        </Button>
        <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
          导入 JSON
        </Button>
        <input
          ref={fileRef}
          id="import-library-json"
          name="import-library-json"
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void onFile(file);
          }}
        />
      </div>
    </section>
  );
}
