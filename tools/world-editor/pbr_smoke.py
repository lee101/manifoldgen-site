"""Round-trip real editor downloads and capture both renders in the same camera."""

import io
import json
import struct
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
base = "http://127.0.0.1/"
editor = Path("../../frontend/public/world-editor/editor.js").read_bytes()
files = {
    "": b'<style>body{margin:0}world-editor{height:100vh}</style><world-editor netwrck></world-editor><script src="bundle.js"></script>',
    "bundle.js": editor,
}


def route(r):
    name = r.request.url.removeprefix(base).split("?")[0]
    if name not in files:
        return r.abort()
    mime = {
        "js": "text/javascript",
        "json": "application/json",
        "glb": "model/gltf-binary",
    }.get(name.split(".")[-1], "text/html")
    r.fulfill(body=files[name], content_type=mime)


def glb(data):
    assert data[:4] == b"glTF"
    size = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20 : 20 + size])


def unzip(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist()}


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
    errors = []
    page = browser.new_page(viewport={"width": 1000, "height": 625})
    page.set_default_timeout(100000)
    page.route("**/*", route)
    page.on("pageerror", lambda e: errors.append(str(e)))

    def record_error(m):
        if m.type == "error":
            errors.append(m.text[:600])

    page.on("console", record_error)
    page.goto(base)

    def download(button, path):
        with page.expect_download() as d:
            page.click("#" + button)
        d.value.save_as(path)
        return unzip(path)

    for kind in sys.argv[2:] or ["alpine", "caldera", "desert", "citadel"]:
        page.click("#new")
        page.fill("#seed", "417")
        page.click(f'button[value="{kind}"]')
        if kind == "citadel":
            page.click("#Build")
        page.wait_for_timeout(1000)
        page.screenshot(path=str(out / (kind + "-editor.png")))
        project = download("export", out / (kind + "-shaders.zip"))
        assert json.loads(project["world.json"])["region"] == kind
        assert b"cascadePaint" in project["shaders/cascade.frag"]
        page.click("#pbr")
        if kind != "alpine":
            page.select_option("#pixels", "512")
        assets = download("bake", out / (kind + "-pbr.zip"))
        print(kind, "downloaded", flush=True)
        if kind == "citadel":
            nodes = glb(assets["world.glb"])["nodes"]
            for part in ("Tower", "Keep", "Gate", "Wall", "House", "Fountain"):
                assert any(n.get("name") == part and "mesh" in n for n in nodes), part
        spec = glb(assets["terrain.glb"])
        mat = spec["materials"][0]
        assert len(spec["images"]) == 3
        assert (
            mat["normalTexture"]
            and mat["occlusionTexture"]
            and mat["pbrMetallicRoughness"]["baseColorTexture"]
        )
        assert (
            spec["accessors"][
                spec["meshes"][0]["primitives"][0]["attributes"]["POSITION"]
            ]["count"]
            == 161**2
        )
        assert len(assets["height.r16"]) == 161**2 * 2
        assert assets["terrain.obj"].count(b"\nf ") == 51200
        for key in ["normal", "orm", "basecolor"]:
            im = Image.open(io.BytesIO(assets[key + ".png"]))
            print(key, im.size, im.getextrema(), flush=True)
            assert (
                im.width == (1024 if kind == "alpine" else 512)
                and im.getextrema()[0][1] - im.getextrema()[0][0] > 3
            )
        files.update(project)
        files.update(assets)
        files["main.js"] += b"\nwindow.compare={view,world,prefabs};"
        view = browser.new_page(viewport={"width": 1000, "height": 625})
        view.on("pageerror", lambda e: errors.append(str(e)))
        view.on("console", record_error)
        view.set_default_timeout(95000)
        view.route("**/*", route)
        view.goto(base + "index.html")
        view.wait_for_function("window.compare && compare.view.camera.aspect>1")
        view.evaluate("""async()=>{
           const {view:v}=compare;
           const {GLTFLoader}=await import('./vendor.js');
           const loader=new GLTFLoader();
           compare.worldMesh=(await loader.loadAsync('world.glb')).scene;
           compare.baked=(await loader.loadAsync('terrain.glb')).scene.children[0];
           const a=v.land.geometry.attributes.position.array, b=compare.baked.geometry.attributes.position.array;
           if(a.length!==b.length||!a.every((x,i)=>x===b[i]))throw Error('Mesh changed');
           if(!compare.baked.material.map||!compare.baked.material.normalMap)throw Error("maps");
           v.renderer.setAnimationLoop(null);
           compare.scene=()=>v.renderer.render(v.scene,v.camera);
           compare.scene()
        }""")
        if kind == "citadel":
            assert view.evaluate("compare.world.cozy")
            for key in ["day", "sunset"]:
                view.evaluate(
                    """cozy=>{
                    const {view,world,prefabs}=compare;
                    view.home([14,20,45,0,10,0]);
                    view.update({...world,cozy},prefabs);
                    compare.scene();
                    if(view.renderer.getContext().getError())throw Error("WebGL error")
                }""",
                    key == "sunset",
                )
                view.screenshot(path=str(out / (key + ".png")))
            day, sunset = [
                Image.open(out / (key + ".png")).convert("RGB")
                for key in ("day", "sunset")
            ]
            delta = ImageStat.Stat(ImageChops.difference(day, sunset)).mean
            assert max(delta) > 8 and not errors, (delta, errors)
            for shot, pose in [
                ("avenue", [2, 11, 21, 0, 14, -12]),
                ("gate", [9, 11, 43, 0, 9, 20]),
                ("aerial", [-29, 62, 34, 0, 5, 0]),
            ]:
                view.evaluate("pose=>{compare.view.home(pose);compare.scene()}", pose)
                view.screenshot(path=str(out / ("citadel-" + shot + ".png")))
            view.evaluate("()=>compare.view.home(compare.world.camera)")
        for mode in ["input", "output", "source-land", "baked-land"]:
            view.evaluate(
                """mode=>{
             const {view:v,worldMesh,baked}=compare;
             if(mode==='output'){
               v.scene.children.filter(x=>x.isMesh&&x.name!=="Evening sky").forEach(x=>x.visible=false);
               worldMesh.traverse(x=>{if(x.isMesh)x.castShadow=x.receiveShadow=true});
               v.scene.add(worldMesh);
             }
             if(mode==='source-land'){worldMesh.visible=false;v.land.visible=true;}
             if(mode==='baked-land'){v.land.visible=false;baked.receiveShadow=baked.castShadow=true;v.scene.add(baked)}
             v.invalidateShadows();compare.scene()
            }""",
                mode,
            )
            view.screenshot(path=str(out / (kind + "-" + mode + ".png")))
        a, b = [
            Image.open(out / (kind + "-" + k + "-land.png")).convert("RGB")
            for k in ("source", "baked")
        ]
        mae = ImageStat.Stat(ImageChops.difference(a, b)).mean
        print(kind, "land mean absolute error", mae, errors, flush=True)
        assert max(mae) < 14 and not errors
        view.close()
    browser.close()
