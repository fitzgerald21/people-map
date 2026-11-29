import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useData } from "../data/store";
import { normalizeBirthday } from "../lib/dates";
import { newPerson } from "../lib/ops";
import type { Fact, Person } from "../lib/types";
import { clean, newId } from "../lib/util";
import { Modal } from "./Modal";
import { TagInput } from "./TagInput";
import { toast } from "./toastStore";
import { useUI } from "./uiStore";

type Draft = {
  name: string;
  nickname: string;
  relationToMe: string;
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

function toDraft(p?: Person, initialName = ""): Draft {
  const b = p?.birthday;
  return {
    name: p?.name ?? initialName,
    nickname: p?.nickname ?? "",
    relationToMe: p?.relationToMe ?? "",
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
  const [d, setD] = useState<Draft>(() => toDraft());
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (open) {
      setD(toDraft(person, initialName));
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
      relationToMe: clean(d.relationToMe),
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
      const next: Person = { id: person.id, createdAt: person.createdAt, favorite: person.favorite, ...fields, updatedAt: Date.now() };
      for (const k of Object.keys(next) as (keyof Person)[]) if (next[k] === undefined) delete next[k];
      commit([{ type: "put", collection: "people", doc: next }]);
      toast("Saved", { tone: "success" });
    } else {
      const p = newPerson(name, fields);
      for (const k of Object.keys(p) as (keyof Person)[]) if (p[k] === undefined) delete p[k];
      commit([{ type: "put", collection: "people", doc: p }]);
      toast(`Added ${name}`, { tone: "success" });
      if (onCreated) onCreated(p.id);
      else navigate(`/people/${p.id}`);
    }
    close();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={person ? `Edit ${person.name}` : "Add person"}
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
        <Field label="Who are they to you?">
          <input className="input" value={d.relationToMe} onChange={(e) => set("relationToMe", e.target.value)} placeholder="Friend, Coworker, Cousin…" />
        </Field>
        <Field label="What they do">
          <input className="input" value={d.occupation} onChange={(e) => set("occupation", e.target.value)} placeholder="Nurse" />
        </Field>
        <Field label="Tags" className="sm:col-span-2">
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
