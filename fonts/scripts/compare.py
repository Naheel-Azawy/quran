"""compare.py OUT.png WORD... : before/after rows (orig font vs patched), large."""
import sys, html, os
from playwright.sync_api import sync_playwright
out, words = sys.argv[1], sys.argv[2:]
here = os.path.dirname(os.path.abspath(__file__))
o, p = os.path.join(os.path.dirname(here), "inputs", "me_quran.orig.ttf"), os.path.join(os.path.dirname(here), "out", "me_quran.patched.ttf")
rows = "".join(f"<tr><td class=w style='font-family:a'>{html.escape(w)}</td><td class=w style='font-family:b'>{html.escape(w)}</td></tr>" for w in words)
page = f"""<meta charset=utf8><style>
@font-face{{font-family:b;src:url('file://{o}')}}@font-face{{font-family:a;src:url('file://{p}')}}
body{{background:#fff;margin:10px;font:16px sans-serif}}table{{border-collapse:collapse}}
td{{border:1px solid #bbb;padding:4px 20px;text-align:center}}
.w{{font-size:80px;line-height:2.1;direction:rtl;white-space:nowrap;min-width:300px}}
th{{font-weight:normal;padding:4px}}</style>
<table><tr><th>After (patched)</th><th>Before (original)</th></tr>{rows}</table>"""
open("/tmp/cmp.html", "w").write(page)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 900, "height": 400})
    pg.goto("file:///tmp/cmp.html"); pg.wait_for_timeout(700)
    pg.screenshot(path=out, full_page=True); b.close()
