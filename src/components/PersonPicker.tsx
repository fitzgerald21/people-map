import { UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { useData, useSearchIndex } from "../data/store";
import { search } from "../lib/search";
import type { Person } from "../lib/types";
import { cx } from "../lib/util";
import { Avatar } from "./Avatar";

/** Search existing people, or create a new one by name. */
export function PersonPicker({
  onPick,
  exclude = [],
  autoFocus,
  placeholder = "Search or type a new name…",
}: {
  onPick: (pick: { person: Person } | { newName: string }) => void;
  exclude?: string[];
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<number | null>(null);
  const index = useSearchIndex();
  const people = useData((s) => s.people);
  const results = useMemo(() => {
    const list = q.trim()
      ? search(index, q, 8).map((r) => r.person)
      : Object.values(people)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 8);
    return list.filter((p) => !exclude.includes(p.id));
  }, [q, index, people, exclude]);
  const exact = results.some((p) => p.name.toLowerCase() === q.trim().toLowerCase());
  const options: Array<{ person: Person } | { newName: string }> = [
    ...results.map((person) => ({ person })),
    ...(q.trim() && !exact ? [{ newName: q.trim() }] : []),
  ];
  // Enter picks a search result only when its name starts with what you typed;
  // a loose match ("Sam Baker" for "Sam Carter") would otherwise swallow a new name.
  const typed = q.trim().toLowerCase();
  const firstFits = results[0] && (!typed || results[0].name.toLowerCase().startsWith(typed) || results[0].nickname?.toLowerCase().startsWith(typed));
  const active = chosen ?? (firstFits ? 0 : options.length - 1);
  const setActive = (f: (a: number) => number) => setChosen(f(active));

  return (
    <div>
      <input
        className="input"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setChosen(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(options.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && options[active]) {
            e.preventDefault();
            onPick(options[active]!);
          }
        }}
      />
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {options.map((o, i) => (
          <li key={"person" in o ? o.person.id : "new"}>
            <button
              type="button"
              onMouseEnter={() => setChosen(i)}
              onClick={() => onPick(o)}
              className={cx(
                "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm",
                i === active && "bg-zinc-100 dark:bg-zinc-800",
              )}
            >
              {"person" in o ? (
                <>
                  <Avatar person={o.person} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{o.person.name}</span>
                </>
              ) : (
                <>
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">
                    <UserPlus className="size-4" />
                  </span>
                  <span>
                    Add <strong>{o.newName}</strong> as a new person
                  </span>
                </>
              )}
            </button>
          </li>
        ))}
        {options.length === 0 && <li className="px-2 py-3 text-sm text-zinc-500">Type a name to search.</li>}
      </ul>
    </div>
  );
}
