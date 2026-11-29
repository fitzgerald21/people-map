import { describe, expect, it } from "vitest";
import { applyOps, inverseOps, newPerson } from "../lib/ops";
import { connectionsOf } from "../lib/relationships";
import { emptyDataset, type Dataset } from "../lib/types";
import { buildContext } from "./prompt";
import { executeTool, saveChanges } from "./tools";

function seed(): Dataset {
  const d = emptyDataset();
  const jake = { ...newPerson("Jake Freeman"), id: "p_jake", tags: ["Yoga"] };
  d.people[jake.id] = jake;
  return d;
}

describe("save_changes", () => {
  it("handles the Sally example end to end", () => {
    const data = seed();
    const out = saveChanges(data, {
      people: [
        { ref: "sally", name: "Sally", how_we_met: "Met through Jake Freeman (friends from yoga)", tags: ["yoga"] },
        { ref: "jack", name: "Jack" },
        { ref: "adam", name: "Adam" },
      ],
      relationships: [
        { from: "sally", to: "p_jake", type: "friend", label: "from yoga" },
        { from: "jack", to: "sally", type: "child" },
        { from: "adam", to: "sally", type: "spouse" },
        { from: "jack", to: "adam", type: "child" },
      ],
      notes: [{ people: ["sally", "adam", "jack"], body: "Going on a ski trip", kind: "event", date: "2027-03" }],
    });
    const next = applyOps(data, out.ops);
    expect(Object.keys(next.people)).toHaveLength(4);
    expect(Object.keys(next.relationships)).toHaveLength(4);
    const sally = Object.values(next.people).find((p) => p.name === "Sally")!;
    expect(sally.tags).toEqual(["Yoga"]);
    const conns = connectionsOf(next, sally.id).map((c) => `${c.role}:${c.person.name}`);
    expect(conns).toEqual(["spouse:Adam", "child:Jack", "friend:Jake Freeman"]);
    const note = Object.values(next.notes)[0]!;
    expect(note.personIds).toHaveLength(3);
    expect(note.kind).toBe("event");
    expect(note.date).toBe("2027-03");
    expect(out.changes.filter((c) => c.kind === "created")).toHaveLength(3);
  });

  it("updates existing people without clobbering other fields", () => {
    const data = seed();
    const out = saveChanges(data, {
      people: [{ id: "p_jake", occupation: "Dentist", facts: [{ label: "favorite drink", value: "Oat latte" }] }],
    });
    const jake = applyOps(data, out.ops).people.p_jake!;
    expect(jake.occupation).toBe("Dentist");
    expect(jake.tags).toEqual(["Yoga"]);
    expect(jake.facts[0]).toMatchObject({ label: "Favorite drink", value: "Oat latte" });
    // Updating a fact by label replaces its value
    const out2 = saveChanges(applyOps(data, out.ops), {
      people: [{ id: "p_jake", facts: [{ label: "Favorite drink", value: "Cold brew" }] }],
    });
    expect(applyOps(applyOps(data, out.ops), out2.ops).people.p_jake!.facts).toHaveLength(1);
  });

  it("dedupes relationships expressed in either direction", () => {
    let data = seed();
    const a = saveChanges(data, { people: [{ ref: "kid", name: "Mia" }], relationships: [{ from: "kid", to: "p_jake", type: "child" }] });
    data = applyOps(data, a.ops);
    const mia = Object.values(data.people).find((p) => p.name === "Mia")!;
    const b = saveChanges(data, { relationships: [{ from: "p_jake", to: mia.id, type: "parent" }] });
    expect(b.ops).toHaveLength(0);
  });

  it("warns instead of failing on unknown references and bad dates", () => {
    const out = saveChanges(seed(), {
      relationships: [{ from: "nobody", to: "p_jake", type: "friend" }],
      notes: [{ people: ["p_jake"], body: "Birthday party", kind: "event", date: "next march" }],
    });
    const r = out.result as { warnings: string[]; notes_added: number };
    expect(r.warnings.length).toBe(2);
    expect(r.notes_added).toBe(1);
  });

  it("warns about likely duplicates", () => {
    const out = saveChanges(seed(), { people: [{ ref: "j", name: "jake freeman" }] });
    expect((out.result as { warnings: string[] }).warnings[0]).toMatch(/already exists/);
  });

  it("merges duplicates and moves connections", () => {
    let data = seed();
    const a = saveChanges(data, {
      people: [{ ref: "dup", name: "Jake F", occupation: "Chef" }, { ref: "kid", name: "Leo" }],
      relationships: [{ from: "kid", to: "dup", type: "child" }],
    });
    data = applyOps(data, a.ops);
    const dup = Object.values(data.people).find((p) => p.name === "Jake F")!;
    const m = saveChanges(data, { merge_people: [{ keep: "p_jake", remove: dup.id }] });
    data = applyOps(data, m.ops);
    expect(data.people[dup.id]).toBeUndefined();
    expect(data.people.p_jake!.occupation).toBe("Chef");
    expect(connectionsOf(data, "p_jake").map((c) => c.person.name)).toEqual(["Leo"]);
  });

  it("is fully undoable", () => {
    const data = seed();
    const out = saveChanges(data, {
      people: [{ id: "p_jake", occupation: "Dentist" }, { ref: "s", name: "Sam" }],
      relationships: [{ from: "s", to: "p_jake", type: "sibling" }],
    });
    const inv = inverseOps(data, out.ops);
    const after = applyOps(data, out.ops);
    expect(applyOps(after, inv)).toEqual(data);
  });
});

describe("read tools", () => {
  it("search and get_person return useful info", () => {
    const data = seed();
    const s = executeTool(data, "search_people", { query: "yoga" }).result as { results: Array<{ id: string }> };
    expect(s.results[0]!.id).toBe("p_jake");
    const g = executeTool(data, "get_person", { ids: ["p_jake", "nope"] }).result as { people: Array<{ name?: string; error?: string }> };
    expect(g.people[0]!.name).toBe("Jake Freeman");
    expect(g.people[1]!.error).toBe("not found");
  });

  it("builds a directory context with today's date", () => {
    const ctx = buildContext(seed(), new Date(2026, 10, 29));
    expect(ctx).toContain("Today is Sunday, 2026-11-29");
    expect(ctx).toContain("[p_jake] Jake Freeman");
  });
});
