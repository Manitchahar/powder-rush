// Procedural 128x128 MatCap spheres for 1-tap glossy mobile shading.
// Zero network bytes, zero external dependencies beyond Three.js, <2ms generation.
import * as T from "three";

const SIZE = 128;
const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, t) => a + (b - a) * t;
// Fast 512-entry linear -> sRGB byte LUT (avoids ~147k Math.pow calls on startup).
const SRGB_LUT = new Uint8Array(513);
for (let i = 0; i <= 512; i++) {
  const c = i / 512;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  SRGB_LUT[i] = Math.round(clamp(s) * 255);
}
const linToSrgbByte = (x) => SRGB_LUT[(clamp(x) * 512 + 0.5) | 0];
const pow3 = (x) => x * x * x;
const pow16 = (x) => {
  const x2 = x * x;
  const x4 = x2 * x2;
  const x8 = x4 * x4;
  return x8 * x8;
};
const pow32 = (x) => {
  const p = pow16(x);
  return p * p;
};
const pow96 = (x) => {
  const p = pow32(x);
  return p * p * p;
};

function norm3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

// Half-vector between light dir L and MatCap view dir V = (0, 0, 1).
function halfVec(L) {
  return norm3(L[0], L[1], L[2] + 1);
}

const KEY_VINYL = norm3(-0.46, 0.58, 0.67);
const HALF_VINYL = halfVec(KEY_VINYL);
const KEY_GOLD = norm3(-0.44, 0.56, 0.7);
const HALF_GOLD = halfVec(KEY_GOLD);
const RIM_GOLD = norm3(0.58, 0.42, 0.69);
const HALF_GOLD2 = halfVec(RIM_GOLD);
const KEY_CRYSTAL = norm3(-0.48, 0.58, 0.66);
const HALF_CRYSTAL = halfVec(KEY_CRYSTAL);
const FILL_CRYSTAL = norm3(0.56, -0.35, 0.75);
const HALF_CRYSTAL2 = halfVec(FILL_CRYSTAL);

function shadeVinyl(nx, ny, nz, out) {
  const ndl = clamp(nx * KEY_VINYL[0] + ny * KEY_VINYL[1] + nz * KEY_VINYL[2]);
  const wrap = clamp((ndl + 0.22) / 1.22);
  const ndh = clamp(nx * HALF_VINYL[0] + ny * HALF_VINYL[1] + nz * HALF_VINYL[2]);
  const skyT = clamp(ny * 0.5 + 0.5);
  const sb = clamp(-ny - 0.15);
  const snowBounce = sb * sb * 0.26;
  const fres = pow3(1 - nz);
  const sheen = pow16(ndh) * 0.28;
  const hot = pow96(ndh) * 1.15;

  // Punchy alpine vinyl contrast (shadow ~0.12 lin / ~98 sRGB -> sunlit mid ~0.64 lin -> 1.0 peak).
  const base = 0.11 + 0.52 * wrap * wrap + 0.14 * skyT;
  let r = base * mix(0.76, 0.94, skyT) + snowBounce * 0.66;
  let g = base * mix(0.86, 0.98, skyT) + snowBounce * 0.86;
  let b = base * mix(1.0, 1.02, skyT) + snowBounce * 1.05;

  // Crisp sunlit specular hotspot + icy Fresnel rim.
  r += sheen * 0.96 + hot * 1.0 + fres * 0.28;
  g += sheen * 0.99 + hot * 0.97 + fres * 0.36;
  b += sheen * 1.0 + hot * 0.9 + fres * 0.44;

  out[0] = r;
  out[1] = g;
  out[2] = b;
}

function shadeGold(nx, ny, nz, out) {
  const ndh1 = clamp(nx * HALF_GOLD[0] + ny * HALF_GOLD[1] + nz * HALF_GOLD[2]);
  const ndh2 = clamp(nx * HALF_GOLD2[0] + ny * HALF_GOLD2[1] + nz * HALF_GOLD2[2]);
  const f1 = 1 - nz;
  const fres = f1 * f1 * Math.sqrt(f1);
  const up = clamp(ny * 0.5 + 0.5);
  // Bright sunlit 24k coin gold: keeps front-facing coin faces radiant and gleaming,
  // with warm amber contrast only along the lower curved bevel.
  const dy = ny + 0.58;
  const band = Math.exp(-dy * dy * 7.0) * 0.28;
  const bn = clamp(-ny - 0.28);
  const bounce = bn * Math.sqrt(bn) * 0.36;

  const baseR = mix(0.84, 1.0, up);
  const baseG = mix(0.68, 0.99, up);
  const baseB = mix(0.32, 0.88, up * up);
  let r = baseR * (1 - band * 0.22) + bounce * 0.55;
  let g = baseG * (1 - band * 0.42) + bounce * 0.36;
  let b = baseB * (1 - band * 0.72) + bounce * 0.08;

  const broad = pow16(ndh1) * 0.26;
  const spec1 = pow96(ndh1) * 0.95;
  const spec2 = pow32(ndh2) * 0.42;

  r += broad * 1.0 + spec1 * 1.0 + spec2 * 1.0 + fres * 0.32;
  g += broad * 0.96 + spec1 * 0.98 + spec2 * 0.9 + fres * 0.24;
  b += broad * 0.68 + spec1 * 0.88 + spec2 * 0.58 + fres * 0.08;

  out[0] = r;
  out[1] = g;
  out[2] = b;
}

function shadeCrystal(nx, ny, nz, out) {
  const ndl = clamp(
    nx * KEY_CRYSTAL[0] + ny * KEY_CRYSTAL[1] + nz * KEY_CRYSTAL[2],
  );
  const ndh1 = clamp(
    nx * HALF_CRYSTAL[0] + ny * HALF_CRYSTAL[1] + nz * HALF_CRYSTAL[2],
  );
  const ndh2 = clamp(
    nx * HALF_CRYSTAL2[0] + ny * HALF_CRYSTAL2[1] + nz * HALF_CRYSTAL2[2],
  );
  const f1 = 1 - nz;
  const fres = f1 * f1 * Math.sqrt(f1);
  const up = clamp(ny * 0.5 + 0.5);
  const side = clamp(nx * 0.5 + 0.5);
  const core = nz * nz * 0.22;

  // Jewel-like depth: deep sapphire-violet shadow, vivid cyan midtone, sharp dual glints.
  const lit = 0.2 + 0.62 * ndl;
  let r = lit * mix(0.62, 0.34, up) + mix(0.06, 0.14, 1 - up) * (1 - side) + core * 0.35;
  let g = lit * mix(0.32, 0.96, up) + core * 0.72;
  let b = lit * mix(0.95, 1.02, up) + 0.09 + core * 0.88;

  const spec1 = pow96(ndh1) * 1.28;
  const spec2 = pow32(ndh2) * 0.56;
  const rimR = mix(0.58, 0.88, 1 - up);
  const rimG = mix(0.98, 0.52, 1 - up);
  const rimB = 1.0;

  r += spec1 * 0.94 + spec2 * 0.84 + fres * 0.58 * rimR;
  g += spec1 * 1.0 + spec2 * 0.62 + fres * 0.58 * rimG;
  b += spec1 * 1.0 + spec2 * 1.0 + fres * 0.58 * rimB;

  out[0] = r;
  out[1] = g;
  out[2] = b;
}

const _rgb = [0, 0, 0];

function buildPixels(data, size, shade, topDown) {
  for (let j = 0, k = 0; j < size; j++) {
    const t = (j + 0.5) / size;
    const nyRaw = topDown ? 1 - t * 2 : t * 2 - 1;
    for (let i = 0; i < size; i++) {
      const nxRaw = ((i + 0.5) / size) * 2 - 1;
      const r2 = nxRaw * nxRaw + nyRaw * nyRaw;
      let nx = nxRaw;
      let ny = nyRaw;
      let nz = 0;
      if (r2 > 0.998) {
        // Clamp border texels to the sphere rim to prevent dark edge bleeding.
        const inv = 0.999 / Math.sqrt(r2);
        nx *= inv;
        ny *= inv;
        nz = 0.044;
      } else {
        nz = Math.sqrt(Math.max(0, 1 - r2));
      }
      shade(nx, ny, nz, _rgb);
      data[k++] = linToSrgbByte(_rgb[0]);
      data[k++] = linToSrgbByte(_rgb[1]);
      data[k++] = linToSrgbByte(_rgb[2]);
      data[k++] = 255;
    }
  }
}

function makeMatcap(shade) {
  let tex;
  if (typeof document !== "undefined" && document.createElement) {
    const c = document.createElement("canvas");
    c.width = c.height = SIZE;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(SIZE, SIZE);
    buildPixels(img.data, SIZE, shade, true);
    ctx.putImageData(img, 0, 0);
    tex = new T.CanvasTexture(c);
  } else {
    const data = new Uint8Array(SIZE * SIZE * 4);
    buildPixels(data, SIZE, shade, false);
    tex = new T.DataTexture(data, SIZE, SIZE, T.RGBAFormat);
    tex.flipY = false;
  }
  tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

let cached = null;

export function createMatcaps() {
  if (cached) return cached;
  cached = {
    vinyl: makeMatcap(shadeVinyl),
    gold: makeMatcap(shadeGold),
    crystal: makeMatcap(shadeCrystal),
  };
  return cached;
}
