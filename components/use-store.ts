"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DEFAULT_STORE, getStoreServerSnapshot, getStoreSnapshot, parseStore, subscribeStore } from "@/lib/store";

export function useStore() {
  const raw = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreServerSnapshot);
  return useMemo(() => parseStore(raw) ?? DEFAULT_STORE, [raw]);
}
