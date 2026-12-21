import * as T from "three";
import { waterTime } from "./terrain.js";
import { landmark } from "./landmarks.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const pi = Math.PI,
  white = 0xf8fbff,
  dark = 0x172f55,
  red = 0xf02b20,
  gold = 0xffb011,
  wood = 0x97502b;
const paint = new T.MeshStandardMaterial({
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
const cache = new Map();
export function prop(type) {
  if (cache.has(type)) return cache.get(type).clone();
  const pieces = [];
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
    add(new T.CylinderGeometry(r, r, h, 10), c, ...p);
  const sides = [-1, 1];
  const gem = (c, w, h, d, x, y, z, angle = 0, tilt = 0) =>
    add(
      new T.IcosahedronGeometry(1, 0).scale(w, h, d),
      c,
      x,
      y,
      z,
      0,
      angle,
      tilt,
    );
  const band = (c, a, b, h, x, y, z, n = 8) =>
    add(new T.CylinderGeometry(a, b, h, n), c, x, y, z);
  if (type === "palm") {
    for (let j = 0; j < 10; j++)
      band(
        j % 2 ? 0x945127 : 0xc06a31,
        0.16,
        0.24,
        0.58,
        0.8 * Math.sin(j * 0.17),
        j * 0.49,
        0,
        7,
      );
    for (let j = 0; j < 10; j++) {
      let angle = j * 2.4,
        high = j % 3;
      const leaf = new T.PlaneGeometry(1.1, 3.55, 2, 6),
        p = leaf.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let v = p.getY(i) / 3.55 + 0.5,
          u = p.getX(i);
        p.setXYZ(
          i,
          u * (0.06 + Math.sin(Math.PI * v)) * (i % 3 ? 0.99 : 0.82),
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
    for (let i = 0; i < 4; i++)
      gem(
        0x824121,
        0.26,
        0.34,
        0.26,
        0.83 + Math.cos(i * 1.7) * 0.33,
        4.42,
        0.34 * Math.sin(i * 1.7),
      );
  } else if (type === "mesa" || type === "spire") {
    const sea = type === "spire";
    for (let j = 0; j < 4; j++) {
      const x = [0, 1.74, -1.93, 0.6][j],
        z = [0, 1, -0.3, 1.7][j],
        h = [1, 0.66, 0.54, 0.32][j];
      let y = -1.1;
      for (let k = 0; k < 8; k++) {
        let r = [3.1, 2.54, 2.32, 1.85, 1.79, 1.57, 1.81, 1.57, 1.39],
          d = [2, 1, 0.35, 2.1, 0.4, 2.3, 0.54, 0.66][k] * h;
        const rock = new T.CylinderGeometry(r[k + 1] * h, r[k] * h, d, 8);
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
            ? [
                0x35555d, 0x4a7780, 0x405062, 0x497876, 0x52876a, 0x277764,
                0x519e3d, 0x96ce32,
              ]
            : [
                0x9e382d, 0xd65229, 0xffa449, 0xb84426, 0xf8933b, 0xce512c,
                0xa83828, 0xff9a48,
              ])[k],
          x,
          y + d / 2,
          z,
        );
        y += d;
        if (sea && (k === 7 || k === 4)) {
          for (let n = 0; n < 6; n++) {
            const a = n * 2.4,
              radius = k === 7 ? 1 : 1.45;
            gem(
              [0x297d4b, 0x59aa32, 0x96c736][n % 3],
              0.96 * h,
              (0.49 + 0.44 * (n % 3)) * h,
              0.84 * h,
              x + Math.sin(a) * radius * h,
              y,
              z + Math.cos(a) * radius * h,
            );
          }
        }
        if (!sea && k === 5)
          for (let n = 0; n < 4; n++) {
            let a = n * 1.57;
            band(
              0xac4125,
              0.24 * h,
              0.58 * h,
              3.85 * h,
              x + Math.sin(a) * 1.62 * h,
              y - 1.8 * h,
              z + Math.cos(a) * 1.62 * h,
              5,
            );
          }
      }
    }
  } else if (type === "cactus") {
    for (let k of sides) {
      cyl(0x31804d, 0.21, 1.2, k * 0.51, 1.32 + k * 0.36, 0, 0, 0, 1.57);
      cyl(0x409351, 0.205, 1.33, k * 0.91, 1.91 + k * 0.36, 0);
      gem(0x6da738, 0.2, 0.21, 0.2, k * 0.91, 2.57 + k * 0.36, 0);
      gem(0xff3045, 0.175, 0.18, 0.175, k * 0.91, 2.79 + k * 0.36, 0);
    }
    cyl(0x318859, 0.35, 3.95, 0, 1.84, 0);
    gem(0x68ac42, 0.35, 0.38, 0.35, 0, 3.8, 0);
    for (let i = 0; i < 6; i++)
      cyl(
        0x90b944,
        0.035,
        3.7,
        0.338 * Math.cos((i * pi) / 3),
        1.92,
        0.338 * Math.sin((i * pi) / 3),
      );
  } else if (type === "island") {
    gem(0xffda84, 2.75, 1, 4, 0, 0.02, 0);
    gem(0x6bc445, 1.96, 1, 2.85, 0, 0.25, 0);
    for (let k of sides) gem(0x465568, 0.82, 0.97, 0.84, k * 1.22, 0.58, 1);
  } else if (type === "buoy") {
    band(red, 0.53, 0.89, 1.21, 0, 0.5, 0, 10);
    band(white, 0.4, 0.57, 0.42, 0, 1.31, 0, 10);
    band(red, 0.12, 0.46, 0.69, 0, 1.85, 0, 10);
    cyl(dark, 0.1, 0.65, 0, 2.44, 0);
    gem(gold, 0.27, 0.23, 0.27, 0, 2.82, 0);
    add(new T.TorusGeometry(0.91, 0.13, 5, 12), dark, 0, 0.16, 0, pi / 2);
  } else if (type === "whale") {
    // Model the body as a tapered sweep from tail to rounded snout.
    const radius = [
      0.35, 0.64, 0.62, 0.84, 1.15, 1.55, 1.83, 1.98, 2.01, 1.91, 1.63, 1.22,
      0.49, 0.05,
    ];
    for (let j = 0; j < radius.length - 1; j++) {
      const r = radius[j],
        q = radius[j + 1],
        x = j - 6;
      for (let k = 0; k < 12; k++) {
        const c =
          k < 3 || k >= 9
            ? 0x135785
            : k === 3 || k === 8
              ? 0x3ea6b2
              : k % 2
                ? 0xdaf5ec
                : 0xbcdfe1;
        add(
          new T.CylinderGeometry(
            q,
            r,
            1.012,
            1,
            1,
            true,
            (k * pi) / 6,
            pi / 6,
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
      for (let i = 0; i < 6; i++)
        gem(
          0x80eced,
          0.08,
          0.09,
          0.08,
          -3.6 + i * 1.35,
          0.46,
          Math.max(0.08, radius[Math.min(radius.length - 1, Math.floor(i * 1.4) + 2)] * 0.96) * k,
        );
    }
    add(new T.ConeGeometry(0.7, 1.6, 6), 0x174879, -1.51, 1.58, 0, 0, 0, 0.57);
  } else if (type === "gate" || type === "icegate") {
    const rock = type === "gate" ? 0x7c2933 : 0x274293,
      trim = type === "gate" ? 0xffba30 : 0x56eaff;
    for (let k = 0; k < 16; k++) {
      add(
        new T.TorusGeometry(10, 0.58, 5, 3, k % 2 === 0 ? 0.32 : 0.38).rotateZ(
          (k * pi) / 8,
        ),
        k % 2 === 0 ? trim : rock,
        0,
        0,
        0,
      );
      const a = (k * pi) / 8;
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
      add(new T.TorusGeometry(r, 0.085, 5, 36), trim, 0, 0, 0);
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
    for (let i = 0; i < 9; i++)
      gem(
        i % 3 ? 0xd4eaff : white,
        3 + (i % 3),
        2 + ((i * 3) % 4),
        3.6,
        Math.sin(i * 2.4) * 4,
        Math.cos(i * 4) * 1.7,
        Math.cos(i * 2.4) * 3,
      );
  } else if (type === "shard") {
    band(0x302765, 2.93, 0.05, 9, 0, -4, 0, 6);
    band(0x554097, 3.78, 2.93, 2, 0, 1.5, 0, 6);
    band(0x48d6ff, 3.9, 3.78, 0.45, 0, 2.73, 0, 6);
    gem(white, 4.31, 0.7, 4.24, 0, 3, 0);
  } else if (type === "peak") {
    // A broad alpine summit: rock below, snow above.
    const g = new T.ConeGeometry(17, 30, 13, 7).toNonIndexed(),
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
    const n = type === "basalt" ? 11 : type === "boulder" ? 15 : 7,
      spread = type === "lavarock" ? 0.42 : type === "boulder" ? 0.72 : 1.12;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4,
        r = Math.sqrt(j) * spread,
        w = spread * 0.95,
        h =
          type === "lavarock"
            ? 2.5 - j * 0.24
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
        6,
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
          6,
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
          6,
        );
    }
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
    for (let j = 0; j < 5; j++) {
      const y = (j * stem) / 5,
        a = foot * (1.25 - j * 0.12);
      band(
        j % 2 ? 0xc9c4e4 : 0xb4b0d6,
        a * 0.9,
        a,
        stem / 5 + 0.05,
        bend(y),
        y + stem / 10,
        0,
        8,
      );
    }
    const top = bend(stem),
      hgt = pad ? 0.62 : fat ? 1.9 : 1.75;
    const dome = [];
    for (let j = 0; j <= 6; j++) {
      const a = (j / 6) * pi * 0.5;
      dome.push(
        new T.Vector2(Math.max(0.001, r * Math.cos(a)), hgt * Math.sin(a)),
      );
    }
    add(new T.LatheGeometry(dome, 14), hue, top, stem, 0);
    // Glowing gills under the cap.
    add(
      new T.CylinderGeometry(
        r * 0.99,
        foot * 0.8,
        pad ? 0.16 : 0.6,
        14,
        1,
        true,
      ),
      0xffa7f2,
      top,
      stem - (pad ? 0.08 : 0.3),
      0,
    );
    add(
      new T.TorusGeometry(r * 0.985, pad ? 0.09 : 0.11, 5, 16),
      0xfff2a8,
      top,
      stem,
      0,
      pi / 2,
    );
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4,
        b = 0.3 + 0.95 * Math.sqrt(j / 7),
        q = r * (0.12 + 0.035 * (j % 3));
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
  } else if (type === "puff") {
    for (let j = 0; j < 5; j++) {
      const a = j * 1.26,
        h = 1.05 + 0.3 * (j % 3);
      band(
        0x4b2a86,
        0.2,
        0.34,
        h,
        0.66 * Math.sin(a),
        h / 2,
        0.66 * Math.cos(a),
        8,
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
    band(0x5b349c, 0.32, 0.52, 1.8, 0, 0.9, 0, 9);
    gem(0xff3f86, 0.68, 0.72, 0.68, 0, 2.12, 0);
  } else if (type === "arch5" || type === "arch6") {
    const lava = type === "arch5";
    for (let j = 0; j <= 16; j++) {
      const a = (j / 16) * pi,
        r = 1.85 + 1.25 * Math.abs(Math.cos(a)) + 0.35 * Math.sin(j * 2.7);
      add(
        new T.DodecahedronGeometry(r, 0).scale(1, 1, 1.15),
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
              5,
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
    cyl(wood, 0.18, 1, 0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      let r = 1.66 - i * 0.31,
        y = 1.68 + i * 1.12;
      add(new T.CylinderGeometry(0.13, r, 2.26, 8), 0x235757, 0, y, 0);
      add(
        new T.CylinderGeometry(0.016, r * 0.9, 2.09, 8),
        white,
        0,
        y + 0.38,
        0,
      );
    }
  } else if (type === "ramp") {
    box(dark, 3, 0.26, 4.3, 0, 0.48, 0, 0.322);
    box(gold, 2.95, 0.12, 4.3, 0, 0.65, 0, 0.322);
    for (let k of sides) {
      box(0xff6811, 0.16, 0.25, 4.3, 1.43 * k, 0.69, 0, 0.322);
      box(dark, 0.16, 1.34, 0.2, 1.39 * k, 0.62, -1.95);
      for (let z of [-1.15, 0.05, 1.25]) {
        let g = new T.BoxGeometry(1.38, 0.036, 0.51)
          .rotateY(-k * 0.46)
          .rotateX(0.322);
        add(g, white, 0.57 * k, 0.75 - z * 0.333, z);
      }
    }
  } else if (type === "coin") {
    band(0xf5820b, 0.42, 0.42, 0.14, 0, 0, 0, 10);
    pieces.at(-1).rotateX(pi / 2);
    for (let k of sides) {
      add(
        new T.CircleGeometry(0.37, 10),
        0xffbb00,
        0,
        0,
        0.075 * k,
        0,
        k > 0 ? 0 : pi,
      );
      add(new T.TorusGeometry(0.377, 0.043, 4, 10), 0xffdf36, 0, 0, 0.071 * k);
      let s = new T.Shape();
      for (let j = 0; j < 10; j++) {
        let a = (j * pi) / 5,
          r = j % 2 ? 0.145 : 0.276;
        s[j ? "lineTo" : "moveTo"](Math.sin(a) * r, Math.cos(a) * r);
      }
      s.closePath();
      add(
        new T.ShapeGeometry(s),
        0xfff582,
        0,
        0,
        0.092 * k,
        0,
        k > 0 ? 0 : pi,
      );
    }
  } else if (type === "barrier") {
    for (let k of sides) {
      box(wood, 0.18, 1.28, 0.24, k * 1.04, 0.56, 0);
      box(dark, 0.35, 0.15, 0.83, k * 1.04, 0.09, 0);
    }
    box(red, 2.69, 0.65, 0.24, 0, 0.82, 0);
    box(white, 2.74, 0.1, 0.29, 0, 1.18, 0);
    for (let i = -1; i <= 1; i++)
      box(white, 0.39, 0.72, 0.03, 0.78 * i, 0.82, 0.13, 0, 0, -0.5);
  } else if (type === "tractor") {
    box(dark, 2.64, 0.54, 1.3, 0, 0.61, 0);
    box(red, 2.96, 0.65, 1.25, 0, 1.13, 0);
    box(0x203552, 1.52, 1.4, 1.35, -0.49, 1.79, 0);
    box(0x4587b5, 1.4, 0.91, 1.395, -0.49, 1.93, 0);
    box(dark, 0.1, 1, 1.41, -0.43, 1.86, 0);
    box(red, 1.8, 0.17, 1.65, -0.49, 2.54, 0);
    box(white, 1.88, 0.13, 1.72, -0.49, 2.68, 0);
    cyl(gold, 0.14, 0.24, -0.49, 2.85, 0);
    cyl(dark, 0.08, 0.82, 0.93, 1.75, -0.35);
    for (let k of sides) {
      let r = k < 0 ? 0.79 : 0.55;
      cyl(0x15243b, r, 2.06, k * 0.98, r, 0, pi / 2);
      for (let j of sides) {
        cyl(gold, r * 0.59, 0.09, k * 0.98, r, 1.04 * j, pi / 2);
        cyl(wood, r * 0.23, 0.1, k * 0.98, r, 1.08 * j, pi / 2);
        box(0xfff76b, 0.1, 0.23, 0.26, 1.51, 1.32, j * 0.42);
      }
    }
  } else if (type === "chimney") {
    box(dark, 2.18, 0.24, 1.83, 0, 0.09, 0);
    box(0xaa4736, 1.94, 2.7, 1.56, 0, 1.36, 0);
    for (let j = 0; j < 8; j++) {
      box(0xe19a76, 1.96, 0.034, 1.58, 0, 0.32 * j + 0.27, 0);
      for (let x = -0.9; x < 0.7; x += 0.67)
        box(
          0xe19a76,
          0.038,
          0.32,
          0.03,
          x + 0.3 * (j % 2),
          0.32 * j + 0.43,
          0.78,
        );
    }
    box(dark, 2.31, 0.23, 1.95, 0, 2.78, 0);
    box(white, 2.4, 0.16, 2, 0, 2.96, 0);
  } else if (type === "fence") {
    for (let x of [-1.5, 1.5]) {
      box(wood, 0.2, 1.74, 0.21, x, 0.45, 0);
      box(white, 0.25, 0.12, 0.26, x, 1.34, 0);
    }
    for (let y of [0.52, 1.04]) box(0xc57439, 4.45, 0.22, 0.14, 0, y, 0.15);
    box(white, 4.48, 0.081, 0.18, 0, 1.17, 0.15);
  } else if (type === "flag") {
    cyl(dark, 0.058, 3.55, 0, 1.32, 0);
    cyl(red, 0.065, 0.6, 0, 0.69, 0);
    box(red, 0.73, 1.89, 0.065, 0.39, 2.12, 0);
    for (let a of [-1, 1])
      box(white, 0.43, 0.15, 0.08, 0.39 + 0.14 * a, 2.08, 0, 0, 0, -a * 0.74);
  } else if (type === "balloon") {
    for (let j = 0; j < 10; j++) {
      let pts = [
        [0.38, 0],
        [0.6, 0.8],
        [1.9, 2.42],
        [2.36, 3.67],
        [2.24, 4.57],
        [1.86, 5.38],
        [1.18, 5.9],
        [0.48, 6.12],
        [0, 6.15],
      ];
      let g = new T.LatheGeometry(
        pts.map((p) => new T.Vector2(...p)),
        2,
        (j * pi) / 5,
        pi / 5,
      );
      add(g, j % 2 ? 0xfff0ae : 0xfe3313, 0, 0, 0);
    }
    cyl(wood, 0.55, 0.68, 0, -1.32, 0);
    for (let k of sides) cyl(dark, 0.038, 1, k * 0.39, -0.52, 0);
  } else if (type === "kitchen") {
    for (let k of sides) {
      box(0xcbe0eb, 0.22, 8, 24, 6.8 * k, 3.8, 0);
      for (let j = -2; j <= 2; j++) {
        let z = j * 4.72;
        box(0x48708b, 0.33, 0.16, 4.63, 6.6 * k, 3, z);
        box(0x5281a0, 0.33, 1.86, 4.63, 6.6 * k, 4.17, z);
        for (let q of [-1, 1]) {
          box(0xb1deef, 0.36, 1.71, 2.14, 6.6 * k, 4.18, z + q * 1.12);
          box(0x9eb0bc, 1.19, 1.4, 2.22, 6.04 * k, 0.67, z + q * 1.12);
          box(dark, 0.09, 0.105, 1.22, 5.43 * k, 1.12, z + q * 1.12);
        }
        box(wood, 1.54, 0.18, 4.7, 6, 1.44, z);
        for (let q = 0; q < 4; q++)
          cyl(white, 0.48, 0.083, 5.9 * k, 1.57 + q * 0.09, z - 1.38);
        cyl(0x415570, 0.53, 0.72, 6 * k, 1.89, z + 0.31);
        cyl(0x95b0bd, 0.58, 0.1, 6 * k, 2.26, z + 0.31);
        cyl(dark, 0.11, 0.12, 6 * k, 2.35, z + 0.31);
        box(dark, 0.13, 0.13, 1.49, 6 * k, 2.1, z + 0.31);
        cyl(dark, 0.034, 2.2, 2.4 * k, 6.68, z);
        add(
          new T.CylinderGeometry(0.15, 0.78, 0.54, 10),
          0x176f72,
          2.4 * k,
          5.59,
          z,
        );
        cyl(0xffea93, 0.67, 0.09, 2.4 * k, 5.29, z);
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
        for (let i of [-2.63, 0, 2.63]) {
          box(dark, 1.41, 1.99, 0.14, i, y + 1.62, 4.02 * k);
          box(
            (y + i + 9) % 3 < 1.4 ? 0xffbb49 : 0x5389b0,
            1.19,
            1.72,
            0.17,
            i,
            y + 1.62,
            4.03 * k,
          );
          box(white, 0.09, 1.9, 0.19, i, y + 1.62, 4.04 * k);
          box(white, 1.62, 0.12, 0.3, i, y + 0.65, 4.04 * k);
          box(dark, 0.14, 2, 1.41, 3.91 * k, y + 1.62, i);
          box(
            (i - y + 8) % 3 < 1.2 ? 0xffbf64 : 0x46779a,
            0.17,
            1.73,
            1.19,
            3.93 * k,
            y + 1.62,
            i,
          );
          box(white, 0.29, 0.11, 1.58, 3.94 * k, y + 0.65, i);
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
    "fence",
    "flag",
    "pine",
    "cactus",
    "buoy",
    "bouncer",
    "puff",
    "lavarock",
    "island",
  ]);
  mesh.castShadow = castTypes.has(type);
  mesh.receiveShadow = !type.startsWith("colossus") && type !== "peak" && type !== "cloud" && type !== "coin";
  if (type === "coin") {
    mesh.material = paint.clone();
    mesh.material.emissive.set(0x924300);
  }
  if (type === "whale") {
    const wet = paint.clone();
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
  if (["gate", "icegate", "crystal"].includes(type)) {
    mesh.material = paint.clone();
    mesh.material.emissive.set(type === "gate" ? 0x803208 : 0x103e9e);
  }
  if (/^(basalt|lavarock|boulder|cap|stump|bouncer|puff|arch)/.test(type))
    mesh.material = lit;
  if (type.startsWith("colossus")) {
    mesh.material = colossal;
    mesh.castShadow = mesh.receiveShadow = false;
  }
  if (type === "peak") mesh.castShadow = mesh.receiveShadow = false;
  cache.set(type, mesh);
  return mesh.clone();
}
