/**
 * The assistant's tools. Tool execution is pure: it takes the current dataset and
 * returns ops (+ a human-readable change list), so it can be unit tested and undone.
 */
import { formatPartialDate, isBirthday, isPartialDate, normalizeBirthday } from "../lib/dates";
import { applyOps, deletePersonOps, mergePeopleOps, newNote, newPerson, relationshipOp } from "../lib/ops";
import { REL_DEFS, REL_TYPES, buildConnectionIndex, isRelType, sameRelationship } from "../lib/relationships";
import { buildSearchIndex, search } from "../lib/search";
import type { Dataset, Fact, Op, Person, RelType } from "../lib/types";
import { clean, newId, uniq } from "../lib/util";

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const PERSON_FIELDS = {
  name: { type: "string", description: "Full name if known, otherwise first name." },
  nickname: { type: "string" },
  relation_to_me: {
    type: "string",
    description: "How this person relates to the USER, e.g. 'Sister', 'Coworker', 'College friend', 'Neighbor'.",
  },
  occupation: { type: "string", description: "Job title or what they do, e.g. 'Nurse', 'Software engineer'." },
  company: { type: "string" },
  location: { type: "string", description: "City / area they live in." },
  birthday: { type: "string", description: "YYYY-MM-DD, or --MM-DD if the year is unknown." },
  how_we_met: { type: "string", description: "How the user knows/met them." },
  email: { type: "string" },
  phone: { type: "string" },
  about: { type: "string", description: "Short summary of who they are. Replaces the existing summary." },
  tags: {
    type: "array",
    items: { type: "string" },
    description: "Groups/communities to ADD, e.g. 'Yoga', 'Work', 'Church', 'Family'. Title Case.",
  },
  remove_tags: { type: "array", items: { type: "string" } },
  facts: {
    type: "array",
    description: "Stable facts to add or update (matched by label), e.g. {label:'Favorite drink', value:'Oat latte'}.",
    items: {
      type: "object",
      properties: { label: { type: "string" }, value: { type: "string" } },
      required: ["label", "value"],
    },
  },
  remove_facts: { type: "array", items: { type: "string" }, description: "Fact labels to remove." },
  clear_fields: {
    type: "array",
    items: { type: "string" },
    description: "Field names to clear, e.g. ['company'] when they left their job.",
  },
};

export const TOOLS: ToolDef[] = [
  {
    name: "save_changes",
    description:
      "Create/update people, connect them, and log notes/events — all in one atomic call. " +
      "New people get a short `ref` handle (e.g. 'sally') that relationships and notes in the same call can use. " +
      "Existing people are referenced by their id from the directory.",
    input_schema: {
      type: "object",
      properties: {
        people: {
          type: "array",
          description: "People to create (omit id, give ref) or update (give id; only include fields that change).",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Existing person's id. Omit to create a new person." },
              ref: { type: "string", description: "Handle for a NEW person, used elsewhere in this call." },
              ...PERSON_FIELDS,
            },
          },
        },
        relationships: {
          type: "array",
          description:
            "Connections between two people. Read as: `from` is <type> of `to`. " +
            "E.g. Jack is Sally's son -> {from: jack, to: sally, type: 'child'}.",
          items: {
            type: "object",
            properties: {
              from: { type: "string", description: "id or ref" },
              to: { type: "string", description: "id or ref" },
              type: { type: "string", enum: REL_TYPES },
              label: {
                type: "string",
                description: "Optional context, e.g. 'from yoga', 'college roommates', 'cousin', 'fiancé'.",
              },
            },
            required: ["from", "to", "type"],
          },
        },
        remove_relationships: {
          type: "array",
          items: {
            type: "object",
            properties: {
              from: { type: "string" },
              to: { type: "string" },
              type: { type: "string", enum: REL_TYPES, description: "Omit to remove every connection between them." },
            },
            required: ["from", "to"],
          },
        },
        notes: {
          type: "array",
          description:
            "Things to remember, attached to every person involved. Use kind 'event' for plans/happenings (with a date if known).",
          items: {
            type: "object",
            properties: {
              people: { type: "array", items: { type: "string" }, description: "ids or refs" },
              body: { type: "string", description: "Concise, self-contained note in third person." },
              kind: { type: "string", enum: ["note", "event"] },
              date: { type: "string", description: "YYYY, YYYY-MM or YYYY-MM-DD." },
            },
            required: ["people", "body"],
          },
        },
        merge_people: {
          type: "array",
          description: "Merge duplicates: `remove` is folded into `keep` (connections and notes move over).",
          items: {
            type: "object",
            properties: { keep: { type: "string" }, remove: { type: "string" } },
            required: ["keep", "remove"],
          },
        },
        delete_people: {
          type: "array",
          items: { type: "string" },
          description: "Ids of people to delete. Only when the user explicitly asks.",
        },
      },
    },
  },
  {
    name: "search_people",
    description: "Search people by name, nickname, job, tag, fact, note text, or a related person's name.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "get_person",
    description: "Full details for people: all fields, facts, connections and notes/events.",
    input_schema: {
      type: "object",
      properties: { ids: { type: "array", items: { type: "string" } } },
      required: ["ids"],
    },
  },
];

// ---------------------------------------------------------------------------

export type Change =
  | { kind: "created"; personId: string; name: string }
  | { kind: "updated"; personId: string; name: string; fields: string[] }
  | { kind: "connected"; aId: string; bId: string; aName: string; bName: string; type: RelType }
  | { kind: "disconnected"; aName: string; bName: string }
  | { kind: "noted"; noteId: string; personIds: string[]; body: string; date?: string; noteKind: "note" | "event" }
  | { kind: "merged"; personId: string; name: string; removedName: string }
  | { kind: "deleted"; name: string };

export interface ToolOutcome {
  /** JSON-serializable result returned to the model */
  result: unknown;
  isError?: boolean;
  ops: Op[];
  changes: Change[];
}

type Obj = Record<string, unknown>;
const asObj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const asArr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const asStrArr = (x: unknown): string[] =>
  asArr(x)
    .map((v) => clean(v))
    .filter((v): v is string => !!v);

const FIELD_MAP: Record<string, keyof Person> = {
  name: "name",
  nickname: "nickname",
  relation_to_me: "relationToMe",
  occupation: "occupation",
  company: "company",
  location: "location",
  birthday: "birthday",
  how_we_met: "howWeMet",
  email: "email",
  phone: "phone",
  about: "about",
};

const FIELD_LABELS: Partial<Record<keyof Person, string>> = {
  relationToMe: "relation to you",
  howWeMet: "how you met",
};

function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function executeTool(data: Dataset, name: string, input: unknown, now = new Date()): ToolOutcome {
  try {
    switch (name) {
      case "save_changes":
        return saveChanges(data, asObj(input), now);
      case "search_people":
        return { result: searchPeople(data, String(asObj(input).query ?? "")), ops: [], changes: [] };
      case "get_person":
        return { result: getPeople(data, asObj(input)), ops: [], changes: [] };
      default:
        return { result: { error: `Unknown tool ${name}` }, isError: true, ops: [], changes: [] };
    }
  } catch (err) {
    return { result: { error: err instanceof Error ? err.message : String(err) }, isError: true, ops: [], changes: [] };
  }
}

export function saveChanges(data: Dataset, input: Obj, _now = new Date()): ToolOutcome {
  let working = data;
  const ops: Op[] = [];
  const changes: Change[] = [];
  const warnings: string[] = [];
  const created: Array<{ ref?: string; id: string; name: string }> = [];
  const updated: Array<{ id: string; name: string }> = [];
  const refs = new Map<string, string>();

  const emit = (op: Op | Op[]) => {
    const list = Array.isArray(op) ? op : [op];
    ops.push(...list);
    working = applyOps(working, list);
  };

  const resolve = (x: unknown): string | undefined => {
    const k = clean(x);
    if (!k) return undefined;
    const byRef = refs.get(k.toLowerCase());
    if (byRef) return byRef;
    if (working.people[k]) return k;
    const lower = k.toLowerCase();
    const exact = Object.values(working.people).filter((p) => p.name.toLowerCase() === lower);
    if (exact.length === 1) return exact[0]!.id;
    return undefined;
  };

  // 1) People
  for (const raw of asArr(input.people)) {
    const p = asObj(raw);
    const id = clean(p.id);
    const ref = clean(p.ref);
    const existing = id ? working.people[id] : undefined;
    if (id && !existing && !clean(p.name)) {
      warnings.push(`No person with id "${id}" — skipped.`);
      continue;
    }
    const base: Person = existing ?? newPerson(clean(p.name) ?? "");
    if (!base.name) {
      warnings.push(`A new person needs a name (ref "${ref ?? "?"}") — skipped.`);
      continue;
    }
    const next: Person = { ...base, tags: [...base.tags], facts: [...base.facts] };
    const changed: string[] = [];

    for (const [key, field] of Object.entries(FIELD_MAP)) {
      let v = clean(p[key]);
      if (v === undefined) continue;
      if (field === "birthday") {
        const b = normalizeBirthday(v);
        if (!b) {
          warnings.push(`Ignored invalid birthday "${v}" (use YYYY-MM-DD or --MM-DD).`);
          continue;
        }
        v = b;
      }
      if (next[field] !== v) {
        (next as unknown as Obj)[field] = v;
        changed.push(FIELD_LABELS[field] ?? field);
      }
    }
    for (const key of asStrArr(p.clear_fields)) {
      const field = FIELD_MAP[key] ?? (Object.values(FIELD_MAP).includes(key as keyof Person) ? (key as keyof Person) : undefined);
      if (!field || field === "name") continue;
      if (next[field] !== undefined) {
        delete (next as unknown as Obj)[field];
        changed.push(`cleared ${FIELD_LABELS[field] ?? field}`);
      }
    }
    const addTags = asStrArr(p.tags).map(titleCase);
    const removeTags = new Set(asStrArr(p.remove_tags).map((t) => t.toLowerCase()));
    const tagsBefore = next.tags.join("|");
    next.tags = uniq([...next.tags.filter((t) => !removeTags.has(t.toLowerCase())), ...addTags]).filter(
      (t, i, arr) => arr.findIndex((u) => u.toLowerCase() === t.toLowerCase()) === i,
    );
    if (next.tags.join("|") !== tagsBefore) changed.push("tags");

    const removeFacts = new Set(asStrArr(p.remove_facts).map((l) => l.toLowerCase()));
    let factsChanged = false;
    if (removeFacts.size) {
      const before = next.facts.length;
      next.facts = next.facts.filter((f) => !removeFacts.has(f.label.toLowerCase()));
      factsChanged ||= before !== next.facts.length;
    }
    for (const f of asArr(p.facts)) {
      const fo = asObj(f);
      const label = clean(fo.label);
      const value = clean(fo.value);
      if (!label || !value) continue;
      const i = next.facts.findIndex((x) => x.label.toLowerCase() === label.toLowerCase());
      if (i >= 0) {
        if (next.facts[i]!.value !== value) {
          next.facts[i] = { ...next.facts[i]!, value };
          factsChanged = true;
        }
      } else {
        next.facts.push({ id: newId("f_"), label: label.charAt(0).toUpperCase() + label.slice(1), value } as Fact);
        factsChanged = true;
      }
    }
    if (factsChanged) changed.push("facts");

    if (existing) {
      if (changed.length) {
        next.updatedAt = Date.now();
        emit({ type: "put", collection: "people", doc: next });
        changes.push({ kind: "updated", personId: next.id, name: next.name, fields: changed });
        updated.push({ id: next.id, name: next.name });
      }
      if (ref) refs.set(ref.toLowerCase(), next.id);
    } else {
      const twin = Object.values(working.people).find((x) => x.name.toLowerCase() === next.name.toLowerCase());
      if (twin) {
        warnings.push(
          `Another person named "${twin.name}" already exists [${twin.id}]. If they're the same person, merge them (keep the existing one).`,
        );
      }
      emit({ type: "put", collection: "people", doc: next });
      changes.push({ kind: "created", personId: next.id, name: next.name });
      created.push({ ref, id: next.id, name: next.name });
      if (ref) refs.set(ref.toLowerCase(), next.id);
      if (id) refs.set(id.toLowerCase(), next.id); // model used a made-up id as a handle
    }
  }

  // 2) Merges and deletes
  for (const raw of asArr(input.merge_people)) {
    const m = asObj(raw);
    const keep = resolve(m.keep);
    const remove = resolve(m.remove);
    if (!keep || !remove || keep === remove) {
      warnings.push(`Couldn't merge ${String(m.remove)} into ${String(m.keep)}.`);
      continue;
    }
    const removedName = working.people[remove]!.name;
    emit(mergePeopleOps(working, keep, remove));
    refs.set(String(m.remove).toLowerCase(), keep);
    changes.push({ kind: "merged", personId: keep, name: working.people[keep]!.name, removedName });
  }
  for (const raw of asStrArr(input.delete_people)) {
    const id = resolve(raw);
    if (!id) {
      warnings.push(`No person "${raw}" to delete.`);
      continue;
    }
    const name = working.people[id]!.name;
    emit(deletePersonOps(working, id));
    changes.push({ kind: "deleted", name });
  }

  // 3) Relationships
  let relsAdded = 0;
  for (const raw of asArr(input.relationships)) {
    const r = asObj(raw);
    const a = resolve(r.from);
    const b = resolve(r.to);
    const type = isRelType(r.type) ? r.type : undefined;
    if (!a || !b) {
      warnings.push(`Unknown person in relationship ${String(r.from)} -> ${String(r.to)}; use an id or a ref from this call.`);
      continue;
    }
    if (!type) {
      warnings.push(`Unknown relationship type "${String(r.type)}".`);
      continue;
    }
    const op = relationshipOp(working, a, b, type, clean(r.label));
    if (!op) continue;
    emit(op);
    relsAdded++;
    changes.push({
      kind: "connected",
      aId: a,
      bId: b,
      aName: working.people[a]!.name,
      bName: working.people[b]!.name,
      type,
    });
  }
  for (const raw of asArr(input.remove_relationships)) {
    const r = asObj(raw);
    const a = resolve(r.from);
    const b = resolve(r.to);
    if (!a || !b) continue;
    const type = isRelType(r.type) ? r.type : undefined;
    const matches = Object.values(working.relationships).filter(
      (rel) =>
        ((rel.a === a && rel.b === b) || (rel.a === b && rel.b === a)) &&
        (!type || sameRelationship(rel, { a, b, type })),
    );
    for (const m of matches) emit({ type: "del", collection: "relationships", id: m.id });
    if (matches.length)
      changes.push({ kind: "disconnected", aName: working.people[a]!.name, bName: working.people[b]!.name });
  }

  // 4) Notes
  let notesAdded = 0;
  for (const raw of asArr(input.notes)) {
    const n = asObj(raw);
    const body = clean(n.body);
    if (!body) continue;
    const ids = uniq(asArr(n.people).map(resolve).filter((x): x is string => !!x));
    if (ids.length === 0) {
      warnings.push(`Note "${body.slice(0, 40)}…" has no known people — skipped.`);
      continue;
    }
    let date = clean(n.date);
    if (date && !isPartialDate(date)) {
      warnings.push(`Ignored invalid date "${date}" (use YYYY, YYYY-MM or YYYY-MM-DD).`);
      date = undefined;
    }
    const kind = n.kind === "event" ? "event" : "note";
    const note = newNote(ids, body, { kind, source: "ai", ...(date ? { date } : {}) });
    emit({ type: "put", collection: "notes", doc: note });
    notesAdded++;
    changes.push({ kind: "noted", noteId: note.id, personIds: ids, body, date, noteKind: kind });
  }

  return {
    result: {
      ok: true,
      created,
      updated,
      relationships_added: relsAdded,
      notes_added: notesAdded,
      ...(warnings.length ? { warnings } : {}),
    },
    ops,
    changes,
  };
}

function searchPeople(data: Dataset, query: string) {
  const conns = buildConnectionIndex(data);
  const results = search(buildSearchIndex(data, conns), query, 10);
  return {
    results: results.map((r) => ({
      id: r.person.id,
      name: r.person.name,
      summary: personLine(data, r.person, conns),
      ...(r.reason ? { matched: r.reason } : {}),
    })),
  };
}

function getPeople(data: Dataset, input: Obj) {
  const ids = asStrArr(input.ids ?? (input.id ? [input.id] : []));
  const conns = buildConnectionIndex(data);
  const notes = Object.values(data.notes);
  return {
    people: ids.map((id) => {
      const p = data.people[id];
      if (!p) return { id, error: "not found" };
      return {
        id: p.id,
        name: p.name,
        nickname: p.nickname,
        relation_to_me: p.relationToMe,
        occupation: p.occupation,
        company: p.company,
        location: p.location,
        birthday: p.birthday,
        how_we_met: p.howWeMet,
        email: p.email,
        phone: p.phone,
        about: p.about,
        tags: p.tags,
        facts: p.facts.map((f) => ({ label: f.label, value: f.value })),
        connections: (conns.get(id) ?? []).map((c) => ({
          role: REL_DEFS[c.role].label,
          id: c.person.id,
          name: c.person.name,
          ...(c.rel.label ? { context: c.rel.label } : {}),
        })),
        notes: notes
          .filter((n) => n.personIds.includes(id))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 30)
          .map((n) => ({
            kind: n.kind,
            body: n.body,
            ...(n.date ? { date: n.date } : {}),
            logged: new Date(n.createdAt).toISOString().slice(0, 10),
            with: n.personIds.filter((x) => x !== id).map((x) => data.people[x]?.name ?? x),
          })),
      };
    }),
  };
}

/** One-line description used in the directory and search results. */
export function personLine(
  data: Dataset,
  p: Person,
  conns = buildConnectionIndex(data),
  opts: { facts?: boolean } = {},
): string {
  const parts: string[] = [];
  if (p.nickname) parts.push(`aka ${p.nickname}`);
  if (p.relationToMe) parts.push(`your ${p.relationToMe.toLowerCase()}`);
  const job = [p.occupation, p.company && `@ ${p.company}`].filter(Boolean).join(" ");
  if (job) parts.push(job);
  if (p.location) parts.push(p.location);
  if (p.tags.length) parts.push(`tags: ${p.tags.join(", ")}`);
  if (p.birthday && isBirthday(p.birthday)) parts.push(`bday ${p.birthday}`);
  const c = conns.get(p.id) ?? [];
  if (c.length) {
    parts.push(
      c
        .slice(0, 8)
        .map((x) => `${REL_DEFS[x.role].label}: ${x.person.name} [${x.person.id}]`)
        .join("; ") + (c.length > 8 ? `; +${c.length - 8} more` : ""),
    );
  }
  if (opts.facts && p.facts.length) {
    parts.push(
      p.facts
        .slice(0, 6)
        .map((f) => `${f.label}: ${f.value}`)
        .join("; "),
    );
  }
  return parts.join(" | ");
}

/** Human summary of a change for the UI. */
export function describeChange(c: Change): string {
  switch (c.kind) {
    case "created":
      return `Added ${c.name}`;
    case "updated":
      return `Updated ${c.name} (${c.fields.join(", ")})`;
    case "connected":
      return `${c.aName} → ${REL_DEFS[c.type].label.toLowerCase()} of ${c.bName}`;
    case "disconnected":
      return `Disconnected ${c.aName} and ${c.bName}`;
    case "noted":
      return `${c.noteKind === "event" ? "Event" : "Note"}: ${c.body}${c.date ? ` (${formatPartialDate(c.date)})` : ""}`;
    case "merged":
      return `Merged ${c.removedName} into ${c.name}`;
    case "deleted":
      return `Deleted ${c.name}`;
  }
}
