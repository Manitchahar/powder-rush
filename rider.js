// Powder Rush: penguin rider on an inflatable snow tube.
// Fully procedural geometry, textures and animation. Faces local -Z, ground contact at y = 0.
import * as THREE from "three";
import { kits, millinery } from "./gear.js";
import { createMatcaps } from "./matcap.js";

const isMobile =
  (typeof matchMedia === "function" &&
    (() => {
      try {
        return matchMedia("(pointer: coarse)").matches;
      } catch {
        return false;
      }
    })()) ||
  (typeof innerWidth === "number" && innerWidth <= 820);

const TAU = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const _rgb = [0, 0, 0];
const mix3To = (out, a, b, t) => {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
};
const mix3 = (a, b, t) => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const hex = (h) => [
  ((h >> 16) & 255) / 255,
  ((h >> 8) & 255) / 255,
  (h & 255) / 255,
];

const NAVY = hex(0x17223f),
  IVORY = hex(0xfff3dc),
  BLUSH = hex(0xffa58f);

/* ---------- texture helpers ---------- */

// fn(u, v, out) -> writes [r, g, b] in 0..1 (zero per-texel allocations when writing to out)
function bakeTexture(w, h, fn, srgb = true) {
  const data = new Uint8Array(w * h * 4);
  for (let j = 0, k = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const c = fn((i + 0.5) / w, v, _rgb);
      data[k++] = clamp(c[0], 0, 1) * 255;
      data[k++] = clamp(c[1], 0, 1) * 255;
      data[k++] = clamp(c[2], 0, 1) * 255;
      data[k++] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = isMobile ? 1 : 4;
  tex.needsUpdate = true;
  return tex;
}

// Same, but fn receives the unit direction that SphereGeometry maps to that texel.
function bakeSphere(w, h, fn) {
  const sinTh = new Float32Array(h);
  const cosTh = new Float32Array(h);
  for (let j = 0; j < h; j++) {
    const th = (1 - (j + 0.5) / h) * Math.PI;
    sinTh[j] = Math.sin(th);
    cosTh[j] = Math.cos(th);
  }
  const data = new Uint8Array(w * h * 4);
  for (let j = 0, k = 0; j < h; j++) {
    const s = sinTh[j],
      y = cosTh[j];
    for (let i = 0; i < w; i++) {
      const phi = ((i + 0.5) / w) * TAU;
      const c = fn(-Math.cos(phi) * s, y, Math.sin(phi) * s, _rgb);
      data[k++] = clamp(c[0], 0, 1) * 255;
      data[k++] = clamp(c[1], 0, 1) * 255;
      data[k++] = clamp(c[2], 0, 1) * 255;
      data[k++] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = isMobile ? 1 : 4;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- geometry helpers ---------- */

// Doubly periodic surface with accurate seamless normals. fn(u, v, target) writes a position.
function closedSurface(nu, nv, fn) {
  const pos = [],
    nor = [],
    uv = [],
    idx = [];
  const p = new THREE.Vector3(),
    a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const e = 1e-3;
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = i / nu,
        v = j / nv;
      fn(u, v, p);
      fn(u + e, v, a);
      fn(u - e, v, c);
      a.sub(c);
      fn(u, v + e, b);
      fn(u, v - e, c);
      b.sub(c);
      b.cross(a).normalize();
      pos.push(p.x, p.y, p.z);
      nor.push(b.x, b.y, b.z);
      uv.push(u, v);
      if (i < nu && j < nv) {
        const q = i * (nv + 1) + j,
          r = q + nv + 1;
        idx.push(q, q + 1, r, r, q + 1, r + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const _q = new THREE.Quaternion(),
  _e = new THREE.Euler();
function part(geo, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) {
  return {
    geo,
    color: new THREE.Color(color),
    m: new THREE.Matrix4().compose(
      new THREE.Vector3(...p),
      _q.setFromEuler(_e.set(...r)),
      new THREE.Vector3(...s),
    ),
  };
}

// Bake many coloured primitives into one geometry, hence one draw call.
function mergeParts(parts) {
  const pos = [],
    nor = [],
    col = [],
    idx = [];
  for (const { geo, color, m } of parts) {
    const g = geo.clone().applyMatrix4(m),
      base = pos.length / 3,
      P = g.attributes.position;
    for (const n of P.array) pos.push(n);
    for (const n of g.attributes.normal.array) nor.push(n);
    for (let i = 0; i < P.count; i++) col.push(color.r, color.g, color.b);
    if (g.index) for (const n of g.index.array) idx.push(n + base);
    else for (let i = 0; i < P.count; i++) idx.push(i + base);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  return out;
}

function deform(geo, fn) {
  const P = geo.attributes.position,
    v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    fn(v);
    P.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ---------- materials ---------- */

// Standard material plus a cheap dual-lobe Fresnel rim so the hero catches snow, PMREM, and bloom cleanly.
function rimMaterial(params, rim, strength, power = 3.0, key = "rider-rim") {
  const m = new THREE.MeshStandardMaterial(params);
  const uniform = { value: new THREE.Color(rim).multiplyScalar(strength) };
  m.userData.rimUniform = uniform;
  m.userData.rimStrength = strength;
  const p = power.toFixed(2);
  m.onBeforeCompile = (s) => {
    s.uniforms.uRim = uniform;
    s.fragmentShader =
      "uniform vec3 uRim;\n" +
      s.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
      float _ndv = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      totalEmissiveRadiance += uRim * pow(_ndv, ${p});`,
      );
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// 1-tap MatCap material with crisp additive specular sheen and Fresnel rim (mobile path).
function matcapGlossMaterial(
  params,
  { rim = 0, strength = 0, power = 2.6, specBias = 0.68, specGain = 1.6, key = "rider-mc" } = {},
) {
  const m = new THREE.MeshMatcapMaterial(params);
  const uniform = rim ? { value: new THREE.Color(rim).multiplyScalar(strength) } : null;
  if (uniform) {
    m.userData.rimUniform = uniform;
    m.userData.rimStrength = strength;
  }
  const p = power.toFixed(2);
  const bias = specBias.toFixed(2);
  const gain = specGain.toFixed(2);
  m.onBeforeCompile = (s) => {
    if (uniform) s.uniforms.uRim = uniform;
    const rimDecl = uniform ? "uniform vec3 uRim;\n" : "";
    const rimExpr = uniform
      ? `float _ndv = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight += uRim * pow(_ndv, ${p});`
      : "";
    s.fragmentShader =
      rimDecl +
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        `vec3 _spec = max(matcapColor.rgb - vec3(${bias}), vec3(0.0)) * ${gain};
        outgoingLight += _spec;
        ${rimExpr}
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => key;
  return m;
}

function freeze(obj) {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  return obj;
}

/* ---------- tube ---------- */

const RING = 0.555,
  FAT = 0.27,
  TALL = 0.25;

function tubePoint(u, v, out) {
  const a = u * TAU,
    b = v * TAU;
  // Soft pinches where the twelve welded panels meet.
  const pinch = 1 - 0.035 * Math.pow(Math.abs(Math.cos(a * 6)), 14);
  const r = RING + FAT * Math.cos(b) * pinch;
  return out.set(
    Math.cos(a) * r,
    TALL + TALL * Math.sin(b) * pinch,
    Math.sin(a) * r,
  );
}

function jacket(id) {
  const [deep, cobalt, cyan] = kits[id].tube.map(hex),
    white = hex(id === 4 ? 0xffca3b : 0xffffff),
    seam = mix3(deep, [0, 0, 0], 0.32);

  const map = bakeTexture(isMobile ? 256 : 512, isMobile ? 64 : 128, (u, v, out) => {
    const b = v > 0.75 ? v - 1 : v; // 0 = outer equator, .25 = crown, .5 = inner
    mix3To(out, deep, cobalt, smooth(-0.2, 0.12, b));
    // Bright cyan crown band
    mix3To(out, out, cyan, smooth(0.215, 0.225, b) * (1 - smooth(0.375, 0.385, b)));
    // Six tapering white swooshes sweeping up the outer wall, each with a cyan echo.
    const s = (u * 6) % 1;
    const arc =
      id === 2
        ? 0.047 + 0.044 * Math.cos(s * TAU)
        : id === 3
          ? 0.129 - 0.21 * Math.abs(s * 2 - 1)
          : id === 4
            ? 0.049 + 0.117 * Math.cos(s * TAU)
            : -0.09 + 0.27 * Math.pow(s, 1.7);
    const w =
      0.046 *
      Math.pow(Math.sin(Math.PI * clamp((s - 0.04) / 0.92, 0, 1)), 0.75);
    const band = (centre, width) =>
      width <= 0.001
        ? 0
        : 1 - smooth(width - 0.005, width + 0.005, Math.abs(b - centre));
    mix3To(out, out, cyan, band(arc - 0.062, w * 0.36));
    mix3To(out, out, white, band(arc, w));
    // Weld lines, with a fine highlight beside each one.
    const d = Math.abs(((u * 12 + 0.5) % 1) - 0.5) / 12;
    mix3To(out, out, seam, 0.55 * (1 - smooth(0.0012, 0.0026, d)));
    return mix3To(
      out,
      out,
      white,
      0.22 * smooth(0.0026, 0.0034, d) * (1 - smooth(0.0036, 0.005, d)),
    );
  });

  return map;
}
function createTube() {
  const tube = new THREE.Group();
  const map = jacket(0);
  const matcaps = isMobile ? createMatcaps() : null;
  const skin = new THREE.Mesh(
    closedSurface(isMobile ? 48 : 64, isMobile ? 14 : 18, tubePoint),
    isMobile
      ? matcapGlossMaterial(
          { map, matcap: matcaps.vinyl },
          {
            rim: 0x58e0ff,
            strength: 0.56,
            power: 2.6,
            specBias: 0.68,
            specGain: 1.65,
            key: "rider-mc-vinyl",
          },
        )
      : rimMaterial(
          { map, roughness: 0.15, metalness: 0.14, envMapIntensity: 1.85 },
          0x58e0ff,
          0.56,
          2.6,
          "rider-rim-vinyl",
        ),
  );
  skin.castShadow = skin.receiveShadow = true;
  tube.add(freeze(skin));

  // Trim: piping, floor, grips, rear valve and tow loop.
  const parts = [];
  const pipe = (r, y, t, color) =>
    parts.push(
      part(
        new THREE.TorusGeometry(r, t, 6, 48),
        color,
        [0, y, 0],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      ),
    );
  pipe(RING + FAT * 0.905, TALL * 0.575, 0.011, 0xffffff);
  pipe(RING - FAT * 0.79, TALL * 1.61, 0.011, 0xffffff);
  parts.push(
    part(
      new THREE.CylinderGeometry(0.42, 0.36, 0.09, 24),
      0x0a4fd0,
      [0, 0.1, 0],
    ),
  );
  parts.push(
    part(
      new THREE.CylinderGeometry(0.2, 0.2, 0.012, 20),
      0x25c6ff,
      [0, 0.052, 0],
    ),
  );
  parts.push(
    part(
      new THREE.CylinderGeometry(0.13, 0.13, 0.014, 18),
      0xffffff,
      [0, 0.049, 0],
    ),
  );

  const pad = new THREE.SphereGeometry(1, 10, 6);
  const hoop = new THREE.TorusGeometry(0.105, 0.025, 6, 14, Math.PI)
    .rotateY(Math.PI / 2)
    .scale(1, 0.72, 1);
  const rib = new THREE.TorusGeometry(0.028, 0.0065, 4, 10);
  for (const side of [-1, 1]) {
    const tilt = side * -0.72;
    const nx = -Math.sin(tilt),
      ny = Math.cos(tilt);
    const cx = side * (RING + FAT * Math.abs(nx)),
      cy = TALL + TALL * ny;
    for (const z of [-0.105, 0.105]) {
      parts.push(
        part(pad, 0xffffff, [cx, cy, z], [0.06, 0.016, 0.052], [0, 0, tilt]),
      );
      parts.push(
        part(
          pad,
          0xff7a1c,
          [cx + nx * 0.014, cy + ny * 0.014, z],
          [0.022, 0.012, 0.022],
          [0, 0, tilt],
        ),
      );
    }
    parts.push(part(hoop, 0x14244f, [cx, cy, 0], [1, 1, 1], [0, 0, tilt]));
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.27,
        h = Math.cos(a) * 0.0756;
      parts.push(
        part(
          rib,
          0x35538f,
          [cx + nx * h, cy + ny * h, Math.sin(a) * 0.105],
          [1, 1, 1],
          [a, 0, tilt],
        ),
      );
    }
  }
  parts.push(
    part(
      new THREE.CylinderGeometry(0.036, 0.045, 0.03, 10),
      0xffffff,
      [0.2, 0.452, 0.68],
      [1, 1, 1],
      [0.45, 0, -0.1],
    ),
  );
  parts.push(
    part(
      new THREE.CylinderGeometry(0.024, 0.024, 0.035, 10),
      0xff7a1c,
      [0.2, 0.47, 0.689],
      [1, 1, 1],
      [0.45, 0, -0.1],
    ),
  );
  parts.push(
    part(
      new THREE.TorusGeometry(0.055, 0.014, 6, 14),
      0xffffff,
      [0, 0.235, 0.835],
      [1, 0.8, 1],
      [Math.PI / 2 - 0.25, 0, 0],
    ),
  );

  const trim = new THREE.Mesh(
    mergeParts(parts),
    isMobile
      ? new THREE.MeshMatcapMaterial({
          vertexColors: true,
          matcap: matcaps.vinyl,
        })
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.22,
          metalness: 0.1,
          envMapIntensity: 1.4,
        }),
  );
  trim.castShadow = false;
  trim.receiveShadow = true;
  tube.add(freeze(trim));
  return tube;
}

/* ---------- knit scarf ---------- */

// One V-stitch per tile, used for both colour and bump.
function knitTextures(id = 0) {
  const height = (u, v) => {
    const x = Math.abs(u - 0.5) * 2; // 0 at stitch centre, 1 between columns
    const y = (((v * 2 - x * 0.9) % 1) + 1) % 1; // slanted yarn strands
    return (
      Math.pow(Math.sin(Math.PI * y), 0.6) *
      Math.pow(Math.sin(Math.PI * clamp(x * 0.92 + 0.04, 0, 1)), 0.45)
    );
  };
  const [lo, hi] = kits[id].yarn.map(hex);
  return {
    map: bakeTexture(64, 64, (u, v, out) =>
      mix3To(out, lo, hi, smooth(0.05, 0.75, height(u, v))),
    ),
    bumpMap: bakeTexture(
      64,
      64,
      (u, v, out) => {
        const h = height(u, v);
        out[0] = out[1] = out[2] = h;
        return out;
      },
      false,
    ),
  };
}

const ROWS = 14,
  SIDES = 8;

function createTail(material, length, width, phase) {
  const count = (ROWS + 1) * (SIDES + 1);
  const pos = new Float32Array(count * 3),
    nor = new Float32Array(count * 3),
    uv = new Float32Array(count * 2),
    idx = [];
  const ring = [];
  for (let j = 0; j <= SIDES; j++) {
    // rounded-slab cross section
    const a = (j / SIDES) * TAU,
      c = Math.cos(a),
      s = Math.sin(a),
      n = Math.hypot(c * 0.4, s);
    ring.push([
      Math.sign(c) * Math.pow(Math.abs(c), 0.6),
      s,
      (c * 0.4) / n,
      s / n,
    ]);
  }
  for (let i = 0; i <= ROWS; i++) {
    for (let j = 0; j <= SIDES; j++) {
      const k = i * (SIDES + 1) + j,
        r = k + SIDES + 1;
      uv[k * 2] = (j / SIDES) * 8;
      uv[k * 2 + 1] = (i / ROWS) * length * 17;
      if (i < ROWS && j < SIDES) idx.push(k, k + 1, r, r, k + 1, r + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geo.setAttribute(
    "normal",
    new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Chunky yarn fringe follows the last segment.
  const strands = [],
    yarn = new THREE.CapsuleGeometry(0.0145, 0.06, 3, 7);
  for (let i = 0; i < 6; i++) {
    strands.push(
      part(
        yarn,
        i % 2 ? 0xe62a12 : 0xff4526,
        [(i / 5 - 0.5) * width * 1.75, 0, 0.034 + (i % 2) * 0.008],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      ),
    );
  }
  const fringe = new THREE.Mesh(
    mergeParts(strands),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  );
  fringe.castShadow = false;
  fringe.matrixAutoUpdate = false;
  fringe.frustumCulled = false;
  mesh.add(fringe);

  const p = new THREE.Vector3(),
    d = new THREE.Vector3(),
    side = new THREE.Vector3(),
    up = new THREE.Vector3();

  // flow: base direction, hint: preferred width axis, amp: flutter strength
  const flutter = (root, flow, hint, time, amp) => {
    p.copy(root);
    const step = length / ROWS;
    for (let i = 0; i <= ROWS; i++) {
      const f = i / ROWS;
      const wave = Math.sin(time - f * 5.2 + phase) * amp * (0.25 + f);
      const cross =
        Math.sin(time * 0.63 - f * 3.4 + phase * 1.7) * amp * 0.5 * f;
      d.copy(flow).normalize();
      side.copy(hint).addScaledVector(d, -hint.dot(d)).normalize();
      up.crossVectors(d, side);
      d.addScaledVector(up, wave).addScaledVector(side, cross).normalize();
      side.addScaledVector(d, -side.dot(d)).normalize();
      up.crossVectors(d, side);
      const cap = i === ROWS; // last ring collapses to close the end
      if (i && !cap) p.addScaledVector(d, step);
      const w = cap ? 0 : width * (0.62 + 0.38 * smooth(0, 0.3, f)),
        h = cap ? 0 : 0.036;
      for (let j = 0; j <= SIDES; j++) {
        const q = ring[j],
          k = (i * (SIDES + 1) + j) * 3;
        const x = q[0] * w,
          y = q[1] * h,
          nx = q[2],
          ny = q[3];
        pos[k] = p.x + side.x * x + up.x * y;
        pos[k + 1] = p.y + side.y * x + up.y * y;
        pos[k + 2] = p.z + side.z * x + up.z * y;
        nor[k] = side.x * nx + up.x * ny;
        nor[k + 1] = side.y * nx + up.y * ny;
        nor[k + 2] = side.z * nx + up.z * ny;
      }
    }
    fringe.matrix.makeBasis(side, up, d).setPosition(p);
    fringe.matrixWorldNeedsUpdate = true;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  };
  return { mesh, flutter };
}

/* ---------- penguin ---------- */

const HEAD = [0.425, 0.395, 0.395];
const HEAD_Y = 0.87;

// Point on the head's front surface, x and y in unit-sphere coordinates.
function onHead(x, y) {
  return new THREE.Vector3(
    x * HEAD[0],
    y * HEAD[1],
    -Math.sqrt(Math.max(0, 1 - x * x - y * y)) * HEAD[2],
  );
}

const _plumage = [0, 0, 0];
function plumageTo(out, c, x, y, z) {
  // faint downy streaks
  const n =
    0.5 +
    0.5 * Math.sin(x * 47 + Math.sin(y * 31) * 2) * Math.sin(z * 43 + y * 19);
  const s = 1 + 0.14 * n;
  out[0] = c[0] * s + 0.012 * n;
  out[1] = c[1] * s + 0.014 * n;
  out[2] = c[2] * s + 0.02 * n;
  return out;
}

function createPenguin() {
  const root = new THREE.Group();
  const downy = (params) =>
    rimMaterial(
      { roughness: 0.54, envMapIntensity: 1.15, ...params },
      0x8ec5ff,
      0.46,
      2.35,
      "rider-rim-down",
    );

  // Body
  const bodyMap = bakeSphere(isMobile ? 128 : 256, isMobile ? 64 : 128, (x, y, z, out) => {
    plumageTo(out, NAVY, x, y, z);
    if (z > 0) return out;
    const d = Math.hypot(x / 0.73, (y + 0.08) / 0.98);
    return mix3To(
      out,
      IVORY,
      out,
      smooth(0.955, 1.0, d + 0.008 * Math.sin(Math.atan2(y, x) * 46)),
    );
  });
  const body = new THREE.Mesh(
    deform(new THREE.SphereGeometry(1, 28, 20), (v) => {
      const pear = 1 - 0.13 * smooth(-0.2, 1, v.y);
      v.set(
        v.x * 0.445 * pear,
        v.y * 0.46,
        v.z * 0.415 * pear - 0.02 * (1 - v.y * v.y),
      );
    }),
    downy({ map: bodyMap }),
  );
  body.position.y = 0.58;
  body.castShadow = body.receiveShadow = true;
  root.add(body);

  // Stubby upturned tail
  const rump = new THREE.Mesh(
    deform(new THREE.SphereGeometry(1, 10, 7), (v) => {
      const f = smooth(-0.2, 1, v.z);
      v.set(
        v.x * 0.115 * (1 - 0.6 * f),
        v.y * 0.05 * (1 - 0.4 * f) + 0.1 * f * f,
        v.z * 0.17,
      );
    }),
    new THREE.MeshStandardMaterial({ color: 0x22315a, roughness: 0.56 }),
  );
  rump.position.set(0, 0.57, 0.42);
  rump.rotation.x = -0.5;
  rump.castShadow = false;
  root.add(rump);

  // Head
  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  root.add(head);
  const skull = new THREE.Group();
  skull.position.y = 0.315;
  head.add(freeze(skull));

  const headMap = bakeSphere(isMobile ? 256 : 512, isMobile ? 128 : 256, (x, y, z, out) => {
    plumageTo(out, NAVY, x, y, z);
    if (z > 0.1) return out;
    const ax = Math.abs(x);
    // Heart mask: a lobe around each eye, blended into round cheeks.
    const lobe = Math.hypot((ax - 0.35) / 0.43, (y - 0.15) / 0.5) - 1;
    const cheek = Math.hypot(x / 0.8, (y + 0.36) / 0.56) - 1;
    const k = 0.16,
      h = clamp(0.5 + (0.5 * (cheek - lobe)) / k, 0, 1);
    const d =
      lerp(cheek, lobe, h) -
      k * h * (1 - h) +
      0.006 * Math.sin(Math.atan2(y, x) * 52);
    mix3To(
      _plumage,
      IVORY,
      BLUSH,
      0.72 * (1 - smooth(0.02, 0.2, Math.hypot(ax - 0.59, (y + 0.25) * 1.25))),
    );
    return mix3To(out, _plumage, out, smooth(-0.02, 0.025, d));
  });
  const skullMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 30, 22).scale(...HEAD),
    downy({ map: headMap }),
  );
  skullMesh.castShadow = skullMesh.receiveShadow = true;
  skull.add(freeze(skullMesh));

  // Downy crest
  const plume = deform(new THREE.SphereGeometry(1, 8, 7), (v) => {
    const h = (v.y + 1) / 2,
      w = 0.03 * (1 - 0.45 * h);
    v.set(v.x * w, h * 0.115, v.z * w + h * h * 0.06);
  });
  const crest = new THREE.Mesh(
    mergeParts([
      part(plume, 0x1d2b50, [0, 0.365, 0], [1.15, 1, 1], [0.05, 0, 0]),
      part(plume, 0x1d2b50, [0.022, 0.362, 0.012], [1, 0.8, 1], [0.2, 0, -0.5]),
      part(
        plume,
        0x1d2b50,
        [-0.022, 0.362, 0.012],
        [1, 0.74, 1],
        [0.2, 0, 0.5],
      ),
    ]),
    downy({ vertexColors: true }),
  );
  crest.castShadow = false;
  skull.add(freeze(crest));

  // Eyes: glossy, with a warm iris glow and two unlit catchlights.
  const ink = [0.015, 0.018, 0.035],
    amberLo = hex(0x2a1410),
    amberHi = hex(0xb8652a);
  const eyeMap = bakeSphere(isMobile ? 64 : 128, isMobile ? 32 : 64, (x, y, z, out) => {
    if (z < 0) return ink;
    const iris =
      (1 - smooth(0.72, 0.82, Math.hypot(x, y))) *
      smooth(0.44, 0.52, Math.hypot(x, y - 0.06));
    mix3To(_plumage, amberLo, amberHi, smooth(-0.15, 0.7, -y));
    return mix3To(out, ink, _plumage, iris);
  });
  const eyeMat = isMobile
    ? matcapGlossMaterial(
        { map: eyeMap, matcap: createMatcaps().vinyl },
        {
          specBias: 0.62,
          specGain: 1.5,
          key: "rider-mc-eye",
        },
      )
    : new THREE.MeshStandardMaterial({
        map: eyeMap,
        roughness: 0.05,
        metalness: 0.08,
        envMapIntensity: 2.25,
      });
  const eyeGeo = new THREE.SphereGeometry(1, 16, 12).scale(0.098, 0.124, 0.05);
  const dot = new THREE.SphereGeometry(1, 8, 6);
  const glintGeo = mergeParts([
    part(
      dot,
      0xffffff,
      [-0.03, 0.05, 0.039],
      [0.031, 0.036, 0.012],
      [-0.3, -0.25, 0],
    ),
    part(dot, 0xffffff, [0.034, -0.042, 0.044], [0.014, 0.016, 0.006]),
  ]);
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const browMat = new THREE.MeshStandardMaterial({
    color: 0x1d2949,
    roughness: 0.7,
  });
  const browGeo = deform(
    new THREE.CapsuleGeometry(0.011, 0.062, 4, 8).rotateZ(Math.PI / 2),
    (v) => {
      v.y -= v.x * v.x * 7;
    },
  );
  const eyes = [],
    brows = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.copy(onHead(s * 0.345, 0.1)).multiplyScalar(0.975);
    eye.lookAt(eye.position.x * 1.7, eye.position.y * 1.6, eye.position.z * 3);
    eye.add(
      freeze(new THREE.Mesh(eyeGeo, eyeMat)),
      freeze(new THREE.Mesh(glintGeo, glintMat)),
    );
    skull.add(eye);
    eyes.push(eye);
    const brow = new THREE.Mesh(browGeo, browMat);
    brow.position.copy(onHead(s * 0.33, 0.51)).multiplyScalar(1.004);
    brow.lookAt(brow.position.clone().multiplyScalar(2));
    skull.add(brow);
    brows.push({
      mesh: brow,
      y: brow.position.y,
      q: brow.quaternion.clone(),
      s,
    });
  }

  // Beak: plump upper bill over a hinged jaw with a tongue.
  const beak = new THREE.Group();
  beak.position.copy(onHead(0, -0.17)).multiplyScalar(0.95);
  skull.add(freeze(beak));
  const bill = (w, h, l, droop) =>
    deform(new THREE.SphereGeometry(1, 14, 10), (v) => {
      const f = smooth(-0.1, 1, -v.z);
      v.set(
        v.x * w * (1 - 0.62 * f),
        v.y * h * (1 - 0.45 * f) - droop * f,
        v.z * l,
      );
    });
  const beakMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    envMapIntensity: 1.3,
  });
  const upper = new THREE.Mesh(
    mergeParts([
      part(bill(0.108, 0.056, 0.135, 0.022), 0xff8a12, [0, 0.014, 0]),
    ]),
    beakMat,
  );
  upper.castShadow = false;
  const jaw = new THREE.Mesh(
    mergeParts([
      part(bill(0.088, 0.034, 0.105, 0.004), 0xf06a08, [0, -0.012, -0.004]),
      part(bill(0.066, 0.02, 0.078, 0), 0xd8364a, [0, 0.009, -0.008]),
    ]),
    beakMat,
  );
  beak.add(freeze(upper), jaw);

  // Feet: seated, soles forward and toes up, resting on the tube.
  const ball = new THREE.SphereGeometry(1, 12, 8);
  const footGeo = mergeParts([
    part(ball, 0xff8412, [0, 0, 0.11], [0.062, 0.058, 0.15]),
    part(ball, 0xff8a14, [0, 0.03, 0], [0.105, 0.105, 0.046]),
    part(ball, 0xff8a14, [-0.075, 0.105, 0], [0.043, 0.07, 0.04], [0, 0, 0.38]),
    part(ball, 0xff8a14, [0, 0.125, 0], [0.045, 0.078, 0.042]),
    part(ball, 0xff8a14, [0.075, 0.105, 0], [0.043, 0.07, 0.04], [0, 0, -0.38]),
    part(ball, 0xffb45c, [0, 0.022, -0.026], [0.066, 0.058, 0.027]),
  ]);
  const footMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    envMapIntensity: 1.1,
  });
  const feet = [-1, 1].map((s) => {
    const f = new THREE.Mesh(footGeo, footMat);
    f.position.set(s * 0.205, 0.535, -0.545);
    f.castShadow = false;
    f.receiveShadow = true;
    root.add(f);
    return f;
  });

  // Flippers: hang along -Y from the shoulder; +Z rotation lifts them outward.
  const flipGeo = deform(new THREE.SphereGeometry(1, 14, 14), (v) => {
    const f = (1 - v.y) / 2; // 0 shoulder, 1 tip
    const w = 0.135 * (1 - 0.35 * smooth(0.45, 1, f));
    v.set(
      v.x * 0.05 * (1 - 0.35 * f) + 0.09 * f * f,
      0.05 - f * 0.56,
      v.z * w + 0.035 * f * f,
    );
  });
  {
    // paler underside
    const N = flipGeo.attributes.normal,
      c = [];
    const top = new THREE.Color(0x17223f),
      under = new THREE.Color(0x9fb0d0),
      t = new THREE.Color();
    for (let i = 0; i < N.count; i++) {
      t.copy(top).lerp(under, smooth(0.45, 0.85, -N.getX(i)) * 0.75);
      c.push(t.r, t.g, t.b);
    }
    flipGeo.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  }
  const flipMat = downy({ vertexColors: true });
  const flippers = [-1, 1].map((s) => {
    const mirror = new THREE.Group();
    mirror.scale.x = s;
    mirror.position.set(s * 0.335, 0.79, 0);
    const f = new THREE.Mesh(flipGeo, flipMat);
    f.castShadow = false;
    f.receiveShadow = true;
    mirror.add(f);
    root.add(freeze(mirror));
    return f;
  });

  // Scarf: two overlapping plump wraps, a knot, two tails.
  const knit = rimMaterial(
    {
      ...knitTextures(),
      bumpScale: 2.2,
      roughness: 0.86,
      envMapIntensity: 0.85,
    },
    0xffe4df,
    0.22,
    2.2,
    "rider-rim-knit",
  );
  const wrap = (R, r, h, tilt, off) =>
    closedSurface(44, 10, (u, v, o) => {
      const a = u * TAU,
        b = v * TAU;
      const lump =
        1 + 0.05 * Math.sin(a * 5 + off) + 0.03 * Math.sin(a * 9 + off * 2);
      const rr = R + r * lump * Math.cos(b);
      o.set(
        Math.cos(a) * rr,
        h * lump * Math.sin(b) + Math.sin(a + off) * tilt,
        Math.sin(a) * rr * 0.96,
      );
    });
  const stitch = (g, rows, cols) => {
    const U = g.attributes.uv;
    for (let i = 0; i < U.count; i++)
      U.setXY(i, U.getY(i) * cols, U.getX(i) * rows);
    return g;
  };
  const scarf = new THREE.Group();
  root.add(scarf);
  const knitMesh = (g, rows, cols) => {
    const m = new THREE.Mesh(stitch(g, rows, cols), knit);
    m.castShadow = false;
    m.receiveShadow = true;
    scarf.add(m);
    return m;
  };
  const wrapLo = knitMesh(wrap(0.335, 0.098, 0.082, 0.018, 0.4), 40, 10);
  wrapLo.position.y = -0.036;
  freeze(wrapLo);
  const wrapHi = knitMesh(wrap(0.318, 0.088, 0.07, 0.022, 2.6), 40, 10);
  wrapHi.position.y = 0.052;
  freeze(wrapHi);
  const knotAt = new THREE.Vector3(0.27, 0, 0.325);
  const knot = knitMesh(
    closedSurface(14, 8, (u, v, o) => {
      const a = u * TAU,
        b = v * TAU,
        r = 0.045 + 0.055 * Math.cos(b);
      o.set(Math.cos(a) * r, Math.sin(a) * r * 1.1, -0.062 * Math.sin(b));
    }),
    10,
    6,
  );
  knot.position.copy(knotAt);
  knot.rotation.y = 0.7;
  freeze(knot);
  const tails = [
    createTail(knit, 0.72, 0.088, 0),
    createTail(knit, 0.56, 0.08, 1.9),
  ];
  scarf.add(tails[0].mesh, tails[1].mesh);

  return {
    root,
    body,
    head,
    eyes,
    brows,
    jaw,
    feet,
    flippers,
    scarf,
    knit,
    skull,
    crest,
    tails,
    knotAt,
    rump,
  };
}

/* ---------- public API ---------- */

export function createRider() {
  const group = new THREE.Group();
  group.name = "PowderRushRider";
  const tube = createTube();
  const p = createPenguin();
  group.add(tube, p.root);
  const vinyl = tube.children[0].material;
  const wardrobe = [{ map: vinyl.map, yarn: p.knit.map }];
  const rimTint = new THREE.Color();
  const rimWhite = new THREE.Color(0xffffff);
  let hat;
  function wear(id) {
    if (hat) p.skull.remove(hat);
    const entry = (wardrobe[id] ??= {
      map: jacket(id),
      yarn: knitTextures(id).map,
      hat: (() => {
        const h = millinery(id, part, mergeParts);
        return h ? freeze(h) : h;
      })(),
    });
    vinyl.map = entry.map;
    if (vinyl.userData.rimUniform) {
      rimTint
        .set(kits[id].tube[2])
        .lerp(rimWhite, 0.25)
        .multiplyScalar(vinyl.userData.rimStrength);
      vinyl.userData.rimUniform.value.copy(rimTint);
    }
    p.knit.map = entry.yarn;
    p.crest.visible = !id || id === 2;
    hat = entry.hat;
    if (hat) p.skull.add(hat);
  }

  // Smoothed state
  let steer = 0,
    air = 0,
    menu = 1,
    lag = 0,
    blink = 0,
    nextBlink = 1.6,
    squash = 0,
    squashV = 0,
    wind = 0;
  let started = false;
  const flow = new THREE.Vector3(),
    hint = new THREE.Vector3(),
    root = new THREE.Vector3();
  const twist = new THREE.Quaternion(),
    zAxis = new THREE.Vector3(0, 0, 1);

  function bounce(impulse = 0.7) {
    squashV -= clamp(impulse, -2.5, 2.5) * 1.45;
  }

  function update(
    t,
    dt,
    steerIn = 0,
    airIn = 0,
    menuIn = false,
    crashIn = 0,
  ) {
    dt = clamp(dt || 0, 0, 0.05);
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    const airGoal = clamp(airIn, 0, 1),
      menuGoal = menuIn ? 1 : 0,
      wipe = clamp(crashIn, 0, 1);
    if (!started) {
      started = true;
      menu = menuGoal;
      air = airGoal;
    }
    const oldAir = air;
    steer += (clamp(steerIn, -1, 1) - steer) * ease(11);
    lag += (steer - lag) * ease(4.5);
    air += (airGoal - air) * ease(12);
    menu += (menuGoal - menu) * ease(6);
    const play = 1 - menu;

    // Jelly spring: stretches on take-off, compresses on landing.
    squashV += (air - oldAir) * 2.1 - (squash * 220 + squashV * 12.5) * dt;
    squash = clamp(squash + squashV * dt, -0.17, 0.17);

    const breathe = Math.sin(t * 2.3);
    const rumble =
      play * (1 - air) * (1 - wipe) * (0.5 + 0.5 * Math.sin(t * 31)) * 0.006;

    // Tube: the lift keeps its lower edge on the snow while it banks.
    const bank = -steer * 0.1 * play + wipe * Math.sin(t * 22) * 0.24;
    tube.rotation.z = bank;
    tube.position.y = Math.abs(Math.sin(bank)) * 0.56 + rumble;
    tube.scale.set(1 - squash * 0.42, 1 + squash, 1 - squash * 0.42);

    // Whole-body lean, a little deeper than the tube
    p.root.rotation.set(
      play * (-0.07 + air * 0.13) + wipe * 0.35,
      -steer * 0.12 * play + wipe * Math.sin(t * 16) * 0.4,
      -steer * 0.27 * play +
        menu * Math.sin(t * 1.55) * 0.035 +
        wipe * Math.cos(t * 19) * 0.32,
    );
    p.root.position.set(0, tube.position.y + squash * 0.38 + air * 0.025, 0);
    p.body.scale.set(
      1 - squash * 0.55 + breathe * 0.006,
      1 + squash + breathe * 0.008,
      1 - squash * 0.55 + breathe * 0.008,
    );
    p.rump.rotation.y = Math.sin(t * 5.5) * 0.18 * (0.4 + menu) + lag * 0.3;

    // Head looks through the turn, tilts with curiosity in the menu
    p.head.rotation.set(
      play * (0.05 + air * 0.12) +
        menu * (0.02 + Math.sin(t * 3.1) * 0.018) -
        wipe * 0.28,
      -steer * 0.38 * play +
        menu * Math.sin(t * 0.8) * 0.1 +
        wipe * Math.sin(t * 24) * 0.35,
      (steer * 0.12 + (lag - steer) * 0.2) * play +
        menu * (0.085 + Math.sin(t * 1.55 + 0.6) * 0.055),
    );
    p.head.position.y = HEAD_Y + squash * 0.52 + breathe * 0.004;
    p.scarf.position.y = HEAD_Y + squash * 0.44 + breathe * 0.003;
    p.scarf.rotation.z = p.head.rotation.z * 0.35;

    // Blink, with an occasional double
    nextBlink -= dt;
    if (nextBlink <= 0) {
      blink = 0.17;
      nextBlink =
        Math.sin(t * 91.7) > 0.55 ? 0.3 : 2.2 + (Math.sin(t * 57.3) + 1) * 1.3;
    }
    blink = Math.max(0, blink - dt);
    const lid = wipe > 0.1 ? 0 : Math.sin((Math.PI * blink) / 0.17);
    const wide = 1 + air * 0.09 + wipe * 0.26;
    for (const e of p.eyes)
      e.scale.set(wide * (1 + lid * 0.08), Math.max(0.07, wide * (1 - lid)), 1);
    for (const b of p.brows) {
      b.mesh.position.y =
        b.y +
        air * 0.018 +
        wipe * 0.045 +
        menu * 0.008 * Math.sin(t * 1.55) -
        lid * 0.012;
      // Local X is mirrored here: positive lifts the inner end (hopeful), negative lowers it (focused).
      twist.setFromAxisAngle(
        zAxis,
        b.s *
          (menu * 0.12 +
            air * 0.16 +
            wipe * 0.34 -
            play * (1 - air) * (1 - wipe) * 0.14),
      );
      b.mesh.quaternion.copy(b.q).multiply(twist);
    }
    p.jaw.rotation.x = -(
      0.12 +
      menu * (0.24 + 0.08 * Math.sin(t * 3.1)) +
      air * 0.42 +
      wipe * 0.65
    );

    // Flippers: [left, right]. Left one waves, clear of the scarf tails, in the menu; both bank with the turn in play.
    const flap =
      Math.sin(t * (wipe > 0.1 ? 29 : 17)) * (0.28 * air + 0.55 * wipe);
    const wave =
      2.1 + Math.sin(t * 7.2) * 0.34 * (0.78 + 0.22 * Math.sin(t * 0.7));
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const ride =
        0.98 -
        s * steer * 0.52 +
        air * 0.72 +
        wipe * 0.95 +
        flap +
        Math.sin(t * 9 + i * 1.4) * 0.035 * (1 - air);
      const rest = i ? 0.68 + breathe * 0.06 : wave;
      p.flippers[i].rotation.set(
        lerp(0.16 - air * 0.15 + wipe * 0.3, i ? -0.18 : 0.12, menu),
        lerp(-0.12, i ? 0 : 0.15, menu),
        lerp(ride, rest, menu),
      );
    }

    // Feet: happy alternating wiggle
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1,
        f = p.feet[i];
      f.rotation.x =
        -0.16 +
        Math.sin(t * (wipe > 0.1 ? 22 : 4.2) + s * 1.2) *
          (0.07 * menu + 0.32 * wipe) -
        air * 0.28 +
        rumble * 6;
      f.rotation.z = -s * 0.2 + Math.sin(t * 4.2 + s) * 0.09 * menu;
      f.position.y = 0.535 + air * 0.035 + squash * 0.3;
    }

    // Scarf tails stream back in play and out to the side in the menu. Phase is integrated,
    // so changes in wind speed never make the wave jump.
    wind += dt * lerp(11 + air * 4 + wipe * 9, 4.4, menu);
    for (let i = 0; i < 2; i++) {
      flow.set(
        lerp(0.2 - i * 0.42 - lag * 0.7, 1, menu),
        lerp(0.34 + air * 0.25 - i * 0.16, 0.16 - i * 0.42, menu),
        lerp(1, 0.3, menu),
      );
      hint.set(lerp(1, -0.15, menu), lerp(0.25, 1, menu), 0);
      root.copy(p.knotAt);
      root.x -= i * 0.035;
      root.y -= i * 0.02;
      p.tails[i].flutter(
        root,
        flow,
        hint,
        wind,
        lerp(0.42 + wipe * 0.35, 0.36, menu),
      );
    }
  }

  update(0, 0, 0, 0, true); // valid pose before the first frame
  started = false;
  return { group, update, wear, bounce };
}
