import type { Person } from "../lib/types";
import { colorFor, cx, initials } from "../lib/util";

const SIZES = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
  xl: "size-20 text-2xl",
};

export function Avatar({ person, size = "md", className }: { person: Pick<Person, "id" | "name"> & { deceased?: boolean }; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none",
        SIZES[size],
        person.deceased && "opacity-60 grayscale",
        className,
      )}
      style={{ backgroundColor: person.id === "me" ? "#4f46e5" : colorFor(person.id) }}
    >
      {person.id === "me" ? <span className="text-[0.8em]">You</span> : initials(person.name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4 }: { people: Array<Pick<Person, "id" | "name">>; max?: number }) {
  return (
    <span className="flex -space-x-2">
      {people.slice(0, max).map((p) => (
        <Avatar key={p.id} person={p} size="xs" className="ring-2 ring-white dark:ring-zinc-900" />
      ))}
      {people.length > max && (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-zinc-200 text-[10px] font-semibold text-zinc-600 ring-2 ring-white dark:bg-zinc-700 dark:text-zinc-200 dark:ring-zinc-900">
          +{people.length - max}
        </span>
      )}
    </span>
  );
}
