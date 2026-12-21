// Powder Rush: legendary pickups and the transformations they grant.
// Fully procedural. Rider sits at (x, y, 0) facing -Z. No lights are added, so no
// scene-wide shader recompiles happen when a legend starts or ends.
import * as T from "three";

const TAU = Math.PI * 2,
  { clamp, lerp } = T.MathUtils,
  sin = Math.sin,
  cos = Math.cos;
const freeze = (o) => {
  o.updateMatrix();
  o.matrixAutoUpdate = false;
  return o;
};
const RAINBOW = [0xff2f4e, 0xff8a1c, 0xffd91f, 0x2fd65a, 0x18c3ff, 0x3d5bff, 0xb03dff];
const AURA = [0xff4a26, 0xffb300, 0x00a9c9, 0x7a4dff, 0x9a35ff, 0x5a18d8, 0xe03fb4, 0xff4fa3];
const rnd = (n) => {
  const v = sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

/* ---------- textures (data based, no canvas) ---------- */

function texture(size, fn, repeat) {
  const d = new Uint8Array(size * size * 4);
  for (let j = 0, k = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const [c, a] = fn((i + 0.5) / size, (j + 0.5) / size);
      d[k++] = d[k++] = d[k++] = clamp(c, 0, 1) * 255;
      d[k++] = clamp(a, 0, 1) * 255;
    }
  const m = new T.DataTexture(d, size, size);
  m.magFilter = T.LinearFilter;
  m.minFilter = T.LinearMipmapLinearFilter;
  m.generateMipmaps = true;
  if (repeat) m.wrapS = m.wrapT = T.RepeatWrapping;
  m.needsUpdate = true;
  return m;
}
// Two rows of overlapping scales per tile.
const scaleShade = (u, v) => {
  let best = 0.55;
  for (let row = 2; row >= -1; row--) {
    const cy = row * 0.5,
      off = row & 1 ? 0.5 : 0;
    for (let c = -1; c <= 1; c++) {
      const d = Math.hypot(u - (c + off + 0.5), (v - cy) * 1.05);
      if (d < 0.56 && v >= cy) best = d > 0.48 ? 0.5 : 0.78 + 0.32 * (0.56 - d);
    }
  }
  return best;
};

/* ---------- geometry ---------- */

const _q = new T.Quaternion(),
  _e = new T.Euler(),
  _a = new T.Vector3(),
  _b = new T.Vector3(),
  _c = new T.Vector3(),
  _s = new T.Vector3(),
  _m = new T.Matrix4(),
  UP = new T.Vector3(0, 1, 0);

// color2 paints a gradient along the primitive's own Y axis.
function part(geo, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0], color2 = color) {
  return {
    geo,
    a: new T.Color(color),
    b: new T.Color(color2),
    m: new T.Matrix4().compose(
      new T.Vector3(...p),
      new T.Quaternion().setFromEuler(new T.Euler(...r)),
      new T.Vector3(...s),
    ),
  };
}
function bone(a, b, r1, r2, color, color2 = color) {
  const A = new T.Vector3(...a),
    d = new T.Vector3(...b).sub(A),
    len = d.length();
  const o = part(new T.CylinderGeometry(r2, r1, len, 6), color, [0, 0, 0], [1, 1, 1], [0, 0, 0], color2);
  o.m.compose(
    A.addScaledVector(d, 0.5),
    new T.Quaternion().setFromUnitVectors(UP, d.normalize()),
    new T.Vector3(1, 1, 1),
  );
  return o;
}
// Horn or claw: a tapered chain through a list of points.
const horn = (pts, r, a, b) =>
  pts.slice(1).map((p, i) => {
    const n = pts.length - 1;
    return bone(pts[i], p, r * (1 - i / n) + 0.004, r * (1 - (i + 1) / n) + 0.004, a, b);
  });
function buffer(pos, nor, col, idx, size = 3) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  if (nor) g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, size));
  g.setIndex(idx);
  return g;
}
// Merge coloured primitives into one geometry, hence one draw call.
function bake(parts) {
  const pos = [],
    nor = [],
    col = [],
    idx = [],
    c = new T.Color();
  for (const { geo, a, b, m } of parts.flat(3)) {
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox,
      src = geo.attributes.position,
      g = geo.clone().applyMatrix4(m),
      base = pos.length / 3;
    for (const n of g.attributes.position.array) pos.push(n);
    for (const n of g.attributes.normal.array) nor.push(n);
    for (let i = 0; i < src.count; i++) {
      c.copy(a).lerp(b, (src.getY(i) - min.y) / Math.max(1e-5, max.y - min.y));
      col.push(c.r, c.g, c.b);
      if (!g.index) idx.push(base + i);
    }
    if (g.index) for (const n of g.index.array) idx.push(base + n);
  }
  return buffer(pos, nor, col, idx);
}
// fn(u, v) -> [x, y, z, colour mix]
function sheet(nu, nv, fn, c1, c2) {
  const pos = [],
    col = [],
    idx = [],
    A = new T.Color(c1),
    B = new T.Color(c2),
    c = new T.Color();
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const p = fn(i / nu, j / nv);
      pos.push(p[0], p[1], p[2]);
      c.copy(A).lerp(B, clamp(p[3], 0, 1));
      col.push(c.r, c.g, c.b);
      if (i < nu && j < nv) {
        const q = i * (nv + 1) + j,
          r = q + nv + 1;
        idx.push(q, q + 1, r, r, q + 1, r + 1);
      }
    }
  const g = buffer(pos, null, col, idx);
  g.computeVertexNormals();
  return g;
}

const ball = new T.SphereGeometry(1, 7, 5),
  gemGeo = new T.OctahedronGeometry(1),
  cone = new T.ConeGeometry(1, 1, 5),
  box = new T.BoxGeometry(1, 1, 1);
const ring = (r, w, seg = 20) => new T.TorusGeometry(r, w, 4, Math.min(seg, 18));
const FLAT = [Math.PI / 2, 0, 0],
  ONE = [1, 1, 1],
  NONE = [0, 0, 0];

/* ---------- materials ---------- */

// Vertex-coloured standard material with self light and a fresnel rim. This keeps
// colours rich on bright snow as well as in the night worlds.
function lit(self, rim, power, params = {}) {
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.12,
    ...params,
  });
  const uSelf = { value: self },
    uRim = { value: new T.Color(rim).multiplyScalar(power) };
  m.customProgramCacheKey = () => "legends-lit-v1";
  m.onBeforeCompile = (s) => {
    s.uniforms.uSelf = uSelf;
    s.uniforms.uRim = uRim;
    s.fragmentShader =
      "uniform float uSelf;\nuniform vec3 uRim;\n" +
      s.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * uSelf + uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);`,
      );
  };
  return m;
}

// Glass shell: visible only at grazing angles, so the rider stays clear.
function shellMaterial(color, power, alpha) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uC: { value: new T.Color(color) },
      uP: { value: power },
      uA: { value: alpha },
    },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz);
        gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 uC; uniform float uP; uniform float uA; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uP);
        float g = pow(max(0.0, dot(normalize(vN), normalize(vec3(-0.45, 0.75, 0.5)))), 40.0);
        gl_FragColor = vec4(mix(uC, vec3(1.0), min(1.0, g + f * 0.35)), clamp(f * uA + g * 0.7, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
function discMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec2 vP;
      void main(){ float r = length(vP), a = atan(vP.y, vP.x), k = (r - 0.4) / 0.6;
        float w = a * 2.0 + 7.0 / (r + 0.12) + uT * 5.0;
        float s = 0.55 + 0.3 * sin(w) + 0.22 * sin(w * 3.0 + r * 34.0) + 0.12 * sin(r * 90.0);
        vec3 c = mix(vec3(1.0, 0.86, 0.5), vec3(1.0, 0.3, 0.12), smoothstep(0.0, 0.35, k));
        c = mix(c, vec3(0.36, 0.06, 0.95), smoothstep(0.25, 0.9, k));
        float e = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.45, 1.0, k));
        gl_FragColor = vec4(c * (0.8 + s * 0.9), clamp(e * (0.45 + s), 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/* ---------- dynamic soft ribbons ---------- */

// n ribbons of seg segments, soft at both edges with a bright core.
// paint(i, k) -> [edge colour, core colour, alpha]
function ribbons(n, seg, paint) {
  const count = n * (seg + 1) * 5,
    col = [],
    idx = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= seg; j++) {
      const [c1, c2, a] = paint(i, j / seg),
        A = new T.Color(c1),
        B = new T.Color(c2),
        q = (i * (seg + 1) + j) * 5;
      for (let k = 0; k < 5; k++) {
        const c = k === 2 ? B : A;
        col.push(c.r, c.g, c.b, k % 4 ? Math.max(0, a) : 0);
        if (k < 4 && j < seg) idx.push(q + k, q + k + 1, q + k + 5, q + k + 5, q + k + 1, q + k + 6);
      }
    }
  const g = buffer(new Float32Array(count * 3), null, col, idx, 4),
    P = g.attributes.position;
  P.setUsage(T.DynamicDrawUsage);
  const mesh = freeze(
    new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  );
  mesh.frustumCulled = false;
  return {
    mesh,
    // centre point plus half-width vector
    set(i, j, x, y, z, wx, wy, wz) {
      let o = (i * (seg + 1) + j) * 15;
      for (let k = -2; k <= 2; k++) {
        const f = Math.abs(k) === 2 ? k / 2 : k * 0.36;
        P.array[o++] = x + wx * f;
        P.array[o++] = y + wy * f;
        P.array[o++] = z + wz * f;
      }
    },
    done() {
      P.needsUpdate = true;
    },
  };
}

/* ---------- shared builders ---------- */

const WRIST = 1.55;
// Two hinged panels. The seam lies on the outer hinge, so the skin never tears.
function membraneWing(c1, c2, boneA, boneB, skin, solid) {
  const fingers = 4,
    spread = (u) => lerp(Math.PI / 2, -0.12, u);
  const inner = sheet(
      7,
      4,
      (u, v) => {
        const z0 = lerp(-0.25, -0.85, u),
          z1 = lerp(1.05, 0.95, u) - 0.24 * sin(Math.PI * u);
        return [u * WRIST, sin(Math.PI * u) * sin(Math.PI * v) * 0.16, lerp(z0, z1, v), v * 0.75];
      },
      c1,
      c2,
    ),
    outer = sheet(
      16,
      4,
      (u, v) => {
        const f = (u * fingers) % 1,
          a = spread(u),
          R = lerp(1.8, 2.55, u) * (1 - 0.2 * sin(Math.PI * f)) * v;
        return [cos(a) * R, sin(Math.PI * f) * 0.13 * v, -0.85 + sin(a) * R, v * 0.9];
      },
      c1,
      c2,
    );
  const armBones = bake([
      bone([0, 0.02, -0.2], [0.75, 0.05, -0.72], 0.13, 0.085, boneA),
      bone([0.75, 0.05, -0.72], [WRIST, 0.02, -0.85], 0.085, 0.07, boneA),
      part(ball, boneA, [0.75, 0.05, -0.72], [0.1, 0.1, 0.1]),
    ]),
    f = [
      part(ball, boneB, [0, 0.02, -0.85], [0.1, 0.1, 0.1]),
      horn([[0, 0.05, -0.85], [0.03, 0.14, -1.05], [0.12, 0.14, -1.22]], 0.055, boneB),
    ];
  for (let i = 0; i <= fingers; i++) {
    const a = spread(i / fingers),
      R = lerp(1.8, 2.55, i / fingers) * 1.02;
    f.push(bone([0, 0.015, -0.85], [cos(a) * R, 0.015, -0.85 + sin(a) * R], i === fingers ? 0.06 : 0.038, 0.012, boneA, boneB));
  }
  const fingerBones = bake(f);
  return (offset) => {
    const group = new T.Group(),
      joints = [];
    for (const side of [1, -1]) {
      const flip = new T.Group(),
        a = new T.Group(),
        b = new T.Group();
      flip.scale.x = side;
      a.position.set(...offset);
      b.position.x = WRIST;
      a.add(freeze(new T.Mesh(inner, skin)), freeze(new T.Mesh(armBones, solid)), b);
      b.add(freeze(new T.Mesh(outer, skin)), freeze(new T.Mesh(fingerBones, solid)));
      flip.add(a);
      group.add(freeze(flip));
      joints.push([a, b]);
    }
    return {
      group,
      flap(t, amp = 1, lift = 0) {
        for (const [a, b] of joints) {
          a.rotation.z = lift + 0.08 + 0.36 * amp * sin(t);
          b.rotation.z = -0.12 + 0.46 * amp * sin(t - 1.05);
          a.rotation.y = 0.07 * amp * cos(t);
        }
      },
    };
  };
}

function featherGeo(c1, c2, width) {
  return sheet(
    5,
    2,
    (u, v) => {
      const side = v * 2 - 1,
        w = width * Math.pow(sin(Math.PI * Math.min(1, 0.06 + u * 0.93)), 0.55) * (0.72 + 0.28 * u);
      return [
        side * w + 0.09 * u * u,
        u,
        0.035 * (1 - side * side) + 0.07 * u * u,
        u * 1.15 - 0.12 + Math.abs(side) * 0.12,
      ];
    },
    c1,
    c2,
  );
}
// Layered bird wing; both sides share one instance buffer.
function featherWings(c1, c2, tints, mat) {
  const list = [];
  [[14, 1, 0], [12, 0.6, 0.045], [9, 0.36, 0.085]].forEach(([n, len, z], layer) => {
    for (let i = 0; i < n; i++) list.push({ w: i / (n - 1), len, z: z + i * 0.003, layer });
  });
  const g = featherGeo(c1, c2, 0.125),
    group = new T.Group(),
    first = new T.InstancedMesh(g, mat, list.length),
    second = new T.InstancedMesh(g, mat, list.length);
  second.instanceMatrix = first.instanceMatrix;
  first.instanceMatrix.setUsage(T.DynamicDrawUsage);
  list.forEach((f, i) => first.setColorAt(i, new T.Color(tints[f.layer])));
  second.instanceColor = first.instanceColor;
  const mirror = new T.Group();
  mirror.scale.x = -1;
  first.position.x = second.position.x = 0.3;
  mirror.add(freeze(second));
  group.add(freeze(first), freeze(mirror));
  first.frustumCulled = second.frustumCulled = false;
  return {
    group,
    flap(t, amp) {
      const sweep = 0.24 * amp * sin(t);
      for (let i = 0; i < list.length; i++) {
        const { w, len, z, layer } = list[i],
          ax = 0.98 * w,
          ay = 0.5 * sin(w * 2.1),
          lag = 0.3 * amp * sin(t - w * 1.25 - layer * 0.12),
          ang = lerp(-1.12, 0.5, Math.pow(w, 0.85)) + lag;
        _a.set(ax * cos(sweep) - ay * sin(sweep), ax * sin(sweep) + ay * cos(sweep), z);
        _q.setFromEuler(_e.set(0.1 * cos(t - w), 0.12, ang - Math.PI / 2));
        const l = len * lerp(0.7, 1.5, sin(Math.min(1, w * 1.1) * 1.5));
        first.setMatrixAt(i, _m.compose(_a, _q, _s.set(0.65 + l * 0.42, l, 1)));
      }
      first.instanceMatrix.needsUpdate = true;
    },
  };
}

function tridentGeo() {
  const G = 0xffc02e,
    D = 0x0a7f9c,
    parts = [
      bone([0, -0.95, 0], [0, 0.25, 0], 0.045, 0.045, D, 0x19d3d6),
      part(ball, G, [0, -0.97, 0], [0.08, 0.1, 0.08]),
      part(gemGeo, 0x18f0ff, [0, 0.2, 0], [0.14, 0.18, 0.14]),
      bone([0, 0.25, 0], [0, 0.72, 0], 0.045, 0.04, G),
      part(cone, 0xfff0a0, [0, 0.84, 0], [0.12, 0.3, 0.05]),
    ];
  for (const y of [-0.6, -0.25, 0.05]) parts.push(part(ring(0.055, 0.02, 14), G, [0, y, 0], ONE, FLAT));
  for (const d of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 7; i++) {
      const a = (i / 7) * 1.55;
      pts.push([d * 0.4 * sin(a), 0.28 + 0.24 * (1 - cos(a)), 0]);
    }
    for (let i = 0; i < 7; i++) parts.push(bone(pts[i], pts[i + 1], 0.042, 0.042, G));
    parts.push(
      bone([d * 0.4, 0.5, 0], [d * 0.4, 0.66, 0], 0.042, 0.036, G),
      part(cone, 0xfff0a0, [d * 0.4, 0.77, 0], [0.1, 0.26, 0.045]),
      part(cone, 0xfff0a0, [d * 0.3, 0.6, 0], [0.035, 0.14, 0.03], [0, 0, d * 0.7]),
    );
  }
  return bake(parts);
}

function polygon(points, depth, bevel, thick) {
  const s = new T.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  const g = new T.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: thick,
    bevelSegments: 1,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}
const boltShape = polygon(
  [[0.03, 0.5], [-0.23, -0.04], [-0.05, -0.04], [-0.13, -0.5], [0.19, 0.1], [0, 0.1], [0.17, 0.5]],
  0.08,
  0.018,
  0.018,
);
const starGeo = polygon(
  Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * TAU,
      r = i % 2 ? 0.46 : 1;
    return [sin(a) * r, cos(a) * r];
  }),
  0.18,
  0.1,
  0.2,
);

function crownGeo() {
  const G = 0xffb81c,
    parts = [
      part(new T.CylinderGeometry(0.62, 0.55, 0.26, 12, 1, true), 0xe58a08, [0, -0.25, 0], ONE, NONE, G),
      part(new T.CylinderGeometry(0.57, 0.5, 0.26, 12, 1, true), 0x7c2ee0, [0, -0.25, 0]),
      part(ring(0.56, 0.05), 0xffd95a, [0, -0.38, 0], ONE, FLAT),
      part(ring(0.62, 0.045), 0xffd95a, [0, -0.12, 0], ONE, FLAT),
    ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU,
      big = i % 2 === 0,
      h = big ? 1 : 0.62;
    parts.push(
      part(boltShape, G, [sin(a) * 0.63, -0.12 + h * 0.46, cos(a) * 0.63], [0.95 * h, h, 1], [0, a, 0], 0xfff27a),
      part(gemGeo, big ? 0xa53cff : 0x22d8ff, [sin(a) * 0.62, -0.25, cos(a) * 0.62], [0.085, 0.1, 0.06], [0, a, 0]),
    );
  }
  return bake(parts);
}

function mushroomCap() {
  const pts = [];
  for (let i = 16; i >= 0; i--) {
    const a = (i / 16) * Math.PI * 0.56;
    pts.push(new T.Vector2(sin(a) * (1 + 0.06 * sin(a * 3)), cos(a) * 0.72));
  }
  const parts = [
    part(new T.LatheGeometry(pts, 12), 0xf0449f, NONE, ONE, NONE, 0x7a22d6),
    part(new T.CylinderGeometry(0.98, 0.25, 0.16, 12, 1), 0xffb9a0, [0, -0.17, 0], ONE, NONE, 0xffe9c2),
    part(ring(0.985, 0.055), 0xffd35a, [0, -0.11, 0], ONE, FLAT),
  ];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU;
    parts.push(part(box, 0xe98a86, [cos(a) * 0.62, -0.2, sin(a) * 0.62], [0.66, 0.05, 0.022], [0, -a, 0.2]));
  }
  // Raised luminous spots in two rings and one on the crown.
  const spot = (th, ph, r) => {
    const o = part(ball, 0x4dffd2, NONE, ONE, NONE, 0xf4ffb8);
    o.m.compose(
      new T.Vector3(sin(th) * cos(ph), cos(th) * 0.72, sin(th) * sin(ph)),
      new T.Quaternion().setFromUnitVectors(
        UP,
        new T.Vector3(sin(th) * cos(ph), cos(th) * 1.4, sin(th) * sin(ph)).normalize(),
      ),
      new T.Vector3(r, 0.055, r),
    );
    parts.push(o);
  };
  spot(0, 0, 0.24);
  for (let i = 0; i < 6; i++) spot(0.78, (i / 6) * TAU, 0.17);
  for (let i = 0; i < 9; i++) spot(1.24, ((i + 0.5) / 9) * TAU, 0.1);
  return bake(parts);
}

function clockGeo(r) {
  const G = 0xffc648,
    parts = [
      part(ring(r, r * 0.035, 80), G),
      part(ring(r * 0.8, r * 0.014, 80), 0x7a4dff),
      part(ring(r * 0.22, r * 0.02, 32), G),
    ];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU,
      at = [sin(a) * r * 0.9, cos(a) * r * 0.9, 0];
    parts.push(
      i % 5
        ? part(box, 0x8d6bff, at, [r * 0.012, r * 0.04, r * 0.012], [0, 0, -a])
        : part(gemGeo, i % 15 ? 0x31d5ff : 0xb45cff, at, [r * 0.035, r * 0.08, r * 0.035], [0, 0, -a]),
    );
  }
  return bake(parts);
}
const handGeo = (len, w) =>
  bake([
    bone([0, 0, 0], [0, len * 0.7, 0], w, w * 0.6, 0xffb52e),
    part(gemGeo, 0xffe27a, [0, len * 0.8, 0], [w * 2.6, len * 0.22, w]),
    part(ball, 0xffb52e, NONE, [w * 2.2, w * 2.2, w * 1.5]),
  ]);

/* ---------- the dragon ---------- */

function createDragon(mats, wings) {
  const group = new T.Group(),
    N = 58,
    K = 18;
  // z, y, radius from the skull to the tail tip. The back stays under the rider at y = 0.
  const key = [
    [-3.45, 1.42, 0.17],
    [-3.12, 1.22, 0.22],
    [-2.55, 0.52, 0.29],
    [-1.75, -0.16, 0.42],
    [-0.8, -0.52, 0.6],
    [0.3, -0.56, 0.57],
    [1.3, -0.62, 0.41],
    [2.2, -0.78, 0.26],
    [3.1, -0.88, 0.15],
    [4.0, -0.74, 0.045],
  ];
  const curve = new T.CatmullRomCurve3(key.map(([z, y]) => new T.Vector3(0, y, z))),
    rest = [];
  for (let i = 0; i <= N; i++) {
    const p = curve.getPoint(i / N),
      f = (i / N) * (key.length - 1),
      k = Math.min(key.length - 2, Math.floor(f)),
      q = f - k;
    rest.push({ y: p.y, z: p.z, r: lerp(key[k][2], key[k + 1][2], q * q * (3 - 2 * q)) });
  }
  const verts = (N + 1) * (K + 1),
    uv = [],
    col = [],
    idx = [],
    back = new T.Color(0x7d0d3f),
    flank = new T.Color(0xf0263d),
    belly = new T.Color(0xffc24a),
    c = new T.Color();
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= K; j++) {
      const h = sin((j / K) * TAU);
      c.copy(flank).lerp(back, clamp(h * 1.5 - 0.35, 0, 1));
      if (h < -0.3) c.copy(flank).lerp(belly, clamp((-h - 0.3) * 3.5, 0, 1));
      if (h > -0.2 && i % 6 === 0) c.lerp(belly, 0.22);
      col.push(c.r, c.g, c.b);
      uv.push((j / K) * 9, (i / N) * 26);
      if (i < N && j < K) {
        const q = i * (K + 1) + j,
          r = q + K + 1;
        idx.push(q, q + 1, r, r, q + 1, r + 1);
      }
    }
  const g = buffer(new Float32Array(verts * 3), new Float32Array(verts * 3), col, idx);
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  const P = g.attributes.position.setUsage(T.DynamicDrawUsage),
    Q = g.attributes.normal.setUsage(T.DynamicDrawUsage),
    body = freeze(new T.Mesh(g, mats.scales));
  body.frustumCulled = false;

  const slots = rest
      .map((p, i) => i)
      .filter((i) => i > 1 && i < N - 2 && i % 2 === 0 && Math.abs(rest[i].z) > 1.05),
    thorns = freeze(
      new T.InstancedMesh(
        bake([part(cone, 0xffa21f, [0, 0.5, 0], [0.24, 1, 0.42], [0.35, 0, 0], 0xfff0a8)]),
        mats.solid,
        slots.length,
      ),
    );
  thorns.frustumCulled = false;

  const R = 0xef2440,
    D = 0x8c1040,
    G = 0xffb52e,
    W = 0xfff1c4,
    h = [
      part(ball, R, [0, 0.03, -0.1], [0.27, 0.23, 0.32], NONE, D),
      part(ball, R, [0, -0.02, -0.42], [0.18, 0.13, 0.32], [0.08, 0, 0], D),
      part(ball, G, [0, -0.13, -0.32], [0.16, 0.07, 0.34], [0.14, 0, 0]),
      part(cone, G, [0, 0.16, -0.66], [0.05, 0.16, 0.05], [-0.5, 0, 0], W),
      part(ball, D, [0, 0.13, -0.3], [0.07, 0.06, 0.26]),
    ];
  for (const d of [-1, 1]) {
    h.push(
      horn(
        [
          [d * 0.13, 0.17, 0],
          [d * 0.24, 0.34, 0.2],
          [d * 0.33, 0.47, 0.46],
          [d * 0.35, 0.66, 0.66],
          [d * 0.29, 0.82, 0.74],
        ],
        0.085,
        G,
        W,
      ),
      horn([[d * 0.22, 0.02, 0.05], [d * 0.4, 0.05, 0.24], [d * 0.5, 0.13, 0.46]], 0.055, G, W),
      horn([[d * 0.18, -0.12, 0], [d * 0.29, -0.2, 0.2], [d * 0.34, -0.19, 0.38]], 0.045, G, W),
      part(ball, D, [d * 0.16, 0.14, -0.22], [0.09, 0.05, 0.15], [0.2, d * -0.2, 0]),
      part(ball, 0x5cffe4, [d * 0.2, 0.08, -0.23], [0.045, 0.05, 0.07]),
      part(ball, D, [d * 0.09, 0.05, -0.68], [0.05, 0.045, 0.06]),
      // whiskers trailing from the snout
      horn(
        [
          [d * 0.14, -0.04, -0.6],
          [d * 0.36, -0.06, -0.5],
          [d * 0.52, 0.02, -0.26],
          [d * 0.62, 0.03, 0.05],
        ],
        0.02,
        G,
        W,
      ),
    );
    for (let i = 0; i < 3; i++)
      h.push(part(cone, W, [d * 0.12, -0.13, -0.42 - i * 0.1], [0.018, 0.07, 0.018], [Math.PI, 0, 0]));
  }
  const head = new T.Group();
  // Fan-shaped frill behind the jaw
  const frill = sheet(
    16,
    3,
    (u, v) => {
      const a = lerp(-0.5, Math.PI + 0.5, u),
        r = 0.2 + v * 0.3 * (0.75 + 0.25 * Math.abs(cos(u * Math.PI * 4)));
      return [cos(a) * r, 0.02 + sin(a) * r * 0.85, 0.1 + v * 0.26, v];
    },
    0xd31758,
    0xffb12a,
  );
  head.add(freeze(new T.Mesh(bake(h), mats.solid)), freeze(new T.Mesh(frill, mats.skin)));

  // Gold-trimmed saddle and tucked legs
  const kit = [
    part(new T.TorusGeometry(0.62, 0.05, 4, 14), G, [0, -0.02, 0], [1, 1, 0.5], FLAT),
    part(ball, 0x5b1a78, [0, -0.07, 0], [0.6, 0.12, 0.62]),
  ];
  for (const d of [-1, 1])
    for (const z of [-1, 0.95]) {
      kit.push(
        part(ball, R, [d * 0.46, -0.78, z], [0.17, 0.27, 0.32], [0.5, 0, d * 0.25], D),
        bone([d * 0.5, -0.92, z + 0.12], [d * 0.52, -1.06, z + 0.5], 0.1, 0.07, R, D),
        part(ball, D, [d * 0.52, -1.08, z + 0.54], [0.1, 0.07, 0.14]),
      );
      for (const e of [-1, 0, 1])
        kit.push(horn([[d * 0.52 + e * 0.06, -1.08, z + 0.6], [d * 0.52 + e * 0.09, -1.14, z + 0.76]], 0.03, G, W));
    }

  // Flame-shaped tail fan, two crossed blades
  const fan = sheet(
    12,
    4,
    (u, v) => {
      const w =
        0.42 * Math.pow(sin(Math.PI * Math.min(1, u * 0.96 + 0.04)), 0.8) * (1 - 0.25 * Math.abs(sin(u * 9)));
      return [(v * 2 - 1) * w, 0, u * 0.85, u];
    },
    0xd31758,
    0xffc02e,
  );
  const tail = new T.Group(),
    upright = new T.Mesh(fan, mats.skin);
  upright.rotation.z = Math.PI / 2;
  upright.scale.x = 0.6;
  tail.add(freeze(new T.Mesh(fan, mats.skin)), freeze(upright));

  const wing = wings([0.36, -0.2, -0.35]);
  group.add(body, thorns, head, freeze(new T.Mesh(bake(kit), mats.solid)), tail, wing.group);

  const px = new Float32Array(N + 1),
    py = new Float32Array(N + 1);
  return {
    group,
    update(t, lean) {
      const beat = t * 5.2,
        gaze = sin(t * 0.62) * 0.55 + clamp(lean * 0.09, -0.8, 0.8);
      for (let i = 0; i <= N; i++) {
        const z = rest[i].z,
          front = clamp((-z - 0.9) / 2.5, 0, 1),
          rear = clamp((z - 0.8) / 3.2, 0, 1);
        px[i] =
          front * front * gaze +
          sin(t * 3 + z * 1.6) * 0.06 * front +
          rear * rear * (0.75 * sin(t * 2.5 - z * 0.75) - lean * 0.08);
        py[i] = rest[i].y + front * 0.07 * sin(beat - 0.7) + rear * 0.2 * sin(t * 2.1 - z);
      }
      let o = 0,
        n = 0;
      for (let i = 0; i <= N; i++) {
        const a = Math.max(0, i - 1),
          b = Math.min(N, i + 1),
          r = rest[i].r;
        _a.set(px[b] - px[a], py[b] - py[a], rest[b].z - rest[a].z).normalize();
        _b.crossVectors(UP, _a).normalize();
        _c.crossVectors(_a, _b);
        for (let j = 0; j <= K; j++) {
          const w = (j / K) * TAU,
            u = cos(w),
            v = sin(w),
            nx = _b.x * u + _c.x * v,
            ny = _b.y * u + _c.y * v,
            nz = _b.z * u + _c.z * v;
          Q.array[o] = nx;
          P.array[o++] = px[i] + nx * r;
          Q.array[o] = ny;
          P.array[o++] = py[i] + ny * r;
          Q.array[o] = nz;
          P.array[o++] = rest[i].z + nz * r;
        }
        if (slots[n] === i) {
          const k = 0.13 + r * 0.42;
          _q.setFromRotationMatrix(_m.makeBasis(_b, _c, _a));
          _a.set(px[i], py[i], rest[i].z).addScaledVector(_c, r * 0.86);
          thorns.setMatrixAt(n++, _m.compose(_a, _q, _s.set(k, k * 1.15, k)));
        }
      }
      P.needsUpdate = Q.needsUpdate = thorns.instanceMatrix.needsUpdate = true;
      head.position.set(px[0], py[0] + 0.02, rest[0].z - 0.02);
      head.rotation.set(-0.08 + 0.06 * sin(beat - 1), -gaze * 0.45, -gaze * 0.15);
      tail.position.set(px[N], py[N], rest[N].z - 0.08);
      tail.rotation.set(-(py[N] - py[N - 3]) * 2, (px[N] - px[N - 3]) * 3, 0.3 * sin(t * 2.5));
      // Quick down-stroke, slower recovery
      wing.flap(beat + 0.35 * sin(beat), 1, 0.04 + 0.05 * sin(t * 0.9));
    },
  };
}

/* ---------- main ---------- */

export function createLegends(scene) {
  const texs = new Set();
  let glowMap = null,
    sparkMap = null,
    scaleMap = null;
  const getGlowMap = () => {
    if (!glowMap) {
      glowMap = texture(64, (u, v) => [1, Math.pow(clamp(1 - Math.hypot(u - 0.5, v - 0.5) * 2, 0, 1), 1.7)]);
      texs.add(glowMap);
    }
    return glowMap;
  };
  const getSparkMap = () => {
    if (!sparkMap) {
      sparkMap = texture(64, (u, v) => {
        const x = Math.abs(u - 0.5) * 2,
          y = Math.abs(v - 0.5) * 2,
          d = Math.hypot(x, y),
          star = clamp(1 - (Math.sqrt(x) + Math.sqrt(y)) * 0.96, 0, 1) * 4;
        return [1, clamp(star + Math.pow(clamp(1 - d * 1.9, 0, 1), 1.4), 0, 1) * clamp((1 - d) * 5, 0, 1)];
      });
      texs.add(sparkMap);
    }
    return sparkMap;
  };
  const getScaleMap = () => {
    if (!scaleMap) {
      scaleMap = texture(64, (u, v) => [scaleShade(u, v), 1], true);
      scaleMap.anisotropy = 4;
      texs.add(scaleMap);
    }
    return scaleMap;
  };
  const matCache = {};
  const matFactories = {
    solid: () => lit(0.22, 0xffd9b0, 0.35),
    gold: () => lit(0.3, 0xfff0a0, 0.6, { roughness: 0.2, metalness: 0.3, side: T.DoubleSide }),
    gem: () => lit(0.42, 0xffffff, 0.95, { roughness: 0.08 }),
    skin: () => lit(0.34, 0xffc27a, 0.3, { side: T.DoubleSide, transparent: true, opacity: 0.9, roughness: 0.5 }),
    fin: () => lit(0.36, 0xa8fff2, 0.55, { side: T.DoubleSide, transparent: true, opacity: 0.78, roughness: 0.22 }),
    feather: () => lit(0.3, 0xfff6d0, 0.35, { side: T.DoubleSide, roughness: 0.42 }),
    scales: () => lit(0.26, 0xff9a6a, 0.5, { map: getScaleMap(), roughness: 0.3 }),
    dark: () => new T.MeshBasicMaterial({ color: 0x030008 }),
  };
  const mats = {};
  for (const k of Object.keys(matFactories)) {
    Object.defineProperty(mats, k, {
      get() {
        return (matCache[k] ||= matFactories[k]());
      },
      enumerable: true,
    });
  }
  const mesh = (g, m) => new T.Mesh(g, m),
    swarm = (parts, m, n) => {
      const o = freeze(new T.InstancedMesh(bake(parts), m, n));
      o.instanceMatrix.setUsage(T.DynamicDrawUsage);
      o.frustumCulled = false;
      return o;
    },
    ringMat = (color, opacity) =>
      new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
    pale = (hex, k) => new T.Color(hex).lerp(new T.Color(0xffffff), k);
  let _dragonWing = null,
    _seaWing = null,
    _trident = null,
    _crown = null,
    _cap = null,
    _disc = null,
    _discGeo = null;
  const getDragonWing = () =>
    (_dragonWing ||= membraneWing(0xb5124f, 0xff9a24, 0x7d0d3f, 0xffbe4a, mats.skin, mats.solid));
  const getSeaWing = () =>
    (_seaWing ||= membraneWing(0x0869c4, 0x3cf5d8, 0x0a4f8f, 0x9affea, mats.fin, mats.solid));
  const getTrident = () => (_trident ||= tridentGeo());
  const getCrown = () => (_crown ||= crownGeo());
  const getCap = () => (_cap ||= mushroomCap());
  const getDisc = () => (_disc ||= discMaterial());
  const getDiscGeo = () => (_discGeo ||= new T.RingGeometry(0.4, 1, 20, 1));

  /* ----- transformations (built lazily on first use) ----- */
  const root = new T.Group(),
    forms = new Array(10).fill(null);
  scene.add(root);
  const applyShadow = (obj) => {
    obj.traverse((o) => {
      // Only solid opaque hero meshes cast shadows; skip transparent membranes, fins, feathers, and tiny swarms.
      if (
        o.isMesh &&
        !o.isInstancedMesh &&
        ((matCache.solid && o.material === matCache.solid) ||
          (matCache.scales && o.material === matCache.scales) ||
          (matCache.dark && o.material === matCache.dark))
      )
        o.castShadow = true;
    });
  };
  const makeForm = (update, ...objects) => {
    const group = new T.Group();
    group.add(...objects);
    group.visible = false;
    root.add(group);
    applyShadow(group);
    return { group, update, k: 0 };
  };

  const formBuilders = [
  // 0 Dragon
  () => {
    const dragon = createDragon(mats, getDragonWing());
    return makeForm(dragon.update, dragon.group);
  },

  // 1 Golden wings with a halo
  () => {
    const w = featherWings(0xfff0c0, 0xffa60a, [0xffffff, 0xffe9a8, 0xfffbe8], mats.feather),
      halo = mesh(bake([part(ring(0.38, 0.045, 48), 0xffc21f), part(ring(0.46, 0.014, 48), 0xffe88a)]), mats.gold);
    w.group.position.set(0, 0.92, 0.42);
    w.group.scale.setScalar(1.12);
    return makeForm(
      (t, v) => {
        w.flap(t * 4.4, 1);
        w.group.rotation.set(-0.12, 0, -v * 0.02);
        halo.position.set(0, 2.02 + 0.05 * sin(t * 2.2), 0.05);
        halo.rotation.set(Math.PI / 2 - 0.22 + 0.06 * sin(t * 1.7), 0, t);
      },
      w.group,
      halo,
    );
  },

  // 2 Sea fins, triple water vortex and a guiding trident
  () => {
    const fins = getSeaWing()([0.55, 0.2, 0.05]),
      spear = mesh(getTrident(), mats.gem),
      dorsal = mesh(
        sheet(
          12,
          4,
          (u, v) => [0, v * 0.55 * sin(Math.PI * Math.pow(u, 0.7)), 0.5 + u * 1.5 + v * 0.25, v],
          0x0869c4,
          0x3cf5d8,
        ),
        mats.fin,
      ),
      water = ribbons(3, 54, (i, k) => [
        [0x0077d8, 0x00b8c8, 0x2a5cff][i],
        0xd8ffff,
        0.72 * Math.pow(Math.max(0, sin(Math.PI * k)), 0.7),
      ]);
    fins.group.scale.set(0.62, 0.7, 0.78);
    spear.scale.setScalar(0.85);
    return makeForm(
      (t, v) => {
        fins.flap(t * 3.1, 0.75, 0.02);
        dorsal.rotation.y = 0.16 * sin(t * 4.2);
        spear.position.set(1.42 + 0.05 * sin(t * 1.9), 0.75 + 0.09 * sin(t * 2.3), -0.35);
        spear.rotation.set(-1.2, t * 1.6, 0);
        // Helices around the travel axis, widening behind the rider
        for (let i = 0; i < 3; i++)
          for (let j = 0; j <= 54; j++) {
            const k = j / 54,
              r = 1.35 + 0.5 * k + 0.07 * sin(k * 22 - t * 9 + i),
              a = k * 8.2 - t * 5.4 + (i * TAU) / 3,
              w = 0.05 + 0.1 * sin(Math.PI * k);
            water.set(
              i,
              j,
              cos(a) * r - v * 0.12 * k * k,
              0.65 + sin(a) * r * 0.78,
              -1.5 + k * 4.8,
              cos(a) * w * 0.5,
              sin(a) * w * 0.5,
              w,
            );
          }
        water.done();
      },
      fins.group,
      spear,
      dorsal,
      water.mesh,
    );
  },

  // 3 Clockwork aura
  () => {
    const face = new T.Group(),
      hour = mesh(handGeo(1.0, 0.045), mats.gold),
      minute = mesh(handGeo(1.5, 0.032), mats.gold),
      orbit = mesh(clockGeo(1.5), mats.gem),
      shards = swarm([part(gemGeo, 0x6b3dff, NONE, [0.1, 0.26, 0.1], NONE, 0x5cf2ff)], mats.gem, 8),
      pulse = [0, 1, 2].map(() => mesh(ring(1, 0.022, 72), ringMat(0x6a45ff, 0.6)));
    face.add(freeze(mesh(clockGeo(1.95), mats.gem)), hour, minute);
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.06;
    freeze(face);
    orbit.position.y = 0.85;
    for (const p of pulse) {
      p.rotation.x = Math.PI / 2;
      p.position.y = 0.05;
    }
    return makeForm(
      (t) => {
        // Second-hand style ticks with a small overshoot
        const n = Math.floor(t * 2),
          f = Math.min(1, (t * 2 - n) * 4);
        minute.rotation.z = (-(n + f + 0.18 * sin(f * Math.PI)) * TAU) / 12;
        hour.rotation.z = t * 0.9;
        orbit.rotation.set(1.32 + 0.12 * sin(t * 0.8), 0.22 * cos(t * 0.7), -t * 0.55);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + t * 0.9;
          _a.set(cos(a) * 1.72, 0.75 + 0.35 * sin(t * 1.8 + i * 2.2), sin(a) * 1.72);
          shards.setMatrixAt(i, _m.compose(_a, _q.setFromEuler(_e.set(0.2, t * 2 + i, 0.25)), _s.setScalar(1)));
        }
        shards.instanceMatrix.needsUpdate = true;
        pulse.forEach((p, i) => {
          const k = 1 - ((t * 0.55 + i / 3) % 1);
          p.scale.setScalar(0.9 + k * 1.7);
          p.material.opacity = 0.65 * sin(Math.PI * k);
        });
      },
      face,
      orbit,
      shards,
      ...pulse,
    );
  },

  // 4 Thunder crown: bolts are re-struck about 16 times a second
  () => {
    const BOLTS = 8,
      SEG = 9,
      top = mesh(getCrown(), mats.gold),
      arcs = ribbons(BOLTS, SEG, (i) => [i % 3 ? 0x7b20ff : 0x0a8cff, 0xffffd8, 0.95]),
      orbs = freeze(new T.InstancedMesh(ball, new T.MeshBasicMaterial({ color: 0xffe95a }), 4)),
      band = mesh(ring(1.25, 0.03, 72), ringMat(0x8a2bff, 0.75)),
      band2 = mesh(ring(1.42, 0.016, 72), ringMat(0xffc400, 0.8));
    orbs.frustumCulled = false;
    top.scale.setScalar(0.62);
    band.position.y = 0.35;
    band2.position.y = 0.95;
    let last = -1;
    const strike = (i, ax, ay, az, bx, by, bz, seed, width) => {
      const dx = bx - ax,
        dy = by - ay,
        w = Math.hypot(dx, dy) + 1e-3;
      for (let j = 0; j <= SEG; j++) {
        const k = j / SEG,
          e = sin(Math.PI * k),
          q = (width * (0.45 + 0.55 * e)) / w,
          jag = (n) => (rnd(seed + j + n) - 0.5) * 0.52 * e;
        arcs.set(
          i,
          j,
          lerp(ax, bx, k) + jag(0),
          lerp(ay, by, k) + jag(40),
          lerp(az, bz, k) + jag(80),
          -dy * q,
          dx * q,
          0,
        );
      }
    };
    return makeForm(
      (t) => {
        top.position.y = 2.15 + 0.06 * sin(t * 3);
        top.rotation.set(0.08, t * 1.1, 0.05 * sin(t * 2));
        band.rotation.set(Math.PI / 2 + 0.16 * sin(t * 2), 0.14 * cos(t * 2.3), 0);
        band2.rotation.set(Math.PI / 2 - 0.2 * sin(t * 1.7), 0.2 * cos(t * 1.4), 0);
        const step = Math.floor(t * 16);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + t * 1.7;
          _a.set(cos(a) * 1.4, 1 + 0.3 * sin(t * 2.6 + i * 1.7), sin(a) * 1.15);
          orbs.setMatrixAt(i, _m.compose(_a, _q.identity(), _s.setScalar(0.085 + 0.02 * sin(t * 21 + i * 4))));
          if (step === last) continue;
          const seed = (step % 4096) * 9 + i * 131,
            g = a + (rnd(seed) - 0.5) * 1.6;
          strike(i, _a.x, _a.y, _a.z, cos(a) * 0.4, 2, sin(a) * 0.4, seed, 0.07);
          strike(
            i + 4,
            _a.x,
            _a.y,
            _a.z,
            cos(g) * 1.95,
            0.02,
            sin(g) * 1.7,
            seed + 7,
            rnd(seed + 3) > 0.35 ? 0.08 : 0,
          );
        }
        if (step !== last) arcs.done();
        last = step;
        orbs.instanceMatrix.needsUpdate = true;
      },
      top,
      arcs.mesh,
      orbs,
      band,
      band2,
    );
  },

  // 5 Singularity over the rider, gravity rings and infalling rock
  () => {
    const hole = new T.Group(),
      core = mesh(ball, mats.dark),
      halo = mesh(ring(0.37, 0.022, 48), new T.MeshBasicMaterial({ color: 0xffd9a0 })),
      accretion = mesh(getDiscGeo(), getDisc()),
      base = mesh(getDiscGeo(), getDisc()),
      rings = [0x6a1dff, 0xff5a2a, 0x2a2cff, 0xc02aff].map((c) => mesh(ring(1, 0.026, 80), ringMat(c, 0.7))),
      rocks = swarm(
        [part(new T.DodecahedronGeometry(1), 0x3a2466, NONE, [1, 0.8, 0.9], NONE, 0x9a6cff)],
        mats.gem,
        22,
      );
    core.scale.setScalar(0.33);
    accretion.scale.setScalar(0.92);
    halo.rotation.x = -0.32;
    hole.add(freeze(core), freeze(halo), accretion);
    base.scale.setScalar(2.1);
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.05;
    freeze(base);
    return makeForm(
      (t) => {
        hole.position.y = 2.5 + 0.06 * sin(t * 1.6);
        accretion.rotation.set(-1.2 + 0.12 * sin(t * 0.9), 0.24, 0);
        rings.forEach((r, i) => {
          const k = 1 - ((t * 0.42 + i / 4) % 1);
          r.scale.setScalar(0.95 + k * 1.25);
          r.position.y = 0.25 + (1 - k) * 0.85;
          r.rotation.set(Math.PI / 2 + 0.3 * sin(t * 1.1 + i * 1.6), 0.3 * cos(t * 1.3 + i * 2), 0);
          r.material.opacity = 0.85 * sin(Math.PI * k);
        });
        for (let i = 0; i < 22; i++) {
          const k = (t * (0.24 + 0.14 * rnd(i)) + rnd(i + 30)) % 1,
            a = rnd(i + 60) * TAU + t * 1.2 + k * k * 9,
            r = lerp(2.3, 0.3, k * k);
          _a.set(cos(a) * r, 0.1 + 2.35 * k * k + 0.2 * sin(i * 3), sin(a) * r);
          _q.setFromEuler(_e.set(t * 2 + i, t + i * 2, 0));
          _s.setScalar((0.045 + 0.06 * rnd(i + 9)) * Math.min(1, k * 6, (1 - k) * 5));
          rocks.setMatrixAt(i, _m.compose(_a, _q, _s));
        }
        rocks.instanceMatrix.needsUpdate = true;
      },
      hole,
      base,
      ...rings,
      rocks,
    );
  },

  // 6 Mushroom cap with a ring of sprouts
  () => {
    const hat = mesh(getCap(), mats.solid),
      sprouts = swarm(
        [
          part(new T.CylinderGeometry(0.06, 0.1, 0.3, 7), 0xffe3b8, [0, 0.15, 0], ONE, NONE, 0xfff6dc),
          part(
            new T.SphereGeometry(0.2, 10, 5, 0, TAU, 0, Math.PI / 2),
            0xff5fae,
            [0, 0.27, 0],
            [1, 0.9, 1],
            NONE,
            0x7a22d6,
          ),
          part(ball, 0x5cffd6, [0, 0.445, 0.02], [0.07, 0.025, 0.07]),
          part(ball, 0x5cffd6, [0.11, 0.39, 0.08], [0.04, 0.035, 0.04]),
          part(ball, 0x5cffd6, [-0.1, 0.39, 0.1], [0.04, 0.035, 0.04]),
        ],
        mats.solid,
        10,
      ),
      waves = [0, 1].map(() => mesh(ring(1, 0.035, 72), ringMat(0xff3fa8, 0.6)));
    for (const w of waves) {
      w.rotation.x = Math.PI / 2;
      w.position.y = 0.06;
    }
    return makeForm(
      (t, v) => {
        const b = sin(t * 5.4),
          wide = 0.74 * (1 + 0.045 * b);
        hat.position.y = 1.72 + 0.03 * b;
        hat.scale.set(wide, 0.74 * (1 - 0.07 * b), wide);
        hat.rotation.set(0.05 * sin(t * 2.1), t * 0.35, -v * 0.02);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU + t * 0.5,
            g = 0.75 + 0.35 * Math.abs(sin(t * 2.7 + i * 1.3));
          _a.set(cos(a) * 1.35, 0.02, sin(a) * 1.35);
          _q.setFromEuler(_e.set(sin(a) * 0.3, a, -cos(a) * 0.3));
          sprouts.setMatrixAt(i, _m.compose(_a, _q, _s.set(1.1 - g * 0.15, g, 1.1 - g * 0.15)));
        }
        sprouts.instanceMatrix.needsUpdate = true;
        waves.forEach((w, i) => {
          const k = (t * 0.86 + i / 2) % 1;
          w.scale.setScalar(1 + k * 1.3);
          w.material.opacity = 0.7 * (1 - k);
        });
      },
      hat,
      sprouts,
      ...waves,
    );
  },

  // 7 Rainbow comet
  () => {
    const trail = ribbons(7, 26, (i, k) => [
        RAINBOW[i],
        pale(RAINBOW[i], 0.6),
        0.88 * Math.min(1, k * 7) * Math.pow(1 - k, 0.8),
      ]),
      shock = mesh(
        new T.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI * 0.55),
        shellMaterial(0xff4fa3, 2.2, 0.85),
      ),
      stars = swarm([part(starGeo, 0xffffff)], mats.gem, 7);
    for (let i = 0; i < 7; i++) stars.setColorAt(i, new T.Color(RAINBOW[i]));
    shock.rotation.x = -Math.PI / 2;
    shock.position.set(0, 0.72, 0.15);
    return makeForm(
      (t, v) => {
        for (let i = 0; i < 7; i++) {
          const f = (i - 3) / 3;
          for (let j = 0; j <= 26; j++) {
            const k = j / 26;
            trail.set(
              i,
              j,
              f * lerp(0.75, 1.75, k) + 0.12 * k * sin(t * 6 - k * 7 + i * 0.5) - v * 0.13 * k * k,
              0.22 + 0.42 * (1 - f * f) * (1 - k * 0.8) + 0.1 * k * sin(t * 7.3 - k * 9 + i),
              0.35 + k * 4.4,
              0.17 * (1 - k * 0.35),
              f * -0.05,
              0,
            );
          }
          const a = (i / 7) * TAU + t * 2.1;
          _a.set(cos(a) * 1.4, 0.8 + sin(a) * 0.35 * sin(t * 0.8), sin(a) * 1.4);
          stars.setMatrixAt(i, _m.compose(_a, _q.setFromEuler(_e.set(0, t * 3 + i, t)), _s.setScalar(0.12)));
        }
        trail.done();
        stars.instanceMatrix.needsUpdate = true;
        const p = 1 + 0.03 * sin(t * 17);
        shock.scale.set(1.3 * p, 1.65, 1.15 * p);
        shock.material.uniforms.uC.value.setHSL((t * 0.35) % 1, 0.95, 0.55);
      },
      trail.mesh,
      shock,
      stars,
    );
  },

  // 8 Default sky wings
  () => {
    const w = featherWings(0xf4fdff, 0x1c9dff, [0xffffff, 0xcdf1ff, 0xffffff], mats.feather);
    w.group.position.set(0, 0.82, 0.42);
    w.group.scale.setScalar(0.72);
    return makeForm((t, v) => {
      w.flap(t * 3.4, 0.7);
      w.group.rotation.set(-0.1, 0, -v * 0.02);
    }, w.group);
  },

  // 9 Default submersible around the existing tube
  () => {
    const Y = 0xffb21c,
      B = 0x0c8fa8,
      hull = [
        part(ring(0.98, 0.075, 56), Y, [0, 0.3, 0], ONE, FLAT),
        part(ring(1.02, 0.03, 56), B, [0, 0.42, 0], ONE, FLAT),
        bone([0.62, 1.35, 0.35], [0.62, 1.85, 0.35], 0.045, 0.045, Y),
        part(ball, Y, [0.62, 1.86, 0.35], [0.075, 0.075, 0.075]),
        bone([0.62, 1.86, 0.35], [0.62, 1.86, 0.12], 0.06, 0.08, Y),
        part(ball, 0x4df2ff, [0.62, 1.86, 0.1], [0.07, 0.07, 0.03]),
      ],
      blades = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      hull.push(part(ball, 0xfff0b8, [cos(a) * 1.05, 0.31, sin(a) * 1.05], [0.035, 0.035, 0.035]));
    }
    for (const d of [-1, 1])
      hull.push(
        part(ball, Y, [d * 1.12, 0.3, 0.3], [0.17, 0.17, 0.42], NONE, 0xffdc62),
        part(ring(0.17, 0.03, 24), B, [d * 1.12, 0.3, 0.66]),
        part(ball, 0x9ffcff, [d * 1.12, 0.3, -0.08], [0.1, 0.1, 0.07]),
        part(box, B, [d * 1.36, 0.32, 0.35], [0.34, 0.035, 0.26], [0, d * -0.35, d * 0.15]),
      );
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      blades.push(part(ball, 0xffe28a, [cos(a) * 0.09, sin(a) * 0.09, 0], [0.085, 0.035, 0.015], [0.4, 0, a]));
    }
    const blade = bake(blades),
      props = [-1, 1].map((d) => {
        const p = mesh(blade, mats.gold);
        p.position.set(d * 1.12, 0.3, 0.74);
        return p;
      }),
      dome = mesh(
        new T.SphereGeometry(1.04, 10, 6, 0, TAU, 0, Math.PI / 2),
        shellMaterial(0x35d6ff, 2.6, 0.75),
      );
    dome.position.y = 0.36;
    return makeForm(
      (t) => {
        props[0].rotation.z = t * 17;
        props[1].rotation.z = -t * 17;
        const b = 0.012 * sin(t * 3);
        dome.scale.set(1 + b, 1.36 - b, 1 + b);
      },
      freeze(mesh(bake(hull), mats.gold)),
      ...props,
      dome,
    );
  },
  ];
  const ensureForm = (i) => {
    if (i < 0 || i >= formBuilders.length) return null;
    if (!forms[i]) forms[i] = formBuilders[i]();
    return forms[i];
  };

  /* ----- one particle cloud shared by every form (built lazily) ----- */
  const COUNT = 72;
  let dust = null,
    dustPos = null,
    dustCol = null,
    dustSeeds = null,
    dustTones = null;
  const ensureDust = () => {
    if (dust) return dust;
    const dynamic = (size) => new T.BufferAttribute(new Float32Array(COUNT * size), size).setUsage(T.DynamicDrawUsage),
      dustGeo = new T.BufferGeometry();
    dustPos = dynamic(3);
    dustCol = dynamic(4);
    dust = freeze(
      new T.Points(
        dustGeo,
        new T.PointsMaterial({ map: getSparkMap(), size: 0.3, vertexColors: true, transparent: true, depthWrite: false }),
      ),
    );
    dustSeeds = Array.from({ length: COUNT }, (_, i) => [rnd(i + 1), rnd(i + 101), rnd(i + 201), rnd(i + 301)]);
    dustTones = [
      [0xff3a12, 0xffb01a],
      [0xffa800, 0xffe27a],
      [0x00a8e0, 0xa8fff4],
      [0x6a3dff, 0x2fd8ff],
      [0x8a2bff, 0xffd400],
      [0x5a18ff, 0xff6a2a],
      [0xff3fa8, 0x3fffc8],
      RAINBOW,
      [0x2aa8ff, 0xffffff],
      [0x18b8e8, 0xe0ffff],
    ].map((l) => l.map((h) => new T.Color(h)));
    dustGeo.setAttribute("position", dustPos);
    dustGeo.setAttribute("color", dustCol);
    dust.frustumCulled = dust.visible = false;
    root.add(dust);
    return dust;
  };
  function updateDust(id, t, k, v) {
    if (id < 0 || k <= 0.02) {
      if (dust) dust.visible = false;
      return;
    }
    ensureDust();
    dust.visible = true;
    const small = id > 7,
      swirl = id === 3 || id === 4 || id === 5,
      rise = id === 6 || id === 2 || id === 9,
      list = dustTones[id];
    for (let i = 0; i < COUNT; i++) {
      const [a, b, c, d] = dustSeeds[i],
        life = (t * (0.45 + 0.5 * d) + a) % 1;
      let px, py, pz;
      if (swirl) {
        const q = b * TAU + t * (1.2 + c),
          r = id === 5 ? lerp(2.6, 0.4, life) : 1.25 + c * 0.9;
        px = cos(q) * r;
        pz = sin(q) * r;
        py = 0.1 + life * 1.9;
      } else if (rise) {
        const q = b * TAU + life * 1.5,
          r = 1.15 + c * 0.75;
        px = cos(q) * r + 0.08 * sin(t * 4 + i);
        pz = sin(q) * r + life * 1.5;
        py = life * 1.9;
      } else {
        // Slipstream from the wings, body or comet
        const spread = id === 0 ? 3.1 : id === 7 ? 1.5 : 2.1;
        px = (b * 2 - 1) * spread * (small ? 0.6 : 1) - v * 0.1 * life;
        py = (id === 0 ? -0.5 : 0.35) + c * (id === 0 ? 1 : 1.3) + 0.2 * sin(t * 2 + i) * life;
        pz = 0.5 + life * 4;
      }
      dustPos.setXYZ(i, px, py, pz);
      const tone = list[i % list.length],
        alpha = small && i > 25 ? 0 : k * sin(Math.PI * life) * (0.7 + 0.3 * sin(t * 13 + i));
      dustCol.setXYZW(i, tone.r, tone.g, tone.b, alpha);
    }
    dustPos.needsUpdate = dustCol.needsUpdate = true;
  }

  /* ----- pickups (built lazily on first use) ----- */
  const stage = new T.Group(),
    turn = new T.Group(),
    icons = new Array(8).fill(null);
  stage.visible = false;
  stage.add(turn);
  scene.add(stage);
  const makeIcon = (update, ...objects) => {
    const g = new T.Group();
    g.add(...objects);
    g.visible = false;
    turn.add(g);
    return { g, update };
  };
  // Flat emblems sway instead of spinning, so they always read from the front.
  const sway = (g, t) => (g.rotation.y = 0.55 * sin(t * 1.5));

  const iconBuilders = [
  () => {
    // 0 Dragon egg: overlapping jewel scales, a gold claw nest and small live wings
    const profile = (a) => [sin(a) * 0.56 * (1 - 0.17 * cos(a)), cos(a) * 0.74],
      pts = [];
    for (let i = 0; i <= 24; i++) pts.push(new T.Vector2(...profile(Math.PI * (1 - i / 24))));
    const parts = [part(new T.LatheGeometry(pts, 11), 0x8c0f3c, NONE, ONE, NONE, 0xff5a2a)],
      n = new T.Vector3();
    for (let row = 1; row < 11; row++) {
      const a = (row / 11.3) * Math.PI,
        [r, y] = profile(a),
        count = Math.max(4, Math.round(r * 24));
      for (let i = 0; i < count; i++) {
        const w = ((i + (row & 1) / 2) / count) * TAU,
          o = part(gemGeo, [0xff2f4e, 0xff6a2c, 0xd3175c][(i + row) % 3], NONE, ONE, NONE, 0xffb03a);
        n.set(cos(w) * sin(a), cos(a) * 0.75, sin(w) * sin(a)).normalize();
        const down = new T.Vector3(0, -1, 0).addScaledVector(n, n.y).normalize(),
          side = new T.Vector3().crossVectors(down, n);
        o.m
          .makeBasis(side, down, n)
          .scale(new T.Vector3(0.085, 0.125, 0.05))
          .setPosition(cos(w) * r, y, sin(w) * r);
        parts.push(o);
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU,
        at = (r, y) => [cos(a) * r, y, sin(a) * r];
      parts.push(
        horn([at(0.12, -0.84), at(0.42, -0.74), at(0.62, -0.48), at(0.63, -0.2), at(0.55, -0.04)], 0.085, 0xffa51f, 0xfff0b0),
      );
    }
    parts.push(part(ball, 0xffa51f, [0, -0.82, 0], [0.25, 0.09, 0.25]));
    const w = getDragonWing()([1.05, 0.1, 0.2]),
      egg = mesh(bake(parts), mats.gem);
    w.group.rotation.x = 1.15;
    w.group.scale.setScalar(0.36);
    w.group.position.set(0, 0.15, 0.08);
    freeze(w.group);
    return makeIcon(
      (g, t) => {
        w.flap(t * 7, 0.8, 0.25);
        egg.rotation.y = t * 0.8;
        egg.rotation.z = 0.06 * sin(t * 9) * Math.max(0, sin(t * 1.7));
        g.rotation.y = 0.3 * sin(t * 1.3);
      },
      egg,
      w.group,
    );
  },
  () => {
    // 1 Feather: separate barbs on a curved quill
    const parts = [],
      quill = (k) => [0.24 * sin(k * 2.3) - 0.2, -0.95 + k * 1.85, 0];
    for (let i = 0; i < 14; i++)
      parts.push(
        bone(quill(i / 14), quill((i + 1) / 14), 0.045 * (1 - i / 17), 0.045 * (1 - (i + 1) / 17), 0xe58a00, 0xffe27a),
      );
    for (let i = 0; i < 25; i++) {
      const k = 0.24 + (i / 24) * 0.75,
        l = 0.44 * Math.pow(sin(Math.PI * Math.min(1, (k - 0.16) * 1.12)), 0.6) + 0.06,
        [x, y] = quill(k),
        a = 0.75 - k * 0.35;
      for (const d of [-1, 1]) {
        if ((d > 0 && i === 9) || (d < 0 && i === 14)) continue; // natural splits
        parts.push(
          part(
            ball,
            0xff9d00,
            [x + d * sin(a) * l * 0.5, y + cos(a) * l * 0.5, 0.03 * d],
            [0.052, l * 0.58, 0.022],
            [0, 0, -d * a],
            0xfff3b0,
          ),
        );
      }
    }
    const [jx, jy] = quill(0.2);
    parts.push(
      part(gemGeo, 0x18d8ff, [jx, jy, 0.03], [0.1, 0.15, 0.08]),
      part(ring(0.09, 0.025, 20), 0xffc42e, quill(0.12), ONE, FLAT),
    );
    return makeIcon((g, t) => {
      sway(g, t);
      g.rotation.z = -0.28 + 0.1 * sin(t * 2.1);
    }, freeze(mesh(bake(parts), mats.gold)));
  },
  () => {
    // 2 Trident with water coils
    const coil = ribbons(2, 40, (i, k) => [i ? 0x00a8c8 : 0x0a6cff, 0xd8ffff, 0.85 * sin(Math.PI * k)]);
    return makeIcon(
      (g, t) => {
        sway(g, t);
        for (let i = 0; i < 2; i++)
          for (let j = 0; j <= 40; j++) {
            const k = j / 40,
              a = k * 11 - t * 4 + i * Math.PI,
              r = 0.3 + 0.12 * sin(k * 5 + t);
            coil.set(i, j, cos(a) * r, -0.95 + k * 1.25, sin(a) * r, 0, 0.075, 0);
          }
        coil.done();
      },
      freeze(mesh(getTrident(), mats.gem)),
      coil.mesh,
    );
  },
  () => {
    // 3 Time crystal inside a clock ring
    const cut = (top, bottom) => {
        const g = new T.CylinderGeometry(top, bottom, 0.6, 6).toNonIndexed();
        g.computeVertexNormals();
        return g;
      },
      gem = mesh(
        bake([
          part(cut(0, 0.3), 0x6b3dff, [0, 0.3, 0], ONE, NONE, 0x9ffcff),
          part(cut(0.3, 0), 0x2ad8ff, [0, -0.3, 0], ONE, NONE, 0x6b3dff),
          part(ring(0.29, 0.035, 6), 0xffc648, NONE, ONE, FLAT),
        ]),
        mats.gem,
      ),
      face = mesh(clockGeo(0.88), mats.gem),
      h1 = mesh(handGeo(0.5, 0.032), mats.gold),
      h2 = mesh(handGeo(0.74, 0.024), mats.gold);
    face.position.z = h1.position.z = h2.position.z = -0.12;
    freeze(face);
    return makeIcon(
      (g, t) => {
        sway(g, t);
        gem.rotation.y = t * 1.8;
        h1.rotation.z = -t * 0.5;
        h2.rotation.z = -t * 3;
      },
      gem,
      face,
      h1,
      h2,
    );
  },
  () => {
    // 4 Crown with a floating storm bolt
    const c = mesh(getCrown(), mats.gold),
      bolt = mesh(bake([part(boltShape, 0x7a22ff, NONE, [1.1, 1.05, 1.4], NONE, 0x2fe0ff)]), mats.gem);
    c.position.y = -0.3;
    return makeIcon(
      (g, t) => {
        c.rotation.set(0.14, t * 0.9, 0);
        bolt.position.y = 0.55 + 0.05 * sin(t * 4);
        bolt.rotation.y = 0.7 * sin(t * 2.2);
        bolt.scale.setScalar(sin(t * 23) > 0.8 ? 1.12 : 1);
      },
      c,
      bolt,
    );
  },
  () => {
    // 5 Black hole
    const core = mesh(ball, mats.dark),
      halo = mesh(ring(0.5, 0.032, 56), new T.MeshBasicMaterial({ color: 0xffd9a0 })),
      halo2 = mesh(ring(0.62, 0.014, 56), ringMat(0x8a35ff, 0.9)),
      d = mesh(getDiscGeo(), getDisc());
    core.scale.setScalar(0.46);
    freeze(core); freeze(halo);
    d.scale.setScalar(1.25);
    return makeIcon(
      (g, t) => {
        d.rotation.set(-1.12, 0.32 + 0.08 * sin(t), 0);
        halo2.scale.setScalar(1 + 0.05 * sin(t * 5));
      },
      core,
      halo,
      halo2,
      d,
    );
  },
  () => {
    // 6 Mushroom
    const stemLine = [[0.02, -0.9], [0.36, -0.88], [0.4, -0.72], [0.27, -0.4], [0.22, 0], [0.26, 0.2]],
      top = mesh(getCap(), mats.solid),
      stem = mesh(
        bake([
          part(new T.LatheGeometry(stemLine.map((p) => new T.Vector2(...p)), 10), 0xffc98a, NONE, ONE, NONE, 0xfff4d8),
          part(new T.CylinderGeometry(0.24, 0.46, 0.14, 10, 1, true), 0xff9fc4, [0, -0.12, 0], ONE, NONE, 0xffe9c2),
          part(ring(0.45, 0.03, 32), 0xffd35a, [0, -0.19, 0], ONE, FLAT),
        ]),
        mats.feather,
      );
    top.position.y = 0.3;
    return makeIcon(
      (g, t) => {
        const b = sin(t * 4.5);
        g.scale.set(1 + 0.035 * b, 1 - 0.05 * b, 1 + 0.035 * b);
        top.rotation.y = t * 0.8;
      },
      top,
      freeze(stem),
    );
  },
  () => {
    // 7 Comet: faceted star and a sweeping rainbow tail
    const star = mesh(bake([part(starGeo, 0xffa51f, NONE, [0.5, 0.5, 0.6], NONE, 0xfff6a0)]), mats.gem),
      tail = ribbons(7, 22, (i, k) => [RAINBOW[i], pale(RAINBOW[i], 0.45), 0.96 * Math.pow(1 - k, 0.55)]);
    star.position.set(-0.3, -0.38, 0.12);
    return makeIcon(
      (g, t) => {
        g.rotation.y = 0.35 * sin(t * 1.5);
        star.rotation.set(0, 0.4 * sin(t * 2), t * 1.4);
        for (let i = 0; i < 7; i++)
          for (let j = 0; j <= 22; j++) {
            const k = j / 22,
              f = (3 - i) * 0.105 * (1 - 0.3 * k) * 0.72,
              a = 0.62 + k * 0.62;
            tail.set(
              i,
              j,
              -0.3 + 1.25 * k * cos(a - 0.1) - f,
              -0.38 + 1.45 * k * sin(a) + f + 0.06 * k * sin(t * 5 - k * 6),
              -0.02 - 0.12 * k,
              -0.062,
              0.062,
              0,
            );
          }
        tail.done();
      },
      tail.mesh,
      star,
    );
  },
  ];
  const ensureIcon = (i) => {
    if (i < 0 || i >= iconBuilders.length) return null;
    if (!icons[i]) icons[i] = iconBuilders[i]();
    return icons[i];
  };

  // Shared jewelled aura (built lazily when first pickup appears).
  let aura = null,
    hoops = null,
    beads = null,
    tint = null;
  const ensureStage = () => {
    if (aura) return;
    aura = new T.Sprite(
      new T.SpriteMaterial({ map: getGlowMap(), transparent: true, opacity: 0.55, depthWrite: false }),
    );
    hoops = [mesh(ring(1.12, 0.026, 40), ringMat(0xffffff, 0.85)), mesh(ring(1.24, 0.014, 40), ringMat(0xffc42e, 0.9))];
    beads = swarm([part(gemGeo, 0xffffff, NONE, [0.055, 0.1, 0.055])], mats.gem, 10);
    tint = new T.Color();
    aura.renderOrder = -1;
    hoops[0].position.y = hoops[1].position.y = -0.62;
    for (let i = 0; i < 10; i++) beads.setColorAt(i, tint.set(0xffffff));
    stage.add(aura, ...hoops, beads);
  };

  let shown = -1;
  function updateItem(item, t) {
    const id = item ? item.id : -1;
    if (id < 0 || id >= iconBuilders.length) {
      stage.visible = false;
      return;
    }
    ensureStage();
    const ic = ensureIcon(id);
    // Warm up the matching legendary rig lazily when its pickup appears.
    ensureForm(id);
    stage.visible = true;
    if (id !== shown) {
      for (let i = 0; i < icons.length; i++) if (icons[i]) icons[i].g.visible = i === id;
      aura.material.color.set(AURA[id]);
      hoops[0].material.color.set(AURA[id]);
      for (let i = 0; i < 10; i++)
        beads.setColorAt(i, tint.set(id === 7 ? RAINBOW[i % 7] : i % 2 ? 0xffc42e : AURA[id]));
      beads.instanceColor.needsUpdate = true;
      shown = id;
    }
    stage.position.set(item.x, item.y, item.z);
    turn.position.y = 0.09 * sin(t * 2.4);
    ic.update(ic.g, t);
    aura.material.opacity = 0.5 + 0.12 * sin(t * 3.7);
    aura.scale.setScalar(3.2 + 0.25 * sin(t * 2.9));
    hoops[0].rotation.set(Math.PI / 2 + 0.2 * sin(t * 1.2), 0.2 * cos(t * 1.2), 0);
    hoops[1].rotation.set(Math.PI / 2 - 0.24 * sin(t * 1.5), -0.22 * cos(t * 1.1), 0);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + t * 1.3;
      _a.set(cos(a) * 1.18, -0.62 + 0.13 * sin(t * 2.4 + i * 1.9), sin(a) * 1.18);
      beads.setMatrixAt(i, _m.compose(_a, _q.setFromEuler(_e.set(0, t * 3 + i, 0)), _s.setScalar(1)));
    }
    beads.instanceMatrix.needsUpdate = true;
  }

  let lean = 0,
    lastX = null,
    dustId = -1;
  return {
    // size is optional: pass the rider's visual scale so the mushroom cap fits a giant.
    update(s, t, dt, x, y, id, life = 1, item = null, mode = "", size = 1) {
      dt = clamp(dt || 0, 0, 0.1);
      if (dt > 0) {
        const v = lastX === null ? 0 : clamp((x - lastX) / dt, -14, 14);
        lean += (v - lean) * (1 - Math.exp(-dt * 7));
        lastX = x;
      }
      root.position.set(x, y, 0);
      if (_disc) _disc.uniforms.uT.value = t;
      const active = id >= 0 && id < 8 ? id : mode === "sky" ? 8 : mode === "sea" ? 9 : -1;
      if (active >= 0) {
        ensureForm(active);
        dustId = active;
      }
      // Gentle warning pulse during the last fifth
      const warn = active < 8 && life < 0.2 ? 1 - 0.07 * (0.5 + 0.5 * sin(t * 16)) : 1;
      for (let i = 0; i < forms.length; i++) {
        const f = forms[i];
        if (!f) continue;
        const on = i === active;
        f.k += ((on ? 1 : 0) - f.k) * (1 - Math.exp(-dt * (on ? 6.5 : 11)));
        f.group.visible = f.k > 0.015;
        if (!f.group.visible) continue;
        const pop = on ? (1 + 0.55 * sin(Math.PI * f.k)) * warn : 1;
        f.group.scale.setScalar(f.k * pop * (i === 6 ? size : 1));
        f.group.rotation.z = -lean * (i === 0 ? 0.026 : 0.012);
        f.update(t, lean);
      }
      updateDust(dustId, t, dustId < 0 || !forms[dustId] ? 0 : forms[dustId].k, lean);
      updateItem(item, t);
    },
    reset() {
      lean = 0;
      lastX = null;
      dustId = -1;
      shown = -1;
      for (const f of forms) {
        if (!f) continue;
        f.k = 0;
        f.group.visible = false;
      }
      if (dust) dust.visible = false;
      stage.visible = false;
    },
    dispose() {
      const shared = new Set([ball, gemGeo, cone, box]);
      const geos = new Set(),
        matsList = new Set(Object.values(matCache)),
        texsAll = new Set(texs);
      for (const top of [root, stage]) {
        scene.remove(top);
        top.traverse((o) => {
          if (o.geometry && !shared.has(o.geometry)) geos.add(o.geometry);
          if (o.material) {
            for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
              if (!m) continue;
              matsList.add(m);
              if (m.map?.isTexture) texsAll.add(m.map);
            }
          }
        });
      }
      for (const tx of texsAll) tx.dispose();
      for (const m of matsList) m.dispose();
      for (const g of geos) g.dispose();
    },
  };
}
