/**
 * Family terms relative to the user: "dad", "sister-in-law", "nephew", "cousin"...
 * Found by walking family links (parent / child / spouse / sibling) out from the
 * user, up to four steps, and naming the shortest path that has a name.
 */
const SELF_ID = "me"; // (not imported from ./self to avoid a cycle)
import type { Dataset, Person } from "./types";

type Step = "P" | "C" | "S" | "R" | "B"; // parent, child, spouse, partner, sibling (brother/sister)

/** [neutral, female, male] */
const TERMS: Record<string, [string, string, string]> = {
  spouse: ["spouse", "wife", "husband"],
  partner: ["partner", "girlfriend", "boyfriend"],
  parent: ["parent", "mom", "dad"],
  child: ["child", "daughter", "son"],
  sibling: ["sibling", "sister", "brother"],
  halfSibling: ["half-sibling", "half-sister", "half-brother"],
  stepSibling: ["stepsibling", "stepsister", "stepbrother"],
  grandparent: ["grandparent", "grandma", "grandpa"],
  grandchild: ["grandchild", "granddaughter", "grandson"],
  greatGrandparent: ["great-grandparent", "great-grandma", "great-grandpa"],
  niblings: ["niece/nephew", "niece", "nephew"],
  auntUncle: ["aunt/uncle", "aunt", "uncle"],
  cousin: ["cousin", "cousin", "cousin"],
  greatAuntUncle: ["great-aunt/uncle", "great-aunt", "great-uncle"],
  parentInLaw: ["parent-in-law", "mother-in-law", "father-in-law"],
  siblingInLaw: ["sibling-in-law", "sister-in-law", "brother-in-law"],
  childInLaw: ["child-in-law", "daughter-in-law", "son-in-law"],
  stepparent: ["stepparent", "stepmom", "stepdad"],
  stepchild: ["stepchild", "stepdaughter", "stepson"],
};

/** Path (from the user to the person) -> term. Earlier entries win among equal lengths. */
const PATHS: Array<[string, string]> = [
  ["S", "spouse"],
  ["R", "partner"],
  ["P", "parent"],
  ["C", "child"],
  ["B", "sibling"],
  ["PC", "sibling"],
  ["PP", "grandparent"],
  ["CC", "grandchild"],
  ["SP", "parentInLaw"],
  ["SB", "siblingInLaw"],
  ["BS", "siblingInLaw"],
  ["CS", "childInLaw"],
  ["BC", "niblings"],
  ["PB", "auntUncle"],
  ["PS", "stepparent"],
  ["SC", "stepchild"],
  ["PPP", "greatGrandparent"],
  ["PCS", "siblingInLaw"],
  ["SPC", "siblingInLaw"],
  ["PCC", "niblings"],
  ["SBC", "niblings"],
  ["BSC", "niblings"],
  ["PPC", "auntUncle"],
  ["PBS", "auntUncle"],
  ["PSC", "stepSibling"],
  ["PBC", "cousin"],
  ["PPCC", "cousin"],
  ["PPCS", "auntUncle"],
  ["PPPC", "greatAuntUncle"],
];
const PATH_RANK = new Map(PATHS.map(([p, t], i) => [p, { term: t, rank: i }]));

export interface Kin {
  /** key into TERMS, e.g. "siblingInLaw" */
  key: string;
  /** gendered when known: "sister-in-law" */
  word: string;
}

export function kinWord(key: string, gender: Person["gender"]): string {
  const t = TERMS[key]!;
  return gender === "female" ? t[1] : gender === "male" ? t[2] : t[0];
}

let cache: { people: unknown; rels: unknown; value: Map<string, Kin> } | undefined;

export function kinshipMap(data: Pick<Dataset, "people" | "relationships">): Map<string, Kin> {
  if (cache && cache.people === data.people && cache.rels === data.relationships) return cache.value;
  const adj = new Map<string, Array<[string, Step]>>();
  const add = (a: string, b: string, s: Step) => adj.set(a, [...(adj.get(a) ?? []), [b, s]]);
  for (const r of Object.values(data.relationships)) {
    if (!data.people[r.a] || !data.people[r.b]) continue;
    if (r.type === "parent") {
      add(r.b, r.a, "P"); // from the child, a is a parent
      add(r.a, r.b, "C");
    } else if (r.type === "spouse" || r.type === "partner") {
      const s: Step = r.type === "spouse" ? "S" : "R";
      add(r.a, r.b, s);
      add(r.b, r.a, s);
    } else if (r.type === "sibling") {
      add(r.a, r.b, "B");
      add(r.b, r.a, "B");
    }
  }
  const best = new Map<string, { term: string; len: number; rank: number }>();
  const walk = (node: string, path: string, seen: Set<string>) => {
    if (path) {
      const hit = PATH_RANK.get(path);
      const cur = best.get(node);
      if (hit && (!cur || path.length < cur.len || (path.length === cur.len && hit.rank < cur.rank))) best.set(node, { term: hit.term, len: path.length, rank: hit.rank });
    }
    if (path.length >= 4) return;
    for (const [next, s] of adj.get(node) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      walk(next, path + s, seen);
      seen.delete(next);
    }
  };
  if (data.people[SELF_ID]) walk(SELF_ID, "", new Set([SELF_ID]));
  // Half-siblings: exactly one parent in common, and both of you have two parents recorded.
  const parentsOf = (id: string) => new Set((adj.get(id) ?? []).filter(([, s]) => s === "P").map(([n]) => n));
  const mine = parentsOf(SELF_ID);
  const value = new Map<string, Kin>();
  for (const [id, b] of best) {
    let key = b.term;
    if (key === "sibling") {
      const theirs = parentsOf(id);
      const shared = [...theirs].filter((x) => mine.has(x)).length;
      if (shared === 1 && theirs.size >= 2 && mine.size >= 2) key = "halfSibling";
      // Or you said so: a sibling link labelled "half-brother" / "stepsister".
      const said = Object.values(data.relationships).find((r) => r.type === "sibling" && ((r.a === SELF_ID && r.b === id) || (r.b === SELF_ID && r.a === id)))?.label;
      if (said && /half/i.test(said)) key = "halfSibling";
      else if (said && /step/i.test(said)) key = "stepSibling";
    }
    value.set(id, { key, word: kinWord(key, data.people[id]?.gender) });
  }
  cache = { people: data.people, rels: data.relationships, value };
  return value;
}
