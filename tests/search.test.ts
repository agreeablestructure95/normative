import { describe, expect, it } from "vitest";
import { Index, top } from "../lib/index.ts";
import { sources } from "../lib/answer.ts";
import { named, search } from "../lib/search.ts";
import { stem, terms } from "../lib/words.ts";
import type { Embedder } from "../lib/models.ts";

const ix = new Index(new URL("../index", import.meta.url).pathname);
const find = async (q: string) => (await search(ix, null as unknown as Embedder, q, { meaning: false, words: 1 })).map((h) => ix.section(h.section));

describe("words", () => {
  it("keep protocol names whole and in parts", () => expect(terms("Is Cache-Control: s-maxage=5 cached in HTTP/1.1?")).toEqual(["cache-control", "cach", "control", "s-maxage", "maxag", "5", "cach", "http", "1.1"]));
  it("bring word forms together", () => { expect(new Set(["caching", "cached", "caches", "cache"].map(stem)).size).toBe(1); expect(stem("tls")).toBe("tls"); expect(stem("address")).toBe("address"); });
});
describe("index", () => {
  it("hands back a section's own text", () => {
    const s = ix.find(9110, "9.3.1")!;
    expect(ix.section(s)).toMatchObject({ title: "GET", rfc: 9110 });
    expect(ix.passagesOf(s).map((i) => ix.passage(i).text).join(" ").replace(/\s+/g, " ")).toContain("content received in a GET request has no generally defined semantics");
  });
  it("top returns the highest scores in order", () => { const s = Float32Array.from({ length: 500 }, (_, i) => ((i * 7919) % 503) + 1); expect(top(s, 9).map((i) => s[i])).toEqual([...s].sort((a, b) => b - a).slice(0, 9)); });
});
describe("replaced RFCs", () => {
  it("read a named section", () => { expect(named("what does RFC 2616, section 14.9 say?")).toEqual({ rfcs: [2616], sec: "14.9" }); expect(named("is rfc7231 current")).toEqual({ rfcs: [7231], sec: undefined }); });
  it("lead to the section in force", async () => { const hits = await find("What does RFC 2616 section 14.9 say today?"); expect(hits[0]).toMatchObject({ rfc: 9111, sec: "5.2" }); expect(hits.every((h) => h.rfc === 9111 && h.sec.startsWith("5.2"))).toBe(true); });
  it("are never in the results", async () => { for (const q of ["HTTP caching", "TLS handshake", "mail header folding"]) for (const h of await find(q)) expect(ix.meta.heirs[h.rfc]).toBeUndefined(); });
});
it("sources stay within the model's budget", async () => {
  const hits = await search(ix, null as unknown as Embedder, "cookie domain attribute", { meaning: false, words: 1 }), s = sources(ix, hits);
  expect(s.length).toBeGreaterThan(2);
  expect(s.reduce((n, x) => n + x.text.length, 0)).toBeLessThan(13000);
  expect(s.map((x) => x.n)).toEqual(s.map((_, i) => i + 1));
});
