// The model that turns a question into a vector: 8-bit, on the CPU, a few milliseconds.
import { readFileSync } from "node:fs";
import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-node";

type Encoded = { ids: number[]; attention_mask: number[]; token_type_ids?: number[] };
async function load(dir: string, threads: number) {
  const json = JSON.parse(readFileSync(`${dir}/tokenizer.json`, "utf8"));
  const session = await ort.InferenceSession.create(`${dir}/int8.onnx`, { intraOpNumThreads: threads, graphOptimizationLevel: "all" });
  return { tok: new Tokenizer(json, {}), session };
}

export class Embedder {
  private m: Awaited<ReturnType<typeof load>>;
  private constructor(m: Awaited<ReturnType<typeof load>>) { this.m = m; }
  static async load(dir: string, threads = 2) { return new Embedder(await load(dir, threads)); }
  async query(q: string): Promise<Float32Array> {
    const e = this.m.tok.encode(`Represent this sentence for searching relevant passages: ${q}`) as Encoded;
    const ids = e.ids.length > 384 ? [...e.ids.slice(0, 383), e.ids.at(-1)!] : e.ids;
    const row = (f: (id: number) => bigint) => new ort.Tensor("int64", BigInt64Array.from(ids, f), [1, ids.length]);
    const feed: Record<string, ort.Tensor> = { input_ids: row(BigInt), attention_mask: row(() => 1n) };
    if (this.m.session.inputNames.includes("token_type_ids")) feed.token_type_ids = row(() => 0n);
    const t = (await this.m.session.run(feed))[this.m.session.outputNames[0]], v = (t.data as Float32Array).slice(0, t.dims.at(-1)!);
    const k = Math.hypot(...v);
    return v.map((x) => x / k);
  }
}
