// GET /api/search?q=  the sections that bear on a question
// GET /api/answer?q=  the answer written from them, every claim quoted and checked
import type { IncomingMessage, ServerResponse } from "node:http";
import { answer, Busy, sources, type Source } from "../lib/answer.ts";
import { Index } from "../lib/index.ts";
import { Embedder } from "../lib/models.ts";
import { named, search } from "../lib/search.ts";

const root = process.env.RFA_ROOT ?? import.meta.dirname;
let engine: Promise<{ ix: Index; embed: Embedder }> | undefined;
const start = () => (engine ??= (async () => {
  return { embed: await Embedder.load(`${root}/model`), ix: new Index(`${root}/index`) };
})().catch((e) => { engine = undefined; throw e; }));

type Found = { sources: Source[]; docs: Record<number, { title: string; year: number; month: string; status: string; replaces: number[] }>; replaced: { old: number; now: number[] }[]; weak: boolean; ms: number };
// questions the RFCs do cover score above this 95% of the time (eval/scope.ts)
const WEAK = 30.5;
const memo = new Map<string, Promise<Found>>();
function find(q: string): Promise<Found> {
  let f = memo.get(q);
  if (!f) {
    f = (async () => {
      const { ix, embed } = await start(), t = performance.now(), hits = await search(ix, embed, q), src = sources(ix, hits);
      const replaced = named(q).rfcs.flatMap((old) => (ix.meta.heirs[old] ? [{ old, now: ix.meta.heirs[old] }] : []));
      const docs = Object.fromEntries([...src.map((s) => s.rfc), ...replaced.flatMap((r) => r.now)].filter((n) => ix.meta.docs[n]).map((n) => { const { title, year, month, status, replaces } = ix.meta.docs[n]; return [n, { title, year, month, status, replaces }]; }));
      return { sources: src, docs, replaced, weak: (hits[0]?.score ?? 0) < WEAK, ms: Math.round(performance.now() - t) };
    })();
    memo.set(q, f);
    f.catch(() => memo.delete(q));
    if (memo.size > 200) memo.delete(memo.keys().next().value!);
  }
  return f;
}

// one visitor can't spend everyone's daily quota; a restart forgets, which is fine
const seen = new Map<string, number[]>();
function tooMany(ip: string, limit = 12, per = 60_000) {
  const now = Date.now(), times = (seen.get(ip) ?? []).filter((t) => now - t < per);
  times.push(now); seen.set(ip, times);
  if (seen.size > 5000) seen.clear();
  return times.length > limit;
}

export const tidy = (q: string) => q.normalize("NFC").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x"), what = url.pathname.replace(/\/$/, "").split("/").pop();
  const send = (status: number, body: unknown, keep = 0) => {
    // the same question gets the same answer from the cache, without spending any quota
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": keep ? `public, max-age=300, s-maxage=${keep}, stale-while-revalidate=86400` : "no-store", "x-content-type-options": "nosniff" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET") return send(405, { error: "Only GET is supported." });
  if (what === "ready") { await start(); return send(200, { ok: true }); }
  const q = tidy(url.searchParams.get("q") ?? "");
  if (what !== "search" && what !== "answer") return send(404, { error: "There's nothing here." });
  if (q.length < 3 || q.length > 300) return send(400, { error: "Ask a question of 3 to 300 characters." });
  // Vercel sets this header itself, so a visitor can't make one up. One IPv6 connection owns a whole /64, so that counts as one visitor.
  const from = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim(), ip = from.includes(":") ? from.split(":").slice(0, 4).join(":") : from;
  if (tooMany(`${ip} ${what}`)) return send(429, { error: "That's a lot of questions in a minute. Wait a moment, then ask again." });
  if (what === "answer" && tooMany(`${ip} day`, 80, 86_400_000)) return send(429, { error: "That's a day's worth of questions from one place. Search still works; answers are back tomorrow." });
  try {
    const found = await find(q);
    if (what === "search") return send(200, found, 86_400);
    const key = process.env.GROQ_API_KEY;
    if (!key) return send(503, { error: "off" });
    const { ix } = await start();
    return send(200, await answer(ix, q, found.sources, key), 30 * 86_400);
  } catch (e) {
    if (e instanceof Busy) return send(503, { error: "busy" });
    console.error(e);
    return send(500, { error: "Something went wrong on the server. Try again." });
  }
}
