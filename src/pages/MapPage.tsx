import { Crosshair, Maximize2, Search, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { Link, useSearchParams } from "react-router";
import { Avatar } from "../components/Avatar";
import { TagChip, useAllTags } from "../components/TagInput";
import { useConnectionIndex, useData, useSearchIndex } from "../data/store";
import { REL_DEFS, describeConnections, type RelGroup } from "../lib/relationships";
import { search } from "../lib/search";
import type { Person } from "../lib/types";
import { colorFor, cx, initials } from "../lib/util";

const ME = "__me__";
const GROUP_COLORS: Record<RelGroup | "me", string> = {
  family: "#f43f5e",
  friends: "#3b82f6",
  work: "#f59e0b",
  other: "#94a3b8",
  me: "#a5b4fc",
};

interface GNode {
  id: string;
  name: string;
  person?: Person;
  color: string;
  degree: number;
}
interface GLink {
  source: string;
  target: string;
  group: RelGroup | "me";
  label: string;
}
type N = NodeObject<GNode>;
type L = LinkObject<GNode, GLink>;

const linkEnd = (x: L["source"]) => (typeof x === "object" ? (x as N).id : String(x));

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e!.contentRect;
      setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function useIsDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

export default function MapPage() {
  const people = useData((s) => s.people);
  const relationships = useData((s) => s.relationships);
  const conns = useConnectionIndex();
  const index = useSearchIndex();
  const tags = useAllTags();
  const dark = useIsDark();
  const [params, setParams] = useSearchParams();
  const focus = params.get("focus");
  const [depth, setDepth] = useState<1 | 2>(1);
  const [tag, setTag] = useState<string | null>(null);
  const [showMe, setShowMe] = useState(true);
  const [selected, setSelected] = useState<string | null>(focus);
  const [hover, setHover] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const fg = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const [box, size] = useSize<HTMLDivElement>();
  const lastNodes = useRef(new Map<string, N>());
  const fitted = useRef(false);

  const data = useMemo(() => {
    let visible = new Set(Object.keys(people));
    if (tag) visible = new Set([...visible].filter((id) => people[id]!.tags.includes(tag)));
    if (focus && people[focus]) {
      const keep = new Set([focus]);
      let frontier = [focus];
      for (let d = 0; d < depth; d++) {
        const next: string[] = [];
        for (const id of frontier) for (const c of conns.get(id) ?? []) if (!keep.has(c.person.id)) {
          keep.add(c.person.id);
          next.push(c.person.id);
        }
        frontier = next;
      }
      visible = new Set([...visible].filter((id) => keep.has(id)));
      visible.add(focus);
    }
    const links: GLink[] = [];
    const degree = new Map<string, number>();
    const bump = (id: string) => degree.set(id, (degree.get(id) ?? 0) + 1);
    for (const r of Object.values(relationships)) {
      if (!visible.has(r.a) || !visible.has(r.b)) continue;
      links.push({ source: r.a, target: r.b, group: REL_DEFS[r.type].group, label: `${people[r.a]?.name} → ${REL_DEFS[r.type].label.toLowerCase()} of ${people[r.b]?.name}${r.label ? ` (${r.label})` : ""}` });
      bump(r.a);
      bump(r.b);
    }
    const includeMe = showMe && !focus;
    if (includeMe) {
      for (const id of visible) {
        const p = people[id]!;
        if (p.relationToMe) {
          links.push({ source: ME, target: id, group: "me", label: `Your ${p.relationToMe.toLowerCase()}` });
          bump(ME);
        }
      }
    }
    // Keep positions of nodes that already exist so the layout doesn't jump on edits.
    const keepPos = (n: GNode): N => {
      const prev = lastNodes.current.get(n.id);
      return prev ? { ...n, x: prev.x, y: prev.y, vx: 0, vy: 0 } : n;
    };
    const nodes: N[] = [...visible].map((id) => {
      const p = people[id]!;
      return keepPos({ id, name: p.name, person: p, color: p.tags[0] ? colorFor(p.tags[0].toLowerCase()) : dark ? "#71717a" : "#a1a1aa", degree: degree.get(id) ?? 0 });
    });
    if (includeMe && (degree.get(ME) ?? 0) > 0) nodes.push(keepPos({ id: ME, name: "You", color: "#4f46e5", degree: degree.get(ME)! }));
    lastNodes.current = new Map(nodes.map((n) => [n.id as string, n]));
    return { nodes, links };
  }, [people, relationships, conns, focus, depth, tag, showMe, dark]);

  // Neighbors for hover highlighting
  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of data.links) {
      const a = linkEnd(l.source as L["source"]);
      const b = linkEnd(l.target as L["target"]);
      if (!m.has(a)) m.set(a, new Set());
      if (!m.has(b)) m.set(b, new Set());
      m.get(a)!.add(b);
      m.get(b)!.add(a);
    }
    return m;
  }, [data]);

  // Re-fit the view when the visible subset changes meaningfully.
  useEffect(() => {
    fitted.current = false;
  }, [focus, depth, tag]);

  const hot = hover ?? selected;
  const hotSet = hot ? new Set([hot, ...(neighbors.get(hot) ?? [])]) : null;

  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    g.d3Force("charge")?.strength?.(-260);
    g.d3Force("link")?.distance?.((l: L) => ((l as GLink).group === "me" ? 140 : (l as GLink).group === "family" ? 60 : 90));
    g.d3ReheatSimulation();
  }, [data]);

  const centerOn = useCallback(
    (id: string) => {
      const n = data.nodes.find((x) => x.id === id) as N | undefined;
      if (n?.x !== undefined && n.y !== undefined) {
        fg.current?.centerAt(n.x, n.y, 600);
        fg.current?.zoom(2.2, 600);
      }
    },
    [data],
  );

  const drawNode = useCallback(
    (node: N, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as N & GNode;
      const r = n.id === ME ? 12 : 6 + Math.min(10, Math.sqrt(n.degree) * 2.2);
      const dim = hotSet && !hotSet.has(n.id);
      ctx.globalAlpha = dim ? 0.15 : 1;
      ctx.beginPath();
      ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
      ctx.fillStyle = n.color;
      ctx.fill();
      if (n.id === selected) {
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = dark ? "#fff" : "#18181b";
        ctx.stroke();
      } else if (n.person?.favorite) {
        ctx.lineWidth = 2 / scale;
        ctx.strokeStyle = "#fbbf24";
        ctx.stroke();
      }
      if (r * scale > 11) {
        ctx.fillStyle = "#fff";
        ctx.font = `600 ${r * 0.8}px ui-sans-serif, system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(n.id === ME ? "You" : initials(n.name), n.x!, n.y! + 0.5);
      }
      const showLabel = scale > 0.9 || hotSet?.has(n.id) || n.id === ME;
      if (showLabel) {
        const fontSize = Math.max(11 / scale, 3);
        ctx.font = `${hotSet?.has(n.id) ? 600 : 500} ${fontSize}px ui-sans-serif, system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const label = n.id === ME ? "" : n.name;
        if (label) {
          ctx.lineWidth = 3 / scale;
          ctx.strokeStyle = dark ? "rgba(9,9,11,0.85)" : "rgba(250,250,250,0.9)";
          ctx.strokeText(label, n.x!, n.y! + r + 2 / scale);
          ctx.fillStyle = dark ? "#e4e4e7" : "#27272a";
          ctx.fillText(label, n.x!, n.y! + r + 2 / scale);
        }
      }
      ctx.globalAlpha = 1;
    },
    [hotSet, selected, dark],
  );

  const sel = selected && selected !== ME ? people[selected] : undefined;
  const results = q.trim() ? search(index, q, 6) : [];
  const empty = data.nodes.length === 0;

  return (
    <div className="relative h-full">
      <div ref={box} className="absolute inset-0">
        {size.width > 0 && !empty && (
          <ForceGraph2D<GNode, GLink>
            ref={fg}
            width={size.width}
            height={size.height}
            graphData={data}
            backgroundColor="rgba(0,0,0,0)"
            nodeCanvasObject={drawNode}
            nodePointerAreaPaint={(node, color, ctx) => {
              const n = node as N & GNode;
              const r = n.id === ME ? 12 : 6 + Math.min(10, Math.sqrt(n.degree) * 2.2);
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(n.x!, n.y!, r + 3, 0, 2 * Math.PI);
              ctx.fill();
            }}
            nodeLabel={() => ""}
            linkColor={(l) => {
              const link = l as L & GLink;
              const a = linkEnd(link.source);
              const b = linkEnd(link.target);
              const on = !hotSet || (hotSet.has(a) && hotSet.has(b) && (a === hot || b === hot));
              const c = GROUP_COLORS[link.group];
              return on ? c + (link.group === "me" ? "99" : "cc") : c + "22";
            }}
            linkWidth={(l) => ((l as GLink).group === "me" ? 1 : 1.8)}
            linkLineDash={(l) => ((l as GLink).group === "me" ? [3, 3] : null)}
            linkLabel={(l) => (l as GLink).label}
            onNodeHover={(n) => setHover(n ? String(n.id) : null)}
            onNodeClick={(n) => {
              setSelected(String(n.id));
            }}
            onBackgroundClick={() => setSelected(null)}
            cooldownTicks={120}
            onEngineStop={() => {
              if (!fitted.current) {
                fitted.current = true;
                fg.current?.zoomToFit(400, 60);
                // Don't blow small maps up to giant bubbles.
                setTimeout(() => {
                  const z = fg.current?.zoom();
                  if (z && z > 2.2) fg.current?.zoom(2.2, 300);
                }, 450);
              }
            }}
          />
        )}
        {empty && (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-zinc-500">
            {Object.keys(people).length ? "No one matches this filter." : "Add some people and their connections to see your map."}
          </div>
        )}
      </div>

      {/* Toolbar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-2 p-3">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-zinc-400" />
            <input className="input bg-white/90 pl-9 shadow-sm backdrop-blur dark:bg-zinc-900/90" placeholder="Find someone…" value={q} onChange={(e) => setQ(e.target.value)} />
            {results.length > 0 && (
              <div className="absolute inset-x-0 top-11 z-10 rounded-xl bg-white p-1 shadow-xl ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
                {results.map((r) => (
                  <button
                    key={r.person.id}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    onClick={() => {
                      setQ("");
                      setSelected(r.person.id);
                      if (!data.nodes.some((n) => n.id === r.person.id)) {
                        setTag(null);
                        setParams({ focus: r.person.id });
                      } else centerOn(r.person.id);
                    }}
                  >
                    <Avatar person={r.person} size="xs" /> {r.person.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {focus && people[focus] && (
            <div className="flex items-center gap-1 rounded-xl bg-white/90 p-1 pl-3 text-sm shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/90 dark:ring-zinc-800">
              <Crosshair className="size-4 text-brand-500" />
              <span className="mr-1 font-medium">{people[focus]!.name}</span>
              {([1, 2] as const).map((d) => (
                <button key={d} onClick={() => setDepth(d)} className={cx("rounded-lg px-2 py-0.5 text-xs", depth === d ? "bg-brand-600 text-white" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800")}>
                  {d === 1 ? "Direct" : "2 hops"}
                </button>
              ))}
              <button className="icon-btn size-7" onClick={() => setParams({})} aria-label="Exit focus">
                <X className="size-4" />
              </button>
            </div>
          )}
          <div className="ml-auto flex gap-1">
            {!focus && (
              <button
                className={cx("icon-btn bg-white/90 shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/90 dark:ring-zinc-800", showMe && "text-brand-600 dark:text-brand-400")}
                onClick={() => setShowMe((s) => !s)}
                title={showMe ? "Hide yourself" : "Show yourself at the center"}
                aria-label="Toggle you"
              >
                <UserRound className="size-4" />
              </button>
            )}
            <button className="icon-btn bg-white/90 shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/90 dark:ring-zinc-800" onClick={() => fg.current?.zoomToFit(400, 60)} aria-label="Fit to screen" title="Fit to screen">
              <Maximize2 className="size-4" />
            </button>
          </div>
        </div>
        {tags.length > 0 && (
          <div className="pointer-events-auto scrollbar-thin flex gap-1.5 overflow-x-auto pb-1">
            {tags.slice(0, 16).map((t) => (
              <span key={t} className={cx("shrink-0 rounded-full bg-white/80 backdrop-blur transition dark:bg-zinc-900/80", tag && tag !== t && "opacity-40")}>
                <TagChip tag={t} onClick={() => setTag(tag === t ? null : t)} />
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden gap-3 rounded-xl bg-white/80 px-3 py-2 text-xs text-zinc-500 shadow-sm ring-1 ring-zinc-200 backdrop-blur sm:flex dark:bg-zinc-900/80 dark:ring-zinc-800">
        {(["family", "friends", "work", "other"] as const).map((g) => (
          <span key={g} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ backgroundColor: GROUP_COLORS[g] }} />
            {g[0]!.toUpperCase() + g.slice(1)}
          </span>
        ))}
      </div>

      {/* Selection card */}
      {sel && (
        <div className="animate-slide-up absolute right-3 bottom-3 left-3 rounded-2xl bg-white p-4 shadow-xl ring-1 ring-zinc-200 sm:left-auto sm:w-80 dark:bg-zinc-900 dark:ring-zinc-800">
          <div className="flex items-center gap-3">
            <Avatar person={sel} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{sel.name}</div>
              <div className="truncate text-xs text-zinc-500">
                {[sel.relationToMe && `Your ${sel.relationToMe.toLowerCase()}`, sel.occupation].filter(Boolean).join(" · ") || describeConnections(conns.get(sel.id))}
              </div>
            </div>
            <button className="icon-btn -mt-6 -mr-2" onClick={() => setSelected(null)} aria-label="Close">
              <X className="size-4" />
            </button>
          </div>
          {(conns.get(sel.id) ?? []).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1">
              {(conns.get(sel.id) ?? []).slice(0, 8).map((c) => (
                <button key={c.rel.id} className="chip bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300" onClick={() => { setSelected(c.person.id); centerOn(c.person.id); }}>
                  {REL_DEFS[c.role].label}: {c.person.name.split(" ")[0]}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <Link to={`/people/${sel.id}`} className="btn-primary flex-1">
              Open profile
            </Link>
            <button className="btn-secondary" onClick={() => setParams({ focus: sel.id })}>
              <Crosshair className="size-4" /> Focus
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
