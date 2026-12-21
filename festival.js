import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  size,
  span,
  zone,
  local,
  road,
  grade,
  edge,
  blend,
} from "./terrain.js";

// Festival bunting, lanterns and fireworks for Pine Valley and Old Town.
//
// Everything lives in six instanced meshes. Strands are written into the
// instance buffers once per 26 m tile. All cloth, rope and lantern motion runs
// in the vertex shader, so a normal frame only moves one group.
//
// World layouts come from Math.random, so this file keeps its own sequence.

const { PI, sin, cos, abs, max, min, hypot, floor } = Math;
const PINE = 0,
  TOWN = 3;
const AHEAD = 10; // tiles, matching the far end of the built world

// [left mast, right mast, style, cloth shape], in metres along the world.
// Pine keeps clear of the gondola cables (31 + 104k) and the railway bridges
// (98 and 490, 25 m each side). Old Town keeps clear of the two kitchens
// (104-130 and 520-546).
const TRIANGLE = 0,
  SWALLOW = 1,
  SHIELD = 2;
const sites = {
  [PINE]: [
    [10, 15, "flags", SWALLOW],
    [20, 15, "mixed", TRIANGLE],
    [48, 44, "flags", TRIANGLE],
    [62, 66, "mixed", SHIELD],
    [146, 150, "flags", SWALLOW],
    [170, 166, "mixed", TRIANGLE],
    [192, 196, "flags", SHIELD],
    [268, 262, "flags", TRIANGLE],
    [296, 302, "mixed", SWALLOW],
    [368, 362, "flags", SHIELD],
    [392, 398, "mixed", TRIANGLE],
    [422, 418, "flags", SWALLOW],
    [526, 530, "flags", TRIANGLE],
    [570, 566, "mixed", SHIELD],
    [592, 596, "flags", SWALLOW],
  ],
  [TOWN]: [
    [10, 15, "flags", SWALLOW],
    [20, 15, "lights"],
    [40, 36, "flags", SHIELD],
    [57, 61, "lights"],
    [82, 78, "flags", TRIANGLE],
    [142, 146, "lights"],
    [166, 162, "flags", SWALLOW],
    [184, 188, "lights"],
    [208, 204, "flags", SHIELD],
    [230, 236, "lights"],
    [260, 254, "flags", TRIANGLE],
    [284, 290, "lights"],
    [314, 308, "flags", SWALLOW],
    [338, 344, "lights"],
    [368, 362, "flags", SHIELD],
    [392, 398, "lights"],
    [420, 416, "flags", TRIANGLE],
    [440, 444, "lights"],
    [466, 462, "flags", SWALLOW],
    [486, 490, "lights"],
    [562, 566, "lights"],
    [586, 582, "flags", SHIELD],
    [604, 608, "lights"],
  ],
};
// Sky lanterns drift up beside the opening street and the Boulevard.
const drifters = Array.from({ length: 27 }, (_, i) => ({
  d: i < 7 ? 34 + i * 9 : 226 + (i - 7) * 9.4,
  side: i % 2 ? 1 : -1,
  x: 14 + ((i * 11.3) % 25),
  phase: (i * 0.618034) % 1,
  size: 0.95 + 0.35 * ((i * 0.37) % 1),
}));

const rgb = (hex) => new T.Color(hex).toArray();
const cream = rgb(0xfff0cf),
  ink = rgb(0x1f3767),
  berry = rgb(0xc92b3c),
  straw = rgb(0xffd98a);
// Cloth colour, then the colour printed on it.
const cloths = {
  [PINE]: [
    [rgb(0xe23a2e), cream],
    [rgb(0xffb52e), berry],
    [rgb(0x14808c), cream],
    [cream, berry],
    [rgb(0x274c93), straw],
    [rgb(0xff7a52), cream],
  ],
  [TOWN]: [
    [rgb(0xd23b68), cream],
    [rgb(0xffb43c), ink],
    [rgb(0x23897f), cream],
    [cream, rgb(0x8c2f6e)],
    [rgb(0x5a3f96), straw],
    [rgb(0x2f6fb5), cream],
  ],
};
const amber = rgb(0xffa437),
  honey = rgb(0xffc766),
  rose = rgb(0xff7550),
  candle = rgb(0xffd48a);

// --- Shared GLSL -----------------------------------------------------------
const strandGLSL = `
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aC; // sag, phase, position on the rope 0..1, rope length
attribute vec4 aD;
attribute vec4 aTint; // rgb, how strongly it is lit
uniform float uTime;
vec3 ropeAt(float u){
  float arc=4.*u*(1.-u);
  vec3 p=mix(aA,aB,u);
  p.y-=aC.x*arc*(1.+.025*sin(uTime*.83+aB.x));
  p.z+=aC.x*arc*.13*sin(uTime*.71+aB.x*.7+u*1.8);
  return p;
}
`;
const hangGLSL = `
// Sky lanterns keep their speed in aB.x and their climb in aB.y.
float drift(){return fract(uTime*aB.x+aC.y);}
float driftScale(){
  float f=drift();
  return smoothstep(0.,.12,f)*(1.-smoothstep(.8,1.,f));
}
// Something hanging from the rope, or a sky lantern when loose is 1.
vec3 hang(vec3 p,float loose){
  float ph=aC.y*6.2832;
  if(loose>.5)
    return aA+p*driftScale()+vec3(1.3*sin(uTime*.31+ph),aB.y*drift(),sin(uTime*.26+ph*1.7));
  p.x-=p.y*.055*sin(uTime*1.27+ph);
  p.z-=p.y*.09*sin(uTime*.94+ph*1.7);
  return ropeAt(aC.z)+p;
}
`;
// aD: shape, motif, width, length. In all three cuts, g.x runs across the
// pennant (-.5 to .5) and g.y runs down it (0 to 1).
const clothGLSL = `
float clothWidth(vec2 g){return aD.x<.5?1.-.95*g.y:1.;}
float clothDrop(vec2 g){
  float fold=1.-abs(2.*g.x);
  return g.y*(aD.x<.5?1.:aD.x<1.5?1.-.3*fold:.68+.32*fold);
}
vec3 cloth(vec2 g){
  float fall=clothDrop(g);
  float across=g.x*clothWidth(g)*aD.z;
  float ph=aC.y*6.2832;
  vec3 lineDir=normalize(aB-aA);
  vec3 wind=normalize(cross(vec3(0.,1.,0.),lineDir));
  float lean=.13+.17*sin(uTime*1.05+aC.z*5.+aB.x)+.06*sin(uTime*2.3+ph);
  float ripple=.085*sin(5.2*fall+2.4*g.x-uTime*4.1+ph);
  float z=aD.w*fall*(lean*fall+ripple);
  float y=aD.w*fall*(1.-.45*lean*lean*fall);
  return ropeAt(aC.z+across/aC.w)+wind*z-vec3(0.,y,0.);
}
`;

// --- Artwork ---------------------------------------------------------------
// Eight folk-art motifs, drawn as white masks. Colours come per pennant.
function motifs() {
  const cell = 128,
    c = document.createElement("canvas");
  c.width = cell * 4;
  c.height = cell * 2;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = g.strokeStyle = "#fff";
  g.lineCap = g.lineJoin = "round";
  const spin = (n, draw) => {
    for (let i = 0; i < n; i++) {
      g.save();
      g.rotate((i * PI * 2) / n);
      draw(i);
      g.restore();
    }
  };
  const line = (w, ...p) => {
    g.lineWidth = w;
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const shape = (...p) => {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  const dot = (x, y, r) => {
    g.beginPath();
    g.arc(x, y, r, 0, PI * 2);
    g.fill();
  };
  const petal = (r, w, from) => {
    g.beginPath();
    g.moveTo(0, -from);
    g.quadraticCurveTo(w, -(from + r) / 2, 0, -r);
    g.quadraticCurveTo(-w, -(from + r) / 2, 0, -from);
    g.fill();
  };
  const cutOut = (draw) => {
    g.fillStyle = g.strokeStyle = "#000";
    draw();
    g.fillStyle = g.strokeStyle = "#fff";
  };
  const art = [
    // Snowflake
    () =>
      spin(6, () => {
        line(8, [0, 0], [0, -48]);
        line(7, [-13, -41], [0, -28], [13, -41]);
      }),
    // Edelweiss
    () => {
      spin(8, (i) => petal(i % 2 ? 40 : 50, 20, 8));
      cutOut(() => dot(0, 0, 15));
      dot(0, 0, 10);
    },
    // Star
    () =>
      shape(
        ...Array.from({ length: 10 }, (_, i) => {
          const r = i % 2 ? 21 : 50,
            a = (i * PI) / 5;
          return [r * sin(a), 3 - r * cos(a)];
        }),
      ),
    // Heart, with a small cut-out flower
    () => {
      g.beginPath();
      g.moveTo(0, 46);
      g.bezierCurveTo(-72, -4, -42, -56, 0, -24);
      g.bezierCurveTo(42, -56, 72, -4, 0, 46);
      g.fill();
      cutOut(() => spin(5, () => dot(0, -13, 6)));
    },
    // Twin peaks under a small sun
    () => {
      shape([-50, 38], [-14, -34], [6, 4], [18, -14], [50, 38]);
      cutOut(() => line(6, [-28, 2], [-19, -7], [-11, 2], [-3, -8]));
      dot(27, -34, 9);
    },
    // Chevrons
    () => {
      for (const y of [-30, 0, 30])
        line(12, [-38, y + 13], [0, y - 13], [38, y + 13]);
    },
    // Sun
    () => {
      dot(0, 0, 21);
      spin(12, () => shape([-6, -28], [6, -28], [0, -50]));
    },
    // Tulip cross
    () => {
      spin(4, () => {
        petal(50, 19, 14);
        dot(23, -23, 6);
      });
      shape([0, -11], [11, 0], [0, 11], [-11, 0]);
    },
  ];
  art.forEach((draw, i) => {
    g.save();
    g.translate(((i % 4) + 0.5) * cell, (floor(i / 4) + 0.5) * cell);
    draw();
    g.restore();
  });
  const tex = new T.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

// --- Geometry --------------------------------------------------------------
// Merges [geometry, colour, part] pieces into one vertex-coloured mesh.
function painted(pieces) {
  return mergeGeometries(
    pieces.map(([geo, color, part = 0]) => {
      const g = geo.index ? geo.toNonIndexed() : geo,
        n = g.attributes.position.count,
        c = new Float32Array(n * 3),
        col = rgb(color);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute("color", new T.BufferAttribute(c, 3));
      g.setAttribute(
        "aPart",
        new T.BufferAttribute(new Float32Array(n).fill(part), 1),
      );
      g.deleteAttribute("uv");
      return g;
    }),
  );
}

// A slim festival mast. The origin is the top, so any height can be planted by
// sinking the foot into the ground.
const MAST = 16;
function mastGeometry() {
  const brass = 0xffb62e,
    pole = new T.CylinderGeometry(0.075, 0.12, MAST, 8);
  pole.translate(0, -MAST / 2, 0);
  // A ribbon wound around the pole.
  const pts = [],
    idx = [],
    turns = 7,
    n = turns * 9;
  for (let i = 0; i <= n; i++) {
    const v = i / n,
      a = v * turns * PI * 2,
      y = -0.7 - v * (MAST - 1.2);
    for (const drop of [0, 0.34]) {
      const r = 1.1 * (0.082 + (0.045 * (drop - y)) / MAST);
      pts.push(r * sin(a), y - drop, r * cos(a));
    }
    const k = i * 2;
    if (i < n) idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const ribbon = new T.BufferGeometry();
  ribbon.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
  ribbon.setIndex(idx);
  ribbon.computeVertexNormals();
  const star = new T.Shape(
    Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 0.13 : 0.31,
        a = (i * PI) / 5;
      return new T.Vector2(r * sin(a), r * cos(a));
    }),
  );
  const pieces = [
    [pole, 0x20365f],
    [ribbon, 0xf6e2b8],
    [new T.SphereGeometry(0.15, 10, 7).translate(0, 0.08, 0), brass],
    [
      new T.ExtrudeGeometry(star, {
        depth: 0.07,
        bevelEnabled: false,
      }).translate(0, 0.5, -0.035),
      brass,
    ],
    // A fir wreath with berries.
    [
      new T.TorusGeometry(0.3, 0.095, 6, 14).translate(0, -0.72, 0.15),
      0x1f6b4b,
    ],
    // The lamp bracket reaches back up the track, clear of the riding line.
    [
      new T.CylinderGeometry(0.03, 0.03, 0.9, 5)
        .rotateX(PI / 2)
        .translate(0, -2.5, 0.45),
      brass,
    ],
    [
      new T.CylinderGeometry(0.022, 0.022, 0.72, 5)
        .rotateX(PI / 4)
        .translate(0, -2.77, 0.3),
      brass,
    ],
  ];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * PI * 2;
    pieces.push([
      new T.IcosahedronGeometry(0.048).translate(
        0.3 * sin(a),
        -0.72 + 0.3 * cos(a),
        0.25,
      ),
      0xe5383b,
    ]);
  }
  const g = painted(pieces);
  g.deleteAttribute("aPart");
  return g;
}

// aPart: 0 cord, 1 paper, 2 brass, 3 star. Unused parts collapse to a point.
function lanternGeometry() {
  const profile = [
    [0.15, -0.7],
    [0.27, -0.61],
    [0.345, -0.48],
    [0.365, -0.35],
    [0.345, -0.22],
    [0.27, -0.09],
    [0.15, 0],
  ].map((p) => new T.Vector2(...p));
  const brass = 0xc98a2c;
  const pieces = [
    [
      new T.CylinderGeometry(0.014, 0.014, 1, 3, 1, true).translate(0, -0.5, 0),
      0x2b2a44,
      0,
    ],
    [new T.LatheGeometry(profile, 12), 0xffffff, 1],
    [
      new T.CylinderGeometry(0.12, 0.17, 0.09, 8).translate(0, 0.03, 0),
      brass,
      2,
    ],
    [
      new T.CylinderGeometry(0.17, 0.12, 0.08, 8).translate(0, -0.73, 0),
      brass,
      2,
    ],
    [new T.ConeGeometry(0.055, 0.34, 5).translate(0, -0.93, 0), 0xd9443c, 2],
  ];
  // A many-pointed paper star, as hung over Alpine streets in winter.
  const core = new T.IcosahedronGeometry(0.21).attributes.position,
    spikes = [];
  for (let i = 0; i < core.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
        new T.Vector3().fromBufferAttribute(core, i + k),
      ),
      tip = a.clone().add(b).add(c).setLength(0.62);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ])
      spikes.push(...u.toArray(), ...v.toArray(), ...tip.toArray());
  }
  const star = new T.BufferGeometry();
  star.setAttribute("position", new T.Float32BufferAttribute(spikes, 3));
  star.translate(0, -0.6, 0);
  star.computeVertexNormals();
  pieces.push([star, 0xffffff, 3]);
  return painted(pieces);
}

// --- Instance storage ------------------------------------------------------
const layout = { aA: 3, aB: 3, aC: 4, aD: 4, aTint: 4 };
function batch(source, capacity, extra) {
  const geometry = new T.InstancedBufferGeometry(),
    fields = { ...layout, ...extra },
    arrays = {};
  geometry.setIndex(source.index);
  for (const name in source.attributes)
    geometry.setAttribute(name, source.attributes[name]);
  for (const name in fields) {
    arrays[name] = new Float32Array(capacity * fields[name]);
    geometry.setAttribute(
      name,
      new T.InstancedBufferAttribute(arrays[name], fields[name]).setUsage(
        T.DynamicDrawUsage,
      ),
    );
  }
  // One harmless instance, so the loading render compiles the shader.
  arrays.aB[0] = arrays.aC[3] = 1;
  geometry.instanceCount = 1;
  let count = 0;
  return {
    geometry,
    clear() {
      count = 0;
    },
    push(values) {
      if (count >= capacity) return;
      for (const name in fields)
        arrays[name].set(values[name], count * fields[name]);
      count++;
    },
    flush(mesh) {
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      for (const name in fields) geometry.attributes[name].needsUpdate = true;
    },
  };
}

// --- Fireworks -------------------------------------------------------------
const SHELLS = 3,
  STARS = 110,
  RISE = 1,
  LIFE = 2.7;
const shows = [
  [0xffc25a, 0xfff0c0],
  [0xff5f86, 0xffd9a0],
  [0x4fd8d0, 0xe8fff0],
  [0xb48aff, 0xffc8e8],
].map((pair) => pair.map(rgb));
function createFireworks(scene) {
  const quad = new T.PlaneGeometry(2, 2),
    g = new T.InstancedBufferGeometry(),
    dir = [],
    info = [];
  g.setIndex(quad.index);
  g.setAttribute("position", quad.attributes.position);
  for (let k = 0; k < SHELLS; k++)
    for (let i = 0; i < STARS; i++) {
      const y = 1 - (2 * (i + 0.5)) / STARS,
        r = Math.sqrt(1 - y * y),
        a = i * 2.39996;
      dir.push(r * cos(a), y, r * sin(a));
      info.push(k, i, (i * 0.7548777) % 1);
    }
  g.setAttribute(
    "aDir",
    new T.InstancedBufferAttribute(new Float32Array(dir), 3),
  );
  g.setAttribute(
    "aInfo",
    new T.InstancedBufferAttribute(new Float32Array(info), 3),
  );
  g.instanceCount = SHELLS * STARS;
  const four = () =>
      Array.from({ length: SHELLS }, () => new T.Vector4(0, 0, -200, 99)),
    three = () => Array.from({ length: SHELLS }, () => new T.Vector3());
  const uniforms = {
    uBurst: { value: four() }, // centre, age
    uLook: { value: four() }, // radius, ring, tilt
    uFrom: { value: three() },
    uTo: { value: three() },
  };
  const life = LIFE.toFixed(2),
    rise = RISE.toFixed(2);
  const mesh = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `
uniform vec4 uBurst[${SHELLS}];
uniform vec4 uLook[${SHELLS}];
uniform vec3 uFrom[${SHELLS}];
uniform vec3 uTo[${SHELLS}];
attribute vec3 aDir;
attribute vec3 aInfo; // shell, star, random
varying vec2 vP;
varying vec3 vGlow;
vec3 star(vec4 burst,vec4 look,float age){
  vec3 d=aDir;
  if(look.y>.5&&aInfo.z<.62){
    // A tilted ring around a loose heart.
    float a=aInfo.y*2.39996;
    d=normalize(vec3(cos(a),sin(a)*look.z,sin(a)));
  } else d*=look.y>.5?.42:.8+.2*aInfo.z;
  return burst.xyz+d*look.x*(1.-exp(-2.5*age))-vec3(0.,1.25*age*age,0.);
}
void main(){
  int k=int(aInfo.x+.5);
  vec4 burst=uBurst[k];
  vec4 look=uLook[k];
  float age=burst.w;
  vP=position.xy;
  vGlow=vec3(0.);
  gl_Position=vec4(2.,2.,2.,1.);
  if(age>${life}||age<-${rise})return;
  vec3 head;
  vec3 tail;
  float width;
  float power;
  if(age<0.){
    // One small spark climbs to the opening point.
    if(aInfo.y>.5)return;
    float u=1.+age/${rise};
    head=burst.xyz-vec3(0.,34.*(1.-u)*(1.-u),0.);
    tail=head-vec3(0.,.4+5.*(1.-u),0.);
    width=.3;
    power=.75*smoothstep(0.,.25,u)*(1.-.5*u);
  } else {
    float u=age/${life};
    head=star(burst,look,age);
    tail=star(burst,look,max(0.,age-.16));
    width=.34*(1.-.45*u);
    power=(1.-smoothstep(.45,1.,u))*(1.-.42*step(.6,u)*(.5+.5*sin(age*24.+aInfo.y*2.1)));
  }
  vec4 a=modelViewMatrix*vec4(head,1.);
  vec4 b=modelViewMatrix*vec4(tail,1.);
  vec2 along=a.xy-b.xy;
  float len=length(along);
  along=len>.0001?along/len:vec2(0.,1.);
  vec4 p=mix(b,a,position.y*.5+.5);
  p.xy+=vec2(-along.y,along.x)*position.x*width+along*position.y*width;
  if(age>=0.&&aInfo.y<.5){
    // The first star doubles as the opening flash.
    p=modelViewMatrix*vec4(burst.xyz,1.);
    p.xy+=position.xy*look.x*.9;
    power=.5*exp(-6.5*age);
  }
  vGlow=power*mix(uTo[k],uFrom[k],smoothstep(0.,.55,age/${life}+.3*aInfo.z));
  gl_Position=projectionMatrix*p;
}`,
      fragmentShader: `
varying vec2 vP;
varying vec3 vGlow;
void main(){
  float d=1.-min(1.,length(vP));
  gl_FragColor=vec4(vGlow*(d*d*1.5+d*d*d*d*d*d),1.);
  #include <colorspace_fragment>
}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);

  const shells = Array.from({ length: SHELLS }, () => ({
    age: 99,
    x: 0,
    y: 0,
    z: 0,
    road: 0,
    s: 0,
  }));
  let seed = 90417,
    wait = 1.6,
    side = 1,
    answer = false;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function launch(s) {
    const k = shells.findIndex((e) => e.age > LIFE);
    if (k < 0) return;
    const z = 168 + rand() * 26,
      show = shows[floor(rand() * shows.length)];
    Object.assign(shells[k], {
      age: -RISE,
      s,
      road: road(s),
      // Measured from where the street is heading, so bursts sit beside it.
      x: road(s + z) - road(s) + side * (27 + rand() * 25),
      y: 30 + rand() * 8,
      z: -z,
    });
    uniforms.uLook.value[k].set(
      8.5 + rand() * 4,
      +(rand() < 0.35),
      0.35 + rand() * 0.5,
      0,
    );
    uniforms.uFrom.value[k].fromArray(show[0]);
    uniforms.uTo.value[k].fromArray(show[1]);
    side = -side;
  }
  function clear() {
    for (const e of shells) e.age = 99;
    mesh.visible = false;
    wait = 1.6;
    answer = false;
  }
  function update(s, dt) {
    // Stop early enough for the last shell to fade before the next world.
    if (zone(s) === TOWN && local(s) < span - 165) {
      wait -= dt;
      if (wait <= 0) {
        launch(s);
        // Usually one shell. Sometimes a second answers from the other side.
        answer = !answer && rand() < 0.45;
        wait = answer ? 0.55 : 5.2 + rand() * 4.2;
      }
    }
    mesh.visible = false;
    shells.forEach((e, k) => {
      if (e.age <= LIFE) e.age += dt;
      if (e.age <= LIFE) mesh.visible = true;
      // Distant bursts approach slowly, the way far scenery does.
      uniforms.uBurst.value[k].set(
        e.x + (e.road - road(s)) * 0.35,
        e.y,
        e.z + (s - e.s) * 0.35,
        e.age,
      );
    });
  }
  return { update, clear };
}

// --- Festival --------------------------------------------------------------
export function createFestival(scene) {
  const group = new T.Group();
  group.name = "festival";
  scene.add(group);
  const time = { value: 0 },
    night = { value: 0 },
    fogDensity = { value: 0.0066 },
    art = { value: motifs() };

  function lambert(key, options, vertex, fragment = (f) => f) {
    const m = new T.MeshLambertMaterial(options);
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uTime: time,
        uNight: night,
        uArt: art,
      });
      shader.vertexShader = vertex(shader.vertexShader);
      shader.fragmentShader = fragment(shader.fragmentShader);
    };
    m.customProgramCacheKey = () => "festival-" + key;
    return m;
  }
  function add(geometry, material, order = 0) {
    const m = new T.Mesh(geometry, material);
    m.frustumCulled = false;
    m.renderOrder = order;
    group.add(m);
    return m;
  }

  // Pennants
  const flags = batch(
    new T.PlaneGeometry(1, 1, 4, 5).translate(0, -0.5, 0),
    380,
    { aInk: 3 },
  );
  const bend = "vec3 transformed=cloth(vec2(position.x,-position.y));";
  const flagMesh = add(
    flags.geometry,
    lambert(
      "cloth",
      { side: T.DoubleSide },
      (v) =>
        `${strandGLSL}${clothGLSL}
attribute vec3 aInk;
varying vec2 vCloth;
varying vec2 vMotif;
varying vec3 vInk;
varying vec4 vDye;
varying float vCell;
${v}`
          .replace(
            "#include <beginnormal_vertex>",
            `vec2 g=vec2(position.x,-position.y);
vec3 objectNormal=normalize(cross(
  cloth(g+vec2(.04,0.))-cloth(g-vec2(.04,0.)),
  cloth(g-vec2(0.,.04))-cloth(g+vec2(0.,.04))));
float middle=aD.x<.5?.31:aD.x<1.5?.37:.43;
float artSize=(aD.x<.5?.44:.56)*aD.z;
vMotif=vec2(g.x*clothWidth(g)*aD.z,(clothDrop(g)-middle)*aD.w)/artSize+.5;
vCloth=g;
vInk=aInk;
vDye=aTint;
vCell=aD.y;`,
          )
          .replace("#include <begin_vertex>", bend),
      (f) =>
        `uniform sampler2D uArt;
uniform float uNight;
varying vec2 vCloth;
varying vec2 vMotif;
varying vec3 vInk;
varying vec4 vDye;
varying float vCell;
${f}`
          .replace(
            "#include <color_fragment>",
            `vec2 framed=step(vec2(0.),vMotif)*step(vMotif,vec2(1.));
float cell=floor(vCell+.5);
vec2 q=clamp(vMotif,.01,.99);
vec2 atlas=vec2((mod(cell,4.)+q.x)*.25,1.-(floor(cell*.25)+q.y)*.5);
float inked=texture2D(uArt,atlas).r*framed.x*framed.y;
vec2 rim=vec2(abs(vCloth.x)*2.,vCloth.y);
vec2 soft=max(fwidth(rim),vec2(.004));
float hem=max(smoothstep(.87-soft.x,.87+soft.x,rim.x),smoothstep(.93-soft.y,.93+soft.y,rim.y));
hem=max(hem,1.-smoothstep(.05-soft.y,.05+soft.y,rim.y));
diffuseColor.rgb=mix(vDye.rgb,vInk,max(inked,hem));`,
          )
          // Thin cloth passes some daylight, and picks up lanterns at night.
          .replace(
            "#include <emissivemap_fragment>",
            "totalEmissiveRadiance+=diffuseColor.rgb*(vec3(.1)+uNight*vDye.a*.34*vec3(1.,.8,.6));",
          ),
    ),
  );
  const shade = new T.MeshDepthMaterial();
  shade.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader =
      strandGLSL +
      clothGLSL +
      shader.vertexShader.replace("#include <begin_vertex>", bend);
  };
  shade.customProgramCacheKey = () => "festival-cloth-shadow";
  flagMesh.customDepthMaterial = shade;
  flagMesh.castShadow = false;

  // Ropes
  const ropes = batch(new T.CylinderGeometry(1, 1, 1, 4, 18, true), 18);
  const ropeMesh = add(
    ropes.geometry,
    lambert("rope", { color: 0x30405f, side: T.DoubleSide }, (v) =>
      (strandGLSL + v)
        .replace(
          "#include <beginnormal_vertex>",
          "vec3 objectNormal=vec3(0.,normal.x,normal.z);",
        )
        .replace(
          "#include <begin_vertex>",
          "vec3 transformed=ropeAt(position.y+.5)+vec3(0.,position.x,position.z)*.034;",
        ),
    ),
  );

  // Lanterns and paper stars.
  // aD: 0 lantern / 1 star / 2 sky lantern, cord length, width, height
  const lamps = batch(lanternGeometry(), 210);
  const lampMesh = add(
    lamps.geometry,
    lambert(
      "lamp",
      { vertexColors: true, side: T.DoubleSide },
      (v) =>
        `${strandGLSL}${hangGLSL}
attribute float aPart;
varying vec4 vLamp;
varying float vPart;
varying float vTall;
${v}`.replace(
          "#include <begin_vertex>",
          `vec3 body=position;
float isStar=step(.5,aD.x)*step(aD.x,1.5);
float shown=1.;
if(aPart<.5){
  body.y*=aD.y;
  shown=step(aD.x,1.5);
} else {
  shown=aPart>2.5?isStar:1.-isStar;
  body*=vec3(aD.z,aD.w,aD.z);
  body.y-=aD.y;
}
vPart=aPart;
vTall=position.y;
vLamp=aTint;
vec3 transformed=hang(body*shown,step(1.5,aD.x));`,
        ),
      (f) =>
        `uniform float uNight;
varying vec4 vLamp;
varying float vPart;
varying float vTall;
${f}`
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
float paper=step(.5,vPart)*step(vPart,1.5)+step(2.5,vPart);
diffuseColor.rgb=mix(diffuseColor.rgb,vLamp.rgb*mix(.8,.3,uNight*vLamp.a),paper);`,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `float facing=abs(dot(normal,normalize(vViewPosition)));
float wick=(vTall+.4)*2.6;
float flame=(.35+.65*facing)*(vPart>2.5?1.:exp(-wick*wick));
float ribs=vPart>2.5?1.:.9+.1*cos(vTall*52.);
vec3 shine=mix(vLamp.rgb*.62,vec3(1.,.9,.62),flame*.8)*ribs;
totalEmissiveRadiance+=mix(vec3(.02),shine,paper)*vLamp.a*mix(.4,.95,uNight);`,
          ),
    ),
  );

  // Warm halos, and the small bulbs threaded along the ropes.
  // aD: size, drop below the rope, strength, 0 lamp / 1 bulb / 2 sky lantern
  const glows = batch(new T.PlaneGeometry(1, 1), 720);
  const glowMesh = add(
    glows.geometry,
    new T.ShaderMaterial({
      uniforms: { uTime: time, uNight: night, uHaze: fogDensity },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `${strandGLSL}${hangGLSL}
uniform float uNight;
uniform float uHaze;
varying vec2 vP;
varying vec3 vGlow;
varying float vBulb;
void main(){
  float loose=step(1.5,aD.w);
  vBulb=step(.5,aD.w)*step(aD.w,1.5);
  vec4 p=modelViewMatrix*vec4(hang(vec3(0.,-aD.y,0.),loose),1.);
  float away=length(p.xyz);
  // Bulbs hold a minimum size on screen, so distant strings do not shimmer.
  float wide=aD.x*mix(1.,max(1.,away/42.),vBulb);
  if(loose>.5)wide*=driftScale();
  // Step halos toward the lens, in front of their own lantern.
  p.xyz-=normalize(p.xyz)*.45*(1.-vBulb);
  p.xy+=position.xy*wide;
  float haze=uHaze*away;
  float ph=aC.y*6.2832;
  float flicker=1.+.07*sin(uTime*2.1+ph)+.04*sin(uTime*5.3+ph*2.);
  vGlow=aTint.rgb*aTint.a*aD.z*flicker*mix(.22,1.,uNight)*exp(-haze*haze);
  vP=position.xy*2.;
  gl_Position=projectionMatrix*p;
}`,
      fragmentShader: `
varying vec2 vP;
varying vec3 vGlow;
varying float vBulb;
void main(){
  float d=1.-min(1.,length(vP));
  float soft=d*d*(3.-2.*d);
  gl_FragColor=vec4(vGlow*mix(soft*d,soft*.55+smoothstep(.55,.8,d)*1.4,vBulb),1.);
  #include <colorspace_fragment>
}`,
    }),
    1,
  );

  // Masts
  const MASTS = 36,
    matrix = new T.Matrix4();
  const masts = new T.InstancedMesh(
    mastGeometry(),
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    MASTS,
  );
  masts.frustumCulled = false;
  masts.castShadow = false;
  masts.instanceMatrix.setUsage(T.DynamicDrawUsage);
  masts.setMatrixAt(0, matrix);
  masts.count = 1;
  group.add(masts);

  const fireworks = createFireworks(scene);

  // The highest the lens can be over this spot: a full ramp jump in the tall
  // phone view, with the camera 7 to 8.7 m behind the sled. The extra 0.9 m
  // keeps every pennant and tassel out of the near view.
  function clearance(p) {
    let high = 7.7;
    for (const back of [7, 7.8, 8.7])
      high = max(high, 7.95 + 0.9 + grade(p + back) - grade(p));
    return high;
  }

  let origin = 0,
    tile = null;
  const place = (p, x, y) => [
    road(p) + x - road(origin),
    grade(p) + y - grade(origin),
    origin - p,
  ];

  function strand(base, [dA, dB, style, shape], kind, index, posts) {
    const pA = base + dA,
      pB = base + dB,
      // Pine masts stand behind the fence. Town masts stand on the kerb.
      rim = kind === PINE ? 2.75 : 1.18,
      xA = -edge(pA) - rim,
      xB = edge(pB) + rim,
      lit = kind === PINE ? 0.8 : 1,
      A = place(pA, xA, 0),
      B = place(pB, xB, 0),
      len = hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]),
      sag = 0.3 + 0.05 * len,
      deep = style === "flags" ? 1.35 : 1.75;
    // Raise the whole strand until its lowest point clears the camera.
    let h = 0;
    for (let i = 1; i < 20; i++) {
      const u = i / 20,
        p = pA + (pB - pA) * u,
        y = A[1] + (B[1] - A[1]) * u - sag * 1.03 * 4 * u * (1 - u) - deep;
      h = max(h, clearance(p) + grade(p) - grade(origin) - y);
    }
    A[1] += h;
    B[1] += h;
    for (const [side, p, x] of [
      [-1, pA, xA],
      [1, pB, xB],
    ]) {
      const old = posts.get(side * p);
      if (!old || old.h < h) posts.set(side * p, { p, x, h, lit });
    }
    const at = (k, u) => [sag, (index * 0.381 + k * 0.618034) % 1, u, len];
    ropes.push({
      aA: A,
      aB: B,
      aC: at(0, 0),
      aD: [0, 0, 0, 0],
      aTint: [1, 1, 1, lit],
    });

    function lamp(k, u, star, tint, cord, wide, tall) {
      const shared = { aA: A, aB: B, aC: at(k, u), aTint: [...tint, lit] };
      lamps.push({ ...shared, aD: [star, cord, wide, tall] });
      glows.push({
        ...shared,
        aD: [
          (star ? 3.2 : 2.6) * wide,
          cord + (star ? 0.6 : 0.36) * tall,
          0.34,
          0,
        ],
      });
    }
    if (style === "lights") {
      const n = Math.round(len / 2.5) | 1; // odd, so a star hangs mid-street
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        if (k === (n - 1) / 2) lamp(k, u, 1, candle, 0.32, 1.15, 1.15);
        else if (k % 2) lamp(k, u, 0, amber, 0.24, 1, 1);
        else lamp(k, u, 0, k % 4 ? honey : rose, 0.42, 0.78, 1.1);
      }
      const bulbs = floor(len / 0.72);
      for (let k = 1; k < bulbs; k++)
        glows.push({
          aA: A,
          aB: B,
          aC: at(k, k / bulbs),
          aD: [0.27, 0.09, 0.95, 1],
          aTint: [...candle, lit],
        });
      return;
    }
    const taken = [
      [0.2, 0.48],
      [0.8, 0.48],
    ];
    lamp(2, 0.2, 0, amber, 0.2, 0.92, 0.95);
    lamp(8, 0.8, 0, honey, 0.2, 0.92, 0.95);
    if (style === "mixed") {
      lamp(0, 0.5, 1, candle, 0.3, 1.05, 1.05);
      taken.push([0.5, 0.75]);
    }
    // Pennants fill whatever the lanterns leave free.
    const wide = shape === TRIANGLE ? 0.86 : 0.74,
      pitch = wide + 0.17,
      n = floor((len - 1.1) / pitch),
      palette = cloths[kind];
    for (let k = 0; k < n; k++) {
      const u = 0.5 + ((k - (n - 1) / 2) * pitch) / len;
      if (taken.some(([v, gap]) => abs(u - v) * len < gap + wide / 2)) continue;
      const [dye, print] = palette[(k + index * 2) % palette.length];
      flags.push({
        aA: A,
        aB: B,
        aC: at(k, u),
        aD: [shape, (k * 3 + index) % 8, wide, shape === TRIANGLE ? 1.08 : 1.12],
        aTint: [...dye, lit],
        aInk: print,
      });
    }
  }

  function skyLantern(base, e) {
    const p = base + e.d,
      i = floor(p / size);
    // Step around the hot-air balloons, 8 m into every fifth tile.
    let x = e.side * e.x;
    for (let j = i - 1; j <= i + 1; j++)
      if (j % 5 === 2 && abs(j * size + 8 - p) < 9) x = e.side > 0 ? 17 : -32;
    const shared = {
      aA: place(p, x, 5),
      aB: [0.021, 30, 0],
      aC: [0, e.phase, 0, 1],
      aTint: [...amber, 1],
    };
    lamps.push({ ...shared, aD: [2, 0, 1.35 * e.size, 1.5 * e.size] });
    glows.push({ ...shared, aD: [4.2 * e.size, 0.55 * e.size, 0.42, 2] });
  }

  function rebuild(n) {
    tile = n;
    origin = max(0, n) * size;
    const from = (n - 1) * size,
      to = (n + AHEAD) * size,
      posts = new Map();
    for (const b of [flags, ropes, lamps, glows]) b.clear();
    for (let r = max(0, floor(from / span)); r * span < to; r++) {
      const base = r * span,
        kind = zone(base + 1);
      sites[kind]?.forEach((site, i) => {
        if (
          base + min(site[0], site[1]) >= from &&
          base + max(site[0], site[1]) < to
        )
          strand(base, site, kind, i, posts);
      });
      if (kind === TOWN)
        for (const e of drifters)
          if (base + e.d >= from && base + e.d < to) skyLantern(base, e);
    }
    let count = 0;
    for (const { p, x, h, lit } of posts.values()) {
      if (count >= MASTS) break;
      const [px, py, pz] = place(p, x, h + 0.12);
      masts.setMatrixAt(count++, matrix.makeTranslation(px, py, pz));
      // A lantern on each mast bracket.
      const y = py - 2.5,
        z = pz + 0.78,
        shared = {
          aA: [px, y, z],
          aB: [px + 0.001, y, z],
          aC: [0, (p * 0.137) % 1, 0, 1],
          aTint: [...amber, lit],
        };
      lamps.push({ ...shared, aD: [0, 0.14, 0.88, 1.02] });
      glows.push({ ...shared, aD: [2.7, 0.5, 0.36, 0] });
    }
    masts.count = count;
    masts.visible = count > 0;
    masts.instanceMatrix.needsUpdate = true;
    flags.flush(flagMesh);
    ropes.flush(ropeMesh);
    lamps.flush(lampMesh);
    glows.flush(glowMesh);
  }

  return {
    // Also called with the rider's x and the menu flag, which are not needed.
    update(s, t, dt = 0) {
      const n = floor(s / size);
      if (n !== tile) rebuild(n);
      group.position.set(
        road(origin) - road(s),
        grade(origin) - grade(s),
        s - origin,
      );
      time.value = t;
      night.value = blend(s, TOWN);
      if (scene.fog) fogDensity.value = scene.fog.density;
      fireworks.update(s, dt);
    },
    // The start picker changes the zones, so the next update builds afresh.
    reset() {
      tile = null;
      fireworks.clear();
    },
  };
}
