import * as T from "three";
import { waterTime } from "./terrain.js";
import { landmark } from "./landmarks.js";
import { createMatcaps } from "./matcap.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const pi = Math.PI,
  white = 0xf8fbff,
  dark = 0x172f55,
  red = 0xf02b20,
  gold = 0xffb011,
  wood = 0x97502b;
const paint = new T.MeshLambertMaterial({
  vertexColors: true,
});
const shiny = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.74,
});
// Saturated paint gives off light. Greys stay unlit.
function luminous(power, haze = 1) {
  const m = paint.clone();
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <emissivemap_fragment>",
        `float sat=max(vColor.r,max(vColor.g,vColor.b))-min(vColor.r,min(vColor.g,vColor.b));
         totalEmissiveRadiance+=vColor.rgb*smoothstep(.22,.8,sat)*${power.toFixed(2)};`,
      )
      .replace(
        "#include <fog_fragment>",
        `float veil=fogDensity*vFogDepth*${haze.toFixed(2)};
         gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-veil*veil));`,
      );
  };
  m.customProgramCacheKey = () => "lit" + power + haze;
  return m;
}
const lit = luminous(0.72),
  colossal = luminous(0.4, 0.3);
const matcaps = createMatcaps();
const coinMat = new T.MeshMatcapMaterial({
  matcap: matcaps.gold,
  vertexColors: true,
  color: 0xffffff,
});
const crystalMat = new T.MeshMatcapMaterial({
  matcap: matcaps.crystal,
  vertexColors: true,
  color: 0xffffff,
});
const shadowMat = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});
function makeSoftShadow(specs) {
  const segs = 12,
    pos = [],
    norm = [],
    col = [],
    sr = 0.015,
    sg = 0.025,
    sb = 0.055;
  for (const [rx, rz, cx, cz, y, a0] of specs) {
    for (let i = 0; i < segs; i++) {
      const t0 = (i / segs) * pi * 2,
        t1 = ((i + 1) / segs) * pi * 2;
      pos.push(
        cx,
        y,
        cz,
        cx + Math.cos(t1) * rx,
        y,
        cz + Math.sin(t1) * rz,
        cx + Math.cos(t0) * rx,
        y,
        cz + Math.sin(t0) * rz,
      );
      norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      col.push(sr, sg, sb, a0, sr, sg, sb, 0, sr, sg, sb, 0);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 4));
  const m = new T.Mesh(g, shadowMat);
  m.castShadow = m.receiveShadow = false;
  return m;
}
const cache = new Map();
export function prop(type) {
  if (cache.has(type)) return cache.get(type).clone();
  const pieces = [];
  const shadows = [];
  function add(geo, c, x, y, z, rx = 0, ry = 0, rz = 0) {
    geo = geo.index ? geo.toNonIndexed() : geo;
    geo.rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z);
    const colors = new Float32Array(geo.attributes.position.count * 3),
      col = new T.Color(c);
    for (let i = 0; i < colors.length; i += 3) col.toArray(colors, i);
    geo.setAttribute("color", new T.BufferAttribute(colors, 3));
    geo.deleteAttribute("uv");
    pieces.push(geo);
  }
  const box = (c, w, h, d, ...p) => add(new T.BoxGeometry(w, h, d), c, ...p);
  const cyl = (c, r, h, ...p) =>
    add(new T.CylinderGeometry(r, r, h, 7), c, ...p);
  const sides = [-1, 1];
  const gem = (c, w, h, d, x, y, z, angle = 0, tilt = 0) =>
    add(
      new T.OctahedronGeometry(1, 0).scale(w, h, d),
      c,
      x,
      y,
      z,
      0,
      angle,
      tilt,
    );
  const band = (c, a, b, h, x, y, z, n = 6) =>
    add(new T.CylinderGeometry(a, b, h, n), c, x, y, z);
  // Soft feathered RGBA vertex-alpha ground contact shadow (blends over any floor).
  const footprint = (rx, rz, cx = 0, cz = 0, y = 0.025, alpha = 0.42) =>
    shadows.push([rx, rz, cx, cz, y, alpha]);
  if (type === "palm") {
    for (let j = 0; j < 7; j++)
      band(
        j % 2 ? 0x945127 : 0xc06a31,
        0.16,
        0.24,
        0.82,
        0.8 * Math.sin(j * 0.24),
        j * 0.7,
        0,
        5,
      );
    for (let j = 0; j < 7; j++) {
      let angle = j * ((pi * 2) / 7),
        high = j % 3;
      const leaf = new T.PlaneGeometry(1.15, 3.55, 1, 4),
        p = leaf.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let v = p.getY(i) / 3.55 + 0.5,
          u = p.getX(i);
        p.setXYZ(
          i,
          u * (0.08 + Math.sin(Math.PI * v)) * 0.92,
          v * (2.7 + high * 0.67) - 4.2 * v * v - Math.abs(u) * 0.43,
          3.55 * v,
        );
      }
      leaf.computeVertexNormals();
      for (let sign of [1, -1]) {
        let g = leaf.clone();
        if (sign === -1) {
          let idx = g.index.array;
          for (let k = 0; k < idx.length; k += 3)
            [idx[k], idx[k + 1]] = [idx[k + 1], idx[k]];
        }
        add(g, [0x148362, 0x3ea94a, 0x9dcc27][high], 0.8, 4.8, 0, 0, angle);
      }
      leaf.dispose();
    }
    for (let i = 0; i < 3; i++)
      gem(
        0x824121,
        0.27,
        0.34,
        0.27,
        0.83 + Math.cos(i * 2.1) * 0.33,
        4.42,
        0.34 * Math.sin(i * 2.1),
      );
    footprint(1.45, 1.45, 0.35, 0);
  } else if (type === "mesa" || type === "spire") {
    const sea = type === "spire";
    for (let j = 0; j < 3; j++) {
      const x = [0, 1.74, -1.93][j],
        z = [0, 1, -0.3][j],
        h = [1, 0.66, 0.54][j];
      let y = -1.1;
      for (let k = 0; k < 5; k++) {
        let r = [3.1, 2.46, 1.9, 1.72, 1.57, 1.39],
          d = [2.4, 1.15, 2.3, 2.4, 1.25][k] * h;
        const rock = new T.CylinderGeometry(r[k + 1] * h, r[k] * h, d, 6);
        const p = rock.attributes.position;
        for (let l = 0; l < p.count; l++) {
          const a = Math.atan2(p.getX(l), p.getZ(l)),
            alt = p.getY(l) + y + d * 0.5;
          const scale =
            1 +
            0.14 * Math.sin(a * 4 + j) +
            0.06 * Math.cos(alt * 3 + a * 5) +
            0.12 * Math.cos(a * 2.0);
          p.setXYZ(
            l,
            p.getX(l) * scale + 0.076 * alt,
            p.getY(l) + 0.18 * Math.sin(2 * a + j) * h,
            p.getZ(l) * scale,
          );
        }
        rock.computeVertexNormals();
        add(
          rock,
          (sea
            ? [0x35555d, 0x4a7780, 0x497876, 0x277764, 0x96ce32]
            : [0x9e382d, 0xffa449, 0xb84426, 0xce512c, 0xff9a48])[k],
          x,
          y + d / 2,
          z,
        );
        y += d;
        if (sea && (k === 4 || k === 2)) {
          for (let n = 0; n < 4; n++) {
            const a = n * 1.57 + j * 0.6,
              radius = k === 4 ? 1 : 1.45;
            gem(
              [0x297d4b, 0x59aa32, 0x96c736][n % 3],
              1.05 * h,
              (0.55 + 0.4 * (n % 2)) * h,
              0.92 * h,
              x + Math.sin(a) * radius * h,
              y,
              z + Math.cos(a) * radius * h,
            );
          }
        }
        if (!sea && k === 3)
          for (let n = 0; n < 3; n++) {
            let a = n * 2.094;
            band(
              0xac4125,
              0.24 * h,
              0.58 * h,
              3.85 * h,
              x + Math.sin(a) * 1.62 * h,
              y - 1.8 * h,
              z + Math.cos(a) * 1.62 * h,
              4,
            );
          }
      }
    }
  } else if (type === "cactus") {
    for (let k of sides) {
      cyl(0x31804d, 0.21, 1.2, k * 0.51, 1.32 + k * 0.36, 0, 0, 0, 1.57);
      cyl(0x409351, 0.205, 1.33, k * 0.91, 1.91 + k * 0.36, 0);
      gem(0x6da738, 0.21, 0.22, 0.21, k * 0.91, 2.57 + k * 0.36, 0);
      gem(0xff3045, 0.18, 0.18, 0.18, k * 0.91, 2.79 + k * 0.36, 0);
    }
    cyl(0x318859, 0.35, 3.95, 0, 1.84, 0);
    gem(0x68ac42, 0.36, 0.38, 0.36, 0, 3.8, 0);
    for (let i = 0; i < 4; i++)
      box(
        0x90b944,
        0.055,
        3.65,
        0.055,
        0.33 * Math.cos((i * pi) / 2),
        1.92,
        0.33 * Math.sin((i * pi) / 2),
      );
    footprint(0.95, 0.68);
  } else if (type === "island") {
    gem(0xffda84, 2.75, 1, 4, 0, 0.02, 0);
    gem(0x6bc445, 1.96, 1, 2.85, 0, 0.25, 0);
    for (let k of sides) gem(0x465568, 0.82, 0.97, 0.84, k * 1.22, 0.58, 1);
  } else if (type === "buoy") {
    band(red, 0.53, 0.89, 1.21, 0, 0.5, 0, 8);
    band(white, 0.4, 0.57, 0.42, 0, 1.31, 0, 8);
    band(red, 0.12, 0.46, 0.69, 0, 1.85, 0, 8);
    band(dark, 0.1, 0.1, 0.65, 0, 2.44, 0, 5);
    gem(gold, 0.27, 0.23, 0.27, 0, 2.82, 0);
    add(new T.TorusGeometry(0.91, 0.13, 4, 8), dark, 0, 0.16, 0, pi / 2);
    footprint(1.18, 1.18);
  } else if (type === "whale") {
    // Model the body as a tapered sweep from tail to rounded snout.
    const radius = [0.35, 0.62, 0.92, 1.48, 1.88, 2.01, 1.82, 1.28, 0.49, 0.05];
    const xs = [-6, -4.5, -3, -1.5, 0, 1.5, 3, 4.5, 5.8, 7];
    for (let j = 0; j < radius.length - 1; j++) {
      const r = radius[j],
        q = radius[j + 1],
        len = xs[j + 1] - xs[j],
        x = (xs[j] + xs[j + 1]) * 0.5;
      for (let k = 0; k < 8; k++) {
        const c =
          k < 2 || k >= 6
            ? 0x135785
            : k === 2 || k === 5
              ? 0x3ea6b2
              : k % 2
                ? 0xdaf5ec
                : 0xbcdfe1;
        add(
          new T.CylinderGeometry(
            q,
            r,
            len * 1.02,
            1,
            1,
            true,
            (k * pi) / 4,
            pi / 4,
          )
            .scale(1, 1, 0.88)
            .rotateZ(-pi / 2)
            .rotateX(-pi / 2),
          c,
          x,
          0,
          0,
        );
      }
    }
    for (let k of sides) {
      gem(0x114077, 2.55, 0.26, 1.03, -6.64, 0, k * 1.58, 0.45 * k);
      gem(0x195881, 2.53, 0.32, 0.86, -0.4, -0.87, 2.46 * k, -0.71 * k);
      gem(0x081731, 0.19, 0.19, 0.19, 3.55, -0.15, 1.55 * k);
      gem(white, 0.07, 0.065, 0.065, 3.61, -0.1, 1.7 * k);
      for (let i = 0; i < 4; i++)
        gem(
          0x80eced,
          0.08,
          0.09,
          0.08,
          -3.4 + i * 2.0,
          0.46,
          Math.max(0.08, radius[Math.min(radius.length - 1, i * 2 + 2)] * 0.96) * k,
        );
    }
    add(new T.ConeGeometry(0.7, 1.6, 5), 0x174879, -1.51, 1.58, 0, 0, 0, 0.57);
  } else if (type === "gate" || type === "icegate") {
    const rock = type === "gate" ? 0x7c2933 : 0x274293,
      trim = type === "gate" ? 0xffba30 : 0x56eaff;
    for (let k = 0; k < 12; k++) {
      add(
        new T.TorusGeometry(10, 0.58, 4, 2, k % 2 === 0 ? 0.42 : 0.52).rotateZ(
          (k * pi) / 6,
        ),
        k % 2 === 0 ? trim : rock,
        0,
        0,
        0,
      );
      const a = (k * pi) / 6;
      add(
        new T.OctahedronGeometry(0.7).scale(0.62, 1.75, 0.62),
        trim,
        11.62 * Math.sin(a),
        11.62 * Math.cos(a),
        0,
        0,
        0,
        -a,
      );
    }
    for (let r of [9.24, 10.84, 13.24])
      add(new T.TorusGeometry(r, 0.085, 3, 20), trim, 0, 0, 0);
  } else if (type === "crystal") {
    for (let k = -1; k < 2; k++) {
      const g = new T.CylinderGeometry(0.51, 0.87, 3.7, 5);
      add(
        g,
        k === 0 ? 0x33b6fc : 0x8168f3,
        k,
        1.14 - Math.abs(k),
        0,
        0,
        0,
        -k * 0.45,
      );
      add(
        new T.ConeGeometry(0.51, 1.62, 5),
        0x75f4ff,
        2.15 * k,
        3.8 - 1.27 * Math.abs(k),
        0,
        0,
        0,
        -k * 0.45,
      );
    }
  } else if (type === "cloud") {
    for (let i = 0; i < 6; i++)
      gem(
        i % 2 ? 0xd4eaff : white,
        3.2 + (i % 3),
        2.1 + ((i * 2) % 3),
        3.8,
        Math.sin(i * 1.05) * 4.1,
        Math.cos(i * 2.1) * 1.6,
        Math.cos(i * 1.05) * 3.1,
      );
  } else if (type === "shard") {
    band(0x302765, 2.93, 0.05, 9, 0, -4, 0, 5);
    band(0x554097, 3.78, 2.93, 2, 0, 1.5, 0, 5);
    band(0x48d6ff, 3.9, 3.78, 0.45, 0, 2.73, 0, 5);
    gem(white, 4.31, 0.7, 4.24, 0, 3, 0);
  } else if (type === "peak") {
    // A broad alpine summit: rock below, snow above.
    const g = new T.ConeGeometry(17, 30, 9, 4).toNonIndexed(),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        a = Math.atan2(x, z),
        k =
          1 +
          0.26 * Math.sin(a * 3 + y * 0.21) +
          0.13 * Math.sin(a * 7 - y * 0.4);
      p.setXYZ(i, x * k, y + 1.7 * Math.sin(a * 4 + y * 0.3), z * k);
    }
    g.computeVertexNormals();
    add(g, 0xe9f3ff, 0, 11, 0);
    const c = pieces.at(-1).attributes,
      rock = new T.Color(0x7089b0);
    for (let i = 0; i < c.color.count; i += 3) {
      const y =
        (c.position.getY(i) + c.position.getY(i + 1) + c.position.getY(i + 2)) /
        3;
      if (c.normal.getY(i) < 0.42 && y < 17 + 5 * Math.sin(i))
        for (let j = 0; j < 3; j++) rock.toArray(c.color.array, (i + j) * 3);
    }
  } else if (type === "basalt" || type === "lavarock" || type === "boulder") {
    // Hexagonal columns, like a giant's causeway, with heat in the joints.
    const n = type === "basalt" ? 7 : type === "boulder" ? 9 : 5,
      spread = type === "lavarock" ? 0.5 : type === "boulder" ? 0.85 : 1.32;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4,
        r = Math.sqrt(j) * spread,
        w = spread * 0.98,
        h =
          type === "lavarock"
            ? 2.5 - j * 0.3
            : (type === "boulder" ? 5.2 : 9.5) * (1 - j / (n * 1.25)) +
              Math.sin(j * 5) * 0.8;
      band(
        [0x43394b, 0x352d3d, 0x544658][j % 3],
        w * 0.93,
        w,
        h,
        r * Math.sin(a),
        h / 2 - 0.6,
        r * Math.cos(a),
        5,
      );
      if (j % 3 === 1 || type === "lavarock")
        band(
          0xff5a12,
          w * 0.99,
          w * 1.02,
          0.16,
          r * Math.sin(a),
          h * 0.42,
          r * Math.cos(a),
          5,
        );
      if (j % 4 === 0)
        band(
          0xffa02a,
          w * 0.55,
          w * 0.62,
          0.1,
          r * Math.sin(a),
          h - 0.55,
          r * Math.cos(a),
          5,
        );
    }
    if (type === "lavarock") footprint(1.28, 1.28, 0, -0.12);
  } else if (/^cap\d$/.test(type) || type === "stump" || type === "bouncer") {
    const pad = type === "bouncer",
      fat = type === "stump",
      hue = pad
        ? 0xff3fa4
        : fat
          ? 0x9a4dff
          : [0x12c9b4, 0xd63bd0, 0x4a6bff][+type.at(-1)],
      stem = pad ? 0.35 : fat ? 2.6 : 6,
      r = pad ? 1.75 : fat ? 3 : 3.1,
      foot = pad ? 0.8 : fat ? 1.25 : 0.62;
    const bend = (y) => (pad || fat ? 0 : 0.7 * Math.sin((y / stem) * 1.7));
    for (let j = 0; j < 3; j++) {
      const y = (j * stem) / 3,
        a = foot * (1.25 - j * 0.19);
      band(
        j % 2 ? 0xc9c4e4 : 0xb4b0d6,
        a * 0.88,
        a,
        stem / 3 + 0.05,
        bend(y),
        y + stem / 6,
        0,
        6,
      );
    }
    const top = bend(stem),
      hgt = pad ? 0.62 : fat ? 1.9 : 1.75;
    const dome = [];
    for (let j = 0; j <= 4; j++) {
      const a = (j / 4) * pi * 0.5;
      dome.push(
        new T.Vector2(Math.max(0.001, r * Math.cos(a)), hgt * Math.sin(a)),
      );
    }
    add(new T.LatheGeometry(dome, 9), hue, top, stem, 0);
    // Glowing gills under the cap.
    add(
      new T.CylinderGeometry(
        r * 0.99,
        foot * 0.8,
        pad ? 0.16 : 0.6,
        9,
        1,
        true,
      ),
      0xffa7f2,
      top,
      stem - (pad ? 0.08 : 0.3),
      0,
    );
    add(
      new T.TorusGeometry(r * 0.985, pad ? 0.09 : 0.11, 4, 10),
      0xfff2a8,
      top,
      stem,
      0,
      pi / 2,
    );
    for (let j = 0; j < 5; j++) {
      const a = j * 2.4,
        b = 0.32 + 0.9 * Math.sqrt(j / 5),
        q = r * (0.13 + 0.035 * (j % 2));
      gem(
        0xdffff2,
        q,
        q * 0.36,
        q,
        top + r * Math.cos(b) * Math.sin(a),
        stem + hgt * Math.sin(b),
        r * Math.cos(b) * Math.cos(a),
      );
    }
    if (pad) footprint(1.88, 1.88);
  } else if (type === "puff") {
    for (let j = 0; j < 4; j++) {
      const a = j * 1.57,
        h = 1.05 + 0.3 * (j % 2);
      band(
        0x4b2a86,
        0.2,
        0.34,
        h,
        0.66 * Math.sin(a),
        h / 2,
        0.66 * Math.cos(a),
        5,
      );
      gem(
        j % 2 ? 0xff5bd0 : 0xffb02e,
        0.44,
        0.5,
        0.44,
        0.66 * Math.sin(a),
        h + 0.24,
        0.66 * Math.cos(a),
      );
    }
    band(0x5b349c, 0.32, 0.52, 1.8, 0, 0.9, 0, 6);
    gem(0xff3f86, 0.68, 0.72, 0.68, 0, 2.12, 0);
    footprint(1.22, 1.22);
  } else if (type === "arch5" || type === "arch6") {
    const lava = type === "arch5";
    for (let j = 0; j <= 10; j++) {
      const a = (j / 10) * pi,
        r = 2.0 + 1.25 * Math.abs(Math.cos(a)) + 0.35 * Math.sin(j * 2.7);
      add(
        new T.OctahedronGeometry(r * 1.06, 0).scale(1.05, 1.0, 1.15),
        lava
          ? [0x3c3242, 0x4d4150, 0x2f2836][j % 3]
          : [0x35265c, 0x2a4a5e, 0x452c70][j % 3],
        13.5 * Math.cos(a),
        11.5 * Math.sin(a) - 1,
        Math.sin(j * 1.9) * 0.5,
        j,
        j * 2,
      );
      if (j % 2 === 1)
        lava
          ? band(
              0xff5410,
              0.18,
              0.42,
              1.8,
              12.4 * Math.cos(a),
              10.4 * Math.sin(a) - 1.4,
              1.3,
              4,
            )
          : gem(
              j % 4 === 1 ? 0x21e6bd : 0xef48d2,
              0.68,
              0.46,
              0.68,
              12 * Math.cos(a),
              10.1 * Math.sin(a) - 1,
              1.1,
            );
    }
  } else if (type.startsWith("colossus")) {
    landmark(+type.at(-1), { add, box, cyl, gem, band, sides });
  } else if (type === "pine") {
    band(wood, 0.18, 0.22, 1.05, 0, 0.5, 0, 5);
    for (let i = 0; i < 3; i++) {
      let r = 1.68 - i * 0.42,
        y = 1.75 + i * 1.38;
      add(new T.CylinderGeometry(0.14, r, 2.35, 6), 0x235757, 0, y, 0);
      add(
        new T.CylinderGeometry(0.02, r * 0.9, 2.12, 6),
        white,
        0,
        y + 0.4,
        0,
      );
    }
    footprint(1.55, 1.55);
  } else if (type === "ramp") {
    box(dark, 3, 0.26, 4.3, 0, 0.48, 0, 0.322);
    box(gold, 2.95, 0.12, 4.3, 0, 0.65, 0, 0.322);
    for (let k of sides) {
      box(0xff6811, 0.16, 0.25, 4.3, 1.43 * k, 0.69, 0, 0.322);
      box(dark, 0.16, 1.34, 0.2, 1.39 * k, 0.62, -1.95);
      for (let z of [-1.0, 0.7]) {
        let g = new T.BoxGeometry(1.38, 0.036, 0.51)
          .rotateY(-k * 0.46)
          .rotateX(0.322);
        add(g, white, 0.57 * k, 0.75 - z * 0.333, z);
      }
    }
    footprint(1.68, 2.18);
  } else if (type === "coin") {
    // Crisp 8-sided beveled gold coin with raised double-sided star (~92 tris)
    band(0xf5820b, 0.42, 0.42, 0.14, 0, 0, 0, 8);
    pieces.at(-1).rotateX(pi / 2);
    const s = new T.Shape();
    for (let j = 0; j < 10; j++) {
      let a = (j * pi) / 5,
        r = j % 2 ? 0.145 : 0.278;
      s[j ? "lineTo" : "moveTo"](Math.sin(a) * r, Math.cos(a) * r);
    }
    s.closePath();
    const starBase = new T.ShapeGeometry(s);
    for (let k of sides) {
      add(
        new T.CircleGeometry(0.375, 8),
        0xffbb00,
        0,
        0,
        0.075 * k,
        0,
        k > 0 ? 0 : pi,
      );
      add(
        starBase.clone(),
        0xfff582,
        0,
        0,
        0.092 * k,
        0,
        k > 0 ? 0 : pi,
      );
    }
    starBase.dispose();
  } else if (type === "barrier") {
    for (let k of sides) {
      box(wood, 0.18, 1.28, 0.24, k * 1.04, 0.56, 0);
      box(dark, 0.35, 0.15, 0.83, k * 1.04, 0.09, 0);
    }
    box(red, 2.69, 0.65, 0.24, 0, 0.82, 0);
    box(white, 2.74, 0.1, 0.29, 0, 1.18, 0);
    for (let i = -1; i <= 1; i++)
      box(white, 0.39, 0.72, 0.03, 0.78 * i, 0.82, 0.13, 0, 0, -0.5);
    footprint(1.68, 0.62, 0, 0, 0.025, 0.4);
  } else if (type === "tractor") {
    box(dark, 2.64, 0.54, 1.3, 0, 0.61, 0);
    box(red, 2.96, 0.65, 1.25, 0, 1.13, 0);
    box(0x203552, 1.52, 1.4, 1.35, -0.49, 1.79, 0);
    box(0x4587b5, 1.4, 0.91, 1.395, -0.49, 1.93, 0);
    box(red, 1.8, 0.17, 1.65, -0.49, 2.54, 0);
    box(white, 1.88, 0.13, 1.72, -0.49, 2.68, 0);
    band(gold, 0.14, 0.14, 0.24, -0.49, 2.85, 0, 5);
    band(dark, 0.08, 0.08, 0.82, 0.93, 1.75, -0.35, 5);
    for (let k of sides) {
      let r = k < 0 ? 0.79 : 0.55;
      add(
        new T.CylinderGeometry(r, r, 2.06, 8),
        0x15243b,
        k * 0.98,
        r,
        0,
        pi / 2,
      );
      for (let j of sides) {
        add(
          new T.CylinderGeometry(r * 0.59, r * 0.59, 0.09, 6),
          gold,
          k * 0.98,
          r,
          1.04 * j,
          pi / 2,
        );
        box(0xfff76b, 0.1, 0.23, 0.26, 1.51, 1.32, j * 0.42);
      }
    }
    footprint(1.92, 1.28, -0.08, 0);
  } else if (type === "chimney") {
    box(dark, 2.18, 0.24, 1.83, 0, 0.09, 0);
    box(0xaa4736, 1.94, 2.7, 1.56, 0, 1.36, 0);
    for (let j = 0; j < 4; j++)
      box(0xe19a76, 1.96, 0.055, 1.58, 0, 0.62 * j + 0.42, 0);
    box(dark, 2.31, 0.23, 1.95, 0, 2.78, 0);
    box(white, 2.4, 0.16, 2, 0, 2.96, 0);
    footprint(1.38, 1.18);
  } else if (type === "fence") {
    for (let x of [-1.5, 1.5]) {
      box(wood, 0.2, 1.74, 0.21, x, 0.45, 0);
      box(white, 0.25, 0.12, 0.26, x, 1.34, 0);
    }
    for (let y of [0.52, 1.04]) box(0xc57439, 4.45, 0.22, 0.14, 0, y, 0.15);
    box(white, 4.48, 0.081, 0.18, 0, 1.17, 0.15);
  } else if (type === "flag") {
    band(dark, 0.058, 0.058, 3.55, 0, 1.32, 0, 5);
    band(red, 0.065, 0.065, 0.6, 0, 0.69, 0, 5);
    box(red, 0.73, 1.89, 0.065, 0.39, 2.12, 0);
    for (let a of [-1, 1])
      box(white, 0.43, 0.15, 0.08, 0.39 + 0.14 * a, 2.08, 0, 0, 0, -a * 0.74);
  } else if (type === "balloon") {
    const pts = [
      [0.38, 0],
      [0.85, 1.2],
      [2.15, 2.8],
      [2.34, 4.1],
      [1.75, 5.4],
      [0.85, 6.0],
      [0, 6.15],
    ];
    for (let j = 0; j < 8; j++) {
      let g = new T.LatheGeometry(
        pts.map((p) => new T.Vector2(...p)),
        1,
        (j * pi) / 4,
        pi / 4,
      );
      add(g, j % 2 ? 0xfff0ae : 0xfe3313, 0, 0, 0);
    }
    band(wood, 0.55, 0.55, 0.68, 0, -1.32, 0, 6);
    for (let k of sides) band(dark, 0.038, 0.038, 1, k * 0.39, -0.52, 0, 4);
  } else if (type === "kitchen") {
    for (let k of sides) {
      box(0xcbe0eb, 0.22, 8, 24, 6.8 * k, 3.8, 0);
      for (let j = -1; j <= 1; j++) {
        let z = j * 7.2;
        box(0x48708b, 0.33, 0.18, 6.8, 6.6 * k, 3, z);
        box(0x5281a0, 0.33, 1.86, 6.8, 6.6 * k, 4.17, z);
        for (let q of [-1, 1]) {
          box(0xb1deef, 0.36, 1.71, 3.1, 6.6 * k, 4.18, z + q * 1.62);
          box(0x9eb0bc, 1.19, 1.4, 3.18, 6.04 * k, 0.67, z + q * 1.62);
        }
        box(wood, 1.54, 0.18, 6.9, 6, 1.44, z);
        band(0x415570, 0.53, 0.53, 0.72, 6 * k, 1.89, z + 0.31, 6);
        band(dark, 0.034, 0.034, 2.2, 2.4 * k, 6.68, z, 4);
        add(
          new T.CylinderGeometry(0.15, 0.78, 0.54, 6),
          0x176f72,
          2.4 * k,
          5.59,
          z,
        );
        band(0xffea93, 0.67, 0.67, 0.09, 2.4 * k, 5.29, z, 6);
      }
      box(0x8d462c, 14, 0.6, 0.45, 0, 7.46, k * 11.95);
      box(white, 14.4, 0.27, 0.6, 0, 7.9, k * 11.95);
      for (let q of sides)
        box(0x8d462c, 0.5, 8, 0.51, q * 6.47, 3.69, k * 11.95);
    }
    box(0x493347, 14, 1, 24, 0, 8.25, 0);
  } else if (type.startsWith("block")) {
    const facade = [0xf1b482, 0xd66b59, 0x9eaac2, 0xeab25a][
      Number(type.at(-1))
    ];
    box(facade, 7.8, 13, 8, 0, -1, 0);
    for (let y of [-4.65, -1.33, 2]) {
      box(white, 7.99, 0.21, 8.2, 0, y, 0);
      for (let k of sides)
        for (let i of [-2.4, 2.4]) {
          box(
            (y + i + 9) % 3 < 1.4 ? 0xffbb49 : 0x5389b0,
            1.35,
            1.8,
            0.18,
            i,
            y + 1.62,
            4.03 * k,
          );
          box(
            (i - y + 8) % 3 < 1.2 ? 0xffbf64 : 0x46779a,
            0.18,
            1.8,
            1.35,
            3.93 * k,
            y + 1.62,
            i,
          );
        }
    }
    box(dark, 8.38, 0.32, 8.55, 0, 5.46, 0);
    box(white, 8.49, 0.15, 8.68, 0, 5.65, 0);
    box(wood, 0.79, 1.64, 0.83, -2, 6.16, 1);
  }
  const merged = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  const mesh = new T.Mesh(merged, paint);
  const castTypes = new Set([
    "ramp",
    "barrier",
    "tractor",
    "chimney",
    "bouncer",
    "cactus",
    "buoy",
    "lavarock",
    "puff",
  ]);
  mesh.castShadow = castTypes.has(type);
  mesh.receiveShadow = !type.startsWith("colossus") && type !== "peak" && type !== "cloud" && type !== "coin" && type !== "flag" && type !== "fence";
  if (type === "coin") {
    mesh.material = coinMat;
  }
  if (type === "whale") {
    const wet = shiny.clone();
    wet.roughness = 0.31;
    wet.customProgramCacheKey = () => "breaching";
    wet.onBeforeCompile = (shader) => {
      shader.uniforms.clockTime = waterTime;
      shader.vertexShader =
        "uniform float clockTime;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
        #include <begin_vertex>
        float tail = smoothstep(1.,7.,-position.x);
        float wing = smoothstep(1.55,3.22,abs(position.z)) * (1.-tail);
        transformed.y += tail * (1.45*sin(4.1*clockTime+position.x*.40)-.53);
        transformed.y += wing * (.5*sin(clockTime*3.1+position.z*.45) - .49);
        transformed.z += tail*.48*cos(clockTime*3.4+position.x*.38);
      `,
        );
    };
    mesh.material = wet;
    mesh.castShadow = false;
  }
  if (type === "kitchen") mesh.castShadow = false;
  if (type === "gate") {
    mesh.material = shiny.clone();
    mesh.material.emissive.set(0x803208);
  } else if (type === "icegate" || type === "crystal") {
    mesh.material = crystalMat;
  }
  if (/^(basalt|lavarock|boulder|cap|stump|bouncer|puff|arch)/.test(type))
    mesh.material = lit;
  if (type.startsWith("colossus")) {
    mesh.material = colossal;
    mesh.castShadow = mesh.receiveShadow = false;
  }
  if (type === "peak") mesh.castShadow = mesh.receiveShadow = false;
  if (shadows.length) mesh.add(makeSoftShadow(shadows));
  cache.set(type, mesh);
  return mesh.clone();
}
