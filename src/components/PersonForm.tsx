import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { getData, useData } from "../data/store";
import { isPartialDate, normalizeBirthday } from "../lib/dates";
import { applyOps, newPerson, relationshipOp } from "../lib/ops";
import { REL_DEFS, firstName, roleOfOther } from "../lib/relationships";
import { SELF_ID, partnerOf, relationFromText } from "../lib/self";
import type { Dataset, Fact, Op, Person, RelType, Relationship } from "../lib/types";
import { clean, newId } from "../lib/util";
import { Modal } from "./Modal";
import { TagInput } from "./TagInput";
import { toast } from "./toastStore";
import { useUI } from "./uiStore";

type Draft = {
  name: string;
  nickname: string;
  gender: "" | "female" | "male";
  deceased: boolean;
  deathDate: string;
  meType: RelType | "";
  meLabel: string;
  alsoPartner: boolean;
  occupation: string;
  company: string;
  location: string;
  birthdayMonthDay: string; // MM-DD
  birthdayYear: string;
  howWeMet: string;
  email: string;
  phone: string;
  about: string;
  tags: string[];
  facts: Fact[];
};

const ME_OPTIONS: Array<[RelType, string]> = [
  ["spouse", "Spouse"],
  ["partner", "Partner"],
  ["parent", "Parent"],
  ["child", "Child"],
  ["sibling", "Sibling"],
  ["relative", "Relative (cousin, in-law…)"],
  ["friend", "Friend"],
  ["coworker", "Coworker"],
  ["manager", "Boss / manager"],
  ["report", "Direct report"],
  ["classmate", "Classmate"],
  ["neighbor", "Neighbor"],
  ["roommate", "Roommate"],
  ["mentor", "Mentor"],
  ["mentee", "Mentee"],
  ["acquaintance", "Acquaintance"],
  ["ex", "Ex"],
  ["other", "Other"],
];
const SHAREABLE = new Set<RelType>(["friend", "neighbor", "acquaintance", "classmate", "coworker", "relative", "other"]);

const between = (d: Dataset, a: string, b: string) =>
  Object.values(d.relationships).filter((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));

/** The person's link to the user: what they are to "me". */
function linkToMe(d: Dataset, id: string): { rel?: Relationship; type?: RelType } {
  const rel = between(d, id, SELF_ID)[0];
  return rel ? { rel, type: roleOfOther(rel, SELF_ID) } : {};
}

function toDraft(p: Person | undefined, initialName: string, d: Dataset): Draft {
  const b = p?.birthday;
  const me = p ? linkToMe(d, p.id) : {};
  const legacy = !me.type && p?.relationToMe ? relationFromText(p.relationToMe) : null;
  const partner = partnerOf(d);
  const meType = me.type ?? legacy?.type ?? "";
  return {
    name: p?.name ?? initialName,
    nickname: p?.nickname ?? "",
    gender: p?.gender ?? "",
    deceased: !!p?.deceased,
    deathDate: p?.deathDate ?? "",
    meType,
    meLabel: me.rel?.label ?? legacy?.label ?? "",
    alsoPartner: !!(p && partner && meType && between(d, p.id, partner.id).some((r) => roleOfOther(r, partner.id) === meType)),
    occupation: p?.occupation ?? "",
    company: p?.company ?? "",
    location: p?.location ?? "",
    birthdayMonthDay: b ? b.slice(-5) : "",
    birthdayYear: b && !b.startsWith("--") ? b.slice(0, 4) : "",
    howWeMet: p?.howWeMet ?? "",
    email: p?.email ?? "",
    phone: p?.phone ?? "",
    about: p?.about ?? "",
    tags: p?.tags ?? [],
    facts: p?.facts ?? [],
  };
}

export function PersonFormModal() {
  const { open, personId, initialName, onCreated } = useUI((s) => s.personForm);
  const close = useUI((s) => s.closePersonForm);
  const person = useData((s) => (personId ? s.people[personId] : undefined));
  const commit = useData((s) => s.commit);
  const navigate = useNavigate();
  const [d, setD] = useState<Draft>(() => toDraft(undefined, "", getData()));
  const partner = useData((s) => partnerOf(s));
  const isSelf = personId === SELF_ID;
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (open) {
      setD(toDraft(person, initialName ?? "", getData()));
      setMore(Boolean(person));
    }
  }, [open, personId]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const save = () => {
    const name = d.name.trim();
    if (!name) return;
    let birthday: string | undefined;
    if (d.birthdayMonthDay) {
      const md = d.birthdayMonthDay.replace("/", "-");
      birthday = normalizeBirthday(/^\d{4}$/.test(d.birthdayYear) ? `${d.birthdayYear}-${md}` : `--${md}`);
    }
    const fields = {
      name,
      nickname: clean(d.nickname),
      gender: d.gender || undefined,
      deceased: d.deceased || undefined,
      deathDate: d.deceased && isPartialDate(d.deathDate.trim()) ? d.deathDate.trim() : undefined,
      occupation: clean(d.occupation),
      company: clean(d.company),
      location: clean(d.location),
      birthday,
      howWeMet: clean(d.howWeMet),
      email: clean(d.email),
      phone: clean(d.phone),
      about: clean(d.about),
      tags: d.tags,
      facts: d.facts.filter((f) => f.label.trim() && f.value.trim()),
    };
    if (person) {
      const next: Person = { id: person.id, createdAt: person.createdAt, favorite: person.favorite, ...(person.isSelf ? { isSelf: true } : {}), ...fields, updatedAt: Date.now() };
      for (const k of Object.keys(next) as (keyof Person)[]) if (next[k] === undefined) delete next[k];
      commit([{ type: "put", collection: "people", doc: next }, ...linkOps(next.id, person)]);
      toast("Saved", { tone: "success" });
    } else {
      const p = newPerson(name, fields);
      for (const k of Object.keys(p) as (keyof Person)[]) if (p[k] === undefined) delete p[k];
      commit([{ type: "put", collection: "people", doc: p }, ...linkOps(p.id)]);
      toast(`Added ${name}`, { tone: "success" });
      if (onCreated) onCreated(p.id);
      else navigate(`/people/${p.id}`);
    }
    close();
  };

  /** Ops that make the person's link to the user (and optionally the partner) match the form. */
  function linkOps(id: string, existing?: Person): Op[] {
    if (id === SELF_ID) return [];
    let data = getData();
    if (!existing) data = { ...data, people: { ...data.people, [id]: newPerson(d.name, {}) } };
    const ops: Op[] = [];
    const emit = (op: Op | null) => {
      if (!op) return;
      ops.push(op);
      data = applyOps(data, [op]);
    };
    const current = linkToMe(data, id);
    const label = d.meLabel.trim() || undefined;
    if (current.rel && current.type !== d.meType) emit({ type: "del", collection: "relationships", id: current.rel.id });
    if (d.meType) {
      if (current.rel && current.type === d.meType) {
        if ((current.rel.label ?? undefined) !== label) {
          const next: Relationship = { ...current.rel };
          if (label) next.label = label;
          else delete next.label;
          emit({ type: "put", collection: "relationships", doc: next });
        }
      } else emit(relationshipOp(data, id, SELF_ID, d.meType, label));
    }
    if (partner && partner.id !== id) {
      const withPartner = between(data, id, partner.id);
      const shared = withPartner.find((r) => roleOfOther(r, partner.id) === d.meType);
      if (d.alsoPartner && d.meType && SHAREABLE.has(d.meType)) {
        if (!shared) emit(relationshipOp(data, id, partner.id, d.meType, label));
      } else if (shared && toDraft(existing, "", getData()).alsoPartner) {
        emit({ type: "del", collection: "relationships", id: shared.id });
      }
    }
    return ops;
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={isSelf ? "Your details" : person ? `Edit ${person.name}` : "Add person"}
      wide
      footer={
        <>
          <button className="btn-ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={save} disabled={!d.name.trim()}>
            {person ? "Save" : "Add person"}
          </button>
        </>
      }
    >
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name" className="sm:col-span-2">
          <input className="input" autoFocus value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Sally Jenkins" />
        </Field>
        {!isSelf && (
          <Field label="Who are they to you?">
            <div className="flex gap-2">
              <select className="input w-auto min-w-0 flex-1" value={d.meType} onChange={(e) => set("meType", e.target.value as RelType | "")}>
                <option value="">Not directly</option>
                {ME_OPTIONS.map(([t, label]) => (
                  <option key={t} value={t}>
                    {label}
                  </option>
                ))}
              </select>
              {d.meType && (
                <input className="input w-0 flex-1" value={d.meLabel} onChange={(e) => set("meLabel", e.target.value)} placeholder={d.meType === "relative" ? "cousin, aunt…" : "from college…"} />
              )}
            </div>
            {partner && d.meType && SHAREABLE.has(d.meType) && (
              <label className="mt-1.5 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <input type="checkbox" checked={d.alsoPartner} onChange={(e) => set("alsoPartner", e.target.checked)} className="size-4 accent-brand-600" />
                {firstName(partner.name)}'s {REL_DEFS[d.meType].label.toLowerCase()} too
              </label>
            )}
          </Field>
        )}
        <Field label="What they do">
          <input className="input" value={d.occupation} onChange={(e) => set("occupation", e.target.value)} placeholder="Nurse" />
        </Field>
        <Field label="Groups (residency, yoga, work, church…)" className="sm:col-span-2">
          <TagInput value={d.tags} onChange={(t) => set("tags", t)} />
        </Field>
        <Field label="How you met" className="sm:col-span-2">
          <input className="input" value={d.howWeMet} onChange={(e) => set("howWeMet", e.target.value)} placeholder="Through Jake at yoga" />
        </Field>

        {!more ? (
          <button type="button" className="btn-ghost justify-start sm:col-span-2" onClick={() => setMore(true)}>
            <Plus className="size-4" /> More details (birthday, contact, facts…)
          </button>
        ) : (
          <>
            <Field label="Nickname">
              <input className="input" value={d.nickname} onChange={(e) => set("nickname", e.target.value)} />
            </Field>
            <Field label="Gender (for words like sister / brother)">
              <select className="input" value={d.gender} onChange={(e) => set("gender", e.target.value as Draft["gender"])}>
                <option value="">Not set</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </Field>
            <Field label="Company / school">
              <input className="input" value={d.company} onChange={(e) => set("company", e.target.value)} />
            </Field>
            <Field label="Lives in">
              <input className="input" value={d.location} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <Field label="Birthday (month-day, optional year)">
              <div className="flex gap-2">
                <input
                  className="input"
                  value={d.birthdayMonthDay}
                  onChange={(e) => set("birthdayMonthDay", e.target.value)}
                  placeholder="MM-DD"
                  inputMode="numeric"
                  maxLength={5}
                />
                <input
                  className="input w-24"
                  value={d.birthdayYear}
                  onChange={(e) => set("birthdayYear", e.target.value.replace(/\D/g, ""))}
                  placeholder="Year"
                  inputMode="numeric"
                  maxLength={4}
                />
              </div>
            </Field>
            {!isSelf && (
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                  <input type="checkbox" checked={d.deceased} onChange={(e) => set("deceased", e.target.checked)} className="size-4 accent-brand-600" />
                  Passed away
                </label>
                {d.deceased && (
                  <input
                    className="input mt-2"
                    value={d.deathDate}
                    onChange={(e) => set("deathDate", e.target.value)}
                    placeholder="When (optional): 2019, 2019-04 or 2019-04-12"
                  />
                )}
              </div>
            )}
            <Field label="Email">
              <input className="input" type="email" value={d.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="Phone">
              <input className="input" type="tel" value={d.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="About" className="sm:col-span-2">
              <textarea className="input min-h-20" value={d.about} onChange={(e) => set("about", e.target.value)} placeholder="Anything worth remembering…" />
            </Field>
            <div className="sm:col-span-2">
              <span className="label">Facts</span>
              <div className="space-y-2">
                {d.facts.map((f, i) => (
                  <div key={f.id} className="flex gap-2">
                    <input
                      className="input w-2/5"
                      value={f.label}
                      placeholder="Favorite drink"
                      onChange={(e) => set("facts", d.facts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                    />
                    <input
                      className="input flex-1"
                      value={f.value}
                      placeholder="Oat latte"
                      onChange={(e) => set("facts", d.facts.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                    />
                    <button type="button" className="icon-btn" onClick={() => set("facts", d.facts.filter((_, j) => j !== i))} aria-label="Remove fact">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn-secondary" onClick={() => set("facts", [...d.facts, { id: newId("f_"), label: "", value: "" }])}>
                  <Plus className="size-4" /> Add fact
                </button>
              </div>
            </div>
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={className}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}
