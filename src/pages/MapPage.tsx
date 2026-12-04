import { Home, Maximize2, Minus, Plus, Search, UserPlus, X } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Avatar } from "../components/Avatar";
import { AddRelative } from "../components/AddRelative";
import { useUI } from "../components/uiStore";
import { useConnectionIndex, useData, useFamilyLayout, useSearchIndex } from "../data/store";
import { buildFamilyLayout } from "../lib/familyLayout";
import { buildConnectionIndex } from "../lib/relationships";
import { NODE_R, NODE_W, type Circle, type FamilyLayout, type Group, type TreeEdge } from "../lib/familyLayout";
import { REL_DEFS, type RelGroup } from "../lib/relationships";

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
import { search } from "../lib/search";
import { SELF_ID, householdRelation, lifeYears } from "../lib/self";
import { kinWord } from "../lib/kinship";
import type { Person } from "../lib/types";
import { colorFor, initials } from "../lib/util";

export const CIRCLE_COLORS: Record<Circle, string> = {
  household: "#6366f1",
  shared: "#10b981",
  mine: "#0ea5e9",
  theirs: "#ec4899",
  connected: "#f59e0b",
  loose: "#a1a1aa",
};

const LINK_COLORS: Record<RelGroup, string> = {
  family: "#f43f5e",
  friends: "#10b981",
  work: "#f59e0b",
  other: "#94a3b8",
};

interface View {
  x: number;
  y: number;
  k: number;
}

/** Where the map was left, so coming back to it (or reopening the app) picks up in the same spot. */
interface SavedMap {
  mode: string;
  view: View;
  opened: Array<[string, string[]]>;
  selected: string | null;
}
const MAP_KEY = "pm:map-state";
let savedMap: SavedMap | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(MAP_KEY) ?? "null") as SavedMap | null;
  } catch {
    return null;
  }
})();
let saveTimer = 0;
function saveMap(s: SavedMap) {
  savedMap = s;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(MAP_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, 300);
}

const MIN_K = 0.06;
const MAX_K = 2.5;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

export default function MapPage() {
  const organize = useUI((s) => s.mapView);
  const setOrganize = useUI((s) => s.setMapView);
  const people = useData((s) => s.people);
  const relationships = useData((s) => s.relationships);
  const conns = useConnectionIndex();
  const fullFamily = useFamilyLayout("family");
  const fullGroups = useFamilyLayout("groups");
  const [params, setParams] = useSearchParams();
  /** Saved state from last time, if it was for this view. */
  const [restore] = useState(() => (savedMap && savedMap.mode === organize ? savedMap : null));
  /** Open badges: badge key (a person, or a couple "a|b") -> the people it revealed. */
  const [opened, setOpened] = useState<Map<string, string[]>>(() => new Map(restore?.opened ?? []));
  const toggleOpen = (key: string, ids: string[]) =>
    setOpened((cur) => {
      const next = new Map(cur);
      if (next.has(key)) next.delete(key);
      else next.set(key, ids);
      return next;
    });

  // Close circle: your family + people linked to you or your partner (+ anyone you expand).
  const visible = useMemo(() => {
    if (organize !== "close") return null;
    const v = new Set<string>();
    const home = fullFamily.groupOf.get(SELF_ID);
    // Your household plus both families beside it (each parent's side stays folded up behind them).
    for (const [id, g] of fullFamily.groupOf) if (home && (g === home || (g.startsWith(`${home}:side:`) && !g.includes(":ext:")))) v.add(id);
    for (const hub of [SELF_ID, fullFamily.partnerId]) if (hub) for (const c of conns.get(hub) ?? []) v.add(c.person.id);
    for (const ids of opened.values()) for (const id of ids) if (people[id]) v.add(id);
    return v;
  }, [organize, fullFamily, conns, opened, people]);

  const layout = useMemo(() => {
    if (!visible) return organize === "groups" ? fullGroups : fullFamily;
    const sub = {
      people: Object.fromEntries(Object.entries(people).filter(([id]) => visible.has(id))),
      relationships: Object.fromEntries(Object.entries(relationships).filter(([, r]) => visible.has(r.a) && visible.has(r.b))),
      notes: {},
    };
    return buildFamilyLayout(sub, buildConnectionIndex(sub), { mode: "close" });
  }, [visible, organize, fullGroups, fullFamily, people, relationships]);

  // After expanding someone, keep them in view as the layout shifts.
  const recenter = useRef<string | null>(null);
  useEffect(() => {
    const id = recenter.current;
    recenter.current = null;
    if (!id || !layout.nodes.has(id) || !size.w) return;
    // Frame the person and everyone connected to them, above the info card on phones.
    const hubs = new Set([SELF_ID, layout.partnerId]);
    const pts = [id, ...peopleOf(id).filter((x) => !hubs.has(x))]
      .map((x) => layout.nodes.get(x))
      .filter((n): n is NonNullable<typeof n> => !!n);
    const minX = Math.min(...pts.map((p) => p.x)) - NODE_R - 60;
    const maxX = Math.max(...pts.map((p) => p.x)) + NODE_R + 60;
    const minY = Math.min(...pts.map((p) => p.y)) - NODE_R - 40;
    const maxY = Math.max(...pts.map((p) => p.y)) + NODE_R + 50;
    const top = 64; // search box
    const bottom = size.h - (size.w < 640 ? 300 : 0); // info card
    const availH = bottom - top;
    const k = clampK(Math.min(size.w / (maxX - minX), availH / (maxY - minY), 1));
    setView({ k, x: size.w / 2 - ((minX + maxX) / 2) * k, y: top + availH / 2 - ((minY + maxY) / 2) * k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  /** "Dad's side" (grandparents, aunts, cousins) folds up behind Dad in the close view. */
  const sideOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of fullFamily.groups) {
      if (!g.id.includes(":ext:")) continue;
      for (const n of fullFamily.nodes.values()) if (n.groupId === g.id && n.ghostOf && n.ghostLinked) m.set(n.ghostOf, [...(m.get(n.ghostOf) ?? []), ...g.memberIds]);
    }
    return m;
  }, [fullFamily]);
  /** People connected to someone: direct links plus their folded-up side of the family. */
  const peopleOf = useCallback((id: string) => [...new Set([...(conns.get(id) ?? []).map((c) => c.person.id), ...(sideOf.get(id) ?? [])])], [conns, sideOf]);

  /** Someone's people that are hidden in the close view. */
  const hiddenOf = useCallback((id: string) => new Set(visible ? peopleOf(id).filter((x) => !visible.has(x)) : []), [visible, peopleOf]);
  const hiddenCount = (id: string) => hiddenOf(id).size;
  // "+N" badges to show someone's people, and "−" to fold them back up. Each badge works on
  // its own: a couple's badge is for the people they share (their kids); each person's badge
  // is for their own people (a brother, coworkers...).
  const badges = useMemo(() => {
    if (!visible) return [];
    const out: Array<{ key: string; ids: string[]; label: string; x: number; y: number }> = [];
    /** Hidden people of `id`, as if badge `key` were closed. */
    const hiddenAs = (id: string, key: string) => {
      const mine = new Set(opened.get(key) ?? []);
      return new Set(peopleOf(id).filter((x) => !visible.has(x) || (mine.has(x) && ![...opened].some(([k, ids]) => k !== key && ids.includes(x)))));
    };
    const push = (key: string, ids: string[], x: number, y: number) => {
      if (opened.has(key)) out.push({ key, ids: opened.get(key)!, label: "−", x, y });
      else if (ids.length) out.push({ key, ids, label: `+${ids.length}`, x, y });
    };
    const handled = new Set<string>();
    for (const e of layout.edges) {
      if (e.kind !== "couple" || !people[e.a] || !people[e.b]) continue;
      const na = layout.nodes.get(e.a)!;
      const nb = layout.nodes.get(e.b)!;
      const ck = `${e.a}|${e.b}`;
      const hb = hiddenAs(e.b, ck);
      push(ck, [...hiddenAs(e.a, ck)].filter((x) => hb.has(x)), (na.x + nb.x) / 2, (na.y + nb.y) / 2);
      for (const [me, other, n] of [
        [e.a, e.b, na],
        [e.b, e.a, nb],
      ] as const) {
        const theirs = hiddenAs(other, me);
        push(me, [...hiddenAs(me, me)].filter((x) => !theirs.has(x)), n.x + NODE_R, n.y + NODE_R - 6);
        handled.add(me);
      }
    }
    for (const n of layout.nodes.values()) {
      if (n.ghostOf || !people[n.id] || handled.has(n.id)) continue;
      push(n.id, [...hiddenAs(n.id, n.id)], n.x + NODE_R, n.y + NODE_R - 6);
    }
    return out;
  }, [visible, layout, people, peopleOf, opened]);

  // Short relation under each name on the map ("Dad", "Coworker & friend", "Jordan's friend").
  const labels = useMemo(() => {
    const data = { people, relationships, notes: {} };
    const m = new Map<string, string>();
    for (const id of layout.nodes.keys()) {
      if (!people[id]) continue; // ghosts
      const r = householdRelation(id, data, conns);
      const first = r.text.split(" · ")[0]!;
      if (r.side === "mine" || r.side === "partner") m.set(id, cap(first.replace(/^Your /, "")));
      else if (r.side === "shared") m.set(id, first.startsWith("Your ") ? cap(first.replace(/^Your /, "")) : first.replace(/ of you & .+$/, " of both"));
      else if (r.side === "theirs") m.set(id, first);
      const p = people[id]!;
      if (p.deceased) m.set(id, [cap((m.get(id) ?? "").replace(/^Late /, "")), lifeYears(p)].filter(Boolean).join(" · "));
    }
    return m;
  }, [layout, people, relationships, conns]);
  const navigate = useNavigate();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const focusParam = params.get("focus");
  const [view, setView] = useState<View>(() => (restore && !focusParam ? restore.view : { x: 0, y: 0, k: 1 }));
  const viewRef = useRef(view);
  viewRef.current = view;
  const [selected, setSelected] = useState<string | null>(() => focusParam ?? (restore?.selected && people[restore.selected] ? restore.selected : null));
  const fitted = useRef(!!restore && !focusParam);

  // Remember where the map was left.
  useEffect(() => {
    if (!fitted.current) return;
    saveMap({ mode: organize, view, opened: [...opened], selected });
  }, [organize, view, opened, selected]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitTo = useCallback(
    (b: { minX: number; minY: number; maxX: number; maxY: number }, maxK = 1.1, pad = 32) => {
      if (!size.w) return;
      const bw = Math.max(1, b.maxX - b.minX);
      const bh = Math.max(1, b.maxY - b.minY);
      const k = clampK(Math.min((size.w - pad * 2) / bw, (size.h - pad * 2) / bh, maxK));
      setView({ k, x: size.w / 2 - ((b.minX + b.maxX) / 2) * k, y: size.h / 2 - ((b.minY + b.maxY) / 2) * k });
    },
    [size.w, size.h],
  );

  const centerOn = useCallback(
    (id: string, k = Math.max(viewRef.current.k, 0.9)) => {
      const n = layout.nodes.get(id);
      if (!n || !size.w) return;
      // Leave room for the info card at the bottom on phones.
      const dy = size.w < 640 ? -70 : 0;
      setView({ k, x: size.w / 2 - n.x * k, y: size.h / 2 + dy - n.y * k });
    },
    [layout, size.w, size.h],
  );

  const home = useCallback(() => {
    const hh = layout.groups.find((g) => g.circle === "household");
    const box = (gs: Group[]) =>
      gs.reduce(
        (acc, g) => ({ minX: Math.min(acc.minX, g.x), minY: Math.min(acc.minY, g.y), maxX: Math.max(acc.maxX, g.x + g.w), maxY: Math.max(acc.maxY, g.y + g.h) }),
        { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      );
    const kOf = (b: ReturnType<typeof box>) => Math.min((size.w - 48) / (b.maxX - b.minX || 1), (size.h - 48) / (b.maxY - b.minY || 1));
    if (!hh || kOf(layout.bounds) >= 0.5) return fitTo(layout.bounds);
    // Otherwise: the two of you with both families beside you, if that's still legible.
    const core = box(layout.groups.filter((g) => g === hh || g.id.startsWith(`${hh.id}:side:`)));
    if (kOf(core) >= 0.33) return fitTo(core);
    fitTo(box([hh]), 0.7, 90);
  }, [layout, size.w, size.h, fitTo]);

  /** Home: fold everyone back up, deselect, and frame your household. */
  const pendingHome = useRef(false);
  const goHome = () => {
    select(null);
    if (opened.size) {
      pendingHome.current = true;
      setOpened(new Map());
    } else home();
  };
  useEffect(() => {
    if (!pendingHome.current) return;
    pendingHome.current = false;
    home();
  }, [home]);

  // Re-frame when switching between families and groups.
  const lastMode = useRef(organize);
  useEffect(() => {
    if (lastMode.current === organize) return;
    lastMode.current = organize;
    setSelected(null);
    home();
  }, [organize, home]);

  // Initial framing
  useEffect(() => {
    if (fitted.current || !size.w || !layout.groups.length) return;
    fitted.current = true;
    const focus = params.get("focus");
    if (focus && layout.nodes.has(focus)) centerOn(focus, 1);
    else home();
  }, [size.w, layout, params, centerOn, home]);

  const select = (id: string | null) => {
    setSelected(id);
    const next = new URLSearchParams(params);
    if (id) next.set("focus", id);
    else next.delete("focus");
    setParams(next, { replace: true });
  };

  // ---- Pan / zoom ---------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    moved: boolean;
    start?: { x: number; y: number };
    startDist?: number;
    startK?: number;
    startView?: View;
    mid?: { x: number; y: number };
  }>({ moved: false });

  const zoomAt = (factor: number, cx: number, cy: number) => {
    setView((v) => {
      const k = clampK(v.k * factor);
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  };

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 40 && e.deltaMode === 0 && !e.deltaX) {
        zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const r = wrap.current!.getBoundingClientRect();
    pointers.current.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
    if (pointers.current.size === 1) gesture.current = { moved: false, start: { x: e.clientX - r.left, y: e.clientY - r.top } };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = { moved: true, startDist: Math.hypot(a.x - b.x, a.y - b.y), startK: viewRef.current.k, startView: viewRef.current, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
    const move = (ev: PointerEvent) => {
      const p = pointers.current.get(ev.pointerId);
      if (!p) return;
      const prev = { ...p };
      p.x = ev.clientX - r.left;
      p.y = ev.clientY - r.top;
      const g = gesture.current;
      if (pointers.current.size >= 2 && g.startDist && g.startView && g.mid) {
        const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const k = clampK(g.startK! * (Math.hypot(a.x - b.x, a.y - b.y) / g.startDist));
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const f = k / g.startView.k;
        setView({ k, x: mid.x - (g.mid.x - g.startView.x) * f, y: mid.y - (g.mid.y - g.startView.y) * f });
      } else if (pointers.current.size === 1) {
        if (!g.moved) {
          // Small jitter is still a tap.
          if (g.start && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 6) return;
          g.moved = true;
        }
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }
    };
    const up = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId);
      if (pointers.current.size === 0) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      } else if (pointers.current.size === 1) {
        gesture.current = { moved: true };
      }
    };
    if (pointers.current.size === 1) {
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    }
  };

  // ---- Selection ----------------------------------------------------------
  const related = useMemo(() => {
    if (!selected) return null;
    const ids = new Set<string>([selected]);
    for (const c of conns.get(selected) ?? []) ids.add(c.person.id);
    return ids;
  }, [selected, conns]);

  const selectedLinks = useMemo(() => {
    if (!selected) return [];
    return (conns.get(selected) ?? [])
      .map((c) => ({ c, a: layout.nodes.get(selected), b: layout.nodes.get(c.person.id) }))
      .filter((x) => x.a && x.b && !(layout.groupOf.get(selected) === layout.groupOf.get(x.c.person.id) && ["spouse", "partner", "parent", "child", "sibling"].includes(x.c.role)));
  }, [selected, conns, layout]);

  const sel = selected ? people[selected] : undefined;
  const onlyMe = Object.keys(people).length <= 1;

  return (
    <div className="relative h-full overflow-hidden bg-zinc-100/70 dark:bg-zinc-950">
      <div
        ref={wrap}
        className="absolute inset-0 touch-none select-none"
        onPointerDown={onPointerDown}
        onClick={(e) => {
          if (gesture.current.moved) return;
          if (e.target === e.currentTarget || (e.target as Element).tagName === "svg") select(null);
        }}
      >
        <svg width={size.w} height={size.h} className="block">
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            <GroupLinks layout={layout} dim={!!selected} />
            {layout.groups.map((g) => (
              <GroupCard key={g.id} g={g} />
            ))}
            <GhostLinks layout={layout} />
            <TreeEdges edges={layout.edges} layout={layout} dimTo={related} />
            {selectedLinks.map(({ c, a, b }) => (
              <path
                key={c.rel.id}
                d={curve(a!, b!)}
                fill="none"
                stroke={LINK_COLORS[REL_DEFS[c.role].group]}
                strokeWidth={2.5 / Math.sqrt(view.k)}
                strokeDasharray={REL_DEFS[c.role].group === "other" ? "6 5" : undefined}
                opacity={0.9}
              />
            ))}
            {[...layout.nodes.values()].map((n) => {
              if (n.ghostOf) {
                const real = people[n.ghostOf];
                if (!real) return null;
                return (
                  <GhostNode
                    key={n.id}
                    p={real}
                    x={n.x}
                    y={n.y}
                    dim={!!related && !related.has(n.ghostOf)}
                    onSelect={() => {
                      if (gesture.current.moved) return;
                      select(n.ghostOf!);
                      centerOn(n.ghostOf!);
                    }}
                  />
                );
              }
              const p = people[n.id];
              if (!p) return null;
              return (
                <PersonNode
                  key={n.id}
                  p={p}
                  x={n.x}
                  y={n.y}
                  sub={labels.get(n.id)}
                  selected={selected === n.id}
                  dim={!!related && !related.has(n.id)}
                  onSelect={() => {
                    if (gesture.current.moved) return;
                    const next = selected === n.id ? null : n.id;
                    select(next);
                    // On phones the info card covers the bottom; keep the person in view above it.
                    if (next && size.w < 640) centerOn(next);
                  }}
                />
              );
            })}
            {badges.map((b) => (
              <g
                key={b.key}
                transform={`translate(${b.x},${b.y})`}
                className="cursor-pointer"
                role="button"
                aria-label={`${b.label === "−" ? "Hide" : "Show"} ${b.key
                  .split("|")
                  .map((id) => people[id]?.name)
                  .join(" and ")}'s people`}
                onClick={() => {
                  if (gesture.current.moved) return;
                  if (!opened.has(b.key)) recenter.current = b.key.split("|")[0]!;
                  toggleOpen(b.key, b.ids);
                }}
              >
                {/* bigger invisible target for fingers */}
                <circle r={16} fill="transparent" />
                <rect x={-14} y={-9} width={28} height={18} rx={9} className="fill-zinc-700 stroke-white dark:fill-zinc-200 dark:stroke-zinc-900" strokeWidth={2} />
                <text y={4} textAnchor="middle" className="pointer-events-none fill-white text-[11px] font-semibold dark:fill-zinc-900">
                  {b.label}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>

      <Toolbar
        onFind={(id) => {
          select(id);
          centerOn(id, 1);
        }}
        onZoom={(f) => zoomAt(f, size.w / 2, size.h / 2)}
        onHome={goHome}
        onFitAll={() => fitTo(layout.bounds)}
      />
      <Legend layout={layout} />
      <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 rounded-xl bg-white/95 p-1 text-xs font-medium shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/95 dark:ring-zinc-800" style={sel ? { display: "none" } : undefined}>
        {(
          [
            ["close", "Close"],
            ["family", "Families"],
            ["groups", "Groups"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            onClick={() => setOrganize(m)}
            className={organize === m ? "rounded-lg bg-brand-600 px-3 py-1.5 text-white" : "rounded-lg px-3 py-1.5 text-zinc-600 dark:text-zinc-300"}
          >
            {label}
          </button>
        ))}
      </div>

      {onlyMe && (
        <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center px-4">
          <div className="card pointer-events-auto max-w-sm p-4 text-center text-sm text-zinc-500">
            This is you. Tell the assistant about your family and friends, e.g. “My wife is Jordan. Our friends Sam and Daniel have a son, James.”
          </div>
        </div>
      )}

      {sel && (
        <InfoCard
          person={sel}
          hidden={hiddenCount(sel.id)}
          expanded={opened.has(sel.id)}
          onToggleExpand={
            organize === "close" && (hiddenCount(sel.id) > 0 || opened.has(sel.id))
              ? () => {
                  recenter.current = sel.id;
                  toggleOpen(sel.id, [...hiddenOf(sel.id)]);
                }
              : undefined
          }
          onClose={() => select(null)}
          onOpen={() => navigate(`/people/${sel.id}`)}
          onPick={(id) => {
            select(id);
            centerOn(id);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function curve(a: { x: number; y: number }, b: { x: number; y: number }) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(80, len * 0.15);
  return `M${a.x},${a.y} Q${mx - (dy / len) * bend},${my + (dx / len) * bend} ${b.x},${b.y}`;
}

const GroupLinks = memo(function GroupLinks({ layout, dim }: { layout: FamilyLayout; dim: boolean }) {
  const byId = new Map(layout.groups.map((g) => [g.id, g]));
  const ghostPairs = new Set<string>();
  for (const n of layout.nodes.values()) {
    if (!n.ghostOf || !n.ghostLinked) continue;
    const real = layout.nodes.get(n.ghostOf);
    if (real) ghostPairs.add(`${n.groupId}|${real.groupId}`).add(`${real.groupId}|${n.groupId}`);
  }
  return (
    <g opacity={dim ? 0.25 : 0.55}>
      {layout.groupLinks.map((l) => {
        const a = byId.get(l.a);
        const b = byId.get(l.b);
        if (!a || !b) return null;
        const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
        const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        const other = a.circle === "household" ? b : a;
        // Groups tied together by a dotted stand-in get that line instead.
        if (ghostPairs.has(`${a.id}|${b.id}`)) return null;
        return (
          <path
            key={`${l.a}|${l.b}`}
            d={curve(ca, cb)}
            fill="none"
            stroke={other.circle === "connected" ? LINK_COLORS[l.group] : CIRCLE_COLORS[other.circle]}
            strokeWidth={2 + Math.min(4, Math.log2(l.weight + 1) * 1.5)}
            strokeDasharray={l.group === "other" ? "8 7" : undefined}
            strokeLinecap="round"
          />
        );
      })}
    </g>
  );
});

const GroupCard = memo(function GroupCard({ g }: { g: Group }) {
  const color = CIRCLE_COLORS[g.circle];
  const household = g.circle === "household";
  return (
    <g>
      <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={22} className="fill-white dark:fill-zinc-900" />
      <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={22} fill={color} fillOpacity={household ? 0.1 : 0.05} stroke={color} strokeOpacity={household ? 0.7 : 0.35} strokeWidth={household ? 2.5 : 1.5} />
      <text x={g.x + 18} y={g.y + 26} className="fill-zinc-800 text-[15px] font-semibold dark:fill-zinc-100">
        {g.title}
      </text>
      {g.subtitle && (
        <text x={g.x + 18} y={g.y + 42} className="text-[11.5px] font-medium" fill={color}>
          {g.subtitle}
        </text>
      )}
    </g>
  );
});

const TreeEdges = memo(function TreeEdges({ edges, layout, dimTo }: { edges: TreeEdge[]; layout: FamilyLayout; dimTo: Set<string> | null }) {
  const pos = (id: string) => layout.nodes.get(id)!;
  const live = (ids: string[]) => !dimTo || ids.some((i) => dimTo.has(i));
  return (
    <g className="stroke-zinc-400 dark:stroke-zinc-600" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {edges.map((e, i) => {
        if (e.kind === "couple") {
          const a = pos(e.a);
          const b = pos(e.b);
          const [l, r] = a.x < b.x ? [a, b] : [b, a];
          return (
            <line
              key={i}
              x1={l.x + NODE_R}
              y1={l.y}
              x2={r.x - NODE_R}
              y2={r.y}
              strokeWidth={3}
              strokeDasharray={e.type === "partner" ? "5 5" : undefined}
              className="stroke-rose-300 dark:stroke-rose-400/60"
              opacity={live([e.a, e.b]) ? 1 : 0.3}
            />
          );
        }
        if (e.kind === "children") {
          const ps = e.parents.map(pos);
          const cs = e.children.map(pos);
          const py = Math.max(...ps.map((p) => p.y));
          const sx = ps.reduce((s, p) => s + p.x, 0) / ps.length;
          const adjacentCouple = ps.length === 2 && Math.abs(ps[0]!.y - ps[1]!.y) < 1;
          const sy = adjacentCouple ? py : py + NODE_R;
          // Kids of parents who aren't together get their own, slightly higher bar.
          const busY = Math.min(...cs.map((c) => c.y)) - NODE_R - (e.apart ? 36 : 22);
          const xs = [sx, ...cs.map((c) => c.x)];
          const d = [
            `M${sx},${sy} V${busY}`,
            `M${Math.min(...xs)},${busY} H${Math.max(...xs)}`,
            ...cs.map((c) => `M${c.x},${busY} V${c.y - NODE_R}`),
          ].join(" ");
          return <path key={i} d={d} opacity={live([...e.parents, ...e.children]) ? 1 : 0.3} />;
        }
        if (e.kind === "coparent") {
          // An ex: a light dashed line, only when they sit side by side.
          const a = pos(e.a);
          const b = pos(e.b);
          if (!a || !b || Math.abs(a.y - b.y) > 1 || Math.abs(Math.abs(a.x - b.x) - NODE_W) > 1) return null;
          const [l, r] = a.x < b.x ? [a, b] : [b, a];
          return <line key={i} x1={l.x + NODE_R} y1={l.y} x2={r.x - NODE_R} y2={r.y} strokeDasharray="4 6" opacity={live([e.a, e.b]) ? 0.9 : 0.3} />;
        }
        const ns = e.ids.map(pos).filter(Boolean);
        const sameRow = ns.every((n) => Math.abs(n.y - ns[0]!.y) < 1);
        if (!sameRow) return null;
        const y = ns[0]!.y - NODE_R - 12;
        const d = [`M${Math.min(...ns.map((n) => n.x))},${y} H${Math.max(...ns.map((n) => n.x))}`, ...ns.map((n) => `M${n.x},${y} V${n.y - NODE_R}`)].join(" ");
        return <path key={i} d={d} strokeDasharray="4 4" opacity={live(e.ids) ? 1 : 0.3} />;
      })}
    </g>
  );
});

/** Dashed line from each dotted stand-in (you in your parents' tree) to the real you. */
const GhostLinks = memo(function GhostLinks({ layout }: { layout: FamilyLayout }) {
  return (
    <g fill="none" stroke="#6366f1" strokeOpacity={0.7} strokeWidth={2} strokeDasharray="6 6">
      {[...layout.nodes.values()].map((n) => {
        if (!n.ghostOf || !n.ghostLinked) return null;
        const real = layout.nodes.get(n.ghostOf);
        return real ? <path key={n.id} d={curve(n, real)} /> : null;
      })}
    </g>
  );
});

const GhostNode = memo(function GhostNode({ p, x, y, dim, onSelect }: { p: Person; x: number; y: number; dim: boolean; onSelect: () => void }) {
  const me = p.id === SELF_ID;
  return (
    <g transform={`translate(${x},${y})`} opacity={dim ? 0.28 : 1} onClick={onSelect} className="cursor-pointer" role="button" aria-label={`${me ? "You" : p.name} (shown in the middle)`}>
      <circle r={NODE_R} fill="#6366f1" fillOpacity={0.08} stroke="#6366f1" strokeWidth={2.5} strokeDasharray="5 4" />
      <text textAnchor="middle" dy="0.35em" fill="#818cf8" className="pointer-events-none text-[14px] font-semibold">
        {me ? "You" : initials(p.name)}
      </text>
      <text textAnchor="middle" y={NODE_R + 18} className="pointer-events-none fill-zinc-500 text-[12.5px] font-medium dark:fill-zinc-400">
        {me ? "You" : p.name.split(" ")[0]}
      </text>
    </g>
  );
});

const PersonNode = memo(function PersonNode({
  p,
  x,
  y,
  sub,
  selected,
  dim,
  onSelect,
}: {
  p: Person;
  x: number;
  y: number;
  sub?: string;
  selected: boolean;
  dim: boolean;
  onSelect: () => void;
}) {
  const me = p.id === SELF_ID;
  const label = me ? "You" : p.name.length > 17 ? `${p.name.slice(0, 16)}…` : p.name;
  return (
    <g transform={`translate(${x},${y})`} opacity={dim ? 0.28 : 1} onClick={onSelect} className="cursor-pointer" role="button" aria-label={p.name}>
      {selected && <circle r={NODE_R + 7} fill="none" stroke="#6366f1" strokeWidth={3} />}
      <circle r={NODE_R} fill={me ? "#4f46e5" : p.deceased ? "#71717a" : colorFor(p.id)} fillOpacity={p.deceased ? 0.55 : 1} className="stroke-white dark:stroke-zinc-900" strokeWidth={3} />
      <text textAnchor="middle" dy="0.35em" fill="white" className="pointer-events-none text-[15px] font-semibold">
        {me ? "You" : initials(p.name)}
      </text>
      <text textAnchor="middle" y={NODE_R + 18} className={p.deceased ? "pointer-events-none fill-zinc-400 text-[12.5px] font-medium dark:fill-zinc-500" : "pointer-events-none fill-zinc-700 text-[12.5px] font-medium dark:fill-zinc-200"}>
        {label}
      </text>
      {sub && (
        <text textAnchor="middle" y={NODE_R + 33} className="pointer-events-none fill-zinc-500 text-[11px] dark:fill-zinc-400">
          {sub.length > 20 ? `${sub.slice(0, 19)}…` : sub}
        </text>
      )}
      {p.favorite && (
        <text x={NODE_R - 4} y={-NODE_R + 8} className="pointer-events-none text-[13px]">
          ★
        </text>
      )}
    </g>
  );
});

// ---------------------------------------------------------------------------

function Toolbar({ onFind, onZoom, onHome, onFitAll }: { onFind: (id: string) => void; onZoom: (f: number) => void; onHome: () => void; onFitAll: () => void }) {
  const index = useSearchIndex();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const results = q.trim() ? search(index, q, 6) : [];
  return (
    <>
      <div className="absolute top-3 left-3 z-10 w-[min(18rem,calc(100%-6rem))]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input bg-white/95 pl-9 shadow-sm backdrop-blur dark:bg-zinc-900/95"
            placeholder="Find someone…"
            value={q}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                onFind(results[0].person.id);
                setQ("");
                setOpen(false);
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          {q && (
            <button className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-zinc-400" onClick={() => setQ("")} aria-label="Clear">
              <X className="size-4" />
            </button>
          )}
        </div>
        {open && results.length > 0 && (
          <div className="card mt-1 overflow-hidden p-1">
            {results.map((r) => (
              <button
                key={r.person.id}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
                onClick={() => {
                  onFind(r.person.id);
                  setQ("");
                  setOpen(false);
                }}
              >
                <Avatar person={r.person} size="xs" />
                <span className="truncate">{r.person.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="absolute top-3 right-3 z-10 flex flex-col gap-1 rounded-xl bg-white/95 p-1 shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/95 dark:ring-zinc-800">
        <button className="icon-btn" onClick={onHome} aria-label="Back to the start" title="Back to the start (folds everyone back up)">
          <Home className="size-4" />
        </button>
        <button className="icon-btn" onClick={() => onZoom(1.3)} aria-label="Zoom in">
          <Plus className="size-4" />
        </button>
        <button className="icon-btn" onClick={() => onZoom(1 / 1.3)} aria-label="Zoom out">
          <Minus className="size-4" />
        </button>
        <button className="icon-btn" onClick={onFitAll} aria-label="Show everyone" title="Show everyone">
          <Maximize2 className="size-4" />
        </button>
      </div>
    </>
  );
}

function Legend({ layout }: { layout: FamilyLayout }) {
  const [open, setOpen] = useState(false);
  const partner = useData((s) => (layout.partnerId ? s.people[layout.partnerId] : undefined));
  const p = partner ? partner.name.split(" ")[0] : "";
  const present = new Set(layout.groups.map((g) => g.circle));
  const items: Array<[Circle, string]> = [
    ["household", "Your family"],
    ["shared", `Shared with ${p}`],
    ["mine", "Your people"],
    ["theirs", `${p}'s people`],
    ["connected", "Through other people"],
    ["loose", "Not connected yet"],
  ];
  return (
    <div className="absolute bottom-3 left-3 z-10 hidden sm:block">
      {open ? (
        <div className="card animate-fade-in space-y-1.5 p-3 text-xs">
          {items
            .filter(([c]) => present.has(c))
            .map(([c, label]) => (
              <div key={c} className="flex items-center gap-2">
                <span className="size-3 rounded" style={{ background: CIRCLE_COLORS[c] }} />
                {label}
              </div>
            ))}
          <div className="flex items-center gap-2 pt-1 text-zinc-500">
            <span className="h-0.5 w-4 rounded bg-rose-300" /> married / partners
          </div>
          <button className="mt-1 text-brand-600 hover:underline dark:text-brand-400" onClick={() => setOpen(false)}>
            Hide
          </button>
        </div>
      ) : (
        <button className="btn-secondary px-2.5 py-1.5 text-xs shadow-sm" onClick={() => setOpen(true)}>
          Legend
        </button>
      )}
    </div>
  );
}

const FAMILY_WORD: Partial<Record<string, string>> = { spouse: "spouse", partner: "partner", parent: "parent", child: "child", sibling: "sibling" };
/** "Sister", "Dad", "Wife" when we know; "Sibling" otherwise. */
function roleLabel(role: keyof typeof REL_DEFS, gender: Person["gender"]) {
  const fam = FAMILY_WORD[role];
  if (!fam) return REL_DEFS[role].label;
  const w = kinWord(fam, gender);
  return w[0]!.toUpperCase() + w.slice(1);
}

function InfoCard({
  person,
  hidden,
  expanded,
  onToggleExpand,
  onClose,
  onOpen,
  onPick,
}: {
  person: Person;
  hidden: number;
  expanded: boolean;
  onToggleExpand?: () => void;
  onClose: () => void;
  onOpen: () => void;
  onPick: (id: string) => void;
}) {
  const data = useData();
  const conns = useConnectionIndex();
  const rel = householdRelation(person.id, data, conns);
  const list = conns.get(person.id) ?? [];
  const job = [person.occupation, person.company].filter(Boolean).join(" at ");
  const [adding, setAdding] = useState(false);
  return (
    <div className="animate-slide-up absolute inset-x-3 bottom-3 z-20 sm:inset-x-auto sm:right-3 sm:bottom-3 sm:w-80">
      <div className="card p-4 shadow-xl">
        <div className="flex items-start gap-3">
          <Avatar person={person.id === SELF_ID ? { id: person.id, name: "You" } : person} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{person.id === SELF_ID ? `${person.name} (you)` : person.name}</div>
            {rel.text && person.id !== SELF_ID && <div className="truncate text-sm text-brand-600 dark:text-brand-400">{rel.text}</div>}
            {(job || person.location) && <div className="truncate text-xs text-zinc-500">{[job, person.location].filter(Boolean).join(" · ")}</div>}
          </div>
          <button className="icon-btn -mt-1 -mr-1 size-8" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        {list.length > 0 && (
          <div className="scrollbar-thin mt-3 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {list.map((c) => (
              <button
                key={c.rel.id}
                onClick={() => onPick(c.person.id)}
                className="chip bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <span className="text-zinc-400">{roleLabel(c.role, c.person.gender)}</span> {c.person.id === SELF_ID ? "You" : c.person.name.split(" ")[0]}
              </button>
            ))}
          </div>
        )}
        {onToggleExpand && (
          <button className="btn-secondary mt-3 w-full" onClick={onToggleExpand}>
            {expanded ? `Hide ${person.name.split(" ")[0]}'s people` : `Show ${person.name.split(" ")[0]}'s people (${hidden})`}
          </button>
        )}
        <div className="mt-2 flex gap-2">
          <button className="btn-secondary flex-1" onClick={() => setAdding(true)}>
            <UserPlus className="size-4" /> Add family
          </button>
          <button className="btn-primary flex-1" onClick={onOpen}>
            Open profile
          </button>
          <Link to={`/people/${person.id}`} className="sr-only">
            {person.name}
          </Link>
        </div>
        <AddRelative subjectId={person.id} open={adding} onClose={() => setAdding(false)} />
      </div>
    </div>
  );
}

