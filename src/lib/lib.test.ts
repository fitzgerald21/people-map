import { describe, expect, it } from "vitest";
import { daysUntilBirthday, formatPartialDate, isUpcoming, normalizeBirthday, ageFromBirthday } from "./dates";
import { applyOps, deletePersonOps, newNote, newPerson, relationshipOp } from "./ops";
import { buildConnectionIndex, canonicalize, describeConnections } from "./relationships";
import { buildSearchIndex, search } from "./search";
import { planImport } from "./importPlan";
import { DEFAULT_SELF_NAME, SELF_ID } from "./self";
import { emptyDataset, type Op, type Person } from "./types";

describe("relationships", () => {
  it("canonicalizes directed and symmetric types", () => {
    expect(canonicalize("kid", "mom", "child")).toEqual({ a: "mom", b: "kid", type: "parent" });
    expect(canonicalize("z", "a", "spouse")).toEqual({ a: "a", b: "z", type: "spouse" });
  });

  it("describes a person relative to others", () => {
    let d = emptyDataset();
    const mom = newPerson("Sally Smith");
    const kid = newPerson("Jack Smith");
    d = applyOps(d, [
      { type: "put", collection: "people", doc: mom },
      { type: "put", collection: "people", doc: kid },
    ]);
    d = applyOps(d, [relationshipOp(d, kid.id, mom.id, "child")!]);
    const idx = buildConnectionIndex(d);
    expect(describeConnections(idx.get(kid.id))).toBe("Child of Sally");
    expect(describeConnections(idx.get(mom.id))).toBe("Parent of Jack");
  });
});

describe("ops", () => {
  it("cascades person deletion", () => {
    let d = emptyDataset();
    const a = newPerson("A");
    const b = newPerson("B");
    d = applyOps(d, [
      { type: "put", collection: "people", doc: a },
      { type: "put", collection: "people", doc: b },
    ]);
    d = applyOps(d, [
      relationshipOp(d, a.id, b.id, "friend")!,
      { type: "put", collection: "notes", doc: newNote([a.id], "solo") },
      { type: "put", collection: "notes", doc: newNote([a.id, b.id], "shared") },
    ]);
    d = applyOps(d, deletePersonOps(d, a.id));
    expect(Object.keys(d.relationships)).toHaveLength(0);
    const notes = Object.values(d.notes);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.personIds).toEqual([b.id]);
  });
});

describe("search", () => {
  it("ranks name matches over field and related matches", () => {
    let d = emptyDataset();
    const jack = newPerson("Jack Turner");
    const sally = newPerson("Sally Turner", { facts: [{ id: "f", label: "Hobby", value: "jacks" }] });
    const bob = newPerson("Bob", { occupation: "Lumberjack" });
    d = applyOps(d, [jack, sally, bob].map((doc) => ({ type: "put", collection: "people", doc }) as const));
    d = applyOps(d, [relationshipOp(d, jack.id, sally.id, "child")!]);
    const idx = buildSearchIndex(d, buildConnectionIndex(d));
    const res = search(idx, "jack");
    expect(res[0]!.person.name).toBe("Jack Turner");
    expect(res.map((r) => r.person.name)).toContain("Bob");
    expect(search(idx, "sally turner")[0]!.person.name).toBe("Sally Turner");
    expect(search(idx, "zzz")).toHaveLength(0);
  });
});

describe("dates", () => {
  const now = new Date(2026, 10, 29);
  it("formats and compares partial dates", () => {
    expect(formatPartialDate("2027-03")).toBe("March 2027");
    expect(formatPartialDate("2027-03-14")).toBe("Mar 14, 2027");
    expect(isUpcoming("2026-11", now)).toBe(true);
    expect(isUpcoming("2026-10-30", now)).toBe(false);
    expect(isUpcoming("2027", now)).toBe(true);
  });
  it("handles birthdays", () => {
    expect(normalizeBirthday("3/14")).toBe("--03-14");
    expect(normalizeBirthday("1990-03-14")).toBe("1990-03-14");
    expect(normalizeBirthday("garbage")).toBeUndefined();
    expect(daysUntilBirthday("--11-30", now)).toBe(1);
    expect(daysUntilBirthday("--11-29", now)).toBe(0);
    expect(ageFromBirthday("1990-12-01", now)).toBe(35);
  });
});

describe("planImport", () => {
  const put = (doc: Person): Op => ({ type: "put", collection: "people", doc });

  it("copies everything into an empty account, replacing the auto-created Me", () => {
    const sam = newPerson("Sam");
    const me: Person = { ...newPerson("Ryan", { isSelf: true }), id: SELF_ID, updatedAt: 1 };
    const local = applyOps(emptyDataset(), [put(sam), put(me), { type: "put", collection: "notes", doc: newNote([sam.id], "Likes tea") }]);
    const cloud = applyOps(emptyDataset(), [put({ ...newPerson(DEFAULT_SELF_NAME, { isSelf: true }), id: SELF_ID })]);
    const ops = planImport(local, cloud);
    expect(ops).toHaveLength(3);
    expect(ops.find((o) => o.type === "put" && o.doc.id === SELF_ID)).toMatchObject({ doc: { name: "Ryan" } });
  });

  it("keeps a newer edit already in the account", () => {
    const old = { ...newPerson("Sam"), updatedAt: 1 };
    const local = applyOps(emptyDataset(), [put(old)]);
    const cloud = applyOps(emptyDataset(), [put({ ...old, name: "Samantha", updatedAt: 2 })]);
    expect(planImport(local, cloud)).toEqual([]);
  });

  it("never lets an untouched Me overwrite the real one", () => {
    const placeholder = { ...newPerson(DEFAULT_SELF_NAME, { isSelf: true }), id: SELF_ID, updatedAt: 9 };
    const real = { ...newPerson("Ryan", { isSelf: true }), id: SELF_ID, updatedAt: 1 };
    expect(planImport(applyOps(emptyDataset(), [put(placeholder)]), applyOps(emptyDataset(), [put(real)]))).toEqual([]);
  });

  it("fills in fields the rules require", () => {
    const sam = { ...newPerson("Sam"), tags: undefined } as unknown as Person;
    const [op] = planImport(applyOps(emptyDataset(), [put(sam)]), emptyDataset());
    expect(op).toMatchObject({ doc: { tags: [], facts: [] } });
  });
});
