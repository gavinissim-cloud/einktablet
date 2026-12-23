"""Each line of the handwriting, how it was read, and the Hebrew written for it (a PDF).
Run in the piece's folder: python3 line_by_line.py 1 2 3 "Pages 1 to 3 line by line.pdf"    (page numbers, then the file)
pages/pN.jpg   the page, upright
lines/pN.txt   two rows for each line of handwriting: exactly what is written; then the Hebrew that goes into the piece.
               {…} yellow, please check · ⟦…⟧ blue, words added from a sefer · ¶ a new paragraph starts here. An empty second row is a single "-".
lines/pN.boxes.json   from lines.mjs, one box for each line
It also says whether the Hebrew is the same words as text.txt."""
import re,html,base64,io,sys,os,json,subprocess
from PIL import Image,ImageOps
HERE=os.path.dirname(os.path.abspath(__file__)); PAGES,OUT=[int(x) for x in sys.argv[1:-1]],sys.argv[-1]; assert PAGES and OUT.endswith(".pdf"),__doc__
def img(P,box):
    W,H=P.size; t,b,_,_=box; m=(b-t)*.22; c=P.crop((0,max(0,int((t-m)*H/1000)),W,min(H,int((b+m)*H/1000)))); k=1442/c.width
    c=c.resize((1442,max(1,round(c.height*k)))); f=io.BytesIO(); c.save(f,"JPEG",quality=88); return base64.b64encode(f.getvalue()).decode()
def mark(s): return re.sub(r"\{(.*?)\}",r"<mark>\1</mark>",re.sub(r"⟦(.*?)⟧",r"<ins>\1</ins>",html.escape(s.replace("¶",""),quote=False)))
W=r"\"?[\u05d0-\u05ea]+(?:['\"][\u05d0-\u05ea]+)*(?:'(?![a-z\u05d0-\u05ea]))?(?:\"(?![\u05d0-\u05ea]))?:?"
def en(s): return re.sub(W+"(?: "+W+")*",lambda m:f"<bdi dir=rtl>{m[0]}</bdi>",s)
count=lambda s:(len(re.findall("[\u05d0-\u05ea]",s)),len(re.findall("[A-Za-z]",s)))
def read(s,hebrew):   # hebrew: the page is; a line of an English page goes left to right even when most of its words are Hebrew
    a,b=count(s); hebrew=a>0 and (hebrew or b==0); s=re.sub(r"\{(.*?)\}",r"<mark>\1</mark>",html.escape(s,quote=False))
    return '<p class="en rtl" dir=rtl>'+s if hebrew else "<p class=en>"+"".join(p if p.startswith("<") else en(p) for p in re.split(r"(<[^>]*>)",s))
body,he="",[]
for n in PAGES:
    L=open(f"lines/p{n}.txt",encoding="utf8").read().strip("\n").split("\n"); assert len(L)%2==0,f"p{n}.txt: not two rows for each line"
    rows=list(zip(L[::2],L[1::2])); B=json.load(open(f"lines/p{n}.boxes.json")); assert len(B)==len(rows),f"page {n}: {len(rows)} lines typed, {len(B)} boxes: look at lines/p{n}.boxes.png and put the boxes right"
    P=ImageOps.exif_transpose(Image.open(f"pages/p{n}.jpg")).convert("RGB"); he+=[b for b in L[1::2] if b!="-"]
    a,b=count(" ".join(L[::2])); hebrew=a>b
    body+=f"<h2>Page {n}</h2>"+"".join(f'<section><b class=n>{k+1}</b><div><img src="data:image/jpeg;base64,{img(P,B[k])}">{read(a,hebrew)}</p><p class=he dir=rtl lang=he>{mark("" if b=="-" else b)}</p></div></section>' for k,(a,b) in enumerate(rows))
flat=lambda s:re.sub(r"\s+"," ",re.sub(r"[⟦⟧{}¶]","",s)).strip()
print("same words as text.txt:",flat(" ".join(he)) in flat(open("text.txt",encoding="utf8").read()) if os.path.exists("text.txt") else "no text.txt yet")
title=f"Page {PAGES[0]}" if len(PAGES)==1 else f"Pages {PAGES[0]} to {PAGES[-1]}"
open("lines/out.html","w",encoding="utf8").write(f'''<!doctype html><meta charset=utf-8><style>@page{{size:Letter;margin:10mm 12mm}}body{{margin:0;font:15px/1.45 Arial,"DejaVu Sans",sans-serif;color:#141a33}}h1{{font-size:21px;margin:0 0 4px}}.k{{margin:0 0 12px;font-size:13.5px;color:#444}}section{{display:grid;grid-template-columns:26px 1fr;border-top:1.5px solid #b9c6ea;padding:4px 0 4px;break-inside:avoid}}.n{{color:#1f3fc4;font-size:14px;padding-top:8px}}img{{display:block;width:100%}}p{{margin:0}}.en{{color:#555;font-size:13px;line-height:1.3;padding:1px 4px}}.rtl{{font-size:16px}}.he{{font:19px/1.35 Sefer,"Frank Ruehl CLM",serif;padding:1px 4px}}mark{{background:#ffe352;padding:0 2px;border-radius:3px}}ins{{text-decoration:none;background:#d6ecff;padding:0 2px;border-radius:3px}}h2{{font-size:18px;margin:14px 0 6px;break-after:avoid}}/*FONT*/</style><h1>{title}, line by line</h1><p class=k>Your handwriting, how I read it, and the Hebrew I wrote for it. <mark>Yellow</mark>: please check. <ins>Blue</ins>: added from the sefer.</p>{body}''')
subprocess.run(["timeout","90","node",HERE+"/pdf.mjs","lines/out.html",OUT],check=True); print(OUT)
