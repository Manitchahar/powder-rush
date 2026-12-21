import * as T from "three";
import { createVillage } from "./village.js";
import { glacial } from "./sky.js";
import { prop } from "./props.js";
import { createLandmarks } from "./landmarks.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  size,
  span,
  zone,
  road,
  grade,
  slope,
  tilt,
  bank,
  fork,
  path,
  edge,
  part,
  wide,
  splits,
  alt,
  decorate,
  waterTime,
} from "./terrain.js";
export { size, span, zone, road, grade, slope } from "./terrain.js";
const yaw = (s) => -Math.atan((road(s + 1) - road(s - 1)) * 0.5);
const village = createVillage();
const plain = new T.BoxGeometry(),
  cable = new T.MeshBasicMaterial({ color: 0x263b51 });
const glow = document.createElement("canvas");
glow.width = glow.height = 128;
const ctx = glow.getContext("2d"),
  falloff = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
falloff.addColorStop(0, "white");
falloff.addColorStop(0.22, "rgba(255,255,255,.47)");
falloff.addColorStop(1, "rgba(255,255,255,0)");
ctx.fillStyle = falloff;
ctx.fillRect(0, 0, 128, 128);
const light = new T.CanvasTexture(glow);
const haze = new T.SpriteMaterial({
  map: light,
  opacity: 0.24,
  depthWrite: false,
});
const flame = [0xff921c, 0x62eaff, 0xff4c10, 0x4dffd0].map(
  (color) =>
    new T.SpriteMaterial({
      map: light,
      color,
      opacity: 0.92,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
);
const spritz = new T.IcosahedronGeometry(1),
  spray = new T.MeshBasicMaterial({ color: 0xe2ffff });
const magma = new T.MeshBasicMaterial({ color: 0xff7a1c });
const ahead = 9,
  detail = 158;
const balloon = prop("balloon");
const pane = new T.Mesh(
  plain,
  new T.MeshPhysicalMaterial({
    color: 0x89ecff,
    roughness: 0.04,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  }),
);
function kitchen(start) {
  const room = prop("kitchen");
  room.geometry = room.geometry.clone();
  const p = room.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = start + 13 - p.getZ(i);
    p.setX(i, p.getX(i) + road(s));
    p.setY(i, p.getY(i) + grade(s));
  }
  room.position.z = -13;
  return room;
}
const ice = [
  0xe5efff, 0xffaf4b, 0x02bccc, 0x7798b2, 0x735af2, 0x4a3d4c, 0x1c5f63,
];
function surface(kind) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    ctx.fillStyle = "rgba(60,116,188," + Math.random() * 0.116 + ")";
    ctx.fillRect(
      Math.random() * 256,
      Math.random() * 256,
      Math.random() * 1.5,
      Math.random() * 2.5,
    );
  }
  for (let i = 0; i < 32; i++) {
    ctx.fillStyle = "rgba(77,130,192," + Math.random() * 0.065 + ")";
    ctx.fillRect(
      Math.random() * 256,
      Math.random() * 256,
      1 + Math.random() * 3,
      12 + Math.random() * 52,
    );
  }
  if (kind === 3)
    for (let i = 0; i < 256; i += 64) {
      ctx.fillStyle = "#89a0b8";
      ctx.fillRect(i, 0, 2, 256);
      ctx.fillRect(0, i, 256, 2);
    }
  if (kind === 4)
    for (let i = 0; i < 16; i++) {
      ctx.beginPath();
      let x = Math.random() * 256,
        y = Math.random() * 256;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++)
        ctx.lineTo(
          (x += (Math.random() - 0.5) * 34),
          (y += Math.random() * 20),
        );
      ctx.strokeStyle = "#ffffff77";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = "#6ab3e563";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 2;
  return new T.MeshStandardMaterial({
    vertexColors: true,
    map: tex,
    roughness: kind === 2 ? 0.61 : kind > 2 && kind < 5 ? 0.23 : 0.86,
  });
}
const surfaces = [0, 1, 2, 3, 4, 5, 6].map(surface);
surfaces.forEach(decorate);
function ground(start, kind) {
  const pts = [],
    colors = [],
    uv = [],
    indices = [];
  const xs = [
    -260, -140, -75, -42, -24, -14, -9, -6.1, -5.6, -4, -2, 0, 2, 4, 5.6, 6.1,
    9, 14, 24, 42, 75, 140, 260,
  ];
  if ([1, 2, 5, 6].includes(kind))
    xs.splice(
      0,
      xs.length,
      -260, -140, -80, -50, -34, -24, -17, -12, -9, -7, -5, -3.5, -2, -0.7, 0.7,
      2, 3.5, 5, 7, 9, 12, 17, 24, 34, 50, 80, 140, 260,
    );
  if (kind === 4)
    xs.splice(
      0,
      xs.length,
      ...Array.from({ length: 19 }, (_, i) => i - 9),
    );
  const n = xs.length;
  const rows = [];
  for (let j = 0; j <= size; j += 2) rows.push(j);
  const rCount = rows.length;
  for (let r = 0; r < rCount; r++) {
    let j = rows[r],
      s = start + j;
    for (let i = 0; i < n; i++) {
      let x = xs[i],
        a = Math.abs(x),
        v = 0;
      if ((kind === 0 || kind === 3) && a > 5.6) {
        v =
          kind === 3
            ? a > 6
              ? -6
              : 0.22
            : Math.min(1, (a - 5.6) * 1.35) *
                (0.47 + 0.17 * Math.sin(0.83 * s + x)) +
              Math.min(62, Math.max(0, a - 8)) *
                (0.12 + 0.08 * Math.sin(0.081 * s + x * 0.07)) +
              Math.max(0, a - 70) * 0.05 +
              0.16 * Math.sin(a * 0.6 + s * 0.4);
        if (
          (j === size && zone(s) !== kind) ||
          (j === 0 && zone(s - 1) !== kind)
        )
          v = 0;
      }
      // Snow and rooftops spread sideways where the course opens up.
      if (kind === 0 || kind === 3)
        x += (edge(s) - 4.52) * T.MathUtils.clamp(x / 5, -1, 1);
      if (kind === 4) {
        x = (x * (edge(s) + 1.08)) / 9;
        a = Math.abs(x);
      }
      pts.push(x + road(s), grade(s) + v + bank(s, x), -j);
      const color = new T.Color(
        (kind === 0 || kind === 3) && a > 5.6 ? 0xd9e9ff : ice[kind],
      );
      if (kind === 1)
        color
          .lerp(
            new T.Color(0xffdf82),
            0.47 + 0.33 * Math.sin(x * 0.16 + s * 0.087),
          )
          .multiplyScalar(0.88 + 0.12 * Math.cos(0.63 * x + s * 0.14));
      if (kind === 2)
        color
          .lerp(
            new T.Color(0x49ffe5),
            0.33 + 0.27 * Math.sin(x * 0.2 + s * 0.18),
          )
          .multiplyScalar(0.72 + 0.24 * Math.cos(x * 0.5 + s * 0.4));
      if (kind === 4) color.lerp(new T.Color(0x33efff), Math.min(1, a / 6));
      if (kind === 5) {
        color
          .lerp(new T.Color(0x7d5560), 0.3 + 0.3 * Math.sin(x * 0.4 + s * 0.2))
          .lerp(
            new T.Color(0xff3808),
            T.MathUtils.smoothstep(a, edge(s) + 2.6, edge(s) + 4.4),
          );
      }
      if (kind === 6)
        color
          .lerp(
            new T.Color(0x7a52cf),
            0.4 + 0.38 * Math.sin(x * 0.13 + s * 0.06),
          )
          .multiplyScalar(0.92 + 0.14 * Math.cos(0.5 * x + s * 0.21));
      if ((kind === 0 || kind === 3) && a > 5 && a < 6.1)
        color.multiplyScalar(0.82);
      if ((kind === 0 || kind === 3) && a > 6)
        color.multiplyScalar(0.9 + 0.08 * Math.cos(0.5 * s + x));
      const left = span - ((((start % span) + span) % span) + j);
      if (left < 16 && start >= 0) {
        const feather = T.MathUtils.smoothstep(
          left,
          0,
          13 + 2.5 * Math.cos(x * 0.9),
        );
        color.lerp(new T.Color(ice[zone(start + size)]), 1 - feather);
      }
      colors.push(...color.toArray());
      uv.push(x / 9, (j + (start % 2704)) / 13);
      let k = r * n + i;
      if (r < rCount - 1 && i < n - 1)
        indices.push(k, k + 1, k + n, k + 1, k + 1 + n, k + n);
    }
  }
  const g = new T.BufferGeometry();
  for (let [name, arr, num] of [
    ["position", pts, 3],
    ["color", colors, 3],
    ["uv", uv, 2],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(arr, num));
  g.setIndex(indices);
  g.computeVertexNormals();
  // Both tiles meeting on a seam use the same analytic surface normal.
  // This keeps the sun's reflection continuous at tile boundaries.
  const normal = g.attributes.normal;
  const up = new T.Vector3();
  for (const r of [0, rCount - 1]) {
    const j = rows[r];
    const d = start + j;
    const heading = road(d + 0.5) - road(d - 0.5);
    for (let i = 1; i < n - 1; i++) {
      const k = r * n + i;
      const x = pts[k * 3] - road(d);
      if ((kind === 0 || kind === 3) && Math.abs(x) > edge(d) + 0.8) continue;
      const across = bank(d, x + 0.5) - bank(d, x - 0.5);
      const along =
        grade(d + 0.5) - grade(d - 0.5) + bank(d + 0.5, x) - bank(d - 0.5, x);
      up.set(-across, 1, along - heading * across).normalize();
      normal.setXYZ(k, up.x, up.y, up.z);
    }
  }
  const m = new T.Mesh(g, surfaces[kind]);
  m.receiveShadow = true;
  return m;
}
export function createWorld(scene, sky) {
  glacial(surfaces[3], sky, 0.75);
  const sights = createLandmarks(scene, light);
  const tiles = new Map();
  const token = prop("coin");
  const coins = new T.InstancedMesh(token.geometry, token.material, 128);
  const transform = new T.Matrix4();
  coins.frustumCulled = false;
  coins.instanceMatrix.setUsage(T.DynamicDrawUsage);
  coins.count = 0;
  scene.add(coins);
  const steam = new T.BufferGeometry();
  const plume = new T.BufferAttribute(new Float32Array(2 * 11 * 7 * 3), 3);
  steam.setAttribute("position", plume);
  const smoke = new T.Points(
    steam,
    new T.PointsMaterial({
      map: light,
      size: 2.25,
      transparent: true,
      depthWrite: false,
      color: 0xfff5f3,
      opacity: 0.37,
    }),
  );
  smoke.frustumCulled = false;
  scene.add(smoke);
  const flues = [
    [1.55, 7.99, -0.85],
    [1.4, 8.54, -0.9],
    [-1.55, 7.13, -0.95],
    [2.81, 8.51, -0.35],
  ];
  let seed = 1;
  function build(i) {
    let start = i * size,
      kind = zone(start),
      group = new T.Group(),
      close = new T.Group(),
      section = part(start),
      grow = (d) => edge(start + d) - 4.52,
      open = wide(start + 13),
      things = [],
      moves = [],
      staticKeep = new Set();
    let randSeed = (i + 652) * 12713 + (i > 2 ? seed : 0);
    function rand() {
      randSeed = (Math.imul(randSeed, 1664525) + 1013904223) >>> 0;
      return randSeed / 4294967296;
    }
    // Scenery beyond the trail uses its own sequence.
    let farSeed = (i + 77) * 7919 + seed;
    function far() {
      farSeed = (Math.imul(farSeed, 1664525) + 1013904223) >>> 0;
      return farSeed / 4294967296;
    }
    const floor = ground(start, kind);
    group.add(floor, close);
    const firs = [],
      chimneys = [];
    const inside = kind === 3 && i % 8 === 4 && section !== 1;
    const room = inside ? kitchen(start) : null;
    if (room) group.add(room);
    // Small objects live in "close" and are skipped at long range.
    function put(obj, x, y, d, angle = 0, scale = 1, owner = group) {
      obj.position.set(
        road(start + d) + x,
        grade(start + d) + bank(start + d, x) + y,
        -d,
      );
      obj.rotation.y = angle;
      obj.scale.setScalar(scale);
      owner.add(obj);
      return obj;
    }
    const q = i % 8;
    const nearBridge = (d) =>
      kind === 0 &&
      [98, 490].some((at) => Math.abs(((start + d) % span) - at) < 7);
    // Big shapes out to the horizon.
    for (let side of [-1, 1])
      for (let k = 0; k < 2; k++) {
        const near = 48 + k * 58 + far() * 46,
          d = far() * 24,
          turn = far() * 6;
        if (kind === 0) {
          if (k === 0)
            put(
              prop("pine"),
              side * near * 0.86,
              4,
              d,
              turn,
              2.6 + far() * 1.6,
            ).castShadow = false;
          else if (i % 2)
            put(
              prop("peak"),
              side * (118 + far() * 85),
              3,
              d,
              turn,
              1.3 + far() * 1.5,
            );
        } else if (kind === 1)
          put(prop("mesa"), side * near, -4, d, turn, 3.4 + k * 2 + far() * 3);
        else if (kind === 2) {
          if ((i + k) % 2)
            put(
              prop("spire"),
              side * (near + 14),
              -4,
              d,
              turn,
              3 + k * 1.6 + far() * 3,
            );
        } else if (kind === 3)
          put(
            prop("block" + Math.floor(far() * 4)),
            side * (15 + grow(d) + 12 * (k + 1) + far() * 5),
            -9 + far() * 9,
            d,
            turn * 0.05,
            1.3 + far() * 0.35,
          );
        else if (kind === 4) {
          if ((i + k) % 2)
            put(
              prop("shard"),
              side * near,
              far() * 40 - 22,
              d,
              turn,
              2.6 + far() * 3.4,
            );
        } else if (kind === 5)
          put(
            prop("basalt"),
            side * near * 0.8,
            -3,
            d,
            turn,
            2.4 + k + far() * 2.6,
          );
        else if (side > 0 || k === 0)
          // Keep the left side low so the Mother Mushroom stands clear.
          put(
            prop("cap" + Math.floor(far() * 3)),
            side * near * 0.74,
            -2,
            d,
            turn,
            side > 0 ? 2 + k * 1.2 + far() * 1.5 : 1.3 + far() * 0.8,
          );
      }
    if (kind === 5 || kind === 6) {
      for (let side of [-1, 1])
        for (let k = 0; k < 2; k++) {
          const d = 4 + k * 12 + rand() * 7,
            e = edge(start + d);
          if (kind === 5)
            put(
              prop("basalt"),
              side * (e + 6.5 + rand() * 13),
              -0.6,
              d,
              rand() * 6,
              0.75 + rand() * 1.25,
            );
          else {
            const big = k === 0 ? 1.25 + rand() * 1.2 : 0.45 + rand() * 0.5;
            put(
              prop("cap" + Math.floor(rand() * 3)),
              side * (e + 1.7 + big * 2.4 + rand() * 5),
              -0.4,
              d,
              rand() * 6,
              big,
            );
          }
        }
      if (q === 2 || (section === 1 && q === 6)) {
        const d = 13,
          arch = put(
            prop("arch" + kind),
            0,
            0,
            d,
            yaw(start + d),
            Math.max(1, (edge(start + d) + 3.4) / 11.5),
          );
        for (let j = 0; j < 5; j++) {
          const orb = new T.Sprite(flame[kind === 5 ? 2 : 3]),
            a = 0.5 + j * 0.53;
          orb.position.set(12 * Math.cos(a), 10 * Math.sin(a) - 1, 1.4);
          orb.scale.setScalar(5);
          arch.add(orb);
        }
      }
      if (kind === 5 && (q === 1 || q === 5)) {
        // Fire leaps out of the lake and arcs over the track.
        const drops = new T.InstancedMesh(spritz, magma, 90),
          matrix = new T.Matrix4(),
          e = edge(start + 14) + 7,
          dir = q === 1 ? 1 : -1;
        drops.frustumCulled = false;
        group.add(drops);
        moves.push((t) => {
          for (let j = 0; j < 90; j++) {
            const u = (t * 0.42 + (j / 90) * 0.62) % 1,
              r =
                (0.16 + 0.42 * Math.sin(j * 7.1) ** 2) * Math.sin(Math.PI * u);
            matrix
              .makeScale(r, r, r)
              .setPosition(
                road(start + 14) +
                  dir * (u * 2 - 1) * e +
                  0.7 * Math.sin(j * 3),
                grade(start + 14) -
                  5 +
                  Math.sin(Math.PI * u) * (17 + 1.6 * Math.sin(j * 5)),
                -14 + 0.9 * Math.cos(j * 4),
              );
            drops.setMatrixAt(j, matrix);
          }
          drops.instanceMatrix.needsUpdate = true;
        });
      }
    } else if (kind === 1 || kind === 2 || kind === 4) {
      for (let side of [-1, 1]) {
        if (kind === 1) {
          if (q !== 3 && q !== 6)
            put(
              prop("mesa"),
              side * (19 + open * 7 + rand() * 10),
              -4,
              7 + rand() * 8,
              rand() * 4,
              1.32 + rand() * 1.53,
            );
          if (q % 2 === 0)
            put(
              prop("mesa"),
              side * (34 + rand() * 12),
              -1,
              4,
              rand() * 4,
              2.7 + rand() * 2.6,
            );
          put(
            prop("cactus"),
            side * (11 + open * 7 + rand()),
            -0.38,
            18,
            rand(),
            0.77 + rand() * 0.46,
            close,
          );
        } else if (kind === 2) {
          if (q !== 2 && q !== 5)
            put(
              prop("spire"),
              side * (32 + rand() * 22),
              -3,
              13,
              rand() * 6,
              2.1 + rand() * 2.3,
            );
          if ((i + side) % 3 !== 0) {
            const d = side > 0 ? 9 : 21,
              x = side * (14 + open * 8 + rand() * 6);
            put(prop("island"), x, -0.65, d, rand() * 4, 2.4);
            put(prop("palm"), x, 1, d, 0.71 * side, 1.47);
            put(prop("palm"), x + side * 2.65, 0.94, d - 1, 2.8, 1);
          }
        } else {
          const d = side > 0 ? 6 : 17,
            x = side * (16 + open * 5 + rand() * 16);
          const shard = put(
            prop("shard"),
            x,
            rand() * 12 - 6,
            d,
            rand() * 5,
            1.65,
          );
          const c = put(prop("crystal"), x, 0, d, rand(), 2);
          staticKeep.add(shard);
          staticKeep.add(c);
          const base = grade(start + d) + rand() * 16 - 9;
          moves.push((t) => {
            shard.position.y = base + 1.7 * Math.sin(t * 0.54 + i);
            c.position.y = shard.position.y + 6.2;
          });
          const cloud = put(
            prop("cloud"),
            side * (11 + rand() * 19),
            0,
            11,
            rand(),
            3.15,
          );
          cloud.position.y = grade(start + 11) - 16;
        }
      }
      if (
        (kind === 1 || kind === 4) &&
        ((q === 1 && section !== 2) || (q === 6 && section !== 0))
      ) {
        const gate = put(
          prop(kind === 1 ? "gate" : "icegate"),
          0,
          0.64,
          4,
          yaw(start + 4),
          1.27 * Math.max(1, edge(start + 4) / 10.2),
        );
        staticKeep.add(gate);
        for (let j = 0; j < 8; j++) {
          const orb = new T.Sprite(flame[kind === 1 ? 0 : 1]);
          orb.position.set(
            10 * Math.sin(j * 0.7854),
            10 * Math.cos(j * 0.7854),
            0.8,
          );
          orb.scale.setScalar(6);
          gate.add(orb);
        }
        moves.push((t) => (gate.rotation.z = t * 0.094));
      }
      if (
        kind === 2 &&
        ((section === 0 && q === 1) || (section === 2 && q === 6))
      ) {
        const side = section === 2 ? -1 : 1;
        const whale = put(
          prop("whale"),
          0,
          0,
          16,
          0,
          section === 2 ? 1.52 : 1.23,
        );
        staticKeep.add(whale);
        const droplets = new T.InstancedMesh(spritz, spray, 182),
          matrix = new T.Matrix4();
        droplets.frustumCulled = false;
        group.add(droplets);
        moves.push((t, s) => {
          let a = T.MathUtils.clamp((s - start + 40) / 60, 0, 1);
          whale.position.x = road(start + 16) + side * (a - 0.5) * 48;
          whale.position.y = grade(start + 16) + Math.sin(a * Math.PI) * 16 - 3;
          whale.rotation.z = 1.18 * (0.5 - a) * 2;
          whale.rotation.y = (side < 0 ? Math.PI : 0) + 0.24 * Math.sin(t);
          whale.rotation.x = side * 0.24 * Math.sin(a * Math.PI * 2);
          droplets.visible = a > 0 && a < 1;
          if (droplets.visible) {
            for (let j = 0; j < 182; j++) {
              const angle = j * 2.39996,
                u = (j % 17) / 17;
              const f = T.MathUtils.clamp(
                (a - (a < 0.65 ? 0.02 : 0.76) - 0.15 * u) * 2.35,
                0,
                1,
              );
              const size = (0.07 + 0.16 * u) * Math.sin(Math.PI * f),
                radius = f * (3 + u * 6);
              matrix
                .makeScale(size, size * (1.3 + u), size)
                .setPosition(
                  road(start + 16) +
                    side * (a < 0.65 ? -17 : 17) +
                    radius * Math.cos(angle),
                  grade(start + 16) + Math.sin(f * Math.PI) * (2 + 7 * u),
                  -16 + radius * Math.sin(angle),
                );
              droplets.setMatrixAt(j, matrix);
            }
            droplets.instanceMatrix.needsUpdate = true;
          }
        });
      }
    } else
      for (let side of [-1, 1]) {
        const variant = i === 0 ? (side === 1 ? 2 : 0) : Math.floor(rand() * 4);
        if (kind === 3) {
          for (let k = 0; k < 2; k++)
            put(
              prop("block" + ((k + variant) % 4)),
              side * (11.4 + grow(5 + 13 * k) + rand() * 1.6),
              -4 + rand() * 6,
              5 + 13 * k,
              yaw(start + 5 + 13 * k),
              1.18,
            );
        } else {
          if (!nearBridge(side === 1 ? 17 : 12) && (i === 0 || (i % 2 === 0 && (side === 1 ? (i % 4 === 0) : (i % 4 !== 0))))) {
            const house = put(
              village.chalet(variant),
              side * ((i === 0 ? 15 : 13 + rand() * 6) + grow(14)),
              0.15,
              i === 0 ? (side === 1 ? 14 : 13) : side === 1 ? 17 : 12,
              -side * (0.43 + rand() * 0.6),
              1 + rand() * 0.23,
            );
            house.traverse((o) => {
              if (o.isMesh) o.castShadow = false;
            });
            house.updateMatrix();
            chimneys.push(
              new T.Vector3(...flues[variant]).applyMatrix4(house.matrix),
            );
          }
          for (let k = 0; k < 3; k++) {
            const d = k * 8.2 + rand() * 3;
            if ((i === 0 && k === 2) || nearBridge(d)) continue;
            const tree = put(
              village.fir((variant + k) % 4),
              side * (8.3 + grow(d) + rand() * 1.45),
              -0.25,
              d,
              rand() * 6,
              0.58 + rand() * 0.72,
            );
            tree.traverse((o) => {
              if (o.isMesh) o.castShadow = false;
            });
          }
          for (let k = 0; k < 2; k++)
            if (!nearBridge(k * 8.4))
              put(
                prop("pine"),
                side * (21 + grow(9) + rand() * 15),
                0.5,
                k * 8.4,
                rand() * 6,
                1.4 + rand() * 1.6,
              ).castShadow = false;
          if ((i + side) % 3 !== 0)
            for (let k = 0; k < 4; k++) {
              const d = 2 + k * 4.38;
              if (nearBridge(d)) continue;
              const f = put(
                prop("fence"),
                side * (6.43 + grow(d)),
                0.19,
                d,
                yaw(start + d) +
                  Math.PI / 2 -
                  side * Math.atan(edge(start + d + 1) - edge(start + d)),
                1,
                close,
              );
              f.rotation.z = slope(start + d);
              f.castShadow = false;
            }
        }
        if (!inside && i >= 0 && i % 2 === 0 && !nearBridge(8))
          put(
            prop("flag"),
            side * (5.65 + grow(8)),
            0,
            8,
            side > 0 ? Math.PI : 0,
            1,
            close,
          );
      }
    if (q === 7 && section === 2) {
      // A swinging curtain of mist between worlds.
      for (let j = 0; j < 8; j++) {
        const mist = new T.Sprite(haze);
        put(mist, (j - 3.5) * 4, 0.88 + rand() * 1.8, 21 + rand() * 4);
        mist.scale.set(16, 7, 1);
        const base = mist.position.x;
        moves.push(
          (t) => (mist.position.x = base + Math.sin(t * 0.75 + j * 0.68) * 2.5),
        );
      }
    }
    if (i % 5 === 1 && kind === 0) {
      const wire = new T.Mesh(plain, cable);
      const h = 13;
      put(wire, 0, h, 5);
      wire.scale.set(130, 0.058, 0.058);
      wire.rotation.z = 0.135;
      for (let j = 0; j < 2; j++) {
        const car = put(village.gondola(), 0, h - 4, 5, -0.27);
        staticKeep.add(car);
        moves.push((t) => {
          const x = ((t * 2.6 + j * 54 + 72) % 108) - 54;
          car.position.x = wire.position.x + x;
          car.position.y = wire.position.y + x * 0.136 - 4;
          car.rotation.z = 0.038 * Math.sin(t * 1.4 + j);
        });
      }
    }
    if (i % 5 === 2 && (kind === 0 || kind === 3)) {
      const b = put(balloon.clone(), i % 2 ? -20 : 28, 16, 8, 0, 1.85);
      staticKeep.add(b);
      moves.push(
        (t) => (b.position.y = grade(start + 8) + 16 + Math.sin(t * 0.62 + i)),
      );
    }
    function mark(type, x, d, h = 0) {
      const s = start + d,
        o = put(prop(type), x, h, d, yaw(s), 1, close);
      if (type !== "coin") o.rotation.x = slope(s);
      const e = { type, x, s, o, h };
      if (type === "ramp" || type === "bouncer") o.rotation.z = tilt(s, x);
      things.push(e);
      if (type === "coin") {
        // The mesh carries gameplay state and animation. Draw every visible coin together.
        close.remove(o);
        o.castShadow = false;
        moves.push((t) => {
          o.rotation.y = 0.78 * Math.sin(t * 3 + s * 0.25);
          o.position.y =
            grade(s) + bank(s, x) + h + 0.082 * Math.sin(4 * t + s);
        });
      } else if (type === "tractor") {
        moves.push((t) => {
          e.x = x + Math.sin(1.52 * t + i) * 1.48;
          o.position.x = road(s) + e.x;
        });
      }
    }
    if (inside) {
      for (let d of [1, 25]) {
        const o = put(pane.clone(), 0, 3.56, d);
        o.scale.set(12.64, 7.24, 0.08);
        things.push({ type: "glass", x: 0, s: start + d, o });
      }
    }
    // Distance from a spot to the nearest coin trail.
    function clearance(x, d) {
      let gap = 99;
      for (let u = -4; u <= 4; u++) {
        const s = start + d + u;
        gap = Math.min(gap, Math.abs(x - path(s)), Math.abs(x - path(s, 1)));
        if (wide(s) > 0.2) gap = Math.min(gap, Math.abs(x - alt(s)));
      }
      return gap;
    }
    if (i >= 0) {
      const split = splits(start),
        launch = kind === 6 ? "bouncer" : "ramp";
      const ramp = !inside && (q === 1 || q === 6 || (q === 3 && split));
      if (ramp) mark(launch, path(start + 15), 15);
      if (split && (q === 3 || q === 4)) {
        const d = q === 3 ? 18 : 6;
        mark({ 1: "mesa", 2: "island", 5: "boulder", 6: "stump" }[kind], 0, d);
        if (kind === 2)
          things.at(-1).palm = put(prop("palm"), 0, 1, d, 0.8, 1.15);
      } else if (open > 0.25) {
        // Scatter hazards over the bowl, clear of both coin trails.
        const kinds = {
          0: ["barrier", "chimney", "barrier"],
          1: ["cactus", "cactus", "mesa"],
          2: ["buoy"],
          3: ["chimney", "barrier"],
          4: ["crystal"],
          5: ["lavarock", "lavarock", "boulder"],
          6: ["puff", "puff", "stump"],
        }[kind];
        for (let n = 0; n < 5; n++) {
          const d = 2 + n * 4.6 + rand() * 3,
            s = start + d,
            type = kinds[Math.floor(rand() * kinds.length)],
            big = ["mesa", "boulder", "stump"].includes(type),
            x = (rand() * 2 - 1) * (edge(s) - (big ? 3 : 0.8));
          // Leave room to change trails where the bowl opens and closes.
          const settled = Math.min(wide(s - 11), wide(s + 11)) > 0.97;
          if (settled && clearance(x, d) > (big ? 4.3 : 2.75)) mark(type, x, d);
        }
        if (q === 4) mark(launch, alt(start + 13), 13);
      } else if (i > 1 && !inside && !nearBridge(14)) {
        const d = 9 + rand() * 11,
          guide = path(start + d),
          width = edge(start + d);
        const safeSide = guide >= 0 ? -1 : 1;
        const spot =
          safeSide *
          Math.min(
            width - 0.42,
            Math.max(1.42, 3.7 - Math.abs(guide)) + rand() * 0.94,
          );
        const hazard = [
          "barrier",
          "cactus",
          "buoy",
          "chimney",
          "crystal",
          "lavarock",
          "puff",
        ][kind];
        if (kind === 0 && q === 5 && clearance(safeSide * 3.67, d) > 3.55)
          mark("tractor", safeSide * 3.67, d);
        else {
          const x = [spot, -spot, safeSide * (width - 0.5), 0].find(
            (x) => clearance(x, d) > 2.6,
          );
          if (x !== undefined) mark(hazard, x, d);
        }
        if (
          !ramp &&
          width > 6.25 &&
          clearance(-safeSide * (width - 0.5), d + 3) > 2.6
        )
          mark(hazard, -safeSide * (width - 0.5), d + 3);
        if (
          !ramp &&
          kind === 3 &&
          Math.abs(guide) < 1.1 &&
          clearance(-safeSide * 3.85, d + 3) > 2.6
        )
          mark("barrier", -safeSide * 3.85, d + 3);
      }
      for (let j = 0; j < 5; j++) {
        const d = 3 + j * 4,
          s = start + d;
        mark(
          "coin",
          path(s),
          d,
          ramp && j >= 3 ? (j === 3 ? 1.53 : 3.52) : 0.87,
        );
        if (wide(s) > 0.8)
          mark(
            "coin",
            alt(s),
            d,
            q === 4 && j >= 3 ? (j === 3 ? 2.6 : 3.9) : 0.87,
          );
        if (fork(s) > 0.19) {
          mark("coin", path(s, 1), d, 0.87);
          if (fork(s) > 0.85) mark("coin", path(s + 2, 1), d + 2, 0.94);
        }
      }
    }
    const merged = [];
    // Merge static scenery meshes sharing material & shadow flags into single draw calls per tile
    function batchStatic(container, skipSet) {
      container.updateMatrixWorld(true);
      const inv = container.matrixWorld.clone().invert();
      const buckets = new Map();
      const candidates = [...container.children];
      for (const child of candidates) {
        if (skipSet.has(child) || child.isSprite || child.isInstancedMesh) continue;
        if (child.children.some((c) => c.isSprite)) continue;
        child.traverse((o) => {
          if (!o.isMesh || !o.geometry || o.isInstancedMesh || Array.isArray(o.material)) return;
          if (!o.geometry.attributes.color) return;
          const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
          let b = buckets.get(key);
          if (!b) {
            b = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, items: [] };
            buckets.set(key, b);
          }
          b.items.push(o);
        });
      }
      const touched = new Set();
      for (const b of buckets.values()) {
        if (b.items.length < 2) continue;
        const geos = [];
        for (const o of b.items) {
          const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
          if (g.attributes.uv) g.deleteAttribute("uv");
          const m = inv.clone().multiply(o.matrixWorld);
          g.applyMatrix4(m);
          if (!g.attributes.normal) g.computeVertexNormals();
          for (const attr of Object.keys(g.attributes)) {
            if (attr !== "position" && attr !== "normal" && attr !== "color") g.deleteAttribute(attr);
          }
          geos.push(g);
        }
        const mg = mergeGeometries(geos, false);
        for (const g of geos) g.dispose();
        if (!mg) continue;
        const mesh = new T.Mesh(mg, b.mat);
        mesh.castShadow = b.cast;
        mesh.receiveShadow = b.recv;
        container.add(mesh);
        merged.push(mg);
        for (const o of b.items) {
          if (o.parent) {
            if (o.parent !== container) touched.add(o.parent);
            o.parent.remove(o);
          }
        }
      }
      for (const grp of touched) {
        if (grp.children.length === 0 && grp.parent) grp.parent.remove(grp);
      }
    }
    const skipGroup = new Set([floor, close, ...staticKeep, ...things.map((e) => e.o)]);
    if (room) skipGroup.add(room);
    for (const e of things) if (e.palm) skipGroup.add(e.palm);
    batchStatic(group, skipGroup);
    const skipClose = new Set([...staticKeep, ...things.map((e) => e.o)]);
    batchStatic(close, skipClose);
    scene.add(group);
    return { group, close, things, moves, floor, start, room, firs, chimneys, merged };
  }
  function dispose(tile) {
    scene.remove(tile.group);
    // The per-tile splash and lava instances own GPU buffers. Their geometries are shared.
    for (const child of tile.group.children)
      if (child.isInstancedMesh) child.dispose();
    if (tile.merged) for (const g of tile.merged) g.dispose();
    tile.floor.geometry.dispose();
    tile.room?.geometry.dispose();
  }
  function reset(nextSeed) {
    for (const tile of tiles.values()) dispose(tile);
    tiles.clear();
    seed = nextSeed;
  }
  function update(s, t) {
    const n = Math.floor(s / size);
    for (const [i, tile] of tiles)
      if (i < n - 1 || i > n + ahead) {
        dispose(tile);
        tiles.delete(i);
      }
    sights.update(s, t);
    waterTime.value = t;
    coins.count = 0;
    let puff = 0;
    const rx = road(s),
      ry = grade(s);
    for (let i = n - 1; i <= n + ahead; i++) {
      if (!tiles.has(i)) tiles.set(i, build(i));
      const tile = tiles.get(i);
      tile.group.position.set(-rx, -ry, s - tile.start);
      for (const chimney of tile.chimneys) {
        for (let j = 0; j < 7; j++) {
          const f = (t * 0.31 + j / 7 + i * 0.12 + 2) % 1;
          plume.setXYZ(
            puff++,
            chimney.x -
              rx +
              f * (1.8 + f * 1.2) +
              0.14 * Math.sin(t * 1.8 + i + f * 7),
            chimney.y - ry + 4.8 * f,
            s -
              tile.start +
              chimney.z +
              0.52 * f * Math.sin(i + 3 * f + t * 0.8),
          );
        }
      }
      tile.close.visible = tile.start - s < detail;
      if (tile.start - s < detail + 40) for (let f of tile.moves) f(t, s);
      for (let [tree, proxy] of tile.firs) {
        tree.visible = tile.start - s - tree.position.z < 38;
        proxy.visible = !tree.visible;
      }
      if (i === 0)
        for (let e of tile.things) e.o.scale.setScalar(Math.min(1, s * 2));
      if (tile.close.visible)
        for (const { type, o, s: at } of tile.things) {
          if (type !== "coin" || !o.visible || at - s > 119 || at < s - 1.5)
            continue;
          o.updateMatrix();
          transform.copy(o.matrix);
          transform.elements[12] -= rx;
          transform.elements[13] -= ry;
          transform.elements[14] += s - tile.start;
          coins.setMatrixAt(coins.count++, transform);
        }
    }
    coins.instanceMatrix.needsUpdate = true;
    steam.setDrawRange(0, puff);
    plume.needsUpdate = true;
  }
  function nearby(s) {
    const n = Math.floor(s / size);
    return tiles
      .get(n)
      .things.concat(tiles.get(n + 1).things, tiles.get(n - 1).things);
  }
  // Build and upload every object once, so new worlds arrive without a stall.
  function warm(draw) {
    const types =
      "mesa spire cactus island palm buoy whale gate icegate crystal cloud shard pine peak basalt lavarock boulder cap0 cap1 cap2 stump bouncer puff arch5 arch6 ramp coin barrier tractor chimney fence flag kitchen block0 block1 block2 block3".split(
        " ",
      );
    const group = new T.Group();
    for (const type of types) group.add(prop(type));
    for (let k = 0; k < 4; k++) group.add(village.chalet(k), village.fir(k));
    for (const m of surfaces) group.add(new T.Mesh(plain, m));
    for (const m of flame) group.add(new T.Sprite(m));
    for (const m of [magma, spray]) {
      const o = new T.InstancedMesh(spritz, m, 1);
      o.setMatrixAt(0, new T.Matrix4());
      group.add(o);
    }
    group.add(pane.clone(), sights.show(true));
    group.traverse((o) => (o.frustumCulled = false));
    group.position.set(0, -40, -60);
    scene.add(group);
    draw();
    sights.show(false);
    scene.remove(group);
    group.traverse((o) => {
      o.frustumCulled = true;
      if (o.isInstancedMesh) o.dispose();
    });
  }
  return { update, reset, nearby, warm };
}
