"""Emit a portable prompt browser. It cannot submit jobs or approve assets."""

import json
import sys
from pathlib import Path

from taxonomy import plan

TEMPLATE = """<!doctype html>
<html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Prefab work orders</title>
<style>
body{background:#101b28;color:#f4f7ff;font:15px/1.5 system-ui;margin:auto;padding:24px;max-width:950px}
strong,a{color:#91dfbf}input,select,button{color:white;background:#233246;border:1px solid #35495f;padding:9px;border-radius:8px;font:inherit}
button{cursor:pointer}button:disabled{opacity:.4}article{padding:18px;margin:14px 0;background:#172637;border-radius:12px}a{margin-left:1em}summary{cursor:pointer}small{color:#bed0df}h2{font-size:19px;margin:0 0 .5em}
</style>
<strong>WORLD EDITOR / ASSET PRODUCTION</strong>
<h1>Prefab work orders</h1>
<p>These are prompts, not completed models. Open one in SimplexGen, review costs and submit manually. Use the selected white-background image for image-to-3D. Record both job IDs before moving to the next item. Review the final mesh separately before publishing.</p>
<input id=q type=search placeholder="Subject or ID">
<select id=art><option value="">All styles</option></select>
<select id=kind><option value="">All categories</option></select>
<select id=batch><option value="">All shards</option></select>
<p id=count></p><button id=back>Previous</button> <button id=forward>Next</button>
<main></main>
<script>
const rows=ROWS, $=s=>document.querySelector(s);
let offset=0;
for (const [id,key] of [['art','style'],['kind','category']]){
 for(const v of [...new Set(rows.map(r=>r[key]))].sort())$('#'+id).add(new Option(v,v));
}
for(let i=0;i<100;i++)$('#batch').add(new Option('Shard '+i,i));
function draw(){
 const items=rows.filter((r,i)=>(!$('#batch').value||i%100===Number($('#batch').value))&&(!$('#kind').value||r.category===$('#kind').value)&&(!$('#art').value||r.style===$('#art').value)&&(r.id+' '+r.name).toLowerCase().includes($('#q').value.toLowerCase()));
 $('#count').textContent=items.length+' matching orders / '+rows.length+' total — page '+(offset/10+1);
 $('#back').disabled=!offset;$('#forward').disabled=offset+10>=items.length;
 $('main').replaceChildren();
 for(const r of items.slice(offset,offset+10)){
 const card=document.createElement('article');
 card.innerHTML='<h2></h2><small></small><p></p><button>Copy prompt</button><a target=_blank rel=noopener>Open in SimplexGen ↗</a>';
 card.querySelector('h2').textContent=r.name+' · '+r.style;
 card.querySelector('small').textContent=r.id+' / seed '+r.seed;
 card.querySelector('p').textContent=r.prompt;
 card.querySelector('a').href='https://simplexgen.com/?prompt='+encodeURIComponent(r.prompt);
 card.querySelector('button').onclick=async e=>{const b=e.target;try{await navigator.clipboard.writeText(r.prompt);b.textContent='Copied'}catch{b.textContent='Select prompt above'}};
 $('main').append(card);
 }}
$('#back').onclick=()=>{offset-=10;draw()};$('#forward').onclick=()=>{offset+=10;draw()};
for(const el of document.querySelectorAll('input,select'))el.oninput=()=>{offset=0;draw()};
draw()
</script></html>"""

if __name__ == "__main__":
    rows = json.dumps(
        list(plan(417)), ensure_ascii=True, separators=(",", ":")
    ).replace("<", "\\u003c")
    Path(sys.argv[1]).write_text(TEMPLATE.replace("ROWS", rows), encoding="utf-8")
