// Powder Rush — Procedural Web Audio Score, Living Biomes & SFX Engine
// Export: createSound() -> { unlock(), mute(boolean), update(speed, air, playing, region, distance), fx(name) }

const clamp01 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

const WORLD_SPAN = 624; // 3 * 208 m chapters per biome
const LANDMARK_LOCAL_S = 556;
const DROP_LOCAL_S = 262;

// Original 16-bar sunny alpine score in F Major (MIDI notes)
// Form: A (sunny slope) -> A' (playful answer) -> B (rooftop lift) -> C (summit dash)
const CHORDS = [
  // A
  [53, 57, 60, 64], // Fmaj7
  [52, 55, 60, 64], // C/E
  [50, 53, 57, 60], // Dm7
  [46, 53, 57, 62], // Bbmaj7
  // A'
  [53, 57, 60, 64], // Fmaj7
  [57, 60, 64, 67], // Am7
  [46, 53, 57, 62], // Bbmaj7
  [48, 55, 58, 62], // C9sus4 -> resolve feel
  // B
  [50, 53, 57, 60], // Dm7
  [46, 50, 53, 57], // Bbmaj7
  [53, 57, 60, 64], // Fmaj7
  [48, 52, 55, 60], // C
  // C
  [55, 58, 62, 65], // Gm7
  [57, 60, 64, 67], // Am7
  [46, 53, 57, 62], // Bbmaj7
  [48, 52, 55, 62], // Cadd9
];

const BASS_ROOTS = [
  41,
  40,
  38,
  34, // F  E  D  Bb
  41,
  45,
  34,
  36, // F  A  Bb C
  38,
  34,
  41,
  36, // D  Bb F  C
  43,
  45,
  34,
  36, // G  A  Bb C
];

const BASS_FIFTHS = [
  48, 43, 45, 41, 48, 52, 41, 43, 45, 41, 48, 43, 50, 52, 41, 43,
];

// 16th-note resolution per bar: arrays of [step(0..15), midiNote, durationInSteps, velocity]
const MELODY_BARS = [
  // A: Fmaj7 - bright joyful pickup motif
  [
    [0, 72, 2, 0.9],
    [3, 74, 1, 0.75],
    [4, 77, 3, 1.0],
    [8, 76, 2, 0.8],
    [10, 74, 2, 0.75],
    [12, 72, 3, 0.85],
  ],
  // C/E - breezy descent & bounce
  [
    [0, 76, 2, 0.9],
    [2, 79, 2, 0.8],
    [4, 76, 2, 0.85],
    [6, 72, 2, 0.75],
    [8, 74, 4, 0.9],
    [14, 72, 2, 0.7],
  ],
  // Dm7 - adventurous climb
  [
    [0, 69, 2, 0.85],
    [2, 72, 2, 0.8],
    [4, 74, 3, 0.95],
    [8, 77, 2, 0.9],
    [10, 76, 2, 0.8],
    [12, 74, 4, 0.85],
  ],
  // Bbmaj7 - sunlit landing
  [
    [0, 74, 2, 0.9],
    [4, 72, 2, 0.8],
    [6, 69, 2, 0.75],
    [8, 70, 5, 0.95],
    [14, 72, 2, 0.72],
  ],
  // A': Fmaj7 - playful skip
  [
    [0, 72, 2, 0.9],
    [3, 74, 1, 0.78],
    [4, 77, 2, 1.0],
    [6, 81, 2, 0.95],
    [8, 79, 2, 0.85],
    [10, 77, 2, 0.8],
    [12, 76, 3, 0.85],
  ],
  // Am7 - sparkling high turn
  [
    [0, 76, 2, 0.9],
    [2, 79, 2, 0.85],
    [4, 84, 3, 1.0],
    [8, 81, 2, 0.85],
    [10, 79, 2, 0.8],
    [12, 76, 3, 0.82],
  ],
  // Bbmaj7 - soaring glide
  [
    [0, 77, 3, 0.95],
    [4, 74, 2, 0.8],
    [6, 70, 2, 0.75],
    [8, 74, 2, 0.88],
    [10, 77, 2, 0.9],
    [12, 79, 4, 0.92],
  ],
  // C9sus4 - upbeat launch pad
  [
    [0, 79, 2, 0.95],
    [3, 77, 1, 0.8],
    [4, 74, 2, 0.85],
    [8, 72, 2, 0.82],
    [10, 74, 2, 0.85],
    [12, 76, 2, 0.9],
    [14, 79, 2, 0.95],
  ],
  // B: Dm7 - rooftop leap melody (higher register)
  [
    [0, 81, 3, 1.0],
    [4, 79, 2, 0.85],
    [6, 77, 2, 0.82],
    [8, 74, 3, 0.9],
    [12, 77, 2, 0.88],
    [14, 79, 2, 0.85],
  ],
  // Bbmaj7 - triumphant float
  [
    [0, 81, 2, 0.95],
    [2, 82, 2, 0.9],
    [4, 81, 2, 0.88],
    [6, 77, 2, 0.8],
    [8, 74, 4, 0.92],
    [12, 77, 4, 0.85],
  ],
  // Fmaj7 - golden sunshine answer
  [
    [0, 84, 3, 1.0],
    [4, 81, 2, 0.88],
    [6, 79, 2, 0.82],
    [8, 77, 2, 0.88],
    [10, 76, 2, 0.82],
    [12, 77, 4, 0.92],
  ],
  // C - cheeky rhythmic push
  [
    [0, 79, 2, 0.9],
    [3, 76, 1, 0.78],
    [4, 72, 2, 0.85],
    [6, 76, 2, 0.82],
    [8, 79, 3, 0.95],
    [12, 81, 2, 0.9],
    [14, 79, 2, 0.88],
  ],
  // C: Gm7 - sprint build
  [
    [0, 77, 2, 0.9],
    [2, 74, 2, 0.82],
    [4, 79, 2, 0.92],
    [6, 77, 2, 0.85],
    [8, 82, 3, 1.0],
    [12, 81, 2, 0.88],
    [14, 79, 2, 0.85],
  ],
  // Am7 - peak sparkle
  [
    [0, 84, 2, 1.0],
    [2, 81, 2, 0.88],
    [4, 79, 2, 0.85],
    [6, 76, 2, 0.8],
    [8, 79, 2, 0.9],
    [10, 81, 2, 0.92],
    [12, 84, 4, 1.0],
  ],
  // Bbmaj7 - big curve sweep
  [
    [0, 82, 2, 0.95],
    [2, 81, 2, 0.88],
    [4, 77, 2, 0.85],
    [6, 74, 2, 0.8],
    [8, 77, 2, 0.9],
    [10, 79, 2, 0.9],
    [12, 81, 4, 0.95],
  ],
  // Cadd9 - exuberant turnaround back to F
  [
    [0, 79, 2, 0.95],
    [2, 76, 2, 0.85],
    [4, 74, 2, 0.82],
    [6, 72, 2, 0.8],
    [8, 74, 2, 0.88],
    [10, 76, 2, 0.92],
    [12, 79, 2, 0.95],
    [14, 76, 2, 0.9],
  ],
];

const COIN_LADDER = [77, 79, 81, 84, 86, 89, 91, 93]; // F major pentatonic sparkle

const F_MAJOR_DEGREE = {
  5: 0, // F
  7: 1, // G
  9: 2, // A
  10: 3, // Bb
  0: 4, // C
  2: 5, // D
  4: 6, // E
};

// Seven distinct living biome musical & atmospheric profiles
// 0 Pine Valley, 1 Sunken Dunes, 2 Whale Lagoon, 3 Old Town,
// 4 Aurora Rift, 5 Ember Caldera, 6 Glowcap Forest
const BIOMES = [
  {
    name: "pine",
    rootShift: 0,
    scale: [0, 2, 4, 5, 7, 9, 11], // F Ionian (sunny alpine pop)
    openPad: false,
    bpmOffset: 0,
    swing: 0,
    leadStyle: "flute",
    arpStyle: "glock",
    drumStyle: "alpine",
    padCutoff: 1550,
    reverbMix: 0.22,
    snowBase: 620,
    snowSpan: 1450,
    windBase: 300,
    windLevel: 1.0,
    crispLevel: 1.0,
    shimmerBase: 0,
    bedType: "lowpass",
    bedFreq: 210,
    bedQ: 0.6,
    bedLevel: 0.014,
    droneMidi: 41,
    droneLevel: 0,
    nearFreq: [620, 2100],
    wildlifeMin: 1.8,
    wildlifeMax: 3.9,
    counterSteps: [2, 6, 11, 14],
    counterOct: 0,
  },
  {
    name: "dunes",
    rootShift: -2,
    scale: [0, 1, 4, 5, 7, 8, 10], // Eb Phrygian Dominant (sunlit desert caravan)
    openPad: true,
    bpmOffset: -2,
    swing: 0.06,
    leadStyle: "oud",
    arpStyle: "pluck",
    drumStyle: "desert",
    padCutoff: 1320,
    reverbMix: 0.27,
    snowBase: 260,
    snowSpan: 720,
    windBase: 190,
    windLevel: 1.25,
    crispLevel: 0.55,
    shimmerBase: 0.08,
    bedType: "bandpass",
    bedFreq: 170,
    bedQ: 1.4,
    bedLevel: 0.055,
    droneMidi: 39,
    droneLevel: 0.012,
    nearFreq: [440, 1450],
    wildlifeMin: 2.2,
    wildlifeMax: 4.5,
    counterSteps: [3, 6, 9, 13],
    counterOct: 0,
  },
  {
    name: "lagoon",
    rootShift: 2,
    scale: [0, 2, 4, 6, 7, 9, 11], // G Lydian (sparkling turquoise coast)
    openPad: false,
    bpmOffset: 2,
    swing: 0.08,
    leadStyle: "steel",
    arpStyle: "marimba",
    drumStyle: "island",
    padCutoff: 1850,
    reverbMix: 0.26,
    snowBase: 410,
    snowSpan: 980,
    windBase: 420,
    windLevel: 1.05,
    crispLevel: 0.9,
    shimmerBase: 0.14,
    bedType: "lowpass",
    bedFreq: 380,
    bedQ: 0.9,
    bedLevel: 0.095,
    droneMidi: 43,
    droneLevel: 0.008,
    nearFreq: [750, 2600],
    wildlifeMin: 2.0,
    wildlifeMax: 4.2,
    counterSteps: [2, 5, 10, 14],
    counterOct: 0,
  },
  {
    name: "town",
    rootShift: -3,
    scale: [0, 2, 3, 5, 7, 9, 10], // D Dorian (cozy twilight rooftops)
    openPad: false,
    bpmOffset: -4,
    swing: 0.1,
    leadStyle: "reed",
    arpStyle: "pizz",
    drumStyle: "clockwork",
    padCutoff: 1380,
    reverbMix: 0.29,
    snowBase: 760,
    snowSpan: 1020,
    windBase: 280,
    windLevel: 0.85,
    crispLevel: 0.72,
    shimmerBase: 0.04,
    bedType: "bandpass",
    bedFreq: 260,
    bedQ: 0.8,
    bedLevel: 0.036,
    droneMidi: 38,
    droneLevel: 0.006,
    nearFreq: [520, 1800],
    wildlifeMin: 2.4,
    wildlifeMax: 4.8,
    counterSteps: [2, 6, 10, 14],
    counterOct: -12,
  },
  {
    name: "aurora",
    rootShift: -1,
    scale: [0, 2, 3, 5, 7, 8, 10], // E Aeolian (crystalline northern lights)
    openPad: false,
    bpmOffset: -3,
    swing: 0,
    leadStyle: "celesta",
    arpStyle: "glass",
    drumStyle: "ice",
    padCutoff: 1950,
    reverbMix: 0.36,
    snowBase: 1120,
    snowSpan: 2050,
    windBase: 590,
    windLevel: 1.2,
    crispLevel: 0.82,
    shimmerBase: 0.56,
    bedType: "bandpass",
    bedFreq: 520,
    bedQ: 2.0,
    bedLevel: 0.048,
    droneMidi: 40,
    droneLevel: 0.026,
    nearFreq: [1100, 3600],
    wildlifeMin: 1.9,
    wildlifeMax: 4.0,
    counterSteps: [0, 6, 11, 15],
    counterOct: 12,
  },
  {
    name: "ember",
    rootShift: -3,
    scale: [0, 1, 3, 5, 7, 8, 10], // D Phrygian (fiery urgent caldera)
    openPad: true,
    bpmOffset: 5,
    swing: 0,
    leadStyle: "brass",
    arpStyle: "spark",
    drumStyle: "volcano",
    padCutoff: 1250,
    reverbMix: 0.24,
    snowBase: 200,
    snowSpan: 560,
    windBase: 135,
    windLevel: 1.15,
    crispLevel: 0.65,
    shimmerBase: 0.06,
    bedType: "lowpass",
    bedFreq: 130,
    bedQ: 1.1,
    bedLevel: 0.11,
    droneMidi: 38,
    droneLevel: 0.028,
    nearFreq: [320, 1400],
    wildlifeMin: 1.3,
    wildlifeMax: 3.1,
    counterSteps: [2, 6, 10, 14],
    counterOct: -12,
  },
  {
    name: "glowcap",
    rootShift: 4,
    scale: [0, 2, 4, 6, 7, 9, 11], // A Lydian (bioluminescent mushroom forest)
    openPad: false,
    bpmOffset: 1,
    swing: 0.07,
    leadStyle: "kalimba",
    arpStyle: "dew",
    drumStyle: "spore",
    padCutoff: 1720,
    reverbMix: 0.34,
    snowBase: 360,
    snowSpan: 880,
    windBase: 250,
    windLevel: 0.9,
    crispLevel: 0.6,
    shimmerBase: 0.44,
    bedType: "bandpass",
    bedFreq: 310,
    bedQ: 1.2,
    bedLevel: 0.052,
    droneMidi: 45,
    droneLevel: 0.022,
    nearFreq: [700, 2800],
    wildlifeMin: 1.4,
    wildlifeMax: 3.0,
    counterSteps: [3, 7, 11, 15],
    counterOct: 0,
  },
];

function mapMidiToBiome(midi, biomeIdx) {
  if (biomeIdx === 0) return midi;
  const cfg = BIOMES[biomeIdx];
  const pc = ((midi % 12) + 12) % 12;
  const deg = F_MAJOR_DEGREE[pc];
  if (deg === undefined) return midi + cfg.rootShift;
  const oct = Math.floor((midi - 5) / 12);
  return oct * 12 + 5 + cfg.rootShift + cfg.scale[deg];
}

function getBiomePadNotes(chord, biomeIdx) {
  const cfg = BIOMES[biomeIdx];
  if (!cfg.openPad) {
    return chord.map((n) => mapMidiToBiome(n, biomeIdx));
  }
  // Open, heroic triad/octave voicing for Phrygian & Phrygian Dominant biomes
  const rootMidi = chord[0];
  const rootMapped = mapMidiToBiome(rootMidi, biomeIdx);
  const pc = ((rootMidi % 12) + 12) % 12;
  const deg = F_MAJOR_DEGREE[pc] ?? 0;
  const oct = Math.floor((rootMidi - 5) / 12);
  const thirdDeg = (deg + 2) % 7;
  const thirdOct = oct + (deg + 2 >= 7 ? 1 : 0);
  const thirdMapped = thirdOct * 12 + 5 + cfg.rootShift + cfg.scale[thirdDeg];
  const fifthDeg = (deg + 4) % 7;
  const fifthOct = oct + (deg + 4 >= 7 ? 1 : 0);
  const fifthMapped = fifthOct * 12 + 5 + cfg.rootShift + cfg.scale[fifthDeg];
  // Avoid diminished tritone clash in the pad on Phrygian degree 4
  if (biomeIdx === 5 && deg === 4) {
    return [rootMapped, thirdMapped, rootMapped + 12];
  }
  return [rootMapped, thirdMapped, fifthMapped, rootMapped + 12];
}

function createWhiteNoiseBuffer(ctx, duration = 2) {
  const length = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function createPinkNoiseBuffer(ctx, duration = 2.5) {
  const length = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.065;
    b6 = white * 0.115926;
  }
  // Gentle crossfade at loop seam to prevent clicks
  const fade = Math.min(256, Math.floor(length * 0.02));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const endIdx = length - fade + i;
    data[endIdx] = data[endIdx] * (1 - t) + data[i] * t;
  }
  return buffer;
}

function createAlpineImpulse(ctx, duration = 1.25) {
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.6);
      const raw = (Math.random() * 2 - 1) * env;
      // Smooth high end slightly so reverb stays airy, never fizzing
      lp = lp * 0.58 + raw * 0.42;
      data[i] = lp * (i < 120 ? i / 120 : 1);
    }
  }
  return impulse;
}

function safeDisconnect(...nodes) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n) continue;
    try {
      n.disconnect();
    } catch (_) {
      // Already disconnected
    }
  }
}

export function createSound() {
  const isCoarse =
    (typeof matchMedia === "function" &&
      (() => {
        try {
          return matchMedia("(pointer: coarse)").matches;
        } catch {
          return false;
        }
      })()) ||
    (typeof innerWidth === "number" && innerWidth <= 820);
  const VOICE_BUDGET = isCoarse ? 20 : 48;
  const SCHED_INTERVAL_MS = isCoarse ? 50 : 30;
  const SCHED_LOOKAHEAD = isCoarse ? 0.16 : 0.12;
  const MIX_INTERVAL = isCoarse ? 0.032 : 0.014;
  let activeVoices = 0;

  let ctx = null;
  let initialized = false;
  let muted = false;
  let visListenerAdded = false;

  // Live game state (persists even before unlock)
  let speed = 0;
  let air = 0;
  let playing = false;
  let lastAir = 0;
  let peakAirInJump = 0;
  let distance = 0;
  let prevDistance = 0;
  let hasDistance = false;
  let coinCombo = 0;
  let coinStreak = 0;
  let lastCoinTime = -10;
  let lastCheerTime = -10;
  let lastChirrupTime = -10;
  let lastNearTime = -10;
  let lastDropCycle = -1;
  let lastLandmarkCycle = -1;
  let crashDuckUntil = 0;
  let nearPanToggle = 1;

  // Audio graph nodes
  let masterGain = null;
  let compressor = null;
  let musicBus = null;
  let musicDuckGain = null;
  let musicFilter = null;
  let musicGain = null;
  let sfxBus = null;
  let sfxGain = null;
  let reverbSend = null;
  let reverbNode = null;
  let reverbGain = null;
  let ambienceGain = null;
  let worldBus = null; // Wildlife, distant crowd cheers, subtle environmental cues

  // Continuous ambience nodes
  let biome = 0;
  let lastBiome = -1;
  let snowGain = null;
  let snowFilter = null;
  let snowCrispGain = null;
  let windGain = null;
  let windFilter = null;
  let airShimmerGain = null;
  let airShimmerFilter = null;
  let envBedFilter = null;
  let envBedGain = null;
  let droneOsc = null;
  let droneOsc2 = null;
  let droneFilter = null;
  let droneGain = null;

  // Reusable buffers
  let whiteBuf = null;
  let pinkBuf = null;

  // Sequencer & living-world scheduler state (all driven by the single 25ms timer)
  let schedulerTimer = null;
  let nextStepTime = 0;
  let stepIndex = 0; // 0..255 (16 bars * 16 steps)
  let phraseCount = 0;
  let nextWildlifeTime = 0.6;
  let nextPassTime = 1.4;
  let wildlifeCounter = 0;
  let lastUpdateStamp = 0;

  const isAudible = () =>
    Boolean(ctx && initialized && ctx.state === "running");

  // Helper: optional stereo panner (skip node creation when centered)
  function connectPanned(sourceNode, destNode, panValue, time) {
    if (!ctx || !ctx.createStereoPanner || Math.abs(panValue || 0) < 0.02) {
      sourceNode.connect(destNode);
      return null;
    }
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(panValue, -1, 1), time);
    sourceNode.connect(panner);
    panner.connect(destNode);
    return panner;
  }

  function trackVoice(node, cleanup) {
    activeVoices++;
    node.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
      node.onended = null;
      cleanup();
    };
  }

  function initGraph() {
    if (initialized) return;
    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return;

    ctx = new AudioCtx({ latencyHint: "interactive" });

    // Reusable noise & IR buffers (allocated once, tighter on mobile)
    whiteBuf = createWhiteNoiseBuffer(ctx, isCoarse ? 1.2 : 1.5);
    pinkBuf = createPinkNoiseBuffer(ctx, isCoarse ? 1.5 : 2.0);

    // Master bus & gentle glue compressor/limiter to avoid clipping
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.14;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.88;

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Shared airy reverb send (lightweight slapback delay on mobile, no FFT ConvolverNode)
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 1;
    reverbGain = ctx.createGain();

    if (isCoarse) {
      reverbNode = ctx.createDelay(0.14);
      reverbNode.delayTime.value = 0.14;
      reverbGain.gain.value = 0.16;
      reverbSend.connect(reverbNode);
      reverbNode.connect(reverbGain);
      reverbGain.connect(compressor);
    } else {
      reverbNode = ctx.createConvolver();
      reverbNode.buffer = createAlpineImpulse(ctx, 1.05);
      reverbGain.gain.value = BIOMES[biome].reverbMix;

      const reverbHighpass = ctx.createBiquadFilter();
      reverbHighpass.type = "highpass";
      reverbHighpass.frequency.value = 240;

      reverbSend.connect(reverbHighpass);
      reverbHighpass.connect(reverbNode);
      reverbNode.connect(reverbGain);
      reverbGain.connect(compressor);
    }

    // Music bus: musicBus -> musicDuckGain -> musicFilter -> musicGain -> compressor
    musicBus = ctx.createGain();
    musicBus.gain.value = 1;
    musicDuckGain = ctx.createGain();
    musicDuckGain.gain.value = 1;
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = "lowpass";
    musicFilter.frequency.value = 3200;
    musicFilter.Q.value = 0.7;
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.54;

    musicBus.connect(musicDuckGain);
    musicDuckGain.connect(musicFilter);
    musicFilter.connect(musicGain);
    musicGain.connect(compressor);

    // SFX bus
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 1;
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.76;
    sfxBus.connect(sfxGain);
    sfxGain.connect(compressor);

    // World/living-environment bus (wildlife, distant cheers, environmental swells)
    worldBus = ctx.createGain();
    worldBus.gain.value = 0.84;
    worldBus.connect(compressor);

    // Ambience continuous bus (surface glide + wind + shimmer + biome bed + subtle harmonic drone)
    ambienceGain = ctx.createGain();
    ambienceGain.gain.value = 0.68;
    ambienceGain.connect(compressor);

    // Surface carve continuous loop (pink noise -> warm low-mid sled glide)
    const snowSrc = ctx.createBufferSource();
    snowSrc.buffer = pinkBuf;
    snowSrc.loop = true;
    snowFilter = ctx.createBiquadFilter();
    snowFilter.type = "bandpass";
    snowFilter.frequency.value = 900;
    snowFilter.Q.value = 0.85;
    snowGain = ctx.createGain();
    snowGain.gain.value = 0;
    snowSrc.connect(snowFilter);
    snowFilter.connect(snowGain);
    snowGain.connect(ambienceGain);

    // Crisp granular top layer for snow/water/stone edge spray
    const snowCrispFilter = ctx.createBiquadFilter();
    snowCrispFilter.type = "highpass";
    snowCrispFilter.frequency.value = 2600;
    snowCrispGain = ctx.createGain();
    snowCrispGain.gain.value = 0;
    snowSrc.connect(snowCrispFilter);
    snowCrispFilter.connect(snowCrispGain);
    snowCrispGain.connect(ambienceGain);
    snowSrc.start();

    // Wind rush continuous loop (pink noise -> sweeping biome breeze)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuf;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 380;
    windFilter.Q.value = 1.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambienceGain);
    windSrc.start();

    // Airborne float shimmer + magical canopy/aurora air
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = whiteBuf;
    airSrc.loop = true;
    airShimmerFilter = ctx.createBiquadFilter();
    airShimmerFilter.type = "bandpass";
    airShimmerFilter.frequency.value = 2200;
    airShimmerFilter.Q.value = 3.2;
    airShimmerGain = ctx.createGain();
    airShimmerGain.gain.value = 0;
    airSrc.connect(airShimmerFilter);
    airShimmerFilter.connect(airShimmerGain);
    airShimmerGain.connect(ambienceGain);
    airShimmerGain.connect(reverbSend);
    airSrc.start();

    // Biome environment continuous bed (surf roll, caldera rumble, desert canyon drift, town hush)
    const envBedSrc = ctx.createBufferSource();
    envBedSrc.buffer = pinkBuf;
    envBedSrc.loop = true;
    envBedFilter = ctx.createBiquadFilter();
    envBedFilter.type = BIOMES[biome].bedType;
    envBedFilter.frequency.value = BIOMES[biome].bedFreq;
    envBedFilter.Q.value = BIOMES[biome].bedQ;
    envBedGain = ctx.createGain();
    envBedGain.gain.value = 0;
    envBedSrc.connect(envBedFilter);
    envBedFilter.connect(envBedGain);
    envBedGain.connect(ambienceGain);
    envBedSrc.start(0, 0.7);

    // Subtle harmonic world drone (aurora hum, ember warmth, glowcap resonance)
    droneOsc = ctx.createOscillator();
    droneOsc.type = "sine";
    droneOsc.frequency.value = midiToFreq(BIOMES[biome].droneMidi);
    droneOsc2 = ctx.createOscillator();
    droneOsc2.type = "triangle";
    droneOsc2.frequency.value = midiToFreq(BIOMES[biome].droneMidi + 7);
    const drone2Gain = ctx.createGain();
    drone2Gain.gain.value = 0.35;
    droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 360;
    droneGain = ctx.createGain();
    droneGain.gain.value = 0;
    droneOsc.connect(droneFilter);
    droneOsc2.connect(drone2Gain);
    drone2Gain.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(ambienceGain);
    droneGain.connect(reverbSend);
    droneOsc.start();
    droneOsc2.start();

    initialized = true;
    if (!visListenerAdded && typeof document !== "undefined") {
      visListenerAdded = true;
      document.addEventListener("visibilitychange", () => {
        if (document.hidden || muted) {
          stopScheduler();
        } else if (isAudible()) {
          const now = ctx.currentTime;
          nextStepTime = now + 0.05;
          nextWildlifeTime = Math.max(nextWildlifeTime, now + 0.5);
          nextPassTime = Math.max(nextPassTime, now + 1.0);
          startScheduler();
        }
      });
    }
    const now = ctx.currentTime;
    nextStepTime = now + 0.05;
    nextWildlifeTime = now + 0.45;
    nextPassTime = now + 1.1;
    applyDynamicMix(true);
    if (!muted && !(typeof document !== "undefined" && document.hidden)) {
      startScheduler();
    }
  }

  function startScheduler() {
    if (schedulerTimer !== null || muted) return;
    if (typeof document !== "undefined" && document.hidden) return;
    schedulerTimer = window.setInterval(scheduleTick, SCHED_INTERVAL_MS);
  }

  function stopScheduler() {
    if (schedulerTimer !== null) {
      window.clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function getStepDuration() {
    const cfg = BIOMES[biome];
    // Dynamic tempo: cozy menu -> exhilarating downhill run + biome feel
    const baseBpm = playing
      ? 132 + speed * 11 + cfg.bpmOffset
      : 124 + cfg.bpmOffset * 0.5;
    const bpm = clamp(baseBpm, 114, 152);
    return 60 / bpm / 4; // 16th note in seconds
  }

  // ---- Generic Transient Building Blocks (always self-disconnect) ----

  function playWorldTone({
    time,
    type = "sine",
    startFreq,
    endFreq,
    midFreq,
    midRatio = 0.45,
    duration,
    gainPeak,
    attack = 0.01,
    toReverb = 0.32,
    pan = 0,
    bus = worldBus,
    vibratoHz = 0,
    vibratoDepth = 0,
    filterType = null,
    filterFreq = 2000,
    filterQ = 1,
  }) {
    if (!bus) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    const f0 = Math.max(20, startFreq);
    osc.frequency.setValueAtTime(f0, time);
    if (midFreq && midFreq > 20) {
      osc.frequency.exponentialRampToValueAtTime(
        midFreq,
        time + duration * midRatio,
      );
    }
    if (endFreq && endFreq !== (midFreq || startFreq)) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        time + duration,
      );
    }

    let lfo = null;
    let lfoGain = null;
    if (vibratoHz > 0 && vibratoDepth > 0) {
      lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(vibratoHz, time);
      lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(vibratoDepth, time);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(time);
      lfo.stop(time + duration + 0.04);
    }

    let filter = null;
    if (filterType) {
      filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(Math.max(40, filterFreq), time);
      filter.Q.value = filterQ;
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, gainPeak),
      time + Math.min(attack, duration * 0.4),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    if (filter) {
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    const panner = connectPanned(gain, bus, pan, time);
    let send = null;
    if (toReverb > 0) {
      send = ctx.createGain();
      send.gain.value = toReverb;
      (panner || gain).connect(send);
      send.connect(reverbSend);
    }

    osc.start(time);
    osc.stop(time + duration + 0.03);
    trackVoice(osc, () =>
      safeDisconnect(osc, lfo, lfoGain, filter, gain, panner, send),
    );
  }

  function playWorldNoise({
    time,
    buffer,
    filterType = "bandpass",
    startFreq,
    endFreq,
    q = 1,
    duration,
    gainPeak,
    attack = 0.02,
    toReverb = 0.25,
    pan = 0,
    bus = worldBus,
  }) {
    if (!bus || !buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), time);
    if (endFreq && endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        time + duration,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, gainPeak),
      time + Math.min(attack, duration * 0.35),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);

    const panner = connectPanned(gain, bus, pan, time);
    let send = null;
    if (toReverb > 0) {
      send = ctx.createGain();
      send.gain.value = toReverb;
      (panner || gain).connect(send);
      send.connect(reverbSend);
    }

    src.start(time, Math.random() * 1.1);
    src.stop(time + duration + 0.025);
    trackVoice(src, () => safeDisconnect(src, filter, gain, panner, send));
  }

  // ---- Synthesized Music Instruments (Biome-Adaptive) ----

  function playPadChord(time, notes, duration, velocity) {
    if (!musicBus) return;
    const cfg = BIOMES[biome];
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(
      playing ? cfg.padCutoff + speed * 620 : cfg.padCutoff * 0.68,
      time,
    );
    lp.Q.value = biome === 4 ? 1.1 : 0.5;

    const send = ctx.createGain();
    send.gain.value = playing ? cfg.reverbMix + 0.04 : cfg.reverbMix + 0.14;

    const peak = velocity * (playing ? 0.044 : 0.038);
    bus.gain.setValueAtTime(0.0001, time);
    bus.gain.linearRampToValueAtTime(
      peak,
      time + (biome === 4 ? 0.055 : 0.026),
    );
    bus.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * 0.6),
      time + duration * 0.4,
    );
    bus.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.16);

    bus.connect(lp);
    lp.connect(musicBus);
    lp.connect(send);
    send.connect(reverbSend);

    const oscs = [];
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      if (biome === 5 && i === 0) osc.type = "sawtooth";
      else if (biome === 4) osc.type = "sine";
      else if (biome === 3) osc.type = i % 2 === 0 ? "triangle" : "sine";
      else osc.type = i === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(midiToFreq(notes[i]), time);
      osc.detune.setValueAtTime(
        (i - (notes.length - 1) * 0.5) *
          (biome === 3 || biome === 4 ? 5.2 : 3.5),
        time,
      );
      osc.connect(bus);
      osc.start(time);
      osc.stop(time + duration + 0.2);
      oscs.push(osc);
    }

    const lastOsc = oscs[oscs.length - 1];
    trackVoice(lastOsc, () => safeDisconnect(...oscs, bus, lp, send));
  }

  function playBass(time, midi, duration, velocity) {
    if (!musicBus) return;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = biome === 5 ? "sawtooth" : biome === 1 ? "triangle" : "triangle";
    osc.frequency.setValueAtTime(freq, time);
    sub.type = "sine";
    sub.frequency.setValueAtTime(freq * 0.5, time);

    const subGain = ctx.createGain();
    subGain.gain.value = biome === 5 ? 0.5 : 0.4;

    const cutoffBase = biome === 5 ? 920 : biome === 4 ? 540 : 740;
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoffBase + speed * 380, time);
    lp.frequency.exponentialRampToValueAtTime(
      biome === 5 ? 180 : 210,
      time + Math.min(duration, 0.22),
    );
    lp.Q.value = biome === 5 ? 2.0 : 1.0;

    const peak = velocity * (playing ? (biome === 5 ? 0.165 : 0.175) : 0.075);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * (biome === 1 || biome === 6 ? 0.35 : 0.45)),
      time + duration * 0.55,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.04);

    osc.connect(lp);
    sub.connect(subGain);
    subGain.connect(lp);
    lp.connect(gain);
    gain.connect(musicBus);

    const stopAt = time + duration + 0.06;
    osc.start(time);
    sub.start(time);
    osc.stop(stopAt);
    sub.stop(stopAt);
    trackVoice(osc, () => safeDisconnect(osc, sub, subGain, lp, gain));
  }

  function playLead(time, midi, duration, velocity) {
    if (!musicBus) return;
    const style = BIOMES[biome].leadStyle;
    const freq = midiToFreq(midi);

    if (style === "oud") {
      // Warm plucked desert string + subtle ornament slide
      const osc = ctx.createOscillator();
      const over = ctx.createOscillator();
      const overG = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const send = ctx.createGain();
      osc.type = "sawtooth";
      over.type = "triangle";
      const grace = velocity >= 0.9 ? 0.944 : 1;
      osc.frequency.setValueAtTime(freq * grace, time);
      osc.frequency.exponentialRampToValueAtTime(freq, time + 0.026);
      over.frequency.setValueAtTime(freq * 2, time);
      overG.gain.value = 0.18;
      bp.type = "lowpass";
      bp.frequency.setValueAtTime(2800 + speed * 900, time);
      bp.frequency.exponentialRampToValueAtTime(720, time + duration * 0.9);
      bp.Q.value = 1.8;
      const peak = velocity * (playing ? 0.12 : 0.05);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.005);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        time + Math.max(0.11, duration * 0.95),
      );
      send.gain.value = 0.3;
      osc.connect(bp);
      over.connect(overG);
      overG.connect(bp);
      bp.connect(gain);
      gain.connect(musicBus);
      gain.connect(send);
      send.connect(reverbSend);
      const stopAt = time + Math.max(0.13, duration) + 0.05;
      osc.start(time);
      over.start(time);
      osc.stop(stopAt);
      over.stop(stopAt);
      trackVoice(osc, () => safeDisconnect(osc, over, overG, bp, gain, send));
      return;
    }

    if (style === "steel") {
      // Bright sunny steel-drum lead
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const harmG = ctx.createGain();
      const gain = ctx.createGain();
      const send = ctx.createGain();
      osc.type = "sine";
      harm.type = "triangle";
      osc.frequency.setValueAtTime(freq * 1.015, time);
      osc.frequency.exponentialRampToValueAtTime(freq, time + 0.018);
      harm.frequency.setValueAtTime(freq * 2.0, time);
      harmG.gain.value = 0.32;
      const peak = velocity * (playing ? 0.125 : 0.05);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        time + Math.max(0.14, duration * 1.05),
      );
      send.gain.value = 0.28 + air * 0.16;
      osc.connect(gain);
      harm.connect(harmG);
      harmG.connect(gain);
      gain.connect(musicBus);
      gain.connect(send);
      send.connect(reverbSend);
      const stopAt = time + Math.max(0.16, duration * 1.05) + 0.05;
      osc.start(time);
      harm.start(time);
      osc.stop(stopAt);
      harm.stop(stopAt);
      trackVoice(osc, () => safeDisconnect(osc, harm, harmG, gain, send));
      return;
    }

    if (style === "kalimba") {
      // Hollow playful bioluminescent kalimba pluck
      const osc = ctx.createOscillator();
      const over = ctx.createOscillator();
      const overG = ctx.createGain();
      const gain = ctx.createGain();
      const send = ctx.createGain();
      osc.type = "sine";
      over.type = "sine";
      osc.frequency.setValueAtTime(freq, time);
      over.frequency.setValueAtTime(freq * 3.0, time);
      overG.gain.setValueAtTime(0.24, time);
      overG.gain.exponentialRampToValueAtTime(0.01, time + 0.06);
      const peak = velocity * (playing ? 0.13 : 0.055);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        time + Math.max(0.16, duration * 1.1),
      );
      send.gain.value = 0.36;
      osc.connect(gain);
      over.connect(overG);
      overG.connect(gain);
      gain.connect(musicBus);
      gain.connect(send);
      send.connect(reverbSend);
      const stopAt = time + Math.max(0.18, duration * 1.1) + 0.05;
      osc.start(time);
      over.start(time);
      osc.stop(stopAt);
      over.stop(stopAt);
      trackVoice(osc, () => safeDisconnect(osc, over, overG, gain, send));
      return;
    }

    if (style === "celesta") {
      // Shimmering crystalline aurora ice-bell
      const osc = ctx.createOscillator();
      const bell = ctx.createOscillator();
      const bellG = ctx.createGain();
      const gain = ctx.createGain();
      const send = ctx.createGain();
      osc.type = "sine";
      bell.type = "sine";
      osc.frequency.setValueAtTime(freq, time);
      bell.frequency.setValueAtTime(freq * 2.756, time);
      bellG.gain.setValueAtTime(0.14, time);
      bellG.gain.exponentialRampToValueAtTime(0.005, time + 0.14);
      const peak = velocity * (playing ? 0.11 : 0.048);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        time + Math.max(0.24, duration * 1.35),
      );
      send.gain.value = 0.45;
      osc.connect(gain);
      bell.connect(bellG);
      bellG.connect(gain);
      gain.connect(musicBus);
      gain.connect(send);
      send.connect(reverbSend);
      const stopAt = time + Math.max(0.26, duration * 1.35) + 0.06;
      osc.start(time);
      bell.start(time);
      osc.stop(stopAt);
      bell.stop(stopAt);
      trackVoice(osc, () => safeDisconnect(osc, bell, bellG, gain, send));
      return;
    }

    // Default / flute (Pine Valley), reed (Old Town), brass (Ember Caldera)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix2 = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const send = ctx.createGain();

    if (style === "brass") {
      osc1.type = "sawtooth";
      osc2.type = "triangle";
      osc2.detune.setValueAtTime(7, time);
      mix2.gain.value = 0.52;
    } else if (style === "reed") {
      osc1.type = "triangle";
      osc2.type = "square";
      osc2.detune.setValueAtTime(6.5, time);
      mix2.gain.value = 0.09;
    } else {
      osc1.type = "triangle";
      osc2.type = "sawtooth";
      osc2.detune.setValueAtTime(4.5, time);
      mix2.gain.value = playing ? 0.16 + speed * 0.1 + air * 0.08 : 0.06;
    }

    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq, time);

    if (velocity >= 0.95 && playing && style !== "reed") {
      osc1.frequency.setValueAtTime(freq * 0.972, time);
      osc1.frequency.exponentialRampToValueAtTime(freq, time + 0.022);
    }

    filter.type = "lowpass";
    const brightness =
      style === "brass"
        ? 1750 + speed * 1650 + air * 1000
        : style === "reed"
          ? 1500 + speed * 900 + air * 900
          : playing
            ? 2100 + speed * 1400 + air * 1300
            : 1200;
    filter.frequency.setValueAtTime(brightness * 1.25, time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(450, brightness * 0.62),
      time + duration,
    );
    filter.Q.value = style === "brass" ? 1.7 : 1.0;

    const peak =
      velocity * (playing ? (style === "brass" ? 0.09 : 0.12) : 0.046);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(
      peak,
      time + (style === "reed" ? 0.02 : 0.012),
    );
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * 0.56),
      time + duration * 0.45,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.09);

    send.gain.value =
      style === "reed" ? 0.34 : playing ? 0.22 + air * 0.22 : 0.36;

    osc1.connect(filter);
    osc2.connect(mix2);
    mix2.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);
    gain.connect(send);
    send.connect(reverbSend);

    const stopAt = time + duration + 0.12;
    osc1.start(time);
    osc2.start(time);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    trackVoice(osc1, () => safeDisconnect(osc1, osc2, mix2, filter, gain, send));
  }

  function playSparkleBell(time, midi, duration, velocity, pan = 0) {
    if (!musicBus || activeVoices >= VOICE_BUDGET) return;
    const arpStyle = BIOMES[biome].arpStyle;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const overGain = ctx.createGain();
    const gain = ctx.createGain();
    const send = ctx.createGain();

    osc.type =
      arpStyle === "pizz" || arpStyle === "pluck" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(freq, time);
    overtone.type = arpStyle === "spark" ? "triangle" : "sine";
    const overRatio =
      arpStyle === "glass"
        ? 3.0
        : arpStyle === "marimba" || arpStyle === "dew"
          ? 2.0
          : arpStyle === "spark"
            ? 1.5
            : 2.0;
    overtone.frequency.setValueAtTime(freq * overRatio, time);
    overGain.gain.value = arpStyle === "glass" ? 0.18 : 0.24;

    const peak = velocity * (arpStyle === "pizz" ? 0.056 : 0.048);
    const dur =
      arpStyle === "pizz" || arpStyle === "pluck"
        ? Math.min(duration, 0.16)
        : duration;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    send.gain.value = arpStyle === "glass" || arpStyle === "dew" ? 0.48 : 0.36;

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    const panner = connectPanned(gain, musicBus, pan, time);
    (panner || gain).connect(send);
    send.connect(reverbSend);

    const stopAt = time + dur + 0.03;
    osc.start(time);
    overtone.start(time);
    osc.stop(stopAt);
    overtone.stop(stopAt);
    trackVoice(osc, () =>
      safeDisconnect(osc, overtone, overGain, gain, panner, send),
    );
  }

  function playCounterMotif(time, midi, duration, velocity, pan) {
    // Delicate stereo call-and-response layer evolving across chapters & bars
    playSparkleBell(time, midi, duration, velocity * 0.85, pan);
  }

  function playKick(time, velocity = 1) {
    if (!musicBus) return;
    const ds = BIOMES[biome].drumStyle;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const fStart =
      ds === "desert" ? 118 : ds === "volcano" ? 158 : ds === "ice" ? 128 : 142;
    const fEnd = ds === "desert" ? 68 : ds === "volcano" ? 42 : 48;
    osc.frequency.setValueAtTime(fStart, time);
    osc.frequency.exponentialRampToValueAtTime(
      fEnd,
      time + (ds === "volcano" ? 0.12 : 0.095),
    );

    const peak =
      (ds === "ice" ? 0.17 : ds === "volcano" ? 0.27 : 0.23) * velocity;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      time + (ds === "volcano" ? 0.19 : 0.15),
    );

    osc.connect(gain);
    gain.connect(musicBus);
    osc.start(time);
    osc.stop(time + 0.21);
    trackVoice(osc, () => safeDisconnect(osc, gain));

    if (time > crashDuckUntil && musicDuckGain) {
      musicDuckGain.gain.cancelScheduledValues(time);
      musicDuckGain.gain.setValueAtTime(0.92, time);
      musicDuckGain.gain.linearRampToValueAtTime(1.0, time + 0.11);
    }
  }

  function playSnare(time, velocity = 1) {
    if (!musicBus || !whiteBuf) return;
    const ds = BIOMES[biome].drumStyle;

    // Clave / woodblock replacement in island & spore biomes for organic character
    if (ds === "island" || ds === "spore") {
      playWorldTone({
        time,
        type: "triangle",
        startFreq: ds === "island" ? 1050 : 620,
        endFreq: ds === "island" ? 780 : 410,
        duration: 0.055,
        gainPeak: 0.095 * velocity,
        attack: 0.002,
        toReverb: 0.2,
        pan: ds === "spore" ? (Math.random() - 0.5) * 0.45 : 0.18,
        bus: musicBus,
      });
      return;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(
      ds === "ice"
        ? 3100
        : ds === "volcano"
          ? 1650
          : ds === "clockwork"
            ? 2600
            : 1950,
      time,
    );
    bp.Q.value = ds === "ice" ? 2.4 : 1.1;

    const nGain = ctx.createGain();
    const peak =
      (ds === "ice" ? 0.068 : ds === "volcano" ? 0.125 : 0.105) * velocity;
    nGain.gain.setValueAtTime(0.0001, time);
    nGain.gain.linearRampToValueAtTime(peak, time + 0.003);
    nGain.gain.exponentialRampToValueAtTime(
      0.0001,
      time + (ds === "clockwork" ? 0.06 : 0.095),
    );

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(musicBus);
    noise.start(time, Math.random() * 0.8);
    noise.stop(time + 0.11);
    trackVoice(noise, () => safeDisconnect(noise, bp, nGain));

    // Crisp body tap
    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = "triangle";
    body.frequency.setValueAtTime(ds === "desert" ? 290 : 220, time);
    body.frequency.exponentialRampToValueAtTime(
      ds === "desert" ? 165 : 130,
      time + 0.045,
    );
    bGain.gain.setValueAtTime(
      (ds === "desert" ? 0.09 : 0.072) * velocity,
      time,
    );
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
    body.connect(bGain);
    bGain.connect(musicBus);
    body.start(time);
    body.stop(time + 0.07);
    trackVoice(body, () => safeDisconnect(body, bGain));
  }

  function playShaker(time, open = false, velocity = 1) {
    if (!musicBus || !whiteBuf) return;
    const ds = BIOMES[biome].drumStyle;
    const src = ctx.createBufferSource();
    src.buffer = whiteBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(
      open ? 5000 : ds === "ice" ? 7800 : ds === "desert" ? 5900 : 6800,
      time,
    );

    const dur = open ? 0.11 : ds === "desert" ? 0.046 : 0.036;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(
      (open ? 0.042 : 0.031) * velocity,
      time + 0.004,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(musicBus);
    src.start(time, Math.random() * 1.2);
    src.stop(time + dur + 0.015);
    trackVoice(src, () => safeDisconnect(src, hp, gain));
  }

  // ---- Living World Atmospheric Wildlife & Near-Pass Sounds ----

  function playWildlifeEvent(now) {
    if (!worldBus) return;
    const cfg = BIOMES[biome];
    if (activeVoices >= VOICE_BUDGET - 4) {
      nextWildlifeTime = now + cfg.wildlifeMin;
      return;
    }
    const side =
      (wildlifeCounter % 2 === 0 ? 1 : -1) * (0.45 + Math.random() * 0.48);
    const kind = wildlifeCounter % 3;
    wildlifeCounter++;

    const localS = hasDistance
      ? ((Math.max(0, distance) % WORLD_SPAN) + WORLD_SPAN) % WORLD_SPAN
      : 0;

    if (biome === 0) {
      // Pine Valley: alpine birds, distant penguin colony peeps, soft pine-bell breeze
      if (kind === 0) {
        const base = 1780 + Math.random() * 480;
        for (let i = 0; i < 3; i++) {
          const t = now + i * 0.11;
          playWorldTone({
            time: t,
            type: "sine",
            startFreq: base * (i === 1 ? 1.18 : 1),
            endFreq: base * (i === 2 ? 0.86 : 1.32),
            duration: 0.085,
            gainPeak: 0.022,
            attack: 0.008,
            toReverb: 0.42,
            pan: side,
          });
        }
      } else if (kind === 1) {
        // Distant penguin flock calls
        const f = 520 + Math.random() * 120;
        playWorldTone({
          time: now,
          type: "triangle",
          startFreq: f * 0.9,
          midFreq: f * 1.28,
          endFreq: f * 1.05,
          duration: 0.16,
          gainPeak: 0.026,
          attack: 0.015,
          filterType: "bandpass",
          filterFreq: 1350,
          filterQ: 1.5,
          toReverb: 0.5,
          pan: side,
        });
        playWorldTone({
          time: now + 0.19,
          type: "triangle",
          startFreq: f * 1.02,
          endFreq: f * 1.35,
          duration: 0.12,
          gainPeak: 0.02,
          attack: 0.012,
          filterType: "bandpass",
          filterFreq: 1500,
          filterQ: 1.6,
          toReverb: 0.52,
          pan: side * 0.85,
        });
      } else {
        // Delicate distant alpine chalet bell shimmer
        const bellMidi = mapMidiToBiome(84 + (wildlifeCounter % 2) * 5, biome);
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: midiToFreq(bellMidi),
          duration: 0.55,
          gainPeak: 0.018,
          attack: 0.008,
          toReverb: 0.58,
          pan: side,
        });
      }
    } else if (biome === 1) {
      // Sunken Dunes: hawk cry, desert sand rattle/cicada, caravan brass bell
      if (kind === 0) {
        playWorldTone({
          time: now,
          type: "sawtooth",
          startFreq: 1980 + Math.random() * 240,
          endFreq: 960,
          duration: 0.58,
          gainPeak: 0.02,
          attack: 0.05,
          filterType: "bandpass",
          filterFreq: 1550,
          filterQ: 3.8,
          toReverb: 0.55,
          pan: side,
        });
      } else if (kind === 1) {
        // Warm shifting dune wind gust + delicate dry cicada shimmer
        playWorldNoise({
          time: now,
          buffer: pinkBuf,
          filterType: "bandpass",
          startFreq: 420,
          endFreq: 980,
          q: 3.5,
          duration: 0.9,
          gainPeak: 0.048,
          attack: 0.25,
          toReverb: 0.38,
          pan: side,
        });
      } else {
        // Distant caravan bronze bell
        const f = midiToFreq(
          mapMidiToBiome(72 + (wildlifeCounter % 2) * 7, biome),
        );
        playWorldTone({
          time: now,
          type: "triangle",
          startFreq: f,
          duration: 0.65,
          gainPeak: 0.024,
          attack: 0.006,
          toReverb: 0.55,
          pan: side,
        });
      }
    } else if (biome === 2) {
      // Whale Lagoon: haunting distant whale song, playful seagulls, distant foghorn near lighthouse
      if (kind === 0) {
        const wBase = 175 + Math.random() * 45;
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: wBase * 1.45,
          midFreq: wBase * 0.92,
          endFreq: wBase * 1.25,
          midRatio: 0.55,
          duration: 1.55,
          gainPeak: 0.042,
          attack: 0.28,
          vibratoHz: 4.5,
          vibratoDepth: 6,
          toReverb: 0.66,
          pan: side,
        });
      } else if (kind === 1) {
        // Seagull pair
        for (let i = 0; i < 2; i++) {
          const t = now + i * 0.22;
          playWorldTone({
            time: t,
            type: "triangle",
            startFreq: 1380 + i * 90,
            midFreq: 2150,
            endFreq: 1220,
            midRatio: 0.32,
            duration: 0.22,
            gainPeak: 0.022,
            attack: 0.03,
            filterType: "bandpass",
            filterFreq: 1750,
            filterQ: 2.2,
            toReverb: 0.45,
            pan: side,
          });
        }
      } else if (localS > 380) {
        // Distant lighthouse warm foghorn when approaching the beacon
        playWorldTone({
          time: now,
          type: "sawtooth",
          startFreq: 98,
          endFreq: 94,
          duration: 1.35,
          gainPeak: 0.03,
          attack: 0.25,
          filterType: "lowpass",
          filterFreq: 260,
          toReverb: 0.6,
          pan: side * 0.7,
        });
      } else {
        // Sparkling sea spray bubbles
        for (let i = 0; i < 3; i++) {
          playWorldTone({
            time: now + i * 0.075,
            type: "sine",
            startFreq: 480 + i * 160 + Math.random() * 90,
            endFreq: 980 + i * 210,
            duration: 0.07,
            gainPeak: 0.022,
            attack: 0.008,
            toReverb: 0.36,
            pan: side,
          });
        }
      }
    } else if (biome === 3) {
      // Old Town: distant clock-tower bell chimes, cozy evening sparrow, soft village chime
      if (kind === 0) {
        const bellMidi = mapMidiToBiome(62 + (wildlifeCounter % 3) * 5, biome);
        const f = midiToFreq(bellMidi);
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: f,
          duration: 1.25,
          gainPeak: 0.036,
          attack: 0.008,
          toReverb: 0.62,
          pan: side * 0.75,
        });
        playWorldTone({
          time: now,
          type: "triangle",
          startFreq: f * 2.0,
          duration: 0.55,
          gainPeak: 0.012,
          attack: 0.005,
          toReverb: 0.56,
          pan: side * 0.75,
        });
      } else if (kind === 1) {
        // Sweet twilight sparrow trill
        const f = 2100 + Math.random() * 350;
        for (let i = 0; i < 2; i++) {
          playWorldTone({
            time: now + i * 0.14,
            type: "sine",
            startFreq: f,
            endFreq: f * (i === 0 ? 1.22 : 0.84),
            duration: 0.1,
            gainPeak: 0.018,
            attack: 0.012,
            toReverb: 0.45,
            pan: side,
          });
        }
      } else {
        // Subtle town breeze wind-chime
        const f = midiToFreq(mapMidiToBiome(81, biome));
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: f,
          duration: 0.6,
          gainPeak: 0.02,
          attack: 0.006,
          toReverb: 0.55,
          pan: side,
        });
        playWorldTone({
          time: now + 0.12,
          type: "sine",
          startFreq: midiToFreq(mapMidiToBiome(84, biome)),
          duration: 0.55,
          gainPeak: 0.016,
          attack: 0.006,
          toReverb: 0.55,
          pan: -side * 0.6,
        });
      }
    } else if (biome === 4) {
      // Aurora Rift: shimmering aurora swell, crystalline ice pings, distant snow owl
      if (kind === 0) {
        playWorldNoise({
          time: now,
          buffer: whiteBuf,
          filterType: "bandpass",
          startFreq: 950,
          endFreq: 2900,
          q: 6.5,
          duration: 1.2,
          gainPeak: 0.032,
          attack: 0.35,
          toReverb: 0.65,
          pan: side,
        });
      } else if (kind === 1) {
        // Distant snow-owl soft hoot
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: 392,
          endFreq: 365,
          duration: 0.38,
          gainPeak: 0.026,
          attack: 0.05,
          toReverb: 0.62,
          pan: side,
        });
        playWorldTone({
          time: now + 0.48,
          type: "sine",
          startFreq: 372,
          endFreq: 342,
          duration: 0.46,
          gainPeak: 0.022,
          attack: 0.06,
          toReverb: 0.62,
          pan: side,
        });
      } else {
        // Sparkling frost crystals
        const cNotes = [88, 93, 96];
        for (let i = 0; i < 3; i++) {
          playWorldTone({
            time: now + i * 0.09,
            type: "sine",
            startFreq: midiToFreq(mapMidiToBiome(cNotes[i], biome)),
            duration: 0.45,
            gainPeak: 0.018,
            attack: 0.005,
            toReverb: 0.6,
            pan: side * (i === 1 ? -0.6 : 1),
          });
        }
      }
    } else if (biome === 5) {
      // Ember Caldera: lava bubbles, ember crackle snaps, steam vent hiss
      if (kind === 0) {
        // Magma bloop-pop
        const f = 92 + Math.random() * 50;
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: f * 0.72,
          midFreq: f * 2.1,
          endFreq: f * 1.1,
          midRatio: 0.65,
          duration: 0.16,
          gainPeak: 0.065,
          attack: 0.012,
          toReverb: 0.34,
          pan: side,
        });
      } else if (kind === 1) {
        // Crackling hot ember snaps
        for (let i = 0; i < 3; i++) {
          playWorldNoise({
            time: now + i * (0.045 + Math.random() * 0.06),
            buffer: whiteBuf,
            filterType: "bandpass",
            startFreq: 2600 + Math.random() * 2400,
            endFreq: 1800,
            q: 2.2,
            duration: 0.032,
            gainPeak: 0.035,
            attack: 0.003,
            toReverb: 0.25,
            pan: side * (0.5 + Math.random() * 0.5),
          });
        }
      } else {
        // Distant steam vent hiss
        playWorldNoise({
          time: now,
          buffer: pinkBuf,
          filterType: "bandpass",
          startFreq: 520,
          endFreq: 1450,
          q: 1.5,
          duration: 0.68,
          gainPeak: 0.042,
          attack: 0.14,
          toReverb: 0.42,
          pan: side,
        });
      }
    } else {
      // Glowcap Forest: tree-frog double-chirp, hollow spore bubble pop, bioluminescent firefly chimes
      if (kind === 0) {
        // Cute rhythmic tree frog call
        for (let i = 0; i < 2; i++) {
          playWorldTone({
            time: now + i * 0.16,
            type: "triangle",
            startFreq: 690 + Math.random() * 80,
            endFreq: 1080,
            duration: 0.095,
            gainPeak: 0.025,
            attack: 0.01,
            filterType: "bandpass",
            filterFreq: 1100,
            filterQ: 2.5,
            toReverb: 0.46,
            pan: side,
          });
        }
      } else if (kind === 1) {
        // Hollow mushroom spore pop
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: 290 + Math.random() * 90,
          endFreq: 760,
          duration: 0.11,
          gainPeak: 0.032,
          attack: 0.006,
          toReverb: 0.45,
          pan: side,
        });
      } else {
        // Bioluminescent spore twinkle
        const gNotes = [81, 86, 88];
        const f = midiToFreq(
          mapMidiToBiome(gNotes[wildlifeCounter % gNotes.length], biome),
        );
        playWorldTone({
          time: now,
          type: "sine",
          startFreq: f,
          duration: 0.48,
          gainPeak: 0.022,
          attack: 0.006,
          toReverb: 0.58,
          pan: side,
        });
      }
    }

    const pace = playing ? 0.85 : 1.35;
    nextWildlifeTime =
      now +
      (cfg.wildlifeMin + Math.random() * (cfg.wildlifeMax - cfg.wildlifeMin)) *
        pace;
  }

  function playAmbientPassBy(now) {
    if (!worldBus || !playing || speed < 0.25) return;
    if (activeVoices >= VOICE_BUDGET - 4) {
      nextPassTime = now + 1.8;
      return;
    }
    const cfg = BIOMES[biome];
    const side = nearPanToggle * (0.55 + Math.random() * 0.38);
    nearPanToggle = -nearPanToggle;
    const [f0, f1] = cfg.nearFreq;
    playWorldNoise({
      time: now,
      buffer: pinkBuf,
      filterType: "bandpass",
      startFreq: f0,
      endFreq: f1,
      q: biome === 4 ? 2.4 : 1.4,
      duration: 0.22 + (1 - speed) * 0.12,
      gainPeak: 0.028 + speed * 0.03,
      attack: 0.07,
      toReverb: 0.22,
      pan: side,
    });
    nextPassTime = now + (1.5 + Math.random() * 2.1) * (1.25 - speed * 0.5);
  }

  // ---- Joyful Penguin Chirrup & Distant Crowd Cheer ----

  function playPenguinChirrup(now, big = false) {
    if (now < lastChirrupTime) lastChirrupTime = -10;
    if (now - lastChirrupTime < 0.22) return;
    lastChirrupTime = now;

    // Slight key-aware pitch tuning per biome so chirrups feel harmonious
    const shift = Math.pow(2, BIOMES[biome].rootShift * 0.02);
    if (big) {
      // Exuberant double-chirrup: "meep-WHEEE!"
      playWorldTone({
        time: now + 0.02,
        type: "triangle",
        startFreq: 560 * shift,
        endFreq: 980 * shift,
        duration: 0.085,
        gainPeak: 0.085,
        attack: 0.008,
        filterType: "bandpass",
        filterFreq: 1650,
        filterQ: 1.4,
        toReverb: 0.26,
        bus: sfxBus,
      });
      playWorldTone({
        time: now + 0.1,
        type: "sine",
        startFreq: 740 * shift,
        midFreq: 1380 * shift,
        endFreq: 1090 * shift,
        midRatio: 0.55,
        duration: 0.21,
        gainPeak: 0.095,
        attack: 0.012,
        vibratoHz: 18,
        vibratoDepth: 34,
        toReverb: 0.3,
        bus: sfxBus,
      });
      playWorldTone({
        time: now + 0.1,
        type: "triangle",
        startFreq: 370 * shift,
        midFreq: 690 * shift,
        endFreq: 545 * shift,
        midRatio: 0.55,
        duration: 0.2,
        gainPeak: 0.042,
        attack: 0.012,
        filterType: "bandpass",
        filterFreq: 1200,
        filterQ: 1.5,
        toReverb: 0.24,
        bus: sfxBus,
      });
    } else {
      // Cute subtle single happy hop peep
      playWorldTone({
        time: now + 0.015,
        type: "sine",
        startFreq: 620 * shift,
        midFreq: 1120 * shift,
        endFreq: 930 * shift,
        midRatio: 0.52,
        duration: 0.11,
        gainPeak: 0.052,
        attack: 0.008,
        toReverb: 0.22,
        bus: sfxBus,
      });
    }
  }

  function playCrowdCheer(now, intensity = 1) {
    if (!worldBus) return;
    if (now < lastCheerTime) lastCheerTime = -10;
    if (now - lastCheerTime < 4.0) return;
    lastCheerTime = now;

    const amp = clamp(intensity, 0.5, 1.3);
    // 3 stereo-spread formant bands of filtered pink noise emulate a distant joyful crowd roar
    const layers = [
      {
        freq: 620,
        endFreq: 740,
        q: 1.8,
        peak: 0.068,
        dur: 1.65,
        pan: -0.55,
        delay: 0.0,
      },
      {
        freq: 1180,
        endFreq: 1360,
        q: 2.1,
        peak: 0.058,
        dur: 1.85,
        pan: 0.05,
        delay: 0.06,
      },
      {
        freq: 2150,
        endFreq: 1850,
        q: 2.4,
        peak: 0.036,
        dur: 1.55,
        pan: 0.55,
        delay: 0.12,
      },
    ];
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      playWorldNoise({
        time: now + l.delay,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: l.freq,
        endFreq: l.endFreq,
        q: l.q,
        duration: l.dur,
        gainPeak: l.peak * amp,
        attack: 0.34,
        toReverb: 0.58,
        pan: l.pan,
      });
    }
    // Distant enthusiastic applause speckles
    for (let i = 0; i < 4; i++) {
      playWorldNoise({
        time: now + 0.18 + i * (0.2 + Math.random() * 0.1),
        buffer: whiteBuf,
        filterType: "bandpass",
        startFreq: 1700 + Math.random() * 1400,
        endFreq: 1200,
        q: 2.0,
        duration: 0.045,
        gainPeak: 0.028 * amp,
        attack: 0.005,
        toReverb: 0.52,
        pan: (Math.random() - 0.5) * 1.4,
      });
    }
    // Warm distant cheering brass-horn fifth swell in biome key
    const fRoot = midiToFreq(mapMidiToBiome(65, biome));
    const fFifth = midiToFreq(mapMidiToBiome(72, biome));
    playWorldTone({
      time: now + 0.04,
      type: "triangle",
      startFreq: fRoot,
      duration: 1.15,
      gainPeak: 0.038 * amp,
      attack: 0.18,
      filterType: "lowpass",
      filterFreq: 980,
      toReverb: 0.62,
      pan: -0.22,
    });
    playWorldTone({
      time: now + 0.1,
      type: "triangle",
      startFreq: fFifth,
      duration: 1.25,
      gainPeak: 0.032 * amp,
      attack: 0.22,
      filterType: "lowpass",
      filterFreq: 1120,
      toReverb: 0.62,
      pan: 0.24,
    });
  }

  // ---- Main Sequencer ----

  function scheduleStep(idx, time, stepDur) {
    const bar = Math.floor(idx / 16) % CHORDS.length;
    const step = idx % 16;
    const cfg = BIOMES[biome];
    const barDur = stepDur * 16;
    const swingOffset = step % 2 === 1 ? stepDur * cfg.swing : 0;
    const t = time + swingOffset;

    // Evolving arrangement across chapters & loop phrases
    const chapter = hasDistance
      ? Math.floor((Math.max(0, distance) % WORLD_SPAN) / 208)
      : Math.floor(bar / 4) % 3;
    const motifPhase = (phraseCount + chapter) % 3;

    // 1. Biome-voiced chords (beat 1 & gentle off-reattack on beat 3)
    const chord = getBiomePadNotes(CHORDS[bar], biome);
    if (step === 0) {
      playPadChord(t, chord, stepDur * (playing ? 7.6 : 15.2), 1.0);
    } else if (step === 8 && playing) {
      playPadChord(t, chord, stepDur * 7.4, 0.72);
    }

    // 2. Bouncy biome bassline
    if (playing) {
      const root = mapMidiToBiome(BASS_ROOTS[bar], biome);
      const fifth = mapMidiToBiome(BASS_FIFTHS[bar], biome);
      if (step === 0) playBass(t, root, stepDur * 2.5, 1.0);
      else if (step === 3 && speed > 0.2) playBass(t, root, stepDur * 1.4, 0.6);
      else if (step === 4) playBass(t, fifth, stepDur * 2.1, 0.85);
      else if (step === 8) playBass(t, root, stepDur * 2.5, 0.96);
      else if (step === 10 && speed > 0.32)
        playBass(t, fifth, stepDur * 1.5, 0.62);
      else if (step === 12) playBass(t, fifth, stepDur * 2.1, 0.82);
      else if (step === 14 && (speed > 0.45 || biome === 5))
        playBass(t, root + 12, stepDur * 1.5, 0.56);
    } else {
      if (step === 0) {
        playBass(t, mapMidiToBiome(BASS_ROOTS[bar], biome), stepDur * 10, 0.6);
      }
    }

    // 3. Lead melody (biome-instrumented + evolving phrase lift)
    const barNotes = MELODY_BARS[bar];
    for (let i = 0; i < barNotes.length; i++) {
      const [nStep, rawMidi, nDur, vel] = barNotes[i];
      if (nStep === step) {
        let midi = mapMidiToBiome(rawMidi, biome);
        if (playing) {
          if (
            (air > 0.5 || motifPhase === 2) &&
            bar >= 8 &&
            vel >= 0.92 &&
            midi <= 77
          ) {
            midi += 12;
          }
          playLead(t, midi, stepDur * nDur * 0.92, vel);
        } else if (step % 4 === 0) {
          playSparkleBell(
            t,
            midi,
            Math.min(0.65, stepDur * 4.5),
            vel * 0.68,
            bar % 2 === 0 ? -0.25 : 0.25,
          );
        }
      }
    }

    // 4. Evolving biome counter-motif (gentle stereo call-and-response)
    if (playing && (speed > 0.14 || chapter > 0 || motifPhase > 0)) {
      const cSteps = cfg.counterSteps;
      const cIdx = cSteps.indexOf(step);
      if (cIdx !== -1 && (motifPhase > 0 || cIdx % 2 === 0)) {
        const rawNote =
          chord[(cIdx + motifPhase) % chord.length] + 24 + cfg.counterOct;
        const clampedNote = clamp(rawNote, 62, 98);
        playCounterMotif(
          t,
          clampedNote,
          stepDur * (biome === 4 ? 4.4 : 2.6),
          0.5 + chapter * 0.14 + air * 0.18,
          cIdx % 2 === 0 ? -0.45 : 0.45,
        );
      }
    }

    // 5. Sparkling biome arpeggio (fades in with speed or air)
    const arpAmount = playing
      ? Math.min(1, Math.max(0, (speed - 0.16) * 1.1) + air * 0.95)
      : 0.22;
    if (arpAmount > 0.08 && step % 2 === 0) {
      const arpNote = chord[(step / 2 + motifPhase) % chord.length] + 24;
      const playIt = playing || step % 4 === 0;
      if (playIt) {
        playSparkleBell(
          t,
          clamp(arpNote, 64, 99),
          stepDur * (playing ? 3.0 : 4.8),
          arpAmount * (step % 4 === 2 ? 0.88 : 0.6),
          Math.sin(step * 0.78) * 0.35,
        );
      }
    }

    // 6. Biome-flavored upbeat percussion (playing only, eases gracefully in midair)
    if (playing) {
      const airDrumSoft = 1 - air * 0.42;
      if (step === 0 || step === 8) {
        playKick(t, 0.95 * airDrumSoft);
      } else if (
        (step === 10 && speed > 0.3 && bar % 2 === 1) ||
        (biome === 5 && step === 6)
      ) {
        playKick(t, 0.66 * airDrumSoft);
      }

      if (step === 4 || step === 12) {
        playSnare(t, (0.8 + speed * 0.22) * airDrumSoft);
      } else if (step === 15 && bar % 4 === 3 && speed > 0.28) {
        playSnare(t, 0.54 * airDrumSoft);
      } else if (biome === 2 && step === 14 && speed > 0.25) {
        playSnare(t, 0.48 * airDrumSoft);
      }

      if (step % 2 === 0) {
        const isOffbeat =
          step === 2 || step === 6 || step === 10 || step === 14;
        playShaker(
          t,
          isOffbeat ? speed > 0.62 && step === 14 : false,
          0.62 + speed * 0.4,
        );
      } else if (speed > 0.28 || biome === 5) {
        playShaker(t, false, 0.3 + speed * 0.38);
      }

      if (bar % 4 === 3 && step === 12) {
        playSparkleBell(
          t,
          clamp(chord[chord.length - 1] + 24, 68, 98),
          barDur * 0.35,
          0.56,
          0.2,
        );
      }
    }
  }

  function scheduleTick() {
    if (!isAudible() || muted) {
      if (ctx) {
        const now = ctx.currentTime;
        nextStepTime = now + 0.05;
        if (nextWildlifeTime < now) nextWildlifeTime = now + 0.5;
        if (nextPassTime < now) nextPassTime = now + 1.0;
      }
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      const now = ctx.currentTime;
      nextStepTime = now + 0.05;
      nextWildlifeTime = now + 0.5;
      nextPassTime = now + 1.0;
      return;
    }

    const now = ctx.currentTime;
    const lookahead = SCHED_LOOKAHEAD;

    // Recover gracefully if tab was throttled or clock jumped/rewound
    if (now - nextStepTime > 0.25 || nextStepTime - now > 1.0) {
      nextStepTime = now + 0.04;
    }
    if (nextWildlifeTime - now > 8.0 || now - nextWildlifeTime > 0.6) {
      nextWildlifeTime = now + 0.5;
    }
    if (nextPassTime - now > 6.0 || now - nextPassTime > 0.6) {
      nextPassTime = now + 1.2;
    }

    while (nextStepTime < now + lookahead) {
      const stepDur = getStepDuration();
      scheduleStep(stepIndex, nextStepTime, stepDur);
      nextStepTime += stepDur;
      stepIndex = (stepIndex + 1) % (CHORDS.length * 16);
      if (stepIndex === 0) phraseCount++;
    }

    // Living world wildlife & ambient stereo pass-bys (driven by the same timer)
    if (now >= nextWildlifeTime) {
      playWildlifeEvent(now);
    }
    if (playing && now >= nextPassTime) {
      playAmbientPassBy(now);
    }
  }

  function applyDynamicMix(immediate = false) {
    if (!initialized || !ctx) return;
    const now = ctx.currentTime;
    const tc = immediate ? 0.01 : 0.065;
    const cfg = BIOMES[biome];

    // Smooth biome switch updates for reverb/filter/drone pitch
    if (biome !== lastBiome) {
      lastBiome = biome;
      reverbGain.gain.setTargetAtTime(
        isCoarse ? 0.16 : cfg.reverbMix,
        now,
        immediate ? 0.01 : 0.25,
      );
      envBedFilter.type = cfg.bedType;
      envBedFilter.Q.setTargetAtTime(cfg.bedQ, now, immediate ? 0.01 : 0.2);
      const dFreq = midiToFreq(cfg.droneMidi);
      droneOsc.frequency.setTargetAtTime(dFreq, now, immediate ? 0.01 : 0.3);
      droneOsc2.frequency.setTargetAtTime(
        midiToFreq(cfg.droneMidi + 7),
        now,
        immediate ? 0.01 : 0.3,
      );
    }

    // Music brightness & volume smoothly respond to playing, speed, air
    const inCrashDuck = now < crashDuckUntil;
    const targetMusicGain = playing ? 0.55 + speed * 0.1 : 0.34;
    const targetMusicCutoff = inCrashDuck
      ? 520
      : playing
        ? 2750 + speed * 2550 + air * 1750
        : 1380;

    musicGain.gain.setTargetAtTime(targetMusicGain, now, tc);
    musicFilter.frequency.setTargetAtTime(
      targetMusicCutoff,
      now,
      inCrashDuck ? 0.04 : 0.12,
    );

    // Distance-aware world bowl/drop wind boost
    const localS = hasDistance
      ? ((Math.max(0, distance) % WORLD_SPAN) + WORLD_SPAN) % WORLD_SPAN
      : 0;
    const inDrop = playing && localS > 255 && localS < 370 ? 1 : 0;

    // Ground glide & crisp spray
    const groundFactor = playing ? Math.max(0, 1 - air * 1.6) : 0;
    const surf =
      biome === 2
        ? 1.28 + 0.45 * Math.sin(3.4 * now) + 0.2 * Math.sin(now * 6.9)
        : 1;
    const carveLevel = groundFactor * (0.04 + speed * 0.15) * surf;
    const crispLevel =
      groundFactor * Math.max(0, speed - 0.12) * 0.08 * cfg.crispLevel;
    snowGain.gain.setTargetAtTime(carveLevel, now, tc);
    snowCrispGain.gain.setTargetAtTime(crispLevel, now, tc);
    snowFilter.frequency.setTargetAtTime(
      cfg.snowBase + speed * cfg.snowSpan * surf,
      now,
      0.09,
    );

    // Biome wind rush (softly alive even in menu)
    const windLevel =
      (playing ? 0.025 + speed * 0.105 + air * 0.095 + inDrop * 0.032 : 0.022) *
      cfg.windLevel;
    windGain.gain.setTargetAtTime(windLevel, now, 0.1);
    windFilter.frequency.setTargetAtTime(
      cfg.windBase +
        speed * 610 +
        air * 560 +
        Math.sin(now * 0.72) * 65 +
        inDrop * 180,
      now,
      0.12,
    );

    // Airborne float shimmer + magical biome air
    const shimmerLevel = playing
      ? Math.max(cfg.shimmerBase, air - 0.18) * 0.075
      : cfg.shimmerBase * 0.038;
    airShimmerGain.gain.setTargetAtTime(shimmerLevel, now, 0.08);
    airShimmerFilter.frequency.setTargetAtTime(
      1850 + air * 1400 + speed * 420 + Math.sin(now * 0.55) * 180,
      now,
      0.1,
    );

    // Continuous living biome bed (slow rolling waves, magma pulse, desert drift, etc.)
    const bedMod =
      biome === 2
        ? 0.55 + 0.45 * Math.sin(now * 0.85)
        : biome === 5
          ? 0.72 + 0.28 * Math.sin(now * 1.9) + 0.15 * Math.sin(now * 4.3)
          : biome === 1
            ? 0.65 + 0.35 * Math.sin(now * 0.55)
            : 0.78 + 0.22 * Math.sin(now * 0.42);
    const bedGain = cfg.bedLevel * (playing ? 1.0 : 0.62) * bedMod;
    envBedGain.gain.setTargetAtTime(bedGain, now, 0.12);
    envBedFilter.frequency.setTargetAtTime(
      cfg.bedFreq * (0.85 + 0.35 * bedMod + speed * 0.22),
      now,
      0.14,
    );

    // Subtle harmonic world drone
    const dLevel = cfg.droneLevel * (playing ? 1.0 : 0.72);
    droneGain.gain.setTargetAtTime(dLevel, now, 0.2);
    droneFilter.frequency.setTargetAtTime(
      260 + air * 220 + Math.sin(now * 0.35) * 60,
      now,
      0.22,
    );
  }

  // ---- Layered Sound Effects ----

  function playNoiseBurst({
    time,
    buffer,
    filterType,
    startFreq,
    endFreq,
    q = 1,
    duration,
    gainPeak,
    toReverb = 0.15,
    pan = 0,
  }) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), time);
    if (endFreq && endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        time + duration,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(
      gainPeak,
      time + Math.min(0.018, duration * 0.2),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);
    const panner = connectPanned(gain, sfxBus, pan, time);

    const send = toReverb > 0 ? ctx.createGain() : null;
    if (send) {
      send.gain.value = toReverb;
      (panner || gain).connect(send);
      send.connect(reverbSend);
    }

    src.start(time, Math.random() * 0.9);
    src.stop(time + duration + 0.02);
    trackVoice(src, () => safeDisconnect(src, filter, gain, panner, send));
  }

  function playTone({
    time,
    type = "triangle",
    startFreq,
    endFreq,
    duration,
    gainPeak,
    attack = 0.006,
    toReverb = 0.18,
    pan = 0,
  }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), time);
    if (endFreq && endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        time + duration,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(gain);
    const panner = connectPanned(gain, sfxBus, pan, time);

    const send = toReverb > 0 ? ctx.createGain() : null;
    if (send) {
      send.gain.value = toReverb;
      (panner || gain).connect(send);
      send.connect(reverbSend);
    }

    osc.start(time);
    osc.stop(time + duration + 0.025);
    trackVoice(osc, () => safeDisconnect(osc, gain, panner, send));
  }

  const fxHandlers = {
    clink(now) {
      const freqs = [1050, 2044, 1475, 3280, 3890];
      for (let i = 0; i < freqs.length; i++) {
        const f = freqs[i];
        playTone({time:now+i*.032,type:"sine",startFreq:f,endFreq:f*.97,duration:.09+i*.028,gainPeak:.056,attack:.002,toReverb:.32});
      }
      playNoiseBurst({time:now,buffer:whiteBuf,filterType:"highpass",startFreq:2450,endFreq:6200,q:.4,duration:.18,gainPeak:.1,toReverb:.22});
    },
    engine(now) {
      for (let i = 0; i < 12; i++) {
        const gain = 0.088 * Math.sin(((i + 0.5) * Math.PI) / 12);
        playTone({time:now+i*.178,type:"triangle",startFreq:97-i*1.8,endFreq:51,duration:.16,gainPeak:gain,attack:.009,toReverb:.04});
      }
    },
    whirlpool(now) {
      playNoiseBurst({time:now,buffer:pinkBuf,filterType:"bandpass",startFreq:2200,endFreq:110,q:.72,duration:1.7,gainPeak:.27,toReverb:.37});
      for (let i = 0; i < 12; i++) {
        const f = 190 + ((i * 271) % 506);
        playTone({time:now+.105*i,type:"sine",startFreq:f*.55,endFreq:f*1.33,duration:.11+i*.004,gainPeak:.046,attack:.014,toReverb:.36});
      }
    },
    train(now) {
      // Two overlapping chords with a little steam-whistle pitch drift (vibrato on roots/3rds only).
      for (const [delay, duration] of [
        [0, 0.62],
        [0.68, 0.38],
      ]) {
        const chord = [
          [350, 0.145, true],
          [438, 0.105, true],
          [526, 0.078, false],
          [702, 0.032, false],
        ];
        for (const [pitch, volume, vib] of chord) {
          playWorldTone({
            time: now + delay,
            type: "triangle",
            startFreq: pitch * 0.92,
            midFreq: pitch,
            midRatio: 0.26,
            endFreq: pitch * 0.967,
            duration,
            gainPeak: volume,
            attack: 0.078,
            toReverb: 0.65,
            pan: delay ? 0.26 : -0.46,
            vibratoHz: vib ? 4.3 : 0,
            vibratoDepth: vib ? 2.4 : 0,
          });
        }
      }
    },
    click(now) {
      playTone({
        time: now,
        type: "sine",
        startFreq: 980,
        endFreq: 1320,
        duration: 0.055,
        gainPeak: 0.1,
        attack: 0.003,
        toReverb: 0.1,
      });
      playTone({
        time: now,
        type: "triangle",
        startFreq: 1960,
        endFreq: 1700,
        duration: 0.04,
        gainPeak: 0.036,
        attack: 0.002,
        toReverb: 0.08,
      });
    },

    start(now) {
      crashDuckUntil = 0;
      coinCombo = 0;
      coinStreak = 0;
      lastDropCycle = -1;
      lastLandmarkCycle = -1;
      if (musicDuckGain) {
        musicDuckGain.gain.cancelScheduledValues(now);
        musicDuckGain.gain.setTargetAtTime(1.0, now, 0.05);
      }
      if (musicFilter) {
        musicFilter.frequency.setTargetAtTime(3400, now, 0.08);
      }
      // Crisp sled launch push-off
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 550,
        endFreq: 2100,
        q: 1.0,
        duration: 0.24,
        gainPeak: 0.19,
        toReverb: 0.15,
      });
      // Joyful rising biome-tuned kickoff
      const notes = [65, 69, 72, 77];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.055;
        const f = midiToFreq(mapMidiToBiome(notes[i], biome));
        playTone({
          time: t,
          type: "triangle",
          startFreq: f,
          duration: i === 3 ? 0.42 : 0.18,
          gainPeak: 0.135,
          attack: 0.006,
          toReverb: 0.28,
        });
        playTone({
          time: t,
          type: "sine",
          startFreq: f * 2,
          duration: i === 3 ? 0.36 : 0.12,
          gainPeak: 0.045,
          attack: 0.004,
          toReverb: 0.34,
        });
      }
    },

    coin(now) {
      if (now < lastCoinTime) lastCoinTime = -10;
      const dt = now - lastCoinTime;
      if (dt < 0.72) {
        coinCombo = Math.min(coinCombo + 1, COIN_LADDER.length - 1);
        coinStreak++;
      } else {
        coinCombo = 0;
        coinStreak = 1;
      }
      lastCoinTime = now;

      // Polished, quieter repeated coin pickup so rapid streaks sound silky instead of harsh
      const repeatDuck = Math.max(0.5, 1 - coinCombo * 0.072);
      const rapidDuck = dt < 0.17 ? 0.78 : 1.0;
      const scale = repeatDuck * rapidDuck;
      const decay = 0.145 - Math.min(0.045, coinCombo * 0.006);

      const f1 = midiToFreq(mapMidiToBiome(COIN_LADDER[coinCombo], biome));
      const f2 = f1 * 1.498;
      playTone({
        time: now,
        type: "sine",
        startFreq: f1,
        duration: decay,
        gainPeak: 0.105 * scale,
        attack: 0.003,
        toReverb: 0.24,
        pan: coinCombo % 2 === 0 ? -0.14 : 0.14,
      });
      playTone({
        time: now,
        type: "triangle",
        startFreq: f1 * 2,
        duration: decay * 0.62,
        gainPeak: 0.028 * scale,
        attack: 0.002,
        toReverb: 0.2,
      });
      playTone({
        time: now + 0.038,
        type: "sine",
        startFreq: f2,
        duration: decay + 0.04,
        gainPeak: 0.072 * scale,
        attack: 0.003,
        toReverb: 0.32,
      });

      // Distant crowd cheer on big coin streaks
      if (coinStreak >= 10 && coinStreak % 10 === 0) {
        playCrowdCheer(now + 0.08, 0.95);
      }
    },

    jump(now) {
      // Springy playful sled hop
      playTone({
        time: now,
        type: "triangle",
        startFreq: 190,
        endFreq: 490,
        duration: 0.13,
        gainPeak: 0.15,
        attack: 0.006,
        toReverb: 0.14,
      });
      playTone({
        time: now + 0.015,
        type: "sine",
        startFreq: 390,
        endFreq: 760,
        duration: 0.14,
        gainPeak: 0.085,
        attack: 0.005,
        toReverb: 0.22,
      });
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 900,
        endFreq: 2400,
        q: 1.2,
        duration: 0.11,
        gainPeak: 0.11,
        toReverb: 0.12,
      });
      // Cute subtle penguin peep on energetic jumps
      if (speed > 0.26) {
        playPenguinChirrup(now, false);
      }
    },

    ramp(now) {
      // Major launch! Wood spring + soaring wind whoosh + biome glissando + joyful penguin chirrup
      playTone({
        time: now,
        type: "sine",
        startFreq: 145,
        endFreq: 85,
        duration: 0.09,
        gainPeak: 0.18,
        attack: 0.003,
        toReverb: 0.08,
      });
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 340,
        endFreq: 3000,
        q: 1.4,
        duration: 0.34,
        gainPeak: 0.23,
        toReverb: 0.28,
      });
      const chord = [77, 81, 84, 88];
      for (let i = 0; i < chord.length; i++) {
        const f = midiToFreq(mapMidiToBiome(chord[i], biome));
        playTone({
          time: now + i * 0.038,
          type: "triangle",
          startFreq: f * 0.94,
          endFreq: f,
          duration: 0.34,
          gainPeak: 0.088,
          attack: 0.008,
          toReverb: 0.36,
        });
      }
      playPenguinChirrup(now, true);
    },

    land(now) {
      const impact = 0.65 + Math.min(0.5, peakAirInJump * 0.5);
      peakAirInJump = 0;

      playTone({
        time: now,
        type: "sine",
        startFreq: 142,
        endFreq: 48,
        duration: 0.13,
        gainPeak: 0.21 * impact,
        attack: 0.004,
        toReverb: 0.06,
      });
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: biome === 2 ? 1200 : 1550,
        endFreq: biome === 2 ? 380 : 520,
        q: 0.85,
        duration: 0.16,
        gainPeak: 0.19 * impact,
        toReverb: 0.14,
      });
      playNoiseBurst({
        time: now,
        buffer: whiteBuf,
        filterType: "highpass",
        startFreq: 3400,
        endFreq: 2000,
        q: 0.7,
        duration: 0.09,
        gainPeak: 0.052 * impact,
        toReverb: 0.1,
      });
    },

    near(now) {
      // Crisp Doppler near-miss pass-by tailored to the current biome
      if (now < lastNearTime) lastNearTime = -10;
      if (now - lastNearTime < 0.12) return;
      lastNearTime = now;

      const cfg = BIOMES[biome];
      const [fLow, fHigh] = cfg.nearFreq;
      const pan = nearPanToggle * 0.78;
      nearPanToggle = -nearPanToggle;

      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: fLow,
        endFreq: fHigh,
        q: 1.9,
        duration: 0.13,
        gainPeak: 0.18,
        toReverb: 0.2,
        pan,
      });
      playNoiseBurst({
        time: now + 0.065,
        buffer: whiteBuf,
        filterType: "bandpass",
        startFreq: fHigh,
        endFreq: fLow * 0.8,
        q: 1.6,
        duration: 0.16,
        gainPeak: 0.13,
        toReverb: 0.24,
        pan: -pan * 0.45,
      });
      // Quick adrenaline ping
      playTone({
        time: now + 0.025,
        type: "sine",
        startFreq: midiToFreq(mapMidiToBiome(81, biome)),
        endFreq: midiToFreq(mapMidiToBiome(77, biome)),
        duration: 0.095,
        gainPeak: 0.048,
        attack: 0.004,
        toReverb: 0.22,
        pan,
      });
    },

    goal(now) {
      // Mission complete / milestone chime + joyful penguin chirrup + distant crowd cheer
      const notes = [72, 77, 81, 84, 89];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.055;
        const f = midiToFreq(mapMidiToBiome(notes[i], biome));
        const isLast = i === notes.length - 1;
        playTone({
          time: t,
          type: "triangle",
          startFreq: f,
          duration: isLast ? 0.62 : 0.24,
          gainPeak: isLast ? 0.13 : 0.105,
          attack: 0.005,
          toReverb: 0.36,
          pan: i % 2 === 0 ? -0.2 : 0.2,
        });
        playTone({
          time: t,
          type: "sine",
          startFreq: f * 2,
          duration: isLast ? 0.5 : 0.16,
          gainPeak: 0.04,
          attack: 0.004,
          toReverb: 0.4,
        });
      }
      playPenguinChirrup(now + 0.08, true);
      playCrowdCheer(now + 0.14, 1.05);
    },

    crash(now) {
      coinCombo = 0;
      coinStreak = 0;
      crashDuckUntil = now + 0.65;
      if (musicDuckGain) {
        musicDuckGain.gain.cancelScheduledValues(now);
        musicDuckGain.gain.setValueAtTime(0.35, now);
        musicDuckGain.gain.linearRampToValueAtTime(1.0, now + 0.65);
      }
      if (musicFilter) {
        musicFilter.frequency.setTargetAtTime(480, now, 0.04);
      }

      playTone({
        time: now,
        type: "sine",
        startFreq: 128,
        endFreq: 38,
        duration: 0.28,
        gainPeak: 0.28,
        attack: 0.005,
        toReverb: 0.1,
      });
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "lowpass",
        startFreq: 2200,
        endFreq: 320,
        q: 0.8,
        duration: 0.42,
        gainPeak: 0.27,
        toReverb: 0.22,
      });
      const tumble = [
        [0.03, 520, 290, 0.14, 0.11],
        [0.11, 410, 215, 0.15, 0.09],
        [0.2, 290, 140, 0.18, 0.08],
      ];
      for (let i = 0; i < tumble.length; i++) {
        const [dt, f0, f1, dur, amp] = tumble[i];
        playTone({
          time: now + dt,
          type: "triangle",
          startFreq: f0,
          endFreq: f1,
          duration: dur,
          gainPeak: amp,
          attack: 0.005,
          toReverb: 0.18,
        });
      }
    },

    record(now) {
      const notes = [77, 81, 84, 88, 89, 93];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.062;
        const f = midiToFreq(mapMidiToBiome(notes[i], biome));
        const isLast = i === notes.length - 1;
        playTone({
          time: t,
          type: "triangle",
          startFreq: f,
          duration: isLast ? 0.72 : 0.26,
          gainPeak: isLast ? 0.135 : 0.105,
          attack: 0.005,
          toReverb: 0.36,
        });
        playTone({
          time: t,
          type: "sine",
          startFreq: f * 2,
          duration: isLast ? 0.62 : 0.18,
          gainPeak: 0.042,
          attack: 0.003,
          toReverb: 0.42,
        });
      }
      playNoiseBurst({
        time: now + 0.22,
        buffer: whiteBuf,
        filterType: "highpass",
        startFreq: 5400,
        endFreq: 7600,
        q: 1.0,
        duration: 0.36,
        gainPeak: 0.046,
        toReverb: 0.38,
      });
      playCrowdCheer(now + 0.12, 1.15);
    },

    boost(now) {
      playTone({
        time: now,
        type: "sine",
        startFreq: 110,
        endFreq: 56,
        duration: 0.18,
        gainPeak: 0.2,
        attack: 0.004,
        toReverb: 0.08,
      });
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 420,
        endFreq: 3400,
        q: 1.3,
        duration: 0.42,
        gainPeak: 0.23,
        toReverb: 0.26,
      });
      const boostFilter = ctx.createBiquadFilter();
      boostFilter.type = "lowpass";
      boostFilter.frequency.setValueAtTime(900, now);
      boostFilter.frequency.exponentialRampToValueAtTime(4200, now + 0.22);
      boostFilter.frequency.exponentialRampToValueAtTime(1600, now + 0.4);
      boostFilter.Q.value = 1.2;
      boostFilter.connect(sfxBus);

      const boostSend = ctx.createGain();
      boostSend.gain.value = 0.28;
      boostFilter.connect(boostSend);
      boostSend.connect(reverbSend);

      const chord = [65, 72, 81];
      const boostNodes = [];
      for (let i = 0; i < chord.length; i++) {
        const t = now + i * 0.02;
        const f = midiToFreq(mapMidiToBiome(chord[i], biome));
        const osc = ctx.createOscillator();
        osc.type = i === 2 ? "triangle" : "sawtooth";
        osc.frequency.setValueAtTime(f * 0.92, t);
        osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.34);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(i === 2 ? 0.09 : 0.045, t + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
        osc.connect(g);
        g.connect(boostFilter);
        osc.start(t);
        osc.stop(t + 0.39);
        boostNodes.push(osc, g);
      }
      trackVoice(boostNodes[boostNodes.length - 2], () =>
        safeDisconnect(...boostNodes, boostFilter, boostSend),
      );
    },

    trick(now) {
      const notes = [77, 81, 84, 89, 93];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.036;
        const f = midiToFreq(mapMidiToBiome(notes[i], biome));
        playTone({
          time: t,
          type: "triangle",
          startFreq: f,
          endFreq: f * 1.02,
          duration: i === notes.length - 1 ? 0.42 : 0.18,
          gainPeak: 0.095,
          attack: 0.004,
          toReverb: 0.34,
          pan: (i - 2) * 0.16,
        });
      }
      playNoiseBurst({
        time: now,
        buffer: whiteBuf,
        filterType: "highpass",
        startFreq: 4200,
        endFreq: 6800,
        q: 1.0,
        duration: 0.16,
        gainPeak: 0.045,
        toReverb: 0.25,
      });
    },

    dive(now) {
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 2100,
        endFreq: 380,
        q: 1.2,
        duration: 0.22,
        gainPeak: 0.18,
        toReverb: 0.12,
      });
      playTone({
        time: now,
        type: "sine",
        startFreq: 320,
        endFreq: 110,
        duration: 0.18,
        gainPeak: 0.11,
        attack: 0.004,
        toReverb: 0.08,
      });
    },

    powerup(now) {
      const notes = [72, 79, 84, 88, 91];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.04;
        const f = midiToFreq(mapMidiToBiome(notes[i], biome));
        playTone({
          time: t,
          type: "sine",
          startFreq: f * 0.96,
          endFreq: f * 1.01,
          duration: i === notes.length - 1 ? 0.5 : 0.22,
          gainPeak: 0.11,
          attack: 0.005,
          toReverb: 0.4,
        });
      }
      playTone({
        time: now,
        type: "triangle",
        startFreq: midiToFreq(mapMidiToBiome(60, biome)),
        endFreq: midiToFreq(mapMidiToBiome(72, biome)),
        duration: 0.26,
        gainPeak: 0.09,
        attack: 0.008,
        toReverb: 0.22,
      });
    },

    shieldBreak(now) {
      playTone({
        time: now,
        type: "sine",
        startFreq: 165,
        endFreq: 52,
        duration: 0.22,
        gainPeak: 0.24,
        attack: 0.003,
        toReverb: 0.1,
      });
      const shards = [84, 88, 91, 96];
      for (let i = 0; i < shards.length; i++) {
        const f = midiToFreq(shards[i]);
        playTone({
          time: now + i * 0.025,
          type: "sine",
          startFreq: f,
          endFreq: f * 0.88,
          duration: 0.2,
          gainPeak: 0.065,
          attack: 0.002,
          toReverb: 0.32,
          pan: (i - 1.5) * 0.35,
        });
      }
      playNoiseBurst({
        time: now,
        buffer: whiteBuf,
        filterType: "bandpass",
        startFreq: 3800,
        endFreq: 1200,
        q: 1.4,
        duration: 0.26,
        gainPeak: 0.18,
        toReverb: 0.28,
      });
    },

    overtake(now) {
      playNoiseBurst({
        time: now,
        buffer: pinkBuf,
        filterType: "bandpass",
        startFreq: 680,
        endFreq: 2400,
        q: 1.5,
        duration: 0.15,
        gainPeak: 0.14,
        toReverb: 0.18,
      });
      playTone({
        time: now,
        type: "triangle",
        startFreq: midiToFreq(mapMidiToBiome(72, biome)),
        endFreq: midiToFreq(mapMidiToBiome(84, biome)),
        duration: 0.16,
        gainPeak: 0.08,
        attack: 0.004,
        toReverb: 0.24,
      });
    },

    fever(now) {
      const chord = [65, 72, 77, 81, 84, 89];
      for (let i = 0; i < chord.length; i++) {
        const t = now + i * 0.032;
        const f = midiToFreq(mapMidiToBiome(chord[i], biome));
        playTone({
          time: t,
          type: i > 2 ? "triangle" : "sine",
          startFreq: f * 0.98,
          endFreq: f,
          duration: 0.56,
          gainPeak: 0.085,
          attack: 0.006,
          toReverb: 0.42,
          pan: (i - 2.5) * 0.2,
        });
      }
      playCrowdCheer(now + 0.06, 0.72);
    },

    carve(now) {
      playNoiseBurst({
        time: now,
        buffer: whiteBuf,
        filterType: "bandpass",
        startFreq: 2900,
        endFreq: 4800,
        q: 2.2,
        duration: 0.12,
        gainPeak: 0.05,
        toReverb: 0.24,
      });
    },
  };

  return {
    unlock() {
      initGraph();
      if (!ctx) return;
      if (ctx.state === "suspended") {
        ctx
          .resume()
          .then(() => {
            nextStepTime = ctx.currentTime + 0.04;
            applyDynamicMix(false);
          })
          .catch(() => {});
      }
      startScheduler();
    },

    mute(nextMuted) {
      muted = Boolean(nextMuted);
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(
          muted ? 0 : 0.88,
          ctx.currentTime,
          0.025,
        );
      }
      if (muted) {
        stopScheduler();
      } else if (isAudible()) {
        const now = ctx.currentTime;
        nextStepTime = now + 0.05;
        startScheduler();
      }
    },

    update(nextSpeed, nextAir, isPlaying, region = 0, nextDistance = null) {
      const nextBiome =
        ((Math.floor(Number(region) || 0) % BIOMES.length) + BIOMES.length) %
        BIOMES.length;
      const prevBiome = biome;
      biome = nextBiome;
      speed = clamp01(nextSpeed);
      air = clamp01(nextAir);
      playing = Boolean(isPlaying);

      if (air > lastAir) {
        if (air > peakAirInJump) peakAirInJump = air;
      } else if (air < 0.05 && lastAir < 0.05) {
        peakAirInJump = 0;
      }
      lastAir = air;

      // Optional 5th argument: track world distance (m) for landmarks, drops & chapter evolution
      const dNum = Number(nextDistance);
      if (
        nextDistance !== null &&
        nextDistance !== undefined &&
        Number.isFinite(dNum)
      ) {
        const clampedD = Math.max(0, dNum);
        if (hasDistance) {
          if (clampedD < prevDistance - 5) {
            // Run reset or warp back
            lastDropCycle = -1;
            lastLandmarkCycle = -1;
          } else if (playing && isAudible() && !muted) {
            const ds = clampedD - prevDistance;
            const cycle = Math.floor(clampedD / WORLD_SPAN);
            const prevLocal = prevDistance % WORLD_SPAN;
            const currLocal = clampedD % WORLD_SPAN;
            // Ignore capture teleport skips (ds >= 60)
            if (ds > 0 && ds < 60) {
              if (
                prevLocal < LANDMARK_LOCAL_S &&
                currLocal >= LANDMARK_LOCAL_S &&
                cycle !== lastLandmarkCycle
              ) {
                lastLandmarkCycle = cycle;
                playCrowdCheer(ctx.currentTime, 1.0);
                playPenguinChirrup(ctx.currentTime + 0.16, true);
              } else if (
                prevLocal < DROP_LOCAL_S &&
                currLocal >= DROP_LOCAL_S &&
                cycle !== lastDropCycle
              ) {
                lastDropCycle = cycle;
                playPenguinChirrup(ctx.currentTime, false);
              }
            }
          }
        }
        prevDistance = clampedD;
        distance = clampedD;
        hasDistance = true;
      }

      if (!initialized || !ctx || ctx.state !== "running") return;

      // Nudge wildlife event slightly sooner when entering a new biome
      if (biome !== prevBiome) {
        nextWildlifeTime = Math.min(nextWildlifeTime, ctx.currentTime + 0.35);
      }

      // Gentle rate limit for audioParam automation (~30 Hz mobile / ~60 Hz desktop)
      const now = ctx.currentTime;
      if (now < lastUpdateStamp) lastUpdateStamp = 0;
      if (now - lastUpdateStamp >= MIX_INTERVAL) {
        lastUpdateStamp = now;
        applyDynamicMix(false);
      }
    },

    fx(name) {
      if (!isAudible() || muted) return;
      const handler = fxHandlers[name];
      if (handler) {
        handler(ctx.currentTime);
      }
    },
  };
}