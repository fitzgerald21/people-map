import { ArrowLeft, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { getData, useData } from "../data/store";
import { CHOICES, NEW, planRelative, relativeOps, relativeTitle, type Choice } from "../lib/addRelative";
import { isPartialDate } from "../lib/dates";
import { firstName } from "../lib/relationships";
import { SELF_ID } from "../lib/self";
import type { Person } from "../lib/types";
import { cx } from "../lib/util";
import { Modal } from "./Modal";
import { PersonPicker } from "./PersonPicker";
import { toast } from "./toastStore";

type Who = { personId: string } | { newName: string };

/**
 * Add someone to a person's family (or friends, work…) in a few taps:
 * pick "Sister", type her name, confirm the follow-ups.
 */
export function AddRelative({ subjectId, open, onClose }: { subjectId: string; open: boolean; onClose: () => void }) {
  const commit = useData((s) => s.commit);
  const subject = useData((s) => s.people[subjectId]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [since, setSince] = useState("");
  const [context, setContext] = useState("");
  const [more, setMore] = useState(false);

  const reset = () => {
    setChoice(null);
    setWho(null);
    setAnswers({});
    setSince("");
    setContext("");
  };
  const close = () => {
    reset();
    setMore(false);
    onClose();
  };

  const data = useData();
  const plan = useMemo(
    () => (choice ? planRelative(data, subjectId, choice.key, who && "personId" in who ? who.personId : NEW) : null),
    [data, subjectId, choice, who],
  );

  if (!subject) return null;
  const isMe = subjectId === SELF_ID;
  const subj = isMe ? "your" : `${firstName(subject.name)}'s`;
  const title = choice ? relativeTitle(data, subjectId, choice.key) : null;

  const save = (w: Who, ans = answers) => {
    if (!choice) return;
    const { ops, personId } = relativeOps(getData(), subjectId, choice.key, w, ans, {
      since: isPartialDate(since) ? since : undefined,
      context: context || undefined,
    });
    const inverse = commit(ops);
    const nm = "newName" in w ? w.newName : (getData().people[personId]?.name ?? "");
    toast(`Added ${firstName(nm)} as ${title}`, { tone: "success", action: { label: "Undo", run: () => useData.getState().commit(inverse) } });
    close();
  };

  const onPick = (p: { person: Person } | { newName: string }) => {
    const w: Who = "person" in p ? { personId: p.person.id } : { newName: p.newName };
    const next = planRelative(getData(), subjectId, choice!.key, "personId" in w ? w.personId : NEW);
    // Nothing to ask: save straight away.
    if (!next.questions.length && !next.since && !next.context) save(w, {});
    else setWho(w);
  };

  const step = !choice ? "choose" : !who ? "who" : "details";
  const whoName = who ? ("newName" in who ? who.newName : (data.people[who.personId]?.name ?? "")) : "";
  const pron = choice?.gender === "female" ? "Her" : choice?.gender === "male" ? "His" : "Their";

  return (
    <Modal
      open={open}
      onClose={close}
      title={
        step === "choose" ? (
          isMe ? "Add to your people" : `Add to ${firstName(subject.name)}'s people`
        ) : (
          <button className="-ml-1 inline-flex items-center gap-1.5" onClick={() => (step === "who" ? reset() : setWho(null))}>
            <ArrowLeft className="size-4 text-zinc-400" />
            <span className="first-letter:uppercase">{title}</span>
          </button>
        )
      }
      footer={
        step === "details" && (
          <>
            <button className="btn-ghost" onClick={() => setWho(null)}>
              Back
            </button>
            <button className="btn-primary" onClick={() => save(who!)}>
              Save
            </button>
          </>
        )
      }
    >
      {step === "choose" && (
        <div className="space-y-4 pb-1">
          <Grid cols="grid-cols-4" choices={CHOICES.filter((c) => c.section === "close")} onPick={setChoice} />
          <div>
            <button className="flex items-center gap-1 text-xs font-medium text-zinc-500" onClick={() => setMore((m) => !m)}>
              Half, step, grand, aunts & cousins <ChevronDown className={cx("size-3.5 transition", more && "rotate-180")} />
            </button>
            {more && (
              <div className="mt-2">
                <Grid cols="grid-cols-2 sm:grid-cols-4" choices={CHOICES.filter((c) => c.section === "more")} onPick={setChoice} />
              </div>
            )}
          </div>
          <div>
            <div className="mb-2 text-xs font-medium text-zinc-500">Not family</div>
            <Grid cols="grid-cols-3 sm:grid-cols-4" choices={CHOICES.filter((c) => c.section === "other")} onPick={setChoice} />
          </div>
        </div>
      )}

      {step === "who" && (
        <div className="pb-1">
          <PersonPicker autoFocus exclude={[subjectId]} onPick={onPick} placeholder={`${pron} name, or search…`} />
        </div>
      )}

      {step === "details" && plan && (
        <div className="space-y-4 pb-1">
          <p className="text-sm">
            <strong>{whoName}</strong> is {title}.
          </p>
          {plan.questions.map((q) =>
            q.checkbox ? (
              <label key={q.id} className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-600"
                  checked={(answers[q.id] ?? q.initial) === 0}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.checked ? 0 : 1 }))}
                />
                {q.text}
              </label>
            ) : (
              <div key={q.id}>
                <div className="label">{q.text}</div>
                <div className="flex flex-wrap gap-1.5">
                  {q.answers.map((ans, i) => (
                    <button
                      key={ans.label}
                      onClick={() => setAnswers((a) => ({ ...a, [q.id]: i }))}
                      className={cx(
                        "rounded-full border px-3 py-1 text-sm transition",
                        (answers[q.id] ?? q.initial) === i
                          ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                          : "border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300",
                      )}
                    >
                      {ans.label}
                    </button>
                  ))}
                </div>
              </div>
            ),
          )}
          {plan.hint && <p className="text-xs text-zinc-500">{plan.hint}</p>}
          {plan.since && (
            <label className="block">
              <span className="label">{plan.since === "wedding" ? "Wedding date (for anniversaries)" : "Together since"} · optional</span>
              <input type="date" className="input" value={since} onChange={(e) => setSince(e.target.value)} />
            </label>
          )}
          {plan.context && (
            <label className="block">
              <span className="label">How do they know {isMe ? "you" : firstName(subject.name)}? · optional</span>
              <input
                className="input"
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder={choice?.key === "relative" ? "cousin, godmother…" : "from yoga, college, Vopak…"}
                onKeyDown={(e) => e.key === "Enter" && save(who!)}
              />
            </label>
          )}
          <p className="text-xs text-zinc-400">You can change any of this later from {subj} profile.</p>
        </div>
      )}
    </Modal>
  );
}

function Grid({ choices, onPick, cols }: { choices: Choice[]; onPick: (c: Choice) => void; cols: string }) {
  return (
    <div className={cx("grid gap-1.5", cols)}>
      {choices.map((c) => (
        <button
          key={c.key}
          onClick={() => onPick(c)}
          className="rounded-xl border border-zinc-200 px-1 py-2.5 text-sm font-medium text-zinc-700 transition hover:border-brand-400 hover:bg-brand-50 active:scale-[0.97] dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-brand-500/10"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
