"""Downloads RFCs and splits them into numbered sections.  Usage: rfcs.py MENTIONS.json OUT_DIR"""
import concurrent.futures as cf, html, json, os, re, sys, urllib.request
import xml.etree.ElementTree as ET

NS = {"r": "https://www.rfc-editor.org/rfc-index"}

def catalogue(path):
    out = {}
    for e in ET.parse(path).getroot().findall("r:rfc-entry", NS):
        num = lambda tag: [int(d.text[3:]) for d in e.findall(f"r:{tag}/r:doc-id", NS) if d.text.startswith("RFC")]
        n = int(e.find("r:doc-id", NS).text[3:])
        out[n] = {"title": " ".join(e.find("r:title", NS).text.split()), "year": int(e.find("r:date/r:year", NS).text),
                  "month": e.find("r:date/r:month", NS).text, "status": e.find("r:current-status", NS).text,
                  "by": num("obsoleted-by"), "replaces": num("obsoletes"), "updated": num("updated-by")}
    return out

def current(cat, n, seen=()):
    """The RFCs in force today that replaced this one (itself, if nothing did)."""
    if n not in cat or n in seen: return []
    if not cat[n]["by"]: return [n]
    return sorted({c for b in cat[n]["by"] for c in current(cat, b, (*seen, n))})

def fetch(n, folder, kind="txt"):
    p = f"{folder}/rfc{n}.{kind}"
    if not os.path.exists(p):
        for attempt in range(3):
            try:
                with urllib.request.urlopen(f"https://www.rfc-editor.org/rfc/rfc{n}.{kind}", timeout=60) as r: data = r.read()
                open(p, "wb").write(data); break
            except Exception as e: err = e
        else: print("missing", n, err); return None
    return open(p, encoding="utf-8", errors="replace").read()

HEAD = re.compile(r"^ {0,3}(?:(?:Section|SECTION) )?(\d{1,2}(?:\.\d{1,3}){0,5})[.:)]?[ \t]+(\S.*)$")
APPX = re.compile(r"^ {0,3}(?:(?:Appendix|APPENDIX|Annex) ([A-Z])(?:[.:]| -|\s|$)\s*(.*)|([A-Z](?:\.\d{1,3}){1,4})\.?[ \t]+(\S.*))$")

def unpage(text):
    """Joins the pages of a paginated RFC, dropping the footers and running heads."""
    text = text.replace("\r", "").lstrip("\ufeff\n")
    if "\f" not in text: return text.split("\n")
    out = []
    for page in text.split("\f"):
        ls = page.strip("\n").split("\n")
        if ls and re.search(r"\[Page [\divxl]+\]\s*$", ls[-1]): ls.pop()
        if out and ls and re.match(r"^(RFC|Internet|Request|\S.*\d{4}\s*$)", ls[0]) and re.search(r"\d{4}\s*$|RFC \d+", ls[0]): ls = ls[1:]
        while ls and not ls[-1].strip(): ls.pop()
        while ls and not ls[0].strip(): ls = ls[1:]
        if not ls: continue
        # a page break in mid-paragraph is not a paragraph break
        joins = out and out[-1].strip() and not re.search(r"[.:;!?\"')]\s*$", out[-1]) and re.match(r"^ {2,}[a-z(]", ls[0])
        out += ls if joins or not out else ["", *ls]
    return out

def follows(prev, new):
    """Could section `new` come right after section `prev`?"""
    if prev is None: return new in ([1], [0])
    if len(new) > len(prev): return new[:len(prev)] == prev and all(x in (0, 1) for x in new[len(prev):]) and len(new) == len(prev) + 1
    k = len(new) - 1
    return new[:k] == prev[:k] and prev[k] < new[k] <= prev[k] + 2

MARK = re.compile(r'<span class="h\d">(.*?)</span>', re.S)

def marked(page):
    """Older RFCs are published as HTML with every heading tagged. Returns their sections."""
    if "class='newpage'" not in page and 'class="newpage"' not in page: return None
    page = page[page.index("<pre"):]
    def head(m):
        a = re.search(r'id="(section|appendix)-([\w.]+)"[^>]*>(.*?)</a>(.*)', m[1], re.S)
        if not a: return m[1]
        title = " ".join(re.sub(r"<[^>]+>", "", a[4]).split()).lstrip(".:)- ")
        return f"\x01{a[2]}\x02{title}"
    page = MARK.sub(head, page)
    page = re.sub(r"<hr class='noprint'/><!--NewPage-->", "\f", page)
    lines = unpage(html.unescape(re.sub(r"<[^>]+>", "", page)))
    at = [(i, *l[1:].split("\x02", 1)) for i, l in enumerate(lines) if l.startswith("\x01") and "\x02" in l]
    return cut(lines, at) if len(at) > 2 else None

def sections(text):
    lines = unpage(text)
    # the body starts after the contents page: the last place "1. Something" opens a run
    marks, prev, letter = [], None, None
    # RFCs from 2019 on put headings, and nothing else that is numbered, in the first column
    flush = sum(bool(re.match(r"^\d{1,2}\.  \S", l)) for l in lines) >= 4
    toc = re.compile(r"(\. ?){4,}|\s{3,}\d+\s*$|\.{3,}")
    for i, l in enumerate(lines):
        if toc.search(l) or (flush and l[:1] == " "): continue
        blank = i == 0 or not lines[i - 1].strip()
        m = HEAD.match(l)
        if m and blank and len(m[2]) < 90 and not re.search(r"[,;]$", m[2]):
            num = [int(x) for x in m[1].split(".")]
            if m[1].endswith(".0") and len(num) > 1: num = num[:-1]
            if follows(prev, num) or (num == [1] and prev and len(marks) < 400 and not body_since(lines, marks)):
                if num == [1] and prev: marks.clear()
                title = m[2].strip()
                n = lines[i + 1] if i + 1 < len(lines) else ""
                if n.strip() and re.match(r"^\s{3,}\S", n) and len(l) > 50 and len(n.strip()) < 50: title += " " + n.strip()
                marks.append((i, ".".join(map(str, num)), title)); prev = num
                continue
        m = APPX.match(l)
        if m and blank and marks:
            if m[1] and (letter is None and m[1] == "A" or letter and ord(m[1]) == ord(letter) + 1):
                letter = m[1]; marks.append((i, letter, (m[2] or "Appendix").strip(" .-")))
            elif m[3] and letter and m[3][0] == letter and len(m[4]) < 90: marks.append((i, m[3], m[4].strip()))
    return cut(lines, marks)

def cut(lines, marks):
    out = []
    front = lines[: marks[0][0]] if marks else lines
    ab = next((i for i, l in enumerate(front) if re.match(r"^\s*(Abstract|ABSTRACT)\s*$", l)), None)
    if ab is not None:
        end = next((i for i in range(ab + 1, len(front)) if re.match(r"^\S", front[i])), len(front))
        out.append(("abstract", "Abstract", front[ab + 1:end]))
    for (i, num, title), nxt in zip(marks, [*(m[0] for m in marks[1:]), len(lines)]):
        out.append((num, title, lines[i + 1:nxt]))
    return [(n, t, trim(b)) for sec in out for n, t, b in inner(*sec)]

def inner(num, title, body):
    """Splits off subsections whose headings carry no tag, as in RFC 1122."""
    if not num[:1].isdigit(): return [(num, title, body)]
    rx, out, start, want = re.compile(r"^\s{0,12}" + re.escape(num) + r"\.(\d{1,2})\.?\s{1,}([A-Z].{2,80})$"), [], 0, 1
    for i, l in enumerate(body):
        m = rx.match(l)
        if m and int(m[1]) == want and (i == 0 or not body[i - 1].strip()) and not re.search(r"(\. ?){4,}|\s{3,}\d+$", l):
            out.append((num, title, body[start:i])); num_, title, start, want = f"{num.rsplit('#')[0]}", m[2].strip(), i + 1, want + 1
            out[-1] = (*out[-1],); label = f"{num_}.{m[1]}"
            out.append(label)
    if not out: return [(num, title, body)]
    # pair each label with the text after it
    secs, cur = [], num
    for x in out:
        if isinstance(x, str): cur = x
        else: secs.append((cur, x[1], x[2]))
    return [*secs, (cur, title, body[start:])]

def body_since(lines, marks):
    """Has real text appeared since the numbering began? Not on a contents page."""
    return sum(len(l) for l in lines[marks[0][0]: marks[-1][0]] if re.match(r"^ {3,}[A-Z].{45,}", l)) > 400 if marks else False

def trim(b):
    while b and not b[0].strip(): b = b[1:]
    while b and not b[-1].strip(): b = b[:-1]
    return b

if __name__ == "__main__":
    want, folder = json.load(open(sys.argv[1])), sys.argv[2]
    cat = catalogue(f"{folder}/index.xml")
    keep = sorted({c for n in want for c in current(cat, n)})
    old = [n for n in want if n in cat and cat[n]["by"]]
    print(len(want), "mentioned ->", len(keep), "in force,", len(old), "replaced")
    with cf.ThreadPoolExecutor(12) as ex: texts = dict(zip(keep + old, ex.map(lambda n: fetch(n, folder), keep + old)))
    with cf.ThreadPoolExecutor(12) as ex: pages = dict(zip(keep + old, ex.map(lambda n: fetch(n, folder, "html"), keep + old)))
    doc = {}
    for n, t in texts.items():
        a, b = marked(pages[n]) if pages[n] else None, sections(t) if t else []
        doc[n] = a if a and len(a) >= len(b) * 0.7 else b
    json.dump({"cat": cat, "keep": keep, "sections": doc}, open(f"{folder}/sections.json", "w"))
    few = [n for n in keep if len(doc.get(n, [])) < 4]
    print("sections in force:", sum(len(doc[n]) for n in keep if n in doc), "| chars", sum(len("\n".join(b)) for n in keep if n in doc for _, _, b in doc[n]) // 1000, "k | RFCs with under 4 sections:", len(few), few[:40])
