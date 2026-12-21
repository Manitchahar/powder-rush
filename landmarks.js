import * as T from "three";
import { grade, road, span, zone, local } from "./terrain.js";
import { prop } from "./props.js";
const pi = Math.PI;
const stone = 0x5f7899,
  pale = 0xd5e4f4,
  snow = 0xf6fbff;
// One mountain-sized sight per world. Units are metres.
export function landmark(n, { add, box, cyl, gem, band, sides }) {
  const cone = (c, r, h, x, y, z, seg = 9) =>
    add(new T.ConeGeometry(r, h, seg), c, x, y, z);
  const ring = (c, r, w, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(new T.TorusGeometry(r, w, 8, 56), c, x, y, z, rx, ry, rz);
  if (n === 0) {
    // The Penguin King, carved from a summit.
    band(0x6f87ab, 22, 44, 34, 0, 3, 0, 11);
    band(snow, 20, 25, 5, 0, 20, 0, 11);
    gem(stone, 19, 29, 17, 0, 46, 0);
    gem(pale, 14.5, 23, 9, 0, 43, 10.5);
    gem(stone, 13, 13, 12.5, 0, 79, 0);
    for (let k of sides) {
      gem(pale, 5.6, 7, 4, 4.7 * k, 79.5, 9.4);
      gem(0x1c2c49, 1.7, 2.2, 1.5, 4.5 * k, 81, 13);
      gem(0x536b8c, 5, 20, 8, 19.5 * k, 47, 1, 0, 0.27 * k);
      gem(0xf4a321, 7.5, 3, 10, 8 * k, 20, 13);
      gem(snow, 7, 2, 6, 15 * k, 66, 0, 0, -0.5 * k);
    }
    add(new T.ConeGeometry(3.6, 9, 8), 0xf4a321, 0, 76, 16, pi / 2);
    ring(0xe5332a, 11.5, 3, 0, 67, 1, pi / 2);
    box(0xe5332a, 6, 17, 2.4, 8, 57, 15, 0, 0, 0.18);
    band(0xffc02b, 10.4, 9.2, 5, 0, 92, 0, 14);
    for (let j = 0; j < 7; j++) {
      const a = (j * pi * 2) / 7;
      cone(0xffc02b, 2.6, 9, 9.6 * Math.sin(a), 98, 9.6 * Math.cos(a), 5);
      gem(0x35d0ff, 1.3, 1.3, 1.3, 9.9 * Math.sin(a), 103, 9.9 * Math.cos(a));
    }
  } else if (n === 1) {
    // The Sun Temple.
    for (let j = 0; j < 8; j++) {
      const w = 92 - j * 11;
      box(j % 2 ? 0xc56a37 : 0xe08b4a, w, 8.4, w, 0, 2 + j * 8, 0);
      box(0xffc64a, w + 0.8, 0.9, w + 0.8, 0, 6 + j * 8, 0);
      box(0xf3b872, 13 - j * 0.7, 8.4, 6, 0, 1 + j * 8, w / 2 + 1);
    }
    ring(0xffb21c, 21, 2.3, 0, 90, 0);
    ring(0xffe07a, 15.5, 0.8, 0, 90, 0);
    for (let j = 0; j < 16; j++) {
      const a = (j * pi) / 8;
      add(
        new T.ConeGeometry(2, j % 2 ? 7 : 12, 4),
        0xffb21c,
        27 * Math.sin(a),
        90 + 27 * Math.cos(a),
        0,
        0,
        0,
        -a,
      );
    }
    for (let k of sides) {
      band(0xd9803f, 3, 5, 62, 60 * k, 28, 34, 4);
      cone(0xffd25a, 4.4, 9, 60 * k, 63, 34, 4);
    }
  } else if (n === 2) {
    // The lighthouse at the end of the sea.
    for (let j = 0; j < 9; j++) {
      const a = j * 2.4,
        r = 5 + 3.6 * j;
      gem(
        j % 2 ? 0x4b6d78 : 0x3b5866,
        15 - j * 0.6,
        17 - j,
        14,
        r * Math.sin(a),
        0,
        r * Math.cos(a),
      );
      gem(0x6fbb45, 11, 4, 10, r * Math.sin(a), 13 - j, r * Math.cos(a));
    }
    for (let j = 0; j < 8; j++)
      band(
        j % 2 ? 0xe8402f : 0xfbf7ee,
        9.4 - j * 0.62,
        10 - j * 0.62,
        9,
        0,
        19 + j * 9,
        0,
        20,
      );
    band(0x24465e, 8, 6, 2.4, 0, 88, 0, 20);
    band(0xffe27a, 4, 4, 8, 0, 93, 0, 14);
    cone(0xe8402f, 7.4, 8, 0, 101, 0, 16);
  } else if (n === 3) {
    // The great clock tower.
    box(0xa8573f, 25, 74, 25, 0, 28, 0);
    for (let k of sides)
      for (let q of sides) box(0xd99a6a, 4, 78, 4, 11.6 * k, 29, 11.6 * q);
    for (let y of [8, 26, 44]) {
      box(0xe9c79a, 27, 1.6, 27, 0, y + 11, 0);
      for (let x of [-6, 0, 6]) box(0xffc24d, 2.7, 8.5, 25.6, x, y, 0);
    }
    box(0xe9c79a, 31, 24, 31, 0, 74, 0);
    box(0x31456b, 34, 2.4, 34, 0, 87, 0);
    for (let q of [0, pi / 2]) {
      add(
        new T.CylinderGeometry(10, 10, 32.6, 34),
        0x24375c,
        0,
        74,
        0,
        pi / 2,
        q,
      );
      add(
        new T.CylinderGeometry(8.9, 8.9, 33.2, 34),
        0xffe9a6,
        0,
        74,
        0,
        pi / 2,
        q,
      );
    }
    for (let j = 0; j < 12; j++) {
      const a = (j * pi) / 6;
      box(
        0x24375c,
        0.8,
        2,
        0.5,
        7.4 * Math.sin(a),
        74 + 7.4 * Math.cos(a),
        16.8,
        0,
        0,
        -a,
      );
    }
    box(0x24375c, 0.9, 7, 0.6, 1.7, 77, 17, 0, 0, -0.52);
    box(0x24375c, 1.2, 5, 0.6, -2, 75, 17, 0, 0, 1.15);
    add(new T.ConeGeometry(23, 34, 4).rotateY(pi / 4), 0x2f8b83, 0, 105, 0);
    cyl(0xffc430, 0.7, 12, 0, 127, 0);
  } else if (n === 4) {
    // A crystal citadel, adrift.
    add(new T.ConeGeometry(38, 58, 9), 0x3a2f78, 0, 8, 0, pi);
    band(0x5b48a8, 40, 38, 6, 0, 39, 0, 9);
    band(0xdff4ff, 37, 40, 2.4, 0, 43, 0, 9);
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4,
        r = 7.2 * Math.sqrt(j),
        h = 62 - j * 3.6;
      band(
        [0x3fc3ff, 0x8a6bff, 0x4be8f2][j % 3],
        3.4,
        4.6,
        h,
        r * Math.sin(a),
        43 + h / 2,
        r * Math.cos(a),
        6,
      );
      cone(0xaef6ff, 3.4, 13, r * Math.sin(a), 49.5 + h, r * Math.cos(a), 6);
    }
    ring(0x41e0ff, 56, 1.2, 0, 58, 0, pi / 2 - 0.25, 0, 0.16);
    ring(0xa36bff, 63, 0.7, 0, 58, 0, pi / 2 - 0.2, 0, 0.2);
  } else if (n === 5) {
    // The volcano.
    const profile = [
      [74, -14],
      [57, 6],
      [42, 25],
      [30, 44],
      [21, 62],
      [16, 74],
      [12, 75],
      [9, 68],
      [0.01, 66],
    ];
    const g = new T.LatheGeometry(
        profile.map((p) => new T.Vector2(...p)),
        22,
      ).toNonIndexed(),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        a = Math.atan2(x, z),
        k = 1 + 0.09 * Math.sin(a * 5) + 0.05 * Math.sin(a * 11);
      p.setXYZ(i, x * k, p.getY(i) + 1.4 * Math.sin(a * 7), z * k);
    }
    g.computeVertexNormals();
    add(g, 0x43353f, 0, 0, 0);
    band(0xff7a1c, 12.5, 12.5, 1, 0, 71, 0, 18);
    for (let j = 0; j < 9; j++) {
      const a = j * 0.698 + 0.2 * Math.sin(j * 3);
      for (let i = 0; i < 5 - (j % 3); i++) {
        const [r, y] = profile[5 - i],
          [r2, y2] = profile[4 - i],
          b = a + 0.09 * Math.sin(i * 2 + j),
          len = Math.hypot(r2 - r, y2 - y) + 2.5;
        add(
          new T.BoxGeometry(3.7 - i * 0.35, len, 2.6).rotateX(
            -Math.atan2(r2 - r, y - y2),
          ),
          i % 2 ? 0xff4a0c : 0xff7d1a,
          ((Math.sin(b) * (r + r2)) / 2) * 1.06,
          (y + y2) / 2 + 0.6,
          ((Math.cos(b) * (r + r2)) / 2) * 1.06,
          0,
          b,
        );
      }
    }
  } else {
    // The Mother Mushroom.
    for (let j = 0; j < 12; j++)
      band(
        j % 2 ? 0xb7b0da : 0xa199cc,
        9 + 0.09 * (j - 7) ** 2,
        9.6 + 0.12 * (j - 6) ** 2,
        6.2,
        2.4 * Math.sin(j * 0.3),
        j * 6 - 4,
        0,
        18,
      );
    for (let [y, r, h, c] of [
      [36, 27, 9, 0x4a6bff],
      [66, 52, 27, 0xd93fc4],
    ]) {
      const dome = [];
      for (let j = 0; j <= 12; j++) {
        const a = (j / 24) * pi;
        dome.push(
          new T.Vector2(
            Math.max(0.01, r * Math.cos(a) ** 0.8),
            h * Math.sin(a),
          ),
        );
      }
      add(new T.LatheGeometry(dome, 40), c, 0, y, 0);
      add(
        new T.CylinderGeometry(r * 0.98, 9, 7, 40, 1, true).scale(-1, 1, 1),
        0x6dffe0,
        0,
        y - 3.5,
        0,
      );
      ring(0xffe58a, r * 0.98, 0.9, 0, y, 0, pi / 2);
      for (let j = 0; j < 22; j++) {
        const a = j * 2.4,
          b = 0.16 + 1.25 * Math.sqrt(j / 22),
          q = r * (0.055 + 0.02 * (j % 3)),
          w = r * Math.cos(b) ** 0.8;
        gem(
          0xd9fff0,
          q,
          q * 0.45,
          q,
          w * Math.sin(a),
          y + h * Math.sin(b),
          w * Math.cos(a),
        );
      }
    }
    for (let j = 0; j < 9; j++) {
      const a = j * 2.4,
        r = 22 + j * 3;
      band(0xa199cc, 1.5, 2.1, 14 + j, r * Math.sin(a), 6, r * Math.cos(a), 10);
      gem(
        j % 2 ? 0x18d8bd : 0xd93fc4,
        7,
        3,
        7,
        r * Math.sin(a),
        13 + j / 2,
        r * Math.cos(a),
      );
    }
  }
}
// Where each sight stands: distance along its world, sideways offset, scale.
const sites = [
  [560, -74, 1],
  [560, 104, 1],
  [556, -82, 1.05],
  [560, 66, 1],
  [556, -96, 1],
  [560, 128, 1.15],
  [560, -84, 1.35],
];
export function createLandmarks(scene, texture) {
  const group = new T.Group();
  scene.add(group);
  const meshes = sites.map((site, n) => {
    const m = prop("colossus" + n);
    m.scale.setScalar(site[2]);
    m.visible = false;
    group.add(m);
    return m;
  });
  const glow = (color, opacity = 0.9, blending = T.AdditiveBlending) =>
    new T.SpriteMaterial({
      map: texture,
      color,
      opacity,
      blending,
      depthWrite: false,
      fog: false,
    });
  const light = (n, color, x, y, z, size, opacity) => {
    const o = new T.Sprite(glow(color, opacity));
    o.position.set(x, y, z);
    o.scale.setScalar(size);
    meshes[n].add(o);
    return o;
  };
  const sun = light(1, 0xffb52e, 0, 90, 0, 74, 1);
  light(1, 0xfff3c0, 0, 90, 1, 28, 1);
  const lamp = light(2, 0xfff0a0, 0, 93, 5, 46, 1);
  light(3, 0xffd87a, 0, 74, 18, 52, 0.42);
  light(4, 0x54cfff, 0, 78, 0, 128, 0.42);
  const crater = light(5, 0xff5a14, 0, 80, 0, 96, 0.95);
  light(6, 0x4dffd8, 0, 58, 30, 130, 0.36);
  // The lighthouse sweeps two soft beams across the water.
  const beam = new T.Group();
  for (let k of [0, pi]) {
    const g = new T.CylinderGeometry(15, 1.4, 170, 18, 1, true)
        .rotateX(pi / 2)
        .translate(0, 0, 85),
      c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length / 3; i++)
      c.fill(
        Math.max(0, 1 - g.attributes.position.getZ(i) / 168) * 0.11,
        i * 3,
        i * 3 + 3,
      );
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    const m = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: 0xffeeb0,
        opacity: 0.17,
        vertexColors: true,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
        fog: false,
      }),
    );
    m.rotation.y = k;
    beam.add(m);
  }
  beam.position.y = 93;
  meshes[2].add(beam);
  // Smoke and lava bombs over the crater.
  const smoke = Array.from({ length: 16 }, () => {
    const o = new T.Sprite(glow(0x2a1a22, 0.6, T.NormalBlending));
    meshes[5].add(o);
    return o;
  });
  const bombs = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshBasicMaterial({ color: 0xff8a26, fog: false }),
    70,
  );
  bombs.frustumCulled = false;
  meshes[5].add(bombs);
  const matrix = new T.Matrix4();
  function update(s, t) {
    const past = local(s) > sites[zone(s)][0] + 34,
      start = Math.floor(Math.max(0, s) / span) * span + (past ? span : 0),
      n = zone(start + 1),
      [d, x] = sites[n],
      at = start + d,
      rel = at - s;
    // Pull far sights closer than they are, so they rise over the horizon.
    const near = rel < 300 ? rel : 300 + (rel - 300) * 0.42;
    const rise = 1 - T.MathUtils.smoothstep(rel, span - 70, span - 30);
    meshes.forEach((m, i) => (m.visible = i === n));
    const m = meshes[n];
    m.position.set(
      x + road(at) - road(s),
      grade(at) +
        0.14 * at -
        grade(s) -
        0.14 * s -
        0.14 * near -
        6 -
        95 * (1 - rise) +
        (n === 4 ? 18 + 3 * Math.sin(t * 0.4) : 0),
      -near,
    );
    m.rotation.y =
      -Math.sign(x) * (n === 3 ? 0.42 : 0.3) + (n === 4 ? t * 0.05 : 0);
    if (n === 1) sun.material.rotation = t * 0.1;
    if (n === 2) {
      beam.rotation.y = t * 0.55;
      lamp.scale.setScalar(46 + 14 * Math.max(0, Math.cos(t * 1.1)));
    }
    if (n === 5) {
      crater.scale.setScalar(96 + 12 * Math.sin(t * 5) + 7 * Math.sin(t * 13));
      smoke.forEach((o, i) => {
        const u = (t * 0.045 + i / smoke.length) % 1;
        o.position.set(
          6 * Math.sin(i * 2.4) + u * 62,
          78 + u * 95,
          6 * Math.cos(i * 2.4),
        );
        o.scale.setScalar(26 + u * 74);
        o.material.opacity = 0.62 * Math.sin(Math.PI * Math.sqrt(u));
      });
      for (let i = 0; i < 70; i++) {
        const u = (t * 0.34 + i * 0.618) % 1,
          a = i * 2.4,
          r = u * (12 + (i % 9) * 3.6);
        matrix
          .makeScale(1, 1, 1)
          .scale(new T.Vector3().setScalar((1 - u) * (0.8 + (i % 3) * 0.5)));
        matrix.setPosition(
          r * Math.sin(a),
          74 + (50 + (i % 7) * 7) * u - 92 * u * u,
          r * Math.cos(a),
        );
        bombs.setMatrixAt(i, matrix);
      }
      bombs.instanceMatrix.needsUpdate = true;
    }
  }
  return {
    update,
    show(all) {
      if (all) meshes.forEach((m) => (m.visible = true));
      else scene.add(group);
      return group;
    },
  };
}
