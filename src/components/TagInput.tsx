import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { useData } from "../data/store";
import { colorFor } from "../lib/util";

export function TagChip({ tag, onRemove, onClick }: { tag: string; onRemove?: () => void; onClick?: () => void }) {
  const c = colorFor(tag.toLowerCase());
  const Comp = onClick ? "button" : "span";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className="chip border"
      style={{ borderColor: `${c}55`, backgroundColor: `${c}18`, color: c }}
    >
      {tag}
      {onRemove && (
        <button type="button" onClick={onRemove} className="-mr-1 rounded-full p-0.5 hover:bg-black/10" aria-label={`Remove ${tag}`}>
          <X className="size-3" />
        </button>
      )}
    </Comp>
  );
}

export function useAllTags() {
  const people = useData((s) => s.people);
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of Object.values(people)) for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [people]);
}

export function TagInput({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const all = useAllTags();
  const suggestions = all.filter((t) => !value.includes(t) && t.toLowerCase().includes(text.toLowerCase())).slice(0, 6);
  const add = (t: string) => {
    const tag = t.trim();
    if (!tag || value.some((v) => v.toLowerCase() === tag.toLowerCase())) return;
    onChange([...value, tag]);
    setText("");
  };
  return (
    <div>
      <div className="input flex flex-wrap items-center gap-1.5 py-1.5">
        {value.map((t) => (
          <TagChip key={t} tag={t} onRemove={() => onChange(value.filter((v) => v !== t))} />
        ))}
        <input
          className="min-w-[8rem] flex-1 bg-transparent py-0.5 outline-none"
          placeholder={value.length ? "" : "Residency, Yoga, Work…"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => add(text)}
        />
      </div>
      {suggestions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {suggestions.map((t) => (
            <TagChip key={t} tag={`+ ${t}`} onClick={() => add(t)} />
          ))}
        </div>
      )}
    </div>
  );
}
