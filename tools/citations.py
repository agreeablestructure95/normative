"""Finds which RFC sections each collected answer cites, from its links and its wording.
Usage: citations.py ANSWERS.json OUT.json"""
import collections, html, json, re, sys

NUMBER = r"(\d{1,2}(?:\.\d{1,3}){0,5})"
LINK = re.compile(r"rfc-?(\d{3,5})(?:\.html|\.txt)?#(?:section|page)?-?" + NUMBER + r"\b", re.I)
RFC_FIRST = re.compile(r"RFC[ -]?(\d{3,5})[\]\)]?[,:;]?\s*(?:\(?\s*)?(?:sections?|sect?\.|§|#)\s*" + NUMBER, re.I)
SECTION_FIRST = re.compile(r"(?:sections?|sect?\.|§)\s*" + NUMBER + r"[^.;]{0,25}?\b(?:of|in|from)\s+(?:the\s+)?(?:\w+\s+){0,3}?\(?RFC[ -]?(\d{3,5})", re.I)

def cites(body):
    found = {(int(m[1]), m[2]) for m in LINK.finditer(body) if "#page" not in m[0]}
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", body)))
    found |= {(int(m[1]), m[2].rstrip(".")) for m in RFC_FIRST.finditer(text)}
    return found | {(int(m[2]), m[1].rstrip(".")) for m in SECTION_FIRST.finditer(text)}

if __name__ == "__main__":
    answers, mentions = json.load(open(sys.argv[1])), collections.Counter()
    for a in answers:
        a["cites"] = sorted(cites(a["body"]))
        mentions.update({int(x) for x in re.findall(r"rfc[ -]?(\d{3,5})", a["body"], re.I)})
    json.dump({"answers": answers, "mentions": mentions.most_common()}, open(sys.argv[2], "w"))
    print(sum(bool(a["cites"]) for a in answers), "answers cite a section;", len(mentions), "RFCs mentioned")
