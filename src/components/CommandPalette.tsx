import { Plus, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { useChat } from "../ai/chat";
import { useConnectionIndex, useData, useSearchIndex } from "../data/store";
import { describeConnections } from "../lib/relationships";
import { householdRelation } from "../lib/self";
import { search } from "../lib/search";
import type { Person } from "../lib/types";
import { cx } from "../lib/util";
import { Avatar } from "./Avatar";
import { useUI } from "./uiStore";

type Item =
  | { kind: "person"; person: Person; reason?: string }
  | { kind: "ask"; text: string }
  | { kind: "add"; name: string };

/** ⌘K: jump to anyone in a keystroke, add people, or ask the assistant. */
export function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPalette);
  const openPersonForm = useUI((s) => s.openPersonForm);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const index = useSearchIndex();
  const conns = useConnectionIndex();
  const people = useData((s) => s.people);
  const navigate = useNavigate();
  const send = useChat((s) => s.send);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(!useUI.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const t = q.trim();
    if (!t) {
      return Object.values(people)
        .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.updatedAt - a.updatedAt)
        .slice(0, 8)
        .map((person) => ({ kind: "person", person }));
    }
    const res: Item[] = search(index, t, 8).map((r) => ({ kind: "person", person: r.person, reason: r.reason }));
    const looksLikeQuestion = /\?$|^(who|what|when|where|how|which|does|is|do)\b/i.test(t) || t.split(/\s+/).length > 3;
    const ask: Item = { kind: "ask", text: t };
    if (looksLikeQuestion) res.unshift(ask);
    else res.push(ask);
    if (t.split(/\s+/).length <= 4 && !res.some((r) => r.kind === "person" && r.person.name.toLowerCase() === t.toLowerCase())) {
      res.push({ kind: "add", name: t });
    }
    return res;
  }, [q, index, people]);

  if (!open) return null;

  const run = (it: Item) => {
    setOpen(false);
    if (it.kind === "person") navigate(`/people/${it.person.id}`);
    else if (it.kind === "ask") void send(it.text);
    else openPersonForm({ initialName: it.name });
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[10vh]">
      <div className="animate-fade-in absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div className="animate-slide-up relative w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
        <div className="flex items-center gap-3 border-b border-zinc-100 px-4 dark:border-zinc-800">
          <Search className="size-5 text-zinc-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(items.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter" && items[active]) {
                e.preventDefault();
                run(items[active]!);
              }
            }}
            placeholder="Search people, or ask a question…"
            className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-400"
          />
          <kbd className="hidden rounded-md border border-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-400 sm:block dark:border-zinc-700">ESC</kbd>
        </div>
        <ul className="scrollbar-thin max-h-[60vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-zinc-500">No people yet. Type a name to add someone.</li>}
          {items.map((it, i) => (
            <li key={it.kind === "person" ? it.person.id : it.kind}>
              <button
                onMouseMove={() => setActive(i)}
                onClick={() => run(it)}
                className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === active && "bg-zinc-100 dark:bg-zinc-800")}
              >
                {it.kind === "person" ? (
                  <>
                    <Avatar person={it.person} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.person.name}</span>
                      <span className="block truncate text-xs text-zinc-500">
                        {it.reason ?? ([householdRelation(it.person.id, useData.getState(), conns).text, it.person.occupation].filter(Boolean).join(" · ") || describeConnections(conns.get(it.person.id)))}
                      </span>
                    </span>
                  </>
                ) : it.kind === "ask" ? (
                  <>
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-brand-100 text-brand-600 dark:bg-brand-500/20 dark:text-brand-300">
                      <Sparkles className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      Ask assistant: <span className="text-zinc-500">“{it.text}”</span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      <Plus className="size-4" />
                    </span>
                    <span className="text-sm">
                      Add <strong>{it.name}</strong>
                    </span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
