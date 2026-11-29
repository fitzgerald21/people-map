import type { Dataset, Op } from "../lib/types";

export interface Backend {
  kind: "local" | "firebase";
  /** Emits the full dataset on every change (including the initial load). */
  subscribe(listener: (data: Dataset) => void, onError?: (err: Error) => void): () => void;
  commit(ops: Op[]): Promise<void>;
  /** Called when a background write fails (e.g. permission denied). */
  onWriteError?: (err: Error) => void;
  /** Optional: release resources. */
  dispose?(): void;
}
