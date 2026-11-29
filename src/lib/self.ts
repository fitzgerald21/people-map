/**
 * The user ("You") is a real person in the map with the fixed id "me", so their
 * connections are ordinary relationships. Their spouse/partner forms the household
 * at the center of everything.
 */
import { isBirthday, isPartialDate } from "./dates";
import { newPerson, relationshipOp } from "./ops";
import { REL_DEFS, firstName, type Connection } from "./relationships";
import type { Dataset, Op, Person, RelType, Relationship } from "./types";

export const SELF_ID = "me";
export const DEFAULT_SELF_NAME = "Me";

export const isSelfId = (id: string | undefined) => id === SELF_ID;

export function selfPerson(data: Pick<Dataset, "people">): Person | undefined {
  return data.people[SELF_ID];
}

/** "You" for the user, the person's name otherwise. */
export function displayName(p: Pick<Person, "id" | "name">): string {
  return p.id === SELF_ID ? "You" : p.name;
}

/** Short name used inside sentences ("Alex's coworker", "you"). */
export function shortName(p: Pick<Person, "id" | "name">): string {
  return p.id === SELF_ID ? "you" : firstName(p.name);
}

/** The user's spouse (or, failing that, partner), if any. */
export function partnerOf(data: Dataset, conns?: Map<string, Connection[]>): Person | undefined {
  const mine = conns?.get(SELF_ID) ?? [];
  const pick = (t: RelType) => {
    if (conns) return mine.find((c) => c.role === t)?.person;
    const r = Object.values(data.relationships).find((r) => r.type === t && (r.a === SELF_ID || r.b === SELF_ID));
    return r ? data.people[r.a === SELF_ID ? r.b : r.a] : undefined;
  };
  return pick("spouse") ?? pick("partner");
}

// ---------------------------------------------------------------------------
// Describing someone relative to the household

export type Side = "self" | "partner" | "shared" | "mine" | "theirs" | "other" | "none";

export interface HouseholdRelation {
  side: Side;
  /** "Your friend · from college", "Alex's coworker", "Friend of you & Alex", "Sam's child" */
  text: string;
}

const CONTEXT_WORD = /^(from|at|through|via|in|since|met)\b/i;

function roleWord(c: Connection, viaSelf: boolean): { word: string; context?: string } {
  const label = c.rel.label?.trim();
  const base = REL_DEFS[c.role].label.toLowerCase();
  if (!label) return { word: base };
  // The user describes their own people in their own words ("wife", "college friend").
  if (viaSelf && !CONTEXT_WORD.test(label) && label.split(/\s+/).length <= 2) return { word: label.toLowerCase() };
  return { word: base, context: label };
}

export function householdRelation(
  personId: string,
  data: Dataset,
  conns: Map<string, Connection[]>,
  partner = partnerOf(data, conns),
): HouseholdRelation {
  if (personId === SELF_ID) return { side: "self", text: "You" };
  const mine = (conns.get(personId) ?? []).find((c) => c.person.id === SELF_ID);
  // `mine` is from this person's perspective; flip to "what they are to me".
  const toMe = mine ? (conns.get(SELF_ID) ?? []).find((c) => c.rel.id === mine.rel.id) : undefined;
  if (partner && personId === partner.id && toMe) {
    const w = roleWord(toMe, true);
    return { side: "partner", text: `Your ${w.word}` };
  }
  const toPartner = partner
    ? (conns.get(partner.id) ?? []).find((c) => c.person.id === personId)
    : undefined;
  const pName = partner ? firstName(partner.name) : "";

  if (toMe && toPartner) {
    const a = roleWord(toMe, true);
    const b = roleWord(toPartner, false);
    if (toMe.role === toPartner.role)
      return { side: "shared", text: `${cap(REL_DEFS[toMe.role].label)} of you & ${pName}${a.context ? ` · ${a.context}` : ""}` };
    return { side: "shared", text: `Your ${a.word} · ${pName}'s ${b.word}` };
  }
  if (toMe) {
    const a = roleWord(toMe, true);
    return { side: "mine", text: `Your ${a.word}${a.context ? ` · ${a.context}` : ""}` };
  }
  if (toPartner) {
    const b = roleWord(toPartner, false);
    return { side: "theirs", text: `${pName}'s ${b.word}${b.context ? ` · ${b.context}` : ""}` };
  }
  const first = conns.get(personId)?.[0];
  if (first) return { side: "other", text: `${cap(shortName(first.person))}'s ${REL_DEFS[first.role].label.toLowerCase()}`.replace(/^You's/, "Your") };
  if (data.people[personId]?.relationToMe) return { side: "mine", text: `Your ${data.people[personId]!.relationToMe!.toLowerCase()}` };
  return { side: "none", text: "" };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Migration: ensure the self person exists; convert legacy relationToMe text.

/** "Sister" -> X is sibling of me; "Mom" -> X is parent of me; etc. */
export function relationFromText(text: string): { type: RelType; label?: string } | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const has = (re: RegExp) => re.test(t);
  let type: RelType | null = null;
  if (has(/\b(wife|husband|spouse)\b/)) type = "spouse";
  else if (has(/\b(girlfriend|boyfriend|partner|fianc[eé]e?)\b/)) type = "partner";
  else if (has(/\bex\b/)) type = "ex";
  else if (has(/\b(in-law|in law|step|grand|aunt|uncle|cousin|niece|nephew|relative|family)/)) type = "relative";
  else if (has(/\b(mom|mother|mum|dad|father|parent)\b/)) type = "parent";
  else if (has(/\b(son|daughter|child|kid)\b/)) type = "child";
  else if (has(/\b(sister|brother|sibling)\b/)) type = "sibling";
  else if (has(/\b(boss|manager|supervisor)\b/)) type = "manager";
  else if (has(/\b(report|employee)\b/)) type = "report";
  else if (has(/\b(co-?worker|colleague|teammate)\b/)) type = "coworker";
  else if (has(/\broommate\b/)) type = "roommate";
  else if (has(/\bclassmate\b/)) type = "classmate";
  else if (has(/\bneighbou?r\b/)) type = "neighbor";
  else if (has(/\bmentee\b/)) type = "mentee";
  else if (has(/\bmentor\b/)) type = "mentor";
  else if (has(/\bacquaintance\b/)) type = "acquaintance";
  else if (has(/\bfriend\b/)) type = "friend";
  if (!type) return null;
  const plain = REL_DEFS[type].label.toLowerCase();
  return t === plain ? { type } : { type, label: t };
}

/**
 * Idempotent fix-ups to run whenever data loads:
 * - create the self person;
 * - turn legacy `relationToMe` text into relationships with the self person;
 * - give spouses/partners a wedding date (`since`) from a dated "got married" event.
 */
export function migrationOps(data: Dataset): Op[] {
  const ops: Op[] = [];
  let working = data;
  const emit = (op: Op) => {
    ops.push(op);
    working = applyOne(working, op);
  };

  if (!data.people[SELF_ID]) {
    const me = newPerson(DEFAULT_SELF_NAME, { isSelf: true });
    emit({ type: "put", collection: "people", doc: { ...me, id: SELF_ID } });
  }

  for (const p of Object.values(data.people)) {
    if (!p.relationToMe || p.id === SELF_ID) continue;
    const rel = relationFromText(p.relationToMe);
    if (!rel) continue;
    const op = relationshipOp(working, p.id, SELF_ID, rel.type, rel.label);
    if (op) emit(op);
    const { relationToMe: _drop, ...rest } = p;
    emit({ type: "put", collection: "people", doc: { ...rest, updatedAt: Date.now() } });
  }

  // Wedding dates: an event note like "Sam and Daniel got married" with a date.
  const couples = Object.values(working.relationships).filter((r) => (r.type === "spouse" || r.type === "partner") && !r.since);
  if (couples.length) {
    const weddings = Object.values(data.notes)
      .filter((n) => n.kind === "event" && n.date && isPartialDate(n.date) && /\b(married|wedding|wed)\b/i.test(n.body))
      .sort((a, b) => (b.date!.length - a.date!.length) || b.updatedAt - a.updatedAt); // most precise first
    for (const r of couples) {
      const w = weddings.find((n) => n.personIds.includes(r.a) && n.personIds.includes(r.b));
      if (w) emit({ type: "put", collection: "relationships", doc: { ...r, since: w.date! } satisfies Relationship });
    }
  }
  return ops;
}

function applyOne(d: Dataset, op: Op): Dataset {
  const coll = { ...(d[op.collection] as Record<string, unknown>) };
  if (op.type === "put") coll[op.doc.id] = op.doc;
  else delete coll[op.id];
  return { ...d, [op.collection]: coll };
}

/** Next anniversary for a full (YYYY-MM-DD) or month-day date. */
export function anniversaryKey(since: string | undefined): string | undefined {
  if (!since) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(since);
  if (!m) return undefined;
  const md = `--${m[2]}-${m[3]}`;
  return isBirthday(md) ? md : undefined;
}
