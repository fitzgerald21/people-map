import { toast } from "../components/toastStore";
import { newNote, newPerson, relationshipOp, applyOps } from "../lib/ops";
import type { Dataset, Op, RelType } from "../lib/types";
import { getData, useData } from "./store";
import { SELF_ID } from "../lib/self";

/** A small, realistic demo network so the app can be explored before adding real people. */
export function loadSampleData() {
  const year = new Date().getFullYear();
  const P = (name: string, f: Parameters<typeof newPerson>[1] = {}) => newPerson(name, f);
  const jordan = P("Jordan Lee", { occupation: "Pediatrics resident", company: "Children's Hospital", birthday: "1993-02-08", tags: ["Residency"] });
  const jake = P("Jake Freeman", { occupation: "Physical therapist", location: "Austin", tags: ["Yoga"], howWeMet: "Tuesday night yoga class", birthday: "--06-21", facts: [{ id: "f1", label: "Favorite coffee", value: "Cortado" }] });
  const emma = P("Emma Freeman", { occupation: "Architect", company: "Studio North", tags: ["Yoga"] });
  const sally = P("Sally Park", { tags: ["Yoga"], howWeMet: "Met through Jake Freeman — they're friends from yoga", occupation: "Pediatric nurse" });
  const adam = P("Adam Park", { occupation: "High school chemistry teacher" });
  const jack = P("Jack Park", { about: "Loves dinosaurs and Lego.", facts: [{ id: "f2", label: "Age", value: "7" }] });
  const kate = P("Kate Rivera", { location: "Denver", birthday: "1991-04-12", facts: [{ id: "f3", label: "Allergy", value: "Shellfish" }] });
  const marco = P("Marco Rivera", { occupation: "Software engineer", company: "Shopify" });
  const priya = P("Priya Shah", { occupation: "Product manager", company: "Acme", tags: ["Acme"], favorite: true });
  const dan = P("Dan Okafor", { occupation: "Engineering director", company: "Acme", tags: ["Acme"] });
  const nina = P("Nina Patel", { occupation: "Pediatrics resident", tags: ["Residency"] });
  const omar = P("Omar Haddad", { occupation: "Pediatrics resident", tags: ["Residency"] });
  const lily = P("Lily Shah", { occupation: "Med student" });
  const people = [jordan, jake, emma, sally, adam, jack, kate, marco, priya, dan, nina, omar, lily];

  let data: Dataset = getData();
  const ops: Op[] = people.map((doc) => ({ type: "put", collection: "people", doc }));
  data = applyOps(data, ops);
  const rel = (a: string, b: string, t: RelType, label?: string, since?: string) => {
    const op = relationshipOp(data, a, b, t, label, since);
    if (op) {
      ops.push(op);
      data = applyOps(data, [op]);
    }
  };
  rel(jordan.id, SELF_ID, "spouse", "wife", "2019-09-14");
  rel(kate.id, SELF_ID, "sibling", "sister");
  rel(kate.id, marco.id, "spouse");
  rel(jake.id, SELF_ID, "friend", "from yoga");
  rel(jake.id, jordan.id, "friend");
  rel(jake.id, emma.id, "spouse");
  rel(sally.id, jake.id, "friend", "from yoga");
  rel(adam.id, sally.id, "spouse");
  rel(jack.id, sally.id, "child");
  rel(jack.id, adam.id, "child");
  rel(priya.id, SELF_ID, "coworker");
  rel(dan.id, SELF_ID, "manager", "boss");
  rel(priya.id, dan.id, "report");
  rel(nina.id, jordan.id, "coworker", "residency");
  rel(omar.id, jordan.id, "coworker", "residency");
  rel(lily.id, priya.id, "sibling");

  ops.push(
    { type: "put", collection: "notes", doc: newNote([sally.id, adam.id, jack.id], "Going on a ski trip", { kind: "event", date: `${year + 1}-03`, source: "manual" }) },
    { type: "put", collection: "notes", doc: newNote([kate.id, marco.id], "Expecting their first baby", { kind: "event", date: `${year + 1}-06`, source: "manual" }) },
    { type: "put", collection: "notes", doc: newNote([priya.id], "Training for the Austin half marathon. Ask how it's going!", { source: "manual" }) },
    { type: "put", collection: "notes", doc: newNote([jake.id, emma.id], "Just bought a house in Mueller", { source: "manual" }) },
  );
  const inverse = useData.getState().commit(ops);
  toast("Loaded sample people", { tone: "success", action: { label: "Undo", run: () => useData.getState().commit(inverse) } });
}
