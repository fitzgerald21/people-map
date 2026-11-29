import type { Connection } from "./relationships";
import { REL_DEFS } from "./relationships";
import type { Dataset, Person } from "./types";

export interface SearchResult {
  person: Person;
  score: number;
  /** Why it matched, when not obvious from the name */
  reason?: string;
}

interface IndexEntry {
  person: Person;
  name: string;
  nameWords: string[];
  nickname: string;
  fields: Array<[label: string, text: string]>;
  related: Array<[label: string, text: string]>;
}

export type SearchIndex = IndexEntry[];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export function buildSearchIndex(data: Dataset, conns: Map<string, Connection[]>): SearchIndex {
  return Object.values(data.people).map((p) => {
    const fields: Array<[string, string]> = [];
    const add = (label: string, v?: string) => v && fields.push([label, norm(v)]);
    add("Your", p.relationToMe);
    add("Works at", [p.occupation, p.company].filter(Boolean).join(" "));
    add("Lives in", p.location);
    add("Met", p.howWeMet);
    for (const t of p.tags) add("Tag", t);
    for (const f of p.facts) add(f.label, `${f.label} ${f.value}`);
    add("Notes", p.about);
    add("Email", p.email);
    add("Phone", p.phone?.replace(/\D/g, ""));
    const related: Array<[string, string]> = [];
    for (const c of conns.get(p.id) ?? []) {
      if (c.person.id === "me") {
        const mine = REL_DEFS[REL_DEFS[c.role].inverse].label;
        add(`Your ${mine.toLowerCase()}`, `your ${mine} ${c.rel.label ?? ""}`);
      } else {
        related.push([`${REL_DEFS[c.role].label}: ${c.person.name}`, norm(`${c.person.name} ${c.person.nickname ?? ""} ${c.rel.label ?? ""}`)]);
      }
    }
    if (p.id === "me") add("You", "you me myself");
    const name = norm(p.name);
    return {
      person: p,
      name,
      nameWords: name.split(/\s+/),
      nickname: norm(p.nickname ?? ""),
      fields,
      related,
    };
  });
}

/** Multi-token search; every token must match somewhere. Fast enough for thousands of people. */
export function search(index: SearchIndex, query: string, limit = 50): SearchResult[] {
  const q = norm(query.trim());
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const out: SearchResult[] = [];
  for (const e of index) {
    let total = 0;
    let reason: string | undefined;
    let ok = true;
    for (const t of tokens) {
      let s = 0;
      if (e.name.startsWith(t)) s = 100;
      else if (e.nameWords.some((w) => w.startsWith(t))) s = 80;
      else if (e.nickname && e.nickname.split(/\s+/).some((w) => w.startsWith(t))) s = 70;
      else if (e.name.includes(t)) s = 50;
      else {
        const f = e.fields.find(([, text]) => text.includes(t));
        if (f) {
          s = 30;
          reason ??= f[0] === "Notes" ? "Mentioned in notes" : f[0];
        } else {
          const r = e.related.find(([, text]) => text.includes(t));
          if (r) {
            s = 15;
            reason ??= r[0];
          }
        }
      }
      if (s === 0) {
        ok = false;
        break;
      }
      total += s;
    }
    if (!ok) continue;
    if (e.person.favorite) total += 2;
    out.push({ person: e.person, score: total, reason: total >= tokens.length * 50 ? undefined : reason });
  }
  out.sort((a, b) => b.score - a.score || a.person.name.localeCompare(b.person.name));
  return out.slice(0, limit);
}
