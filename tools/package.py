"""Build an offline demo and reproducible source archive with Python 3."""
import base64
import json
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

root = Path(__file__).resolve().parents[1]
ext = root / "extension"
guide = ext / "guide"
manifest = json.loads((ext / "manifest.json").read_text())
prefix = "ZetaWriter-" + manifest["version"]
dest = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "release"
dest.mkdir(exist_ok=True, parents=True)

def inline(match):
    source = (guide / match[1]).resolve()
    source.relative_to(ext)
    code = source.read_text(encoding="utf-8")
    assert "</script" not in code.lower()
    return "<script>\n" + code + "\n</script>"

html = (guide / "guide.html").read_text(encoding="utf-8")
html = re.sub(r'<script src="([\w./-]+)"></script>', inline, html)
html = html.replace('<link rel="stylesheet" href="guide.css">',
                    '<style>' + (guide / 'guide.css').read_text(encoding="utf-8") + '</style>')
for icon in ["dawn.svg", "night.svg"]:
    image = base64.b64encode((guide / icon).read_bytes()).decode()
    html = html.replace(f'src="{icon}"', f'src="data:image/svg+xml;base64,{image}"')
assert '<script src=' not in html and '<link rel="stylesheet"' not in html
assert html.count('data:image/svg+xml;base64,') == 2
(root / 'index.html').write_text(html, encoding="utf-8")
(dest / f"{prefix}-Guide.html").write_text(html, encoding="utf-8")
assets = list(manifest['icons'].values()) + [manifest['background']['service_worker'],
                                              manifest['action']['default_popup']]
for script in manifest["content_scripts"]:
    assets.extend(script["js"])
for filename in assets:
    assert (ext / filename).is_file(), filename

files = [root / name for name in ['README.md','DEVELOPMENT.md','TESTING.md','index.html']]
for folder in ['extension','tools','tests']:
    files.extend(f for f in (root/folder).rglob('*') if f.is_file() and
                 f.suffix in {'.js','.html','.css','.svg','.png','.json','.py','.cjs'})
archive = dest / f"{prefix}.zip"
with ZipFile(archive, 'w') as z:
    for f in sorted(files):
        rel = f.relative_to(root).as_posix()
        info = ZipInfo("ZetaWriter/" + rel, (2026,12,11,0,0,0))
        info.external_attr = 0o100644 << 16
        z.writestr(info, f.read_bytes(), compress_type=ZIP_DEFLATED)
with ZipFile(archive) as z:
    assert z.testzip() is None
    assert z.read('ZetaWriter/index.html') == (dest/f"{prefix}-Guide.html").read_bytes()
    for f in files:
        assert z.read('ZetaWriter/'+f.relative_to(root).as_posix()) == f.read_bytes()
print(f"Verified {len(files)} files in {archive.name} and its standalone demo.")
