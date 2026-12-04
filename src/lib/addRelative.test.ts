import { describe, expect, it } from "vitest";
import { planRelative, relativeOps } from "./addRelative";
import { kinshipMap } from "./kinship";
import { applyOps, newPerson, relationshipOp } from "./ops";
import { buildConnectionIndex } from "./relationships";
import { SELF_ID, householdRelation, migrationOps } from "./self";
import { emptyDataset, type Dataset, type RelType } from "./types";

function world() {
  let d: Dataset = applyOps(emptyDataset(), migrationOps(emptyDataset()));
  const P = (name: string, gender?: "female" | "male") => {
    const p = newPerson(name, gender ? { gender } : {});
    d = applyOps(d, [{ type: "put", collection: "people", doc: p }]);
    return p.id;
  };
  const R = (a: string, b: string, t: RelType) => {
    const op = relationshipOp(d, a, b, t);
    if (op) d = applyOps(d, [op]);
  };
  const add = (subject: string, choice: string, name: string, answers: Record<string, number> = {}) => {
    const r = relativeOps(d, subject, choice, { newName: name }, answers);
    d = applyOps(d, r.ops);
    return r.personId;
  };
  const rel = (id: string) => householdRelation(id, d, buildConnectionIndex(d)).text;
  return { get d() { return d; }, P, R, add, rel };
}

describe("add relative", () => {
  it("a sister shares your parents, and gets her gender from the word", () => {
    const w = world();
    const mom = w.add(SELF_ID, "mom", "Kay");
    const dad = w.add(SELF_ID, "dad", "Ray");
    // Mom and Dad were asked about: married by default.
    expect(Object.values(w.d.relationships).some((r) => r.type === "spouse" && [r.a, r.b].includes(mom) && [r.a, r.b].includes(dad))).toBe(true);
    const sis = w.add(SELF_ID, "sister", "Rebecca");
    expect(w.d.people[sis]!.gender).toBe("female");
    expect(w.rel(sis)).toBe("Your sister");
    expect(Object.values(w.d.relationships).filter((r) => r.type === "parent" && r.b === sis)).toHaveLength(2);
    // Her husband and son: "brother-in-law", "nephew"
    const bil = w.add(sis, "husband", "Tom");
    expect(w.rel(bil)).toBe("Your brother-in-law");
    const kid = w.add(sis, "son", "Jake");
    expect(w.rel(kid)).toBe("Your nephew");
    // Tom was offered (and ticked) as Jake's dad too
    expect(Object.values(w.d.relationships).some((r) => r.type === "parent" && r.a === bil && r.b === kid)).toBe(true);
  });

  it("a new parent is offered to brothers and sisters", () => {
    const w = world();
    const bro = w.add(SELF_ID, "brother", "Robert");
    const plan = planRelative(w.d, SELF_ID, "mom");
    expect(plan.questions.map((q) => q.text)).toEqual(["Also Robert's mom"]);
    const mom = w.add(SELF_ID, "mom", "Kay");
    expect(w.rel(mom)).toBe("Your mom");
    expect(Object.values(w.d.relationships).some((r) => r.type === "parent" && r.a === mom && r.b === bro)).toBe(true);
  });

  it("half and step", () => {
    const w = world();
    const mom = w.add(SELF_ID, "mom", "Kay");
    const dad = w.add(SELF_ID, "dad", "Ray");
    expect(w.d.people[dad]!.gender).toBe("male");
    // Half-brother through Dad only
    const plan = planRelative(w.d, SELF_ID, "halfbrother");
    const q = plan.questions.find((x) => x.id === "shared")!;
    const dadIdx = q.answers.findIndex((a) => a.label === "Ray");
    const half = w.add(SELF_ID, "halfbrother", "Leo", { shared: dadIdx });
    expect(w.rel(half)).toBe("Your half-brother");
    expect(Object.values(w.d.relationships).some((r) => r.type === "parent" && r.a === mom && r.b === half)).toBe(false);
    // Unticking a parent on a plain "brother" also works
    const bro2 = w.add(SELF_ID, "brother", "Max", { [`par:${mom}`]: 1 });
    expect(Object.values(w.d.relationships).filter((r) => r.type === "parent" && r.b === bro2).map((r) => r.a)).toEqual([dad]);
    // Stepmom: married to Dad
    const step = w.add(SELF_ID, "stepmom", "Sue");
    expect(kinshipMap(w.d).get(step)?.word).toBe("stepmom");
    // Married to Dad (not Mom), and Mom & Dad are now exes
    const kinds = (x: string, y: string) => Object.values(w.d.relationships).filter((r) => [r.a, r.b].includes(x) && [r.a, r.b].includes(y)).map((r) => r.type);
    expect(kinds(step, dad)).toEqual(["spouse"]);
    expect(kinds(mom, dad)).toEqual(["ex"]);
  });

  it("extended family hangs off the right branch", () => {
    const w = world();
    const dad = w.add(SELF_ID, "dad", "Ray");
    const gpa = w.add(SELF_ID, "grandpa", "Joe");
    expect(Object.values(w.d.relationships).some((r) => r.type === "parent" && r.a === gpa && r.b === dad)).toBe(true);
    expect(w.rel(gpa)).toBe("Your grandpa");
    const uncle = w.add(SELF_ID, "uncle", "Bill");
    expect(w.rel(uncle)).toBe("Your uncle");
    const cousin = w.add(SELF_ID, "cousin", "Amy");
    expect(w.rel(cousin)).toBe("Your cousin");
  });

  it("picking someone who's already in the map doesn't duplicate them", () => {
    const w = world();
    const lauren = w.P("Lauren");
    const before = Object.keys(w.d.people).length;
    const r = relativeOps(w.d, SELF_ID, "wife", { personId: lauren }, {}, { since: "2022-06-11" });
    const d = applyOps(w.d, r.ops);
    expect(Object.keys(d.people)).toHaveLength(before);
    expect(d.people[lauren]!.gender).toBe("female");
    expect(Object.values(d.relationships).find((x) => x.type === "spouse")?.since).toBe("2022-06-11");
  });

  it("names both parents of someone else's kid", () => {
    const w = world();
    const john = w.P("John Smith", "male");
    const kid = w.add(john, "son", "Leo Smith");
    expect(w.rel(kid)).toBe("John's son");
    w.add(john, "wife", "Sonia Smith");
    expect(w.rel(kid)).toBe("John & Sonia's son");
  });
});
