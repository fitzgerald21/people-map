/**
 * The user ("You") is a real person in the map with the fixed id "me", so their
 * connections are ordinary relationships. Their spouse/partner forms the household
 * at the center of everything.
 */
import { isBirthday, isPartialDate } from "./dates";
import { newPerson, relationshipOp } from "./ops";
import { REL_DEFS, firstName, type Connection } from "./relationships";
import { kinWord, kinshipMap } from "./kinship";
import type { Dataset, Op, Person, RelType, Relationship } from "./types";

const FAMILY_TYPES = new Set<RelType>(["spouse", "partner", "parent", "child", "sibling"]);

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

/** Labels that name a role ("wife", "college friend", "boss") rather than give context ("from yoga", "Vopak"). */
const ROLE_NOUN =
  /\b(friends?|bff|wife|husband|spouse|partner|girlfriend|boyfriend|fianc[eé]e?|mom|mother|dad|father|parent|son|daughter|child|kid|sister|brother|sibling|cousin|aunt|uncle|niece|nephew|grand\w*|in-law|step\w*|boss|manager|roommate|neighbou?r|classmate|mentor|mentee|coworker|colleague|teammate|ex|godparent|godmother|godfather|godson|goddaughter)\b/i;

function roleWord(c: Connection, viaSelf: boolean, gender?: Person["gender"]): { word: string; context?: string } {
  const label = c.rel.label?.trim();
  const family = ({ spouse: "spouse", partner: "partner", parent: "parent", child: "child", sibling: "sibling" } as Record<string, string>)[c.role];
  const base = family ? kinWord(family, gender) : REL_DEFS[c.role].label.toLowerCase();
  if (!label) return { word: base };
  // The user describes their own people in their own words ("wife", "college friend").
  if (viaSelf && ROLE_NOUN.test(label) && !/[,;]/.test(label) && label.split(/\s+/).length <= 3) return { word: label.toLowerCase() };
  return { word: base, context: label };
}

export function householdRelation(
  personId: string,
  data: Dataset,
  conns: Map<string, Connection[]>,
  partner = partnerOf(data, conns),
): HouseholdRelation {
  const r = relationInner(personId, data, conns, partner);
  // "Your late grandpa", "Sam's late dad"
  if (data.people[personId]?.deceased && r.text) r.text = r.text.replace(/^(Your |.+?'s )(?!late )/, "$1late ");
  return r;
}

/** "1938–2019", "d. 2019" or "" — for people who have passed away. */
export function lifeYears(p: Pick<Person, "birthday" | "deceased" | "deathDate">): string {
  if (!p.deceased) return "";
  const born = p.birthday && /^\d{4}/.test(p.birthday) ? p.birthday.slice(0, 4) : "";
  const died = p.deathDate?.slice(0, 4) ?? "";
  if (born && died) return `${born}–${died}`;
  if (died) return `d. ${died}`;
  return "Passed away";
}

function relationInner(personId: string, data: Dataset, conns: Map<string, Connection[]>, partner: Person | undefined): HouseholdRelation {
  if (personId === SELF_ID) return { side: "self", text: "You" };
  const person = data.people[personId];
  const mine = (conns.get(personId) ?? []).find((c) => c.person.id === SELF_ID);
  // `mine` is from this person's perspective; flip to "what they are to me".
  const toMe = mine ? (conns.get(SELF_ID) ?? []).find((c) => c.rel.id === mine.rel.id) : undefined;
  const kin = kinshipMap(data).get(personId);
  // The user's own word for a direct family link ("wife") beats a neutral term ("spouse").
  const label = toMe?.rel.label?.trim();
  const ownWord = toMe && FAMILY_TYPES.has(toMe.role) && label && ROLE_NOUN.test(label) && !/[,;]/.test(label) && (!person?.gender || /half|step/i.test(label)) ? label.toLowerCase() : undefined;
  if (partner && personId === partner.id) return { side: "partner", text: `Your ${ownWord ?? kin?.word ?? (toMe ? roleWord(toMe, true, person?.gender).word : "partner")}` };
  // Family: "Your dad", "Your sister-in-law", "Your nephew".
  if (ownWord) return { side: "mine", text: `Your ${ownWord}` };
  if (kin) {
    const extra = toMe && !FAMILY_TYPES.has(toMe.role) ? ` · ${roleWord(toMe, true).word}` : "";
    return { side: toMe || !kin.key.endsWith("InLaw") ? "mine" : "theirs", text: `Your ${kin.word}${extra}` };
  }
  if (partner && personId === partner.id && toMe) {
    const w = roleWord(toMe, true);
    return { side: "partner", text: `Your ${w.word}` };
  }
  const toPartner = partner
    ? (conns.get(partner.id) ?? []).find((c) => c.person.id === personId)
    : undefined;
  const pName = partner ? firstName(partner.name) : "";

  if (toMe && toPartner) {
    const a = roleWord(toMe, true, person?.gender);
    const b = roleWord(toPartner, false, person?.gender);
    if (toMe.role === toPartner.role)
      return { side: "shared", text: `${cap(REL_DEFS[toMe.role].label)} of you & ${pName}${a.context ? ` · ${a.context}` : ""}` };
    return { side: "shared", text: `Your ${a.word} · ${pName}'s ${b.word}` };
  }
  if (toMe) {
    // Several links ("coworker" + "friend") read as "Your coworker & friend".
    const all = (conns.get(SELF_ID) ?? []).filter((c) => c.person.id === personId).map((c) => roleWord(c, true, person?.gender));
    const words = [...new Set(all.map((a) => a.word))];
    const context = all.find((a) => a.context)?.context;
    return { side: "mine", text: `Your ${words.join(" & ")}${context ? ` · ${context}` : ""}` };
  }
  if (toPartner) {
    const b = roleWord(toPartner, false, person?.gender);
    return { side: "theirs", text: `${pName}'s ${b.word}${b.context ? ` · ${b.context}` : ""}` };
  }
  const links = conns.get(personId) ?? [];
  // Someone's kid: name both parents ("John & Sonia's son"), not just whichever link came first.
  const parents = [...new Map(links.filter((c) => c.role === "parent").map((c) => [c.person.id, c.person])).values()];
  if (parents.length) {
    const names = parents.slice(0, 2).map((p) => (p.id === SELF_ID ? "Your" : cap(shortName(p))));
    const who = names.length === 2 ? `${names[0]} & ${names[1]}'s` : names[0] === "Your" ? "Your" : `${names[0]}'s`;
    return { side: "other", text: `${who} ${kinWord("child", person?.gender)}` };
  }
  // Otherwise the closest link: family first, then everyone else.
  const RANK: Record<string, number> = { spouse: 0, partner: 1, child: 2, sibling: 3, ex: 4, relative: 5 };
  const first = [...links].sort((a, b) => (RANK[a.role] ?? 9) - (RANK[b.role] ?? 9))[0];
  if (first) {
    // c.role is the other person's role; describe this person relative to them.
    const mineRole = REL_DEFS[first.role].inverse;
    const fam = ({ spouse: "spouse", partner: "partner", parent: "parent", child: "child", sibling: "sibling" } as Record<string, string>)[mineRole];
    const word = fam ? kinWord(fam, person?.gender) : REL_DEFS[mineRole].label.toLowerCase();
    return { side: "other", text: `${cap(shortName(first.person))}'s ${word}`.replace(/^You's/, "Your") };
  }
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
