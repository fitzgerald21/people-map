export interface Fact {
  id: string;
  label: string;
  value: string;
}

export interface Person {
  id: string;
  name: string;
  /** The app's user. Exactly one person (id "me") has this. */
  isSelf?: boolean;
  /** Only used for words like sister/brother, mom/dad, niece/nephew. */
  gender?: "female" | "male";
  /** Has passed away. Shown grayed out; left out of reminders. */
  deceased?: boolean;
  /** When they passed (YYYY, YYYY-MM or YYYY-MM-DD), if known. */
  deathDate?: string;
  nickname?: string;
  /**
   * Legacy free-text relation to the user ("Sister"). New data links people to the
   * self person with a real relationship instead; kept only when it couldn't be converted.
   */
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
  /** When it started (YYYY, YYYY-MM or YYYY-MM-DD). For spouses: the wedding date → anniversaries. */
  since?: string;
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
