"""Check live CDN selection, editing and portable style exports. Requires WebGL2."""

import io
import json
import struct
import sys
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
base = "http://127.0.0.1/"
files = {
    "": b'<style>body{margin:0}world-editor{height:100vh}</style><world-editor netwrck></world-editor><script src="bundle.js"></script>',
    "bundle.js": Path("../../frontend/public/world-editor/editor.js").read_bytes(),
}
downloads = []


def route(r):
    url = r.request.url
    if url.startswith(
        "https://netwrckstatic.netwrck.com/static/world-editor/atlas-v1/"
    ):
        if url.endswith(".glb"):
            downloads.append(url)
        return r.continue_()
    name = url.removeprefix(base)
    if name not in files:
        return r.abort()
    r.fulfill(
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
            "--disable-features=MediaRouter,DialMediaRouteProvider",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-extensions",
            "--disable-background-networking",
            "--no-first-run",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
        ]
    )
    page = browser.new_page(viewport={"width": 1200, "height": 825})
    page.set_default_timeout(100000)
    page.route("**/*", route)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda m: print(m.text[:180]) if m.type == "error" else None)
    page.goto(base)
    page.click("#new")
    page.fill("#seed", "417")
    page.click("button[value=citadel]")
    page.click("#Build")
    page.select_option("#designStyle", "jade")
    page.click("#browse")
    page.locator("#cards button").first.wait_for()
    page.wait_for_function(
        "Array.from(document.querySelector('world-editor').shadowRoot.querySelectorAll('#cards img')).slice(0,4).every(i=>i.naturalWidth)"
    )
    page.screenshot(path=str(out / "browser.png"))
    assert not downloads
    page.fill("#query", "coast house")
    page.locator("#cards button").click()
    page.get_by_text("Model 1", exact=True).wait_for()
    assert len(downloads) == 1
    page.click("#placeSites")
    with page.expect_download() as d:
        page.click("#save")
    w = json.loads(d.value.path().read_bytes())
    print(w["style"], w["assetIds"], w["props"][-1], flush=True)
    assert (
        w["style"] == "jade"
        and w["assetIds"] == ["coast-house"]
        and w["props"][-1]["type"] == "Model 1"
    )
    page.click("#undo")
    page.click("#redo")
    page.click("#Build")
    page.screenshot(path=str(out / "editor.png"))
    page.click("#pbr")
    page.select_option("#pixels", "512")
    with page.expect_download(timeout=175000) as result:
        page.click("#bake")
    result.value.save_as(out / "atlas-pbr.zip")
    with zipfile.ZipFile(out / "atlas-pbr.zip") as pack:
        glb = pack.read("world.glb")
        nodes = json.loads(glb[20 : 20 + struct.unpack_from("<I", glb, 12)[0]])["nodes"]
        assert {"Keep", "Model 1", "Groundcover"} <= {n.get("name") for n in nodes}
    with page.expect_download() as d:
        page.click("#export")
    data = d.value.path().read_bytes()
    (out / "project.zip").write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        files.update({k: z.read(k) for k in z.namelist()})
    files["main.js"] += b"\nwindow.town={view,world,prefabs};"
    page.set_viewport_size({"width": 1040, "height": 660})
    page.goto(base + "index.html")
    page.wait_for_function("window.town && town.view.camera.aspect>1")
    page.evaluate("""()=>{
      const {view:v}=town;
      v.renderer.setAnimationLoop(null);
      if(!v.instances.find(o=>o.name=='Groundcover')||!v.instances.find(o=>o.name=='Model 1'))throw Error('missing placements');
      v.home([14,20,45,0,10,0])
    }""")
    for style in ["jade", "classic", "coast", "alpine"]:
        page.evaluate(
            """style=>{
          const {view:v,world:w,prefabs}=town;
          w.style=style;v.update(w,prefabs);v.renderer.render(v.scene,v.camera)
        }""",
            style,
        )
        page.screenshot(path=str(out / (style + ".png")))
        print(style, flush=True)
    assert not errors, errors
    browser.close()
