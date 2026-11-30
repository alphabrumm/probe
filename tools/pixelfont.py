#!/usr/bin/env python3
"""Baut die Pixelschrift „PF Pixel“ für „Style“ in PathFinder Play (app/fonts/pf-pixel.ttf).
Die Glyphen entstehen aus DejaVu Sans Bold (Bitstream-Vera-Lizenz, Ableitungen unter neuem Namen erlaubt):
klein gerendert, auf ein Pixelraster gebracht und als Quadrate in eine TrueType-Schrift geschrieben – nichts wird nachgeladen."""
import sys
from PIL import Image, ImageDraw, ImageFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

SRC = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'app/fonts/pf-pixel.ttf'
CH = [chr(c) for c in range(32, 127)] + list('ÄÖÜäöüß€„“”‚‘’–—…•°§²³½·×')
H, BASE, PX = 15, 11, 100          # Raster: 15 Zeilen, Grundlinie bei Zeile 11, ein Pixel = 100 Einheiten
font = ImageFont.truetype(SRC, 12)

def bitmap(ch):
    im = Image.new('L', (24, H), 0); d = ImageDraw.Draw(im)
    asc = font.getmetrics()[0]; d.text((2, BASE - asc), ch, font=font, fill=255)
    px = im.load(); rows = [[1 if px[x, y] > 110 else 0 for x in range(24)] for y in range(H)]
    cols = [x for x in range(24) if any(rows[y][x] for y in range(H))]
    return rows, (min(cols), max(cols)) if cols else None

fb = FontBuilder(PX * 12, isTTF=True)  # etwas größer als die Zeilenhöhe: liest sich neben normalen Schriften gleich groß
names = ['.notdef'] + [f'u{ord(c):04X}' for c in CH]
fb.setupGlyphOrder(names); fb.setupCharacterMap({ord(c): f'u{ord(c):04X}' for c in CH})
glyphs, metrics = {}, {}
def box(pen, x, y):
    pen.moveTo((x, y)); pen.lineTo((x, y + PX)); pen.lineTo((x + PX, y + PX)); pen.lineTo((x + PX, y)); pen.closePath()
pen = TTGlyphPen(None); glyphs['.notdef'] = pen.glyph(); metrics['.notdef'] = (PX * 6, 0)
for c in CH:
    rows, span = bitmap(c); pen = TTGlyphPen(None)
    if c == ' ' or not span: glyphs[f'u{ord(c):04X}'] = pen.glyph(); metrics[f'u{ord(c):04X}'] = (PX * 4, 0); continue
    x0, x1 = span
    for y in range(H):
        for x in range(x0, x1 + 1):
            if rows[y][x]: box(pen, (x - x0 + 1) * PX, (BASE - 1 - y) * PX)
    glyphs[f'u{ord(c):04X}'] = pen.glyph(); metrics[f'u{ord(c):04X}'] = ((x1 - x0 + 3) * PX, PX)
fb.setupGlyf(glyphs); fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=PX * 11, descent=-PX * 4)
fb.setupNameTable({'familyName': 'PF Pixel', 'styleName': 'Regular', 'copyright': 'Abgeleitet aus DejaVu Sans (Bitstream Vera License)'})
fb.setupOS2(sTypoAscender=PX * 11, sTypoDescender=-PX * 4, usWinAscent=PX * 11, usWinDescent=PX * 4); fb.setupPost()
fb.save(OUT); print(OUT, len(CH), 'Zeichen')
