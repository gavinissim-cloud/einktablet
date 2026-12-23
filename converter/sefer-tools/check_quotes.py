"""Every quote in text.txt must stand in one of the sefarim in src/, word for word and in order, inside one paragraph.
Run in the piece's folder: python3 check_quotes.py. A quote is what stands between "…" . Ends with an error if one isn't found, or if a quote mark can't be placed."""
import glob, json, re, sys
sys.path.insert(0, __file__.rsplit("/", 1)[0] if "/" in __file__ else ".")
from sources import flat
src = {f[4:-5]: [s for _, s in flat(json.load(open(f, encoding="utf8"))["text"])] for f in sorted(glob.glob("src/*.json"))}
assert src, "no sefarim in src/"
Q = re.compile(r'(?:(?<=[\s(\[])|(?<=^)|(?<=[\s(\[][והבלמשכד])(?=\"[א-ת]{2})|(?<=[\s(\[][והבלמשכד][והבלמשכד])(?=\"[א-ת]{2}))"([^"]+(?:"[א-ת][^"]*)*?)"(?=[\s,.:;?!)\]]|$)')
bad = n = lost = 0
for i, line in enumerate(open("text.txt", encoding="utf8").read().split("\n"), 1):
    for q in Q.findall(line):
        n += 1; where = [k for k, t in src.items() if any(q in p for p in t)]
        bad += not where; print(i, "|", q, "|", ", ".join(where) or "NOT FOUND")
    rest = Q.sub(" ", line)   # what is left may only be the mark inside an abbreviation, before its last letter
    for m in re.finditer(r'"', rest):
        if not (m.start() and "א" <= rest[m.start() - 1] <= "ת" and re.match(r'"[א-ת](?![א-ת])', rest[m.start():])):
            lost += 1; print(i, "| LOOK, a quote mark that isn't understood:", rest[max(0, m.start() - 25):m.start() + 25])
print(n, "quotes, NOT FOUND:", bad, "· marks not understood:", lost); sys.exit(bool(bad or lost))
