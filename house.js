import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Forward is -Z; "d" means -z. Nothing solid enters |x| < 5.6 below y = 10.2.
const { sin, cos, abs, min, max, exp, PI } = Math;
const TAU = PI * 2, W = 5.7, H = 10.2;
const ease = (v) => ((v = min(1, max(0, v))), v * v * (3 - 2 * v));
const spring = (a) => (a <= 0 ? 0 : 1 - exp(-4 * a) * cos(11 * a));
const hash = (n) => { const v = sin(n * 127.1 + 11.7) * 43758.5; return v - Math.floor(v); };
const M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), E = new T.Euler(), S = new T.Vector3(), C = new T.Color();
const at = (x, y, d, rx, ry, rz, sx, sy, sz) => M.compose(P.set(x, y, -d), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
const freeze = (o) => { o.updateMatrix(); o.matrixAutoUpdate = false; return o; };
let out = [], roomAO = true;
function put(g, c, x = 0, y = 0, d = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  g.applyMatrix4(at(x, y, d, rx, ry, rz, sx, sy, sz));
  const n = g.attributes.normal, a = new Float32Array(n.count * 3), p = g.attributes.position;
  C.set(c);
  for (let i = 0; i < n.count; i++) {
    const px = p.getX(i), py = p.getY(i), ny = n.getY(i);
    const up = 0.8 + ny * 0.16;
    if (roomAO) {
      // Rich pre-baked Pixar contact AO: floor/wall corners and furniture bases (y < 1.0) get warm depth.
      const hAO = 0.7 + 0.3 * min(1, max(0, py / 2.6 + max(0, ny) * 0.65));
      const baseAO = py < 1.0 && ny < 0.72 ? 0.74 + 0.26 * ease(py) : 1.0;
      const wallCorner = abs(px) > 10.2 && py < 1.1 ? 0.86 + 0.14 * ease(py / 1.1) : 1.0;
      const k = up * hAO * baseAO * wallCorner;
      const warm = py < 1.0 ? 0.055 * (1 - min(1, max(0, py))) : 0;
      a[i * 3] = C.r * k * (1 + warm * 0.9);
      a[i * 3 + 1] = C.g * k * (1 + warm * 0.2);
      a[i * 3 + 2] = C.b * k * (1 - warm * 0.7);
    } else {
      const k = (0.82 + ny * 0.14) * (0.82 + 0.18 * min(1, max(0, py / 3 + max(0, ny))));
      a[i * 3] = C.r * k; a[i * 3 + 1] = C.g * k; a[i * 3 + 2] = C.b * k;
    }
  }
  g.setAttribute("color", new T.BufferAttribute(a, 3));
  out.push(g);
}
// Baked soft floor contact shadow quad at y = 0.02 (0 extra draw calls).
function floorShadow(cx, cd, w, l, floorHex, strength = 0.56) {
  C.set(floorHex);
  const hw = w * 0.5, hl = l * 0.5, y = 0.02;
  const cK = 1 - strength, eK = 0.9;
  const pos = [], norm = [], col = [];
  const v = (x, d, k) => {
    pos.push(x, y, -d); norm.push(0, 1, 0);
    // Warm tint in shadow core for cozy interior bounce.
    col.push(C.r * k * 1.03, C.g * k * 0.97, C.b * k * 0.88);
  };
  const ringPts = [
    [cx - hw, cd - hl], [cx, cd - hl], [cx + hw, cd - hl], [cx + hw, cd],
    [cx + hw, cd + hl], [cx, cd + hl], [cx - hw, cd + hl], [cx - hw, cd],
  ];
  for (let i = 0; i < 8; i++) {
    const p0 = ringPts[i], p1 = ringPts[(i + 1) & 7];
    v(cx, cd, cK); v(p0[0], p0[1], eK); v(p1[0], p1[1], eK);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  out.push(g);
}
const box = (w, h, l, c, x, y, d, rx, ry, rz) => put(new T.BoxGeometry(w, h, l), c, x, y + h / 2, d, rx, ry, rz);
const cyl = (a, b, h, c, x, y, d, rx, ry, rz) => put(new T.CylinderGeometry(a, b, h, 7), c, x, y + h / 2, d, rx, ry, rz);
const ball = (r, c, x, y, d, sx, sy, sz) => put(new T.SphereGeometry(r, 6, 4), c, x, y, d, 0, 0, 0, sx, sy, sz);
const gem = (r, c, x, y, d, sx, sy, sz) => put(new T.IcosahedronGeometry(r, 0), c, x, y, d, 0, 0, 0, sx, sy, sz);
const shape = (p) => new T.Shape(p.map((v) => new T.Vector2(...v)));
const gate = () => shape([[-W, 0], [-W, H], [W, H], [W, 0]]);
const oval = (a, b) => new T.Shape().absellipse(0, 5.5, a, b, 0, TAU);
const plate = (s, hole, depth, c, d) => { s.holes.push(hole); put(new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }), c, 0, 0, d); };

const water = (tube) => new T.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uF: { value: 0 } }, side: T.DoubleSide, transparent: !tube, depthWrite: tube, defines: tube ? { TUBE: 1 } : {},
  vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}",
  fragmentShader: `uniform float uT,uF;varying vec3 p;void main(){float d=-p.z,go=uT*(1.6+uF*4.),A=1.,f,s;
#ifdef TUBE
float a=atan((p.y-5.5)/7.5,p.x/8.5);s=sin(a*3.+d*.42-go+.6*sin(a*5.-d*.3));f=smoothstep(.72,1.,s)+.6*smoothstep(.9,1.,sin(a*8.+d*.9-go*1.7));
#else
vec2 q=vec2(p.x,d-173.);float r=length(q),a=atan(q.y,q.x),b=1.-smoothstep(5.,9.,q.y);
s=mix(sin(p.x*1.7+2.*sin(d*.4-go)),sin(a*3.+r*1.2+go),b);f=smoothstep(.7,1.,s)+b*(1.-smoothstep(0.,1.8,r));
if(d<180.){float e=5.+uF*8.+.5*sin(a*9.+uT*3.);A=1.-smoothstep(e-.6,e,r);f+=smoothstep(e-1.4,e-.6,r);}
#endif
vec3 c=mix(mix(vec3(.01,.2,.36),vec3(.04,.58,.74),.5+.5*s),vec3(.9,1.,1.),clamp(f,0.,1.));
c*=mix(vec3(1.),vec3(.18,.28,.5),smoothstep(193.,207.,d));gl_FragColor=vec4(c,A);
#include <colorspace_fragment>
}`,
});

export function createHouse() {
  const group = new T.Group(), rooms = [], movers = [], batches = [];
  const paint = new T.MeshLambertMaterial({ vertexColors: true, side: T.FrontSide });
  paint.customProgramCacheKey = () => "house-warm-paint-v2";
  paint.onBeforeCompile = (s) => { // Warm self-light avoids extra scene lights.
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(.36,.29,.2);");
  };
  const glow = new T.MeshBasicMaterial({ vertexColors: true, side: T.FrontSide });
  let here = -180;
  const flush = () => { const g = mergeGeometries(out); out.forEach((o) => o.dispose()); out = []; return g; };
  const lights = [], lit = (fn) => { const k = out; out = []; fn(); lights.push(...out); out = k; };
  const room = (start, end) => { const mesh = freeze(new T.Mesh(flush(), paint)); group.add(mesh); rooms.push({ mesh, start, end }); };
  const mover = (x, y, d, fn, mat = paint) => {
    roomAO = false; fn(); roomAO = true; const m = new T.Mesh(flush(), mat); m.position.set(x, y, -d); group.add(m); movers.push([m, d]); return m;
  };
  const batch = (cap, fn, mat = paint) => {
    roomAO = false; fn(); roomAO = true; const mesh = new T.InstancedMesh(flush(), mat, cap); mesh.frustumCulled = false; mesh.setColorAt(0, C.set(0)); group.add(mesh);
    const b = { mesh, n: 0, put(x, y, d, c, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
      if (b.n >= cap || d < here - 12 || d > here + 110) return;
      mesh.setMatrixAt(b.n, at(x, y, d, rx, ry, rz, sx, sy, sz)); mesh.setColorAt(b.n++, C.set(c));
    } };
    batches.push(b); return b;
  };
  // Room shell: patterned floor, windows, panelling, beams, and far doorway.
  function shell(a, b, half, h, wall, trim, f1, f2, planks, wins) {
    box(half * 2, 0.1, b - a, planks ? 0x4a2a1a : 0xc9b79c, 0, -0.13, (a + b) / 2);
    const w = planks ? 0.8 : 1.6, l = planks ? 5 : 1.6;
    for (let x = -half, i = 0; x < half; x += w, i++) for (let d = a, j = 0; d < b; d += l, j++)
      put(new T.PlaneGeometry(min(w, half - x) - 0.03, min(l, b - d) - 0.03), (planks ? hash(i * 9 + j) > 0.5 : (i + j) & 1) ? f1 : f2, x + min(w, half - x) / 2, 0.012, d + min(l, b - d) / 2, -PI / 2);
    for (const s of [-1, 1]) {
      const x = s * half, d = wins[(s + 1) / 2], m = (a + b) / 2;
      box(0.4, h, b - a, wall, x + s * 0.3, 0, m);
      box(0.2, 2.9, b - a, trim, x, 0, m); box(0.4, 0.3, b - a, 0xfff2dc, x, 2.9, m); box(0.5, 0.5, b - a, 0xfff2dc, x, h - 0.5, m);
      lit(() => { box(0.06, 5.2, 5.4, 0x9fdcff, x, 4.2, d); for (let i = 0; i < 3; i++) gem(0.95, 0x86c97e, x - s * 0.05, 4.4, d - 1.8 + i * 1.8, 0.08, 1 + hash(i + d), 1.15); });
      for (const e of [-2.8, 0, 2.8]) box(0.4, 5.7, 0.25, 0xffffff, x - s * 0.1, 4, d + e);
      for (const y of [3.9, 6.7, 9.4]) box(0.5, 0.25, 5.8, 0xffffff, x - s * 0.1, y, d);
      for (const e of [-1, 1]) for (let i = 0; i < 4; i++) cyl(0.17, 0.25, 6.4, i & 1 ? 0xe88b62 : 0xd36a4c, x - s * 0.45, 3.4, d + e * (3.4 - i * 0.3));
    }
    box(half * 2, 0.3, b - a, 0xffedcf, 0, h, (a + b) / 2);
    for (let d = a + 4; d < b; d += 7) box(half * 2, 0.5, 0.6, trim, 0, h - 0.5, d);
  }
  const door = (d, half, h, c) => {
    plate(shape([[-half, 0], [half, 0], [half, h], [-half, h]]), gate(), 0.5, c, d + 0.25);
    for (const s of [-1, 1]) box(0.5, H, 0.9, 0xffe2a8, s * (W + 0.25), 0, d);
    box(W * 2 + 1.6, 0.5, 1, 0xffe2a8, 0, H, d);
  };
  const art = (s, d, y, c) => { box(0.25, 3, 4, 0xd6a34a, s * 10.8, y, d); box(0.3, 2.5, 3.5, c, s * 10.75, y + 0.25, d); ball(0.6, 0xffe07a, s * 10.6, y + 1.8, d + 0.8, 0.1, 1, 1); };

  // Facade, garden and roof.
  plate(shape([[-15, 0], [15, 0], [15, 13], [0, 23], [-15, 13]]), gate(), 0.6, 0xf0c987, 8.3);
  for (const s of [-1, 1]) {
    box(0.6, H, 1, 0xffffff, s * 6, 0, 7.8); box(1.9, 9.4, 0.2, 0x2f7371, s * 7.6, 0.5, 7.5);
    for (let y = 0.8; y < 9.5; y += 0.45) box(1.6, 0.2, 0.15, 0x55a59e, s * 7.6, y, 7.35, 0.4);
    for (let i = 0; i < 9; i++) box(2.3, 0.4, 28, i & 1 ? 0xa94735 : 0xc35a40, s * 17 * (1 - (i + 0.5) / 9), 12 + (11.4 * (i + 0.5)) / 9, 19, 0, 0, -s * 0.588);
    box(5.4, 1, 1.4, 0x8b4d32, s * 9.7, 0, 6);
    for (let i = 0; i < 8; i++) { gem(0.52, 0x4b9a59, s * (7.4 + i * 0.6), 1.2, 6); gem(0.28, [0xff6f91, 0xffd45e, 0xffffff][i % 3], s * (7.4 + i * 0.6), 1.65 + hash(i) * 0.35, 5.7); }
    for (let i = 0; i < 9; i++) box(0.6, 2, 0.16, 0xffffff, s * (6.8 + i), 0, 1.2);
    cyl(0.12, 0.2, 4.2, 0x34424c, s * 6.6, 0, 3); lit(() => gem(0.45, 0xffdf91, s * 6.6, 4.5, 3));
  }
  box(3.4, 6.6, 0.3, 0xd34f45, -11.6, 0, 7.5); ball(0.17, 0xffcf62, -10.3, 3.3, 7.2);
  box(3, 9, 3, 0x9b4c3b, 9.3, 16, 17); lit(() => { cyl(1.7, 1.7, 0.1, 0xffdf9b, 0, 16, 7.6, PI / 2); box(3.4, 4.6, 0.1, 0xffd78a, 11.8, 3, 7.6); });
  room(-20, 15);

  // Kitchen.
  shell(8, 50, 11, 12.6, 0xf5d79c, 0x5f9684, 0xf3e3c3, 0xb95f43, 0, [18, 36]);
  for (const s of [-1, 1]) for (let d = 11; d < 48; d += 3) {
    if (s > 0 && ((d > 22 && d < 30) || d > 41)) continue;
    box(3, 2.7, 2.9, 0x4f8877, s * 9.4, 0.1, d); box(3.5, 0.25, 3, 0xfff0d9, s * 9.2, 2.8, d);
    for (const e of [-0.72, 0.72]) { box(0.12, 2, 1.25, 0x79ae97, s * 7.85, 0.4, d + e); ball(0.13, 0xe0ad54, s * 7.7, 1.9, d + e * 0.4); }
  }
  box(3.6, 3.1, 6, 0xc64436, 9.3, 0, 26); box(3.6, 0.15, 5.9, 0x30363c, 9.3, 3.1, 26);
  lit(() => { for (const e of [-1.4, 1.4]) box(0.1, 1.1, 2, 0xff9838, 7.45, 0.8, 26 + e); box(0.1, 7.4, 3.3, 0xe8fbff, 10.6, 0.4, 44.6); });
  put(new T.CylinderGeometry(1, 2.7, 3, 4), 0xd8a248, 9.3, 9, 26, 0, PI / 4);
  for (const d of [42.8, 46.4]) box(3.2, 8, 0.25, 0x7bc5c6, 9.4, 0, d);
  box(3.2, 0.3, 3.8, 0x7bc5c6, 9.4, 8, 44.6);
  for (let k = 0; k < 4; k++) { box(2.6, 0.1, 3.3, 0xc8edf0, 9.4, 1.4 + k * 1.6, 44.6); for (let i = 0; i < 4; i++) ball(0.36, [0xef5548, 0xffb53d, 0x74b94c, 0xf7efd9][(i + k) % 4], 8.8, 1.85 + k * 1.6, 43.4 + i * 0.8); }
  // Baked soft floor contact shadows (kitchen counters, stove, fridge).
  floorShadow(-9.1, 29.5, 4.6, 39.2, 0xc49174, 0.52);
  floorShadow(9.1, 16.5, 4.6, 13.0, 0xc49174, 0.52);
  floorShadow(9.1, 35.5, 4.6, 13.0, 0xc49174, 0.52);
  floorShadow(9.0, 26.0, 5.2, 7.6, 0xc49174, 0.58);
  floorShadow(9.1, 44.6, 4.8, 5.2, 0xc49174, 0.6);
  door(50, 11.4, 12.6, 0xe8c07e); room(8, 56);

  // Living room.
  shell(50, 92, 11, 12.6, 0x4a8b8c, 0x2f6670, 0xb9713d, 0x86471f, 1, [74, 87]);
  for (let i = 0; i < 4; i++) put(new T.PlaneGeometry(10.6 - i, 26 - i), i & 1 ? 0xf4c66c : 0xc6493c, 0, 0.018 + i * 0.004, 71, -PI / 2);
  box(3.6, 1.8, 9, 0xe39336, -9, 0.3, 64); box(1.1, 4, 9, 0xd98028, -10.3, 0.4, 64);
  for (const e of [-4.6, 4.6]) put(new T.CapsuleGeometry(0.7, 2.6, 3, 7), 0xd98028, -9, 2.2, 64 + e, 0, 0, PI / 2);
  for (let i = 0; i < 3; i++) ball(1.25, 0xf2a944, -9.2, 2.6, 61.4 + i * 2.6, 0.7, 0.8, 1);
  box(2.2, 1.8, 7, 0x8a4d2f, 9.6, 0, 63); box(0.5, 4.3, 7, 0x20242d, 9.4, 2.2, 63);
  lit(() => { box(0.1, 3.7, 6.4, 0x64a9f0, 9.1, 2.5, 63); box(0.12, 1.1, 6.4, 0xf5fcff, 9.08, 2.5, 63); });
  for (const d of [75.4, 82.6]) box(2.6, 5, 1.3, 0xa9523d, 9.6, 0, d);
  box(3, 1.2, 8.6, 0xa9523d, 9.5, 3.8, 79); box(3.4, 0.4, 9, 0xffefd4, 9.4, 5, 79); box(1.8, 7, 5.5, 0x9b4938, 10.1, 5.4, 79); box(0.4, 4, 6, 0x292022, 10.6, 0, 79);
  for (let i = 0; i < 3; i++) cyl(0.25, 0.25, 3.6, 0x68402b, 9.4 + i * 0.4, -1.4, 79, PI / 2);
  for (let k = 0; k < 6; k++) box(2, 0.25, 9, 0x8c5434, -9.9, 0.1 + k * 1.8, 84); for (const d of [79.5, 88.5]) box(2, 9.4, 0.3, 0x7b472d, -9.9, 0, d);
  box(1.7, 7.8, 2, 0x7a432e, 9.9, 0, 54); cyl(0.8, 0.8, 0.15, 0xffefc6, 9, 6.4, 54, 0, 0, PI / 2);
  art(-1, 55, 6, 0x8fd0e6); art(-1, 64, 6, 0xf6c98d);
  // Baked soft floor contact shadows (sofa, TV stand, fireplace, bookshelf, clock).
  floorShadow(-8.9, 64.0, 5.2, 11.4, 0x9b5a2d, 0.56);
  floorShadow(9.4, 63.0, 3.8, 8.6, 0x9b5a2d, 0.54);
  floorShadow(9.4, 79.0, 4.4, 10.2, 0x9b5a2d, 0.56);
  floorShadow(-9.7, 84.0, 3.4, 10.4, 0x9b5a2d, 0.54);
  floorShadow(9.7, 54.0, 2.8, 3.2, 0x9b5a2d, 0.5);
  door(92, 11.4, 12.6, 0x8a80be); room(50, 98);

  // Bedroom.
  shell(92, 139, 11, 12.6, 0x7e78b8, 0xb9a8d8, 0xb9713d, 0x9a5930, 1, [124, 98]);
  lit(() => { for (let i = 0; i < 32; i++) put(new T.OctahedronGeometry(0.1 + hash(i) * 0.12), i % 4 ? 0xfff0ae : 0x9ce9ff, (hash(i + 5) - 0.5) * 21, 12.4, 93 + hash(i + 50) * 45); });
  for (const d of [100.6, 111.4]) for (const x of [-10.5, -6.4]) { cyl(0.2, 0.26, 5, 0xf4d8a4, x, 0, d); ball(0.36, 0xe5ab4d, x, 5.2, d); }
  box(4.4, 1.5, 10.6, 0xffffff, -8.5, 1.5, 106); box(4.6, 0.8, 7, 0xe65b72, -8.5, 2.6, 104); box(0.4, 5.5, 10.8, 0xf0c685, -10.7, 1, 106); box(3.4, 1.4, 10, 0x181526, -8.9, 0.05, 106);
  for (const d of [116.6, 120.4]) box(3, 9, 0.3, 0xe7c08f, 9.4, 0, d); box(3.2, 0.4, 4.2, 0xf1cf9f, 9.4, 9, 118.5);
  for (let i = 0; i < 6; i++) box(1.3, 3, 0.35, [0xec6677, 0x4aa5ae, 0xf1b957][i % 3], 10, 5, 117.2 + i * 0.5);
  box(2.6, 2.2, 8, 0xf0c985, 9.7, 0, 130);
  for (let i = 0; i < 6; i++) box(1, 1, 1, [0xf05a56, 0x51b9b0, 0xffc552][i % 3], -7.6 - (i % 3) * 1.1, i < 3 ? 0 : 1, 131, 0, i * 0.13);
  art(1, 109, 6, 0xb9a6e8);
  // Baked soft floor contact shadows (bed, wardrobe, vanity, toy blocks).
  floorShadow(-8.4, 106.0, 6.2, 12.8, 0xa86435, 0.58);
  floorShadow(9.2, 118.5, 4.6, 5.4, 0xa86435, 0.56);
  floorShadow(9.5, 130.0, 4.0, 9.4, 0xa86435, 0.54);
  floorShadow(-8.7, 131.0, 4.2, 2.4, 0xa86435, 0.48);
  door(139, 14.4, 20, 0xd8f0eb); room(92, 145);

  // Washroom and colossal toilet: the raised seat is the portal.
  shell(139, 180, 14, 20, 0xe2f3ed, 0x4eaaab, 0xe9f4f1, 0x79b9bd, 0, [158, 162]);
  box(4, 3.3, 8, 0xdc835f, -11.8, 0, 148); box(4.4, 0.3, 8.4, 0xffffff, -11.7, 3.3, 148); lit(() => box(0.1, 5.4, 6, 0xb6e8ee, -13.7, 6, 148));
  cyl(1.5, 0.8, 0.8, 0xffffff, -11.2, 3.6, 148); cyl(0.15, 0.2, 2, 0xe0aa47, -13, 3.6, 148);
  put(new T.CylinderGeometry(1, 0.8, 2.9, 12), 0xffffff, 10.6, 2, 152, 0, 0, 0, 2.8, 1, 5.2);
  for (let i = 0; i < 16; i++) gem(0.58 + hash(i) * 0.48, 0xffffff, 10.6 + cos(i * 2.4) * 2.2, 3.5, 152 + sin(i * 2.4) * 4.5);
  const bowl = [[7.9, 0], [8.1, 2], [9.5, 4], [10.5, 5.6], [10, 6.2], [9, 4.9], [7.8, 2.6], [7.1, 0]];
  const bowlRev = bowl.slice().reverse();
  for (const s of [-1, 1]) {
    put(new T.LatheGeometry(bowl.map((p) => new T.Vector2(...p)), 10, (s * PI) / 2 - 0.58, 1.16), 0xfaf8f0, 0, 0, 173);
    for (const e of [-0.58, 0.58]) put(new T.ShapeGeometry(shape(e > 0 ? bowlRev : bowl)), 0xdfeaea, 0, 0, 173, 0, (s * PI) / 2 + e - PI / 2);
  }
  plate(oval(10.2, 9), oval(8.7, 7.7), 0.9, 0xffffff, 178.4); plate(oval(11.1, 9.8), oval(8.7, 7.7), 0.5, 0xc9e6e5, 179.3);
  box(17, 4.4, 3, 0xfaf8f0, 0, 14.6, 177.6); box(17.8, 0.7, 3.6, 0xffffff, 0, 19, 177.6);
  plate(shape([[-14.4, -3], [14.4, -3], [14.4, 20], [-14.4, 20]]), oval(8.5, 7.5), 0.3, 0xbfe3de, 180);
  // Baked soft floor contact shadows (vanity, bathtub, colossal toilet base strictly outside |x|>=6.0).
  floorShadow(-11.4, 148.0, 6.0, 9.8, 0xa8cfd0, 0.52);
  floorShadow(10.3, 152.0, 7.2, 12.2, 0xa8cfd0, 0.56);
  for (const s of [-1, 1]) floorShadow(s * 9.0, 173.0, 5.2, 12.6, 0xa8cfd0, 0.58);
  room(139, 188);
  plate(oval(8.55, 7.55), gate(), 0.5, 0x54758a, 197.25); for (const s of [-1, 1]) box(0.35, H, 1, 0xe0aa4c, s * 5.9, 0, 197);
  for (const d of [200, 204, 207.5]) for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU, y = 5.5 + sin(a) * 7.6; if (y > 0) gem(0.95 + hash(i + d) * 0.3, i & 1 ? 0x574b68 : 0x383a55, cos(a) * 8.7, y, d); }
  lit(() => { for (let i = 0; i < 12; i++) put(new T.OctahedronGeometry(0.4), i & 1 ? 0x63efff : 0xb87cff, (i % 2 ? 1 : -1) * 7.4, 2 + (i % 3) * 2, 199 + i * 0.7, 0, i, 0, 0.7, 2, 0.7); });
  room(180, 220);
  const tg = new T.CylinderGeometry(1, 1, 28, 18, 4, true).rotateX(PI / 2).scale(8.5, 7.5, 1).translate(0, 5.5, -194);
  const chute = freeze(new T.Mesh(tg, water(true))), pool = freeze(new T.Mesh(mergeGeometries([
    new T.PlaneGeometry(27.6, 22).rotateX(-PI / 2).translate(0, 0.04, -169), new T.PlaneGeometry(11.7, 28).rotateX(-PI / 2).translate(0, 0.04, -194)]), water(false)));
  group.add(chute, pool);

  // Animated props. Batched instances are rewritten every frame.
  const bits = batch(260, () => put(new T.OctahedronGeometry(1, 0), 0xffffff));
  const fire = batch(60, () => put(new T.ConeGeometry(1, 2, 4).translate(0, 1, 0), 0xffffff), glow);
  const slabs = batch(110, () => box(1, 1, 1, 0xffffff, 0, 0, 0));
  const discs = batch(40, () => put(new T.CylinderGeometry(1, 0.85, 1, 8).translate(0, 0.5, 0), 0xffffff));
  const shades = batch(16, () => { cyl(0.2, 1, 0.8, 0xffffff, 0, 0, 0); cyl(0.04, 0.04, 5, 0x51382c, 0, 0.7, 0); });
  const cat = mover(-9.8, 4.6, 67, () => { ball(0.95, 0x424858, 0, 0.5, 0, 0.8, 0.9, 1.2); ball(0.7, 0x424858, 0.4, 1.6, 0); for (const e of [-1, 1]) { put(new T.ConeGeometry(0.25, 0.6, 4), 0x424858, 0.4, 2.3, e * 0.4); gem(0.18, 0xc9f367, 1, 1.75, e * 0.27); } gem(0.3, 0xf4ede0, 0.95, 1.4, 0); });
  const jack = mover(8.2, 1.8, 104, () => { ball(0.75, 0xffd8b0, 0, 3, 0); gem(0.22, 0xf04842, -0.75, 3, 0); for (const e of [-1, 1]) { gem(0.14, 0x25223a, -0.6, 3.3, e * 0.3); put(new T.ConeGeometry(0.4, 1.4, 5), e > 0 ? 0xffcb42 : 0x8a59d4, 0, 3.9, e * 0.4, -e * 0.5); } for (let i = 0; i < 6; i++) put(new T.TorusGeometry(0.45, 0.09, 4, 8), 0xe2b04c, 0, i * 0.4, 0, PI / 2); });
  const eyes = mover(-6.9, 0.8, 106, () => { for (const e of [-0.6, 0.6]) { ball(0.38, 0xe8ff77, 0, 0, e, 0.3, 1, 1); ball(0.15, 0x26183c, 0.12, 0, e, 0.3, 1, 1); } }, glow);
  const bear = mover(9.8, 0.3, 118.5, () => { ball(1, 0xf6a5b8, 0, 1.1, 0); ball(0.75, 0xf6a5b8, -0.1, 2.5, 0); ball(0.3, 0xfff0ed, -0.75, 2.3, 0); for (const e of [-1, 1]) { ball(0.26, 0xf6a5b8, 0, 3.4, e * 0.35, 0.7, 3, 0.8); ball(0.09, 0x231d2a, -0.8, 2.7, e * 0.27); } });
  const duck = mover(10.2, 3.6, 152, () => { ball(1.35, 0xffcf25, 0, 0.8, 0, 1.2, 0.8, 1); ball(0.88, 0xffd735, -0.7, 2.2, 0); ball(0.45, 0xff862d, -1.55, 2.05, 0, 1.1, 0.35, 1); for (const e of [-1, 1]) ball(0.15, 0x22242d, -1.33, 2.5, e * 0.42); });
  const lever = mover(-6.4, 17.6, 175.8, () => { ball(0.45, 0xf2bc57, 0, 0, 0); box(3, 0.45, 0.4, 0xf2bc57, 1.3, -0.2, 0); });
  const lamps = freeze(new T.Mesh(mergeGeometries(lights), glow)); group.add(lamps);

  const EV = {}, AT = { boil: 5, plates: 12, fridge: 24, cat: 44, corn: 50, books: 60, jack: 82, bed: 84, closet: 97, duck: 130, flush: 146, splash: 163 };
  for (const k in AT) EV[k] = -1;
  const safe = (x, r, y) => (y < 10.4 && abs(x) < 5.6 + r ? (x < 0 ? -1 : 1) * (5.6 + r) : x);
  function burst(a, n, x, y, d, cs, size, up, spread) {
    if (a < 0 || a > 1.8) return;
    for (let i = 0; i < n; i++) {
      const v = hash(i * 3 + d), r = size * (0.5 + v) * ease((1.8 - a) * 3), py = max(0.08, y + up * (0.5 + v * 0.6) * a - 6.5 * a * a);
      bits.put(safe(x + (hash(i + d) - 0.5) * spread * a, r, py), py, d + (hash(i * 7 + d) - 0.5) * spread * a, cs[i % cs.length], r);
    }
  }
  const pair = (x, y, d, half, h, open, c) => { for (const e of [-1, 1]) slabs.put(x - sin(open) * half * 0.5, y, d + e * (half - cos(open) * half * 0.5), c, 0.16, h, half * 0.97, 0, e * open); };
  let time = 0, lastY = 0, jolt = 0;
  function update(d, t, dt = 0, x = 0, y = 0) {
    here = d; time = t;
    for (const k in AT) EV[k] = d < AT[k] ? -1 : EV[k] < 0 ? (d > AT[k] + 28 ? 20 : 0) : EV[k] + dt;
    if (lastY > 0.45 && y < 0.05) jolt = 1;
    lastY = y; jolt *= exp(-dt * 5);
    for (const r of rooms) r.mesh.visible = r.end > d - 16 && r.start < d + 125;
    for (const [m, p] of movers) m.visible = p > d - 16 && p < d + 125;
    chute.visible = pool.visible = d > 65;
    for (const b of batches) b.n = 0;
    const near = (p) => exp(-(((d - p) / 8) ** 2)), shake = jolt * sin(t * 48) * 0.1;
    for (const p of [16, 32, 46, 58, 72, 98, 112, 132]) for (const s of [-1, 1]) {
      shades.put(s * 8, 7.4, p, p < 50 ? 0xd9483d : p < 92 ? 0xf0a451 : 0xf29bb2, 1, 1, 1, sin(t * 5 + p) * near(p) * 0.3 + shake);
      fire.put(s * 8, 7.1, p, 0xfff2a2, 0.35, 0.25, 0.35);
    }
    // Kitchen: rattling pots spill, plates topple, fridge bursts open.
    const b = EV.boil, tip = ease((b - 0.4) / 0.5), run = ease((b - 0.7) / 0.8);
    for (let i = 0; i < 3; i++) {
      const pd = 24.2 + i * 1.9, c = [0xe5432b, 0xff8a35, 0x8fc05a][i], rock = sin(t * 27 + i) * 0.03 * (b > 0 ? 2 : 1) + shake;
      discs.put(8.5 - tip * 0.2, 3.25 + tip * 0.2, pd, [0xd98b4e, 0x3d86aa, 0xffc83c][i], 0.8, 1.3, 0.8, rock, 0, tip * 0.9 + rock);
      discs.put(8.5 - tip * 0.9, 4.6 + max(0, sin(min(PI, max(0, b * 2.4)))) * 2.5, pd, 0xfff0d0, 0.85, 0.15, 0.85, b > 0 ? min(b, 1.3) * 4.8 : 0);
      fire.put(8.5, 3.25, pd, 0x5fc8ff, 0.9, 0.12, 0.9);
      if (run > 0) { slabs.put(7.3, 3.2 - 3.1 * run, pd, c, 0.12, 3.1 * run, 0.9); discs.put(6.6, 0.02, pd, c, 0.95 * run, 0.05, 1.5 * run); }
      burst(b - 0.4, 10, 7.6, 4.6, pd, [c, 0xffc83c, 0x68b35f], 0.19, 6.5, 4);
      for (let j = 0; j < 4; j++) { const u = (t * 0.5 + j / 4) % 1, r = 0.4 * sin(u * PI); bits.put(8.6 + sin(t + j) * 0.3, 4.8 + u * 3, pd, 0xfff8ed, r); }
    }
    for (let i = 0; i < 12; i++) {
      const a = EV.plates - 0.4 - (11 - i) * 0.05, go = max(0, a);
      discs.put(-8.3 + min(1.6, go * 2.4) + sin(t * 5) * i * i * 0.002, a > 0 ? max(0.1, 3.1 + i * 0.17 + a * 2 - a * a * 9) : 3.1 + i * 0.17, 33 + (hash(i) - 0.5) * min(3, go * 4), i & 1 ? 0x3d86aa : 0xffedc9, 0.8, 0.12, 0.8, 0, 0, -min(TAU, go * 9));
    }
    pair(7.7, 0.2, 44.6, 1.75, 7.8, spring(EV.fridge) * 1.4, 0x8bd2d2);
    burst(EV.fridge - 0.2, 16, 7.6, 4.6, 44.6, [0xef5548, 0xffb53d, 0x74b94c], 0.31, 6, 3);
    // Living room: leaping cat, popcorn, fire and flying books.
    const leap = EV.cat > 0.4 ? sin(min(1, (EV.cat - 0.4) / 0.9) * PI) * 2.8 : 0;
    cat.position.y = 4.6 + leap; cat.rotation.y = max(-1, min(1.1, (67 - d) * 0.05));
    burst(EV.corn, 32, -7.6, 2, 72, [0xffefb0, 0xffffff, 0xffc83c], 0.21, 9, 4); discs.put(-7.6, 0, 72, 0xe84d47, 1, 1.8, 1);
    for (let i = 0; i < 18; i++) fire.put(9.4 - (i % 3) * 0.25, 0.5, 77.2 + i * 0.2, [0xff6c18, 0xffc83c, 0xfff2a2][i % 3], 0.4 - (i % 3) * 0.1, (0.8 + 0.4 * sin(t * 9 + i * 2)) * (1 + near(72) * 0.5) - (i % 3) * 0.2, 0.3);
    for (let i = 0; i < 50; i++) {
      const go = i % 5 === 2 ? max(0, EV.books - hash(i) * 0.6) : 0, row = (i / 10) | 0;
      slabs.put(-9.6 + min(2.4, go * 3.6), max(0.1, 0.36 + row * 1.8 + go * 4 - go * go * 7), 80.1 + (i % 10) * 0.84, [0xd9483d, 0x3d86aa, 0xffc83c, 0x328f92, 0x7658a6][(i * 7 + row) % 5], 1.2, 1.1 + hash(i) * 0.4, 0.7, 0, 0, -min(PI / 2, go * 5) + shake);
    }
    // Bedroom: jack-in-the-box, pillows, eyes under the bed, dancing rabbit.
    const j = spring(EV.jack - 0.2);
    slabs.put(8.2, 0, 104, 0x337dba, 2.1, 2, 2.1); slabs.put(9.2 - 1.05 * cos(j * 1.8), 2 + 1.05 * sin(j * 1.8), 104, 0xf05252, 2.1, 0.15, 2.1, 0, 0, -j * 1.8);
    jack.visible = jack.visible && j > 0.02; jack.scale.y = max(0.05, j); jack.rotation.z = sin(t * 4) * 0.08;
    burst(EV.jack - 0.2, 20, 8.2, 3, 104, [0xd9483d, 0xffc83c, 0x8cefff], 0.18, 9, 4);
    for (let i = 0; i < 3; i++) { const h = max(0, sin(min(PI, max(0, EV.bed * 2.4 - i * 0.3)))) * 2.8; slabs.put(-9, 3.1 + h, 108 + i * 1.3, i & 1 ? 0xf29bb2 : 0xffffff, 1.8, 0.6, 1.2, h * 0.4, 0, h * 0.4); }
    burst(EV.bed - 0.3, 18, -8, 5, 108, [0xffffff], 0.18, 5, 5);
    eyes.scale.y = max(0.08, spring(EV.bed)) * (sin(t * 2.7) > 0.96 ? 0.1 : 1);
    pair(7.8, 0.2, 118.5, 1.8, 8.6, spring(EV.closet) * 1.4, 0xf1cf9f);
    bear.position.x = 9.8 - ease(EV.closet * 2 - 0.5) * 2; bear.position.y = 0.3 + (EV.closet > 0.3 ? abs(sin(t * 6)) * 0.7 : 0);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) slabs.put(s * (6.5 + i * 0.5), 0.5, 92.8, i & 1 ? 0xf29bb2 : 0xffedc9, 0.45, 10, 0.2, near(95) * sin(t * 8 + i) * 0.03);
    // Washroom: duck tracks the sled; flush surges around the clear lane.
    const f = EV.flush, power = ease(f / 1.1);
    for (const m of [chute, pool]) { m.material.uniforms.uT.value = t; m.material.uniforms.uF.value = power; }
    duck.position.y = 3.5 + sin(t * 2) * 0.15 + (EV.duck > 0 ? abs(sin(EV.duck * 4)) * exp(-EV.duck * 0.6) * 2 : 0);
    duck.rotation.y = max(-1.1, min(1.1, (d - 145) * 0.06));
    burst(EV.duck - 0.2, 16, 8.4, 4, 152, [0xffffff, 0x83dcef], 0.26, 7, 4);
    lever.rotation.z = f > 0 ? -0.75 * sin(min(PI * 0.55, f * 4)) : 0;
    if (power > 0) for (let i = 0; i < 48; i++) {
      const u = (t * 1.3 + hash(i)) % 1, r = (0.15 + hash(i + 7) * 0.26) * power, py = 0.8 + sin(u * PI) * (4 + 6 * hash(i + 2)) * power;
      bits.put(safe((i & 1 ? 1 : -1) * (6.4 + u * 4), r, py), py, 168 + hash(i + 11) * 9, i % 3 ? 0x83dcef : 0xffffff, r);
    }
    for (const s of [-1, 1]) burst(EV.splash, 28, s * 7.6, 1, 176, [0xffffff, 0x83dcef], 0.3, 14, 6);
    for (const { mesh, n } of batches) { mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; }
  }
  function reset() { for (const k in AT) EV[k] = -1; lastY = jolt = 0; update(-180, time); }
  function dispose() {
    const geos = new Set(), mats = new Set();
    group.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) mats.add(m);
    });
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }
  reset();
  return { group, update, reset, dispose };
}
