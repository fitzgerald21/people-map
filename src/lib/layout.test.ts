import { describe, expect, it } from "vitest";
import { saveChanges } from "../ai/tools";
import { buildFamilyLayout, NODE_W, splitHouseholds } from "./familyLayout";
import { applyOps, newNote, newPerson, relationshipOp } from "./ops";
import { buildConnectionIndex } from "./relationships";
import { SELF_ID, householdRelation, lifeYears, migrationOps, relationFromText } from "./self";
import { emptyDataset, type Dataset, type Person, type RelType } from "./types";

function world() {
  let d: Dataset = applyOps(emptyDataset(), migrationOps(emptyDataset()));
  const people: Record<string, Person> = {};
  const P = (key: string, name: string) => {
    const p = newPerson(name);
    people[key] = p;
    d = applyOps(d, [{ type: "put", collection: "people", doc: p }]);
    return p.id;
  };
  const R = (a: string, b: string, t: RelType, label?: string) => {
    const op = relationshipOp(d, a, b, t, label);
    if (op) d = applyOps(d, [op]);
  };
  return { get d() { return d; }, set d(v) { d = v; }, P, R, people };
}

function ourMap() {
  const w = world();
  const jordan = w.P("jordan", "Jordan Riley");
  w.R(jordan, SELF_ID, "spouse", "wife");
  const sam = w.P("sam", "Sam Baker");
  const daniel = w.P("daniel", "Daniel Baker");
  const james = w.P("james", "James Baker");
  w.R(sam, daniel, "spouse");
  w.R(james, sam, "child");
  w.R(james, daniel, "child");
  for (const x of [sam, daniel]) {
    w.R(x, SELF_ID, "friend");
    w.R(x, jordan, "friend");
  }
  // Our parents
  const mom = w.P("mom", "Karen Riley");
  const dad = w.P("dad", "Tom Riley");
  w.R(mom, dad, "spouse");
  w.R(mom, SELF_ID, "parent");
  w.R(dad, SELF_ID, "parent");
  const lmom = w.P("lmom", "Ann Smith");
  w.R(lmom, jordan, "parent");
  const sis = w.P("sis", "Megan Riley");
  w.R(sis, SELF_ID, "sibling");
  w.R(sis, mom, "child");
  // Jordan's coworkers
  for (const n of ["Ava Lee", "Ben Cho", "Cara Diaz"]) w.R(w.P(n, n), jordan, "coworker");
  // My friend Jake + his wife Emma, Jake's friend Sally (via Jake only)
  const jake = w.P("jake", "Jake Freeman");
  const emma = w.P("emma", "Emma Freeman");
  w.R(jake, emma, "spouse");
  w.R(jake, SELF_ID, "friend", "from college");
  const sally = w.P("sally", "Sally Park");
  const adam = w.P("adam", "Adam Park");
  w.R(sally, adam, "spouse");
  w.R(sally, jake, "friend", "from yoga");
  w.P("loner", "Pat Nobody");
  return w;
}

describe("family layout", () => {
  it("groups families, puts the household in the middle and classifies circles", () => {
    const w = ourMap();
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d));
    const byTitle = Object.fromEntries(L.groups.map((g) => [g.title, g]));
    // You & your spouse in the middle; each side's family in its own group beside you.
    const hh = byTitle["You & Jordan"]!;
    expect(hh.circle).toBe("household");
    expect(hh.memberIds.sort()).toEqual([SELF_ID, w.people.jordan!.id].sort());
    const mine = byTitle["The Rileys"]!;
    expect(mine.subtitle).toBe("Your family");
    expect(mine.circle).toBe("mine");
    expect(mine.memberIds.sort()).toEqual([w.people.mom!.id, w.people.dad!.id, w.people.sis!.id].sort());
    const hers = L.groups.find((g) => g.memberIds.includes(w.people.lmom!.id))!;
    expect(hers.subtitle).toBe("Jordan's family");
    expect(hers.circle).toBe("theirs");
    // Dotted stand-ins of you and your spouse inside those trees
    // (the whole household, in each family; the line back starts from that side's member)
    const ghosts = [...L.nodes.values()].filter((n) => n.ghostOf);
    expect(ghosts.filter((n) => n.groupId === mine.id).map((n) => n.ghostOf).sort()).toEqual([SELF_ID, w.people.jordan!.id].sort());
    expect(ghosts.filter((n) => n.groupId === hers.id).map((n) => n.ghostOf).sort()).toEqual([SELF_ID, w.people.jordan!.id].sort());
    expect(ghosts.filter((n) => n.ghostLinked).map((n) => [n.groupId, n.ghostOf])).toEqual(
      expect.arrayContaining([
        [mine.id, SELF_ID],
        [hers.id, w.people.jordan!.id],
      ]),
    );
    // your family on the left, your spouse's on the right
    expect(mine.x + mine.w).toBeLessThanOrEqual(hh.x);
    expect(hers.x).toBeGreaterThanOrEqual(hh.x + hh.w);
    expect(byTitle["The Bakers"]!.circle).toBe("shared");
    expect(byTitle["The Bakers"]!.subtitle).toBe("Sam & Daniel · friends of you & Jordan");
    expect(byTitle["The Freemans"]!.circle).toBe("mine");
    expect(byTitle["The Parks"]!.circle).toBe("connected");
    expect(byTitle["Jordan's coworkers"]!.memberIds).toHaveLength(3);
    expect(byTitle["Not connected yet"]!.memberIds).toEqual([w.people.loner!.id]);
    // household roughly centered
    expect(Math.abs(hh.x + hh.w / 2)).toBeLessThan(2);
  });

  it("never overlaps cards or people", () => {
    const w = ourMap();
    // add a bunch of extra families to stress the packer
    for (let i = 0; i < 25; i++) {
      const a = w.P(`a${i}`, `A${i} Family${i}`);
      const b = w.P(`b${i}`, `B${i} Family${i}`);
      w.R(a, b, "spouse");
      for (let k = 0; k < (i % 4); k++) w.R(w.P(`k${i}${k}`, `K${k} Family${i}`), a, "child");
      if (i % 3 === 0) w.R(a, SELF_ID, "friend");
      else if (i % 3 === 1) w.R(b, w.people.jordan!.id, "coworker");
    }
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d));
    for (const g of L.groups)
      for (const h of L.groups) {
        if (g === h) continue;
        const sep = g.x + g.w <= h.x || h.x + h.w <= g.x || g.y + g.h <= h.y || h.y + h.h <= g.y;
        expect(sep, `${g.title} overlaps ${h.title}`).toBe(true);
      }
    const nodes = [...L.nodes.values()];
    expect(nodes.filter((n) => !n.ghostOf)).toHaveLength(Object.keys(w.d.people).length);
    for (const a of nodes)
      for (const b of nodes) {
        if (a === b) continue;
        expect(Math.abs(a.x - b.x) >= NODE_W - 1 || Math.abs(a.y - b.y) > 1, `${a.id} on ${b.id}`).toBe(true);
      }
  });

  it("draws parents above children, with couples side by side", () => {
    const w = ourMap();
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d));
    const n = (k: string) => L.nodes.get(k === "me" ? SELF_ID : w.people[k]!.id)!;
    const ghostMe = [...L.nodes.values()].find((x) => x.ghostOf === SELF_ID && x.ghostLinked)!;
    expect(n("mom").y).toBeLessThan(ghostMe.y);
    expect(ghostMe.y).toBe(n("sis").y);
    expect(n("me").y).toBe(n("jordan").y);
    expect(Math.abs(n("me").x - n("jordan").x)).toBe(NODE_W);
    expect(n("james").y).toBeGreaterThan(n("sam").y);
    // James sits between his parents
    const mid = (n("sam").x + n("daniel").x) / 2;
    expect(Math.abs(n("james").x - mid)).toBeLessThan(NODE_W);
    expect(L.edges.some((e) => e.kind === "couple")).toBe(true);
    expect(L.edges.some((e) => e.kind === "children" && e.children.includes(w.people.james!.id))).toBe(true);
  });
});

describe("groups", () => {
  it("gathers people who share a group, in both modes", () => {
    const w = ourMap();
    const tag = (k: string, t: string) => {
      const p = w.d.people[w.people[k]!.id]!;
      w.d = applyOps(w.d, [{ type: "put", collection: "people", doc: { ...p, tags: [...p.tags, t] } }]);
    };
    ["Ava Lee", "Ben Cho", "Cara Diaz"].forEach((k) => tag(k, "Residency"));
    tag("jake", "Yoga");
    tag("sally", "Yoga");
    const conns = buildConnectionIndex(w.d);
    const fam = buildFamilyLayout(w.d, conns);
    const res = fam.groups.find((g) => g.title === "Residency")!;
    expect(res.memberIds).toHaveLength(3);
    expect(res.subtitle).toBe("Jordan's coworkers");
    // Families stay families in family mode
    expect(fam.groups.some((g) => g.title === "The Freemans")).toBe(true);

    const grp = buildFamilyLayout(w.d, conns, { mode: "groups" });
    const yoga = grp.groups.find((g) => g.title === "Yoga")!;
    // Whole families come along into the group
    expect(yoga.memberIds.sort()).toEqual([w.people.jake!.id, w.people.emma!.id, w.people.sally!.id, w.people.adam!.id].sort());
    expect(yoga.blocks.filter((b) => b.tree)).toHaveLength(2);
    expect(grp.groups.find((g) => g.circle === "household")!.memberIds).toContain(SELF_ID);
    expect([...grp.nodes.values()].filter((n) => !n.ghostOf)).toHaveLength(Object.keys(w.d.people).length);
  });
});

describe("kinship", () => {
  it("names family members relative to the user", () => {
    const w = ourMap();
    const g = (k: string, gender: "female" | "male") => {
      const p = w.d.people[w.people[k]!.id]!;
      w.d = applyOps(w.d, [{ type: "put", collection: "people", doc: { ...p, gender } }]);
    };
    g("mom", "female");
    g("dad", "male");
    g("sis", "female");
    g("lmom", "female");
    const nephew = w.P("nephew", "Leo Riley");
    w.R(nephew, w.people.sis!.id, "child");
    g("nephew", "male");
    const bil = w.P("bil", "Chris Lane");
    w.R(bil, w.people.sis!.id, "spouse");
    g("bil", "male");
    const conns = buildConnectionIndex(w.d);
    const t = (k: string) => householdRelation(w.people[k]!.id, w.d, conns).text;
    expect(t("dad")).toBe("Your dad");
    expect(t("sis")).toBe("Your sister");
    expect(t("lmom")).toBe("Your mother-in-law");
    expect(t("nephew")).toBe("Your nephew");
    expect(t("bil")).toBe("Your brother-in-law");
    // Kids of friends: "Sam's child", not "Sam's parent"
    expect(householdRelation(w.people.james!.id, w.d, conns).text).toMatch(/'s child$/);
  });

  it("puts grandparents, aunts and cousins in Dad's side / Mom's side", () => {
    const w = ourMap();
    const gender = (k: string, g: "female" | "male") => {
      const p = w.d.people[w.people[k]!.id]!;
      w.d = applyOps(w.d, [{ type: "put", collection: "people", doc: { ...p, gender: g } }]);
    };
    const dad = w.people.dad!.id;
    const mom = w.people.mom!.id;
    const gma = w.P("gma", "Rose Riley");
    const gpa = w.P("gpa", "Joe Riley");
    w.R(gma, gpa, "spouse");
    w.R(dad, gma, "child");
    w.R(dad, gpa, "child");
    const aunt = w.P("aunt", "Sue Riley");
    w.R(aunt, gma, "child");
    w.R(aunt, gpa, "child");
    const cousin = w.P("cousin", "Max Riley");
    w.R(cousin, aunt, "child");
    const mgma = w.P("mgma", "Ida Moss");
    w.R(mom, mgma, "child");
    gender("dad", "male");
    gender("mom", "female");
    gender("gma", "female");
    gender("aunt", "female");
    const conns = buildConnectionIndex(w.d);
    const L = buildFamilyLayout(w.d, conns);
    const dads = L.groups.find((g) => g.title === "Dad's side")!;
    expect(dads.memberIds.sort()).toEqual([gma, gpa, aunt, cousin].sort());
    expect(L.groups.find((g) => g.title === "Mom's side")!.memberIds).toEqual([mgma]);
    const core = L.groups.find((g) => g.subtitle === "Your family")!;
    expect(core.memberIds).toContain(dad);
    expect(core.memberIds).not.toContain(gma);
    // Dad is dotted into his side, linked back
    expect([...L.nodes.values()].some((n) => n.groupId === dads.id && n.ghostOf === dad && n.ghostLinked)).toBe(true);
    const t = (id: string) => householdRelation(id, w.d, conns).text;
    expect(t(gma)).toBe("Your grandma");
    expect(t(aunt)).toBe("Your aunt");
    expect(t(cousin)).toBe("Your cousin");
  });

  it("handles exes, half-siblings and step-siblings", () => {
    const w = ourMap();
    const gender = (id: string, g: "female" | "male") => {
      w.d = applyOps(w.d, [{ type: "put", collection: "people", doc: { ...w.d.people[id]!, gender: g } }]);
    };
    const dad = w.people.dad!.id;
    const sis = w.people.sis!.id;
    // Mom and dad are your parents; your sister has a daughter with an ex
    w.R(SELF_ID, w.people.mom!.id, "child");
    w.R(SELF_ID, dad, "child");
    w.R(sis, dad, "child");
    const ex = w.P("ex", "Tom Ray");
    const kid = w.P("kid", "Ava Ray");
    w.R(kid, sis, "child");
    w.R(kid, ex, "child");
    w.R(ex, sis, "ex");
    gender(kid, "female");
    // Dad has a son with Jill; Jill also has a daughter from someone else
    const jill = w.P("jill", "Jill Moe");
    const half = w.P("half", "Mike Riley");
    w.R(half, dad, "child");
    w.R(half, jill, "child");
    gender(half, "male");
    const zoe = w.P("zoe", "Zoe Moe");
    w.R(zoe, jill, "child");
    const conns = buildConnectionIndex(w.d);
    const t = (id: string) => householdRelation(id, w.d, conns).text;
    expect(t(kid)).toBe("Your niece");
    expect(t(half)).toBe("Your half-brother");
    expect(t(w.people.sis!.id)).toBe("Your sibling"); // same two parents: not "half"
    expect(t(ex)).toMatch(/^Ava's /);
    const L = buildFamilyLayout(w.d, conns);
    const fam = L.groups.find((g) => g.memberIds.includes(dad))!;
    // The exes sit inside the family tree, right beside the person they had a child with
    expect(fam.memberIds).toEqual(expect.arrayContaining([ex, jill, half, kid]));
    expect(fam.memberIds).not.toContain(zoe);
    const n = (id: string) => L.nodes.get(id)!;
    expect(n(ex).y).toBe(n(sis).y);
    expect(Math.abs(n(ex).x - n(sis).x)).toBe(NODE_W);
    expect(Math.abs(n(jill).x - n(dad).x)).toBeLessThanOrEqual(2 * NODE_W);
    expect(L.edges.some((e) => e.kind === "coparent" && [e.a, e.b].includes(ex))).toBe(true);
    // Step-sibling: dad marries Jill, so her daughter is your stepsister
    w.R(dad, jill, "spouse");
    gender(zoe, "female");
    expect(householdRelation(zoe, w.d, buildConnectionIndex(w.d)).text).toBe("Your stepsister");
  });

  it("keeps a spouse's family in one card even if a sibling isn't linked to the parents", () => {
    const w = ourMap();
    const jordan = w.people.jordan!.id;
    const jdad = w.P("jdad", "Randy Bowers");
    w.R(jdad, w.people.lmom!.id, "spouse");
    w.R(jordan, jdad, "child");
    const bro = w.P("bro", "Seth Bowers");
    w.R(bro, jordan, "sibling"); // only linked to her, not to her parents
    const bwife = w.P("bwife", "Hannah Bowers");
    w.R(bro, bwife, "spouse");
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d));
    const hers = L.groups.filter((g) => g.subtitle === "Jordan's family");
    expect(hers).toHaveLength(1);
    expect(hers[0]!.memberIds).toEqual(expect.arrayContaining([jdad, w.people.lmom!.id, bro, bwife]));
    // "The Bowers", not "The Bowerses"
    const lm = w.d.people[w.people.lmom!.id]!;
    w.d = applyOps(w.d, [{ type: "put", collection: "people", doc: { ...lm, name: "Julie Bowers" } }]);
    expect(buildFamilyLayout(w.d, buildConnectionIndex(w.d)).groups.some((g) => g.title === "The Bowers")).toBe(true);
  });

  it("close view keeps a shown family together in its category", () => {
    const w = ourMap();
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d), { mode: "close" });
    const friends = L.groups.find((g) => g.memberIds.includes(w.people.sam!.id))!;
    // Sam & Daniel's son sits with them, not in a separate "Through Daniel" card
    expect(friends.memberIds).toContain(w.people.james!.id);
    expect(friends.blocks.some((b) => b.tree && b.ids.includes(w.people.james!.id))).toBe(true);
  });

  it("marks people who have passed away", () => {
    const w = ourMap();
    const dad = w.people.dad!.id;
    const gpa = w.P("gpa", "Joe Riley");
    w.R(dad, gpa, "child");
    const out = saveChanges(w.d, { people: [{ id: gpa, deceased: true, death_date: "2019", birthday: "1938-02-03", gender: "male" }] });
    const d = applyOps(w.d, out.ops);
    expect(d.people[gpa]!.deceased).toBe(true);
    expect(householdRelation(gpa, d, buildConnectionIndex(d)).text).toBe("Your late grandpa");
    expect(lifeYears(d.people[gpa]!)).toBe("1938–2019");
  });

  it("splits a big family into households, siblings in birth order", () => {
    const w = ourMap();
    const sis = w.d.people[w.people.sis!.id]!;
    w.d = applyOps(w.d, [
      { type: "put", collection: "people", doc: { ...sis, birthday: "1990-01-01" } },
      { type: "put", collection: "people", doc: { ...w.d.people[SELF_ID]!, birthday: "1994-11-17" } },
    ]);
    const L = buildFamilyLayout(w.d, buildConnectionIndex(w.d));
    // Older sister left of (the stand-in for) you
    const ghostMe = [...L.nodes.values()].find((x) => x.ghostOf === SELF_ID && x.ghostLinked)!;
    expect(L.nodes.get(w.people.sis!.id)!.x).toBeLessThan(ghostMe.x);
    const fam = L.groups.find((g) => g.memberIds.includes(w.people.mom!.id))!;
    const parts = splitHouseholds(fam.memberIds, w.d);
    expect(parts.find((p) => p.includes(w.people.mom!.id))).toEqual(expect.arrayContaining([w.people.mom!.id, w.people.dad!.id]));
  });
});

describe("self + household", () => {
  it("creates the user and converts legacy relationToMe text", () => {
    let d = emptyDataset();
    const kate = newPerson("Kate", { relationToMe: "Sister" });
    const boss = newPerson("Dan", { relationToMe: "Boss" });
    const odd = newPerson("Zed", { relationToMe: "Guy from the gym" });
    d = applyOps(d, [kate, boss, odd].map((doc) => ({ type: "put" as const, collection: "people" as const, doc })));
    d = applyOps(d, migrationOps(d));
    expect(d.people[SELF_ID]?.isSelf).toBe(true);
    const conns = buildConnectionIndex(d);
    expect(householdRelation(kate.id, d, conns).text).toBe("Your sister");
    expect(householdRelation(boss.id, d, conns).text).toBe("Your boss");
    expect(d.people[kate.id]!.relationToMe).toBeUndefined();
    expect(d.people[odd.id]!.relationToMe).toBe("Guy from the gym");
    expect(migrationOps(d)).toEqual([]); // idempotent
  });

  it("maps relation words", () => {
    expect(relationFromText("Wife")).toEqual({ type: "spouse", label: "wife" });
    expect(relationFromText("college friend")).toEqual({ type: "friend", label: "college friend" });
    expect(relationFromText("Mother-in-law")?.type).toBe("relative");
    expect(relationFromText("Coworker")).toEqual({ type: "coworker" });
  });

  it("describes shared and partner-side people", () => {
    const w = ourMap();
    const conns = buildConnectionIndex(w.d);
    expect(householdRelation(w.people.sam!.id, w.d, conns).text).toBe("Friend of you & Jordan");
    expect(householdRelation(w.people.jordan!.id, w.d, conns).text).toBe("Your wife");
    expect(householdRelation(w.people["Ava Lee"]!.id, w.d, conns).text).toBe("Jordan's coworker");
    expect(householdRelation(w.people.jake!.id, w.d, conns).text).toBe("Your friend · from college");
    expect(householdRelation(w.people.james!.id, w.d, conns).side).toBe("other");
  });

  it("moves a wedding date from an event note onto the couple", () => {
    const w = ourMap();
    const { sam, daniel } = w.people;
    w.d = applyOps(w.d, [{ type: "put", collection: "notes", doc: newNote([sam!.id, daniel!.id], "Sam and Daniel got married on June 11, 2022.", { kind: "event", date: "2022-06-11" }) }]);
    w.d = applyOps(w.d, migrationOps(w.d));
    const rel = Object.values(w.d.relationships).find((r) => r.type === "spouse" && [r.a, r.b].includes(sam!.id));
    expect(rel?.since).toBe("2022-06-11");
  });

  it("lets the assistant link to the user and edit notes", () => {
    const w = ourMap();
    const sam = w.people.sam!;
    const n = newNote([sam.id], "Sam and Daniel got married in 2022.", { kind: "event", date: "2022" });
    w.d = applyOps(w.d, [{ type: "put", collection: "notes", doc: n }]);
    const out = saveChanges(w.d, {
      people: [{ ref: "kim", name: "Kim Ray" }],
      relationships: [
        { from: "kim", to: "me", type: "friend", label: "from church" },
        { from: sam.id, to: w.people.daniel!.id, type: "spouse", since: "2022-06-11" },
      ],
      update_notes: [{ id: n.id, body: "Sam and Daniel got married.", date: "2022-06-11" }],
      delete_notes: [],
      delete_people: ["me"],
    });
    const d = applyOps(w.d, out.ops);
    expect(d.people[SELF_ID]).toBeDefined();
    expect(d.notes[n.id]!.date).toBe("2022-06-11");
    const kim = Object.values(d.people).find((p) => p.name === "Kim Ray")!;
    expect(householdRelation(kim.id, d, buildConnectionIndex(d)).text).toBe("Your friend · from church");
    expect(Object.values(d.relationships).find((r) => r.type === "spouse" && r.a !== SELF_ID && r.b !== SELF_ID && [r.a, r.b].includes(sam.id))?.since).toBe("2022-06-11");
    expect((out.result as { warnings?: string[] }).warnings).toContain("The user can't be deleted.");
  });
});
