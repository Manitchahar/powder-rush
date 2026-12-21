// The locals: penguin crowds that react as you arrive, and little sledders who ride the shoulder with you.
// Every body part is one instanced mesh shared by the whole cast, so the crowd size does not change the draw calls.
import * as T from "three";
import {
  size,
  chapter,
  span,
  zone,
  local,
  road,
  grade,
  bank,
  slope,
  tilt,
  edge,
  path,
} from "./terrain.js";
import { prop } from "./props.js";

const { sin, cos, abs, max, min, PI, floor, exp, hypot, atan2 } = Math;
const TAU = PI * 2,
  { clamp, lerp } = T.MathUtils;
const smooth = (x, a = 0, b = 1) => {
  const v = clamp((x - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
};
const wrap = (a) => a - TAU * Math.round(a / TAU);
const hash = (n) => {
  const v = sin(n * 127.1 + 11.7) * 43758.5453;
  return v - floor(v);
};
const CAST = 14,
  AHEAD = 4;

/* ---------- toy material ---------- */
// kit = (how much of the dye applies, glow, how much of the map applies). dye.w is a per-penguin phase or flag design.

const clock = { value: 0 };
function toy({ wave = false, rim = 0, ...params } = {}) {
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    ...params,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.faunaTime = clock;
    s.uniforms.faunaRim = { value: rim };
    s.vertexShader =
      "attribute vec3 kit;attribute vec4 dye;varying vec3 vKit;varying vec4 vDye;uniform float faunaTime;\n" +
      s.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          `#include <beginnormal_vertex>
          vKit=kit;vDye=dye;
          ${
            wave
              ? `float reach=max(0.,position.x),ph=reach*7.-faunaTime*7.4+dye.w*2.3;
          objectNormal=normalize(objectNormal+vec3(-cos(ph)*7.*.17*reach-.17*sin(ph),0.,0.)*sign(objectNormal.z+.0001));`
              : ""
          }`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          ${wave ? "transformed.z+=sin(ph)*.17*reach;transformed.y+=sin(ph*.6)*.05*reach;" : ""}`,
        );
    s.fragmentShader =
      "varying vec3 vKit;varying vec4 vDye;uniform float faunaRim;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `float dyed=vKit.x;
          #ifdef USE_MAP
            vec2 at=vMapUv;
            ${wave ? "at=(at+vec2(mod(vDye.w,4.),floor(mod(vDye.w,8.)/4.)))*vec2(.25,.5);" : ""}
            vec4 painted=texture2D(map,at);
            diffuseColor.rgb*=mix(vec3(1.),painted.rgb,vKit.z);
            dyed+=painted.a*vKit.z;
          #endif`,
        )
        .replace(
          "#include <color_fragment>",
          `diffuseColor.rgb*=vColor.rgb*mix(vec3(1.),vDye.rgb,clamp(dyed,0.,1.));`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          totalEmissiveRadiance+=diffuseColor.rgb*(.09+vKit.y);
          totalEmissiveRadiance+=vec3(.16,.33,1.)*faunaRim*pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);`,
        );
  };
  m.customProgramCacheKey = () => "fauna" + wave;
  return m;
}

/* ---------- textures ---------- */

function pixels(w, h, fn) {
  const data = new Uint8Array(w * h * 4);
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      for (const c of fn((i + 0.5) / w, (j + 0.5) / h, j * w + i))
        data[k++] = clamp(c, 0, 1) * 255;
  const tex = new T.DataTexture(data, w, h);
  tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
// fn receives the unit direction that SphereGeometry maps to the texel. Alpha marks dyed plumage.
const onSphere = (w, h, fn) =>
  pixels(w, h, (u, v) => {
    const a = u * TAU,
      b = (1 - v) * PI,
      s = sin(b);
    return fn(-cos(a) * s, cos(b), sin(a) * s);
  });
const downy = (x, y, z) =>
  0.86 + 0.14 * sin(x * 47 + sin(y * 31) * 2) * sin(z * 43 + y * 19);
const CREAM = [1, 0.953, 0.863],
  ROSY = [1, 0.56, 0.5];
const coat = (inner, x, y, z, k) => {
  const d = downy(x, y, z);
  return [...inner.map((c) => lerp(c, d, k)), k];
};
const bodyMap = () =>
  onSphere(256, 128, (x, y, z) => {
    if (z > 0) return coat(CREAM, x, y, z, 1);
    const d = hypot(x / 0.73, (y + 0.08) / 0.98);
    return coat(
      CREAM,
      x,
      y,
      z,
      smooth(d + 0.01 * sin(atan2(y, x) * 40), 0.94, 1),
    );
  });
const headMap = () =>
  onSphere(512, 256, (x, y, z) => {
    if (z > 0.1) return coat(CREAM, x, y, z, 1);
    const ax = abs(x),
      lobe = hypot((ax - 0.35) / 0.43, (y - 0.15) / 0.5) - 1,
      cheek = hypot(x / 0.8, (y + 0.36) / 0.56) - 1;
    const h = clamp(0.5 + (0.5 * (cheek - lobe)) / 0.16, 0, 1),
      d = lerp(cheek, lobe, h) - 0.16 * h * (1 - h);
    const blush =
      0.85 * (1 - smooth(hypot(ax - 0.59, (y + 0.25) * 1.25), 0.03, 0.22));
    return coat(
      CREAM.map((c, i) => lerp(c, ROSY[i], blush)),
      x,
      y,
      z,
      smooth(d, -0.02, 0.03),
    );
  });

// Eight handmade flags, painted without any writing. The ground of each cloth takes the dye.
function flagMap() {
  const W = 1024,
    H = 384,
    w = W / 4,
    h = H / 2;
  const paint = (mask) => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    const ink = (color) =>
      (g.fillStyle = g.strokeStyle = mask ? "#000" : color);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.lineCap = g.lineJoin = "round";
    const oval = (x, y, a, b, r = 0) => {
      g.beginPath();
      g.ellipse(x, y, a, b, r, 0, TAU);
      g.fill();
    };
    const poly = (n, a, b, turn = -PI / 2) => {
      g.beginPath();
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? b : a,
          q = turn + (i * PI) / n;
        g.lineTo(cos(q) * r, sin(q) * r);
      }
      g.closePath();
      g.fill();
    };
    const art = [
      () => {
        ink("#ff4d6d");
        g.beginPath();
        g.moveTo(0, 56);
        g.bezierCurveTo(-96, -8, -52, -76, 0, -28);
        g.bezierCurveTo(52, -76, 96, -8, 0, 56);
        g.fill();
      },
      () => {
        ink("#fff6d8");
        poly(5, 68, 32);
        ink("#ffb71c");
        poly(5, 49, 23);
      },
      () => {
        ink("#fff8ec");
        oval(-10, 0, 60, 34);
        g.beginPath();
        g.moveTo(36, 0);
        g.lineTo(82, -34);
        g.lineTo(82, 34);
        g.fill();
        ink("#1d3357");
        oval(-42, -8, 7, 8);
        ink("#ff8b3d");
        for (let k = 0; k < 3; k++) oval(-12 + k * 19, 2, 4, 15);
      },
      () => {
        ink("#ffffff");
        g.lineWidth = 11;
        for (let k = 0; k < 6; k++) {
          g.save();
          g.rotate((k * PI) / 3);
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(0, -64);
          g.moveTo(-17, -56);
          g.lineTo(0, -38);
          g.lineTo(17, -56);
          g.stroke();
          g.restore();
        }
      },
      () => {
        ink("#22315a");
        oval(0, 0, 62, 60);
        ink("#fff6e2");
        oval(-22, -6, 25, 30);
        oval(22, -6, 25, 30);
        oval(0, 20, 42, 27);
        ink("#101a33");
        oval(-20, -7, 9, 12);
        oval(20, -7, 9, 12);
        ink("#ff9423");
        oval(0, 13, 15, 9);
      },
      () => {
        ink("#fff6e0");
        for (let k = -2; k <= 2; k++) {
          g.save();
          g.rotate(0.04 * k);
          g.fillRect(k * 54 - 12, -110, 25, 220);
          g.restore();
        }
        ink("#ff5a5f");
        oval(0, 0, 39, 39);
      },
      () => {
        ink("#ffe27a");
        poly(10, 72, 45);
        ink("#ff9e2c");
        oval(0, 0, 35, 35);
        ink("#7a3416");
        oval(-12, -6, 4, 6);
        oval(12, -6, 4, 6);
        g.lineWidth = 5;
        g.beginPath();
        g.arc(0, 2, 15, 0.35, PI - 0.35);
        g.stroke();
      },
      () => {
        // Two orange webbed footprints.
        ink("#ff8a1c");
        for (const k of [-1, 1]) {
          g.save();
          g.translate(k * 35, k * 12);
          g.rotate(k * 0.16);
          oval(0, 22, 16, 19);
          for (let j = -1; j <= 1; j++) oval(j * 19, -16, 10, 25, j * 0.42);
          g.restore();
        }
      },
    ];
    art.forEach((draw, n) => {
      g.save();
      g.beginPath();
      g.rect((n % 4) * w, floor(n / 4) * h, w, h);
      g.clip();
      g.translate(((n % 4) + 0.5) * w, (floor(n / 4) + 0.5) * h);
      g.rotate(0.05 * sin(n * 4));
      draw();
      // Uneven hand stitching around the hem.
      ink("#fffaf0");
      g.lineWidth = 6;
      g.setLineDash([17, 13]);
      g.strokeRect(-w / 2 + 15, -h / 2 + 15, w - 30, h - 30);
      g.restore();
    });
    return g.getImageData(0, 0, W, H).data;
  };
  const color = paint(false),
    mask = paint(true);
  return pixels(W, H, (u, v, k) => {
    k *= 4;
    return [
      color[k] / 255,
      color[k + 1] / 255,
      color[k + 2] / 255,
      mask[k] / 255,
    ];
  });
}

/* ---------- modelling ---------- */

const DYE = [1, 0, 0],
  RAW = [0, 0, 0],
  LIT = [0, 0.9, 0],
  MAP = [0, 0, 1];
const _o = new T.Object3D();
// Collects primitives into one geometry. `shade` may recolour vertices: (x, y, z, index) -> [color, kit].
function sculpt(build) {
  const pos = [],
    nor = [],
    col = [],
    uvs = [],
    kits = [],
    idx = [];
  const c = new T.Color();
  function add(
    geo,
    color,
    p = [0, 0, 0],
    s = [1, 1, 1],
    r = [0, 0, 0],
    kit = RAW,
    shade,
  ) {
    _o.position.set(...p);
    _o.scale.set(...(s.length ? s : [s, s, s]));
    _o.rotation.set(...r);
    _o.updateMatrix();
    const base = pos.length / 3,
      P0 = geo.attributes.position,
      g = geo.clone().applyMatrix4(_o.matrix),
      P = g.attributes.position,
      N = g.attributes.normal,
      U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      uvs.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      const [tone, k] = shade?.(P0.getX(i), P0.getY(i), P0.getZ(i), i) ?? [];
      c.set(tone ?? color);
      col.push(c.r, c.g, c.b);
      kits.push(...(k ?? kit));
    }
    if (g.index) for (const i of g.index.array) idx.push(i + base);
    else for (let i = 0; i < P.count; i++) idx.push(i + base);
  }
  build(add);
  const g = new T.BufferGeometry();
  for (const [name, list, n] of [
    ["position", pos, 3],
    ["normal", nor, 3],
    ["color", col, 3],
    ["uv", uvs, 2],
    ["kit", kits, 3],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(list, n));
  g.setIndex(idx);
  return g;
}
function deform(geo, fn) {
  const P = geo.attributes.position,
    v = new T.Vector3();
  for (let i = 0; i < P.count; i++) {
    fn(v.fromBufferAttribute(P, i));
    P.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
const ball = (a = 8, b = 6) => new T.SphereGeometry(1, Math.min(a, 7), Math.min(b, 5)),
  tube = (r, h, n = 7, top = r) => new T.CylinderGeometry(top, r, h, Math.min(n, 8)),
  hoop = (R, r, n = 12, m = 4, arc = TAU) =>
    new T.TorusGeometry(R, r, Math.min(m, 4), Math.min(n, 10), arc),
  dome = (part, n = 8) => new T.SphereGeometry(1, Math.min(n, 8), 4, 0, TAU, 0, PI * part);
const flat = [PI / 2, 0, 0];

// Same proportions as the hero.
const HEAD = [0.425, 0.395, 0.395],
  NECK = 0.87,
  SKULL = 0.315;
const onHead = (x, y, k = 1) => [
  x * HEAD[0] * k,
  y * HEAD[1] * k,
  -Math.sqrt(max(0, 1 - x * x - y * y)) * HEAD[2] * k,
];
const EYE = 0.1 * HEAD[1],
  BEAK = onHead(0, -0.17, 0.95);
// Euler that points +Z along a direction.
const facing = (x, y, z) => [-atan2(y, hypot(x, z)), atan2(x, z), 0];

const bill = (w, h, l, droop) =>
  deform(ball(10, 7), (v) => {
    const f = smooth(-v.z, -0.1, 1);
    v.set(
      v.x * w * (1 - 0.62 * f),
      v.y * h * (1 - 0.45 * f) - droop * f,
      v.z * l,
    );
  });

function models() {
  const m = {};
  m.body = sculpt((add) => {
    const g = deform(new T.SphereGeometry(1, 9, 6), (v) => {
      const pear = 1 - 0.13 * smooth(v.y, -0.2, 1);
      v.set(
        v.x * 0.445 * pear,
        v.y * 0.46,
        v.z * 0.415 * pear - 0.02 * (1 - v.y * v.y),
      );
    });
    add(g, 0xffffff, [0, 0.58, 0], [1, 1, 1], [0, 0, 0], MAP);
    add(
      ball(8, 6),
      0xeeeeee,
      [0, 0.55, 0.45],
      [0.11, 0.055, 0.17],
      [-0.7, 0, 0],
      DYE,
    );
  });
  m.head = sculpt((add) => {
    add(
      new T.SphereGeometry(1, 9, 6),
      0xffffff,
      [0, SKULL, 0],
      HEAD,
      [0, 0, 0],
      MAP,
    );
    for (const [x, h, r] of [
      [0, 0.1, 0],
      [0.03, 0.08, -0.5],
      [-0.03, 0.074, 0.5],
    ])
      add(
        ball(6, 5),
        0xf4f4f4,
        [x, SKULL + 0.4, 0.02],
        [0.03, h, 0.04],
        [0.25, 0, r],
        DYE,
      );
    const b = BEAK;
    add(bill(0.108, 0.056, 0.135, 0.022), 0xff8a12, [
      b[0],
      SKULL + b[1] + 0.014,
      b[2],
    ]);
    for (const s of [-1, 1]) {
      const p = onHead(s * 0.33, 0.52, 1.0);
      add(
        ball(6, 5),
        0x26304c,
        [p[0], SKULL + p[1], p[2]],
        [0.05, 0.013, 0.013],
        [0, 0, s * -0.22],
      );
    }
  });
  m.jaw = sculpt((add) => {
    add(bill(0.088, 0.034, 0.105, 0.004), 0xf06a08, [0, -0.012, -0.004]);
    add(bill(0.066, 0.02, 0.078, 0), 0xe0405a, [0, 0.009, -0.008]);
  });
  const eyes = (draw) =>
    sculpt((add) => {
      for (const s of [-1, 1]) {
        const p = onHead(s * 0.345, 0.1, 0.975);
        draw(add, [p[0], 0, p[2]], facing(p[0] * 0.7, EYE * 0.6, p[2] * 2));
      }
    });
  m.eyes = eyes((add, p, r) => {
    add(ball(12, 8), 0x090b14, p, [0.098, 0.124, 0.05], r, RAW, (x, y, z) =>
      z > 0.2 && y < -0.12 && hypot(x, y) < 0.8 ? [0x6b3a1c, RAW] : [],
    );
    // Both catchlights sit up and to the viewer's left on each eye.
    add(
      ball(8, 6),
      0xffffff,
      [p[0] + 0.03, 0.05, p[2] - 0.043],
      [0.032, 0.037, 0.014],
      r,
      LIT,
    );
    add(
      ball(6, 4),
      0xffffff,
      [p[0] - 0.033, -0.043, p[2] - 0.045],
      [0.015, 0.017, 0.008],
      r,
      LIT,
    );
  });
  m.happy = eyes((add, p, r) =>
    add(
      hoop(0.078, 0.02, 12, 6, PI),
      0x090b14,
      [p[0], -0.03, p[2] - 0.02],
      [1, 1.15, 1],
      r,
    ),
  );
  m.flipper = sculpt((add) => {
    const g = deform(ball(8, 8), (v) => {
      const f = (1 - v.y) / 2,
        w = 0.135 * (1 - 0.35 * smooth(f, 0.45, 1));
      v.set(
        v.x * 0.05 * (1 - 0.35 * f) + 0.09 * f * f,
        0.05 - f * 0.56,
        v.z * w,
      );
    });
    add(g, 0xe9e9e9, [0, 0, 0], [1, 1, 1], [0, 0, 0], DYE);
  });
  m.foot = sculpt((add) => {
    add(ball(8, 5), 0xff8412, [0, 0.03, 0.02], [0.085, 0.045, 0.1]);
    for (let k = -1; k <= 1; k++)
      add(
        ball(6, 4),
        0xff9420,
        [k * 0.066, 0.028, -0.09],
        [0.042, 0.032, 0.088],
        [0, -k * 0.34, 0],
      );
  });
  // Striped knitted wraps. Undyed stripes stay cream.
  const stripe = (n) => (x, y) =>
    floor(((atan2(y, x) / TAU + 1) * n) % 2)
      ? [0xfff4df, RAW]
      : [0xffffff, DYE];
  m.scarf = sculpt((add) => {
    add(
      hoop(0.33, 0.092, 24, 6),
      0xffffff,
      [0, -0.036, 0],
      [1, 0.96, 0.9],
      flat,
      DYE,
      stripe(8),
    );
    add(
      hoop(0.315, 0.082, 20, 6),
      0xf0f0f0,
      [0, 0.05, 0],
      [1, 0.96, 0.86],
      flat,
      DYE,
    );
    add(
      ball(10, 8),
      0xffffff,
      [0.2, -0.02, -0.34],
      [0.085, 0.08, 0.07],
      [0, 0, 0],
      DYE,
    );
  });
  m.tail = sculpt((add) => {
    add(
      new T.BoxGeometry(0.58, 0.16, 0.05, 4, 1, 1).translate(0.29, 0, 0),
      0xffffff,
      undefined,
      undefined,
      undefined,
      DYE,
      (x) => (floor(x / 0.0725 + 0.5) % 4 > 1 ? [0xfff4df, RAW] : []),
    );
    for (let k = 0; k < 4; k++)
      add(
        tube(0.013, 0.08, 5),
        0xfff4df,
        [0.61, -0.06 + k * 0.04, 0],
        [1, 1, 1],
        [0, 0, PI / 2],
      );
  });
  m.flag = sculpt((add) => {
    add(tube(0.02, 1.5, 7), 0xb0703c, [0, 0.42, 0]);
    add(ball(8, 6), 0xffc52e, [0, 1.19, 0], [0.045, 0.045, 0.045]);
    const g = new T.PlaneGeometry(0.88, 0.6, 5, 2).translate(0.45, 0.84, 0);
    // Canvas rows run downwards.
    const U = g.attributes.uv;
    for (let i = 0; i < U.count; i++)
      U.setXY(i, lerp(0.02, 0.98, U.getX(i)), lerp(0.98, 0.02, U.getY(i)));
    add(g, 0xffffff, undefined, undefined, undefined, MAP);
  });
  m.tube = sculpt((add) => {
    const g = new T.TorusGeometry(0.555, 0.262, 5, 10).toNonIndexed();
    const P = g.attributes.position;
    add(g, 0xffffff, [0, 0.25, 0], [1, 1, 0.95], flat, DYE, (x, y, z, i) => {
      const j = i - (i % 3);
      let a = 0,
        b = 0;
      for (let k = 0; k < 3; k++) {
        a += P.getX(j + k);
        b += P.getY(j + k);
      }
      return floor((atan2(b, a) / TAU + 1) * 10) % 2 ? [0xfffaf0, RAW] : [];
    });
    add(tube(0.42, 0.08, 20), 0xcccccc, [0, 0.1, 0], undefined, undefined, DYE);
    for (const s of [-1, 1])
      add(
        hoop(0.1, 0.026, 10, 6, PI),
        0x23345c,
        [s * 0.74, 0.43, 0],
        [1, 0.8, 1],
        [0, PI / 2, s * -0.6],
      );
  });
  m.balloons = sculpt((add) => {
    const spots = [
      [0, 2.55, 0, 0xffffff, DYE],
      [-0.42, 2.25, 0.1, 0xffcf33],
      [0.42, 2.3, -0.08, 0xff6f91],
      [-0.12, 2.1, -0.4, 0x4fd6ff],
      [0.16, 2.06, 0.4, 0xb388ff],
    ];
    for (const [x, y, z, c, kit = [0, 0.22, 0]] of spots) {
      add(
        ball(14, 10),
        c,
        [x, y, z],
        [0.29, 0.35, 0.29],
        [z * 0.4, 0, -x * 0.4],
        kit,
      );
      const l = hypot(x, y - 1.1, z);
      add(
        tube(0.008, l, 4),
        0xfff7e6,
        [x * 0.42, (y + 0.75) / 2 - 0.1, z * 0.42],
        [1, 1, 1],
        [z * 0.6, 0, -x * 0.6],
      );
    }
  });
  return m;
}

// One hat per world, so the locals look like locals.
function hats() {
  const band = (add, c, y, r, w, kit, t = 0.25) =>
    add(
      hoop(r, w, 24, 7),
      c,
      [0, y, 0.03],
      [1, 0.94, 1],
      [PI / 2 + t, 0, 0],
      kit,
    );
  return [
    // Bobble beanie
    (add) => {
      add(
        dome(0.4),
        0xffffff,
        [0, 0.03, 0.03],
        [0.45, 0.43, 0.43],
        [0.25, 0, 0],
        DYE,
        (x, y) => (y > 0.62 && y < 0.85 ? [0xfff4df, RAW] : []),
      );
      band(add, 0xfff4df, 0.165, 0.415, 0.052);
      add(
        new T.IcosahedronGeometry(1, 1),
        0xfffaf0,
        [0, 0.49, 0.15],
        [0.115, 0.115, 0.115],
      );
    },
    // Straw sun hat
    (add) => {
      add(
        tube(0.62, 0.03, 26, 0.58),
        0xe9bd62,
        [0, 0.24, 0.06],
        undefined,
        [0.3, 0, 0.06],
      );
      add(
        dome(0.5),
        0xf3cd78,
        [0, 0.24, 0.06],
        [0.35, 0.29, 0.34],
        [0.3, 0, 0.06],
      );
      add(
        hoop(0.35, 0.035, 24, 6),
        0xffffff,
        [0, 0.28, 0.07],
        [1, 1, 1],
        [PI / 2 + 0.3, 0.06, 0],
        DYE,
      );
    },
    // Diving mask pushed up, with a snorkel
    (add) => {
      band(add, 0xffffff, 0.2, 0.395, 0.03, DYE, 0.3);
      add(
        hoop(0.15, 0.036, 20, 7),
        0xffffff,
        [0, 0.305, -0.31],
        [1.5, 0.82, 1],
        [0.75, 0, 0],
        DYE,
      );
      add(
        ball(14, 6),
        0x9defff,
        [0, 0.302, -0.3],
        [0.21, 0.115, 0.03],
        [0.75, 0, 0],
        [0, 0.3, 0],
      );
      add(
        tube(0.032, 0.56, 9),
        0xfff3d6,
        [-0.45, 0.3, 0.03],
        undefined,
        [0.12, 0, 0.1],
      );
      add(
        tube(0.036, 0.1, 9),
        0xff7a2e,
        [-0.475, 0.57, 0.062],
        undefined,
        [0.12, 0, 0.1],
        LIT,
      );
    },
    // Lopsided top hat
    (add) => {
      const r = [0.16, 0, -0.14];
      add(tube(0.4, 0.035, 24), 0x2b2540, [0.02, 0.33, 0.05], undefined, r);
      add(
        tube(0.25, 0.4, 20, 0.29),
        0x38304f,
        [0.05, 0.53, 0.083],
        undefined,
        r,
      );
      add(
        tube(0.263, 0.09, 20),
        0xffffff,
        [0.03, 0.39, 0.06],
        undefined,
        r,
        DYE,
      );
      add(
        ball(8, 6),
        0xffd257,
        [0.03, 0.39, -0.205],
        [0.035, 0.035, 0.02],
        r,
        LIT,
      );
    },
    // Glowing earmuffs
    (add) => {
      add(hoop(0.425, 0.028, 22, 7, PI), 0xf2f6ff, [0, 0, 0.02]);
      for (const s of [-1, 1]) {
        add(
          new T.IcosahedronGeometry(1, 1),
          0xffffff,
          [s * 0.43, -0.02, 0.02],
          [0.09, 0.15, 0.15],
          undefined,
          [1, 0.75, 0],
        );
        add(
          tube(0.075, 0.05, 14),
          0xffffff,
          [s * 0.51, -0.02, 0.02],
          undefined,
          [0, 0, PI / 2],
          LIT,
        );
      }
    },
    // Lava patrol helmet with a lamp
    (add) => {
      add(
        dome(0.45),
        0xffffff,
        [0, 0.05, 0.03],
        [0.46, 0.44, 0.45],
        [0.25, 0, 0],
        DYE,
      );
      add(
        tube(0.52, 0.03, 26, 0.48),
        0xffffff,
        [0, 0.17, 0.06],
        [1, 1, 1.05],
        [0.25, 0, 0],
        DYE,
      );
      add(
        hoop(0.45, 0.035, 18, 6, PI),
        0xffd257,
        [0, 0.055, 0.035],
        [1, 1, 1],
        [0, PI / 2, -0.25],
      );
      add(
        tube(0.1, 0.08, 14),
        0x4b4152,
        [0, 0.35, -0.355],
        undefined,
        [1.2, 0, 0],
      );
      add(
        ball(12, 8),
        0xfff0a8,
        [0, 0.365, -0.395],
        [0.083, 0.083, 0.03],
        [0.35, 0, 0],
        [0, 1.6, 0],
      );
    },
    // Toadstool cap
    (add) => {
      add(
        dome(0.5, 24),
        0xffffff,
        [0, 0.2, 0.06],
        [0.62, 0.4, 0.6],
        [0.24, 0, 0.05],
        [1, 0.16, 0],
      );
      add(
        tube(0.6, 0.04, 24, 0.61),
        0xfff0dc,
        [0, 0.19, 0.06],
        undefined,
        [0.24, 0, 0.05],
      );
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4,
          q = 0.25 + 0.42 * (k / 8),
          s = sin(q * PI * 0.72);
        add(
          ball(8, 5),
          0xd9fff2,
          [
            cos(a) * s * 0.6,
            0.21 + cos(q * PI * 0.72) * 0.39 + sin(a) * s * -0.14,
            0.09 + sin(a) * s * 0.58,
          ],
          [0.07, 0.04, 0.07],
          [0, 0, 0],
          LIT,
        );
      }
    },
  ].map(sculpt);
}

// What each crowd stands on or gathers around. Tops of the platforms are at y = 0, +X points away from the track.
function stages() {
  return [
    // A packed snow step, one per penguin
    (add) => {
      add(tube(0.6, 1, 11, 0.44), 0xe4f0ff, [0, -0.54, 0]);
      add(ball(12, 6), 0xffffff, [0, -0.05, 0], [0.47, 0.06, 0.47]);
      for (let k = 0; k < 4; k++)
        add(
          ball(7, 5),
          0xf4f9ff,
          [0.5 * cos(k * 1.7), -0.8, 0.5 * sin(k * 1.7)],
          [0.22, 0.2, 0.22],
        );
    },
    // A striped parasol with a picnic basket
    (add) => {
      add(tube(0.035, 3.1, 8), 0xfff1d8, [0, 1.35, 0], undefined, [0, 0, 0.08]);
      const g = new T.ConeGeometry(1.5, 0.62, 8, 1, true).toNonIndexed();
      const shade = (x, y, z, i) =>
        floor(i / 6) % 2 ? [0xff5b45, [0, 0.1, 0]] : [0xfff3d6, [0, 0.1, 0]];
      add(g, 0xffffff, [-0.12, 2.86, 0], undefined, [0, 0, 0.08], RAW, shade);
      add(ball(8, 6), 0xffc52e, [-0.15, 3.2, 0], [0.07, 0.07, 0.07]);
      add(new T.BoxGeometry(0.5, 0.3, 0.36), 0xb87335, [0.35, 0.13, 0.25]);
      add(new T.BoxGeometry(0.54, 0.05, 0.4), 0x35c3b2, [0.35, 0.3, 0.25]);
    },
    // A log raft with a palm leaf mast
    (add) => {
      for (let k = -3; k <= 3; k++)
        add(
          tube(0.25, 3.3 + 0.3 * cos(k * 3), 9),
          k % 2 ? 0xb9783e : 0xd0934f,
          [k * 0.47, -0.22, 0],
          undefined,
          flat,
        );
      for (const z of [-1.1, 1.1])
        add(tube(0.07, 3.35, 7), 0xffe2a4, [0, 0.0, z], undefined, [
          0,
          0,
          PI / 2,
        ]);
      add(tube(0.05, 2.7, 7), 0x9c5f30, [1.35, 1.2, 0]);
      for (let k = 0; k < 7; k++) {
        const a = (k * TAU) / 7;
        add(
          ball(8, 5),
          k % 2 ? 0x35b765 : 0x57d273,
          [1.35 + 0.62 * cos(a), 2.43, 0.62 * sin(a)],
          [0.72, 0.05, 0.2],
          [0, -a, -0.32],
        );
      }
      for (const z of [-1.25, 1.25])
        add(
          hoop(0.27, 0.095, 16, 7),
          z < 0 ? 0xff6a4d : 0xffd23e,
          [-1.72, -0.06, z],
          undefined,
          [0, PI / 2, 0],
        );
    },
    // A timber deck slung between two houses, with festoon lamps
    (add) => {
      for (let k = 0; k < 7; k++)
        add(new T.BoxGeometry(0.36, 0.12, 2.8), k % 2 ? 0xa4683d : 0xb67a49, [
          -1.15 + k * 0.385,
          -0.06,
          0,
        ]);
      for (const z of [-1.25, 1.25]) {
        add(new T.BoxGeometry(0.15, 7, 0.15), 0x6d4229, [-1.0, -3.6, z]);
        add(new T.BoxGeometry(0.13, 2.7, 0.13), 0x6d4229, [-1.24, 1.3, z]);
      }
      for (const y of [0.24, 0.48])
        add(new T.BoxGeometry(0.08, 0.09, 2.7), 0xd8995a, [-1.26, y, 0]);
      for (let k = 0; k < 9; k++) {
        const u = k / 4 - 1,
          y = 2.28 + 0.33 * u * u;
        add(
          ball(8, 6),
          [0xffd35c, 0xff7d6b, 0x7be3ff][k % 3],
          [-1.24, y, u * 1.22],
          [0.085, 0.105, 0.085],
          undefined,
          [0, 1.3, 0],
        );
        if (k < 8)
          add(
            tube(0.012, 0.34, 4),
            0x3a2b2b,
            [-1.24, 2.4 + 0.33 * (u + 0.125) ** 2, (u + 0.125) * 1.22],
            undefined,
            [PI / 2 - (u + 0.125) * 0.6, 0, 0],
          );
      }
    },
    // A drifting ice floe
    (add) => {
      add(
        tube(0.45, 2.4, 9, 1.85),
        0x77b9f5,
        [0, -1.36, 0],
        undefined,
        undefined,
        [0, 0.12, 0],
      );
      add(tube(1.85, 0.18, 9, 1.72), 0xeaf8ff, [0, -0.09, 0]);
      for (const [x, z, h, c] of [
        [1.3, -0.85, 1.5, 0x74e7ff],
        [1.5, -0.35, 0.9, 0xa892ff],
        [1.25, 0.95, 1.15, 0x8ff4ff],
      ])
        add(
          new T.ConeGeometry(0.2, h, 5),
          c,
          [x, h * 0.42, z],
          undefined,
          [z * 0.2, 0, -0.16],
          [0, 0.6, 0],
        );
    },
    // A basalt lookout with torches
    (add) => {
      for (let k = 0; k < 7; k++) {
        const a = (k * TAU) / 6,
          r = k < 6 ? 1.16 : 0;
        add(tube(0.7, 7, 6, 0.69), k % 2 ? 0x5b4652 : 0x6d5560, [
          r * cos(a),
          -3.5 - 0.04 * (k % 3),
          r * sin(a),
        ]);
        if (k < 6)
          add(
            tube(0.71, 0.13, 6),
            0xff6a1f,
            [r * cos(a), -1.5 - 0.35 * (k % 3), r * sin(a)],
            undefined,
            undefined,
            LIT,
          );
      }
      for (const z of [-1.35, 1.35]) {
        add(tube(0.05, 1.7, 7, 0.07), 0x3a2b33, [0.95, 0.85, z]);
        add(
          new T.ConeGeometry(0.16, 0.5, 7),
          0xffa726,
          [0.95, 1.93, z],
          undefined,
          undefined,
          [0, 1.5, 0],
        );
        add(
          new T.ConeGeometry(0.085, 0.3, 6),
          0xfff0a0,
          [0.95, 1.9, z - 0.09],
          undefined,
          undefined,
          [0, 1.5, 0],
        );
      }
    },
    // A broad toadstool terrace
    (add) => {
      add(tube(0.7, 2.6, 12, 0.5), 0xcfc7ea, [0, -1.7, 0]);
      add(
        dome(0.5, 26),
        0x9a4fe0,
        [0, -0.55, 0],
        [2.05, 0.56, 2.05],
        undefined,
        [0, 0.14, 0],
      );
      add(
        tube(1.5, 0.12, 22, 2.04),
        0xffd9f3,
        [0, -0.6, 0],
        undefined,
        undefined,
        [0, 0.3, 0],
      );
      for (let k = 0; k < 11; k++) {
        const a = k * 2.4;
        add(
          ball(8, 5),
          k % 2 ? 0x7dffe0 : 0xffa6ee,
          [1.76 * cos(a), -0.24, 1.76 * sin(a)],
          [0.17, 0.09, 0.17],
          undefined,
          LIT,
        );
      }
    },
  ].map(sculpt);
}

/* ---------- casting ---------- */

const COATS = [
  0x4656b8, 0xa34f7d, 0x1f8f94, 0x8a5a3c, 0x6f86ad, 0xc4573c, 0x4b9560,
  0x9168c4,
].map((c) => new T.Color(c));
const YARN = [
  0xffc21f, 0x25c9e8, 0xff6fa3, 0x8fdc4a, 0xff8534, 0xb98cff, 0x2f7bff,
  0x34d6a2,
].map((c) => new T.Color(c));
const CLOTH = [
  0x2f8cf0, 0xff5d5d, 0x18b8a6, 0x4a6df0, 0xffcf3f, 0xff8f3a, 0x3cc3ff,
  0xfff0c4,
].map((c) => new T.Color(c));

// Tiles of every eight that hold a crowd. Gaps avoid gates, whales, arches, kitchens and lava jets.
const SCHEDULE = [
  [0, 2, 3, 4, 5, 7],
  [0, 2, 4, 5, 7],
  [0, 2, 3, 5, 7],
  [0, 2, 3, 5, 7],
  [0, 2, 4, 5, 7],
  [0, 3, 4, 7],
  [0, 1, 3, 5, 7],
];
// Where crowds and sledders belong, measured outwards from the playable edge.
const STAGE = [0, 2.4, 3.35, 2.55, 3.15, 3.35, 3.5];
const LANE = [1.32, 2.05, 2.05, 1.32, 2.9, 1.65, 2.05];
const FLOATS = [0, 0, 0, 1, 1, 0, 0];
const KID = 0.54;
const SPOTS = [
  [-0.75, -0.98],
  [-0.8, 0.04],
  [-0.72, 1.02],
  [0.42, -0.52],
  [0.42, 0.62],
];
const POWDER = [
  [0xffffff, 0xd3ecff],
  [0xffd98a, 0xf3a14e],
  [0xf2ffff, 0x8ff2ff],
  [0xffe9a0, 0xffffff],
  [0x9df3ff, 0xc3a8ff],
  [0xffb03a, 0xff5a1c],
  [0x7dffe0, 0xff9bea],
].map((p) => p.map((c) => new T.Color(c)));
const PARTY = [0xffcf33, 0xff5f7e, 0x46d4ff, 0x7be36a, 0xffffff, 0xb98cff].map(
  (c) => new T.Color(c),
);

/* ---------- reading the scenery ---------- */

// Footprint scale by prop: tree skirts and mushroom caps are wider than the part you could bump into.
const SOLID = {
  pine: 0.62,
  cap0: 0.36,
  cap1: 0.36,
  cap2: 0.36,
  palm: 0.25,
  mesa: 0.86,
  spire: 0.86,
  island: 0.9,
  basalt: 0.88,
  cactus: 0.9,
  boulder: 0.9,
  stump: 0.9,
  barrier: 1,
  lavarock: 1,
  crystal: 0.8,
  buoy: 1,
  puff: 1,
  chimney: 1,
};
function surveyor(scene, own) {
  const kinds = new Map();
  for (const [name, k] of Object.entries(SOLID))
    kinds.set(prop(name).geometry, { name, k });
  const surveyed = new WeakMap();
  function survey(group, start) {
    const rects = [];
    for (const list of [group.children, group.children[1].children])
      for (const o of list) {
        const kind = o.isMesh && kinds.get(o.geometry);
        if (!kind) continue;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox,
          k = kind.k * 0.5,
          c = abs(cos(o.rotation.y)),
          n = abs(sin(o.rotation.y)),
          w = (b.max.x - b.min.x) * k * o.scale.x,
          l = (b.max.z - b.min.z) * k * o.scale.z,
          s = start - o.position.z;
        rects.push({
          name: kind.name,
          s,
          x: o.position.x - road(s),
          hx: w * c + l * n,
          hs: w * n + l * c,
        });
      }
    return rects;
  }
  const tiles = new Map();
  return {
    tiles,
    // World tiles are the scene's only groups made of a ground mesh followed by a group of small props.
    refresh(s) {
      tiles.clear();
      for (const g of scene.children) {
        if (g === own || !g.isGroup || !g.children[0]?.isMesh) continue;
        if (!g.children[1]?.isGroup || !g.children[0].receiveShadow) continue;
        const i = Math.round((s - g.position.z) / size);
        if (abs(s - g.position.z - i * size) > 3) continue;
        if (!surveyed.has(g)) surveyed.set(g, survey(g, i * size));
        tiles.set(i, g);
      }
    },
    blocked(s, x, r, only) {
      const n = floor(s / size);
      for (let i = n - 1; i <= n + 1; i++) {
        const list = tiles.has(i) && surveyed.get(tiles.get(i));
        if (list)
          for (const o of list)
            if (
              (!only || o.name === only) &&
              ((o.s - s) / (o.hs + r)) ** 2 + ((o.x - x) / (o.hx + r)) ** 2 <
                1 + (o.name === "barrier")
            )
              return o;
      }
      return null;
    },
  };
}

// The visible height beside the track, including Pine Valley's snow banks and Old Town's kerb.
const KNOTS = [5, 5.6, 5.8, 6.1, 7.5, 9, 12, 17, 24];
function verge(s, x) {
  const kind = zone(s),
    base = grade(s) + bank(s, x);
  if (kind !== 0 && kind !== 3) return base;
  const grow = edge(s) - 4.52,
    a = abs(x) - grow;
  if (a <= 5.6) return base;
  if (kind === 3) return base + (a < 5.95 ? 0.22 : 0);
  const side = Math.sign(x);
  const at = (q, a) =>
    a <= 5.6
      ? 0
      : min(1, (a - 5.6) * 1.35) * (0.47 + 0.17 * sin(0.83 * q + a * side)) +
        max(0, a - 8) * (0.12 + 0.08 * sin(0.081 * q + a * side * 0.07)) +
        0.16 * sin(a * 0.6 + q * 0.4);
  let k = 1;
  while (k < KNOTS.length - 1 && KNOTS[k] < a) k++;
  const u = clamp((a - KNOTS[k - 1]) / (KNOTS[k] - KNOTS[k - 1]), 0, 1),
    q = floor(s),
    row = (q) => lerp(at(q, KNOTS[k - 1]), at(q, KNOTS[k]), u);
  return base + lerp(row(q), row(q + 1), s - q);
}

// Side of the shoulder that belongs to the sledders. The crowd takes the other one.
function riderSide(start, half) {
  // Pine Valley's tractor sweeps one shoulder in the sixth tile, so use the other.
  if (zone(start) === 0 && half) return path(start + 144) >= 0 ? 1 : -1;
  return hash(start * 0.013 + half * 5.3) < 0.5 ? -1 : 1;
}

/* ---------- public API ---------- */

export function createFauna(scene) {
  const root = new T.Group();
  root.name = "PowderRushFauna";
  scene.add(root);
  const plumage = { roughness: 0.62, rim: 0.42 };
  const cast = models(),
    skins = {
      body: toy({ ...plumage, map: bodyMap() }),
      head: toy({ ...plumage, map: headMap() }),
      flipper: toy(plumage),
      eyes: toy({ roughness: 0.14 }),
      flag: toy({
        wave: true,
        map: flagMap(),
        side: T.DoubleSide,
        roughness: 0.85,
      }),
      tail: toy({ wave: true, roughness: 0.92 }),
      scarf: toy({ roughness: 0.92 }),
      tube: toy({ roughness: 0.28, rim: 0.25 }),
    };
  const plain = toy(),
    twoSided = toy({ side: T.DoubleSide });
  const shadows = new Set(["body"]);
  function pool(geometry, material, count, shadow) {
    const mesh = new T.InstancedMesh(geometry, material, count),
      dye = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    dye.setUsage(T.DynamicDrawUsage);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("dye", dye);
    mesh.frustumCulled = false;
    mesh.castShadow = !!shadow;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    root.add(mesh);
    return mesh;
  }
  const parts = {};
  for (const name in cast)
    parts[name] = pool(
      cast[name],
      skins[name] ?? plain,
      name === "flipper" || name === "foot" ? CAST * 2 : CAST,
      shadows.has(name),
    );
  const hat = hats().map((g) => pool(g, plain, CAST)),
    stage = stages().map((g, k) =>
      pool(g, k === 1 ? twoSided : plain, CAST, false),
    ),
    all = [...Object.values(parts), ...hat, ...stage];
  const white = new T.Color(0xffffff);
  function draw(mesh, matrix, color = white, w = 0) {
    const n = mesh.count;
    if (n >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(n, matrix);
    mesh.geometry.attributes.dye.setXYZW(n, color.r, color.g, color.b, w);
    mesh.count++;
  }

  /* ----- powder and confetti ----- */
  const DOTS = 96,
    dots = [],
    dust = new T.InstancedMesh(
      new T.IcosahedronGeometry(1),
      new T.MeshBasicMaterial(),
      DOTS,
    );
  dust.frustumCulled = false;
  dust.visible = false;
  for (let i = 0; i < DOTS; i++) dust.setColorAt(i, white);
  root.add(dust);
  let cursor = 0;
  function puff(p, color) {
    p.age = 0;
    dots[cursor] = p;
    dust.setColorAt(cursor, color);
    dust.instanceColor.needsUpdate = true;
    cursor = (cursor + 1) % DOTS;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ----- posing one penguin ----- */
  const M = new T.Matrix4(),
    B = new T.Matrix4(),
    H = new T.Matrix4(),
    W = new T.Matrix4(),
    L = new T.Matrix4(),
    P = new T.Vector3(),
    S = new T.Vector3(),
    Q = new T.Quaternion(),
    E = new T.Euler(),
    grip = new T.Vector3();
  const set = (m, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
    m.compose(
      P.set(x, y, z),
      Q.setFromEuler(E.set(rx, ry, rz, "YXZ")),
      S.set(sx, sy, sz),
    );
  const attach = (base, ...a) => M.multiplyMatrices(base, set(L, ...a));

  // W must hold the penguin's root. `a` is the pose, blended by the caller.
  function pose(p, a, t, kind) {
    const breathe = sin(t * 2.3 + p.phase),
      q = a.squash;
    set(
      B,
      0,
      0,
      0,
      a.lean,
      0,
      a.roll,
      1 - q * 0.5,
      1 + q + breathe * 0.008,
      1 - q * 0.5,
    );
    B.premultiply(W);
    draw(parts.body, B, p.coat, p.phase);
    set(H, 0, NECK, 0, a.nod, a.look, a.cock).premultiply(B);
    draw(parts.head, H, p.coat, p.phase);
    // Blinks fall at irregular moments for each penguin.
    const beat = t * 0.37 + p.phase * 3.1,
      lid = smooth(sin(beat * TAU) * sin(beat * 2.3), 0.93, 0.985);
    if (a.joy > 0.62) draw(parts.happy, attach(H, 0, SKULL + EYE, 0));
    else
      draw(
        parts.eyes,
        attach(
          H,
          0,
          SKULL + EYE,
          0,
          0,
          0,
          0,
          1,
          max(0.08, (1 - lid) * (1 + a.shock * 0.16)),
          1,
        ),
      );
    draw(parts.jaw, attach(H, BEAK[0], SKULL + BEAK[1], BEAK[2], -a.jaw));
    if (p.hat) draw(hat[kind], attach(H, 0, SKULL, 0), p.yarn, p.phase);
    for (const s of [-1, 1]) {
      const lift = s < 0 ? a.left : a.right;
      attach(B, s * 0.335, 0.79, 0, 0, s < 0 ? PI : 0, 0);
      M.multiply(set(L, 0, 0, 0, a.reach * -s, 0, lift));
      draw(parts.flipper, M, p.coat, p.phase);
      if (s > 0 && p.flag) grip.set(0.08, -0.45, 0).applyMatrix4(M);
      if (a.seated)
        draw(
          parts.foot,
          attach(
            B,
            s * 0.205,
            0.5,
            -0.5,
            1.2 + sin(t * 4.2 + s + p.phase) * 0.1,
            0,
            -s * 0.2,
          ),
        );
      else
        draw(
          parts.foot,
          attach(
            W,
            s * 0.17,
            max(0, a.step * s) * 0.1 - a.dangle * 0.05,
            -0.1,
            -a.dangle * 0.5,
            -s * 0.3,
            0,
          ),
        );
    }
    draw(parts.scarf, attach(B, 0, NECK, 0, 0, 0, a.cock * 0.35), p.yarn);
    if (a.seated)
      attach(
        B,
        0.16,
        0.86,
        0.3,
        0,
        -PI / 2 + 0.25 * sin(t * 2 + p.phase),
        0.25,
        1.1,
      );
    else
      attach(
        B,
        0.2,
        0.8,
        -0.38,
        -0.12 - a.joy * 0.2,
        0,
        -PI / 2 + 0.2 * sin(t * 3 + p.phase),
        0.75,
      );
    draw(parts.tail, M, p.yarn, p.phase);
    if (p.flag)
      draw(
        parts.flag,
        set(
          M,
          grip.x,
          grip.y,
          grip.z,
          -0.12,
          p.side > 0 ? 0 : PI,
          (a.right - 2.35) * 0.9,
          p.scale * p.flagSize,
        ),
        CLOTH[p.design],
        p.design,
      );
  }

  function penguin(seed, side, role) {
    const n = (k) => hash(seed * 7.77 + k * 3.31);
    const design = floor(n(1) * 8);
    return {
      side,
      role,
      seed,
      design,
      phase: n(2) * TAU,
      coat: COATS[floor(n(3) * COATS.length)],
      yarn: YARN[floor(n(4) * YARN.length)],
      scale: 1,
      flag: role === 1,
      flagSize: 0.95 + n(5) * 0.35,
      hat: n(6) < 0.82,
      delay: 2.2 + n(7) * 4,
      mood: 0,
      shock: 0,
      yaw: null,
    };
  }

  /* ----- crowds ----- */
  const survey = surveyor(scene, root),
    crowds = new Map();
  function gather(i, side) {
    const start = i * size,
      kind = zone(start),
      home = i >= 0 && i < 2,
      seed = i * 3.17 + side * 1.3 + kind * 0.71,
      crew = [],
      floorAt = [];
    const wanted = home ? 6 : 3 + floor(hash(seed) * 3);
    let first = floor(hash(seed + 4) * 6);
    const enlist = (s, x, y, scale) => {
      // Neighbours never share a routine, and every crowd has at least one flag.
      const k = crew.length,
        p = penguin(seed * 13 + k * 1.9, side, k === 1 ? 1 : (first + k) % 6);
      p.coat = COATS[(floor(hash(seed) * 8) + k * 3) % 8];
      p.yarn = YARN[(floor(hash(seed + 2) * 8) + k * 5) % 8];
      p.design = (floor(hash(seed + 3) * 8) + k * 3) % 8;
      crew.push(Object.assign(p, { s, x, y, scale, k }));
    };
    const tall = (k) =>
      hash(seed + k * 2.7) < 0.3 ? 0.76 : 1.05 + 0.2 * hash(seed + k);
    // Prefer places that an approaching rider can see past the trees.
    const hidden = (s, x) => {
      let n = 0;
      for (const u of [0.72, 0.8, 0.88])
        n += !!survey.blocked(s - 17 * (1 - u), x * u, 0.1);
      return n * 5;
    };
    let middle = start + (home && i === 0 ? 7 : 13);
    if (kind < 2) {
      // Find free standing room between the trees, or on the open sand.
      const room = [];
      for (let d = 2; d <= 24; d += 0.5)
        for (let k = 0; k < 6; k++) {
          const s = start + d,
            out = (kind ? 2.1 : 2.42) + k * 0.42,
            x = side * (edge(s) + out);
          if (zone(s + 1) !== kind || survey.blocked(s, x, 0.36)) continue;
          // On the opening screen, step out from behind the red flag posts.
          if (i === 0 && !kind && abs(abs(x) / (d + 5.3) - 0.435) < 0.045)
            continue;
          room.push({
            s,
            x,
            out,
            rank:
              abs(s - middle) + k * 0.8 + hash(d * 9 + k + seed) + hidden(s, x),
          });
        }
      room.sort((a, b) => a.rank - b.rank);
      const taken = [];
      for (const spot of room) {
        if (taken.length >= wanted + kind) break;
        const gap = kind && !taken.length ? 1.0 : 0.98;
        if (taken.every((o) => hypot(o.s - spot.s, o.x - spot.x) > gap))
          taken.push(spot);
      }
      if (taken.length < 2) return { crew, floorAt, kind, middle, side };
      if (kind) {
        // The parasol takes the rearmost place.
        const back = taken.reduce((a, b) => (b.out > a.out ? b : a));
        taken.splice(taken.indexOf(back), 1);
        floorAt.push({
          s: back.s,
          x: back.x,
          y: verge(back.s, back.x),
          turn: hash(seed),
        });
      }
      for (const { s, x, out } of taken) {
        // Snow steps lift every face above the fence rails.
        const y = verge(s, x) + (kind ? 0 : 0.5 + (out - 2.4) * 0.34);
        if (!kind) floorAt.push({ s, x, y, turn: s * 3 });
        enlist(s, x, y, tall(crew.length));
      }
      middle = taken.reduce((v, o) => v + o.s, 0) / taken.length;
    } else {
      const radius = kind === 3 ? 0 : 1.75;
      const spots = kind === 3 ? [11.5] : [13, 16, 10, 19, 7];
      const d = spots.find((d) => {
        const s = start + d;
        return (
          !radius || !survey.blocked(s, side * (edge(s) + STAGE[kind]), radius)
        );
      });
      if (d === undefined) return { crew, floorAt, kind, middle, side };
      middle = start + d;
      const x = side * (edge(middle) + STAGE[kind]);
      const rim = side * (edge(middle) + 1);
      const y =
        kind === 2 || kind === 6
          ? verge(middle, x) + (kind === 6 ? 0.95 : 0.34)
          : grade(middle) + bank(middle, rim) + (kind === 3 ? 0.3 : 0.12);
      const base = {
        s: middle,
        x,
        y,
        turn: 0,
        bob: kind === 2 ? 0.09 : kind === 4 ? 0.16 : 0,
      };
      floorAt.push(base);
      const most = kind === 3 ? 4 : 5;
      for (let k = 0; k < min(most, max(3, wanted)); k++) {
        const [u, v] = SPOTS[k];
        enlist(
          middle + v * (kind === 3 ? 0.95 : 1),
          x + side * u * (kind === 3 ? 0.85 : 1),
          y - (kind === 6 ? 0.09 * hypot(u, v) : 0),
          k > 2 ? 1.18 : tall(k),
        );
        crew.at(-1).base = base;
      }
    }
    return { crew, floorAt, kind, middle, side, tile: survey.tiles.get(i) };
  }
  function crowdSides(i) {
    if (i < 0) return [];
    const kind = zone(i * size);
    // Both sides turn out for the send-off, all the way down the first Pine Valley straight.
    if (i < (kind ? 2 : 4)) return [-1, 1];
    const q = i % 8;
    if (!SCHEDULE[kind].includes(q)) return [];
    const start = floor(i / 8) * chapter;
    return [-riderSide(start, +(q > 3))];
  }

  const a = {}; // One reused pose
  const lift = (x) => max(0, sin(x));
  function spectate(p, crowd, s, t, dt, x, menu, still) {
    const ahead = p.s - s,
      ease = (r) => 1 - exp(-r * dt);
    if (ahead < -10 || ahead > 96) return;
    // Sleepy when far away. Each penguin notices you at its own moment.
    const notice = smooth(52 - p.delay * 3 - ahead, 0, 14);
    const idle = 0.5 + 0.5 * sin(t * 0.7 + p.phase);
    const goal = menu ? 0.42 + 0.5 * smooth(idle, 0.35, 0.8) : notice;
    p.mood += (goal * (1 - p.shock) - p.mood) * ease(p.delay);
    p.shock += (+(still && ahead > -6 && ahead < 32) - p.shock) * ease(9);
    const m = p.mood,
      close = menu ? 0.4 : smooth(26 - ahead, 0, 16),
      tempo = t * (5.6 + (p.delay - 3) * 0.35) + p.phase;
    let hop = 0,
      left = 0.3 + 0.05 * sin(t * 2 + p.phase),
      right = left,
      reach = 0,
      roll = 0,
      spin = 0,
      step = 0;
    if (p.role === 0) {
      // Bounces with both flippers up.
      hop = abs(sin(tempo)) * 0.4;
      left = right = 2.45 + 0.3 * sin(tempo * 2);
    } else if (p.role === 1) {
      // Sweeps a flag from side to side.
      right = 2.35 + 0.5 * sin(tempo * 0.62);
      left = 1.1 + 0.4 * sin(tempo);
      roll = 0.09 * sin(tempo * 0.62);
      hop = lift(tempo) * 0.1;
    } else if (p.role === 2) {
      // Waves shyly and tips over to one side.
      left = 2.25 + 0.42 * sin(tempo * 1.35);
      right = 0.42;
      roll = 0.1;
      hop = lift(tempo * 0.5) ** 8 * 0.16;
    } else if (p.role === 3) {
      // Waddle dance.
      roll = 0.2 * sin(tempo * 0.8);
      left = 1.35 + 0.8 * sin(tempo * 0.8);
      right = 1.35 - 0.8 * sin(tempo * 0.8);
      step = sin(tempo * 0.8);
      hop = abs(sin(tempo * 0.8)) * 0.07;
    } else if (p.role === 4) {
      // Saves up one spinning leap for when you arrive.
      const u = menu
          ? (t * 0.23 + p.phase) % 1
          : clamp((19 - ahead) / 17, 0, 1),
        air = smooth(u, menu ? 0.8 : 0.1, 0.95);
      spin = air * TAU;
      hop = 0.95 * sin(air * PI) + lift(tempo) * 0.12;
      left = right = 0.9 + 1.6 * sin(air * PI) + 0.7 * close;
    } else {
      // Claps in front, on tiptoe.
      left = right = 0.55 + 0.42 * sin(tempo * 2.2);
      reach = 1.25;
      hop = lift(tempo * 1.1) * 0.13;
    }
    // Crowd members join a travelling wave now and then.
    const surge = lift(t * 1.9 - p.k * 0.55 + crowd.side) ** 10 * m;
    const e = m * (0.72 + 0.28 * close),
      gasp = p.shock;
    hop = hop * e + surge * 0.22;
    a.left = lerp(lerp(0.26, left, e), 2.75, max(surge * 0.8, gasp));
    a.right = lerp(
      lerp(p.flag ? 2.0 : 0.26, right, e),
      p.flag ? right : 2.75,
      max(surge * 0.8, gasp),
    );
    a.reach = lerp(reach * e, 0.35, gasp);
    a.roll = lerp(0.035 * sin(t * 1.3 + p.phase), roll, e);
    a.lean = -0.05 * e - gasp * 0.12;
    a.squash = clamp(
      0.05 * sin(tempo * 2) * e * (hop < 0.03 ? 1 : 0.4),
      -0.08,
      0.08,
    );
    a.step = step * e;
    a.dangle = smooth(hop, 0.05, 0.3);
    a.jaw = max(0.1 + e * (0.32 + 0.14 * sin(tempo * 2)), gasp * 0.6);
    a.joy =
      gasp > 0.3
        ? 0
        : e *
          (0.45 +
            0.45 * smooth(sin(t * 0.9 + p.phase * 2), -0.3, 0.5) +
            0.2 * close);
    a.shock = gasp;
    a.seated = false;

    const bob = p.base?.bob ? p.base.bob * sin(t * 1.3 + p.base.s) : 0;
    const px = road(p.s) - road(s) + p.x,
      py = p.y - grade(s) + bob;
    // Turn to follow the hero, or the camera on the opening screen.
    const aim = atan2(-((menu ? 0.4 : x) - px), -((menu ? 4 : 0.5) + ahead)),
      rest = (p.side * PI) / 2,
      turn = rest + clamp(wrap(aim - rest), -0.95, 0.95);
    if (p.yaw === null) p.yaw = turn;
    p.yaw += wrap(turn - p.yaw) * ease(5);
    const chat = 0.5 * sin(t * 0.6 + p.phase) * (1 - e);
    a.look = clamp(wrap(aim - p.yaw), -0.9, 0.9) * max(e, 0.35) + chat;
    a.nod = 0.05 * sin(tempo) * e - gasp * 0.1 - 0.08;
    a.cock = (p.role === 2 ? 0.2 : 0.07) * sin(t * 1.5 + p.phase);
    set(W, px, py + hop * p.scale, -ahead, 0, p.yaw + spin, 0, p.scale);
    pose(p, a, t, crowd.kind);
  }

  /* ----- sledding friends ----- */
  // Each run is a function of distance alone: wait ahead, push off, ride beside you, then drop back.
  const HOLD = 5.8;
  // Phones only see the middle of the piste, so the send-off waits further in and clears out at the start.
  let narrow = 0;
  function lead(run, s, k) {
    const u = s - run.from,
      hold = HOLD + k * 2.5;
    if (run.home) {
      if (u <= run.length)
        return lerp(4.1 + k * 1.9 + narrow * 4.2, hold, smooth(u, 0, 26));
    } else if (u < 32)
      return u < 0 ? hold + 16 - u : hold + 16 * (1 - u / 32) ** 2;
    const v = max(0, u - run.length);
    return hold - (v < 30 ? (v * v) / 60 : 15 + (v - 30));
  }
  // Lateral offset from the edge. Pine Valley and Old Town have a flag post on every other tile.
  function lane(run, d, kind) {
    let out = run.floats && !FLOATS[kind] ? 1.6 : LANE[kind];
    if (run.home) out = lerp(0.56, out, smooth(d, 10.5, 24));
    const i = floor(d / size),
      post = kind === 0 && i % 2 === 0 ? abs(d - i * size - 8) : 99;
    out = lerp(0.56, out, smooth(post, 0.9, 5));
    const swing = kind === 0 || kind === 3 ? 0.04 : 0.34;
    for (const o of run.dodges ?? [])
      out += o.shift * smooth(abs(d - o.d), o.reach + 6, o.reach);
    return (
      out +
      swing *
        (0.5 + 0.5 * sin(d * 0.21 + run.from)) *
        smooth(d - (run.home ? 24 : 0), 0, 9)
    );
  }
  const runs = new Map();
  // Finds a clear line down the shoulder: hop low barriers, steer around rocks, or give up.
  function scout(run) {
    const { from, length, side, home, kind, floats } = run,
      first = from + HOLD + (home ? 0 : 16);
    run.hops = [];
    run.dodges = [];
    for (let d = first; d < from + length + 24; d += 1) {
      const out = lane(run, d, kind),
        hit = survey.blocked(d, side * (edge(d) + out), 0.45);
      if (
        !hit ||
        (floats && (hit.name === "island" || kind === 3 || kind === 4))
      )
        continue;
      if (hit.name === "barrier") {
        if (run.hops.at(-1) !== hit.s) run.hops.push(hit.s);
        continue;
      }
      // Pine branches only brush the lane.
      if (hit.name === "pine") continue;
      if (run.dodges.some((o) => o.hit === hit) || d < first + 2) return false;
      const inner = side * hit.x - hit.hx - 0.75 - edge(hit.s) - out,
        outer = side * hit.x + hit.hx + 0.75 - edge(hit.s) - out;
      const shift =
        out + inner >= 1.42 ? inner : kind !== 5 && outer < 4.6 ? outer : 0;
      if (!shift) return false;
      run.dodges.push({ hit, d: hit.s, reach: hit.hs, shift });
      d = max(first - 1, hit.s - hit.hs - 8);
    }
    return true;
  }
  function plan(key, start, full, side, home) {
    const kind = zone(start),
      run = { key, side, home, kind, floats: FLOATS[kind] };
    const fixed = kind === 0 || kind === 3 || kind === 4;
    const tries = home
      ? [
          [0, full],
          [0, 14],
          [0, 6],
        ]
      : fixed
        ? [[0, full]]
        : [
            [0, full],
            [12, full - 14],
            [0, full - 24],
            [26, full - 28],
            [40, full - 40],
          ];
    let clear = false;
    for (const floats of kind === 2 && !home ? [0, 1] : [run.floats])
      for (const [shift, length] of tries)
        if (!clear) {
          Object.assign(run, { from: start + shift, length, floats });
          clear = scout(run);
        }
    if (!clear) return null;
    const { from, length, hops, floats } = run,
      first = from + HOLD + (home ? 0 : 16);
    // A few leaps for the joy of it.
    if (!floats)
      for (let d = first + 21; d < from + length - 8; d += 27)
        if (hops.every((h) => abs(h - d) > 9)) hops.push(d);
    const crew = [];
    for (let k = 0; k < (home ? 1 + (side > 0) : 2); k++) {
      const p = penguin(from * 0.31 + k * 5.1 + side + kind, side, 0);
      p.coat = COATS[(floor(hash(from + side) * 8) + k * 3 + 1) % 8];
      p.yarn = YARN[(floor(hash(from + 9 + side) * 8) + k * 3) % 8];
      Object.assign(p, {
        k,
        scale: KID,
        hat: true,
        emit: 0,
        lean: 0,
        last: null,
      });
      crew.push(p);
    }
    return Object.assign(run, { crew });
  }
  function schedule(s) {
    const wanted = [];
    const c = floor(max(0, s) / chapter);
    if (s < 130)
      for (const side of [-1, 1])
        wanted.push([
          "home" + side,
          0,
          side === riderSide(0, 0) ? 48 : 22,
          side,
          true,
        ]);
    for (let k = c; k <= c + 1; k++) {
      const start = k * chapter;
      for (const half of [0, 1]) {
        if (k === 0 && !half) continue;
        // Old Town's kitchens fill the later tiles of two chapters.
        if (half && zone(start) === 3 && k % 3 !== 1) continue;
        const from = start + (half ? 106 : 14);
        if (s < from - 80 || s > from + 110) continue;
        wanted.push([
          k + ":" + half,
          from,
          half ? 56 : 62,
          riderSide(start, half),
          false,
        ]);
      }
    }
    return wanted;
  }

  function sled(p, run, s, t, dt, x, menu, speed) {
    const gap = lead(run, s, p.k),
      ahead =
        gap + (menu ? 0 : 0.35 * sin(t * 0.9 + p.phase) * smooth(speed, 3, 12)),
      d = s + ahead,
      kind = zone(d);
    if (ahead < -12 || ahead > 85 || kind !== run.kind) return;
    // Share of the hero's speed. It is zero while waiting and after dropping back.
    const pace = clamp(
      1 + (lead(run, s + 0.5, p.k) - lead(run, s - 0.5, p.k)),
      0,
      1.4,
    );
    const v = menu ? 0 : speed * (s < run.from && !run.home ? 0 : pace),
      go = smooth(v, 0.5, 7),
      floating = run.floats && (run.home ? smooth(d, 12, 30) : 1);
    const at = (d) =>
      run.side * (edge(d) + lane(run, d, kind) + (floating ? 0 : p.k * 0.05));
    // Only ever ahead of the hero, and gone within the first ten metres.
    const tuck = run.home
        ? run.side * narrow * (2.6 + 0.3 * run.side) * (1 - smooth(s, 0, 10))
        : 0,
      off = at(d) - tuck;
    let up = 0;
    for (const h of run.hops) {
      const u = (d - h + 3.4) / 6.8;
      if (u > 0 && u < 1) up = max(up, 4 * u * (1 - u) * 1.75);
    }
    if (floating) {
      const i = floor(d / size),
        post =
          kind === 3 && i % 2 === 0
            ? smooth(abs(d - i * size - 8), 5.5, 1.2)
            : 0;
      up =
        floating *
        (1.45 +
          0.28 * sin(t * 1.5 + p.phase) +
          p.k * 0.5 +
          post * 2.1 +
          (kind === 2 ? 1.2 : 0));
    }
    const over = floating
      ? grade(d) +
        lerp(
          verge(d, off),
          grade(d) + bank(d, run.side * (edge(d) + 0.9)),
          floating,
        ) -
        grade(d)
      : verge(d, off);
    const y = over + up - grade(s),
      px = road(d) - road(s) + off;
    // Faces the hero while waiting, then swings around to ride.
    const heading = -Math.atan(
      road(d + 0.5) + at(d + 0.5) - road(d - 0.5) - at(d - 0.5),
    );
    const aim = atan2(-((menu ? 0.2 : x) - px), -((menu ? 5 : 0) + ahead));
    const hello = aim + 0.12 * sin(t * 1.3 + p.phase);
    const yaw = hello + wrap(heading - hello) * go;
    const carve =
      sin(d * 0.21 + run.from) * 0.5 + sin(t * 2.1 + p.phase) * 0.35;
    p.lean += (carve - p.lean) * (1 - exp(-7 * dt));
    const flying = smooth(up, 0.12, 0.7),
      ground = 1 - (floating || flying);
    const e = clamp((d - run.from) / 20, 0, 1);
    set(
      W,
      px,
      y + 0.02 + (1 - go) * abs(sin(t * 3.2 + p.phase)) * 0.05,
      -ahead,
      slope(d, off) * ground * go + flying * 0.14 * (1 - floating),
      yaw,
      (floating ? 0.1 * sin(t * 1.2 + p.phase) : tilt(d, off) * ground * go) -
        p.lean * 0.16 * go,
      p.scale,
    );
    draw(parts.tube, W, p.yarn);
    if (floating > 0.02)
      draw(
        parts.balloons,
        attach(
          W,
          0,
          0,
          0,
          0,
          t * 0.2,
          0.05 * sin(t * 1.4 + p.phase),
          max(0.02, floating),
        ),
        p.yarn,
      );
    // Checks on you over the inside shoulder every few seconds.
    const glance = smooth(sin(t * 0.9 + p.phase * 2), 0.1, 0.55),
      wave = max(1 - go, glance * 0.9),
      waving = 2.25 + 0.42 * sin(t * 8 + p.phase),
      ride = 0.95 + 0.06 * sin(t * 9 + p.phase) + flying * 1.3;
    // The flipper nearest the hero does the waving.
    const inner = run.side > 0 ? "left" : "right",
      outer = run.side > 0 ? "right" : "left";
    a[inner] = lerp(ride - p.lean * 0.35, waving, wave * (1 - flying * 0.6));
    a[outer] = lerp(
      ride + p.lean * 0.35,
      0.8 + 0.3 * sin(t * 4 + p.phase),
      1 - go,
    );
    a.reach = 0;
    a.roll = -p.lean * 0.2 * go + 0.06 * sin(t * 2.6 + p.phase) * (1 - go);
    a.lean = -0.08 * go + flying * 0.1;
    a.squash =
      0.03 * sin(t * 6.4 + p.phase) * (1 - go) +
      0.012 * sin(t * 29) * go * ground;
    a.step = a.dangle = a.shock = 0;
    a.look = run.side * 1.15 * glance * go - p.lean * 0.25;
    a.nod = -0.04 - 0.1 * flying;
    a.cock = 0.12 * sin(t * 1.6 + p.phase);
    a.jaw = 0.18 + 0.34 * max(wave, flying);
    a.joy = max(flying * 0.9, wave * (0.5 + 0.4 * sin(t * 0.8 + p.phase)));
    a.seated = true;
    p.flag = false;
    pose(p, a, t, kind);

    // Two feathered plumes from the back of the tube. Balloon riders shed a few sparkles.
    if (!dt || v < 2 || d < 0) return;
    p.emit += dt * v * (floating ? 0.45 : flying ? 0 : 2.5);
    const landed = p.last > 0.2 && up <= 0.2 && !floating;
    p.last = up;
    if (landed) p.emit += 12;
    for (; p.emit >= 1; p.emit--) {
      const k = Math.random() < 0.5 ? -1 : 1,
        burst = landed ? 1.7 : 1;
      puff(
        {
          s: d - 0.32 + rnd(-0.12, 0.12),
          x: road(d) + off + k * 0.33,
          y: over + up + 0.06,
          vx: k * rnd(0.25, 1.3) * burst + run.side * abs(p.lean) * 0.8,
          vy: rnd(0.5, 1.9) * burst,
          vs: v * rnd(0.12, 0.42),
          g: floating ? 0.7 : 5.2,
          r: floating ? rnd(0.02, 0.045) : rnd(0.035, 0.1),
          life: rnd(0.45, 0.85),
          grow: floating ? 0 : 1.1,
        },
        POWDER[kind][+(Math.random() < 0.4)],
      );
    }
  }

  /* ----- main loop ----- */
  let lastS = 0,
    speed = 0;
  function clear() {
    crowds.clear();
    runs.clear();
    dots.length = 0;
    speed = 0;
    lastS = 0;
  }
  const V = new T.Vector3(),
    D = new T.Matrix4();
  function update(s, t, dt = 0, x = 0, menu = false) {
    dt = clamp(dt || 0, 0, 0.07);
    clock.value = t;
    const moved = s - lastS;
    lastS = s;
    if (abs(moved) > 9)
      speed = 18; // A jump in distance, not a ride.
    else if (dt)
      speed += (clamp(moved / dt, 0, 45) - speed) * (1 - exp(-14 * dt));
    const still = !menu && s > 6 && speed < 1.2;
    for (const m of all) m.count = 0;

    narrow = smooth(1.05 - innerWidth / innerHeight, 0, 0.3);
    survey.refresh(s);
    const n = floor(s / size);
    for (const key of crowds.keys()) {
      const crowd = crowds.get(key),
        old = crowd.tile && crowd.tile.parent !== scene;
      if (old || crowd.i < n - 1 || crowd.i > n + AHEAD) {
        crowds.delete(key);
        if (old) runs.clear();
      }
    }
    for (let i = max(0, n - 1); i <= n + AHEAD; i++) {
      // Wait for the scenery, so that nobody is placed inside a tree.
      if (survey.tiles.size && !survey.tiles.has(i)) continue;
      for (const side of crowdSides(i)) {
        const key = i + ":" + side;
        if (!crowds.has(key)) crowds.set(key, { ...gather(i, side), i });
        const crowd = crowds.get(key);
        for (const f of crowd.floorAt) {
          const bob = f.bob ? f.bob * sin(t * 1.3 + f.s) : 0,
            afloat = crowd.kind === 2;
          set(
            M,
            road(f.s) - road(s) + f.x,
            f.y - grade(s) + bob,
            s - f.s,
            afloat ? slope(f.s, f.x) * 0.5 + 0.03 * sin(t * 1.1 + f.s) : 0,
            crowd.kind > 1 && crowd.side < 0 ? PI : f.turn,
            f.bob ? 0.025 * sin(t * 0.9 + f.s) : 0,
          );
          draw(stage[crowd.kind], M);
        }
        for (const p of crowd.crew)
          spectate(p, crowd, s, t, dt, x, menu, still);
        // Paper confetti as you ride in. It stays on the crowd's side of the track.
        const ahead = crowd.middle - s;
        if (
          !crowd.party &&
          !menu &&
          crowd.crew.length &&
          ahead < 17 &&
          ahead > 5 &&
          speed > 4
        ) {
          crowd.party = true;
          for (let k = 0; k < 26; k++) {
            const p = crowd.crew[k % crowd.crew.length];
            puff(
              {
                s: p.s + rnd(-0.2, 0.2),
                x: road(p.s) + p.x,
                y: p.y + 1.7 * p.scale,
                vx: rnd(-0.5, 1.2) * crowd.side,
                vy: rnd(2.2, 4.6),
                vs: rnd(-1, 1),
                g: 3.4,
                r: rnd(0.045, 0.085),
                life: rnd(1.3, 2.3),
                grow: 0,
                spin: rnd(4, 11),
              },
              PARTY[k % PARTY.length],
            );
          }
        }
      }
    }

    const active = schedule(s);
    for (const key of runs.keys())
      if (!active.some((r) => r[0] === key)) runs.delete(key);
    for (const args of active) {
      if (!runs.has(args[0])) runs.set(args[0], plan(...args));
      const run = runs.get(args[0]);
      if (run) for (const p of run.crew) sled(p, run, s, t, dt, x, menu, speed);
    }

    let live = false;
    for (let i = 0; i < DOTS; i++) {
      const p = dots[i];
      if (p) {
        p.age += dt;
        p.vy -= p.g * dt;
        if (p.spin) p.vy = max(p.vy, -0.9);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.s += p.vs * dt;
        if (p.age >= p.life) dots[i] = null;
      }
      if (!dots[i]) {
        D.makeScale(0, 0, 0);
      } else {
        live = true;
        const u = p.age / p.life,
          r = p.r * (1 + p.grow * u) * (1 - u ** 3);
        V.set(p.x - road(s), p.y - grade(s), s - p.s);
        if (p.spin)
          D.compose(
            V,
            Q.setFromEuler(E.set(p.age * p.spin, i, p.age * p.spin * 0.7)),
            S.set(r, r * 0.12, r * 0.75),
          );
        else D.makeScale(r, r, r).setPosition(V);
      }
      dust.setMatrixAt(i, D);
    }
    dust.visible = live;
    if (live) dust.instanceMatrix.needsUpdate = true;
    for (const m of all) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.dye.needsUpdate = true;
    }
  }
  return { update, reset: clear };
}
