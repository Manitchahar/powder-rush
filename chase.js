import { MathUtils } from "three";
import { bank, blend, grade, road } from "./terrain.js";

// The camera follows the long shapes of the course. The tube rides the
// smaller crests, while individual wavelets live entirely in the material.
export function createChase(camera, sky) {
  const { clamp, lerp } = MathUtils;
  const offset = [],
    velocity = [];
  let lastS = -Infinity;
  function reset() {
    lastS = -Infinity;
  }
  function update(
    s,
    x,
    t,
    dt,
    intro,
    height,
    speed,
    crash,
    glide = 0,
    fever = 0,
  ) {
    const snap = !intro || Math.abs(s - lastS) > 4 || dt === 0;
    lastS = s;
    // Exact critically damped step for a constant target over this frame.
    // Rate is in seconds^-1, independent of the refresh rate.
    function track(id, target, rate) {
      if (snap) {
        velocity[id] = 0;
        return (offset[id] = target);
      }
      const delta = offset[id] - target;
      const c = velocity[id] + rate * delta;
      const e = Math.exp(-rate * dt);
      velocity[id] = (velocity[id] - c * rate * dt) * e;
      return (offset[id] = target + (delta + c * dt) * e);
    }
    const tall = clamp((1.12 - camera.aspect) * 1.6, 0, 1);
    const water = blend(s, 2);
    const run = 7.05 + tall * 1.55;
    const tangent = Math.atan((road(s + 19) - road(s - 7)) / 26);
    const heading = track(0, tangent * (0.72 + 0.13 * tall), 12);
    const rise = (grade(s + 16) - grade(s - 10)) / 26;
    const slope = track(
      1,
      clamp(rise * 0.245, -0.145, 0.078) * (1 - 0.67 * water),
      10,
    );
    const floor = bank(s, x) * (1 - water);
    const lift = track(2, floor, 19);
    const air = track(3, height, water > 0.5 ? 10 : 14);
    const close = 5.3 + tall * 0.16;
    const sway = 0.12 * Math.sin(t * 0.47);
    // A small amount of lateral slack lets the player carve inside the
    // frame without pulling the whole world left and right on key taps.
    const followX = track(4, x, 19 + 9 * tall);
    const aim = heading + followX * (0.012 - 0.005 * tall);
    const cx = followX * 0.96 - run * Math.tan(heading);
    const cz = run + crash * 1.18;
    const rear = s - run;
    const rearX = cx + road(s) - road(rear);
    const behind = grade(rear) - grade(s) + bank(rear, rearX);
    const base = 4.17 + 0.72 * tall + lift + air * 0.56;
    const extra = track(5, Math.max(0, behind + 1.98 - base), 22);
    const cy = base + Math.max(extra, behind + 0.82 - base);
    camera.position.set(
      lerp(sway, cx, intro),
      lerp(1.42, cy, intro),
      lerp(close, cz, intro),
    );
    camera.rotation.set(
      lerp(
        -0.049,
        -0.243 - 0.046 * tall + slope - Math.atan(extra / run) + air * 0.001,
        intro,
      ),
      lerp(sway / close, -aim, intro),
      0,
      "YXZ",
    );
    camera.fov = lerp(
      49 + tall * 5,
      track(
        6,
        58.4 + tall * 9 + speed * 0.15 + air * 0.48 + glide * 3.4 + fever * 2.0,
        water > 0.5 ? 5.4 : 7,
      ),
      intro,
    );
    camera.updateProjectionMatrix();
    const w = clamp(camera.aspect * 0.586, 0.31, 0.995);
    sky.repeat.set(w, 1.32 + 0.12 * intro);
    sky.offset.set(
      (1 - w) * (0.5 - camera.rotation.y * 0.69),
      -0.406 - 0.309 * intro + intro * (slope * 0.42 - air * 0.007),
    );
  }
  return { update, reset };
}
