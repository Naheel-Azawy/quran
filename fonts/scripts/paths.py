"""Where things are, so the scripts work from any directory.

fonts/inputs/   the original font (not edited)
fonts/rules/    what the patch is made of: rules.json (written by solve.py and
                solve2.py), print.json (print_fit.py), manual.json (by hand)
fonts/ref/      the printed page fonts, downloaded by print_compare.py, not committed
fonts/out/      generated, not committed: me_quran.patched.ttf
"""
import os

HERE   = os.path.dirname(os.path.abspath(__file__))   # fonts/scripts
FONTS  = os.path.dirname(HERE)                        # fonts
ROOT   = os.path.dirname(FONTS)                       # project root

ORIG        = os.path.join(FONTS, "inputs", "me_quran.orig.ttf")
PATCHED     = os.path.join(FONTS, "out", "me_quran.patched.ttf")
RULES       = os.path.join(FONTS, "rules", "rules.json")
MANUAL_JSON = os.path.join(FONTS, "rules", "manual.json")
CORPUS      = os.path.join(ROOT, "data", "source", "quran-uthmani.txt")
SHIPPED     = os.path.join(ROOT, "clients", "web", "public", "res", "fonts", "me_quran.woff2")
PRINT_JSON  = os.path.join(FONTS, "rules", "print.json")
TATWEEL_JSON = os.path.join(FONTS, "rules", "tatweel.json")
