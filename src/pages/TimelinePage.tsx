import { Cake, CalendarDays, ChevronDown, Heart, StickyNote } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { AvatarStack } from "../components/Avatar";
import { useData } from "../data/store";
import { ageFromBirthday, daysUntilBirthday, formatPartialDate, isUpcoming, relativeTime } from "../lib/dates";
import { firstName } from "../lib/relationships";
import { SELF_ID, anniversaryKey, displayName } from "../lib/self";
import type { Note, Person } from "../lib/types";
import { cx } from "../lib/util";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface Item {
  key: string;
  kind: "birthday" | "anniversary" | "event";
  /** Days from today; month-precision events this month count as 0. */
  days: number;
  date: Date;
  /** Only month known (e.g. "March 2027") */
  monthOnly?: boolean;
  yearOnly?: boolean;
  title: string;
  sub?: string;
  people: Person[];
}

const BUCKETS: Array<{ label: string; max: number }> = [
  { label: "Today", max: 0 },
  { label: "This week", max: 7 },
  { label: "This month", max: 31 },
  { label: "Next 3 months", max: 92 },
  { label: "Later", max: Infinity },
];

function startOfToday(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function upcomingItems(people: Record<string, Person>, relationships: ReturnType<typeof useData.getState>["relationships"], notes: Record<string, Note>, now = new Date()): Item[] {
  const today = startOfToday(now);
  const items: Item[] = [];
  const dayMs = 86_400_000;

  for (const p of Object.values(people)) {
    if (p.deceased) continue;
    const days = daysUntilBirthday(p.birthday, now);
    if (days === undefined) continue;
    const age = ageFromBirthday(p.birthday, now);
    const turns = age !== undefined ? age + (days === 0 ? 0 : 1) : undefined;
    items.push({
      key: `b-${p.id}`,
      kind: "birthday",
      days,
      date: new Date(today.getTime() + days * dayMs),
      title: p.id === SELF_ID ? "Your birthday" : `${p.name}'s birthday`,
      sub: turns !== undefined ? `Turns ${turns}` : undefined,
      people: [p],
    });
  }

  for (const r of Object.values(relationships)) {
    if (r.type !== "spouse" && r.type !== "partner") continue;
    const md = anniversaryKey(r.since);
    const a = people[r.a];
    const b = people[r.b];
    if (!md || !a || !b || a.deceased || b.deceased) continue;
    const days = daysUntilBirthday(md, now)!;
    const date = new Date(today.getTime() + days * dayMs);
    const years = date.getFullYear() - Number(r.since!.slice(0, 4));
    const self = a.id === SELF_ID || b.id === SELF_ID;
    const other = a.id === SELF_ID ? b : a;
    items.push({
      key: `a-${r.id}`,
      kind: "anniversary",
      days,
      date,
      title: self ? `Your anniversary with ${firstName(other.name)}` : `${firstName(a.name)} & ${firstName(b.name)}'s anniversary`,
      sub: years > 0 ? `${years} ${years === 1 ? "year" : "years"}${r.type === "spouse" ? " married" : " together"}` : undefined,
      people: self ? [other] : [a, b],
    });
  }

  for (const n of Object.values(notes)) {
    if (n.kind !== "event" || !n.date || !isUpcoming(n.date, now)) continue;
    const [y, m, d] = n.date.split("-").map(Number) as [number, number?, number?];
    const date = new Date(y, (m ?? 1) - 1, d ?? 1);
    const days = Math.max(0, Math.round((date.getTime() - today.getTime()) / dayMs));
    const ps = n.personIds.map((id) => people[id]).filter((p): p is Person => !!p);
    items.push({
      key: `e-${n.id}`,
      kind: "event",
      days: !d && m && date <= today ? 0 : days,
      date,
      monthOnly: !!m && !d,
      yearOnly: !m,
      title: n.body,
      sub: ps.map((p) => displayName(p)).join(", "),
      people: ps,
    });
  }

  return items.sort((x, y) => x.days - y.days || x.kind.localeCompare(y.kind) || x.title.localeCompare(y.title));
}

export default function TimelinePage() {
  const people = useData((s) => s.people);
  const relationships = useData((s) => s.relationships);
  const notes = useData((s) => s.notes);
  const [showNotes, setShowNotes] = useState(false);

  const { buckets, recent, missingBirthdays } = useMemo(() => {
    const items = upcomingItems(people, relationships, notes);
    const buckets = BUCKETS.map((b, i) => ({
      label: b.label,
      items: items.filter((it) => it.days <= b.max && (i === 0 || it.days > BUCKETS[i - 1]!.max)),
    })).filter((b) => b.items.length);
    const monthAgo = Date.now() - 45 * 86_400_000;
    const recent = Object.values(notes)
      .filter((n) => n.createdAt >= monthAgo)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    // People directly connected to you without a birthday saved.
    const close = new Set<string>();
    for (const r of Object.values(relationships)) {
      if (r.a === SELF_ID) close.add(r.b);
      if (r.b === SELF_ID) close.add(r.a);
    }
    const missingBirthdays = [...close].map((id) => people[id]).filter((p): p is Person => !!p && !p.birthday && !p.deceased);
    return { buckets, recent, missingBirthdays };
  }, [people, relationships, notes]);

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-7 px-4 py-6 md:px-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Upcoming</h1>
          <p className="mt-1 text-sm text-zinc-500">Birthdays, anniversaries and plans for the people in your life.</p>
        </div>

        {buckets.length === 0 && (
          <div className="card p-5 text-sm text-zinc-500">
            Nothing coming up yet. Tell the assistant things like “Sam's birthday is May 3”, “Sam and Daniel got married June 11, 2022” or
            “Mike and Lisa are going to Japan in April” and they'll show up here.
          </div>
        )}

        {buckets.map((b) => (
          <Section key={b.label} title={b.label}>
            {b.items.map((it) => (
              <ItemCard key={it.key} it={it} />
            ))}
          </Section>
        ))}

        {missingBirthdays.length > 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 dark:border-zinc-700">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {missingBirthdays.length} {missingBirthdays.length === 1 ? "person" : "people"} close to you {missingBirthdays.length === 1 ? "has" : "have"} no birthday saved:
            </span>{" "}
            {missingBirthdays.slice(0, 8).map((p, i) => (
              <Link key={p.id} to={`/people/${p.id}`} className="hover:underline">
                {i > 0 && ", "}
                {p.name}
              </Link>
            ))}
            {missingBirthdays.length > 8 && ` and ${missingBirthdays.length - 8} more`}.
          </div>
        )}

        {recent.length > 0 && (
          <section>
            <button className="section-title flex items-center gap-1" onClick={() => setShowNotes((v) => !v)}>
              Recently logged ({recent.length}) <ChevronDown className={cx("size-3.5 transition", showNotes && "rotate-180")} />
            </button>
            {showNotes && (
              <div className="space-y-2">
                {recent.map((n) => (
                  <NoteCard key={n.id} note={n} people={people} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="section-title">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

const KIND_STYLE = {
  birthday: { icon: Cake, cls: "bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300" },
  anniversary: { icon: Heart, cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
  event: { icon: CalendarDays, cls: "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300" },
};

function ItemCard({ it }: { it: Item }) {
  const { icon: Icon, cls } = KIND_STYLE[it.kind];
  const when = it.yearOnly
    ? String(it.date.getFullYear())
    : it.monthOnly
      ? formatPartialDate(`${it.date.getFullYear()}-${String(it.date.getMonth() + 1).padStart(2, "0")}`)
      : it.days === 0
        ? "Today"
        : it.days === 1
          ? "Tomorrow"
          : `in ${it.days} days`;
  const target = it.people[0];
  const body = (
    <>
      <div className={cx("flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5", cls)}>
        {it.yearOnly ? (
          <span className="text-sm font-bold">{it.date.getFullYear()}</span>
        ) : (
          <>
            <span className="text-[10px] font-semibold uppercase">{MONTHS[it.date.getMonth()]}</span>
            <span className="text-lg leading-none font-bold">{it.monthOnly ? <Icon className="mt-0.5 size-4" /> : it.date.getDate()}</span>
          </>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <Icon className="size-3.5 shrink-0 opacity-60" />
          <span className="truncate text-sm font-medium">{it.title}</span>
        </div>
        <div className="mt-0.5 truncate text-xs text-zinc-500">{[when, it.sub].filter(Boolean).join(" · ")}</div>
      </div>
      {it.people.length > 0 && <AvatarStack people={it.people.map((p) => (p.id === SELF_ID ? { id: p.id, name: "You" } : p))} max={3} />}
    </>
  );
  return target ? (
    <Link to={`/people/${target.id}`} className="card flex items-center gap-3 p-2.5 transition hover:shadow-md">
      {body}
    </Link>
  ) : (
    <div className="card flex items-center gap-3 p-2.5">{body}</div>
  );
}

function NoteCard({ note, people }: { note: Note; people: Record<string, Person> }) {
  const ps = note.personIds.map((id) => people[id]).filter((p): p is Person => !!p);
  const event = note.kind === "event";
  return (
    <div className="card flex gap-3 p-3">
      <div className="mt-0.5">{event ? <CalendarDays className="size-4 text-brand-500" /> : <StickyNote className="size-4 text-zinc-400" />}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-relaxed">{note.body}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <span>{event && note.date ? formatPartialDate(note.date) : relativeTime(note.createdAt)}</span>
          {ps.length > 0 && (
            <span className="truncate">
              {ps.map((p, i) => (
                <Link key={p.id} to={`/people/${p.id}`} className="hover:underline">
                  {i > 0 && ", "}
                  {displayName(p)}
                </Link>
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
