// ============================================================
// Solfege Ear Trainer — 13-Stage Progression & Custom Practice
// Range: G2 (MIDI 43) to G5 (MIDI 79), signed offsets -12..+12
// ============================================================

const MIN_MIDI = 43; // G2
const MAX_MIDI = 79; // G5

const GOAL_TRIALS = 200;
const GOAL_ACCURACY = 85;

const SETTINGS_STORAGE_KEY = "solfegeTrainerSettings_v2";
const PROGRESS_STORAGE_KEY = "solfegeTrainerProgress_v1";
const LAST_SCORED_TS_KEY = "solfegeLastScoredAt_v1";
const AUTO_WARMUP_IDLE_MS = 30 * 60 * 1000; // 30 minutes away -> offer fresh warm-up

const SOLFEGE = [
  { semitone: 0,  name: "do", degree: "1",  chromatic: false },
  { semitone: 1,  name: "ra", degree: "♭2", chromatic: true  },
  { semitone: 2,  name: "re", degree: "2",  chromatic: false },
  { semitone: 3,  name: "me", degree: "♭3", chromatic: true  },
  { semitone: 4,  name: "mi", degree: "3",  chromatic: false },
  { semitone: 5,  name: "fa", degree: "4",  chromatic: false },
  { semitone: 6,  name: "se", degree: "♭5", chromatic: true  },
  { semitone: 7,  name: "so", degree: "5",  chromatic: false },
  { semitone: 8,  name: "le", degree: "♭6", chromatic: true  },
  { semitone: 9,  name: "la", degree: "6",  chromatic: false },
  { semitone: 10, name: "te", degree: "♭7", chromatic: true  },
  { semitone: 11, name: "ti", degree: "7",  chromatic: false }
];

const NOTE_NAMES_DISPLAY = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const TONE_NOTE_NAMES    = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// Distant modulation jumps: minor 3rd (±3), major 3rd (±4), tritone (6)
const DISTANT_MODULATION_JUMPS = [3, 4, 6, 8, 9];

const SPEED_CONFIG = {
  slow:   { label: "Slow",   stepMs: 920, duration: "2n" },
  medium: { label: "Medium", stepMs: 620, duration: "2n" },
  fast:   { label: "Fast",   stepMs: 400, duration: "4n" }
};

const SCALE_PRESETS = {
  major:     { label: "Major",         degrees: [0, 2, 4, 5, 7, 9, 11] },
  triad:     { label: "Maj Triad",     degrees: [0, 4, 7] },
  majPent:   { label: "Maj Pent",      degrees: [0, 2, 4, 7, 9] },
  minor:     { label: "Minor",         degrees: [0, 2, 3, 5, 7, 8, 10] },
  borrowed:  { label: "Major+♭3♭6♭7",  degrees: [0, 2, 3, 4, 5, 7, 8, 9, 10, 11] },
  chromatic: { label: "All 12",        degrees: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
};

const REGISTER_BOUNDS = {
  above:  { label: "Above do",    min: 0,   max: 12 },
  plagal: { label: "Low so–↑do",  min: -5,  max: 12 },
  both:   { label: "±1 Octave",   min: -12, max: 12 }
};

function buildOffsets(degrees, minOff, maxOff) {
  const degSet = new Set(degrees);
  const out = [];
  for (let o = minOff; o <= maxOff; o++) {
    const pc = ((o % 12) + 12) % 12;
    if (degSet.has(pc)) out.push(o);
  }
  return out;
}

const MAJOR_DEGREES    = [0, 2, 4, 5, 7, 9, 11];
const BORROWED_DEGREES = [0, 2, 3, 4, 5, 7, 8, 9, 10, 11];
const ALL_12_DEGREES   = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// All 13 Stages — Functional Key-Sense Roadmap (Cadence establishes do; all notes free-entry!)
const STAGES = [
  {
    id: "ks-1",
    num: 1,
    phase: "Phase 1 · 1-Note Key Sense",
    name: "1-Note Major Scale",
    description: "Cadence → 1 mystery note (do to ↑do, no do anchor)",
    length: 1,
    offsets: [0, 2, 4, 5, 7, 9, 11, 12]
  },
  {
    id: "ks-2",
    num: 2,
    phase: "Phase 1 · 1-Note Key Sense",
    name: "1-Note Full Range",
    description: "Cadence → 1 note across low so to ↑do",
    length: 1,
    offsets: buildOffsets(MAJOR_DEGREES, -5, 12)
  },
  {
    id: "ks-3",
    num: 3,
    phase: "Phase 2 · 2-Note Free Entry",
    name: "2-Note Major Pentatonic",
    description: "do, re, mi, so, la (neither note forced to be do)",
    length: 2,
    offsets: [0, 2, 4, 7, 9]
  },
  {
    id: "ks-4",
    num: 4,
    phase: "Phase 2 · 2-Note Free Entry",
    name: "2-Note Pentachord (do–so)",
    description: "do, re, mi, fa, so (locks mi↔fa without do crutch)",
    length: 2,
    offsets: [0, 2, 4, 5, 7]
  },
  {
    id: "ks-5",
    num: 5,
    phase: "Phase 2 · 2-Note Free Entry",
    name: "2-Note Full Upper Octave",
    description: "do to ↑do (2 unanchored notes + leaps)",
    length: 2,
    offsets: [0, 2, 4, 5, 7, 9, 11, 12]
  },
  {
    id: "ks-6",
    num: 6,
    phase: "Phase 2 · 2-Note Free Entry",
    name: "2-Note Below & Above Do",
    description: "low so to ↑do (unanchored across do)",
    length: 2,
    offsets: buildOffsets(MAJOR_DEGREES, -5, 12)
  },
  {
    id: "ks-7",
    num: 7,
    phase: "Phase 3 · 3-Note Diatonic Melodies",
    name: "3-Note Upper Octave",
    description: "3 unanchored major notes (do to ↑do)",
    length: 3,
    offsets: [0, 2, 4, 5, 7, 9, 11, 12]
  },
  {
    id: "ks-8",
    num: 8,
    phase: "Phase 3 · 3-Note Diatonic Melodies",
    name: "3-Note Full Diatonic",
    description: "3 unanchored notes (low so to ↑do)",
    length: 3,
    offsets: buildOffsets(MAJOR_DEGREES, -5, 12)
  },
  {
    id: "ks-9",
    num: 9,
    phase: "Phase 4 · Chromatic in Key",
    name: "1-Note All 12 Chromatic",
    description: "Cadence → 1 chromatic note (adds ra, me, se, le, te)",
    length: 1,
    offsets: buildOffsets(ALL_12_DEGREES, 0, 12)
  },
  {
    id: "ks-10",
    num: 10,
    phase: "Phase 4 · Chromatic in Key",
    name: "2-Note Borrowed Minor",
    description: "Diatonic + me (♭3), le (♭6), te (♭7) (low so–↑do)",
    length: 2,
    offsets: buildOffsets(BORROWED_DEGREES, -5, 12)
  },
  {
    id: "ks-11",
    num: 11,
    phase: "Phase 4 · Chromatic in Key",
    name: "3-Note All 12 Chromatic",
    description: "3 unanchored chromatic notes (±1 oct)",
    length: 3,
    offsets: buildOffsets(ALL_12_DEGREES, -12, 12)
  },
  {
    id: "ks-12",
    num: 12,
    phase: "Phase 5 · 4-Note Melodic Mastery",
    name: "4-Note Full Diatonic",
    description: "4 unanchored major notes (low so to ↑do)",
    length: 4,
    offsets: buildOffsets(MAJOR_DEGREES, -5, 12)
  },
  {
    id: "ks-13",
    num: 13,
    phase: "Phase 5 · 4-Note Melodic Mastery",
    name: "4-Note All 12 Chromatic",
    description: "4 unanchored chromatic notes (±1 oct)",
    length: 4,
    offsets: buildOffsets(ALL_12_DEGREES, -12, 12)
  }
];

const DEFAULT_SETTINGS = {
  activeStageId: "ks-1",    // "ks-1".."ks-13" or "custom"
  customLength: 2,
  customStartOnDo: false,   // Optional legacy anchor for Custom mode only
  customRegister: "above",  // "above" | "plagal" | "both"
  customOffsets: buildOffsets(MAJOR_DEGREES, 0, 12),
  cadenceFreq: "auto",      // "auto" (1-Note: Every Q; 2-4 Note: Key Chg) | "every" | "keychange" | "manual"
  cadenceType: "full",      // "full" | "tonic"
  keyMode: "every5",        // "every5" | "every10" | "every1" | "fixed"
  fixedKey: "0",            // "0".."11"
  speed: "medium",          // "slow" | "medium" | "fast"
  samplingMode: "adaptive", // "adaptive" | "uniform"
  keypadStyle: "piano",     // "piano" | "grid"
  keypadMode: "allowed",    // "allowed" | "stable" | "all"
  allowRepeats: false,
  autoPlay: true,
  fatigueAlerts: true,
  autoWarmup: true
};

// --- State ---
let settings = loadSettings();
let progressMap = loadProgress();

let sequence = [];            // MIDI numbers [n1, ...]
let sequenceOffsets = [];     // Signed offsets [off1, ...]
let guesses = [];             // Semitone guesses [g1, ...]
let slotReplayCounts = [];    // Individual note replays before Confirm (fluency signal)
let activeSlot = 0;
let isConfirmed = false;
let clearDataArmed = false;

let currentKeyPc = null;      // 0..11
let currentRootMidi = null;   // Fixed across a key block
let trialsInKey = 1;          // 1..blockSize
let justModulated = true;
let cadencePlayedForCurrent = false;

let isAudioReady = false;
let activeTimeouts = [];
let playbackGeneration = 0;
let settingsDirtyForSequence = false;

// --- Silent Arcade & Studio Gamification State ---
let currentCombo = 0;
let nemesisPairKey = null;    // "a-b"
let nemesisStreak = 0;
let nemesisClearedFlash = false;
let survivalActive = false;
let survivalHearts = 3;
let survivalScore = 0;
let survivalOver = false;
let survivalLastResult = null; // { isPB, best }

// --- Session Fatigue & Guided Warm-Up Monitors ---
const fatigueMonitor = window.SolfegeFatigueMonitor
  ? window.SolfegeFatigueMonitor.createMonitor()
  : null;
const warmupMonitor = window.SolfegeFatigueMonitor && window.SolfegeFatigueMonitor.createWarmupMonitor
  ? window.SolfegeFatigueMonitor.createWarmupMonitor()
  : null;
let warmupActive = false;
let sequenceWarmupPhase = null; // Frozen per generated sequence ("anchor" | "stretch" | "ready_check" | null)
let trialReadyAtMs = performance.now();
let seqPlayCountForTrial = 0;
let extraCadenceCountForTrial = 0;
let lastCadenceTypeForTrial = "none";

function getStageHistoricalAcc(stageId) {
  const rec = getStageProgress(stageId);
  if (rec.trials && rec.trials.length >= 15) {
    return rec.trials.filter(Boolean).length / rec.trials.length;
  }
  if (rec.history && rec.history.length > 0) {
    return (rec.history[0].pct || 80) / 100;
  }
  return null;
}

function startWarmupMode({ generate = true } = {}) {
  if (survivalActive) {
    survivalActive = false;
    survivalOver = false;
  }
  warmupActive = true;
  if (warmupMonitor) {
    warmupMonitor.reset({ stageHistoricalAcc: getStageHistoricalAcc(settings.activeStageId) });
  }
  if (generate) {
    generateSequence({ forceModulate: true });
    if (settings.autoPlay && isAudioReady) {
      playSequence({ allowAutoCadence: true });
    }
  }
}

function finishWarmupMode({ warmedUp = false, generate = true } = {}) {
  const snap = warmupMonitor ? warmupMonitor.getSnapshot() : null;
  warmupActive = false;
  sequenceWarmupPhase = null;
  if (fatigueMonitor) {
    if (warmedUp || (snap && snap.n >= 6)) {
      fatigueMonitor.startWarmedUp(getFatigueContextKey());
    } else {
      fatigueMonitor.reset(getFatigueContextKey());
    }
  }
  if (generate) {
    generateSequence({ forceModulate: true });
    if (settings.autoPlay && isAudioReady) {
      playSequence({ allowAutoCadence: true });
    }
  }
}

function shouldAutoStartWarmup() {
  if (!settings.autoWarmup || !warmupMonitor) return false;
  try {
    const raw = localStorage.getItem(LAST_SCORED_TS_KEY);
    if (!raw) return true; // Brand-new session
    const lastTs = Number(raw);
    if (!isFinite(lastTs)) return true;
    return (Date.now() - lastTs) >= AUTO_WARMUP_IDLE_MS;
  } catch {
    return false;
  }
}

function getFatigueContextKey() {
  if (settings.activeStageId !== "custom") return settings.activeStageId;
  const sortedOffs = [...(settings.customOffsets || [])].sort((a, b) => a - b).join(",");
  return `custom:${settings.customLength}:${sortedOffs}`;
}

// --- Audio Engine (Tone.js Salamander Piano + Synth fallback) ---
const SALAMANDER_URLS = {
  A1: "A1.mp3", C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3",
  A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3",
  A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3",
  A4: "A4.mp3", C5: "C5.mp3", "D#5": "Ds5.mp3", "F#5": "Fs5.mp3",
  A5: "A5.mp3", C6: "C6.mp3"
};

let instrument = null;

function initInstrument() {
  const badge = document.getElementById("audio-badge");
  if (typeof Tone === "undefined") {
    badge.textContent = "Audio Unavailable";
    badge.className = "badge badge-error";
    return;
  }

  let fallbackTriggered = false;

  const activateFallback = () => {
    if (fallbackTriggered || isAudioReady) return;
    fallbackTriggered = true;
    instrument = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.015, decay: 0.25, sustain: 0.25, release: 0.9 }
    }).toDestination();
    instrument.volume.value = -5;
    markAudioReady("Synth Ready");
  };

  try {
    instrument = new Tone.Sampler({
      urls: SALAMANDER_URLS,
      baseUrl: "https://tonejs.github.io/audio/salamander/",
      onload: () => {
        if (!fallbackTriggered) markAudioReady("Piano Ready");
      },
      onerror: () => activateFallback()
    }).toDestination();
    instrument.volume.value = 3;

    setTimeout(() => {
      if (!isAudioReady) activateFallback();
    }, 8000);
  } catch {
    activateFallback();
  }
}

function markAudioReady(label) {
  isAudioReady = true;
  const badge = document.getElementById("audio-badge");
  badge.textContent = label;
  badge.className = "badge badge-ready";

  document.getElementById("play-sequence-btn").disabled = false;
  document.getElementById("play-cadence-btn").disabled = false;
  document.getElementById("refresh-btn").disabled = false;
  renderNoteCards();

  setTimeout(() => {
    if (badge.classList.contains("badge-ready")) {
      badge.classList.add("hidden");
    }
  }, 2600);
}

async function ensureAudioStarted() {
  if (typeof Tone !== "undefined" && Tone.context.state !== "running") {
    await Tone.start();
  }
}

// --- Storage ---
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, customOffsets: [...DEFAULT_SETTINGS.customOffsets] };
    const p = JSON.parse(raw);

    const validStageIds = new Set(["custom", ...STAGES.map((s) => s.id)]);
    const activeStageId = validStageIds.has(p.activeStageId) ? p.activeStageId : DEFAULT_SETTINGS.activeStageId;
    const customLength = [1, 2, 3, 4].includes(p.customLength) ? p.customLength : DEFAULT_SETTINGS.customLength;
    const customStartOnDo = Boolean(p.customStartOnDo);
    const customRegister = REGISTER_BOUNDS[p.customRegister] ? p.customRegister : DEFAULT_SETTINGS.customRegister;
    const customOffsets = Array.isArray(p.customOffsets)
      ? [...new Set(p.customOffsets.filter((n) => Number.isInteger(n) && n >= -12 && n <= 12))].sort((a, b) => a - b)
      : [...DEFAULT_SETTINGS.customOffsets];

    // If migrating from legacy stage-1..stage-13, reset cadenceFreq to "auto" so Phase 1 plays Every Q
    const migratedFromLegacy = Boolean(p.activeStageId && !validStageIds.has(p.activeStageId));
    const cadenceFreq = migratedFromLegacy
      ? "auto"
      : (["auto", "every", "keychange", "manual"].includes(p.cadenceFreq) ? p.cadenceFreq : "auto");

    return {
      activeStageId,
      customLength,
      customStartOnDo,
      customRegister,
      customOffsets: customOffsets.length > 0 ? customOffsets : [...DEFAULT_SETTINGS.customOffsets],
      cadenceFreq,
      cadenceType: ["full", "tonic"].includes(p.cadenceType) ? p.cadenceType : "full",
      keyMode: ["every5", "every10", "every1", "fixed"].includes(p.keyMode) ? p.keyMode : "every5",
      fixedKey: /^\d+$/.test(String(p.fixedKey)) && Number(p.fixedKey) >= 0 && Number(p.fixedKey) <= 11
        ? String(p.fixedKey)
        : "0",
      speed: SPEED_CONFIG[p.speed] ? p.speed : "medium",
      samplingMode: ["adaptive", "uniform"].includes(p.samplingMode) ? p.samplingMode : "adaptive",
      keypadStyle: ["piano", "grid"].includes(p.keypadStyle) ? p.keypadStyle : "piano",
      keypadMode: ["allowed", "stable", "all"].includes(p.keypadMode) ? p.keypadMode : "allowed",
      allowRepeats: Boolean(p.allowRepeats),
      autoPlay: p.autoPlay !== undefined ? Boolean(p.autoPlay) : true,
      fatigueAlerts: p.fatigueAlerts !== undefined ? Boolean(p.fatigueAlerts) : true,
      autoWarmup: p.autoWarmup !== undefined ? Boolean(p.autoWarmup) : true
    };
  } catch {
    return { ...DEFAULT_SETTINGS, customOffsets: [...DEFAULT_SETTINGS.customOffsets] };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveProgress() {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progressMap));
  } catch {
    // Ignore storage errors
  }
}

function getStageProgress(stageId) {
  if (!progressMap[stageId]) {
    progressMap[stageId] = {
      trials: [],           // Current run trials (0..200 booleans)
      totalTrials: 0,       // Lifetime trials across runs
      runCount: 1,          // Active run number (1, 2, ...)
      history: [],          // Archived runs [{ run, n, correct, pct, date }]
      degreeStats: {},      // Current run per-pc { correct, total }
      offsetStats: {},      // Current run per-signed-offset { correct, total, weightedMisses, exposures }
      priorOffsetStats: {}, // Light decayed carryover prior from previous run(s)
      confusions: {},       // Current run symmetric confusion counts "pcA-pcB": count
      mastered: false
    };
  } else {
    // Backwards-compatible migration for existing saved progress
    const rec = progressMap[stageId];
    if (!Array.isArray(rec.trials)) rec.trials = [];
    if (typeof rec.totalTrials !== "number") rec.totalTrials = rec.trials.length;
    if (typeof rec.runCount !== "number") rec.runCount = 1;
    if (!Array.isArray(rec.history)) rec.history = [];
    if (!rec.degreeStats || typeof rec.degreeStats !== "object") rec.degreeStats = {};
    if (!rec.offsetStats || typeof rec.offsetStats !== "object") rec.offsetStats = {};
    if (!rec.priorOffsetStats || typeof rec.priorOffsetStats !== "object") rec.priorOffsetStats = {};
    if (!rec.confusions || typeof rec.confusions !== "object") rec.confusions = {};

    // One-time migration: carry legacy degreeStats into offsetStats so in-progress runs merge cleanly
    if (Object.keys(rec.offsetStats).length === 0 && Object.keys(rec.degreeStats).length > 0) {
      const stObj = STAGES.find((s) => s.id === stageId);
      const stageOffsets = stObj ? stObj.offsets : settings.customOffsets;
      Object.entries(rec.degreeStats).forEach(([degKey, st]) => {
        if (!st || st.total <= 0) return;
        const pc = Number(degKey);
        const matching = stageOffsets.filter((o) => ((o % 12) + 12) % 12 === pc && (o !== 0 || stageOffsets.length <= 3 || !stageOffsets.includes(12)));
        const targets = matching.length > 0 ? matching : stageOffsets.filter((o) => ((o % 12) + 12) % 12 === pc);
        if (targets.length === 0) return;
        const perTotal = Math.round(st.total / targets.length);
        const perCorrect = Math.round(st.correct / targets.length);
        const perMisses = Math.max(0, perTotal - perCorrect);
        targets.forEach((off) => {
          rec.offsetStats[String(off)] = {
            correct: perCorrect,
            total: perTotal,
            weightedMisses: perMisses,
            exposures: perTotal
          };
        });
      });
    }
  }
  return progressMap[stageId];
}

function ensureOffsetStat(map, offKey) {
  if (!map[offKey]) {
    map[offKey] = { correct: 0, total: 0, weightedMisses: 0, exposures: 0 };
  }
  return map[offKey];
}

function computeProgressMetrics(stageId) {
  const rec = getStageProgress(stageId);
  const windowTrials = rec.trials;
  const n = windowTrials.length;
  const right = windowTrials.filter(Boolean).length;
  const pct = n > 0 ? Math.round((right / n) * 100) : null;
  const isPassingNow = n >= GOAL_TRIALS && pct >= GOAL_ACCURACY;
  if (isPassingNow && !rec.mastered) {
    rec.mastered = true;
    saveProgress();
  }
  const bestRunPct = rec.history.reduce((best, r) => (r.pct > best ? r.pct : best), pct ?? -1);
  return {
    n,
    right,
    pct,
    runCount: rec.runCount,
    history: rec.history,
    bestRunPct: bestRunPct >= 0 ? bestRunPct : null,
    totalTrials: rec.totalTrials,
    mastered: rec.mastered,
    degreeStats: rec.degreeStats,
    offsetStats: rec.offsetStats,
    confusions: rec.confusions
  };
}

function startNewRun(stageId) {
  const rec = getStageProgress(stageId);
  const n = rec.trials.length;
  const right = rec.trials.filter(Boolean).length;
  const pct = n > 0 ? Math.round((right / n) * 100) : 0;

  // Archive meaningful runs (at least 10 trials) into run history
  if (n >= 10) {
    const today = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    rec.history.unshift({
      run: rec.runCount,
      n,
      correct: right,
      pct,
      date: today
    });
    if (rec.history.length > 20) rec.history.pop();
  }

  // Build light decayed carryover prior from completed run's weak spots
  const nextPrior = {};
  const DECAY = 0.35;
  const MAX_PRIOR_TOTAL = 12;
  const offsetEntries = Object.entries(rec.offsetStats);

  if (offsetEntries.length > 0) {
    offsetEntries.forEach(([offKey, st]) => {
      if (!st || st.total <= 0) return;
      const oldPrior = rec.priorOffsetStats[offKey] || { weightedMisses: 0, total: 0 };
      const combinedTotal = st.total + oldPrior.total * 0.5;
      const combinedMisses = st.weightedMisses + oldPrior.weightedMisses * 0.5;
      const scale = Math.min(DECAY, MAX_PRIOR_TOTAL / Math.max(1, combinedTotal));
      nextPrior[offKey] = {
        total: Number((combinedTotal * scale).toFixed(2)),
        weightedMisses: Number((combinedMisses * scale).toFixed(2))
      };
    });
  } else {
    // Migration fallback: seed prior from legacy degreeStats if user finished Run #1 before offsetStats existed
    const activeOffsets = getActiveOffsets();
    Object.entries(rec.degreeStats).forEach(([degKey, st]) => {
      if (!st || st.total <= 0) return;
      const pc = Number(degKey);
      const matchingOffsets = activeOffsets.filter((o) => ((o % 12) + 12) % 12 === pc);
      if (matchingOffsets.length === 0) return;
      const misses = Math.max(0, st.total - st.correct);
      const perTotal = st.total / matchingOffsets.length;
      const perMisses = misses / matchingOffsets.length;
      const scale = Math.min(DECAY, MAX_PRIOR_TOTAL / Math.max(1, perTotal));
      matchingOffsets.forEach((off) => {
        nextPrior[String(off)] = {
          total: Number((perTotal * scale).toFixed(2)),
          weightedMisses: Number((perMisses * scale).toFixed(2))
        };
      });
    });
  }

  rec.priorOffsetStats = nextPrior;
  rec.trials = [];
  rec.degreeStats = {};
  rec.offsetStats = {};
  rec.confusions = {};
  rec.runCount = (rec.runCount || 1) + 1;
  // Preserve rec.mastered and rec.history!
  saveProgress();
}

// --- Active Config Helpers ---
function getActiveStage() {
  if (settings.activeStageId === "custom") return null;
  return STAGES.find((s) => s.id === settings.activeStageId) || STAGES[0];
}

function getActiveLength() {
  if (warmupActive && sequenceWarmupPhase === "anchor") return 1;
  const st = getActiveStage();
  return st ? st.length : settings.customLength;
}

function isStartOnDo() {
  if (warmupActive && sequenceWarmupPhase === "anchor") return false;
  const st = getActiveStage();
  if (st) return Boolean(st.startOnDo);
  return Boolean(settings.customStartOnDo && settings.customLength >= 2);
}

function getFirstInputSlot() {
  return isStartOnDo() ? 1 : 0;
}

function getActiveOffsets() {
  const st = getActiveStage();
  const base = st ? st.offsets : settings.customOffsets;
  if (warmupActive && sequenceWarmupPhase === "anchor") {
    const majorSet = new Set(MAJOR_DEGREES);
    const diatonic = base.filter((o) => majorSet.has(((o % 12) + 12) % 12));
    if (diatonic.length >= 3) return diatonic;
  }
  return base;
}

function getAllowedPitchClasses(offsets = getActiveOffsets()) {
  const pcs = new Set();
  offsets.forEach((o) => pcs.add(((o % 12) + 12) % 12));
  return [...pcs].sort((a, b) => a - b);
}

function getBlockSize() {
  if (warmupActive && sequenceWarmupPhase === "anchor") return Infinity; // Fixed key during 3-trial anchor phase
  if (survivalActive) return 3; // Survival shifts to a distant key every 3 trials
  if (settings.keyMode === "every1") return 1;
  if (settings.keyMode === "every5") return 5;
  if (settings.keyMode === "every10") return 10;
  return Infinity; // fixed
}

function getAutoFadePhase() {
  const len = getActiveLength();
  if (len === 1) {
    return {
      name: "1-Note Key Sense (Every Q)",
      cadenceFreq: "every",
      cadenceType: settings.cadenceType || "full",
      desc: "Plays a cadence before every 1-note prompt (ToneDear / Functional Ear style) so every note is judged directly against the key center."
    };
  }
  return {
    name: "Multi-Note Retention (Key Change)",
    cadenceFreq: "keychange",
    cadenceType: settings.cadenceType || "full",
    desc: "Plays the cadence once on each key change so you hold the internalized key map across the block."
  };
}

function getEffectiveCadencePolicy() {
  if (warmupActive && (sequenceWarmupPhase === "anchor" || sequenceWarmupPhase === "stretch")) {
    return { freq: "every", type: "full" };
  }
  if (settings.cadenceFreq === "auto") {
    const phase = getAutoFadePhase();
    return { freq: phase.cadenceFreq, type: phase.cadenceType };
  }
  return { freq: settings.cadenceFreq, type: settings.cadenceType };
}

function getDueCadenceType() {
  if (cadencePlayedForCurrent) return null;
  const policy = getEffectiveCadencePolicy();
  if (policy.freq === "manual") return null;
  if (policy.freq === "every") return policy.type;
  if (policy.freq === "keychange" && justModulated) return policy.type;
  return null;
}

// --- Pitch & Formatting Helpers ---
function midiToToneNote(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${TONE_NOTE_NAMES[midi % 12]}${octave}`;
}

function midiToDisplayNote(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES_DISPLAY[midi % 12]}${octave}`;
}

function getSemitoneOffset(midi, rootMidi) {
  return ((midi - rootMidi) % 12 + 12) % 12;
}

function getSolfegeName(semitone) {
  return SOLFEGE[semitone]?.name ?? "?";
}

function getDirectionSymbol(midi, rootMidi) {
  if (midi > rootMidi) return "↑";
  if (midi < rootMidi) return "↓";
  return "=";
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function describeOffsetPool(offsets) {
  const minOff = Math.min(...offsets);
  const maxOff = Math.max(...offsets);
  if (minOff >= 0) return "Above do";
  if (minOff >= -5 && maxOff <= 12) return "Low so–↑do";
  if (maxOff <= 0) return "Below do";
  return "±1 Octave";
}

// --- Key Modulation & Sequence Generation ---
function pickValidRootMidiForKey(keyPc, offsets) {
  const minOff = Math.min(0, ...offsets);
  const maxOff = Math.max(0, ...offsets);
  const minRoot = MIN_MIDI - minOff;
  const maxRoot = MAX_MIDI - maxOff;

  const candidates = [];
  for (let r = minRoot; r <= maxRoot; r++) {
    if (r % 12 === keyPc) {
      candidates.push(r);
    }
  }
  if (candidates.length > 0) {
    return randomItem(candidates);
  }
  // Fallback (should never happen since maxRoot - minRoot >= 12)
  for (let r = MIN_MIDI; r <= MAX_MIDI; r++) {
    if (r % 12 === keyPc) return r;
  }
  return 60;
}

function ensureKeyForNewSequence(forceModulate = false, advanceBlock = false) {
  const offsets = getActiveOffsets();
  const minOff = Math.min(0, ...offsets);
  const maxOff = Math.max(0, ...offsets);

  const rootStillValid =
    currentRootMidi !== null &&
    currentRootMidi + minOff >= MIN_MIDI &&
    currentRootMidi + maxOff <= MAX_MIDI;

  if (settings.keyMode === "fixed") {
    const fixedPc = Number(settings.fixedKey);
    const changed = currentKeyPc !== fixedPc || !rootStillValid;
    currentKeyPc = fixedPc;
    if (changed) {
      currentRootMidi = pickValidRootMidiForKey(fixedPc, offsets);
      trialsInKey = 1;
      justModulated = true;
    } else {
      justModulated = false;
    }
    return;
  }

  const blockSize = getBlockSize();

  if (forceModulate || currentKeyPc === null || !rootStillValid) {
    const nextKeyPc = currentKeyPc === null
      ? Math.floor(Math.random() * 12)
      : (currentKeyPc + randomItem(DISTANT_MODULATION_JUMPS)) % 12;
    currentKeyPc = nextKeyPc;
    currentRootMidi = pickValidRootMidiForKey(nextKeyPc, offsets);
    trialsInKey = 1;
    justModulated = true;
    return;
  }

  if (advanceBlock) {
    if (trialsInKey >= blockSize) {
      // Distant modulation (±3, ±4, ±6 semitones)
      const nextKeyPc = (currentKeyPc + randomItem(DISTANT_MODULATION_JUMPS)) % 12;
      currentKeyPc = nextKeyPc;
      currentRootMidi = pickValidRootMidiForKey(nextKeyPc, offsets);
      trialsInKey = 1;
      justModulated = true;
    } else {
      trialsInKey += 1;
      justModulated = false;
    }
  } else {
    justModulated = false;
  }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatOffsetLabel(off, activeOffsets) {
  const pc = ((off % 12) + 12) % 12;
  const name = getSolfegeName(pc);
  if (off === 0) return "do";
  if (off === 12) return "↑do";
  if (off < 0) return `↓${name}`;
  const hasLowerTwin = activeOffsets.some((o) => o < 0 && ((o % 12) + 12) % 12 === pc);
  return hasLowerTwin ? `↑${name}` : name;
}

function weightedRandomPick(items, getWeight) {
  let total = 0;
  const weights = items.map((item) => {
    const w = Math.max(0.01, getWeight(item));
    total += w;
    return w;
  });
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function computeOffsetWeights(validOffsets, stageId) {
  const weights = new Map();
  if (settings.samplingMode !== "adaptive" || validOffsets.length === 0) {
    validOffsets.forEach((o) => weights.set(o, 1.0));
    return weights;
  }

  const rec = getStageProgress(stageId);
  const ALPHA = 10;
  const BASELINE_ERR = 0.15;

  // 1) Smoothed difficulty rate per signed offset (current run + decayed prior)
  const errRates = new Map();
  let errSum = 0;
  let expSum = 0;

  validOffsets.forEach((off) => {
    const key = String(off);
    const cur = rec.offsetStats[key] || { total: 0, weightedMisses: 0, exposures: 0 };
    const prior = rec.priorOffsetStats[key] || { total: 0, weightedMisses: 0 };
    const effTotal = cur.total + prior.total;
    const effMisses = cur.weightedMisses + prior.weightedMisses;
    const smoothedErr = (effMisses + ALPHA * BASELINE_ERR) / (effTotal + ALPHA);
    errRates.set(off, smoothedErr);
    errSum += smoothedErr;
    expSum += cur.exposures || 0;
  });

  const meanErr = errSum / validOffsets.length;

  // 2) Compute tight difficulty multipliers [0.90, 1.12]
  const diffMults = new Map();
  let sumDiffMult = 0;
  validOffsets.forEach((off) => {
    const dm = clamp(1 + 0.9 * (errRates.get(off) - meanErr), 0.90, 1.12);
    diffMults.set(off, dm);
    sumDiffMult += dm;
  });

  // 3) Soft coverage guard around each pitch's OWN weighted target share (never cancels diffMult!)
  validOffsets.forEach((off) => {
    const key = String(off);
    const cur = rec.offsetStats[key] || { exposures: 0 };
    const dm = diffMults.get(off);
    const targetExp = expSum * (dm / sumDiffMult);
    const lag = targetExp - (cur.exposures || 0);
    const covMult = clamp(1 + 0.12 * lag, 0.78, 1.35);
    weights.set(off, dm * covMult);
  });

  return weights;
}

function generateSequence({ forceModulate = false, advanceBlock = false } = {}) {
  stopPlayback();
  sequenceWarmupPhase = (warmupActive && warmupMonitor) ? warmupMonitor.getPhaseInfo().phase : null;
  ensureKeyForNewSequence(forceModulate, advanceBlock);

  const length = getActiveLength();
  const offsets = getActiveOffsets();
  const rootMidi = currentRootMidi;

  const validOffsets = offsets.filter((off) => {
    const midi = rootMidi + off;
    return midi >= MIN_MIDI && midi <= MAX_MIDI;
  });

  // Group allowed signed offsets by pitch class for uniform mode; use signed-offset weights in adaptive mode
  const degreeToOffsets = new Map();
  for (const off of validOffsets) {
    const pc = ((off % 12) + 12) % 12;
    if (!degreeToOffsets.has(pc)) degreeToOffsets.set(pc, []);
    degreeToOffsets.get(pc).push(off);
  }

  const availableDegrees = [...degreeToOffsets.keys()];
  const offsetWeights = computeOffsetWeights(validOffsets, settings.activeStageId);
  const prevOffsets = sequenceOffsets.length === length ? [...sequenceOffsets] : null;
  const prevPcs = prevOffsets ? prevOffsets.map((o) => ((o % 12) + 12) % 12) : null;

  const startOnDo = isStartOnDo();
  const firstSlot = startOnDo ? 1 : 0;

  const rollCandidateOffsets = () => {
    const candidate = startOnDo ? [0] : [];
    // If legacy Custom startOnDo is enabled on 3-note, ban returning to unison do on Note 3
    const banUnisonReturnOnNote3 = startOnDo && length === 3 && validOffsets.length >= 4;

    for (let i = firstSlot; i < length; i++) {
      const prevOff = i > 0 ? candidate[i - 1] : null;
      const disallowOff = (off) => {
        if (prevOff !== null && !settings.allowRepeats && off === prevOff) return true;
        if (banUnisonReturnOnNote3 && i === 2 && off === 0) return true;
        return false;
      };

      if (settings.samplingMode === "adaptive") {
        let pool = validOffsets;
        const filtered = validOffsets.filter((off) => !disallowOff(off));
        if (filtered.length > 0) pool = filtered;
        candidate.push(weightedRandomPick(pool, (off) => offsetWeights.get(off) || 1.0));
      } else {
        let eligibleDegrees = availableDegrees.filter((deg) =>
          degreeToOffsets.get(deg).some((off) => !disallowOff(off))
        );
        if (eligibleDegrees.length === 0) eligibleDegrees = availableDegrees;
        const deg = randomItem(eligibleDegrees);
        let candidateOffsets = degreeToOffsets.get(deg);
        const filtered = candidateOffsets.filter((off) => !disallowOff(off));
        if (filtered.length > 0) candidateOffsets = filtered;
        candidate.push(randomItem(candidateOffsets));
      }
    }
    return candidate;
  };

  // Avoid repeating the previous sequence's solfege pattern (or exact pitch contour) back-to-back
  let chosenOffsets = rollCandidateOffsets();
  if (prevOffsets) {
    const isSameSolfege = (offs) =>
      arraysEqual(offs.map((o) => ((o % 12) + 12) % 12), prevPcs);

    let attempts = 0;
    while (attempts < 16 && isSameSolfege(chosenOffsets)) {
      chosenOffsets = rollCandidateOffsets();
      attempts++;
    }
    let contourAttempts = 0;
    while (contourAttempts < 12 && arraysEqual(chosenOffsets, prevOffsets)) {
      chosenOffsets = rollCandidateOffsets();
      contourAttempts++;
    }
  }

  sequenceOffsets = chosenOffsets;
  sequence = chosenOffsets.map((off) => rootMidi + off);
  guesses = Array(length).fill(null);
  if (startOnDo) guesses[0] = 0;
  slotReplayCounts = Array(length).fill(0);
  activeSlot = firstSlot;
  isConfirmed = false;
  cadencePlayedForCurrent = false;
  trialReadyAtMs = performance.now();
  seqPlayCountForTrial = 0;
  extraCadenceCountForTrial = 0;
  lastCadenceTypeForTrial = "none";
  if (fatigueMonitor) fatigueMonitor.setContext(getFatigueContextKey());

  renderAll();
}

// --- Playback (Notes & Cadences) ---
function stopPlayback() {
  playbackGeneration++;
  activeTimeouts.forEach((id) => clearTimeout(id));
  activeTimeouts = [];

  document.querySelectorAll(".note-card.is-playing").forEach((el) => {
    el.classList.remove("is-playing");
  });
  const playSeqBtn = document.getElementById("play-sequence-btn");
  const cadenceBtn = document.getElementById("play-cadence-btn");
  if (playSeqBtn) playSeqBtn.classList.remove("playing");
  if (cadenceBtn) cadenceBtn.classList.remove("playing");
}

function buildCadenceChords(rootMidi, type) {
  // Voice-led I-IV-V-I clearly anchoring rootMidi as do
  let I, IV, V;
  if (rootMidi >= 48) {
    I  = [rootMidi - 12, rootMidi, rootMidi + 4, rootMidi + 7];
    IV = [rootMidi - 7,  rootMidi, rootMidi + 5, rootMidi + 9];
    V  = [rootMidi - 5,  rootMidi - 1, rootMidi + 2, rootMidi + 7];
  } else {
    I  = [rootMidi, rootMidi + 4, rootMidi + 7, rootMidi + 12];
    IV = [rootMidi + 5, rootMidi + 9, rootMidi + 12];
    V  = [rootMidi + 7, rootMidi + 11, rootMidi + 14];
  }

  if (type === "tonic") {
    return [{ notes: I, duration: "2n", delayMs: 0 }];
  }
  return [
    { notes: I,  duration: "4n", delayMs: 0 },
    { notes: IV, duration: "4n", delayMs: 330 },
    { notes: V,  duration: "4n", delayMs: 660 },
    { notes: I,  duration: "2n", delayMs: 990 }
  ];
}

function scheduleCadence(type, gen, startOffsetMs = 0) {
  lastCadenceTypeForTrial = type || "full";
  const chords = buildCadenceChords(currentRootMidi, type);
  const cadenceBtn = document.getElementById("play-cadence-btn");
  cadenceBtn.classList.add("playing");

  chords.forEach((chord) => {
    const t = setTimeout(() => {
      if (gen !== playbackGeneration) return;
      const toneNotes = chord.notes.map(midiToToneNote);
      instrument.triggerAttackRelease(toneNotes, chord.duration, undefined, 0.72);
    }, startOffsetMs + chord.delayMs);
    activeTimeouts.push(t);
  });

  const totalDurationMs = type === "tonic" ? 640 : 1520;
  const endT = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    cadenceBtn.classList.remove("playing");
  }, startOffsetMs + totalDurationMs);
  activeTimeouts.push(endT);

  return totalDurationMs;
}

async function playCadenceOnly() {
  if (!isAudioReady || !instrument || currentRootMidi === null) return;
  if (!isConfirmed) extraCadenceCountForTrial += 1;
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const policy = getEffectiveCadencePolicy();
  const type = policy.type === "tonic" && settings.cadenceFreq !== "manual" ? "tonic" : "full";
  cadencePlayedForCurrent = true;
  scheduleCadence(type, gen, 0);
}

async function playSingleNote(index) {
  if (!isAudioReady || !instrument || index < 0 || index >= sequence.length) return;
  const firstSlot = getFirstInputSlot();
  if (!isConfirmed && index >= firstSlot && slotReplayCounts[index] !== undefined) {
    slotReplayCounts[index] += 1;
  }
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const noteName = midiToToneNote(sequence[index]);
  const duration = SPEED_CONFIG[settings.speed].duration;

  instrument.triggerAttackRelease(noteName, duration);
  highlightNoteCard(index, Math.min(520, SPEED_CONFIG[settings.speed].stepMs), gen);
}

async function playSequence({ allowAutoCadence = true } = {}) {
  if (!isAudioReady || !instrument || sequence.length === 0) return;
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const { stepMs, duration } = SPEED_CONFIG[settings.speed];
  const playSeqBtn = document.getElementById("play-sequence-btn");
  playSeqBtn.classList.add("playing");

  let melodyStartMs = 0;
  if (allowAutoCadence) {
    const dueCadence = getDueCadenceType();
    if (dueCadence) {
      cadencePlayedForCurrent = true;
      melodyStartMs = scheduleCadence(dueCadence, gen, 0) + 120;
    }
  }

  if (!isConfirmed) {
    seqPlayCountForTrial += 1;
    if (seqPlayCountForTrial === 1) {
      trialReadyAtMs = performance.now() + melodyStartMs + sequence.length * stepMs;
    }
  }

  sequence.forEach((midi, idx) => {
    const startTimer = setTimeout(() => {
      if (gen !== playbackGeneration) return;
      instrument.triggerAttackRelease(midiToToneNote(midi), duration);
      highlightNoteCard(idx, Math.max(260, stepMs - 80), gen);
    }, melodyStartMs + idx * stepMs);
    activeTimeouts.push(startTimer);
  });

  const endTimer = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    playSeqBtn.classList.remove("playing");
  }, melodyStartMs + sequence.length * stepMs + 160);
  activeTimeouts.push(endTimer);
}

// Resolve a user's guessed pitch class into the closest singable/playable octave to the actual note
function resolveGuessedMidi(index) {
  if (index < 0 || index >= sequence.length) return currentRootMidi;
  if (isStartOnDo() && index === 0) return sequence[0];
  const rootMidi = currentRootMidi;
  const actualMidi = sequence[index];
  const guessPc = guesses[index];
  if (guessPc === null || guessPc === undefined) return actualMidi;
  if (guessPc === getSemitoneOffset(actualMidi, rootMidi)) return actualMidi;

  // Prefer matching offsets from the active stage pool; fallback to any valid octave within MIN..MAX
  const validPool = getActiveOffsets()
    .filter((off) => ((off % 12) + 12) % 12 === guessPc)
    .map((off) => rootMidi + off)
    .filter((m) => m >= MIN_MIDI && m <= MAX_MIDI);

  let candidates = validPool;
  if (candidates.length === 0) {
    candidates = [];
    for (let oct = -2; oct <= 2; oct++) {
      const m = rootMidi + guessPc + oct * 12;
      if (m >= MIN_MIDI && m <= MAX_MIDI) candidates.push(m);
    }
  }
  if (candidates.length === 0) return actualMidi;
  candidates.sort((a, b) => Math.abs(a - actualMidi) - Math.abs(b - actualMidi));
  return candidates[0];
}

// Functional Ear Training (Benbassat-style) tendency resolution path to nearest do
function buildResolutionOffsets(off) {
  const octBase = Math.floor(off / 12) * 12;
  const pc = ((off % 12) + 12) % 12;
  switch (pc) {
    case 0:  return [off];
    case 1:  return [off, octBase];
    case 2:  return [off, octBase];
    case 3:  return [off, octBase + 2, octBase];
    case 4:  return [off, octBase + 2, octBase];
    case 5:  return [off, octBase + 4, octBase + 2, octBase];
    case 6:  return [off, octBase + 7, octBase + 12];
    case 7:  return [off, octBase + 9, octBase + 11, octBase + 12];
    case 8:  return [off, octBase + 7, octBase + 12];
    case 9:  return [off, octBase + 11, octBase + 12];
    case 10: return [off, octBase + 9, octBase + 7, octBase];
    case 11: return [off, octBase + 12];
    default: return [off];
  }
}

function getResolveTargetInfo() {
  const firstSlot = getFirstInputSlot();
  const rootMidi = currentRootMidi;
  // Prefer the first missed non-tonic slot; otherwise the last non-tonic slot
  let chosenIdx = -1;
  for (let i = firstSlot; i < sequence.length; i++) {
    const actualPc = getSemitoneOffset(sequence[i], rootMidi);
    if (guesses[i] !== actualPc && actualPc !== 0) {
      chosenIdx = i;
      break;
    }
  }
  if (chosenIdx === -1) {
    for (let i = sequence.length - 1; i >= firstSlot; i--) {
      if (getSemitoneOffset(sequence[i], rootMidi) !== 0) {
        chosenIdx = i;
        break;
      }
    }
  }
  if (chosenIdx === -1) return null;
  const off = sequenceOffsets[chosenIdx];
  const path = buildResolutionOffsets(off).filter((o) => {
    const m = rootMidi + o;
    return m >= MIN_MIDI && m <= MAX_MIDI;
  });
  if (path.length < 2) return null;
  const startName = getSolfegeName(((off % 12) + 12) % 12);
  const endOff = path[path.length - 1];
  const endLabel = endOff > 0 ? "↑do" : endOff < 0 ? "↓do" : "do";
  return { index: chosenIdx, path, label: `${startName}→${endLabel}` };
}

async function playResolutionSequence() {
  if (!isAudioReady || !instrument || !isConfirmed) return;
  const info = getResolveTargetInfo();
  if (!info) return;
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const stepMs = 440;
  const btn = document.getElementById("banner-play-resolve-btn");
  if (btn) btn.classList.add("is-playing");

  info.path.forEach((off, idx) => {
    const isLast = idx === info.path.length - 1;
    const t = setTimeout(() => {
      if (gen !== playbackGeneration) return;
      instrument.triggerAttackRelease(
        midiToToneNote(currentRootMidi + off),
        isLast ? 1.25 : 0.56,
        undefined,
        isLast ? 0.85 : 0.74
      );
      if (idx === 0) highlightNoteCard(info.index, stepMs * info.path.length, gen);
    }, idx * stepMs);
    activeTimeouts.push(t);
  });

  const endT = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    if (btn) btn.classList.remove("is-playing");
  }, info.path.length * stepMs + 400);
  activeTimeouts.push(endT);
}

async function playGuessedNote(index) {
  const firstSlot = getFirstInputSlot();
  if (!isAudioReady || !instrument || !isConfirmed || index < firstSlot || index >= sequence.length) return;
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const guessMidi = resolveGuessedMidi(index);
  const duration = SPEED_CONFIG[settings.speed].duration;
  instrument.triggerAttackRelease(midiToToneNote(guessMidi), duration);
  highlightNoteCard(index, Math.min(520, SPEED_CONFIG[settings.speed].stepMs), gen);
}

async function playGuessedSequence() {
  if (!isAudioReady || !instrument || !isConfirmed || sequence.length === 0) return;
  stopPlayback();
  await ensureAudioStarted();

  const gen = playbackGeneration;
  const { stepMs, duration } = SPEED_CONFIG[settings.speed];
  const anchored = isStartOnDo();
  const guessSeq = sequence.map((midi, idx) => (anchored && idx === 0 ? midi : resolveGuessedMidi(idx)));
  const guessBtn = document.getElementById("banner-play-guess-btn");
  if (guessBtn) guessBtn.classList.add("is-playing");

  guessSeq.forEach((midi, idx) => {
    const startTimer = setTimeout(() => {
      if (gen !== playbackGeneration) return;
      instrument.triggerAttackRelease(midiToToneNote(midi), duration);
      highlightNoteCard(idx, Math.max(260, stepMs - 80), gen);
    }, idx * stepMs);
    activeTimeouts.push(startTimer);
  });

  const endTimer = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    if (guessBtn) guessBtn.classList.remove("is-playing");
  }, guessSeq.length * stepMs + 160);
  activeTimeouts.push(endTimer);
}

function highlightNoteCard(index, durationMs, gen) {
  document.querySelectorAll(".note-card.is-playing").forEach((el) => {
    el.classList.remove("is-playing");
  });

  const card = document.querySelector(`.note-card[data-index="${index}"]`);
  if (!card) return;
  card.classList.add("is-playing");

  const clearTimer = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    card.classList.remove("is-playing");
  }, durationMs);
  activeTimeouts.push(clearTimer);
}

// --- Answer & Grading Logic ---
function handleSolfegeSelect(semitone) {
  if (isConfirmed) return;
  const length = getActiveLength();
  const firstSlot = getFirstInputSlot();
  if (activeSlot < firstSlot || activeSlot >= length) activeSlot = firstSlot;

  guesses[activeSlot] = semitone;

  const nextEmpty = findNextEmptySlot(activeSlot, length);
  if (nextEmpty !== -1) {
    activeSlot = nextEmpty;
  }

  renderNoteCards();
  renderSolfegeGrid();
  renderActionState();
}

function findNextEmptySlot(fromIndex, length) {
  const firstSlot = getFirstInputSlot();
  for (let i = fromIndex + 1; i < length; i++) {
    if (guesses[i] === null) return i;
  }
  for (let i = firstSlot; i < fromIndex; i++) {
    if (guesses[i] === null) return i;
  }
  return -1;
}

function allSlotsFilled() {
  const length = getActiveLength();
  const firstSlot = getFirstInputSlot();
  for (let i = firstSlot; i < length; i++) {
    if (guesses[i] === null) return false;
  }
  return true;
}

function handleClearAnswers() {
  if (isConfirmed) return;
  const length = getActiveLength();
  const firstSlot = getFirstInputSlot();
  for (let i = firstSlot; i < length; i++) {
    guesses[i] = null;
  }
  activeSlot = firstSlot;
  renderNoteCards();
  renderSolfegeGrid();
  renderActionState();
}

function handleConfirm() {
  if (isConfirmed) {
    handleRefresh(true);
    return;
  }
  if (!allSlotsFilled()) return;

  isConfirmed = true;
  const rootMidi = currentRootMidi;
  const length = getActiveLength();
  const firstSlot = getFirstInputSlot();
  const rec = getStageProgress(settings.activeStageId);

  const activeOffsets = getActiveOffsets();
  let correctCount = 0;
  const totalTestable = length - firstSlot;

  // --- Guided Warm-Up Branch (unscored for n=200 mastery block, still fills daily Ear Ring!) ---
  if (warmupActive && warmupMonitor) {
    for (let i = firstSlot; i < length; i++) {
      const actual = getSemitoneOffset(sequence[i], rootMidi);
      if (guesses[i] === actual) correctCount++;
    }
    const isPerfect = correctCount === totalTestable;
    const noteAcc = totalTestable > 0 ? correctCount / totalTestable : (isPerfect ? 1 : 0);
    const rtMs = Math.max(350, performance.now() - trialReadyAtMs);
    const noteReplays = slotReplayCounts.reduce((s, c) => s + (c || 0), 0);
    const extraSeqReplays = Math.max(0, seqPlayCountForTrial - 1);

    warmupMonitor.recordTrial({
      acc: noteAcc,
      rtMs,
      replays: noteReplays + extraSeqReplays + extraCadenceCountForTrial
    });

    if (isPerfect) {
      currentCombo += 1;
      if (navigator.vibrate) navigator.vibrate(10);
    } else {
      currentCombo = 0;
    }

    if (window.StudioState) {
      window.StudioState.recordEarTrial({
        count: 1,
        isPerfect,
        combo: currentCombo,
        stageId: settings.activeStageId,
        stageLabel: "Warm-Up",
        goldCrown: false,
        isWarmup: true
      });
      if (window.StudioState.logEarTrialRaw) {
        window.StudioState.logEarTrialRaw({
          mode: "warmup",
          warmupPhase: sequenceWarmupPhase || "",
          stageId: settings.activeStageId,
          key: NOTE_NAMES_DISPLAY[currentKeyPc] || "",
          rootMidi,
          cadencePlayed: lastCadenceTypeForTrial,
          speed: settings.speed,
          targetOffsets: sequenceOffsets.slice(0, length),
          targetSolfege: sequenceOffsets.slice(0, length).map((o) => getSolfegeName(((o % 12) + 12) % 12)),
          guessedSolfege: guesses.slice(0, length).map((g) => (g === null ? "" : getSolfegeName(g))),
          isPerfect,
          noteAcc,
          rtMs,
          replays: noteReplays + extraSeqReplays + extraCadenceCountForTrial,
          fatigueTier: 0
        });
      }
    }

    renderAll();
    return;
  }

  // Record timestamp of scored activity so auto-warm-up only triggers after 30+ min away
  try { localStorage.setItem(LAST_SCORED_TS_KEY, String(Date.now())); } catch {}

  // Snapshot prior difficulty BEFORE updating offsetStats (prevents target leakage in fatigue adjustment)
  const stageAvgAcc = rec.trials.length >= 10
    ? rec.trials.filter(Boolean).length / rec.trials.length
    : 0.85;
  let expectedAccSum = 0;
  for (let i = firstSlot; i < length; i++) {
    const priorSt = rec.offsetStats && rec.offsetStats[String(sequenceOffsets[i])];
    const pCorrect = priorSt ? (priorSt.correct || 0) : 0;
    const pTotal = priorSt ? (priorSt.total || 0) : 0;
    expectedAccSum += (pCorrect + 4 * stageAvgAcc) / (pTotal + 4);
  }
  const expectedTrialAcc = totalTestable > 0 ? expectedAccSum / totalTestable : stageAvgAcc;

  for (let i = firstSlot; i < length; i++) {
    const actualOff = sequenceOffsets[i];
    const actual = getSemitoneOffset(sequence[i], rootMidi);
    const guessed = guesses[i];
    const isRight = guessed === actual;
    if (isRight) correctCount++;

    // Per-pitch-class stats (legacy + aggregate)
    const degKey = String(actual);
    if (!rec.degreeStats[degKey]) {
      rec.degreeStats[degKey] = { correct: 0, total: 0 };
    }
    rec.degreeStats[degKey].total += 1;
    if (isRight) rec.degreeStats[degKey].correct += 1;

    // Per-signed-offset stats (coverage + subtle difficulty + confusion-pair contrast)
    const offStat = ensureOffsetStat(rec.offsetStats, String(actualOff));
    offStat.total += 1;
    offStat.exposures += 1;

    if (isRight) {
      offStat.correct += 1;
      // Fluency hesitation signal (ARTS): 2+ individual replays before answering right
      if ((slotReplayCounts[i] || 0) >= 2) {
        offStat.weightedMisses += 0.25;
      }
    } else {
      // Split confusion weight symmetrically (0.60 actual + 0.40 guessed counterpart)
      // to sharpen the boundary without creating unequal base-rate guessing bias
      offStat.weightedMisses += 0.60;

      const pairKey = [Math.min(actual, guessed), Math.max(actual, guessed)].join("-");
      rec.confusions[pairKey] = (rec.confusions[pairKey] || 0) + 1;

      const guessedOffsets = activeOffsets.filter((o) => ((o % 12) + 12) % 12 === guessed);
      if (guessedOffsets.length > 0) {
        // Pick the closest register counterpart to actualOff so contrast stays in-register
        guessedOffsets.sort((a, b) => Math.abs(a - actualOff) - Math.abs(b - actualOff));
        const counterpartStat = ensureOffsetStat(rec.offsetStats, String(guessedOffsets[0]));
        counterpartStat.weightedMisses += 0.40;
      }
    }
  }

  const isPerfect = correctCount === totalTestable;
  const noteAcc = totalTestable > 0 ? correctCount / totalTestable : (isPerfect ? 1 : 0);

  // Record session form / fatigue telemetry (difficulty-normalized accuracy + latency + replays)
  const trialRtMs = Math.max(350, performance.now() - trialReadyAtMs);
  const trialReplays =
    slotReplayCounts.reduce((s, c) => s + (c || 0), 0) +
    Math.max(0, seqPlayCountForTrial - 1) +
    extraCadenceCountForTrial;
  if (fatigueMonitor) {
    fatigueMonitor.recordTrial({
      acc: noteAcc,
      expectedAcc: expectedTrialAcc,
      stageAvgAcc,
      rtMs: trialRtMs,
      replays: trialReplays,
      context: getFatigueContextKey()
    });
  }

  rec.trials.push(isPerfect);
  if (rec.trials.length > GOAL_TRIALS) {
    rec.trials.shift();
  }
  rec.totalTrials += 1;

  const rightInWindow = rec.trials.filter(Boolean).length;
  const windowPct = rec.trials.length > 0 ? (rightInWindow / rec.trials.length) * 100 : 0;
  if (rec.trials.length >= GOAL_TRIALS && windowPct >= GOAL_ACCURACY) {
    rec.mastered = true;
  }
  const earnedGoldCrown = rec.trials.length >= GOAL_TRIALS && windowPct >= 92;
  saveProgress();

  // --- Silent Combo & Haptic Juice ---
  if (isPerfect) {
    currentCombo += 1;
    if (navigator.vibrate) navigator.vibrate(currentCombo >= 5 ? 18 : 10);
  } else {
    currentCombo = 0;
  }

  // --- Nemesis Bounty Tracking ---
  nemesisClearedFlash = false;
  if (nemesisPairKey) {
    const [na, nb] = nemesisPairKey.split("-").map(Number);
    const testedPcs = [];
    for (let i = firstSlot; i < length; i++) testedPcs.push(getSemitoneOffset(sequence[i], rootMidi));
    const involved = testedPcs.includes(na) || testedPcs.includes(nb);
    if (involved) {
      if (isPerfect) {
        nemesisStreak += 1;
        if (nemesisStreak >= 5) {
          nemesisStreak = 0;
          nemesisClearedFlash = true;
          if (rec.confusions[nemesisPairKey]) {
            rec.confusions[nemesisPairKey] = Math.max(0, rec.confusions[nemesisPairKey] - 2);
            saveProgress();
          }
          if (window.StudioState) {
            window.StudioState.recordNemesisCleared(`${getSolfegeName(na)}↔${getSolfegeName(nb)}`);
          }
          if (navigator.vibrate) navigator.vibrate([20, 40, 25]);
        }
      } else {
        nemesisStreak = 0;
      }
    }
  }

  // --- 3-Heart Survival Mode ---
  if (survivalActive && !survivalOver) {
    if (isPerfect) {
      survivalScore += 1;
    } else {
      survivalHearts = Math.max(0, survivalHearts - 1);
      if (survivalHearts === 0) {
        survivalOver = true;
        if (window.StudioState) {
          survivalLastResult = window.StudioState.recordSurvivalScore(settings.activeStageId, survivalScore);
        }
      }
    }
  }

  // Sync to Studio Hub daily ring & stats
  if (window.StudioState) {
    const activeSt = getActiveStage();
    window.StudioState.recordEarTrial({
      count: 1,
      isPerfect,
      combo: currentCombo,
      stageId: settings.activeStageId,
      stageLabel: activeSt ? `Stage ${activeSt.num}` : "Custom",
      goldCrown: earnedGoldCrown
    });
    if (window.StudioState.logEarTrialRaw) {
      window.StudioState.logEarTrialRaw({
        mode: survivalActive ? "survival" : "scored",
        warmupPhase: "",
        stageId: settings.activeStageId,
        key: NOTE_NAMES_DISPLAY[currentKeyPc] || "",
        rootMidi,
        cadencePlayed: lastCadenceTypeForTrial,
        speed: settings.speed,
        targetOffsets: sequenceOffsets.slice(0, length),
        targetSolfege: sequenceOffsets.slice(0, length).map((o) => getSolfegeName(((o % 12) + 12) % 12)),
        guessedSolfege: guesses.slice(0, length).map((g) => (g === null ? "" : getSolfegeName(g))),
        isPerfect,
        noteAcc,
        rtMs: trialRtMs,
        replays: trialReplays,
        fatigueTier: fatigueMonitor ? fatigueMonitor.getSnapshot().tier : 0
      });
    }
  }

  renderAll();
}

function handleRefresh(advanceBlock = false) {
  if (survivalActive && survivalOver) {
    // Restart a fresh 3-heart survival run
    survivalHearts = 3;
    survivalScore = 0;
    survivalOver = false;
    survivalLastResult = null;
  }
  // If user hits "New" after confirming, advance key block; if skipping mid-question, advance only on every1
  const shouldAdvance = advanceBlock || isConfirmed || settings.keyMode === "every1" || survivalActive;
  generateSequence({ advanceBlock: shouldAdvance });
  if (settings.autoPlay && isAudioReady) {
    playSequence({ allowAutoCadence: true });
  }
}

function renderArcadeStrip() {
  const comboPill = document.getElementById("combo-pill");
  const nemesisPill = document.getElementById("nemesis-pill");
  const survBtn = document.getElementById("survival-toggle-btn");
  if (!comboPill || !nemesisPill || !survBtn) return;

  // Combo pill
  if (currentCombo >= 2) {
    comboPill.classList.remove("hidden");
    comboPill.classList.toggle("is-hot", currentCombo >= 10);
    const icon = currentCombo >= 10 ? "⚡" : "🔥";
    comboPill.textContent = `${icon} ${currentCombo}×`;
    comboPill.classList.remove("is-pop");
    void comboPill.offsetWidth;
    comboPill.classList.add("is-pop");
  } else {
    comboPill.classList.add("hidden");
  }

  // Nemesis Bounty pill (top confusion pair with count >= 2)
  const rec = getStageProgress(settings.activeStageId);
  const topPair = Object.entries(rec.confusions || {})
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])[0];

  if (nemesisClearedFlash) {
    nemesisPill.classList.remove("hidden");
    nemesisPill.classList.add("is-cleared");
    nemesisPill.textContent = "✓ Nemesis Cleared!";
  } else if (topPair) {
    if (nemesisPairKey !== topPair[0]) {
      nemesisPairKey = topPair[0];
      nemesisStreak = 0;
    }
    const [a, b] = nemesisPairKey.split("-").map(Number);
    nemesisPill.classList.remove("hidden", "is-cleared");
    nemesisPill.textContent = `🎯 ${getSolfegeName(a)}↔${getSolfegeName(b)} · ${nemesisStreak}/5`;
  } else {
    nemesisPairKey = null;
    nemesisStreak = 0;
    nemesisPill.classList.add("hidden");
  }

  // Survival toggle button
  survBtn.classList.toggle("is-active", survivalActive);
  if (survivalActive) {
    const hearts = "❤️".repeat(survivalHearts) + "🖤".repeat(Math.max(0, 3 - survivalHearts));
    const pb = window.StudioState ? (window.StudioState.loadState().ear.bestSurvival[settings.activeStageId] || 0) : 0;
    survBtn.textContent = `${hearts} ${survivalScore}${pb > 0 ? ` (PB ${pb})` : ""}`;
  } else {
    survBtn.textContent = "❤️ Survival";
  }

  // Guided Ear Warm-Up Pill & Banner
  const warmupBtn = document.getElementById("warmup-toggle-btn");
  const warmupBanner = document.getElementById("warmup-banner");
  if (warmupBtn && warmupBanner) {
    warmupBtn.classList.toggle("is-active", warmupActive);
    warmupBtn.textContent = warmupActive ? "☀️ Warming Up" : "☀️ Warm-Up";

    if (warmupActive && warmupMonitor) {
      const ws = warmupMonitor.getSnapshot();
      warmupBanner.classList.remove("hidden");
      warmupBanner.classList.toggle("is-ready", ws.isReady);

      const phasePill = document.getElementById("warmup-phase-pill");
      const statusTxt = document.getElementById("warmup-status-text");
      const skipBtn = document.getElementById("warmup-skip-btn");
      const fillEl = document.getElementById("warmup-bar-fill");
      const subTxt = document.getElementById("warmup-sub-text");

      phasePill.textContent = ws.phaseLabel;
      fillEl.style.width = `${ws.progressPct}%`;

      if (ws.isReady) {
        statusTxt.textContent = "✓ Ear Warmed Up!";
        skipBtn.textContent = "Start Scored →";
        const paceStr = ws.recentMedRtSec !== null ? ` · ${ws.recentMedRtSec}s avg` : "";
        subTxt.textContent = `Last 6 at ${ws.recentAccPct}% (target ≥${ws.accTargetPct}%)${paceStr} — ready for your 200-trial block!`;
      } else if (ws.isCapReached) {
        statusTxt.textContent = `Warm-Up (${ws.n} trials done)`;
        skipBtn.textContent = "Start Scored →";
        subTxt.textContent = "You've done 15 warm-up trials — jump into scored practice whenever you're ready!";
      } else {
        statusTxt.textContent = `Unscored for 200-trial block · ${ws.n} done`;
        skipBtn.textContent = "Skip →";
        if (ws.phase === "anchor") {
          subTxt.textContent = `Anchoring key sense with 1-note cadence prompts (${ws.n + 1}/${ws.anchorCount})…`;
        } else if (ws.phase === "stretch") {
          subTxt.textContent = "Stretching into full stage length & notes with full cadence support…";
        } else {
          const accPart = ws.recentAccPct !== null ? `Last ${Math.min(6, ws.stageN)}: ${ws.recentAccPct}% (goal ≥${ws.accTargetPct}%)` : "Checking steady-state accuracy & fluency…";
          subTxt.textContent = `${accPart} · Need ${Math.max(0, ws.minStageTrials - ws.stageN)} more or steady accuracy + low replays.`;
        }
      }
    } else {
      warmupBanner.classList.add("hidden");
      warmupBanner.classList.remove("is-ready");
    }
  }

  // Gradual Session Form & Fatigue Telemetry (silent, non-intrusive)
  const formPill = document.getElementById("form-pill");
  const fatigueBanner = document.getElementById("fatigue-banner");
  const fatigueText = document.getElementById("fatigue-banner-text");
  if (formPill && fatigueBanner) {
    const snap = fatigueMonitor ? fatigueMonitor.getSnapshot() : null;
    const visTier = (settings.fatigueAlerts && snap) ? snap.visibleTier : 0;
    if (visTier >= 1) {
      formPill.classList.remove("hidden");
      formPill.classList.toggle("is-tier2", visTier >= 2);
      formPill.textContent = visTier >= 2 ? "⏳ Fatigued?" : "⏳ Form dipping";
    } else {
      formPill.classList.add("hidden");
      formPill.classList.remove("is-tier2");
    }

    if (visTier >= 2 && fatigueText) {
      const pacePart = snap.rtSlowPct >= 15 ? ` · +${snap.rtSlowPct}% slower` : "";
      fatigueText.textContent =
        `Sustained dip: last 16 at ${snap.recentAccPct}% vs ${snap.baseAccPct}% baseline${pacePart} — good spot to switch stages or wrap fresh?`;
      fatigueBanner.classList.remove("hidden");
    } else {
      fatigueBanner.classList.add("hidden");
    }
  }
}

function toggleSurvivalMode() {
  if (!survivalActive && warmupActive) {
    warmupActive = false;
    sequenceWarmupPhase = null;
  }
  survivalActive = !survivalActive;
  survivalHearts = 3;
  survivalScore = 0;
  survivalOver = false;
  survivalLastResult = null;
  currentCombo = 0;
  generateSequence({ forceModulate: true });
  if (settings.autoPlay && isAudioReady) {
    playSequence({ allowAutoCadence: true });
  }
}

// --- Rendering ---
function renderAll() {
  renderHeaderAndBanner();
  renderArcadeStrip();
  renderNoteCards();
  renderFeedbackBanner();
  renderSolfegeGrid();
  renderActionState();
}

function renderHeaderAndBanner() {
  const stage = getActiveStage();
  const length = getActiveLength();
  const offsets = getActiveOffsets();
  const registerDesc = describeOffsetPool(offsets);

  const keyDesc =
    settings.keyMode === "fixed"
      ? `Fixed: ${NOTE_NAMES_DISPLAY[Number(settings.fixedKey)]}`
      : settings.keyMode === "every1"
      ? "New key each Q"
      : settings.keyMode === "every10"
      ? "Key every 10"
      : "Key every 5";

  document.getElementById("config-summary-text").textContent =
    `${length} ${length === 1 ? "note" : "notes"} · ${registerDesc} · ${keyDesc}`;

  const stageTag = document.getElementById("stage-tag");
  const stageName = document.getElementById("stage-name");
  if (stage) {
    stageTag.textContent = `Stage ${stage.num}`;
    stageTag.classList.remove("is-custom");
    stageName.textContent = stage.name;
  } else {
    stageTag.textContent = "Custom";
    stageTag.classList.add("is-custom");
    stageName.textContent = `${length}-Note Custom (${getAllowedPitchClasses(offsets).length} degrees)`;
  }

  const metrics = computeProgressMetrics(settings.activeStageId);
  const progressText = document.getElementById("stage-progress-text");
  const masteredPill = document.getElementById("stage-mastered-pill");
  const progressFill = document.getElementById("stage-progress-fill");

  if (metrics.n === 0) {
    progressText.textContent = `0/${GOAL_TRIALS}`;
  } else {
    progressText.textContent = `${metrics.n}/${GOAL_TRIALS} · ${metrics.pct}%`;
  }

  const hasCrown = window.StudioState && window.StudioState.loadState().ear.goldCrowns[settings.activeStageId];
  masteredPill.textContent = hasCrown ? "👑 Gold Mastered" : "★ Mastered";
  masteredPill.classList.toggle("hidden", !metrics.mastered);
  const pctWidth = Math.min(100, Math.round((metrics.n / GOAL_TRIALS) * 100));
  progressFill.style.width = `${pctWidth}%`;
  progressFill.classList.toggle("is-passing", metrics.pct !== null && metrics.pct >= GOAL_ACCURACY);
}

function renderNoteCards() {
  const length = getActiveLength();
  const anchored = isStartOnDo();
  const grid = document.getElementById("notes-grid");
  grid.dataset.count = String(length);
  grid.innerHTML = "";

  const rootMidi = currentRootMidi;
  const keyMetaPill = document.getElementById("key-meta-pill");
  const instructionText = document.getElementById("instruction-text");

  if (isConfirmed) {
    keyMetaPill.textContent = `Key: ${NOTE_NAMES_DISPLAY[currentKeyPc]} (do = ${midiToDisplayNote(rootMidi)})`;
    instructionText.textContent = "Tap any note or Resolve to hear its pull to do.";
  } else {
    const blockSize = getBlockSize();
    if (warmupActive && sequenceWarmupPhase === "anchor") {
      keyMetaPill.textContent = "Anchor key (fixed)";
    } else if (settings.keyMode === "fixed" || blockSize === Infinity) {
      keyMetaPill.textContent = `Key: ${NOTE_NAMES_DISPLAY[Number(settings.fixedKey)]}`;
    } else if (blockSize === 1) {
      keyMetaPill.textContent = "New key";
    } else {
      keyMetaPill.textContent = justModulated
        ? `New key (1/${blockSize})`
        : `Key ${trialsInKey}/${blockSize}`;
    }
    instructionText.textContent = length === 1
      ? "Hear the cadence, then identify the note relative to do."
      : "Hear the key, then identify every note (tap cards to replay).";
  }

  for (let i = 0; i < length; i++) {
    const card = document.createElement("div");
    card.className = "note-card";
    card.dataset.index = String(i);

    const isRoot = anchored && i === 0;
    const actualSemitone = getSemitoneOffset(sequence[i], rootMidi);
    const guess = guesses[i];

    if (isRoot) {
      card.classList.add("is-root");
    } else if (!isConfirmed && activeSlot === i) {
      card.classList.add("is-active");
    } else if (isConfirmed) {
      const isRight = guess === actualSemitone;
      card.classList.add(isRight ? "result-correct" : "result-wrong");
    }

    // Top Play Button
    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "note-play-btn";
    playBtn.disabled = !isAudioReady;
    playBtn.setAttribute("aria-label", `Play note ${i + 1}`);
    playBtn.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <polygon points="5 3 19 12 5 21 5 3"></polygon>
      </svg>
      <span>Note ${i + 1}</span>
    `;
    playBtn.addEventListener("click", () => {
      if (!isRoot && !isConfirmed) {
        activeSlot = i;
        renderNoteCards();
        renderSolfegeGrid();
        renderActionState();
      }
      playSingleNote(i);
    });

    // Bottom Slot Button
    const slotBtn = document.createElement("button");
    slotBtn.type = "button";
    slotBtn.className = "note-slot-btn";

    if (isRoot) {
      slotBtn.setAttribute("aria-label", "Note 1 is root do, tap to play");
      const subText = isConfirmed ? midiToDisplayNote(rootMidi) : "root";
      slotBtn.innerHTML = `
        <span class="slot-value is-root-val">do</span>
        <span class="slot-sub">${subText}</span>
      `;
      slotBtn.addEventListener("click", () => playSingleNote(0));
    } else if (!isConfirmed) {
      slotBtn.setAttribute("aria-label", `Select input slot for note ${i + 1}`);
      if (guess !== null) {
        slotBtn.innerHTML = `
          <span class="slot-value">${getSolfegeName(guess)}</span>
          <span class="slot-sub">${activeSlot === i ? "editing" : "selected"}</span>
        `;
      } else {
        slotBtn.innerHTML = `
          <span class="slot-value is-empty">?</span>
          <span class="slot-sub">${activeSlot === i ? "pick below" : "tap slot"}</span>
        `;
      }
      slotBtn.addEventListener("click", () => {
        activeSlot = i;
        renderNoteCards();
        renderSolfegeGrid();
        renderActionState();
      });
    } else {
      const isRight = guess === actualSemitone;
      const dir = getDirectionSymbol(sequence[i], rootMidi);
      const pitchStr = `${dir} ${midiToDisplayNote(sequence[i])}`;
      slotBtn.setAttribute(
        "aria-label",
        `Note ${i + 1} was ${getSolfegeName(actualSemitone)}, tap to replay`
      );

      if (isRight) {
        slotBtn.innerHTML = `
          <span class="slot-correct-answer">${getSolfegeName(actualSemitone)}</span>
          <span class="slot-badge slot-badge-ok">✓ Right</span>
          <span class="slot-sub">${pitchStr}</span>
        `;
        slotBtn.addEventListener("click", () => playSingleNote(i));
      } else {
        slotBtn.innerHTML = `
          <span class="slot-wrong-guess-pill" data-play-guess="${i}" title="Tap to hear your guess (${getSolfegeName(guess)})">▶ ${getSolfegeName(guess)}</span>
          <span class="slot-correct-answer">${getSolfegeName(actualSemitone)}</span>
          <span class="slot-sub">${pitchStr}</span>
        `;
        slotBtn.addEventListener("click", (e) => {
          if (e.target.closest("[data-play-guess]")) {
            e.stopPropagation();
            playGuessedNote(i);
          } else {
            playSingleNote(i);
          }
        });
      }
    }

    card.appendChild(playBtn);
    card.appendChild(slotBtn);
    grid.appendChild(card);
  }
}

function renderFeedbackBanner() {
  const banner = document.getElementById("feedback-banner");
  if (!isConfirmed) {
    banner.className = "feedback-banner hidden";
    banner.innerHTML = "";
    return;
  }

  const rootMidi = currentRootMidi;
  const length = getActiveLength();
  const firstSlot = getFirstInputSlot();
  const total = length - firstSlot;
  let right = 0;
  for (let i = firstSlot; i < length; i++) {
    if (guesses[i] === getSemitoneOffset(sequence[i], rootMidi)) right++;
  }

  const isPerfect = right === total;
  const metrics = computeProgressMetrics(settings.activeStageId);
  const runDone = metrics.n >= GOAL_TRIALS;
  const resolveInfo = getResolveTargetInfo();
  const resolveBtnHtml = resolveInfo
    ? `<button type="button" class="feedback-cmp-btn is-resolve" id="banner-play-resolve-btn" ${!isAudioReady ? "disabled" : ""}>▶ Resolve ${resolveInfo.label}</button>`
    : "";

  banner.className = `feedback-banner ${isPerfect ? "is-perfect" : "is-partial"}`;
  const compareButtonsHtml = !isPerfect
    ? `
      <div class="feedback-compare-row">
        <button type="button" class="feedback-cmp-btn" id="banner-play-actual-btn" ${!isAudioReady ? "disabled" : ""}>▶ Actual</button>
        <button type="button" class="feedback-cmp-btn is-guess" id="banner-play-guess-btn" ${!isAudioReady ? "disabled" : ""}>▶ My Guess</button>
        ${resolveBtnHtml}
      </div>
    `
    : (resolveBtnHtml ? `<div class="feedback-compare-row">${resolveBtnHtml}</div>` : "");

  if (survivalActive && survivalOver) {
    const pbNote = survivalLastResult && survivalLastResult.isPB ? " — NEW PB! 🏆" : survivalLastResult ? ` (PB: ${survivalLastResult.best})` : "";
    banner.innerHTML = `
      <div class="feedback-main">
        <div>Survival Over · Score: ${survivalScore}${pbNote}</div>
        <div class="feedback-sub">Compare Actual vs. My Guess, tap Next Sequence to play again, or exit Survival.</div>
        ${compareButtonsHtml}
      </div>
    `;
  } else {
    banner.innerHTML = `
      <div class="feedback-main">
        <div>${isPerfect ? `Perfect! ${right}/${total} right${currentCombo >= 3 ? ` · 🔥 ${currentCombo}×` : ""}` : `${right}/${total} right`}</div>
        <div class="feedback-sub">${
          runDone
            ? `${GOAL_TRIALS}/${GOAL_TRIALS} complete (${metrics.pct}%)! Ready to archive & start a new run.`
            : isPerfect
            ? "Tap Resolve to lock in the tendency to do, or Next when ready."
            : "Compare Actual vs. My Guess, or tap Resolve to hear how it pulls to do."
        }</div>
        ${compareButtonsHtml}
      </div>
      ${runDone ? `<button type="button" class="feedback-stats-btn" id="banner-new-run-btn">New Run →</button>` : ""}
    `;
  }

  const actualBtn = document.getElementById("banner-play-actual-btn");
  if (actualBtn) {
    actualBtn.addEventListener("click", () => playSequence({ allowAutoCadence: false }));
  }
  const guessBtn = document.getElementById("banner-play-guess-btn");
  if (guessBtn) {
    guessBtn.addEventListener("click", playGuessedSequence);
  }
  const resolveBtn = document.getElementById("banner-play-resolve-btn");
  if (resolveBtn) {
    resolveBtn.addEventListener("click", playResolutionSequence);
  }
  const bannerBtn = document.getElementById("banner-new-run-btn");
  if (bannerBtn) {
    bannerBtn.addEventListener("click", openStatsModal);
  }
}

const PIANO_WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const PIANO_BLACK_POSITIONS = [
  { semitone: 1,  leftPct: 14.2857 }, // ra (between do & re)
  { semitone: 3,  leftPct: 28.5714 }, // me (between re & mi)
  { semitone: 6,  leftPct: 57.1429 }, // se (between fa & so)
  { semitone: 8,  leftPct: 71.4286 }, // le (between so & la)
  { semitone: 10, leftPct: 85.7143 }  // te (between la & ti)
];

function renderSolfegeGrid() {
  const inputSection = document.getElementById("input-section");
  const grid = document.getElementById("solfege-grid");
  const label = document.getElementById("active-slot-label");
  const clearBtn = document.getElementById("clear-answers-btn");

  inputSection.classList.toggle("is-locked", isConfirmed);

  if (isConfirmed) {
    label.innerHTML = "Answers graded — replay notes above or refresh";
    clearBtn.classList.add("hidden");
  } else {
    const length = getActiveLength();
    const firstSlot = getFirstInputSlot();
    label.innerHTML = length === 1
      ? "Identify the <strong>scale degree</strong>"
      : `Select solfege for <strong>Note ${activeSlot + 1}</strong>`;
    const hasAnyGuess = guesses.slice(firstSlot).some((g) => g !== null);
    clearBtn.classList.toggle("hidden", !hasAnyGuess);
  }

  const allowedSet = new Set(getAllowedPitchClasses());
  const currentSlotGuess = guesses[activeSlot];

  grid.innerHTML = "";

  if (settings.keypadStyle === "piano") {
    grid.classList.add("is-piano");

    const keyboard = document.createElement("div");
    keyboard.className = "piano-keyboard";

    const whiteRow = document.createElement("div");
    whiteRow.className = "piano-white-keys";

    PIANO_WHITE_SEMITONES.forEach((semitone) => {
      const item = SOLFEGE[semitone];
      const isDisallowed = !allowedSet.has(semitone);
      const isDimmed = settings.keypadMode !== "all" && isDisallowed;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "piano-key-white";
      if (isDimmed) btn.classList.add("is-dimmed");
      if (!isConfirmed && currentSlotGuess === semitone) {
        btn.classList.add("is-selected");
      }
      btn.disabled = isConfirmed || isDimmed;
      btn.setAttribute("aria-label", `${item.name} (${item.degree})`);
      btn.innerHTML = `
        <span class="pk-name">${item.name}</span>
        <span class="pk-deg">${item.degree}</span>
      `;
      btn.addEventListener("click", () => handleSolfegeSelect(semitone));
      whiteRow.appendChild(btn);
    });

    const blackLayer = document.createElement("div");
    blackLayer.className = "piano-black-keys";

    PIANO_BLACK_POSITIONS.forEach(({ semitone, leftPct }) => {
      const item = SOLFEGE[semitone];
      const isDisallowed = !allowedSet.has(semitone);
      const isDimmed = settings.keypadMode !== "all" && isDisallowed;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "piano-key-black";
      btn.style.left = `${leftPct}%`;
      if (isDimmed) btn.classList.add("is-dimmed");
      if (!isConfirmed && currentSlotGuess === semitone) {
        btn.classList.add("is-selected");
      }
      btn.disabled = isConfirmed || isDimmed;
      btn.setAttribute("aria-label", `${item.name} (${item.degree})`);
      btn.innerHTML = `
        <span class="pk-name">${item.name}</span>
        <span class="pk-deg">${item.degree}</span>
      `;
      btn.addEventListener("click", () => handleSolfegeSelect(semitone));
      blackLayer.appendChild(btn);
    });

    keyboard.appendChild(whiteRow);
    keyboard.appendChild(blackLayer);
    grid.appendChild(keyboard);
    return;
  }

  // 4x3 Grid Style
  grid.classList.remove("is-piano");
  const notesToShow = settings.keypadMode === "allowed"
    ? SOLFEGE.filter((s) => allowedSet.has(s.semitone))
    : SOLFEGE;

  notesToShow.forEach((item) => {
    const isDisallowed = !allowedSet.has(item.semitone);
    const isDimmed = settings.keypadMode === "stable" && isDisallowed;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "solfege-btn";
    if (item.chromatic) btn.classList.add("is-chromatic");
    if (isDimmed) btn.classList.add("is-dimmed");
    if (!isConfirmed && currentSlotGuess === item.semitone) {
      btn.classList.add("is-selected");
    }
    btn.disabled = isConfirmed || isDimmed;
    btn.innerHTML = `
      <span class="solfege-name">${item.name}</span>
      <span class="solfege-degree">${item.degree}</span>
    `;
    btn.addEventListener("click", () => handleSolfegeSelect(item.semitone));
    grid.appendChild(btn);
  });
}

function renderActionState() {
  const confirmBtn = document.getElementById("confirm-btn");

  if (isConfirmed) {
    confirmBtn.disabled = false;
    confirmBtn.classList.add("is-next");
    confirmBtn.textContent = "↻ Next Sequence";
  } else {
    const ready = allSlotsFilled();
    confirmBtn.disabled = !ready;
    confirmBtn.classList.remove("is-next");
    if (ready) {
      confirmBtn.textContent = "Confirm Answer";
    } else {
      const remaining = guesses.slice(1).filter((g) => g === null).length;
      confirmBtn.textContent = remaining === 1
        ? "Select 1 more note to confirm"
        : `Select ${remaining} notes to confirm`;
    }
  }
}

// --- 13-Stage Progression Modal ---
function renderStagesModal() {
  const body = document.getElementById("stages-list-body");
  body.innerHTML = "";

  // Custom Practice item at top
  const customGroup = document.createElement("div");
  customGroup.className = "phase-group";
  customGroup.innerHTML = `<div class="phase-label">Free Practice</div>`;

  const customMetrics = computeProgressMetrics("custom");
  const customBtn = document.createElement("button");
  customBtn.type = "button";
  customBtn.className = `stage-item${settings.activeStageId === "custom" ? " is-current" : ""}`;
  customBtn.innerHTML = `
    <div class="stage-item-top">
      <span class="stage-item-title">Custom Practice</span>
      <span class="stage-item-stat">${customMetrics.n > 0 ? `${customMetrics.n}/${GOAL_TRIALS} · ${customMetrics.pct}%` : "Custom pool"}</span>
    </div>
    <div class="stage-item-desc">${settings.customLength}-note · ${describeOffsetPool(settings.customOffsets)} · ${getAllowedPitchClasses(settings.customOffsets).length} allowed degrees</div>
  `;
  customBtn.addEventListener("click", () => selectStage("custom"));
  customGroup.appendChild(customBtn);
  body.appendChild(customGroup);

  // Group 13 stages by Phase
  const phases = new Map();
  STAGES.forEach((st) => {
    if (!phases.has(st.phase)) phases.set(st.phase, []);
    phases.get(st.phase).push(st);
  });

  phases.forEach((stageList, phaseTitle) => {
    const group = document.createElement("div");
    group.className = "phase-group";
    group.innerHTML = `<div class="phase-label">${phaseTitle}</div>`;

    stageList.forEach((st) => {
      const m = computeProgressMetrics(st.id);
      const isSkipped = window.StudioState ? window.StudioState.isStageSkipped(st.id) : false;
      const item = document.createElement("div");
      item.role = "button";
      item.tabIndex = 0;
      item.className = `stage-item${settings.activeStageId === st.id ? " is-current" : ""}${isSkipped && !m.mastered ? " is-skipped" : ""}`;

      let statText = "Not started";
      if (m.mastered) {
        if (m.n >= GOAL_TRIALS) {
          statText = `★ Mastered (${m.pct}%)`;
        } else if (m.n > 0) {
          statText = `★ ${m.n}/${GOAL_TRIALS} · ${m.pct}%`;
        } else if (m.bestRunPct !== null) {
          statText = `★ Mastered (Best ${m.bestRunPct}%)`;
        } else {
          statText = "★ Mastered";
        }
      } else if (isSkipped) {
        statText = "Skipped ⏭";
      } else if (m.n > 0) {
        statText = `${m.n}/${GOAL_TRIALS} · ${m.pct}%`;
      }

      const barWidth = Math.min(100, Math.round((m.n / GOAL_TRIALS) * 100));
      const isPassing = m.pct !== null && m.pct >= GOAL_ACCURACY;

      item.innerHTML = `
        <div class="stage-item-top">
          <span class="stage-item-title">Stage ${st.num}: ${st.name}</span>
          <span class="stage-item-stat${m.mastered ? " is-mastered" : isSkipped ? " is-skipped" : ""}">${statText}</span>
        </div>
        <div class="stage-item-bottom">
          <span class="stage-item-desc">${st.description}</span>
          ${!m.mastered ? `<button type="button" class="stage-skip-btn">${isSkipped ? "Unskip" : "Skip ⏭"}</button>` : ""}
        </div>
        <div class="progress-track"><div class="progress-fill${isPassing ? " is-passing" : ""}" style="width: ${barWidth}%"></div></div>
      `;

      const skipBtn = item.querySelector(".stage-skip-btn");
      if (skipBtn && window.StudioState) {
        skipBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const nowSkipped = window.StudioState.toggleStageSkipped(st.id);
          // If user skipped their active stage, auto-advance to next unskipped & unmastered stage
          if (nowSkipped && settings.activeStageId === st.id) {
            const nextStage = STAGES.find((cand) => {
              const cm = computeProgressMetrics(cand.id);
              return !cm.mastered && !window.StudioState.isStageSkipped(cand.id);
            });
            if (nextStage) {
              settings.activeStageId = nextStage.id;
              saveSettings();
              generateSequence({ forceModulate: true });
            }
          }
          renderStagesModal();
          renderHeaderAndBanner();
        });
      }

      item.addEventListener("click", () => selectStage(st.id));
      item.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectStage(st.id);
        }
      });
      group.appendChild(item);
    });

    body.appendChild(group);
  });
}

function selectStage(stageId) {
  const changed = settings.activeStageId !== stageId;
  settings.activeStageId = stageId;
  saveSettings();
  closeStagesModal();
  if (changed) {
    if (warmupActive && warmupMonitor) {
      warmupMonitor.reset({ stageHistoricalAcc: getStageHistoricalAcc(stageId) });
    }
    generateSequence({ forceModulate: true });
    if (settings.autoPlay && isAudioReady) {
      playSequence({ allowAutoCadence: true });
    }
  } else {
    renderAll();
  }
}

function openStagesModal() {
  renderStagesModal();
  document.getElementById("stages-backdrop").classList.remove("hidden");
}

function closeStagesModal() {
  document.getElementById("stages-backdrop").classList.add("hidden");
}

// --- Stats & Weak Spots Modal ---
function renderStatsModal() {
  const stage = getActiveStage();
  const stageId = settings.activeStageId;
  const metrics = computeProgressMetrics(stageId);
  const activeOffsets = getActiveOffsets();

  document.getElementById("stats-stage-subtitle").textContent = stage
    ? `Stage ${stage.num} · ${stage.name} · Run #${metrics.runCount}`
    : `Custom Practice · Run #${metrics.runCount}`;

  // Run Complete callout
  const callout = document.getElementById("run-complete-callout");
  if (metrics.n >= GOAL_TRIALS) {
    const passed = metrics.pct >= GOAL_ACCURACY;
    callout.className = `run-complete-callout${passed ? "" : " is-below"}`;
    callout.innerHTML = `
      <div class="run-complete-title">${passed ? `🎉 Run #${metrics.runCount} Complete — ${metrics.pct}% (Mastered!)` : `Run #${metrics.runCount} Complete — ${metrics.pct}%`}</div>
      <div class="run-complete-sub">Tap "Start New 200-Trial Run" below to archive this block, restart cadence auto-fade, and carry a light bias from your weak spots.</div>
    `;
  } else {
    callout.className = "run-complete-callout hidden";
    callout.innerHTML = "";
  }

  const cards = document.getElementById("stats-overview-cards");
  const accStr = metrics.pct !== null ? `${metrics.pct}%` : "—";
  const statusStr = metrics.mastered
    ? "Mastered"
    : metrics.n >= GOAL_TRIALS
    ? "Keep going"
    : `${GOAL_TRIALS - metrics.n} left`;

  cards.innerHTML = `
    <div class="stat-card">
      <span class="stat-value">${metrics.n}/${GOAL_TRIALS}</span>
      <span class="stat-label">Run #${metrics.runCount} Block</span>
    </div>
    <div class="stat-card">
      <span class="stat-value${metrics.pct !== null && metrics.pct >= GOAL_ACCURACY ? " is-good" : ""}">${accStr}</span>
      <span class="stat-label">Accuracy (Goal 85%)</span>
    </div>
    <div class="stat-card">
      <span class="stat-value${metrics.mastered ? " is-good" : ""}">${statusStr}</span>
      <span class="stat-label">Mastery Status</span>
    </div>
  `;

  // Session Form & Fatigue Curve
  renderSessionFormCard();

  // Auto cadence policy info
  const phase = getAutoFadePhase();
  document.getElementById("cadence-phase-pill").textContent =
    settings.cadenceFreq === "auto" ? phase.name : `Manual (${settings.cadenceFreq})`;
  document.getElementById("cadence-phase-desc").textContent =
    settings.cadenceFreq === "auto"
      ? phase.desc
      : "Switch Cadence Mode to Auto in Settings for Every Q on 1-note Key Sense and Key Change on 2–4 note stages.";

  // Top Confusion Pairs
  const confGroup = document.getElementById("confusions-group");
  const confList = document.getElementById("confusions-list");
  const topConfusions = Object.entries(metrics.confusions || {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  if (topConfusions.length > 0) {
    confGroup.classList.remove("hidden");
    confList.innerHTML = "";
    topConfusions.forEach(([pairKey, count]) => {
      const [a, b] = pairKey.split("-").map(Number);
      const pill = document.createElement("span");
      pill.className = "confusion-pill";
      pill.textContent = `${getSolfegeName(a)} ↔ ${getSolfegeName(b)} (${count}×)`;
      confList.appendChild(pill);
    });
  } else {
    confGroup.classList.add("hidden");
    confList.innerHTML = "";
  }

  // Per-pitch accuracy & coverage breakdown (prefer signed offsetStats; fallback to legacy degreeStats)
  const list = document.getElementById("weak-spots-list");
  list.innerHTML = "";

  const offsetEntries = Object.entries(metrics.offsetStats || {})
    .map(([offKey, st]) => ({
      label: formatOffsetLabel(Number(offKey), activeOffsets),
      correct: st.correct || 0,
      total: st.total || 0,
      pct: st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0
    }))
    .filter((e) => e.total > 0)
    .sort((a, b) => a.pct - b.pct || b.total - a.total);

  const fallbackEntries = offsetEntries.length === 0
    ? Object.entries(metrics.degreeStats || {})
        .map(([deg, st]) => ({
          label: getSolfegeName(Number(deg)),
          correct: st.correct || 0,
          total: st.total || 0,
          pct: st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0
        }))
        .filter((e) => e.total > 0)
        .sort((a, b) => a.pct - b.pct || b.total - a.total)
    : [];

  const rows = offsetEntries.length > 0 ? offsetEntries : fallbackEntries;

  if (rows.length === 0) {
    list.innerHTML = `<div class="empty-stats-msg">Complete a few sequences in this run to see per-pitch accuracy and coverage.</div>`;
  } else {
    rows.forEach((e) => {
      const colorClass = e.pct < 70 ? "is-low" : e.pct < 85 ? "is-mid" : "is-high";
      const row = document.createElement("div");
      row.className = "weak-row";
      row.innerHTML = `
        <span class="weak-name">${e.label}</span>
        <div class="weak-bar-track"><div class="weak-bar-fill ${colorClass}" style="width: ${e.pct}%"></div></div>
        <span class="weak-pct">${e.pct}% (${e.correct}/${e.total})</span>
      `;
      list.appendChild(row);
    });
  }

  // Run History
  const histGroup = document.getElementById("run-history-group");
  const histList = document.getElementById("run-history-list");
  if (metrics.history && metrics.history.length > 0) {
    histGroup.classList.remove("hidden");
    document.getElementById("best-run-hint").textContent =
      metrics.bestRunPct !== null ? `Best: ${metrics.bestRunPct}%` : "";
    histList.innerHTML = "";
    metrics.history.forEach((run) => {
      const row = document.createElement("div");
      row.className = "run-history-row";
      const passed = run.n >= GOAL_TRIALS && run.pct >= GOAL_ACCURACY;
      row.innerHTML = `
        <div class="run-history-left">
          <span>Run #${run.run}</span>
          <span class="run-history-date">${run.date || ""}</span>
        </div>
        <span class="run-history-score${passed ? " is-pass" : ""}">${run.correct}/${run.n} (${run.pct}%)${passed ? " ★" : ""}</span>
      `;
      histList.appendChild(row);
    });
  } else {
    histGroup.classList.add("hidden");
    histList.innerHTML = "";
  }

  // New Run & Clear Data buttons
  const newRunBtn = document.getElementById("new-run-btn");
  newRunBtn.disabled = metrics.n === 0;
  newRunBtn.textContent = metrics.n >= GOAL_TRIALS
    ? `↻ Archive Run #${metrics.runCount} & Start Run #${metrics.runCount + 1}`
    : `↻ Start New 200-Trial Run`;

  clearDataArmed = false;
  document.getElementById("reset-stage-stats-btn").textContent = "Clear All Stage Data";
}

function renderSessionFormCard() {
  const badge = document.getElementById("session-form-badge");
  const chartEl = document.getElementById("session-form-chart");
  const metricsEl = document.getElementById("session-form-metrics");
  const noteEl = document.getElementById("session-form-note");
  const resetBtn = document.getElementById("reset-session-baseline-btn");
  if (!badge || !chartEl || !metricsEl || !noteEl || !fatigueMonitor) return;

  const snap = fatigueMonitor.getSnapshot();
  badge.textContent = `${snap.statusLabel} (${snap.n}t)`;
  badge.className = `form-status-badge${
    snap.phase === "steady" ? " is-steady"
    : snap.phase === "dipping" ? " is-dipping"
    : snap.phase === "sustained" ? " is-sustained"
    : ""
  }`;
  if (resetBtn) resetBtn.disabled = snap.n === 0;

  // Sparkline SVG (8-trial moving average)
  const pts = snap.curve || [];
  if (pts.length < 3) {
    chartEl.innerHTML = `<div class="session-form-empty">Complete at least 3 trials in this stage to plot your live Warm-up → Peak → Tail curve.</div>`;
  } else {
    const W = 300;
    const H = 72;
    const padX = 8;
    const padY = 8;
    const maxT = Math.max(pts.length, snap.minEvalTrials);
    const xOf = (t) => padX + ((t - 1) / Math.max(1, maxT - 1)) * (W - padX * 2);
    const yOf = (pct) => padY + (1 - clamp(pct, 0, 100) / 100) * (H - padY * 2);

    const warmEndX = xOf(Math.min(snap.warmupTrials, maxT));
    const polyPts = pts.map((p) => `${xOf(p.t).toFixed(1)},${yOf(p.accPct).toFixed(1)}`).join(" ");
    const lastPt = pts[pts.length - 1];
    const lineColor = snap.tier === 2 ? "#fb923c" : snap.tier === 1 ? "#fbbf24" : "#38bdf8";

    let baseLineSvg = "";
    if (snap.baseAccPct !== null) {
      const by = yOf(snap.baseAccPct).toFixed(1);
      baseLineSvg = `<line x1="${warmEndX.toFixed(1)}" y1="${by}" x2="${W - padX}" y2="${by}" stroke="#34d399" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.7" />`;
    }

    chartEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Session accuracy curve">
        <rect x="${padX}" y="${padY}" width="${Math.max(4, warmEndX - padX).toFixed(1)}" height="${H - padY * 2}" fill="rgba(148,163,184,0.10)" rx="4" />
        <line x1="${padX}" y1="${yOf(85).toFixed(1)}" x2="${W - padX}" y2="${yOf(85).toFixed(1)}" stroke="rgba(148,163,184,0.18)" stroke-width="1" />
        ${baseLineSvg}
        <polyline fill="none" stroke="${lineColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${polyPts}" />
        <circle cx="${xOf(lastPt.t).toFixed(1)}" cy="${yOf(lastPt.accPct).toFixed(1)}" r="3.4" fill="${lineColor}" />
      </svg>
    `;
  }

  const baseAccStr = snap.baseAccPct !== null ? `${snap.baseAccPct}%` : "—";
  const recAccStr = snap.recentAccPct !== null ? `${snap.recentAccPct}%` : "—";
  const paceStr = snap.baseRtSec !== null && snap.recentRtSec !== null
    ? `${snap.baseRtSec}s→${snap.recentRtSec}s`
    : "—";

  metricsEl.innerHTML = `
    <div class="form-metric-box">
      <span class="form-metric-val">${baseAccStr}</span>
      <span class="form-metric-lbl">Baseline Acc</span>
    </div>
    <div class="form-metric-box">
      <span class="form-metric-val${snap.tier >= 1 ? " is-warn" : ""}">${recAccStr}</span>
      <span class="form-metric-lbl">Last 16 Acc</span>
    </div>
    <div class="form-metric-box">
      <span class="form-metric-val${snap.rtSlowPct >= 20 ? " is-warn" : ""}">${paceStr}</span>
      <span class="form-metric-lbl">Median Pace</span>
    </div>
  `;

  if (snap.n < snap.warmupTrials) {
    noteEl.textContent = `Warm-up phase (trials 1–${snap.warmupTrials} excluded from baseline).`;
  } else if (snap.n < snap.minEvalTrials) {
    noteEl.textContent = `Building your stage baseline (${snap.minEvalTrials - snap.n} more trials before drift detection activates).`;
  } else if (snap.tier === 2) {
    noteEl.textContent = `Strong sustained drop vs. your earlier baseline (z=${snap.zComb}, replays ${snap.replayDelta >= 0 ? "+" : ""}${snap.replayDelta}/Q).`;
  } else if (snap.tier === 1) {
    noteEl.textContent = `Early form dip detected vs. your post-warmup baseline (z=${snap.zComb}). Recovers automatically if you bounce back.`;
  } else {
    noteEl.textContent = `Steady form vs. your post-warmup baseline (shaded band = warm-up; dashed green = baseline).`;
  }
}

function openStatsModal() {
  clearDataArmed = false;
  renderStatsModal();
  document.getElementById("stats-backdrop").classList.remove("hidden");
}

function closeStatsModal() {
  clearDataArmed = false;
  document.getElementById("stats-backdrop").classList.add("hidden");
}

// --- Settings Modal ---
function promoteCurrentStageToCustom() {
  if (settings.activeStageId !== "custom") {
    const st = getActiveStage();
    if (st) {
      settings.customLength = st.length;
      settings.customOffsets = [...st.offsets];
      const minOff = Math.min(...st.offsets);
      settings.customRegister = minOff >= 0 ? "above" : minOff >= -5 ? "plagal" : "both";
    }
    settings.activeStageId = "custom";
  }
}

function renderSettingsModal() {
  const stage = getActiveStage();
  document.getElementById("settings-mode-note").textContent = stage
    ? `Active: Stage ${stage.num} (editing note pool switches to Custom)`
    : "Active: Custom Practice (stage progress stays saved)";

  // Cadence controls
  document.querySelectorAll("#cadence-freq-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cadenceFreq === settings.cadenceFreq);
  });
  const showCadenceStyle = settings.cadenceFreq !== "manual";
  document.getElementById("cadence-type-wrap").classList.toggle("hidden", !showCadenceStyle);
  document.querySelectorAll("#cadence-type-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cadenceType === settings.cadenceType);
  });
  const cadenceHintLabels = {
    auto: "1-Note: Every Q · 2–4 Note: Key Chg",
    every: "Before every question",
    keychange: "Once per key block",
    manual: "Button only"
  };
  document.getElementById("cadence-hint").textContent = cadenceHintLabels[settings.cadenceFreq];

  // Key modulation
  document.getElementById("key-mode-select").value = settings.keyMode;
  document.getElementById("fixed-key-select").value = settings.fixedKey;
  document.getElementById("fixed-key-wrap").classList.toggle("hidden", settings.keyMode !== "fixed");

  // Sampling mode
  document.getElementById("sampling-hint").textContent =
    settings.samplingMode === "adaptive"
      ? "Coverage + gentle [0.90×–1.12×]"
      : "Strictly uniform random";
  document.querySelectorAll("#sampling-mode-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.samplingMode === settings.samplingMode);
  });

  // Speed
  document.getElementById("speed-hint").textContent = SPEED_CONFIG[settings.speed].label;
  document.querySelectorAll("#speed-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.speed === settings.speed);
  });

  // Keypad style & layout
  document.querySelectorAll("#keypad-style-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.keypadStyle === settings.keypadStyle);
  });
  document.querySelectorAll("#keypad-mode-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.keypadMode === settings.keypadMode);
  });

  // Length
  const activeLength = getActiveLength();
  document.querySelectorAll("#length-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.length) === activeLength);
  });

  // Register range indicator
  const activeOffsets = getActiveOffsets();
  const minOff = Math.min(...activeOffsets);
  const inferredReg = minOff >= 0 ? "above" : minOff >= -5 ? "plagal" : "both";
  document.querySelectorAll("#register-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.register === inferredReg);
  });

  // Allowed pitch classes & presets
  const allowedPcs = getAllowedPitchClasses(activeOffsets);
  document.getElementById("allowed-count-hint").textContent =
    `${allowedPcs.length} degrees · ${activeOffsets.length} pitches`;

  document.querySelectorAll("#preset-row .preset-chip").forEach((chip) => {
    const preset = SCALE_PRESETS[chip.dataset.preset];
    chip.classList.toggle("active", preset ? arraysEqual(allowedPcs, preset.degrees) : false);
  });

  const allowedGrid = document.getElementById("allowed-notes-grid");
  allowedGrid.innerHTML = "";
  SOLFEGE.forEach((item) => {
    const isActive = allowedPcs.includes(item.semitone);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `note-toggle-btn${isActive ? " active" : ""}`;
    btn.setAttribute("aria-pressed", String(isActive));
    btn.innerHTML = `
      <span class="nt-name">${item.name}</span>
      <span class="nt-deg">${item.degree}</span>
    `;
    btn.addEventListener("click", () => toggleAllowedDegreeInSettings(item.semitone));
    allowedGrid.appendChild(btn);
  });

  // Exact lower (-12..-1) & upper (0..+12) offset grids
  const activeOffsetSet = new Set(activeOffsets);
  const lowerGrid = document.getElementById("lower-offsets-grid");
  const upperGrid = document.getElementById("upper-offsets-grid");
  lowerGrid.innerHTML = "";
  upperGrid.innerHTML = "";

  for (let off = -12; off <= -1; off++) {
    const pc = ((off % 12) + 12) % 12;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `offset-chip${activeOffsetSet.has(off) ? " active" : ""}`;
    chip.textContent = `↓${getSolfegeName(pc)}`;
    chip.title = `${off} semitones`;
    chip.addEventListener("click", () => toggleExactOffset(off));
    lowerGrid.appendChild(chip);
  }

  for (let off = 0; off <= 12; off++) {
    const pc = off % 12;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `offset-chip${activeOffsetSet.has(off) ? " active" : ""}`;
    chip.textContent = off === 0 ? "do (0)" : off === 12 ? "↑do" : getSolfegeName(pc);
    chip.title = `+${off} semitones`;
    chip.addEventListener("click", () => toggleExactOffset(off));
    upperGrid.appendChild(chip);
  }

  // Checkboxes
  const startDoToggle = document.getElementById("toggle-start-on-do");
  if (startDoToggle) startDoToggle.checked = Boolean(settings.customStartOnDo);
  document.getElementById("toggle-allow-repeats").checked = settings.allowRepeats;
  document.getElementById("toggle-autoplay").checked = settings.autoPlay;
  const fatigueToggle = document.getElementById("toggle-fatigue-alerts");
  if (fatigueToggle) fatigueToggle.checked = settings.fatigueAlerts !== false;
  const autoWarmToggle = document.getElementById("toggle-auto-warmup");
  if (autoWarmToggle) autoWarmToggle.checked = settings.autoWarmup !== false;
}

function toggleAllowedDegreeInSettings(semitone) {
  promoteCurrentStageToCustom();
  const currentPcs = getAllowedPitchClasses(settings.customOffsets);
  const hasDeg = currentPcs.includes(semitone);

  if (hasDeg) {
    if (currentPcs.length <= 1) return;
    settings.customOffsets = settings.customOffsets.filter((o) => ((o % 12) + 12) % 12 !== semitone);
  } else {
    const bounds = REGISTER_BOUNDS[settings.customRegister] || REGISTER_BOUNDS.both;
    const toAdd = buildOffsets([semitone], bounds.min, bounds.max);
    settings.customOffsets = [...new Set([...settings.customOffsets, ...toAdd])].sort((a, b) => a - b);
  }

  settingsDirtyForSequence = true;
  saveSettings();
  renderSettingsModal();
  renderHeaderAndBanner();
  renderSolfegeGrid();
}

function toggleExactOffset(off) {
  promoteCurrentStageToCustom();
  const idx = settings.customOffsets.indexOf(off);
  if (idx !== -1) {
    if (settings.customOffsets.length <= 1) return;
    settings.customOffsets.splice(idx, 1);
  } else {
    settings.customOffsets.push(off);
    settings.customOffsets.sort((a, b) => a - b);
  }

  settingsDirtyForSequence = true;
  saveSettings();
  renderSettingsModal();
  renderHeaderAndBanner();
  renderSolfegeGrid();
}

function openSettingsModal() {
  settingsDirtyForSequence = false;
  renderSettingsModal();
  document.getElementById("settings-backdrop").classList.remove("hidden");
}

function closeSettingsModal() {
  document.getElementById("settings-backdrop").classList.add("hidden");
  if (settingsDirtyForSequence) {
    settingsDirtyForSequence = false;
    generateSequence({ forceModulate: false });
  } else {
    renderAll();
  }
}

// --- Event Bindings ---
function bindEvents() {
  document.getElementById("play-sequence-btn").addEventListener("click", () => {
    playSequence({ allowAutoCadence: true });
  });
  document.getElementById("play-cadence-btn").addEventListener("click", playCadenceOnly);
  document.getElementById("refresh-btn").addEventListener("click", () => handleRefresh(false));
  document.getElementById("confirm-btn").addEventListener("click", handleConfirm);
  document.getElementById("clear-answers-btn").addEventListener("click", handleClearAnswers);
  document.getElementById("survival-toggle-btn").addEventListener("click", toggleSurvivalMode);

  // Header & Banner modals
  document.getElementById("open-stages-btn").addEventListener("click", openStagesModal);
  document.getElementById("stage-banner-btn").addEventListener("click", openStagesModal);
  document.getElementById("close-stages-btn").addEventListener("click", closeStagesModal);
  document.getElementById("stages-backdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeStagesModal();
  });

  document.getElementById("open-stats-btn").addEventListener("click", openStatsModal);
  document.getElementById("close-stats-btn").addEventListener("click", closeStatsModal);
  document.getElementById("done-stats-btn").addEventListener("click", closeStatsModal);
  document.getElementById("stats-backdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeStatsModal();
  });
  document.getElementById("new-run-btn").addEventListener("click", () => {
    startNewRun(settings.activeStageId);
    closeStatsModal();
    generateSequence({ forceModulate: true });
    if (settings.autoPlay && isAudioReady) {
      playSequence({ allowAutoCadence: true });
    }
  });

  document.getElementById("reset-stage-stats-btn").addEventListener("click", () => {
    const btn = document.getElementById("reset-stage-stats-btn");
    if (!clearDataArmed) {
      clearDataArmed = true;
      btn.textContent = "Tap again to clear all data";
      return;
    }
    clearDataArmed = false;
    const id = settings.activeStageId;
    delete progressMap[id];
    saveProgress();
    renderStatsModal();
    renderHeaderAndBanner();
  });

  document.getElementById("open-settings-btn").addEventListener("click", openSettingsModal);
  document.getElementById("config-summary-btn").addEventListener("click", openSettingsModal);
  document.getElementById("close-settings-btn").addEventListener("click", closeSettingsModal);
  document.getElementById("apply-settings-btn").addEventListener("click", closeSettingsModal);
  document.getElementById("settings-backdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeSettingsModal();
  });
  document.getElementById("switch-stage-from-settings-btn").addEventListener("click", () => {
    closeSettingsModal();
    openStagesModal();
  });

  // Cadence settings
  document.querySelectorAll("#cadence-freq-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.cadenceFreq = btn.dataset.cadenceFreq;
      saveSettings();
      renderSettingsModal();
    });
  });

  document.querySelectorAll("#cadence-type-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.cadenceType = btn.dataset.cadenceType;
      saveSettings();
      renderSettingsModal();
    });
  });

  // Key modulation settings
  document.getElementById("key-mode-select").addEventListener("change", (e) => {
    settings.keyMode = e.target.value;
    settingsDirtyForSequence = true;
    saveSettings();
    renderSettingsModal();
    renderHeaderAndBanner();
  });

  document.getElementById("fixed-key-select").addEventListener("change", (e) => {
    settings.fixedKey = e.target.value;
    settingsDirtyForSequence = true;
    saveSettings();
    renderHeaderAndBanner();
  });

  // Sampling mode
  document.querySelectorAll("#sampling-mode-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.samplingMode = btn.dataset.samplingMode;
      saveSettings();
      renderSettingsModal();
    });
  });

  // Speed
  document.querySelectorAll("#speed-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.speed = btn.dataset.speed;
      saveSettings();
      renderSettingsModal();
    });
  });

  // Keypad style & layout
  document.querySelectorAll("#keypad-style-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.keypadStyle = btn.dataset.keypadStyle;
      saveSettings();
      renderSettingsModal();
      renderSolfegeGrid();
    });
  });

  document.querySelectorAll("#keypad-mode-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.keypadMode = btn.dataset.keypadMode;
      saveSettings();
      renderSettingsModal();
      renderSolfegeGrid();
    });
  });

  // Custom Sequence Length
  document.querySelectorAll("#length-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextLen = Number(btn.dataset.length);
      promoteCurrentStageToCustom();
      settings.customLength = nextLen;
      settingsDirtyForSequence = true;
      saveSettings();
      renderSettingsModal();
      renderHeaderAndBanner();
    });
  });

  // Custom Register Range
  document.querySelectorAll("#register-control .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextReg = btn.dataset.register;
      promoteCurrentStageToCustom();
      settings.customRegister = nextReg;
      const degrees = getAllowedPitchClasses(settings.customOffsets);
      const bounds = REGISTER_BOUNDS[nextReg];
      settings.customOffsets = buildOffsets(degrees, bounds.min, bounds.max);
      if (settings.customOffsets.length === 0) settings.customOffsets = [0];
      settingsDirtyForSequence = true;
      saveSettings();
      renderSettingsModal();
      renderHeaderAndBanner();
    });
  });

  // Scale Presets
  document.querySelectorAll("#preset-row .preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const preset = SCALE_PRESETS[chip.dataset.preset];
      if (!preset) return;
      promoteCurrentStageToCustom();
      const bounds = REGISTER_BOUNDS[settings.customRegister] || REGISTER_BOUNDS.both;
      settings.customOffsets = buildOffsets(preset.degrees, bounds.min, bounds.max);
      settingsDirtyForSequence = true;
      saveSettings();
      renderSettingsModal();
      renderHeaderAndBanner();
      renderSolfegeGrid();
    });
  });

  // Checkboxes
  const startDoToggle = document.getElementById("toggle-start-on-do");
  if (startDoToggle) {
    startDoToggle.addEventListener("change", (e) => {
      promoteCurrentStageToCustom();
      settings.customStartOnDo = e.target.checked;
      settingsDirtyForSequence = true;
      saveSettings();
      renderSettingsModal();
    });
  }
  document.getElementById("toggle-allow-repeats").addEventListener("change", (e) => {
    settings.allowRepeats = e.target.checked;
    settingsDirtyForSequence = true;
    saveSettings();
  });

  document.getElementById("toggle-autoplay").addEventListener("change", (e) => {
    settings.autoPlay = e.target.checked;
    saveSettings();
  });

  document.getElementById("toggle-fatigue-alerts").addEventListener("change", (e) => {
    settings.fatigueAlerts = e.target.checked;
    saveSettings();
    renderArcadeStrip();
  });

  document.getElementById("toggle-auto-warmup").addEventListener("change", (e) => {
    settings.autoWarmup = e.target.checked;
    saveSettings();
  });

  document.getElementById("warmup-toggle-btn").addEventListener("click", () => {
    if (warmupActive) {
      finishWarmupMode({ warmedUp: warmupMonitor ? warmupMonitor.getSnapshot().isReady : false });
    } else {
      startWarmupMode({ generate: true });
    }
  });

  document.getElementById("warmup-skip-btn").addEventListener("click", () => {
    const isReady = warmupMonitor ? warmupMonitor.getSnapshot().isReady : false;
    finishWarmupMode({ warmedUp: isReady });
  });

  document.getElementById("form-pill").addEventListener("click", openStatsModal);
  document.getElementById("fatigue-details-btn").addEventListener("click", openStatsModal);
  document.getElementById("fatigue-dismiss-btn").addEventListener("click", () => {
    if (fatigueMonitor) fatigueMonitor.dismissForSession();
    renderArcadeStrip();
  });
  document.getElementById("reset-session-baseline-btn").addEventListener("click", () => {
    if (fatigueMonitor) fatigueMonitor.reset(getFatigueContextKey());
    renderArcadeStrip();
    renderStatsModal();
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const anyModalOpen =
      !document.getElementById("settings-backdrop").classList.contains("hidden") ||
      !document.getElementById("stages-backdrop").classList.contains("hidden") ||
      !document.getElementById("stats-backdrop").classList.contains("hidden");

    if (e.key === "Escape" && anyModalOpen) {
      closeSettingsModal();
      closeStagesModal();
      closeStatsModal();
      return;
    }
    if (anyModalOpen) return;
    if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;

    const key = e.key.toLowerCase();
    if (e.code === "Space" || key === "p") {
      e.preventDefault();
      playSequence({ allowAutoCadence: true });
    } else if (key === "c") {
      e.preventDefault();
      playCadenceOnly();
    } else if (e.key >= "1" && e.key <= "4") {
      const idx = Number(e.key) - 1;
      if (idx < getActiveLength()) {
        if (idx >= getFirstInputSlot() && !isConfirmed) {
          activeSlot = idx;
          renderNoteCards();
          renderSolfegeGrid();
          renderActionState();
        }
        playSingleNote(idx);
      }
    } else if (e.key === "Enter") {
      if (isConfirmed || allSlotsFilled()) {
        e.preventDefault();
        handleConfirm();
      }
    } else if (key === "g" && isConfirmed) {
      e.preventDefault();
      playGuessedSequence();
    } else if (key === "v" && isConfirmed) {
      e.preventDefault();
      playResolutionSequence();
    } else if (key === "r") {
      e.preventDefault();
      handleRefresh(false);
    }
  });
}

// --- Bootstrap ---
document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  if (shouldAutoStartWarmup()) {
    startWarmupMode({ generate: false });
  }
  generateSequence({ forceModulate: true });
  initInstrument();
});
