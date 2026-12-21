import * as T from "three";
// A world is three 208 m chapters: an approach, a wide open bowl, and a finale.
export const size = 26,
  chapter = 208,
  span = chapter * 3,
  names = [
    "Pine Valley",
    "Sunken Dunes",
    "Whale Lagoon",
    "Old Town",
    "Aurora Rift",
    "Ember Caldera",
    "Glowcap Forest",
  ],
  drops = [
    "AVALANCHE RUN",
    "THE GREAT DUNE",
    "THUNDER FALLS",
    "THE BOULEVARD",
    "THE ABYSS",
    "MAGMA CHUTE",
    "SPORE CANYON",
  ];
let offset = 0;
export let adventure=false;
export function select(i) {
  adventure=i>=names.length;
  offset = adventure?0:i;
}
export const zone = (s) => adventure?0:
  (Math.floor(Math.max(0, s) / span) + offset) % names.length;
const { sin, cos, abs, PI } = Math;
const smooth = (x, a, b) => T.MathUtils.smoothstep(x, a, b);
export const local = (s) => Math.max(0, s) % span;
export const step = (s) => Math.max(0, s) % chapter;
export const part = (s) => Math.floor(local(s) / chapter);
// 0 on the narrow run, 1 in the middle of the open bowl.
export function wide(s) {
  if(adventure)return 0;
  const d = local(s);
  return smooth(d, 200, 258) * (1 - smooth(d, 366, 424));
}
// How strongly the big drop pulls the sled forward.
export function plunge(s) {
  if(adventure)return 0;
  const d = local(s);
  return smooth(d, 258, 292) * (1 - smooth(d, 345, 400));
}
export function blend(s, k) {
  const d = local(s),
    v = smooth(d, span - 47, span);
  return +(zone(s) === k) * (1 - v) + +(zone(s + span) === k) * v;
}
const room = [4.2, 6, 6.4, 3.2, 3, 5, 5.4];
export function edge(s) {
  if(adventure)return 4.52;
  const k = zone(s),
    d = local(s),
    a = smooth(d, 0, 36) * (1 - smooth(d, span - 36, span));
  return (
    4.52 +
    (k === 1
      ? 4.4 + 1.2 * sin(d * 0.095)
      : k === 2
        ? 4.7 + 1.5 * sin(d * 0.091)
        : k === 4
          ? 2.3 + 0.6 * cos(d * 0.11)
          : k === 5
            ? 4.1 + 0.5 * sin(d * 0.083)
            : k === 6
              ? 4.3 + 0.7 * sin(d * 0.077)
              : 0) *
      a +
    room[k] * wide(s)
  );
}
export const splits = (s) => [1, 2, 5, 6].includes(zone(s)) && part(s) !== 1;
export const fork = (s) =>
  splits(s) ? smooth(step(s), 48, 83) * (1 - smooth(step(s), 119, 161)) : 0;
const lean = (s) => (Math.floor(Math.max(0, s) / span) % 2 ? 1 : -1);
export function path(s, side = -1) {
  const k = zone(s),
    d = step(s),
    f = fork(s),
    w = wide(s);
  const bend =
    (k === 0 ? 2.84 : k === 3 ? 2.1 : k === 4 ? 4.95 : 3.37) *
    sin(((d - 47) * PI) / 64 + Math.floor(s / chapter) * 1.72) *
    smooth(d, 45, 82) *
    (1 - smooth(d, 164, 205));
  return (
    bend * (1 - f) * (1 + 0.15 * w) +
    side * f * (5.4 + sin(0.093 * s) * 0.77) -
    lean(s) * w * 0.33 * edge(s)
  );
}
// A second trail on the far side of each open bowl.
export const alt = (s) =>
  lean(s) * wide(s) * 0.64 * edge(s) + 0.7 * sin(s * 0.09);
export function road(s) {
  if(adventure)return 0;
  const d = step(s),
    c = zone(s);
  return (
    5 * sin(s * 0.023) -
    3 * sin(s * 0.038) +
    1.9 * sin(s * 0.061) +
    (c === 3 ? 0 : c === 0 ? 4 : 9) *
      sin(((d - 36) * PI) / 78) *
      smooth(d, 29, 94) *
      (1 - smooth(d, 157, 208))
  );
}
const fall = [7, 8, 6, 4, 8, 7, 7];
export function grade(s) {
  if(adventure)return 0;
  const d = local(s),
    k = zone(s);
  const dip =
    k === 1
      ? 3.4 * sin(d * 0.097)
      : k === 2
        ? 0.48 * sin(d * 0.052)
        : k === 4
          ? 5 * sin(d * 0.079)
          : k === 5
            ? 2.4 * sin(d * 0.071)
            : k === 6
              ? 2.8 * sin(d * 0.083)
              : 0;
  // Climb to a crest, then fall away so the whole valley opens up.
  const crest =
    fall[k] *
    sin(((d - 208) * PI) / 104) *
    smooth(d, 208, 246) *
    (1 - smooth(d, 378, 416));
  const calm =
    k === 2 ? smooth(d, 0, 38) * (1 - smooth(d, span - 38, span)) : 0;
  return (
    -0.14 * s +
    (1 - 0.78 * calm) * (1.52 * sin(s * 0.068) + 0.5 * sin(s * 0.105)) +
    dip * smooth(d, 5, 41) * (1 - smooth(d, span - 42, span)) +
    crest
  );
}
export function bank(s, x) {
  if(adventure)return 0;
  const k = zone(s);
  if (k === 0 || k === 3) return 0;
  const d = local(s),
    a = abs(x),
    fade = smooth(d, 0, 27) * (1 - smooth(d, span - 24, span));
  if (!fade) return 0;
  if (k === 1)
    return (
      fade *
      (Math.min(a * a, 186) * 0.029 +
        x * 0.145 * sin(d * 0.123) * (a > 40 ? 40 / a : 1) +
        Math.min(a / 11, 1) * 1.3 * sin(x * 0.38 + d * 0.132) +
        Math.min(90, Math.max(0, a - 12)) * 0.22 * sin(0.21 * x + d * 0.082))
    );
  if (k === 2)
    return (
      fade *
      (0.064 * sin(d * 0.133 + x * 0.22) +
        0.036 * cos(d * 0.19 - x * 0.28) +
        0.43 * Math.exp(-(((step(s) - 147 + 0.52 * sin(x * 0.48)) / 7.2) ** 2)))
    );
  const e = edge(s);
  if (k === 4)
    return (
      fade * (Math.min(0.074, 0.51 / e) * x * x + 0.18 * sin(d * 0.11) * x)
    );
  // A basalt causeway raised above a lake of lava.
  if (k === 5)
    return (
      fade *
      (0.016 * Math.min(a, e) ** 2 +
        0.05 * x * sin(d * 0.09) * (a > e ? e / a : 1) -
        5.4 * smooth(a, e + 1, e + 4.4))
    );
  return (
    fade *
    (0.42 * sin(d * 0.11 + x * 0.16) +
      0.3 * cos(d * 0.19 - x * 0.22) +
      Math.min(60, Math.max(0, a - e)) *
        0.17 *
        (1 + 0.6 * sin(d * 0.05 + x * 0.06)))
  );
}
export const slope = (s, x = 0) =>
  Math.atan(
    (grade(s + 1) - grade(s - 1) + bank(s + 1, x) - bank(s - 1, x)) * 0.5,
  );
export const tilt = (s, x) => Math.atan(bank(s, x + 0.5) - bank(s, x - 0.5));
export const waterTime = { value: 0 };
export function decorate(material, k) {
  if (k === 3) return;
  material.customProgramCacheKey = () => "land" + k;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clockTime = waterTime;
    shader.fragmentShader =
      "uniform float clockTime;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
   vec2 xy=vMapUv*vec2(9.,13.);
   float t=clockTime;
   ${
     k === 0
       ? `
     vec2 snowCell=xy*14.;
     float speckle=fract(52.92*fract(dot(floor(snowCell),vec2(.06711056,.00583715))));
     vec2 center=fract(snowCell)-.5;
     float tickle=pow(.5+.5*sin(speckle*227.+t*3.),10.);
     float glint=step(.86,speckle)*(1.-smoothstep(.0,.29,length(center)))*tickle;
     float taper=1.-smoothstep(8.,27.,length(vViewPosition));
     float ribbon=.24*sin(.57*xy.y)+.09*sin(.39*xy.x+.85*xy.y);
     float ski=sin((xy.x+ribbon)*29.);
     float rut=abs(abs(xy.x+.36*sin(xy.y*.22))-3.37);
     float groove=exp(-rut*rut*7.);
     outgoingLight*=vec3(.94,.98,1.)*(1.+(.012+.019*groove)*ski*taper);
     outgoingLight+=vec3(.92,1.,1.)*glint*taper;
     outgoingLight-=vec3(.079,.052,.019)*groove;
     `
       : k === 1
         ? `
     float dune=xy.y+.36*sin(xy.x*1.43+xy.y*.48332)+.14*sin(xy.x*2.5);
     float line=sin(16.*dune);
     outgoingLight*=.98+.059*line*(1.-smoothstep(3.,21.,length(vViewPosition)));
     outgoingLight+=vec3(.18,.052,.001)*pow(.5+.5*sin(dune*4.83+4.*xy.x-t*3.),14.);
   `
         : k === 2
           ? `
     // Small chop changes the reflection only. Large foam crests mark launch points.
     float dist=length(vViewPosition);
     float nearFade=1.-smoothstep(9.,73.,dist);
     vec2 q=xy+vec2(.22*sin(xy.y*.68+t),.38*sin(xy.x*.85-t*.68));
     float w=sin(q.y*2.35+.84*sin(q.x*1.6+t*.74)+t*1.65);
     float chop=.5*sin(q.y*5.31+q.x*1.86-t*1.02)+.5*cos(q.x*2.72-q.y*3.5+t*.77);
     float flow=.5*sin(q.x*1.25+q.y*.89-t*.81)+.5*cos(q.x*.5-q.y*1.95+t*.91);
     float crest=1.-smoothstep(0.,5.8,abs(mod(xy.y,208.)-147.+1.5*flow));
     float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
     vec3 pool=mix(vec3(.006,.26,.38),vec3(.008,.88,.77),smoothstep(-.7,.8,flow*.44+sin(xy.x*.48+.23*xy.y)*.48));
     vec3 reflection=mix(vec3(.069,.56,.95),vec3(.61,.93,.99),smoothstep(.1,1.,w+.44*chop));
     vec3 lake=mix(outgoingLight,pool,.50);
     lake=mix(lake,reflection,clamp(.1+.75*rim+.15*chop,0.,.89));
     float lace=pow(max(0.,1.-abs(flow+.44*chop)),14.);
     lake+=vec3(.17,.35,.26)*lace*nearFade;
     float foam=smoothstep(.66,1.05,.36*w+.36*chop+.26*flow+crest);
     float sunpath=exp(-.13*abs(xy.x+dist*.3+flow*2.));
     float sparkle=smoothstep(1.24,1.68,w+.75*chop+.16*sin(q.y*13.+t))*(.15+.95*sunpath);
     outgoingLight=mix(lake,vec3(.86,1.,1.),foam*.81)+vec3(1.,.91,.69)*sparkle*nearFade;
   `
           : k === 5
             ? `
     float lava=smoothstep(.3,.62,vColor.r-vColor.b);
     vec2 q=xy*.31;
     q+=.55*vec2(sin(q.y*1.3+t*.16),cos(q.x*1.1-t*.12));
     float cell=abs(sin(q.x+1.7*sin(q.y*.6)))*abs(sin(q.y*.9+1.3*sin(q.x*.7)));
     float vein=pow(1.-min(1.,cell*1.5),9.);
     vec3 molten=mix(vec3(.42,.025,.008),vec3(1.9,.62,.09),pow(1.-cell,3.2));
     outgoingLight+=vec3(1.05,.2,.02)*vein*(.42+.2*sin(t*1.7+xy.y*.22));
     outgoingLight=mix(outgoingLight,molten,lava);
   `
             : k === 6
               ? `
     vec2 id=floor(xy*.62),g=fract(xy*.62)-.5;
     float r=fract(sin(dot(id,vec2(12.98,78.23)))*4375.85);
     g+=.27*vec2(cos(r*40.),sin(r*31.));
     float dotty=(1.-smoothstep(.03,.17,length(g)))*step(.62,r);
     outgoingLight+=mix(vec3(.05,1.,.72),vec3(.95,.22,.95),step(.84,r))*dotty*(.55+.45*sin(t*1.6+r*30.));
     outgoingLight+=vec3(.03,.42,.42)*pow(.5+.5*sin(xy.y*.21-t*2.4+.5*sin(xy.x*.4)),18.);
   `
               : `
   float line=abs(sin(2.15*xy.x+.35*sin(1.45*xy.y+t)));
   outgoingLight+=vec3(.23,.48,1.)*(.15+.75*pow(line,32.));`
   }
   #include <opaque_fragment>`,
      );
  };
}