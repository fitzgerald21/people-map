import { getData } from "../data/store";
import { getIdToken } from "../data/firebase";
import { absoluteProxyBase, useAISettings } from "./settings";

const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODEL = "whisper-large-v3-turbo";

function extFor(type: string) {
  if (type.includes("webm")) return "webm";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("mp4") || type.includes("m4a") || type.includes("aac")) return "m4a";
  if (type.includes("wav")) return "wav";
  return "webm";
}

/**
 * Whisper accepts a short "prompt" that biases spelling. Feeding it the names
 * already in the map makes "Jake Freeman" come back spelled right.
 */
function vocabularyPrompt(): string {
  const people = Object.values(getData().people).sort((a, b) => b.updatedAt - a.updatedAt);
  const names: string[] = [];
  let len = 0;
  for (const p of people) {
    if (len + p.name.length > 600) break;
    names.push(p.name);
    len += p.name.length + 2;
  }
  return names.length ? `People mentioned may include: ${names.join(", ")}.` : "";
}

export async function transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
  const s = useAISettings.getState();
  const form = new FormData();
  form.append("file", audio, `voice.${extFor(audio.type)}`);
  form.append("model", MODEL);
  form.append("response_format", "json");
  form.append("temperature", "0");
  const prompt = vocabularyPrompt();
  if (prompt) form.append("prompt", prompt);
  if (s.voiceLanguage) form.append("language", s.voiceLanguage);

  let url = GROQ_URL;
  const headers: Record<string, string> = {};
  if (s.keySource === "proxy") {
    const token = await getIdToken();
    if (!token) throw new Error("Sign in to use voice through the server proxy.");
    url = `${absoluteProxyBase()}/groq/audio/transcriptions`;
    headers["x-firebase-auth"] = token;
  } else {
    if (!s.keys.groq) throw new Error("Add your Groq API key in Settings to use voice.");
    headers.Authorization = `Bearer ${s.keys.groq}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers, body: form, signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new Error("Couldn't reach the transcription service.");
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 401) throw new Error("Groq rejected the API key. Check it in Settings.");
    throw new Error(`Transcription failed (${res.status}) ${body.slice(0, 200)}`);
  }
  const j = (await res.json()) as { text?: string };
  return (j.text ?? "").trim();
}
