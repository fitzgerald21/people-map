export interface Fact {
  id: string;
  label: string;
  value: string;
}

export interface Person {
  id: string;
  name: string;
  nickname?: string;
  /** How this person relates to the user, e.g. "Sister", "Coworker", "College friend" */
  relationToMe?: string;
  occupation?: string;
  company?: string;
  location?: string;
  /** YYYY-MM-DD, or --MM-DD when the year is unknown */
  birthday?: string;
  howWeMet?: string;
  email?: string;
  phone?: string;
  /** Free-form notes / summary about the person */
  about?: string;
  tags: string[];
  facts: Fact[];
  favorite?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type RelType =
  | "spouse"
  | "partner"
  | "ex"
  | "parent"
  | "child"
  | "sibling"
  | "relative"
  | "friend"
  | "coworker"
  | "manager"
  | "report"
  | "classmate"
  | "neighbor"
  | "roommate"
  | "mentor"
  | "mentee"
  | "acquaintance"
  | "other";

/**
 * A connection between two people. Read it as: "a is <type> of b".
 * Directed types are stored canonically (parent, manager, mentor) so that
 * each pair+meaning has exactly one record.
 */
export interface Relationship {
  id: string;
  a: string;
  b: string;
  type: RelType;
  /** Context, e.g. "from yoga", "college roommates", "cousin" */
  label?: string;
  createdAt: number;
}

export type NoteKind = "note" | "event";

export interface Note {
  id: string;
  personIds: string[];
  body: string;
  kind: NoteKind;
  /** YYYY, YYYY-MM or YYYY-MM-DD. For events: when it happens. */
  date?: string;
  source?: "ai" | "manual";
  createdAt: number;
  updatedAt: number;
}

export type CollectionName = "people" | "relationships" | "notes";

export interface Dataset {
  people: Record<string, Person>;
  relationships: Record<string, Relationship>;
  notes: Record<string, Note>;
}

export type DocFor<C extends CollectionName> = C extends "people"
  ? Person
  : C extends "relationships"
    ? Relationship
    : Note;

/** An atomic write. All data changes in the app go through these. */
export type Op =
  | { type: "put"; collection: "people"; doc: Person }
  | { type: "put"; collection: "relationships"; doc: Relationship }
  | { type: "put"; collection: "notes"; doc: Note }
  | { type: "del"; collection: CollectionName; id: string };

export const emptyDataset = (): Dataset => ({ people: {}, relationships: {}, notes: {} });
