import * as T from "three";
import { road, grade, bank, edge, path, alt, wide } from "./terrain.js";

const TYPES = ["magnet", "shield", "glider"];
const FIRST_S = 65;
const MIN_GAP = 105;
const MAX_GAP = 155;
const SPAWN_AHEAD = 225;
const RECYCLE_BEHIND = 12;
const POOL_PER_TYPE = 2;

function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGlowTexture(inner, mid, outer) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}

function buildAssets() {
  const redMat = new T.MeshStandardMaterial({
    color: 0xff2942,
    emissive: 0x6b0818,
    emissiveIntensity: 0.65,
    roughness: 0.24,
    metalness: 0.28,
  });
  const silverMat = new T.MeshStandardMaterial({
    color: 0xf1f7ff,
    emissive: 0x3b4d66,
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.85,
  });
  const magnetRingMat = new T.MeshBasicMaterial({
    color: 0xff5a6b,
    transparent: true,
    opacity: 0.82,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });

  const shieldCoreMat = new T.MeshStandardMaterial({
    color: 0x7af4ff,
    emissive: 0x1ac8ff,
    emissiveIntensity: 0.85,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.68,
  });
  const shieldInnerMat = new T.MeshBasicMaterial({
    color: 0xeaffff,
  });
  const shieldRingMat = new T.MeshBasicMaterial({
    color: 0x5ff6ff,
    transparent: true,
    opacity: 0.86,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });

  const goldMat = new T.MeshStandardMaterial({
    color: 0xffcc2e,
    emissive: 0x995d00,
    emissiveIntensity: 0.62,
    roughness: 0.18,
    metalness: 0.72,
  });
  const wingTrimMat = new T.MeshStandardMaterial({
    color: 0xfff8df,
    emissive: 0xaa8020,
    emissiveIntensity: 0.48,
    roughness: 0.22,
    metalness: 0.3,
  });
  const gliderRingMat = new T.MeshBasicMaterial({
    color: 0xffdc66,
    transparent: true,
    opacity: 0.82,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });

  const shadowMat = new T.MeshBasicMaterial({
    map: makeGlowTexture("#12264d88", "#12264d33", "#12264d00"),
    transparent: true,
    depthWrite: false,
  });
  const shadowGeo = new T.PlaneGeometry(1.75, 1.75);
  shadowGeo.rotateX(-Math.PI / 2);

  const glowMaps = {
    magnet: new T.SpriteMaterial({
      map: makeGlowTexture("#ffffffcc", "#ff406066", "#ff204000"),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
    shield: new T.SpriteMaterial({
      map: makeGlowTexture("#eaffffcc", "#29e8ff77", "#00b8ff00"),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
    glider: new T.SpriteMaterial({
      map: makeGlowTexture("#fffff0cc", "#ffcb3877", "#ff880000"),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  };

  // Shared geometries across pooled instances.
  const arcGeo = new T.TorusGeometry(0.42, 0.145, 10, 20, Math.PI);
  const tipGeo = new T.BoxGeometry(0.28, 0.26, 0.29);
  const outerRingGeo = new T.TorusGeometry(0.92, 0.055, 8, 32);

  const orbGeo = new T.IcosahedronGeometry(0.54, 1);
  const crystalGeo = new T.OctahedronGeometry(0.25, 0);
  const shieldBandGeo = new T.TorusGeometry(0.76, 0.048, 8, 28);

  const bodyGeo = new T.ConeGeometry(0.22, 1.08, 8);
  bodyGeo.rotateX(-Math.PI / 2);
  const wingGeo = new T.BoxGeometry(1.38, 0.075, 0.44);
  const tailGeo = new T.BoxGeometry(0.56, 0.06, 0.24);
  const finGeo = new T.BoxGeometry(0.06, 0.28, 0.26);
  const engineGeo = new T.SphereGeometry(0.16, 10, 8);

  function createMesh(type) {
    const root = new T.Group();
    const spin = new T.Group();
    root.add(spin);

    const glow = new T.Sprite(glowMaps[type]);
    glow.scale.set(2.35, 2.35, 1);
    root.add(glow);

    const beacon = new T.Mesh(shadowGeo, shadowMat);
    root.add(beacon);

    const ring = new T.Mesh(outerRingGeo, type === "magnet" ? magnetRingMat : type === "shield" ? shieldRingMat : gliderRingMat);
    root.add(ring);

    let ring2 = null;

    if (type === "magnet") {
      // Classic red horseshoe magnet with bright silver tips.
      const magnet = new T.Group();
      const arch = new T.Mesh(arcGeo, redMat);
      magnet.add(arch);

      const leftArm = new T.Mesh(new T.CylinderGeometry(0.145, 0.145, 0.34, 10), redMat);
      leftArm.position.set(-0.42, -0.16, 0);
      magnet.add(leftArm);

      const rightArm = new T.Mesh(new T.CylinderGeometry(0.145, 0.145, 0.34, 10), redMat);
      rightArm.position.set(0.42, -0.16, 0);
      magnet.add(rightArm);

      const leftTip = new T.Mesh(tipGeo, silverMat);
      leftTip.position.set(-0.42, -0.38, 0);
      magnet.add(leftTip);

      const rightTip = new T.Mesh(tipGeo, silverMat);
      rightTip.position.set(0.42, -0.38, 0);
      magnet.add(rightTip);

      magnet.rotation.z = 0.28;
      magnet.position.y = 0.12;
      spin.add(magnet);
    } else if (type === "shield") {
      const orb = new T.Mesh(orbGeo, shieldCoreMat);
      spin.add(orb);

      const crystal = new T.Mesh(crystalGeo, shieldInnerMat);
      spin.add(crystal);

      ring2 = new T.Mesh(shieldBandGeo, shieldRingMat);
      ring2.rotation.x = Math.PI * 0.35;
      root.add(ring2);
    } else {
      // Golden winged rocket/glider emblem.
      const glider = new T.Group();
      const body = new T.Mesh(bodyGeo, goldMat);
      glider.add(body);

      const wings = new T.Mesh(wingGeo, wingTrimMat);
      wings.position.set(0, 0, 0.08);
      glider.add(wings);

      const tail = new T.Mesh(tailGeo, goldMat);
      tail.position.set(0, 0.02, 0.42);
      glider.add(tail);

      const fin = new T.Mesh(finGeo, wingTrimMat);
      fin.position.set(0, 0.18, 0.4);
      glider.add(fin);

      const jet = new T.Mesh(engineGeo, shieldInnerMat);
      jet.position.set(0, 0, 0.56);
      glider.add(jet);

      glider.rotation.x = -0.32;
      spin.add(glider);
    }

    root.visible = false;
    return { type, root, spin, ring, ring2, glow, beacon, active: false, s: 0, lat: 0, phase: 0 };
  }

  return createMesh;
}

export function createPowerups(scene) {
  const build = buildAssets();
  const pool = [];
  for (const type of TYPES) {
    for (let i = 0; i < POOL_PER_TYPE; i++) {
      const item = build(type);
      scene.add(item.root);
      pool.push(item);
    }
  }

  let rng = createRng(1);
  let bag = [];
  let nextS = FIRST_S;

  function nextType() {
    if (!bag.length) {
      bag = TYPES.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = bag[i];
        bag[i] = bag[j];
        bag[j] = tmp;
      }
    }
    return bag.pop();
  }

  function acquire(type) {
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active && pool[i].type === type) return pool[i];
    }
    return null;
  }

  function spawnAt(sPos) {
    const type = nextType();
    const slot = acquire(type);
    if (!slot) return false;
    const useAlt = wide(sPos) > 0.45 && rng() < 0.35;
    const rawLat = useAlt ? alt(sPos) : path(sPos, rng() < 0.5 ? -1 : 1);
    const lim = Math.max(1.2, edge(sPos) - 1.5);
    slot.lat = Math.max(-lim, Math.min(lim, rawLat));
    slot.s = sPos;
    slot.phase = rng() * Math.PI * 2;
    slot.active = true;
    slot.root.visible = true;
    return true;
  }

  function reset(seed = 1) {
    rng = createRng(seed);
    bag = [];
    nextS = FIRST_S + rng() * 14;
    for (let i = 0; i < pool.length; i++) {
      pool[i].active = false;
      pool[i].root.visible = false;
    }
  }

  function update(dt, s, x, h, t, menu) {
    void dt;
    void x;
    void h;
    if (menu) {
      for (let i = 0; i < pool.length; i++) {
        pool[i].root.visible = false;
      }
      return;
    }

    // Recycle behind the player.
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (p.active && s - p.s > RECYCLE_BEHIND) {
        p.active = false;
        p.root.visible = false;
      }
    }

    // Spawn ahead deterministically.
    while (nextS < s + SPAWN_AHEAD) {
      if (!spawnAt(nextS)) break;
      nextS += MIN_GAP + rng() * (MAX_GAP - MIN_GAP);
    }

    const rNow = road(s);
    const gNow = grade(s);
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.root.visible = true;
      const groundY = grade(p.s) - gNow + bank(p.s, p.lat);
      const bob = Math.sin(t * 2.9 + p.phase) * 0.22;
      const floatH = 1.1 + bob;
      p.root.position.set(
        road(p.s) - rNow + p.lat,
        groundY + floatH,
        s - p.s,
      );
      p.beacon.position.set(0, -floatH + 0.08, 0);

      const pulse = 1 + 0.14 * Math.sin(t * 5.2 + p.phase);
      p.spin.rotation.y = t * (p.type === "glider" ? 2.1 : 2.6) + p.phase;
      p.spin.rotation.z =
        p.type === "magnet" ? 0.22 * Math.sin(t * 3.4 + p.phase) : 0;
      p.ring.rotation.x = Math.sin(t * 1.8 + p.phase) * 0.45 + 0.4;
      p.ring.rotation.y = -t * 2.2 + p.phase;
      p.ring.scale.setScalar(pulse);
      if (p.ring2) {
        p.ring2.rotation.y = t * 3.1 - p.phase;
        p.ring2.rotation.z = Math.cos(t * 2.4 + p.phase) * 0.5;
        p.ring2.scale.setScalar(0.96 + 0.1 * Math.cos(t * 4.5 + p.phase));
      }
      p.glow.scale.setScalar(2.25 + 0.35 * Math.sin(t * 4.6 + p.phase));
    }
  }

  function checkPickup(s, x, h) {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      if (
        Math.abs(p.s - s) < 2.2 &&
        Math.abs(p.lat - x) < 1.85 &&
        h < 3.4
      ) {
        p.active = false;
        p.root.visible = false;
        return p.type;
      }
    }
    return null;
  }

  return {
    reset,
    update,
    checkPickup,
  };
}
