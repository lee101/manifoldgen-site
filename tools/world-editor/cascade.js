// Build a ribbon in metres. Heights are sampled across the stream as well as along it.
// On a sudden drop let the sheet run out from the lip before it meets the slope again.
export function cascade({ points, width }, ground, tide) {
  const cols = 16, radius = width / 2;
  const across = (j) => 1.14 * (2 * j / cols - 1);
  const samples = [];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i], [a, b] = points[i - 1];
    lengths.push(lengths[i - 1] + Math.hypot(x - a, z - b));
  }
  const length = lengths[lengths.length - 1];
  if (length < 0.001) return [];
  const steps = Math.min(384, Math.max(4, Math.ceil(length / 0.16))), step = length / steps;
  const reach = Math.max(1, Math.round(radius * 0.5 / step));
  let edge = 1;
  for (let i = 0; i <= steps; i++) {
    const s = i * step;
    while (edge < lengths.length - 1 && lengths[edge] <= s) edge++;
    const [a, b] = points[edge - 1], [x, z] = points[edge];
    const t = (s - lengths[edge - 1]) / (lengths[edge] - lengths[edge - 1] || 1);
    samples.push({ x: a + (x - a) * t, z: b + (z - b) * t, heights: [], bed: [] });
  }
  // Round hard joins left by widely spaced pointer events. Keep both ends
  // anchored and limit the filter to less than a quarter of the brush width.
  const rows = samples.map((p, i) => {
    const k = Math.min(i, steps - i, Math.floor(radius * .4 / step));
    if (!k) return p;
    const a = samples[i - k], b = samples[i + k];
    return { ...p, x: .25 * (a.x + 2*p.x + b.x), z: .25 * (a.z + 2*p.z + b.z) };
  });
  const at = (i) => rows[Math.min(steps, Math.max(0, i))];
  const level = (x, z) => Math.max(ground(x, z) + 0.14, tide + 0.08);
  let phase = 0, speed = 1.6, drop = 0;
  const landings = [];
  rows.forEach((row, i) => {
    const prev = at(i - 1), a = at(i - reach), b = at(i + reach);
    const angle = Math.atan2(b.z - a.z, b.x - a.x);
    row.dx = Math.sin(angle);
    row.dz = -Math.cos(angle);
    const r = radius * (1 + 0.05 * Math.sin(i * step * 1.4) + 0.08 * Math.sin(i * step * 0.63));
    for (let j = 0; j <= cols; j++) {
      const side = across(j) * r;
      const x = row.x + row.dx * side, z = row.z + row.dz * side;
      const floor = level(x, z);
      // An arc over a ledge, not a decal glued to a nearly vertical wall.
      let h = floor;
      for (let k = 1; k <= Math.min(i, 24); k++) {
        const d = k * step;
        h = Math.max(h, at(i - k).bed[j] - 0.23 * d - 0.76 * d * d);
      }
      row.bed.push(floor);
      row.heights.push(h);
    }
    const mid = cols / 2, h = row.heights[mid], fall = prev.heights[mid] - h;
    const grade = Math.max(0, Math.min(1, fall / step));
    // Integrate travel time. A falling sheet picks up speed over the whole
    // drop and coasts a short way into the pool before the current slows.
    const distance = Math.hypot(step, fall);
    const next = Math.sqrt(Math.max(0, speed * speed + 16 * fall));
    const drag = Math.exp(-distance * (1.5 - 1.47 * grade));
    const velocity = Math.min(12, Math.max(1.6, 1.6 + (next - 1.6) * drag));
    if (i) phase += 2 * distance / (speed + velocity);
    speed = velocity;
    row.phase = phase;
    row.grade = (speed - 1.6) / 10.4;
    row.r = r;
    if (grade > 0.48) drop += fall;
    else {
      if (drop > 1.6 && landings.length < 6) landings.push({ row, drop });
      drop = 0;
    }
  });

  // Triangle strips separated by repeated vertices. After xyz: the four paint
  // coordinates, then for ribbon vertices only the upstream direction.
  const vertices = [];
  function strip(list) {
    if (vertices.length) vertices.push(vertices[vertices.length - 1], list[0]);
    vertices.push(...list);
  }
  function bank(i, j) {
    // Leave room beyond the current for loose flecks of white water.
    const row = rows[i], u = across(j), side = u * row.r;
    const time = row.phase + .1 * row.grade * (row.heights[cols / 2] - row.heights[j]);
    return [row.x + row.dx * side, row.heights[j], row.z + row.dz * side, u, time, row.grade, 0, row.dz, -row.dx];
  }
  for (let j = 0; j < cols; j++) {
    const list = [];
    for (let i = 0; i <= steps; i++) list.push(bank(i, j), bank(i, j + 1));
    strip(list);
  }
  function eddy(row, size, impact) {
    // The wave surface, not the adjacent rocks, carries the impact rings.
    const openWater = level(row.x, row.z) < tide + .28;
    function point(u, v) {
      const drift = impact === 1 ? .32 : 0;
      const x = row.x + size * (u - drift * row.dz), z = row.z + size * (v + drift * row.dx);
      return [x, openWater ? tide + .09 : level(x, z) + .025, z, u, v, impact, 1];
    }
    for (let j = -6; j < 6; j++) {
      const list = [];
      for (let i = -6; i <= 6; i++) list.push(point(i / 6, j / 6), point(i / 6, (j + 1) / 6));
      strip(list);
    }
  }
  eddy(rows[0], radius * 1.25, 0);
  eddy(rows[steps], radius * 1.5, 0.4);
  if (drop > 1.6 && landings.length < 6) landings.push({ row: rows[steps], drop });
  for (const { row, drop } of landings) {
    eddy(row, radius * 3.35, 1);
    const scale = Math.min(width * 1.25, Math.sqrt(drop) * 1.6);
    const phase = Math.abs(row.x * 0.57 + row.z * 0.31) % 1;
    for (let i = 0; i < 144; i++) {
      const side = row.r * (2 * ((i * 0.618 + phase) % 1) - 1);
      const x = row.x + side * row.dx, z = row.z + side * row.dz;
      const y = level(x, z);
      strip([[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([u, v]) => [x, y, z, u, v, scale, i + 2 + phase, row.dz, -row.dx]));
    }
  }
  return vertices;
}

export const spray = /* glsl */ `
vec3 toss(vec4 mark, float t, vec2 forward, vec3 right, vec3 up) {
  // Foam rolls out along the surface; beads leave the curtain in staggered fans.
  float id = mark.w, seed = fract(id * .75487), fan = sin(id * 2.4);
  bool foam = id < 37., mist = id >= 114.;
  float age = fract(t * (foam ? .83 + seed * .57 : 1.15 + seed * .68) + id * .568);
  float arc = 4. * age * (1. - age);
  vec2 drift = forward * (.17 + seed * .58) + vec2(-forward.y, forward.x) * fan * .49;
  float apex = foam ? .055 + .23 * seed : .105 + .42 * seed * seed;
  vec3 p = vec3(drift.x * age, apex * arc, drift.y * age);
  float size = foam ? (.106 + .13 * age) : .004 + .012 * fract(id * .326);
  if (mist) {
    p *= vec3(1.4, 1.22, 1.4);
    size = .003 + .005 * seed;
  }
  size *= smoothstep(0., .14, age) * (1. - smoothstep(.56, 1., age));
  vec2 q = mark.xy;
  if (foam) {
    // Fan the rising spray away from the impact, then flatten as it settles.
    q.y *= .7 + .7 * (1. - age);
    q.x += q.y * dot(vec2(right.x,right.z),drift) * .8;
  } else {
    // Stretch the drop along its projected velocity, rounding it off at the apex.
    vec3 v = vec3(drift.x, 4. * apex * (1. - 2. * age), drift.y);
    vec2 screen = vec2(dot(v, right), dot(v, up));
    q += screen * dot(q, screen) * 1.15;
  }
  return mark.z * (p + size * (right * q.x + up * q.y));
}`;

export const wash = /* glsl */ `
float dabHash(vec2 p) {
  vec3 k = fract(p.xyx * vec3(.1031,.1030,.0973));
  k += dot(k, k.yzx + 33.33);
  return fract((k.x + k.y) * k.z);
}
float dab(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3. - 2. * f);
  return mix(mix(dabHash(i), dabHash(i+vec2(1,0)), f.x),
             mix(dabHash(i+vec2(0,1)), dabHash(i+1.), f.x), f.y);
}
// Tiny broken strokes, filtered in both axes for narrow ribbons and pools
// seen edge-on. Offset the smaller wash so their texel grids never align.
float flecks(vec2 p) {
  float px = max(fwidth(p.x), fwidth(p.y));
  float mask = .64*dab(p)+.36*dab(mat2(1.4,1.3,-1.3,1.4)*p+5.);
  return (1.-smoothstep(.27,.84,px))*smoothstep(.68,.82,mask);
}
vec4 cascadePaint(vec4 mark, float t) {
  vec3 white = vec3(.996,.985,.934), pale = vec3(.77,.91,.86);
  if (mark.w > 1.5) {
    vec2 p = mark.xy;
    float r = length(p);
    if (mark.w >= 37.) {
      float px = max(.05,.55*fwidth(r));
      float sun = dot(p,vec2(-.55,.83));
      float light = smoothstep(-.19,.18,sun+.35-r*.26);
      vec3 bead = mix(vec3(.43,.69,.76),white,light);
      bead = mix(bead,pale,.75*smoothstep(.54,.83,r));
      float glint = 1.-smoothstep(.1,.32,length(p-vec2(-.25,.34)));
      return vec4(mix(bead,vec3(1.),glint),1.-smoothstep(.78-px,.78+px,r));
    }
    float d = r + .46 * (dab(3.4*p + mark.w + t*.7)-.5);
    float lit = smoothstep(-.38,.08, p.y-.42*p.x+.2-d*.24);
    float froth = flecks(8.*p + mark.w + .32*t);
    vec3 mist = mix(vec3(.73,.86,.85),white,lit);
    float spatter = dab(22.*p+mark.w+.52*t);
    float billow = dab(6.*p+mark.w-.48*t);
    float edge = d-.12*froth+.29*(spatter-.5)+.36*(billow-.5);
    return vec4(mix(mist,white,froth),(.78+.22*froth)*(1.-smoothstep(.43,.96,edge)));
  }
  if (mark.w > .5) {
    vec2 p = mark.xy;
    float r = length(p);
    vec2 drift = p + .055*vec2(sin(9.*p.y+t),cos(8.*p.x-t));
    float d = r + .14*(dab(drift*4.+.4*t)-.5);
    // Thin advancing rims, torn into patches that trail off into clear water.
    vec2 outward = p / max(.14,r);
    vec2 wash = .38*outward + vec2(.32*d+.07*drift.x,d-.135*t);
    float lace = dab(10.*wash);
    float broken = dab(28.*wash+3.);
    float phase = 23.*d - 3.1*t + .95*(broken-.5);
    float rings = sin(phase);
    float rim = rings + 1.17*lace + .53*broken - .79;
    float aa = min(.36,.09*fwidth(phase));
    float foam = smoothstep(.68-aa,.97+aa,rim);
    float churn = mark.z*(1.-smoothstep(.18,.59,d+.37*(lace-.5)));
    float beads = flecks(28.*wash) + .73*flecks(51.*wash+7.);
    foam = min(1.,foam+churn+beads*smoothstep(-.5,.65,rim));
    vec3 c = mix(vec3(.22,.58,.57),pale,.48+.19*rings+.22*broken);
    float cover = (1.-smoothstep(.57,.98,d)) * (.12+.31*churn+.77*foam);
    return vec4(mix(c,white,foam),min(1.,cover));
  }
  // Both washes and their broken highlights travel downstream. No frame noise.
  float u = mark.x, steep = mark.z, flow = mark.y - t;
  float bend = dab(vec2(3.*u,1.9*flow));
  float q = u + .083*(bend-.5) + .025*sin(5.*u + 3.*flow);
  float px = fwidth(q);
  float close = 1.-smoothstep(.004,.022,px);
  float fine = 1.-smoothstep(.012,.069,px);
  float twist = dab(vec2(17.*q,7.*flow))-.5;
  q += .032*twist + .027*sin(4.*flow+6.*q);
  float fold = dab(vec2(5.*q,2.8*flow));
  float stroke = dab(vec2(14.*q,4.2*flow));
  float grain = dab(vec2(32.*q,6.5*flow));
  float body = .57*fold + .33*stroke + .1*bend;
  // The rock splits the flow into veils. Anchor the gaps to the channel,
  // not the moving highlights, so a split persists as the water falls.
  float channel = u+.046*sin(4.*mark.y+3.*u)+.032*twist;
  float seams = dab(vec2(5.*channel+2.3,1.36*mark.y));
  float split = smoothstep(.56,.86,seams)*smoothstep(.06,.49,steep);
  float veil = .5+.5*cos(10.*channel+1.3*mark.y);
  vec3 c = mix(vec3(.21,.44,.48),vec3(.49,.77,.71),smoothstep(.17,.72,body));
  c = mix(c, pale, clamp(.42*steep + .18*body+.32*veil,0.,1.));
  float broken = fine * (grain-.5);
  float foam = smoothstep(.60,.73,.64*stroke + .36*fold + .19*broken + .055*steep);
  float glint = smoothstep(.71,.82,grain+.26*(fold-.5)) * fine;
  // Thin brush hairs ride inside the larger folds. Keep their length in
  // travel time, so they stretch as the curtain accelerates.
  float hairs = dab(vec2(73.*q,10.*flow));
  float cracks = dab(vec2(52.*q,14.*flow));
  float fibers = close*(hairs-.5);
  float glints = smoothstep(.68,.85,hairs+.34*(cracks-.5));
  float edge = abs(q) + .063*(stroke-.5) + .07*fibers;
  float fringe = smoothstep(.74,.97,edge+.22*broken)*smoothstep(.23,.68,stroke);
  float lace = flecks(vec2(39.*q,18.*flow));
  float froth = .73*foam+.55*glint+fringe+.52*glints*close+.4*veil*steep;
  froth += lace*smoothstep(.41,.7,stroke);
  c += .16*broken + .27*fibers + close*.09*(cracks-.5);
  c = mix(c, pale, smoothstep(.38,.8,froth));
  c = mix(c, white, smoothstep(.59,1.12,froth+.47*fibers));
  float fleck = lace*.91 + glints*.44*close*smoothstep(.41,.72,stroke);
  float alpha = (1.-smoothstep(.65,1.03,edge+.09*broken))*(.94-.49*split);
  c = mix(c,vec3(.17,.30,.32),split*.85);
  float dust = fleck*(1.-smoothstep(.98,1.11,abs(u)));
  return vec4(mix(c,white,min(1.,dust)),max(alpha,min(1.,dust)));
}`;
