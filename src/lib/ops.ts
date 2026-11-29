import type { Dataset, Note, Op, Person, RelType, Relationship } from "./types";
import { canonicalize, sameRelationship } from "./relationships";
import { newId, uniq } from "./util";

/** Apply ops to a dataset immutably (only touched collections are copied). */
export function applyOps(data: Dataset, ops: Op[]): Dataset {
  if (ops.length === 0) return data;
  const next: Dataset = { ...data };
  const copied = new Set<string>();
  for (const op of ops) {
    if (!copied.has(op.collection)) {
      next[op.collection] = { ...next[op.collection] } as never;
      copied.add(op.collection);
    }
    const coll = next[op.collection] as Record<string, unknown>;
    if (op.type === "put") coll[op.doc.id] = op.doc;
    else delete coll[op.id];
  }
  return next;
}

/** Ops that undo `ops` when applied to the state *after* `ops`. Compute before applying. */
export function inverseOps(before: Dataset, ops: Op[]): Op[] {
  const inv: Op[] = [];
  const seen = new Set<string>();
  for (const op of ops) {
    const id = op.type === "put" ? op.doc.id : op.id;
    const key = `${op.collection}/${id}`;
    if (seen.has(key)) continue; // first state wins
    seen.add(key);
    const prev = (before[op.collection] as Record<string, Person | Relationship | Note>)[id];
    if (prev) inv.push({ type: "put", collection: op.collection, doc: prev } as Op);
    else inv.push({ type: "del", collection: op.collection, id });
  }
  return inv.reverse();
}

export function newPerson(name: string, fields: Partial<Person> = {}): Person {
  const now = Date.now();
  return {
    id: newId("p_"),
    name: name.trim(),
    tags: [],
    facts: [],
    ...fields,
    createdAt: now,
    updatedAt: now,
  };
}

export function newNote(personIds: string[], body: string, fields: Partial<Note> = {}): Note {
  const now = Date.now();
  return {
    id: newId("n_"),
    personIds: uniq(personIds),
    body: body.trim(),
    kind: "note",
    ...fields,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Returns the op to create a relationship, or to update the label/since of an
 * equivalent existing one; null if nothing would change.
 */
export function relationshipOp(
  data: Dataset,
  a: string,
  b: string,
  type: RelType,
  label?: string,
  since?: string,
): Op | null {
  if (a === b) return null;
  const c = canonicalize(a, b, type);
  const existing = Object.values(data.relationships).find((r) => sameRelationship(r, c));
  if (existing) {
    const next = { ...existing };
    if (label && label !== existing.label) next.label = label;
    if (since && since !== existing.since) next.since = since;
    if (next.label === existing.label && next.since === existing.since) return null;
    return { type: "put", collection: "relationships", doc: next };
  }
  const rel: Relationship = { id: newId("r_"), ...c, createdAt: Date.now() };
  if (label) rel.label = label;
  if (since) rel.since = since;
  return { type: "put", collection: "relationships", doc: rel };
}

/** Delete a person and everything that only makes sense with them. */
export function deletePersonOps(data: Dataset, personId: string): Op[] {
  if (personId === "me") return []; // the user can't be deleted
  const ops: Op[] = [{ type: "del", collection: "people", id: personId }];
  for (const r of Object.values(data.relationships)) {
    if (r.a === personId || r.b === personId) ops.push({ type: "del", collection: "relationships", id: r.id });
  }
  for (const n of Object.values(data.notes)) {
    if (!n.personIds.includes(personId)) continue;
    const rest = n.personIds.filter((id) => id !== personId);
    if (rest.length === 0) ops.push({ type: "del", collection: "notes", id: n.id });
    else ops.push({ type: "put", collection: "notes", doc: { ...n, personIds: rest, updatedAt: Date.now() } });
  }
  return ops;
}

/** Merge `fromId` into `intoId`: combine fields, move connections and notes, delete the duplicate. */
export function mergePeopleOps(data: Dataset, intoId: string, fromId: string): Op[] {
  // The user (id "me") always survives a merge.
  if (fromId === "me") [intoId, fromId] = [fromId, intoId];
  const into = data.people[intoId];
  const from = data.people[fromId];
  if (!into || !from || intoId === fromId) return [];
  const merged: Person = { ...into, updatedAt: Date.now() };
  const scalar = ["nickname", "relationToMe", "occupation", "company", "location", "birthday", "howWeMet", "email", "phone"] as const;
  for (const k of scalar) if (!merged[k] && from[k]) merged[k] = from[k];
  if (from.about) merged.about = merged.about ? `${merged.about}\n\n${from.about}` : from.about;
  merged.tags = uniq([...into.tags, ...from.tags]);
  const labels = new Set(into.facts.map((f) => f.label.toLowerCase()));
  merged.facts = [...into.facts, ...from.facts.filter((f) => !labels.has(f.label.toLowerCase()))];
  merged.favorite = into.favorite || from.favorite;
  if (from.name !== into.name && !merged.nickname && from.name.split(" ")[0] !== into.name.split(" ")[0]) {
    merged.nickname = from.name;
  }

  const ops: Op[] = [{ type: "put", collection: "people", doc: merged }];
  let working = data;
  for (const r of Object.values(data.relationships)) {
    if (r.a !== fromId && r.b !== fromId) continue;
    ops.push({ type: "del", collection: "relationships", id: r.id });
    const a = r.a === fromId ? intoId : r.a;
    const b = r.b === fromId ? intoId : r.b;
    working = applyOps(working, [{ type: "del", collection: "relationships", id: r.id }]);
    const op = relationshipOp(working, a, b, r.type, r.label, r.since);
    if (op) {
      ops.push(op);
      working = applyOps(working, [op]);
    }
  }
  for (const n of Object.values(data.notes)) {
    if (!n.personIds.includes(fromId)) continue;
    const ids = uniq(n.personIds.map((id) => (id === fromId ? intoId : id)));
    ops.push({ type: "put", collection: "notes", doc: { ...n, personIds: ids, updatedAt: Date.now() } });
  }
  ops.push({ type: "del", collection: "people", id: fromId });
  return ops;
}
