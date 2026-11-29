import { ArrowDownAZ, Clock, List, Plus, Search, Star, Tags, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Avatar } from "../components/Avatar";
import { TagChip, useAllTags } from "../components/TagInput";
import { useUI } from "../components/uiStore";
import { useConnectionIndex, useData, useFamilyLayout, useSearchIndex } from "../data/store";
import { ageFromBirthday } from "../lib/dates";
import type { Group } from "../lib/familyLayout";
import { describeConnections, firstName, type Connection } from "../lib/relationships";
import { DEFAULT_SELF_NAME, SELF_ID, householdRelation, partnerOf } from "../lib/self";

const layoutPartner = (d: Parameters<typeof partnerOf>[0]) => partnerOf(d)?.id;
import { CIRCLE_COLORS } from "./MapPage";
import { search } from "../lib/search";
import type { Person } from "../lib/types";
import { cx } from "../lib/util";
import { loadSampleData } from "../data/sample";
import { PersonDetail } from "./PersonDetail";

type Sort = "name" | "recent";
type ViewMode = "groups" | "az";

const VIEW_KEY = "pm:list-view";
function readView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === "az" ? "az" : "groups";
  } catch {
    return "groups";
  }
}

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
  const [mode, setModeState] = useState<ViewMode>(readView);
  const setMode = (m: ViewMode) => {
    setModeState(m);
    try {
      localStorage.setItem(VIEW_KEY, m);
    } catch {
      /* ignore */
    }
  };
  const data = useData();
  const organize = useUI((s) => s.organize);
  const setOrganize = useUI((s) => s.setOrganize);
  const layout = useFamilyLayout(organize);

  const { list, reasons } = useMemo(() => {
    const reasons = new Map<string, string>();
    let list: Person[];
    if (q.trim()) {
      list = search(index, q, 500).map((r) => {
        if (r.reason) reasons.set(r.person.id, r.reason);
        return r.person;
      });
    } else {
      list = Object.values(people).filter((p) => p.id !== SELF_ID);
      list.sort(sort === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.updatedAt - a.updatedAt);
    }
    if (tag) list = list.filter((p) => p.tags.includes(tag));
    return { list, reasons };
  }, [q, index, people, sort, tag]);

  const favorites = !q && !tag ? list.filter((p) => p.favorite) : [];
  const total = Object.keys(people).filter((id) => id !== SELF_ID).length;
  const grouped = mode === "groups" && !q.trim();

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
            <div className="flex shrink-0 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
              {(
                [
                  ["family", Users, "By family"],
                  ["groups", Tags, "By group"],
                  ["az", List, "A–Z"],
                ] as const
              ).map(([m, Icon, label]) => {
                const active = m === "az" ? mode === "az" : mode === "groups" && organize === m;
                return (
                  <button
                    key={m}
                    onClick={() => {
                      if (m === "az") setMode("az");
                      else {
                        setMode("groups");
                        setOrganize(m);
                      }
                    }}
                    title={label}
                    aria-label={label}
                    className={cx("rounded-md p-1 transition", active ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white" : "text-zinc-500")}
                  >
                    <Icon className="size-4" />
                  </button>
                );
              })}
            </div>
          )}
          {!q && !grouped && (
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
        ) : grouped ? (
          <div className="space-y-3 px-1 pt-1">
            {layout.groups.map((g) => (
              <GroupCard key={g.id} g={g} activeId={activeId} tag={tag} />
            ))}
          </div>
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
    const rel = householdRelation(p.id, data, conns, layout.partnerId ? people[layout.partnerId] : undefined).text || describeConnections(conns.get(p.id));
    const job = p.occupation && (p.company ? `${p.occupation} @ ${p.company}` : p.occupation);
    return [rel, job].filter(Boolean).join(" · ") || p.howWeMet || "";
  }
}

const FAMILY_ROLES = new Set(["spouse", "partner", "parent", "child", "sibling"]);

/** "Married to Daniel", "Child of Sam & Daniel · 2" — someone's place inside their family card. */
function familyRole(p: Person, members: Set<string>, conns: Connection[] | undefined): string {
  const inFam = (conns ?? []).filter((c) => members.has(c.person.id) && FAMILY_ROLES.has(c.role));
  const names = (cs: Connection[]) => cs.map((c) => (c.person.id === SELF_ID ? "you" : firstName(c.person.name))).join(" & ");
  const spouse = inFam.filter((c) => c.role === "spouse");
  const partner = inFam.filter((c) => c.role === "partner");
  const parents = inFam.filter((c) => c.role === "parent");
  const kids = inFam.filter((c) => c.role === "child");
  const sibs = inFam.filter((c) => c.role === "sibling");
  const age = ageFromBirthday(p.birthday);
  const ageText = age !== undefined ? (age < 2 ? `${age === 0 ? "baby" : "1 yr"}` : `${age}`) : p.facts.find((f) => /^age$/i.test(f.label))?.value;
  if (parents.length && !spouse.length && !partner.length) return [`Child of ${names(parents)}`, ageText].filter(Boolean).join(" · ");
  if (spouse.length) return `Married to ${names(spouse)}`;
  if (partner.length) return `Partner of ${names(partner)}`;
  if (kids.length) return `Parent of ${names(kids)}`;
  if (sibs.length) return `Sibling of ${names(sibs)}`;
  return "";
}

function GroupCard({ g, activeId, tag }: { g: Group; activeId?: string; tag: string | null }) {
  const data = useData();
  const conns = useConnectionIndex();
  const openPersonForm = useUI((s) => s.openPersonForm);
  const partnerId = layoutPartner(data);
  // Your own family card starts with you and your spouse/partner.
  const ordered = g.circle === "household" ? [...g.memberIds].sort((a, b) => rank(a) - rank(b)) : g.memberIds;
  function rank(id: string) {
    return id === SELF_ID ? 0 : id === partnerId ? 1 : 2 + g.memberIds.indexOf(id);
  }
  const members = ordered.map((id) => data.people[id]).filter((p): p is Person => !!p && (!tag || p.tags.includes(tag) || p.id === SELF_ID));
  if (!members.length || (tag && members.every((m) => m.id === SELF_ID))) return null;
  const memberSet = new Set(g.memberIds);
  const color = CIRCLE_COLORS[g.circle];
  return (
    <section className="card overflow-hidden" style={{ contentVisibility: "auto", containIntrinsicSize: `0 ${60 + members.length * 52}px` }}>
      <div className="flex items-baseline gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800" style={{ boxShadow: `inset 3px 0 0 ${color}` }}>
        <h3 className="truncate text-sm font-semibold">{g.title}</h3>
        {g.subtitle && (
          <span className="truncate text-xs font-medium" style={{ color }}>
            {g.subtitle}
          </span>
        )}
        <span className="ml-auto shrink-0 text-xs text-zinc-400">{members.length}</span>
      </div>
      <div className="p-1">
        {members.map((p) => {
          if (p.id === SELF_ID) {
            const unnamed = p.name === DEFAULT_SELF_NAME;
            return (
              <div key={p.id} className="flex items-center gap-1">
                <Row p={{ ...p, name: unnamed ? "You" : `${p.name} (you)` }} active={p.id === activeId} sub={unnamed ? "" : familyRole(p, memberSet, conns.get(p.id))} />
                {unnamed && (
                  <button className="btn-ghost shrink-0 px-2 py-1 text-xs text-brand-600 dark:text-brand-400" onClick={() => openPersonForm({ personId: SELF_ID })}>
                    Add your name
                  </button>
                )}
              </div>
            );
          }
          const rel = householdRelation(p.id, data, conns);
          const fam = g.kind === "family" ? familyRole(p, memberSet, conns.get(p.id)) : "";
          const relText = rel.side === "other" || rel.side === "none" ? "" : rel.text;
          const sub = [relText, fam].filter(Boolean).join(" · ") || [p.occupation, p.location].filter(Boolean).join(" · ");
          return <Row key={p.id} p={p} active={p.id === activeId} sub={sub} />;
        })}
      </div>
    </section>
  );
}

function Row({ p, active, sub }: { p: Person; active: boolean; sub: string }) {
  return (
    <Link
      to={`/people/${p.id}`}
      className={cx(
        "flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-2 transition",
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
