import { useState } from "react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number | string) => String(n).padStart(2, "0");

/**
 * Month / Day / Year pickers: no typing dashes. Month and day are dropdowns; the year is optional.
 * Parses and produces "YYYY-MM-DD", "YYYY-MM", "YYYY", "--MM-DD" or "".
 */
export function DateParts({
  value,
  onChange,
  kind = "birthday",
  yearPlaceholder = "Year",
}: {
  value: string;
  onChange: (v: string) => void;
  /** "birthday": month and day, year optional. "date": a year, optionally month and day (e.g. when someone passed away). */
  kind?: "birthday" | "date";
  yearPlaceholder?: string;
}) {
  const [parts, setParts] = useState(() => parse(value));
  const update = (p: Partial<typeof parts>) => {
    const next = { ...parts, ...p };
    // Keep the day valid for the month.
    if (next.m && next.d && +next.d > DAYS_IN[+next.m - 1]!) next.d = String(DAYS_IN[+next.m - 1]);
    setParts(next);
    onChange(compose(next, kind));
  };
  const days = parts.m ? DAYS_IN[+parts.m - 1]! : 31;

  return (
    <div className="flex gap-2">
      <select className="input min-w-0 flex-[3] pr-1" value={parts.m} onChange={(e) => update({ m: e.target.value })} aria-label="Month">
        <option value="">Month</option>
        {MONTHS.map((name, i) => (
          <option key={name} value={pad(i + 1)}>
            {name}
          </option>
        ))}
      </select>
      <select className="input min-w-0 flex-[2] pr-1" value={parts.d} onChange={(e) => update({ d: e.target.value })} aria-label="Day">
        <option value="">Day</option>
        {Array.from({ length: days }, (_, i) => (
          <option key={i} value={pad(i + 1)}>
            {i + 1}
          </option>
        ))}
      </select>
      <input
        className="input min-w-0 flex-[2]"
        value={parts.y}
        onChange={(e) => update({ y: e.target.value.replace(/\D/g, "").slice(0, 4) })}
        placeholder={yearPlaceholder}
        inputMode="numeric"
        aria-label="Year"
      />
    </div>
  );
}

export function parse(v: string): { y: string; m: string; d: string } {
  const t = v.trim();
  let r: RegExpExecArray | null;
  if ((r = /^--(\d{2})-(\d{2})$/.exec(t))) return { y: "", m: r[1]!, d: r[2]! };
  if ((r = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(t))) return { y: r[1]!, m: r[2] ?? "", d: r[3] ?? "" };
  return { y: "", m: "", d: "" };
}

export function compose({ y, m, d }: { y: string; m: string; d: string }, kind: "birthday" | "date"): string {
  const year = /^\d{4}$/.test(y) ? y : "";
  if (kind === "birthday") return m && d ? (year ? `${year}-${m}-${d}` : `--${m}-${d}`) : "";
  if (!year) return "";
  return m ? (d ? `${year}-${m}-${d}` : `${year}-${m}`) : year;
}
