// Where to draw the line between "the RFCs cover this" and "they probably don't".
import { readFileSync } from "node:fs";
import { Index } from "../lib/index.ts";
import { Embedder } from "../lib/models.ts";
import { search } from "../lib/search.ts";
const here = (f: string) => new URL(f, import.meta.url).pathname, ix = new Index(here("../index")), e = await Embedder.load(here("../model"));
const best = async (q: string) => (await search(ix, e, q, { named: false }))[0].score;
const inside: number[] = [], outside: [number, string][] = [];
for (const q of JSON.parse(readFileSync(here("questions.json"), "utf8")).filter((q: { split: string }) => q.split === "dev")) inside.push(await best(q.title));
for (const q of JSON.parse(readFileSync(here("outside.json"), "utf8"))) outside.push([await best(q), q]);
inside.sort((a, b) => a - b);
console.log("inside percentiles", [1, 5, 10, 25, 50].map((p) => `${p}%: ${inside[Math.floor((inside.length * p) / 100)].toFixed(1)}`).join("  "));
for (const t of [27, 28, 29, 30, 31, 32]) console.log(t, "inside kept", (inside.filter((s) => s >= t).length / inside.length).toFixed(2), "outside caught", (outside.filter(([s]) => s < t).length / outside.length).toFixed(2));
console.log(outside.sort((a, b) => b[0] - a[0]).slice(0, 8).map(([s, q]) => `${s.toFixed(1)} ${q}`).join("\n"));
