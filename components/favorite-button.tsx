"use client";

import { useStore } from "@/components/use-store";
import { toggleFavorite, updateStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export function FavoriteButton({
  slug,
  title,
  className,
}: {
  slug: string;
  title: string;
  className?: string;
}) {
  const store = useStore();
  const on = store.favorites.includes(slug);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `取消收藏${title}` : `收藏${title}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        updateStore((prev) => toggleFavorite(prev, slug));
      }}
      className={cn(
        "rounded-full border px-3 py-1 text-xs",
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background/80 text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {on ? "已收藏" : "收藏"}
    </button>
  );
}
