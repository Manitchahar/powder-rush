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
  road,
  grade,
  slope,
  zone,
  span,
} from "./terrain.js";
import { createJourney } from "./journey.js";
import { allNames, titles, relics } from "./routes.js";
import { createRider } from "./rider.js";
import { effects } from "./effects.js";
import { atmosphere } from "./sky.js";
import { readChallenge, createCard } from "./challenge.js";
import { createCollection } from "./collection.js";
import { createChase } from "./chase.js";
import { createSound } from "./sound.js";
import { createReplay } from "./replay.js";
import { createMissions } from "./missions.js";
import { createPostFX } from "./postfx.js";
const $ = (id) => document.getElementById(id),
  clamp = T.MathUtils.clamp,
  mix = T.MathUtils.lerp,
  smooth = (x) => T.MathUtils.smoothstep(x, 0, 1);
const canvas = $("view");
const isCoarse = matchMedia("(pointer: coarse)").matches;
// Every per-frame DOM write goes through these. The browser only hears about real changes.
const nodes = {},
  texts = {},
  bars = {},
  fades = {};
const node = (id) => (nodes[id] ??= $(id));
function setText(id, value) {
  if (texts[id] === value) return;
  texts[id] = value;
  node(id).textContent = value;
}
function setHidden(id, hidden) {
  const el = node(id);
  if (el.hidden !== hidden) el.hidden = hidden;
}
function setClass(id, name, on) {
  const list = node(id).classList;
  if (list.contains(name) !== on) list.toggle(name, on);
}
function setBar(id, value) {
  const v = Math.round(clamp(value, 0, 1) * 200) / 200;
  if (bars[id] === v) return;
  bars[id] = v;
  node(id).style.transform = "scaleX(" + v + ")";
}
function setFade(id, value) {
  const v = Math.round(clamp(value, 0, 1) * 100) / 100;
  if (fades[id] === v) return;
  fades[id] = v;
  node(id).style.opacity = v;
}
let feverShown = false;
function showFever(on) {
  if (feverShown === on) return;
  feverShown = on;
  document.body.classList.toggle("fever", on);
}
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
// Reading shader logs forces each program to finish before the next one starts.
renderer.debug.checkShaderErrors = TEST;
// A shadow map draws the scene twice and filters every pixel. Phones use the
// contact shadow in effects.js instead.
renderer.shadowMap.enabled = !isCoarse;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(),
  // 340 m on phones too: 260 m saves no draw calls and cuts holes in tunnel ends.
  camera = new T.PerspectiveCamera(55, 1, 0.16, 340);
const sky = new T.TextureLoader().load(SKY);
sky.colorSpace = T.SRGBColorSpace;
const skyUpdate = atmosphere(scene, sky);
scene.fog = new T.FogExp2(0xc5e7ff, 0.0066);
const sun = new T.DirectionalLight(0xfff2da, 2.28);
sun.position.set(-11, 15, 6);
sun.target.position.set(0, 0, -8);
sun.castShadow = !isCoarse;
Object.assign(sun.shadow.camera, {
  left: -13,
  right: 13,
  bottom: -12,
  top: 14,
  near: 1,
  far: 48,
});
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.normalBias = 0.021;
sun.shadow.bias = -0.00018;
sun.shadow.radius = 2;
const rim = new T.DirectionalLight(0xc6e9ff, 0.94);
rim.position.set(3, 4, -6);
const fill = new T.HemisphereLight(0xe6f1ff, 0xb8ceff, 1.66);
for (const light of [sun, sun.target, rim, fill]) {
  light.updateMatrix();
  light.matrixAutoUpdate = false;
}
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
  journey = createJourney(scene, {
    warm: warmObject,
    isCoarse,
    wantSky: skyUpdate.want,
  });
classic.fog = scene.fog;
scene.add(classic);
// The opening farm doesn't need any classic slope geometry, riders or crowds.
// On the hosted site they are a separate download (see SPLIT in build.mjs).
let world, wildlife, festival, fauna, dolphins, express, powerups, rivals;
let classicCode = null;
function loadClassic(){
  if(world)return;
  if(!SPLIT)classicCode=require("./classic.js");
  ({world,wildlife,festival,fauna,dolphins,express,powerups,rivals}=classicCode.createClassic(classic,sky));
}
// Null when a run can start in this zone now, or a promise while its code downloads.
function ready(zoneId){
  if(!SPLIT)return null;
  if(zoneId>=7)return journey.ready(zoneId-7);
  return classicCode?null:import("./classic.js").then(m=>{classicCode=m;});
}
const rider = createRider(),
  fx = effects(scene),
  chase = createChase(camera, sky),

  card = createCard(canvas),
  sound = createSound(),
  replay = createReplay(canvas),
  query = new URLSearchParams(location.search),
  bloomParam = query.get("bloom"),
  postfx = createPostFX(renderer, scene, camera, bloomParam === "1" || (!TEST && bloomParam !== "0"), isCoarse);
scene.add(rider.group);
let scale = 1,
  scaleCap = 1,
  scaleHold = 0;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  const maxPixels = isCoarse ? 780000 : 1650000;
  const dpr =
    Math.min(
      devicePixelRatio || 1,
      1.5,
      Math.sqrt(maxPixels / Math.max(1, innerWidth * innerHeight)),
    ) * (isCoarse ? 1 : scale);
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
  // Spin angle where a touch flip stops. 0 is no flip, Infinity spins until release.
  touchFlip = 0,
  flipFinger = null,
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
  popupHold = 0,
  popupNext = null,
  popupLast = "",
  dailyMode = false,
  missionDist = 0,
  missionDirty = false,
  magnetTime = 0,
  shieldActive = false,
  gliderTime = 0,
  glideBlend = 0,
  feverBlend = 0,
  relicSurge = 0,
  slowBlend = 0,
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
// "hold" keeps a message up for that long. The newest message then takes over.
function popup(str, gold = false, hold = 0) {
  const el = $("popup");
  if (!el) return;
  if (popupHold > 0 && !hold) {
    popupNext = [str, gold];
    return;
  }
  popupHold = hold;
  popupNext = null;
  el.textContent = str;
  el.classList.toggle("gold", gold);
  el.classList.add("show");
  popupLast = str;
  popupTime = 1.15 + hold;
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
function earn(n) {
  const tens = Math.floor(coins / 10);
  coins += n;
  bank += fever ? 2 * n : n;
  queueSave("coins", bank);
  trackMission("coins", n);
  const unlocked = collection.reward();
  if (unlocked) {
    notifyRun(unlocked.toUpperCase() + " UNLOCKED");
    sound.fx("goal");
  }
  sound.fx("coin");
  if (Math.floor(coins / 10) > tens && !(TEST && window.fragile)) {
    boost = adventure ? 1.55 : 3.2;
    if (adventure) rushGuard = 0.8;
    sound.fx("boost");
    if (!tens && zone(s) !== 0) flash("RUSH!");
  }
}
function smashHazard(e, relic) {
  e.o.visible = false;
  if (e.palm) e.palm.visible = false;
  fx.burst(e.s, e.x, 0.9, relic.color, 30);
  sound.fx("land");
  if (relic === relics[6]) {
    rider.bounce(0.95);
    if (!TEST) hitstop = 0.035;
  }
  addCombo(relic.smash, 1, true);
  earn(2);
}
function resetCombo() {
  combo = 1;
  comboTimer = 0;
  fever = false;
}
function holdJumpInput() {
  return keys.has("Space") || keys.has("ArrowUp") || keys.has("KeyW");
}
const TURN = Math.PI * 2;
const nextTurn = () => (Math.floor(trickSpin / TURN) + 1) * TURN;
// Just above the snow there is no time to flip, so a flick there queues the next jump.
function canTouchFlip() {
  return !flying() && gliderTime <= 0 && h > 0.35 && !(vy < -6 && h < 1.2);
}
function flying(){
 return adventure && (journey.mode!=="" || (journey.power>=0 && journey.power<=2));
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
// True while the loading cover waits for a world to download.
let fetching = false;
function pick(n, keepDaily = false) {
  if (state !== "menu" || fetching) return;
  const chosen = (n + allNames.length) % allNames.length,
    job = ready(chosen);
  if (job) {
    fetching = true;
    $("loading").hidden = false;
    const done = (ok) => {
      fetching = false;
      $("loading").hidden = true;
      if (ok) return pick(n, keepDaily);
      // No connection: stay in the current world.
      dailyMode = false;
      updateDailyUI();
    };
    job.then(() => done(true), () => done(false));
    return;
  }
  if (!keepDaily) dailyMode = false;
  startZone = chosen;
  select(startZone);
  classic.visible=!adventure;
  hud.run=hud.left=hud.bar=undefined;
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
function routeBar(bar, value) {
  const v = Math.round(value * 400) / 400;
  if (hud.bar === v) return;
  hud.bar = v;
  bar.style.transform = "scaleX(" + v + ")";
}
function hud() {
  const menu = state === "menu" || state === "help" || state === "outfits";
  const metres = menu ? best : Math.floor(s);
  setText("label", menu ? "BEST" : "DISTANCE");
  if (hud.metres !== metres) {
    hud.metres = metres;
    setText("distance", metres + " m");
  }
  setText("coins", menu ? bank : coins);
  setHidden("charge", state !== "play");
  setHidden("combo", state !== "play" || combo <= 1);
  setHidden("powerups", state !== "play");
  showFever(state === "play" && fever);
  if (menu) return;
  setClass("charge", "active", adventure ? rushGuard > 0 : boost > 0);
  setBar(
    "charge-bar",
    boost > 0 ? boost / (adventure ? 1.55 : 3.2) : (coins % 10) / 10,
  );
  setClass("combo", "show", combo > 1);
  if (combo > 1) {
    setClass("combo", "fever", fever);
    if (hud.combo !== combo) {
      hud.combo = combo;
      setText("combo-val", "×" + combo);
    }
    setHidden("combo-tag", !fever);
    setBar("combo-bar", comboTimer / 5.5);
  }
  setHidden("pu-magnet", magnetTime <= 0);
  if (magnetTime > 0) setBar("pu-magnet-bar", magnetTime / 8);
  setHidden("pu-shield", !shieldActive);
  setHidden("pu-glider", gliderTime <= 0);
  if (gliderTime > 0) setBar("pu-glider-bar", gliderTime / 4.5);
  if(adventure){
    const d=stride(s);
    setFade("route",1);
    setText("here",titles[journey.id]);
    if(hud.run!=="journey"){
      hud.run="journey";
      stops[0].parentNode.style.setProperty("--tone","#45efcf");
      stops[0].parentNode.classList.add("on");
    }
    routeBar(stops[0],d/chapter);
    // Negative keys stand for the climb/dive hint. Other keys are the metres left.
    const left=flying()?-1:Math.ceil(chapter-d);
    if(hud.left!==left||hud.nextId!==journey.nextId){
      hud.left=left;
      hud.nextId=journey.nextId;
      setText("next-up",left<0
        ?(isCoarse?"Drag up to rise · down to dive":"Hold ↑ to rise · ↓ to dive")
        :titles[journey.nextId]+" in "+left+" m");
    }
    setHidden("legend",journey.power<0);
    if(journey.power>=0){
      setText("legend-name",relics[journey.power].name);
      setText("legend-sub",relics[journey.power].perk);
      setBar("legend-bar",journey.life);
    }
    return;
  }
  setHidden("legend",true);
  const crossing =
    zone(s) === 0
      ? Math.min(Math.abs(local(s) - 55), Math.abs(local(s) - 447))
      : zone(s) === 2
        ? Math.min(Math.abs(stride(s) - 20), Math.abs(stride(s) - 150))
        : 100;
  setFade("route", smooth((crossing - 15) / 12));
  // The route bar fills one world at a time, then starts the next lap.
  const run = Math.floor(s / span),
    left = Math.ceil(span - local(s)),
    now = run % names.length;
  if (hud.run !== run || hud.from !== startZone) {
    hud.run = run;
    hud.from = startZone;
    hud.bar = undefined;
    setText("here", names[zone(s)]);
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
  routeBar(stops[now], local(s) / span);
  if (hud.left !== left) {
    hud.left = left;
    setText("next-up", hud.next + " in " + left + " m");
  }
}
function mode(next) {
  state = next;
  keys.clear();
  drag = flipFinger = null;
  touchFlip = 0;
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
    showFever(false);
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
  touchFlip = 0;
  tricks = 0;
  maxCombo = 1;
  wallCharge = 0;
  wallTick = 0;
  hitstop = 0;
  popupTime = popupHold = rushGuard = 0;
  popupNext = null;
  relicSurge = slowBlend = 0;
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
  if (fetching) return;
  sound.unlock();
  sound.fx("start");
  if (state !== "menu") reset();
  scaleHold = 1.2;
  mode("play");
  if(adventure && journey.mode)flash(journey.mode==="sea"?"DIVE IN":"TAKE FLIGHT");
  if (!(TEST && window.skipDraw) && recOn()) replay.start();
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
    adventure?"<strong>Steer</strong> with ← →, A / D or drag. Jump with Space or flick up. Flick again in mid-air to flip.<br><br>Follow the coins through an endless journey of worlds.<br><br>In water and sky, hold ↑ to rise and ↓ to dive, or drag vertically. Fly through rings and grab glowing relics.": 
    "<strong>Steer</strong> with ← →, A / D or drag.<br><strong>Jump</strong> with Space or flick up. <strong>Flip</strong>: hold Space, or flick up again, in mid-air!<br><strong>Fast-dive</strong> with ↓ / S or swipe down.<br><br>At a fork, go <strong>left to launch</strong> or <strong>right for coins</strong>. Ride waves, carve Aurora walls, and chain tricks &amp; close calls for <strong>FEVER ×4+</strong>.<br><br>Every <strong>10 coins</strong> gives Rush speed and protection. Collect coins to unlock <strong>Outfits</strong>.",
    "GOT IT",
  );
$("audio").onclick = () => {
  sound.unlock();
  mute(!muted);
  sound.fx("click");
};
// Recording reads the canvas back on every frame, so phones start with it off.
const recOn = () => replay.isEnabled?.() ?? true;
function syncRec() {
  const on = recOn();
  $("rec").hidden = replay.supported === false || !replay.setEnabled;
  $("rec").setAttribute("aria-pressed", String(on));
  $("rec").title = on ? "Stop recording runs" : "Record runs";
}
$("rec").onclick = () => {
  sound.unlock();
  sound.fx("click");
  const on = !recOn();
  replay.setEnabled(on);
  if (!on) replay.stop();
  else if (state === "play") replay.start();
  scaleHold = Math.max(scaleHold, 1);
  syncRec();
};
syncRec();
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
  if($("atlas").open||fetching)return;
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
    // A second finger jumps from the ground, or flips in the air until it lifts.
    if (e.pointerId === drag.id) return;
    if (canTouchFlip()) {
      touchFlip = Infinity;
      flipFinger = e.pointerId;
    } else jumpBuffer = 0.17;
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    target: x,
    base: x,
    swipe: [],
  };
  // The cooldown only stops one long swipe from counting twice.
  swipeCooldown = 0;
  anchorSwipe(e);
};
// drag.swipe holds the thumb's last 260 ms. Its first point is the swipe anchor.
// A rolling window keeps a real flick whole, whenever it starts.
function anchorSwipe(e) {
  drag.swipe = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
}
canvas.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  drag.target = clamp(
    drag.base +
      ((e.clientX - drag.x) * 2.65 * edge(s)) /
        Math.min(innerWidth * 0.78, innerHeight * 0.94),
    -edge(s),
    edge(s),
  );
  if(flying()){
    const dy=drag.y-e.clientY;
    anchorSwipe(e);
    if(Math.abs(dy)>8){drag.altitude=clamp((drag.altitude??h)+dy*9/innerHeight,.15,4.85);drag.y=e.clientY;}
    return;
  }
  drag.y = e.clientY;
  // Only a fast, steep flick jumps or dives. Steering and slow drift keep moving
  // the anchor, so they never add up to a swipe.
  const now = performance.now();
  while (drag.swipe.length > 1 && now - drag.swipe[0].t >= 260) drag.swipe.shift();
  const last = drag.swipe.at(-1);
  // A thumb that turns back starts a new swipe from the turning point.
  if ((last.y - e.clientY) * (drag.swipe[0].y - last.y) < 0) drag.swipe = [last];
  const from = drag.swipe[0],
    dy = from.y - e.clientY,
    ax = Math.abs(e.clientX - from.x),
    ay = Math.abs(dy),
    age = now - from.t;
  const flick = age < 260 && ay > 56 && ay > ax * 1.45;
  // A hard diagonal throw that lands in a single event both steers and jumps.
  // Steering drift cannot reach this: it arrives in many small moves.
  const fling =
    age < 260 && drag.swipe.length === 1 && dy > 80 && dy > ax * 0.8;
  if (swipeCooldown <= 0 && (flick || fling)) {
    if (dy < 0) triggerDive();
    else if (canTouchFlip()) touchFlip = Math.max(touchFlip, nextTurn());
    else jumpBuffer = 0.17;
    swipeCooldown = 0.28;
    anchorSwipe(e);
  } else if (age >= 260 || (ax > ay * 0.9 && Math.hypot(ax, ay) > 14))
    anchorSwipe(e);
  else drag.swipe.push({ x: e.clientX, y: e.clientY, t: now });
};
// A flip that has started always finishes its turn, even after the finger lifts.
const endPointer = (e) => {
  if (e.pointerId === flipFinger) {
    flipFinger = null;
    if (touchFlip === Infinity) touchFlip = nextTurn();
  }
  if (e.pointerId === drag?.id) drag = null;
};
canvas.onpointerup = endPointer;
canvas.onpointercancel = endPointer;
canvas.onlostpointercapture = endPointer;
const WIDE_HAZARDS = new Set(["island", "mesa", "boulder", "stump"]);
const RADII = { barrier: 1.79, tractor: 1.96, cactus: 1.23, buoy: 1.23 };
const FRIENDLY = new Set(["coin", "ring", "glass", "bouncer", "ramp"]);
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
    const ease=1-Math.exp(-dt*6);
    relicSurge=mix(relicSurge,relics[journey.power]?.surge??0,ease);
    slowBlend=mix(slowBlend,journey.power===3?1:0,ease);
    const surge=4*drive+feverBlend*2+relicSurge;
    speed=(cruise+surge)*(1-.34*slowBlend)*smooth((elapsed-.35)/1.3);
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
    // The next world joins the scene here (see journey.js), so ignore that frame time.
    if(passed(156)){scaleHold = Math.max(scaleHold, 0.9);}
    const acquired=journey.take(s,x,h);
    if(acquired>=0){
      trackMission("powerup");
      const relic=relics[acquired];
      popup(relic.name+" · "+relic.perk,true,.9);
      sound.fx("powerup");
      fx.burst(s,x,h+.9,relic.color,36);
      if(relic.magnet)magnetTime=5.5;
      if(relic.shield)shieldActive=true;
      if(relic.surge)boost=1.55;
    }
    if(journey.power===4||journey.power===7)boost=Math.max(boost,1.1);
    // A short safe moment after a relic ends. The Time Crystal has its shield instead.
    if(journey.power>=0&&journey.power!==3)rushGuard=.8;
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
    const aim=(keys.has("KeyS")||keys.has("ArrowDown")) ? .17 : holdJumpInput()?4.85:drag?.altitude??(journey.mode?2.04:journey.power===1?3.1:1.7);
    vy=mix(vy,clamp((aim-h)*4,-7,7),1-Math.exp(-dt*9));
    h=clamp(h+vy*dt,.1,5);
    trickSpin=flip=jumpBuffer=touchFlip=0;trickActive=false;
  }else if (gliderTime > 0) {
    const glideTarget = 3.6 + 0.32 * Math.sin(t * 2.4);
    vy = mix(vy, (glideTarget - h) * 3.8, 1 - Math.exp(-dt * 5.5));
    h = Math.max(0, h + vy * dt);
    flip = touchFlip = 0;
    trickSpin = 0;
    trickActive = false;
    jumpBuffer = 0;
  } else if (vy || h > 0) {
    // Ember Caldera thermal updrafts give floatier volcanic air.
    const gravity = prev === 5 ? 20 * 0.84 : 20;
    vy -= gravity * dt;
    // Exact arc for any step length, so jumps match at 60, 90 and 120 Hz.
    h += (vy + 0.5 * gravity * dt) * dt;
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
      touchFlip = 0;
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
    } else if (touchFlip || (h > 0.45 && holdJumpInput())) {
      // The only place a flip can start or turn: the player always asks for it.
      trickActive = true;
      trickSpin += dt * (touchFlip ? 9.6 : 7.2);
      if (touchFlip && trickSpin >= touchFlip) {
        trickSpin = touchFlip;
        touchFlip = 0;
        trickActive = false;
        trickClean = true;
      }
      flip = Math.min(1, trickSpin / TURN);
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
      popup("MAGNET · PULLS COINS", false, 0.6);
    } else if (picked === "shield") {
      shieldActive = true;
      fx.burst(s, x, h + 0.9, 0x47f1ff, 28);
      popup("SHIELD · 1 HIT SAFE", false, 0.6);
    } else if (picked === "glider") {
      gliderTime = 4.5;
      flip = 0;
      trickSpin = 0;
      trickActive = false;
      vy = Math.max(vy, 5.5);
      fx.burst(s, x, h + 0.9, 0xffdc48, 32);
      popup("GLIDER · FLY OVER ALL", true, 0.6);
    }
  }
  rampHeight = 0;
  const relic = adventure ? relics[journey.power] : undefined;
  const [pullX, pullZ] = relic?.pull ?? [6.5, 7];
  for (let e of (adventure?journey.targets:world.nearby(s))) {
    let dz = e.s - s,
      dx = Math.abs(e.x - x);
    if (!e.o.visible) continue;
    if (
      e.type === "coin" &&
      magnetTime > 0 &&
      dz < pullZ &&
      dz > -3 &&
      dx < pullX
    ) {
      const pull = 1 - Math.exp(-dt * 12);
      const nextX = mix(e.x, x, pull);
      const nextH = mix(e.h, h + rampHeight + 0.75, pull);
      e.o.position.x += nextX - e.x;
      e.o.position.y += nextH - e.h;
      e.x = nextX;
      e.h = nextH;
      dx = Math.abs(e.x - x);
      if (relic?.pull && dz > 0) {
        // The orb also sucks coins backwards along the trail.
        const tug = Math.min(dz, dt * 14);
        e.s -= tug;
        e.o.position.z += tug;
        dz -= tug;
      }
    }
    const wideHazard = WIDE_HAZARDS.has(e.type),
      low = e.type === "barrier",
      radius = wideHazard ? 3.14 : (RADII[e.type] ?? 1.47),
      top = wideHazard ? 9 : low ? 1.13 : 2.76;
    if (
      relic?.smash &&
      !FRIENDLY.has(e.type) &&
      dx < Math.max(radius, relic.reach ?? 0) &&
      dz < (relic.ahead ?? (wideHazard ? 3.2 : 1.2)) &&
      dz > -1.2 &&
      (relic.fly || h < top)
    ) {
      smashHazard(e, relic);
      continue;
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
        fx.spray(s, e.x, e.h, 13, true);
        earn(relic?.double ? 2 : 1);
      }
    } else if (e.type === "bouncer") {
      if (dx < 1.9 && !h && !e.used && dz > -0.2)
        rampHeight = 0.9 * smooth((2.1 - dz) / 1.95);
      if (dx < 1.9 && h < 1 && Math.abs(dz) < 0.45 && !e.used) {
        rampHeight = 0;
        e.used = true;
        h = Math.max(h, 0.95);
        vy = 13.4;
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
          rider.bounce(-0.7);
          sound.fx("ramp");
          fx.spray(s, x, h, 28);
        }
      }
    } else {
      if (!wideHazard && !e.passed && dz < -(low ? 0.54 : 1.18)) {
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
        relic !== relics[1] &&
        dx < radius &&
        Math.abs(dz) < (wideHazard ? 3.2 : low ? 0.52 : 1.17) &&
        h < top
      ) {
        if (adventure ? rushGuard > 0 : boost > 0) {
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
const fxState = {};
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
    // One step per frame at 60-120 fps. Slow or very fast frames are split, so
    // the sled never skips past a ramp or barrier between two checks.
    const steps =
      simDt > 0
        ? Math.ceil(Math.max(1, simDt / 0.0201, (speed * simDt) / 0.5))
        : 0;
    for (let i = 0; i < steps && state === "play"; i++) step(simDt / steps);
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
      // Nose up on launch, level on the way down.
      air * (0.14 + clamp(vy * 0.021, -0.16, 0.26)) +
      manualSpin -
      crash * 4,
    (Math.PI + 0.38 + 0.09 * Math.sin(t * 0.98)) *
      (1 - smooth(elapsed / 0.86)) -
      (carve * 0.028 + Math.atan((road(s + 4) - road(s - 4)) / 8)) * intro +
      crash * 7,
    crash * 2 + roll * (1 - air),
    "YXZ",
  );
  if (manualSpin) {
    // Rotate around the seated rider instead of the bottom of the sled.
    pivot.set(0, 0.72, 0).applyQuaternion(rider.group.quaternion);
    rider.group.position.sub(pivot);
    rider.group.position.y += 0.72;
  }
  rider.update(t, dt, vx / 11, air, menu, crash ? Math.min(1, crash * 2.5) : 0);
  fxState.shield = shieldActive;
  fxState.magnet = magnetTime > 0;
  fxState.adventure = adventure;
  fxState.floating = flying();
  fxState.glider = gliderTime > 0;
  fxState.fever = fever;
  fx.update(dt, s, x, y, v, rush, fxState);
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
  setFade("toast", toastTime * 3);
  popupHold = Math.max(0, popupHold - dt);
  if (popupNext && !popupHold && state === "play") popup(...popupNext);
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
  setFade("banner", banner * 3);
  setFade("burst", state === "play" ? rush * 0.27 + air * 0.1 : 0);
  sound.update(v / 36, air, state === "play", adventure?journey.audio:zone(s), s);
  if (!(TEST && window.skipDraw)) {
    postfx.render(dt, biomeWeights, rush, fever ? 1 : 0);
    if (state === "play" && s > 2) card.capture(s, h, flip);
  }
}
let prev = 0,
  clock = 0,
  frames = 0;
// ?fps=1 shows a live frame rate. Without it, nothing is created.
function createFpsBadge() {
  const badge = document.createElement("div");
  badge.id = "fps";
  badge.style.cssText =
    "position:fixed;left:4px;bottom:4px;z-index:99;padding:2px 6px;border-radius:6px;background:#000a;color:#7dffb0;font:12px/1.3 monospace;pointer-events:none";
  document.body.append(badge);
  let mean = 0,
    wait = 0;
  return (dt) => {
    if (dt <= 0 || dt > 0.5) return;
    mean = mean ? mix(mean, dt, 1 - Math.exp(-dt * 3)) : dt;
    wait -= dt;
    if (wait > 0) return;
    wait = 0.25;
    badge.textContent = Math.round(1 / mean) + " fps";
  };
}
const showFps = query.get("fps") === "1" ? createFpsBadge() : null;
function tick(ms) {
  const rawDt = prev ? (ms - prev) * 0.001 : 0.016;
  showFps?.(rawDt);
  const dt = clamp(rawDt, 0.001, 0.05);
  prev = ms;
  frame(dt);
  if (!isCoarse && state === "play") {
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
        if (fps < 52 && scale > 0.78) {
          // Remember the size that was too heavy, so quality doesn't bounce back to it.
          scaleCap = Math.max(0.78, scale - 0.04);
          scale = Math.max(0.78, scale * 0.9);
          resize();
        } else if (fps > 57 && scale < scaleCap) {
          scale = Math.min(scaleCap, scale + 0.06);
          resize();
        }
        clock = frames = 0;
      }
    }
  }
  requestAnimationFrame(tick);
}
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
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
function open() {
  frame(0);
  $("loading").hidden = true;
  if (!TEST || !location.search) requestAnimationFrame(tick);
}
function boot() {
  pick(startZone, dailyMode);
  mode("menu");
  if (TEST) {
    renderer.compile(scene, camera);
    open();
    runWarm();
    return;
  }
  // Start every opening shader at once, so they compile side by side.
  let shaders;
  try {
    shaders = renderer.compileAsync(scene, camera).catch(() => {});
  } catch {}
  const image = (async () => {
    while (!sky.image) await wait(8);
  })();
  // Shaders and sky get a short head start. Then the first frame draws in any case,
  // and the panorama fades in over the plain sky when it arrives.
  Promise.race([Promise.all([shaders, image]), wait(300)]).then(open);
  if (typeof requestIdleCallback === "function")
    requestIdleCallback(runWarm, { timeout: 1200 });
  else setTimeout(runWarm, 180);
}
// The opening farm is always here. Links to other worlds wait for their download, and
// fall back to the farm when it fails.
const opening = ready(startZone);
if (opening)
  opening.then(boot, () => {
    startZone = 7;
    dailyMode = false;
    boot();
  });
else boot();
