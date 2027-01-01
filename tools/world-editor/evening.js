import * as T from "./vendor.js";

const grain = `
float fleck(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float pigmentNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(fleck(i),fleck(i+vec2(1,0)),f.x),
    mix(fleck(i+vec2(0,1)),fleck(i+1.),f.x),f.y);
}`;

export function sunset() {
  const dome = new T.Mesh(
    new T.SphereGeometry(1, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray;
 void main(){
  ray=position;
  gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
 }`,
      fragmentShader:
        grain +
        `
 varying vec3 ray;
 void main(){
   vec3 d=normalize(ray);
   vec2 uv=d.xz/(.46+d.y*.38)*3.8;
   float mist=pigmentNoise(uv)+.44*pigmentNoise(uv*2.7)+.18*pigmentNoise(uv*7.);
   float haze=smoothstep(.77,1.02,mist+.13*d.x);
   vec3 sky=mix(vec3(1.,.68,.49),vec3(.27,.45,.83),smoothstep(-.13,.44,d.y));
   vec3 cloud=mix(vec3(.79,.49,.48),vec3(1.,.84,.62),smoothstep(.87,1.33,mist));
   gl_FragColor=vec4(mix(vec3(.95,.67,.54),mix(sky,cloud,haze),smoothstep(-.065,.06,d.y)),1.);
   #include <colorspace_fragment>
 }`,
    }),
  );
  dome.name = "Evening sky";
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}

// In object space the courses stay attached to rotated and instanced roofs.
export function finishTown(shader) {
  shader.vertexShader =
    "varying vec3 localPoint;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nlocalPoint=position;",
    );
  shader.fragmentShader =
    grain +
    "\nvarying vec3 localPoint;\n" +
    shader.fragmentShader
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
   vec3 p=localPoint;
   vec3 axis=abs(normalize(cross(dFdx(p),dFdy(p))));
   vec2 face=vec2(axis.x>axis.z?p.z:p.x,p.y);
   float tint=.85+.16*pigmentNoise(face*3.)+.11*pigmentNoise(face*15.);
   bool sloped=axis.y>.18 && axis.y<.97;
   vec2 cell=face*(sloped?vec2(2.85,3.25):vec2(1.26,2.45));
   cell.x+=.5*mod(floor(cell.y),2.);
   vec2 edge=abs(fract(cell)-.5);
   float fade=1.-smoothstep(.55,1.35,max(fwidth(face.x),fwidth(face.y))*3.);
   float seam=smoothstep(.38,.49,max(edge.x,edge.y));
   float wash=fleck(floor(cell))-.5;
   float masonry=step(.38,diffuseColor.r)*step(.18,diffuseColor.g);
   tint+=fade*(sloped?.29*wash-.28*seam:masonry*(.14*wash-.085*seam));
   diffuseColor.rgb*=tint;
 `,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
   if(distance(vColor.rgb,vec3(1.,.485,.082))<.025)
     totalEmissiveRadiance+=vec3(.95,.42,.065);
 `,
      );
}
