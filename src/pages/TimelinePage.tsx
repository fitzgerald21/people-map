import { Cake, CalendarDays, StickyNote } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { Avatar, AvatarStack } from "../components/Avatar";
import { useData } from "../data/store";
import { ageFromBirthday, daysUntilBirthday, formatBirthday, formatPartialDate, isUpcoming, partialDateKey, relativeTime } from "../lib/dates";
import type { Note, Person } from "../lib/types";

export default function TimelinePage() {
  const people = useData((s) => s.people);
  const notes = useData((s) => s.notes);

  const { upcoming, birthdays, recent, past } = useMemo(() => {
    const all = Object.values(notes);
    const upcoming = all
      .filter((n) => n.kind === "event" && isUpcoming(n.date))
      .sort((a, b) => partialDateKey(a.date).localeCompare(partialDateKey(b.date)));
    const birthdays = Object.values(people)
      .map((p) => ({ p, days: daysUntilBirthday(p.birthday) }))
      .filter((x): x is { p: Person; days: number } => x.days !== undefined && x.days <= 60)
      .sort((a, b) => a.days - b.days);
    const upIds = new Set(upcoming.map((n) => n.id));
    const rest = all.filter((n) => !upIds.has(n.id)).sort((a, b) => b.createdAt - a.createdAt);
    const monthAgo = Date.now() - 30 * 86_400_000;
    return {
      upcoming,
      birthdays,
      recent: rest.filter((n) => n.createdAt >= monthAgo),
      past: rest.filter((n) => n.createdAt < monthAgo).slice(0, 100),
    };
  }, [people, notes]);

  const nothing = !upcoming.length && !birthdays.length && !recent.length && !past.length;

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 md:px-8">
        <h1 className="text-2xl font-bold tracking-tight">Timeline</h1>
        {nothing && (
          <p className="text-sm text-zinc-500">
            Events, birthdays and notes show up here. Try telling the assistant: “Mike and Lisa are going to Japan in April”.
          </p>
        )}
        {birthdays.length > 0 && (
          <Section title="Birthdays (next 60 days)">
            <div className="grid gap-2 sm:grid-cols-2">
              {birthdays.map(({ p, days }) => {
                const age = ageFromBirthday(p.birthday);
                return (
                  <Link key={p.id} to={`/people/${p.id}`} className="card flex items-center gap-3 p-3 transition hover:shadow-md">
                    <Avatar person={p} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{p.name}</div>
                      <div className="text-xs text-zinc-500">
                        {formatBirthday(p.birthday).replace(/, \d{4}$/, "")}
                        {age !== undefined && ` · turns ${age + (days === 0 ? 0 : 1)}`}
                      </div>
                    </div>
                    <span className="chip bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">
                      <Cake className="size-3" /> {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days}d`}
                    </span>
                  </Link>
                );
              })}
            </div>
          </Section>
        )}
        {upcoming.length > 0 && (
          <Section title="Coming up">
            {upcoming.map((n) => (
              <NoteCard key={n.id} note={n} people={people} />
            ))}
          </Section>
        )}
        {recent.length > 0 && (
          <Section title="Last 30 days">
            {recent.map((n) => (
              <NoteCard key={n.id} note={n} people={people} />
            ))}
          </Section>
        )}
        {past.length > 0 && (
          <Section title="Earlier">
            {past.map((n) => (
              <NoteCard key={n.id} note={n} people={people} />
            ))}
          </Section>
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

function NoteCard({ note, people }: { note: Note; people: Record<string, Person> }) {
  const ps = note.personIds.map((id) => people[id]).filter((p): p is Person => !!p);
  const event = note.kind === "event";
  return (
    <div className="card flex gap-3 p-3">
      <div className="mt-0.5">
        {event ? <CalendarDays className="size-4 text-brand-500" /> : <StickyNote className="size-4 text-zinc-400" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-relaxed">{note.body}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          {event && note.date && <span className="font-medium text-brand-700 dark:text-brand-300">{formatPartialDate(note.date)}</span>}
          {!event && <span>{relativeTime(note.createdAt)}</span>}
          {ps.length > 0 && (
            <span className="flex min-w-0 items-center gap-1.5">
              <AvatarStack people={ps} max={4} />
              <span className="truncate">
                {ps.map((p, i) => (
                  <Link key={p.id} to={`/people/${p.id}`} className="hover:underline">
                    {i > 0 && ", "}
                    {p.name}
                  </Link>
                ))}
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
