// Asks the deployed site real questions and checks what comes back.
//   node eval/answers.ts https://SITE [HOW_MANY]
// Automatic checks only: whether it answered, whether it cited a section a person cited,
// how many quotes failed, and whether it declines questions the RFCs don't cover.
import { readFileSync, writeFileSync } from "node:fs";
const [site, many = "40"] = process.argv.slice(2), read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
type Q = { id: string; split: string; title: string; gold: [number, string][] };
const test = (read("questions.json") as Q[]).filter((q) => q.split === "test").sort((a, b) => (a.id < b.id ? -1 : 1)), step = Math.floor(test.length / Number(many));
const picked = test.filter((_, i) => i % step === 0).slice(0, Number(many)), outside = (read("outside.json") as string[]).slice(0, Math.ceil(Number(many) / 2));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ask(q: string) {
  for (let t = 0; t < 4; t++) {
    const get = (p: string) => fetch(`${site}/api/${p}?q=${encodeURIComponent(q)}`), f = await get("search"), a = await get("answer");
    if (a.ok && f.ok) return { found: await f.json(), answer: await a.json() };
    await wait(30_000); // the free plan's limit is per minute
  }
  return null;
}
const rows: Record<string, unknown>[] = [];
let answered = 0, onGold = 0, foundGold = 0, claims = 0, dropped = 0, declined = 0, asked = 0, off = 0;
for (const q of picked) {
  const r = await ask(q.title);
  if (!r) { console.log("no answer from the service:", q.title); continue; }
  const ok = (s: { rfc: number; sec: string }) => q.gold.some(([n, g]) => n === s.rfc && (g === s.sec || s.sec.startsWith(`${g}.`)));
  const cited = r.answer.claims.map((c: { source: number }) => r.found.sources[c.source - 1]), found = r.found.sources.some(ok), hit = cited.some(ok);
  asked++; answered += +r.answer.covered; foundGold += +found; onGold += +hit; claims += r.answer.claims.length; dropped += r.answer.dropped;
  rows.push({ q: q.title, link: `https://${q.id}`, covered: r.answer.covered, found, hit, dropped: r.answer.dropped, claims: r.answer.claims.map((c: { text: string; quote: string }) => [c.text, c.quote]) });
  await wait(9000);
}
for (const q of outside) { const r = await ask(q); if (r) { off++; declined += +!r.answer.covered; rows.push({ q, outside: true, covered: r.answer.covered }); } await wait(9000); }
const sum = { asked, answered, foundGold, citedGold: onGold, claims, quotesNotFound: dropped, outside: off, declined };
console.log(sum); writeFileSync(new URL("answers.json", import.meta.url), JSON.stringify({ date: new Date().toISOString().slice(0, 10), ...sum, rows }, null, 1));
