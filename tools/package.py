"""Package the Vite output and verify all archive members."""
import json
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

root = Path(__file__).resolve().parents[1]
ext = root / "dist"
manifest = json.loads((ext / "manifest.json").read_text())
prefix = "ZetaWriter-" + manifest["version"]
dest = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "release"
dest.mkdir(exist_ok=True, parents=True)

raw_html = (root / "index.html").read_bytes()
html = raw_html.decode("utf-8")
assert '<script src=' not in html and '<link rel="stylesheet"' not in html
assert html.count('data:image/svg+xml;base64,') == 2
(dest / f"{prefix}-Guide.html").write_bytes(raw_html)
assets = list(manifest['icons'].values()) + [manifest['background']['service_worker'],
                                              manifest['action']['default_popup']]
for script in manifest["content_scripts"]:
    assets.extend(script["js"])
for filename in assets:
    assert (ext / filename).is_file(), filename

files = [root / name for name in ['README.md','DEVELOPMENT.md','TESTING.md','index.html']]
files.extend([root / 'docs/play.gif', root / 'docs/play-flow.png', root / 'docs/cast-flow.png'])
files.extend(f for f in ext.rglob('*') if f.is_file())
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
