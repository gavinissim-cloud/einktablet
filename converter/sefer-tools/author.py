"""The piece with red numbers and the questions for its author at the foot of each page (author.docx).
Run in the piece's folder, after build.mjs works: python3 author.py
notes.json: [["words the number goes after (once in the whole of text.txt)", "the question, with Hebrew in {braces}"], …] in the order of the text.
Word's own footnotes are not used: LibreOffice loses them in two columns. The pages are broken here and each page has its own footer."""
import re,os,json,zipfile,subprocess,html,base64
from PIL import ImageFont
HERE=os.path.dirname(os.path.abspath(__file__)); N=json.load(open("notes.json",encoding="utf8")); M="†"   # M: the ruler gives it about the room of a small number
os.makedirs("author",exist_ok=True)
js=open(HERE+"/../claude/sefer-font.js",encoding="utf8").read()
b=re.search(r'square\s*=\s*["\'`]([^"\'`]+)',js)[1]; open("author/sq.ttf","wb").write(base64.b64decode(b.split(",")[-1]))
HE=ImageFont.truetype("author/sq.ttf",1000); EN=ImageFont.truetype(subprocess.run(["fc-match","-f","%{file}","Liberation Serif"],capture_output=True,text=True).stdout,1000)
LINE,GAP,COL,FULL,HIGH=312,130,3619,7638,10920
# 1. the marks go into the text, so that the ruler leaves room for them
t=open("text.txt",encoding="utf8").read(); last=-1; assert M not in t
for w,_ in N:
    assert t.count(w)==1,(w,t.count(w)); i=t.index(w)+len(w); assert i>last,w; last=i
    if w[-1]==")": i-=1            # moved behind the bracket again below
    elif t[i:i+1] in ",.": i+=1
    t=t[:i]+M+t[i:]
open("author/text.txt","w",encoding="utf8").write(t); subprocess.run(["timeout","90","node",HERE+"/build.mjs","author/text.txt","author/out.docx"],check=True)
z=zipfile.ZipFile("author/out.docx"); F={n:z.read(n) for n in z.namelist() if not n.endswith("/")}; z.close(); d=F["word/document.xml"].decode()
# 2. the marks become numbers
k=[0]; num=lambda i:f'<w:r><w:rPr><w:rStyle w:val="NoteNumber"/></w:rPr><w:t>{i}</w:t></w:r>'
def ref(m):
    a,b=m[2].split(M,1); assert M not in b; k[0]+=1
    if b[:1]==")": a+=")"; b=b[1:]
    r=lambda x:f'<w:r>{m[1] or ""}<w:t xml:space="preserve">{x}</w:t></w:r>' if x else ""
    return r(a)+num(k[0])+r(b)
d=re.sub(r'<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t xml:space="preserve">([^<]*'+M+r'[^<]*)</w:t></w:r>',ref,d); assert k[0]==len(N) and M not in d
# 3. the paragraphs, as lines
P=[]
for m in re.finditer(r'<w:p><w:pPr>(<w:pStyle w:val="Body"/>.*?)</w:pPr>(.*?)</w:p>',d): P.append((re.sub(r'<w:sectPr>.*?</w:sectPr>|<w:spacing [^>]*/>','',m[1]),m[2].split('<w:r><w:br/></w:r>')))
notesin=lambda s:[int(x) for x in re.findall(r'NoteNumber"/></w:rPr><w:t>(\d+)<',s)]
def noteLines(s):
    words=re.sub("[{}]","",s).split(" "); n,x=1,150; width=lambda w:sum((HE if "\u05d0"<=c<="\u05ea" else EN).getlength(c) for c in w)/1000*190
    for w in words:
        if x+width(w)>FULL-200-60: n+=1; x=0
        x+=width(w)+50
    return n
block=lambda ns:(sum(noteLines(N[i-1][1])*235+40 for i in ns)+260) if ns else 0
def fill(pi,li,H):
    """One column from line li of paragraph pi: [(paragraph, from, to)], and the gaps that make it end at the foot."""
    used,out=0,[]
    while pi<len(P):
        n=len(P[pi][1])-li; c=min(n,(H-used)//LINE)
        if c<n and n-c<2: c=n-2
        if c<n and c<2: c=0
        if c<=0: break
        out.append((pi,li,li+c)); used+=c*LINE
        if c<n: li+=c; break
        pi+=1; li=0; used+=GAP
    if pi>=len(P): return out,pi,li,GAP
    inner=[x for x in out if x[2]==len(P[x[0]][1])]
    if li==0: inner=inner[:-1]; used-=GAP
    return out,pi,li,(min(296,GAP+max(0,H-used-8)//len(inner)) if inner else GAP)
pages=[]; pi=li=0
while pi<len(P):
    for L in range(35,12,-1):
        H=(L-(0 if pages else 5))*LINE; a,p2,l2,g1=fill(pi,li,H); b,p3,l3,g2=fill(p2,l2,H) if p2<len(P) else ([],p2,l2,GAP)
        ns=[x for q,f,u in a+b for x in notesin("".join(P[q][1][f:u]))]
        if L*LINE+block(ns)<=HIGH: break
    pages.append((L,a,b,g1,g2,ns)); pi,li=p3,l3
print([(p[0],p[5]) for p in pages]); assert sum((p[5] for p in pages),[])==list(range(1,len(N)+1))
def filled(line,tabs):
    """The last line of a page, in the middle of a paragraph: a program wouldn't stretch it, so its spaces are made wide enough here."""
    wide=COL-(tabs[0] if line.startswith('<w:r><w:tab/></w:r>') else 0); runs=re.findall(r'<w:r>(<w:rPr>.*?</w:rPr>)?<w:t[^>]*>([^<]*)</w:t></w:r>',line); assert "<w:tab/>" not in line[10:]
    size=lambda p:190 if "Source" in p else 139 if "NoteNumber" in p else 240
    for p,x in runs: assert "Opening" not in p
    natural=sum(HE.getlength(html.unescape(x))/1000*size(p) for p,x in runs); extra=round((wide-natural)/sum(x.count(" ") for _,x in runs)); assert 0<=extra<400,extra
    def one(m):
        p,x=m[1] or "",m[2]; q=p.replace("<w:rtl/>",f'<w:spacing w:val="{extra}"/><w:rtl/>')
        return "".join(f'<w:r>{q if y==" " else p}<w:t xml:space="preserve">{y}</w:t></w:r>' for y in re.split("( )",x) if y)
    return re.sub(r'<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t[^>]*>([^<]*)</w:t></w:r>',one,line)
def para(q,f,u,gap):
    pr,ls=P[q]; ls=ls[f:u]; tabs=[int(x) for x in re.findall(r'w:pos="(\d+)"',pr)]; whole=u==len(P[q][1])
    if not whole: ls=ls[:-1]+[filled(ls[-1],tabs)]
    return f'<w:p><w:pPr>{pr}<w:spacing w:after="{gap if whole else 0}"/>%s</w:pPr>{"<w:r><w:br/></w:r>".join(ls)}</w:p>'
def sect(type_,cols,bottom,foot,start=False,h=True):
    return ('<w:sectPr><w:headerReference w:type="default" r:id="rId4"/>'+(f'<w:footerReference w:type="default" r:id="{foot}"/>')+f'<w:type w:val="{type_}"/><w:pgSz w:w="9638" w:h="13606"/><w:pgMar w:top="1500" w:right="1000" w:bottom="{bottom}" w:left="1000" w:header="760" w:footer="1000" w:gutter="0"/><w:pgNumType w:fmt="hebrew1"'+(' w:start="1"' if start else '')+'/>'+(f'<w:cols w:num="2" w:space="400"/>' if cols==2 else '<w:cols w:space="400"/>')+'<w:bidi/></w:sectPr>')
low=lambda L:13606-1500-(L*LINE+12)
head=d[:d.index('<w:p><w:pPr><w:pStyle w:val="Body"/>')]; head=re.sub(r'<w:sectPr>.*?</w:sectPr>',lambda m:sect("nextPage",1,low(pages[0][0]),"rId11",True),head)
body=head
for n,(L,a,b,g1,g2,ns) in enumerate(pages,1):
    end=n==len(pages); ps=[]
    parts=[(x,g1) for x in a]+[(x,g2) for x in b]; merged=[]
    for (q,f,u),g in parts:   # a paragraph that goes on in the second column is one paragraph
        if merged and merged[-1][0]==q: merged[-1][2]=u; merged[-1][3]=g
        else: merged.append([q,f,u,GAP if end else g])
    ps=[para(*x) for x in merged]
    ps=[x%"" for x in ps[:-1]]+[ps[-1]%sect("continuous" if n==1 else "nextPage",2,low(L),f"rId{10+n}")]; body+="".join(ps)
body+='<w:p><w:pPr><w:pStyle w:val="Gap"/><w:spacing w:line="20" w:lineRule="exact"/></w:pPr></w:p>'+sect("continuous",1,low(pages[-1][0]),f"rId{10+len(pages)}")+'</w:body></w:document>'
F["word/document.xml"]=body.encode()
# 4. the notes, at the foot of the page their number is on
NS='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'; e=lambda s:html.escape(s,quote=False)
def runs(s): return "".join((f'<w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">\u200f{e(x)}\u200f</w:t></w:r>' if i%2 else f'<w:r><w:t xml:space="preserve">{e(x)}</w:t></w:r>') for i,x in enumerate(re.split(r"\{(.*?)\}",s)) if x)
rel=F["word/_rels/document.xml.rels"].decode(); ct=F["[Content_Types].xml"].decode()
for n,p in enumerate(pages,1):
    ns=p[5]; x="".join(f'<w:p><w:pPr><w:pStyle w:val="Note"/></w:pPr>{num(i)}<w:r><w:t xml:space="preserve"> </w:t></w:r>{runs(N[i-1][1])}</w:p>' for i in ns) or '<w:p><w:pPr><w:pStyle w:val="Note"/><w:spacing w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>'
    if ns: x='<w:p><w:pPr><w:pStyle w:val="Note"/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="808080"/></w:pBdr><w:spacing w:after="80" w:line="60" w:lineRule="exact"/></w:pPr></w:p>'+x
    F[f"word/footer{n}.xml"]=f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr {NS}>{x}</w:ftr>'.encode()
    rel=rel.replace("</Relationships>",f'<Relationship Id="rId{10+n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer{n}.xml"/></Relationships>'); ct=ct.replace("</Types>",f'<Override PartName="/word/footer{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>')
F["word/_rels/document.xml.rels"]=rel.encode(); F["[Content_Types].xml"]=ct.encode()
F["word/styles.xml"]=F["word/styles.xml"].decode().replace("</w:styles>",'<w:style w:type="paragraph" w:styleId="Note" w:customStyle="1"><w:name w:val="Note to the author"/><w:basedOn w:val="Normal"/><w:pPr><w:bidi w:val="0"/><w:spacing w:after="40" w:line="235" w:lineRule="exact"/><w:ind w:left="200" w:hanging="200"/><w:jc w:val="left"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="19"/><w:szCs w:val="20"/></w:rPr></w:style><w:style w:type="character" w:styleId="NoteNumber" w:customStyle="1"><w:name w:val="Note number"/><w:rPr><w:b/><w:bCs/><w:color w:val="C00000"/><w:vertAlign w:val="superscript"/></w:rPr></w:style></w:styles>').encode()
with zipfile.ZipFile("author.docx","w",zipfile.ZIP_DEFLATED) as o:
    for n in sorted(F,key=lambda n:n!="[Content_Types].xml"): o.writestr(n,F[n])
