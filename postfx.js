import * as T from "three";

// The scene always renders straight to the canvas, so every biome keeps the free
// native MSAA and one shader variant per material. Bloom is a small overlay that
// is added on top, and only while something on screen should really glow.
// Phones never get the overlay or the environment map: reading the canvas back
// mid-frame stalls tile GPUs, and image lighting costs cube reads on every pixel.
const DAY_EXPOSURE = 0.88;
const GLOW_EXPOSURE = 1.06;
// Brighter on phones, to make up for the missing environment light.
const COARSE_DAY_EXPOSURE = 1.02;
const COARSE_GLOW_EXPOSURE = 1.12;
const DAY_ENV = 0.18;
const GLOW_ENV = 0.38;
const DAY_BLOOM = 0.05;
const GLOW_BLOOM = 0.34;
const MAX_BLOOM = 0.44;
// Below this strength a frame is a single direct render with no extra pass.
const BLOOM_CUTOFF = 0.08;
// The overlay fades in from zero at the cutoff, so there is no visible switch.
const BLOOM_GAIN = 3;
// Display-space brightness where glow starts.
const DAY_THRESHOLD = 0.93;
const GLOW_THRESHOLD = 0.6;
const DAY_RADIUS = 0.013;
const GLOW_RADIUS = 0.021;

function detectCoarse() {
  try {
    if (
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches
    ) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors.
  }
  return typeof innerWidth === "number" && innerWidth <= 820;
}

function computeBloomSize(pxW, pxH) {
  const k = Math.min(0.25, 384 / Math.max(1, pxW, pxH));
  return [
    Math.max(1, Math.round(pxW * k)),
    Math.max(1, Math.round(pxH * k)),
  ];
}

function createEnvMap(renderer, scene) {
  let pmrem = null;
  const disposables = [];
  try {
    pmrem = new T.PMREMGenerator(renderer);

    const envScene = new T.Scene();
    envScene.background = new T.Color(0x9fd0ff);

    // Lightweight procedural studio/sky dome for crisp ice, water, coin, and goggle reflections.
    const domeGeo = new T.SphereGeometry(20, 12, 8);
    const domeMat = new T.ShaderMaterial({
      side: T.BackSide,
      uniforms: {},
      vertexShader: `varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `varying vec3 vDir;
        void main(){
          float y = vDir.y;
          vec3 sky = mix(vec3(0.84, 0.93, 1.0), vec3(0.36, 0.64, 0.98), smoothstep(0.0, 0.85, y));
          vec3 ground = mix(vec3(0.76, 0.87, 1.0), vec3(0.45, 0.58, 0.82), smoothstep(0.0, -0.7, y));
          vec3 col = mix(ground, sky, smoothstep(-0.08, 0.12, y));
          vec3 sunDir = normalize(vec3(-0.55, 0.72, 0.36));
          float sunDot = max(dot(normalize(vDir), sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.82) * pow(sunDot, 24.0) * 1.9;
          vec3 rimDir = normalize(vec3(0.45, 0.32, -0.82));
          float rimDot = max(dot(normalize(vDir), rimDir), 0.0);
          col += vec3(0.72, 0.9, 1.0) * pow(rimDot, 10.0) * 0.65;
          // A bright soft box near the sun gives metal and glass a crisp glint.
          vec3 d = normalize(vDir);
          float facing = dot(d, vec3(-0.543, 0.698, 0.465));
          vec2 box = abs(vec2(dot(d, vec3(0.650, 0.0, 0.760)), dot(d, vec3(0.530, 0.715, -0.454))));
          if (facing > 0.0 && box.x < 0.311 * facing && box.y < 0.117 * facing) col = vec3(1.4, 1.38, 1.32);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const dome = new T.Mesh(domeGeo, domeMat);
    envScene.add(dome);
    disposables.push(domeGeo, domeMat);

    // The dome is already smooth: a 64px cube without the extra blur looks the same.
    const rt = pmrem.fromScene(envScene, 0, 0.1, 100, { size: 64 });
    scene.environment = rt.texture;
    if ("environmentIntensity" in scene) scene.environmentIntensity = DAY_ENV;
    return rt;
  } catch {
    return null;
  } finally {
    for (const d of disposables) d.dispose();
    if (pmrem) pmrem.dispose();
  }
}

const FULLSCREEN_VERT = `varying vec2 vUv;
  void main(){
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

function fullscreenMaterial(uniforms, fragmentShader, extra) {
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    ...extra,
  });
}

// Four tiny steps: copy the finished canvas, keep its bright parts at quarter
// size, blur them across and down, then screen the glow back over the canvas.
function createBloom(renderer) {
  const rtOptions = {
    type: T.UnsignedByteType,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    samples: 0,
  };
  const size = new T.Vector2();
  const rtA = new T.WebGLRenderTarget(1, 1, rtOptions);
  const rtB = new T.WebGLRenderTarget(1, 1, rtOptions);
  let frame = null;
  let srcW = 0;
  let srcH = 0;

  const bright = fullscreenMaterial(
    {
      src: { value: null },
      texel: { value: new T.Vector2() },
      threshold: { value: DAY_THRESHOLD },
    },
    `varying vec2 vUv;
     uniform sampler2D src; uniform vec2 texel; uniform float threshold;
     void main(){
       vec3 c = .25 * (texture2D(src, vUv + texel).rgb
         + texture2D(src, vUv - texel).rgb
         + texture2D(src, vUv + vec2(texel.x, -texel.y)).rgb
         + texture2D(src, vUv + vec2(-texel.x, texel.y)).rgb);
       float peak = max(c.r, max(c.g, c.b));
       gl_FragColor = vec4(c * smoothstep(threshold, threshold + .3, peak), 1.);
     }`,
  );
  const blur = fullscreenMaterial(
    { src: { value: null }, stride: { value: new T.Vector2() } },
    `varying vec2 vUv;
     uniform sampler2D src; uniform vec2 stride;
     vec3 pair(float at){
       return texture2D(src, vUv + stride * at).rgb + texture2D(src, vUv - stride * at).rgb;
     }
     void main(){
       vec3 c = texture2D(src, vUv).rgb * .1995 + pair(.5) * .1760 + pair(1.) * .1210
         + pair(1.5) * .0648 + pair(2.) * .0270 + pair(2.6) * .0114;
       gl_FragColor = vec4(c, 1.);
     }`,
  );
  const overlay = fullscreenMaterial(
    { src: { value: rtA.texture }, strength: { value: 0 } },
    `varying vec2 vUv;
     uniform sampler2D src; uniform float strength;
     void main(){ gl_FragColor = vec4(min(texture2D(src, vUv).rgb * strength, 1.), 1.); }`,
    {
      // Screen blend keeps highlights from clipping to flat white.
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcColorFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor,
    },
  );

  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  geometry.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new T.Mesh(geometry, bright);
  quad.frustumCulled = false;
  const quadScene = new T.Scene();
  quadScene.matrixAutoUpdate = quad.matrixAutoUpdate = false;
  quadScene.add(quad);
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function fit() {
    renderer.getDrawingBufferSize(size);
    if (frame && size.x === srcW && size.y === srcH) return;
    srcW = size.x;
    srcH = size.y;
    frame?.dispose();
    frame = new T.FramebufferTexture(srcW, srcH);
    frame.minFilter = frame.magFilter = T.LinearFilter;
    const [w, h] = computeBloomSize(srcW, srcH);
    rtA.setSize(w, h);
    rtB.setSize(w, h);
    bright.uniforms.src.value = frame;
    bright.uniforms.texel.value.set(1 / srcW, 1 / srcH);
  }

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCamera);
  }

  function render(strength, threshold, radius) {
    fit();
    const { autoClear, info } = renderer;
    const autoReset = info.autoReset;
    info.autoReset = false;
    try {
      renderer.copyFramebufferToTexture(frame);
      bright.uniforms.threshold.value = threshold;
      pass(bright, rtA);
      const reach = radius * Math.max(rtA.width, rtA.height);
      blur.uniforms.src.value = rtA.texture;
      blur.uniforms.stride.value.set(reach / rtA.width, 0);
      pass(blur, rtB);
      blur.uniforms.src.value = rtB.texture;
      blur.uniforms.stride.value.set(0, reach / rtA.height);
      pass(blur, rtA);
      overlay.uniforms.strength.value = strength;
      renderer.autoClear = false;
      pass(overlay, null);
    } finally {
      renderer.setRenderTarget(null);
      renderer.autoClear = autoClear;
      info.autoReset = autoReset;
    }
  }

  function dispose() {
    frame?.dispose();
    frame = null;
    for (const item of [rtA, rtB, bright, blur, overlay, geometry]) item.dispose();
  }

  return { render, dispose };
}

export function createPostFX(
  renderer,
  scene,
  camera,
  high = true,
  isCoarse = detectCoarse(),
) {
  const dayExposure = isCoarse ? COARSE_DAY_EXPOSURE : DAY_EXPOSURE;
  const glowExposure = isCoarse ? COARSE_GLOW_EXPOSURE : GLOW_EXPOSURE;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = dayExposure;

  if (isCoarse) scene.environment = null;
  const envRT = isCoarse ? null : createEnvMap(renderer, scene);

  let bloomFX = null;
  let qualityHigh = Boolean(high);
  let available = !isCoarse;
  let bloomStrength = DAY_BLOOM;
  let bloomThreshold = DAY_THRESHOLD;
  let bloomRadius = DAY_RADIUS;
  let exposure = dayExposure;
  let envIntensity = DAY_ENV;
  let initialized = false;

  // The overlay follows the drawing buffer by itself on the next glowing frame.
  function resize() {}

  function setQuality(nextHigh) {
    qualityHigh = Boolean(nextHigh);
  }

  function render(dt = 0.016, biomeWeights = null, rush = 0, fever = 0) {
    const night = biomeWeights?.night || 0;
    const ember = biomeWeights?.ember || 0;
    const bloom = biomeWeights?.bloom || 0;
    const hot = biomeWeights?.hot || 0;
    const wet = biomeWeights?.wet || 0;
    const glowBiome = Math.min(1, Math.max(night, ember, bloom));
    const dayBonus = Math.min(0.015, (hot + wet) * 0.012);
    const rushVal = Math.max(0, Math.min(1, +rush || 0));
    const feverVal = Math.max(0, Math.min(1, +fever || 0));

    const targetExposure =
      (dayExposure + (glowExposure - dayExposure) * glowBiome) *
      (biomeWeights?.exposure ?? 1);
    const targetEnv = DAY_ENV + (GLOW_ENV - DAY_ENV) * glowBiome;
    const targetStrength = Math.min(
      MAX_BLOOM,
      DAY_BLOOM +
        dayBonus +
        (GLOW_BLOOM - DAY_BLOOM) * glowBiome +
        rushVal * 0.07 +
        feverVal * 0.09,
    );
    const targetThreshold =
      DAY_THRESHOLD +
      (GLOW_THRESHOLD - DAY_THRESHOLD) * glowBiome -
      rushVal * 0.03 -
      feverVal * 0.04;
    const targetRadius = DAY_RADIUS + (GLOW_RADIUS - DAY_RADIUS) * glowBiome;

    const alpha = initialized
      ? 1 - Math.exp(-Math.min(0.1, Math.max(0, dt || 0)) * 6)
      : 1;
    initialized = true;

    exposure += (targetExposure - exposure) * alpha;
    envIntensity += (targetEnv - envIntensity) * alpha;
    bloomStrength += (targetStrength - bloomStrength) * alpha;
    bloomThreshold += (targetThreshold - bloomThreshold) * alpha;
    bloomRadius += (targetRadius - bloomRadius) * alpha;

    renderer.toneMappingExposure = exposure;
    if (envRT && "environmentIntensity" in scene) {
      scene.environmentIntensity = envIntensity;
    }

    renderer.render(scene, camera);
    if (!qualityHigh || !available || bloomStrength < BLOOM_CUTOFF) return;

    try {
      bloomFX ??= createBloom(renderer);
      bloomFX.render(
        (bloomStrength - BLOOM_CUTOFF) * BLOOM_GAIN,
        bloomThreshold,
        bloomRadius,
      );
    } catch {
      // The scene is already on the canvas. Only the glow is lost.
      available = false;
      bloomFX?.dispose();
      bloomFX = null;
    }
  }

  return {
    render,
    resize,
    setQuality,
  };
}