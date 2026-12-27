# Cuts the site's two typefaces down to what the pages use, and writes them to src/fonts.
#   npm pack @fontsource-variable/source-sans-3 @fontsource-variable/source-serif-4   and unpack each into a folder of that name
#   pip install fonttools brotli
#   python3 scripts/make-fonts.py <the folder that holds both>
# Their licence lets anyone change them, but not call the result "Source", so the smaller files have names of their own.
import sys
from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FROM, TO = Path(sys.argv[1]), Path(__file__).parent.parent / 'src/fonts'
LETTERS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x152, 0x153, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2191, 0x2193, 0x2212]

def cut(source, name, out, letters, axes):
    font = TTFont(FROM / source)
    o = Options(layout_features=['kern', 'liga', 'ccmp', 'locl', 'mark', 'pnum', 'tnum'], name_IDs=['*'], notdef_outline=True, hinting=False)
    s = Subsetter(o)
    s.populate(unicodes=letters)
    s.subset(font)
    font = instantiateVariableFont(font, axes)
    names = font['name']
    for r in list(names.names):
        if r.nameID in (1, 4, 16): names.setName(name, r.nameID, r.platformID, r.platEncID, r.langID)
        elif r.nameID in (3, 6, 25): names.setName(name.replace(' ', ''), r.nameID, r.platformID, r.platEncID, r.langID)
        elif r.nameID not in (0, 2, 5, 13, 14): names.removeNames(nameID=r.nameID)
    font.flavor = 'woff2'
    font.save(TO / out)
    print(out, (TO / out).stat().st_size, 'bytes', len(font.getBestCmap()), 'characters', [r.toUnicode() for r in names.names if r.nameID in (0, 1)])

SANS, SERIF = 'source-sans-3/files/source-sans-3-', 'source-serif-4/files/source-serif-4-'
cut(SANS + 'latin-wght-normal.woff2', 'MinorMap Text', 'text.woff2', LETTERS, {'wght': (400, 700)})
cut(SANS + 'latin-ext-wght-normal.woff2', 'MinorMap Text', 'text-rupee.woff2', [0x20B9], {'wght': (400, 700)})
cut(SERIF + 'latin-standard-normal.woff2', 'MinorMap Title', 'title.woff2', LETTERS, {'wght': 600, 'opsz': 36})
