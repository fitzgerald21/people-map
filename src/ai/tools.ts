/**
 * The assistant's tools. Tool execution is pure: it takes the current dataset and
 * returns ops (+ a human-readable change list), so it can be unit tested and undone.
 */
import { formatPartialDate, isBirthday, isPartialDate, normalizeBirthday } from "../lib/dates";
import { applyOps, deletePersonOps, mergePeopleOps, newNote, newPerson, relationshipOp } from "../lib/ops";
import { REL_DEFS, REL_TYPES, buildConnectionIndex, isRelType, sameRelationship } from "../lib/relationships";
import { buildSearchIndex, search } from "../lib/search";
import type { Dataset, Fact, Op, Person, RelType } from "../lib/types";
import { kinshipMap } from "../lib/kinship";
import { SELF_ID, displayName } from "../lib/self";
import { clean, newId, uniq } from "../lib/util";

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const PERSON_FIELDS = {
  name: { type: "string", description: "Full name if known, otherwise first name." },
  nickname: { type: "string" },
  gender: {
    type: "string",
    enum: ["female", "male"],
    description: "Only when the user's words make it clear (wife, daughter, brother, mom, he/she). Used for labels like sister-in-law or nephew.",
  },
  deceased: { type: "boolean", description: "true when the person has passed away; false to undo a mistake." },
  death_date: { type: "string", description: "When they passed: YYYY, YYYY-MM or YYYY-MM-DD." },
  occupation: { type: "string", description: "Job title or what they do, e.g. 'Nurse', 'Software engineer'." },
  company: { type: "string" },
  location: { type: "string", description: "City / area they live in." },
  birthday: { type: "string", description: "YYYY-MM-DD, or --MM-DD if the year is unknown." },
  how_we_met: { type: "string", description: "The story of how the user knows/met them." },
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
      "Existing people are referenced by their id from the directory. The user is the person with id \"me\".",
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
                description:
                  "Optional context, e.g. 'from yoga', 'college roommates', 'cousin'. For links to the user, how the user would say it: 'wife', 'college friend', 'from work'.",
              },
              since: { type: "string", description: "When it began: YYYY, YYYY-MM or YYYY-MM-DD. For spouse: the wedding date." },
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
        update_notes: {
          type: "array",
          description: "Edit existing notes/events by id (from get_person). Only include what changes.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              body: { type: "string" },
              kind: { type: "string", enum: ["note", "event"] },
              date: { type: "string", description: "YYYY, YYYY-MM or YYYY-MM-DD; empty string clears it." },
              people: { type: "array", items: { type: "string" }, description: "Replaces who it's attached to (ids or refs)." },
            },
            required: ["id"],
          },
        },
        delete_notes: { type: "array", items: { type: "string" }, description: "Ids of notes/events to delete (duplicates, wrong info)." },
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
  | { kind: "connected"; aId: string; bId: string; aName: string; bName: string; type: RelType; since?: string }
  | { kind: "disconnected"; aName: string; bName: string }
  | { kind: "noted"; noteId: string; personIds: string[]; body: string; date?: string; noteKind: "note" | "event" }
  | { kind: "noteUpdated"; noteId: string; body: string; date?: string }
  | { kind: "noteDeleted"; body: string }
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
  gender: "gender",
  death_date: "deathDate",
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
    if (["me", "user", "you", "myself", "the user"].includes(lower) && working.people[SELF_ID]) return SELF_ID;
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
      if (field === "deathDate" && !isPartialDate(v)) {
        warnings.push(`Ignored invalid death_date "${v}" (use YYYY, YYYY-MM or YYYY-MM-DD).`);
        continue;
      }
      if (field === "gender") {
        v = v.toLowerCase();
        if (v !== "female" && v !== "male") continue;
      }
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
    if (typeof p.deceased === "boolean" && !!next.deceased !== p.deceased) {
      if (p.deceased) next.deceased = true;
      else {
        delete next.deceased;
        delete next.deathDate;
      }
      changed.push(p.deceased ? "passed away" : "not deceased");
    }
    if (next.deathDate && !next.deceased) next.deceased = true;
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
    let keep = resolve(m.keep);
    let remove = resolve(m.remove);
    if (remove === SELF_ID) [keep, remove] = [remove, keep]; // the user always survives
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
    if (id === SELF_ID) {
      warnings.push("The user can't be deleted.");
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
    let since = clean(r.since);
    if (since && !isPartialDate(since)) {
      warnings.push(`Ignored invalid since "${since}" (use YYYY, YYYY-MM or YYYY-MM-DD).`);
      since = undefined;
    }
    const op = relationshipOp(working, a, b, type, clean(r.label), since);
    if (!op) continue;
    emit(op);
    relsAdded++;
    changes.push({
      kind: "connected",
      aId: a,
      bId: b,
      aName: displayName(working.people[a]!),
      bName: displayName(working.people[b]!),
      type,
      ...(since ? { since } : {}),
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
      changes.push({ kind: "disconnected", aName: displayName(working.people[a]!), bName: displayName(working.people[b]!) });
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

  // 5) Edit / delete existing notes
  let notesChanged = 0;
  for (const raw of asArr(input.update_notes)) {
    const u = asObj(raw);
    const id = clean(u.id);
    const note = id ? working.notes[id] : undefined;
    if (!note) {
      warnings.push(`No note with id "${String(u.id)}" — call get_person to see note ids.`);
      continue;
    }
    const next = { ...note };
    const body = clean(u.body);
    if (body) next.body = body;
    if (u.kind === "event" || u.kind === "note") next.kind = u.kind;
    if (typeof u.date === "string") {
      const d = u.date.trim();
      if (!d) delete next.date;
      else if (isPartialDate(d)) next.date = d;
      else warnings.push(`Ignored invalid date "${d}".`);
    }
    if (Array.isArray(u.people)) {
      const ids = uniq(asArr(u.people).map(resolve).filter((x): x is string => !!x));
      if (ids.length) next.personIds = ids;
    }
    if (JSON.stringify(next) === JSON.stringify(note)) continue;
    next.updatedAt = Date.now();
    emit({ type: "put", collection: "notes", doc: next });
    notesChanged++;
    changes.push({ kind: "noteUpdated", noteId: next.id, body: next.body, date: next.date });
  }
  for (const id of asStrArr(input.delete_notes)) {
    const note = working.notes[id];
    if (!note) {
      warnings.push(`No note with id "${id}" to delete.`);
      continue;
    }
    emit({ type: "del", collection: "notes", id });
    notesChanged++;
    changes.push({ kind: "noteDeleted", body: note.body });
  }

  return {
    result: {
      ok: true,
      created,
      updated,
      relationships_added: relsAdded,
      notes_added: notesAdded,
      ...(notesChanged ? { notes_changed: notesChanged } : {}),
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
        ...(p.id === SELF_ID ? { is_user: true } : {}),
        nickname: p.nickname,
        gender: p.gender,
        ...(p.deceased ? { deceased: true, ...(p.deathDate ? { death_date: p.deathDate } : {}) } : {}),
        ...(p.relationToMe ? { relation_to_me: p.relationToMe } : {}),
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
          name: displayName(c.person),
          ...(c.rel.label ? { context: c.rel.label } : {}),
          ...(c.rel.since ? { since: c.rel.since } : {}),
        })),
        notes: notes
          .filter((n) => n.personIds.includes(id))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 30)
          .map((n) => ({
            id: n.id,
            kind: n.kind,
            body: n.body,
            ...(n.date ? { date: n.date } : {}),
            logged: new Date(n.createdAt).toISOString().slice(0, 10),
            with: n.personIds.filter((x) => x !== id).map((x) => (data.people[x] ? displayName(data.people[x]!) : x)),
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
  if (p.id === SELF_ID) parts.push("THE USER");
  const kin = kinshipMap(data).get(p.id);
  if (kin) parts.push(`user's ${kin.word}`);
  if (p.gender) parts.push(p.gender);
  if (p.deceased) parts.push(`deceased${p.deathDate ? ` ${p.deathDate}` : ""}`);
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
        .map(
          (x) =>
            `${REL_DEFS[x.role].label}: ${x.person.id === SELF_ID ? "the user" : x.person.name} [${x.person.id}]` +
            (x.rel.label ? ` (${x.rel.label})` : "") +
            (x.rel.since ? ` since ${x.rel.since}` : ""),
        )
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
      return (
        (c.bName === "You"
          ? `${c.aName} → your ${REL_DEFS[c.type].label.toLowerCase()}`
          : `${c.aName} → ${REL_DEFS[c.type].label.toLowerCase()} of ${c.bName}`) + (c.since ? ` (since ${formatPartialDate(c.since)})` : "")
      );
    case "disconnected":
      return `Disconnected ${c.aName} and ${c.bName}`;
    case "noted":
      return `${c.noteKind === "event" ? "Event" : "Note"}: ${c.body}${c.date ? ` (${formatPartialDate(c.date)})` : ""}`;
    case "noteUpdated":
      return `Edited note: ${c.body}${c.date ? ` (${formatPartialDate(c.date)})` : ""}`;
    case "noteDeleted":
      return `Deleted note: ${c.body}`;
    case "merged":
      return `Merged ${c.removedName} into ${c.name}`;
    case "deleted":
      return `Deleted ${c.name}`;
  }
}
