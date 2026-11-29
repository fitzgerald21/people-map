import { CalendarDays, GitMerge, Link2, Pencil, StickyNote, Trash2, Unlink, UserPen, UserPlus } from "lucide-react";
import { Link } from "react-router";
import { describeChange, type Change } from "../ai/tools";
import { useData } from "../data/store";

const ICONS = {
  created: UserPlus,
  updated: UserPen,
  connected: Link2,
  disconnected: Unlink,
  noted: StickyNote,
  noteUpdated: Pencil,
  noteDeleted: Trash2,
  merged: GitMerge,
  deleted: Trash2,
};

export function ChangeList({ changes, dimmed }: { changes: Change[]; dimmed?: boolean }) {
  const people = useData((s) => s.people);
  return (
    <ul className={dimmed ? "space-y-1 opacity-50 line-through" : "space-y-1"}>
      {changes.map((c, i) => {
        const Icon = c.kind === "noted" && c.noteKind === "event" ? CalendarDays : ICONS[c.kind];
        const linkId = c.kind === "created" || c.kind === "updated" || c.kind === "merged" ? c.personId : c.kind === "noted" ? c.personIds[0] : c.kind === "connected" ? c.aId : undefined;
        const text = describeChange(c);
        return (
          <li key={i} className="flex items-start gap-2 text-[13px] leading-snug">
            <Icon className="mt-0.5 size-3.5 shrink-0 text-brand-500" />
            {linkId && people[linkId] && !dimmed ? (
              <Link to={`/people/${linkId}`} className="hover:underline">
                {text}
              </Link>
            ) : (
              <span>{text}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
