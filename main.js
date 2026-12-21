import * as T from "three";
import {
  adventure, chapter,
  edge,
  bank as terrainHeight,
  tilt,
  path,
  blend,
  local,
  step as stride,
  splits,
  plunge,
  alt,
  wide,
  drops,
  select,
  names,
} from "./terrain.js";
import { createJourney } from "./journey.js";
import { allNames, titles, powers } from "./routes.js";
import { createRider } from "./rider.js";
import { createWorld, road, grade, slope, zone, span } from "./world.js";
import { effects } from "./effects.js";
import { atmosphere } from "./sky.js";
import { createFestival } from "./festival.js";
import { createFauna } from "./fauna.js";
import { createDolphins } from "./dolphins.js";
import { createExpress } from "./express.js";
import { readChallenge, createCard } from "./challenge.js";
import { createCollection } from "./collection.js";
import { createChase } from "./chase.js";
import { createWildlife } from "./wildlife.js";
import { createSound } from "./sound.js";
import { createReplay } from "./replay.js";
import { createMissions } from "./missions.js";
import { createPostFX } from "./postfx.js";
import { createPowerups } from "./powerups.js";
import { createRivals } from "./rivals.js";
const $ = (id) => document.getElementById(id),
  clamp = T.MathUtils.clamp,
  mix = T.MathUtils.lerp,
  smooth = (x) => T.MathUtils.smoothstep(x, 0, 1);
const canvas = $("view");
function createRenderer() {
  try {
    return new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch (err) {
    $("loading").textContent =
      "Powder Rush needs WebGL 2. Try a browser with hardware acceleration enabled.";
    throw err;
  }
}
const renderer = createRenderer();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(55, 1, 0.16, 640);
const sky = new T.TextureLoader().load(SKY);
sky.colorSpace = T.SRGBColorSpace;
const skyUpdate = atmosphere(scene, sky);
scene.fog = new T.FogExp2(0xc5e7ff, 0.0066);
const sun = new T.DirectionalLight(0xfff2da, 2.28);
sun.position.set(-11, 15, 6);
sun.target.position.set(0, 0, -8);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {
  left: -20,
  right: 20,
  bottom: -20,
  top: 20,
  near: 0.5,
  far: 64,
});
const isCoarse = matchMedia("(pointer: coarse)").matches;
const shadowSize = isCoarse ? 512 : 1024;
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.normalBias = 0.021;
sun.shadow.bias = -0.00018;
sun.shadow.radius = 2;
const rim = new T.DirectionalLight(0xc6e9ff, 0.94);
rim.position.set(3, 4, -6);
const fill = new T.HemisphereLight(0xe6f1ff, 0xb8ceff, 1.66);
scene.add(sun, sun.target, rim, fill);
const pivot = new T.Vector3();
const C_SUN_BASE = new T.Color(0xfff2da),
  C_SUN_DUSK = new T.Color(0xffbe94),
  C_SUN_NIGHT = new T.Color(0x88acff),
  C_SUN_EMBER = new T.Color(0xff9a66),
  C_SUN_BLOOM = new T.Color(0xb9a4ff),
  C_GND_BASE = new T.Color(0xb8ceff),
  C_GND_EMBER = new T.Color(0xff5a1c),
  C_GND_BLOOM = new T.Color(0x35e0c8),
  C_RIM_BASE = new T.Color(0xc6e9ff),
  C_RIM_EMBER = new T.Color(0xff7a30),
  C_RIM_BLOOM = new T.Color(0xff7ae6),
  C_FOG_BASE = new T.Color(0xc5e7ff),
  C_FOG_DUSK = new T.Color(0xffdae1),
  C_FOG_NIGHT = new T.Color(0x4b6198),
  C_FOG_HOT = new T.Color(0xffc37e),
  C_FOG_WET = new T.Color(0x91e8ff),
  C_FOG_EMBER = new T.Color(0x7a2a1c),
  C_FOG_BLOOM = new T.Color(0x2c4f86);
const warmObject = (obj) => {
  if (!obj || (TEST && window.skipDraw)) return;
  try {
    if (typeof renderer.compileAsync === "function") {
      renderer.compileAsync(obj, camera, scene).catch(() => {});
    } else {
      renderer.compile(obj, camera, scene);
    }
  } catch {}
};
const classic = new T.Group(),
  journey = createJourney(scene, { warm: warmObject, isCoarse });
classic.fog = scene.fog;
scene.add(classic);
// The opening farm doesn't need any classic slope geometry, riders or crowds.
let world, wildlife, festival, fauna, dolphins, express, powerups, rivals;
function loadClassic(){
  if(world)return;
  world=createWorld(classic,sky);
  wildlife=createWildlife(classic);
  festival=createFestival(classic);
  fauna=createFauna(classic);
  dolphins=createDolphins(classic);
  express=createExpress(classic);
  powerups=createPowerups(classic);
  rivals=createRivals(classic);
}
const rider = createRider(),
  fx = effects(scene),
  chase = createChase(camera, sky),

  card = createCard(canvas),
  sound = createSound(),
  replay = createReplay(canvas),
  bloomParam = new URLSearchParams(location.search).get("bloom"),
  postfx = createPostFX(renderer, scene, camera, bloomParam === "1" || (!TEST && bloomParam !== "0"));
scene.add(rider.group);
let scale = 1,
  scaleHold = 0;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  const maxPixels = isCoarse ? 1050000 : 1650000;
  const dpr =
    Math.min(
      devicePixelRatio || 1,
      1.5,
      Math.sqrt(maxPixels / Math.max(1, innerWidth * innerHeight)),
    ) * scale;
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  postfx.resize(innerWidth, innerHeight, dpr);
}
addEventListener("resize", resize);
resize();
function read(key) {
  try {
    return Number(localStorage.getItem("pr-" + key)) || 0;
  } catch {
    return 0;
  }
}
function save(key, val) {
  try {
    localStorage.setItem("pr-" + key, String(val));
  } catch {}
}
const dirtySaves = new Map();
let lastSaveFlush = 0;
function queueSave(key, val) {
  dirtySaves.set(key, val);
}
function flushSaves(force = false) {
  if (!dirtySaves.size) return;
  const now = performance.now();
  if (!force && now - lastSaveFlush < 3000) return;
  lastSaveFlush = now;
  for (const [key, val] of dirtySaves) save(key, val);
  dirtySaves.clear();
}
function saveImmediate(key, val) {
  flushSaves(true);
  save(key, val);
}
let best = read("best"),
  bank = read("coins"),
  muted = !!read("mute");
const missions = createMissions(read, save);
function mute(v) {
  muted = v;
  sound.mute(v);
  save("mute", +v);
  $("waves").setAttribute(
    "d",
    muted ? "M16 9l6 6m-6 0 6-6" : "M16 8q4 4 0 8M19 4q7 8 0 16",
  );
  $("audio").title = muted ? "Turn sound on" : "Mute";
}
mute(muted);
const keys = new Set();
let state = "menu",
  t = 0,
  elapsed = 0,
  s = 0,
  x = 0,
  vx = 0,
  h = 0,
  vy = 0,
  speed = 0,
  coins = 0,
  boost = 0,
  banner = 0,
  crash = 0,
  flip = 0,
  drive = 0,
  carve = 0,
  drag = null,
  jumpBuffer = 0,
  rampHeight = 0,
  record = false,
  swipeCooldown = 0,
  trickSpin = 0,
  trickActive = false,
  trickClean = false,
  trickTurns = 0,
  tricks = 0,
  maxCombo = 1,
  combo = 1,
  comboTimer = 0,
  fever = false,
  wallCharge = 0,
  wallTick = 0,
  hitstop = 0,
  rushGuard = 0,
  popupTime = 0,
  popupLast = "",
  dailyMode = false,
  missionDist = 0,
  missionDirty = false,
  magnetTime = 0,
  shieldActive = false,
  gliderTime = 0,
  glideBlend = 0,
  feverBlend = 0,
  overtakes = 0,
  biomeWeights = { night: 0, ember: 0, bloom: 0, hot: 0, wet: 0 };
const challenge = readChallenge();
if (challenge?.daily) dailyMode = true;
let startZone = challenge?.daily
    ? missions.dailyInfo().zone
    : (challenge?.zone ?? (location.hash==="#classic"?0:/^#place=([0-9]|[12][0-9]|3[01])$/.test(location.hash)?Number(location.hash.slice(7)):7)),
  seed,
  toastTime = 0,
  aimBeaten = false,
  closeCalls = 0;
const collection = createCollection(rider, read, saveImmediate, () => bank, mode, sound);
function trackMission(event, value = 1) {
  const done = missions.track(event, value, adventure);
  if (!done.length) return;
  for (const m of done) {
    bank += m.reward;
    queueSave("coins", bank);
    collection.reward();
    sound.fx("goal");
    notifyRun(m.label.toUpperCase() + " +" + m.reward);
  }
}
function renderMissions(listEl) {
  if (!listEl) return;
  const items = missions.active(adventure);
  listEl.innerHTML = "";
  let doneCount = 0;
  for (const m of items) {
    if (m.done) doneCount++;
    const row = document.createElement("div");
    row.className = "ms-row" + (m.done ? " done" : "");
    const top = document.createElement("div");
    top.className = "ms-top";
    const lbl = document.createElement("span");
    lbl.textContent =
      m.label + " (" + Math.min(m.progress, m.target) + "/" + m.target + ")";
    const rw = document.createElement("span");
    rw.textContent = m.done ? "DONE" : "+" + m.reward;
    top.append(lbl, rw);
    const bar = document.createElement("div");
    bar.className = "ms-bar";
    const fillEl = document.createElement("b");
    fillEl.style.transform =
      "scaleX(" + clamp(m.progress / Math.max(1, m.target), 0, 1) + ")";
    bar.append(fillEl);
    row.append(top, bar);
    listEl.append(row);
  }
  const countStr = doneCount + "/" + items.length;
  if ($("missions-badge")) $("missions-badge").textContent = countStr;
  if ($("missions-count")) $("missions-count").textContent = countStr;
}
function updateDailyUI() {
  const info = missions.dailyInfo();
  const btn = $("daily-btn");
  if (btn) {
    btn.classList.toggle("active", dailyMode);
    btn.setAttribute("aria-pressed", String(dailyMode));
  }
  if ($("daily-best")) $("daily-best").textContent = info.best + " m";
}
function notifyRun(str) {
  $("toast").textContent = str;
  toastTime = 1.7;
}
function popup(str, gold = false) {
  const el = $("popup");
  if (!el) return;
  el.textContent = str;
  el.classList.toggle("gold", gold);
  el.classList.add("show");
  popupLast = str;
  popupTime = 1.15;
}
function addCombo(label, inc = 1, pop = true) {
  const wasFever = fever;
  combo = Math.min(5, combo + inc);
  maxCombo = Math.max(maxCombo, combo);
  comboTimer = 5.5;
  fever = combo >= 4;
  const badge = $("combo");
  if (badge) {
    badge.classList.remove("pop");
    void badge.offsetWidth;
    badge.classList.add("pop");
    setTimeout(() => badge.classList.remove("pop"), 160);
  }
  if (!wasFever && fever) {
    sound.fx("fever");
    popup("FEVER ×" + combo + "!", true);
  } else if (pop && label) {
    popup(label + (combo > 1 ? " ×" + combo : ""), fever);
  }
  trackMission("combo", combo);
}
function resetCombo() {
  combo = 1;
  comboTimer = 0;
  fever = false;
}
function holdJumpInput() {
  return (
    keys.has("Space") ||
    keys.has("ArrowUp") ||
    keys.has("KeyW") ||
    Boolean(drag?.holdingJump)
  );
}
function flying(){
 return adventure && (journey.mode!=="" || [0,1,2].includes(journey.power));
}
function triggerDive() {
  if(flying())return;
  if (state !== "play") return;
  if (gliderTime > 0) gliderTime = 0;
  if (h > 0.25 && vy > -16.5) {
    if (trickActive && trickSpin >= Math.PI * 1.65) {
      trickClean = true;
    }
    vy = Math.min(vy, -17);
    sound.fx("dive");
    fx.spray(s, x, h, 14);
  }
}
const tones = [
    "#8fd0ff",
    "#ffb347",
    "#2fe3e0",
    "#ff8d6b",
    "#a48bff",
    "#ff5a1f",
    "#ff6be0",
  ],
  stops = names.map(() => {
    const i = document.createElement("i"),
      b = document.createElement("b");
    i.append(b);
    $("track").append(i);
    return b;
  });
function pick(n, keepDaily = false) {
  if (state !== "menu") return;
  if (!keepDaily) dailyMode = false;
  startZone = (n + allNames.length) % allNames.length;
  select(startZone);
  classic.visible=!adventure;
  hud.run=hud.left=undefined;
  stops.forEach((b,i)=>{b.parentNode.hidden=adventure&&i!==0;});
  $("location").textContent = allNames[startZone];
  const showChallenge =
    challenge && (dailyMode ? challenge.daily : !challenge.daily && challenge.zone === startZone);
  $("challenge").hidden = !showChallenge;
  if (showChallenge)
    $("challenge").textContent =
      (challenge.daily ? "DAILY " : "BEAT ") + challenge.score + " m";
  updateDailyUI();
  reset();
}
function cycle(dir){
  const base=adventure?7:0, total=adventure?titles.length:names.length;
  pick(base+(startZone-base+dir+total)%total);
}
$("back").onclick = () => cycle(-1);
$("next").onclick = () => cycle(1);
let beforeDaily=7;
$("daily-btn").onclick = () => {
  if (state !== "menu") return;
  sound.unlock();
  sound.fx("click");
  if(!dailyMode)beforeDaily=startZone;
  dailyMode = !dailyMode;
  const info = missions.dailyInfo();
  pick(dailyMode ? info.zone : beforeDaily, dailyMode);
};
$("missions-btn").onclick = () => {
  const box = $("missions-box");
  const open = box.hidden;
  box.hidden = !open;
  $("missions-btn").setAttribute("aria-expanded", String(open));
  if (open) renderMissions($("missions-list"));
};
function hud() {
  const menu = state === "menu" || state === "help" || state === "outfits";
  $("label").textContent = menu ? "BEST" : "DISTANCE";
  $("distance").textContent = (menu ? best : Math.floor(s)) + " m";
  $("coins").textContent = menu ? bank : coins;
  $("charge").hidden = state !== "play";
  $("combo").hidden = state !== "play" || combo <= 1;
  $("powerups").hidden = state !== "play";
  document.body.classList.toggle("fever", state === "play" && fever);
  if (menu) return;
  $("charge").classList.toggle("active", adventure?rushGuard>0:boost>0);
  $("charge-bar").style.transform =
    "scaleX(" + (boost > 0 ? Math.min(1,boost / (adventure?1.55:3.2)) : (coins % 10) / 10) + ")";
  const comboEl = $("combo");
  comboEl.classList.toggle("show", combo > 1);
  comboEl.classList.toggle("fever", fever);
  $("combo-val").textContent = "×" + combo;
  $("combo-tag").hidden = !fever;
  $("combo-bar").style.transform =
    "scaleX(" + clamp(comboTimer / 5.5, 0, 1) + ")";
  $("pu-magnet").hidden = magnetTime <= 0;
  if (magnetTime > 0)
    $("pu-magnet-bar").style.transform =
      "scaleX(" + clamp(magnetTime / 8, 0, 1) + ")";
  $("pu-shield").hidden = !shieldActive;
  $("pu-glider").hidden = gliderTime <= 0;
  if (gliderTime > 0)
    $("pu-glider-bar").style.transform =
      "scaleX(" + clamp(gliderTime / 4.5, 0, 1) + ")";
  if(adventure){
    const d=stride(s);
    $("route").style.opacity=1;
    $("here").textContent=titles[journey.id];
    const bar=stops[0];
    bar.parentNode.style.setProperty("--tone","#45efcf");
    bar.parentNode.classList.add("on");
    bar.style.transform="scaleX("+d/chapter+")";
    $("next-up").textContent=flying()
      ?(isCoarse?"Drag up to rise · down to dive":"Hold ↑ to rise · ↓ to dive")
      :titles[journey.nextId]+" in "+Math.ceil(chapter-d)+" m";
    $("legend").hidden=journey.power<0;
    if(journey.power>=0){
      $("legend-name").textContent=powers[journey.power];
      $("legend-bar").style.transform="scaleX("+journey.life+")";
    }
    return;
  }
  $("legend").hidden=true;
  const crossing =
    zone(s) === 0
      ? Math.min(Math.abs(local(s) - 55), Math.abs(local(s) - 447))
      : zone(s) === 2
        ? Math.min(Math.abs(stride(s) - 20), Math.abs(stride(s) - 150))
        : 100;
  $("route").style.opacity = smooth((crossing - 15) / 12);
  // The route bar fills one world at a time, then starts the next lap.
  const run = Math.floor(s / span),
    left = Math.ceil(span - local(s)),
    now = run % names.length;
  if (hud.run !== run || hud.from !== startZone) {
    hud.run = run;
    hud.from = startZone;
    $("here").textContent = names[zone(s)];
    hud.next = names[zone(s + span)];
    stops.forEach((b, i) => {
      b.parentNode.style.setProperty(
        "--tone",
        tones[(startZone + i) % names.length],
      );
      b.parentNode.classList.toggle("on", i === now);
      b.style.transform = "scaleX(" + +(i < now) + ")";
    });
  }
  stops[now].style.transform = "scaleX(" + local(s) / span + ")";
  if (hud.left !== left) {
    hud.left = left;
    $("next-up").textContent = hud.next + " in " + left + " m";
  }
}
function mode(next) {
  state = next;
  keys.clear();
  drag = null;
  jumpBuffer = 0;
  $("menu").hidden = next !== "menu";
  $("pause").hidden = next !== "play";
  $("route").hidden = next !== "play";
  $("closet").hidden = next !== "outfits";
  $("run-actions").hidden = next !== "over";
  if ($("over-missions")) $("over-missions").hidden = next !== "over";
  $("link-text").hidden = true;
  $("toast").hidden = next !== "play";
  $("combo").hidden = next !== "play" || combo <= 1;
  $("powerups").hidden = next !== "play";
  if (next !== "play") {
    flushSaves(true);
    document.body.classList.remove("fever");
    $("popup")?.classList.remove("show");
  }
  $("help").hidden = next !== "menu";
  const modal = ["paused", "over", "help"].includes(next);
  $("blur").style.display = $("panel").style.display = modal ? "block" : "none";
  $("banner").hidden = next !== "play";
  hud();
}
function panel(which, title, info, button) {
  mode(which);
  sound.update(0, 0, false);
  $("heading").textContent = title;
  $("details").innerHTML = info;
  $("continue").textContent = button;
  $("home").hidden = which === "help";
}
function flash(str) {
  $("banner").textContent = str;
  banner = 1.42;
}
function reset() {
  s =
    x =
    vx =
    h =
    vy =
    speed =
    coins =
    elapsed =
    boost =
    banner =
    crash =
    flip =
    carve =
    drive =
    rampHeight =
      0;
  record = false;
  chase.reset();
  if(!adventure){
  loadClassic();
  wildlife.reset();
  festival.reset();
  fauna.reset();
  dolphins.reset();
  express.reset();
  }
  card.reset();
  toastTime = 0;
  closeCalls = 0;
  aimBeaten = false;
  swipeCooldown = 0;
  trickSpin = 0;
  trickActive = false;
  trickClean = false;
  trickTurns = 0;
  tricks = 0;
  maxCombo = 1;
  wallCharge = 0;
  wallTick = 0;
  hitstop = 0;
  popupTime = rushGuard = 0;
  resetCombo();
  $("popup")?.classList.remove("show");
  if ($("missions-box")) $("missions-box").hidden = true;
  if ($("missions-btn")) $("missions-btn").setAttribute("aria-expanded", "false");
  if (missionDirty) {
    missions.rotateCompleted();
    missionDirty = false;
  }
  missions.resetRun();
  missionDist = 0;
  magnetTime = 0;
  shieldActive = false;
  gliderTime = 0;
  glideBlend = 0;
  feverBlend = 0;
  overtakes = 0;
  replay.reset();
  const daily = missions.dailyInfo();
  const isChal = Boolean(
    challenge &&
      (dailyMode
        ? challenge.daily
        : !challenge.daily && challenge.zone === startZone),
  );
  const targetScore = isChal
    ? challenge.score
    : dailyMode
      ? daily.best
      : best;
  seed = dailyMode
    ? daily.seed
    : challenge?.zone === startZone && !challenge.daily
      ? challenge.seed
      : Math.floor(Math.random() * 1e8);
  journey.reset(adventure?startZone-7:-1,seed);
  if(!adventure){world.reset(seed);world.update(s,t);}
  $("legend").hidden=true;

  if(!adventure){powerups.reset(seed);rivals.reset(targetScore, isChal);}
  fx.clear();
  updateDailyUI();
}
function start() {
  sound.unlock();
  sound.fx("start");
  if (state !== "menu") reset();
  scaleHold = 1.2;
  mode("play");
  if(adventure && journey.mode)flash(journey.mode==="sea"?"DIVE IN":"TAKE FLIGHT");
  if (!(TEST && window.skipDraw)) replay.start();
}
function pause() {
  if (state === "play") {
    flushSaves(true);
    panel(
      "paused",
      "PAUSED",
      Math.floor(s) +
        " m &nbsp; • &nbsp; " +
        coins +
        " coins<br>Best distance &nbsp; <strong>" +
        best +
        " m</strong>",
      "RESUME",
    );
  } else if (state === "paused") {
    scaleHold = 1.0;
    mode("play");
  }
}
function fail() {
  flushSaves(true);
  mode("crash");
  sound.fx("crash");
  fx.spray(s, x, 0.5, 82);
  replay.stop();

  const score = Math.floor(s);
  record = score > best;
  best = Math.max(best, score);
  save("best", best);
  if (dailyMode) {
    missions.dailyInfo().saveBest(score);
    updateDailyUI();
  }
}
function gameover() {
  flushSaves(true);
  const daily = missions.dailyInfo();
  card.finish(s, coins, startZone, seed, {
    closeCalls,
    tricks,
    maxCombo,
    daily: dailyMode,
    date: daily.dateStr,
    replay,
  });
  missionDirty = missions.active(adventure).some((m) => m.done);
  const om = $("over-missions");
  if (om) {
    om.hidden = false;
    renderMissions(om);
  }
  if (record) sound.fx("record");
  panel(
    "over",
    aimBeaten ? "YOU BEAT IT!" : record ? "NEW BEST!" : "WIPEOUT!",
    "<strong>" +
      Math.floor(s) +
      " m</strong> &nbsp; • &nbsp; " +
      coins +
      " coins" +
      (tricks ? " &nbsp; • &nbsp; " + tricks + " tricks" : "") +
      (maxCombo > 1 ? " &nbsp; • &nbsp; ×" + maxCombo + " max" : "") +
      (closeCalls ? " &nbsp; • &nbsp; " + closeCalls + " close calls" : "") +
      "<br>Best distance &nbsp; " +
      best +
      " m",
    "RETRY",
  );
}
$("play").onclick = start;
$("home").onclick = () => {
  sound.fx("click");
  reset();
  mode("menu");
};
$("pause").onclick = pause;
$("continue").onclick = () => {
  if (state === "help") mode("menu");
  else if (state === "paused") pause();
  else if (state === "over") start();
};
$("help").onclick = () =>
  panel(
    "help",
    "HOW TO PLAY",
    adventure?"<strong>Steer</strong> with ← →, A / D or drag. Jump with Space or swipe up.<br><br>Follow the coins through an endless journey of worlds.<br><br>In water and sky, hold ↑ to rise and ↓ to dive, or drag vertically. Fly through rings and grab glowing relics.": 
    "<strong>Steer</strong> with ← →, A / D or drag.<br><strong>Jump</strong> with Space or swipe up. <strong>Hold</strong> in mid-air to flip!<br><strong>Fast-dive</strong> with ↓ / S or swipe down.<br><br>At a fork, go <strong>left to launch</strong> or <strong>right for coins</strong>. Ride waves, carve Aurora walls, and chain tricks &amp; close calls for <strong>FEVER ×4+</strong>.<br><br>Every <strong>10 coins</strong> gives Rush speed and protection. Collect coins to unlock <strong>Outfits</strong>.",
    "GOT IT",
  );
$("audio").onclick = () => {
  sound.unlock();
  mute(!muted);
  sound.fx("click");
};
$("full").hidden = !document.fullscreenEnabled;
$("full").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    $("full").hidden = true;
  }
};
function clear() {
  flushSaves(true);
  keys.clear();
  drag = null;
  if (state === "play") pause();
}
addEventListener("blur", clear);
addEventListener("pagehide", () => flushSaves(true));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) clear();
  sound.mute(document.hidden || muted);
});
addEventListener("keydown", (e) => {
  if($("atlas").open)return;
  const k = e.code;
  if (state === "menu" && ["ArrowLeft", "ArrowRight"].includes(k) && !e.repeat)
    cycle(k === "ArrowRight" ? 1 : -1);
  if (k === "Tab" || (k === "Enter" && e.target.tagName === "BUTTON")) return;
  if (["Space", "ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown"].includes(k))
    e.preventDefault();
  if (e.repeat) return;
  if (state === "outfits") return collection.key(k);
  keys.add(k);
  if (k === "KeyM") $("audio").click();
  if (k === "Escape" || k === "KeyP") {
    if (state === "help") mode("menu");
    else pause();
  }
  if (k === "Space" || k === "Enter") {
    if (state === "menu" || state === "over") start();
    else if (state === "paused" || state === "help") $("continue").click();
    else if (state === "play") jumpBuffer = 0.16;
  } else if (k === "ArrowUp" || k === "KeyW") jumpBuffer = 0.16;
  else if (k === "ArrowDown" || k === "KeyS") triggerDive();
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (
    ["Space", "ArrowUp", "KeyW"].includes(e.code) &&
    trickActive &&
    !holdJumpInput()
  ) {
    if (trickSpin >= Math.PI * 1.65) trickClean = true;
    trickActive = false;
  }
});
canvas.onpointerdown = (e) => {
  if (state !== "play") return;
  if (drag) {
    // Second-finger tap jumps while the first thumb steers.
    if (e.pointerId !== drag.id) jumpBuffer = 0.17;
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    target: x,
    base: x,
    holdingJump: false,
  };
};
canvas.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  drag.target = clamp(
    drag.base +
      ((e.clientX - drag.x) * 2.65 * edge(s)) /
        Math.min(innerWidth * 0.78, innerHeight * 0.94),
    -edge(s),
    edge(s),
  );
  const dy = drag.y - e.clientY;
  if(flying()){
    if(Math.abs(dy)>8){drag.altitude=clamp((drag.altitude??h)+dy*9/innerHeight,.15,4.85);drag.y=e.clientY;}
    return;
  }
  if (dy > 36 && swipeCooldown <= 0) {
    jumpBuffer = 0.17;
    drag.y = e.clientY;
    drag.holdingJump = true;
    swipeCooldown = 0.28;
  } else if (dy < -38 && swipeCooldown <= 0) {
    triggerDive();
    drag.y = e.clientY;
    drag.holdingJump = false;
    swipeCooldown = 0.28;
  } else if (drag.holdingJump && dy < -18) {
    if (trickActive && trickSpin >= Math.PI * 1.65) trickClean = true;
    drag.holdingJump = false;
    trickActive = false;
  }
};
const endPointer = (e) => {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  if (trickActive && trickSpin >= Math.PI * 1.65) trickClean = true;
  trickActive = false;
  drag = null;
};
canvas.onpointerup = endPointer;
canvas.onpointercancel = endPointer;
canvas.onlostpointercapture = () => {
  if (trickActive && trickSpin >= Math.PI * 1.65) trickClean = true;
  trickActive = false;
  drag = null;
};
function step(dt) {
  elapsed += dt;
  swipeCooldown = Math.max(0, swipeCooldown - dt);
  if (combo > 1) {
    comboTimer -= dt;
    if (comboTimer <= 0) resetCombo();
  }
  const prev = zone(s);
  const steer =
    +(keys.has("ArrowRight") || keys.has("KeyD")) -
    +(keys.has("ArrowLeft") || keys.has("KeyA"));
  const width = edge(s);
  const drift =
    prev === 2
      ? 2.46 * Math.sin(s * 0.14)
      : prev === 1 || prev === 4
        ? -3.4 * tilt(s, x)
        : 0;
  const desired = drag
    ? clamp((drag.target - x) * 15, -16, 16)
    : steer * (10.3 + (width - 4.52) * 0.95) + drift;
  vx = mix(vx, desired, 1 - Math.exp(-dt * 17));
  x = clamp(x + vx * dt, -width, width);
  if (Math.abs(x) >= width) vx = 0;
  // Aurora Rift: carving high on the ice halfpipe walls charges a smooth speed bonus.
  if (prev === 4 && Math.abs(x) > width * 0.72 && h < 0.5) {
    wallCharge = Math.min(4.5, wallCharge + dt * 5.2);
    wallTick += dt;
    if (wallTick > 0.75) {
      wallTick = 0;
      sound.fx("carve");
      fx.spray(s, x, 0.16, 10);
      if (wallCharge > 2.2) addCombo("WALL CARVE", 1, true);
    }
  } else {
    wallCharge = Math.max(0, wallCharge - dt * 3.8);
    wallTick = Math.max(0, wallTick - dt * 0.6);
  }
  boost = Math.max(0, boost - dt);
  rushGuard = Math.max(0,rushGuard-dt);
  magnetTime = Math.max(0, magnetTime - dt);
  gliderTime = Math.max(0, gliderTime - dt);
  glideBlend = mix(
    glideBlend,
    gliderTime > 0 ? 1 : 0,
    1 - Math.exp(-dt * (gliderTime > 0 ? 2.6 : 4.2)),
  );
  feverBlend = mix(feverBlend, fever ? 1 : 0, 1 - Math.exp(-dt * 2.4));
  drive += (smooth(boost) - drive) * (1 - Math.exp(-dt * 6));
  const feverMul = 1 + feverBlend * 0.15;
  speed =
    (15 +
      13 * (1 - Math.exp(-s / 920)) +
      drive * 8 +
      glideBlend * 4.5 +
      plunge(s) * 6 +
      wallCharge) *
    feverMul *
    smooth((elapsed - 0.35) / 1.3);
  if(adventure){
    const cruise=15+8*(1-Math.exp(-s/1180));
    const relic=journey.power;
    const surge=4*drive+feverBlend*2+(relic===7?3:relic===4?2:0);
    speed=(cruise+surge)*(relic===3?.66:1)*smooth((elapsed-.35)/1.3);
  }
  s += speed * dt;
  if(adventure){
    if(journey.advance(s,x,dt)){
      scaleHold = Math.max(scaleHold, 1.2);
      flash(titles[journey.id].toUpperCase());
      sound.fx("goal");
      if(drag)delete drag.altitude;
    }
    const localD=stride(s);
    const passed=at=>localD>=at && localD-speed*dt<at;
    if(journey.id===1){
      if(passed(13)||passed(50))sound.fx("clink");
      if(passed(146))sound.fx("whirlpool");
      if(passed(163))fx.burst(s,x,h+.35,0x77ddff,34);
    }
    if(journey.id===0&&passed(12))sound.fx("engine");
    if(journey.id===4&&passed(27))sound.fx("train");
    if(journey.id===3&&passed(194)){
      sound.fx("whirlpool");
      fx.burst(s,x,h+.4,0x81eaff,42);
      vy=5;
    }
    if(passed(120)){scaleHold = Math.max(scaleHold, 0.9);}
    const acquired=journey.take(s,x,h);
    if(acquired>=0){
      trackMission("powerup");
      // Keep the centre clear for the fork. The bottom badge shows the relic.
      if(acquired===1)magnetTime=5.5;
      sound.fx("powerup");
      fx.burst(s,x,h+.9,0xffba29,36);
      if(acquired===5||acquired===2)magnetTime=5.5;
      if(acquired===2)shieldActive=true;
      if(acquired===4||acquired===7)boost=1.55;
      if(acquired===3)shieldActive=true;
    }
    if(journey.power===4||journey.power===7){boost=Math.max(boost,1.1);rushGuard=.8;}
  }
  if (Math.floor(s) >= missionDist + 10) {
    missionDist = Math.floor(s);
    trackMission("distance", missionDist);
  }
  if (
    challenge?.zone === startZone &&
    !aimBeaten &&
    Math.floor(s) > challenge.score
  ) {
    aimBeaten = true;
    sound.fx("goal");
    notifyRun("CHALLENGE WON!");
  }
  if(!adventure){
  if (prev === 0) {
    for (const at of [47, 439])
      if (local(s) >= at && local(s) - speed * dt < at) sound.fx("train");
  }
  if (zone(s) !== prev) flash(names[zone(s)].toUpperCase());
  if (local(s) >= 262 && local(s) - speed * dt < 262) {
    flash(drops[prev]);
    sound.fx("boost");
  }
  if (splits(s) && stride(s) >= 53 && stride(s) - speed * dt < 53)
    flash("\u2196 AIR    |    GOLD \u2197");
  if (
    prev === 2 &&
    stride(s) >= 147 &&
    stride(s) - speed * dt < 147 &&
    h === 0
  ) {
    vy = 10.9;
    sound.fx("jump");
    fx.spray(s, x, 0.16, 42);
    flash("SURGE!");
    addCombo("SURGE", 1, false);
  }
  }
  if (!flying() && jumpBuffer > 0 && h <= 0 && elapsed > 0.48 && rampHeight === 0) {
    vy = 9.25;
    rider.bounce(-0.55);
    sound.fx("jump");
    jumpBuffer = 0;
    fx.spray(s, x, 0.1, 16);
  }
  jumpBuffer = Math.max(0, jumpBuffer - dt);
  if(flying()){
    const aim=(keys.has("KeyS")||keys.has("ArrowDown")) ? .17 : holdJumpInput()?4.85:drag?.altitude??(journey.mode?2.04:1.7);
    vy=mix(vy,clamp((aim-h)*4,-7,7),1-Math.exp(-dt*9));
    h=clamp(h+vy*dt,.1,5);
    trickSpin=flip=jumpBuffer=0;trickActive=false;
  }else if (gliderTime > 0) {
    const glideTarget = 3.6 + 0.32 * Math.sin(t * 2.4);
    vy = mix(vy, (glideTarget - h) * 3.8, 1 - Math.exp(-dt * 5.5));
    h = Math.max(0, h + vy * dt);
    flip = 0;
    trickSpin = 0;
    trickActive = false;
    jumpBuffer = 0;
  } else if (vy || h > 0) {
    // Ember Caldera thermal updrafts give floatier volcanic air.
    const gravity = prev === 5 ? 20 * 0.84 : 20;
    vy -= gravity * dt;
    h += vy * dt;
    if (h <= 0) {
      const doneSpin = trickSpin;
      const cleanAngle =
        Math.abs(Math.sin(doneSpin * 0.5)) < 0.58 || trickClean;
      const landedTurns = Math.floor((doneSpin + 0.55) / (Math.PI * 2));
      h = vy = flip = 0;
      trickSpin = 0;
      trickActive = false;
      trickClean = false;
      trickTurns = 0;
      if (drag) drag.holdingJump = false;
      rider.bounce(0.75);
      sound.fx("land");
      fx.spray(s, x, 0.12, 38);
      if (doneSpin >= Math.PI * 1.65 && cleanAngle) {
        const turns = Math.max(1, landedTurns);
        tricks += turns;
        boost = Math.max(boost, 1.6);
        sound.fx("trick");
        rider.bounce(-0.65);
        fx.burst(s, x, 0.65, 0xffdc48, 28);
        trackMission("trick", turns);
        addCombo(
          turns > 1 ? "DOUBLE FLIP" : "PERFECT FLIP",
          Math.min(2, turns),
          true,
        );
      }
    } else if (flip > 0) {
      flip = Math.min(1, flip + dt / 1.17);
    } else if (h > 0.45 && holdJumpInput()) {
      trickActive = true;
      trickSpin += dt * 7.2;
      const turns = Math.floor(trickSpin / (Math.PI * 2));
      if (turns > trickTurns) {
        trickTurns = turns;
        sound.fx("carve");
      }
    }
  }
  const picked = !adventure && powerups.checkPickup(s, x, h + rampHeight);
  if (picked) {
    sound.fx("powerup");
    trackMission("powerup", 1);
    rider.bounce(-0.55);
    if (picked === "magnet") {
      magnetTime = 8;
      fx.burst(s, x, h + 0.9, 0xff4c6a, 28);
      popup("MAGNET!", false);
    } else if (picked === "shield") {
      shieldActive = true;
      fx.burst(s, x, h + 0.9, 0x47f1ff, 28);
      popup("SHIELD!", false);
    } else if (picked === "glider") {
      gliderTime = 4.5;
      flip = 0;
      trickSpin = 0;
      trickActive = false;
      vy = Math.max(vy, 5.5);
      fx.burst(s, x, h + 0.9, 0xffdc48, 32);
      popup("GLIDER!", true);
    }
  }
  rampHeight = 0;
  for (let e of (adventure?journey.targets:world.nearby(s))) {
    let dz = e.s - s,
      dx = Math.abs(e.x - x);
    if (!e.o.visible) continue;
    if (e.type === "coin" && magnetTime > 0 && dz < 7 && dz > -3 && dx < 6.5) {
      const pull = 1 - Math.exp(-dt * 12);
      const nextX = mix(e.x, x, pull);
      const nextH = mix(e.h, h + rampHeight + 0.75, pull);
      e.o.position.x += nextX - e.x;
      e.o.position.y += nextH - e.h;
      e.x = nextX;
      e.h = nextH;
      dx = Math.abs(e.x - x);
    }
    if (dz > 2.1 || dz < -2.2) continue;
    if(e.type==="ring"){
      if(!e.passed&&dz<=0){
        e.passed=true;
        if(Math.hypot(dx,h+.78-e.h)<1.91){
          fx.burst(s,x,h+.7,0x51ffe9,20);
          sound.fx("coin");addCombo("RING ×"+journey.ring(),1,true);
        }
      }
    }else if (e.type === "glass") {
      if (dz < 0.8) {
        e.o.visible = false;
        fx.smash(e.s);
        if(adventure)sound.fx("clink");
        fx.burst(s, x, 1.2, 0x89ecff, 22);
        if (!TEST) hitstop = 0.04;
        trackMission("glass", 1);
        addCombo("GLASS SMASH", 1, true);
        sound.fx("boost");
      }
    } else if (e.type === "coin") {
      if (
        dx < (magnetTime > 0 ? 1.8 : 1.12) &&
        Math.abs(dz) < (magnetTime > 0 ? 1.35 : 0.79) &&
        Math.abs(h + rampHeight + 0.75 - e.h) < (magnetTime > 0 ? 2.4 : 1.16)
      ) {
        e.o.visible = false;
        coins++;
        bank += fever ? 2 : 1;
        queueSave("coins", bank);
        trackMission("coins", 1);
        const unlocked = collection.reward();
        if (unlocked) {
          notifyRun(unlocked.toUpperCase() + " UNLOCKED");
          sound.fx("goal");
        }
        sound.fx("coin");
        fx.spray(s, e.x, e.h, 13, true);
        if (coins % 10 === 0 && !(TEST && window.fragile)) {
          boost = adventure?1.55:3.2;
          if(adventure)rushGuard=.8;
          sound.fx("boost");
          if (coins === 10 && prev !== 0) flash("RUSH!");
        }
      }
    } else if (e.type === "bouncer") {
      if (dx < 1.9 && !h && !e.used && dz > -0.2)
        rampHeight = 0.9 * smooth((2.1 - dz) / 1.95);
      if (dx < 1.9 && h < 1 && Math.abs(dz) < 0.45 && !e.used) {
        rampHeight = 0;
        e.used = true;
        h = Math.max(h, 0.95);
        vy = 13.4;
        flip = 0.001;
        rider.bounce(-0.9);
        if (prev === 6) {
          addCombo("SHROOM BOUNCE", 1, true);
          fx.burst(s, x, h + 0.4, 0xff6be0, 26);
        }
        sound.fx("ramp");
        fx.spray(s, x, h, 40);
      }
    } else if (e.type === "ramp") {
      if (dx < 1.6 && h === 0) {
        rampHeight = clamp(0.74 - 0.33 * dz, 0, 1.42);
        if (dz < -1.63 && !e.used) {
          e.used = true;
          h = rampHeight;
          vy = 12.65;
          rampHeight = 0;
          flip = 0.001;
          rider.bounce(-0.7);
          sound.fx("ramp");
          fx.spray(s, x, h, 28);
        }
      }
    } else {
      const center = ["island", "mesa", "boulder", "stump"].includes(e.type);
      const low = e.type === "barrier",
        truck = e.type === "tractor";
      const radius = center
        ? 3.14
        : low
          ? 1.79
          : truck
            ? 1.96
            : e.type === "cactus" || e.type === "buoy"
              ? 1.23
              : 1.47;
      if (!center && !e.passed && dz < -(low ? 0.54 : 1.18)) {
        e.passed = true;
        if (dx > radius && dx < radius + 0.55 && h < 0.4 && boost === 0) {
          closeCalls++;
          sound.fx("near");
          trackMission("closeCall", 1);
          addCombo("CLOSE CALL", 1, false);
          if (toastTime < 0.3) notifyRun("CLOSE CALL  ×" + closeCalls);
        }
      }
      if (
        !(adventure && [1,2].includes(journey.power)) &&
        dx < radius &&
        Math.abs(dz) < (center ? 3.2 : low ? 0.52 : 1.17) &&
        h < (center ? 9 : low ? 1.13 : 2.76)
      ) {
        if (adventure ? rushGuard>0 || [0,4,6,7].includes(journey.power) : boost>0) {
          e.o.visible = false;
          if (e.palm) e.palm.visible = false;
          fx.spray(s, e.x, 0.7, 36);
          sound.fx("land");
        } else if (shieldActive && !(TEST && window.fragile)) {
          shieldActive = false;
          e.o.visible = false;
          if (e.palm) e.palm.visible = false;
          boost = Math.max(boost, 1.15);
          if (!TEST) hitstop = 0.055;
          rider.bounce(0.95);
          fx.burst(s, e.x, 0.85, 0x47f1ff, 34);
          sound.fx("shieldBreak");
          popup("SHIELD SAVED!", false);
        } else {
          fail();
          return;
        }
      }
    }
  }
}
function frame(dt) {
  if (state === "paused") {
    postfx.render(dt, biomeWeights, drive, fever ? 1 : 0);
    return;
  }
  if (hitstop > 0) {
    hitstop = Math.max(0, hitstop - dt);
    postfx.render(dt, biomeWeights, drive, fever ? 1 : 0);
    return;
  }
  t += dt;
  const menu = state === "menu" || state === "help" || state === "outfits";
  if (state === "play") {
    const simDt = Math.min(dt, 0.05);
    for (let a = simDt; a > 0 && state === "play"; a -= 1 / 100)
      step(Math.min(0.01, a));
    hud();
    flushSaves(false);
  } else if (state === "crash") {
    crash += dt;
    if (crash > 0.92) gameover();
  }
  if(!adventure)world.update(s, t);
  const intro = menu ? 0 : smooth(elapsed / 1.34),
    rush = drive,
    air = clamp(h * 0.54, 0, 1),
    v = state === "play" ? speed : 0;
  const floor = terrainHeight(s, x),
    roll = tilt(s, x);
  const y = h + rampHeight,
    stunt = smooth(flip),
    manualSpin = trickSpin;
  carve = mix(carve, vx, 1 - Math.exp(-dt * 12));
  const lagoon = blend(s, 2);
  const size=adventure&&journey.power===6?1+.63*smooth(Math.min(journey.life,1-journey.life)*9):1;
  rider.group.scale.setScalar(size);
  rider.group.position.set(
    x,
    floor + y + 0.032 + (crash ? Math.sin(crash * Math.PI) * 1.27 : 0),
    0,
  );
  rider.group.rotation.set(
    slope(s, x) * (1 - air) * (1 - lagoon * 0.72) +
      rampHeight * 0.19 +
      air * 0.14 +
      stunt * 2 * Math.PI +
      manualSpin -
      crash * 4,
    (Math.PI + 0.38 + 0.09 * Math.sin(t * 0.98)) *
      (1 - smooth(elapsed / 0.86)) -
      (carve * 0.028 + Math.atan((road(s + 4) - road(s - 4)) / 8)) * intro +
      crash * 7,
    crash * 2 + roll * (1 - air),
    "YXZ",
  );
  if (stunt || manualSpin) {
    // Rotate around the seated rider instead of the bottom of the sled.
    pivot.set(0, 0.72, 0).applyQuaternion(rider.group.quaternion);
    rider.group.position.sub(pivot);
    rider.group.position.y += 0.72;
  }
  rider.update(t, dt, vx / 11, air, menu, crash ? Math.min(1, crash * 2.5) : 0);
  fx.update(dt, s, x, y, v, rush, {
    shield: shieldActive,
    magnet: magnetTime > 0,
    adventure, floating:flying(),
    glider: gliderTime > 0,
    fever,
  });
  if(!adventure)powerups.update(dt, s, x, y, t, menu);
  const rv = !adventure&&rivals.update(dt, s, x, y, v, boost, t, menu);
  if (state === "play" && rv) {
    if (rv.rivalPushX && !(TEST && window.fragile)) {
      const width = edge(s);
      x = clamp(x + rv.rivalPushX, -width, width);
    }
    if (rv.passedRival) {
      overtakes++;
      sound.fx("overtake");
      fx.burst(s, x, y + 0.7, 0x35e0c8, 18);
      trackMission("overtake", 1);
      addCombo("OVERTAKE!", 1, true);
    }
    if (rv.crossedGate) {
      sound.fx("goal");
      fx.burst(s, x, y + 1.5, 0xffdc48, 36);
      popup(
        challenge &&
          (dailyMode
            ? challenge.daily
            : !challenge.daily && challenge.zone === startZone)
          ? "CHALLENGE GATE!"
          : "NEW PB GATE!",
        true,
      );
    }
  }

  chase.update(
    s,
    x,
    t,
    dt,
    intro,
    y,
    v,
    crash,
    glideBlend,
    feverBlend,
  );
  if(adventure) journey.animate(s,t,dt,x,y,menu,size);
  else{
  wildlife.update(s, t, dt, x, menu);
  festival.update(s, t, dt, x, menu);
  fauna.update(s, t, dt, x, menu);
  dolphins.update(s, t, dt, x, menu);
  express.update(s, t, dt, x, menu);
  }
  toastTime = Math.max(0, toastTime - dt);
  $("toast").style.opacity = Math.min(1, toastTime * 3);
  if (popupTime > 0) {
    popupTime = Math.max(0, popupTime - dt);
    if (popupTime <= 0) $("popup")?.classList.remove("show");
  }
  if(adventure)journey.lighting(s,t,scene,sun,fill,rim,biomeWeights,skyUpdate);
  else{
  scene.fog.density=.0066; fill.color.set(0xe6f1ff);biomeWeights.exposure=1;
  const hot = blend(s, 1),
    wet = blend(s, 2),
    night = blend(s, 4) + blend(s, 3) * 0.64,
    dusk = hot + blend(s, 3) * 0.72,
    ember = blend(s, 5),
    bloom = blend(s, 6);
  biomeWeights.night = night;
  biomeWeights.ember = ember;
  biomeWeights.bloom = bloom;
  biomeWeights.hot = hot;
  biomeWeights.wet = wet;
  skyUpdate(t, night, dusk, hot, wet, ember, bloom);
  sun.color
    .copy(C_SUN_BASE)
    .lerp(C_SUN_DUSK, dusk)
    .lerp(C_SUN_NIGHT, night)
    .lerp(C_SUN_EMBER, ember)
    .lerp(C_SUN_BLOOM, bloom);
  sun.intensity = 2.28 - night * 1.08 - ember * 0.55 - bloom * 0.95;
  fill.intensity = 1.66 - night * 0.84 - ember * 0.5 - bloom * 0.24;
  fill.groundColor
    .copy(C_GND_BASE)
    .lerp(C_GND_EMBER, ember)
    .lerp(C_GND_BLOOM, bloom);
  rim.intensity = 0.94 + night * 0.32 + ember * 0.5 + bloom * 0.4;
  rim.color
    .copy(C_RIM_BASE)
    .lerp(C_RIM_EMBER, ember)
    .lerp(C_RIM_BLOOM, bloom);
  scene.fog.color
    .copy(C_FOG_BASE)
    .lerp(C_FOG_DUSK, dusk)
    .lerp(C_FOG_NIGHT, night)
    .lerp(C_FOG_HOT, hot)
    .lerp(C_FOG_WET, wet)
    .lerp(C_FOG_EMBER, ember)
    .lerp(C_FOG_BLOOM, bloom);
  }
  banner = Math.max(0, banner - dt);
  $("banner").style.opacity = Math.min(1, banner * 3);
  $("burst").style.opacity = state === "play" ? rush * 0.27 + air * 0.1 : 0;
  sound.update(v / 36, air, state === "play", adventure?journey.audio:zone(s), s);
  if (!(TEST && window.skipDraw)) {
    postfx.render(dt, biomeWeights, rush, fever ? 1 : 0);
    if (state === "play" && s > 2) card.capture(s, h, flip);
  }
}
let prev = 0,
  clock = 0,
  frames = 0;
function tick(ms) {
  const rawDt = prev ? (ms - prev) * 0.001 : 0.016;
  const dt = clamp(rawDt, 0.001, 0.05);
  prev = ms;
  frame(dt);
  if (state === "play") {
    if (scaleHold > 0) {
      scaleHold = Math.max(0, scaleHold - rawDt);
      clock = frames = 0;
    } else {
      if (rawDt < 0.12) {
        clock += rawDt;
        frames++;
      }
      if (clock > 2.6) {
        const fps = frames / clock;
        if (fps < 44 && scale > 0.78) {
          scale = Math.max(0.78, scale * 0.9);
          resize();
        } else if (fps > 55 && scale < 1) {
          scale = Math.min(1, scale + 0.06);
          resize();
        }
        clock = frames = 0;
      }
    }
  }
  requestAnimationFrame(tick);
}
pick(startZone,dailyMode);
mode("menu");
if (TEST)
  window.game = {
    path: (a,...args)=>adventure?journey.line(a):path(a,...args),
    alt,
    wide,
    span,
    names,
    pick,
    simulate(dt) {
      while (dt > 1e-6 && state === "play") {
        const delta = Math.min(0.01, dt);
        step(delta);
        dt -= delta;
        t += delta;
        if(!adventure)world.update(s, t);
      }
      hud();
    },
    frame,
    start,
    pause,
    reset,
    nearby() {
      return (adventure?journey.targets:world.nearby(s)).map(({ type, x, s }) => ({ type, x, s }));
    },
    warp(a, on = false) {
      chase.reset();
      s = a;
      if(adventure)while(journey.index<Math.floor(a/chapter))journey.advance((journey.index+1)*chapter,x,0);
      if(adventure)journey.advance(s,x,0);
      if (on) x = adventure?journey.line(a):path(a);
      if(!adventure)world.update(s, t);
    },
    get pose() {
      camera.updateMatrixWorld();
      const pos = rider.group.position.clone();
      pos.y += 0.72;
      pos.project(camera);
      return [
        camera.rotation.x,
        camera.rotation.y,
        camera.rotation.z,
        camera.fov,
        camera.position.y + grade(s),
        camera.position.x + road(s),
        pos.x,
        pos.y,
      ];
    },
    get state() {
      return {
        state,
        x,
        s,
        h,
        flip,
        coins,
        bank,
        boost,
        elapsed,
        t,
        combo,
        fever,
        tricks,
        closeCalls,
        magnetTime,
        shieldActive,
        gliderTime,
        overtakes,
        speed,rushGuard,stage:journey.id, power:journey.power, fork:journey.selected, rings:journey.chain,
        render: renderer.info.render,
      };
    },
  };
const runWarm = () => {
  if(adventure)return;
  world.warm(() => {
    // Compile materials from all encounters, including the inactive worlds.
    renderer.compile(scene, camera);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 2, 2);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  });
};
// Draw starting world immediately for instant load without stalling on hidden-object compile.
if (TEST) renderer.compile(scene, camera);
frame(0);
if(!TEST && !sky.image){
  // Avoid exposing a black sky on cold starts while decoding the embedded image.
  const ready=()=>{ if(sky.image){frame(0);$("loading").hidden=true;}else requestAnimationFrame(ready); };
  requestAnimationFrame(ready);
  setTimeout(()=>{$("loading").hidden=true;},800);
}else $("loading").hidden = true;
if (TEST) {
  runWarm();
} else if (typeof requestIdleCallback === "function") {
  requestIdleCallback(runWarm, { timeout: 1200 });
} else {
  setTimeout(runWarm, 180);
}
if (!TEST || !location.search) requestAnimationFrame(tick);