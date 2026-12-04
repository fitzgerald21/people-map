import { DEFAULT_SELF_NAME, SELF_ID } from "./self";
import type { Dataset, Op, Person } from "./types";

/** Local docs as put ops, with the defaults the Firestore rules require. Skips docs that can't be valid. */
export function datasetToOps(d: Partial<Dataset>): Op[] {
  const ops: Op[] = [];
  for (const doc of Object.values(d.people ?? {})) if (doc?.id && doc.name) ops.push({ type: "put", collection: "people", doc: { ...doc, tags: doc.tags ?? [], facts: doc.facts ?? [] } });
  for (const doc of Object.values(d.relationships ?? {})) if (doc?.id && doc.a && doc.b && doc.type) ops.push({ type: "put", collection: "relationships", doc });
  for (const doc of Object.values(d.notes ?? {})) if (doc?.id && doc.body && Array.isArray(doc.personIds)) ops.push({ type: "put", collection: "notes", doc: { ...doc, kind: doc.kind ?? "note" } });
  return ops;
}

/** The "Me" person the app creates on its own in an empty account, before anyone has edited it. */
function isPlaceholderSelf(p: Person) {
  return p.id === SELF_ID && p.name === DEFAULT_SELF_NAME && !p.about && !p.tags?.length && !p.facts?.length;
}

const editedAt = (doc: { createdAt?: number; updatedAt?: number }) => doc.updatedAt ?? doc.createdAt ?? 0;

/**
 * Writes that copy this device's data into an account without losing anything already there:
 * a local doc is skipped only when the account has a newer edit of it. The auto-created "Me" never wins over a real one.
 */
export function planImport(local: Dataset, cloud: Dataset): Op[] {
  return datasetToOps(local).filter((op) => {
    if (op.type !== "put") return false;
    const existing = cloud[op.collection][op.doc.id];
    if (!existing) return true;
    if (op.collection === "people" && isPlaceholderSelf(op.doc)) return false;
    if (op.collection === "people" && isPlaceholderSelf(existing as Person)) return true;
    return editedAt(op.doc) >= editedAt(existing);
  });
}
