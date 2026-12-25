"""Collects Stack Exchange answers that cite an RFC section. Those citations, made by people
answering real questions, are what search is measured against.  Usage: questions.py OUT.json"""
import collections, gzip, html, json, re, sys, time, urllib.parse, urllib.request

API = "https://api.stackexchange.com/2.3"
SITES = ["stackoverflow", "security", "serverfault", "networkengineering", "superuser", "webmasters", "softwareengineering"]
QUERIES = ['"RFC" section', "rfc 2616 section", "rfc 7231 section", "rfc 9110 section", "rfc 3986 section", "rfc 6749 section", "rfc 7519 section", "rfc 6455 section",
           "rfc 5321 section", "rfc 5322 section", "rfc 1035 section", "rfc 793 section", "rfc 8446 section", "rfc 5246 section", "rfc 6265 section", "rfc 7230 section",
           "rfc 7234 section", "rfc 7540 section", "rfc 8259 section", "rfc 5280 section", "tools.ietf.org/html/rfc", "rfc-editor.org/rfc", "datatracker.ietf.org/doc/html/rfc"]
left = 300

def get(path, **q):
    global left
    url = f"{API}/{path}?{urllib.parse.urlencode(q)}"
    for wait in (0, 5, 20):
        time.sleep(wait + 0.15)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept-Encoding": "gzip"}), timeout=40) as r:
                d = json.loads(gzip.decompress(r.read()))
            left = d.get("quota_remaining", left)
            time.sleep(d.get("backoff", 0))
            return d
        except urllib.error.HTTPError as e:
            print(e.code, e.read()[:200], file=sys.stderr)
    return {"items": []}

ids = collections.defaultdict(set)
for site in SITES:
    for q in QUERIES if site == "stackoverflow" else QUERIES[:1] + QUERIES[-3:]:
        for page in range(1, 6 if site == "stackoverflow" else 4):
            if left < 60: break
            d = get("search/excerpts", site=site, q=q, order="desc", sort="votes", page=page, pagesize=100)
            for i in d["items"]:
                if i["item_type"] == "answer": ids[site].add(i["answer_id"])
            if not d.get("has_more"): break
    print(site, len(ids[site]), "answers, quota", left, flush=True)

out = []
for site, a in ids.items():
    a = sorted(a)
    for k in range(0, len(a), 100):
        if left < 3: break
        d = get(f"answers/{';'.join(map(str, a[k:k+100]))}", site=site, pagesize=100, filter="!nNPvSNdWme")  # with bodies
        out += [{"site": site, "answer": i["answer_id"], "question": i["question_id"], "score": i["score"], "accepted": i.get("is_accepted", False), "body": i.get("body", "")} for i in d["items"]]
json.dump(out, open(sys.argv[1], "w"))
print(len(out), "bodies", sum(bool(o["body"]) for o in out), "with text, quota", left)
