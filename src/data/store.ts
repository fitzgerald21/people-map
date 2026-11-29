import { create } from "zustand";
import { applyOps, inverseOps } from "../lib/ops";
import { buildConnectionIndex, type Connection } from "../lib/relationships";
import { buildSearchIndex, type SearchIndex } from "../lib/search";
import { emptyDataset, type Dataset, type Op } from "../lib/types";
import type { Backend } from "./backend";
import { toast } from "../components/toastStore";

interface DataState extends Dataset {
  ready: boolean;
  error?: string;
  backend?: Backend;
  attach(backend: Backend): () => void;
  /** Apply ops (optimistically) and persist. Returns ops that undo the change. */
  commit(ops: Op[]): Op[];
}

export const useData = create<DataState>((set, get) => ({
  ...emptyDataset(),
  ready: false,
  attach(backend) {
    set({ backend, ready: false, error: undefined, ...emptyDataset() });
    backend.onWriteError = (err) => toast(`Couldn't save: ${err.message}`, { tone: "error" });
    const unsub = backend.subscribe(
      (d) => set({ people: d.people, relationships: d.relationships, notes: d.notes, ready: true }),
      (err) => set({ error: err.message, ready: true }),
    );
    return () => {
      unsub();
      backend.dispose?.();
      if (get().backend === backend) set({ backend: undefined });
    };
  },
  commit(ops) {
    if (ops.length === 0) return [];
    const state = get();
    const inv = inverseOps(state, ops);
    // Optimistic local apply: the UI updates this frame regardless of backend latency.
    const next = applyOps(state, ops);
    set({ people: next.people, relationships: next.relationships, notes: next.notes });
    state.backend?.commit(ops).catch((err: Error) => toast(`Couldn't save: ${err.message}`, { tone: "error" }));
    return inv;
  },
}));

export const getData = (): Dataset => {
  const s = useData.getState();
  return { people: s.people, relationships: s.relationships, notes: s.notes };
};

// ---- Derived, memoized indexes -------------------------------------------

let connCache: { people: unknown; rels: unknown; value: Map<string, Connection[]> } | undefined;
export function connectionIndex(d: Pick<Dataset, "people" | "relationships"> = useData.getState()) {
  if (!connCache || connCache.people !== d.people || connCache.rels !== d.relationships) {
    connCache = { people: d.people, rels: d.relationships, value: buildConnectionIndex(d as Dataset) };
  }
  return connCache.value;
}

let searchCache: { people: unknown; rels: unknown; value: SearchIndex } | undefined;
export function searchIndex(d: Pick<Dataset, "people" | "relationships"> = useData.getState()) {
  if (!searchCache || searchCache.people !== d.people || searchCache.rels !== d.relationships) {
    searchCache = {
      people: d.people,
      rels: d.relationships,
      value: buildSearchIndex(d as Dataset, connectionIndex(d)),
    };
  }
  return searchCache.value;
}

export function useConnectionIndex() {
  const people = useData((s) => s.people);
  const relationships = useData((s) => s.relationships);
  return connectionIndex({ people, relationships });
}

export function useSearchIndex() {
  const people = useData((s) => s.people);
  const relationships = useData((s) => s.relationships);
  return searchIndex({ people, relationships });
}
