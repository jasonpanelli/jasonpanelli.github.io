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

// All 13 Stages matching your ear-training roadmap
const STAGES = [
  {
    id: "stage-1",
    num: 1,
    phase: "Phase 1 · 2-Note Foundations",
    name: "2-Note Major Scale",
    description: "Major scale notes only (do to high do)",
    length: 2,
    offsets: [0, 2, 4, 5, 7, 9, 11, 12]
  },
  {
    id: "stage-2",
    num: 2,
    phase: "Phase 1 · 2-Note Foundations",
    name: "2-Note Chromatic (All 12)",
    description: "All 12 chromatic notes (do to high do)",
    length: 2,
    offsets: buildOffsets(ALL_12_DEGREES, 0, 12)
  },
  {
    id: "stage-3",
    num: 3,
    phase: "Phase 2 · 3-Note Diatonic (Above Do)",
    name: "3-Note Major Triad",
    description: "do, mi, so (above do only)",
    length: 3,
    offsets: [0, 4, 7]
  },
  {
    id: "stage-4",
    num: 4,
    phase: "Phase 2 · 3-Note Diatonic (Above Do)",
    name: "3-Note Major Pentatonic",
    description: "do, re, mi, so, la (above do only)",
    length: 3,
    offsets: [0, 2, 4, 7, 9]
  },
  {
    id: "stage-5",
    num: 5,
    phase: "Phase 2 · 3-Note Diatonic (Above Do)",
    name: "3-Note Tetrachord + 5th",
    description: "do, re, mi, fa, so (above do only)",
    length: 3,
    offsets: [0, 2, 4, 5, 7]
  },
  {
    id: "stage-6",
    num: 6,
    phase: "Phase 2 · 3-Note Diatonic (Above Do)",
    name: "3-Note Full Upper Octave",
    description: "do, re, mi, fa, so, la, ti, high do",
    length: 3,
    offsets: [0, 2, 4, 5, 7, 9, 11, 12]
  },
  {
    id: "stage-7",
    num: 7,
    phase: "Phase 3 · 3-Note Below the Root",
    name: "3-Note Dominant Anchor",
    description: "low so, low ti, do, re, mi",
    length: 3,
    offsets: [-5, -1, 0, 2, 4]
  },
  {
    id: "stage-8",
    num: 8,
    phase: "Phase 3 · 3-Note Below the Root",
    name: "3-Note Below & Above Do",
    description: "Full diatonic range (low so to high do)",
    length: 3,
    offsets: buildOffsets(MAJOR_DEGREES, -5, 12)
  },
  {
    id: "stage-9",
    num: 9,
    phase: "Phase 4 · 3-Note Chromatic",
    name: "3-Note Borrowed Minor",
    description: "Diatonic + me (♭3), le (♭6), te (♭7) (±1 oct)",
    length: 3,
    offsets: buildOffsets(BORROWED_DEGREES, -12, 12)
  },
  {
    id: "stage-10",
    num: 10,
    phase: "Phase 4 · 3-Note Chromatic",
    name: "3-Note All 12 Chromatic",
    description: "All 12 notes (adds ra ♭2 & se ♭5) (±1 oct)",
    length: 3,
    offsets: buildOffsets(ALL_12_DEGREES, -12, 12)
  },
  {
    id: "stage-11",
    num: 11,
    phase: "Phase 5 · 4-Note Goal",
    name: "4-Note Full Diatonic",
    description: "Major scale notes within ±1 octave of do",
    length: 4,
    offsets: buildOffsets(MAJOR_DEGREES, -12, 12)
  },
  {
    id: "stage-12",
    num: 12,
    phase: "Phase 5 · 4-Note Goal",
    name: "4-Note Borrowed Minor",
    description: "Diatonic + me (♭3), le (♭6), te (♭7) (±1 oct)",
    length: 4,
    offsets: buildOffsets(BORROWED_DEGREES, -12, 12)
  },
  {
    id: "stage-13",
    num: 13,
    phase: "Phase 5 · 4-Note Goal",
    name: "4-Note All 12 Chromatic (Goal)",
    description: "All 12 chromatic notes within ±1 octave of do",
    length: 4,
    offsets: buildOffsets(ALL_12_DEGREES, -12, 12)
  }
];

const DEFAULT_SETTINGS = {
  activeStageId: "stage-1", // "stage-1".."stage-13" or "custom"
  customLength: 3,
  customRegister: "both",   // "above" | "plagal" | "both"
  customOffsets: buildOffsets(MAJOR_DEGREES, -12, 12),
  cadenceFreq: "auto",      // "auto" | "every" | "keychange" | "manual"
  cadenceType: "full",      // "full" | "tonic"
  keyMode: "every5",        // "every5" | "every10" | "every1" | "fixed"
  fixedKey: "0",            // "0".."11"
  speed: "medium",          // "slow" | "medium" | "fast"
  keypadStyle: "piano",     // "piano" | "grid"
  keypadMode: "allowed",    // "allowed" | "stable" | "all"
  allowRepeats: false,
  autoPlay: true
};

// --- State ---
let settings = loadSettings();
let progressMap = loadProgress();

let sequence = [];            // MIDI numbers [root, n2, ...]
let sequenceOffsets = [];     // Signed offsets [0, off2, ...]
let guesses = [];             // Semitone guesses [0, g2, ...]
let activeSlot = 1;
let isConfirmed = false;

let currentKeyPc = null;      // 0..11
let currentRootMidi = null;   // Fixed across a key block
let trialsInKey = 1;          // 1..blockSize
let justModulated = true;
let cadencePlayedForCurrent = false;

let isAudioReady = false;
let activeTimeouts = [];
let playbackGeneration = 0;
let settingsDirtyForSequence = false;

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
    const customLength = [2, 3, 4].includes(p.customLength) ? p.customLength : DEFAULT_SETTINGS.customLength;
    const customRegister = REGISTER_BOUNDS[p.customRegister] ? p.customRegister : DEFAULT_SETTINGS.customRegister;
    const customOffsets = Array.isArray(p.customOffsets)
      ? [...new Set(p.customOffsets.filter((n) => Number.isInteger(n) && n >= -12 && n <= 12))].sort((a, b) => a - b)
      : [...DEFAULT_SETTINGS.customOffsets];

    return {
      activeStageId,
      customLength,
      customRegister,
      customOffsets: customOffsets.length > 0 ? customOffsets : [...DEFAULT_SETTINGS.customOffsets],
      cadenceFreq: ["auto", "every", "keychange", "manual"].includes(p.cadenceFreq) ? p.cadenceFreq : "auto",
      cadenceType: ["full", "tonic"].includes(p.cadenceType) ? p.cadenceType : "full",
      keyMode: ["every5", "every10", "every1", "fixed"].includes(p.keyMode) ? p.keyMode : "every5",
      fixedKey: /^\d+$/.test(String(p.fixedKey)) && Number(p.fixedKey) >= 0 && Number(p.fixedKey) <= 11
        ? String(p.fixedKey)
        : "0",
      speed: SPEED_CONFIG[p.speed] ? p.speed : "medium",
      keypadStyle: ["piano", "grid"].includes(p.keypadStyle) ? p.keypadStyle : "piano",
      keypadMode: ["allowed", "stable", "all"].includes(p.keypadMode) ? p.keypadMode : "allowed",
      allowRepeats: Boolean(p.allowRepeats),
      autoPlay: p.autoPlay !== undefined ? Boolean(p.autoPlay) : true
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
      trials: [],       // Rolling last 200 booleans (true = entire sequence correct)
      totalTrials: 0,
      degreeStats: {},  // { "0": { correct: 0, total: 0 }, ... }
      mastered: false
    };
  }
  return progressMap[stageId];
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
  return {
    n,
    right,
    pct,
    totalTrials: rec.totalTrials,
    mastered: rec.mastered,
    degreeStats: rec.degreeStats
  };
}

// --- Active Config Helpers ---
function getActiveStage() {
  if (settings.activeStageId === "custom") return null;
  return STAGES.find((s) => s.id === settings.activeStageId) || STAGES[0];
}

function getActiveLength() {
  const st = getActiveStage();
  return st ? st.length : settings.customLength;
}

function getActiveOffsets() {
  const st = getActiveStage();
  return st ? st.offsets : settings.customOffsets;
}

function getAllowedPitchClasses(offsets = getActiveOffsets()) {
  const pcs = new Set();
  offsets.forEach((o) => pcs.add(((o % 12) + 12) % 12));
  return [...pcs].sort((a, b) => a - b);
}

function getBlockSize() {
  if (settings.keyMode === "every1") return 1;
  if (settings.keyMode === "every5") return 5;
  if (settings.keyMode === "every10") return 10;
  return Infinity; // fixed
}

function getAutoFadePhase(n) {
  if (n < 50) {
    return {
      name: "Acquisition (1–50)",
      cadenceFreq: "every",
      cadenceType: "full",
      desc: "Plays a full I–IV–V–I cadence before every question so your ear locks onto the scale degrees."
    };
  }
  if (n < 150) {
    return {
      name: "Consolidation (51–150)",
      cadenceFreq: "keychange",
      cadenceType: "full",
      desc: "Plays I–IV–V–I once on each key change so you hold the tonal center across the block."
    };
  }
  return {
    name: "Mastery Check (151–200+)",
    cadenceFreq: "keychange",
    cadenceType: "tonic",
    desc: "Plays a single tonic I chord on key changes to test independent tonal retention."
  };
}

function getEffectiveCadencePolicy() {
  if (settings.cadenceFreq === "auto") {
    const metrics = computeProgressMetrics(settings.activeStageId);
    const phase = getAutoFadePhase(metrics.n);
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

function generateSequence({ forceModulate = false, advanceBlock = false } = {}) {
  stopPlayback();
  ensureKeyForNewSequence(forceModulate, advanceBlock);

  const length = getActiveLength();
  const offsets = getActiveOffsets();
  const rootMidi = currentRootMidi;

  // Group allowed signed offsets by pitch class so each solfege degree is sampled evenly
  const degreeToOffsets = new Map();
  for (const off of offsets) {
    const midi = rootMidi + off;
    if (midi < MIN_MIDI || midi > MAX_MIDI) continue;
    const pc = ((off % 12) + 12) % 12;
    if (!degreeToOffsets.has(pc)) degreeToOffsets.set(pc, []);
    degreeToOffsets.get(pc).push(off);
  }

  const availableDegrees = [...degreeToOffsets.keys()];
  const prevOffsets = sequenceOffsets.length === length ? [...sequenceOffsets] : null;
  const prevPcs = prevOffsets ? prevOffsets.map((o) => ((o % 12) + 12) % 12) : null;

  const rollCandidateOffsets = () => {
    const candidate = [0]; // Note 1 is always root (do, offset 0)
    for (let i = 1; i < length; i++) {
      const prevOff = candidate[i - 1];

      let eligibleDegrees = availableDegrees;
      if (!settings.allowRepeats) {
        const nonRepeating = availableDegrees.filter((deg) =>
          degreeToOffsets.get(deg).some((off) => off !== prevOff)
        );
        if (nonRepeating.length > 0) {
          eligibleDegrees = nonRepeating;
        }
      }

      const deg = randomItem(eligibleDegrees);
      let candidateOffsets = degreeToOffsets.get(deg);
      if (!settings.allowRepeats) {
        const filtered = candidateOffsets.filter((off) => off !== prevOff);
        if (filtered.length > 0) candidateOffsets = filtered;
      }

      candidate.push(randomItem(candidateOffsets));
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
    // If only 1 solfege degree is allowed across multiple octaves, still avoid identical pitch contour
    let contourAttempts = 0;
    while (contourAttempts < 12 && arraysEqual(chosenOffsets, prevOffsets)) {
      chosenOffsets = rollCandidateOffsets();
      contourAttempts++;
    }
  }

  sequenceOffsets = chosenOffsets;
  sequence = chosenOffsets.map((off) => rootMidi + off);
  guesses = Array(length).fill(null);
  guesses[0] = 0;
  activeSlot = 1;
  isConfirmed = false;
  cadencePlayedForCurrent = false;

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
    { notes: IV, duration: "4n", delayMs: 420 },
    { notes: V,  duration: "4n", delayMs: 840 },
    { notes: I,  duration: "2n", delayMs: 1260 }
  ];
}

function scheduleCadence(type, gen, startOffsetMs = 0) {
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

  const totalDurationMs = type === "tonic" ? 680 : 1850;
  const endT = setTimeout(() => {
    if (gen !== playbackGeneration) return;
    cadenceBtn.classList.remove("playing");
  }, startOffsetMs + totalDurationMs);
  activeTimeouts.push(endT);

  return totalDurationMs;
}

async function playCadenceOnly() {
  if (!isAudioReady || !instrument || currentRootMidi === null) return;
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
  if (activeSlot < 1 || activeSlot >= length) activeSlot = 1;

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
  for (let i = fromIndex + 1; i < length; i++) {
    if (guesses[i] === null) return i;
  }
  for (let i = 1; i < fromIndex; i++) {
    if (guesses[i] === null) return i;
  }
  return -1;
}

function allSlotsFilled() {
  const length = getActiveLength();
  for (let i = 1; i < length; i++) {
    if (guesses[i] === null) return false;
  }
  return true;
}

function handleClearAnswers() {
  if (isConfirmed) return;
  const length = getActiveLength();
  for (let i = 1; i < length; i++) {
    guesses[i] = null;
  }
  activeSlot = 1;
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
  const rootMidi = sequence[0];
  const length = getActiveLength();
  const rec = getStageProgress(settings.activeStageId);

  let correctCount = 0;
  const totalTestable = length - 1;

  for (let i = 1; i < length; i++) {
    const actual = getSemitoneOffset(sequence[i], rootMidi);
    const isRight = guesses[i] === actual;
    if (isRight) correctCount++;

    const degKey = String(actual);
    if (!rec.degreeStats[degKey]) {
      rec.degreeStats[degKey] = { correct: 0, total: 0 };
    }
    rec.degreeStats[degKey].total += 1;
    if (isRight) rec.degreeStats[degKey].correct += 1;
  }

  const isPerfect = correctCount === totalTestable;
  rec.trials.push(isPerfect);
  if (rec.trials.length > GOAL_TRIALS) {
    rec.trials.shift();
  }
  rec.totalTrials += 1;

  const rightInWindow = rec.trials.filter(Boolean).length;
  if (rec.trials.length >= GOAL_TRIALS && (rightInWindow / rec.trials.length) * 100 >= GOAL_ACCURACY) {
    rec.mastered = true;
  }
  saveProgress();

  renderAll();
}

function handleRefresh(advanceBlock = false) {
  // If user hits "New" after confirming, advance key block; if skipping mid-question, advance only on every1
  const shouldAdvance = advanceBlock || isConfirmed || settings.keyMode === "every1";
  generateSequence({ advanceBlock: shouldAdvance });
  if (settings.autoPlay && isAudioReady) {
    playSequence({ allowAutoCadence: true });
  }
}

// --- Rendering ---
function renderAll() {
  renderHeaderAndBanner();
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
    `${length} notes · ${registerDesc} · ${keyDesc}`;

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

  masteredPill.classList.toggle("hidden", !metrics.mastered);
  const pctWidth = Math.min(100, Math.round((metrics.n / GOAL_TRIALS) * 100));
  progressFill.style.width = `${pctWidth}%`;
  progressFill.classList.toggle("is-passing", metrics.pct !== null && metrics.pct >= GOAL_ACCURACY);
}

function renderNoteCards() {
  const length = getActiveLength();
  const grid = document.getElementById("notes-grid");
  grid.dataset.count = String(length);
  grid.innerHTML = "";

  const rootMidi = sequence[0];
  const keyMetaPill = document.getElementById("key-meta-pill");
  const instructionText = document.getElementById("instruction-text");

  if (isConfirmed) {
    keyMetaPill.textContent = `Root: ${midiToDisplayNote(rootMidi)}`;
    instructionText.textContent = "Tap any note or Play Sequence to replay.";
  } else {
    const blockSize = getBlockSize();
    if (settings.keyMode === "fixed") {
      keyMetaPill.textContent = `Key: ${NOTE_NAMES_DISPLAY[Number(settings.fixedKey)]}`;
    } else if (blockSize === 1) {
      keyMetaPill.textContent = "New key";
    } else {
      keyMetaPill.textContent = justModulated
        ? `New key (1/${blockSize})`
        : `Key ${trialsInKey}/${blockSize}`;
    }
    instructionText.textContent = "Tap Note buttons to listen individually.";
  }

  for (let i = 0; i < length; i++) {
    const card = document.createElement("div");
    card.className = "note-card";
    card.dataset.index = String(i);

    const isRoot = i === 0;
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
      } else {
        slotBtn.innerHTML = `
          <span class="slot-wrong-guess">${getSolfegeName(guess)}</span>
          <span class="slot-correct-answer">${getSolfegeName(actualSemitone)}</span>
          <span class="slot-sub">${pitchStr}</span>
        `;
      }
      slotBtn.addEventListener("click", () => playSingleNote(i));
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

  const rootMidi = sequence[0];
  const length = getActiveLength();
  const total = length - 1;
  let right = 0;
  for (let i = 1; i < length; i++) {
    if (guesses[i] === getSemitoneOffset(sequence[i], rootMidi)) right++;
  }

  const isPerfect = right === total;
  banner.className = `feedback-banner ${isPerfect ? "is-perfect" : "is-partial"}`;
  banner.innerHTML = `
    <div>
      <div>${isPerfect ? `Perfect! ${right}/${total} right` : `${right}/${total} right`}</div>
      <div class="feedback-sub">${isPerfect ? "Replay any note or tap Next Sequence when ready." : "Tap any note or Cadence above to compare before moving on."}</div>
    </div>
  `;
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
    label.innerHTML = `Select solfege for <strong>Note ${activeSlot + 1}</strong>`;
    const hasAnyGuess = guesses.slice(1).some((g) => g !== null);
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
      const item = document.createElement("button");
      item.type = "button";
      item.className = `stage-item${settings.activeStageId === st.id ? " is-current" : ""}`;

      let statText = "Not started";
      if (m.mastered) {
        statText = `★ Mastered (${m.pct}%)`;
      } else if (m.n > 0) {
        statText = `${m.n}/${GOAL_TRIALS} · ${m.pct}%`;
      }

      const barWidth = Math.min(100, Math.round((m.n / GOAL_TRIALS) * 100));
      const isPassing = m.pct !== null && m.pct >= GOAL_ACCURACY;

      item.innerHTML = `
        <div class="stage-item-top">
          <span class="stage-item-title">Stage ${st.num}: ${st.name}</span>
          <span class="stage-item-stat${m.mastered ? " is-mastered" : ""}">${statText}</span>
        </div>
        <div class="stage-item-desc">${st.description}</div>
        <div class="progress-track"><div class="progress-fill${isPassing ? " is-passing" : ""}" style="width: ${barWidth}%"></div></div>
      `;
      item.addEventListener("click", () => selectStage(st.id));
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

  document.getElementById("stats-stage-subtitle").textContent = stage
    ? `Stage ${stage.num} · ${stage.name}`
    : "Custom Practice";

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
      <span class="stat-label">Rolling Block</span>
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

  // Auto-fade phase info
  const phase = getAutoFadePhase(metrics.n);
  document.getElementById("cadence-phase-pill").textContent =
    settings.cadenceFreq === "auto" ? phase.name : `Manual (${settings.cadenceFreq})`;
  document.getElementById("cadence-phase-desc").textContent =
    settings.cadenceFreq === "auto"
      ? phase.desc
      : "Switch Cadence Mode to Auto-Fade in Settings to automatically fade cadences at trials 50 and 150.";

  // Per-solfege breakdown (sorted weakest first)
  const list = document.getElementById("weak-spots-list");
  list.innerHTML = "";

  const entries = Object.entries(metrics.degreeStats)
    .map(([deg, st]) => ({
      semitone: Number(deg),
      name: getSolfegeName(Number(deg)),
      correct: st.correct,
      total: st.total,
      pct: st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0
    }))
    .filter((e) => e.total > 0)
    .sort((a, b) => a.pct - b.pct || b.total - a.total);

  if (entries.length === 0) {
    list.innerHTML = `<div class="empty-stats-msg">Complete a few sequences in this stage to see your strongest and weakest solfege degrees.</div>`;
    return;
  }

  entries.forEach((e) => {
    const colorClass = e.pct < 70 ? "is-low" : e.pct < 85 ? "is-mid" : "is-high";
    const row = document.createElement("div");
    row.className = "weak-row";
    row.innerHTML = `
      <span class="weak-name">${e.name}</span>
      <div class="weak-bar-track"><div class="weak-bar-fill ${colorClass}" style="width: ${e.pct}%"></div></div>
      <span class="weak-pct">${e.pct}% (${e.correct}/${e.total})</span>
    `;
    list.appendChild(row);
  });
}

function openStatsModal() {
  renderStatsModal();
  document.getElementById("stats-backdrop").classList.remove("hidden");
}

function closeStatsModal() {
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
  const showCadenceStyle = settings.cadenceFreq === "every" || settings.cadenceFreq === "keychange";
  document.getElementById("cadence-type-wrap").classList.toggle("hidden", !showCadenceStyle);
  document.querySelectorAll("#cadence-type-control .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cadenceType === settings.cadenceType);
  });
  const cadenceHintLabels = {
    auto: "Auto-fades at 50 & 150",
    every: "Before every question",
    keychange: "Once per key block",
    manual: "Button only"
  };
  document.getElementById("cadence-hint").textContent = cadenceHintLabels[settings.cadenceFreq];

  // Key modulation
  document.getElementById("key-mode-select").value = settings.keyMode;
  document.getElementById("fixed-key-select").value = settings.fixedKey;
  document.getElementById("fixed-key-wrap").classList.toggle("hidden", settings.keyMode !== "fixed");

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
  document.getElementById("toggle-allow-repeats").checked = settings.allowRepeats;
  document.getElementById("toggle-autoplay").checked = settings.autoPlay;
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
  document.getElementById("reset-stage-stats-btn").addEventListener("click", () => {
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
  document.getElementById("toggle-allow-repeats").addEventListener("change", (e) => {
    settings.allowRepeats = e.target.checked;
    settingsDirtyForSequence = true;
    saveSettings();
  });

  document.getElementById("toggle-autoplay").addEventListener("change", (e) => {
    settings.autoPlay = e.target.checked;
    saveSettings();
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
        if (idx > 0 && !isConfirmed) {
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
    } else if (key === "r") {
      e.preventDefault();
      handleRefresh(false);
    }
  });
}

// --- Bootstrap ---
document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  generateSequence({ forceModulate: true });
  initInstrument();
});
