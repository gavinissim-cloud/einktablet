# From handwritten notes to a sefer page

Tools for turning pictures of handwritten notes (Hebrew, or English with Hebrew words) into a piece in sefer Hebrew, laid out as a sefer, with the proof next to it.
None of them reads handwriting: the reading is done by whoever uses them, from the pictures. Nothing here costs money or sends the notes anywhere; `sources.py` only downloads public texts.

Everything runs from a folder of its own for each piece, outside the repository (notes are private and this repository is public):

```
piece.json          {"name": "the sefer's name", "daf": "דף … ע\"א", "title": "בענין …"}
pages/p1.jpg …      the pages, upright, whole
lines/p1.txt …      two rows for each line of handwriting (see line_by_line.py)
text.txt            the piece, one paragraph on a line
notes.json          the questions for the author (see author.py)
src/*.json          the sefarim it uses
```

| Step | Command (`T` is this folder) |
|---|---|
| Find the lines on the pages | `node $T/lines.mjs pages/p1.jpg pages/p2.jpg`, then look at `lines/p1.boxes.png` |
| Get the sefarim | `python3 -I $T/sources.py list "Bava Metzia"`, then `… get g "json/…/merged.json" r "json/…"` |
| Look something up | `python3 -I $T/sources.py find g "שנים אוחזין"` |
| Check every quote, word for word and in order | `python3 $T/check_quotes.py` |
| Line by line PDF | `python3 $T/line_by_line.py 1 2 "Pages 1 and 2 line by line.pdf"` |
| The sefer (Word), then PDF | `node $T/build.mjs`, then `bash $T/look.sh out.docx` |
| Copy with questions at the foot of each page | `python3 $T/author.py`, then `bash $T/look.sh author.docx` |

Things that cost time before:

- **The layout is fixed**: name of the sefer split on both sides of the top line, the daf in the middle, the page number in the corner, two columns, a bold opening word on the right with the second line tucked under it, all lines equal, the last line of a paragraph in the middle. It comes from `seferFile` in `../claude/`. `title` is only for the page where a piece starts; leave it `""` in the middle of a piece.
- Each line's end is fixed in the Word file, so a word can be changed there but whole sentences belong in `text.txt`, and then it is built again.
- `****` in the text comes out yellow: a word nobody could read.
- Word's own footnotes get lost or cut by LibreOffice in two columns. `author.py` breaks the pages itself and puts each page's notes in that page's footer.
- `check_quotes.py` only finds what stands between `"…"`, inside one paragraph of a sefer. A quote with words left out is two quotes. Double quotes inside a quote are fine for abbreviations.
- The number in a Talmud file counts amudim: 34 is 17b (`sources.py find` prints the daf). In the ראשונים the first number is not always an amud. Compare with the words of the גמ'.
- Not everything is on Sefaria. What isn't found there is "not checked", not "wrong".
- Look at every page of every PDF before sending it. The Word file is validated, but it can't be opened in Word here.
