"""Build a three-glyph wordmark. Run with Python, fonttools, brotli and skia-pathops."""

from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path


# Original stroke skeletons on a 100 × 100 grid. Coordinates start at the top left.
STROKES = {
    "花": [
        (12.5, "M12 22 Q52 19 88 20"),
        (12, "M31 10 Q30 20 33 30"),
        (12, "M69 9 Q68 21 65 29"),
        (13, "M36 42 Q26 57 10 64"),
        (13, "M27 56 Q26 75 28 89"),
        (12.5, "M57 42 Q54 63 56 77 C57 90 88 90 90 75"),
        (12, "M85 47 Q73 59 47 65"),
    ],
    "咲": [
        (11.5, "M10 32 C11 25 32 25 33 32 Q34 51 32 67 C31 73 12 74 11 68 Q8 49 10 32 Z"),
        (12, "M53 12 Q57 15 60 19 M84 10 Q82 16 77 19"),
        (11.5, "M49 35 Q68 33 88 34"),
        (12, "M49 55 Q66 53 91 53"),
        (12.5, "M68 36 C68 60 65 76 44 88"),
        (12, "M68 60 Q75 77 90 86"),
    ],
    "浓": [
        (12.5, "M14 16 Q18 17 22 22 M10 42 Q15 43 19 47"),
        (13, "M22 68 Q19 77 12 86"),
        (11.5, "M36 37 L37 27 Q57 24 82 25 Q91 25 85 36"),
        (12, "M61 10 C60 34 51 49 34 60"),
        (11.5, "M47 53 Q45 69 47 85 Q48 91 62 80"),
        (11.5, "M62 43 Q69 73 91 84 M87 50 Q81 56 71 59"),
    ],
}


def outline(strokes):
    ink = pathops.Path()
    for weight, d in strokes:
        path = pathops.Path()
        parse_path(d, path.getPen())
        path.stroke(weight, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
        path.convertConicsToQuads(0.04)
        ink.addPath(path)
    ink.simplify()
    pen = TTGlyphPen(None)
    ink.draw(TransformPen(Cu2QuPen(pen, 0.5), (10, 0, 0, -10, 0, 880)))
    return pen.glyph(), round(ink.bounds[0] * 10)


def build():
    font = FontBuilder(1000, isTTF=True)
    names = {ord(c): f"uni{ord(c):04X}" for c in STROKES}
    glyphs = {".notdef": TTGlyphPen(None).glyph()}
    metrics = {".notdef": (1000, 0)}
    for letter, strokes in STROKES.items():
        key = names[ord(letter)]
        glyphs[key], left = outline(strokes)
        metrics[key] = (1000, left)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap(names)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics(metrics)
    font.setupHorizontalHeader(ascent=900, descent=-140)
    font.setupNameTable({
        "familyName": "Hanasaki Nou",
        "styleName": "Bold",
        "fullName": "Hanasaki Nou Bold",
        "psName": "HanasakiNou-Bold",
    })
    font.setupOS2(usWeightClass=700, sTypoAscender=900, sTypoDescender=-140,
                  usWinAscent=900, usWinDescent=140, fsSelection=32)
    font.setupHead(macStyle=1, created=3850070400, modified=3850070400)
    font.setupPost()
    font.font.recalcTimestamp = False
    font.font.flavor = "woff2"
    font.save(Path(__file__).resolve().parents[2] / "front/public/fonts/hanasaki-nou.woff2")


if __name__ == "__main__":
    build()
