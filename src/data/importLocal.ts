import { toast, useToasts } from "../components/toastStore";
import { planImport } from "../lib/importPlan";
import type { Dataset } from "../lib/types";
import { plural } from "../lib/util";
import type { Backend } from "./backend";
import { hasLocalData, readLocalData } from "./localBackend";

/**
 * Copies what this browser saved in on-device mode into the signed-in account, once per account.
 * The on-device copy is never removed: it stays as a backup.
 */

const flagKey = (uid: string) => `pm:imported:${uid}`;

/** When this device's data was copied into the account, if it has been. */
export function importedAt(uid: string): number | undefined {
  try {
    return Number(localStorage.getItem(flagKey(uid))) || undefined;
  } catch {
    return undefined;
  }
}

export function needsImport(backend: Backend) {
  return backend.kind === "firebase" && !!backend.uid && hasLocalData() && !importedAt(backend.uid);
}

const running = new Map<string, Promise<void>>();

/** `cloud` must be server-confirmed account data, so newer edits there are kept. */
export function importLocal(backend: Backend, cloud: Dataset): Promise<void> {
  const { uid, save } = backend;
  if (!uid || !save) return Promise.resolve();
  const pending = running.get(uid);
  if (pending) return pending;

  const run = (async () => {
    const local = readLocalData();
    const people = plural(Object.keys(local.people).length, "person", "people");
    const ops = planImport(local, cloud);
    const progress = toast(`Saving ${people} from this device to your account…`, { duration: 10 * 60_000 });
    try {
      const failed = ops.length ? await save.call(backend, ops) : [];
      // Nothing got in (e.g. the account isn't allowed): try again next time instead of marking it done.
      if (ops.length && failed.length === ops.length) throw new Error(`the server refused all ${plural(ops.length, "item")}`);
      try {
        localStorage.setItem(flagKey(uid), String(Date.now()));
      } catch {
        /* storage unavailable */
      }
      if (failed.length) {
        toast(`Saved to your account, except ${plural(failed.length, "item")} that couldn't be saved. Everything is still on this device too.`, { tone: "error", duration: 20_000 });
      } else {
        toast(`All ${people} from this device are saved to your account. A copy stays on this device as a backup.`, { tone: "success", duration: 10_000 });
      }
    } catch (err) {
      console.error("Import failed", err);
      toast(`Couldn't save this device's data to your account yet: ${(err as Error).message}. It's still on this device; open the app again to retry.`, { tone: "error", duration: 20_000 });
    } finally {
      useToasts.getState().dismiss(progress);
    }
  })().finally(() => running.delete(uid));

  running.set(uid, run);
  return run;
}
