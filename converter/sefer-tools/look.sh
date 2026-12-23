#!/bin/bash
# bash look.sh out.docx — makes the PDF, checks the Word file, and puts the pages two by two in look-0.png, look-1.png … (run in the piece's folder)
set -e
f="$1"; n="${f%.docx}"; timeout 90 soffice --headless --convert-to pdf --outdir "$(dirname "$f")" "$f" >/dev/null 2>&1; pdfinfo "$n.pdf" | grep Pages
v=$(ls /root/.claude/skills/synced/*/docx/scripts/office/validate.py 2>/dev/null | head -1); if [ -n "$v" ]; then python3 "$v" "$f"; else echo "no validator here: not validated"; fi
python3 - "$n.pdf" <<'E'
import glob,os,subprocess,sys,tempfile
from PIL import Image
for f in glob.glob("look-*.png"): os.remove(f)
with tempfile.TemporaryDirectory() as d:
    subprocess.run(["pdftoppm","-r","120","-png",sys.argv[1],d+"/p"],check=True); a=[Image.open(f).convert("RGB") for f in sorted(glob.glob(d+"/p*.png"))]
for n in range(0,len(a),2):
    o=Image.new("RGB",(a[0].width*2+10,a[0].height),"#88f")
    for i,x in enumerate(a[n:n+2]): o.paste(x,(i*(a[0].width+10),0))
    o.save(f"look-{n//2}.png"); print(f"look-{n//2}.png")
E
