"""
Generates the INTERIM typographic logo (assets/images/logo.svg, logo-light.svg)
and favicon.svg as pure vector paths. These are placeholders only — replace them
with the official YamaChiki logo export (mascot + lettering) when supplied.
Usage: python3 tools/build_logo.py   (needs: pip install fonttools brotli)
"""
import os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
latin = TTFont(os.path.join(ROOT, "assets/fonts/barlow-condensed-700.woff2"))
jp = TTFont(os.path.join(ROOT, "assets/fonts/noto-sans-jp-subset.woff2"))

def text_path(font, text, size, x, y, tracking=0):
    gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font["head"].unitsPerEm
    hmtx = font["hmtx"]; s = size / upm; d = []; cx = x
    for ch in text:
        gname = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[gname].draw(TransformPen(pen, (s, 0, 0, -s, cx, y)))
        d.append(pen.getCommands())
        cx += hmtx[gname][0] * s + tracking
    return " ".join(d), cx - tracking

def logo(word_col, kana_col, badge_col, badge_txt, fname):
    w_path, w_end = text_path(latin, "YamaChiki", 31, 54, 27)
    k_path, k_end = text_path(jp, "やまチキ", 11.5, 55, 41.5, tracking=3.2)
    b_path, _ = text_path(jp, "や", 25, 9.6, 31)
    W = max(w_end, k_end) + 2
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.1f} 46" width="{W:.0f}" height="46" role="img" aria-label="YamaChiki やまチキ">
  <title>YamaChiki やまチキ (interim logo — replace with official artwork)</title>
  <circle cx="22" cy="23" r="21" fill="{badge_col}"/>
  <circle cx="35.5" cy="9.5" r="3.6" fill="#D91C32"/>
  <path fill="{badge_txt}" d="{b_path}"/>
  <path fill="{word_col}" d="{w_path}"/>
  <path fill="{kana_col}" d="{k_path}"/>
</svg>
'''
    open(os.path.join(ROOT, fname), "w").write(svg)
    print(fname, round(W))

logo("#1D1B19", "#D91C32", "#F5C52C", "#1D1B19", "assets/images/logo.svg")
logo("#FFF8E8", "#F5C52C", "#F5C52C", "#1D1B19", "assets/images/logo-light.svg")
logo("#1D1B19", "#D91C32", "#1D1B19", "#F5C52C", "assets/images/logo-on-gold.svg")

b_path, _ = text_path(jp, "や", 40, 12, 48)
open(os.path.join(ROOT, "favicon.svg"), "w").write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <circle cx="32" cy="32" r="31" fill="#F5C52C"/>
  <circle cx="51" cy="12" r="6" fill="#D91C32"/>
  <path fill="#1D1B19" d="{b_path}"/>
</svg>
''')
print("favicon.svg")
