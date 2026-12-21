import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const DAY_EXPOSURE = 0.88;
const GLOW_EXPOSURE = 1.06;
const DAY_ENV = 0.18;
const GLOW_ENV = 0.38;
const DAY_BLOOM = 0.05;
const GLOW_BLOOM = 0.34;
const MAX_BLOOM = 0.44;
const DAY_THRESHOLD = 1.36;
const GLOW_THRESHOLD = 0.9;
const DAY_RADIUS = 0.32;
const GLOW_RADIUS = 0.46;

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

function computeBloomSize(pxW, pxH, isCoarse) {
  const scale = isCoarse ? 0.38 : 0.5;
  const cap = isCoarse ? 512 : 640;
  let bw = Math.max(1, Math.floor(Math.max(1, pxW) * scale));
  let bh = Math.max(1, Math.floor(Math.max(1, pxH) * scale));
  const maxDim = Math.max(bw, bh);
  if (maxDim > cap) {
    const k = cap / maxDim;
    bw = Math.max(1, Math.floor(bw * k));
    bh = Math.max(1, Math.floor(bh * k));
  }
  return [bw, bh];
}

function createEnvMap(renderer, scene) {
  let pmrem = null;
  const disposables = [];
  try {
    pmrem = new T.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader?.();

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
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const dome = new T.Mesh(domeGeo, domeMat);
    envScene.add(dome);
    disposables.push(domeGeo, domeMat);

    // Subtle soft highlight panels for crisp specular glints on metals and glass.
    const panelGeo = new T.PlaneGeometry(8, 3);
    const panelMat = new T.MeshBasicMaterial({
      color: new T.Color(1.4, 1.38, 1.32),
      side: T.DoubleSide,
    });
    const panel = new T.Mesh(panelGeo, panelMat);
    panel.position.set(-7, 9, 6);
    panel.lookAt(0, 0, 0);
    envScene.add(panel);
    disposables.push(panelGeo, panelMat);

    const rt = pmrem.fromScene(envScene, 0.04);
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

export function createPostFX(renderer, scene, camera, high = true) {
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DAY_EXPOSURE;

  const isCoarse = detectCoarse();
  const envRT = createEnvMap(renderer, scene);

  let composer = null;
  let bloomPass = null;
  let target = null;
  let activeSamples = 0;
  let msaaFallbackTried = false;
  let qualityHigh = Boolean(high);
  let available = false;
  let bloomStrength = DAY_BLOOM;
  let bloomThreshold = DAY_THRESHOLD;
  let bloomRadius = DAY_RADIUS;
  let exposure = DAY_EXPOSURE;
  let envIntensity = DAY_ENV;
  let initialized = false;
  let lastW = 0;
  let lastH = 0;
  let lastDpr = 0;

  function disposeComposer() {
    if (composer) {
      try {
        composer.renderTarget1?.dispose();
        composer.renderTarget2?.dispose();
      } catch {
        // Ignore disposal errors.
      }
      composer = null;
    }
    if (bloomPass) {
      try {
        bloomPass.dispose?.();
      } catch {
        // Ignore disposal errors.
      }
      bloomPass = null;
    }
    if (target) {
      try {
        target.dispose();
      } catch {
        // Ignore disposal errors.
      }
      target = null;
    }
  }

  function buildComposer(width, height, dpr, samples) {
    const isWebGL2 = renderer.capabilities?.isWebGL2 ?? false;
    const canHalfFloat =
      isWebGL2 &&
      (renderer.extensions.has("EXT_color_buffer_float") ||
        renderer.extensions.has("EXT_color_buffer_half_float"));

    const rtType = canHalfFloat ? T.HalfFloatType : T.UnsignedByteType;
    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const rtOptions = {
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false,
    };
    if (isWebGL2 && samples > 0) rtOptions.samples = samples;

    const nextTarget = new T.WebGLRenderTarget(rtW, rtH, rtOptions);
    const nextComposer = new EffectComposer(renderer, nextTarget);
    nextComposer.setPixelRatio(dpr);
    nextComposer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    nextComposer.addPass(renderPass);

    const [initBW, initBH] = computeBloomSize(rtW, rtH, isCoarse);
    const nextBloom = new UnrealBloomPass(
      new T.Vector2(initBW, initBH),
      bloomStrength,
      bloomRadius,
      bloomThreshold,
    );
    // Keep UnrealBloomPass permanently downscaled & capped: EffectComposer.addPass
    // and EffectComposer.setSize otherwise reset it back to full viewport size.
    const origSetSize = nextBloom.setSize.bind(nextBloom);
    nextBloom.setSize = (pxW, pxH) => {
      const [bw, bh] = computeBloomSize(pxW, pxH, isCoarse);
      origSetSize(bw, bh);
    };
    nextComposer.addPass(nextBloom);

    const outputPass = new OutputPass();
    nextComposer.addPass(outputPass);

    target = nextTarget;
    composer = nextComposer;
    bloomPass = nextBloom;
    activeSamples = isWebGL2 && samples > 0 ? samples : 0;
    lastW = width;
    lastH = height;
    lastDpr = dpr;
    available = true;
  }

  if (qualityHigh) {
    const size = new T.Vector2(1, 1);
    renderer.getSize(size);
    const initW = Math.max(1, Math.floor(size.x || innerWidth || 1));
    const initH = Math.max(1, Math.floor(size.y || innerHeight || 1));
    const initDpr = Math.max(0.5, renderer.getPixelRatio() || 1);
    const isWebGL2 = renderer.capabilities?.isWebGL2 ?? false;
    const maxSamples = isWebGL2 ? renderer.capabilities?.maxSamples || 0 : 0;
    const desiredSamples = isWebGL2
      ? Math.min(isCoarse ? 2 : 4, maxSamples)
      : 0;

    try {
      buildComposer(initW, initH, initDpr, desiredSamples);
    } catch {
      disposeComposer();
      if (desiredSamples > 0) {
        msaaFallbackTried = true;
        try {
          buildComposer(initW, initH, initDpr, 0);
        } catch {
          disposeComposer();
          available = false;
        }
      } else {
        available = false;
      }
    }
  }

  function resize(w, h, dpr = 1) {
    const width = Math.max(1, Math.floor(w || 1));
    const height = Math.max(1, Math.floor(h || 1));
    const ratio = Math.max(0.5, dpr || 1);
    if (!composer || (width === lastW && height === lastH && ratio === lastDpr))
      return;
    try {
      if (ratio !== lastDpr) composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      lastW = width;
      lastH = height;
      lastDpr = ratio;
    } catch {
      available = false;
    }
  }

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
      (DAY_EXPOSURE + (GLOW_EXPOSURE - DAY_EXPOSURE) * glowBiome) *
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
    const targetThreshold = Math.max(
      0.86,
      DAY_THRESHOLD +
        (GLOW_THRESHOLD - DAY_THRESHOLD) * glowBiome -
        rushVal * 0.06 -
        feverVal * 0.08,
    );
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
    if ("environmentIntensity" in scene) {
      scene.environmentIntensity = envIntensity;
    }

    if (!qualityHigh || !available || !composer) {
      renderer.render(scene, camera);
      return;
    }

    bloomPass.strength = bloomStrength;
    bloomPass.threshold = bloomThreshold;
    bloomPass.radius = bloomRadius;

    try {
      composer.render(dt);
    } catch {
      if (activeSamples > 0 && !msaaFallbackTried) {
        msaaFallbackTried = true;
        const w = lastW || 1;
        const h = lastH || 1;
        const r = lastDpr || 1;
        disposeComposer();
        try {
          buildComposer(w, h, r, 0);
          bloomPass.strength = bloomStrength;
          bloomPass.threshold = bloomThreshold;
          bloomPass.radius = bloomRadius;
          composer.render(dt);
          return;
        } catch {
          disposeComposer();
        }
      }
      available = false;
      renderer.render(scene, camera);
    }
  }

  // Keep reference alive for GC safety until page unload.
  void envRT;

  return {
    render,
    resize,
    setQuality,
  };
}