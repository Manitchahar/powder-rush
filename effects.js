import * as T from "three";
import { road, grade, slope, zone, bank, tilt } from "./terrain.js";

function makeRadialDataTex(stops) {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0, k = 0; y < S; y++) {
    const dy = (y + 0.5) / S - 0.5;
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5;
      const t = Math.min(1, Math.hypot(dx, dy) * 2);
      let a = 0;
      for (let i = 0; i < stops.length - 1; i++) {
        const [p0, v0] = stops[i],
          [p1, v1] = stops[i + 1];
        if (t >= p0 && t <= p1) {
          const f = (t - p0) / (p1 - p0 || 1);
          a = v0 + (v1 - v0) * f;
          break;
        }
      }
      data[k++] = 255;
      data[k++] = 255;
      data[k++] = 255;
      data[k++] = Math.round(a * 255);
    }
  }
  const tex = new T.DataTexture(data, S, S, T.RGBAFormat);
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeGlowSprite() {
  if (typeof document === "undefined" || !document.createElement) {
    return makeRadialDataTex([
      [0, 1],
      [0.22, 0.92],
      [0.52, 0.34],
      [1, 0],
    ]);
  }
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d"),
    g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.92)");
  g.addColorStop(0.52, "rgba(215,240,255,0.34)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  return tex;
}

function makeShadowSprite() {
  if (typeof document === "undefined" || !document.createElement) {
    return makeRadialDataTex([
      [0, 0.98],
      [0.28, 0.84],
      [0.64, 0.34],
      [1, 0],
    ]);
  }
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d"),
    g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,0.98)");
  g.addColorStop(0.28, "rgba(255,255,255,0.84)");
  g.addColorStop(0.64, "rgba(255,255,255,0.34)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  return tex;
}

function freeze(obj) {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  return obj;
}

const tints = {
  1: [0xffd87a, 0xff9442],
  5: [0xffc24a, 0xff5218],
  6: [0x7dffe8, 0xff8cf0],
};
const snowColors = [
  0xffffff, 0xffd278, 0xffffff, 0xe8f3ff, 0xbfdfff, 0xff862c, 0x8effea,
];
const trailColors = [
  [0x6ea6e8, 0xd8f0ff], // 0 alpine snow
  [0xcf6a24, 0xffd284], // 1 sunset dunes
  [0x3fd8e8, 0xf2ffff], // 2 ocean water wake
  [0x6ba2e2, 0xd2ebff], // 3 sky/ice
  [0x5498f0, 0xc0e8ff], // 4 aurora
  [0xff4b12, 0xffcc5a], // 5 ember
  [0x34e8c4, 0xff9ef0], // 6 glowcap
];
const feverEdgeHex = 0xff9e1e;
const feverCoreHex = 0xfff5a8;
const rushEdgeHex = 0x26c8ff;
const rushCoreHex = 0xdffbff;

export function effects(scene) {
  const isCoarse =
    (typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches) ||
    (typeof innerWidth === "number" && innerWidth <= 820);

  const glowDot = makeGlowSprite();
  const shadowDot = makeShadowSprite();

  const blob = new T.Mesh(
    new T.PlaneGeometry(isCoarse ? 2.5 : 2.3, isCoarse ? 2.35 : 2.1),
    new T.MeshBasicMaterial({
      map: shadowDot,
      color: isCoarse ? 0x0d1b3d : 0x162f6b,
      transparent: true,
      depthWrite: false,
    }),
  );
  scene.add(blob);

  const flakeCount = isCoarse ? 280 : 1100;
  const flakeSizeScale = isCoarse ? 1.32 : 1.0;
  const geo = new T.BufferGeometry(),
    flakes = new Float32Array(flakeCount * 3);
  for (let i = 0; i < flakes.length; i += 3) {
    flakes[i] = Math.random() * 42 - 21;
    flakes[i + 1] = Math.random() * 19 - 4;
    flakes[i + 2] = Math.random() * 42 - 35;
  }
  geo.setAttribute("position", new T.BufferAttribute(flakes, 3));
  const snowMat = new T.PointsMaterial({
    map: glowDot,
    size: 0.14 * flakeSizeScale,
    opacity: 0.88,
    transparent: true,
    depthWrite: false,
  });
  const snow = new T.Points(geo, snowMat);
  scene.add(freeze(snow));

  // Pre-allocated particle pool (zero per-frame JS allocations).
  const count = isCoarse ? 220 : 320;
  const ps = new Array(count);
  for (let i = 0; i < count; i++) {
    ps[i] = {
      alive: false,
      x: 0,
      y: 0,
      s: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      r: 0,
      life: 1.4,
      stretch: 1,
    };
  }
  const inst = new T.InstancedMesh(
    new T.OctahedronGeometry(1, 0),
    new T.MeshBasicMaterial({ toneMapped: false }),
    count,
  );
  inst.frustumCulled = false;
  inst.count = 0;
  scene.add(freeze(inst));

  let cursor = 0;
  let colorDirty = false;
  const matrix = new T.Matrix4(),
    color = new T.Color(),
    color2 = new T.Color(),
    coreCol = new T.Color(),
    edgeCol = new T.Color(),
    white = new T.Color(0xffffff);

  // Initialize instanceColor buffer once so it never reallocates mid-run.
  for (let i = 0; i < count; i++) inst.setColorAt(i, white);
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

  function spray(s, x, h, n, coin = false) {
    const k = zone(s);
    const rs = road(s),
      gs = grade(s),
      bs = bank(s, x);
    for (let i = 0; i < n; i++) {
      const p = ps[cursor];
      const sign = Math.random() < 0.5 ? 1 : -1;
      p.alive = true;
      p.x = rs + x + (coin ? 0 : sign * 0.56);
      p.y = gs + bs + h;
      p.s = s;
      p.vx = (Math.random() * 3.1 + (coin ? 0.6 : k === 2 ? 1.8 : 0.4)) * sign;
      p.vy = Math.random() * (n > 4 ? 6.2 : 2.15) + 0.8;
      p.vz = Math.random() * 4.4;
      p.age = 0;
      p.r = coin ? 0.015 + Math.random() * 0.044 : 0.02 + Math.random() * 0.056;
      p.life = coin ? 1.15 : 1.45;
      p.stretch = coin ? 1.35 : k === 2 ? 1.55 : 1.15;

      if (coin) {
        color.set(i % 2 ? 0xffb824 : 0xfff064).multiplyScalar(1.22);
      } else if (tints[k]) {
        color.set(tints[k][i % 2]).multiplyScalar(k >= 5 ? 1.25 : 1.0);
      } else {
        color.set(i % 3 ? 0xffffff : 0xbceaff);
      }
      inst.setColorAt(cursor, color);
      cursor = (cursor + 1) % count;
      colorDirty = true;
    }
  }

  function burst(s, x, h, hexColor, n = 28) {
    const cx = road(s) + x;
    const cy = grade(s) + bank(s, x) + h;
    for (let i = 0; i < n; i++) {
      const p = ps[cursor];
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.72 + 0.14;
      const spd = 2.9 + Math.random() * 6.8;
      p.alive = true;
      p.x = cx;
      p.y = cy;
      p.s = s;
      p.vx = Math.cos(theta) * Math.sin(phi) * spd;
      p.vy = Math.cos(phi) * spd + 2.9;
      p.vz = Math.sin(theta) * Math.sin(phi) * spd;
      p.age = 0;
      p.r = 0.05 + Math.random() * 0.088;
      p.life = 1.2;
      p.stretch = 1.65;
      color.set(hexColor);
      if (i % 3 === 0) color.lerp(white, 0.56);
      color.multiplyScalar(1.28);
      inst.setColorAt(cursor, color);
      cursor = (cursor + 1) % count;
      colorDirty = true;
    }
  }

  const mat = new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    vertexColors: true,
    side: T.FrontSide,
    forceSinglePass: true,
  });

  // Fixed ring buffer for the carve / wake ribbon (zero per-frame allocs).
  const MAX_TRAIL = isCoarse ? 48 : 84;
  const trail = new Array(MAX_TRAIL);
  for (let i = 0; i < MAX_TRAIL; i++) trail[i] = { s: 0, x: 0, broken: true };
  let trailHead = 0;
  let trailCount = 0;

  const strip = new T.BufferGeometry();
  const positions = new T.BufferAttribute(
    new Float32Array(MAX_TRAIL * 7 * 3),
    3,
  );
  const shades = new T.BufferAttribute(new Float32Array(MAX_TRAIL * 7 * 4), 4);
  const triangles = new T.BufferAttribute(
    new Uint16Array(MAX_TRAIL * 6 * 6),
    1,
  );
  strip.setAttribute("position", positions);
  strip.setAttribute("color", shades);
  strip.setIndex(triangles);
  const marks = new T.Mesh(strip, mat);
  let broken = true;
  marks.frustumCulled = false;
  scene.add(freeze(marks));
  let last = -1;

  // Pre-allocated pool for smashed ice/glass shards.
  const SHARD_COUNT = isCoarse ? 80 : 140;
  const glass = new Array(SHARD_COUNT);
  for (let i = 0; i < SHARD_COUNT; i++) {
    glass[i] = { x: 0, y: 0, s: 0, vx: 0, vy: 0, vz: 0 };
  }
  const shards = new T.InstancedMesh(
    new T.ConeGeometry(0.17, 0.58, 3),
    new T.MeshStandardMaterial({
      color: 0xcdf7ff,
      emissive: 0x4ca8e8,
      emissiveIntensity: 0.65,
      metalness: 0.32,
      roughness: 0.1,
      transparent: true,
      opacity: 0.88,
    }),
    SHARD_COUNT,
  );
  shards.frustumCulled = false;
  shards.count = 0;
  scene.add(freeze(shards));
  const dummy = new T.Object3D();
  let age = 2;

  function smash(s) {
    age = 0;
    const rs = road(s),
      gs = grade(s);
    for (let i = 0; i < SHARD_COUNT; i++) {
      const p = glass[i];
      p.x = rs + (Math.random() - 0.5) * 12;
      p.y = gs + Math.random() * 6;
      p.s = s;
      p.vx = Math.random() * 14 - 7;
      p.vy = Math.random() * 6;
      p.vz = Math.random() * 18;
    }
  }

  // Animated Fresnel plasma halo for Rush / Fever.
  const haloMat = new T.ShaderMaterial({
    uniforms: {
      power: { value: 0 },
      warmth: { value: 0 },
      uTime: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `varying float vRim; varying vec3 vLocal;
      void main(){
        vLocal=position;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        float f=1.-max(dot(normalize(-mv.xyz),normalize(normalMatrix*normal)),0.);
        vRim=f*f;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `varying float vRim; varying vec3 vLocal;
      uniform float power,warmth,uTime;
      void main(){
        float swirl=.82+.18*sin(vLocal.y*9.-uTime*10.+vLocal.x*5.);
        vec3 rushCol=mix(vec3(.12,.72,1.15),vec3(.88,.98,1.38),vRim);
        vec3 feverCol=mix(vec3(1.18,.52,.12),vec3(1.38,.96,.38),vRim);
        gl_FragColor=vec4(mix(rushCol,feverCol,warmth)*swirl,vRim*power);
      }`,
  });
  haloMat.customProgramCacheKey = () => "fx-halo-v3";
  const halo = new T.Mesh(new T.SphereGeometry(1.16, 18, 12), haloMat);
  halo.visible = false;
  scene.add(halo);

  // Iridescent shimmering cyan protective bubble for Shield power-up.
  const shieldBubble = new T.Group();
  const shieldShellMat = new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `varying float vRim; varying vec3 vLocal;
      void main(){
        vLocal=position;
        vec4 mv=modelViewMatrix*vec4(position,1.0);
        float f=1.0-max(dot(normalize(-mv.xyz),normalize(normalMatrix*normal)),0.0);
        vRim=f*f;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `uniform float uTime; varying float vRim; varying vec3 vLocal;
      void main(){
        float scan=0.5+0.5*sin(vLocal.y*14.0-uTime*8.0+sin(vLocal.x*6.0)*1.2);
        float hex=0.5+0.5*cos(vLocal.x*11.0+uTime*2.4)*cos(vLocal.z*11.0-uTime*2.4);
        float alpha=clamp(vRim*(0.66+0.30*scan)+hex*0.09*(0.30+vRim),0.0,0.95);
        vec3 base=mix(vec3(0.14,0.90,1.15),vec3(0.45,0.68,1.25),0.5+0.5*sin(vLocal.y*5.0-uTime*3.0));
        vec3 col=mix(base,vec3(1.12,1.28,1.32),vRim*0.62+scan*0.24);
        gl_FragColor=vec4(col,alpha);
      }`,
  });
  shieldShellMat.customProgramCacheKey = () => "fx-shield-v3";
  shieldBubble.add(
    freeze(new T.Mesh(new T.SphereGeometry(1.28, 18, 12), shieldShellMat)),
  );
  const shieldRingMat = new T.MeshBasicMaterial({
    color: 0x8efaff,
    transparent: true,
    opacity: 0.78,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const shieldOrbitA = new T.Mesh(
    new T.TorusGeometry(1.34, 0.03, 6, 22),
    shieldRingMat,
  );
  const shieldOrbitB = new T.Mesh(
    new T.TorusGeometry(1.34, 0.025, 6, 22),
    shieldRingMat,
  );
  shieldOrbitB.rotation.x = Math.PI * 0.5;
  shieldBubble.add(shieldOrbitA, shieldOrbitB);
  shieldBubble.visible = false;
  scene.add(shieldBubble);

  // Golden magnetic sparkle arcs orbiting the rider while Magnet is active.
  const magnetGroup = new T.Group();
  const magArcMat = new T.MeshBasicMaterial({
    color: 0xffda58,
    transparent: true,
    opacity: 0.88,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const magArcGeo = new T.TorusGeometry(1.52, 0.038, 6, 20, Math.PI * 0.72);
  const magArcA = new T.Mesh(magArcGeo, magArcMat);
  const magArcB = new T.Mesh(magArcGeo, magArcMat);
  magArcB.rotation.z = Math.PI;
  const magArcCMat = new T.MeshBasicMaterial({
    color: 0xff627a,
    transparent: true,
    opacity: 0.74,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const magArcC = new T.Mesh(
    new T.TorusGeometry(1.26, 0.026, 6, 18, Math.PI * 0.58),
    magArcCMat,
  );
  magArcC.rotation.x = Math.PI * 0.42;
  magnetGroup.add(freeze(magArcA), freeze(magArcB), magArcC);
  magnetGroup.visible = false;
  scene.add(magnetGroup);

  // Soaring luminous gradient-fade contrails extending behind the rider during Glider.
  const gliderGroup = new T.Group();
  const trailConeGeo = new T.ConeGeometry(0.18, 4.6, 8, 1, true);
  trailConeGeo.rotateX(-Math.PI / 2);
  trailConeGeo.translate(0, 0, 2.3);
  const trailMat = new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.68 } },
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.FrontSide,
    vertexShader: `varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime, uOpacity; varying vec2 vUv;
      void main(){
        float fade=vUv.y*vUv.y;
        float core=.72+.28*sin(vUv.y*22.-uTime*26.);
        vec3 col=mix(vec3(1.15,.68,.18),vec3(1.32,1.22,.82),vUv.y);
        gl_FragColor=vec4(col*core,fade*uOpacity);
      }`,
  });
  trailMat.customProgramCacheKey = () => "fx-glider-trail-v2";
  const wingTrailL = new T.Mesh(trailConeGeo, trailMat);
  wingTrailL.position.set(-1.02, 0.14, 0.25);
  const wingTrailR = new T.Mesh(trailConeGeo, trailMat);
  wingTrailR.position.set(1.02, 0.14, 0.25);
  const wingSpanBar = new T.Mesh(
    new T.BoxGeometry(2.14, 0.042, 0.2),
    new T.MeshBasicMaterial({
      color: 0xffefc0,
      transparent: true,
      opacity: 0.78,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  wingSpanBar.position.set(0, 0.16, 0.22);
  gliderGroup.add(wingTrailL, wingTrailR, freeze(wingSpanBar));
  gliderGroup.visible = false;
  scene.add(gliderGroup);

  let fxTime = 0;
  let magSparkAccum = 0;
  let prevGlowBlend = false;
  let prevInstCount = 0;
  let prevTriCount = 0;

  function update(dt, s, x, h, speed, rush, extra) {
    fxTime += dt;
    const shieldOn = Boolean(extra?.shield);
    const magnetOn = Boolean(extra?.magnet);
    const gliderOn = Boolean(extra?.glider);
    const feverVal = extra?.fever
      ? typeof extra.fever === "number"
        ? extra.fever
        : 1
      : 0;
    const rushVal = Math.max(0, Math.min(1, +rush || 0));

    const k = zone(s),
      floor = bank(s, x);
    const glowParticles = k >= 4;
    if (glowParticles !== prevGlowBlend) {
      prevGlowBlend = glowParticles;
      snowMat.blending = glowParticles
        ? T.AdditiveBlending
        : T.NormalBlending;
    }

    snow.visible = k !== 2 && !extra?.adventure;
    blob.visible = !extra?.floating;
    marks.visible = !extra?.floating;

    snowMat.color.set(snowColors[k] ?? 0xffffff);
    if (feverVal > 0 && k === 0) {
      snowMat.color.lerp(color2.set(0xfff0b4), 0.48 * Math.min(1, feverVal));
    }
    snowMat.size =
      (k > 4 ? 0.22 : k === 4 ? 0.18 : 0.135) *
      flakeSizeScale *
      (1 + Math.min(1, feverVal) * 0.24);
    snowMat.opacity = k >= 4 ? 0.94 : 0.85;

    // Embers and spores drift upwards.
    const drop = k === 5 ? 1.55 : k === 6 ? 0.42 : -0.84;

    const haloPower = Math.max(rushVal * 0.78, feverVal * 0.62);
    halo.visible = haloPower > 0.01;
    if (halo.visible) {
      haloMat.uniforms.power.value = haloPower;
      haloMat.uniforms.warmth.value =
        feverVal > 0 ? Math.min(1, feverVal * 0.88) : 0;
      haloMat.uniforms.uTime.value = fxTime;
      halo.position.set(x, floor + h + 0.64, 0);
    }

    shieldBubble.visible = shieldOn;
    if (shieldOn) {
      shieldShellMat.uniforms.uTime.value = fxTime;
      shieldBubble.position.set(x, floor + h + 0.68, 0);
      const pulse = 1 + 0.036 * Math.sin(fxTime * 6.4);
      shieldBubble.scale.setScalar(pulse);
      shieldRingMat.opacity = 0.62 + 0.22 * Math.sin(fxTime * 7.2);
      shieldOrbitA.rotation.set(fxTime * 1.4, fxTime * 2.1, 0);
      shieldOrbitB.rotation.set(
        Math.PI * 0.5 + fxTime * 1.1,
        -fxTime * 1.8,
        fxTime * 0.7,
      );
    }

    magnetGroup.visible = magnetOn;
    if (magnetOn) {
      magnetGroup.position.set(x, floor + h + 0.72, 0);
      magnetGroup.rotation.y = fxTime * 4.5;
      magnetGroup.rotation.z = Math.sin(fxTime * 3.1) * 0.35;
      magArcMat.opacity = 0.7 + 0.22 * Math.sin(fxTime * 8.4);
      magArcCMat.opacity = 0.58 + 0.22 * Math.cos(fxTime * 9.1);
      magArcC.rotation.y = -fxTime * 6.4;
      magSparkAccum += dt;
      if (magSparkAccum > 0.085 && speed) {
        magSparkAccum = 0;
        const a = fxTime * 7.3;
        const p = ps[cursor];
        p.alive = true;
        p.x = road(s) + x + Math.cos(a) * 1.5;
        p.y = grade(s) + floor + h + 0.7 + Math.sin(a * 1.3) * 0.45;
        p.s = s + Math.sin(a) * 1.0;
        p.vx = -Math.cos(a) * 3.2;
        p.vy = 1.4 + Math.random() * 1.4;
        p.vz = Math.random() * 2;
        p.age = 0;
        p.r = 0.048 + Math.random() * 0.036;
        p.life = 1.15;
        p.stretch = 1.4;
        inst.setColorAt(
          cursor,
          color
            .set(Math.random() < 0.35 ? 0xff5a6b : 0xffdf5c)
            .multiplyScalar(1.32),
        );
        cursor = (cursor + 1) % count;
        colorDirty = true;
      }
    }

    gliderGroup.visible = gliderOn;
    if (gliderOn) {
      gliderGroup.position.set(x, floor + h + 0.72, 0);
      const streak =
        0.74 + Math.min(0.68, speed * 0.022) + 0.14 * Math.sin(fxTime * 18);
      wingTrailL.scale.set(1, 1, streak);
      wingTrailR.scale.set(1, 1, streak);
      trailMat.uniforms.uTime.value = fxTime;
      trailMat.uniforms.uOpacity.value = 0.58 + 0.2 * Math.sin(fxTime * 14);
    }

    age += dt;
    shards.count = age < 1 ? SHARD_COUNT : 0;
    if (shards.count) {
      const rs = road(s),
        gs = grade(s);
      for (let i = 0; i < SHARD_COUNT; i++) {
        const p = glass[i];
        dummy.position.set(
          p.x + p.vx * age - rs,
          p.y + p.vy * age - 10 * age * age - gs,
          s - p.s - p.vz * age,
        );
        dummy.rotation.set(age * 10 + i * 2, age * 13, age * 8 + i);
        dummy.scale.setScalar(1 - age);
        dummy.updateMatrix();
        shards.setMatrixAt(i, dummy.matrix);
      }
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      shards.instanceMatrix.needsUpdate = true;
    }

    blob.position.set(x, floor + 0.039, 0);
    blob.rotation.set(-Math.PI / 2 + slope(s, x), 0, tilt(s, x), "ZXY");
    if (isCoarse) {
      blob.material.opacity = 0.48 / (1 + h * 0.82);
      blob.scale.setScalar(1 + (h > 0 ? Math.min(h, 4) * 0.06 : 0));
    } else {
      blob.material.opacity = 0.42 / (1 + h * 0.72);
    }

    if (snow.visible) {
      const feverSpeed = 1 + Math.min(1, feverVal) * 0.3;
      const zStep = dt * (speed * feverSpeed + 0.42);
      const xStep = dt * 0.55;
      const yStep = dt * drop;
      for (let i = 0; i < flakes.length; i += 3) {
        flakes[i] += xStep;
        flakes[i + 1] += yStep;
        flakes[i + 2] += zStep;
        if (flakes[i + 1] < -4) flakes[i + 1] += 19;
        if (flakes[i + 1] > 15) flakes[i + 1] -= 19;
        if (flakes[i + 2] > 7) flakes[i + 2] -= 42;
        if (flakes[i] > 21) flakes[i] -= 42;
      }
      geo.attributes.position.needsUpdate = true;
    }

    if (h < 0.08 && speed && dt) spray(s, x, 0.12, Math.ceil(dt * 106));

    const rs = road(s),
      gs = grade(s);
    let max = 0;
    for (let i = 0; i < count; i++) {
      const p = ps[i];
      if (!p.alive) continue;
      p.age += dt;
      p.vy -= 14 * dt;
      p.x += dt * p.vx;
      p.y += dt * p.vy;
      p.s -= dt * p.vz;
      let r = p.r * Math.max(0, 1 - p.age * p.life);
      if (p.y < grade(p.s) + bank(p.s, p.x - road(p.s)) || r <= 0.001) {
        p.alive = false;
        matrix.makeScale(0, 0, 0);
        inst.setMatrixAt(i, matrix);
        continue;
      }
      matrix
        .makeScale(r, r * 0.92, r * p.stretch)
        .setPosition(p.x - rs, p.y - gs, s - p.s);
      inst.setMatrixAt(i, matrix);
      max = i + 1;
    }
    inst.count = max;
    if (max > 0 || prevInstCount > 0) {
      inst.instanceMatrix.needsUpdate = true;
      prevInstCount = max;
    }
    if (colorDirty && inst.instanceColor) {
      inst.instanceColor.needsUpdate = true;
      colorDirty = false;
    }

    if (h > 0.1) broken = true;
    if (speed && h < 0.1 && s - last > 0.22) {
      const slot = trail[trailHead];
      slot.s = s;
      slot.x = x;
      slot.broken = broken;
      trailHead = (trailHead + 1) % MAX_TRAIL;
      if (trailCount < MAX_TRAIL) trailCount++;
      broken = false;
      last = s;
    }

    let triCount = 0;
    const water = k === 2;
    const pair = trailColors[k] ?? trailColors[0];
    edgeCol.set(pair[0]);
    coreCol.set(pair[1]);
    if (rushVal > 0.05) {
      edgeCol.lerp(color2.set(rushEdgeHex), rushVal * 0.72);
      coreCol.lerp(color2.set(rushCoreHex), rushVal * 0.72);
    }
    if (feverVal > 0.05) {
      const fv = Math.min(1, feverVal);
      edgeCol.lerp(color2.set(feverEdgeHex), fv * 0.85);
      coreCol.lerp(color2.set(feverCoreHex), fv * 0.85);
    }
    mat.opacity = water ? 0.88 : feverVal > 0.1 || rushVal > 0.1 ? 0.78 : 0.5;
    mat.blending =
      k >= 5 || feverVal > 0.2 || rushVal > 0.35
        ? T.AdditiveBlending
        : T.NormalBlending;

    // Emit vertices in chronological order (oldest visible -> newest) so the ribbon never tears.
    let emitted = 0;
    for (let step = trailCount - 1; step >= 0; step--) {
      const idx = (trailHead - 1 - step + MAX_TRAIL) % MAX_TRAIL;
      const m = trail[idx];
      const d = s - m.s;
      if (d > 16) continue;
      const fade = 1 - d / 16;
      const rm = road(m.s) - rs;
      const gm = grade(m.s) - gs;
      const width = 0.68 + (water ? d * 0.19 : 0) + feverVal * 0.12;
      for (let u = 0; u < 7; u++) {
        const i = emitted * 7 + u;
        const r = (u - 3) / 3;
        const lateral = m.x + r * width;
        positions.setXYZ(i, rm + lateral, gm + bank(m.s, lateral) + 0.068, d);
        const centerMix = 1 - Math.abs(r);
        const foam =
          (0.74 + 0.26 * Math.sin(3.4 * u + m.s * 9.43)) *
          (u === 1 || u === 5 ? 1.85 : 0.54);
        const alpha =
          (u === 0 || u === 6 ? 0 : water ? foam : 0.55 + 0.45 * centerMix) *
          fade;
        shades.setXYZW(
          i,
          edgeCol.r + (coreCol.r - edgeCol.r) * centerMix,
          edgeCol.g + (coreCol.g - edgeCol.g) * centerMix,
          edgeCol.b + (coreCol.b - edgeCol.b) * centerMix,
          alpha,
        );
        if (emitted > 0 && u < 6 && !m.broken) {
          triangles.setXYZ(triCount, i - 7, i - 6, i);
          triangles.setXYZ(triCount + 3, i - 6, i + 1, i);
          triCount += 6;
        }
      }
      emitted++;
    }
    strip.setDrawRange(0, triCount);
    if (triCount > 0 || prevTriCount > 0) {
      positions.needsUpdate = shades.needsUpdate = triangles.needsUpdate = true;
      prevTriCount = triCount;
    }
  }

  return {
    update,
    spray,
    smash,
    burst,
    clear() {
      age = 2;
      for (let i = 0; i < count; i++) ps[i].alive = false;
      trailHead = 0;
      trailCount = 0;
      broken = true;
      cursor = 0;
      last = -1;
      magSparkAccum = 0;
      prevInstCount = 0;
      prevTriCount = 0;
      inst.count = 0;
      strip.setDrawRange(0, 0);
      halo.visible = false;
      shieldBubble.visible = false;
      magnetGroup.visible = false;
      gliderGroup.visible = false;
    },
  };
}
