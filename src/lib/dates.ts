const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

const PARTIAL = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const BDAY = /^(\d{4}|-)-(\d{2})-(\d{2})$/;

export function isPartialDate(s: string) {
  const m = PARTIAL.exec(s);
  if (!m) return false;
  if (m[2] && (+m[2] < 1 || +m[2] > 12)) return false;
  if (m[3] && (+m[3] < 1 || +m[3] > 31)) return false;
  return true;
}

export function isBirthday(s: string) {
  const m = BDAY.exec(s);
  return !!m && +m[2]! >= 1 && +m[2]! <= 12 && +m[3]! >= 1 && +m[3]! <= 31;
}

/** "2027-03" -> "March 2027", "2027-03-14" -> "Mar 14, 2027" */
export function formatPartialDate(s: string | undefined): string {
  if (!s) return "";
  const m = PARTIAL.exec(s);
  if (!m) return s;
  const [, y, mo, d] = m;
  if (!mo) return y!;
  if (!d) return `${MONTHS_LONG[+mo - 1]} ${y}`;
  return `${MONTHS[+mo - 1]} ${+d}, ${y}`;
}

/** Comparable key: a month-precision date sorts at the start of that month. */
export function partialDateKey(s: string | undefined): string {
  if (!s) return "";
  const m = PARTIAL.exec(s);
  if (!m) return "";
  return `${m[1]}-${m[2] ?? "01"}-${m[3] ?? "01"}`;
}

/** Is the (possibly partial) date today or later? Month precision counts the whole month. */
export function isUpcoming(s: string | undefined, now = new Date()): boolean {
  if (!s) return false;
  const m = PARTIAL.exec(s);
  if (!m) return false;
  const today = todayISO(now);
  if (!m[2]) return m[1]! >= today.slice(0, 4);
  if (!m[3]) return `${m[1]}-${m[2]}` >= today.slice(0, 7);
  return s >= today;
}

export function formatBirthday(s: string | undefined): string {
  if (!s) return "";
  const m = BDAY.exec(s);
  if (!m) return s;
  const label = `${MONTHS_LONG[+m[2]! - 1]} ${+m[3]!}`;
  return m[1] === "-" ? label : `${label}, ${m[1]}`;
}

export function ageFromBirthday(s: string | undefined, now = new Date()): number | undefined {
  if (!s) return undefined;
  const m = BDAY.exec(s);
  if (!m || m[1] === "-") return undefined;
  let age = now.getFullYear() - +m[1]!;
  const beforeBirthday = now.getMonth() + 1 < +m[2]! || (now.getMonth() + 1 === +m[2]! && now.getDate() < +m[3]!);
  if (beforeBirthday) age--;
  return age >= 0 && age < 130 ? age : undefined;
}

/** Days until the next occurrence of a birthday (0 = today). */
export function daysUntilBirthday(s: string | undefined, now = new Date()): number | undefined {
  if (!s) return undefined;
  const m = BDAY.exec(s);
  if (!m) return undefined;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), +m[2]! - 1, +m[3]!);
  if (next < today) next = new Date(now.getFullYear() + 1, +m[2]! - 1, +m[3]!);
  return Math.round((next.getTime() - today.getTime()) / 86_400_000);
}

export function relativeTime(ts: number, now = Date.now()): string {
  const diff = now - ts;
  const min = 60_000;
  const hr = 60 * min;
  const day = 24 * hr;
  if (diff < min) return "just now";
  if (diff < hr) return `${Math.floor(diff / min)}m ago`;
  if (diff < day) return `${Math.floor(diff / hr)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${sameYear ? "" : `, ${d.getFullYear()}`}`;
}

/** Normalize user-entered birthday text from a date input or "--MM-DD". */
export function normalizeBirthday(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const t = s.trim();
  if (isBirthday(t)) return t;
  const md = /^(\d{1,2})[/-](\d{1,2})$/.exec(t);
  if (md) {
    const v = `--${pad(+md[1]!)}-${pad(+md[2]!)}`;
    return isBirthday(v) ? v : undefined;
  }
  return undefined;
}
