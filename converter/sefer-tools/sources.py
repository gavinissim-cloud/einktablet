"""The printed sefarim, from Sefaria's public files. Run in the piece's folder; they are kept in src/.
  python3 -I sources.py list "Bava Metzia"            what there is on it (any words of a sefer's name)
  python3 -I sources.py get g "json/…/merged.json"    keep one as src/g.json (several pairs are fine)
  python3 -I sources.py find g "ספינה.*נכסים" …       the paragraphs with these words (a regular expression over bare letters)
"""
import json, os, re, sys, urllib.parse as P, urllib.request as U
FILES = "https://storage.googleapis.com/sefaria-export/"
LIST = "https://storage.googleapis.com/storage/v1/b/sefaria-export/o?"

def clean(s): return re.sub(r"\s+", " ", re.sub(r"[\u0591-\u05bd\u05bf-\u05c7]", "", re.sub(r"<[^>]*>", "", s))).replace("״", '"').replace("׳", "'")
def bare(s): return re.sub(r"[^\u05d0-\u05ea ]", "", clean(s))
def flat(x, p=()):
    """Every paragraph with its place, counted from 1."""
    if isinstance(x, str): yield p, clean(x)
    elif isinstance(x, dict):
        for k, v in x.items(): yield from flat(v, p + (k,))
    elif isinstance(x, list):
        for i, v in enumerate(x): yield from flat(v, p + (i + 1,))
def daf(i): return f"{(i + 1) // 2}{'a' if i % 2 else 'b'}"   # only where the first number counts amudim: 34 is 17b

def listing(words):
    out, token = [], None
    while True:
        q = {"matchGlob": f"json/**/*{words}*/Hebrew/merged.json", "fields": "items(name),nextPageToken", "maxResults": "1000"}
        if token: q["pageToken"] = token
        r = json.load(U.urlopen(LIST + P.urlencode(q), timeout=60)); out += [i["name"] for i in r.get("items", [])]; token = r.get("nextPageToken")
        if not token: return out
def get(short, name):
    d = U.urlopen(FILES + P.quote(name), timeout=90).read(); t = json.loads(d); os.makedirs("src", exist_ok=True)
    open(f"src/{short}.json", "wb").write(d); print(short, len(d), t.get("heTitle"), t.get("sectionNames"))
def find(short, pattern, most=20, long=1500):
    print("=====", short, pattern); n = 0
    for p, s in flat(json.load(open(f"src/{short}.json", encoding="utf8"))["text"]):
        if re.search(pattern, bare(s)):
            n += 1; print("  ", p, daf(p[0]) if p and isinstance(p[0], int) else "", s[:long], "\n")
            if n >= most: print("   … there are more"); break
    if not n: print("   not found")

if __name__ == "__main__":
    what, a = (sys.argv[1:2] or [""])[0], sys.argv[2:]
    if what == "list" and a: [print(n) for w in a for n in listing(w)]
    elif what in ("get", "find") and a and len(a) % 2 == 0: [globals()[what](x, y) for x, y in zip(a[::2], a[1::2])]
    else: sys.exit(__doc__)
