// ============================================================
// Sight-Singing Solfege — 13-Stage Vocal Companion to Solfege Trainer
// Uses monotonic free-tempo DP alignment (PitchEngine.scoreFreeScale)
// so timing latency never penalizes clean singing.
// ============================================================

(function () {
  "use strict";

  const PE = window.PitchEngine;
  const GOAL_TRIALS = 200;
  const GOAL_ACCURACY = 85;
  const SETTINGS_KEY = "sightSingSettings_v1";
  const PROGRESS_KEY = "sightSingProgress_v1";
  const ECHO_PROGRESS_KEY = "delayedEchoProgress_v1";

  const SOLFEGE_NAMES = ["do", "ra", "re", "me", "mi", "fa", "se", "so", "le", "la", "te", "ti"];
  const NOTE_NAMES_DISPLAY = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
  const TONE_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const DISTANT_MODULATION_JUMPS = [3, 4, 6, 8, 9];

  const VOICE_RANGES = {
    bass:     { label: "Bass E2–C4",     min: 40, max: 60 },
    baritone: { label: "Baritone A2–E4", min: 45, max: 64 },
    tenor:    { label: "Tenor C3–G4",    min: 48, max: 67 },
    alto:     { label: "Alto F3–C5",     min: 53, max: 72 },
    soprano:  { label: "Soprano C4–G5",  min: 60, max: 79 }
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

  const MAJOR_DEGREES = [0, 2, 4, 5, 7, 9, 11];
  const BORROWED_DEGREES = [0, 2, 3, 4, 5, 7, 8, 9, 10, 11];
  const ALL_12_DEGREES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  const STAGES = [
    { id: "stage-1",  num: 1,  phase: "Phase 1 · 2-Note Foundations",          name: "2-Note Major Scale",         description: "Major scale notes only (do to high do)",                 length: 2, offsets: [0, 2, 4, 5, 7, 9, 11, 12] },
    { id: "stage-2",  num: 2,  phase: "Phase 1 · 2-Note Foundations",          name: "2-Note Chromatic (All 12)",  description: "All 12 chromatic notes (do to high do)",                 length: 2, offsets: buildOffsets(ALL_12_DEGREES, 0, 12) },
    { id: "stage-3",  num: 3,  phase: "Phase 2 · 3-Note Diatonic (Above Do)",  name: "3-Note Major Triad",         description: "do, mi, so (above do only)",                             length: 3, offsets: [0, 4, 7] },
    { id: "stage-4",  num: 4,  phase: "Phase 2 · 3-Note Diatonic (Above Do)",  name: "3-Note Major Pentatonic",    description: "do, re, mi, so, la (above do only)",                     length: 3, offsets: [0, 2, 4, 7, 9] },
    { id: "stage-5",  num: 5,  phase: "Phase 2 · 3-Note Diatonic (Above Do)",  name: "3-Note Tetrachord + 5th",    description: "do, re, mi, fa, so (above do only)",                     length: 3, offsets: [0, 2, 4, 5, 7] },
    { id: "stage-6",  num: 6,  phase: "Phase 2 · 3-Note Diatonic (Above Do)",  name: "3-Note Full Upper Octave",   description: "do, re, mi, fa, so, la, ti, high do",                    length: 3, offsets: [0, 2, 4, 5, 7, 9, 11, 12] },
    { id: "stage-7",  num: 7,  phase: "Phase 3 · 3-Note Below the Root",       name: "3-Note Dominant Anchor",     description: "low so, low ti, do, re, mi",                             length: 3, offsets: [-5, -1, 0, 2, 4] },
    { id: "stage-8",  num: 8,  phase: "Phase 3 · 3-Note Below the Root",       name: "3-Note Below & Above Do",    description: "Full diatonic range (low so to high do)",                length: 3, offsets: buildOffsets(MAJOR_DEGREES, -5, 12) },
    { id: "stage-9",  num: 9,  phase: "Phase 4 · 3-Note Chromatic",            name: "3-Note Borrowed Minor",      description: "Diatonic + me (♭3), le (♭6), te (♭7) in range",          length: 3, offsets: buildOffsets(BORROWED_DEGREES, -12, 12) },
    { id: "stage-10", num: 10, phase: "Phase 4 · 3-Note Chromatic",            name: "3-Note All 12 Chromatic",    description: "All 12 notes (adds ra ♭2 & se ♭5) in range",             length: 3, offsets: buildOffsets(ALL_12_DEGREES, -12, 12) },
    { id: "stage-11", num: 11, phase: "Phase 5 · 4-Note Goal",                 name: "4-Note Full Diatonic",       description: "Major scale notes within your vocal range",              length: 4, offsets: buildOffsets(MAJOR_DEGREES, -12, 12) },
    { id: "stage-12", num: 12, phase: "Phase 5 · 4-Note Goal",                 name: "4-Note Borrowed Minor",      description: "Diatonic + me (♭3), le (♭6), te (♭7) in range",          length: 4, offsets: buildOffsets(BORROWED_DEGREES, -12, 12) },
    { id: "stage-13", num: 13, phase: "Phase 5 · 4-Note Goal",                 name: "4-Note All 12 Chromatic",    description: "All 12 chromatic notes within your vocal range",         length: 4, offsets: buildOffsets(ALL_12_DEGREES, -12, 12) }
  ];

  const DEFAULT_SETTINGS = {
    mode: "sight",         // "sight" | "echo"
    echoDelaySec: 5,       // 3 | 5 | 8
    activeStageId: "stage-1",
    voiceRange: "tenor",
    toleranceCents: 25,
    cadenceFreq: "auto",   // "auto" | "every" | "keychange" | "manual"
    keyMode: "every5",     // "every5" | "every10" | "every1" | "fixed"
    blindMode: true,
    autoPlay: true
  };

  let settings = loadSettings();
  let sightProgressMap = loadProgressKey(PROGRESS_KEY);
  let echoProgressMap = loadProgressKey(ECHO_PROGRESS_KEY);

  // Audio (Tone.js Salamander Piano + Synth fallback)
  const SALAMANDER_URLS = {
    A1: "A1.mp3", C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3",
    A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3",
    A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3",
    A4: "A4.mp3", C5: "C5.mp3", "D#5": "Ds5.mp3", "F#5": "Fs5.mp3"
  };

  let instrument = null;
  let isAudioReady = false;
  let activeTimeouts = [];
  let playbackGen = 0;

  // Mic & playback
  const recorder = new PE.RawMicRecorder();
  let isRecording = false;
  let echoPhase = "idle"; // "idle" | "listening" | "holding" | "recording"
  let echoTimers = [];
  let echoRaf = null;
  let playbackAudioCtx = null;
  let activeVoiceSrc = null;

  // Current Sequence State
  let currentKeyPc = null;
  let currentRootMidi = null;
  let trialsInKey = 1;
  let justModulated = true;
  let sequenceOffsets = [];
  let sequenceMidis = [];
  let lastTake = null; // { rec, points, score, isPerfect }
  let currentCombo = 0;

  // --- Storage ---
  function loadSettings() {
    let urlMode = null;
    try {
      const m = new URLSearchParams(window.location.search).get("mode");
      if (m === "echo" || m === "sight") urlMode = m;
    } catch {}
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS, mode: urlMode || DEFAULT_SETTINGS.mode };
      const p = JSON.parse(raw);
      return {
        mode: urlMode || (p.mode === "echo" ? "echo" : "sight"),
        echoDelaySec: [3, 5, 8].includes(Number(p.echoDelaySec)) ? Number(p.echoDelaySec) : 5,
        activeStageId: STAGES.some((s) => s.id === p.activeStageId) ? p.activeStageId : "stage-1",
        voiceRange: VOICE_RANGES[p.voiceRange] ? p.voiceRange : "tenor",
        toleranceCents: [20, 25, 35].includes(Number(p.toleranceCents)) ? Number(p.toleranceCents) : 25,
        cadenceFreq: ["auto", "every", "keychange", "manual"].includes(p.cadenceFreq) ? p.cadenceFreq : "auto",
        keyMode: ["every5", "every10", "every1", "fixed"].includes(p.keyMode) ? p.keyMode : "every5",
        blindMode: p.blindMode !== undefined ? Boolean(p.blindMode) : true,
        autoPlay: p.autoPlay !== undefined ? Boolean(p.autoPlay) : true
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function loadProgressKey(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function getActiveProgressMap() {
    return settings.mode === "echo" ? echoProgressMap : sightProgressMap;
  }

  function saveProgress() {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(sightProgressMap));
      localStorage.setItem(ECHO_PROGRESS_KEY, JSON.stringify(echoProgressMap));
    } catch {}
  }

  function getStageProgress(stageId) {
    const map = getActiveProgressMap();
    if (!map[stageId]) {
      map[stageId] = { trials: [], totalTrials: 0, mastered: false, offsetStats: {} };
    }
    const rec = map[stageId];
    if (!Array.isArray(rec.trials)) rec.trials = [];
    if (!rec.offsetStats) rec.offsetStats = {};
    return rec;
  }

  function getActiveStage() {
    return STAGES.find((s) => s.id === settings.activeStageId) || STAGES[0];
  }

  function getRangeBounds() {
    return VOICE_RANGES[settings.voiceRange] || VOICE_RANGES.tenor;
  }

  function getBlockSize() {
    if (settings.keyMode === "every10") return 10;
    if (settings.keyMode === "every1") return 1;
    if (settings.keyMode === "fixed") return Infinity;
    return 5;
  }

  // --- Piano Engine ---
  function midiToToneNote(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return `${TONE_NOTE_NAMES[pc]}${oct}`;
  }

  function initInstrument() {
    const badge = document.getElementById("audio-badge");
    if (typeof Tone === "undefined") {
      badge.textContent = "Audio Unavailable";
      return;
    }

    let settled = false;
    const fallbackTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "triangle" },
          envelope: { attack: 0.015, decay: 0.25, sustain: 0.25, release: 0.9 }
        }).toDestination();
        markAudioReady("Synth Ready");
      }
    }, 5500);

    try {
      const sampler = new Tone.Sampler({
        urls: SALAMANDER_URLS,
        release: 1.1,
        baseUrl: "https://tonejs.github.io/audio/salamander/",
        onload: () => {
          if (settled) return;
          settled = true;
          clearTimeout(fallbackTimer);
          instrument = sampler;
          markAudioReady("Piano Ready");
        },
        onerror: () => {
          if (settled) return;
          settled = true;
          clearTimeout(fallbackTimer);
          instrument = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: "triangle" }
          }).toDestination();
          markAudioReady("Synth Ready");
        }
      }).toDestination();
    } catch {
      clearTimeout(fallbackTimer);
      instrument = new Tone.PolySynth(Tone.Synth).toDestination();
      markAudioReady("Synth Ready");
    }
  }

  function markAudioReady(label) {
    isAudioReady = true;
    const badge = document.getElementById("audio-badge");
    badge.textContent = label;
    badge.className = "badge badge-ready";
    document.getElementById("play-root-btn").disabled = false;
    document.getElementById("play-cadence-btn").disabled = false;
    document.getElementById("refresh-btn").disabled = false;
    setTimeout(() => {
      if (badge.classList.contains("badge-ready")) badge.classList.add("hidden");
    }, 2400);
  }

  function stopPlayback() {
    playbackGen++;
    activeTimeouts.forEach((t) => clearTimeout(t));
    activeTimeouts = [];
    if (activeVoiceSrc) {
      try { activeVoiceSrc.stop(); } catch {}
      activeVoiceSrc = null;
    }
    document.getElementById("play-root-btn")?.classList.remove("playing");
    document.getElementById("play-cadence-btn")?.classList.remove("playing");
  }

  async function ensureToneStarted() {
    if (typeof Tone !== "undefined" && Tone.context.state !== "running") {
      await Tone.start();
    }
  }

  function buildCadenceChords(rootMidi, type) {
    const I = [rootMidi - 12, rootMidi, rootMidi + 4, rootMidi + 7];
    const IV = [rootMidi - 7, rootMidi, rootMidi + 5, rootMidi + 9];
    const V = [rootMidi - 5, rootMidi - 1, rootMidi + 2, rootMidi + 7];
    if (type === "tonic") return [{ notes: I, duration: "2n", delayMs: 0 }];
    return [
      { notes: I, duration: "4n", delayMs: 0 },
      { notes: IV, duration: "4n", delayMs: 400 },
      { notes: V, duration: "4n", delayMs: 800 },
      { notes: I, duration: "2n", delayMs: 1200 }
    ];
  }

  async function playRootNoteOnly() {
    if (!isAudioReady || !instrument || currentRootMidi === null) return;
    stopPlayback();
    await ensureToneStarted();
    const gen = playbackGen;
    const btn = document.getElementById("play-root-btn");
    btn.classList.add("playing");
    instrument.triggerAttackRelease(midiToToneNote(currentRootMidi), "2n", undefined, 0.85);
    const t = setTimeout(() => {
      if (gen === playbackGen) btn.classList.remove("playing");
    }, 750);
    activeTimeouts.push(t);
  }

  async function playCadenceAndRoot(type = "full") {
    if (!isAudioReady || !instrument || currentRootMidi === null) return;
    stopPlayback();
    await ensureToneStarted();
    const gen = playbackGen;
    const btn = document.getElementById("play-cadence-btn");
    btn.classList.add("playing");

    const chords = buildCadenceChords(currentRootMidi, type);
    chords.forEach((c) => {
      const t = setTimeout(() => {
        if (gen !== playbackGen) return;
        instrument.triggerAttackRelease(c.notes.map(midiToToneNote), c.duration, undefined, 0.65);
      }, c.delayMs);
      activeTimeouts.push(t);
    });

    const rootDelay = type === "tonic" ? 720 : 1850;
    const tRoot = setTimeout(() => {
      if (gen !== playbackGen) return;
      instrument.triggerAttackRelease(midiToToneNote(currentRootMidi), "2n", undefined, 0.9);
    }, rootDelay);
    const tEnd = setTimeout(() => {
      if (gen === playbackGen) btn.classList.remove("playing");
    }, rootDelay + 750);
    activeTimeouts.push(tRoot, tEnd);
  }

  async function playReferenceForNewPrompt() {
    if (!isAudioReady || !instrument || currentRootMidi === null) return;
    const rec = getStageProgress(settings.activeStageId);
    const n = rec.trials.length;
    if (settings.cadenceFreq === "manual") {
      await playRootNoteOnly();
      return;
    }
    if (settings.cadenceFreq === "every") {
      await playCadenceAndRoot("full");
      return;
    }
    if (settings.cadenceFreq === "keychange") {
      if (justModulated) await playCadenceAndRoot("full");
      else await playRootNoteOnly();
      return;
    }
    // Auto-fade: 1-50 full on every; 51-150 full on key change; 151+ tonic I on key change
    if (n < 50) {
      await playCadenceAndRoot("full");
    } else if (n < 150) {
      if (justModulated) await playCadenceAndRoot("full");
      else await playRootNoteOnly();
    } else {
      if (justModulated) await playCadenceAndRoot("tonic");
      else await playRootNoteOnly();
    }
  }

  async function playTruePianoSequence() {
    if (!isAudioReady || !instrument || sequenceMidis.length === 0) return;
    stopPlayback();
    await ensureToneStarted();
    const gen = playbackGen;
    sequenceMidis.forEach((midi, idx) => {
      const t = setTimeout(() => {
        if (gen !== playbackGen) return;
        instrument.triggerAttackRelease(midiToToneNote(midi), "2n", undefined, 0.85);
      }, idx * 620);
      activeTimeouts.push(t);
    });
  }

  function playUserTake() {
    if (!lastTake || !lastTake.rec || !lastTake.rec.audioBuffer) return;
    stopPlayback();
    if (!playbackAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      playbackAudioCtx = new Ctx();
    }
    if (playbackAudioCtx.state === "suspended") playbackAudioCtx.resume();
    const src = playbackAudioCtx.createBufferSource();
    src.buffer = lastTake.rec.audioBuffer;
    src.connect(playbackAudioCtx.destination);
    src.start();
    activeVoiceSrc = src;
  }

  // --- Sequence & Key Generator (Always Inside Singable Voice Range) ---
  function pickSingableRootForKey(keyPc, offsets) {
    const range = getRangeBounds();
    const candidates = [];
    for (let m = range.min; m <= range.max; m++) {
      if (((m % 12) + 12) % 12 !== keyPc) continue;
      const validCount = offsets.filter((o) => m + o >= range.min && m + o <= range.max).length;
      if (validCount >= 3) {
        candidates.push({ midi: m, validCount });
      }
    }
    if (candidates.length === 0) {
      // Fallback: pick root closest to center of vocal range
      const mid = Math.round((range.min + range.max) / 2);
      for (let d = 0; d <= 12; d++) {
        for (const cand of [mid + d, mid - d]) {
          if (cand >= range.min && cand <= range.max && ((cand % 12) + 12) % 12 === keyPc) {
            return cand;
          }
        }
      }
      return mid;
    }
    const maxValid = Math.max(...candidates.map((c) => c.validCount));
    const best = candidates.filter((c) => c.validCount >= maxValid - 1);
    return best[Math.floor(Math.random() * best.length)].midi;
  }

  function pickKeyAndRoot(stage, { forceModulate = false, advanceBlock = false } = {}) {
    const blockSize = getBlockSize();
    const range = getRangeBounds();
    const midKeyPc = ((Math.round((range.min + range.max) / 2) % 12) + 12) % 12;

    if (settings.keyMode === "fixed") {
      justModulated = currentKeyPc !== midKeyPc;
      currentKeyPc = midKeyPc;
      currentRootMidi = pickSingableRootForKey(currentKeyPc, stage.offsets);
      trialsInKey = 1;
      return;
    }

    let needNewKey = forceModulate || currentKeyPc === null || currentRootMidi === null;
    if (!needNewKey && advanceBlock) {
      if (trialsInKey >= blockSize) {
        needNewKey = true;
      } else {
        trialsInKey += 1;
        justModulated = false;
      }
    }

    if (needNewKey) {
      // Pick key that gives good coverage of stage offsets inside user's voice range
      const scoredPcs = [];
      for (let pc = 0; pc < 12; pc++) {
        const root = pickSingableRootForKey(pc, stage.offsets);
        const validCount = stage.offsets.filter((o) => root + o >= range.min && root + o <= range.max).length;
        scoredPcs.push({ pc, root, validCount });
      }
      const maxCov = Math.max(...scoredPcs.map((x) => x.validCount));
      const goodPcs = scoredPcs.filter((x) => x.validCount >= Math.max(3, maxCov - 2));

      let pool = goodPcs;
      if (currentKeyPc !== null) {
        const distant = goodPcs.filter((x) => DISTANT_MODULATION_JUMPS.includes(((x.pc - currentKeyPc) % 12 + 12) % 12));
        if (distant.length > 0) pool = distant;
        else {
          const diff = goodPcs.filter((x) => x.pc !== currentKeyPc);
          if (diff.length > 0) pool = diff;
        }
      }
      const picked = pool[Math.floor(Math.random() * pool.length)];
      currentKeyPc = picked.pc;
      currentRootMidi = picked.root;
      trialsInKey = 1;
      justModulated = true;
    }
  }

  function weightedPick(items, weightFn) {
    const weights = items.map((it) => Math.max(0.05, weightFn(it)));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  function formatOffsetSolfege(off, validOffsets) {
    const pc = ((off % 12) + 12) % 12;
    const name = SOLFEGE_NAMES[pc];
    const hasLower = validOffsets.some((o) => o < 0);
    if (off === 12) return `↑${name}`;
    if (off === -12) return `↓${name}`;
    if (off < 0) return `↓${name}`;
    if (off > 0 && hasLower && validOffsets.some((o) => o < 0 && ((o % 12) + 12) % 12 === pc)) {
      return `↑${name}`;
    }
    return name;
  }

  function cancelEchoFlow() {
    echoTimers.forEach((t) => clearTimeout(t));
    echoTimers = [];
    if (echoRaf) {
      cancelAnimationFrame(echoRaf);
      echoRaf = null;
    }
    echoPhase = "idle";
    const hb = document.getElementById("hold-banner");
    if (hb) hb.classList.add("hidden");
    if (!isRecording) {
      updatePrimaryActionButton();
    }
  }

  function updatePrimaryActionButton() {
    const singBtn = document.getElementById("sing-btn");
    if (!singBtn) return;
    singBtn.classList.remove("is-recording");
    if (isRecording) {
      singBtn.classList.add("is-recording");
      singBtn.textContent = "■ Stop & Score";
    } else if (echoPhase === "listening" || echoPhase === "holding") {
      singBtn.classList.add("is-recording");
      singBtn.textContent = "✕ Cancel Echo";
    } else if (settings.mode === "echo") {
      singBtn.textContent = `▶ Hear & Hold (${settings.echoDelaySec}s)`;
    } else {
      singBtn.textContent = "● Sing Sequence";
    }
  }

  function generatePrompt({ forceModulate = false, advanceBlock = false } = {}) {
    cancelEchoFlow();
    stopPlayback();
    const stage = getActiveStage();
    const range = getRangeBounds();
    pickKeyAndRoot(stage, { forceModulate, advanceBlock });

    const validOffsets = stage.offsets.filter((o) => currentRootMidi + o >= range.min && currentRootMidi + o <= range.max);
    const rec = getStageProgress(stage.id);

    const prevKey = sequenceOffsets.join(",");
    let chosen = [0];
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = [0];
      for (let i = 1; i < stage.length; i++) {
        const prev = cand[i - 1];
        const pool = validOffsets.filter((o) => o !== prev);
        const pickPool = pool.length > 0 ? pool : validOffsets;
        const picked = weightedPick(pickPool, (off) => {
          const st = rec.offsetStats[String(off)];
          if (!st || st.total < 3) return 1.15;
          const acc = st.correct / st.total;
          return acc < 0.8 ? 1.25 : 0.92;
        });
        cand.push(picked);
      }
      chosen = cand;
      if (cand.join(",") !== prevKey) break;
    }

    sequenceOffsets = chosen;
    sequenceMidis = chosen.map((o) => currentRootMidi + o);
    lastTake = null;

    showMicError("");
    document.getElementById("result-card").classList.add("hidden");
    document.getElementById("next-btn").classList.add("hidden");
    document.getElementById("sing-btn").classList.remove("hidden");
    renderAll();
  }

  // --- Recording & Scoring ---
  function showMicError(msg) {
    const el = document.getElementById("mic-error-banner");
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.classList.remove("hidden");
      el.textContent = msg;
    }
  }

  async function beginLiveRecording(promptMsg = null) {
    isRecording = true;
    if (settings.mode === "echo") echoPhase = "recording";
    updatePrimaryActionButton();

    const banner = document.getElementById("rec-banner");
    const statusText = document.getElementById("rec-status-text");
    banner.classList.remove("hidden");
    statusText.textContent = promptMsg || (
      settings.blindMode
        ? "Listening (blind mode)… sing each note cleanly at your own pace"
        : "Listening…"
    );

    await recorder.start({
      onLevel: (rms) => {
        document.getElementById("mic-meter-fill").style.width = `${Math.min(100, Math.round(rms * 520))}%`;
      },
      onLivePitch: settings.blindMode ? null : (res) => {
        if (res.midi !== null) {
          statusText.textContent = `Pitch: ${PE.midiToDisplayName(res.midi)}`;
        }
      }
    });
  }

  async function startDelayedEchoFlow() {
    if (!isAudioReady || !instrument || sequenceMidis.length === 0) {
      showMicError("Piano is still loading — give it a second and try again.");
      return;
    }
    showMicError("");
    cancelEchoFlow();
    stopPlayback();

    // Request mic permission upfront on user tap so auto-record works hands-free after silent hold!
    try {
      await recorder.requestPermission();
    } catch {
      showMicError("Microphone permission denied. Allow microphone access to sing.");
      return;
    }

    await ensureToneStarted();
    const gen = playbackGen;
    echoPhase = "listening";
    updatePrimaryActionButton();

    const holdBanner = document.getElementById("hold-banner");
    const holdStatus = document.getElementById("hold-status-text");
    const holdNum = document.getElementById("hold-countdown-num");
    const holdFill = document.getElementById("hold-bar-fill");
    holdBanner.classList.remove("hidden");
    holdBanner.classList.add("is-listening");
    holdStatus.textContent = "🎵 Listen carefully…";
    holdNum.textContent = "Listen";
    holdFill.style.width = "100%";

    let startDelayMs = 0;
    const rec = getStageProgress(settings.activeStageId);
    const shouldCadence =
      settings.cadenceFreq === "every" ||
      (settings.cadenceFreq === "keychange" && justModulated) ||
      (settings.cadenceFreq === "auto" && (rec.trials.length < 50 || justModulated));

    if (shouldCadence && settings.cadenceFreq !== "manual") {
      const cadType = settings.cadenceFreq === "auto" && rec.trials.length >= 150 ? "tonic" : "full";
      const chords = buildCadenceChords(currentRootMidi, cadType);
      chords.forEach((c) => {
        const t = setTimeout(() => {
          if (gen !== playbackGen || echoPhase !== "listening") return;
          instrument.triggerAttackRelease(c.notes.map(midiToToneNote), c.duration, undefined, 0.62);
        }, c.delayMs);
        activeTimeouts.push(t);
      });
      startDelayMs = cadType === "tonic" ? 780 : 1920;
    }

    const noteStepMs = 620;
    sequenceMidis.forEach((midi, idx) => {
      const t = setTimeout(() => {
        if (gen !== playbackGen || echoPhase !== "listening") return;
        instrument.triggerAttackRelease(midiToToneNote(midi), "2n", undefined, 0.88);
      }, startDelayMs + idx * noteStepMs);
      activeTimeouts.push(t);
    });

    const listenDoneMs = startDelayMs + sequenceMidis.length * noteStepMs + 220;
    const tHold = setTimeout(() => {
      if (gen !== playbackGen || echoPhase !== "listening") return;
      echoPhase = "holding";
      holdBanner.classList.remove("is-listening");
      holdStatus.textContent = "🧠 Hold silently in your inner ear…";

      const holdMs = settings.echoDelaySec * 1000;
      const holdStart = performance.now();

      const tickHold = () => {
        if (echoPhase !== "holding") return;
        const elapsed = performance.now() - holdStart;
        const remMs = Math.max(0, holdMs - elapsed);
        const remSec = Math.ceil(remMs / 1000);
        holdNum.textContent = `${remSec}s`;
        holdFill.style.width = `${Math.max(0, (remMs / holdMs) * 100).toFixed(1)}%`;

        if (remMs <= 0) {
          holdBanner.classList.add("hidden");
          beginLiveRecording("🎤 Sing it back now at your own pace!");
          return;
        }
        echoRaf = requestAnimationFrame(tickHold);
      };
      echoRaf = requestAnimationFrame(tickHold);
    }, listenDoneMs);
    echoTimers.push(tHold);
  }

  async function toggleSingRecord() {
    if (isRecording) {
      await finishSingRecord();
      return;
    }
    if (echoPhase === "listening" || echoPhase === "holding") {
      cancelEchoFlow();
      stopPlayback();
      return;
    }
    if (settings.mode === "echo") {
      await startDelayedEchoFlow();
      return;
    }

    showMicError("");
    stopPlayback();
    try {
      await recorder.requestPermission();
    } catch {
      showMicError("Microphone permission denied. Allow microphone access to sight-sing.");
      return;
    }

    await beginLiveRecording();
  }

  async function finishSingRecord() {
    isRecording = false;
    echoPhase = "idle";
    updatePrimaryActionButton();
    document.getElementById("rec-banner").classList.add("hidden");

    const rec = recorder.stop(0.05);
    if (!rec.audioBuffer || rec.durationSec < 0.35) {
      showMicError("Recording was too short — hold each note briefly and tap Stop & Score.");
      return;
    }

    const points = await PE.extractPitchContour(rec.audioBuffer, { hopMs: 20, smoothRadius: 2 });
    const score = PE.scoreFreeScale(points, sequenceMidis, {
      inTuneCents: settings.toleranceCents,
      closeCents: settings.toleranceCents + 20
    });

    if (!score.ok) {
      showMicError(score.reason || "Could not detect clear singing — try singing closer to the mic.");
      return;
    }

    const isPerfect = score.notes.every((n) => n.tier === "good");
    const stage = getActiveStage();
    const prog = getStageProgress(stage.id);

    // Update per-offset accuracy (for Notes 2..N, plus root do tracking)
    score.notes.forEach((n, idx) => {
      if (idx === 0) return;
      const offKey = String(sequenceOffsets[idx]);
      if (!prog.offsetStats[offKey]) prog.offsetStats[offKey] = { correct: 0, total: 0 };
      prog.offsetStats[offKey].total += 1;
      if (n.tier === "good") prog.offsetStats[offKey].correct += 1;
    });

    prog.trials.push(isPerfect);
    if (prog.trials.length > GOAL_TRIALS) prog.trials.shift();
    prog.totalTrials += 1;

    const rightInWin = prog.trials.filter(Boolean).length;
    const winPct = prog.trials.length > 0 ? (rightInWin / prog.trials.length) * 100 : 0;
    if (prog.trials.length >= GOAL_TRIALS && winPct >= GOAL_ACCURACY) {
      prog.mastered = true;
    }
    const earnedGoldCrown = prog.trials.length >= GOAL_TRIALS && winPct >= 92;
    saveProgress();

    if (isPerfect) {
      currentCombo += 1;
      if (navigator.vibrate) navigator.vibrate(14);
    } else {
      currentCombo = 0;
    }

    // Credit Studio Hub Echo Ring or Sight-Sing Ring directly
    if (window.StudioState && window.StudioState.recordSightSingTrial) {
      window.StudioState.recordSightSingTrial({
        mode: settings.mode,
        isPerfect,
        pct: score.overallPct,
        medianErr: score.medianAbsErr,
        combo: currentCombo,
        stageId: stage.id,
        stageLabel: `Stage ${stage.num}`,
        goldCrown: earnedGoldCrown
      });
    }
    if (window.StudioState && window.StudioState.logSingTrialRaw) {
      const validCents = score.notes.map((n) => n.cents).filter((c) => typeof c === "number");
      const medBias = validCents.length > 0 ? Math.round(PE.median(validCents)) : null;
      window.StudioState.logSingTrialRaw({
        app: settings.mode === "echo" ? "delayed_echo" : "sightsing",
        stageOrDrill: stage.id,
        echoDelaySec: settings.mode === "echo" ? settings.echoDelaySec : "",
        rootNote: PE.midiToDisplayName(currentRootMidi),
        targetMidis: sequenceMidis,
        targetSolfege: sequenceOffsets.map((o) => SOLFEGE_NAMES[((o % 12) + 12) % 12]),
        inTunePct: score.overallPct,
        medianAbsErr: score.medianAbsErr,
        medianBias: medBias,
        noteErrorsCents: score.notes.map((n) => (n.cents === null ? "" : n.cents)),
        resultTier: isPerfect ? "clean" : "miss"
      });
    }

    lastTake = { rec, points, score, isPerfect };
    document.getElementById("sing-btn").classList.add("hidden");
    document.getElementById("next-btn").classList.remove("hidden");
    renderAll();
    renderResultCard();
  }

  // --- Rendering ---
  function renderAll() {
    const stage = getActiveStage();
    const prog = getStageProgress(stage.id);
    const range = getRangeBounds();

    const keyModeLabels = { every5: "Key every 5", every10: "Key every 10", every1: "Key every Q", fixed: "Fixed key" };
    document.getElementById("config-summary-text").textContent =
      `${range.label} · ±${settings.toleranceCents}¢ · ${keyModeLabels[settings.keyMode]}`;

    const n = prog.trials.length;
    const right = prog.trials.filter(Boolean).length;
    const pct = n > 0 ? Math.round((right / n) * 100) : null;

    document.getElementById("stage-tag").textContent = `Stage ${stage.num}`;
    document.getElementById("stage-name").textContent = stage.name;
    document.getElementById("stage-mastered-pill").classList.toggle("hidden", !prog.mastered);
    document.getElementById("stage-progress-text").textContent =
      pct !== null ? `${n}/${GOAL_TRIALS} · ${pct}%` : `0/${GOAL_TRIALS}`;
    document.getElementById("stage-progress-fill").style.width = `${Math.min(100, (n / GOAL_TRIALS) * 100)}%`;

    // Combo & Ring Credit
    const comboPill = document.getElementById("combo-pill");
    if (currentCombo >= 2) {
      comboPill.classList.remove("hidden");
      comboPill.textContent = `🔥 ${currentCombo}×`;
    } else {
      comboPill.classList.add("hidden");
    }

    const ringPill = document.getElementById("ring-credit-pill");
    if (window.StudioState) {
      const snap = window.StudioState.getStudioSnapshot();
      const isEchoMode = settings.mode === "echo";
      const ring = isEchoMode ? snap.rings.echo : snap.rings.sight;
      const doneMark = ring.current >= ring.target ? " ✓" : "";
      ringPill.textContent = isEchoMode
        ? `🗣️ Echo Ring ${ring.current}/${ring.target}${doneMark}`
        : `🎼 Sight-Sing Ring ${ring.current}/${ring.target}${doneMark}`;
    }

    const keyName = currentKeyPc !== null ? NOTE_NAMES_DISPLAY[currentKeyPc] : "C";
    const rootDisp = currentRootMidi !== null ? PE.midiToDisplayName(currentRootMidi) : "C4";
    document.getElementById("key-meta-pill").textContent = `Key of ${keyName} (do = ${rootDisp})`;

    const isEcho = settings.mode === "echo";
    document.querySelectorAll(".mode-tab").forEach((t) => {
      const active = t.dataset.mode === settings.mode;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    document.getElementById("echo-delay-strip").classList.toggle("hidden", !isEcho);
    document.querySelectorAll("#echo-delay-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.delay) === settings.echoDelaySec);
    });
    document.getElementById("instruction-text").innerHTML = isEcho
      ? `Tap <strong>Hear &amp; Hold</strong>, internalize silently for ${settings.echoDelaySec}s, then sing it back:`
      : "Hear <strong>do</strong>, then sing these notes at your own pace:";

    updatePrimaryActionButton();

    const bs = getBlockSize();
    document.getElementById("block-meta-text").textContent =
      bs === Infinity ? "Fixed key" : `${justModulated ? "New key" : "Key"} (${trialsInKey}/${bs})`;

    renderPromptCards();
  }

  function renderPromptCards() {
    const grid = document.getElementById("prompt-grid");
    const stage = getActiveStage();
    const range = getRangeBounds();
    const validOffsets = stage.offsets.filter((o) => currentRootMidi + o >= range.min && currentRootMidi + o <= range.max);
    const hideEchoTarget = settings.mode === "echo" && !lastTake;

    grid.dataset.count = String(sequenceOffsets.length);
    grid.innerHTML = "";

    sequenceOffsets.forEach((off, idx) => {
      const card = document.createElement("div");
      const scoredNote = lastTake ? lastTake.score.notes[idx] : null;
      const isHiddenCard = hideEchoTarget && idx > 0;
      card.className = `prompt-card${idx === 0 ? " is-root" : ""}${isHiddenCard ? " is-hidden-echo" : ""}${scoredNote ? ` tier-${scoredNote.tier}` : ""}`;

      const solfLabel = isHiddenCard ? "?" : (idx === 0 ? "do" : formatOffsetSolfege(off, validOffsets));
      const targetDisp = PE.midiToDisplayName(sequenceMidis[idx]);

      let subHtml = `<span class="pc-sub">${idx === 0 ? `root · ${targetDisp}` : isHiddenCard ? "recall" : lastTake ? targetDisp : "sing"}</span>`;
      let centsHtml = "";
      if (scoredNote) {
        const cStr = scoredNote.cents === null
          ? "missed"
          : `${scoredNote.cents >= 0 ? "+" : ""}${scoredNote.cents}¢`;
        centsHtml = `<span class="pc-cents">${cStr}</span>`;
      }

      card.innerHTML = `
        <span class="pc-label">Note ${idx + 1}</span>
        <span class="pc-solfege">${solfLabel}</span>
        ${subHtml}
        ${centsHtml}
      `;
      grid.appendChild(card);
    });
  }

  function renderResultCard() {
    if (!lastTake) return;
    const { points, score, isPerfect } = lastTake;
    document.getElementById("result-card").classList.remove("hidden");

    const good = score.notes.filter((n) => n.tier === "good").length;
    document.getElementById("result-title").textContent = `${good}/${sequenceMidis.length} On Pitch (${score.overallPct}%)`;
    document.getElementById("result-sub").textContent =
      `Median error: ${score.medianAbsErr ?? "—"}¢ · Tolerance ±${settings.toleranceCents}¢`;

    const badge = document.getElementById("result-badge");
    badge.className = `result-badge ${isPerfect ? "is-pass" : "is-miss"}`;
    badge.textContent = isPerfect ? "✓ Clean" : "Keep tuning";

    drawPitchCanvas(document.getElementById("pitch-canvas"), points, score.notes);
  }

  function drawPitchCanvas(canvas, points, scoredNotes) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const voiced = points.filter((p) => (p.smoothMidi ?? p.midi) !== null);
    const allMidis = [...sequenceMidis, ...voiced.map((p) => p.smoothMidi ?? p.midi)];
    const minMidi = Math.floor(Math.min(...allMidis)) - 1.5;
    const maxMidi = Math.ceil(Math.max(...allMidis)) + 1.5;

    const tMin = voiced.length > 0 ? Math.max(0, voiced[0].t - 0.1) : 0;
    const tMax = voiced.length > 0 ? voiced[voiced.length - 1].t + 0.15 : 2;
    const spanT = Math.max(0.5, tMax - tMin);

    const padL = 48, padR = 14, padT = 14, padB = 18;
    const xOf = (t) => padL + ((t - tMin) / spanT) * (W - padL - padR);
    const yOf = (m) => padT + ((maxMidi - m) / Math.max(1, maxMidi - minMidi)) * (H - padT - padB);

    // Optional Bridge E4-G4 shading if inside viewport
    if (67 >= minMidi && 64 <= maxMidi) {
      const yTop = yOf(Math.min(maxMidi, 67));
      const yBot = yOf(Math.max(minMidi, 64));
      ctx.fillStyle = "rgba(192, 132, 252, 0.12)";
      ctx.fillRect(padL, yTop, W - padL - padR, Math.max(2, yBot - yTop));
    }

    // Target note shelves aligned to each note's detected free-tempo span
    ctx.font = "700 11px -apple-system, sans-serif";
    scoredNotes.forEach((n, idx) => {
      const y = yOf(n.targetMidi);
      const x0 = n.startTime !== null ? xOf(n.startTime) : padL + (idx / scoredNotes.length) * (W - padL - padR);
      const x1 = n.endTime !== null ? xOf(n.endTime) : padL + ((idx + 1) / scoredNotes.length) * (W - padL - padR);

      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      const bandH = Math.max(10, (settings.toleranceCents / 50) * ((H - padT - padB) / Math.max(1, maxMidi - minMidi)));
      ctx.fillStyle = n.tier === "good" ? "rgba(52,211,153,0.22)" : n.tier === "close" ? "rgba(251,191,36,0.22)" : "rgba(251,113,133,0.22)";
      ctx.strokeStyle = n.tier === "good" ? "#34d399" : n.tier === "close" ? "#fbbf24" : "#fb7185";
      ctx.lineWidth = 1.5;
      ctx.fillRect(x0, y - bandH / 2, Math.max(12, x1 - x0), bandH);
      ctx.strokeRect(x0, y - bandH / 2, Math.max(12, x1 - x0), bandH);

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(PE.midiToDisplayName(n.targetMidi), padL - 6, y);
    });

    // Sung pitch curve
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    let drawing = false;
    let prevT = -1;
    ctx.beginPath();
    points.forEach((p) => {
      const m = p.smoothMidi ?? p.midi;
      if (m === null) {
        drawing = false;
        return;
      }
      const x = xOf(p.t);
      const y = yOf(m);
      if (!drawing || p.t - prevT > 0.12) {
        ctx.moveTo(x, y);
        drawing = true;
      } else {
        ctx.lineTo(x, y);
      }
      prevT = p.t;
    });
    ctx.stroke();
  }

  // --- Modals ---
  function renderStagesModal() {
    const body = document.getElementById("stages-list-body");
    body.innerHTML = "";
    const phases = [...new Set(STAGES.map((s) => s.phase))];

    phases.forEach((ph) => {
      const grp = document.createElement("div");
      grp.className = "phase-group";
      const lbl = document.createElement("div");
      lbl.className = "phase-label";
      lbl.textContent = ph;
      grp.appendChild(lbl);

      STAGES.filter((s) => s.phase === ph).forEach((st) => {
        const prog = getStageProgress(st.id);
        const n = prog.trials.length;
        const pct = n > 0 ? Math.round((prog.trials.filter(Boolean).length / n) * 100) : null;
        const skipped = window.StudioState && window.StudioState.isSightSingStageSkipped
          ? window.StudioState.isSightSingStageSkipped(st.id, settings.mode)
          : false;

        const btn = document.createElement("div");
        btn.className = `stage-item${st.id === settings.activeStageId ? " is-current" : ""}${skipped ? " is-skipped" : ""}`;
        btn.setAttribute("role", "button");
        btn.tabIndex = 0;

        const statText = prog.mastered
          ? `★ ${pct}%`
          : skipped
          ? "⏭ Skipped"
          : pct !== null
          ? `${n}/${GOAL_TRIALS} · ${pct}%`
          : "Not started";

        btn.innerHTML = `
          <div class="stage-item-top">
            <span class="stage-item-title">Stage ${st.num}: ${st.name}</span>
            <span class="stage-item-stat${prog.mastered ? " is-mastered" : ""}">${statText}</span>
          </div>
          <div class="stage-item-bottom">
            <span class="stage-item-desc">${st.description}</span>
            ${!prog.mastered ? `<button type="button" class="stage-skip-btn" data-skip="${st.id}">${skipped ? "Unskip" : "Skip"}</button>` : ""}
          </div>
        `;

        btn.addEventListener("click", (e) => {
          const skipBtn = e.target.closest(".stage-skip-btn");
          if (skipBtn && window.StudioState && window.StudioState.toggleSightSingStageSkipped) {
            e.stopPropagation();
            window.StudioState.toggleSightSingStageSkipped(st.id, settings.mode);
            renderStagesModal();
            return;
          }
          settings.activeStageId = st.id;
          saveSettings();
          document.getElementById("stages-backdrop").classList.add("hidden");
          generatePrompt({ forceModulate: true });
          if (settings.autoPlay && isAudioReady) playReferenceForNewPrompt();
        });

        grp.appendChild(btn);
      });

      body.appendChild(grp);
    });
  }

  function renderStatsModal() {
    const stage = getActiveStage();
    const prog = getStageProgress(stage.id);
    const n = prog.trials.length;
    const right = prog.trials.filter(Boolean).length;
    const pct = n > 0 ? Math.round((right / n) * 100) : null;

    document.getElementById("stats-stage-subtitle").textContent = `Stage ${stage.num} · ${stage.name}`;

    document.getElementById("stats-overview-cards").innerHTML = `
      <div class="stat-card">
        <span class="stat-value">${n}/${GOAL_TRIALS}</span>
        <span class="stat-label">Rolling Block</span>
      </div>
      <div class="stat-card">
        <span class="stat-value${pct !== null && pct >= GOAL_ACCURACY ? " is-good" : ""}">${pct !== null ? `${pct}%` : "—"}</span>
        <span class="stat-label">Clean Rate</span>
      </div>
      <div class="stat-card">
        <span class="stat-value${prog.mastered ? " is-good" : ""}">${prog.mastered ? "Mastered" : `${GOAL_TRIALS - n} left`}</span>
        <span class="stat-label">Goal ≥85%</span>
      </div>
    `;

    const list = document.getElementById("weak-spots-list");
    list.innerHTML = "";
    const entries = Object.entries(prog.offsetStats || {})
      .map(([offKey, st]) => ({
        off: Number(offKey),
        label: formatOffsetSolfege(Number(offKey), stage.offsets),
        correct: st.correct || 0,
        total: st.total || 0,
        pct: st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0
      }))
      .filter((e) => e.total > 0)
      .sort((a, b) => a.pct - b.pct || b.total - a.total);

    if (entries.length === 0) {
      list.innerHTML = `<div class="empty-stats-msg">Sing a few sequences in this stage to see per-degree tuning accuracy.</div>`;
    } else {
      entries.forEach((e) => {
        const cls = e.pct < 70 ? "is-low" : e.pct < 85 ? "is-mid" : "is-high";
        const row = document.createElement("div");
        row.className = "weak-row";
        row.innerHTML = `
          <span class="weak-name">${e.label}</span>
          <div class="weak-bar-track"><div class="weak-bar-fill ${cls}" style="width:${e.pct}%"></div></div>
          <span class="weak-pct">${e.pct}% (${e.correct}/${e.total})</span>
        `;
        list.appendChild(row);
      });
    }
  }

  function renderSettingsModal() {
    document.getElementById("voice-range-select").value = settings.voiceRange;
    document.getElementById("voice-range-hint").textContent = getRangeBounds().label;
    document.getElementById("tol-hint").textContent = `±${settings.toleranceCents}¢`;
    document.querySelectorAll("#tol-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.tol) === settings.toleranceCents);
    });

    const cadLabels = { auto: "Auto-Fade", every: "Every Q", keychange: "Key Chg", manual: "Do Only" };
    document.getElementById("cadence-hint").textContent = cadLabels[settings.cadenceFreq];
    document.querySelectorAll("#cadence-freq-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.cadenceFreq === settings.cadenceFreq);
    });

    document.getElementById("key-mode-select").value = settings.keyMode;
    document.getElementById("toggle-blind-mode").checked = settings.blindMode;
    document.getElementById("toggle-autoplay").checked = settings.autoPlay;
  }

  function bindEvents() {
    // Mode Switcher (Sight-Sing | Delayed Echo)
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        if (isRecording || echoPhase !== "idle") return;
        const nextMode = tab.dataset.mode === "echo" ? "echo" : "sight";
        if (nextMode === settings.mode) return;
        settings.mode = nextMode;
        saveSettings();
        generatePrompt({ forceModulate: false });
      });
    });

    // Delayed Echo Silent Hold selector (3s | 5s | 8s)
    document.querySelectorAll("#echo-delay-control .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isRecording || echoPhase !== "idle") return;
        settings.echoDelaySec = Number(btn.dataset.delay);
        saveSettings();
        renderAll();
      });
    });

    document.getElementById("play-root-btn").addEventListener("click", playRootNoteOnly);
    document.getElementById("play-cadence-btn").addEventListener("click", () => playCadenceAndRoot("full"));
    document.getElementById("refresh-btn").addEventListener("click", () => {
      generatePrompt({ advanceBlock: Boolean(lastTake) });
      if (settings.mode === "sight" && settings.autoPlay && isAudioReady) playReferenceForNewPrompt();
    });

    document.getElementById("sing-btn").addEventListener("click", toggleSingRecord);
    document.getElementById("next-btn").addEventListener("click", () => {
      generatePrompt({ advanceBlock: true });
      if (settings.mode === "sight" && settings.autoPlay && isAudioReady) playReferenceForNewPrompt();
    });

    document.getElementById("play-take-btn").addEventListener("click", playUserTake);
    document.getElementById("play-true-btn").addEventListener("click", playTruePianoSequence);
    document.getElementById("retry-same-btn").addEventListener("click", () => {
      lastTake = null;
      document.getElementById("result-card").classList.add("hidden");
      document.getElementById("next-btn").classList.add("hidden");
      document.getElementById("sing-btn").classList.remove("hidden");
      renderPromptCards();
      updatePrimaryActionButton();
      if (settings.mode === "sight" && settings.autoPlay && isAudioReady) playRootNoteOnly();
    });

    // Modals
    const openStages = () => {
      renderStagesModal();
      document.getElementById("stages-backdrop").classList.remove("hidden");
    };
    document.getElementById("open-stages-btn").addEventListener("click", openStages);
    document.getElementById("stage-banner-btn").addEventListener("click", openStages);
    document.getElementById("close-stages-btn").addEventListener("click", () => {
      document.getElementById("stages-backdrop").classList.add("hidden");
    });
    document.getElementById("stages-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) e.currentTarget.classList.add("hidden");
    });

    document.getElementById("open-stats-btn").addEventListener("click", () => {
      renderStatsModal();
      document.getElementById("stats-backdrop").classList.remove("hidden");
    });
    const closeStats = () => document.getElementById("stats-backdrop").classList.add("hidden");
    document.getElementById("close-stats-btn").addEventListener("click", closeStats);
    document.getElementById("done-stats-btn").addEventListener("click", closeStats);
    document.getElementById("stats-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeStats();
    });
    document.getElementById("reset-stage-stats-btn").addEventListener("click", () => {
      delete getActiveProgressMap()[settings.activeStageId];
      saveProgress();
      renderAll();
      renderStatsModal();
    });

    const openSettings = () => {
      renderSettingsModal();
      document.getElementById("settings-backdrop").classList.remove("hidden");
    };
    document.getElementById("open-settings-btn").addEventListener("click", openSettings);
    document.getElementById("config-summary-btn").addEventListener("click", openSettings);
    const closeSettings = () => document.getElementById("settings-backdrop").classList.add("hidden");
    document.getElementById("close-settings-btn").addEventListener("click", closeSettings);
    document.getElementById("done-settings-btn").addEventListener("click", closeSettings);
    document.getElementById("settings-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeSettings();
    });
    document.getElementById("switch-stage-from-settings-btn").addEventListener("click", () => {
      closeSettings();
      openStages();
    });

    document.getElementById("voice-range-select").addEventListener("change", (e) => {
      settings.voiceRange = e.target.value;
      saveSettings();
      renderSettingsModal();
      generatePrompt({ forceModulate: true });
    });

    document.querySelectorAll("#tol-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        settings.toleranceCents = Number(b.dataset.tol);
        saveSettings();
        renderSettingsModal();
        renderAll();
      });
    });

    document.querySelectorAll("#cadence-freq-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        settings.cadenceFreq = b.dataset.cadenceFreq;
        saveSettings();
        renderSettingsModal();
      });
    });

    document.getElementById("key-mode-select").addEventListener("change", (e) => {
      settings.keyMode = e.target.value;
      saveSettings();
      renderSettingsModal();
      generatePrompt({ forceModulate: true });
    });

    document.getElementById("toggle-blind-mode").addEventListener("change", (e) => {
      settings.blindMode = e.target.checked;
      saveSettings();
    });

    document.getElementById("toggle-autoplay").addEventListener("change", (e) => {
      settings.autoPlay = e.target.checked;
      saveSettings();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    generatePrompt({ forceModulate: true });
    initInstrument();
  });
})();
