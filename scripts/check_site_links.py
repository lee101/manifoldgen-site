"""Check exported anchors, including soft 404s and accidentally linked Flight data."""

import html
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit


# Next emits quoted attributes. Only examine anchors, not preload or RSC references.
ANCHOR = re.compile(rb"""<a(?=\s)[^>]*?\shref\s*=\s*(['"])(.*?)\1""", re.I)


def check(root: Path) -> dict[str, str]:
    files = {"/" + p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}
    pages = {name for name in files if name.endswith(".html")}
    if "/index.html" not in pages:
        raise ValueError("Missing exported index.html")
    errors = {}
    seen = set()
    for name in sorted(pages):
        source = name.removesuffix(".html").removesuffix("/index") or "/"
        for match in ANCHOR.finditer((root / name[1:]).read_bytes()):
            raw = match[2]
            if raw.startswith((b"#", b"?")) or not raw:
                continue
            key = (None if raw.startswith(b"/") else source, raw)
            if key in seen:
                continue
            seen.add(key)
            url = urlsplit(urljoin("https://manifoldgen.com" + source, html.unescape(raw.decode())))
            if url.hostname not in ("manifoldgen.com", "www.manifoldgen.com"):
                continue
            path = unquote(url.path).rstrip("/")
            if path in ("/robots.txt", "/llms.txt"):
                continue
            if path.lower().endswith(".txt") or not (
                path in files or path + ".html" in pages or path + "/index.html" in pages
            ):
                errors.setdefault(path, source)
    print(f"Checked {len(pages)} pages; {len(errors)} invalid anchor targets")
    return errors


if __name__ == "__main__":
    errors = check(Path(sys.argv[1]))
    for path, source in list(errors.items())[:40]:
        print(f"{source} -> {path}")
    sys.exit(bool(errors))
