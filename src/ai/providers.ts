/**
 * Provider adapters. Each keeps its own native message history so tool calls,
 * thinking blocks etc. round-trip exactly as the provider expects.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { getIdToken } from "../data/firebase";
import { absoluteProxyBase, type AISettings, type Provider } from "./settings";
import { TOOLS } from "./tools";

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface StepResult {
  toolCalls: ToolCall[];
  stop: "end" | "tool_use" | "max_tokens" | "refusal";
}

export interface StepArgs {
  instructions: string;
  context: string;
  signal: AbortSignal;
  onText: (delta: string) => void;
}

export interface ProviderSession {
  readonly key: string;
  addUser(text: string): void;
  /** Replay an earlier reply (when resuming a saved chat). */
  addAssistant(text: string): void;
  step(args: StepArgs): Promise<StepResult>;
  addToolResults(results: Array<{ id: string; content: string; isError?: boolean }>): void;
  checkpoint(): number;
  restore(n: number): void;
}

export class AIError extends Error {
  constructor(
    message: string,
    public hint?: "settings" | "retry",
  ) {
    super(message);
  }
}

async function proxyHeaders(): Promise<Record<string, string>> {
  const token = await getIdToken();
  if (!token) throw new AIError("Sign in to use the server AI proxy.", "settings");
  return { "x-firebase-auth": token };
}

export function sessionKey(s: Pick<AISettings, "provider" | "models" | "keySource">) {
  return `${s.provider}:${s.models[s.provider]}:${s.keySource}`;
}

export function createSession(s: AISettings): ProviderSession {
  return s.provider === "anthropic" ? new AnthropicSession(s) : new OpenAICompatSession(s, s.provider);
}

// ---------------------------------------------------------------------------
// Anthropic (official SDK)

/** Models that support server-side refusal fallbacks. */
const FALLBACK_MODELS = new Set([
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
]);
const EFFORT_MODELS = /^claude-(opus|sonnet|haiku|fable)-5/;

class AnthropicSession implements ProviderSession {
  readonly key: string;
  private messages: Anthropic.Beta.BetaMessageParam[] = [];
  private model: string;

  constructor(private s: AISettings) {
    this.key = sessionKey(s);
    this.model = s.models.anthropic || "claude-haiku-5-5";
  }

  private async client() {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    if (this.s.keySource === "proxy") {
      return new Anthropic({
        apiKey: "proxy", // replaced server-side
        baseURL: `${absoluteProxyBase()}/anthropic`,
        dangerouslyAllowBrowser: true,
        defaultHeaders: await proxyHeaders(),
        maxRetries: 2,
      });
    }
    const apiKey = this.s.keys.anthropic;
    if (!apiKey) throw new AIError("Add your Anthropic API key in Settings.", "settings");
    // Bring-your-own-key: the key is stored only on this device.
    return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  }

  addUser(text: string) {
    this.messages.push({ role: "user", content: text });
  }
  addAssistant(text: string) {
    this.messages.push({ role: "assistant", content: text });
  }

  addToolResults(results: Array<{ id: string; content: string; isError?: boolean }>) {
    // All results for one assistant turn go back in a single user message.
    this.messages.push({
      role: "user",
      content: results.map((r) => ({
        type: "tool_result" as const,
        tool_use_id: r.id,
        content: r.content,
        ...(r.isError ? { is_error: true } : {}),
      })),
    });
  }

  checkpoint() {
    return this.messages.length;
  }
  restore(n: number) {
    this.messages.length = n;
  }

  async step({ instructions, context, signal, onText }: StepArgs): Promise<StepResult> {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = await this.client();
    const fallback = FALLBACK_MODELS.has(this.model);
    try {
      const stream = client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: 64000,
          system: [
            { type: "text", text: instructions, cache_control: { type: "ephemeral" } },
            { type: "text", text: context },
          ],
          // Tool inputs stream as generated; executeTool validates every field itself.
          tools: TOOLS.map((t) => ({
            ...t,
            input_schema: t.input_schema as Anthropic.Beta.BetaTool.InputSchema,
            eager_input_streaming: true,
          })),
          messages: this.messages,
          ...(EFFORT_MODELS.test(this.model) ? { output_config: { effort: this.s.effort } } : {}),
          // Refusal fallbacks: if a safety classifier declines, the API retries on a fallback model.
          ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        },
        { signal },
      );
      stream.on("text", (delta) => onText(delta));
      const msg = await stream.finalMessage();
      this.messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });

      if (msg.stop_reason === "refusal") return { toolCalls: [], stop: "refusal" };
      if (msg.stop_reason === "max_tokens") return { toolCalls: [], stop: "max_tokens" };
      const toolCalls = msg.content
        .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
        .map((b) => ({ id: b.id, name: b.name, input: b.input }));
      return { toolCalls, stop: toolCalls.length ? "tool_use" : "end" };
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError) throw err;
      if (err instanceof Anthropic.AuthenticationError)
        throw new AIError("Anthropic rejected the API key. Check it in Settings.", "settings");
      if (err instanceof Anthropic.PermissionDeniedError)
        throw new AIError("Not allowed to use this model or proxy. Check Settings.", "settings");
      if (err instanceof Anthropic.NotFoundError)
        throw new AIError(`Model "${this.model}" wasn't found. Pick another in Settings.`, "settings");
      if (err instanceof Anthropic.RateLimitError) throw new AIError("Rate limited by Anthropic. Try again shortly.", "retry");
      if (err instanceof Anthropic.APIConnectionError) throw new AIError("Couldn't reach Anthropic. Check your connection.", "retry");
      if (err instanceof Anthropic.APIError) throw new AIError(`Anthropic error ${err.status ?? ""}: ${err.message}`, "retry");
      throw err;
    }
  }
}

// ---------------------------------------------------------------------------
// OpenRouter / DeepInfra (OpenAI-compatible chat completions)

interface OAIMessage {
  role: "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

const OAI_BASE: Record<Exclude<Provider, "anthropic">, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  deepinfra: "https://api.deepinfra.com/v1/openai",
};

class OpenAICompatSession implements ProviderSession {
  readonly key: string;
  private messages: OAIMessage[] = [];

  constructor(
    private s: AISettings,
    private provider: Exclude<Provider, "anthropic">,
  ) {
    this.key = sessionKey(s);
  }

  addUser(text: string) {
    this.messages.push({ role: "user", content: text });
  }
  addAssistant(text: string) {
    this.messages.push({ role: "assistant", content: text });
  }
  addToolResults(results: Array<{ id: string; content: string; isError?: boolean }>) {
    for (const r of results) this.messages.push({ role: "tool", tool_call_id: r.id, content: r.content });
  }
  checkpoint() {
    return this.messages.length;
  }
  restore(n: number) {
    this.messages.length = n;
  }

  private async endpoint(): Promise<{ url: string; headers: Record<string, string> }> {
    if (this.s.keySource === "proxy") {
      return {
        url: `${absoluteProxyBase()}/${this.provider}/chat/completions`,
        headers: await proxyHeaders(),
      };
    }
    const key = this.s.keys[this.provider];
    if (!key) throw new AIError(`Add your ${this.provider === "openrouter" ? "OpenRouter" : "DeepInfra"} API key in Settings.`, "settings");
    const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
    if (this.provider === "openrouter") {
      headers["HTTP-Referer"] = window.location.origin;
      headers["X-Title"] = "People Map";
    }
    return { url: `${OAI_BASE[this.provider]}/chat/completions`, headers };
  }

  async step({ instructions, context, signal, onText }: StepArgs): Promise<StepResult> {
    const { url, headers } = await this.endpoint();
    const model = this.s.models[this.provider];
    if (!model) throw new AIError("Choose a model in Settings.", "settings");
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          model,
          stream: true,
          max_tokens: 16384,
          tool_choice: "auto",
          messages: [{ role: "system", content: `${instructions}\n\n${context}` }, ...this.messages],
          tools: TOOLS.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.input_schema },
          })),
        }),
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      throw new AIError("Couldn't reach the AI provider. Check your connection.", "retry");
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      let msg = text;
      try {
        const j = JSON.parse(text) as { error?: { message?: string } | string };
        msg = typeof j.error === "string" ? j.error : (j.error?.message ?? text);
      } catch {
        /* not json */
      }
      if (res.status === 401 || res.status === 403)
        throw new AIError(`The provider rejected the request (${res.status}). Check your API key in Settings.`, "settings");
      if (res.status === 404) throw new AIError(`Model "${model}" wasn't found. Pick another in Settings.`, "settings");
      throw new AIError(`AI provider error ${res.status}: ${msg.slice(0, 300)}`, "retry");
    }

    let content = "";
    let finish = "";
    const calls: Array<{ id: string; name: string; args: string }> = [];
    for await (const evt of readSSE(res.body)) {
      if (evt === "[DONE]") break;
      let chunk: {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
          };
          finish_reason?: string | null;
        }>;
        error?: { message?: string };
      };
      try {
        chunk = JSON.parse(evt);
      } catch {
        continue;
      }
      if (chunk.error) throw new AIError(`AI provider error: ${chunk.error.message ?? "unknown"}`, "retry");
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const d = choice.delta;
      if (d?.content) {
        content += d.content;
        onText(d.content);
      }
      for (const tc of d?.tool_calls ?? []) {
        const i = tc.index ?? calls.length;
        calls[i] ??= { id: "", name: "", args: "" };
        if (tc.id) calls[i]!.id = tc.id;
        if (tc.function?.name) calls[i]!.name += tc.function.name;
        if (tc.function?.arguments) calls[i]!.args += tc.function.arguments;
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }

    const valid = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    this.messages.push({
      role: "assistant",
      content: content || null,
      ...(valid.length
        ? {
            tool_calls: valid.map((c) => ({
              id: c.id,
              type: "function" as const,
              function: { name: c.name, arguments: c.args || "{}" },
            })),
          }
        : {}),
    });
    if (finish === "length" && !valid.length) return { toolCalls: [], stop: "max_tokens" };
    if (finish === "content_filter") return { toolCalls: [], stop: "refusal" };
    const toolCalls = valid.map((c) => {
      let input: unknown;
      try {
        input = JSON.parse(c.args || "{}");
      } catch {
        input = { __invalid_json: c.args };
      }
      return { id: c.id, name: c.name, input };
    });
    return { toolCalls, stop: toolCalls.length ? "tool_use" : "end" };
  }
}

async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
  const rest = buf.trim();
  if (rest.startsWith("data:")) yield rest.slice(5).trim();
}

// ---------------------------------------------------------------------------
// Model lists for the Settings picker (best effort)

export async function listModels(s: AISettings, provider: Provider): Promise<string[]> {
  const proxy = s.keySource === "proxy";
  const headers: Record<string, string> = proxy ? await proxyHeaders() : {};
  let url: string;
  if (provider === "anthropic") {
    url = proxy ? `${absoluteProxyBase()}/anthropic/v1/models?limit=100` : "https://api.anthropic.com/v1/models?limit=100";
    if (!proxy) {
      if (!s.keys.anthropic) return [];
      headers["x-api-key"] = s.keys.anthropic;
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    headers["anthropic-version"] = "2023-06-01";
  } else {
    url = proxy ? `${absoluteProxyBase()}/${provider}/models` : `${OAI_BASE[provider]}/models`;
    if (!proxy && s.keys[provider]) headers.Authorization = `Bearer ${s.keys[provider]}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Couldn't load models (${res.status})`);
  const j = (await res.json()) as { data?: Array<{ id: string; supported_parameters?: string[] }> };
  return (j.data ?? [])
    .filter((m) => provider !== "openrouter" || !m.supported_parameters || m.supported_parameters.includes("tools"))
    .map((m) => m.id)
    .sort();
}
