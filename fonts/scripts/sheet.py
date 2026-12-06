"""sheet.py FONT OUT.png word1 word2 ... : render words large in Chrome with that font."""
import sys, html, os
from playwright.sync_api import sync_playwright
font, out, words = sys.argv[1], sys.argv[2], sys.argv[3:]
fp = os.path.abspath(font)
rows = "".join(f"<div class=c><div class=w>{html.escape(w)}</div></div>" for w in words)
page = f"""<meta charset=utf8><style>@font-face{{font-family:q;src:url('file://{fp}')}}
body{{background:#fff;margin:6px;display:flex;flex-wrap:wrap;direction:ltr}}
.c{{width:230px;border:1px solid #ccc;margin:3px;padding:4px 8px;text-align:center}}
.w{{font:64px/2.3 q;direction:rtl;white-space:nowrap}}</style>{rows}"""
open("/tmp/sheet.html", "w").write(page)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1000, "height": 400})
    pg.goto("file:///tmp/sheet.html"); pg.wait_for_timeout(600)
    pg.screenshot(path=out, full_page=True); b.close()
