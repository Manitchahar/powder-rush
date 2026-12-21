import { names } from "./terrain.js";

const STORAGE_KEY = "pr-missions";
const DAILY_PREFIX = "daily-";
const ACTIVE_COUNT = 3;

const POOL = [
  {
    id: "close-2",
    event: "closeCall",
    label: "Pull 2 Close Calls",
    target: 2,
    reward: 50,
    perRun: true,
    mode: "sum",
  },
  {
    id: "trick-2",
    event: "trick",
    label: "Land 2 Air Tricks",
    target: 2,
    reward: 55,
    perRun: true,
    mode: "sum",
  },
  {
    id: "coins-25",
    event: "coins",
    label: "Collect 25 Coins",
    target: 25,
    reward: 40,
    perRun: true,
    mode: "sum",
  },
  {
    id: "overtake-2",
    event: "overtake",
    label: "Overtake 2 Rivals",
    target: 2,
    reward: 50,
    perRun: true,
    mode: "sum",
  },
  {
    id: "powerup-1",
    event: "powerup",
    label: "Grab a Power-up",
    target: 1,
    reward: 35,
    perRun: true,
    mode: "sum",
  },
  {
    id: "powerup-2",
    event: "powerup",
    label: "Pick up 2 Power-ups",
    target: 2,
    reward: 60,
    perRun: true,
    mode: "sum",
  },
  {
    id: "dist-350",
    event: "distance",
    label: "Reach 350 m",
    target: 350,
    reward: 40,
    perRun: true,
    mode: "max",
  },
  {
    id: "dist-500",
    event: "distance",
    label: "Reach 500 m",
    target: 500,
    reward: 60,
    perRun: true,
    mode: "max",
  },
  {
    id: "combo-3",
    event: "combo",
    label: "Hit ×3 Combo",
    target: 3,
    reward: 55,
    perRun: true,
    mode: "max",
  },
  {
    id: "combo-4",
    event: "combo",
    label: "Hit ×4 Fever",
    target: 4,
    reward: 80,
    perRun: true,
    mode: "max",
  },
  {
    id: "glass-1",
    event: "glass",
    label: "Smash a Window",
    target: 1,
    reward: 45,
    perRun: true,
    mode: "sum",
  },
  {
    id: "close-4",
    event: "closeCall",
    label: "Pull 4 Close Calls",
    target: 4,
    reward: 75,
    perRun: true,
    mode: "sum",
  },
  {
    id: "trick-4",
    event: "trick",
    label: "Land 4 Air Tricks",
    target: 4,
    reward: 80,
    perRun: true,
    mode: "sum",
  },
  {
    id: "coins-50",
    event: "coins",
    label: "Collect 50 Coins",
    target: 50,
    reward: 70,
    perRun: true,
    mode: "sum",
  },
  {
    id: "overtake-4",
    event: "overtake",
    label: "Overtake 4 Rivals",
    target: 4,
    reward: 75,
    perRun: true,
    mode: "sum",
  },
];

const BY_ID = new Map(POOL.map((m) => [m.id, m]));

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function utcDateStr(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dailyFor(dateStr = utcDateStr()) {
  const h = hashStr("powder-rush-daily:" + dateStr);
  const h2 = hashStr("powder-rush-zone:" + dateStr);
  const seed = (h % 99999998) + 1;
  const zone = h2 % names.length;
  return { dateStr, seed, zone };
}

function defaultRead(key) {
  try {
    return Number(localStorage.getItem("pr-" + key)) || 0;
  } catch {
    return 0;
  }
}

function defaultSave(key, val) {
  try {
    localStorage.setItem("pr-" + key, String(val));
  } catch {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.slots)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveState(slots, cursor) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ slots, cursor }));
  } catch {}
}

function makeSlot(def, progress = 0, done = false) {
  const clamped = Math.min(def.target, Math.max(0, Math.floor(progress)));
  return {
    id: def.id,
    progress: done ? def.target : clamped,
    done: !!done || clamped >= def.target,
  };
}

export function createMissions(read = defaultRead, save = defaultSave) {
  const readNum = typeof read === "function" ? read : defaultRead;
  const saveNum = typeof save === "function" ? save : defaultSave;

  let cursor = 0;
  let slots = [];

  function pickNext(existingSlots, excludeIds) {
    const usedIds = new Set(excludeIds);
    const usedEvents = new Set();
    for (const s of existingSlots) {
      if (!s) continue;
      usedIds.add(s.id);
      const def = BY_ID.get(s.id);
      if (def) usedEvents.add(def.event);
    }
    // Prefer a mission with a fresh event type not already active.
    for (let i = 0; i < POOL.length; i++) {
      const idx = (cursor + i) % POOL.length;
      const cand = POOL[idx];
      if (!usedIds.has(cand.id) && !usedEvents.has(cand.event)) {
        cursor = (idx + 1) % POOL.length;
        return makeSlot(cand);
      }
    }
    for (let i = 0; i < POOL.length; i++) {
      const idx = (cursor + i) % POOL.length;
      const cand = POOL[idx];
      if (!usedIds.has(cand.id)) {
        cursor = (idx + 1) % POOL.length;
        return makeSlot(cand);
      }
    }
    const fallback = POOL[cursor % POOL.length];
    cursor = (cursor + 1) % POOL.length;
    return makeSlot(fallback);
  }

  function hydrate() {
    const saved = loadState();
    if (saved) {
      cursor = Number.isInteger(saved.cursor) ? saved.cursor % POOL.length : 0;
      slots = saved.slots
        .slice(0, ACTIVE_COUNT)
        .filter((s) => s && BY_ID.has(s.id))
        .map((s) => makeSlot(BY_ID.get(s.id), s.progress, s.done));
    }
    while (slots.length < ACTIVE_COUNT) {
      slots.push(pickNext(slots, []));
    }
    saveState(slots, cursor);
  }

  hydrate();

  function dailyInfo() {
    const { dateStr, seed, zone } = dailyFor();
    const key = DAILY_PREFIX + dateStr;
    const best = Math.max(0, Math.floor(Number(readNum(key)) || 0));
    return {
      dateStr,
      seed,
      zone,
      best,
      saveBest(score) {
        const clean = Math.max(0, Math.floor(Number(score) || 0));
        const current = Math.max(0, Math.floor(Number(readNum(key)) || 0));
        if (clean > current) {
          saveNum(key, clean);
          return true;
        }
        return false;
      },
    };
  }

  // Use the same persisted slot and reward for the equivalent adventure goal.
  function objective(slot,adventure){
    const def=BY_ID.get(slot.id);
    if(adventure && def.event==="overtake")return {...def,event:"detour",label:"Take "+def.target+" Gold Gates"};
    return def;
  }
  function active(adventure=false) {
    return slots.map((slot) => {
      const def = objective(slot,adventure);
      return {
        id: def.id,
        label: def.label,
        target: def.target,
        progress: Math.min(def.target, Math.max(0, slot.progress)),
        reward: def.reward,
        done: !!slot.done,
      };
    });
  }

  function resetRun() {
    let changed = false;
    for (const slot of slots) {
      const def = BY_ID.get(slot.id);
      if (def.perRun && !slot.done && slot.progress !== 0) {
        slot.progress = 0;
        changed = true;
      }
    }
    if (changed) saveState(slots, cursor);
  }

  function track(event, value = 1, adventure=false) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return [];
    const newlyDone = [];
    for (const slot of slots) {
      if (slot.done) continue;
      const def = objective(slot,adventure);
      if (def.event !== event) continue;
      if (def.mode === "max") {
        slot.progress = Math.min(
          def.target,
          Math.max(slot.progress, Math.floor(amount)),
        );
      } else {
        slot.progress = Math.min(def.target, slot.progress + Math.floor(amount));
      }
      if (slot.progress >= def.target) {
        slot.progress = def.target;
        slot.done = true;
        newlyDone.push({ label: def.label, reward: def.reward });
      }
    }
    if (newlyDone.length) saveState(slots, cursor);
    return newlyDone;
  }

  function rotateCompleted() {
    const replacedIds = [];
    let changed = false;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].done) {
        replacedIds.push(slots[i].id);
        slots[i] = null;
        changed = true;
      }
    }
    if (!changed) return;
    for (let i = 0; i < slots.length; i++) {
      if (!slots[i]) slots[i] = pickNext(slots, replacedIds);
    }
    saveState(slots, cursor);
  }

  return {
    dailyInfo,
    active,
    resetRun,
    track,
    rotateCompleted,
  };
}