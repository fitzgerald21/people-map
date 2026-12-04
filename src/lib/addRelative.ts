/**
 * "Add family" flow: pick a word ("Sister", "Stepdad", "Cousin"), pick or name a person,
 * and this works out which links to record — plus a few follow-up questions with
 * sensible defaults ("Also Ray & Kay's daughter?", "Married to Kay?").
 */
import { applyOps, newPerson, relationshipOp } from "./ops";
import { firstName, sameRelationship } from "./relationships";
import type { Dataset, Op, Person, RelType } from "./types";

/** Stand-in id for the person being added until they exist. */
export const NEW = "__new__";

export interface Link {
  /** "a is <type> of b" */
  a: string;
  b: string;
  type: RelType;
  label?: string;
  /** Remove this link instead (e.g. parents who divorced). */
  remove?: boolean;
}

export interface Choice {
  key: string;
  /** "Sister" */
  label: string;
  section: "close" | "more" | "other";
  gender?: Person["gender"];
}

export const CHOICES: Choice[] = [
  { key: "mom", label: "Mom", section: "close", gender: "female" },
  { key: "dad", label: "Dad", section: "close", gender: "male" },
  { key: "sister", label: "Sister", section: "close", gender: "female" },
  { key: "brother", label: "Brother", section: "close", gender: "male" },
  { key: "daughter", label: "Daughter", section: "close", gender: "female" },
  { key: "son", label: "Son", section: "close", gender: "male" },
  { key: "wife", label: "Wife", section: "close", gender: "female" },
  { key: "husband", label: "Husband", section: "close", gender: "male" },
  { key: "partner", label: "Partner", section: "close" },
  { key: "ex", label: "Ex", section: "close" },

  { key: "halfsister", label: "Half-sister", section: "more", gender: "female" },
  { key: "halfbrother", label: "Half-brother", section: "more", gender: "male" },
  { key: "stepmom", label: "Stepmom", section: "more", gender: "female" },
  { key: "stepdad", label: "Stepdad", section: "more", gender: "male" },
  { key: "stepsister", label: "Stepsister", section: "more", gender: "female" },
  { key: "stepbrother", label: "Stepbrother", section: "more", gender: "male" },
  { key: "stepdaughter", label: "Stepdaughter", section: "more", gender: "female" },
  { key: "stepson", label: "Stepson", section: "more", gender: "male" },
  { key: "grandma", label: "Grandma", section: "more", gender: "female" },
  { key: "grandpa", label: "Grandpa", section: "more", gender: "male" },
  { key: "granddaughter", label: "Granddaughter", section: "more", gender: "female" },
  { key: "grandson", label: "Grandson", section: "more", gender: "male" },
  { key: "aunt", label: "Aunt", section: "more", gender: "female" },
  { key: "uncle", label: "Uncle", section: "more", gender: "male" },
  { key: "niece", label: "Niece", section: "more", gender: "female" },
  { key: "nephew", label: "Nephew", section: "more", gender: "male" },
  { key: "cousin", label: "Cousin", section: "more" },
  { key: "relative", label: "Other relative", section: "more" },

  { key: "friend", label: "Friend", section: "other" },
  { key: "coworker", label: "Coworker", section: "other" },
  { key: "manager", label: "Boss", section: "other" },
  { key: "report", label: "Works for them", section: "other" },
  { key: "neighbor", label: "Neighbor", section: "other" },
  { key: "roommate", label: "Roommate", section: "other" },
  { key: "classmate", label: "Classmate", section: "other" },
  { key: "mentor", label: "Mentor", section: "other" },
  { key: "acquaintance", label: "Acquaintance", section: "other" },
  { key: "other", label: "Other", section: "other" },
];

export const choiceByKey = (key: string) => CHOICES.find((c) => c.key === key);

/** A follow-up: a yes/no box, or one of a few answers. */
export interface Question {
  id: string;
  /** Checkbox text, or the question above the answers. */
  text: string;
  answers: Array<{ label: string; links: Link[] }>;
  /** Index into answers. For a checkbox: answers[0] = yes, answers[1] = no. */
  initial: number;
  checkbox?: boolean;
}

export interface Plan {
  /** Always recorded. */
  base: Link[];
  questions: Question[];
  /** Ask for a wedding date / together-since date. */
  since?: "wedding" | "together";
  /** Ask for context ("from yoga") */
  context?: boolean;
  /** A small hint under the questions. */
  hint?: string;
}

// --- reading the tree ---------------------------------------------------------

function rels(d: Dataset) {
  return Object.values(d.relationships).filter((r) => d.people[r.a] && d.people[r.b]);
}
export function parentsOf(d: Dataset, id: string) {
  return rels(d).filter((r) => r.type === "parent" && r.b === id).map((r) => r.a);
}
export function childrenOf(d: Dataset, id: string) {
  return rels(d).filter((r) => r.type === "parent" && r.a === id).map((r) => r.b);
}
function linked(d: Dataset, id: string, types: RelType[]) {
  return rels(d)
    .filter((r) => types.includes(r.type) && (r.a === id || r.b === id))
    .map((r) => (r.a === id ? r.b : r.a));
}
export const partnersOf = (d: Dataset, id: string) => linked(d, id, ["spouse", "partner"]);
const exesOf = (d: Dataset, id: string) => linked(d, id, ["ex"]);
/** Brothers and sisters: shared parents, or a sibling link. */
export function siblingsOf(d: Dataset, id: string) {
  const out = new Set(linked(d, id, ["sibling"]));
  for (const p of parentsOf(d, id)) for (const c of childrenOf(d, p)) out.add(c);
  out.delete(id);
  return [...out];
}
function stepParentsOf(d: Dataset, id: string) {
  const ps = parentsOf(d, id);
  return [...new Set(ps.flatMap((p) => partnersOf(d, p)))].filter((x) => !ps.includes(x) && x !== id);
}

const name = (d: Dataset, id: string) => (id === "me" ? "you" : firstName(d.people[id]?.name ?? "?"));
const poss = (d: Dataset, id: string) => (id === "me" ? "your" : `${name(d, id)}'s`);
/** "Ray & Kay", "Ray, Kay & Sue" */
function names(d: Dataset, ids: string[]) {
  const n = ids.map((id) => (id === "me" ? "You" : name(d, id)));
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}`;
}

function word(key: string, gender?: Person["gender"]) {
  const c = choiceByKey(key);
  if (c) return c.label.toLowerCase();
  return gender === "female" ? "daughter" : gender === "male" ? "son" : "child";
}
const childWord = (g?: Person["gender"]) => (g === "female" ? "daughter" : g === "male" ? "son" : "child");
const parentWord = (g?: Person["gender"]) => (g === "female" ? "mom" : g === "male" ? "dad" : "parent");
const sibWord = (g?: Person["gender"]) => (g === "female" ? "sister" : g === "male" ? "brother" : "sibling");

/** "Which one?" — skipped when there's only one. */
function pick(id: string, text: string, ids: string[], d: Dataset, links: (x: string) => Link[], fallback?: { label: string; links: Link[] }): Question | Link[] {
  if (ids.length === 1 && !fallback) return links(ids[0]!);
  return {
    id,
    text,
    answers: [...ids.map((x) => ({ label: x === "me" ? "You" : (d.people[x]?.name ?? x), links: links(x) })), ...(fallback ? [fallback] : [])],
    initial: 0,
  };
}

// --- the plan -----------------------------------------------------------------

/**
 * What to record when `otherId` (or a new person, `NEW`) becomes `subjectId`'s <choice>.
 */
export function planRelative(d: Dataset, subjectId: string, choiceKey: string, otherId: string = NEW): Plan {
  const S = subjectId;
  const N = otherId;
  const c = choiceByKey(choiceKey)!;
  const g = c.gender;
  const base: Link[] = [];
  const qs: Question[] = [];
  const add = (x: Question | Link[]) => (Array.isArray(x) ? base.push(...x) : qs.push(x));
  const check = (id: string, text: string, links: Link[], on: boolean): Question => ({
    id,
    text,
    answers: [
      { label: "Yes", links },
      { label: "No", links: [] },
    ],
    initial: on ? 0 : 1,
    checkbox: true,
  });
  const relative = (label: string): Link => ({ a: N, b: S, type: "relative", label });
  let hint: string | undefined;

  switch (choiceKey) {
    case "mom":
    case "dad": {
      base.push({ a: N, b: S, type: "parent" });
      const ps = parentsOf(d, S).filter((p) => p !== N);
      // The other parent: married, together, divorced?
      for (const p of ps.filter((p) => !partnersOf(d, p).length && !exesOf(d, p).includes(N)).slice(0, 1)) {
        qs.push({
          id: `couple:${p}`,
          text: `${name(d, p)} and the new ${c.label.toLowerCase()} are…`,
          answers: [
            { label: "Married", links: [{ a: N, b: p, type: "spouse" }] },
            { label: "Together", links: [{ a: N, b: p, type: "partner" }] },
            { label: "Divorced", links: [{ a: N, b: p, type: "ex" }] },
            { label: "Not sure", links: [] },
          ],
          initial: 0,
        });
      }
      // Brothers and sisters get the same parent (unless they already have two).
      for (const s of siblingsOf(d, S)) {
        if (parentsOf(d, s).includes(N)) continue;
        qs.push(check(`sib:${s}`, `Also ${poss(d, s)} ${c.label.toLowerCase()}`, [{ a: N, b: s, type: "parent" }], parentsOf(d, s).length < 2));
      }
      break;
    }
    case "son":
    case "daughter": {
      base.push({ a: S, b: N, type: "parent" });
      for (const p of partnersOf(d, S)) qs.push(check(`par:${p}`, `Also ${poss(d, p)} ${c.label.toLowerCase()}`, [{ a: p, b: N, type: "parent" }], true));
      for (const p of exesOf(d, S)) qs.push(check(`par:${p}`, `Also ${poss(d, p)} ${c.label.toLowerCase()}`, [{ a: p, b: N, type: "parent" }], false));
      break;
    }
    case "sister":
    case "brother":
    case "halfsister":
    case "halfbrother": {
      const half = choiceKey.startsWith("half");
      const ps = parentsOf(d, S);
      if (ps.length && !half) {
        // Children of the same parents. Unticking one makes them a half-sibling.
        for (const p of ps) qs.push(check(`par:${p}`, `Also ${poss(d, p)} ${childWord(g)}`, [{ a: p, b: N, type: "parent" }], true));
        base.push({ a: N, b: S, type: "sibling" });
        if (ps.length >= 2) hint = `Only one parent in common? Untick the other and they'll show as a half-${sibWord(g)}.`;
      } else if (ps.length && half) {
        add(
          pick("shared", `Which parent do they share?`, ps, d, (p) => [{ a: p, b: N, type: "parent" }], { label: "Not sure", links: [] }),
        );
        base.push({ a: N, b: S, type: "sibling", label: `half-${sibWord(g)}` });
      } else {
        base.push({ a: N, b: S, type: "sibling", label: half ? `half-${sibWord(g)}` : undefined });
      }
      if (!ps.length) {
        // Siblings recorded without parents: the new one is their sibling too.
        for (const s of siblingsOf(d, S)) qs.push(check(`sib:${s}`, `Also ${poss(d, s)} ${half ? "half-" : ""}${sibWord(g)}`, [{ a: N, b: s, type: "sibling" }], !half));
      }
      break;
    }
    case "wife":
    case "husband":
    case "partner":
    case "ex": {
      const type: RelType = choiceKey === "ex" ? "ex" : choiceKey === "partner" ? "partner" : "spouse";
      base.push({ a: N, b: S, type });
      const kids = childrenOf(d, S).filter((k) => parentsOf(d, k).length < 2);
      for (const k of kids) {
        qs.push(check(`kid:${k}`, `${name(d, k)}'s ${type === "ex" ? "other parent" : parentWord(g)}`, [{ a: N, b: k, type: "parent" }], type === "spouse"));
      }
      if (type !== "ex") return { base, questions: qs, since: type === "spouse" ? "wedding" : "together" };
      break;
    }
    case "stepmom":
    case "stepdad": {
      const ps = parentsOf(d, S);
      if (ps.length) {
        const q = pick("married", "Married to…", ps, d, (p) => [{ a: N, b: p, type: "spouse" }]);
        if (!Array.isArray(q)) {
          // A stepmom is usually Dad's wife.
          const i = ps.findIndex((p) => d.people[p]?.gender && d.people[p]?.gender !== g);
          if (i >= 0) q.initial = i;
        }
        add(q);
        // Their parents still married? Then they split up.
        const [x, y] = ps;
        if (x && y && partnersOf(d, x).includes(y)) {
          const type = rels(d).find((r) => (r.type === "spouse" || r.type === "partner") && [r.a, r.b].includes(x) && [r.a, r.b].includes(y))!.type;
          qs.push(check("split", `${names(d, [x, y])} split up`, [{ a: x, b: y, type, remove: true }, { a: x, b: y, type: "ex" }], true));
        }
      } else base.push({ a: N, b: S, type: "parent", label: choiceKey });
      break;
    }
    case "stepsister":
    case "stepbrother": {
      const sp = stepParentsOf(d, S);
      if (sp.length) add(pick("steppar", "Whose kid?", sp, d, (p) => [{ a: p, b: N, type: "parent" }]));
      else base.push({ a: N, b: S, type: "sibling", label: choiceKey });
      break;
    }
    case "stepson":
    case "stepdaughter": {
      const sp = partnersOf(d, S);
      if (sp.length) add(pick("steppar", "Whose kid?", sp, d, (p) => [{ a: p, b: N, type: "parent" }]));
      else base.push({ a: S, b: N, type: "parent", label: choiceKey });
      break;
    }
    case "grandma":
    case "grandpa": {
      const ps = parentsOf(d, S);
      if (ps.length) add(pick("via", `${c.label} on whose side?`, ps, d, (p) => [{ a: N, b: p, type: "parent" }], { label: "Not sure", links: [relative(word(choiceKey))] }));
      else base.push(relative(word(choiceKey)));
      break;
    }
    case "grandson":
    case "granddaughter": {
      const ks = childrenOf(d, S);
      if (ks.length) add(pick("via", "Whose kid?", ks, d, (k) => [{ a: k, b: N, type: "parent" }], { label: "Not sure", links: [relative(word(choiceKey))] }));
      else base.push(relative(word(choiceKey)));
      break;
    }
    case "aunt":
    case "uncle": {
      const ps = parentsOf(d, S);
      if (ps.length) {
        add(
          pick(
            "via",
            `Whose ${sibWord(g)}?`,
            ps,
            d,
            (p) => {
              const gp = parentsOf(d, p);
              // Child of the grandparents when they're recorded, else a sibling link.
              return gp.length ? gp.map((x) => ({ a: x, b: N, type: "parent" as const })) : [{ a: N, b: p, type: "sibling" }];
            },
            { label: "Not sure", links: [relative(word(choiceKey))] },
          ),
        );
      } else base.push(relative(word(choiceKey)));
      break;
    }
    case "niece":
    case "nephew": {
      const sibs = siblingsOf(d, S);
      if (sibs.length) add(pick("via", "Whose kid?", sibs, d, (s) => [{ a: s, b: N, type: "parent" }], { label: "Not sure", links: [relative(word(choiceKey))] }));
      else base.push(relative(word(choiceKey)));
      break;
    }
    case "cousin": {
      // Kids of your aunts and uncles.
      const au = [...new Set(parentsOf(d, S).flatMap((p) => siblingsOf(d, p)))];
      if (au.length) add(pick("via", "Whose kid?", au, d, (a) => [{ a, b: N, type: "parent" }], { label: "Not sure", links: [relative("cousin")] }));
      else base.push(relative("cousin"));
      break;
    }
    case "relative":
      base.push({ a: N, b: S, type: "relative" });
      return { base, questions: qs, context: true };
    default: {
      // Friends, coworkers…: "N is <type> of S"
      base.push({ a: N, b: S, type: choiceKey as RelType });
      const shareable = ["friend", "neighbor", "acquaintance", "classmate"];
      if (shareable.includes(choiceKey)) {
        for (const p of partnersOf(d, S)) qs.push(check(`share:${p}`, `Also ${poss(d, p)} ${c.label.toLowerCase()}`, [{ a: N, b: p, type: choiceKey as RelType }], false));
      }
      return { base, questions: qs, context: true };
    }
  }
  return { base, questions: qs, hint };
}

/** "Lauren's sister" / "your sister" */
export function relativeTitle(d: Dataset, subjectId: string, choiceKey: string) {
  const c = choiceByKey(choiceKey);
  const w = choiceKey === "report" ? "direct report" : choiceKey === "other" ? "connection" : (c?.label.toLowerCase() ?? "connection");
  return `${poss(d, subjectId)} ${w}`;
}

/** Summarize who the questions are about, e.g. for the parent pair heading. */
export const parentNames = (d: Dataset, id: string) => names(d, parentsOf(d, id));

/**
 * The ops to record it all. `answers` maps question id -> answer index (missing = initial).
 */
export function relativeOps(
  d: Dataset,
  subjectId: string,
  choiceKey: string,
  who: { personId: string } | { newName: string },
  answers: Record<string, number> = {},
  extra: { since?: string; context?: string } = {},
): { ops: Op[]; personId: string } {
  const c = choiceByKey(choiceKey)!;
  const ops: Op[] = [];
  let id: string;
  let data = d;
  if ("newName" in who) {
    const p = newPerson(who.newName, c.gender ? { gender: c.gender } : {});
    id = p.id;
    ops.push({ type: "put", collection: "people", doc: p });
    data = applyOps(d, [ops[0]!]);
  } else {
    id = who.personId;
    const p = d.people[id];
    if (p && c.gender && !p.gender) {
      const next = { ...p, gender: c.gender, updatedAt: Date.now() };
      ops.push({ type: "put", collection: "people", doc: next });
      data = applyOps(d, [ops[0]!]);
    }
  }
  const plan = planRelative(d, subjectId, choiceKey, id === subjectId ? NEW : id);
  const links = [...plan.base];
  for (const q of plan.questions) links.push(...(q.answers[answers[q.id] ?? q.initial]?.links ?? []));
  const sub = (x: string) => (x === NEW ? id : x);
  for (const l of links) {
    const a = sub(l.a);
    const b = sub(l.b);
    if (l.remove) {
      const r = Object.values(data.relationships).find((r) => sameRelationship(r, { a, b, type: l.type }));
      if (r) {
        ops.push({ type: "del", collection: "relationships", id: r.id });
        data = applyOps(data, [ops[ops.length - 1]!]);
      }
      continue;
    }
    const isCouple = l.type === "spouse" || l.type === "partner";
    const touchesSubject = (a === id && b === subjectId) || (b === id && a === subjectId);
    const label = l.label ?? (touchesSubject && extra.context?.trim() ? extra.context.trim() : undefined);
    const since = isCouple && touchesSubject ? extra.since : undefined;
    const op = relationshipOp(data, a, b, l.type, label, since);
    if (op) {
      ops.push(op);
      data = applyOps(data, [op]);
    }
  }
  return { ops, personId: id };
}
