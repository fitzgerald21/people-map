/**
 * Live voice with AssemblyAI streaming: words show up while you talk.
 *
 * The microphone is captured with an AudioWorklet, turned into 16 kHz 16-bit PCM and
 * sent over a WebSocket in ~50 ms chunks. The browser never puts the API key on the
 * socket: it first trades the key (or, in proxy mode, a Firebase sign-in) for a
 * short-lived token.
 */
import { getIdToken } from "../data/firebase";
import { getData } from "../data/store";
import { absoluteProxyBase, LIVE_MODELS, useAISettings } from "./settings";

const WS_URL = "wss://streaming.assemblyai.com/v3/ws";
const TOKEN_URL = "https://token.assemblyai.com/v1/token";
const RATE = 16_000;

export interface LiveText {
  /** Finished sentences (turns), already punctuated. */
  final: string;
  /** What's being said right now; still changing. */
  partial: string;
}

export interface LiveSession {
  /** Stop listening and get the full transcript (waits briefly for the last words). */
  stop(): Promise<string>;
  /** Throw everything away. */
  cancel(): void;
}

interface Handlers {
  onText(t: LiveText): void;
  onLevel?(level: number): void;
  /** The session ended on its own (network drop, error). Text so far is passed along. */
  onError(message: string, textSoFar: string): void;
}

async function getToken(): Promise<string> {
  const s = useAISettings.getState();
  const body = JSON.stringify({ product: "streaming", expires_in_seconds: 60 });
  let res: Response;
  try {
    if (s.keys.assemblyai) {
      res = await fetch(TOKEN_URL, { method: "POST", headers: { Authorization: s.keys.assemblyai, "Content-Type": "application/json" }, body });
    } else {
      const auth = await getIdToken();
      if (!auth) throw new Error("Sign in, or add your AssemblyAI API key in Settings → Voice.");
      res = await fetch(`${absoluteProxyBase()}/assemblyai/v1/token`, {
        method: "POST",
        headers: { "x-firebase-auth": auth, "Content-Type": "application/json" },
        body,
      });
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Sign in")) throw err;
    throw new Error("Couldn't reach AssemblyAI. Check your connection.");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403 || /invalid api key/i.test(text)) throw new Error("AssemblyAI didn't accept the API key. Check it in Settings → Voice.");
    let msg = text;
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string; detail?: unknown };
      msg = typeof j.error === "string" ? j.error : (j.error?.message ?? (typeof j.detail === "string" ? j.detail : text));
    } catch {
      /* not JSON */
    }
    throw new Error(`AssemblyAI token failed (${res.status}) ${msg.slice(0, 160)}`);
  }
  const j = (await res.json()) as { token?: string };
  if (!j.token) throw new Error("AssemblyAI sent no token.");
  return j.token;
}

/** Names from the map, so "Jake Freeman" comes back spelled right. */
function keyterms(): string[] {
  const people = Object.values(getData().people).sort((a, b) => b.updatedAt - a.updatedAt);
  const out = new Set<string>();
  for (const p of people) {
    if (out.size >= 100) break;
    const name = p.name.trim();
    if (name && name.length <= 50 && name !== "You") out.add(name);
    if (p.nickname && out.size < 100) out.add(p.nickname.trim());
  }
  return [...out].filter(Boolean);
}

/** Turns a 401/1008 close reason into something a person can act on. */
function friendlyError(code: number, error: string): string {
  if (/insufficient funds/i.test(error)) return "Your AssemblyAI balance is too low. Add funds in your AssemblyAI account.";
  if (/invalid api key|disabled|no metronome/i.test(error)) return "AssemblyAI didn't accept the API key. Check it in Settings → Voice.";
  if (/too many concurrent/i.test(error)) return "Too many voice sessions at once. Try again in a moment.";
  if (/expired/i.test(error)) return "The voice session expired. Tap the mic to start again.";
  if (code === 1006) return "Lost the connection to AssemblyAI.";
  return error ? `Voice stopped: ${error}` : `Voice stopped (code ${code}).`;
}

// The worklet: average the mic down to 16 kHz, convert to 16-bit, post 50 ms chunks and a level.
const WORKLET = `
class PcmChunker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${RATE};
    this.pos = 0; this.acc = 0; this.cnt = 0;
    this.out = new Int16Array(${RATE / 20}); this.n = 0;
    this.sq = 0; this.sqn = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      this.sq += v * v; this.sqn++;
      this.acc += v; this.cnt++; this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const s = Math.max(-1, Math.min(1, this.acc / this.cnt));
        this.acc = 0; this.cnt = 0;
        this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.n === this.out.length) {
          const level = Math.sqrt(this.sq / this.sqn);
          this.port.postMessage({ pcm: this.out.buffer, level }, [this.out.buffer]);
          this.out = new Int16Array(${RATE / 20}); this.n = 0; this.sq = 0; this.sqn = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("pcm-chunker", PcmChunker);
`;

export async function startLive(h: Handlers): Promise<LiveSession> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Voice recording isn't supported in this browser.");
  if (typeof AudioWorkletNode === "undefined") throw new Error("Live voice isn't supported in this browser. Switch to Groq in Settings → Voice.");

  // Ask for the mic and the token at the same time; audio is buffered until the socket opens,
  // so the first words aren't lost while connecting.
  const tokenP = getToken();
  tokenP.catch(() => {}); // handled below
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });

  const ac = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  let node: AudioWorkletNode;
  try {
    await ac.audioWorklet.addModule(url);
    node = new AudioWorkletNode(ac, "pcm-chunker");
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    void ac.close();
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }
  const src = ac.createMediaStreamSource(stream);
  // Route through a silent gain so the graph keeps pulling audio without playing it back.
  const mute = ac.createGain();
  mute.gain.value = 0;
  src.connect(node);
  node.connect(mute).connect(ac.destination);
  if (ac.state === "suspended") await ac.resume().catch(() => {});

  const turns = new Map<number, string>();
  let partial = "";
  let ended = false;
  let ws: WebSocket | null = null;
  const queue: ArrayBuffer[] = [];
  let resolveDone: (() => void) | null = null;

  const fullText = () => [...[...turns.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t), partial].filter(Boolean).join(" ").trim();
  const emit = () =>
    h.onText({
      final: [...turns.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, t]) => t)
        .filter(Boolean)
        .join(" "),
      partial,
    });

  const teardownAudio = () => {
    node.port.onmessage = null;
    try {
      src.disconnect();
      node.disconnect();
    } catch {
      /* already gone */
    }
    stream.getTracks().forEach((t) => t.stop());
    void ac.close().catch(() => {});
  };

  node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
    h.onLevel?.(Math.min(1, e.data.level * 4));
    if (ended) return;
    if (ws?.readyState === WebSocket.OPEN) ws.send(e.data.pcm);
    else if (queue.length < 20 * 60) queue.push(e.data.pcm); // up to a minute while connecting
  };

  const fail = (msg: string) => {
    if (ended) return;
    ended = true;
    teardownAudio();
    resolveDone?.();
    h.onError(msg, fullText());
  };

  let token: string;
  try {
    token = await tokenP;
  } catch (err) {
    ended = true;
    teardownAudio();
    throw err;
  }

  const chosen = useAISettings.getState().liveModel;
  const model = LIVE_MODELS.some((m) => m.id === chosen) ? chosen : LIVE_MODELS[0].id;
  const params = new URLSearchParams({ speech_model: model, sample_rate: String(RATE), encoding: "pcm_s16le", token });
  ws = new WebSocket(`${WS_URL}?${params}`);
  ws.binaryType = "arraybuffer";
  let lastError = "";
  ws.onopen = () => {
    for (const b of queue.splice(0)) ws!.send(b);
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== "string") return;
    let m: { type?: string; transcript?: string; turn_order?: number; end_of_turn?: boolean; error?: string; error_code?: number };
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type === "Begin") {
      // Spelling help for names, and the language if one is set (both are optional hints).
      const terms = keyterms();
      const lang = useAISettings.getState().voiceLanguage;
      const update: Record<string, unknown> = { type: "UpdateConfiguration" };
      if (terms.length) update.keyterms_prompt = terms;
      if (lang) update.language_codes = [lang];
      if (Object.keys(update).length > 1) ws!.send(JSON.stringify(update));
    } else if (m.type === "Turn") {
      const order = m.turn_order ?? 0;
      const text = (m.transcript ?? "").trim();
      if (m.end_of_turn) {
        if (text) turns.set(order, text);
        partial = "";
      } else {
        partial = text;
      }
      emit();
    } else if (m.type === "Termination") {
      resolveDone?.();
    } else if (m.type === "Error") {
      lastError = m.error ?? "";
    }
  };
  ws.onclose = (e) => {
    resolveDone?.();
    if (!ended) fail(friendlyError(e.code, lastError || e.reason));
  };
  ws.onerror = () => {
    /* onclose follows with the details */
  };

  return {
    async stop() {
      if (ended) return fullText();
      ended = true;
      teardownAudio();
      const sock = ws!;
      if (sock.readyState === WebSocket.CONNECTING) {
        // Still connecting: wait a moment so buffered audio still gets transcribed.
        await new Promise<void>((r) => {
          const t = setTimeout(r, 4000);
          sock.addEventListener("open", () => {
            clearTimeout(t);
            r();
          });
          sock.addEventListener("close", () => {
            clearTimeout(t);
            r();
          });
        });
      }
      if (sock.readyState === WebSocket.OPEN) {
        // Terminate flushes the last words as a final turn, then Termination arrives.
        await new Promise<void>((r) => {
          resolveDone = r;
          const t = setTimeout(r, 3000);
          sock.addEventListener("close", () => clearTimeout(t));
          sock.send(JSON.stringify({ type: "Terminate" }));
        });
        sock.close();
      }
      return fullText();
    },
    cancel() {
      if (!ended) teardownAudio();
      ended = true;
      if (ws && ws.readyState <= WebSocket.OPEN) {
        try {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "Terminate" }));
        } catch {
          /* closing anyway */
        }
        ws.close();
      }
    },
  };
}
