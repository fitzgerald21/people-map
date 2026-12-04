import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isFirebaseConfigured } from "../data/firebase";

export type Provider = "anthropic" | "openrouter" | "deepinfra";
export type KeySource = "device" | "proxy";
export type Effort = "low" | "medium" | "high";
/** Voice: AssemblyAI streams words as you talk; Groq (Whisper) transcribes when you stop. */
export type VoiceEngine = "assemblyai" | "groq";

/** AssemblyAI streaming models. */
export const LIVE_MODELS = [
  { id: "assemblyai-stt-3-7-realtime-agent", label: "STT 3.7 Realtime Agent (default: most accurate)" },
  { id: "assemblyai-stt-3-7-realtime", label: "STT 3.7 Realtime (cheaper)" },
] as const;
export type LiveModel = (typeof LIVE_MODELS)[number]["id"];

export const PROVIDERS: Record<Provider, { label: string; keyUrl: string; keyHint: string }> = {
  anthropic: { label: "Anthropic", keyUrl: "https://console.anthropic.com/settings/keys", keyHint: "sk-ant-…" },
  openrouter: { label: "OpenRouter", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…" },
  deepinfra: { label: "DeepInfra", keyUrl: "https://deepinfra.com/dash/api_keys", keyHint: "DeepInfra API token" },
};

export const ANTHROPIC_MODELS = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (recommended: fast, very cheap)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (smarter)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (smartest Opus)" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2 (most capable, priciest)" },
];

export const DEFAULT_MODELS: Record<Provider, string> = {
  anthropic: "claude-haiku-5-5",
  openrouter: "anthropic/claude-haiku-5.5",
  deepinfra: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
};

/** Where the Cloud Functions AI proxy lives (same-origin via Hosting rewrite by default). */
export const PROXY_BASE: string = (import.meta.env.VITE_AI_PROXY_URL as string | undefined) || "/api/ai";
export const proxyAvailable = isFirebaseConfigured && import.meta.env.VITE_AI_PROXY !== "false";

export interface AISettings {
  provider: Provider;
  keySource: KeySource;
  keys: Partial<Record<Provider | "groq" | "assemblyai", string>>;
  models: Record<Provider, string>;
  effort: Effort;
  voiceAutoSend: boolean;
  voiceLanguage: string;
  voiceEngine: VoiceEngine;
  liveModel: LiveModel;
  set(patch: Partial<Omit<AISettings, "set" | "setKey" | "setModel">>): void;
  setKey(p: Provider | "groq" | "assemblyai", key: string): void;
  setModel(p: Provider, model: string): void;
}

export const useAISettings = create<AISettings>()(
  persist(
    (set) => ({
      provider: "anthropic",
      keySource: proxyAvailable ? "proxy" : "device",
      keys: {},
      models: { ...DEFAULT_MODELS },
      effort: "high",
      voiceAutoSend: true,
      voiceLanguage: "",
      voiceEngine: "assemblyai",
      liveModel: "assemblyai-stt-3-7-realtime-agent",
      set: (patch) => set(patch),
      setKey: (p, key) => set((s) => ({ keys: { ...s.keys, [p]: key.trim() } })),
      setModel: (p, model) => set((s) => ({ models: { ...s.models, [p]: model.trim() } })),
    }),
    {
      name: "pm:ai-settings",
      version: 3,
      // v1 defaulted to Opus at low effort; move anyone still on those defaults to Haiku at high.
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as Partial<AISettings>;
        let out = { ...s };
        if (version < 2) {
          const models = { ...DEFAULT_MODELS, ...s.models };
          if (models.anthropic === "claude-opus-5-5") models.anthropic = DEFAULT_MODELS.anthropic;
          if (models.openrouter === "anthropic/claude-opus-5.5") models.openrouter = DEFAULT_MODELS.openrouter;
          out = { ...out, models, effort: !s.effort || s.effort === "low" ? "high" : s.effort };
        }
        // v3: live voice (AssemblyAI) becomes the default; Groq stays available.
        if (version < 3) out.voiceEngine = "assemblyai";
        return out as AISettings;
      },
      partialize: (s) => ({
        provider: s.provider,
        keySource: s.keySource,
        keys: s.keys,
        models: s.models,
        effort: s.effort,
        voiceAutoSend: s.voiceAutoSend,
        voiceLanguage: s.voiceLanguage,
        voiceEngine: s.voiceEngine,
        liveModel: s.liveModel,
      }),
    },
  ),
);

/** Can the assistant run right now with current settings? Returns a reason if not. */
export function aiReadiness(s: Pick<AISettings, "provider" | "keySource" | "keys">): string | null {
  if (s.keySource === "proxy") return proxyAvailable ? null : "The server proxy needs Firebase to be configured.";
  if (!s.keys[s.provider]) return `Add your ${PROVIDERS[s.provider].label} API key in Settings to use the assistant.`;
  return null;
}

export function voiceReadiness(s: Pick<AISettings, "keySource" | "keys" | "voiceEngine">): string | null {
  if (s.voiceEngine === "assemblyai") {
    // A key on this device is used directly; otherwise the server's (proxy mode).
    if (s.keys.assemblyai) return null;
    if (s.keySource === "proxy" && proxyAvailable) return null;
    return "Add your AssemblyAI API key in Settings → Voice to talk.";
  }
  if (s.keySource === "proxy") return proxyAvailable ? null : "The server proxy needs Firebase to be configured.";
  if (!s.keys.groq) return "Add your Groq API key in Settings to use voice.";
  return null;
}

export function absoluteProxyBase() {
  return new URL(PROXY_BASE, window.location.origin).toString().replace(/\/$/, "");
}
