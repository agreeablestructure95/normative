// The search index: passages, a BM25 inverted index and 8-bit vectors, in flat files
// that load in one read each.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { terms } from "./words.ts";

export type Doc = { title: string; year: number; month: string; status: string; replaces: number[]; updated: number[] };
export type Section = { rfc: number; sec: string; title: string; path: string[] };
export type Passage = Section & { id: number; section: number; text: string };
type Meta = { docs: Record<string, Doc>; sections: [number, string, string, string[]][]; of: number[]; offsets: number[]; moved: Record<string, [number, string]>; heirs: Record<string, number[]>; dims: number; scale: number; tau: number; words: number };

export class Index {
  readonly meta: Meta;
  private text: Buffer; private vectors: Int8Array;
  private vocab: Map<string, number>; private at: Uint32Array; private docs: Uint32Array; private tf: Uint8Array;
  private len: Uint16Array; private avg: number;
  readonly prior: Float32Array; // how much other RFCs rely on this one, learned weight included
  private bySection = new Map<string, number>();
  readonly first: number[] = [];

  constructor(dir: string) {
    const gz = (f: string) => gunzipSync(readFileSync(`${dir}/${f}.gz`));
    const buf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    this.meta = JSON.parse(gz("meta.json").toString());
    this.text = gz("text.txt");
    this.vectors = new Int8Array(buf(readFileSync(`${dir}/vectors.i8`)));
    this.vocab = new Map(gz("vocab.txt").toString().split("\n").map((w, i) => [w, i]));
    this.at = new Uint32Array(buf(gz("at.u32")));
    this.docs = new Uint32Array(buf(gz("docs.u32")));
    this.tf = new Uint8Array(buf(gz("tf.u8")));
    this.len = new Uint16Array(buf(gz("len.u16")));
    this.prior = new Float32Array(buf(gz("prior.f32")));
    this.avg = this.len.reduce((a, b) => a + b, 0) / this.len.length;
    this.meta.sections.forEach(([rfc, sec], i) => this.bySection.set(`${rfc} ${sec}`, i));
    this.meta.of.forEach((s, i) => { this.first[s] ??= i; });
  }

  get size() { return this.meta.of.length; }
  section(i: number): Section { const [rfc, sec, title, path] = this.meta.sections[i]; return { rfc, sec, title, path }; }
  find(rfc: number, sec: string) { return this.bySection.get(`${rfc} ${sec}`); }
  passage(id: number): Passage {
    const section = this.meta.of[id];
    return { id, section, ...this.section(section), text: this.text.toString("utf8", this.meta.offsets[id], this.meta.offsets[id + 1]) };
  }
  passagesOf(section: number): number[] {
    const out = [];
    for (let i = this.first[section]; this.meta.of[i] === section; i++) out.push(i);
    return out;
  }

  bm25(query: string, k1 = 1.1, b = 0.55): Float32Array {
    const score = new Float32Array(this.size), N = this.size;
    for (const w of new Set(terms(query))) {
      const t = this.vocab.get(w);
      if (t === undefined) continue;
      const from = this.at[t], to = this.at[t + 1], idf = Math.log(1 + (N - (to - from) + 0.5) / (to - from + 0.5));
      for (let i = from; i < to; i++) {
        const d = this.docs[i], f = this.tf[i];
        score[d] += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * this.len[d]) / this.avg));
      }
    }
    return score;
  }

  cosine(q: Float32Array): Float32Array {
    const { dims, scale } = this.meta, v = this.vectors, out = new Float32Array(this.size), n = this.size;
    for (let i = 0, p = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < dims; j += 4, p += 4) s += v[p] * q[j] + v[p + 1] * q[j + 1] + v[p + 2] * q[j + 2] + v[p + 3] * q[j + 3];
      out[i] = s / scale;
    }
    return out;
  }
}

export function top(score: Float32Array, k: number): number[] {
  // a small sorted buffer beats sorting 40,000 scores
  const ids: number[] = [];
  let floor = -Infinity;
  for (let i = 0; i < score.length; i++) {
    const s = score[i];
    if (s <= floor && ids.length === k) continue;
    if (s === 0) continue;
    let lo = 0, hi = ids.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (score[ids[m]] >= s) lo = m + 1; else hi = m; }
    ids.splice(lo, 0, i);
    if (ids.length > k) ids.pop();
    if (ids.length === k) floor = score[ids[k - 1]];
  }
  return ids;
}
