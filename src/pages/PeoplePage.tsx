import { ArrowDownAZ, Clock, Plus, Search, Star, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Avatar } from "../components/Avatar";
import { TagChip, useAllTags } from "../components/TagInput";
import { useUI } from "../components/uiStore";
import { useConnectionIndex, useData, useSearchIndex } from "../data/store";
import { describeConnections } from "../lib/relationships";
import { search } from "../lib/search";
import type { Person } from "../lib/types";
import { cx } from "../lib/util";
import { loadSampleData } from "../data/sample";
import { PersonDetail } from "./PersonDetail";

type Sort = "name" | "recent";

export default function PeoplePage() {
  const { id } = useParams();
  return (
    <div className="flex h-full">
      <div className={cx("h-full w-full shrink-0 border-zinc-200 md:w-[340px] md:border-r lg:w-[380px] dark:border-zinc-800", id && "hidden md:block")}>
        <PeopleList activeId={id} />
      </div>
      <div className={cx("h-full min-w-0 flex-1", !id && "hidden md:block")}>
        {id ? <PersonDetail key={id} id={id} /> : <EmptyDetail />}
      </div>
    </div>
  );
}

function PeopleList({ activeId }: { activeId?: string }) {
  const people = useData((s) => s.people);
  const index = useSearchIndex();
  const conns = useConnectionIndex();
  const tags = useAllTags();
  const openPersonForm = useUI((s) => s.openPersonForm);
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("name");

  const { list, reasons } = useMemo(() => {
    const reasons = new Map<string, string>();
    let list: Person[];
    if (q.trim()) {
      list = search(index, q, 500).map((r) => {
        if (r.reason) reasons.set(r.person.id, r.reason);
        return r.person;
      });
    } else {
      list = Object.values(people);
      list.sort(sort === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.updatedAt - a.updatedAt);
    }
    if (tag) list = list.filter((p) => p.tags.includes(tag));
    return { list, reasons };
  }, [q, index, people, sort, tag]);

  const favorites = !q && !tag ? list.filter((p) => p.favorite) : [];
  const total = Object.keys(people).length;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 px-3 pt-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input pl-9"
            placeholder={`Filter ${total} ${total === 1 ? "person" : "people"}…`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:text-zinc-700" onClick={() => setQ("")} aria-label="Clear">
              <X className="size-4" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="scrollbar-thin flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5">
            {tags.slice(0, 20).map((t) => (
              <span key={t} className={cx("shrink-0 transition", tag && tag !== t && "opacity-40")}>
                <TagChip tag={t} onClick={() => setTag(tag === t ? null : t)} />
              </span>
            ))}
          </div>
          {!q && (
            <button
              className="icon-btn size-7 shrink-0"
              onClick={() => setSort(sort === "name" ? "recent" : "name")}
              title={sort === "name" ? "Sorted A–Z" : "Sorted by recently updated"}
              aria-label="Toggle sort"
            >
              {sort === "name" ? <ArrowDownAZ className="size-4" /> : <Clock className="size-4" />}
            </button>
          )}
        </div>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {total === 0 ? (
          <Onboarding onAdd={() => openPersonForm()} />
        ) : list.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-zinc-500">No matches.</p>
        ) : (
          <>
            {favorites.length > 0 && (
              <>
                <div className="section-title mt-1 flex items-center gap-1 px-2">
                  <Star className="size-3" /> Favorites
                </div>
                {favorites.map((p) => (
                  <Row key={`f-${p.id}`} p={p} active={p.id === activeId} sub={subtitle(p)} />
                ))}
                <div className="section-title mt-3 px-2">Everyone</div>
              </>
            )}
            {list.map((p) => (
              <Row key={p.id} p={p} active={p.id === activeId} sub={reasons.get(p.id) ?? subtitle(p)} />
            ))}
          </>
        )}
      </div>
    </div>
  );

  function subtitle(p: Person) {
    const bits = [p.relationToMe, p.occupation && (p.company ? `${p.occupation} @ ${p.company}` : p.occupation)].filter(Boolean);
    return bits.length ? bits.join(" · ") : describeConnections(conns.get(p.id)) || p.howWeMet || "";
  }
}

function Row({ p, active, sub }: { p: Person; active: boolean; sub: string }) {
  return (
    <Link
      to={`/people/${p.id}`}
      className={cx(
        "flex items-center gap-3 rounded-xl px-2.5 py-2 transition",
        active ? "bg-brand-50 dark:bg-brand-500/10" : "hover:bg-zinc-100 dark:hover:bg-zinc-900",
      )}
      style={{ contentVisibility: "auto", containIntrinsicSize: "0 56px" }}
    >
      <Avatar person={p} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{p.name}</span>
          {p.nickname && <span className="truncate text-xs text-zinc-400">“{p.nickname}”</span>}
          {p.favorite && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
        </span>
        {sub && <span className="block truncate text-xs text-zinc-500">{sub}</span>}
      </span>
    </Link>
  );
}

function Onboarding({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="px-4 py-10 text-center">
      <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
        <Users className="size-6" />
      </div>
      <h3 className="font-semibold">Your people map is empty</h3>
      <p className="mx-auto mt-1 max-w-xs text-sm text-zinc-500">
        Tell the assistant about someone in the bar above (or tap the mic), or add a person yourself.
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <button className="btn-primary" onClick={onAdd}>
          <Plus className="size-4" /> Add person
        </button>
        <button className="btn-secondary" onClick={loadSampleData}>
          Try sample data
        </button>
      </div>
    </div>
  );
}

function EmptyDetail() {
  const count = useData((s) => Object.keys(s.people).length);
  return (
    <div className="flex h-full items-center justify-center p-8 text-center text-sm text-zinc-400">
      {count ? "Select someone to see everything you know about them." : ""}
    </div>
  );
}
