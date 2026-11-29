import {
  ArrowLeft,
  Briefcase,
  Cake,
  CalendarDays,
  GitMerge,
  Handshake,
  Mail,
  MapPin,
  MoreHorizontal,
  Network,
  Pencil,
  Phone,
  Plus,
  StickyNote,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Avatar, AvatarStack } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { PersonPicker } from "../components/PersonPicker";
import { TagChip } from "../components/TagInput";
import { toast } from "../components/toastStore";
import { useUI } from "../components/uiStore";
import { getData, useConnectionIndex, useData } from "../data/store";
import { SELF_ID, displayName, householdRelation, lifeYears } from "../lib/self";
import {
  ageFromBirthday,
  daysUntilBirthday,
  formatBirthday,
  formatPartialDate,
  isPartialDate,
  isUpcoming,
  partialDateKey,
  relativeTime,
} from "../lib/dates";
import { deletePersonOps, mergePeopleOps, newNote, newPerson, relationshipOp } from "../lib/ops";
import { GROUP_LABELS, REL_DEFS, REL_TYPES, type Connection, type RelGroup } from "../lib/relationships";
import type { Note, NoteKind, Person, RelType } from "../lib/types";
import { cx } from "../lib/util";
import { firstName as firstNameOf } from "../lib/relationships";

export function PersonDetail({ id }: { id: string }) {
  const person = useData((s) => s.people[id]);
  const conns = useConnectionIndex().get(id);
  const navigate = useNavigate();

  if (!person) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-sm text-zinc-500">
        This person doesn't exist (anymore).
        <Link to="/people" className="btn-secondary">
          Back to people
        </Link>
      </div>
    );
  }

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-4 md:px-8 md:py-6">
        <button className="btn-ghost -ml-2 mb-2 md:hidden" onClick={() => navigate("/people")}>
          <ArrowLeft className="size-4" /> People
        </button>
        <Header person={person} />
        <QuickNote person={person} />
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
          <div className="space-y-5">
            <Details person={person} />
            <Connections person={person} conns={conns ?? []} />
          </div>
          <Timeline person={person} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Header({ person }: { person: Person }) {
  const commit = useData((s) => s.commit);
  const openPersonForm = useUI((s) => s.openPersonForm);
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [merging, setMerging] = useState(false);

  const toggleFav = () =>
    commit([{ type: "put", collection: "people", doc: { ...person, favorite: !person.favorite, updatedAt: Date.now() } }]);

  const remove = () => {
    setMenu(false);
    const inverse = commit(deletePersonOps(getData(), person.id));
    navigate("/people");
    toast(`Deleted ${person.name}`, { action: { label: "Undo", run: () => useData.getState().commit(inverse) } });
  };

  const job = [person.occupation, person.company].filter(Boolean).join(" at ");
  const data = useData();
  const conns = useConnectionIndex();
  const isSelf = person.id === SELF_ID;
  const rel = isSelf ? undefined : householdRelation(person.id, data, conns);

  return (
    <div className="flex items-start gap-4">
      <Avatar person={isSelf ? { id: person.id, name: "You" } : person} size="xl" />
      <div className="min-w-0 flex-1 pt-1">
        <div className="flex items-start gap-2">
          <h1 className="min-w-0 text-2xl font-bold tracking-tight break-words">
            {person.name}
            {isSelf && <span className="ml-2 text-base font-medium text-zinc-400">(you)</span>}
          </h1>
          <button onClick={toggleFav} className="mt-1 shrink-0" aria-label={person.favorite ? "Unfavorite" : "Favorite"}>
            <Star className={cx("size-5 transition", person.favorite ? "fill-amber-400 text-amber-400" : "text-zinc-300 hover:text-amber-400 dark:text-zinc-600")} />
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500">
          {person.nickname && <span>“{person.nickname}”</span>}
          {rel?.text && <span className="chip bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{rel.text}</span>}
          {person.deceased && <span className="chip bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Passed away{lifeYears(person) !== "Passed away" ? ` · ${lifeYears(person)}` : ""}</span>}
          {job && (
            <span className="inline-flex items-center gap-1">
              <Briefcase className="size-3.5" /> {job}
            </span>
          )}
          {person.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" /> {person.location}
            </span>
          )}
        </div>
        {person.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {person.tags.map((t) => (
              <TagChip key={t} tag={t} />
            ))}
          </div>
        )}
      </div>
      <div className="relative flex shrink-0 gap-1">
        <button className="btn-secondary px-2.5" onClick={() => openPersonForm({ personId: person.id })}>
          <Pencil className="size-4" /> <span className="hidden sm:inline">Edit</span>
        </button>
        <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-label="More">
          <MoreHorizontal className="size-5" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
            <div className="animate-fade-in absolute top-10 right-0 z-20 w-48 rounded-xl bg-white p-1 shadow-xl ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
              <MenuItem icon={Network} onClick={() => navigate(`/map?focus=${person.id}`)}>
                View on map
              </MenuItem>
              <MenuItem
                icon={GitMerge}
                onClick={() => {
                  setMenu(false);
                  setMerging(true);
                }}
              >
                Merge duplicate…
              </MenuItem>
              {!isSelf && (
                <MenuItem icon={Trash2} onClick={remove} danger>
                  Delete
                </MenuItem>
              )}
            </div>
          </>
        )}
      </div>
      <Modal open={merging} onClose={() => setMerging(false)} title={`Merge a duplicate into ${person.name}`}>
        <p className="mb-3 text-sm text-zinc-500">Pick the duplicate. Its details, connections and notes move to {person.name}, then it's removed.</p>
        <PersonPicker
          autoFocus
          exclude={[person.id]}
          placeholder="Search for the duplicate…"
          onPick={(pick) => {
            if (!("person" in pick)) return;
            const inverse = commit(mergePeopleOps(getData(), person.id, pick.person.id));
            setMerging(false);
            toast(`Merged ${pick.person.name} into ${person.name}`, {
              tone: "success",
              action: { label: "Undo", run: () => useData.getState().commit(inverse) },
            });
          }}
        />
      </Modal>
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, danger }: { icon: typeof Star; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800",
        danger && "text-red-600 dark:text-red-400",
      )}
    >
      <Icon className="size-4" /> {children}
    </button>
  );
}

// ---------------------------------------------------------------------------

function QuickNote({ person }: { person: Person }) {
  const commit = useData((s) => s.commit);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<NoteKind>("note");
  const [date, setDate] = useState("");

  const save = () => {
    const body = text.trim();
    if (!body) return;
    const d = date.trim();
    commit([
      {
        type: "put",
        collection: "notes",
        doc: newNote([person.id], body, { kind, source: "manual", ...(d && isPartialDate(d) ? { date: d } : {}) }),
      },
      { type: "put", collection: "people", doc: { ...person, updatedAt: Date.now() } },
    ]);
    setText("");
    setDate("");
  };

  return (
    <div className="card mt-5 flex flex-wrap items-center gap-2 p-2">
      <div className="flex rounded-lg bg-zinc-100 p-0.5 text-xs dark:bg-zinc-800">
        {(["note", "event"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={cx("flex items-center gap-1 rounded-md px-2 py-1 font-medium transition", kind === k ? "bg-white shadow-sm dark:bg-zinc-700" : "text-zinc-500")}
          >
            {k === "note" ? <StickyNote className="size-3.5" /> : <CalendarDays className="size-3.5" />}
            {k === "note" ? "Note" : "Event"}
          </button>
        ))}
      </div>
      <input
        className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-zinc-400"
        placeholder={kind === "note" ? `Add a note about ${firstNameOf(person.name)}…` : `What's coming up for ${firstNameOf(person.name)}?`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
      {kind === "event" && (
        <input
          type="date"
          className="rounded-lg border border-zinc-200 bg-transparent px-2 py-1 text-xs dark:border-zinc-700"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-label="Event date"
        />
      )}
      <button className="btn-primary px-3 py-1.5" onClick={save} disabled={!text.trim()}>
        Save
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Details({ person }: { person: Person }) {
  const commit = useData((s) => s.commit);
  const days = daysUntilBirthday(person.birthday);
  const age = ageFromBirthday(person.birthday);
  const rows: Array<{ icon: typeof Star; label: string; value: ReactNode }> = [];
  if (person.birthday)
    rows.push({
      icon: Cake,
      label: "Birthday",
      value: (
        <>
          {formatBirthday(person.birthday)}
          {age !== undefined && !person.deceased && <span className="text-zinc-400"> · turns {age + (days === 0 ? 0 : 1)}</span>}
          {days !== undefined && days <= 30 && !person.deceased && (
            <span className="chip ml-2 bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">{days === 0 ? "Today!" : `in ${days}d`}</span>
          )}
        </>
      ),
    });
  if (person.howWeMet) rows.push({ icon: Handshake, label: "How you met", value: person.howWeMet });
  if (person.email)
    rows.push({ icon: Mail, label: "Email", value: <a className="text-brand-600 hover:underline dark:text-brand-400" href={`mailto:${person.email}`}>{person.email}</a> });
  if (person.phone)
    rows.push({ icon: Phone, label: "Phone", value: <a className="text-brand-600 hover:underline dark:text-brand-400" href={`tel:${person.phone}`}>{person.phone}</a> });

  const removeFact = (factId: string) =>
    commit([{ type: "put", collection: "people", doc: { ...person, facts: person.facts.filter((f) => f.id !== factId), updatedAt: Date.now() } }]);

  if (!rows.length && !person.facts.length && !person.about) return null;
  return (
    <section className="card p-4">
      <h2 className="section-title">Details</h2>
      {person.about && <p className="mb-3 text-sm leading-relaxed whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">{person.about}</p>}
      <dl className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start gap-3 text-sm">
            <r.icon className="mt-0.5 size-4 shrink-0 text-zinc-400" />
            <dt className="sr-only">{r.label}</dt>
            <dd className="min-w-0 break-words">{r.value}</dd>
          </div>
        ))}
        {person.facts.map((f) => (
          <div key={f.id} className="group flex items-start gap-3 text-sm">
            <span className="mt-0.5 w-4 shrink-0 text-center text-zinc-300">•</span>
            <dd className="min-w-0 flex-1 break-words">
              <span className="text-zinc-500">{f.label}:</span> {f.value}
            </dd>
            <button className="text-zinc-300 transition md:opacity-0 md:group-hover:opacity-100 hover:text-red-500" onClick={() => removeFact(f.id)} aria-label={`Remove ${f.label}`}>
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Connections({ person, conns }: { person: Person; conns: Connection[] }) {
  const commit = useData((s) => s.commit);
  const [adding, setAdding] = useState(false);
  const groups = useMemo(() => {
    const g = new Map<RelGroup, Map<RelType, Connection[]>>();
    for (const c of conns) {
      const group = REL_DEFS[c.role].group;
      if (!g.has(group)) g.set(group, new Map());
      const byType = g.get(group)!;
      byType.set(c.role, [...(byType.get(c.role) ?? []), c]);
    }
    return (["family", "friends", "work", "other"] as RelGroup[]).filter((k) => g.has(k)).map((k) => [k, g.get(k)!] as const);
  }, [conns]);

  const disconnect = (c: Connection) => {
    const inverse = commit([{ type: "del", collection: "relationships", id: c.rel.id }]);
    toast(`Removed connection to ${c.person.name}`, { action: { label: "Undo", run: () => useData.getState().commit(inverse) } });
  };

  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="section-title mb-0">Connections</h2>
        <button className="btn-ghost -mr-2 px-2 py-1 text-xs" onClick={() => setAdding(true)}>
          <Plus className="size-3.5" /> Add
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="text-sm text-zinc-500">No connections yet. Add family, friends, coworkers…</p>
      ) : (
        <div className="space-y-4">
          {groups.map(([group, byType]) => (
            <div key={group}>
              <div className="mb-1.5 text-xs font-medium text-zinc-400">{GROUP_LABELS[group]}</div>
              <div className="space-y-1">
                {[...byType.entries()].map(([type, list]) =>
                  list.map((c) => (
                    <div key={c.rel.id} className="group flex items-center gap-2.5 rounded-xl px-1.5 py-1 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                      <Link to={`/people/${c.person.id}`} className="flex min-w-0 flex-1 items-center gap-2.5">
                        <Avatar person={c.person.id === SELF_ID ? { id: SELF_ID, name: "You" } : c.person} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{displayName(c.person)}</span>
                          <span className="block truncate text-xs text-zinc-500">
                            {REL_DEFS[type].label}
                            {c.rel.label && ` · ${c.rel.label}`}
                            {c.rel.since && ` · since ${formatPartialDate(c.rel.since)}`}
                          </span>
                        </span>
                      </Link>
                      <button
                        className="text-zinc-300 transition md:opacity-0 md:group-hover:opacity-100 hover:text-red-500 focus:opacity-100"
                        onClick={() => disconnect(c)}
                        aria-label={`Remove connection to ${c.person.name}`}
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  )),
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <AddConnectionModal open={adding} onClose={() => setAdding(false)} person={person} exclude={[person.id]} />
    </section>
  );
}

function AddConnectionModal({ open, onClose, person, exclude }: { open: boolean; onClose: () => void; person: Person; exclude: string[] }) {
  const commit = useData((s) => s.commit);
  const [pick, setPick] = useState<{ person: Person } | { newName: string } | null>(null);
  const [role, setRole] = useState<RelType>("friend");
  const [label, setLabel] = useState("");
  const [since, setSince] = useState("");

  const close = () => {
    setPick(null);
    setLabel("");
    setSince("");
    setRole("friend");
    onClose();
  };

  const save = () => {
    if (!pick) return;
    const data = getData();
    const ops = [];
    let otherId: string;
    if ("person" in pick) otherId = pick.person.id;
    else {
      const p = newPerson(pick.newName);
      ops.push({ type: "put" as const, collection: "people" as const, doc: p });
      otherId = p.id;
      data.people = { ...data.people, [p.id]: p };
    }
    // The other person is <role> of this person.
    const op = relationshipOp(data, otherId, person.id, role, label.trim() || undefined, (role === "spouse" || role === "partner") && isPartialDate(since) ? since : undefined);
    if (op) ops.push(op);
    commit(ops);
    toast("Connected", { tone: "success" });
    close();
  };

  const otherName = pick ? ("person" in pick ? pick.person.name : pick.newName) : "";

  return (
    <Modal
      open={open}
      onClose={close}
      title={`Connect ${firstNameOf(person.name)} to…`}
      footer={
        pick && (
          <>
            <button className="btn-ghost" onClick={() => setPick(null)}>
              Back
            </button>
            <button className="btn-primary" onClick={save}>
              Connect
            </button>
          </>
        )
      }
    >
      {!pick ? (
        <PersonPicker autoFocus exclude={exclude} onPick={setPick} />
      ) : (
        <div className="space-y-4">
          <div className="text-sm">
            <strong>{otherName}</strong> is {person.id === SELF_ID ? "your" : `${firstNameOf(person.name)}'s`}…
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REL_TYPES.map((t) => (
              <button
                key={t}
                onClick={() => setRole(t)}
                className={cx(
                  "rounded-full border px-3 py-1 text-sm transition",
                  role === t
                    ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                    : "border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-zinc-700 dark:text-zinc-300",
                )}
              >
                {REL_DEFS[t].label}
              </button>
            ))}
          </div>
          {(role === "spouse" || role === "partner") && (
            <label className="block">
              <span className="label">{role === "spouse" ? "Wedding date (for anniversaries)" : "Together since"}</span>
              <input type="date" className="input" value={since} onChange={(e) => setSince(e.target.value)} />
            </label>
          )}
          <label className="block">
            <span className="label">Context (optional)</span>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="from yoga, cousin, college roommate…" onKeyDown={(e) => e.key === "Enter" && save()} />
          </label>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function Timeline({ person }: { person: Person }) {
  const notes = useData((s) => s.notes);
  const people = useData((s) => s.people);
  const { upcoming, rest } = useMemo(() => {
    const mine = Object.values(notes).filter((n) => n.personIds.includes(person.id));
    const upcoming = mine
      .filter((n) => n.kind === "event" && isUpcoming(n.date))
      .sort((a, b) => partialDateKey(a.date).localeCompare(partialDateKey(b.date)));
    const up = new Set(upcoming.map((n) => n.id));
    const rest = mine.filter((n) => !up.has(n.id)).sort((a, b) => b.createdAt - a.createdAt);
    return { upcoming, rest };
  }, [notes, person.id]);

  return (
    <section className="card p-4">
      <h2 className="section-title">Timeline</h2>
      {upcoming.length === 0 && rest.length === 0 && <p className="text-sm text-zinc-500">Nothing logged yet. Add a note above or tell the assistant.</p>}
      {upcoming.length > 0 && (
        <div className="mb-4 space-y-2">
          {upcoming.map((n) => (
            <NoteItem key={n.id} note={n} personId={person.id} people={people} highlight />
          ))}
        </div>
      )}
      <div className="space-y-2">
        {rest.map((n) => (
          <NoteItem key={n.id} note={n} personId={person.id} people={people} />
        ))}
      </div>
    </section>
  );
}

function NoteItem({ note, personId, people, highlight }: { note: Note; personId: string; people: Record<string, Person>; highlight?: boolean }) {
  const commit = useData((s) => s.commit);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.body);
  const others = note.personIds.filter((id) => id !== personId).map((id) => people[id]).filter((p): p is Person => !!p);

  const remove = () => {
    const inverse = commit([{ type: "del", collection: "notes", id: note.id }]);
    toast("Note deleted", { action: { label: "Undo", run: () => useData.getState().commit(inverse) } });
  };
  const save = () => {
    const body = text.trim();
    if (body && body !== note.body) commit([{ type: "put", collection: "notes", doc: { ...note, body, updatedAt: Date.now() } }]);
    setEditing(false);
  };

  return (
    <div
      className={cx(
        "group rounded-xl border px-3 py-2.5",
        highlight ? "border-brand-200 bg-brand-50/60 dark:border-brand-500/30 dark:bg-brand-500/5" : "border-zinc-100 dark:border-zinc-800",
      )}
    >
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
        {note.kind === "event" ? <CalendarDays className="size-3.5 text-brand-500" /> : <StickyNote className="size-3.5" />}
        <span className={cx(note.kind === "event" && note.date && "font-medium text-brand-700 dark:text-brand-300")}>
          {note.kind === "event" && note.date ? formatPartialDate(note.date) : relativeTime(note.createdAt)}
        </span>
        {others.length > 0 && (
          <span className="flex min-w-0 items-center gap-1.5">
            <span>· with</span> <AvatarStack people={others} max={3} />
            <span className="truncate">
              {others.slice(0, 2).map((o, i) => (
                <Link key={o.id} to={`/people/${o.id}`} className="hover:underline">
                  {i > 0 && ", "}
                  {firstNameOf(o.name)}
                </Link>
              ))}
              {others.length > 2 && ` +${others.length - 2}`}
            </span>
          </span>
        )}
        <span className="ml-auto flex gap-1 transition md:opacity-0 md:group-hover:opacity-100">
          <button onClick={() => setEditing(true)} className="hover:text-zinc-900 dark:hover:text-white" aria-label="Edit note">
            <Pencil className="size-3.5" />
          </button>
          <button onClick={remove} className="hover:text-red-500" aria-label="Delete note">
            <Trash2 className="size-3.5" />
          </button>
        </span>
      </div>
      {editing ? (
        <textarea
          autoFocus
          className="input min-h-16"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              setText(note.body);
              setEditing(false);
            }
          }}
        />
      ) : (
        <p className="text-sm leading-relaxed whitespace-pre-wrap" onDoubleClick={() => setEditing(true)}>
          {note.body}
        </p>
      )}
    </div>
  );
}
