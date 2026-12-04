/**
 * AI proxy for People Map.
 *
 * Holds provider API keys as Firebase secrets so they never reach the browser.
 * Only signed-in users (optionally restricted to an email allowlist) may call it,
 * and only a fixed set of upstream endpoints is reachable.
 *
 *   POST /api/ai/anthropic/v1/messages          -> api.anthropic.com
 *   GET  /api/ai/anthropic/v1/models
 *   POST /api/ai/openrouter/chat/completions    -> openrouter.ai
 *   GET  /api/ai/openrouter/models
 *   POST /api/ai/deepinfra/chat/completions     -> api.deepinfra.com
 *   GET  /api/ai/deepinfra/models
 *   POST /api/ai/groq/audio/transcriptions      -> api.groq.com (Whisper)
 *   POST /api/ai/assemblyai/v1/token            -> token.assemblyai.com (short-lived token for live voice;
 *                                                  the browser then streams audio straight to AssemblyAI)
 *   GET  /api/ai/status                         -> which providers are configured
 */
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { defineSecret, defineString } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { onRequest } from "firebase-functions/v2/https";

initializeApp();

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const OPENROUTER_API_KEY = defineSecret("OPENROUTER_API_KEY");
const DEEPINFRA_API_KEY = defineSecret("DEEPINFRA_API_KEY");
const GROQ_API_KEY = defineSecret("GROQ_API_KEY");
const ASSEMBLYAI_API_KEY = defineSecret("ASSEMBLYAI_API_KEY");
/** Comma-separated emails allowed to use the proxy. Empty = any signed-in user. */
const ALLOWED_EMAILS = defineString("ALLOWED_EMAILS", { default: "" });

type Secret = ReturnType<typeof defineSecret>;

interface Route {
  base: string;
  paths: RegExp[];
  secret: Secret;
  authHeaders: (key: string) => Record<string, string>;
  passHeaders: string[];
}

const ROUTES: Record<string, Route> = {
  anthropic: {
    base: "https://api.anthropic.com",
    paths: [/^\/v1\/messages$/, /^\/v1\/models$/],
    secret: ANTHROPIC_API_KEY,
    authHeaders: (k) => ({ "x-api-key": k }),
    passHeaders: ["content-type", "anthropic-version", "anthropic-beta"],
  },
  openrouter: {
    base: "https://openrouter.ai/api/v1",
    paths: [/^\/chat\/completions$/, /^\/models$/],
    secret: OPENROUTER_API_KEY,
    authHeaders: (k) => ({ Authorization: `Bearer ${k}`, "X-Title": "People Map" }),
    passHeaders: ["content-type"],
  },
  deepinfra: {
    base: "https://api.deepinfra.com/v1/openai",
    paths: [/^\/chat\/completions$/, /^\/models$/],
    secret: DEEPINFRA_API_KEY,
    authHeaders: (k) => ({ Authorization: `Bearer ${k}` }),
    passHeaders: ["content-type"],
  },
  groq: {
    base: "https://api.groq.com/openai/v1",
    paths: [/^\/audio\/transcriptions$/],
    secret: GROQ_API_KEY,
    authHeaders: (k) => ({ Authorization: `Bearer ${k}` }),
    passHeaders: ["content-type"],
  },
  assemblyai: {
    base: "https://token.assemblyai.com",
    paths: [/^\/v1\/token$/],
    secret: ASSEMBLYAI_API_KEY,
    authHeaders: (k) => ({ Authorization: k }),
    passHeaders: ["content-type"],
  },
};

// Simple per-instance rate limit: generous for one person, stops runaway loops/abuse.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const hits = new Map<string, number[]>();
function rateLimited(uid: string) {
  const now = Date.now();
  const list = (hits.get(uid) ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(uid, list);
  return list.length > MAX_PER_WINDOW;
}

export const ai = onRequest(
  {
    secrets: [ANTHROPIC_API_KEY, OPENROUTER_API_KEY, DEEPINFRA_API_KEY, GROQ_API_KEY, ASSEMBLYAI_API_KEY],
    cors: true,
    timeoutSeconds: 300,
    memory: "256MiB",
    maxInstances: 10,
    concurrency: 40,
  },
  async (req, res) => {
    // Works both behind the Hosting rewrite (/api/ai/...) and when called directly.
    const path = req.path.replace(/^\/api\/ai/, "") || "/";

    if (path === "/status") {
      const configured = Object.fromEntries(Object.entries(ROUTES).map(([name, r]) => [name, safeValue(r.secret) !== ""]));
      res.json({ ok: true, configured });
      return;
    }

    const match = /^\/([a-z]+)(\/.*)$/.exec(path);
    const route = match ? ROUTES[match[1]!] : undefined;
    const sub = match?.[2] ?? "";
    if (!route || !route.paths.some((p) => p.test(sub))) {
      res.status(404).json({ error: { message: "Unknown endpoint" } });
      return;
    }
    if (!["GET", "POST"].includes(req.method)) {
      res.status(405).json({ error: { message: "Method not allowed" } });
      return;
    }

    // --- AuthN / AuthZ -------------------------------------------------------
    const token = req.get("x-firebase-auth") ?? "";
    let uid: string;
    try {
      const decoded = await getAuth().verifyIdToken(token);
      uid = decoded.uid;
      const allow = ALLOWED_EMAILS.value()
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (allow.length && !(decoded.email && decoded.email_verified !== false && allow.includes(decoded.email.toLowerCase()))) {
        res.status(403).json({ error: { message: "This account isn't allowed to use the AI proxy." } });
        return;
      }
    } catch {
      res.status(401).json({ error: { message: "Sign in required." } });
      return;
    }
    if (rateLimited(uid)) {
      res.status(429).json({ error: { message: "Too many requests. Slow down a little." } });
      return;
    }

    const key = safeValue(route.secret);
    if (!key) {
      res.status(503).json({ error: { message: `The server has no API key for ${match![1]}. Set it with: firebase functions:secrets:set ${route.secret.name}` } });
      return;
    }

    // --- Forward ------------------------------------------------------------
    const headers: Record<string, string> = { ...route.authHeaders(key) };
    for (const h of route.passHeaders) {
      const v = req.get(h);
      if (v) headers[h] = v;
    }
    const qs = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
    const controller = new AbortController();
    res.on("close", () => controller.abort());

    let upstream: Response;
    try {
      upstream = await fetch(route.base + sub + qs, {
        method: req.method,
        headers,
        body: req.method === "POST" ? new Uint8Array(req.rawBody) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      logger.error("Upstream fetch failed", { provider: match![1], err: String(err) });
      res.status(502).json({ error: { message: "Couldn't reach the AI provider." } });
      return;
    }

    res.status(upstream.status);
    const ct = upstream.headers.get("content-type");
    if (ct) res.setHeader("content-type", ct);
    res.setHeader("cache-control", "no-store");
    if (ct?.includes("text/event-stream")) res.setHeader("x-accel-buffering", "no");
    if (!upstream.body) {
      res.end();
      return;
    }
    try {
      const reader = upstream.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } catch (err) {
      if (!controller.signal.aborted) logger.warn("Stream interrupted", { err: String(err) });
    } finally {
      res.end();
    }
  },
);

function safeValue(s: Secret): string {
  try {
    return s.value() ?? "";
  } catch {
    return "";
  }
}
