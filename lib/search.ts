// Question in, RFC sections out. Every passage gets one score: how close its meaning is,
// how many of the question's words it has, and how much other RFCs rely on it.
import { Index, top, type Passage } from "./index.ts";
import type { Embedder } from "./models.ts";
import { terms } from "./words.ts";

export type Hit = { section: number; score: number; passages: Passage[] };
export type Options = { meaning?: boolean; words?: number; prior?: boolean; named?: boolean };

// "RFC 2616 section 14.9" or "RFC 7231": what the question names outright
export function named(q: string) {
  const rfcs = [...q.matchAll(/\brfc[\s-]?(\d{1,5})\b/gi)].map((m) => Number(m[1]));
  const sec = /(?:section|sect?\.|§)\s*([A-Z]?\d{0,2}(?:\.\d{1,3}){0,5})/i.exec(q)?.[1] || undefined;
  return { rfcs: [...new Set(rfcs)], sec };
}

export async function search(ix: Index, embed: Embedder, q: string, o: Options = {}, vector?: Float32Array): Promise<Hit[]> {
  const { meaning = true, words = ix.meta.words, prior = true } = o, score = new Float32Array(ix.size);
  if (meaning) { const c = ix.cosine(vector ?? (await embed.query(q))); for (let i = 0; i < score.length; i++) score[i] = c[i] * ix.meta.tau; }
  if (words) { const s = ix.bm25(q), hi = s.reduce((a, b) => Math.max(a, b), 1e-6); for (let i = 0; i < score.length; i++) score[i] += (words * s[i]) / hi; }
  if (prior) for (let i = 0; i < score.length; i++) score[i] += ix.prior[i];
  const hits = new Map<number, Hit>(), { rfcs, sec } = named(q);
  if (o.named !== false) {
    // a section named by number comes first, in its current form if it has been replaced
    for (const n of rfcs) if (sec) {
      const to = ix.find(n, sec) !== undefined ? ([n, sec] as const) : ix.meta.moved[`${n} ${sec}`], s = to && ix.find(to[0], to[1]);
      if (s !== undefined && !hits.has(s)) hits.set(s, { section: s, score: Infinity, passages: ix.passagesOf(s).slice(0, 2).map((i) => ix.passage(i)) });
    }
    // an RFC named without a section: look there first
    if (rfcs.length && !sec) { const near = new Set(rfcs.flatMap((n) => ix.meta.heirs[n] ?? [n])); for (let i = 0; i < score.length; i++) if (near.has(ix.meta.sections[ix.meta.of[i]][0])) score[i] += 4; }
  }
  // "What does RFC 2616 section 14.9 say today?" asks for that section and nothing else
  if (hits.size && terms(q.replace(/rfc[\s-]?\d+|(?:section|sect?\.|§)\s*[\w.]+/gi, "")).length < 4) {
    const only = [...hits.keys()].map((s) => ix.section(s));
    for (let i = 0; i < score.length; i++) { const s = ix.section(ix.meta.of[i]); if (!only.some((o) => o.rfc === s.rfc && s.sec.startsWith(`${o.sec}.`))) score[i] = 0; }
  }
  for (const i of top(score, 100)) {
    const s = ix.meta.of[i], h = hits.get(s);
    if (!h) hits.set(s, { section: s, score: score[i], passages: [ix.passage(i)] });
    else if (h.passages.length < 3 && !h.passages.some((p) => p.id === i)) h.passages.push(ix.passage(i));
  }
  return [...hits.values()];
}
