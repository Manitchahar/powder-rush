import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Sunny Hollow Farm, a 208 m set. Forward is -Z. |x| < 5.52, y < 11 stays clear.
const { PI, sin, cos, abs, min, max, floor, exp, atan2, sign } = Math;
const TAU = PI * 2, clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
const smooth = (v, a, b) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const ground = (x, z) => {
  const a = abs(x);
  return a < 6 ? -0.3 : 0.06 * max(0, a - 9) + smooth(a, 42, 90) * (4 + 4 * sin(z * 0.045 + sign(x)) + 3 * sin(x * 0.05 + z * 0.03)) + smooth(a, 62, 250) * (40 + 13 * sin(z * 0.026)) - 0.02 * max(0, z);
};
const mat4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, "YXZ"), p3 = new T.Vector3(), s3 = new T.Vector3(), col = new T.Color();
const pose = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => mat4.compose(p3.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s3.set(sx, sy, sz));
const box = new T.BoxGeometry(), ball = new T.SphereGeometry(1, 5, 3), rod = new T.CylinderGeometry(1, 1, 1, 5), ocyl = new T.CylinderGeometry(1, 1, 1, 4, 1, true), taper = new T.CylinderGeometry(0.62, 1, 1, 6), cone = new T.ConeGeometry(1, 1, 4), blade = new T.ConeGeometry(1, 1, 3, 1, true), blob = new T.IcosahedronGeometry(1, 0);
const freeze = (o) => { o.updateMatrix(); o.matrixAutoUpdate = false; return o; };
function kit(ao = false) {
  const parts = [], k = {
    add(geo, color, ...at) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone(), p = g.attributes.position, n = p.count, c = new Float32Array(n * 3);
      g.deleteAttribute("uv"); g.applyMatrix4(pose(...at)); col.set(color);
      for (let i = 0; i < n; i++) {
        let m = 1;
        if (ao) {
          const h = p.getY(i) - max(0, ground(p.getX(i), p.getZ(i)));
          if (h < 0.9) m = mix(0.68, 1, smooth(h, -0.08, 0.88));
        }
        c[i * 3] = col.r * m; c[i * 3 + 1] = col.g * m; c[i * 3 + 2] = col.b * m;
      }
      g.setAttribute("color", new T.BufferAttribute(c, 3)); parts.push(g); return k;
    },
    addRaw(g) { parts.push(g); return k; },
    build: () => { const m = mergeGeometries(parts); for (let i = 0; i < parts.length; i++) parts[i].dispose(); return m; },
  };
  return k;
}
// Baked feathered ground shadow patch conforming to ground(x, z) + 0.035 (0.0 ms runtime cost).
function groundShadow(cx, cz, rx, rz, kind = 0, strength = 0.52) {
  // Base linear albedos match landMat's c*c (0 = grass, 1 = sandy lane edge, 2 = barn courtyard dirt).
  const base = kind === 2 ? [0.74, 0.46, 0.13] : kind === 1 ? [0.52, 0.3, 0.12] : [0.21, 0.46, 0.044];
  const segs = 10, pos = [], norm = [], cols = [];
  const sy = (x, z) => ground(x, z) + 0.035;
  const pushV = (x, z, k) => { pos.push(x, sy(x, z), z); norm.push(0, 1, 0); cols.push(base[0] * k, base[1] * k, base[2] * k); };
  const cK = 1 - strength, rK = 0.94;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
    pushV(cx, cz, cK);
    pushV(cx + cos(a1) * rx, cz + sin(a1) * rz, rK);
    pushV(cx + cos(a0) * rx, cz + sin(a0) * rz, rK);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
  return g;
}
const WHITE = 0xfff3dc, RED = 0xc62f27, WOOD = 0x8c5a32, GOLD = 0xffc931, SKIN = 0xe8a878;

// Animals face +Z. Vertices below the hip or outside the shoulder move in the shader.
function beast(body, spot, leg, r, len, headY, snout, patch = spot) {
  const k = kit(), y = leg + r * 0.8, hz = len * 0.62, hy = y + headY, h = r * 0.52;
  k.add(ball, body, 0, y, 0, r, r, len * 0.58).add(ocyl, body, 0, (y + hy) / 2, hz * 0.8, h * 0.7, headY + h, h * 0.8, 0.45);
  k.add(ball, spot, 0, hy, hz, h * 0.8, h * 0.9, h).add(blob, snout, 0, hy - h * 0.35, hz + h * 0.9, h * 0.6, h * 0.5, h * 0.6);
  for (const s of [-1, 1]) {
    k.add(box, 0x15100d, s * h * 0.62, hy + h * 0.3, hz + h * 0.62, h * 0.28).add(box, spot, s * h, hy + h * 0.55, hz, h * 0.75, h * 0.32, h * 0.28, 0, 0, s * 0.4);
    k.add(blob, patch, s * r * 0.62, y + r * 0.25, -s * len * 0.2, r * 0.45, r * 0.5, r * 0.6);
    for (const f of [-1, 1]) k.add(ocyl, body, s * r * 0.55, leg / 2, f * len * 0.34, r * 0.22, leg, r * 0.22);
  }
  return k.add(ocyl, spot, 0, y, -len * 0.62, 0.045, r * 1.2, 0.045, 0.4).build();
}
function bird(body, wing, head) {
  const k = kit().add(ball, body, 0, 0.35, 0, 0.18, 0.18, 0.27).add(blade, wing, 0, 0.5, -0.27, 0.13, 0.36, 0.06, -0.7).add(blob, head, 0, 0.62, 0.2, 0.1, 0.17, 0.1).add(box, 0xe02a22, 0, 0.8, 0.2, 0.05, 0.12, 0.15).add(blade, 0xffa91f, 0, 0.64, 0.33, 0.045, 0.14, 0.045, PI / 2);
  for (const s of [-1, 1]) k.add(blade, wing, s * 0.32, 0.4, 0, 0.22, 0.06, 0.18, 0, 0, s * PI / 2).add(ocyl, 0xf59a1b, s * 0.08, 0.1, 0, 0.025, 0.2, 0.025);
  return k.build();
}
function person(shirt, trousers) {
  const k = kit().add(ball, shirt, 0, 1.15, 0, 0.27, 0.36, 0.2).add(box, trousers, 0, 0.98, 0.1, 0.32, 0.4, 0.18).add(ball, SKIN, 0, 1.62, 0, 0.19, 0.21, 0.19).add(rod, 0xf3cb62, 0, 1.77, 0, 0.38, 0.04, 0.38).add(cone, 0xf3cb62, 0, 1.88, 0, 0.24, 0.22, 0.24);
  for (const s of [-1, 1]) k.add(ocyl, trousers, s * 0.12, 0.42, 0, 0.1, 0.84, 0.1).add(box, 0x15100d, s * 0.07, 1.65, 0.18, 0.045).add(ocyl, shirt, s * 0.4, 1.55, 0, 0.075, 0.6, 0.075, 0, 0, -s * 0.6).add(box, SKIN, s * 0.6, 1.85, 0, 0.14);
  return k.build();
}

function statics() {
  // Split into 2 chunks: non-shadow background (with baked ground shadows + AO) and hero barn archway (casts shadows).
  const chunks = [kit(true), kit(true)], at = (z) => chunks[z <= -90 && z >= -118 ? 1 : 0];
  const bg = chunks[0];
  const addShadowQuad = (x0, x1, z0, z1, kind = 2, strength = 0.46) => {
    const base = kind === 2 ? [0.74, 0.46, 0.13] : kind === 1 ? [0.52, 0.3, 0.12] : [0.21, 0.46, 0.044];
    const cK = 1 - strength, eK = 0.92;
    const xm = (x0 + x1) * 0.5, zm = (z0 + z1) * 0.5;
    const sy = (x, z) => ground(x, z) + 0.035;
    const pos = [], norm = [], cols = [];
    const tri = (ax, az, ak, bx, bz, bk, cx, cz, ck) => {
      pos.push(ax, sy(ax, az), az, bx, sy(bx, bz), bz, cx, sy(cx, cz), cz);
      norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      cols.push(base[0] * ak, base[1] * ak, base[2] * ak, base[0] * bk, base[1] * bk, base[2] * bk, base[0] * ck, base[1] * ck, base[2] * ck);
    };
    const pts = [[x0, z0], [xm, z0], [x1, z0], [x1, zm], [x1, z1], [xm, z1], [x0, z1], [x0, zm]];
    for (let i = 0; i < 8; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) & 7];
      tri(xm, zm, cK, p1[0], p1[1], eK, p0[0], p0[1], eK);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
    bg.addRaw(g);
  };
  const fence = (x, a, b, c) => { for (let z = a; z > b; z -= 3.2) { at(z).add(box, c, x, 0.55, z, 0.15, 1.2, 0.15); for (const y of [0.4, 0.85]) at(z).add(box, c, x, y, z - 1.6, 0.08, 0.12, 3.2); } };
  fence(-7.3, 0, -26, WHITE); fence(7.3, 0, -26, WHITE); fence(-8.6, -118, -154, WOOD); fence(8.6, -160, -204, WOOD);
  let k = at(-27); // Flower gate, lintel above 11.8 m.
  for (const s of [-1, 1]) {
    k.add(rod, WOOD, s * 7.4, 6.8, -27, 0.32, 13.6, 0.32).add(taper, 0xb8ab99, s * 7.4, 0.7, -27, 0.8, 1.6, 0.8);
    bg.addRaw(groundShadow(s * 7.4 + 0.35, -27.25, 2.2, 2.1, 1, 0.52));
    for (let i = 0; i < 12; i++) k.add(blob, [0x3d8a35, 0xff5d8f, 0x4c9a3c, GOLD][i % 4], s * 7.4 + cos(i * 2.1) * 0.36, 0.9 + i * 0.88, -27 + sin(i * 2.1) * 0.36, 0.34);
  }
  k.add(box, WOOD, 0, 12.2, -27, 16.4, 0.4, 0.4).add(box, 0x7a4a29, 0, 13.5, -27, 10, 2, 0.2);
  k = at(-50); // Windmill tower.
  k.add(taper, 0xfff0d8, -17.5, 7, -50, 4.3, 13, 4.3).add(ball, 0x7b4a2c, -17.5, 13.7, -50, 3.1).add(rod, WOOD, -17.5, 5.2, -50, 5, 0.3, 5).add(box, 0x3777a6, -17.5, 2, -45.9, 1.6, 2.8, 0.3);
  bg.addRaw(groundShadow(-16.6, -50.6, 6.4, 6.2, 0, 0.54));
  for (let i = 0; i < 12; i++) k.add(box, WHITE, -17.5 + cos(i * 0.5236) * 4.8, 5.9, -50 + sin(i * 0.5236) * 4.8, 0.14, 1.2, 0.14);
  for (const y of [8, 11]) k.add(box, WHITE, -17.5, y, -46.6, 1.3, 1.5, 0.5).add(box, 0x5cb4d6, -17.5, y, -46.3, 0.9, 1.1, 0.1);
  // Barn: x +-10.5, opening +-6.8 by 12 m, z -92 to -116.
  const shape = new T.Shape([[-10.5, 0], [-10.5, 10], [-7.6, 15], [0, 18], [7.6, 15], [10.5, 10], [10.5, 0], [6.8, 0], [6.8, 12], [-6.8, 12], [-6.8, 0]].map((v) => new T.Vector2(...v)));
  const gable = new T.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false });
  k = chunks[1];
  for (const [z, f] of [[-92, 1], [-116, -1]]) {
    k.add(gable, RED, 0, 0, z).add(box, WHITE, 0, 12.15, z + f * 0.2, 14, 0.35, 0.4).add(box, WHITE, 0, 14.6, z + f * 0.2, 2.6, 2.8, 0.3).add(box, 0x54201c, 0, 14.6, z + f * 0.3, 2.1, 2.3, 0.3);
    for (const s of [-1, 1]) k.add(box, WHITE, s * 7, 6, z + f * 0.2, 0.36, 12, 0.4).add(box, WHITE, s * 10.4, 5, z + f * 0.2, 0.36, 10, 0.4);
  }
  gable.dispose();
  for (const s of [-1, 1]) {
    // Baked soft ground shadow hugging barn wall bases (strictly outside |x| < 6.4 lane).
    addShadowQuad(s < 0 ? -13.6 : 6.45, s < 0 ? -6.45 : 13.6, -117.5, -90.5, 2, 0.48);
    for (let i = 0; i < 16; i++) k.add(box, i % 2 ? RED : 0xa9251d, s * 10.5, 5, -92.75 - i * 1.5, 0.14, 10, 1.42);
    k.add(box, 0x59646e, s * 9.2, 12.45, -104, 6.2, 0.22, 25.6, 0, 0, -s * 1.045).add(box, 0x59646e, s * 3.8, 16.65, -104, 8.4, 0.22, 25.6, 0, 0, -s * 0.376);
    for (let i = 0; i < 5; i++) k.add(box, WOOD, s * 7.6, 7.3, -93 - i * 5.4, 0.35, 14.6, 0.35).add(box, 0xeabb4d, s * 9.4, 0.5 + (i % 2) * 0.9, -111 - (i >> 1) * 1.8, 1.4, 0.9, 1.6).add(blob, 0xffe08a, s * 7.2, 6, -94 - i * 5, 0.24);
    for (const y of [0.5, 1]) k.add(box, WOOD, s * 7.5, y, -104, 0.12, 0.16, 22);
  }
  for (let i = 0; i < 5; i++) k.add(box, WOOD, 0, 12.5, -93 - i * 5.4, 15, 0.35, 0.35);
  k.add(box, WHITE, 0, 19, -104, 2, 2.2, 2).add(cone, 0x59646e, 0, 20.8, -104, 1.9, 1.5, 1.9, 0, PI / 4);
  chunks[0].add(rod, 0xdfe5e8, -17.5, 8, -104, 3, 17, 3).add(ball, 0xd0433a, -17.5, 16.5, -104, 3, 2.3, 3);
  bg.addRaw(groundShadow(-16.6, -104.6, 4.9, 4.8, 0, 0.55));
  k = at(-85); // Farmhouse, hen house and pig wallow.
  k.add(box, 0xffe2a0, 22, 3.4, -85, 8, 6, 7).add(new T.CylinderGeometry(1, 1, 1, 3), 0xffe2a0, 22, 7.45, -85, 4.3, 6.9, 2.2, -PI / 2).add(box, RED, 22, 2.2, -81.4, 1.2, 2.6, 0.2).add(box, 0xa8543d, 24.4, 9.3, -86, 0.9, 3, 0.9).add(box, 0x3f7690, 22, 4.6, -80.2, 8.8, 0.2, 2.8, 0.18);
  addShadowQuad(16.8, 28.4, -90.2, -79.2, 0, 0.52);
  for (const s of [-1, 1]) k.add(box, 0x3f7690, 22 + s * 2.1, 7.6, -85, 6, 0.25, 8.2, 0, 0, -s * 0.7).add(box, WHITE, 22 + s * 2.5, 3.7, -81.4, 1.6, 1.8, 0.2).add(box, 0x69bfdc, 22 + s * 2.5, 3.7, -81.3, 1.2, 1.4, 0.2).add(box, 0xd9583c, -12.5 + s * 0.85, 2.9, -70, 2.2, 0.15, 2.8, 0, 0, -s * 0.62);
  k.add(box, 0x59b0bd, -12.5, 1.6, -70, 2.9, 1.9, 2.2).add(rod, 0x64402a, -13.5, 0.27, -83, 4.2, 0.25, 3.8);
  addShadowQuad(-15.0, -9.6, -72.2, -67.8, 0, 0.5);
  for (const [x, z] of [[-9.6, -36], [-11, -37.8], [9.3, -78], [-23, -122], [28, -100], [32, -108]]) {
    at(z).add(rod, 0xe9b949, x, ground(x, z) + 0.8, z, 0.85, 1.3, 0.85, 0, x, PI / 2).add(rod, 0xb98a2c, x, ground(x, z) + 0.8, z, 0.5, 1.36, 0.5, 0, x, PI / 2);
    bg.addRaw(groundShadow(x + 0.35, z - 0.25, 1.9, 1.8, 0, 0.48));
  }
  k = at(-177); k.add(rod, 0xa89d8c, 19, 0.45, -177, 8.6, 1.1, 8.6).add(rod, 0x4fb6d8, 19, 0.56, -177, 8, 1, 8).add(rod, WOOD, 11.6, 0.5, -196, 0.34, 2.8, 0.34, 0, 0, PI / 2);
  return chunks.map((c) => c.build());
}

export function createFarm() {
  const group = new T.Group(); let seed = 90210;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const uT = { value: 0 }, uD = { value: 0 }, uP = { value: new T.Vector4(2, -30, -1, 1) }, uCut = { value: -160 };
  const solid = new T.MeshLambertMaterial({ vertexColors: true });
  const hook = (key, vert, frag, head = "") => {
    const m = new T.MeshLambertMaterial({ vertexColors: !frag });
    m.customProgramCacheKey = () => "farm-" + key;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uT, uD, uP, uCut });
      const u = "uniform float uT,uD,uCut;uniform vec4 uP;varying vec3 vP;\n" + head;
      s.vertexShader = u + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvP=position;" + vert);
      if (frag) s.fragmentShader = u + `float h2(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.35);return fract(p.x*p.y);}
        float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}\n` + s.fragmentShader.replace("#include <color_fragment>", `{vec3 c;${frag} diffuseColor.rgb=c*c;}`);
    };
    return m;
  };
  const mesh = (g, m = solid, parent = group, shadow = false) => { const o = new T.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; };
  const shapeLand = (g, fx, fy) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = fx(p.getX(i)), z = p.getZ(i); p.setXYZ(i, x, fy(x, z), z); } g.computeVertexNormals(); return g; };
  const landMat = hook("land", "", `float a=abs(vP.x),n=vn(vP.xz*.35),f=.5+.5*sin(vP.x*3.7+vP.z*2.9),r;
    c=mix(vec3(.35,.60,.17),vec3(.58,.76,.25),n)*(.9+.2*f);
    vec2 w=vec2(vP.x+7.*sin(vP.z*.024),vP.z+.22*vP.x)/vec2(33.,40.),id=floor(w),b=abs(fract(w)-.5);r=h2(id+3.7);
    vec3 k=r<.2?vec3(.96,.8,.26):r<.4?vec3(.56,.74,.27):r<.55?vec3(.62,.45,.8):r<.7?vec3(.86,.69,.36):vec3(.4,.62,.24);
    k*=1.+.14*sin(dot(vP.xz,vec2(cos(r*40.),sin(r*40.)))*2.6);k=mix(k,vec3(.2,.38,.15),smoothstep(.46,.48,max(b.x,b.y)));
    c=mix(c,k,smoothstep(38.,43.,a+2.*n));c=mix(vec3(.72,.55,.34),c,smoothstep(6.1,7.,a+.7*f));
    c=mix(c,vec3(.86,.68,.36)*(.8+.4*f),step(a,12.)*smoothstep(-88.,-91.,vP.z)*smoothstep(-120.,-117.,vP.z));`);
  freeze(mesh(shapeLand(new T.PlaneGeometry(2, 218, 28, 16).rotateX(-PI / 2).translate(0, 0, -99), (u) => sign(u) * (5.7 + 284 * abs(u) ** 2.2), ground), landMat));
  const vista = mesh(shapeLand(new T.PlaneGeometry(680, 200, 16, 6).rotateX(-PI / 2).translate(0, 0, -308), (x) => x, (x, z) => mix(ground(x, z) - 0.6, 30 * smooth(abs(x), 14, 190) + 12, smooth(-z, 208, 300))), landMat);

  // Rows are 2.6 m wide. Earth turns dark behind the plough; the return trip sows it.
  const turned = "float turned(vec3 p){float i=floor((p.x-11.)/2.6),k=smoothstep(0.,.9,(uP.y-p.z)*uP.z),d=abs(i-uP.x)<.5?k:step(i*uP.w,uP.x*uP.w);return uP.w>0.?d:1.-d;}\n";
  const soil = freeze(mesh(shapeLand(new T.PlaneGeometry(26, 64, 40, 10).rotateX(-PI / 2).translate(24, 0, -40), (x) => x, (x, z) => ground(x, z) + 0.08),
    hook("soil", "transformed.y+=turned(position)*(.14-.15*cos((position.x-11.)*7.25));", `float k=turned(vP),g=.5-.5*cos((vP.x-11.)*7.25),n=vn(vP.xz*vec2(7.,4.)),f=.5+.5*sin(vP.x*3.7+vP.z*2.9);
      c=mix(mix(vec3(.75,.62,.28),vec3(.97,.81,.4),n),mix(vec3(.17,.09,.05),vec3(.47,.28,.17),g*.7+n*.3)*(.75+.5*f),k);`, turned)));
  const isMobile = typeof matchMedia === "function" && matchMedia("(pointer: coarse)")?.matches;
  const staticChunks = statics();
  let staticBg, barnArch = null;
  if (isMobile) {
    const mergedBg = mergeGeometries(staticChunks);
    staticChunks[0].dispose(); staticChunks[1].dispose();
    staticBg = freeze(mesh(mergedBg, solid, group, false));
  } else {
    staticBg = freeze(mesh(staticChunks[0], solid, group, false));
    barnArch = freeze(mesh(staticChunks[1], solid, group, true));
  }
  const art = document.createElement("canvas"); art.width = 512; art.height = 96;
  const c = art.getContext("2d"); c.fillStyle = "#7a4a29"; c.fillRect(0, 0, 512, 96); c.fillStyle = "#fff0c4"; c.font = '55px "Lilita One","Arial Black",sans-serif'; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("SUNNY HOLLOW", 256, 51, 470);
  const map = new T.CanvasTexture(art); map.colorSpace = T.SRGBColorSpace;
  const signMesh = mesh(new T.PlaneGeometry(9.8, 1.84), new T.MeshLambertMaterial({ map })); signMesh.position.set(0, 13.5, -26.85); freeze(signMesh);

  // Crops sway in the wind and lean away from the passing sled.
  const sway = (key, amount, extra = "") => hook(key, `vec3 o=instanceMatrix[3].xyz;${extra} float b=transformed.y*transformed.y*${amount},g=o.z+uD;g=exp(-g*g*.03)*exp(-abs(o.x)*.06)*smoothstep(1.,9.,uD);
    transformed.x+=b*(.5*sin(uT*1.7+o.x*.23+o.z*.17)+sign(o.x)*g*(4.+sin(uT*17.+o.z)));transformed.y-=b*g*1.5;`);
  const plants = [];
  const plant = (g, m, spots, colors) => { const o = new T.InstancedMesh(g, m, spots.length); spots.forEach(([x, z, s = 1], i) => { o.setMatrixAt(i, pose(x, ground(x, z), z, s)); if (colors) o.setColorAt(i, col.set(colors[i % colors.length])); }); o.computeBoundingSphere(); freeze(o); plants.push([o, Math.min(...spots.map((p) => -p[1])), Math.max(...spots.map((p) => -p[1]))]); group.add(o); };
  const rows = (x0, x1, dx, z0, z1, dz) => { const a = []; for (let x = x0; x < x1; x += dx) for (let z = z0; z > z1; z -= dz) a.push([x + rand() * 0.4, z + rand() * 0.4, 0.9 + rand() * 0.35]); return a; };
  // Sunflowers: 6 wider overlapping blades, low-poly center and 2 leaf blades.
  let k = kit().add(ocyl, 0x4d9133, 0, 0.8, 0, 0.055, 1.6, 0.055).add(blob, 0x5a2f14, 0, 1.85, 0.1, 0.27, 0.27, 0.09);
  for (let i = 0; i < 6; i++) { const a = i * (TAU / 6); k.add(blade, i % 2 ? 0xffc51c : 0xffad0d, sin(-a) * 0.39, 1.85 + cos(a) * 0.39, 0.06, 0.21, 0.42, 0.04, 0, 0, a); }
  for (const s of [-1, 1]) k.add(blade, 0x4c9a35, s * 0.3, 0.85, 0, 0.16, 0.46, 0.05, 0, 0, -s * 1.15);
  plant(k.build(), sway("sun", ".045", "float t=clamp(atan(-o.x,5.-uD-o.z),-1.2,1.2)*step(1.3,position.y);transformed.xz=mat2(cos(t),-sin(t),sin(t),cos(t))*transformed.xz;"), rows(-23, -8.8, 2.25, -3, -34, 2.35).map(([x, z, s]) => [x, z, s * 1.24]));
  // Corn: 3 wider angled leaves + tassel + ear.
  k = kit().add(ocyl, 0x6fa03a, 0, 1.2, 0, 0.065, 2.4, 0.065).add(cone, 0xe8c777, 0, 2.6, 0, 0.16, 0.54, 0.16).add(blade, 0xffd34a, 0.14, 1.32, 0, 0.12, 0.38, 0.12);
  for (let i = 0; i < 3; i++) k.add(blade, 0x6cab3a, cos(i * 2.1) * 0.38, 0.85 + i * 0.52, sin(i * 2.1) * 0.38, 0.15, 0.82, 0.06, 0, -i * 2.1, -1.08);
  plant(k.build(), sway("corn", ".055"), rows(9.8, 26, 1.75, -119, -135, 1.45).map(([x, z, s]) => [x, z, s * 1.22]));
  // Wheat: wider fewer fuller tufts (~220 instead of 490).
  k = kit(); for (let i = 0; i < 3; i++) { const a = i * (TAU / 3); k.add(blade, 0xd9a736, cos(a) * 0.25, 0.54, sin(a) * 0.25, 0.15, 1.28, 0.15).add(blade, 0xf7cd57, cos(a) * 0.25, 1.12, sin(a) * 0.25, 0.19, 0.5, 0.19); }
  plant(k.build(), sway("wheat", ".13", "if(o.x>-16.4&&o.z>uCut)transformed.y=min(transformed.y,.2);"), rows(-28, -9.6, 1.95, -156, -206, 2.25).map(([x, z, s]) => [x, z, s * 1.56]));
  // Cabbages: fuller spaced heads.
  plant(kit().add(blob, 0x529c4c, 0, 0.16, 0, 0.54, 0.28, 0.54).add(blob, 0xb5dc7f, 0, 0.31, 0, 0.3).build(), solid, rows(9.8, 32, 2.35, -138, -157, 2.05).map(([x, z, s]) => [x, z, s * 1.24]), [0xffffff, 0xffffff, 0xd9a9e8]);
  // Wildflowers: ~120 fuller clusters along the lane edges.
  k = kit().add(ocyl, 0x5a8a3a, 0, 0.22, 0, 0.03, 0.44, 0.03); for (let i = 0; i < 3; i++) k.add(blade, 0xffffff, cos(i * 2.094) * 0.16, 0.44, sin(i * 2.094) * 0.16, 0.14, 0.24, 0.14); for (let i = 0; i < 2; i++) k.add(blade, 0x5d9c3a, cos(i * 3.14) * 0.18, 0.16, sin(i * 3.14) * 0.18, 0.09, 0.4, 0.09);
  plant(k.build(), sway("bloom", ".4"), Array.from({ length: 138 }, () => [(rand() < 0.5 ? -1 : 1) * (6.3 + rand() * rand() * 4), 4 - rand() * 210, 1.35 + rand() * 1.05]).filter((f) => f[1] > -89 || f[1] < -119), [0xff4f6d, 0xffffff, GOLD, 0x8a8bff, 0xff8fc0]);
  // Trees: 3 fuller canopies + 5-sided trunk.
  k = kit().add(taper, WOOD, 0, 1.2, 0, 0.32, 2.6, 0.32); for (const [x, y, z, r] of [[0, 3.6, 0, 1.9], [1.15, 3.15, 0.35, 1.28], [-1.1, 3.25, -0.3, 1.36]]) k.add(blob, y > 3.4 ? 0x66b249 : 0x458f36, x, y, z, r);
  plant(k.build(), sway("tree", ".002"), [...Array.from({ length: 62 }, (_, i) => [(i % 2 ? 1 : -1) * (43 + rand() * rand() * 130), 4 - rand() * 208, 1.15 + rand() * 1.35]), ...rows(14, 30, 6.2, -189, -207, 6.5), [-27, -45, 1.55], [-26, -92, 1.35], [35, -90, 1.65], [-33, -146, 1.85]]);

  // Moving machines & articulated props batched into 1 draw call (11 mat4 uniforms + custom depth shadow pass).
  const axle = (r, w, sx) => {
    const g = kit();
    for (const s of [-1, 1]) {
      g.add(rod, 0x24242a, s * sx, 0, 0, r, w, r, 0, 0, PI / 2).add(rod, GOLD, s * sx, 0, 0, r * 0.6, w * 1.1, r * 0.6, 0, 0, PI / 2);
      for (let i = 0; i < 6; i++) g.add(box, 0x34343b, s * sx, cos(i * 1.0472) * r, sin(i * 1.0472) * r, w, 0.14, 0.14, i * 1.0472);
    }
    return g.build();
  };
  const driver = (g, y, z) => g.add(ball, 0x2d7fd0, 0, y, z, 0.28, 0.38, 0.2).add(ball, SKIN, 0, y + 0.5, z, 0.19).add(rod, 0xf4cf6c, 0, y + 0.65, z, 0.38, 0.05, 0.38);
  const tractorGeo = (() => {
    const g = driver(kit(), 1.8, -0.7).add(box, 0xe5322c, 0, 1.25, 0.95, 0.85, 0.75, 1.75).add(box, WHITE, 0, 1.15, 1.85, 0.66, 0.6, 0.06).add(box, 0x3a3d44, 0, 0.8, 0, 0.6, 0.4, 2.6).add(box, WHITE, 0, 2.9, -0.4, 1.4, 0.1, 1.5).add(rod, 0x222222, 0.24, 2.1, 1.2, 0.06, 1, 0.06).add(box, 0x2468b4, 0, 0.8, -2.4, 0.16, 0.16, 2.2);
    for (const s of [-1, 1]) { g.add(rod, 0xe5322c, s * 0.7, 1.15, -0.55, 1.1, 0.1, 1.1, 0, 0, PI / 2).add(blob, 0xfff7bd, s * 0.45, 1.5, 1.8, 0.13); for (const z of [-1, 0.2]) g.add(box, 0x3a3d44, s * 0.55, 2.2, z, 0.07, 1.4, 0.07); }
    for (const i of [-1, 0, 1]) g.add(box, 0x2468b4, i * 0.85, 0.6, -2.7 - i * 0.4, 0.1, 0.8, 0.1).add(blob, 0xd9e3ea, i * 0.85, 0.25, -2.7 - i * 0.4, 0.1, 0.33, 0.42, 0, 0.6);
    return g.build();
  })();
  const combineGeo = driver(kit(), 3.85, 1.2).add(box, 0x2f9a45, 0, 4.85, 1.2, 1.9, 0.14, 1.5).add(box, 0x2e3a36, -0.85, 4.2, 0.6, 0.09, 1.3, 0.09).add(box, 0x2e3a36, 0.85, 4.2, 0.6, 0.09, 1.3, 0.09).add(box, 0x2f9a45, 0, 2, -0.9, 2.7, 1.9, 4.2).add(box, GOLD, 0, 1.45, -0.9, 2.8, 0.18, 4.3).add(box, 0x8fd6ee, 0, 2.9, 1.5, 1.9, 1.3, 1.2).add(box, 0x268039, 0, 3.2, -1.5, 2.3, 0.6, 2.7).add(box, 0x2f9a45, 0, 0.7, 3, 6.2, 0.8, 0.5).add(box, 0x2e3a36, 0, 1.2, 2.2, 1.2, 0.6, 1.8, 0.3).build();
  const reelGeo = (() => { const g = kit(); for (let i = 0; i < 6; i++) g.add(box, 0xff5a34, 0, cos(i * 1.047) * 0.72, sin(i * 1.047) * 0.72, 5.9, 0.1, 0.17, i * 1.047); return g.build(); })();
  const sailsGeo = (() => {
    const g = kit().add(rod, WOOD, 0, 0, 0, 0.7, 1, 0.7, PI / 2).add(blob, 0xe0483a, 0, 0, 0.6, 0.45);
    for (let i = 0; i < 4; i++) { const a = i * PI / 2, C = cos(a), S = sin(a), add = (color, u, v, w, h, z) => g.add(box, color, C * u - S * v, S * u + C * v, z, w, h, 0.09, 0, 0, a); add(WOOD, 5, 0, 10, 0.28, 0); add(0xfff4da, 6, 0.95, 7.9, 1.6, -0.08); add(0xe95a43, 9.3, 0.95, 1.3, 1.62, -0.04); for (let u = 2; u < 11; u += 1.5) add(WOOD, u, 0.8, 0.1, 1.9, 0.02); }
    return g.build();
  })();
  const doorGeo = (s) => { const g = kit().add(box, RED, -s * 3.25, 5.6, 0, 6.5, 11, 0.15); for (const y of [0.3, 5.6, 10.9]) g.add(box, WHITE, -s * 3.25, y, 0, 6.5, 0.35, 0.3); for (const y of [3, 8.2]) g.add(box, WHITE, -s * 3.25, y, 0, 8, 0.3, 0.26, 0, 0, y > 5 ? s * 0.67 : -s * 0.67); return g.build(); };
  const crowGeo = kit().add(ocyl, WOOD, 0, 1.6, 0, 0.08, 3.2, 0.08).add(taper, 0x3672b8, 0, 2, 0, 0.42, 1.1, 0.3).add(box, 0xd9583c, 0, 2.35, 0, 2.6, 0.3, 0.3).add(blob, 0xf2d08a, 0, 3, 0, 0.33).add(rod, 0x6a3f23, 0, 3.25, 0, 0.6, 0.07, 0.6).add(cone, 0x6a3f23, 0, 3.45, 0, 0.34, 0.42, 0.34).build();
  // Slots: 0=tractorBody*, 1=trRearAxle, 2=trFrontAxle, 3=combineBody*, 4=cbRearAxle, 5=cbFrontAxle, 6=reel, 7=sails, 8=doorL, 9=doorR, 10=crow (*casts shadow)
  const propSpecs = [
    [tractorGeo, 1], [axle(1.02, 0.45, 0.95), 0], [axle(0.55, 0.3, 0.68), 0],
    [combineGeo, 1], [axle(1.02, 0.45, 1.5), 0], [axle(0.55, 0.3, 1.2), 0],
    [reelGeo, 0], [sailsGeo, 0], [doorGeo(-1), 0], [doorGeo(1), 0], [crowGeo, 0],
  ];
  const propParts = propSpecs.map(([g, sh], id) => {
    const n = g.attributes.position.count;
    g.setAttribute("aPid", new T.BufferAttribute(new Float32Array(n).fill(id), 1));
    g.setAttribute("aSh", new T.BufferAttribute(new Float32Array(n).fill(sh), 1));
    return g;
  });
  const dynPropsGeo = mergeGeometries(propParts);
  for (let i = 0; i < propParts.length; i++) propParts[i].dispose();
  const uPropMat = { value: Array.from({ length: 11 }, () => new T.Matrix4()) };
  const makeDynPropMat = (depth) => {
    const m = depth ? new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }) : new T.MeshLambertMaterial({ vertexColors: true });
    m.customProgramCacheKey = () => (depth ? "farm-dynprops-depth" : "farm-dynprops-lambert");
    m.onBeforeCompile = (s) => {
      s.uniforms.uPropMat = uPropMat;
      s.vertexShader = "attribute float aPid;attribute float aSh;uniform mat4 uPropMat[11];\n" + s.vertexShader;
      if (!depth) {
        s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nint _pi=int(aPid+.5);mat4 _pm=uPropMat[_pi];vec3 _pn=mat3(_pm)*objectNormal;objectNormal=dot(_pn,_pn)>1e-6?normalize(_pn):objectNormal;");
      }
      s.vertexShader = s.vertexShader.replace("#include <begin_vertex>", depth
        ? "#include <begin_vertex>\nint _pi=int(aPid+.5);transformed=aSh>.5?(uPropMat[_pi]*vec4(transformed,1.)).xyz:vec3(0.);"
        : "#include <begin_vertex>\ntransformed=(_pm*vec4(transformed,1.)).xyz;");
    };
    return m;
  };
  const dynProps = new T.Mesh(dynPropsGeo, makeDynPropMat(false));
  dynProps.name = "farm-dyn-props";
  dynProps.customDepthMaterial = makeDynPropMat(true);
  dynProps.castShadow = !isMobile; dynProps.receiveShadow = true; dynProps.frustumCulled = false;
  group.add(dynProps);
  const trParentMat = new T.Matrix4(), cbParentMat = new T.Matrix4(), tmpSubMat = new T.Matrix4();

  // Sprinklers and rainbows. The great bow clears the lane.
  const taps = [[-13.4, -146], [13.4, -146], [21, -139], [21, -153]], uGlow = { value: 0 };
  const bow = new T.InstancedMesh(new T.RingGeometry(0.8, 1, 24, 1, 0, PI), new T.ShaderMaterial({ uniforms: { uGlow }, transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: "varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 v;uniform float uGlow;void main(){float k=(length(v.xy)-.8)/.2;vec3 c=clamp(abs(mod((1.-k)*4.9+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);gl_FragColor=vec4(c,.6*uGlow*smoothstep(0.,.2,k)*smoothstep(1.,.8,k)*smoothstep(0.,.35,v.y));}" }), 3);
  [[0, 15, 16.4, -146], [21, 4.2, 4.2, -139.5], [21, 4.2, 4.2, -153.5]].forEach(([x, w, h, z], i) => bow.setMatrixAt(i, pose(x, 0, z, w, h, 1))); bow.frustumCulled = false; freeze(bow); group.add(bow);
  // One lean particle pool: water, soil, feathers, chaff and smoke.
  const N = 240, bits = Array.from({ length: N }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, l: 0, g: 9 })), P = new Float32Array(N * 3).fill(-99), C = new Float32Array(N * 3), G = new T.BufferGeometry(); let next = 0;
  G.setAttribute("position", new T.BufferAttribute(P, 3)); G.setAttribute("color", new T.BufferAttribute(C, 3));
  const cloud = new T.Points(G, new T.PointsMaterial({ size: 0.24, vertexColors: true })); cloud.frustumCulled = false; group.add(cloud);
  const jit = (n) => (rand() - 0.5) * 2 * n, emit = (x, y, z, vx, vy, vz, color, l = 0.9, g = 9) => { const idx = next++ % N, b = bits[idx]; b.x = x; b.y = y; b.z = z; b.vx = vx; b.vy = vy; b.vz = vz; b.l = l; b.g = g; col.set(color).toArray(C, idx * 3); };

  // Animals: 1 InstancedMesh for all 36 birds (hens + flyers) and 1 batched Mesh for all 26 quadrupeds + folk (only dog casts shadow).
  const being = (x, z, yaw = 0, s = 1) => ({ hx: x, hz: z, x, z, y: ground(x, z), yaw, home: yaw, s, pitch: 0, go: 0, r: rand() });
  const hens = Array.from({ length: 18 }, (_, i) => being((i % 2 ? 1 : -1) * (6.6 + rand() * 2.4), -56 - rand() * 23, rand() * TAU, 1.2 + rand() * 0.3));
  const flyers = Array.from({ length: 18 }, (_, i) => being(0, 0, i, 1.15));
  const allBirds = [...hens, ...flyers];
  const birdGeo = bird(0xfff6e8, 0xe9d6bb, 0xfff6e8);
  const birdGo = new T.InstancedBufferAttribute(new Float32Array(allBirds.length * 3), 3);
  const birdMat = hook("critter", "float w=sin(uT*(aGo.x>1.5?34.:12.)+instanceMatrix[3].x)*min(aGo.x,1.);transformed.z+=max(0.,aGo.y-position.y)*w*sign(position.x*position.z+.001);transformed.y+=max(0.,abs(position.x)-aGo.z)*w*1.6;", "", "attribute vec3 aGo;\n");
  const birdsMesh = new T.InstancedMesh(birdGeo, birdMat, allBirds.length);
  const henCols = [0xffffff, 0xd9824a, 0xffffff], flyCols = [0xffffff, 0xffffff, 0xb59a78];
  allBirds.forEach((b, i) => {
    const isHen = i < hens.length;
    birdGo.setXYZ(i, 0, isHen ? 0.2 : 0, isHen ? 0.19 : 0.17);
    birdsMesh.setColorAt(i, col.set(isHen ? henCols[i % 3] : flyCols[(i - hens.length) % 3]));
  });
  birdGeo.setAttribute("aGo", birdGo); birdsMesh.frustumCulled = false; group.add(birdsMesh);

  // Quadrupeds + folk batched into 1 draw call (26 actors, 52 vec4 uniforms, exact coat colors & limb pivots).
  const critParts = [], critList = [];
  const addCritters = (g, hip, wing, list, colors, shadow = false) => {
    for (let i = 0; i < list.length; i++) {
      const id = critList.length, part = g.clone(), n = part.attributes.position.count;
      if (colors) {
        col.set(colors[i % colors.length]);
        const ca = part.attributes.color;
        for (let v = 0; v < n; v++) ca.setXYZ(v, ca.getX(v) * col.r, ca.getY(v) * col.g, ca.getZ(v) * col.b);
      }
      part.setAttribute("aCid", new T.BufferAttribute(new Float32Array(n).fill(id), 1));
      const lm = new Float32Array(n * 3);
      for (let v = 0; v < n; v++) { lm[v * 3] = hip; lm[v * 3 + 1] = wing; lm[v * 3 + 2] = shadow ? 1 : 0; }
      part.setAttribute("aLimb", new T.BufferAttribute(lm, 3));
      critParts.push(part);
      critList.push(list[i]);
    }
    g.dispose();
    return list;
  };
  const cows = addCritters(beast(0xfff9ee, 0x2b2422, 0.72, 0.58, 1.75, 0.45, 0xf5b5a5), 0.7, 9, [being(-15, -121, 1.2), being(-19, -129, 2.3), being(-15.5, -136, 0.6), being(-24, -133, -0.8), being(-21, -145, 1.9), being(9.2, -97, -PI / 2, 0.9), being(-9.2, -103, PI / 2, 0.9)], [0xffffff, 0xffffff, 0xe8a066], false);
  const horses = addCritters(beast(0xffffff, 0x4a2a1c, 1.05, 0.5, 1.75, 1, 0xe5cdb8), 1, 9, [0, 1, 2].map((i) => being(-10.4 - i * 1.5, -118 - i * 3.4, PI)), [0xb5652f, 0xfff4e6, 0x7b4a30], false);
  const sheep = addCritters(beast(0xfff6e4, 0x3b322f, 0.4, 0.46, 1, 0.24, 0x4a3e3a, 0xfff6e4), 0.4, 9, [0, 1, 2, 3, 4, 5].map(() => being(11.6, -190, PI)), null, false);
  const pigs = addCritters(beast(0xff9fa8, 0xf28e99, 0.3, 0.42, 1.1, 0.08, 0xf47f8e), 0.3, 9, [being(-11.8, -81.5, 0.9), being(-14.6, -84, 2.2), being(-15.4, -81, -0.6), being(-12.5, -85, 1.6, 0.6)], null, false);
  const [dog] = addCritters(beast(0x2a2526, 0xf7efe4, 0.38, 0.23, 0.8, 0.27, 0xffffff), 0.36, 9, [being(7.4, -31, PI, 1.3)], null, true);
  const folk = [
    ...addCritters(person(0xe4472f, 0x3565a8), 0, 0.3, [being(8.6, -33, 0, 1.12), being(-9, -120, 0, 1.1), being(10, -164)], null, false),
    ...addCritters(person(0xfff0d2, 0xd24d7c), 0, 0.3, [being(-8.6, -76), being(16, -78)], null, false),
  ];
  const critGeo = mergeGeometries(critParts);
  for (let i = 0; i < critParts.length; i++) critParts[i].dispose();
  const uCPos = { value: critList.map(() => new T.Vector4()) };
  const uCRot = { value: critList.map(() => new T.Vector4()) };
  const critHead = `attribute float aCid;attribute vec3 aLimb;uniform float uT;uniform vec4 uCPos[${critList.length}];uniform vec4 uCRot[${critList.length}];\n`;
  const critPose = `int _ci=int(aCid+.5);vec4 _cp=uCPos[_ci];vec4 _cr=uCRot[_ci];float _cy=cos(_cr.y),_sy=sin(_cr.y),_cx=cos(_cr.x),_sx=sin(_cr.x);mat3 _rX=mat3(1.,0.,0.,0.,_cx,_sx,0.,-_sx,_cx);mat3 _rY=mat3(_cy,0.,-_sy,0.,1.,0.,_sy,0.,_cy);mat3 _rM=_rY*_rX;`;
  const makeCritMat = (depth) => {
    const m = depth ? new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }) : new T.MeshLambertMaterial({ vertexColors: true });
    m.customProgramCacheKey = () => (depth ? "farm-crit-depth" : "farm-crit-lambert");
    m.onBeforeCompile = (s) => {
      s.uniforms.uT = uT; s.uniforms.uCPos = uCPos; s.uniforms.uCRot = uCRot;
      s.vertexShader = critHead + s.vertexShader;
      if (!depth) {
        s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n" + critPose + "objectNormal=normalize(_rM*objectNormal);");
      }
      s.vertexShader = s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (depth ? critPose : "") +
        "float _w=sin(uT*(_cr.z>1.5?34.:12.)+_cp.x)*min(_cr.z,1.);transformed.z+=max(0.,aLimb.x-position.y)*_w*sign(position.x*position.z+.001);transformed.y+=max(0.,abs(position.x)-aLimb.y)*_w*1.6;" +
        (depth ? "transformed=aLimb.z>.5?(_rM*(transformed*_cp.w)+_cp.xyz):vec3(0.);" : "transformed=_rM*(transformed*_cp.w)+_cp.xyz;"));
    };
    return m;
  };
  const critterBatch = new T.Mesh(critGeo, makeCritMat(false));
  critterBatch.name = "farm-critters";
  critterBatch.customDepthMaterial = makeCritMat(true);
  critterBatch.frustumCulled = false; critterBatch.receiveShadow = true; group.add(critterBatch);

  let start = null, last = -999, turn = 0.45, drip = 0;
  function reset() { start = null; last = -999; turn = 0.45; drip = 0; for (let i = 0; i < N; i++) bits[i].l = 0; }
  function update(d, t, dt = 0, x = 0, y = 0) {
    if (d < last - 25) reset();
    last = d; start ??= t; dt = clamp(dt, 0, 0.1); uT.value = t; uD.value = d;
    for (let i = 0; i < plants.length; i++) { const p = plants[i]; p[0].visible = d >= p[1] - 125 && d < p[2] + 12; }
    const sink = smooth(d, 70, 108); vista.visible = sink < 1; vista.position.y = -70 * sink;
    if (d < -165 || d > 226) return;
    staticBg.visible = true;
    if (barnArch) barnArch.visible = d > -125 && d < 140;
    soil.visible = d < 92;
    signMesh.visible = d < 42;
    bow.visible = d > 52 && d < 185;
    const showTractor = d < 102, showCombine = d > 68, showSails = d < 76, showDoors = d > 10 && d < 125, showCrow = d < 40;

    // Tractor: 13.5 s per row and a 3 s headland turn.
    const T0 = t - start + 37, n = floor(T0 / 16.5), f = T0 - n * 16.5, lap = n % 20, row = (i) => (i < 10 ? i : 19 - i), dir = n % 2 ? 1 : -1, u = smooth(f, 13.5, 16.5);
    const tx = 12.3 + 2.6 * mix(row(lap), row((lap + 1) % 20), u), tz = -40 - dir * 32 + dir * 64 * min(1, f / 13.5) + dir * 3 * sin(u * PI);
    const pm = uPropMat.value;
    if (showTractor) {
      trParentMat.copy(pose(tx, ground(tx, tz) + 0.1 + 0.03 * sin(t * 11), tz, 1.3, 1.3, 1.3, 0, (dir < 0 ? PI : 0) + u * PI, 0.02 * sin(t * 5)));
      pm[0].copy(trParentMat);
      pm[1].multiplyMatrices(trParentMat, tmpSubMat.copy(pose(0, 1.02, -0.55, 1, 1, 1, (t * 3.6) / 1.02)));
      pm[2].multiplyMatrices(trParentMat, tmpSubMat.copy(pose(0, 0.55, 1.35, 1, 1, 1, (t * 3.6) / 0.55)));
      uP.value.set(row(lap), u ? dir * 99 : tz - dir * 3.4, dir, lap < 10 ? 1 : -1);
    } else {
      pm[0].makeScale(0, 0, 0); pm[1].makeScale(0, 0, 0); pm[2].makeScale(0, 0, 0);
    }
    const cz = -161 - 39 * clamp((d - 118) / 90);
    if (showCombine) {
      cbParentMat.copy(pose(-13, 0.25 + 0.03 * sin(t * 13), cz, 1, 1, 1, 0, PI, 0));
      pm[3].copy(cbParentMat);
      pm[4].multiplyMatrices(cbParentMat, tmpSubMat.copy(pose(0, 1.02, 0.9, 1, 1, 1, -cz / 1.02)));
      pm[5].multiplyMatrices(cbParentMat, tmpSubMat.copy(pose(0, 0.55, -2.5, 1, 1, 1, -cz / 0.55)));
      pm[6].multiplyMatrices(cbParentMat, tmpSubMat.copy(pose(0, 1.1, 4, 1, 1, 1, t * 3.4)));
      uCut.value = cz - 4;
    } else {
      pm[3].makeScale(0, 0, 0); pm[4].makeScale(0, 0, 0); pm[5].makeScale(0, 0, 0); pm[6].makeScale(0, 0, 0);
    }
    if (showSails) { turn -= dt * (0.62 + 1.9 * exp(-(((d - 48) / 20) ** 2))); pm[7].copy(pose(-17.5, 13.8, -46, 1, 1, 1, 0, 0, turn)); }
    else pm[7].makeScale(0, 0, 0);
    if (showDoors) {
      const dr = mix(0.55, 1.68, smooth(d, 38, 70));
      pm[8].copy(pose(-7, 0, -91.4, 1, 1, 1, 0, -dr, 0));
      pm[9].copy(pose(7, 0, -91.4, 1, 1, 1, 0, dr, 0));
    } else { pm[8].makeScale(0, 0, 0); pm[9].makeScale(0, 0, 0); }
    if (showCrow) pm[10].copy(pose(-13, 0.3, -19, 1, 1, 1, 0, smooth(d, 8, 26) * TAU * 2, 0));
    else pm[10].makeScale(0, 0, 0);
    dynProps.visible = showTractor || showCombine || showSails || showDoors || showCrow;
    if (bow.visible) uGlow.value = 0.45 + 0.55 * smooth(d, 85, 122);

    const near = (b, r = 18) => 1 - smooth(abs(d + b.z + 6), r * 0.4, r);
    const inRange = (z) => -z > d - 12 && -z < d + 104;
    if (d < 92 && d > -45) for (const b of hens) { const w = clamp((d + b.hz + 14 + b.r * 4) / 26), g = 1 - (1 - w) ** 2, h = 4 * w * (1 - w); b.x = b.hx + sign(b.hx) * (1.5 + b.r * 5) * g; b.z = b.hz - 7 * g; b.y = ground(b.x, b.z) + h * (0.8 + b.r * 1.8); b.go = h > 0.02 ? 2 : 0; b.yaw = h > 0.02 ? PI - sign(b.hx) * 0.8 : b.home + 0.4 * sin(t + b.r * 9); b.pitch = h > 0.02 ? -0.3 * h : 0.35 * max(0, sin(t * 7 + b.r * 9)); if (h > 0.3 && rand() < dt * 4) emit(b.x, b.y + 0.5, b.z, jit(1), 1, jit(1), 0xfffaf0, 1.2, 1); }
    if (d > -15 && d < 160) for (const b of cows) { const g = near(b); b.yaw = b.home + 0.25 * sin(t * 0.4 + b.r * 9); b.y = ground(b.x, b.z) + g * 0.3 * abs(sin(t * 6 + b.r * 9)); b.pitch = 0.06 * sin(t * 0.8 + b.r * 9); b.go = g * 0.5; }
    if (d > 10 && d < 170) for (let i = 0; i < horses.length; i++) { const b = horses[i], w = clamp((d - 98 - i * 2) / 48), run = w > 0 && w < 1; b.z = b.hz - w * (34 - i * 3); b.go = run ? 1 : 0.05; b.y = ground(b.x, b.z) + (run ? 0.35 * abs(sin(t * 9 + i)) : 0); b.pitch = run ? 0.13 * sin(t * 18 + i) : 0; if (run && rand() < dt * 10) emit(b.x, 0.3, b.z + 1, jit(1), 1.5, 1, 0xb39a62, 0.5); }
    if (d > 75) for (let i = 0; i < sheep.length; i++) { const b = sheep[i], w = (t * 0.085 + i / 6) % 1; b.z = -183 - w * 23; const v = clamp((b.z + 193.6) / -4.8), h = 4 * v * (1 - v); b.y = 0.15 + h * 1.6; b.pitch = h ? (v - 0.5) * 0.9 : 0; b.go = 0.7; b.s = 0.001 + smooth(w, 0, 0.06) * smooth(1 - w, 0, 0.06); }
    if (d > -20 && d < 100) for (const b of pigs) { const g = near(b), h = abs(sin(t * 6 + b.r * 9)) * g; b.y = ground(b.x, b.z) + 0.1 + h * 0.6; b.go = g; if (g > 0.4 && rand() < dt * 8) emit(b.x, 0.5, b.z, jit(1.6), 3, jit(1.6), 0x5d3a25); }
    if (d < 95) { const w = clamp((d - 24) / 46), run = w > 0 && w < 1; dog.z = -31 - w * 49; dog.y = run ? 0.4 * abs(sin(t * 10)) : 0.14 * abs(sin(t * 6)); dog.pitch = run ? 0.2 * cos(t * 10) : 0; dog.go = run ? 1 : 0; dog.yaw = run ? PI : atan2(x - dog.x, -d - dog.z); }
    for (let i = 0; i < flyers.length; i++) {
      const b = flyers[i], a = t * (0.6 + (i % 3) * 0.13) + i * 2.4; b.go = 1;
      if (i < 6) { b.x = max(8, tx + cos(a) * (2.5 + (i % 3))); b.z = tz - dir * 6 + sin(a) * 4; b.y = 3 + 1.6 * sin(t + i); b.yaw = -a; }
      else if (i < 13) { const w = max(0, (d - 82 - i * 0.7) / 16), s = i % 2 ? 1 : -1; b.x = s * (1 + (i % 5) + max(0, w - 1.6) * 5); b.z = -93 - (i % 5) * 5.4 - w * 14; b.y = 12.7 + max(0, w - 1.6) * 3; b.go = w ? 2 : 0; b.yaw = PI; }
      else { const w = max(0, (d - 150 - (i - 13) * 0.8) / 16), r = 2 + (i % 4) * 1.2; b.x = max(8, 19 + cos(a * 0.3) * r + w * (i - 16)); b.z = -177 + sin(a * 0.3) * r - w * 9; b.y = 0.85 + w * 4; b.go = w ? 2 : 0; b.yaw = w ? PI : -a * 0.3; if (w > 0 && w < 0.6 && rand() < dt * 9) emit(b.x, 1.1, b.z, jit(1.5), 3, jit(1.5), 0xe4faff); }
    }
    for (let i = 0; i < folk.length; i++) { const b = folk[i]; if (!inRange(b.z)) continue; const g = max(near(b, 34), i ? 0 : 1 - smooth(d, 0, 30)); b.y = ground(b.x, b.z) + g * 0.24 * abs(sin(t * 7 + i)); b.go = 0.08 + 0.5 * g; b.yaw = atan2(x - b.x, 2 - d - b.z); }
    let birdVis = false;
    for (let i = 0; i < allBirds.length; i++) {
      const b = allBirds[i];
      if (inRange(b.z)) birdVis = true;
      birdsMesh.setMatrixAt(i, pose(b.x, b.y, b.z, b.s, b.s, b.s, b.pitch, b.yaw));
      birdGo.setX(i, b.go);
    }
    birdsMesh.visible = birdVis;
    if (birdVis) birdsMesh.instanceMatrix.needsUpdate = birdGo.needsUpdate = true;

    let critVis = false;
    const cp = uCPos.value, cr = uCRot.value;
    for (let i = 0; i < critList.length; i++) {
      const b = critList[i];
      if (inRange(b.z)) { critVis = true; cp[i].set(b.x, b.y, b.z, b.s); cr[i].set(b.pitch, b.yaw, b.go, 0); }
      else { cp[i].set(0, -99, 0, 0); cr[i].set(0, 0, 0, 0); }
    }
    critterBatch.visible = critVis;
    critterBatch.castShadow = !isMobile && abs(-dog.z - d) < 24;

    for (drip = min(drip + dt, 0.1); drip > 0.025; drip -= 0.025) {
      if (showTractor && !u) emit(tx + jit(1.1), ground(tx, tz) + 0.4, tz - dir * 3.2, 1 + jit(1.4), 2.5 + rand() * 2, -dir * (1 + rand()), rand() < 0.6 ? 0x3b2113 : 0x6d432a, 0.7);
      if (showTractor && rand() < 0.15) emit(tx, 4, tz + dir * 1.5, jit(0.3), 1.5, jit(0.3), 0xe9edf0, 1.2, -0.2);
      if (d > 75 && d < 165) for (let i = 0; i < taps.length; i++) { const tp = taps[i]; for (let w = 0; w < 2; w++) emit(tp[0], ground(tp[0], tp[1]) + 1.2, tp[1], cos(t * 1.5 + i + w * PI) * 4, 4.8 + rand(), sin(t * 1.5 + i + w * PI) * 4, 0xe2f7ff, 1.0); }
      if (showCombine && d > 105) emit(-13 + jit(2.6), 1.4, cz - 3.8, jit(0.8), 2, 1.5, 0xffd976, 1, 2.5);
    }
    for (let i = 0; i < N; i++) {
      const b = bits[i];
      if (b.l > 0) { b.l -= dt; b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (abs(b.x) < 6) b.x = 6 * sign(b.x); }
      P[i * 3] = b.x; P[i * 3 + 1] = b.l > 0 ? b.y : -99; P[i * 3 + 2] = b.z;
    }
    G.attributes.position.needsUpdate = G.attributes.color.needsUpdate = true;
  }
  function dispose() {
    const geos = new Set(), mats = new Set(), texs = new Set([map]);
    group.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.customDepthMaterial) mats.add(o.customDepthMaterial);
      if (o.material) {
        for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
          if (!m) continue;
          mats.add(m);
          if (m.map?.isTexture) texs.add(m.map);
        }
      }
    });
    for (const tx of texs) tx.dispose();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }
  update(0, 0); reset();
  return { group, update, reset, dispose };
}
