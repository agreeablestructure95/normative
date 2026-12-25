// Measures search on real questions whose answers cite an RFC section.
//   node eval/search.ts dev|test [--sweep]
import { readFileSync, writeFileSync } from "node:fs";
import { Index } from "../lib/index.ts";
import { Embedder } from "../lib/models.ts";
import { search, type Options } from "../lib/search.ts";

const [split] = process.argv.slice(2), here = (f: string) => new URL(f, import.meta.url).pathname;
type Q = { id: string; split: string; title: string; gold: [number, string][] };
const qs = (JSON.parse(readFileSync(here("questions.json"), "utf8")) as Q[]).filter((q) => q.split === split);
const ix = new Index(here("../index")), tuned = await Embedder.load(here("../model")), base = process.env.BASE_MODEL ? await Embedder.load(process.env.BASE_MODEL) : undefined;
const vectors = async (m: Embedder) => { const v = new Map<string, Float32Array>(); for (const q of qs) v.set(q.id, await m.query(q.title)); return v; };
const vt = await vectors(tuned), vb = base && (await vectors(base));

// a hit is the cited section or a subsection of it
const right = (q: Q, s: number) => { const { rfc, sec } = ix.section(s); return q.gold.some(([r, g]) => r === rfc && (g === sec || sec.startsWith(`${g}.`))); };
async function measure(o: Options, vec = vt) {
  const ranks: number[] = [], t = performance.now();
  let rfc = 0;
  for (const q of qs) {
    const hits = await search(ix, tuned, q.title, o, vec.get(q.id));
    ranks.push(hits.slice(0, 20).findIndex((h) => right(q, h.section)) + 1);
    if (hits.slice(0, 5).some((h) => q.gold.some(([r]) => r === ix.section(h.section).rfc))) rfc++;
  }
  const at = (k: number) => +(ranks.filter((r) => r && r <= k).length / qs.length).toFixed(3);
  // 95% interval for the top-5 figure, by resampling questions
  let seed = 1;
  const random = () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const boot = Array.from({ length: 2000 }, () => { let n = 0; for (let i = 0; i < ranks.length; i++) { const r = ranks[Math.floor(random() * ranks.length)]; if (r && r <= 5) n++; } return n / ranks.length; }).sort((a, b) => a - b);
  return { at1: at(1), at5: at(5), at10: at(10), at20: at(20), mrr: +(ranks.reduce((a, r) => a + (r && r <= 10 ? 1 / r : 0), 0) / qs.length).toFixed(3), rfc5: +(rfc / qs.length).toFixed(3), ci5: [+boot[50].toFixed(3), +boot[1949].toFixed(3)], ms: Math.round((performance.now() - t) / qs.length) };
}
console.log(`${split}: ${qs.length} questions`);
if (process.argv.includes("--sweep")) for (const words of [0, 1, 2, 3, 4, 6, 8]) console.log("words", words, JSON.stringify(await measure({ words })));
else {
  const out: Record<string, unknown> = { questions: qs.length }, add = async (n: string, o: Options, v = vt) => { const r = await measure(o, v); out[n] = r; console.log(n.padEnd(34), JSON.stringify(r)); };
  await add("Word search (BM25)", { meaning: false, words: 1, prior: false, named: false });
  if (vb) { await add("Off-the-shelf embeddings", { words: 0, prior: false, named: false }, vb); }
  await add("Fine-tuned embeddings", { words: 0, prior: false, named: false });
  await add("and how much RFCs cite it", { words: 0, named: false });
  await add("and word search", { named: false });
  await add("Everything", {});
  writeFileSync(here(`search-${split}.json`), JSON.stringify(out, null, 1) + "\n");
}
