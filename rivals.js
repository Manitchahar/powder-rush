// Racing AI rival penguins, challenge/PB ghost sled, and 3D celebratory finish gate.
// Matches terrain.js / world.js coordinate contract:
//   Course point (d, lat, y) -> scene (road(d) - road(s) + lat, grade(d) - grade(s) + y, s - d)
//   Surface elevation at (d, lat) is bank(d, lat) above grade(d).
//   Player is at scene (x, bank(s, x) + h, 0), forward is -Z (increasing d).
import * as T from "three";
import {
  road,
  grade,
  bank,
  slope,
  tilt,
  edge,
  path,
  alt,
  wide,
  splits,
  plunge,
  blend,
} from "./terrain.js";

const { sin, cos, abs, max, min, atan, PI } = Math;
const TAU = PI * 2;
const { clamp, lerp } = T.MathUtils;

const RIVAL_COUNT = 3;
const CONFETTI_COUNT = 72;
const PENNANT_COUNT = 12;
const BASE_HALF_W = 5.4;
const GATE_HEIGHT = 5.8;
const GATE_MIN_TARGET = 30;

// Three distinct, bright cartoon racer palettes.
const RIVAL_SPECS = [
  {
    name: "coral",
    tubeMain: 0xff5a5f,
    tubeAlt: 0xff8a7a,
    tubeBand: 0xffe9dc,
    tubeFloor: 0xb82e3b,
    scarf: 0x20e0b2,
    hatKind: 0, // pom beanie
    hatMain: 0xff5a5f,
    hatAccent: 0xfff6e5,
    startD: 11,
    laneBias: -1.45,
    speedOffset: -0.9,
    side: -1,
    weaveFreq: 0.085,
    weavePhase: 0.4,
    bobPhase: 0.0,
  },
  {
    name: "mint",
    tubeMain: 0x16c99b,
    tubeAlt: 0x62f5cd,
    tubeBand: 0xecfff9,
    tubeFloor: 0x0c7a62,
    scarf: 0xff6b57,
    hatKind: 1, // racing goggles
    hatMain: 0x102840,
    hatAccent: 0x52f2ff,
    startD: 22,
    laneBias: 1.5,
    speedOffset: -0.15,
    side: 1,
    weaveFreq: 0.072,
    weavePhase: 2.2,
    bobPhase: 2.1,
  },
  {
    name: "gold",
    tubeMain: 0xffb71b,
    tubeAlt: 0xffe164,
    tubeBand: 0xfff9e6,
    tubeFloor: 0xb86e00,
    scarf: 0x3b9eff,
    hatKind: 2, // mini finned racer helmet
    hatMain: 0xffd23f,
    hatAccent: 0xff5a36,
    startD: 35,
    laneBias: 0.05,
    speedOffset: 0.55,
    side: -1,
    weaveFreq: 0.063,
    weavePhase: 4.1,
    bobPhase: 4.2,
  },
];

const PENNANT_COLORS = [
  0xff5a5f, 0xffd23f, 0x20e0b2, 0x3ebdff, 0xff80d5, 0xffffff,
];

/* ---------- geometry baking helpers ---------- */

const _tmpQ = new T.Quaternion();
const _tmpE = new T.Euler();
const _tmpP = new T.Vector3();
const _tmpS = new T.Vector3();
const _tmpM = new T.Matrix4();
const _tmpV = new T.Vector3();

function makePart(geo, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) {
  return {
    geo,
    color: new T.Color(color),
    m: new T.Matrix4().compose(
      _tmpP.set(p[0], p[1], p[2]).clone(),
      _tmpQ.setFromEuler(_tmpE.set(r[0], r[1], r[2])).clone(),
      _tmpS.set(s[0], s[1], s[2]).clone(),
    ),
  };
}

function mergeParts(parts) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  const nMat = new T.Matrix3();

  for (let p = 0; p < parts.length; p++) {
    const { geo, color, colorFn, m } = parts[p];
    const P = geo.attributes.position;
    const N = geo.attributes.normal;
    const count = P.count;
    nMat.getNormalMatrix(m);

    for (let i = 0; i < count; i++) {
      const k = (vOff + i) * 3;
      _tmpV.fromBufferAttribute(P, i);
      const c = colorFn ? colorFn(_tmpV) : color;
      _tmpV.applyMatrix4(m);
      pos[k] = _tmpV.x;
      pos[k + 1] = _tmpV.y;
      pos[k + 2] = _tmpV.z;

      if (N) {
        _tmpV.fromBufferAttribute(N, i).applyMatrix3(nMat).normalize();
      } else {
        _tmpV.set(0, 1, 0);
      }
      nor[k] = _tmpV.x;
      nor[k + 1] = _tmpV.y;
      nor[k + 2] = _tmpV.z;

      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }

    if (geo.index) {
      const gi = geo.index.array;
      for (let i = 0; i < gi.length; i++) idx[iOff + i] = gi[i] + vOff;
      iOff += gi.length;
    } else {
      for (let i = 0; i < count; i++) idx[iOff + i] = vOff + i;
      iOff += count;
    }
    vOff += count;
  }

  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.BufferAttribute(pos, 3));
  out.setAttribute("normal", new T.BufferAttribute(nor, 3));
  out.setAttribute("color", new T.BufferAttribute(col, 3));
  out.setIndex(new T.BufferAttribute(idx, 1));
  return out;
}

function disposeParts(parts) {
  const seen = new Set();
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    if (!seen.has(g)) {
      seen.add(g);
      g.dispose();
    }
  }
}

/* ---------- procedural materials & textures ---------- */

function createRimMaterial(params, rimHex, strength = 0.42) {
  const mat = new T.MeshStandardMaterial(params);
  const uRim = { value: new T.Color(rimHex).multiplyScalar(strength) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uRim;
    shader.fragmentShader =
      "uniform vec3 uRim;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uRim * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.8);`,
      );
  };
  mat.customProgramCacheKey = () => "rival-rim-" + rimHex.toString(16);
  return mat;
}

function createGhostMaterial() {
  const uCore = { value: new T.Color(0x28dfff) };
  const uRim = { value: new T.Color(0xbefaff) };
  const uTime = { value: 0 };
  const uAlpha = { value: 0.62 };
  const mat = new T.ShaderMaterial({
    uniforms: { uCore, uRim, uTime, uAlpha },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying float vLocalY;
      void main() {
        vLocalY = position.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uCore;
      uniform vec3 uRim;
      uniform float uTime;
      uniform float uAlpha;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying float vLocalY;
      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.1);
        float scan = 0.5 + 0.5 * sin(vLocalY * 9.5 - uTime * 5.2);
        float pulse = 0.88 + 0.12 * sin(uTime * 3.6);
        vec3 col = mix(uCore, uRim, clamp(fresnel * 0.92 + scan * 0.22, 0.0, 1.0));
        col *= (1.15 + fresnel * 0.85) * pulse;
        float a = clamp((0.28 + fresnel * 0.68 + scan * 0.08) * uAlpha, 0.0, 0.92);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: T.FrontSide,
  });
  return mat;
}

function makeRadialTexture(innerRgba, midRgba, outerRgba) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.55, midRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function paintBannerCanvas(canvas, targetScore, isChallenge) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  // Rounded vivid banner backdrop
  const r = 28;
  ctx.beginPath();
  ctx.moveTo(r, 8);
  ctx.lineTo(w - r, 8);
  ctx.quadraticCurveTo(w - 8, 8, w - 8, r);
  ctx.lineTo(w - 8, h - r);
  ctx.quadraticCurveTo(w - 8, h - 8, w - r, h - 8);
  ctx.lineTo(r, h - 8);
  ctx.quadraticCurveTo(8, h - 8, 8, h - r);
  ctx.lineTo(8, r);
  ctx.quadraticCurveTo(8, 8, r, 8);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, w, h);
  if (isChallenge) {
    grad.addColorStop(0, "#ff4d6d");
    grad.addColorStop(0.5, "#ff7b2c");
    grad.addColorStop(1, "#ff4d6d");
  } else {
    grad.addColorStop(0, "#00b4d8");
    grad.addColorStop(0.5, "#2575fc");
    grad.addColorStop(1, "#00b4d8");
  }
  ctx.fillStyle = grad;
  ctx.fill();

  // Checkered racing side tabs
  const sq = 18;
  ctx.save();
  ctx.clip();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#ffffff" : "#14213d";
      ctx.fillRect(10 + col * sq, 8 + row * sq, sq, sq);
      ctx.fillRect(w - 10 - (col + 1) * sq, 8 + row * sq, sq, sq);
    }
  }
  ctx.restore();

  // Glowing gold/white border
  ctx.lineWidth = 10;
  ctx.strokeStyle = isChallenge ? "#ffe066" : "#a8f9ff";
  ctx.stroke();

  // Bold readable label
  const dist = Math.floor(targetScore);
  const label = isChallenge ? `BEAT ${dist} m` : `PB ${dist} m`;
  ctx.font = "900 66px 'Lilita', 'Arial Black', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 13;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#0e1b38";
  ctx.strokeText(label, w * 0.5, h * 0.53);
  ctx.fillStyle = isChallenge ? "#fff4b0" : "#ffffff";
  ctx.fillText(label, w * 0.5, h * 0.53);
}

/* ---------- cartoon penguin-on-tube builders ---------- */

function buildTubeGeometry(spec) {
  const parts = [];
  const RING = 0.555;
  const FAT = 0.255;
  const TALL = 0.25;

  const mainCol = new T.Color(spec.tubeMain);
  const altCol = new T.Color(spec.tubeAlt);
  const bandCol = new T.Color(spec.tubeBand);
  const tmpCol = new T.Color();

  // Striped torus outer tube matching rider.js proportions (bottom at y = 0).
  const torus = new T.TorusGeometry(RING, FAT, 12, 24);
  torus.rotateX(PI / 2);
  torus.scale(1, 0.96, 1);
  torus.translate(0, TALL, 0);
  parts.push({
    geo: torus,
    m: new T.Matrix4(),
    colorFn: (v) => {
      if (v.y > 0.42) return bandCol;
      const a = (Math.atan2(v.z, v.x) + PI) / TAU;
      const stripe = Math.floor(a * 6) % 2;
      return tmpCol.copy(stripe ? altCol : mainCol);
    },
  });

  // White piping rim
  const pipe = new T.TorusGeometry(RING + FAT * 0.88, 0.018, 6, 24);
  pipe.rotateX(PI / 2);
  parts.push(makePart(pipe, 0xffffff, [0, 0.16, 0]));

  // Floor seat cushion
  parts.push(
    makePart(
      new T.CylinderGeometry(0.41, 0.36, 0.09, 16),
      spec.tubeFloor,
      [0, 0.1, 0],
    ),
  );

  // Side grab handles
  const hoop = new T.TorusGeometry(0.095, 0.025, 6, 12, PI);
  hoop.rotateY(PI / 2);
  for (const s of [-1, 1]) {
    parts.push(
      makePart(hoop, 0x172445, [s * 0.67, 0.38, 0], [1, 0.78, 1], [0, 0, s * -0.68]),
    );
  }

  // Cute rear tow loop
  parts.push(
    makePart(
      new T.TorusGeometry(0.055, 0.016, 6, 12),
      0xffffff,
      [0, 0.24, 0.81],
      [1, 0.85, 1],
      [PI / 2 - 0.2, 0, 0],
    ),
  );

  const merged = mergeParts(parts);
  disposeParts(parts);
  return merged;
}

function buildPenguinGeometry(spec) {
  const parts = [];
  const navy = new T.Color(0x1a2748);
  const navyLt = new T.Color(0x283a66);
  const ivory = new T.Color(0xfff4de);
  const blush = new T.Color(0xff9f8c);
  const orange = new T.Color(0xff8a14);
  const orangeDk = new T.Color(0xe86408);
  const ink = new T.Color(0x111522);
  const white = new T.Color(0xffffff);
  const tmpCol = new T.Color();

  const ball = new T.SphereGeometry(1, 12, 10);

  // Plump pear body with ivory belly on local -Z face
  const bodyGeo = new T.SphereGeometry(1, 16, 12);
  const bp = bodyGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const vx = bp.getX(i);
    const vy = bp.getY(i);
    const vz = bp.getZ(i);
    const pear = 1 - 0.14 * clamp((vy + 0.2) / 1.2, 0, 1);
    bp.setXYZ(i, vx * 0.43 * pear, vy * 0.44, vz * 0.4 * pear);
  }
  bodyGeo.computeVertexNormals();
  parts.push({
    geo: bodyGeo,
    m: new T.Matrix4().makeTranslation(0, 0.58, 0),
    colorFn: (v) => {
      if (v.z < -0.06 && v.y < 0.34) {
        const d = Math.hypot(v.x / 0.29, (v.y + 0.03) / 0.39);
        if (d < 0.96) return ivory;
      }
      return navy;
    },
  });

  // Stubby tail
  parts.push(makePart(ball, navyLt, [0, 0.55, 0.39], [0.1, 0.055, 0.15], [-0.45, 0, 0]));

  // Round head with heart-shaped ivory mask & rosy cheeks
  const headGeo = new T.SphereGeometry(1, 16, 12);
  headGeo.scale(0.41, 0.38, 0.38);
  parts.push({
    geo: headGeo,
    m: new T.Matrix4().makeTranslation(0, 1.15, 0),
    colorFn: (v) => {
      if (v.z < -0.08) {
        const nx = v.x / 0.41;
        const ny = v.y / 0.38;
        const ax = abs(nx);
        const lobe = Math.hypot((ax - 0.34) / 0.44, (ny - 0.12) / 0.5);
        const cheek = Math.hypot(nx / 0.8, (ny + 0.32) / 0.56);
        if (lobe < 1 || cheek < 1) {
          if (Math.hypot(ax - 0.56, (ny + 0.24) * 1.25) < 0.24) return blush;
          return ivory;
        }
      }
      return navy;
    },
  });

  // Glossy eyes + catchlight dots
  for (const s of [-1, 1]) {
    parts.push(makePart(ball, ink, [s * 0.15, 1.19, -0.34], [0.066, 0.082, 0.036]));
    parts.push(makePart(ball, white, [s * 0.136, 1.215, -0.372], [0.024, 0.028, 0.014]));
  }

  // Plump orange beak
  parts.push(makePart(ball, orange, [0, 1.09, -0.39], [0.095, 0.052, 0.115], [0.1, 0, 0]));
  parts.push(makePart(ball, orangeDk, [0, 1.052, -0.36], [0.072, 0.032, 0.082]));

  // Webbed feet resting on front rim
  for (const s of [-1, 1]) {
    parts.push(
      makePart(ball, orange, [s * 0.2, 0.52, -0.51], [0.105, 0.07, 0.14], [-0.25, -s * 0.2, 0]),
    );
  }

  // Outstretched racing flippers
  for (const s of [-1, 1]) {
    parts.push(
      makePart(
        ball,
        navy,
        [s * 0.45, 0.72, 0.03],
        [0.24, 0.075, 0.12],
        [0.18, s * 0.28, s * -0.45],
      ),
    );
    parts.push(
      makePart(
        ball,
        0x9fb4d8,
        [s * 0.45, 0.695, 0.03],
        [0.19, 0.04, 0.095],
        [0.18, s * 0.28, s * -0.45],
      ),
    );
  }

  // Chunky scarf wrap + windswept tail
  const scarfWrap = new T.TorusGeometry(0.32, 0.088, 8, 16);
  scarfWrap.rotateX(PI / 2);
  parts.push(makePart(scarfWrap, spec.scarf, [0, 0.88, 0], [1, 0.85, 0.96]));
  parts.push(
    makePart(
      new T.BoxGeometry(0.15, 0.055, 0.58),
      spec.scarf,
      [0.24, 0.87, 0.34],
      [1, 1, 1],
      [0.28, 0.22, -0.1],
    ),
  );
  parts.push(
    makePart(
      new T.BoxGeometry(0.13, 0.05, 0.44),
      tmpCol.set(spec.scarf).offsetHSL(0, 0.05, 0.12).getHex(),
      [0.19, 0.82, 0.28],
      [1, 1, 1],
      [0.08, 0.1, -0.15],
    ),
  );

  // Distinct cute headwear per rival
  if (spec.hatKind === 0) {
    // Cozy pom-pom beanie
    const dome = new T.SphereGeometry(0.36, 14, 8, 0, TAU, 0, PI * 0.52);
    parts.push(makePart(dome, spec.hatMain, [0, 1.32, 0.03], [1.02, 0.82, 0.98], [-0.14, 0, 0]));
    const cuff = new T.TorusGeometry(0.34, 0.068, 7, 16);
    cuff.rotateX(PI / 2);
    parts.push(makePart(cuff, spec.hatAccent, [0, 1.34, 0.02], [1.02, 0.85, 0.98], [-0.14, 0, 0]));
    parts.push(makePart(ball, spec.hatAccent, [0, 1.63, 0.09], [0.095, 0.095, 0.095]));
  } else if (spec.hatKind === 1) {
    // Sporty racing goggles
    const strap = new T.TorusGeometry(0.38, 0.036, 6, 18);
    strap.rotateX(PI / 2);
    parts.push(makePart(strap, spec.hatMain, [0, 1.31, 0.0], [1.04, 1, 0.96], [-0.12, 0, 0]));
    for (const s of [-1, 1]) {
      parts.push(
        makePart(
          new T.CylinderGeometry(0.115, 0.115, 0.065, 12),
          spec.hatMain,
          [s * 0.145, 1.35, -0.31],
          [1, 1, 0.9],
          [PI / 2 - 0.15, -s * 0.28, 0],
        ),
      );
      parts.push(
        makePart(
          new T.CylinderGeometry(0.088, 0.088, 0.072, 12),
          spec.hatAccent,
          [s * 0.145, 1.35, -0.32],
          [1, 1, 0.9],
          [PI / 2 - 0.15, -s * 0.28, 0],
        ),
      );
    }
  } else {
    // Sleek finned racer helmet
    const shell = new T.SphereGeometry(0.39, 14, 9, 0, TAU, 0, PI * 0.56);
    parts.push(makePart(shell, spec.hatMain, [0, 1.29, 0.04], [1.02, 0.88, 1.04], [-0.08, 0, 0]));
    parts.push(
      makePart(
        new T.BoxGeometry(0.075, 0.16, 0.36),
        spec.hatAccent,
        [0, 1.56, 0.12],
        [1, 1, 1],
        [0.24, 0, 0],
      ),
    );
    parts.push(
      makePart(
        new T.BoxGeometry(0.24, 0.04, 0.18),
        0xffffff,
        [0, 1.37, -0.34],
        [1, 1, 1],
        [0.25, 0, 0],
      ),
    );
  }

  const merged = mergeParts(parts);
  disposeParts(parts);
  return merged;
}

function buildGhostGeometry() {
  const parts = [];
  const c = 0xffffff;
  const ball = new T.SphereGeometry(1, 12, 10);

  // Sleek streamlined tube
  const torus = new T.TorusGeometry(0.555, 0.255, 12, 24);
  torus.rotateX(PI / 2);
  torus.scale(1, 0.95, 1.04);
  torus.translate(0, 0.25, 0);
  parts.push(makePart(torus, c));

  // Body + head + tail + flippers + tuft
  parts.push(makePart(ball, c, [0, 0.58, 0], [0.41, 0.44, 0.39]));
  parts.push(makePart(ball, c, [0, 1.15, -0.02], [0.39, 0.37, 0.37]));
  parts.push(makePart(ball, c, [0, 1.09, -0.4], [0.095, 0.055, 0.12]));
  parts.push(makePart(ball, c, [0, 1.54, 0.05], [0.08, 0.13, 0.12], [-0.4, 0, 0]));
  parts.push(makePart(ball, c, [0, 0.54, 0.39], [0.1, 0.06, 0.16], [-0.4, 0, 0]));
  for (const s of [-1, 1]) {
    parts.push(
      makePart(ball, c, [s * 0.44, 0.72, 0.08], [0.22, 0.07, 0.14], [0.25, s * 0.45, s * -0.5]),
    );
    parts.push(makePart(ball, c, [s * 0.2, 0.52, -0.51], [0.1, 0.065, 0.14]));
  }
  // Swept scarf trail
  parts.push(
    makePart(new T.BoxGeometry(0.16, 0.055, 0.65), c, [0.16, 0.89, 0.38], [1, 1, 1], [0.24, 0.15, 0]),
  );

  const merged = mergeParts(parts);
  disposeParts(parts);
  return merged;
}

function buildGatePoleGeometry() {
  const parts = [];
  const segCount = 8;
  const segH = GATE_HEIGHT / segCount;
  const poleGeo = new T.CylinderGeometry(0.24, 0.28, segH + 0.01, 12);

  // Deep embedded anchor skirt so poles never float or gap from the arch on banked terrain.
  parts.push(makePart(new T.CylinderGeometry(0.32, 0.44, 3.2, 12), 0x1a2847, [0, -1.5, 0]));
  parts.push(makePart(new T.CylinderGeometry(0.42, 0.48, 0.28, 12), 0xffd23f, [0, 0.22, 0]));

  // Candy-striped main column
  for (let i = 0; i < segCount; i++) {
    parts.push(
      makePart(poleGeo, i % 2 === 0 ? 0xff4d6d : 0xffffff, [0, segH * (i + 0.5), 0]),
    );
  }

  // Collar + finial cap
  parts.push(makePart(new T.TorusGeometry(0.34, 0.08, 7, 14), 0xffd23f, [0, GATE_HEIGHT + 0.02, 0], [1, 1, 1], [PI / 2, 0, 0]));
  parts.push(makePart(new T.SphereGeometry(0.34, 12, 10), 0xffe066, [0, GATE_HEIGHT + 0.44, 0]));

  const merged = mergeParts(parts);
  disposeParts(parts);
  return merged;
}

function buildGateArchGeometry() {
  const parts = [];
  // Sweeping twin-rail arch spanning x = -BASE_HALF_W .. +BASE_HALF_W
  const arch = new T.TorusGeometry(BASE_HALF_W, 0.2, 8, 28, PI);
  arch.scale(1, 0.24, 1);
  parts.push(makePart(arch, 0xffd23f, [0, GATE_HEIGHT - 0.15, 0]));

  const innerArch = new T.TorusGeometry(BASE_HALF_W, 0.1, 6, 28, PI);
  innerArch.scale(1, 0.24, 1);
  parts.push(makePart(innerArch, 0xffffff, [0, GATE_HEIGHT - 0.52, 0]));

  // Horizontal tension crossbar for pennants
  const bar = new T.CylinderGeometry(0.085, 0.085, BASE_HALF_W * 2, 8);
  bar.rotateZ(PI / 2);
  parts.push(makePart(bar, 0x1a2847, [0, GATE_HEIGHT - 0.68, 0]));

  // Checkered crown accent plates
  const tile = new T.BoxGeometry(0.45, 0.24, 0.48);
  for (let i = -3; i <= 3; i++) {
    parts.push(
      makePart(
        tile,
        abs(i) % 2 === 0 ? 0xffffff : 0x16223f,
        [i * 0.45, GATE_HEIGHT + 1.24 - abs(i) * 0.03, 0],
      ),
    );
  }

  const merged = mergeParts(parts);
  disposeParts(parts);
  return merged;
}

function buildPennantGeometry() {
  // Inverted triangle hanging along -Y, origin at top bar attachment.
  const geo = new T.BufferGeometry();
  const pos = new Float32Array([
    -0.28, 0, 0,
    0.28, 0, 0,
    0, -0.78, 0,
  ]);
  const nor = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  ]);
  geo.setAttribute("position", new T.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new T.BufferAttribute(nor, 3));
  return geo;
}

/* ---------- public API ---------- */

export function createRivals(scene) {
  const root = new T.Group();
  root.name = "PowderRushRivals";
  scene.add(root);

  // Shared soft shadow texture for AI rivals (1 draw call via InstancedMesh).
  const shadowTex = makeRadialTexture(
    "rgba(14,28,58,0.48)",
    "rgba(14,28,58,0.22)",
    "rgba(14,28,58,0)",
  );
  const shadowGeo = new T.PlaneGeometry(1.9, 1.9);
  shadowGeo.rotateX(-PI / 2);
  const shadowMat = new T.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowInst = new T.InstancedMesh(shadowGeo, shadowMat, RIVAL_COUNT);
  shadowInst.frustumCulled = false;
  root.add(shadowInst);

  // Shared rival materials (subtle Fresnel rim keeps dark navy heads readable on snow & night).
  const tubeMat = createRimMaterial(
    { vertexColors: true, roughness: 0.28, metalness: 0.04 },
    0xffffff,
    0.24,
  );
  const penguinMat = createRimMaterial(
    { vertexColors: true, roughness: 0.56 },
    0x78b4ff,
    0.34,
  );

  // Build 3 AI rival penguins.
  const rivals = RIVAL_SPECS.map((spec) => {
    const group = new T.Group();
    const tube = new T.Mesh(buildTubeGeometry(spec), tubeMat);
    const penguin = new T.Mesh(buildPenguinGeometry(spec), penguinMat);
    group.add(tube, penguin);
    root.add(group);
    return {
      spec,
      group,
      tube,
      penguin,
      d: spec.startD,
      lat: spec.laneBias,
      vlat: 0,
      spd: 15,
      laneBias: spec.laneBias,
      side: spec.side,
      useAlt: false,
      passed: false,
      wobble: 0,
      wobbleDir: 1,
      yaw: 0,
      roll: 0,
    };
  });

  // Build Ghost Penguin (Challenge or PB).
  const ghostGroup = new T.Group();
  const ghostMat = createGhostMaterial();
  const ghostMesh = new T.Mesh(buildGhostGeometry(), ghostMat);
  ghostGroup.add(ghostMesh);

  const auraTex = makeRadialTexture(
    "rgba(70,245,255,0.65)",
    "rgba(50,210,255,0.22)",
    "rgba(50,210,255,0)",
  );
  const auraGeo = new T.PlaneGeometry(2.5, 2.5);
  auraGeo.rotateX(-PI / 2);
  const auraMat = new T.MeshBasicMaterial({
    map: auraTex,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    color: 0x48f0ff,
  });
  const ghostAura = new T.Mesh(auraGeo, auraMat);
  ghostAura.position.y = 0.08;
  ghostGroup.add(ghostAura);
  ghostGroup.visible = false;
  root.add(ghostGroup);

  const ghost = {
    d: 0.5,
    lat: 0,
    vlat: 0,
    spd: 18,
    basePace: 18,
    active: false,
    finished: false,
  };

  // Build 3D Celebratory Finish Gate / Archway.
  const gateGroup = new T.Group();
  const poleMat = createRimMaterial(
    { vertexColors: true, roughness: 0.34, metalness: 0.08 },
    0xffe066,
    0.22,
  );
  const poleGeo = buildGatePoleGeometry();
  const poleL = new T.Mesh(poleGeo, poleMat);
  const poleR = new T.Mesh(poleGeo, poleMat);
  const archMesh = new T.Mesh(buildGateArchGeometry(), poleMat);

  // Subtle glowing beacon globes atop poles
  const beaconTex = makeRadialTexture(
    "rgba(255,250,200,0.95)",
    "rgba(255,200,60,0.4)",
    "rgba(255,160,0,0)",
  );
  const beaconMat = new T.SpriteMaterial({
    map: beaconTex,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const beaconL = new T.Sprite(beaconMat);
  const beaconR = new T.Sprite(beaconMat);
  beaconL.position.y = GATE_HEIGHT + 0.44;
  beaconR.position.y = GATE_HEIGHT + 0.44;
  beaconL.scale.set(2.4, 2.4, 1);
  beaconR.scale.set(2.4, 2.4, 1);
  poleL.add(beaconL);
  poleR.add(beaconR);

  // Overhead banner with CanvasTexture repainted only on reset().
  const bannerCanvas = document.createElement("canvas");
  bannerCanvas.width = 512;
  bannerCanvas.height = 144;
  const bannerTex = new T.CanvasTexture(bannerCanvas);
  bannerTex.colorSpace = T.SRGBColorSpace;
  bannerTex.minFilter = T.LinearFilter;
  bannerTex.magFilter = T.LinearFilter;
  const bannerMat = new T.MeshBasicMaterial({
    map: bannerTex,
    transparent: true,
    side: T.DoubleSide,
  });
  const bannerMesh = new T.Mesh(new T.PlaneGeometry(5.6, 1.56), bannerMat);
  bannerMesh.position.set(0, GATE_HEIGHT + 0.42, 0);

  // Fluttering pennants across crossbar (1 draw call).
  const pennantGeo = buildPennantGeometry();
  const pennantMat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const pennantInst = new T.InstancedMesh(pennantGeo, pennantMat, PENNANT_COUNT);
  pennantInst.frustumCulled = false;
  const pColor = new T.Color();
  for (let i = 0; i < PENNANT_COUNT; i++) {
    pColor.setHex(PENNANT_COLORS[i % PENNANT_COLORS.length]);
    pennantInst.setColorAt(i, pColor);
  }
  pennantInst.instanceColor.needsUpdate = true;

  gateGroup.add(poleL, poleR, archMesh, bannerMesh, pennantInst);
  gateGroup.visible = false;
  root.add(gateGroup);

  // Celebratory 3D Confetti burst pool (1 draw call).
  const confettiGeo = new T.PlaneGeometry(0.26, 0.14);
  const confettiMat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const confettiInst = new T.InstancedMesh(confettiGeo, confettiMat, CONFETTI_COUNT);
  confettiInst.frustumCulled = false;
  confettiInst.visible = false;
  root.add(confettiInst);

  const confetti = Array.from({ length: CONFETTI_COUNT }, (_, i) => {
    pColor.setHex(PENNANT_COLORS[i % PENNANT_COLORS.length]);
    confettiInst.setColorAt(i, pColor);
    return {
      ox: 0,
      oy: 0,
      oz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      scale: 1,
    };
  });
  confettiInst.instanceColor.needsUpdate = true;

  // Persistent state & zero-allocation scratch objects.
  let targetScore = 0;
  let isChallenge = false;
  let hasTarget = false;
  let gateCrossed = false;
  let confettiTimer = 0;
  let confettiOriginD = 0;
  let confettiOriginLat = 0;
  let confettiOriginY = 0;
  let confettiOriginYaw = 0;
  let bannerKey = "";
  let prevS = -Infinity;
  let recycleSeq = 0;

  const result = {
    passedRival: false,
    crossedGate: false,
    rivalPushX: 0,
  };
  const _mat = new T.Matrix4();
  const _pos = new T.Vector3();
  const _quat = new T.Quaternion();
  const _scl = new T.Vector3();
  const _eul = new T.Euler(0, 0, 0, "YXZ");
  const _zeroMat = new T.Matrix4().makeScale(0, 0, 0);

  function spawnConfetti(atD, atLat, baseY, yaw) {
    confettiOriginD = atD;
    confettiOriginLat = atLat;
    confettiOriginY = baseY;
    confettiOriginYaw = yaw;
    confettiTimer = 3.2;
    confettiInst.visible = true;
    const halfW = clamp(edge(atD) * 0.72, 2.2, 6.2);
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const c = confetti[i];
      const f = i / CONFETTI_COUNT;
      const hash = ((i * 73 + 19) % 97) / 97;
      const hash2 = ((i * 41 + 11) % 89) / 89;
      c.ox = (f * 2 - 1) * halfW;
      c.oy = GATE_HEIGHT - 0.5 + (hash - 0.35) * 1.4;
      c.oz = (hash2 - 0.5) * 1.1;
      c.vx = (hash - 0.5) * 10.5;
      c.vy = 3.2 + hash2 * 6.8;
      c.vz = (f - 0.5) * 7.0 + ((i % 5) - 2) * 0.8;
      c.rx = hash * TAU;
      c.ry = hash2 * TAU;
      c.rz = f * TAU;
      c.vrx = (hash - 0.5) * 14;
      c.vry = (hash2 - 0.5) * 12;
      c.vrz = ((i % 7) - 3) * 2.5;
      c.scale = 0.75 + hash * 0.75;
    }
  }

  function reset(nextTargetScore = 0, nextIsChallenge = false) {
    const cleanTarget = Number(nextTargetScore);
    targetScore = Number.isFinite(cleanTarget) ? cleanTarget : 0;
    isChallenge = !!nextIsChallenge;
    hasTarget = targetScore > GATE_MIN_TARGET;
    gateCrossed = false;
    confettiTimer = 0;
    confettiInst.visible = false;
    prevS = -Infinity;
    recycleSeq = 0;

    // Reset AI rivals staggered visibly down the slope.
    for (let i = 0; i < RIVAL_COUNT; i++) {
      const r = rivals[i];
      const spec = r.spec;
      r.d = spec.startD;
      r.side = spec.side;
      r.laneBias = spec.laneBias;
      r.useAlt = false;
      const w = edge(r.d);
      r.lat = clamp(path(r.d, r.side) + r.laneBias * 0.7, -w * 0.82, w * 0.82);
      r.vlat = 0;
      r.spd = 14.5 + spec.speedOffset;
      r.passed = false;
      r.wobble = 0;
      r.wobbleDir = i % 2 ? 1 : -1;
      r.yaw = 0;
      r.roll = 0;
      r.group.visible = false;
      shadowInst.setMatrixAt(i, _zeroMat);
    }
    shadowInst.instanceMatrix.needsUpdate = true;

    // Reset ghost racer.
    ghost.active = hasTarget;
    ghost.finished = false;
    ghost.d = 0.6;
    ghost.lat = 0;
    ghost.vlat = 0;
    // Realistic challenge pace between 17 and 24 m/s.
    ghost.basePace = clamp(17.5 + (targetScore / 900) * 5.2, 17, 24);
    ghost.spd = ghost.basePace;
    ghostGroup.visible = false;

    if (isChallenge) {
      ghostMat.uniforms.uCore.value.setHex(0x1ce0ff);
      ghostMat.uniforms.uRim.value.setHex(0xbefaff);
      auraMat.color.setHex(0x40f2ff);
      beaconMat.color.setHex(0xffd23f);
    } else {
      ghostMat.uniforms.uCore.value.setHex(0x3ad6d8);
      ghostMat.uniforms.uRim.value.setHex(0xffe57f);
      auraMat.color.setHex(0xffdf70);
      beaconMat.color.setHex(0x66f2ff);
    }

    // Update celebratory banner texture only when needed.
    if (hasTarget) {
      const nextKey = `${Math.floor(targetScore)}-${isChallenge ? 1 : 0}`;
      if (nextKey !== bannerKey) {
        bannerKey = nextKey;
        paintBannerCanvas(bannerCanvas, targetScore, isChallenge);
        bannerTex.needsUpdate = true;
      }
    }
    gateGroup.visible = false;
  }

  function placeRivalLane(r, d, t) {
    const w = edge(d);
    const inBowl = wide(d) > 0.35;
    let center = path(d, r.side);
    if (inBowl && r.useAlt) {
      center = alt(d);
    }
    const maxShift = max(0.3, w - 1.25);
    const weave = sin(d * r.spec.weaveFreq + t * 0.6 + r.spec.weavePhase) * (splits(d) ? 0.55 : 0.92);
    const bias = r.laneBias * (splits(d) ? 0.32 : inBowl ? 0.72 : 0.56);
    return clamp(center + bias + weave, -maxShift, maxShift);
  }

  function update(dt, s, x, h, speed, boost, t, menu) {
    result.passedRival = false;
    result.crossedGate = false;
    result.rivalPushX = 0;

    dt = clamp(dt || 0, 0, 0.08);

    if (menu) {
      root.visible = false;
      prevS = s;
      return result;
    }
    root.visible = true;

    const warped = prevS !== -Infinity && abs(s - prevS) > 15;
    const roadS = road(s);
    const gradeS = grade(s);
    const basePlayerPace = 15 + 13 * (1 - Math.exp(-s / 920));

    // ---- 1. AI Rival Penguins ----
    for (let i = 0; i < RIVAL_COUNT; i++) {
      const r = rivals[i];
      const spec = r.spec;

      // Keep rivals positioned sensibly if debug/test code warps along the slope.
      if (warped) {
        r.d = s + 12 + i * 11;
        r.side = i % 2 ? 1 : -1;
        r.useAlt = i === 1 && wide(r.d) > 0.35;
        r.lat = placeRivalLane(r, r.d, t);
        r.vlat = 0;
        r.passed = false;
        r.wobble = 0;
      }

      // Recycle smoothly ahead once overtaken & out of frame.
      if (r.d < s - 13) {
        recycleSeq++;
        const stagger = 42 + i * 10 + ((recycleSeq * 17) % 19);
        r.d = s + stagger;
        r.side = (recycleSeq + i) % 2 === 0 ? -1 : 1;
        r.laneBias = ((recycleSeq * 3 + i) % 3 - 1) * 1.35 + (i - 1) * 0.25;
        r.useAlt = wide(r.d) > 0.32 && (recycleSeq + i) % 3 === 1;
        const w = edge(r.d);
        r.lat = clamp(path(r.d, r.side) + r.laneBias * 0.5, -w * 0.8, w * 0.8);
        r.vlat = 0;
        r.passed = false;
        r.wobble = 0;
      }

      // Dynamic rubber-banding keeps rivals engaging right along the run.
      const gap = r.d - s;
      let targetSpd = basePlayerPace * 0.92 + spec.speedOffset + plunge(r.d) * 3.5;
      if (gap > 64) targetSpd = max(10.5, min(targetSpd, speed * 0.78));
      else if (gap > 36) targetSpd -= 1.1;
      else if (gap < 8 && boost <= 0 && r.wobble <= 0) targetSpd += 0.9;
      if (r.wobble > 0) targetSpd *= 0.82;

      r.spd = lerp(r.spd, clamp(targetSpd, 9.5, 29), 1 - Math.exp(-dt * 2.5));
      r.d += r.spd * dt;

      // Steer loosely along safe trail lines (avoiding islands / center obstacles).
      const desiredLat = placeRivalLane(r, r.d + 4, t);
      const steerAccel = (desiredLat - r.lat) * 4.2;
      r.vlat = lerp(r.vlat, clamp(steerAccel, -8.5, 8.5), 1 - Math.exp(-dt * 5.2));
      const w = edge(r.d);
      r.lat = clamp(r.lat + r.vlat * dt, -w * 0.88, w * 0.88);

      // Overtake check: fires once per rival pass within lateral track range.
      if (!r.passed && r.d <= s - 0.3) {
        r.passed = true;
        if (!warped && prevS !== -Infinity && abs(r.lat - x) <= max(6.8, edge(s) * 0.85)) {
          result.passedRival = true;
        }
      }

      // Gentle non-lethal bump collision + wobble reaction.
      const dz = r.d - s;
      const dx = x - r.lat;
      if (abs(dz) < 1.25 && abs(dx) < 1.35 && h < 1.1) {
        const dir = dx > 0.01 ? 1 : dx < -0.01 ? -1 : i % 2 ? 1 : -1;
        const overlap = 1.35 - abs(dx);
        result.rivalPushX += dir * overlap * 6.8 * dt;
        if (r.wobble < 0.4) {
          r.vlat -= dir * 4.6;
          r.wobbleDir = -dir;
        }
        r.wobble = 0.85;
      }

      if (r.wobble > 0) r.wobble = max(0, r.wobble - dt);

      // Hide rivals behind camera or far beyond fog.
      const zRel = s - r.d;
      if (zRel > 10 || zRel < -125) {
        r.group.visible = false;
        shadowInst.setMatrixAt(i, _zeroMat);
        continue;
      }

      r.group.visible = true;
      const lagoon = blend(r.d, 2);
      const bob =
        sin(t * (3.6 + lagoon * 2.8) + spec.bobPhase) * (0.045 + lagoon * 0.095);
      const floorY = bank(r.d, r.lat);
      const xRel = road(r.d) - roadS + r.lat;
      const yRel = grade(r.d) - gradeS + floorY;

      const wobbleAmt = r.wobble > 0 ? sin(r.wobble * 24) * (r.wobble / 0.85) : 0;
      const tangentYaw = -atan((road(r.d + 3) - road(r.d - 3)) / 6);
      r.yaw = lerp(r.yaw, tangentYaw - r.vlat * 0.032, 1 - Math.exp(-dt * 9));
      r.roll = lerp(r.roll, tilt(r.d, r.lat) - r.vlat * 0.028, 1 - Math.exp(-dt * 9));

      r.group.position.set(xRel, yRel + bob + 0.02, zRel);
      r.group.rotation.set(
        slope(r.d, r.lat) * (1 - lagoon * 0.72) + wobbleAmt * 0.14,
        r.yaw + wobbleAmt * 0.42 * r.wobbleDir,
        r.roll + wobbleAmt * 0.28,
        "YXZ",
      );

      // Independent joyful lean of the penguin relative to the tube.
      r.penguin.rotation.set(
        -0.06 + sin(t * 7 + spec.bobPhase) * 0.03,
        -r.vlat * 0.025 + wobbleAmt * 0.35,
        -r.vlat * 0.038 + wobbleAmt * 0.22,
      );
      r.tube.rotation.z = -r.vlat * 0.015;

      // Soft contact shadow disc on snow/water surface.
      _pos.set(xRel, yRel + 0.04, zRel);
      _eul.set(slope(r.d, r.lat) * (1 - lagoon * 0.72), r.yaw, tilt(r.d, r.lat));
      _quat.setFromEuler(_eul);
      _scl.set(1, 1, 1);
      _mat.compose(_pos, _quat, _scl);
      shadowInst.setMatrixAt(i, _mat);
    }
    shadowInst.instanceMatrix.needsUpdate = true;

    // ---- 2. Ghost Penguin (Challenge or Personal Best) ----
    if (ghost.active && hasTarget) {
      if (warped) {
        ghost.d = clamp(s + 8, 0, targetScore);
        ghost.finished = ghost.d >= targetScore;
      }

      if (!ghost.finished) {
        const ramp = T.MathUtils.smoothstep(s, 0, 14) * 0.22 + 0.78;
        const targetGhostSpd = clamp(ghost.basePace * ramp + plunge(ghost.d) * 1.8, 17, 24);
        ghost.spd = lerp(ghost.spd, targetGhostSpd, 1 - Math.exp(-dt * 4));
        if (speed > 0.2 || s > 0.2) {
          ghost.d += ghost.spd * dt;
        }
        if (ghost.d >= targetScore) {
          ghost.d = targetScore;
          ghost.finished = true;
        }
      }

      const gGoalLat = clamp(
        path(ghost.d, -1) + sin(ghost.d * 0.055) * 0.75,
        -edge(ghost.d) * 0.78,
        edge(ghost.d) * 0.78,
      );
      ghost.vlat = lerp(ghost.vlat, (gGoalLat - ghost.lat) * 4.0, 1 - Math.exp(-dt * 6));
      ghost.lat = clamp(ghost.lat + ghost.vlat * dt, -edge(ghost.d) * 0.85, edge(ghost.d) * 0.85);

      const gZRel = s - ghost.d;
      const gVisible = gZRel <= 10 && gZRel >= -140 && !(ghost.finished && s > targetScore + 18);
      ghostGroup.visible = gVisible;

      if (gVisible) {
        const gLagoon = blend(ghost.d, 2);
        const gHover = 0.08 + sin(t * 4.2) * 0.08 + (ghost.finished ? 0.35 : 0);
        const gXRel = road(ghost.d) - roadS + ghost.lat;
        const gFloorY = bank(ghost.d, ghost.lat);
        const gYRel = grade(ghost.d) - gradeS + gFloorY;
        const gYaw = -atan((road(ghost.d + 3) - road(ghost.d - 3)) / 6) - ghost.vlat * 0.03;

        ghostGroup.position.set(gXRel, gYRel + gHover, gZRel);
        ghostGroup.rotation.set(
          slope(ghost.d, ghost.lat) * (1 - gLagoon * 0.72),
          gYaw,
          tilt(ghost.d, ghost.lat) - ghost.vlat * 0.025,
          "YXZ",
        );
        ghostAura.position.y = -gHover + 0.08;
        ghostMat.uniforms.uTime.value = t;
        ghostMat.uniforms.uAlpha.value = clamp(0.66 - abs(gZRel) * 0.0022, 0.35, 0.68);
        const auraPulse = 1 + 0.14 * sin(t * 5.2);
        ghostAura.scale.set(auraPulse, auraPulse, 1);
      }
    } else {
      ghostGroup.visible = false;
    }

    // ---- 3. 3D Celebratory Finish Gate / Archway ----
    if (hasTarget) {
      const halfW = clamp(edge(targetScore) + 0.5, 4.4, 9.2);
      const yL = bank(targetScore, -halfW);
      const yR = bank(targetScore, halfW);
      const baseY = max(yL, yR, bank(targetScore, 0));
      const gateYaw = -atan((road(targetScore + 4) - road(targetScore - 4)) / 8);

      if (!gateCrossed && s >= targetScore) {
        gateCrossed = true;
        result.crossedGate = true;
        spawnConfetti(targetScore, 0, grade(targetScore) + baseY, gateYaw);
      }

      const gateZ = s - targetScore;
      const showGate = gateZ > -165 && gateZ < 42;
      gateGroup.visible = showGate;

      if (showGate) {
        const gateX = road(targetScore) - roadS;
        const gateY = grade(targetScore) - gradeS;

        gateGroup.position.set(gateX, gateY + baseY, gateZ);
        gateGroup.rotation.set(0, gateYaw, 0);

        poleL.position.set(-halfW, 0, 0);
        poleR.position.set(halfW, 0, 0);

        const archScale = halfW / BASE_HALF_W;
        archMesh.scale.set(archScale, 1, 1);

        // Pulsing beacon glow on pole tips
        const bPulse = 2.1 + 0.55 * sin(t * 6.0);
        beaconL.scale.set(bPulse, bPulse, 1);
        beaconR.scale.set(bPulse, bPulse, 1);

        // Subtle celebratory bob on the banner
        bannerMesh.position.y = GATE_HEIGHT + 0.44 + sin(t * 3.1) * 0.08;

        // Fluttering pennants strung evenly across crossbar
        for (let i = 0; i < PENNANT_COUNT; i++) {
          const f = (i + 0.5) / PENNANT_COUNT;
          const px = (f * 2 - 1) * (halfW - 0.55);
          const flutterX = sin(t * 7.8 + i * 0.85) * 0.42;
          const flutterZ = cos(t * 5.6 + i * 1.1) * 0.14;
          _pos.set(px, GATE_HEIGHT - 0.68, 0);
          _eul.set(flutterX, flutterZ, sin(t * 4.2 + i) * 0.08);
          _quat.setFromEuler(_eul);
          _scl.set(1, 1, 1);
          _mat.compose(_pos, _quat, _scl);
          pennantInst.setMatrixAt(i, _mat);
        }
        pennantInst.instanceMatrix.needsUpdate = true;
      }
    } else {
      gateGroup.visible = false;
    }

    // ---- 4. 3D Confetti Burst ----
    if (confettiTimer > 0) {
      confettiTimer = max(0, confettiTimer - dt);
      if (confettiTimer <= 0) {
        confettiInst.visible = false;
      } else {
        const drag = Math.exp(-dt * 1.35);
        const fade = clamp(confettiTimer / 0.8, 0, 1);
        const originX = road(confettiOriginD) - roadS + confettiOriginLat;
        const originY = confettiOriginY - gradeS;
        const originZ = s - confettiOriginD;
        confettiInst.position.set(originX, originY, originZ);
        confettiInst.rotation.set(0, confettiOriginYaw, 0);

        for (let i = 0; i < CONFETTI_COUNT; i++) {
          const c = confetti[i];
          c.vy -= 7.8 * dt;
          c.vx *= drag;
          c.vz *= drag;
          c.ox += c.vx * dt + sin(t * 6.5 + i) * 0.35 * dt;
          c.oy += c.vy * dt;
          c.oz += c.vz * dt;
          c.rx += c.vrx * dt;
          c.ry += c.vry * dt;
          c.rz += c.vrz * dt;

          _pos.set(c.ox, c.oy, c.oz);
          _eul.set(c.rx, c.ry, c.rz);
          _quat.setFromEuler(_eul);
          const sc = c.scale * fade;
          _scl.set(sc, sc, sc);
          _mat.compose(_pos, _quat, _scl);
          confettiInst.setMatrixAt(i, _mat);
        }
        confettiInst.instanceMatrix.needsUpdate = true;
      }
    }

    prevS = s;
    return result;
  }

  return { reset, update };
}
