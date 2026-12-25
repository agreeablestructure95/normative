"""How much the RFCs rely on each RFC and section, from the citations in their own text.
Writes rank.json, and contexts.json: sentences that cite a section, for training.
Usage: graph.py RFC_DIR WORK_DIR"""
import collections, json, math, re, sys
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from rfcs import current

folder, work = sys.argv[1:]
D = json.load(open(f"{folder}/sections.json"))
cat = {int(k): v for k, v in D["cat"].items()}; keep = set(D["keep"])
moved = {tuple(k.split()): tuple(v) for k, v in json.load(open(f"{work}/moved.json")).items()}
have = {(c["rfc"], c["sec"]) for c in json.load(open(f"{work}/chunks.json"))}
S = r"(\d{1,2}(?:\.\d{1,3}){0,5}|[A-Z](?:\.\d{1,2}){1,3})"
CITE = [re.compile(r"\bSections?\s+" + S + r"\s+(?:of|in)\s+(?:the\s+)?\[?RFC\s?(\d{3,5})\]?"), re.compile(r"\[?RFC\s?(\d{3,5})\]?,?\s*\(?(?:Section|Sec\.)\s+" + S)]
edges, secs, ctx = collections.defaultdict(collections.Counter), collections.Counter(), []

def land(n, sec):
    if (n, sec) in have: return n, sec
    return moved.get((str(n), sec))

for key, sections in D["sections"].items():
    n = int(key)
    if n not in keep: continue
    for num, title, lines in sections:
        text = re.sub(r"\s+", " ", " ".join(lines)).replace("- ", "-")
        for m in re.finditer(r"\bRFC\s?(\d{3,5})\b", text):
            for c in current(cat, int(m[1])):
                if c in keep and c != n: edges[n][c] += 1
        for s in re.split(r"(?<=[.;:])\s+(?=[A-Z])", text):
            for i, rx in enumerate(CITE):
                for m in rx.finditer(s):
                    to = land(int(m[2 - i]), m[1 + i])
                    if not to or to[0] == n: continue
                    secs[f"{to[0]} {to[1]}"] += 1
                    q = re.sub(r"\s*[\[(]?(?:see |as (?:defined|described|specified) in )?$", "", s.replace(m[0], "").strip())
                    if 40 < len(q) < 260 and not re.search(r"\|.*\||\.{4}|={4}|-{4}", q): ctx.append([q, list(to)])
rank = {n: 1 / len(keep) for n in keep}
for _ in range(60):
    new = dict.fromkeys(keep, 0.15 / len(keep)); lost = 0
    for n in keep:
        t = sum(math.sqrt(w) for w in edges[n].values())
        if not t: lost += rank[n]; continue
        for c, w in edges[n].items(): new[c] += 0.85 * rank[n] * math.sqrt(w) / t
    rank = {n: v + 0.85 * lost / len(keep) for n, v in new.items()}
json.dump({"rfc": rank, "section": secs}, open(f"{work}/rank.json", "w")); json.dump(ctx, open(f"{work}/contexts.json", "w"))
print("top:", [(n, cat[n]["title"][:28], round(v * 100, 2)) for n, v in sorted(rank.items(), key=lambda x: -x[1])[:14]])
print("sections:", secs.most_common(12), "| contexts", len(ctx)); print(ctx[5], ctx[500])
