import { create } from "zustand";
import { getData, useData } from "../data/store";
import type { Op } from "../lib/types";
import { newId } from "../lib/util";
import { buildContext, SYSTEM_INSTRUCTIONS } from "./prompt";
import { AIError, createSession, sessionKey, type ProviderSession } from "./providers";
import { aiReadiness, useAISettings } from "./settings";
import { executeTool, type Change } from "./tools";

export interface Activity {
  tool: string;
  label: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: "streaming" | "done" | "error";
  via?: "voice" | "text";
  activity: Activity[];
  changes: Change[];
  undo: Op[];
  undone?: boolean;
  error?: string;
  errorHint?: "settings" | "retry";
}

interface ChatState {
  messages: ChatMessage[];
  busy: boolean;
  /** Drawer visibility for the quick-capture flow */
  open: boolean;
  setOpen(open: boolean): void;
  send(text: string, via?: "voice" | "text"): Promise<void>;
  stop(): void;
  reset(): void;
  undo(messageId: string): void;
}

const MAX_STEPS = 24;
let session: ProviderSession | undefined;
let controller: AbortController | undefined;
/** Context for the model about things that happened outside the chat (e.g. undo). */
let pendingNote = "";

const TOOL_LABELS: Record<string, string> = {
  save_changes: "Saving to your map",
  search_people: "Searching people",
  get_person: "Looking up details",
};

export const useChat = create<ChatState>((set, get) => {
  const patch = (id: string, fn: (m: ChatMessage) => Partial<ChatMessage>) =>
    set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...fn(m) } : m)) }));

  return {
    messages: [],
    busy: false,
    open: false,
    setOpen: (open) => set({ open }),

    async send(raw, via = "text") {
      const text = raw.trim();
      if (!text || get().busy) return;
      const settings = useAISettings.getState();
      const userMsg: ChatMessage = {
        id: newId("m_"),
        role: "user",
        text,
        status: "done",
        via,
        activity: [],
        changes: [],
        undo: [],
      };
      const reply: ChatMessage = {
        id: newId("m_"),
        role: "assistant",
        text: "",
        status: "streaming",
        activity: [],
        changes: [],
        undo: [],
      };
      set((s) => ({ messages: [...s.messages, userMsg, reply], busy: true, open: true }));

      const notReady = aiReadiness(settings);
      if (notReady) {
        patch(reply.id, () => ({ status: "error", error: notReady, errorHint: "settings" }));
        set({ busy: false });
        return;
      }

      if (!session || session.key !== sessionKey(settings)) session = createSession(settings);
      const s = session;
      const checkpoint = s.checkpoint();
      controller = new AbortController();
      const { signal } = controller;
      const context = buildContext(getData());
      s.addUser(pendingNote ? `${pendingNote}\n\n${text}` : text);
      pendingNote = "";

      // Batch streamed text into ~1 render per frame.
      let pending = "";
      let raf = 0;
      const flush = () => {
        raf = 0;
        if (!pending) return;
        const chunk = pending;
        pending = "";
        patch(reply.id, (m) => ({ text: m.text + chunk }));
      };
      const onText = (d: string) => {
        pending += d;
        raf ||= requestAnimationFrame(flush);
      };

      try {
        for (let step = 0; step < MAX_STEPS; step++) {
          const res = await s.step({ instructions: SYSTEM_INSTRUCTIONS, context, signal, onText });
          flush();
          if (res.stop === "refusal") throw new AIError("The model declined to help with that request.");
          if (res.stop === "max_tokens") throw new AIError("The response was cut off. Try a shorter message.", "retry");
          if (res.stop === "end") break;

          const results = res.toolCalls.map((call) => {
            patch(reply.id, (m) => ({
              activity: [...m.activity, { tool: call.name, label: TOOL_LABELS[call.name] ?? call.name }],
            }));
            const outcome = executeTool(getData(), call.name, call.input);
            if (outcome.ops.length) {
              const inverse = useData.getState().commit(outcome.ops);
              patch(reply.id, (m) => ({
                changes: [...m.changes, ...outcome.changes],
                undo: [...inverse, ...m.undo], // newest first
              }));
            }
            return { id: call.id, content: JSON.stringify(outcome.result), isError: outcome.isError };
          });
          s.addToolResults(results);
          // Separate text from successive steps.
          const cur = get().messages.find((m) => m.id === reply.id);
          if (cur?.text && !cur.text.endsWith("\n")) onText("\n\n");
          if (step === MAX_STEPS - 1) throw new AIError("The assistant took too many steps. Try rephrasing.", "retry");
        }
        patch(reply.id, (m) => ({ status: "done", text: m.text.trim() }));
      } catch (err) {
        flush();
        // Roll the provider history back so a half-finished tool exchange can't poison the next turn.
        s.restore(checkpoint);
        const aborted = signal.aborted || (err as Error).name === "AbortError" || (err as Error).name === "APIUserAbortError";
        if (aborted) {
          patch(reply.id, (m) => ({ status: "done", text: m.text.trim() || "Stopped." }));
        } else {
          console.error(err);
          const e = err instanceof AIError ? err : new AIError((err as Error).message || "Something went wrong.", "retry");
          patch(reply.id, () => ({ status: "error", error: e.message, errorHint: e.hint }));
        }
      } finally {
        if (raf) cancelAnimationFrame(raf);
        controller = undefined;
        set({ busy: false });
      }
    },

    stop() {
      controller?.abort();
    },

    reset() {
      controller?.abort();
      session = undefined;
      pendingNote = "";
      set({ messages: [], busy: false });
    },

    undo(messageId) {
      const msg = get().messages.find((m) => m.id === messageId);
      if (!msg || msg.undone || !msg.undo.length) return;
      useData.getState().commit(msg.undo);
      patch(messageId, () => ({ undone: true }));
      // Tell the model on the next turn that these changes were reverted.
      pendingNote = "(System note: the user pressed Undo on your last saved changes; they are no longer in the map. The directory below is current.)";
    },
  };
});
