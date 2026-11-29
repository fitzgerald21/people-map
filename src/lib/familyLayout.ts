/**
 * Groups people into families (connected by spouse/partner/parent/sibling links),
 * lays each family out as a small family tree, and packs the families around the
 * user's own household. Pure and deterministic, so the list view and the map agree
 * and it can be unit tested.
 */
import { REL_DEFS, firstName, type Connection, type RelGroup } from "./relationships";
import { SELF_ID, partnerOf } from "./self";
import type { Dataset, Person, RelType, Relationship } from "./types";

export const NODE_W = 112;
export const ROW_H = 128;
export const NODE_R = 26;
export const HEADER_H = 46;
export const PAD = 18;

/** Where a group sits relative to the user's household. */
export type Circle = "household" | "shared" | "mine" | "theirs" | "connected" | "loose";

export const CIRCLE_ORDER: Circle[] = ["household", "shared", "mine", "theirs", "connected", "loose"];

export interface Group {
  id: string;
  kind: "family" | "bucket";
  circle: Circle;
  title: string;
  subtitle: string;
  /** Members in display order (by generation, couples together). */
  memberIds: string[];
  /** Card position (top-left) and size, in map units. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** For families: the group this one hangs off (for "connected" families). */
  anchorId?: string;
  /** Sub-layouts: whole families (drawn as trees) and loose people (a grid). */
  blocks: Array<{ ids: string[]; tree: boolean; ghosts?: string[]; linked?: string[] }>;
}

export interface NodePos {
  id: string;
  /** A dotted stand-in for someone drawn elsewhere (you, inside your parents' family tree). */
  ghostOf?: string;
  /** Draw a line from this stand-in to the real person. */
  ghostLinked?: boolean;
  x: number;
  y: number;
  groupId: string;
  gen: number;
}

export type TreeEdge =
  | { kind: "couple"; a: string; b: string; type: RelType }
  /** Had a child together but aren't a couple (an ex): a dashed line. */
  | { kind: "coparent"; a: string; b: string }
  | { kind: "children"; parents: string[]; children: string[]; /** parents aren't a couple */ apart?: boolean }
  | { kind: "siblings"; ids: string[] };

export interface GroupLink {
  a: string;
  b: string;
  weight: number;
  group: RelGroup;
}

export interface FamilyLayout {
  groups: Group[];
  groupOf: Map<string, string>;
  nodes: Map<string, NodePos>;
  edges: TreeEdge[];
  /** Relationships that aren't drawn as tree edges (friends, coworkers, relatives across families...). */
  crossLinks: Relationship[];
  groupLinks: GroupLink[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  partnerId?: string;
  /** You, your spouse/partner and your kids. */
  homeUnit: string[];
}

const TREE_TYPES = new Set<RelType>(["spouse", "partner", "parent", "sibling"]);
/** When someone is both (coworker + friend), the more specific context wins. */
const GROUP_PRIORITY: RelGroup[] = ["family", "work", "friends", "other"];

// ---------------------------------------------------------------------------

export type OrganizeMode = "family" | "groups" | "close";

/**
 * family: households and family trees (people who belong to a group, e.g. a
 *   "Residency" tag, and have no family in the map are gathered into that group).
 * groups: everyone outside your own family is organized by their main group (tag).
 */
export function buildFamilyLayout(data: Dataset, conns: Map<string, Connection[]>, opts: { mode?: OrganizeMode } = {}): FamilyLayout {
  const mode = opts.mode ?? "family";
  /** close: people linked to you/your partner are sorted into categories; their families hang off them. */
  const flat = mode === "close";
  const people = Object.values(data.people);
  const rels = Object.values(data.relationships).filter((r) => data.people[r.a] && data.people[r.b]);
  const hasSelf = !!data.people[SELF_ID];
  const partner = hasSelf ? partnerOf(data, conns) : undefined;

  // 1) Families: union-find over tree relationships.
  const parent = new Map<string, string>(people.map((p) => [p.id, p.id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const r of rels) if (TREE_TYPES.has(r.type)) parent.set(find(r.a), find(r.b));
  const comps = new Map<string, string[]>();
  for (const p of people) {
    const k = find(p.id);
    comps.set(k, [...(comps.get(k) ?? []), p.id]);
  }

  const householdKey = hasSelf ? find(SELF_ID) : undefined;
  const linkTo = (id: string, target: string | undefined) =>
    target ? (conns.get(id) ?? []).filter((c) => c.person.id === target) : [];

  // 2) Classify each component relative to the household.
  interface Proto {
    key: string;
    ids: string[];
    circle: Circle;
    group: RelGroup;
    /** Your family / your partner's family: drawn beside the household, with ghosts of you. */
    side?: { label: string; ghosts: string[]; linked: string[] };
  }
  const protos: Proto[] = [];
  for (const [key, ids] of comps) {
    if (key === householdKey) {
      // The center box: you, your partner and your kids. Everyone else in the family
      // goes into their own family groups beside it (yours on one side, theirs on the other).
      const idSet = new Set(ids);
      const treeRels = rels.filter((r) => TREE_TYPES.has(r.type) && idSet.has(r.a) && idSet.has(r.b));
      const hasMate = (id: string) => treeRels.some((r) => (r.type === "spouse" || r.type === "partner") && (r.a === id || r.b === id));
      const home = new Set([SELF_ID, ...(partner && idSet.has(partner.id) ? [partner.id] : [])]);
      for (const r of treeRels) if (r.type === "parent" && home.has(r.a) && !hasMate(r.b) && r.b !== SELF_ID) home.add(r.b);
      // A child's own spouse makes them head of their own family; keep only unmarried kids.
      protos.push({ key, ids: ids.filter((id) => home.has(id)), circle: "household", group: "family" });
      // Leftover family members split into connected pieces.
      const rest = ids.filter((id) => !home.has(id));
      const up = new Map<string, string>(rest.map((id) => [id, id]));
      const f = (x: string): string => (up.get(x) === x ? x : f(up.get(x)!));
      for (const r of treeRels) if (up.has(r.a) && up.has(r.b)) up.set(f(r.a), f(r.b));
      const raw = new Map<string, string[]>();
      for (const id of rest) raw.set(f(id), [...(raw.get(f(id)) ?? []), id]);
      // Pieces hanging off the same person are one family (e.g. a brother recorded only as
      // "sibling of Lauren", not as her parents' son).
      const touchKey = (piece: string[]) =>
        [...home].filter((h) => treeRels.some((r) => (r.a === h && piece.includes(r.b)) || (r.b === h && piece.includes(r.a)))).sort().join("|");
      const pieces = new Map<string, string[]>();
      for (const piece of raw.values()) {
        const k = touchKey(piece) || piece[0]!;
        pieces.set(k, [...(pieces.get(k) ?? []), ...piece]);
      }
      let i = 0;
      for (const piece of pieces.values()) {
        const touches = [...home].filter((h) => treeRels.some((r) => (r.a === h && piece.includes(r.b)) || (r.b === h && piece.includes(r.a))));
        const me = touches.includes(SELF_ID);
        const them = !!partner && touches.includes(partner.id);
        const circle: Circle = me && them ? "shared" : them ? "theirs" : "mine";
        const label = them && !me ? `${firstName(partner!.name)}'s family` : "Your family";
        // Your whole household appears (dotted) in its place in this family; the line back
        // to the middle starts from whoever belongs to this side.
        const order = [...home].sort((a, b) => (touches.includes(b) ? 1 : 0) - (touches.includes(a) ? 1 : 0));
        const sideKey = `${key}:side:${i++}`;
        // Big families: grandparents, aunts, uncles and cousins become "Dad's side" / "Mom's side".
        const { core, extended } = splitExtended(piece, touches, treeRels);
        protos.push({ key: sideKey, ids: core, circle, group: "family", side: { label, ghosts: order, linked: touches } });
        extended.forEach((ext, j) => {
          const via = ext.touches;
          const viaName = (id: string) => {
            const isParent = treeRels.some((r) => r.type === "parent" && r.a === id && touches.includes(r.b));
            const g = data.people[id]?.gender;
            const name = firstName(data.people[id]!.name);
            if (!isParent) return `${name}'s family`;
            const word = g === "female" ? "mom" : g === "male" ? "dad" : undefined;
            if (them && !me) return word ? `${firstName(partner!.name)}'s ${word}'s side` : `${name}'s side`;
            return word ? `${word === "mom" ? "Mom" : "Dad"}'s side` : `${name}'s side`;
          };
          protos.push({ key: `${sideKey}:ext:${j}`, ids: ext.ids, circle, group: "family", side: { label: via.length === 1 ? viaName(via[0]!) : "Extended family", ghosts: via, linked: via } });
        });
      }
      continue;
    }
    let toMe = false;
    let toPartner = false;
    const groupVotes = new Map<RelGroup, number>();
    for (const id of ids) {
      for (const c of [...linkTo(id, SELF_ID), ...linkTo(id, partner?.id)]) {
        if (c.person.id === SELF_ID) toMe = true;
        else toPartner = true;
        const g = REL_DEFS[c.role].group;
        groupVotes.set(g, (groupVotes.get(g) ?? 0) + 1);
      }
    }
    const group = [...groupVotes.entries()].sort((a, b) => b[1] - a[1] || GROUP_PRIORITY.indexOf(a[0]) - GROUP_PRIORITY.indexOf(b[0]))[0]?.[0] ?? "other";
    let circle: Circle = toMe && toPartner ? "shared" : toMe ? "mine" : toPartner ? "theirs" : "connected";
    if (circle === "connected" && !ids.some((id) => (conns.get(id) ?? []).length)) circle = "loose";
    protos.push({ key, ids, circle, group });
  }

  // 3) Buckets: people gathered by group (tag) or by how they relate to the household.
  const tagCount = new Map<string, number>();
  for (const p of people) for (const t of p.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  /** Someone's main group: their tag shared with the most people. */
  const primaryTag = (id: string, min: number) => {
    let best: string | undefined;
    for (const t of data.people[id]!.tags) if ((tagCount.get(t) ?? 0) >= min && (!best || tagCount.get(t)! > tagCount.get(best)!)) best = t;
    return best;
  };
  const compOf = new Map<string, Proto>();
  for (const pr of protos) for (const id of pr.ids) compOf.set(id, pr);
  /** Per-person version of the component classification. */
  const personSide = (id: string): { circle: Circle; group: RelGroup } => {
    const links = [...linkTo(id, SELF_ID), ...linkTo(id, partner?.id)];
    if (!links.length) return { circle: (conns.get(id) ?? []).length ? "connected" : "loose", group: "other" };
    const toMe = links.some((c) => c.person.id === SELF_ID);
    const toPartner = links.some((c) => c.person.id !== SELF_ID);
    const groupsOf = links.map((c) => REL_DEFS[c.role].group);
    return { circle: toMe && toPartner ? "shared" : toMe ? "mine" : "theirs", group: GROUP_PRIORITY.find((g) => groupsOf.includes(g)) ?? "other" };
  };

  interface Bucket {
    key: string;
    tag?: string;
    ids: string[];
    families: Proto[];
    votes: Array<{ circle: Circle; group: RelGroup }>;
  }
  const groups: Group[] = [];
  const buckets = new Map<string, Bucket>();
  const bucket = (key: string, tag?: string) => {
    const b = buckets.get(key) ?? { key, tag, ids: [], families: [], votes: [] };
    buckets.set(key, b);
    return b;
  };
  const toBucket = (id: string, key: string, tag?: string) => {
    const b = bucket(key, tag);
    b.ids.push(id);
    b.votes.push(personSide(id));
  };
  /** A family's group: the tag most of its members share (ties: the bigger group). */
  const familyTag = (pr: Proto) => {
    const votes = new Map<string, number>();
    for (const id of pr.ids) for (const t of data.people[id]!.tags) votes.set(t, (votes.get(t) ?? 0) + 1);
    return [...votes.entries()].sort((a, b) => b[1] - a[1] || tagCount.get(b[0])! - tagCount.get(a[0])! || a[0].localeCompare(b[0]))[0]?.[0];
  };
  for (const pr of protos) {
    if (pr.circle === "household" || pr.side) {
      groups.push(familyGroup(pr));
      continue;
    }
    if (flat) {
      const direct = pr.ids.filter((id) => linkTo(id, SELF_ID).length || linkTo(id, partner?.id).length);
      const keyOf = (id: string): [string, string | undefined] => {
        const tag = primaryTag(id, 2);
        if (tag) return [`tag:${tag.toLowerCase()}`, tag];
        const side = personSide(id);
        return [`${side.circle}:${side.group}`, undefined];
      };
      // A shown family (e.g. Sam & Daniel and their son) stays together in its category.
      const keys = [...new Set(direct.map((id) => keyOf(id)[0]))];
      if (pr.ids.length > 1 && direct.length && keys.length === 1) {
        const [k, tag] = keyOf(direct[0]!);
        const b = bucket(k, tag);
        b.families.push(pr);
        b.votes.push(...direct.map(personSide));
        continue;
      }
      for (const id of direct) {
        const tag = primaryTag(id, 2);
        if (tag) toBucket(id, `tag:${tag.toLowerCase()}`, tag);
        else {
          const side = personSide(id);
          toBucket(id, `${side.circle}:${side.group}`);
        }
      }
      const rest = pr.ids.filter((id) => !direct.includes(id));
      if (rest.length) groups.push(familyGroup({ ...pr, key: `${pr.key}:rest`, ids: rest, circle: direct.length ? "connected" : pr.circle }));
      continue;
    }
    if (mode === "groups") {
      // Whole families move together into their group.
      if (pr.ids.length > 1) {
        const tag = familyTag(pr);
        const b = tag ? bucket(`tag:${tag.toLowerCase()}`, tag) : bucket(pr.circle === "connected" || pr.circle === "loose" ? `${pr.circle}:all` : `${pr.circle}:${pr.group}`);
        b.families.push(pr);
        const linked = pr.ids.filter((id) => linkTo(id, SELF_ID).length || linkTo(id, partner?.id).length);
        b.votes.push(...(linked.length ? linked.map(personSide) : [{ circle: pr.circle, group: pr.group }]));
        continue;
      }
      const id = pr.ids[0]!;
      const tag = primaryTag(id, 1);
      if (tag) toBucket(id, `tag:${tag.toLowerCase()}`, tag);
      else {
        const side = personSide(id);
        toBucket(id, side.circle === "connected" || side.circle === "loose" ? `${side.circle}:all` : `${side.circle}:${side.group}`);
      }
      continue;
    }
    if (pr.ids.length === 1) {
      const id = pr.ids[0]!;
      const tag = primaryTag(id, 2);
      if (tag) {
        toBucket(id, `tag:${tag.toLowerCase()}`, tag);
        continue;
      }
      if (pr.circle !== "connected") {
        toBucket(id, `${pr.circle}:${pr.circle === "loose" ? "all" : pr.group}`);
        continue;
      }
    }
    groups.push(familyGroup(pr));
  }
  for (const b of buckets.values()) groups.push(bucketGroup(b));

  function familyGroup(pr: Proto): Group {
    return {
      id: pr.key,
      kind: "family",
      circle: pr.circle,
      // Extended branches are named for whose side they are ("Dad's side").
      title: pr.key.includes(":ext:") && pr.side ? pr.side.label : familyTitle(pr.ids, data, partner, pr.circle === "household"),
      subtitle: pr.key.includes(":ext:") ? "" : familySubtitle(pr),
      memberIds: pr.ids,
      blocks: [{ ids: pr.ids, tree: true, ghosts: pr.side?.ghosts, linked: pr.side?.linked }],
      x: 0,
      y: 0,
      w: 0,
      h: 0,
    };
  }
  /** "Michael · your coworker", "Sam & Daniel · friends of you & Jordan", "Through Jake". */
  function familySubtitle(pr: Proto): string {
    if (pr.circle === "household") return "";
    if (pr.side) return pr.side.label;
    const linked = pr.ids.filter((id) => linkTo(id, SELF_ID).length || linkTo(id, partner?.id).length);
    const first = (id: string) => firstName(data.people[id]!.name);
    if (linked.length) {
      const names = linked.length <= 2 ? linked.map(first).join(" & ") : `${linked.slice(0, 2).map(first).join(", ")} +${linked.length - 2}`;
      const text = circleText(pr.circle, pr.group, partner, linked.length > 1);
      return pr.ids.length === 1 ? text : `${names} · ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
    }
    // Connected through someone else: name them ("Through Sam & Daniel").
    const via = [...new Set(pr.ids.flatMap((id) => (conns.get(id) ?? []).filter((c) => !pr.ids.includes(c.person.id)).map((c) => c.person.id)))];
    if (via.length) {
      const names = via.map((v) => (v === SELF_ID ? "you" : firstName(data.people[v]!.name)));
      return `Through ${names.length <= 2 ? names.join(" & ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`}`;
    }
    return circleText(pr.circle, pr.group, partner, pr.ids.length > 1);
  }

  function bucketGroup(b: Bucket): Group {
    const top = <T,>(xs: T[]) => {
      const m = new Map<T, number>();
      for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
      return [...m.entries()].sort((a, c) => c[1] - a[1])[0]![0];
    };
    const circle = top(b.votes.map((v) => v.circle));
    const group = top(b.votes.filter((v) => v.circle === circle).map((v) => v.group));
    return {
      id: `bucket:${b.key}`,
      kind: "bucket",
      circle,
      title: b.tag ?? bucketTitle(circle, group, partner),
      subtitle: b.tag && circle !== "loose" && circle !== "connected" ? circleText(circle, group, partner, true) : "",
      memberIds: [...b.ids.sort((x, y) => data.people[x]!.name.localeCompare(data.people[y]!.name)), ...b.families.flatMap((f) => f.ids)],
      blocks: [
        ...(b.ids.length ? [{ ids: b.ids, tree: false }] : []),
        ...b.families.sort((x, y) => y.ids.length - x.ids.length).map((f) => ({ ids: f.ids, tree: true })),
      ],
      x: 0,
      y: 0,
      w: 0,
      h: 0,
    };
  }

  // 4) Lay out each group internally.
  const nodes = new Map<string, NodePos>();
  const edges: TreeEdge[] = [];
  const groupOf = new Map<string, string>();
  const local = new Map<string, Array<{ id: string; x: number; y: number; gen: number }>>();
  const ghostOf = new Map<string, string>();
  const ghostLinked = new Set<string>();
  for (const g of groups) for (const id of g.memberIds) groupOf.set(id, g.id);
  for (const g of groups) {
    // Lay out each block on its own, then shelf-pack the blocks inside the card.
    const laid = g.blocks.map((blk) => {
      if (!blk.tree || (blk.ids.length === 1 && !blk.ghosts?.length)) {
        // Couples side by side.
        const mates = rels.filter((r) => (r.type === "spouse" || r.type === "partner") && blk.ids.includes(r.a) && blk.ids.includes(r.b));
        const ordered: string[] = [];
        for (const id of blk.ids) {
          if (ordered.includes(id)) continue;
          ordered.push(id);
          const m = mates.find((r) => r.a === id || r.b === id);
          const other = m ? (m.a === id ? m.b : m.a) : undefined;
          if (other && !ordered.includes(other)) ordered.push(other);
        }
        blk.ids = ordered;
        const n = blk.ids.length;
        const colsFor = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.6))));
        for (const m of mates) {
          const i = blk.ids.indexOf(m.a);
          const j = blk.ids.indexOf(m.b);
          if (Math.abs(i - j) === 1 && Math.floor(i / colsFor) === Math.floor(j / colsFor)) edges.push({ kind: "couple", a: m.a, b: m.b, type: m.type });
        }
        const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.6))));
        return {
          w: cols * NODE_W,
          h: Math.ceil(n / cols) * ROW_H,
          order: blk.ids,
          pos: blk.ids.map((id, i) => ({ id, gen: 0, x: NODE_W * ((i % cols) + 0.5), y: PAD / 2 + ROW_H * Math.floor(i / cols) + NODE_R + 6 })),
        };
      }
      const set = new Set(blk.ids);
      const famRels = rels.filter((r) => TREE_TYPES.has(r.type) && set.has(r.a) && set.has(r.b));
      // Ghosts: you (or your partner) in your place in this family's tree.
      let treeData = data;
      const ids = [...blk.ids];
      const gidOf = new Map<string, string>();
      for (const who of blk.ghosts ?? []) {
        const gid = `~${g.id}~${who}`;
        gidOf.set(who, gid);
        ids.push(gid);
        ghostOf.set(gid, who);
        if (blk.linked?.includes(who)) ghostLinked.add(gid);
        treeData = { ...treeData, people: { ...treeData.people, [gid]: { ...data.people[who]!, id: gid } } };
      }
      if (gidOf.size)
        for (const r of rels) {
          if (!TREE_TYPES.has(r.type)) continue;
          const a = gidOf.get(r.a) ?? (set.has(r.a) ? r.a : undefined);
          const b = gidOf.get(r.b) ?? (set.has(r.b) ? r.b : undefined);
          if (a && b && (a !== r.a || b !== r.b)) famRels.push({ ...r, id: `${r.id}~g`, a, b });
        }
      const root = g.circle === "household" ? SELF_ID : ids.find((x) => ghostLinked.has(x)) ?? ids.find((x) => ghostOf.has(x));
      const t = treeLayout(ids, famRels, root, treeData);
      edges.push(...t.edges);
      return { w: t.width, h: t.rows * ROW_H, order: t.order.filter((x) => !ghostOf.has(x)), pos: t.positions.map((p) => ({ ...p, x: p.x - PAD, y: p.y - HEADER_H })) };
    });
    const maxW = Math.max(NODE_W * 4, ...laid.map((l) => l.w));
    const GAP = NODE_W * 0.35;
    let bx = 0;
    let by = 0;
    let rowH = 0;
    let width = 0;
    const out: Array<{ id: string; x: number; y: number; gen: number }> = [];
    for (const l of laid) {
      if (bx > 0 && bx + l.w > maxW) {
        bx = 0;
        by += rowH + 16;
        rowH = 0;
      }
      for (const p of l.pos) out.push({ id: p.id, gen: p.gen, x: PAD + bx + p.x, y: HEADER_H + by + p.y });
      width = Math.max(width, bx + l.w);
      rowH = Math.max(rowH, l.h);
      bx += l.w + GAP;
    }
    local.set(g.id, out);
    g.memberIds = laid.flatMap((l) => l.order);
    g.w = width + PAD * 2;
    g.h = HEADER_H + by + rowH;
  }

  // 5) Links between groups (anything not drawn inside a family tree).
  const crossLinks = rels.filter((r) => !TREE_TYPES.has(r.type) || groupOf.get(r.a) !== groupOf.get(r.b));
  const linkMap = new Map<string, GroupLink & { votes: Map<RelGroup, number> }>();
  for (const r of crossLinks) {
    const ga = groupOf.get(r.a)!;
    const gb = groupOf.get(r.b)!;
    if (ga === gb) continue;
    const [a, b] = ga < gb ? [ga, gb] : [gb, ga];
    const k = `${a}|${b}`;
    const l = linkMap.get(k) ?? { a, b, weight: 0, group: "other" as RelGroup, votes: new Map() };
    l.weight++;
    const grp = REL_DEFS[r.type].group;
    l.votes.set(grp, (l.votes.get(grp) ?? 0) + 1);
    linkMap.set(k, l);
  }
  const groupLinks: GroupLink[] = [...linkMap.values()].map(({ votes, ...l }) => ({
    ...l,
    group: [...votes.entries()].sort((x, y) => y[1] - x[1])[0]![0],
  }));

  // 6) Pack the groups around the household.
  pack(groups, groupLinks, !!partner);

  // 7) Absolute node positions + bounds.
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const g of groups) {
    for (const p of local.get(g.id)!) nodes.set(p.id, { id: p.id, x: g.x + p.x, y: g.y + p.y, groupId: g.id, gen: p.gen, ...(ghostOf.has(p.id) ? { ghostOf: ghostOf.get(p.id), ghostLinked: ghostLinked.has(p.id) } : {}) });
    bounds.minX = Math.min(bounds.minX, g.x);
    bounds.minY = Math.min(bounds.minY, g.y);
    bounds.maxX = Math.max(bounds.maxX, g.x + g.w);
    bounds.maxY = Math.max(bounds.maxY, g.y + g.h);
  }
  if (!groups.length) Object.assign(bounds, { minX: 0, minY: 0, maxX: 0, maxY: 0 });

  // Your household first, then your families (yours, then your partner's), then everyone else.
  const rank = (g: Group) => (g.circle === "household" ? 0 : g.id.includes(":side:") ? 1 + (g.id.includes(":ext:") ? 1 : 0) + (g.circle === "theirs" ? 2 : 0) : 10 + CIRCLE_ORDER.indexOf(g.circle));
  groups.sort((a, b) => rank(a) - rank(b) || b.memberIds.length - a.memberIds.length || a.title.localeCompare(b.title));
  const homeUnit = hasSelf ? [SELF_ID, ...(partner ? [partner.id] : [])] : [];
  for (const r of rels) if (r.type === "parent" && homeUnit.includes(r.a) && !homeUnit.includes(r.b) && groupOf.get(r.b) === groupOf.get(SELF_ID)) homeUnit.push(r.b);
  return { groups, groupOf, nodes, edges, crossLinks, groupLinks, bounds, partnerId: partner?.id, homeUnit };
}

// ---------------------------------------------------------------------------
// Titles

function surname(p: Person): string | undefined {
  const parts = p.name.trim().split(/\s+/);
  return parts.length >= 2 ? parts[parts.length - 1] : undefined;
}

function pluralSurname(s: string) {
  // "The Bowers", "The Joneses" reads oddly to most people; "The Walshes" doesn't.
  if (/(s|x|z)$/i.test(s)) return s;
  return /(ch|sh)$/i.test(s) ? `${s}es` : `${s}s`;
}

function familyTitle(ids: string[], data: Dataset, partner: Person | undefined, household: boolean): string {
  if (household) return partner ? `You & ${firstName(partner.name)}` : "You";
  if (ids.length === 1) return data.people[ids[0]!]!.name;
  const counts = new Map<string, number>();
  for (const id of ids) {
    const s = surname(data.people[id]!);
    if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2) return `The ${pluralSurname(top[0])}`;
  const names = ids.map((id) => firstName(data.people[id]!.name));
  return names.length === 2 ? `${names[0]} & ${names[1]}` : `${names[0]}'s family`;
}

const GROUP_NOUN: Record<RelGroup, string> = { family: "relatives", friends: "friends", work: "coworkers", other: "people" };

function circleText(circle: Circle, group: RelGroup, partner: Person | undefined, plural: boolean): string {
  const noun = plural ? GROUP_NOUN[group] : GROUP_NOUN[group].replace(/s$/, "").replace(/^people$/, "person").replace(/^relative$/, "relative");
  const p = partner ? firstName(partner.name) : "";
  switch (circle) {
    case "household":
      return "";
    case "shared":
      return `${cap(noun)} of you & ${p}`;
    case "mine":
      return `Your ${noun}`;
    case "theirs":
      return `${p}'s ${noun}`;
    case "connected":
      return "Through other people";
    case "loose":
      return "Not connected yet";
  }
}

function bucketTitle(circle: Circle, group: RelGroup, partner: Person | undefined): string {
  const p = partner ? firstName(partner.name) : "";
  const noun = GROUP_NOUN[group];
  if (circle === "shared") return `${cap(noun)} of you & ${p}`;
  if (circle === "mine") return `Your ${noun}`;
  if (circle === "theirs") return `${p}'s ${noun}`;
  if (circle === "connected") return "Other people";
  return "Not connected yet";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Family tree layout

interface Unit {
  members: string[];
}

export function treeLayout(ids: string[], rels: Relationship[], rootHint: string | undefined, data: Dataset) {
  const idSet = new Set(ids);
  const parentsOf = new Map<string, string[]>();
  const childrenOf = new Map<string, string[]>();
  const sameGen = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
  for (const r of rels) {
    if (!idSet.has(r.a) || !idSet.has(r.b)) continue;
    if (r.type === "parent") {
      add(parentsOf, r.b, r.a);
      add(childrenOf, r.a, r.b);
    } else {
      add(sameGen, r.a, r.b);
      add(sameGen, r.b, r.a);
    }
  }

  // Generations via BFS (parent = gen - 1).
  const degree = (id: string) => (parentsOf.get(id)?.length ?? 0) + (childrenOf.get(id)?.length ?? 0) + (sameGen.get(id)?.length ?? 0);
  const root = rootHint && idSet.has(rootHint) ? rootHint : [...ids].sort((a, b) => degree(b) - degree(a) || a.localeCompare(b))[0]!;
  const gen = new Map<string, number>([[root, 0]]);
  const order: string[] = [root];
  for (let i = 0; i < order.length; i++) {
    const id = order[i]!;
    const g = gen.get(id)!;
    const visit = (n: string, ng: number) => {
      if (gen.has(n)) return;
      gen.set(n, ng);
      order.push(n);
    };
    for (const n of sameGen.get(id) ?? []) visit(n, g);
    for (const n of parentsOf.get(id) ?? []) visit(n, g - 1);
    for (const n of childrenOf.get(id) ?? []) visit(n, g + 1);
  }
  for (const id of ids) if (!gen.has(id)) {
    gen.set(id, 0);
    order.push(id);
  }
  const minGen = Math.min(...gen.values());
  for (const [k, v] of gen) gen.set(k, v - minGen);
  const rows = Math.max(...gen.values()) + 1;

  // Couples (spouse first, then partner), same generation only.
  const coupled = new Map<string, string>();
  const couples: Array<[string, string, RelType]> = [];
  for (const t of ["spouse", "partner"] as const) {
    for (const r of rels) {
      if (r.type !== t || coupled.has(r.a) || coupled.has(r.b) || gen.get(r.a) !== gen.get(r.b)) continue;
      coupled.set(r.a, r.b);
      coupled.set(r.b, r.a);
      couples.push([r.a, r.b, t]);
    }
  }

  // Co-parents: two people with a child together who aren't a couple (exes).
  const coParentPairs: Array<[string, string]> = [];
  for (const id of ids) {
    const ps = parentsOf.get(id) ?? [];
    if (ps.length !== 2) continue;
    const [p1, p2] = ps as [string, string];
    if (coupled.get(p1) === p2) continue;
    if (!coParentPairs.some(([a, b]) => (a === p1 && b === p2) || (a === p2 && b === p1))) coParentPairs.push([p1, p2]);
  }
  const coParentOf = (id: string) => coParentPairs.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));

  // Units per row, in BFS order. A single ex sits right beside the person they had a kid with.
  const rowUnits: Unit[][] = Array.from({ length: rows }, () => []);
  const seen = new Set<string>();
  const floating = new Set(ids.filter((id) => !coupled.has(id) && coParentOf(id).some((o) => gen.get(o) === gen.get(id))));
  for (const pass of [0, 1]) {
    for (const id of order) {
      if (seen.has(id) || (pass === 0 && floating.has(id))) continue;
      const mate = coupled.get(id);
      const members = mate ? [id, mate] : [id];
      for (const m of [...members]) {
        for (const ex of coParentOf(m)) {
          if (seen.has(ex) || members.includes(ex) || !floating.has(ex) || gen.get(ex) !== gen.get(m)) continue;
          if (members.length > 1 && members[members.length - 1] === m) members.push(ex);
          else members.unshift(ex);
        }
      }
      members.forEach((m) => seen.add(m));
      rowUnits[gen.get(id)!]!.push({ members });
    }
  }

  const x = new Map<string, number>();
  const GAP = NODE_W * 0.25;
  const birthKey = (u: Unit) => {
    const blood = u.members.find((m) => parentsOf.get(m)?.length) ?? u.members[0]!;
    const b = data.people[blood]?.birthday;
    return b && /^\d{4}/.test(b) ? b : "9999";
  };
  const avg = (vals: number[]) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : undefined);
  const center = (u: Unit) => avg(u.members.map((m) => x.get(m)!).filter((v) => v !== undefined))!;

  const placeRow = (units: Unit[], desired: (u: Unit) => number | undefined) => {
    const keyed = units.map((u, i) => ({ u, d: desired(u), i }));
    // Units without a target keep their current position, or pack side by side in BFS order.
    let run = 0;
    for (const k of keyed) {
      const width = k.u.members.length * NODE_W;
      if (k.d === undefined) k.d = x.has(k.u.members[0]!) ? center(k.u) : run + width / 2;
      run += width + GAP;
    }
    // Siblings share a target; put them in birth order (oldest left).
    keyed.sort((a, b) => a.d! - b.d! || birthKey(a.u).localeCompare(birthKey(b.u)) || a.i - b.i);
    let cursor = -Infinity;
    const placed: Array<{ u: Unit; left: number; d: number }> = [];
    for (const k of keyed) {
      // Order a couple so each partner sits on their own family's side.
      if (k.u.members.length === 2 && coupled.get(k.u.members[0]!) === k.u.members[1]) {
        const side = (m: string) => avg((parentsOf.get(m) ?? []).map((p) => x.get(p)).filter((v): v is number => v !== undefined));
        const [m0, m1] = k.u.members as [string, string];
        const s0 = side(m0);
        const s1 = side(m1);
        if (s0 !== undefined && s1 !== undefined ? s0 > s1 : s1 !== undefined ? s1 < k.d! : s0 !== undefined && s0 > k.d!) k.u.members = [m1, m0];
      }
      const width = k.u.members.length * NODE_W;
      const left = Math.max(k.d! - width / 2, cursor);
      placed.push({ u: k.u, left, d: k.d! });
      cursor = left + width + GAP;
    }
    // Pushing right drifts the row; shift it back so it's centered on its targets.
    const shift = avg(placed.map((p) => p.d - (p.left + (p.u.members.length * NODE_W) / 2))) ?? 0;
    for (const p of placed) p.u.members.forEach((m, i) => x.set(m, p.left + shift + NODE_W * (i + 0.5)));
    units.splice(0, units.length, ...placed.map((p) => p.u));
  };

  const parentTarget = (u: Unit) => {
    const ps = u.members.flatMap((m) => parentsOf.get(m) ?? []).map((p) => x.get(p)).filter((v): v is number => v !== undefined);
    if (ps.length) return avg(ps);
    const sibs = u.members.flatMap((m) => sameGen.get(m) ?? []).filter((s) => !u.members.includes(s)).map((s) => x.get(s)).filter((v): v is number => v !== undefined);
    return avg(sibs);
  };
  const childTarget = (u: Unit) => avg(u.members.flatMap((m) => childrenOf.get(m) ?? []).map((c) => x.get(c)).filter((v): v is number => v !== undefined));

  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < rows; r++) placeRow(rowUnits[r]!, r === 0 && pass === 0 ? () => undefined : parentTarget);
    for (let r = rows - 2; r >= 0; r--) placeRow(rowUnits[r]!, (u) => childTarget(u) ?? (x.has(u.members[0]!) ? center(u) : undefined));
  }

  const minX = Math.min(...x.values()) - NODE_W / 2;
  const maxX = Math.max(...x.values()) + NODE_W / 2;
  const positions = ids.map((id) => ({
    id,
    gen: gen.get(id)!,
    x: PAD + x.get(id)! - minX,
    y: HEADER_H + PAD / 2 + gen.get(id)! * ROW_H + NODE_R + 6,
  }));

  // Edges
  const edges: TreeEdge[] = couples.map(([a, b, type]) => ({ kind: "couple" as const, a, b, type }));
  for (const [a, b] of coParentPairs) if (gen.get(a) === gen.get(b)) edges.push({ kind: "coparent", a, b });
  const byParents = new Map<string, { parents: string[]; children: string[] }>();
  for (const id of ids) {
    const ps = (parentsOf.get(id) ?? []).slice().sort();
    if (!ps.length) continue;
    const k = ps.join("|");
    const e = byParents.get(k) ?? { parents: ps, children: [] };
    e.children.push(id);
    byParents.set(k, e);
  }
  for (const e of byParents.values()) {
    const apart = e.parents.length === 2 && coupled.get(e.parents[0]!) !== e.parents[1];
    edges.push({ kind: "children", ...e, ...(apart ? { apart } : {}) });
  }
  // Siblings with no parents in the map: bracket them together.
  const sibDone = new Set<string>();
  for (const r of rels) {
    if (r.type !== "sibling" || parentsOf.get(r.a)?.length || parentsOf.get(r.b)?.length) continue;
    if (sibDone.has(r.a) && sibDone.has(r.b)) continue;
    const group = new Set([r.a, r.b]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of rels) {
        if (s.type !== "sibling") continue;
        if (group.has(s.a) !== group.has(s.b)) {
          group.add(s.a);
          group.add(s.b);
          grew = true;
        }
      }
    }
    group.forEach((g) => sibDone.add(g));
    edges.push({ kind: "siblings", ids: [...group] });
  }

  const displayOrder = [...ids].sort((a, b) => gen.get(a)! - gen.get(b)! || x.get(a)! - x.get(b)!);
  return { positions, edges, width: maxX - minX, rows, order: displayOrder };
}

// ---------------------------------------------------------------------------
// Packing groups around the household

function pack(groups: Group[], links: GroupLink[], hasPartner: boolean) {
  const M = 44; // gap between cards
  const placed: Group[] = [];
  const overlaps = (x: number, y: number, w: number, h: number) =>
    placed.some((p) => x < p.x + p.w + M && x + w + M > p.x && y < p.y + p.h + M && y + h + M > p.y);
  const centerOf = (g: Group) => ({ x: g.x + g.w / 2, y: g.y + g.h / 2 });

  const household = groups.find((g) => g.circle === "household");
  const isExt = (g: Group) => (g.id.includes(":ext:") ? 1 : 0);
  const ordered = [...groups].sort(
    (a, b) =>
      CIRCLE_ORDER.indexOf(a.circle) - CIRCLE_ORDER.indexOf(b.circle) || isExt(a) - isExt(b) || b.memberIds.length - a.memberIds.length || a.id.localeCompare(b.id),
  );
  const strength = (a: string, b: string) => links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))?.weight ?? 0;

  for (const g of ordered) {
    if (!placed.length) {
      g.x = -g.w / 2;
      g.y = -g.h / 2;
      placed.push(g);
      continue;
    }
    // Where should it go? Next to whatever it's most connected to.
    let anchor = household ?? placed[0]!;
    let pref: number | undefined;
    const ext = g.id.includes(":ext:");
    if (!ext && g.circle === "shared") pref = Math.PI / 2;
    else if (!ext && g.circle === "mine") pref = hasPartner ? Math.PI : undefined;
    else if (!ext && g.circle === "theirs") pref = 0;
    else {
      let best = 0;
      for (const p of placed) {
        const s = strength(g.id, p.id);
        if (s > best) {
          best = s;
          anchor = p;
        }
      }
      if (best > 0 && anchor !== household) {
        const c = centerOf(anchor);
        pref = Math.atan2(c.y, c.x);
        g.anchorId = anchor.id;
      } else if (g.circle === "loose") pref = Math.PI / 2;
    }
    const a = centerOf(anchor);
    let bestCost = Infinity;
    let bestPos = { x: 0, y: 0 };
    for (let r = 0; r < 40000 && r < bestCost; r += 28) {
      const steps = r === 0 ? 1 : Math.max(12, Math.min(72, Math.round((2 * Math.PI * r) / 60)));
      for (let i = 0; i < steps; i++) {
        const ang = ((pref ?? Math.PI / 2) + (i * 2 * Math.PI) / steps) % (2 * Math.PI);
        let delta = Math.abs(ang - (pref ?? ang));
        if (delta > Math.PI) delta = 2 * Math.PI - delta;
        // Your family and your partner's family really want to sit beside you.
        const cost = r + (pref === undefined ? 0 : delta * (g.id.includes(":side:") ? 420 : 160));
        if (cost >= bestCost) continue;
        const x = a.x + r * Math.cos(ang) - g.w / 2;
        const y = a.y + r * Math.sin(ang) - g.h / 2;
        if (!overlaps(x, y, g.w, g.h)) {
          bestCost = cost;
          bestPos = { x, y };
        }
      }
    }
    g.x = Math.round(bestPos.x);
    g.y = Math.round(bestPos.y);
    placed.push(g);
  }
}

// ---------------------------------------------------------------------------

/**
 * Split a family into households: each couple with their kids, single parents
 * with theirs, and anyone left on their own. Used to break up big family cards.
 */
export function splitHouseholds(memberIds: string[], data: Dataset): string[][] {
  const set = new Set(memberIds);
  const rels = Object.values(data.relationships).filter((r) => set.has(r.a) && set.has(r.b));
  const mate = new Map<string, string>();
  for (const t of ["spouse", "partner"] as const)
    for (const r of rels)
      if (r.type === t && !mate.has(r.a) && !mate.has(r.b)) {
        mate.set(r.a, r.b);
        mate.set(r.b, r.a);
      }
  const kidsOf = new Map<string, string[]>();
  for (const r of rels) if (r.type === "parent") kidsOf.set(r.a, [...(kidsOf.get(r.a) ?? []), r.b]);
  const used = new Set<string>();
  const out: string[][] = [];
  for (const id of memberIds) {
    if (used.has(id)) continue;
    const adults = mate.has(id) ? [id, mate.get(id)!] : [id];
    // Kids belong with their parents unless they have a spouse/partner of their own.
    const kids = [...new Set(adults.flatMap((a) => kidsOf.get(a) ?? []))].filter((k) => !mate.has(k) && !used.has(k) && !adults.includes(k));
    const isKidElsewhere = !mate.has(id) && rels.some((r) => r.type === "parent" && r.b === id);
    if (isKidElsewhere && !kids.length) continue; // listed with their parents
    const h = [...adults, ...kids.sort((a, b) => memberIds.indexOf(a) - memberIds.indexOf(b))];
    h.forEach((m) => used.add(m));
    out.push(h);
  }
  for (const id of memberIds) if (!used.has(id)) out.push([id]);
  return out;
}

// ---------------------------------------------------------------------------

/**
 * Split one side's family into the immediate family (your parents, siblings and their
 * households) and the extended branches hanging off it (each parent's parents,
 * siblings and cousins), so a big family doesn't become one enormous card.
 */
export function splitExtended(piece: string[], anchors: string[], treeRels: Relationship[]): { core: string[]; extended: Array<{ ids: string[]; touches: string[] }> } {
  const inPiece = new Set(piece);
  const parents = treeRels.filter((r) => r.type === "parent" && anchors.includes(r.b) && inPiece.has(r.a)).map((r) => r.a);
  if (!parents.length) return { core: piece, extended: [] };
  const core = new Set(parents);
  /** Related by blood to you (or a step-kid in a sibling's home); exes are kept, but not their other kids. */
  const blood = new Set<string>();
  const coParents = new Set<string>();
  const isMate = (r: Relationship) => r.type === "spouse" || r.type === "partner";
  let grew = true;
  while (grew) {
    grew = false;
    const add = (id: string, kind?: "blood" | "coparent") => {
      if (!inPiece.has(id) || core.has(id)) return;
      core.add(id);
      if (kind === "blood") blood.add(id);
      if (kind === "coparent") coParents.add(id);
      grew = true;
    };
    for (const r of treeRels) {
      // descendants (not the other kids of an ex)
      if (r.type === "parent" && core.has(r.a) && !coParents.has(r.a)) add(r.b, "blood");
      // the other parent of a child in the family: your brother's ex, your dad's ex
      if (r.type === "parent" && blood.has(r.b) && !parents.includes(r.b)) add(r.a, "coparent");
      // spouses: the other parent, siblings' husbands and wives, and so on
      if (isMate(r)) {
        if (core.has(r.a) && !coParents.has(r.a)) add(r.b);
        if (core.has(r.b) && !coParents.has(r.b)) add(r.a);
      }
      // your siblings (and theirs), even without parents recorded
      if (r.type === "sibling") {
        const sibOfCore = (x: string) => anchors.includes(x) || (core.has(x) && !parents.includes(x) && !coParents.has(x));
        if (sibOfCore(r.a)) add(r.b, "blood");
        if (sibOfCore(r.b)) add(r.a, "blood");
      }
    }
  }
  const rest = piece.filter((id) => !core.has(id));
  if (!rest.length) return { core: piece, extended: [] };
  const up = new Map<string, string>(rest.map((id) => [id, id]));
  const f = (x: string): string => (up.get(x) === x ? x : f(up.get(x)!));
  for (const r of treeRels) if (up.has(r.a) && up.has(r.b)) up.set(f(r.a), f(r.b));
  const groups = new Map<string, string[]>();
  for (const id of rest) groups.set(f(id), [...(groups.get(f(id)) ?? []), id]);
  const extended = [...groups.values()].map((ids) => ({
    ids,
    touches: [...core].filter((c) => treeRels.some((r) => (r.a === c && ids.includes(r.b)) || (r.b === c && ids.includes(r.a)))),
  }));
  return { core: piece.filter((id) => core.has(id)), extended };
}
