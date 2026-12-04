import type { Dataset, Op } from "../lib/types";

export interface Backend {
  kind: "local" | "firebase";
  /** Emits the full dataset on every change (including the initial load). */
  subscribe(listener: (data: Dataset) => void, onError?: (err: Error) => void): () => void;
  commit(ops: Op[]): Promise<void>;
  /** Called when a background write fails (e.g. permission denied). */
  onWriteError?: (err: Error) => void;
  /**
   * True once the data reflects the source of truth (always for local storage;
   * for Firestore, once every collection has been confirmed by the server).
   * One-time migrations wait for this so a stale cache can't overwrite real data.
   */
  readonly synced: boolean;
  /** Firestore only: writes that resolve once the server accepts them. Returns the ops that failed. */
  save?(ops: Op[]): Promise<Op[]>;
  /** Firestore only: the signed-in user. */
  readonly uid?: string;
  /** Optional: release resources. */
  dispose?(): void;
}
