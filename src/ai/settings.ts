import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isFirebaseConfigured } from "../data/firebase";

export type Provider = "anthropic" | "openrouter" | "deepinfra";
export type KeySource = "device" | "proxy";
export type Effort = "low" | "medium" | "high";

export const PROVIDERS: Record<Provider, { label: string; keyUrl: string; keyHint: string }> = {
  anthropic: { label: "Anthropic", keyUrl: "https://console.anthropic.com/settings/keys", keyHint: "sk-ant-…" },
  openrouter: { label: "OpenRouter", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…" },
  deepinfra: { label: "DeepInfra", keyUrl: "https://deepinfra.com/dash/api_keys", keyHint: "DeepInfra API token" },
};

export const ANTHROPIC_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (recommended)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (faster, cheaper)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest, cheapest)" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2 (most capable)" },
];

export const DEFAULT_MODELS: Record<Provider, string> = {
  anthropic: "claude-opus-5-5",
  openrouter: "anthropic/claude-opus-5.5",
  deepinfra: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
};

/** Where the Cloud Functions AI proxy lives (same-origin via Hosting rewrite by default). */
export const PROXY_BASE: string = (import.meta.env.VITE_AI_PROXY_URL as string | undefined) || "/api/ai";
export const proxyAvailable = isFirebaseConfigured && import.meta.env.VITE_AI_PROXY !== "false";

export interface AISettings {
  provider: Provider;
  keySource: KeySource;
  keys: Partial<Record<Provider | "groq", string>>;
  models: Record<Provider, string>;
  effort: Effort;
  voiceAutoSend: boolean;
  voiceLanguage: string;
  set(patch: Partial<Omit<AISettings, "set" | "setKey" | "setModel">>): void;
  setKey(p: Provider | "groq", key: string): void;
  setModel(p: Provider, model: string): void;
}

export const useAISettings = create<AISettings>()(
  persist(
    (set) => ({
      provider: "anthropic",
      keySource: proxyAvailable ? "proxy" : "device",
      keys: {},
      models: { ...DEFAULT_MODELS },
      effort: "low",
      voiceAutoSend: true,
      voiceLanguage: "",
      set: (patch) => set(patch),
      setKey: (p, key) => set((s) => ({ keys: { ...s.keys, [p]: key.trim() } })),
      setModel: (p, model) => set((s) => ({ models: { ...s.models, [p]: model.trim() } })),
    }),
    {
      name: "pm:ai-settings",
      version: 1,
      partialize: (s) => ({
        provider: s.provider,
        keySource: s.keySource,
        keys: s.keys,
        models: s.models,
        effort: s.effort,
        voiceAutoSend: s.voiceAutoSend,
        voiceLanguage: s.voiceLanguage,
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

export function voiceReadiness(s: Pick<AISettings, "keySource" | "keys">): string | null {
  if (s.keySource === "proxy") return proxyAvailable ? null : "The server proxy needs Firebase to be configured.";
  if (!s.keys.groq) return "Add your Groq API key in Settings to use voice.";
  return null;
}

export function absoluteProxyBase() {
  return new URL(PROXY_BASE, window.location.origin).toString().replace(/\/$/, "");
}
