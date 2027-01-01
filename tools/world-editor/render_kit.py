"""Render original architectural kits as review candidates. Does not publish."""

import base64
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
base = "http://127.0.0.1/"
root = Path(__file__).resolve().parent


def route(r):
    name = r.request.url.removeprefix(base)
    if not name:
        return r.fulfill(
            content_type="text/html",
            body="""<script type=importmap>{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><div></div>""",
        )
    f = (root / name).resolve()
    if not f.is_relative_to(root) or f.suffix != ".js" or not f.is_file():
        return r.abort()
    r.fulfill(content_type="text/javascript", path=f)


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
    page = browser.new_page(viewport={"width": 1120, "height": 1230})
    page.route("**/*", route)
    page.goto(base)
    page.on(
        "console", lambda msg: print(msg.text[:200]) if msg.type == "error" else None
    )
    page.evaluate("""async()=>{
      const T=await import('./vendor.js'),{architecture,styles}=await import('./buildings.js');
      const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js');
      const renderer=new T.WebGLRenderer({antialias:true});
      renderer.setSize(192,192);
      const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,180);
      const light=new T.DirectionalLight(0xffefd8,2.15);
      light.position.set(-3,7,5);
      scene.background=new T.Color('#eef2ef');
      scene.add(light,new T.HemisphereLight(0xf8fcff,0xc3b8c0,1.78));
      document.body.style='background:#112632;color:white;font:14px system-ui;text-align:center';
      const grid=document.querySelector('div');grid.style='display:grid;grid-template-columns:repeat(6,1fr);gap:8px';
      window.items={};
      for(const [style,label] of Object.entries(styles))for(const [part,group] of Object.entries(architecture(style))){
        const id=style+'-'+part.toLowerCase();
        const bin=await new GLTFExporter().parseAsync(group,{binary:true});
        const url=URL.createObjectURL(new Blob([bin]));
        const model=(await new T.GLTFLoader().loadAsync(url)).scene;
        URL.revokeObjectURL(url);
        const box=new T.Box3().setFromObject(model),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
        camera.position.copy(center).add(new T.Vector3(22,15,42));camera.lookAt(center);camera.updateMatrixWorld();
        const bound=new T.Box3();
        model.traverse(m=>{if(!m.isMesh)return; const p=m.geometry.attributes.position;
          for(let i=0;i<p.count;i++)bound.expandByPoint(new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).applyMatrix4(camera.matrixWorldInverse))});
        const d=Math.max(bound.max.x,-bound.min.x,bound.max.y,-bound.min.y)*1.1;
        camera.zoom=1/d;camera.updateProjectionMatrix();
        scene.add(model);renderer.render(scene,camera);scene.remove(model);
        const thumb=renderer.domElement.toDataURL('image/webp',.91);
        const data=await new Promise(ok=>{const r=new FileReader();r.onload=()=>ok(r.result);r.readAsDataURL(new Blob([bin]))});
        window.items[id]=[thumb,data];
        const el=document.createElement('div');el.innerHTML='<img width=168 height=168 src="'+thumb+'"><br>'+label+' '+part;grid.append(el);
      }
    }""")
    for key in page.evaluate("Object.keys(items)"):
        for ext, data in zip(("webp", "glb"), page.evaluate("key=>items[key]", key)):
            (out / (key + "." + ext)).write_bytes(base64.b64decode(data.split(",")[1]))
    page.screenshot(path=str(out / "review.png"), full_page=True)
    browser.close()
