import * as T from "three";

// Permanent wardrobe rewards. Saved coins are never spent.
export const kits = [
  {
    name: "Classic",
    price: 0,
    tube: [0x0745c9, 0x0b66f0, 0x1fc4ff],
    yarn: [0xa5150a, 0xff3c1e],
  },
  {
    name: "Mango Ice",
    price: 35,
    tube: [0xb63209, 0xff7306, 0xffdd29],
    yarn: [0x035565, 0x14efe3],
  },
  {
    name: "Pearl Diver",
    price: 125,
    tube: [0x043651, 0x029385, 0x81ffbf],
    yarn: [0xba2b41, 0xff7395],
  },
  {
    name: "Comet Ears",
    price: 350,
    tube: [0x330d76, 0x8b2dfc, 0xed6aff],
    yarn: [0x4816bb, 0x98cbff],
  },
  {
    name: "Summit King",
    price: 1000,
    tube: [0x080d21, 0x252952, 0xffc122],
    yarn: [0x680521, 0xff1a60],
  },
];

export function millinery(id, part, merge) {
  const list = [];
  const ball = new T.SphereGeometry(1, 20, 14);
  const jewel = new T.OctahedronGeometry(1);
  const put = (g, c, x, y, z, l = 1, h = 1, w = 1, rz = 0, ry = 0, rx = 0) =>
    list.push(part(g, c, [x, y, z], [l, h, w], [rx, ry, rz]));
  const bead = (c, x, y, z, r) => put(ball, c, x, y, z, r, r, r);
  const hoop = (c, y, r, rim) =>
    put(
      new T.TorusGeometry(r, rim, 10, 48),
      c,
      0,
      y,
      0,
      1,
      0.942,
      1,
      0,
      0,
      Math.PI / 2,
    );
  const both = [-1, 1];
  const cream = 0xfff5d7,
    gold = 0xffb81a,
    purple = 0x772be5;
  if (id === 1) {
    // Cable-ribbed watch cap with a two-tone turn-up and a fleecy pom.
    put(ball, 0xff6813, 0, 0.248, 0, 0.367, 0.231, 0.353);
    for (let i = 0; i < 30; i++) {
      const a = (i * Math.PI) / 15;
      put(
        ball,
        0xff8813,
        0.253 * Math.cos(a),
        0.342,
        0.243 * Math.sin(a),
        0.086,
        0.14,
        0.066,
        0,
        -a,
      );
    }
    hoop(0xe84b09, 0.215, 0.341, 0.048);
    hoop(0xffb618, 0.257, 0.34, 0.061);
    hoop(cream, 0.268, 0.383, 0.021);
    hoop(0xffc018, 0.3, 0.349, 0.035);
    bead(cream, 0, 0.543, 0.038, 0.111);
    for (let i = 0; i < 19; i++) {
      const a = i * 2.4,
        y = (i - 9) / 10,
        d = 0.086 * Math.sqrt(1 - y * y);
      bead(
        i % 3 ? cream : 0xffd381,
        d * Math.sin(a),
        0.54 + y * 0.09,
        0.038 + d * Math.cos(a),
        0.041,
      );
    }
    for (const sign of both) {
      put(ball, 0x0f6269, 0, 0.265, sign * 0.374, 0.086, 0.077, 0.037);
      put(jewel, cream, 0, 0.265, sign * 0.41, 0.043, 0.051, 0.016);
    }
  } else if (id === 2) {
    // Brass and enamel diving goggles pushed up on the forehead.
    hoop(0x023453, 0.184, 0.354, 0.044);
    hoop(0x12cda3, 0.198, 0.367, 0.026);
    for (const side of both) {
      const x = side * 0.15;
      const ring = (r, t, c, z) =>
        put(
          new T.TorusGeometry(r, t, 10, 26),
          c,
          x,
          0.266,
          z,
          1,
          1,
          1,
          0,
          -side * 0.32,
          0.46,
        );
      ring(0.132, 0.038, 0x073650, -0.284);
      ring(0.124, 0.024, gold, -0.312);
      put(
        ball,
        0x008ca5,
        x,
        0.27,
        -0.311,
        0.124,
        0.12,
        0.064,
        0,
        -side * 0.32,
        0.46,
      );
      put(
        ball,
        0x7fffee,
        x + 0.012,
        0.302,
        -0.361,
        0.082,
        0.024,
        0.014,
        0.39,
        -side * 0.32,
        0.46,
      );
      bead(cream, x - 0.04, 0.33, -0.358, 0.021);
      put(ball, 0xf38c14, side * 0.392, 0.15, 0, 0.072, 0.116, 0.12);
      put(ball, cream, side * 0.429, 0.15, 0, 0.043, 0.08, 0.081);
      put(ball, 0x087582, side * 0.46, 0.15, 0, 0.024, 0.055, 0.054);
    }
    put(ball, 0x104567, 0.435, 0.317, 0.096, 0.031, 0.246, 0.035, -0.12);
    put(ball, 0xff5b27, 0.466, 0.54, 0.096, 0.049, 0.077, 0.049, -0.12);
    hoop(0xffce44, 0.175, 0.374, 0.009);
    put(new T.BoxGeometry(), gold, 0, 0.18, 0.332, 0.156, 0.086, 0.043);
  } else if (id === 3) {
    for (const side of both) {
      // Rounded ear muffs and crystalline ears.
      put(ball, 0x341889, side * 0.401, 0.018, 0.026, 0.091, 0.16, 0.171);
      put(ball, 0xf587ec, side * 0.443, 0.018, 0.026, 0.082, 0.133, 0.131);
      put(jewel, 0x87fffb, side * 0.524, 0.018, 0.026, 0.026, 0.092, 0.084);
      put(
        new T.ConeGeometry(0.174, 0.36, 5),
        purple,
        side * 0.257,
        0.383,
        0,
        1,
        1,
        0.69,
        -side * 0.35,
        Math.PI / 5,
      );
      for (const face of both)
        put(
          new T.ConeGeometry(0.113, 0.244, 4),
          face === 1 ? 0x6cddff : 0xff8edc,
          side * 0.266,
          0.39,
          0.06 * face,
          1,
          1,
          0.41,
          -side * 0.35,
        );
      bead(0xaaffff, side * 0.319, 0.551, 0, 0.026);
    }
    put(
      new T.TorusGeometry(0.412, 0.03, 8, 32, Math.PI),
      0x8981ff,
      0,
      0,
      0.004,
    );
    for (const face of both) {
      put(jewel, 0x58feff, 0, 0.312, 0.258 * face, 0.059, 0.101, 0.038);
      put(jewel, cream, 0, 0.317, 0.274 * face, 0.092, 0.036, 0.039);
    }
  } else {
    put(new T.CylinderGeometry(0.286, 0.25, 0.146, 36), gold, 0, 0.35, 0);
    hoop(0xee7400, 0.288, 0.27, 0.031);
    hoop(0xffdb59, 0.316, 0.277, 0.022);
    hoop(0xffe58b, 0.416, 0.274, 0.018);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        u = Math.sin(a),
        v = Math.cos(a),
        tall = !(i % 2);
      put(
        new T.ConeGeometry(0.123, tall ? 0.223 : 0.136, 4),
        tall ? 0xffd234 : 0xf99005,
        u * 0.267,
        tall ? 0.508 : 0.465,
        v * 0.267,
        1,
        1,
        0.45,
        0,
        a,
      );
      bead(0xffdf69, u * 0.267, tall ? 0.624 : 0.538, v * 0.267, 0.032);
      put(
        jewel,
        tall ? 0xe80850 : 0x23efff,
        u * 0.29,
        0.381,
        v * 0.29,
        0.051,
        0.062,
        0.034,
        0,
        a,
      );
      bead(cream, u * 0.303 + 0.012, 0.4, v * 0.302, 0.011);
    }
  }
  const hat = new T.Mesh(
    merge(list),
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: id === 1 ? 0.8 : 0.32,
      metalness: id === 4 ? 0.26 : 0.05,
    }),
  );
  hat.castShadow = true;
  return hat;
}
