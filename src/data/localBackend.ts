import { applyOps } from "../lib/ops";
import { emptyDataset, type Dataset, type Op } from "../lib/types";
import type { Backend } from "./backend";

export const LOCAL_KEY = "pm:data:v2";

// v2 (household + groups) starts from a clean slate, as requested; drop the old map once.
try {
  localStorage.removeItem("pm:data:v1");
} catch {
  /* storage unavailable */
}

export function readLocalData(): Dataset {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return emptyDataset();
    const parsed = JSON.parse(raw) as Partial<Dataset>;
    return {
      people: parsed.people ?? {},
      relationships: parsed.relationships ?? {},
      notes: parsed.notes ?? {},
    };
  } catch {
    return emptyDataset();
  }
}

export function hasLocalData() {
  const d = readLocalData();
  return Object.keys(d.people).length > 0;
}

/** Stores everything in localStorage. Instant, offline, single device. */
export class LocalBackend implements Backend {
  kind = "local" as const;
  readonly synced = true;
  private data: Dataset = readLocalData();
  private listeners = new Set<(d: Dataset) => void>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;

  constructor() {
    window.addEventListener("storage", this.onStorage);
    window.addEventListener("pagehide", this.flush);
  }

  private onStorage = (e: StorageEvent) => {
    if (e.key !== LOCAL_KEY) return;
    this.data = readLocalData();
    this.emit();
  };

  private emit() {
    for (const l of this.listeners) l(this.data);
  }

  flush = () => {
    clearTimeout(this.saveTimer);
    if (!this.dirty) return;
    this.dirty = false;
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(this.data));
    } catch (err) {
      console.error("Failed to save to localStorage", err);
    }
  };

  subscribe(listener: (d: Dataset) => void) {
    this.listeners.add(listener);
    listener(this.data);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async commit(ops: Op[]) {
    this.data = applyOps(this.data, ops);
    this.emit();
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.flush, 120);
  }

  dispose() {
    this.flush();
    window.removeEventListener("storage", this.onStorage);
    window.removeEventListener("pagehide", this.flush);
  }
}
