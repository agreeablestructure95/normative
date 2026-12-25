// Splits text into search terms. Protocol names matter here, so "Cache-Control" is
// kept whole as well as in parts, and "404" and "TLS1.3" survive.
const STOP = new Set("a an and are as at be but by can do does for from has have how i if in into is it its me my not of on or so than that the their then there these they this to use used using was what when where which while who why will with you your am any been did don just should would could about vs".split(" "));

export function stem(w: string): string {
  if (w.length < 4 || /\d/.test(w)) return w;
  if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
  else if (/(ss|us|is)$/.test(w)) { /* keep */ }
  else if (/(sh|ch|x|ss|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s")) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ing")) w = undouble(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith("ed")) w = undouble(w.slice(0, -2));
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  if (w.length > 6) w = w.replace(/(ation|ator|at)$/, "");
  return w;
}
const undouble = (w: string) => (/([bdfgmnprt])\1$/.test(w) ? w.slice(0, -1) : w);

export function terms(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+(?:[-_.+][a-z0-9]+)*/g)) {
    const w = m[0], parts = w.split(/[-_.+]/);
    if (parts.length > 1) { out.push(w); for (const p of parts) if (p.length > 1 && !STOP.has(p)) out.push(stem(p)); }
    else if ((w.length > 1 || /\d/.test(w)) && !STOP.has(w)) out.push(stem(w));
  }
  return out;
}
