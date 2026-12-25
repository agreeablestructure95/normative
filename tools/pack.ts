// Packs passages and vectors into the files lib/index.ts reads.
//   node tools/pack.ts WORK_DIR VECTORS.npy SCALES.json OUT_DIR
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { terms } from "../lib/words.ts";

const [work, npy, scales, out] = process.argv.slice(2);
type Chunk = { rfc: number; sec: string; title: string; path: string[]; part: number; text: string };
const json = (f: string) => JSON.parse(readFileSync(`${work}/${f}.json`, "utf8"));
const chunks: Chunk[] = json("chunks"), docs = json("rfcs"), moved = json("moved"), heirs = json("heirs"), rank = json("rank");
const S = JSON.parse(readFileSync(scales, "utf8")) as { w: number[]; tau: number; mean: number[]; std: number[]; words?: number };
mkdirSync(out, { recursive: true });
const gz = (f: string, b: Buffer | string) => writeFileSync(`${out}/${f}.gz`, gzipSync(b, { level: 9 }));
const raw = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

const sections: unknown[] = [], of: number[] = [], offsets = [0], texts: Buffer[] = [];
let last = "";
for (const c of chunks) {
  const key = `${c.rfc} ${c.sec}`;
  if (key !== last) { sections.push([c.rfc, c.sec, c.title, c.path]); last = key; }
  of.push(sections.length - 1);
  // drop the indent shared by every line; the page adds its own
  const lines = c.text.split("\n"), indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.search(/\S/)));
  const b = Buffer.from(lines.map((l) => l.slice(indent)).join("\n"));
  texts.push(b); offsets.push(offsets.at(-1)! + b.length);
}
gz("text.txt", Buffer.concat(texts));

const post = new Map<string, [number, number][]>(), len = new Uint16Array(chunks.length);
chunks.forEach((c, d) => {
  const f = new Map<string, number>(), add = (t: string, w: number) => { for (const x of terms(t)) f.set(x, (f.get(x) ?? 0) + w); };
  add(c.title, 3); add(c.path.join(" "), 1); add(docs[c.rfc].title, 1); add(`rfc${c.rfc} rfc ${c.rfc}`, 1); add(c.text, 1);
  let n = 0;
  for (const [w, k] of f) { n += k; (post.get(w) ?? post.set(w, []).get(w)!).push([d, Math.min(255, k)]); }
  len[d] = Math.min(65535, n);
});
const vocab = [...post.keys()].sort(), at = new Uint32Array(vocab.length + 1), total = [...post.values()].reduce((a, p) => a + p.length, 0);
const ds = new Uint32Array(total), tf = new Uint8Array(total);
let p = 0;
vocab.forEach((w, i) => { at[i] = p; for (const [d, k] of post.get(w)!) { ds[p] = d; tf[p++] = k; } });
at[vocab.length] = p;
gz("vocab.txt", vocab.join("\n")); gz("at.u32", raw(at)); gz("docs.u32", raw(ds)); gz("tf.u8", raw(tf)); gz("len.u16", raw(len));

const file = readFileSync(npy), head = file.readUInt16LE(8), shape = /shape': \((\d+), (\d+)\)/.exec(file.toString("latin1", 10, 10 + head))!;
const dims = Number(shape[2]), body = file.subarray(10 + head), v = new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
if (Number(shape[1]) !== chunks.length) throw new Error("vectors and passages differ in number");
const size = Float32Array.from(v.filter((_, i) => i % 97 === 0), Math.abs).sort(), scale = 127 / (size[Math.floor(size.length * 0.9995)] || 1);
writeFileSync(`${out}/vectors.i8`, raw(Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * scale))))));
// the same features, scaled the same way, as in tools/train.py
gz("prior.f32", raw(Float32Array.from(chunks, (c) => {
  const f = [Math.log(rank.rfc[c.rfc] ?? 1e-4), Math.log1p(rank.section[`${c.rfc} ${c.sec}`] ?? 0), c.part === 0 ? 1 : 0];
  return f.reduce((a, x, i) => a + (S.w[i] * (x - S.mean[i])) / S.std[i], 0);
})));
gz("meta.json", JSON.stringify({ docs, sections, of, offsets, moved, heirs, dims, scale, tau: S.tau, words: S.words ?? 0 }));
console.log(`${chunks.length} passages, ${sections.length} sections, ${vocab.length} terms, ${dims} dims`);
