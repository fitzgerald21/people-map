import {
  collection,
  doc,
  onSnapshot,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import type { CollectionName, Dataset, Op } from "../lib/types";
import type { Backend } from "./backend";
import { getFirebase } from "./firebase";

const COLLECTIONS: CollectionName[] = ["people", "relationships", "notes"];
const BATCH_LIMIT = 450;

/**
 * Firestore layout: users/{uid}/{people|relationships|notes}/{id}
 * Uses Firestore's persistent local cache, so reads are instant, writes are
 * reflected immediately (latency compensation) and the app works offline.
 */
export class FirebaseBackend implements Backend {
  kind = "firebase" as const;
  synced = false;
  private db: Firestore | undefined;
  private data: Dataset = { people: {}, relationships: {}, notes: {} };
  onWriteError?: (err: Error) => void;

  constructor(readonly uid: string) {}

  private async getDb() {
    this.db ??= (await getFirebase()).db;
    return this.db;
  }

  subscribe(listener: (d: Dataset) => void, onError?: (err: Error) => void) {
    let unsubs: Unsubscribe[] = [];
    let cancelled = false;
    const loaded = new Set<CollectionName>();
    const fromServer = new Set<CollectionName>();
    let scheduled = false;
    const emit = () => {
      if (loaded.size < COLLECTIONS.length || scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        listener(this.data);
      });
    };

    void this.getDb().then((db) => {
      if (cancelled) return;
      unsubs = COLLECTIONS.map((name) =>
        onSnapshot(
          collection(db, "users", this.uid, name),
          { includeMetadataChanges: true },
          (snap) => {
            const wasSynced = this.synced;
            if (!snap.metadata.fromCache) fromServer.add(name);
            this.synced = fromServer.size === COLLECTIONS.length;
            const changes = snap.docChanges();
            if (!changes.length && loaded.has(name)) {
              if (this.synced !== wasSynced) emit();
              return;
            }
            const next = { ...this.data[name] } as Record<string, unknown>;
            for (const change of changes) {
              if (change.type === "removed") delete next[change.doc.id];
              else next[change.doc.id] = { ...change.doc.data(), id: change.doc.id };
            }
            this.data = { ...this.data, [name]: next };
            loaded.add(name);
            emit();
          },
          (err) => onError?.(err),
        ),
      );
    }, (err: Error) => onError?.(err));

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }

  async commit(ops: Op[]) {
    const db = await this.getDb();
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + BATCH_LIMIT)) {
        const id = op.type === "put" ? op.doc.id : op.id;
        const ref = doc(db, "users", this.uid, op.collection, id);
        if (op.type === "put") batch.set(ref, op.doc);
        else batch.delete(ref);
      }
      // Don't await server ack: the local cache already reflects the write and
      // Firestore will sync when online. Surface failures though.
      batch.commit().catch((err: Error) => {
        console.error("Firestore write failed", err);
        this.onWriteError?.(err);
      });
    }
  }

  /**
   * Like commit, but resolves only once the server has accepted the writes. A rejected batch is
   * retried one doc at a time so a single bad doc can't sink the rest. Returns the ops that failed.
   */
  async save(ops: Op[]): Promise<Op[]> {
    const db = await this.getDb();
    const write = (chunk: Op[]) => {
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, "users", this.uid, op.collection, op.type === "put" ? op.doc.id : op.id);
        if (op.type === "put") batch.set(ref, op.doc);
        else batch.delete(ref);
      }
      return batch.commit();
    };
    const failed: Op[] = [];
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const chunk = ops.slice(i, i + BATCH_LIMIT);
      try {
        await write(chunk);
      } catch {
        for (const op of chunk) {
          try {
            await write([op]);
          } catch (err) {
            console.error("Firestore write failed", op, err);
            failed.push(op);
          }
        }
      }
    }
    return failed;
  }
}
