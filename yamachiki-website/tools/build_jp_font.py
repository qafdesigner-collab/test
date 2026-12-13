"""
Rebuild the Japanese subset font after adding/changing Japanese text.

Usage (developer machine, needs Python 3 + `pip install fonttools brotli`):
    python3 tools/build_jp_font.py <path-to-@fontsource/noto-sans-jp/files> [weight]

Scans every website-*/index.html and website-1-recommended/assets/js/*.js for Japanese
characters and writes noto-sans-jp-subset.woff2 into each website-*/assets/fonts/ folder.
Not needed for hosting — the generated font is already included.
"""
import glob, io, os, re, sys
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src_dir = sys.argv[1]
weight = sys.argv[2] if len(sys.argv) > 2 else "700"

text = ""
for pat in ["website-*/index.html", "website-1-recommended/assets/js/*.js"]:
    for f in glob.glob(os.path.join(ROOT, pat)):
        text += open(f, encoding="utf-8").read()
jp = sorted(set(ch for ch in text if re.match(r"[　-ヿ㐀-鿿＀-￯]", ch)))
need = set(ord(c) for c in jp) | set(range(0x20, 0x7f))
print("Japanese characters:", "".join(jp))

chunks = sorted(glob.glob(os.path.join(src_dir, f"noto-sans-jp-[0-9]*-{weight}-normal.woff2"))) + \
         glob.glob(os.path.join(src_dir, f"noto-sans-jp-latin-{weight}-normal.woff2"))
parts, covered = [], set()
for c in chunks:
    f = TTFont(c)
    cmap = set(f.getBestCmap().keys())
    hit = (need & cmap) - covered
    if not hit:
        continue
    covered |= hit
    opts = subset.Options(); opts.flavor = None; opts.layout_features = ["*"]; opts.name_IDs = ["*"]; opts.notdef_outline = True
    s = subset.Subsetter(opts); s.populate(unicodes=hit); s.subset(f)
    buf = io.BytesIO(); f.flavor = None; f.save(buf); buf.seek(0)
    p = os.path.join("/tmp" if os.name != "nt" else ".", f"_jp_part_{len(parts)}.ttf")
    open(p, "wb").write(buf.read()); parts.append(p)

missing = need - covered
if missing - set(range(0x20, 0x7f)):
    print("WARNING missing:", "".join(chr(m) for m in missing if m > 0x7f))
merged = Merger().merge(parts) if len(parts) > 1 else TTFont(parts[0])
merged.flavor = "woff2"
import shutil
first = None
for site in sorted(glob.glob(os.path.join(ROOT, "website-*/assets/fonts"))):
    out = os.path.join(site, "noto-sans-jp-subset.woff2")
    if first is None:
        merged.save(out); first = out
    else:
        shutil.copyfile(first, out)
    print("wrote", out, os.path.getsize(out), "bytes")
for p in parts: os.remove(p)
