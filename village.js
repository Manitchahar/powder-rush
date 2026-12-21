import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------------------------
// Deterministic PRNG & Color Helpers
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

const _tmpMat = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _coolTint = new THREE.Color("#b8cef2");
const _warmTint = new THREE.Color("#fff5e0");
const _snowCool = new THREE.Color("#b6cdf0");
const _snowWarm = new THREE.Color("#ffffff");

function makeMatrix(
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
) {
  _tmpEuler.set(rx, ry, rz, "XYZ");
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpPos.set(x, y, z);
  _tmpScale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_tmpPos, _tmpQuat, _tmpScale);
}

function varyHex(hex, amount, rng) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const jitter = (rng() - 0.5) * 2 * amount;
  hsl.l = clamp(hsl.l + jitter, 0.03, 0.98);
  hsl.s = clamp(hsl.s + (rng() - 0.5) * amount * 0.6, 0, 1);
  c.setHSL(hsl.h, hsl.s, hsl.l);
  return c;
}

// ---------------------------------------------------------------------------
// Part Collector (Normalizes geometry attributes + bakes vertex colors)
// ---------------------------------------------------------------------------

function createPartBucket() {
  return [];
}

/**
 * Adds a geometry into a bucket normalized for mergeGeometries:
 * non-indexed, only attributes [position, normal, color].
 */
function pushPart(bucket, srcGeom, colorInput, matrix = null, opts = {}) {
  const {
    smooth = false,
    aoStrength = 0.08,
    dirShade = 0.08,
    snowMode = false,
    bottomColor = null,
    topColor = null,
    colorFn = null,
    disposeSrc = true,
  } = opts;

  let g = srcGeom;
  if (smooth) {
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    if (g.index) {
      const ni = g.toNonIndexed();
      if (disposeSrc) g.dispose();
      g = ni;
    } else if (!disposeSrc) {
      g = g.clone();
    }
  } else {
    if (g.index) {
      const ni = g.toNonIndexed();
      if (disposeSrc) g.dispose();
      g = ni;
    } else if (!disposeSrc) {
      g = g.clone();
    }
    if (matrix) g.applyMatrix4(matrix);
    g.computeVertexNormals();
  }

  // Strip extra attributes so mergeGeometries always succeeds
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal") {
      g.deleteAttribute(name);
    }
  }
  g.morphAttributes = {};

  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const py = pos.getY(i);
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const spanY = Math.max(0.0001, maxY - minY);

  const base =
    colorInput instanceof THREE.Color
      ? colorInput
      : new THREE.Color(colorInput);
  const bot = bottomColor ? new THREE.Color(bottomColor) : null;
  const top = topColor ? new THREE.Color(topColor) : null;

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const ty = clamp((y - minY) / spanY, 0, 1);

    if (colorFn) {
      colorFn(_tmpColor, x, y, z, nx, ny, nz, ty);
    } else if (bot && top) {
      _tmpColor.copy(bot).lerp(top, ty);
    } else {
      _tmpColor.copy(base);
    }

    if (snowMode) {
      // Crisp sunlit white tops, soft alpine periwinkle undersides
      const upMix = clamp(ny * 0.55 + 0.45, 0, 1);
      _tmpColor.copy(_snowCool).lerp(_snowWarm, Math.pow(upMix, 0.72));
    } else if (dirShade > 0) {
      const upFactor = clamp(ny, -1, 1);
      if (upFactor < 0) {
        _tmpColor.lerp(_coolTint, -upFactor * dirShade * 0.7);
        _tmpColor.multiplyScalar(1 + upFactor * dirShade * 0.8);
      } else {
        _tmpColor.lerp(_warmTint, upFactor * dirShade * 0.35);
        _tmpColor.multiplyScalar(1 + upFactor * dirShade * 0.35);
      }
      // Subtle front/back separation
      if (nz < -0.25) {
        _tmpColor.lerp(_coolTint, (-nz - 0.25) * dirShade * 0.32);
      }
    }

    if (aoStrength > 0) {
      const ao = 1 - aoStrength * (1 - ty);
      _tmpColor.multiplyScalar(ao);
    }

    colors[i * 3] = clamp(_tmpColor.r, 0, 1);
    colors[i * 3 + 1] = clamp(_tmpColor.g, 0, 1);
    colors[i * 3 + 2] = clamp(_tmpColor.b, 0, 1);
  }

  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  bucket.push(g);
}

function finalizeBucket(bucket) {
  if (!bucket || bucket.length === 0) return null;
  const merged = mergeGeometries(bucket, false);
  for (const g of bucket) g.dispose();
  bucket.length = 0;
  if (!merged) {
    throw new Error(
      "village.js: mergeGeometries failed due to mismatched geometry attributes.",
    );
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function groundAndBuild(layers, fitOpts = null) {
  const built = [];
  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  let minZ = Infinity,
    maxZ = -Infinity;

  for (const layer of layers) {
    const geom = finalizeBucket(layer.bucket);
    if (!geom) continue;
    const bb = geom.boundingBox;
    if (bb) {
      if (bb.min.x < minX) minX = bb.min.x;
      if (bb.max.x > maxX) maxX = bb.max.x;
      if (bb.min.y < minY) minY = bb.min.y;
      if (bb.max.y > maxY) maxY = bb.max.y;
      if (bb.min.z < minZ) minZ = bb.min.z;
      if (bb.max.z > maxZ) maxZ = bb.max.z;
    }
    built.push({ ...layer, geom });
  }

  if (!Number.isFinite(minY)) {
    minX = maxX = minY = maxY = minZ = maxZ = 0;
  }

  const curW = Math.max(0.001, maxX - minX);
  const curH = Math.max(0.001, maxY - minY);
  const curD = Math.max(0.001, maxZ - minZ);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  let sx = 1,
    sy = 1,
    sz = 1;
  let centerXZ = false;
  if (fitOpts) {
    centerXZ = !!fitOpts.centerXZ;
    if (fitOpts.maxW) {
      const s = fitOpts.maxW / curW;
      sx = s;
    }
    if (fitOpts.maxD) {
      sz = fitOpts.maxD / curD;
    }
    if (fitOpts.maxXZ) {
      const s = fitOpts.maxXZ / Math.max(curW, curD);
      sx = s;
      sz = s;
    }
    if (fitOpts.targetH) {
      sy = fitOpts.targetH / curH;
    }
    if (fitOpts.uniformH) {
      const s = fitOpts.uniformH / curH;
      sx = sy = sz = s;
    }
  }

  const tx = centerXZ ? -cx : 0;
  const ty = -minY;
  const tz = centerXZ ? -cz : 0;
  const needsNormalRenorm =
    Math.abs(sx - sy) > 1e-4 || Math.abs(sy - sz) > 1e-4;

  const group = new THREE.Group();
  for (const item of built) {
    if (Math.abs(tx) > 1e-5 || Math.abs(ty) > 1e-5 || Math.abs(tz) > 1e-5) {
      item.geom.translate(tx, ty, tz);
    }
    if (
      Math.abs(sx - 1) > 1e-4 ||
      Math.abs(sy - 1) > 1e-4 ||
      Math.abs(sz - 1) > 1e-4
    ) {
      item.geom.scale(sx, sy, sz);
      if (needsNormalRenorm && item.geom.attributes.normal) {
        const n = item.geom.attributes.normal;
        for (let i = 0; i < n.count; i++) {
          const nx = n.getX(i) / sx;
          const ny = n.getY(i) / sy;
          const nz = n.getZ(i) / sz;
          const len = Math.hypot(nx, ny, nz);
          if (len > 1e-6) {
            n.setXYZ(i, nx / len, ny / len, nz / len);
          } else {
            n.setXYZ(i, 0, 1, 0);
          }
        }
        n.needsUpdate = true;
      }
    }
    item.geom.computeBoundingBox();
    item.geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(item.geom, item.material);
    mesh.castShadow = item.castShadow !== false;
    mesh.receiveShadow = item.receiveShadow !== false;
    mesh.name = item.name;
    group.add(mesh);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Stylized Geometry Builders
// ---------------------------------------------------------------------------

/** Tapered rectangular frustum centered horizontally, base at y=0, top at y=h. */
function makeTaperedBox(wBot, dBot, wTop, dTop, h) {
  const bx = wBot * 0.5;
  const bz = dBot * 0.5;
  const tx = wTop * 0.5;
  const tz = dTop * 0.5;

  const verts = [
    // bottom (-y)
    -bx,
    0,
    -bz,
    bx,
    0,
    -bz,
    bx,
    0,
    bz,
    -bx,
    0,
    -bz,
    bx,
    0,
    bz,
    -bx,
    0,
    bz,
    // top (+y)
    -tx,
    h,
    tz,
    tx,
    h,
    tz,
    tx,
    h,
    -tz,
    -tx,
    h,
    tz,
    tx,
    h,
    -tz,
    -tx,
    h,
    -tz,
    // front (+z)
    -bx,
    0,
    bz,
    bx,
    0,
    bz,
    tx,
    h,
    tz,
    -bx,
    0,
    bz,
    tx,
    h,
    tz,
    -tx,
    h,
    tz,
    // back (-z)
    bx,
    0,
    -bz,
    -bx,
    0,
    -bz,
    -tx,
    h,
    -tz,
    bx,
    0,
    -bz,
    -tx,
    h,
    -tz,
    tx,
    h,
    -tz,
    // right (+x)
    bx,
    0,
    bz,
    bx,
    0,
    -bz,
    tx,
    h,
    -tz,
    bx,
    0,
    bz,
    tx,
    h,
    -tz,
    tx,
    h,
    tz,
    // left (-x)
    -bx,
    0,
    -bz,
    -bx,
    0,
    bz,
    -tx,
    h,
    tz,
    -bx,
    0,
    -bz,
    -tx,
    h,
    tz,
    -tx,
    h,
    -tz,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

/** Triangular prism gable wall oriented with ridge along Z (faces +Z/-Z). */
function makeGablePrism(width, height, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(width * 0.5, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
  });
  g.translate(0, 0, -depth * 0.5);
  return g;
}

/** Rounded rectangle extrusion centered on X, Y, Z. */
function makeRoundedExtrude(
  width,
  height,
  depth,
  radius,
  bevelSize = 0.04,
  bevelThickness = 0.04,
  curveSegments = 8,
) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.9, hh * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelSize,
    bevelThickness,
    bevelSegments: bevelSize > 0 ? 2 : 0,
    curveSegments,
  });
  g.translate(0, 0, -depth * 0.5);
  return g;
}

/** Pillowed curved snow slab sitting on a roof slope, base near y=0, puffing up. */
function makeSnowBlanket(w, thickness, d, seed = 1, lipCurl = 0.14) {
  const rng = mulberry32(seed);
  const segX = 10;
  const segZ = 8;
  const g = new THREE.BoxGeometry(w, thickness, d, segX, 2, segZ);
  const pos = g.attributes.position;
  const hw = w * 0.5;
  const hd = d * 0.5;

  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / hw; // -1..1
    const nz = z / hd; // -1..1
    const ny = (y / (thickness * 0.5)) * 0.5 + 0.5; // 0..1

    const edgeX = clamp(1 - Math.pow(Math.abs(nx), 3.4), 0, 1);
    const edgeZ = clamp(1 - Math.pow(Math.abs(nz), 3.2), 0, 1);
    const dome = Math.pow(edgeX * edgeZ, 0.52);

    const wave =
      Math.sin(nx * 4.2 + p1) * Math.cos(nz * 3.1 + p2) * 0.08 +
      Math.sin(nz * 6.0 - nx * 2.2 + p1) * 0.035;

    // Gentle rounding & plump pillows
    if (ny > 0.4) {
      y =
        thickness * (0.28 + dome * 0.88) +
        wave * thickness * (0.5 + 0.5 * dome);
    } else if (ny > 0.1) {
      y = thickness * (0.04 + dome * 0.32);
    } else {
      y = -lipCurl * (1 - edgeX * 0.85) * 0.65;
    }

    // Scalloped eaves curl outward slightly
    const driftBulge =
      1 + (0.045 + Math.sin(nz * 5.2 + p1) * 0.025) * (1 - ny * 0.4);
    if (Math.abs(nx) > 0.72) x *= driftBulge;
    if (Math.abs(nz) > 0.78) z *= 1 + Math.sin(nx * 5.0 + p2) * 0.028;

    // Softly drop outer X lips like heavy alpine snow overhanging the roof edge
    if (Math.abs(nx) > 0.78) {
      y -= (Math.abs(nx) - 0.78) * lipCurl * 2.1;
    }

    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Add a sloped gabled roof with exposed rafter tails, fascia, deep snow blanket, and icicles. */
function addAlpineRoof(buckets, cfg) {
  const {
    cx = 0,
    cz = 0,
    eaveY,
    ridgeY,
    spanX, // total roof footprint width X (overhanging walls)
    depthZ, // total roof footprint depth Z (overhanging walls)
    snowDepth = 0.42,
    roofColor = "#4d3a2f",
    trimColor = "#3a271c",
    rafterCount = 6,
    addIcicles = true,
    icicleDensity = 1.0,
    seed = 101,
    hasCrossGable = false,
  } = cfg;

  const rng = mulberry32(seed);
  const halfX = spanX * 0.5;
  const rise = ridgeY - eaveY;
  const slopeAngle = Math.atan2(rise, halfX);
  const slopeLen = Math.hypot(halfX, rise) + 0.14;
  const deckThick = 0.22;

  // Under-deck roof boards on left and right slopes
  for (const side of [-1, 1]) {
    const midX = cx + side * (halfX * 0.5 + 0.02);
    const midY = (eaveY + ridgeY) * 0.5 - 0.04;
    const mat = makeMatrix(midX, midY, cz, 0, 0, -side * slopeAngle);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(slopeLen, deckThick, depthZ),
      roofColor,
      mat,
      { aoStrength: 0.1 },
    );

    // Thick pillowed snow slab sitting seamlessly over roof slope
    const snowGeo = makeSnowBlanket(
      slopeLen + 0.24,
      snowDepth,
      depthZ + 0.28,
      seed + (side < 0 ? 17 : 31),
      0.16,
    );
    const snowMat = makeMatrix(
      cx + side * (halfX * 0.5 + 0.06),
      (eaveY + ridgeY) * 0.5 + deckThick * 0.42,
      cz,
      0,
      0,
      -side * slopeAngle,
    );
    pushPart(buckets.matte, snowGeo, "#ffffff", snowMat, {
      smooth: true,
      snowMode: true,
      aoStrength: 0.02,
    });

    // Exposed dark timber rafter tails along eaves
    const rLen = 0.52;
    for (let i = 0; i < rafterCount; i++) {
      const tz = cz - depthZ * 0.44 + (i / (rafterCount - 1)) * (depthZ * 0.88);
      const rMat = makeMatrix(
        cx + side * (halfX - 0.18),
        eaveY - 0.02,
        tz,
        0,
        0,
        -side * slopeAngle * 0.72,
      );
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(rLen, 0.14, 0.13),
        trimColor,
        rMat,
        { aoStrength: 0.12 },
      );
    }

    // Eave fascia trim strip
    const fMat = makeMatrix(
      cx + side * (halfX - 0.02),
      eaveY - 0.06,
      cz,
      0,
      0,
      -side * slopeAngle,
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.11, 0.24, depthZ + 0.04),
      trimColor,
      fMat,
      { aoStrength: 0.12 },
    );

    // Hanging translucent icicles along both eaves
    if (addIcicles) {
      const count = Math.round(depthZ * 2.1 * icicleDensity);
      for (let i = 0; i < count; i++) {
        if (rng() < 0.22) continue;
        const tz =
          cz -
          depthZ * 0.47 +
          (i / Math.max(1, count - 1)) * (depthZ * 0.94) +
          (rng() - 0.5) * 0.18;
        const ilen = 0.24 + rng() * 0.56;
        const irad = 0.032 + rng() * 0.036;
        const ix = cx + side * (halfX + 0.08 + (rng() - 0.5) * 0.04);
        const iy = eaveY - 0.12 - ilen * 0.46;
        const iMat = makeMatrix(
          ix,
          iy,
          tz,
          Math.PI,
          rng() * Math.PI,
          (rng() - 0.5) * 0.08,
        );
        pushPart(
          buckets.ice,
          new THREE.ConeGeometry(irad, ilen, 5),
          varyHex("#d6f1ff", 0.06, rng),
          iMat,
          {
            aoStrength: 0.04,
            dirShade: 0.06,
          },
        );
      }
    }
  }

  // Plump rounded snow ridge crest fusing both roof blankets
  const ridgeGeo = new THREE.CylinderGeometry(
    snowDepth * 0.48,
    snowDepth * 0.48,
    depthZ + 0.34,
    8,
    6,
  );
  ridgeGeo.rotateX(Math.PI * 0.5);
  const rpos = ridgeGeo.attributes.position;
  for (let i = 0; i < rpos.count; i++) {
    const z = rpos.getZ(i);
    const y = rpos.getY(i);
    const lump = Math.sin(z * 2.4 + seed) * 0.055;
    rpos.setY(i, y * 0.85 + lump);
  }
  ridgeGeo.computeVertexNormals();
  pushPart(
    buckets.matte,
    ridgeGeo,
    "#ffffff",
    makeMatrix(cx, ridgeY + deckThick * 0.5 + snowDepth * 0.22, cz),
    {
      smooth: true,
      snowMode: true,
      aoStrength: 0.0,
    },
  );

  // Heavy decorative gable bargeboards on front (+Z) & back (-Z)
  for (const end of [-1, 1]) {
    const ez = cz + end * (depthZ * 0.5 + 0.03);
    for (const side of [-1, 1]) {
      const bMat = makeMatrix(
        cx + side * (halfX * 0.5),
        (eaveY + ridgeY) * 0.5 - 0.08,
        ez,
        0,
        0,
        -side * slopeAngle,
      );
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(slopeLen + 0.14, 0.26, 0.14),
        trimColor,
        bMat,
        { aoStrength: 0.1 },
      );
    }
    // Carved ridge beam protruding slightly
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.24, 0.26, 0.42),
      trimColor,
      makeMatrix(cx, ridgeY - 0.18, cz + end * (depthZ * 0.5 + 0.14)),
      { aoStrength: 0.1 },
    );
    // Decorative apex finial spire
    if (end === 1 || hasCrossGable) {
      pushPart(
        buckets.matte,
        new THREE.ConeGeometry(0.11, 0.52, 6),
        trimColor,
        makeMatrix(cx, ridgeY + 0.34, ez),
        { aoStrength: 0.06 },
      );
      pushPart(
        buckets.matte,
        new THREE.SphereGeometry(0.1, 7, 6),
        "#d9a441",
        makeMatrix(cx, ridgeY + 0.62, ez),
        { smooth: true, aoStrength: 0.02 },
      );
    }
  }
}

/** Add a charming recessed warm glowing window with crossed mullions, shutters, sill, and optional planter box. */
function addChaletWindow(buckets, cfg) {
  const {
    x,
    y,
    z,
    rotY = 0,
    w = 0.96,
    h = 1.12,
    frameColor = "#3f281a",
    shutterColor = "#b3302c",
    hasShutters = true,
    hasPlanter = false,
    hasSnowSill = true,
    lit = true,
    seed = 1,
    isCircle = false,
  } = cfg;

  const rng = mulberry32(seed);
  const root = makeMatrix(x, y, z, 0, rotY, 0);
  const place = (lx, ly, lz, rx = 0, ry = 0, rz = 0) =>
    root.clone().multiply(makeMatrix(lx, ly, lz, rx, ry, rz));

  if (isCircle) {
    // Cozy rose/attic round gable window
    const rad = w * 0.48;
    const outer = new THREE.CylinderGeometry(rad + 0.1, rad + 0.1, 0.14, 14);
    outer.rotateX(Math.PI * 0.5);
    pushPart(buckets.matte, outer, frameColor, place(0, 0, 0.05), {
      aoStrength: 0.1,
    });

    const glass = new THREE.CylinderGeometry(rad - 0.02, rad - 0.02, 0.08, 14);
    glass.rotateX(Math.PI * 0.5);
    pushPart(buckets.glow, glass, "#ffd27a", place(0, 0, 0.08), {
      bottomColor: "#ffae42",
      topColor: "#ffe9a8",
      aoStrength: 0.0,
      dirShade: 0.0,
    });

    // Cross muntins
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(rad * 1.9, 0.06, 0.08),
      frameColor,
      place(0, 0, 0.12),
      { aoStrength: 0.05 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.06, rad * 1.9, 0.08),
      frameColor,
      place(0, 0, 0.12),
      { aoStrength: 0.05 },
    );
    return;
  }

  // Outer timber frame
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.14),
    frameColor,
    place(0, 0, 0.04),
    { aoStrength: 0.1 },
  );

  // Warm glowing glass pane (or subtle dark glass if unlit)
  if (lit) {
    pushPart(
      buckets.glow,
      new THREE.BoxGeometry(w - 0.04, h - 0.04, 0.07),
      "#ffce6e",
      place(0, 0, 0.08),
      {
        bottomColor: "#ffa83d",
        topColor: "#fff0bd",
        aoStrength: 0.0,
        dirShade: 0.0,
      },
    );
  } else {
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(w - 0.04, h - 0.04, 0.07),
      "#2a4158",
      place(0, 0, 0.08),
      { aoStrength: 0.08 },
    );
  }

  // Mullion crossbars
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w, 0.065, 0.08),
    frameColor,
    place(0, 0, 0.115),
    { aoStrength: 0.04 },
  );
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.065, h, 0.08),
    frameColor,
    place(0, 0, 0.115),
    { aoStrength: 0.04 },
  );

  // Projecting sill
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w + 0.32, 0.1, 0.22),
    frameColor,
    place(0, -h * 0.5 - 0.1, 0.1),
    { aoStrength: 0.08 },
  );

  // Small snow tuft on window header/lintel
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w + 0.28, 0.11, 0.2),
    frameColor,
    place(0, h * 0.5 + 0.11, 0.09),
    { aoStrength: 0.08 },
  );
  if (hasSnowSill) {
    const cap = new THREE.SphereGeometry(1, 7, 5);
    pushPart(
      buckets.matte,
      cap,
      "#ffffff",
      place(0, h * 0.5 + 0.2, 0.12).multiply(
        makeMatrix(0, 0, 0, 0, 0, 0, w * 0.58, 0.095, 0.13),
      ),
      { smooth: true, snowMode: true, aoStrength: 0.0 },
    );
  }

  // Painted alpine shutters
  if (hasShutters) {
    const sw = w * 0.42;
    for (const side of [-1, 1]) {
      const sAngle = side * (0.1 + (rng() - 0.5) * 0.06);
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(sw, h + 0.06, 0.07),
        varyHex(shutterColor, 0.03, rng),
        place(side * (w * 0.5 + 0.11 + sw * 0.47), 0, 0.08, 0, sAngle, 0),
        { aoStrength: 0.1 },
      );
      // Little painted cream accent diamond on shutter
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(0.11, 0.11, 0.025),
        "#f7ead3",
        place(
          side * (w * 0.5 + 0.11 + sw * 0.47),
          h * 0.22,
          0.12,
          0,
          sAngle,
          Math.PI * 0.25,
        ),
        { aoStrength: 0.04 },
      );
    }
  }

  // Winter planter box with snow & evergreen sprigs + red berries
  if (hasPlanter) {
    const py = -h * 0.5 - 0.2;
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(w + 0.16, 0.22, 0.26),
      "#5a3b25",
      place(0, py, 0.18),
      { aoStrength: 0.12 },
    );
    const sprigs = 5;
    for (let i = 0; i < sprigs; i++) {
      const sx = -w * 0.42 + (i / (sprigs - 1)) * w * 0.84;
      pushPart(
        buckets.matte,
        new THREE.SphereGeometry(0.13 + rng() * 0.04, 6, 5),
        varyHex("#2c5c3e", 0.06, rng),
        place(sx, py + 0.15, 0.2 + (rng() - 0.5) * 0.04),
        { smooth: true, aoStrength: 0.1 },
      );
      if (i % 2 === 1) {
        pushPart(
          buckets.matte,
          new THREE.SphereGeometry(0.04, 5, 4),
          "#d8322c",
          place(sx + 0.03, py + 0.2, 0.3),
          { smooth: true, aoStrength: 0.04 },
        );
      }
    }
    // Snow tuft resting on planter edge
    pushPart(
      buckets.matte,
      new THREE.SphereGeometry(1, 6, 4),
      "#ffffff",
      place(0, py + 0.21, 0.22).multiply(
        makeMatrix(0, 0, 0, 0, 0, 0, w * 0.48, 0.07, 0.12),
      ),
      { smooth: true, snowMode: true, aoStrength: 0.0 },
    );
  }
}

/** Add a cozy alpine stone/brick chimney crowned with cap and thick snow pillow. */
function addChimney(
  buckets,
  x,
  baseY,
  z,
  topY,
  w = 0.88,
  d = 0.88,
  color = "#7b787a",
  seed = 9,
) {
  const rng = mulberry32(seed);
  const h = topY - baseY;
  // Slightly tapered stone shaft
  pushPart(
    buckets.matte,
    makeTaperedBox(w * 1.08, d * 1.08, w * 0.94, d * 0.94, h),
    color,
    makeMatrix(x, baseY, z),
    {
      aoStrength: 0.14,
    },
  );

  // Scattered protruding cobble stones for handcrafted charm
  for (let i = 0; i < 10; i++) {
    const side = i % 4;
    const sy = baseY + 0.35 + rng() * (h - 0.7);
    const offset = (rng() - 0.5) * w * 0.65;
    let sx = x;
    let sz = z;
    let bw = 0.26 + rng() * 0.14;
    let bd = 0.12;
    if (side === 0) ((sz += d * 0.49), (sx += offset));
    if (side === 1) ((sz -= d * 0.49), (sx += offset));
    if (side === 2) ((sx += w * 0.49), (sz += offset), ([bw, bd] = [bd, bw]));
    if (side === 3) ((sx -= w * 0.49), (sz += offset), ([bw, bd] = [bd, bw]));
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(bw, 0.18 + rng() * 0.08, bd),
      varyHex(color, 0.09, rng),
      makeMatrix(sx, sy, sz),
      { aoStrength: 0.08 },
    );
  }

  // Corbel collar cap
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w * 1.18, 0.16, d * 1.18),
    "#5d5a5f",
    makeMatrix(x, topY + 0.06, z),
    {
      aoStrength: 0.1,
    },
  );
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(w * 1.06, 0.1, d * 1.06),
    "#6b686e",
    makeMatrix(x, topY + 0.18, z),
    {
      aoStrength: 0.06,
    },
  );

  // Terracotta flue pipe peeking out
  pushPart(
    buckets.matte,
    new THREE.CylinderGeometry(0.18, 0.22, 0.34, 8),
    "#9b4a33",
    makeMatrix(x, topY + 0.32, z),
    {
      aoStrength: 0.08,
    },
  );
  // Dark flue interior
  pushPart(
    buckets.matte,
    new THREE.CylinderGeometry(0.13, 0.13, 0.04, 8),
    "#262022",
    makeMatrix(x, topY + 0.49, z),
    {
      aoStrength: 0.0,
      dirShade: 0.0,
    },
  );

  // Thick cozy snow pillow settled on chimney ledge
  const snowRing = new THREE.TorusGeometry(w * 0.42, 0.16, 6, 12);
  snowRing.rotateX(Math.PI * 0.5);
  pushPart(
    buckets.matte,
    snowRing,
    "#ffffff",
    makeMatrix(x, topY + 0.22, z, 0, 0, 0, 1.05, 0.72, 1.05),
    {
      smooth: true,
      snowMode: true,
      aoStrength: 0.0,
    },
  );
}

/** Add a stone plinth base with scattered protruding corner quoins & snow skirts. */
function addStonePlinth(buckets, w, h, d, stoneColor, seed = 42) {
  const rng = mulberry32(seed);
  pushPart(
    buckets.matte,
    makeTaperedBox(w + 0.26, d + 0.26, w + 0.04, d + 0.04, h),
    stoneColor,
    makeMatrix(0, 0, 0),
    {
      aoStrength: 0.16,
    },
  );

  // Chunky alternating corner quoins
  const rows = Math.max(2, Math.round(h / 0.38));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        const y = 0.18 + r * (h / rows);
        const wide = r % 2 === 0;
        const qw = wide ? 0.58 : 0.38;
        const qd = wide ? 0.38 : 0.58;
        pushPart(
          buckets.matte,
          new THREE.BoxGeometry(qw, (h / rows) * 0.78, qd),
          varyHex(stoneColor, 0.1, rng),
          makeMatrix(sx * (w * 0.5 + 0.04), y, sz * (d * 0.5 + 0.04)),
          { aoStrength: 0.1 },
        );
      }
    }
  }

  // Snow drifts tucked against plinth sides
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -d * 0.36 + rng() * d * 0.72;
    const rx = 0.42 + rng() * 0.34;
    const ry = 0.18 + rng() * 0.14;
    const rz = 0.55 + rng() * 0.4;
    pushPart(
      buckets.matte,
      new THREE.SphereGeometry(1, 7, 5),
      "#ffffff",
      makeMatrix(
        side * (w * 0.5 + 0.26),
        ry * 0.35,
        z,
        0,
        rng() * 0.4,
        0,
        rx,
        ry,
        rz,
      ),
      { smooth: true, snowMode: true, aoStrength: 0.0 },
    );
  }
}

/** Add a charming wooden balcony with balusters, thick snow handrail, and diagonal brackets. */
function addBalcony(buckets, x, y, z, width, depth, woodColor, seed = 55) {
  const rng = mulberry32(seed);
  // Deck floor
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(width, 0.14, depth),
    woodColor,
    makeMatrix(x, y, z),
    { aoStrength: 0.12 },
  );

  // Supporting angled knee brackets underneath
  const bCount = Math.max(2, Math.round(width / 1.45));
  for (let i = 0; i < bCount; i++) {
    const bx = x - width * 0.4 + (i / (bCount - 1)) * width * 0.8;
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.14, 0.78, 0.14),
      woodColor,
      makeMatrix(bx, y - 0.32, z - depth * 0.1, 0.68, 0, 0),
      { aoStrength: 0.14 },
    );
  }

  // Railing posts & top rail
  const railH = 0.72;
  const zFront = z + depth * 0.44;
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(width + 0.06, 0.11, 0.14),
    woodColor,
    makeMatrix(x, y + railH, zFront),
    {
      aoStrength: 0.08,
    },
  );
  // Side rails
  for (const sx of [-1, 1]) {
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.12, 0.11, depth),
      woodColor,
      makeMatrix(x + sx * (width * 0.5 - 0.03), y + railH, z),
      { aoStrength: 0.08 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.15, railH + 0.12, 0.15),
      woodColor,
      makeMatrix(x + sx * (width * 0.5 - 0.03), y + railH * 0.5, zFront),
      { aoStrength: 0.1 },
    );
  }
  // Balusters
  const balCount = Math.max(4, Math.round(width * 2.2));
  for (let i = 0; i < balCount; i++) {
    const bx = x - width * 0.45 + (i / (balCount - 1)) * width * 0.9;
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.085, railH - 0.06, 0.07),
      varyHex(woodColor, 0.04, rng),
      makeMatrix(bx, y + railH * 0.5, zFront),
      {
        aoStrength: 0.08,
      },
    );
  }

  // Plump snow cap on top of front balcony rail
  const snowRail = new THREE.SphereGeometry(1, 8, 5);
  pushPart(
    buckets.matte,
    snowRail,
    "#ffffff",
    makeMatrix(x, y + railH + 0.09, zFront, 0, 0, 0, width * 0.51, 0.11, 0.12),
    { smooth: true, snowMode: true, aoStrength: 0.0 },
  );
  // Subtle snow mound sitting on balcony deck
  pushPart(
    buckets.matte,
    new THREE.SphereGeometry(1, 8, 5),
    "#ffffff",
    makeMatrix(
      x - width * 0.25,
      y + 0.08,
      z + depth * 0.15,
      0,
      0,
      0,
      width * 0.22,
      0.09,
      depth * 0.28,
    ),
    { smooth: true, snowMode: true, aoStrength: 0.0 },
  );
}

/** Add a cute glowing lantern hanging on a bracket. */
function addPorchLantern(buckets, x, y, z, rotY = 0) {
  const root = makeMatrix(x, y, z, 0, rotY, 0);
  const place = (lx, ly, lz) => root.clone().multiply(makeMatrix(lx, ly, lz));
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.06, 0.06, 0.34),
    "#2c2627",
    place(0, 0.22, 0.14),
    { aoStrength: 0.06 },
  );
  pushPart(
    buckets.matte,
    new THREE.ConeGeometry(0.16, 0.12, 4),
    "#2c2627",
    place(0, 0.15, 0.27),
    { aoStrength: 0.06 },
  );
  pushPart(
    buckets.glow,
    new THREE.BoxGeometry(0.16, 0.22, 0.16),
    "#ffe08a",
    place(0, 0, 0.27),
    {
      bottomColor: "#ffb347",
      topColor: "#fff5c0",
      aoStrength: 0.0,
      dirShade: 0.0,
    },
  );
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.19, 0.04, 0.19),
    "#2c2627",
    place(0, -0.12, 0.27),
    { aoStrength: 0.06 },
  );
}

/** Add a catenary string of cozy glowing fairy bulbs across a chalet front. */
function addFairyLights(
  buckets,
  x1,
  y1,
  z1,
  x2,
  y2,
  z2,
  sag = 0.24,
  count = 9,
) {
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = THREE.MathUtils.lerp(x1, x2, t);
    const y = THREE.MathUtils.lerp(y1, y2, t) - Math.sin(t * Math.PI) * sag;
    const z = THREE.MathUtils.lerp(z1, z2, t);
    pushPart(
      buckets.glow,
      new THREE.OctahedronGeometry(0.065, 0),
      i % 2 === 0 ? "#ffe7a0" : "#ffcf70",
      makeMatrix(x, y, z),
      { aoStrength: 0.0, dirShade: 0.0 },
    );
  }
}

/** Add stacked firewood logs under a tiny lean-to rack. */
function addFirewoodStack(buckets, x, y, z, side = -1, seed = 77) {
  const rng = mulberry32(seed);
  // Little side posts & slanted snow-covered lean-to roof
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.1, 1.02, 0.1),
    "#452e1e",
    makeMatrix(x + side * 0.34, y + 0.51, z - 0.52),
    { aoStrength: 0.12 },
  );
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.1, 1.02, 0.1),
    "#452e1e",
    makeMatrix(x + side * 0.34, y + 0.51, z + 0.52),
    { aoStrength: 0.12 },
  );

  const leanMat = makeMatrix(x + side * 0.18, y + 1.12, z, 0, 0, -side * 0.32);
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(0.95, 0.09, 1.32),
    "#3e291b",
    leanMat,
    { aoStrength: 0.1 },
  );
  pushPart(
    buckets.matte,
    makeSnowBlanket(1.02, 0.18, 1.38, seed + 5, 0.05),
    "#ffffff",
    makeMatrix(x + side * 0.18, y + 1.18, z, 0, 0, -side * 0.32),
    { smooth: true, snowMode: true, aoStrength: 0.0 },
  );

  // Stacked log cylinders
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const cols = 4 - (r % 2);
    for (let c = 0; c < cols; c++) {
      const lz = z - 0.38 + (c + (r % 2) * 0.5) * 0.25;
      const ly = y + 0.13 + r * 0.2;
      const rad = 0.095 + rng() * 0.02;
      const logMat = makeMatrix(
        x + side * 0.12,
        ly,
        lz,
        0,
        (rng() - 0.5) * 0.08,
        Math.PI * 0.5,
      );
      pushPart(
        buckets.matte,
        new THREE.CylinderGeometry(rad, rad, 0.72, 7),
        varyHex("#6f492e", 0.08, rng),
        logMat,
        {
          aoStrength: 0.12,
        },
      );
      // Pale cut end cap peeking out front
      pushPart(
        buckets.matte,
        new THREE.CylinderGeometry(rad * 0.78, rad * 0.78, 0.04, 7),
        varyHex("#d8b182", 0.06, rng),
        makeMatrix(x + side * 0.48, ly, lz, 0, 0, Math.PI * 0.5),
        { aoStrength: 0.04 },
      );
    }
  }
}

/** Add a pair of colorful leaning alpine skis + poles against the chalet front. */
function addLeaningSkis(
  buckets,
  x,
  y,
  z,
  colorA = "#d9362b",
  colorB = "#f2b705",
) {
  for (let i = 0; i < 2; i++) {
    const sx = x + i * 0.22;
    const tiltZ = i === 0 ? 0.09 : -0.05;
    const mat = makeMatrix(sx, y + 0.85, z, -0.22, 0.08, tiltZ);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.11, 1.72, 0.04),
      i === 0 ? colorA : colorB,
      mat,
      { aoStrength: 0.06 },
    );
    // Curved tip accent
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.11, 0.24, 0.04),
      "#f7f3eb",
      mat.clone().multiply(makeMatrix(0, 0.86, 0.05, 0.45, 0, 0)),
      { aoStrength: 0.04 },
    );
    // Binding block
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.09, 0.18, 0.07),
      "#282c33",
      mat.clone().multiply(makeMatrix(0, -0.08, 0.04)),
      { aoStrength: 0.04 },
    );
  }
}

/** Add a front timber chalet door with stone step and awning hood. */
function addFrontDoor(
  buckets,
  x,
  y,
  z,
  doorColor,
  trimColor,
  hasAwning = true,
  doubleWide = false,
) {
  const dw = doubleWide ? 1.56 : 1.04;
  const dh = doubleWide ? 1.78 : 1.68;

  // Stone step(s)
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(dw + 0.66, 0.22, 0.72),
    "#8b8a90",
    makeMatrix(x, 0.11, z + 0.34),
    {
      aoStrength: 0.12,
    },
  );
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(dw + 0.4, 0.18, 0.46),
    "#9a9aa0",
    makeMatrix(x, 0.29, z + 0.2),
    {
      aoStrength: 0.1,
    },
  );

  // Heavy outer door surround
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(dw + 0.28, dh + 0.22, 0.18),
    trimColor,
    makeMatrix(x, y + dh * 0.5, z + 0.03),
    {
      aoStrength: 0.12,
    },
  );

  // Recessed painted door leaf
  pushPart(
    buckets.matte,
    new THREE.BoxGeometry(dw, dh, 0.12),
    doorColor,
    makeMatrix(x, y + dh * 0.5, z + 0.06),
    {
      aoStrength: 0.1,
    },
  );

  // Raised cross-bracing or panel trim
  if (doubleWide) {
    // Center seam + barn X braces
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.07, dh, 0.05),
      trimColor,
      makeMatrix(x, y + dh * 0.5, z + 0.13),
      { aoStrength: 0.06 },
    );
    for (const sx of [-1, 1]) {
      const px = x + sx * dw * 0.25;
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(0.08, dh * 0.78, 0.05),
        trimColor,
        makeMatrix(px, y + dh * 0.5, z + 0.13, 0, 0, 0.42),
        { aoStrength: 0.06 },
      );
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(0.08, dh * 0.78, 0.05),
        trimColor,
        makeMatrix(px, y + dh * 0.5, z + 0.13, 0, 0, -0.42),
        { aoStrength: 0.06 },
      );
    }
  } else {
    // Small glowing door window near top + warm brass knob
    pushPart(
      buckets.glow,
      new THREE.BoxGeometry(0.36, 0.36, 0.04),
      "#ffd478",
      makeMatrix(x, y + dh * 0.7, z + 0.125),
      {
        bottomColor: "#ffaa44",
        topColor: "#fff3bf",
        aoStrength: 0.0,
        dirShade: 0.0,
      },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.06, 0.38, 0.05),
      trimColor,
      makeMatrix(x, y + dh * 0.7, z + 0.14),
      { aoStrength: 0.05 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.38, 0.06, 0.05),
      trimColor,
      makeMatrix(x, y + dh * 0.7, z + 0.14),
      { aoStrength: 0.05 },
    );
    pushPart(
      buckets.matte,
      new THREE.SphereGeometry(0.055, 6, 5),
      "#e4b343",
      makeMatrix(x + dw * 0.32, y + dh * 0.44, z + 0.15),
      {
        smooth: true,
        aoStrength: 0.04,
      },
    );
  }

  // Cute snow-capped mini timber awning
  if (hasAwning) {
    const awMat = makeMatrix(x, y + dh + 0.24, z + 0.36, 0.38, 0, 0);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(dw + 0.68, 0.1, 0.72),
      trimColor,
      awMat,
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeSnowBlanket(dw + 0.76, 0.18, 0.78, 913, 0.06),
      "#ffffff",
      makeMatrix(x, y + dh + 0.3, z + 0.36, 0.38, 0, 0),
      { smooth: true, snowMode: true, aoStrength: 0.0 },
    );
  }
}

/** Add corner timber posts and belt beams on a rectangular chalet story. */
function addTimberFraming(
  buckets,
  w,
  d,
  yBot,
  yTop,
  timberColor,
  crossBraces = false,
) {
  const h = yTop - yBot;
  const cy = (yBot + yTop) * 0.5;
  const postS = 0.22;

  // 4 corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(postS, h + 0.06, postS),
        timberColor,
        makeMatrix(sx * (w * 0.5 + 0.02), cy, sz * (d * 0.5 + 0.02)),
        { aoStrength: 0.1 },
      );
    }
  }

  // Horizontal belt beams top and bottom
  for (const by of [yBot + 0.06, yTop - 0.06]) {
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(w + 0.26, 0.18, 0.18),
      timberColor,
      makeMatrix(0, by, d * 0.5 + 0.04),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(w + 0.26, 0.18, 0.18),
      timberColor,
      makeMatrix(0, by, -d * 0.5 - 0.04),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.18, 0.18, d + 0.26),
      timberColor,
      makeMatrix(w * 0.5 + 0.04, by, 0),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.18, 0.18, d + 0.26),
      timberColor,
      makeMatrix(-w * 0.5 - 0.04, by, 0),
      { aoStrength: 0.1 },
    );
  }

  if (crossBraces) {
    // Stylized Swiss corner diagonal braces on front & back
    const braceLen = 0.92;
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        pushPart(
          buckets.matte,
          new THREE.BoxGeometry(0.12, braceLen, 0.12),
          timberColor,
          makeMatrix(
            sx * (w * 0.5 - 0.34),
            yTop - 0.42,
            sz * (d * 0.5 + 0.06),
            0,
            0,
            sx * 0.72,
          ),
          { aoStrength: 0.08 },
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Chalet Builders (4 distinct alpine variants, footprint ~7x6, height 6-9)
// ---------------------------------------------------------------------------

function buildChaletVariant(variantIdx, materials) {
  const buckets = {
    matte: createPartBucket(),
    glow: createPartBucket(),
    ice: createPartBucket(),
  };

  if (variantIdx === 0) {
    // Variant 0: Classic Bernese Cream & Crimson (footprint ~7.0 x 6.0, height ~7.5)
    const wallW = 5.2;
    const wallD = 4.4;
    const plinthH = 1.05;
    const story1H = 2.0;
    const story2H = 1.75;
    const eaveY = plinthH + story1H + story2H - 0.1;
    const ridgeY = 7.05;
    const timber = "#4d2e1e";
    const plaster = "#f3e7d2";
    const shutter = "#b6312d";
    const stone = "#817e84";

    addStonePlinth(buckets, wallW, plinthH, wallD, stone, 101);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW, story1H, wallD),
      "#ebe0cd",
      makeMatrix(0, plinthH + story1H * 0.5, 0),
      { aoStrength: 0.12 },
    );
    // Slight Swiss chalet jetty overhang on upper story
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW + 0.24, story2H, wallD + 0.2),
      plaster,
      makeMatrix(0, plinthH + story1H + story2H * 0.5, 0),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeGablePrism(wallW + 0.24, ridgeY - eaveY, wallD + 0.2),
      plaster,
      makeMatrix(0, eaveY - 0.02, 0),
      { aoStrength: 0.08 },
    );

    addTimberFraming(
      buckets,
      wallW,
      wallD,
      plinthH,
      plinthH + story1H,
      timber,
      false,
    );
    addTimberFraming(
      buckets,
      wallW + 0.24,
      wallD + 0.2,
      plinthH + story1H,
      eaveY,
      timber,
      true,
    );

    addAlpineRoof(buckets, {
      eaveY,
      ridgeY,
      spanX: 6.95,
      depthZ: 5.95,
      snowDepth: 0.44,
      roofColor: "#4c3224",
      trimColor: timber,
      seed: 201,
    });

    addChimney(
      buckets,
      1.55,
      eaveY + 0.4,
      -0.85,
      ridgeY + 0.72,
      0.84,
      0.84,
      "#7f7b80",
      301,
    );

    // Front (+Z) door, windows, full balcony, fairy lights & skis
    addFrontDoor(
      buckets,
      -0.85,
      plinthH - 0.15,
      wallD * 0.5,
      "#8c2824",
      timber,
      false,
      false,
    );
    addPorchLantern(buckets, -0.05, plinthH + 1.5, wallD * 0.5 + 0.06, 0);
    addChaletWindow(
      buckets,
      1.25,
      plinthH + 1.05,
      wallD * 0.5,
      0,
      0.96,
      1.02,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      11,
    );
    addBalcony(
      buckets,
      0,
      plinthH + story1H + 0.02,
      wallD * 0.5 + 0.52,
      wallW + 0.18,
      0.96,
      "#5b3622",
      41,
    );
    addChaletWindow(
      buckets,
      -1.25,
      plinthH + story1H + 0.96,
      wallD * 0.5 + 0.1,
      0,
      0.88,
      0.96,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      12,
    );
    addChaletWindow(
      buckets,
      1.25,
      plinthH + story1H + 0.96,
      wallD * 0.5 + 0.1,
      0,
      0.88,
      0.96,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      13,
    );
    addChaletWindow(
      buckets,
      0,
      eaveY + 0.98,
      wallD * 0.5 + 0.1,
      0,
      0.95,
      0.95,
      timber,
      shutter,
      false,
      false,
      false,
      true,
      14,
      true,
    );

    addFairyLights(
      buckets,
      -2.55,
      plinthH + story1H - 0.06,
      wallD * 0.5 + 0.94,
      2.55,
      plinthH + story1H - 0.06,
      wallD * 0.5 + 0.94,
      0.22,
      9,
    );
    addLeaningSkis(buckets, 2.15, 0, wallD * 0.5 + 0.34, "#d9362b", "#f2b705");
    addFirewoodStack(buckets, -wallW * 0.5 - 0.16, 0, -0.35, -1, 701);

    // Side & back windows
    addChaletWindow(
      buckets,
      wallW * 0.5 + 0.12,
      plinthH + story1H + 0.9,
      0.6,
      Math.PI * 0.5,
      0.86,
      0.92,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      15,
    );
    addChaletWindow(
      buckets,
      -wallW * 0.5 - 0.12,
      plinthH + story1H + 0.9,
      0.6,
      -Math.PI * 0.5,
      0.86,
      0.92,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      16,
    );
    addChaletWindow(
      buckets,
      0,
      plinthH + story1H + 0.95,
      -wallD * 0.5 - 0.1,
      Math.PI,
      1.0,
      1.0,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      17,
    );
    addChaletWindow(
      buckets,
      0,
      eaveY + 0.95,
      -wallD * 0.5 - 0.1,
      Math.PI,
      0.85,
      0.85,
      timber,
      shutter,
      false,
      false,
      false,
      true,
      18,
      true,
    );
  } else if (variantIdx === 1) {
    // Variant 1: Tall Storybook Ochre & Pine (footprint ~6.9 x 6.0, height ~8.5)
    const wallW = 4.9;
    const wallD = 4.5;
    const plinthH = 1.2;
    const story1H = 2.15;
    const story2H = 1.85;
    const eaveY = plinthH + story1H + story2H - 0.05;
    const ridgeY = 7.75;
    const timber = "#3f291c";
    const plaster = "#e9c88a";
    const lowerWall = "#efe4cf";
    const shutter = "#2e6347";
    const stone = "#6d7786";

    addStonePlinth(buckets, wallW, plinthH, wallD, stone, 102);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW, story1H, wallD),
      lowerWall,
      makeMatrix(0, plinthH + story1H * 0.5, 0),
      { aoStrength: 0.12 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW + 0.26, story2H, wallD + 0.24),
      plaster,
      makeMatrix(0, plinthH + story1H + story2H * 0.5, 0),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeGablePrism(wallW + 0.26, ridgeY - eaveY, wallD + 0.24),
      plaster,
      makeMatrix(0, eaveY - 0.02, 0),
      { aoStrength: 0.08 },
    );

    addTimberFraming(
      buckets,
      wallW,
      wallD,
      plinthH,
      plinthH + story1H,
      timber,
      false,
    );
    addTimberFraming(
      buckets,
      wallW + 0.26,
      wallD + 0.24,
      plinthH + story1H,
      eaveY,
      timber,
      true,
    );

    addAlpineRoof(buckets, {
      eaveY,
      ridgeY,
      spanX: 6.85,
      depthZ: 6.0,
      snowDepth: 0.46,
      roofColor: "#3a3335",
      trimColor: timber,
      seed: 202,
    });

    // Side dormer window poking through the left snow slope (ridge along X)
    const dcx = -1.45;
    const dcz = 0.45;
    const dBaseY = eaveY + 0.35;
    const dRoofY = dBaseY + 1.18;
    const dRise = 0.72;
    const dSlope = Math.atan2(dRise, 0.78);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(1.5, 1.18, 1.44),
      plaster,
      makeMatrix(dcx, dBaseY + 0.59, dcz),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeGablePrism(1.44, dRise, 1.5),
      plaster,
      makeMatrix(dcx, dRoofY - 0.01, dcz, 0, Math.PI * 0.5, 0),
      { aoStrength: 0.08 },
    );
    // Dormer roof decks + properly pitched snow blankets facing -Z and +Z
    for (const sz of [-1, 1]) {
      const m = makeMatrix(
        dcx - 0.08,
        dRoofY + dRise * 0.48,
        dcz + sz * 0.4,
        sz * dSlope,
        0,
        0,
      );
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(1.74, 0.11, 1.16),
        timber,
        m,
        { aoStrength: 0.1 },
      );
      const sm = makeMatrix(
        dcx - 0.08,
        dRoofY + dRise * 0.48 + 0.14,
        dcz + sz * 0.42,
        sz * dSlope,
        0,
        0,
      );
      pushPart(
        buckets.matte,
        makeSnowBlanket(1.82, 0.24, 1.24, 412 + (sz > 0 ? 1 : 0), 0.07),
        "#ffffff",
        sm,
        {
          smooth: true,
          snowMode: true,
          aoStrength: 0.0,
        },
      );
    }
    addChaletWindow(
      buckets,
      dcx - 0.75,
      dBaseY + 0.62,
      dcz,
      -Math.PI * 0.5,
      0.76,
      0.84,
      timber,
      shutter,
      false,
      false,
      true,
      true,
      25,
    );

    // Tall stone chimney
    addChimney(
      buckets,
      1.4,
      eaveY + 0.35,
      -0.9,
      ridgeY + 0.58,
      0.86,
      0.86,
      "#717884",
      302,
    );

    // Front (+Z) cozy details
    addFrontDoor(
      buckets,
      0,
      plinthH - 0.1,
      wallD * 0.5,
      "#2b5d42",
      timber,
      true,
      false,
    );
    addPorchLantern(buckets, 0.95, plinthH + 1.55, wallD * 0.5 + 0.06, 0);
    addChaletWindow(
      buckets,
      -1.5,
      plinthH + 1.1,
      wallD * 0.5,
      0,
      0.82,
      0.96,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      21,
    );
    addChaletWindow(
      buckets,
      1.5,
      plinthH + 1.1,
      wallD * 0.5,
      0,
      0.82,
      0.96,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      22,
    );
    // Upper Juliet balcony + tall windows
    addBalcony(
      buckets,
      0,
      plinthH + story1H + 0.05,
      wallD * 0.5 + 0.5,
      2.7,
      0.86,
      "#4c3221",
      42,
    );
    addChaletWindow(
      buckets,
      -0.58,
      plinthH + story1H + 1.08,
      wallD * 0.5 + 0.12,
      0,
      0.74,
      1.06,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      23,
    );
    addChaletWindow(
      buckets,
      0.58,
      plinthH + story1H + 1.08,
      wallD * 0.5 + 0.12,
      0,
      0.74,
      1.06,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      24,
    );
    addChaletWindow(
      buckets,
      0,
      eaveY + 1.12,
      wallD * 0.5 + 0.12,
      0,
      0.86,
      1.02,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      26,
    );

    addLeaningSkis(buckets, -1.9, 0, wallD * 0.5 + 0.36, "#1f78b4", "#ff7f00");
    addFirewoodStack(buckets, wallW * 0.5 + 0.16, 0, -0.3, 1, 702);
    addFairyLights(
      buckets,
      -1.3,
      plinthH + story1H - 0.02,
      wallD * 0.5 + 0.88,
      1.3,
      plinthH + story1H - 0.02,
      wallD * 0.5 + 0.88,
      0.16,
      7,
    );

    // Side & back windows
    addChaletWindow(
      buckets,
      wallW * 0.5 + 0.13,
      plinthH + story1H + 1.05,
      0.5,
      Math.PI * 0.5,
      0.88,
      0.98,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      27,
    );
    addChaletWindow(
      buckets,
      0,
      plinthH + story1H + 1.05,
      -wallD * 0.5 - 0.12,
      Math.PI,
      0.95,
      1.0,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      28,
    );
  } else if (variantIdx === 2) {
    // Variant 2: Cozy Wide Alpine Barn-Chalet (footprint ~7.2 x 6.2, height ~6.7)
    const wallW = 5.5;
    const wallD = 4.6;
    const plinthH = 0.88;
    const story1H = 2.05;
    const story2H = 1.25;
    const eaveY = plinthH + story1H + story2H - 0.05;
    const ridgeY = 6.32;
    const timber = "#402619";
    const barnRed = "#a33329";
    const warmWood = "#7c4c2f";
    const stone = "#7d7a74";

    addStonePlinth(buckets, wallW, plinthH, wallD, stone, 103);
    // Lower weathered timber base story
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW, story1H, wallD),
      warmWood,
      makeMatrix(0, plinthH + story1H * 0.5, 0),
      { aoStrength: 0.13 },
    );
    // Upper iconic barn-red vertical plank story
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW + 0.18, story2H, wallD + 0.16),
      barnRed,
      makeMatrix(0, plinthH + story1H + story2H * 0.5, 0),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeGablePrism(wallW + 0.18, ridgeY - eaveY, wallD + 0.16),
      barnRed,
      makeMatrix(0, eaveY - 0.02, 0),
      { aoStrength: 0.08 },
    );

    // Subtle vertical batten strips on upper red barn front for rich texture
    for (let i = -3; i <= 3; i++) {
      const bx = i * 0.72;
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(0.08, story2H + 0.04, 0.05),
        "#7a221b",
        makeMatrix(bx, plinthH + story1H + story2H * 0.5, wallD * 0.5 + 0.095),
        { aoStrength: 0.06 },
      );
      pushPart(
        buckets.matte,
        new THREE.BoxGeometry(0.08, story2H + 0.04, 0.05),
        "#7a221b",
        makeMatrix(bx, plinthH + story1H + story2H * 0.5, -wallD * 0.5 - 0.095),
        { aoStrength: 0.06 },
      );
    }

    addTimberFraming(
      buckets,
      wallW,
      wallD,
      plinthH,
      plinthH + story1H,
      timber,
      false,
    );
    addTimberFraming(
      buckets,
      wallW + 0.18,
      wallD + 0.16,
      plinthH + story1H,
      eaveY,
      timber,
      true,
    );

    // Extra deep, cozy low-slung snow blanket roof!
    addAlpineRoof(buckets, {
      eaveY,
      ridgeY,
      spanX: 7.2,
      depthZ: 6.15,
      snowDepth: 0.58,
      roofColor: "#432d21",
      trimColor: timber,
      seed: 203,
      icicleDensity: 1.2,
    });

    addChimney(
      buckets,
      -1.55,
      eaveY + 0.3,
      -0.95,
      ridgeY + 0.58,
      0.88,
      0.88,
      "#85786e",
      303,
    );

    // Wide X-braced double barn doors on front (+Z)
    addFrontDoor(
      buckets,
      0,
      plinthH - 0.08,
      wallD * 0.5,
      "#683921",
      timber,
      true,
      true,
    );
    addPorchLantern(buckets, -1.25, plinthH + 1.56, wallD * 0.5 + 0.06, 0);
    addPorchLantern(buckets, 1.25, plinthH + 1.56, wallD * 0.5 + 0.06, 0);

    // Glowing hay-loft gable window + hoist pulley beam
    addChaletWindow(
      buckets,
      0,
      eaveY + 0.58,
      wallD * 0.5 + 0.08,
      0,
      1.12,
      1.05,
      timber,
      "#e5d4b3",
      true,
      false,
      true,
      true,
      31,
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.18, 0.18, 0.72),
      timber,
      makeMatrix(0, ridgeY - 0.42, wallD * 0.5 + 0.4),
      { aoStrength: 0.08 },
    );
    addChaletWindow(
      buckets,
      -1.85,
      plinthH + story1H + 0.62,
      wallD * 0.5 + 0.08,
      0,
      0.78,
      0.74,
      timber,
      "#e8dac0",
      false,
      true,
      true,
      true,
      32,
    );
    addChaletWindow(
      buckets,
      1.85,
      plinthH + story1H + 0.62,
      wallD * 0.5 + 0.08,
      0,
      0.78,
      0.74,
      timber,
      "#e8dac0",
      false,
      true,
      true,
      true,
      33,
    );

    addFairyLights(
      buckets,
      -2.85,
      eaveY - 0.08,
      wallD * 0.5 + 0.65,
      2.85,
      eaveY - 0.08,
      wallD * 0.5 + 0.65,
      0.28,
      11,
    );
    addFirewoodStack(buckets, wallW * 0.5 + 0.18, 0, 0.2, 1, 703);

    // Side & back cozy windows
    addChaletWindow(
      buckets,
      -wallW * 0.5 - 0.09,
      plinthH + 1.05,
      0.45,
      -Math.PI * 0.5,
      0.9,
      0.85,
      timber,
      "#e8dac0",
      false,
      false,
      true,
      true,
      34,
    );
    addChaletWindow(
      buckets,
      wallW * 0.5 + 0.09,
      plinthH + story1H + 0.62,
      -0.5,
      Math.PI * 0.5,
      0.85,
      0.75,
      timber,
      "#e8dac0",
      false,
      false,
      true,
      true,
      35,
    );
    addChaletWindow(
      buckets,
      0,
      plinthH + story1H + 0.62,
      -wallD * 0.5 - 0.08,
      Math.PI,
      1.1,
      0.82,
      timber,
      "#e8dac0",
      true,
      false,
      true,
      true,
      36,
    );
  } else {
    // Variant 3: Frosty Glacier-Blue Alpine Inn (footprint ~7.0 x 6.1, height ~8.8)
    const wallW = 5.1;
    const wallD = 4.5;
    const plinthH = 1.15;
    const story1H = 2.05;
    const story2H = 1.9;
    const eaveY = plinthH + story1H + story2H - 0.05;
    const ridgeY = 7.85;
    const timber = "#33241c";
    const siding = "#8aa8b9";
    const lowerPlaster = "#e7eef0";
    const shutter = "#d49a3a";
    const stone = "#6b727d";

    addStonePlinth(buckets, wallW, plinthH, wallD, stone, 104);
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW, story1H, wallD),
      lowerPlaster,
      makeMatrix(0, plinthH + story1H * 0.5, 0),
      { aoStrength: 0.12 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(wallW + 0.24, story2H, wallD + 0.22),
      siding,
      makeMatrix(0, plinthH + story1H + story2H * 0.5, 0),
      { aoStrength: 0.1 },
    );
    pushPart(
      buckets.matte,
      makeGablePrism(wallW + 0.24, ridgeY - eaveY, wallD + 0.22),
      siding,
      makeMatrix(0, eaveY - 0.02, 0),
      { aoStrength: 0.08 },
    );

    addTimberFraming(
      buckets,
      wallW,
      wallD,
      plinthH,
      plinthH + story1H,
      timber,
      false,
    );
    addTimberFraming(
      buckets,
      wallW + 0.24,
      wallD + 0.22,
      plinthH + story1H,
      eaveY,
      timber,
      true,
    );

    addAlpineRoof(buckets, {
      eaveY,
      ridgeY,
      spanX: 6.95,
      depthZ: 6.05,
      snowDepth: 0.48,
      roofColor: "#2e3846",
      trimColor: timber,
      seed: 204,
      hasCrossGable: true,
    });

    // Ground-to-sky hearth chimney climbing up right exterior side
    addChimney(
      buckets,
      wallW * 0.5 + 0.26,
      0,
      -0.35,
      ridgeY + 0.45,
      0.96,
      1.15,
      "#727985",
      304,
    );

    // Front (+Z) twin balconies & glowing hanging inn sign
    addFrontDoor(
      buckets,
      0,
      plinthH - 0.12,
      wallD * 0.5,
      "#c28426",
      timber,
      true,
      false,
    );
    addPorchLantern(buckets, -0.92, plinthH + 1.54, wallD * 0.5 + 0.06, 0);
    addChaletWindow(
      buckets,
      -1.52,
      plinthH + 1.05,
      wallD * 0.5,
      0,
      0.84,
      0.98,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      41,
    );
    addChaletWindow(
      buckets,
      1.52,
      plinthH + 1.05,
      wallD * 0.5,
      0,
      0.84,
      0.98,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      42,
    );

    addBalcony(
      buckets,
      0,
      plinthH + story1H + 0.02,
      wallD * 0.5 + 0.52,
      wallW + 0.16,
      0.94,
      "#442c1e",
      43,
    );
    addChaletWindow(
      buckets,
      -1.2,
      plinthH + story1H + 1.04,
      wallD * 0.5 + 0.11,
      0,
      0.86,
      1.02,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      44,
    );
    addChaletWindow(
      buckets,
      1.2,
      plinthH + story1H + 1.04,
      wallD * 0.5 + 0.11,
      0,
      0.86,
      1.02,
      timber,
      shutter,
      true,
      true,
      false,
      true,
      45,
    );
    addChaletWindow(
      buckets,
      0,
      eaveY + 1.05,
      wallD * 0.5 + 0.11,
      0,
      1.0,
      1.0,
      timber,
      shutter,
      false,
      false,
      false,
      true,
      46,
      true,
    );

    // Hanging inn signboard on wrought bracket (warm glow center emblem)
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.08, 0.08, 0.72),
      "#272326",
      makeMatrix(wallW * 0.5 + 0.12, plinthH + 2.02, wallD * 0.5 + 0.34),
      { aoStrength: 0.08 },
    );
    pushPart(
      buckets.matte,
      new THREE.BoxGeometry(0.09, 0.56, 0.62),
      "#c28426",
      makeMatrix(wallW * 0.5 + 0.12, plinthH + 1.66, wallD * 0.5 + 0.42),
      { aoStrength: 0.06 },
    );
    pushPart(
      buckets.glow,
      new THREE.BoxGeometry(0.11, 0.3, 0.36),
      "#ffe69c",
      makeMatrix(wallW * 0.5 + 0.12, plinthH + 1.66, wallD * 0.5 + 0.42),
      { aoStrength: 0.0, dirShade: 0.0 },
    );

    addFairyLights(
      buckets,
      -2.52,
      plinthH + story1H - 0.04,
      wallD * 0.5 + 0.94,
      2.52,
      plinthH + story1H - 0.04,
      wallD * 0.5 + 0.94,
      0.24,
      9,
    );
    addLeaningSkis(buckets, 2.1, 0, wallD * 0.5 + 0.35, "#d62828", "#3a86ff");
    addFirewoodStack(buckets, -wallW * 0.5 - 0.16, 0, -0.3, -1, 704);

    // Side & back windows
    addChaletWindow(
      buckets,
      -wallW * 0.5 - 0.12,
      plinthH + story1H + 1.0,
      0.55,
      -Math.PI * 0.5,
      0.88,
      0.96,
      timber,
      shutter,
      true,
      true,
      true,
      true,
      47,
    );
    addChaletWindow(
      buckets,
      0,
      plinthH + story1H + 1.0,
      -wallD * 0.5 - 0.11,
      Math.PI,
      1.05,
      1.0,
      timber,
      shutter,
      true,
      false,
      true,
      true,
      48,
    );
    addChaletWindow(
      buckets,
      0,
      eaveY + 1.02,
      -wallD * 0.5 - 0.11,
      Math.PI,
      0.86,
      0.86,
      timber,
      shutter,
      false,
      false,
      false,
      true,
      49,
      true,
    );
  }

  const chaletTargets = [
    { maxW: 7.0, maxD: 6.0, targetH: 7.6, centerXZ: true },
    { maxW: 6.9, maxD: 6.0, targetH: 8.4, centerXZ: true },
    { maxW: 7.2, maxD: 6.2, targetH: 6.7, centerXZ: true },
    { maxW: 7.0, maxD: 6.0, targetH: 8.7, centerXZ: true },
  ];

  return groundAndBuild(
    [
      {
        name: "chalet_body",
        bucket: buckets.matte,
        material: materials.matte,
        castShadow: true,
        receiveShadow: true,
      },
      {
        name: "chalet_glow",
        bucket: buckets.glow,
        material: materials.glow,
        castShadow: false,
        receiveShadow: false,
      },
      {
        name: "chalet_ice",
        bucket: buckets.ice,
        material: materials.ice,
        castShadow: false,
        receiveShadow: true,
      },
    ],
    chaletTargets[variantIdx],
  );
}

// ---------------------------------------------------------------------------
// Snow-Laden Tiered Fir Tree Builders (4 variants, height ~6, width ~3.5, 1 draw call!)
// ---------------------------------------------------------------------------

/** Builds a single scalloped irregular alpine fir skirt with drooping bough lobes. */
function makeFirTierGeometry(
  radius,
  height,
  lobes,
  seed,
  droop = 0.22,
  skewX = 0,
  skewZ = 0,
) {
  const rng = mulberry32(seed);
  const segR = lobes * 4;
  const segH = 4;
  const g = new THREE.CylinderGeometry(
    radius * 0.12,
    radius,
    height,
    segR,
    segH,
    false,
  );
  const pos = g.attributes.position;
  const phase = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const r = Math.hypot(x, z);
    const t = clamp(1 - (y + height * 0.5) / height, 0, 1); // 0 top, 1 bottom

    if (r > 0.001) {
      const ang = Math.atan2(z, x);
      const lobe = Math.cos(ang * lobes + phase) * 0.5 + 0.5;
      const lobe2 = Math.sin(ang * (lobes - 2) + phase2) * 0.5 + 0.5;
      const radialMod =
        1 + ((lobe - 0.48) * 0.34 + (lobe2 - 0.5) * 0.14) * Math.pow(t, 0.72);
      // Slight graceful outward flare near bottom skirt
      const flare = 1 + Math.pow(t, 1.9) * 0.14;
      x *= radialMod * flare;
      z *= radialMod * flare;

      // Droop outer branch tips down naturally
      y -= lobe * droop * Math.pow(t, 1.45);
    }

    // Subtle organic asymmetry/lean
    x += skewX * (1 - t);
    z += skewZ * (1 - t);
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Builds a plump sculpted snow pillow cap matching the scalloped lobe silhouette of a fir tier. */
function makeFirSnowCapGeometry(
  radius,
  height,
  lobes,
  seed,
  thickness = 0.24,
  skewX = 0,
  skewZ = 0,
) {
  const rng = mulberry32(seed);
  const segR = lobes * 4;
  const segH = 4;
  const g = new THREE.CylinderGeometry(
    radius * 0.08,
    radius * 0.96,
    height,
    segR,
    segH,
    false,
  );
  const pos = g.attributes.position;
  const phase = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const r = Math.hypot(x, z);
    const t = clamp(1 - (y + height * 0.5) / height, 0, 1);

    if (r > 0.001) {
      const ang = Math.atan2(z, x);
      const lobe = Math.cos(ang * lobes + phase) * 0.5 + 0.5;
      const lobe2 = Math.sin(ang * (lobes - 2) + phase2) * 0.5 + 0.5;
      const radialMod =
        1 + ((lobe - 0.45) * 0.36 + (lobe2 - 0.5) * 0.14) * Math.pow(t, 0.72);
      // Plump pillow swelling along outer rim
      const puff = 1 + Math.sin(t * Math.PI) * 0.12;
      x *= radialMod * puff;
      z *= radialMod * puff;
      y += thickness * (0.28 + 0.52 * lobe * t) * Math.sin(t * Math.PI);
      y -= lobe * 0.16 * Math.pow(t, 1.5);
    }
    x += skewX * (1 - t);
    z += skewZ * (1 - t);
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

function buildFirVariant(variantIdx, materials) {
  const bucket = createPartBucket();
  const rng = mulberry32(800 + variantIdx * 97);

  // Distinct alpine personalities while keeping height ~6.0 and width ~3.5
  const profiles = [
    // Classic majestic balanced spruce
    {
      tiers: 6,
      height: 6.0,
      baseR: 1.78,
      startY: 1.18,
      droop: 0.24,
      snowBoost: 1.0,
      leanX: 0.04,
      leanZ: -0.02,
      pineBot: "#163832",
      pineTop: "#2f7254",
    },
    // Tall slender wind-swept slope fir
    {
      tiers: 7,
      height: 6.18,
      baseR: 1.62,
      startY: 1.08,
      droop: 0.27,
      snowBoost: 1.1,
      leanX: 0.14,
      leanZ: 0.05,
      pineBot: "#193b3c",
      pineTop: "#367562",
    },
    // Plump wide storybook pine with extra heavy snow pillows
    {
      tiers: 5,
      height: 5.78,
      baseR: 1.88,
      startY: 1.12,
      droop: 0.26,
      snowBoost: 1.25,
      leanX: -0.05,
      leanZ: 0.04,
      pineBot: "#1d3c2e",
      pineTop: "#3a7a4f",
    },
    // Slightly quirky frosted highland fir
    {
      tiers: 6,
      height: 6.22,
      baseR: 1.72,
      startY: 1.15,
      droop: 0.22,
      snowBoost: 1.05,
      leanX: -0.1,
      leanZ: -0.06,
      pineBot: "#183736",
      pineTop: "#336c59",
    },
  ];
  const p = profiles[variantIdx];

  // Grounded flared cinnamon-bark trunk with subtle roots mound
  const trunkH = p.height * 0.42;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, trunkH, 7, 2);
  pushPart(bucket, trunkGeo, "#5c3b28", makeMatrix(0, trunkH * 0.5, 0), {
    bottomColor: "#3f2618",
    topColor: "#6d4732",
    aoStrength: 0.14,
  });

  // Soft snow collar mound hugging base of trunk at y = 0
  const mound = new THREE.SphereGeometry(0.56, 8, 5);
  pushPart(
    bucket,
    mound,
    "#ffffff",
    makeMatrix(0, 0.08, 0, 0, 0, 0, 1.15, 0.38, 1.08),
    {
      smooth: true,
      snowMode: true,
      aoStrength: 0.0,
    },
  );

  const cBot = new THREE.Color(p.pineBot);
  const cTop = new THREE.Color(p.pineTop);
  const cFrost = new THREE.Color("#8bb8aa");

  const spanH = p.height - p.startY - 0.18;
  for (let i = 0; i < p.tiers; i++) {
    const t = i / Math.max(1, p.tiers - 1); // 0 bottom tier, 1 top tier
    const r = p.baseR * Math.pow(1 - t * 0.78, 0.92) * (0.94 + rng() * 0.12);
    const tierH = (spanH / p.tiers) * (1.72 - t * 0.28);
    const y = p.startY + t * spanH + tierH * 0.26;
    const lobes = Math.max(5, Math.round(9 - t * 3.5));
    const seed = 900 + variantIdx * 50 + i * 13;
    const rotY = rng() * Math.PI * 2;
    const ox = p.leanX * Math.pow(t, 1.2) + (rng() - 0.5) * 0.08;
    const oz = p.leanZ * Math.pow(t, 1.2) + (rng() - 0.5) * 0.08;
    const tiltX = (rng() - 0.5) * 0.06;
    const tiltZ = (rng() - 0.5) * 0.06;

    const mat = makeMatrix(ox, y, oz, tiltX, rotY, tiltZ);
    const tierCol = cBot.clone().lerp(cTop, t * 0.85 + 0.1);
    const tipFrost = tierCol.clone().lerp(cFrost, 0.28);

    // Rich irregular sculpted needle skirt
    const fGeo = makeFirTierGeometry(
      r,
      tierH,
      lobes,
      seed,
      p.droop * (1 - t * 0.3),
      p.leanX * 0.15,
      p.leanZ * 0.15,
    );
    pushPart(bucket, fGeo, tierCol, mat, {
      colorFn: (out, _x, _y, _z, _nx, ny, _nz, ty) => {
        out.copy(tierCol).lerp(tipFrost, ty * 0.45);
        if (ny < -0.15) out.multiplyScalar(0.76);
      },
      aoStrength: 0.12,
      dirShade: 0.1,
    });

    // Plump snow pillow cap aligned with exact lobe phase & rotation
    const snowH = tierH * 0.62;
    const snowMat = makeMatrix(
      ox,
      y + tierH * 0.22 + 0.04,
      oz,
      tiltX,
      rotY,
      tiltZ,
    );
    const sGeo = makeFirSnowCapGeometry(
      r * (0.98 + 0.04 * p.snowBoost),
      snowH,
      lobes,
      seed,
      0.19 * p.snowBoost * (1 - t * 0.28),
      p.leanX * 0.15,
      p.leanZ * 0.15,
    );
    pushPart(bucket, sGeo, "#ffffff", snowMat, {
      smooth: true,
      snowMode: true,
      aoStrength: 0.0,
    });
  }

  // Charming plump snow tuft perched on very peak of tree
  pushPart(
    bucket,
    new THREE.SphereGeometry(0.18, 7, 5),
    "#ffffff",
    makeMatrix(
      p.leanX * 1.05,
      p.height - 0.16,
      p.leanZ * 1.05,
      0,
      0,
      0,
      1.0,
      0.85,
      1.0,
    ),
    { smooth: true, snowMode: true, aoStrength: 0.0 },
  );

  const firTargets = [
    { maxXZ: 3.55, targetH: 6.0, centerXZ: true },
    { maxXZ: 3.35, targetH: 6.18, centerXZ: true },
    { maxXZ: 3.7, targetH: 5.75, centerXZ: true },
    { maxXZ: 3.45, targetH: 6.22, centerXZ: true },
  ];

  // Single merged draw call per fir tree!
  return groundAndBuild(
    [
      {
        name: "fir_merged",
        bucket,
        material: materials.matte,
        castShadow: true,
        receiveShadow: true,
      },
    ],
    firTargets[variantIdx],
  );
}

// ---------------------------------------------------------------------------
// Red Alpine Cable Car Gondola (width ~2.5, height ~4.0 including hanger)
// ---------------------------------------------------------------------------

function buildGondola(materials) {
  const paint = createPartBucket();
  const metal = createPartBucket();
  const glass = createPartBucket();

  const redMain = "#d62828";
  const redDeep = "#a91b22";
  const redBright = "#e63a35";
  const creamStripe = "#f4ede1";
  const steelDark = "#2d333b";
  const steelLight = "#98a3b0";

  // Cabin shell inner dims (add bevel*2 for outer surface extents!)
  // Body outer: X = ±1.14 (2.28 wide, ~2.52 w/ side ski pocket), Y = 0.20..2.28 (2.08 tall), Z = ±0.88 (1.76 deep)
  const coreW = 2.08;
  const coreH = 1.88;
  const coreD = 1.56;
  const bevel = 0.1;
  const outerHalfX = coreW * 0.5 + bevel; // 1.14
  const outerHalfZ = coreD * 0.5 + bevel; // 0.88
  const cabinCY = 1.24; // y = 0.20..2.28

  // 1. Bottom rubberized bumper/skid resting cleanly at y = 0.00..0.20
  pushPart(
    metal,
    makeRoundedExtrude(coreW - 0.06, coreD - 0.06, 0.14, 0.18, 0.03, 0.03, 6),
    steelDark,
    makeMatrix(0, 0.1, 0, Math.PI * 0.5, 0, 0),
    { smooth: true, aoStrength: 0.1 },
  );
  // Corner shock bumper pads
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushPart(
        metal,
        new THREE.BoxGeometry(0.3, 0.12, 0.14),
        "#1f242a",
        makeMatrix(sx * 0.72, 0.19, sz * (outerHalfZ + 0.01)),
        { aoStrength: 0.06 },
      );
    }
  }

  // 2. Iconic rounded beveled Swiss red cabin shell
  const bodyGeo = makeRoundedExtrude(
    coreW,
    coreH,
    coreD,
    0.34,
    bevel,
    bevel,
    7,
  );
  pushPart(paint, bodyGeo, redMain, makeMatrix(0, cabinCY, 0), {
    smooth: true,
    colorFn: (out, _x, y) => {
      const t = clamp((y - 0.2) / 2.08, 0, 1);
      if (t < 0.35) out.set(redDeep).lerp(new THREE.Color(redMain), t / 0.35);
      else out.set(redMain).lerp(new THREE.Color(redBright), (t - 0.35) / 0.65);
    },
    aoStrength: 0.08,
    dirShade: 0.06,
  });

  // 3. Cream-white alpine waist racing stripe wrapping proudly around all 4 sides
  const stripeGeo = makeRoundedExtrude(
    outerHalfX * 2,
    0.19,
    outerHalfZ * 2,
    0.34,
    0.025,
    0.025,
    5,
  );
  pushPart(paint, stripeGeo, creamStripe, makeMatrix(0, 0.72, 0), {
    smooth: true,
    aoStrength: 0.04,
    dirShade: 0.04,
  });

  // Subtle dark lower rub-rail molding under cabin waist
  const rubGeo = makeRoundedExtrude(
    outerHalfX * 2,
    0.08,
    outerHalfZ * 2,
    0.34,
    0.02,
    0.02,
    5,
  );
  pushPart(metal, rubGeo, steelDark, makeMatrix(0, 0.35, 0), {
    smooth: true,
    aoStrength: 0.08,
  });

  // 4. Stylized Swiss Cross alpine emblem badge on front (+Z) and back (-Z)
  for (const sz of [-1, 1]) {
    const ez = sz * (outerHalfZ + 0.032);
    pushPart(
      paint,
      new THREE.BoxGeometry(0.42, 0.42, 0.03),
      "#b91c22",
      makeMatrix(0, 0.72, ez),
      { aoStrength: 0.04 },
    );
    pushPart(
      paint,
      new THREE.BoxGeometry(0.11, 0.28, 0.04),
      "#ffffff",
      makeMatrix(0, 0.72, ez + sz * 0.014),
      { aoStrength: 0.02 },
    );
    pushPart(
      paint,
      new THREE.BoxGeometry(0.28, 0.11, 0.04),
      "#ffffff",
      makeMatrix(0, 0.72, ez + sz * 0.014),
      { aoStrength: 0.02 },
    );

    // Double sliding door vertical seam line + small chrome handles
    pushPart(
      metal,
      new THREE.BoxGeometry(0.03, 1.54, 0.025),
      steelDark,
      makeMatrix(0, 1.24, sz * (outerHalfZ + 0.01)),
      { aoStrength: 0.0 },
    );
    pushPart(
      metal,
      new THREE.BoxGeometry(0.04, 0.22, 0.04),
      steelLight,
      makeMatrix(-0.1, 1.12, sz * (outerHalfZ + 0.03)),
      { aoStrength: 0.02 },
    );
    pushPart(
      metal,
      new THREE.BoxGeometry(0.04, 0.22, 0.04),
      steelLight,
      makeMatrix(0.1, 1.12, sz * (outerHalfZ + 0.03)),
      { aoStrength: 0.02 },
    );
  }

  // 5. Recessed panoramic windows (front, back, left, right) with dark gaskets + sky glint
  const winY = 1.49;
  const winH = 0.84;
  const glintColor = new THREE.Color("#7fc0e8");
  const glassBase = new THREE.Color("#1a334e");

  const addGlassPane = (w, h, lx, ly, lz, ry) => {
    const root = makeMatrix(lx, ly, lz, 0, ry, 0);
    // Rubber gasket bezel sitting cleanly proud of body face
    pushPart(
      metal,
      makeRoundedExtrude(w + 0.09, h + 0.09, 0.04, 0.13, 0.015, 0.015, 4),
      steelDark,
      root,
      {
        smooth: true,
        aoStrength: 0.04,
      },
    );
    // Glossy tinted window pane with stylized diagonal sky reflection streak
    pushPart(
      glass,
      makeRoundedExtrude(w, h, 0.05, 0.1, 0.008, 0.008, 4),
      glassBase,
      root.clone().multiply(makeMatrix(0, 0, 0.014)),
      {
        smooth: true,
        colorFn: (out, _x, y, _z, _nx, _ny, _nz, ty) => {
          const mix = clamp(
            Math.pow(ty, 1.35) * 0.72 + (y > 1.64 ? 0.18 : 0),
            0,
            1,
          );
          out.copy(glassBase).lerp(glintColor, mix);
        },
        aoStrength: 0.0,
        dirShade: 0.0,
      },
    );
  };

  // Front & back twin panoramic glass panes (leaving sleek center door mullion)
  for (const sz of [-1, 1]) {
    const z = sz * (outerHalfZ + 0.012);
    const ry = sz > 0 ? 0 : Math.PI;
    addGlassPane(0.76, winH, -0.52, winY, z, ry);
    addGlassPane(0.76, winH, 0.52, winY, z, ry);
  }
  // Left & right wide panoramic observation windows + side ski carrier pockets
  for (const sx of [-1, 1]) {
    const x = sx * (outerHalfX + 0.012);
    const ry = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    addGlassPane(1.1, winH, x, winY, 0, ry);

    // Side external ski/snowboard pocket carrier (total gondola width ~2.50!)
    pushPart(
      metal,
      new THREE.BoxGeometry(0.12, 0.5, 0.44),
      steelDark,
      makeMatrix(sx * (outerHalfX + 0.06), 0.74, 0.32),
      { aoStrength: 0.08 },
    );
    // Two cute ski tips peeking above pocket
    pushPart(
      paint,
      new THREE.BoxGeometry(0.045, 0.62, 0.085),
      "#f2b705",
      makeMatrix(sx * (outerHalfX + 0.07), 1.05, 0.23, 0.08, 0, 0),
      { aoStrength: 0.04 },
    );
    pushPart(
      paint,
      new THREE.BoxGeometry(0.045, 0.56, 0.085),
      "#3a86ff",
      makeMatrix(sx * (outerHalfX + 0.07), 1.02, 0.39, -0.06, 0, 0),
      { aoStrength: 0.04 },
    );
  }

  // 6. Subtle fresh snow dusting on rounded roof shoulders
  for (const sx of [-0.58, 0.58]) {
    pushPart(
      paint,
      new THREE.SphereGeometry(1, 9, 6),
      "#ffffff",
      makeMatrix(sx, 2.3, 0, 0, 0, 0, 0.5, 0.1, 0.62),
      { smooth: true, snowMode: true, aoStrength: 0.0 },
    );
  }

  // Tiny warm amber front roof marker dot for playful visual pop
  pushPart(
    paint,
    new THREE.BoxGeometry(0.28, 0.07, 0.06),
    "#ffd166",
    makeMatrix(0, 2.13, outerHalfZ + 0.015),
    { aoStrength: 0.0 },
  );

  // 7. Heavy bolted steel roof mounting collar (y = 2.28..2.50)
  pushPart(
    metal,
    new THREE.CylinderGeometry(0.36, 0.46, 0.16, 12),
    steelDark,
    makeMatrix(0, 2.34, 0),
    { smooth: true, aoStrength: 0.08 },
  );
  pushPart(
    metal,
    new THREE.CylinderGeometry(0.22, 0.28, 0.22, 10),
    steelLight,
    makeMatrix(0, 2.48, 0),
    { smooth: true, aoStrength: 0.06 },
  );

  // 8. Graceful curved alpine gooseneck hanger arm (y = 2.48..3.66)
  const hangerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.48, 0),
    new THREE.Vector3(0.0, 2.86, -0.26),
    new THREE.Vector3(0.0, 3.3, -0.22),
    new THREE.Vector3(0.0, 3.64, 0.0),
  ]);
  const armGeo = new THREE.TubeGeometry(hangerCurve, 18, 0.088, 10, false);
  pushPart(metal, armGeo, steelLight, null, { smooth: true, aoStrength: 0.06 });

  // Secondary gusset damper strut for mechanical authenticity
  pushPart(
    metal,
    new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8),
    steelDark,
    makeMatrix(0, 2.94, 0.04, 0.36, 0, 0),
    { smooth: true, aoStrength: 0.06 },
  );
  // Pivot collar housing near upper arm
  pushPart(
    metal,
    new THREE.CylinderGeometry(0.11, 0.11, 0.22, 10),
    steelDark,
    makeMatrix(0, 3.64, 0, 0, 0, Math.PI * 0.5),
    {
      smooth: true,
      aoStrength: 0.06,
    },
  );

  // 9. Detachable haul-cable grip & roller pulley carriage (tops out right at y = 4.0)
  pushPart(
    metal,
    new THREE.BoxGeometry(0.74, 0.16, 0.22),
    steelLight,
    makeMatrix(0, 3.74, 0),
    { aoStrength: 0.06 },
  );
  pushPart(
    metal,
    new THREE.BoxGeometry(0.46, 0.12, 0.28),
    steelDark,
    makeMatrix(0, 3.84, 0),
    { aoStrength: 0.06 },
  );
  // Twin pulley sheaves / wheels flanking the top cable grip
  for (const sx of [-0.28, 0.28]) {
    const wheel = new THREE.CylinderGeometry(0.145, 0.145, 0.075, 14);
    wheel.rotateX(Math.PI * 0.5);
    pushPart(metal, wheel, steelLight, makeMatrix(sx, 3.855, 0), {
      smooth: true,
      aoStrength: 0.04,
    });
    const hub = new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10);
    hub.rotateX(Math.PI * 0.5);
    pushPart(metal, hub, steelDark, makeMatrix(sx, 3.855, 0), {
      smooth: true,
      aoStrength: 0.02,
    });
  }
  // Top cable saddle crest reaching y = 4.0
  pushPart(
    metal,
    new THREE.BoxGeometry(0.26, 0.08, 0.18),
    steelLight,
    makeMatrix(0, 3.96, 0),
    { aoStrength: 0.04 },
  );

  return groundAndBuild([
    {
      name: "gondola_paint",
      bucket: paint,
      material: materials.paint,
      castShadow: true,
      receiveShadow: true,
    },
    {
      name: "gondola_metal",
      bucket: metal,
      material: materials.metal,
      castShadow: true,
      receiveShadow: true,
    },
    {
      name: "gondola_glass",
      bucket: glass,
      material: materials.glass,
      castShadow: false,
      receiveShadow: true,
    },
  ]);
}

// ---------------------------------------------------------------------------
// Public Factory API
// ---------------------------------------------------------------------------

/**
 * Creates a cached stylized alpine village prop factory for Powder Rush.
 * Returns { chalet(i), fir(i), gondola() } where each call returns a new
 * THREE.Object3D centered at origin, Y-up, front facing +Z, base at y=0,
 * sharing cached merged BufferGeometries and Materials across clones.
 */
export function createVillage() {
  const materials = {
    matte: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
    }),
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.02,
      emissive: new THREE.Color("#ffbe55"),
      emissiveIntensity: 1.15,
    }),
    ice: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.82,
    }),
    paint: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.16,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.72,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.08,
      metalness: 0.35,
    }),
  };

  const chaletCache = new Array(4);
  const firCache = new Array(4);
  let gondolaCache = null;

  function normVariant(i, count) {
    const n = Number.isFinite(i) ? Math.floor(i) : 0;
    return ((n % count) + count) % count;
  }

  return {
    chalet(i = 0) {
      const idx = normVariant(i, 4);
      if (!chaletCache[idx]) {
        chaletCache[idx] = buildChaletVariant(idx, materials);
      }
      return chaletCache[idx].clone(true);
    },

    fir(i = 0) {
      const idx = normVariant(i, 4);
      if (!firCache[idx]) {
        firCache[idx] = buildFirVariant(idx, materials);
      }
      return firCache[idx].clone(true);
    },

    gondola() {
      if (!gondolaCache) {
        gondolaCache = buildGondola(materials);
      }
      return gondolaCache.clone(true);
    },
  };
}
