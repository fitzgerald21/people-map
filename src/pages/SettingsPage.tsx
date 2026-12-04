import { Check, Cloud, Download, ExternalLink, HardDrive, KeyRound, Loader2, LogOut, Moon, Sparkles, Sun, Trash2, Upload, Monitor, Mic, Database } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { listModels } from "../ai/providers";
import {
  ANTHROPIC_MODELS,
  LIVE_MODELS,
  PROVIDERS,
  proxyAvailable,
  useAISettings,
  type Effort,
  type LiveModel,
  type Provider,
} from "../ai/settings";
import { confirmDialog } from "../components/Modal";
import { toast } from "../components/toastStore";
import { applyTheme, getTheme, type Theme } from "../components/uiStore";
import { isFirebaseConfigured, signOut } from "../data/firebase";
import { LOCAL_KEY, readLocalData } from "../data/localBackend";
import { loadSampleData } from "../data/sample";
import { useSession } from "../data/session";
import { getData, useData } from "../data/store";
import type { Dataset, Op } from "../lib/types";
import { cx, plural } from "../lib/util";

export default function SettingsPage() {
  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 md:px-8">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <AISection />
        <VoiceSection />
        <SyncSection />
        <DataSection />
        <AppearanceSection />
        <p className="pb-6 text-center text-xs text-zinc-400">
          Tip: press <kbd className="rounded border px-1">⌘K</kbd> or <kbd className="rounded border px-1">/</kbd> anywhere to find someone.
        </p>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, children, desc }: { icon: typeof Cloud; title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <Icon className="size-[18px]" />
        </span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          {desc && <p className="text-sm text-zinc-500">{desc}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: ReactNode }>; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
            value === o.value ? "bg-white shadow-sm dark:bg-zinc-700" : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function KeyInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="relative">
      <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
      <input
        className="input pr-9 pl-9 font-mono"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onChange(draft)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      {value && <Check className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-emerald-500" />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function AISection() {
  const s = useAISettings();
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const provider = s.provider;

  useEffect(() => setModels([]), [provider, s.keySource]);

  const check = async () => {
    setLoading(true);
    try {
      const list = await listModels(useAISettings.getState(), provider);
      setModels(list);
      toast(list.length ? `Connected — ${plural(list.length, "model")} available` : "Connected", { tone: "success" });
    } catch (err) {
      toast((err as Error).message + " — check your key.", { tone: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card icon={Sparkles} title="AI assistant" desc="Powers natural-language logging and questions.">
      <div>
        <span className="label">Provider</span>
        <Segmented<Provider>
          value={provider}
          onChange={(p) => s.set({ provider: p })}
          options={(Object.keys(PROVIDERS) as Provider[]).map((p) => ({ value: p, label: PROVIDERS[p].label }))}
        />
      </div>

      {proxyAvailable && (
        <div>
          <span className="label">API keys</span>
          <Segmented
            value={s.keySource}
            onChange={(v) => s.set({ keySource: v })}
            options={[
              { value: "proxy", label: "Server (Firebase)" },
              { value: "device", label: "My own key" },
            ]}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            {s.keySource === "proxy"
              ? "Requests go through your Cloud Function, which holds the API keys as secrets. Nothing sensitive is stored in the browser."
              : "Your key is stored only in this browser and sent directly to the provider."}
          </p>
        </div>
      )}

      {s.keySource === "device" && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">{PROVIDERS[provider].label} API key</span>
            <a href={PROVIDERS[provider].keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline dark:text-brand-400">
              Get a key <ExternalLink className="size-3" />
            </a>
          </div>
          <KeyInput value={s.keys[provider] ?? ""} onChange={(v) => s.setKey(provider, v)} placeholder={PROVIDERS[provider].keyHint} />
          <p className="mt-1.5 text-xs text-zinc-500">Stored only on this device. Never synced.</p>
        </div>
      )}

      <div>
        <span className="label">Model</span>
        <div className="flex gap-2">
          {provider === "anthropic" && models.length === 0 ? (
            <select className="input" value={ANTHROPIC_MODELS.some((m) => m.id === s.models.anthropic) ? s.models.anthropic : "__custom"} onChange={(e) => e.target.value !== "__custom" && s.setModel("anthropic", e.target.value)}>
              {ANTHROPIC_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              {!ANTHROPIC_MODELS.some((m) => m.id === s.models.anthropic) && <option value="__custom">{s.models.anthropic}</option>}
            </select>
          ) : (
            <>
              <input
                className="input font-mono"
                list={`models-${provider}`}
                value={s.models[provider]}
                onChange={(e) => s.setModel(provider, e.target.value)}
                placeholder="model id"
              />
              <datalist id={`models-${provider}`}>
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </>
          )}
          <button className="btn-secondary shrink-0" onClick={check} disabled={loading}>
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Test
          </button>
        </div>
        {provider !== "anthropic" && <p className="mt-1.5 text-xs text-zinc-500">Pick a model that supports tool calling. “Test” loads the list.</p>}
      </div>

      {provider === "anthropic" && (
        <div>
          <span className="label">Speed vs. depth</span>
          <Segmented<Effort>
            value={s.effort}
            onChange={(e) => s.set({ effort: e })}
            options={[
              { value: "low", label: "Fast" },
              { value: "medium", label: "Balanced" },
              { value: "high", label: "Thorough" },
            ]}
          />
        </div>
      )}
    </Card>
  );
}

const LANGS = [
  ["", "Auto-detect"],
  ["en", "English"],
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["pt", "Portuguese"],
  ["it", "Italian"],
  ["nl", "Dutch"],
  ["ja", "Japanese"],
  ["zh", "Chinese"],
  ["ko", "Korean"],
  ["hi", "Hindi"],
];

function VoiceSection() {
  const s = useAISettings();
  const live = s.voiceEngine === "assemblyai";
  return (
    <Card icon={Mic} title="Voice" desc="Talk to the assistant instead of typing.">
      <div className="grid gap-2 sm:grid-cols-2">
        {(
          [
            ["assemblyai", "AssemblyAI · live", "Words show up as you talk, like dictation apps. Recommended."],
            ["groq", "Groq · Whisper", "Talk, then it transcribes everything when you stop."],
          ] as const
        ).map(([id, title, desc]) => (
          <button
            key={id}
            onClick={() => s.set({ voiceEngine: id })}
            className={cx(
              "rounded-xl border p-3 text-left transition",
              s.voiceEngine === id ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/20 dark:bg-brand-500/10" : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-700",
            )}
          >
            <span className="block text-sm font-medium">{title}</span>
            <span className="mt-0.5 block text-xs text-zinc-500">{desc}</span>
          </button>
        ))}
      </div>
      {live ? (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">AssemblyAI API key</span>
            <a href="https://www.assemblyai.com/app/api-keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline dark:text-brand-400">
              Get a key <ExternalLink className="size-3" />
            </a>
          </div>
          <KeyInput value={s.keys.assemblyai ?? ""} onChange={(v) => s.setKey("assemblyai", v)} placeholder="Your AssemblyAI key" />
          <p className="mt-1.5 text-xs text-zinc-500">
            The key stays on this device; it's only used to get a short-lived pass for each recording.
            {s.keySource === "proxy" && " Leave it empty to use the server's key."}
          </p>
          <label className="mt-3 block">
            <span className="label">Model</span>
            <select className="input" value={s.liveModel} onChange={(e) => s.set({ liveModel: e.target.value as LiveModel })}>
              {LIVE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : s.keySource === "device" ? (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">Groq API key</span>
            <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline dark:text-brand-400">
              Get a key <ExternalLink className="size-3" />
            </a>
          </div>
          <KeyInput value={s.keys.groq ?? ""} onChange={(v) => s.setKey("groq", v)} placeholder="gsk_…" />
        </div>
      ) : (
        <p className="text-sm text-zinc-500">Using the server's Groq key.</p>
      )}
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium">Send automatically when you stop</span>
          <span className="block text-xs text-zinc-500">Off: the words land in the box so you can fix them first.</span>
        </span>
        <Toggle checked={s.voiceAutoSend} onChange={(v) => s.set({ voiceAutoSend: v })} />
      </label>
      <label className="block">
        <span className="label">Language</span>
        <select className="input" value={s.voiceLanguage} onChange={(e) => s.set({ voiceLanguage: e.target.value })}>
          {LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    </Card>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-brand-600" : "bg-zinc-300 dark:bg-zinc-700")}
    >
      <span className={cx("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition", checked && "translate-x-5")} />
    </button>
  );
}

// ---------------------------------------------------------------------------

function SyncSection() {
  const { mode, user, setMode } = useSession();
  const backend = useData((s) => s.backend);
  const [localCount] = useState(() => Object.keys(readLocalData().people).length);

  const importLocal = () => {
    const local = readLocalData();
    const ops = datasetToOps(local);
    useData.getState().commit(ops);
    toast(`Imported ${plural(Object.keys(local.people).length, "person", "people")} from this device`, { tone: "success" });
    if (confirmDialog("Imported! Remove the copy stored in this browser?")) localStorage.removeItem(LOCAL_KEY);
  };

  return (
    <Card
      icon={mode === "firebase" ? Cloud : HardDrive}
      title="Sync"
      desc={mode === "firebase" ? "Synced to your Firebase account. Works offline and syncs when you're back online." : "Everything is stored in this browser only."}
    >
      {isFirebaseConfigured ? (
        <>
          <Segmented
            value={mode}
            onChange={(m) => {
              if (m !== mode) setMode(m);
            }}
            options={[
              { value: "firebase", label: (<><Cloud className="size-4" /> Cloud sync</>) },
              { value: "local", label: (<><HardDrive className="size-4" /> This device only</>) },
            ]}
          />
          {mode === "firebase" && user && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 px-3 py-2.5 dark:bg-zinc-800/50">
              <div className="flex min-w-0 items-center gap-3">
                {user.photoURL ? <img src={user.photoURL} alt="" className="size-8 rounded-full" referrerPolicy="no-referrer" /> : null}
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{user.displayName ?? user.email}</div>
                  <div className="truncate text-xs text-zinc-500">{user.email}</div>
                </div>
              </div>
              <button className="btn-secondary" onClick={() => void signOut()}>
                <LogOut className="size-4" /> Sign out
              </button>
            </div>
          )}
          {mode === "firebase" && backend?.kind === "firebase" && localCount > 0 && (
            <div className="rounded-xl border border-dashed border-zinc-300 p-3 text-sm dark:border-zinc-700">
              <p className="mb-2">
                This browser has {plural(localCount, "person", "people")} saved locally from before you turned on sync.
              </p>
              <button className="btn-primary" onClick={importLocal}>
                <Upload className="size-4" /> Import them into my account
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-zinc-500">
          To sync across devices, add your Firebase config (see <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">.env.example</code> and the README) and redeploy.
        </p>
      )}
    </Card>
  );
}

function datasetToOps(d: Partial<Dataset>): Op[] {
  const ops: Op[] = [];
  for (const doc of Object.values(d.people ?? {})) if (doc?.id && doc.name) ops.push({ type: "put", collection: "people", doc: { ...doc, tags: doc.tags ?? [], facts: doc.facts ?? [] } });
  for (const doc of Object.values(d.relationships ?? {})) if (doc?.id && doc.a && doc.b && doc.type) ops.push({ type: "put", collection: "relationships", doc });
  for (const doc of Object.values(d.notes ?? {})) if (doc?.id && doc.body && Array.isArray(doc.personIds)) ops.push({ type: "put", collection: "notes", doc: { ...doc, kind: doc.kind ?? "note" } });
  return ops;
}

function DataSection() {
  const file = useRef<HTMLInputElement>(null);
  const count = useData((s) => Object.keys(s.people).length);

  const exportJson = () => {
    const d = getData();
    const blob = new Blob([JSON.stringify({ app: "people-map", version: 1, exportedAt: new Date().toISOString(), ...d }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `people-map-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const importJson = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text()) as Partial<Dataset>;
      const ops = datasetToOps(parsed);
      if (!ops.length) throw new Error("No people found in that file.");
      const inverse = useData.getState().commit(ops);
      toast(`Imported ${plural(Object.keys(parsed.people ?? {}).length, "person", "people")}`, {
        tone: "success",
        action: { label: "Undo", run: () => useData.getState().commit(inverse) },
      });
    } catch (err) {
      toast(`Import failed: ${(err as Error).message}`, { tone: "error" });
    }
  };

  const deleteAll = () => {
    if (!confirmDialog(`Delete all ${plural(count, "person", "people")}, connections and notes? This can't be undone.`)) return;
    const d = getData();
    const ops: Op[] = [
      ...Object.keys(d.notes).map((id) => ({ type: "del", collection: "notes", id }) as Op),
      ...Object.keys(d.relationships).map((id) => ({ type: "del", collection: "relationships", id }) as Op),
      ...Object.keys(d.people).map((id) => ({ type: "del", collection: "people", id }) as Op),
    ];
    useData.getState().commit(ops);
    toast("Deleted everything");
  };

  return (
    <Card icon={Database} title="Your data" desc={`${plural(count, "person", "people")}. Export anytime — it's yours.`}>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={exportJson}>
          <Download className="size-4" /> Export JSON
        </button>
        <button className="btn-secondary" onClick={() => file.current?.click()}>
          <Upload className="size-4" /> Import JSON
        </button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])} />
        <button className="btn-secondary" onClick={loadSampleData}>
          Load sample people
        </button>
        <button className="btn-ghost text-red-600 dark:text-red-400" onClick={deleteAll} disabled={!count}>
          <Trash2 className="size-4" /> Delete everything
        </button>
      </div>
    </Card>
  );
}

function AppearanceSection() {
  const [theme, setTheme] = useState<Theme>(getTheme);
  return (
    <Card icon={Sun} title="Appearance">
      <Segmented<Theme>
        value={theme}
        onChange={(t) => {
          setTheme(t);
          applyTheme(t);
        }}
        options={[
          { value: "system", label: (<><Monitor className="size-4" /> System</>) },
          { value: "light", label: (<><Sun className="size-4" /> Light</>) },
          { value: "dark", label: (<><Moon className="size-4" /> Dark</>) },
        ]}
      />
    </Card>
  );
}
