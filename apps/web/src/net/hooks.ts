import { useSyncExternalStore } from "react";
import type { NetStore } from "./store.js";
import { appNetStore } from "./store.js";

export function useNetStore(store: NetStore = appNetStore): NetStore {
  return store;
}

export function useNetState(store: NetStore = appNetStore) {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
