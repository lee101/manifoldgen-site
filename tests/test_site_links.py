from pathlib import Path

from scripts.check_site_links import check


def test_flight_links_fail_even_if_files_exist(tmp_path: Path) -> None:
    (tmp_path / "tools.txt").write_text("Flight")
    (tmp_path / "tools.html").write_text("Tools")
    (tmp_path / "index.html").write_text("""
        <a href="/tools.txt?_rsc=1">Tools</a>
        <a class="nav" href='https://www.manifoldgen.com/tools/resize%2Etxt#top'>Resize</a>
        <a href="/robots.txt">Robots</a><a href="/llms.txt">LLMs</a>
        <link href="/index.txt" rel="preload">
        <a href="https://example.com/docs">External</a>
    """)
    assert check(tmp_path) == {"/tools.txt": "/", "/tools/resize.txt": "/"}


def test_missing_localized_page_cannot_hide_behind_homepage(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text('<a href="/de/">Deutsch</a>')
    (tmp_path / "de").mkdir()
    (tmp_path / "de/index.html").write_text('<a href="/de/blog">Blog</a>')
    (tmp_path / "de/blog.html").write_text("""
        <a href="blog/missing">Draft</a>
        <a href="/blog/article?x=1&amp;y=2">Published</a>
    """)
    (tmp_path / "blog").mkdir()
    (tmp_path / "blog/article.html").write_text("Article")
    assert check(tmp_path) == {"/de/blog/missing": "/de/blog"}
