"""Turns sections into search passages and Stack Exchange citations into a benchmark.
Usage: build.py RFC_DIR ANSWERS.json QUESTIONS.json OUT_DIR"""
import collections, hashlib, html, json, math, re, sys
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from rfcs import current

folder, answers, questions, out = sys.argv[1:]
D = json.load(open(f"{folder}/sections.json"))
cat = {int(k): v for k, v in D["cat"].items()}
secs = {int(k): [tuple(s) for s in v] for k, v in D["sections"].items()}
keep = [n for n in D["keep"] if secs.get(n)]
SKIP = re.compile(r"^(full copyright|copyright|status of th|authors?'?s?'? address|acknowledge?ments?|contributors|table of contents|index$|references$|(normative|informative|non-normative) references|intellectual property|iana considerations$|document history|change ?log|changes (from|since))", re.I)
WORDS = 210

def paragraphs(lines):
    cur = []
    for l in lines:
        if l.strip(): cur.append(l)
        elif cur: yield cur; cur = []
    if cur: yield cur

def passages(lines):
    """Paragraphs grouped to about WORDS words; a paragraph longer than that is split by line."""
    group, n = [], 0
    for p in paragraphs(lines):
        for part in ([p] if len(" ".join(p).split()) <= WORDS * 1.4 else [p[i:i + 22] for i in range(0, len(p), 22)]):
            w = len(" ".join(part).split())
            if group and n + w > WORDS * 1.25: yield group; group, n = [], 0
            group.append(part); n += w
    if group: yield group

chunks = []
for n in keep:
    names = {s[0]: s[1] for s in secs[n]}
    for num, title, lines in secs[n]:
        if SKIP.match(title): continue
        path = [names[p] for p in (".".join(num.split(".")[:i]) for i in range(1, num.count(".") + 1)) if p in names] if num[0].isdigit() else []
        for k, g in enumerate(passages(lines)):
            text = "\n\n".join("\n".join(p) for p in g)
            if len(re.findall(r"[A-Za-z]{3,}", text)) < 8: continue
            chunks.append({"rfc": n, "sec": num, "title": title, "path": path, "part": k, "text": text})
print(len(chunks), "passages,", sum(len(c["text"]) for c in chunks) // 1_000_000, "MB, from", len(keep), "RFCs")
json.dump(chunks, open(f"{out}/chunks.json", "w"))

# ----- citations, carried forward to the RFC in force ---------------------------------
norm = lambda t: re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()
bag = lambda lines: collections.Counter(re.findall(r"[a-z]{4,}", " ".join(lines).lower()))
df = collections.Counter()
for n in secs:
    for s in secs[n]: df.update(set(bag(s[2])))
total = sum(len(v) for v in secs.values())
def vec(lines):
    v = {w: (1 + math.log(c)) * math.log(total / df[w]) for w, c in bag(lines).items()}
    k = math.sqrt(sum(x * x for x in v.values())) or 1
    return {w: x / k for w, x in v.items()}
vecs = {}
def V(n, i):
    if (n, i) not in vecs: vecs[n, i] = vec(secs[n][i][2])
    return vecs[n, i]
def forward(n, sec):
    """The same section in today's RFC, matched by title and then by wording."""
    i = next((i for i, s in enumerate(secs.get(n, [])) if s[0] == sec), None)
    if i is None: return None, "missing"
    if n in keep: return (n, sec), "same"
    title, a, best = norm(secs[n][i][1]), V(n, i), (0, None)
    for m in current(cat, n):
        for j, s in enumerate(secs.get(m, [])):
            if SKIP.match(s[1]): continue
            b = V(m, j); x = sum(v * b.get(w, 0) for w, v in a.items()) + (0.35 if norm(s[1]) == title else 0)
            if x > best[0]: best = (x, (m, s[0]))
    return (best[1], "moved") if best[0] >= 0.5 else (None, "gone")

A, Q = json.load(open(answers))["answers"], json.load(open(questions))
gold, how, memo = collections.defaultdict(dict), collections.Counter(), {}
usable = {(c["rfc"], c["sec"]) for c in chunks}
for a in A:
    for n, sec in map(tuple, a["cites"]):
        if (n, sec) not in memo: memo[n, sec] = forward(n, sec)
        to, why = memo[n, sec]; how[why] += 1
        if to and to in usable and (a["accepted"] or a["score"] >= 1): gold[f"{a['site']}/{a['question']}"].setdefault(to, []).append(a["score"])
print("citations:", dict(how))
rows = []
for q, g in gold.items():
    if q not in Q or len(g) > 4: continue  # an answer citing many sections points at none of them
    h = int(hashlib.sha1(q.encode()).hexdigest(), 16) % 100
    rows.append({"id": q, "split": "test" if h < 30 else "dev" if h < 45 else "train", "title": html.unescape(Q[q]["title"]), "link": Q[q]["link"],
                 "body": " ".join(html.unescape(re.sub(r"<pre.*?</pre>|<[^>]+>", " ", Q[q]["body"], flags=re.S)).split())[:1200], "gold": sorted(map(list, g))})
print(len(rows), "questions", collections.Counter(r["split"] for r in rows), "| gold per question", round(sum(len(r["gold"]) for r in rows) / len(rows), 2))
json.dump(rows, open(f"{out}/questions.json", "w"), ensure_ascii=False)
json.dump({n: {k: cat[n][k] for k in ("title", "year", "month", "status", "replaces", "updated")} for n in keep}, open(f"{out}/rfcs.json", "w"))
json.dump({f"{a} {b}": v[0] for (a, b), v in memo.items() if v[1] == "moved"}, open(f"{out}/moved.json", "w"))
# every replaced RFC, and what took its place
json.dump({n: h for n in cat if cat[n]["by"] and (h := [m for m in current(cat, n) if m in keep])}, open(f"{out}/heirs.json", "w"))
