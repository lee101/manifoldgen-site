"""Local SwiftShader comparison. Readback timings are not physical GPU FPS."""

import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
base = "http://127.0.0.1/"
root = Path(__file__).resolve().parent


def route(r):
    name = r.request.url.removeprefix(base)
    if not name:
        return r.fulfill(
            content_type="text/html",
            body="""<script type=importmap>{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><style>body{margin:0}canvas{width:100vw;height:100vh}</style><canvas></canvas>""",
        )
    f = (root / name).resolve()
    if not f.is_relative_to(root) or f.suffix != ".js" or not f.is_file():
        return r.abort()
    r.fulfill(content_type="text/javascript", path=f)


with sync_playwright() as p:
    b = p.chromium.launch(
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
    page = b.new_page(viewport={"width": 640, "height": 400})
    page.route("**/*", route)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None
    )
    page.goto(base)
    page.evaluate("""async()=>{
 const W=await import('./world.js'),T=await import('./vendor.js');
 const v=W.create(document.querySelector("canvas"));v.renderer.setAnimationLoop(null);
 const lib=await W.models([]);
 window.bench=async kind=>{
 const w=W.make(417,kind),r=v.renderer,gl=r.getContext(),px=new Uint8Array(4);
 v.home(w.camera); v.update(w,lib);
 const ray=new T.Raycaster(), pos=new T.Vector2();
 const render=i=>{
    v.camera.position.x+=i%2?.09:-.09;
    v.camera.lookAt(v.controls.target);
    r.render(v.scene,v.camera);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
 };
 const measure=(n,f)=>{
    const samples=[];
    for(let i=0;i<n;i++){let start=performance.now();f(i);samples.push(performance.now()-start)}
    return samples.sort((a,b)=>a-b)[Math.floor(n/2)]
 };
 render(0); render(1);
 const result={objects:w.props.length,triangles:r.info.render.triangles,calls:r.info.render.calls};
 result.frameMs=measure(7,render);render(7);
 result.pickBatchMs=measure(7,i=>{
    for(let j=0;j<40;j++){
      ray.setFromCamera(pos.set(j/30-.65,(i-3)*.07),v.camera);
      if(v.pick)v.pick(ray.ray);else ray.intersectObject(v.land,false)
    }
 });
 for(const tool of ["Grass","Raise"]){
    result[tool+"Ms"]=measure(25,i=>{
      W.sculpt(w,tool,i-12,3,5,.2);v.update(w,lib)
    });
 }
 result.noChangeMs=measure(25,()=>v.update(w,lib));
 if(v.fastPreview){
   const retained=v.instances[0];
   const path=w.falls[0],stream=v.streams.get(path);
   W.sculpt(w,"Raise",65,65,3,.1);v.update(w,lib);
   if(retained!==v.instances[0])throw Error("instance batch replaced");
   if(path){
     if(stream!==v.streams.get(path))throw Error("unrelated stream rebuilt");
     W.sculpt(w,"Raise",...path.points[0],3,.1);v.update(w,lib);
     if(stream===v.streams.get(path))throw Error("stale stream");
   }
   v.update(W.make(417,kind),lib);
   v.fastPreview(true);
   render(0); render(1);
   result.fastFrameMs=measure(7,render);render(7);
   v.fastPreview(false);
 }
 v.update(W.make(417,kind),lib);r.render(v.scene,v.camera);
 if(gl.getError())throw Error("GL error");
 return result;
 };
 window.v=v;
 }""")
    page.wait_for_function("v.camera.aspect===1.6")
    report = {}
    for region in ["citadel", "alpine"]:
        report[region] = page.evaluate("kind=>bench(kind)", region)
        page.screenshot(path=str(out / (region + ".png")))
        print(region, report[region], flush=True)
    assert not errors, errors
    (out / "perf.json").write_text(json.dumps(report, indent=2))
    b.close()
