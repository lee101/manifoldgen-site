import hashlib
import io
import json
import os
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

base = "http://127.0.0.1/"
bundle = Path("../../frontend/public/world-editor/editor.js")
coverage = os.environ.get("WORLD_COVERAGE")
if coverage:
    bundle = Path(coverage) / "editor.js"
files = {
    "": b'<style>body{margin:0}world-editor{height:100vh}</style><world-editor></world-editor><script src="/editor.js"></script>',
    "editor.js": bundle.read_bytes(),
}


def respond(route):
    if route.request.url.startswith(
        "https://netwrckstatic.netwrck.com/static/world-editor/atlas-v1/"
    ):
        data = files["terrain.glb"]
        sha = hashlib.sha256(data).hexdigest()
        if route.request.url.endswith("index.json"):
            rows = [
                {
                    "id": f"mock-{i}",
                    "style": "coast",
                    "category": "props",
                    "name": f"Test {i}",
                    "bytes": len(data),
                    "sha256": sha,
                    "glb": f"models/{sha}.glb",
                    "thumb": f"thumbs/{sha}.webp",
                }
                for i in range(14)
            ]
            return route.fulfill(
                json=rows, headers={"Access-Control-Allow-Origin": "*"}
            )
        if route.request.url.endswith(".webp"):
            return route.fulfill(
                body=Path("/tmp/world-preview.jpg").read_bytes(),
                content_type="image/jpeg",
            )
        return route.fulfill(body=data, headers={"Access-Control-Allow-Origin": "*"})
    name = route.request.url.removeprefix(base)
    if name not in files:
        return route.abort()
    route.fulfill(
        body=files[name],
        content_type="text/javascript"
        if name.endswith(".js")
        else "application/json"
        if name.endswith(".json")
        else "text/html",
    )


with sync_playwright() as p:
    browser = p.chromium.launch(
        args=[
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-extensions",
            "--disable-background-networking",
            "--no-first-run",
            "--disable-features=MediaRouter,DialMediaRouteProvider",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
        ]
    )
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.set_default_timeout(95000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "console", lambda msg: errors.append(msg.text) if msg.type == "error" else None
    )
    page.route("**/*", respond)
    page.goto(base)
    page.wait_for_timeout(2200)
    print(errors, page.locator("#status").text_content(), flush=True)
    page.screenshot(path="/tmp/world-view.png")
    page.screenshot(path="/tmp/world-preview.jpg", quality=89)

    def download(button):
        with page.expect_download() as d:
            page.locator("#" + button).click()
        return d.value.path().read_bytes()

    def drag():
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(670, 490, steps=5)
        page.mouse.up()

    start = json.loads(download("save"))
    width = page.locator("canvas").evaluate("el=>el.width")
    page.click("#fast")
    assert page.locator("canvas").evaluate("el=>el.width") < width
    page.click("#fast")
    assert page.locator("canvas").evaluate("el=>el.width") == width
    page.click("#Build")
    page.get_by_text("Castle", exact=True).click()
    drag()
    castle = json.loads(download("save"))
    assert sum(p["type"] == "Keep" for p in castle["props"]) == 1
    page.click("#undo")
    assert json.loads(download("save")) == start
    page.click("#Build")
    page.mouse.click(640, 360)
    city = json.loads(download("save"))
    assert sum(p["type"] == "Tower" for p in city["props"]) == 12
    page.click("#undo")
    assert json.loads(download("save")) == start
    page.click("#Sculpt")
    Path("/tmp/world-island.zip").write_bytes(download("export"))
    page.click("#orbit")
    drag()
    moved = json.loads(download("save"))
    assert moved["camera"] != start["camera"] and moved["h"] == start["h"]
    page.click("#orbit")
    page.click("#home")
    drag()
    assert json.loads(download("save"))["h"] != start["h"]
    page.click("#undo")
    assert json.loads(download("save")) == start
    page.click("#redo")
    for tab in ["Paint", "Water", "Prefabs"]:
        page.click("#" + tab)
        drag()
    mesh = download("mesh")
    assert mesh[:4] == b"glTF"
    page.on("dialog", lambda d: d.accept())
    files["terrain.glb"] = mesh
    page.evaluate("""async () => {
        const channel = new BroadcastChannel("world-prefab-v1")
        channel.postMessage(await (await fetch('/terrain.glb')).blob())
        channel.close()
    }""")
    page.get_by_text("Model 1", exact=True).wait_for(timeout=10000)
    page.mouse.click(720, 470)
    saved = download("save")
    assert json.loads(saved)["props"][-1]["type"] == "Model 1"
    with page.expect_file_chooser() as picker:
        page.click("#open")
    picker.value.set_files(
        {"name": "world.json", "mimeType": "application/json", "buffer": saved}
    )
    page.get_by_text("Raise", exact=True).wait_for(timeout=10000)
    assert json.loads(download("save")) == json.loads(saved)
    with zipfile.ZipFile(io.BytesIO(download("export"))) as z:
        files.update({n: z.read(n) for n in z.namelist()})
    w = json.loads(files["world.json"])
    assert (
        w["paint"] != start["paint"]
        and len(w["falls"]) == 2
        and len(w["props"]) > len(start["props"])
        and w["h"] != start["h"]
    )
    if coverage:
        page.click("#new")
        page.fill("#seed", "417")
        page.click("button[value=citadel]")
        page.click("#Build")
        page.uncheck("#cozy")
        page.check("#cozy")
        page.select_option("#designStyle", "coast")
        page.uncheck("#gardens")
        page.check("#gardens")
        page.click("#browse")
        page.click("#next")
        assert page.locator("#cards button").count() == 2
        page.click("#prev")
        page.select_option("#genre", "coast")
        page.select_option("#category", "props")
        page.fill("#query", "absent")
        assert not page.locator("#cards button").count()
        page.fill("#query", "test 13")
        page.locator("#cards button").click()
        page.get_by_text("Model 1", exact=True).wait_for()
        page.click("#placeSites")
        page.click("#browse")
        page.click("#dismiss")
        page.click("summary")
        page.fill("#subject", "Cottage")
        page.mouse.click(840, 520)
        page.click("#Sculpt")
        page.click("#erode")
        page.locator("#snow").press("ArrowLeft")
        page.click("#undo")
        page.click("#redo")
        page.click("#pbr")
        page.click("#cancel-pack")
        page.click("#pbr")
        page.select_option("#pixels", "512")
        with zipfile.ZipFile(io.BytesIO(download("bake"))) as pack:
            assert pack.read("world.glb").startswith(b"glTF")
            assert len(pack.read("height.r16")) == 161**2 * 2
        with zipfile.ZipFile(io.BytesIO(download("export"))) as pack:
            assert "evening.js" in pack.namelist()
            assert json.loads(pack.read("world.json"))["cozy"] is True
        page.click("#new")
        page.click("button[value=cancel]")
        Path(coverage, "browser.json").write_text(
            page.evaluate("JSON.stringify(window.__coverage__)")
        )
    page.goto(base + "index.html")
    page.wait_for_function("document.querySelector('canvas').width>500")
    page.screenshot(path="/tmp/world-export.png")
    assert not errors, errors
    browser.close()
