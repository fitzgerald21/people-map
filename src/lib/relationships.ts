import type { Dataset, Person, RelType, Relationship } from "./types";

export type RelGroup = "family" | "friends" | "work" | "other";

interface RelDef {
  /** How to describe the *other* person, e.g. "Parent" */
  label: string;
  plural: string;
  group: RelGroup;
  inverse: RelType;
}

export const REL_DEFS: Record<RelType, RelDef> = {
  spouse: { label: "Spouse", plural: "Spouse", group: "family", inverse: "spouse" },
  partner: { label: "Partner", plural: "Partner", group: "family", inverse: "partner" },
  ex: { label: "Ex", plural: "Exes", group: "other", inverse: "ex" },
  parent: { label: "Parent", plural: "Parents", group: "family", inverse: "child" },
  child: { label: "Child", plural: "Kids", group: "family", inverse: "parent" },
  sibling: { label: "Sibling", plural: "Siblings", group: "family", inverse: "sibling" },
  relative: { label: "Relative", plural: "Relatives", group: "family", inverse: "relative" },
  friend: { label: "Friend", plural: "Friends", group: "friends", inverse: "friend" },
  coworker: { label: "Coworker", plural: "Coworkers", group: "work", inverse: "coworker" },
  manager: { label: "Manager", plural: "Managers", group: "work", inverse: "report" },
  report: { label: "Direct report", plural: "Direct reports", group: "work", inverse: "manager" },
  classmate: { label: "Classmate", plural: "Classmates", group: "friends", inverse: "classmate" },
  neighbor: { label: "Neighbor", plural: "Neighbors", group: "other", inverse: "neighbor" },
  roommate: { label: "Roommate", plural: "Roommates", group: "friends", inverse: "roommate" },
  mentor: { label: "Mentor", plural: "Mentors", group: "work", inverse: "mentee" },
  mentee: { label: "Mentee", plural: "Mentees", group: "work", inverse: "mentor" },
  acquaintance: { label: "Acquaintance", plural: "Acquaintances", group: "other", inverse: "acquaintance" },
  other: { label: "Connection", plural: "Other", group: "other", inverse: "other" },
};

export const REL_TYPES = Object.keys(REL_DEFS) as RelType[];

export const GROUP_LABELS: Record<RelGroup, string> = {
  family: "Family",
  friends: "Friends",
  work: "Work",
  other: "Other",
};

/** Order the groups/types appear in on a profile. */
export const TYPE_ORDER: RelType[] = [
  "spouse",
  "partner",
  "child",
  "parent",
  "sibling",
  "relative",
  "friend",
  "roommate",
  "classmate",
  "manager",
  "report",
  "coworker",
  "mentor",
  "mentee",
  "neighbor",
  "ex",
  "acquaintance",
  "other",
];

export function isRelType(x: unknown): x is RelType {
  return typeof x === "string" && x in REL_DEFS;
}

const CANONICAL_DIRECTED: Partial<Record<RelType, RelType>> = {
  child: "parent",
  report: "manager",
  mentee: "mentor",
};

/**
 * Normalize "a is <type> of b" so equivalent statements produce the same record.
 * "Jack is child of Sally" -> "Sally is parent of Jack".
 */
export function canonicalize(a: string, b: string, type: RelType): { a: string; b: string; type: RelType } {
  const canon = CANONICAL_DIRECTED[type];
  if (canon) return { a: b, b: a, type: canon };
  const def = REL_DEFS[type];
  if (def.inverse === type && a > b) return { a: b, b: a, type }; // symmetric: stable order
  return { a, b, type };
}

export function sameRelationship(r: Pick<Relationship, "a" | "b" | "type">, s: Pick<Relationship, "a" | "b" | "type">) {
  const x = canonicalize(r.a, r.b, r.type);
  const y = canonicalize(s.a, s.b, s.type);
  return x.a === y.a && x.b === y.b && x.type === y.type;
}

/** What role does the *other* person play relative to `personId`? */
export function roleOfOther(rel: Relationship, personId: string): RelType {
  // rel says: a is <type> of b
  return rel.a === personId ? REL_DEFS[rel.type].inverse : rel.type;
}

export function otherId(rel: Relationship, personId: string) {
  return rel.a === personId ? rel.b : rel.a;
}

export interface Connection {
  rel: Relationship;
  person: Person;
  role: RelType;
}

export function connectionsOf(data: Dataset, personId: string): Connection[] {
  const out: Connection[] = [];
  for (const rel of Object.values(data.relationships)) {
    if (rel.a !== personId && rel.b !== personId) continue;
    const other = data.people[otherId(rel, personId)];
    if (!other) continue;
    out.push({ rel, person: other, role: roleOfOther(rel, personId) });
  }
  out.sort(
    (x, y) => TYPE_ORDER.indexOf(x.role) - TYPE_ORDER.indexOf(y.role) || x.person.name.localeCompare(y.person.name),
  );
  return out;
}

/** Index: personId -> connections. Built once per dataset change. */
export function buildConnectionIndex(data: Dataset): Map<string, Connection[]> {
  const idx = new Map<string, Connection[]>();
  for (const rel of Object.values(data.relationships)) {
    const pa = data.people[rel.a];
    const pb = data.people[rel.b];
    if (!pa || !pb) continue;
    push(idx, rel.a, { rel, person: pb, role: roleOfOther(rel, rel.a) });
    push(idx, rel.b, { rel, person: pa, role: roleOfOther(rel, rel.b) });
  }
  for (const list of idx.values()) {
    list.sort(
      (x, y) => TYPE_ORDER.indexOf(x.role) - TYPE_ORDER.indexOf(y.role) || x.person.name.localeCompare(y.person.name),
    );
  }
  return idx;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

/** A short "Spouse of Adam · Parent of Jack" style description. */
export function describeConnections(conns: Connection[] | undefined, max = 2): string {
  if (!conns || conns.length === 0) return "";
  const parts: string[] = [];
  for (const c of conns.slice(0, max)) {
    // c.role is the other's role; describe *this* person relative to the other.
    const mine = REL_DEFS[REL_DEFS[c.role].inverse].label;
    parts.push(c.person.id === "me" ? `Your ${mine.toLowerCase()}` : `${mine} of ${firstName(c.person.name)}`);
  }
  if (conns.length > max) parts.push(`+${conns.length - max}`);
  return parts.join(" · ");
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}
