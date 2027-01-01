// Shared between the lit preview and unlit UV-space export passes.
// Normals represent only small surface detail; relief is already in the mesh.
export const pigment = /* glsl */ `
varying vec3 earth;
float hashSoil(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float soil(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hashSoil(i),hashSoil(i+vec2(1,0)),f.x),
    mix(hashSoil(i+vec2(0,1)),hashSoil(i+1.),f.x),f.y);
}
float relief(vec2 p){
  return .65*soil(p*1.4)+.35*soil(p*3.2);
}
vec3 surfaceColor(vec3 base){
  float r=relief(earth.xz);
  float brush=soil(earth.xz*vec2(.27,.43)+earth.y*.19);
  float ledge=smoothstep(.58,.7,fract(earth.y*.63+.23*brush));
  return base*(.8+.23*brush+.17*r-.06*ledge);
}
float grit(){
  return mix(.53,.94,smoothstep(-.15,2.,earth.y))-.14*relief(earth.xz);
}
`;

export function finishTerrain(shader) {
  shader.vertexShader =
    "varying vec3 earth;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nearth=position;",
    );
  shader.fragmentShader =
    pigment +
    shader.fragmentShader
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb=surfaceColor(diffuseColor.rgb);",
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor=grit();",
      );
}
