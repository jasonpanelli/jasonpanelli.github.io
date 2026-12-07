// ============================================================
// Vocal Training Lab — 8 Written Vocal Goals
// Uses Tone.js Salamander Piano + shared/pitch-engine.js (YIN)
// ============================================================

(function () {
  "use strict";

  const PE = window.PitchEngine;
  const SETTINGS_KEY = "vocalTrainerSettings_v1";
  const GOALS_KEY = "vocalTrainerGoals_v1";

  const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11, 12];
  const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10, 12];
  const SOLFEGE_MAJOR = ["do", "re", "mi", "fa", "so", "la", "ti", "↑do"];
  const SOLFEGE_MINOR = ["do", "re", "me", "fa", "so", "le", "te", "↑do"];

  const SCALE_ROOTS = [55, 56, 57, 58, 59, 60, 61, 62]; // G3 .. D4
  const VOWEL_PITCHES = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72]; // C4 .. C5
  const VOWEL_LABELS = ["ee", "eh", "ah", "oh", "oo"];

  const SCALE_PRESETS = {
    "maj-chord":  { goalId: "g1", title: "Major · Chord Ref (G3–D4)",   mode: "major", ref: "chord" },
    "maj-single": { goalId: "g2", title: "Major · Single Note (G3–D4)", mode: "major", ref: "single" },
    "min-chord":  { goalId: "g3", title: "Minor · Chord Ref (G3–D4)",   mode: "minor", ref: "chord" },
    "min-single": { goalId: "g4", title: "Minor · Single Note (G3–D4)", mode: "minor", ref: "single" }
  };

  const RUN_PRESETS = {
    "5-100": { goalId: "g6", title: "5-Note Runs · 100 BPM 8ths", pattern: [0, 2, 4, 5, 7, 5, 4, 2, 0], bpm: 100 },
    "5-110": { goalId: "g7", title: "5-Note Runs · 110 BPM 8ths", pattern: [0, 2, 4, 5, 7, 5, 4, 2, 0], bpm: 110 },
    "8-110": { goalId: "g8", title: "Full Octave · 110 BPM 8ths", pattern: [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0], bpm: 110 }
  };

  const ALL_GOALS_META = [
    { id: "g1", label: "1. 8-note Major scales (G3–D4) · Chord ref", targets: SCALE_ROOTS },
    { id: "g2", label: "2. 8-note Major scales (G3–D4) · Single note ref", targets: SCALE_ROOTS },
    { id: "g3", label: "3. 8-note Minor scales (G3–D4) · Chord ref", targets: SCALE_ROOTS },
    { id: "g4", label: "4. 8-note Minor scales (G3–D4) · Single note ref", targets: SCALE_ROOTS },
    { id: "g5", label: "5. 5-vowel morph without drift (C4–C5)", targets: VOWEL_PITCHES },
    { id: "g6", label: "6. 5-note Major runs · 100 BPM 8ths", targets: SCALE_ROOTS },
    { id: "g7", label: "7. 5-note Major runs · 110 BPM 8ths", targets: SCALE_ROOTS },
    { id: "g8", label: "8. Full octave runs · 110 BPM 8ths", targets: SCALE_ROOTS }
  ];

  // --- Settings & Goal Progress ---
  let settings = loadSettings();
  let goalProgress = loadGoalProgress();

  // --- Active Tab & Drill State ---
  let activeTab = "scales";
  let scalePresetKey = "maj-chord";
  let scaleRootIdx = 0; // G3
  let vowelPitchIdx = 0; // C4
  let vowelSecEach = 1.5;
  let runPresetKey = "5-100";
  let runRootIdx = 0; // G3
  let runBpm = 100;
  let runGuide = "chord"; // "chord" | "piano"

  // --- Audio & Recording ---
  let instrument = null;
  let clickSynth = null;
  let isAudioReady = false;
  const recorder = new PE.RawMicRecorder();
  let activeRecordingTab = null;
  let activeTimers = [];
  let replayAudioEl = null;

  // Stored last takes per tab
  let lastScaleTake = null;
  let lastVowelTake = null;
  let lastRunTake = null;

  // --- Storage ---
  function loadSettings() {
    try {
      const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {
        blindMode: p.blindMode !== undefined ? Boolean(p.blindMode) : true,
        toleranceCents: [20, 25, 35].includes(p.toleranceCents) ? p.toleranceCents : 25,
        bridgeLow: Number.isInteger(p.bridgeLow) ? p.bridgeLow : 64,  // E4
        bridgeHigh: Number.isInteger(p.bridgeHigh) ? p.bridgeHigh : 67, // G4
        latencyMs: Number.isFinite(p.latencyMs) ? p.latencyMs : 60
      };
    } catch {
      return { blindMode: true, toleranceCents: 25, bridgeLow: 64, bridgeHigh: 67, latencyMs: 60 };
    }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function loadGoalProgress() {
    try {
      const parsed = JSON.parse(localStorage.getItem(GOALS_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveGoalProgress() {
    try { localStorage.setItem(GOALS_KEY, JSON.stringify(goalProgress)); } catch {}
  }

  function markGoalKeyPassed(goalId, midi) {
    if (!goalProgress[goalId]) goalProgress[goalId] = [];
    if (!goalProgress[goalId].includes(midi)) {
      goalProgress[goalId].push(midi);
      saveGoalProgress();
    }
  }

  function isGoalKeyPassed(goalId, midi) {
    return Array.isArray(goalProgress[goalId]) && goalProgress[goalId].includes(midi);
  }

  function getKeyTier(goalId, midi) {
    const st = window.StudioState ? window.StudioState.loadState() : null;
    const saved = st?.vocal?.keyTiers?.[goalId]?.[String(midi)]?.tier || null;
    if (saved) return saved;
    return isGoalKeyPassed(goalId, midi) ? "silver" : null;
  }

  function hasVowelLock(midi) {
    const st = window.StudioState ? window.StudioState.loadState() : null;
    return Boolean(st?.vocal?.vowelLocks?.[String(midi)]);
  }

  function applyKeyDotTier(btn, goalId, midi, isVowel = false) {
    const tier = getKeyTier(goalId, midi);
    if (tier) btn.classList.add(`tier-${tier}`);
    const label = PE.midiToDisplayName(midi);
    if (isVowel && hasVowelLock(midi)) {
      btn.textContent = `${label} 🔒`;
    } else if (tier === "gold") {
      btn.textContent = `${label} ★`;
    } else {
      btn.textContent = label;
    }
  }

  // --- Tone.js Piano + Click Setup ---
  const SALAMANDER_URLS = {
    A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3",
    A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3",
    A4: "A4.mp3", C5: "C5.mp3", "D#5": "Ds5.mp3", "F#5": "Fs5.mp3",
    A5: "A5.mp3", C6: "C6.mp3"
  };

  function initAudio() {
    const badge = document.getElementById("audio-badge");
    if (typeof Tone === "undefined") {
      badge.textContent = "Audio Unavailable";
      return;
    }

    clickSynth = new Tone.MembraneSynth({
      pitchDecay: 0.01,
      octaves: 2,
      envelope: { attack: 0.001, decay: 0.07, sustain: 0, release: 0.03 }
    }).toDestination();
    clickSynth.volume.value = -6;

    let fallbackDone = false;
    const useFallback = () => {
      if (fallbackDone || isAudioReady) return;
      fallbackDone = true;
      instrument = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.015, decay: 0.2, sustain: 0.3, release: 0.8 }
      }).toDestination();
      instrument.volume.value = -5;
      onAudioReady("Synth Ready");
    };

    try {
      instrument = new Tone.Sampler({
        urls: SALAMANDER_URLS,
        baseUrl: "https://tonejs.github.io/audio/salamander/",
        onload: () => { if (!fallbackDone) onAudioReady("Piano Ready"); },
        onerror: () => useFallback()
      }).toDestination();
      instrument.volume.value = 3;
      setTimeout(() => { if (!isAudioReady) useFallback(); }, 8000);
    } catch {
      useFallback();
    }
  }

  function onAudioReady(label) {
    isAudioReady = true;
    const badge = document.getElementById("audio-badge");
    badge.textContent = label;
    badge.className = "badge badge-ready";
    ["scale-ref-btn", "scale-record-btn", "vowel-ref-btn", "vowel-record-btn", "run-demo-btn", "run-record-btn"]
      .forEach((id) => { document.getElementById(id).disabled = false; });
    setTimeout(() => badge.classList.add("hidden"), 2500);
  }

  async function ensureToneStarted() {
    if (typeof Tone !== "undefined" && Tone.context.state !== "running") {
      await Tone.start();
    }
  }

  function clearAllTimers() {
    activeTimers.forEach((t) => clearTimeout(t));
    activeTimers = [];
  }

  function stopReplayAudio() {
    if (replayAudioEl) {
      replayAudioEl.pause();
      replayAudioEl = null;
    }
  }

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

  function playChordOrNote(rootMidi, mode, refType, duration = "2n") {
    if (!isAudioReady || !instrument) return;
    if (refType === "single") {
      instrument.triggerAttackRelease(PE.midiToToneName(rootMidi), duration);
    } else {
      const third = mode === "minor" ? 3 : 4;
      const chord = [rootMidi - 12, rootMidi, rootMidi + third, rootMidi + 7].map(PE.midiToToneName);
      instrument.triggerAttackRelease(chord, duration, undefined, 0.72);
    }
  }

  function playWavBlob(wavBlob, rate = 1.0) {
    stopReplayAudio();
    const url = URL.createObjectURL(wavBlob);
    const audio = new Audio(url);
    audio.preservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.playbackRate = rate;
    audio.onended = () => URL.revokeObjectURL(url);
    replayAudioEl = audio;
    audio.play().catch(() => {});
    return audio;
  }

  // ============================================================
  // TAB 1: 8-NOTE SCALES (G3 -> D4)
  // ============================================================
  function getScaleTargetMidis() {
    const root = SCALE_ROOTS[scaleRootIdx];
    const preset = SCALE_PRESETS[scalePresetKey];
    const intervals = preset.mode === "minor" ? MINOR_INTERVALS : MAJOR_INTERVALS;
    return intervals.map((semi) => root + semi);
  }

  function renderScaleControls() {
    const root = SCALE_ROOTS[scaleRootIdx];
    const preset = SCALE_PRESETS[scalePresetKey];
    document.getElementById("scale-key-display").textContent = PE.midiToDisplayName(root);
    document.getElementById("scale-range-note").textContent =
      `${PE.midiToDisplayName(root)} → ${PE.midiToDisplayName(root + 12)} (${preset.mode}, ${preset.ref === "chord" ? "chord ref" : "single note"})`;

    document.querySelectorAll("#scale-preset-grid .preset-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.scalePreset === scalePresetKey);
    });

    const dots = document.getElementById("scale-key-dots");
    dots.innerHTML = "";
    SCALE_ROOTS.forEach((m, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "key-dot";
      if (idx === scaleRootIdx) btn.classList.add("is-current");
      applyKeyDotTier(btn, preset.goalId, m, false);
      btn.addEventListener("click", () => {
        scaleRootIdx = idx;
        renderScaleControls();
      });
      dots.appendChild(btn);
    });
  }

  async function toggleScaleRecord() {
    if (activeRecordingTab === "scales") {
      await finishScaleRecord();
      return;
    }
    if (activeRecordingTab) return;

    showMicError("");
    stopReplayAudio();
    clearAllTimers();
    await ensureToneStarted();

    const preset = SCALE_PRESETS[scalePresetKey];
    const root = SCALE_ROOTS[scaleRootIdx];
    const btn = document.getElementById("scale-record-btn");
    const liveBar = document.getElementById("scale-live-bar");
    const liveText = document.getElementById("scale-live-text");

    try {
      await recorder.requestPermission();
    } catch {
      showMicError("Microphone permission denied. Allow microphone access in your browser to record and score your voice.");
      return;
    }

    activeRecordingTab = "scales";
    btn.classList.add("is-recording");
    btn.textContent = "■ Stop & Score";
    liveBar.classList.remove("hidden");
    liveText.textContent = "Playing reference… then sing all 8 notes!";

    playChordOrNote(root, preset.mode, preset.ref, "2n");

    const startTimer = setTimeout(async () => {
      if (activeRecordingTab !== "scales") return;
      liveText.textContent = settings.blindMode
        ? "Recording (blind mode)… sing 1→8, then tap Stop."
        : "Listening…";

      await recorder.start({
        onLevel: (rms) => {
          const pct = Math.min(100, Math.round(rms * 520));
          document.getElementById("scale-mic-fill").style.width = `${pct}%`;
        },
        onLivePitch: settings.blindMode ? null : (res) => {
          if (res.midi !== null) {
            liveText.textContent = `Pitch: ${PE.midiToDisplayName(res.midi)}`;
          }
        }
      });
    }, 950);
    activeTimers.push(startTimer);
  }

  async function finishScaleRecord() {
    clearAllTimers();
    activeRecordingTab = null;

    const btn = document.getElementById("scale-record-btn");
    btn.classList.remove("is-recording");
    btn.textContent = "● Cue & Record";
    document.getElementById("scale-live-bar").classList.add("hidden");

    const rec = recorder.stop(0);
    if (!rec.audioBuffer || rec.durationSec < 0.4) {
      showMicError("Recording was too short. Sing the full 8-note scale before tapping Stop.");
      return;
    }

    const points = await PE.extractPitchContour(rec.audioBuffer, { hopMs: 20, smoothRadius: 2 });
    const targetMidis = getScaleTargetMidis();
    const score = PE.scoreFreeScale(points, targetMidis, {
      inTuneCents: settings.toleranceCents,
      closeCents: settings.toleranceCents + 20
    });

    const preset = SCALE_PRESETS[scalePresetKey];
    const root = SCALE_ROOTS[scaleRootIdx];
    const passed = score.ok && score.overallPct >= 85;
    if (passed) {
      markGoalKeyPassed(preset.goalId, root);
    }
    let drillRes = { isNewPB: false, tier: null };
    if (score.ok && window.StudioState) {
      drillRes = window.StudioState.recordVoiceDrill({
        goalId: preset.goalId,
        midi: root,
        noteLabel: PE.midiToDisplayName(root),
        drillName: preset.title,
        pct: score.overallPct,
        medianErr: score.medianAbsErr
      });
      if (window.StudioState.logSingTrialRaw) {
        const validCents = score.notes.map((n) => n.cents).filter((c) => typeof c === "number");
        const medBias = validCents.length > 0 ? Math.round(PE.median(validCents)) : null;
        const solfege = preset.mode === "minor" ? SOLFEGE_MINOR : SOLFEGE_MAJOR;
        window.StudioState.logSingTrialRaw({
          app: "vocal_scale",
          stageOrDrill: `${preset.goalId}_${scalePresetKey}`,
          rootNote: PE.midiToDisplayName(root),
          targetMidis,
          targetSolfege: solfege,
          inTunePct: score.overallPct,
          medianAbsErr: score.medianAbsErr,
          medianBias: medBias,
          noteErrorsCents: score.notes.map((n) => (n.cents === null ? "" : n.cents)),
          resultTier: drillRes.tier || (passed ? "pass" : "practice")
        });
      }
    }
    renderScaleControls();

    lastScaleTake = { rec, points, targetMidis, score, preset, root, drillRes };
    renderScaleResults();
  }

  function renderScaleResults() {
    if (!lastScaleTake) return;
    const { points, targetMidis, score, preset } = lastScaleTake;
    const card = document.getElementById("scale-results");
    card.classList.remove("hidden");

    const goodCount = score.notes.filter((n) => n.tier === "good").length;
    document.getElementById("scale-score-title").textContent = score.ok
      ? `${goodCount}/8 On Pitch (${score.overallPct}%)`
      : "No Singing Detected";
    document.getElementById("scale-score-sub").textContent = score.ok
      ? `Median error: ${score.medianAbsErr ?? "—"}¢ · Target ±${settings.toleranceCents}¢`
      : score.reason;

    const passBadge = document.getElementById("scale-pass-badge");
    passBadge.classList.toggle("hidden", !(score.ok && score.overallPct >= 85));

    // Per-note cents chips
    const solfege = preset.mode === "minor" ? SOLFEGE_MINOR : SOLFEGE_MAJOR;
    const chips = document.getElementById("scale-note-chips");
    chips.innerHTML = "";
    score.notes.forEach((n, idx) => {
      const chip = document.createElement("div");
      chip.className = `note-chip tier-${n.tier}`;
      const centsLabel = n.cents === null ? "—" : `${n.cents >= 0 ? "+" : ""}${n.cents}¢`;
      chip.innerHTML = `
        <span class="nc-name">${solfege[idx]}</span>
        <span class="nc-cents">${centsLabel}</span>
      `;
      chips.appendChild(chip);
    });

    drawScaleCanvas(document.getElementById("scale-canvas"), points, targetMidis, score.notes);
  }

  function drawScaleCanvas(canvas, points, targetMidis, scoredNotes) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const minMidi = Math.min(...targetMidis) - 2;
    const maxMidi = Math.max(...targetMidis) + 2;
    const maxT = Math.max(1, points.length > 0 ? points[points.length - 1].t : 1);
    const padL = 46, padR = 14, padT = 16, padB = 22;

    const xOf = (t) => padL + (t / maxT) * (W - padL - padR);
    const yOf = (m) => padT + ((maxMidi - m) / (maxMidi - minMidi)) * (H - padT - padB);

    // Bridge register band
    drawBridgeBand(ctx, W, padL, padR, yOf, minMidi, maxMidi);

    // Target scale lines
    ctx.font = "600 11px -apple-system, sans-serif";
    targetMidis.forEach((m) => {
      const y = yOf(m);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.fillText(PE.midiToDisplayName(m), 6, y + 4);
    });

    // Draw detected segment boxes
    scoredNotes.forEach((n) => {
      if (n.startTime === null || n.endTime === null) return;
      const y = yOf(n.targetMidi);
      const color = n.tier === "good"
        ? "rgba(16, 185, 129, 0.18)"
        : n.tier === "close"
        ? "rgba(245, 158, 11, 0.18)"
        : "rgba(244, 63, 94, 0.18)";
      ctx.fillStyle = color;
      ctx.fillRect(xOf(n.startTime), y - 7, Math.max(4, xOf(n.endTime) - xOf(n.startTime)), 14);
    });

    // Sung pitch contour
    drawPitchCurve(ctx, points, xOf, yOf, minMidi, maxMidi, "#38bdf8");
  }

  // ============================================================
  // TAB 2: 5-VOWEL MORPH (C4 -> C5)
  // ============================================================
  function renderVowelControls() {
    const midi = VOWEL_PITCHES[vowelPitchIdx];
    document.getElementById("vowel-key-display").textContent = PE.midiToDisplayName(midi);
    const totalSec = (vowelSecEach * 5).toFixed(1);
    document.getElementById("vowel-record-btn").textContent =
      activeRecordingTab === "vowels" ? "■ Stop Early" : `● Cue & Morph (${totalSec}s)`;

    document.querySelectorAll("#vowel-dur-control .mini-seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.vdur) === vowelSecEach);
    });

    const dots = document.getElementById("vowel-key-dots");
    dots.innerHTML = "";
    VOWEL_PITCHES.forEach((m, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "key-dot";
      if (idx === vowelPitchIdx) btn.classList.add("is-current");
      applyKeyDotTier(btn, "g5", m, true);
      btn.addEventListener("click", () => {
        vowelPitchIdx = idx;
        renderVowelControls();
      });
      dots.appendChild(btn);
    });
  }

  async function toggleVowelRecord() {
    if (activeRecordingTab === "vowels") {
      await finishVowelRecord();
      return;
    }
    if (activeRecordingTab) return;

    showMicError("");
    stopReplayAudio();
    clearAllTimers();
    await ensureToneStarted();

    try {
      await recorder.requestPermission();
    } catch {
      showMicError("Microphone permission denied.");
      return;
    }

    const targetMidi = VOWEL_PITCHES[vowelPitchIdx];
    activeRecordingTab = "vowels";
    const btn = document.getElementById("vowel-record-btn");
    btn.classList.add("is-recording");
    btn.textContent = "■ Stop Early";

    const liveBar = document.getElementById("vowel-live-bar");
    const liveText = document.getElementById("vowel-live-text");
    liveBar.classList.remove("hidden");
    liveText.textContent = `Listen to ${PE.midiToDisplayName(targetMidi)}… get ready on "ee"`;

    document.querySelectorAll("#vowel-cue-strip .vowel-pill").forEach((p) => {
      p.classList.remove("is-active", "is-done");
    });

    instrument.triggerAttackRelease(PE.midiToToneName(targetMidi), "2n");

    const cueDelayMs = 1150;
    const tStart = setTimeout(async () => {
      if (activeRecordingTab !== "vowels") return;
      await recorder.start({
        onLevel: (rms) => {
          document.getElementById("vowel-mic-fill").style.width = `${Math.min(100, Math.round(rms * 520))}%`;
        }
      });

      VOWEL_LABELS.forEach((v, idx) => {
        const tv = setTimeout(() => {
          if (activeRecordingTab !== "vowels") return;
          liveText.textContent = `Sing "${v}" — keep pitch locked on ${PE.midiToDisplayName(targetMidi)}`;
          document.querySelectorAll("#vowel-cue-strip .vowel-pill").forEach((p, pi) => {
            p.classList.toggle("is-active", pi === idx);
            p.classList.toggle("is-done", pi < idx);
          });
        }, idx * vowelSecEach * 1000);
        activeTimers.push(tv);
      });

      const tEnd = setTimeout(() => {
        if (activeRecordingTab === "vowels") finishVowelRecord();
      }, VOWEL_LABELS.length * vowelSecEach * 1000 + 180);
      activeTimers.push(tEnd);
    }, cueDelayMs);
    activeTimers.push(tStart);
  }

  async function finishVowelRecord() {
    clearAllTimers();
    activeRecordingTab = null;

    const btn = document.getElementById("vowel-record-btn");
    btn.classList.remove("is-recording");
    renderVowelControls();
    document.getElementById("vowel-live-bar").classList.add("hidden");
    document.querySelectorAll("#vowel-cue-strip .vowel-pill").forEach((p) => p.classList.remove("is-active"));

    const rec = recorder.stop(0);
    if (!rec.audioBuffer || rec.durationSec < 0.8) {
      showMicError("Recording was too short to analyze the 5-vowel morph.");
      return;
    }

    const targetMidi = VOWEL_PITCHES[vowelPitchIdx];
    const points = await PE.extractPitchContour(rec.audioBuffer, { hopMs: 20, smoothRadius: 2 });
    const voiced = points.filter((p) => (p.smoothMidi ?? p.midi) !== null);

    const ZONE = 15;
    const deviations = voiced.map((p) => ((p.smoothMidi ?? p.midi) - targetMidi) * 100);
    const inZoneCount = deviations.filter((c) => Math.abs(c) <= ZONE).length;
    const inZonePct = deviations.length > 0 ? Math.round((inZoneCount / deviations.length) * 100) : 0;
    const maxDev = deviations.length > 0 ? Math.round(Math.max(...deviations.map(Math.abs))) : null;

    // Start vs End drift
    const sliceLen = Math.max(1, Math.floor(deviations.length * 0.2));
    const startMed = PE.median(deviations.slice(0, sliceLen));
    const endMed = PE.median(deviations.slice(-sliceLen));
    const drift = startMed !== null && endMed !== null ? Math.round(endMed - startMed) : null;

    // Per-vowel average cents
    const perVowel = VOWEL_LABELS.map((label, idx) => {
      const t0 = idx * vowelSecEach + 0.12;
      const t1 = (idx + 1) * vowelSecEach - 0.12;
      const vPts = voiced.filter((p) => p.t >= t0 && p.t <= t1);
      if (vPts.length === 0) return { label, cents: null, tier: "missed" };
      const medC = Math.round(PE.median(vPts.map((p) => ((p.smoothMidi ?? p.midi) - targetMidi) * 100)));
      const absC = Math.abs(medC);
      const tier = absC <= ZONE ? "good" : absC <= 28 ? "close" : "off";
      return { label, cents: medC, tier };
    });

    const passed = deviations.length >= 25 && inZonePct >= 80 && maxDev <= 30;
    const zeroDriftLock = deviations.length >= 25 && inZonePct >= 90 && maxDev <= 20;
    if (passed) {
      markGoalKeyPassed("g5", targetMidi);
    }
    if (deviations.length >= 15 && window.StudioState) {
      window.StudioState.recordVoiceDrill({
        goalId: "g5",
        midi: targetMidi,
        noteLabel: PE.midiToDisplayName(targetMidi),
        drillName: "5-Vowel Morph",
        pct: inZonePct,
        medianErr: maxDev !== null ? Math.round(maxDev * 0.5) : null,
        zeroDriftLock
      });
      if (window.StudioState.logSingTrialRaw) {
        window.StudioState.logSingTrialRaw({
          app: "vocal_vowel",
          stageOrDrill: "5_vowel_morph",
          rootNote: PE.midiToDisplayName(targetMidi),
          targetMidis: [targetMidi],
          targetSolfege: VOWEL_LABELS,
          inTunePct: inZonePct,
          medianAbsErr: maxDev !== null ? Math.round(maxDev * 0.5) : null,
          medianBias: drift,
          noteErrorsCents: perVowel.map((v) => (v.cents === null ? "" : v.cents)),
          resultTier: zeroDriftLock ? "zero_drift" : (passed ? "pass" : "practice")
        });
      }
    }
    renderVowelControls();

    lastVowelTake = { rec, points, targetMidi, inZonePct, maxDev, drift, perVowel, passed, zeroDriftLock, secEach: vowelSecEach };
    renderVowelResults();
  }

  function renderVowelResults() {
    if (!lastVowelTake) return;
    const { points, targetMidi, inZonePct, maxDev, drift, perVowel, passed, secEach } = lastVowelTake;
    document.getElementById("vowel-results").classList.remove("hidden");

    document.getElementById("vowel-score-title").textContent = `${inZonePct}% In-Zone (±15¢)`;
    const driftStr = drift === null ? "—" : `${drift >= 0 ? "+" : ""}${drift}¢`;
    document.getElementById("vowel-score-sub").textContent =
      `Max dev: ${maxDev ?? "—"}¢ · Start→End drift: ${driftStr}`;
    document.getElementById("vowel-pass-badge").classList.toggle("hidden", !passed);

    const grid = document.getElementById("vowel-breakdown");
    grid.innerHTML = "";
    perVowel.forEach((v) => {
      const chip = document.createElement("div");
      chip.className = `note-chip tier-${v.tier}`;
      const cStr = v.cents === null ? "—" : `${v.cents >= 0 ? "+" : ""}${v.cents}¢`;
      chip.innerHTML = `<span class="nc-name">${v.label}</span><span class="nc-cents">${cStr}</span>`;
      grid.appendChild(chip);
    });

    drawVowelCanvas(document.getElementById("vowel-canvas"), points, targetMidi, secEach);
  }

  function drawVowelCanvas(canvas, points, targetMidi, secEach) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const totalT = secEach * 5;
    const padL = 48, padR = 14, padT = 18, padB = 24;
    const maxCents = 55;

    const xOf = (t) => padL + Math.min(1, t / totalT) * (W - padL - padR);
    const yOf = (cents) => {
      const clamped = Math.max(-maxCents, Math.min(maxCents, cents));
      return padT + ((maxCents - clamped) / (2 * maxCents)) * (H - padT - padB);
    };

    // Green ±15¢ stability zone
    ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
    ctx.fillRect(padL, yOf(15), W - padL - padR, yOf(-15) - yOf(15));

    // Reference lines
    ctx.font = "600 11px -apple-system, sans-serif";
    [-40, -15, 0, 15, 40].forEach((c) => {
      const y = yOf(c);
      ctx.strokeStyle = c === 0 ? "rgba(56, 189, 248, 0.55)" : "rgba(148, 163, 184, 0.2)";
      ctx.lineWidth = c === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.fillText(`${c > 0 ? "+" : ""}${c}¢`, 6, y + 4);
    });

    // Vowel dividers
    VOWEL_LABELS.forEach((v, idx) => {
      const x = xOf(idx * secEach);
      if (idx > 0) {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, H - padB);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(v, xOf((idx + 0.5) * secEach) - 8, H - 7);
    });

    // Plot cents trace color-coded by stability
    let prev = null;
    points.forEach((p) => {
      const m = p.smoothMidi ?? p.midi;
      if (m === null) { prev = null; return; }
      const cents = (m - targetMidi) * 100;
      const x = xOf(p.t);
      const y = yOf(cents);
      if (prev && p.t - prev.t < 0.12) {
        const absC = Math.abs(cents);
        ctx.strokeStyle = absC <= 15 ? "#10b981" : absC <= 30 ? "#f59e0b" : "#f43f5e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      prev = { x, y, t: p.t };
    });
  }

  // ============================================================
  // TAB 3: BRIDGE AGILITY RUNS (100 / 110 BPM Eighth Notes)
  // ============================================================
  function getRunTargetMidis() {
    const root = SCALE_ROOTS[runRootIdx];
    const preset = RUN_PRESETS[runPresetKey];
    return preset.pattern.map((semi) => root + semi);
  }

  function renderRunControls() {
    const root = SCALE_ROOTS[runRootIdx];
    const preset = RUN_PRESETS[runPresetKey];
    const patternStr = preset.pattern.length === 9 ? "1-2-3-4-5-4-3-2-1" : "1-2-3-4-5-6-7-8-7-6-5-4-3-2-1";
    document.getElementById("run-key-display").textContent = PE.midiToDisplayName(root);
    document.getElementById("bpm-display").textContent = String(runBpm);
    document.getElementById("run-pattern-sub").textContent = `${patternStr} · ${runBpm} BPM (8ths)`;

    document.querySelectorAll("#run-preset-grid .preset-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.runPreset === runPresetKey);
    });
    document.querySelectorAll("#run-guide-control .mini-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.guide === runGuide);
    });

    const dots = document.getElementById("run-key-dots");
    dots.innerHTML = "";
    SCALE_ROOTS.forEach((m, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "key-dot";
      if (idx === runRootIdx) btn.classList.add("is-current");
      applyKeyDotTier(btn, preset.goalId, m, false);
      btn.addEventListener("click", () => {
        runRootIdx = idx;
        renderRunControls();
      });
      dots.appendChild(btn);
    });
  }

  async function playRunDemo() {
    if (!isAudioReady || !instrument) return;
    clearAllTimers();
    await ensureToneStarted();

    const midis = getRunTargetMidis();
    const eighthMs = (60 / runBpm / 2) * 1000;
    midis.forEach((m, idx) => {
      const t = setTimeout(() => {
        instrument.triggerAttackRelease(PE.midiToToneName(m), "8n");
      }, idx * eighthMs);
      activeTimers.push(t);
    });
  }

  async function toggleRunRecord() {
    if (activeRecordingTab === "runs") {
      await finishRunRecord();
      return;
    }
    if (activeRecordingTab) return;

    showMicError("");
    stopReplayAudio();
    clearAllTimers();
    await ensureToneStarted();

    try {
      await recorder.requestPermission();
    } catch {
      showMicError("Microphone permission denied.");
      return;
    }

    const root = SCALE_ROOTS[runRootIdx];
    const targetMidis = getRunTargetMidis();
    const beatMs = (60 / runBpm) * 1000;
    const eighthMs = beatMs / 2;

    activeRecordingTab = "runs";
    const btn = document.getElementById("run-record-btn");
    btn.classList.add("is-recording");
    btn.textContent = "■ Stop";

    const liveBar = document.getElementById("run-live-bar");
    const liveText = document.getElementById("run-live-text");
    liveBar.classList.remove("hidden");
    liveText.textContent = "Starting chord…";

    // Play reference chord
    playChordOrNote(root, "major", "chord", "2n");

    // 4-beat count-in after chord
    const countInStartMs = 850;
    for (let b = 0; b < 4; b++) {
      const tb = setTimeout(() => {
        if (activeRecordingTab !== "runs") return;
        clickSynth.triggerAttackRelease(b === 0 ? "C5" : "G4", "32n");
        liveText.textContent = `Count-in: ${b + 1} / 4`;
      }, countInStartMs + b * beatMs);
      activeTimers.push(tb);
    }

    // Start recording exactly on beat 1 of the run
    const runStartMs = countInStartMs + 4 * beatMs;
    const tRun = setTimeout(async () => {
      if (activeRecordingTab !== "runs") return;
      liveText.textContent = "Sing the run!";

      await recorder.start({
        onLevel: (rms) => {
          document.getElementById("run-mic-fill").style.width = `${Math.min(100, Math.round(rms * 520))}%`;
        }
      });

      // Beat clicks + optional piano guide during the run
      const totalBeats = Math.ceil(targetMidis.length / 2);
      for (let b = 0; b < totalBeats; b++) {
        const tb = setTimeout(() => {
          if (activeRecordingTab !== "runs") return;
          clickSynth.triggerAttackRelease(b === 0 ? "C5" : "G4", "32n", undefined, 0.45);
        }, b * beatMs);
        activeTimers.push(tb);
      }

      if (runGuide === "piano") {
        targetMidis.forEach((m, idx) => {
          const tn = setTimeout(() => {
            if (activeRecordingTab !== "runs") return;
            instrument.triggerAttackRelease(PE.midiToToneName(m), "8n", undefined, 0.5);
          }, idx * eighthMs);
          activeTimers.push(tn);
        });
      }

      const tAutoStop = setTimeout(() => {
        if (activeRecordingTab === "runs") finishRunRecord();
      }, targetMidis.length * eighthMs + 380);
      activeTimers.push(tAutoStop);
    }, runStartMs);
    activeTimers.push(tRun);
  }

  async function finishRunRecord() {
    clearAllTimers();
    activeRecordingTab = null;

    const btn = document.getElementById("run-record-btn");
    btn.classList.remove("is-recording");
    btn.textContent = "● Count-In & Record";
    document.getElementById("run-live-bar").classList.add("hidden");

    const rec = recorder.stop(settings.latencyMs / 1000);
    if (!rec.audioBuffer || rec.durationSec < 0.4) {
      showMicError("Recording was too short to score the run.");
      return;
    }

    const targetMidis = getRunTargetMidis();
    const noteDurSec = 60 / runBpm / 2;
    const points = await PE.extractPitchContour(rec.audioBuffer, { hopMs: 15, smoothRadius: 1 });
    const preset = RUN_PRESETS[runPresetKey];
    const root = SCALE_ROOTS[runRootIdx];

    lastRunTake = { rec, points, targetMidis, noteDurSec, preset, root, bpm: runBpm, markedClean: false };
    renderRunResults();
  }

  function renderRunResults() {
    if (!lastRunTake) return;
    const { points, targetMidis, noteDurSec, preset, root, bpm, markedClean } = lastRunTake;
    document.getElementById("run-results").classList.remove("hidden");

    document.getElementById("run-score-title").textContent =
      `${PE.midiToDisplayName(root)} · ${preset.title} (${bpm} BPM)`;
    document.getElementById("run-score-sub").textContent =
      `Visual mirror (unscored) · Check steps in 0.5× slow-mo · Bridge ${PE.midiToDisplayName(settings.bridgeLow)}–${PE.midiToDisplayName(settings.bridgeHigh)} shaded`;

    const markBtn = document.getElementById("run-mark-clean-btn");
    if (markBtn) {
      markBtn.textContent = markedClean ? "✓ Marked Clean" : "✓ Mark Clean";
      markBtn.classList.toggle("btn-primary", markedClean);
      markBtn.classList.toggle("btn-secondary", !markedClean);
    }

    drawRunCanvas(document.getElementById("run-canvas"), points, targetMidis, noteDurSec);
  }

  function drawRunCanvas(canvas, points, targetMidis, noteDurSec) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const minMidi = Math.min(...targetMidis) - 2;
    const maxMidi = Math.max(...targetMidis) + 2;
    const totalT = Math.max(targetMidis.length * noteDurSec + 0.25, points.length > 0 ? points[points.length - 1].t + 0.1 : 2);
    const padL = 46, padR = 14, padT = 16, padB = 22;

    const xOf = (t) => padL + Math.min(1, t / totalT) * (W - padL - padR);
    const yOf = (m) => padT + ((maxMidi - m) / (maxMidi - minMidi)) * (H - padT - padB);

    drawBridgeBand(ctx, W, padL, padR, yOf, minMidi, maxMidi);

    // Subtle neutral target guide bars (unscored visual mirror — no rigid-grid red/green penalty)
    ctx.font = "600 10px -apple-system, sans-serif";
    targetMidis.forEach((midi, idx) => {
      const x0 = xOf(idx * noteDurSec);
      const x1 = xOf((idx + 1) * noteDurSec);
      ctx.strokeStyle = idx % 2 === 0 ? "rgba(148, 163, 184, 0.22)" : "rgba(148, 163, 184, 0.09)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, padT);
      ctx.lineTo(x0, H - padB);
      ctx.stroke();

      const y = yOf(midi);
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.36)";
      ctx.fillRect(x0 + 1, y - 7, Math.max(3, x1 - x0 - 2), 14);
      ctx.strokeRect(x0 + 1, y - 7, Math.max(3, x1 - x0 - 2), 14);
    });

    // Left note labels (min, mid, max)
    const uniqueMidis = [...new Set(targetMidis)].sort((a, b) => a - b);
    uniqueMidis.forEach((m, i) => {
      if (uniqueMidis.length > 6 && i % 2 === 1 && i !== uniqueMidis.length - 1) return;
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(PE.midiToDisplayName(m), 6, yOf(m) + 4);
    });

    drawPitchCurve(ctx, points, xOf, yOf, minMidi, maxMidi, "#38bdf8");
  }

  // --- Shared Canvas Helpers ---
  function drawBridgeBand(ctx, W, padL, padR, yOf, minMidi, maxMidi) {
    const low = Math.max(minMidi, settings.bridgeLow);
    const high = Math.min(maxMidi, settings.bridgeHigh);
    if (high <= low) return;
    const yTop = yOf(high);
    const yBot = yOf(low);
    ctx.fillStyle = "rgba(168, 85, 247, 0.13)";
    ctx.fillRect(padL, yTop, W - padL - padR, yBot - yTop);
    ctx.fillStyle = "rgba(216, 180, 254, 0.65)";
    ctx.font = "700 10px -apple-system, sans-serif";
    ctx.fillText("BRIDGE", W - padR - 46, yTop + 12);
  }

  function drawPitchCurve(ctx, points, xOf, yOf, minMidi, maxMidi, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    let prev = null;
    points.forEach((p) => {
      const m = p.smoothMidi ?? p.midi;
      if (m === null || m < minMidi - 1 || m > maxMidi + 1) { prev = null; return; }
      const x = xOf(p.t);
      const y = yOf(m);
      if (prev && p.t - prev.t < 0.1 && Math.abs(m - prev.m) < 5) {
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      prev = { x, y, t: p.t, m };
    });
  }

  // ============================================================
  // MODALS (Goals & Settings)
  // ============================================================
  function renderGoalsModal() {
    const body = document.getElementById("goals-list-body");
    body.innerHTML = "";
    ALL_GOALS_META.forEach((g) => {
      const passedCount = g.targets.filter((m) => isGoalKeyPassed(g.id, m)).length;
      const total = g.targets.length;
      const done = passedCount === total;
      const pct = Math.round((passedCount / total) * 100);

      const row = document.createElement("div");
      row.className = "goal-row";
      row.innerHTML = `
        <div class="goal-row-top">
          <span>${g.label}</span>
          <span class="goal-stat${done ? " is-done" : ""}">${passedCount}/${total}${done ? " ✓" : ""}</span>
        </div>
        <div class="progress-track"><div class="progress-fill${done ? " is-done" : ""}" style="width: ${pct}%"></div></div>
      `;
      body.appendChild(row);
    });
  }

  function renderSettingsModal() {
    document.getElementById("toggle-blind-mode").checked = settings.blindMode;
    document.getElementById("tol-val-label").textContent = `±${settings.toleranceCents}¢`;
    document.querySelectorAll("#tol-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.tol) === settings.toleranceCents);
    });

    const lowSel = document.getElementById("bridge-low-select");
    const highSel = document.getElementById("bridge-high-select");
    if (lowSel.options.length === 0) {
      for (let m = 55; m <= 76; m++) {
        const opt1 = new Option(PE.midiToDisplayName(m), String(m));
        const opt2 = new Option(PE.midiToDisplayName(m), String(m));
        lowSel.add(opt1);
        highSel.add(opt2);
      }
    }
    lowSel.value = String(settings.bridgeLow);
    highSel.value = String(settings.bridgeHigh);
    document.getElementById("bridge-val-label").textContent =
      `${PE.midiToDisplayName(settings.bridgeLow)} – ${PE.midiToDisplayName(settings.bridgeHigh)}`;

    document.getElementById("latency-slider").value = String(settings.latencyMs);
    document.getElementById("latency-val-label").textContent = `${settings.latencyMs} ms`;
  }

  // ============================================================
  // EVENTS & BOOTSTRAP
  // ============================================================
  function bindEvents() {
    // Tabs
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        if (activeRecordingTab) return;
        activeTab = tab.dataset.tab;
        document.querySelectorAll(".mode-tab").forEach((t) => {
          const active = t.dataset.tab === activeTab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.id === `tab-${activeTab}`);
        });
      });
    });

    // Scales controls
    document.querySelectorAll("#scale-preset-grid .preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        scalePresetKey = b.dataset.scalePreset;
        renderScaleControls();
      });
    });
    document.getElementById("scale-prev-btn").addEventListener("click", () => {
      scaleRootIdx = Math.max(0, scaleRootIdx - 1);
      renderScaleControls();
    });
    document.getElementById("scale-next-btn").addEventListener("click", () => {
      scaleRootIdx = Math.min(SCALE_ROOTS.length - 1, scaleRootIdx + 1);
      renderScaleControls();
    });
    document.getElementById("scale-ref-btn").addEventListener("click", async () => {
      await ensureToneStarted();
      const preset = SCALE_PRESETS[scalePresetKey];
      playChordOrNote(SCALE_ROOTS[scaleRootIdx], preset.mode, preset.ref, "2n");
    });
    document.getElementById("scale-record-btn").addEventListener("click", toggleScaleRecord);
    document.getElementById("scale-replay-btn").addEventListener("click", () => {
      if (lastScaleTake) playWavBlob(lastScaleTake.rec.wavBlob, 1.0);
    });
    document.getElementById("scale-replay-piano-btn").addEventListener("click", async () => {
      if (!lastScaleTake) return;
      await ensureToneStarted();
      clearAllTimers();
      playWavBlob(lastScaleTake.rec.wavBlob, 1.0);
      lastScaleTake.score.notes.forEach((n) => {
        if (n.startTime === null) return;
        const t = setTimeout(() => {
          instrument.triggerAttackRelease(PE.midiToToneName(n.targetMidi), "4n", undefined, 0.45);
        }, Math.max(0, n.startTime * 1000));
        activeTimers.push(t);
      });
    });
    document.getElementById("scale-demo-btn").addEventListener("click", async () => {
      await ensureToneStarted();
      clearAllTimers();
      getScaleTargetMidis().forEach((m, idx) => {
        const t = setTimeout(() => {
          instrument.triggerAttackRelease(PE.midiToToneName(m), "4n");
        }, idx * 420);
        activeTimers.push(t);
      });
    });

    // Vowels controls
    document.getElementById("vowel-prev-btn").addEventListener("click", () => {
      vowelPitchIdx = Math.max(0, vowelPitchIdx - 1);
      renderVowelControls();
    });
    document.getElementById("vowel-next-btn").addEventListener("click", () => {
      vowelPitchIdx = Math.min(VOWEL_PITCHES.length - 1, vowelPitchIdx + 1);
      renderVowelControls();
    });
    document.querySelectorAll("#vowel-dur-control .mini-seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        vowelSecEach = Number(b.dataset.vdur);
        renderVowelControls();
      });
    });
    document.getElementById("vowel-ref-btn").addEventListener("click", async () => {
      await ensureToneStarted();
      instrument.triggerAttackRelease(PE.midiToToneName(VOWEL_PITCHES[vowelPitchIdx]), "2n");
    });
    document.getElementById("vowel-record-btn").addEventListener("click", toggleVowelRecord);
    document.getElementById("vowel-replay-btn").addEventListener("click", () => {
      if (lastVowelTake) playWavBlob(lastVowelTake.rec.wavBlob, 1.0);
    });
    document.getElementById("vowel-replay-drone-btn").addEventListener("click", async () => {
      if (!lastVowelTake) return;
      await ensureToneStarted();
      playWavBlob(lastVowelTake.rec.wavBlob, 1.0);
      instrument.triggerAttackRelease(PE.midiToToneName(lastVowelTake.targetMidi), "1m", undefined, 0.35);
    });

    // Runs controls
    document.querySelectorAll("#run-preset-grid .preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        runPresetKey = b.dataset.runPreset;
        runBpm = RUN_PRESETS[runPresetKey].bpm;
        renderRunControls();
      });
    });
    document.getElementById("run-prev-btn").addEventListener("click", () => {
      runRootIdx = Math.max(0, runRootIdx - 1);
      renderRunControls();
    });
    document.getElementById("run-next-btn").addEventListener("click", () => {
      runRootIdx = Math.min(SCALE_ROOTS.length - 1, runRootIdx + 1);
      renderRunControls();
    });
    document.getElementById("bpm-down-btn").addEventListener("click", () => {
      runBpm = Math.max(60, runBpm - 5);
      renderRunControls();
    });
    document.getElementById("bpm-up-btn").addEventListener("click", () => {
      runBpm = Math.min(140, runBpm + 5);
      renderRunControls();
    });
    document.querySelectorAll("#run-guide-control .mini-seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        runGuide = b.dataset.guide;
        renderRunControls();
      });
    });
    document.getElementById("run-demo-btn").addEventListener("click", playRunDemo);
    document.getElementById("run-record-btn").addEventListener("click", toggleRunRecord);
    document.getElementById("run-replay-btn").addEventListener("click", () => {
      if (lastRunTake) playWavBlob(lastRunTake.rec.wavBlob, 1.0);
    });
    document.getElementById("run-slowmo-btn").addEventListener("click", () => {
      if (lastRunTake) playWavBlob(lastRunTake.rec.wavBlob, 0.5);
    });
    document.getElementById("run-replay-guide-btn").addEventListener("click", playRunDemo);
    document.getElementById("run-mark-clean-btn").addEventListener("click", () => {
      if (!lastRunTake || lastRunTake.markedClean) return;
      lastRunTake.markedClean = true;
      markGoalKeyPassed(lastRunTake.preset.goalId, lastRunTake.root);
      if (window.StudioState) {
        window.StudioState.recordVoiceDrill({
          goalId: lastRunTake.preset.goalId,
          midi: lastRunTake.root,
          noteLabel: PE.midiToDisplayName(lastRunTake.root),
          drillName: `${lastRunTake.preset.title} (${lastRunTake.bpm} BPM · Self-Checked)`,
          pct: 90,
          medianErr: null
        });
      }
      renderRunControls();
      renderRunResults();
    });

    // Modals
    document.getElementById("open-goals-btn").addEventListener("click", () => {
      renderGoalsModal();
      document.getElementById("goals-backdrop").classList.remove("hidden");
    });
    document.getElementById("close-goals-btn").addEventListener("click", () => {
      document.getElementById("goals-backdrop").classList.add("hidden");
    });
    document.getElementById("goals-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) document.getElementById("goals-backdrop").classList.add("hidden");
    });

    document.getElementById("open-settings-btn").addEventListener("click", () => {
      renderSettingsModal();
      document.getElementById("settings-backdrop").classList.remove("hidden");
    });
    const closeSettings = () => document.getElementById("settings-backdrop").classList.add("hidden");
    document.getElementById("close-settings-btn").addEventListener("click", closeSettings);
    document.getElementById("done-settings-btn").addEventListener("click", closeSettings);
    document.getElementById("settings-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeSettings();
    });

    document.getElementById("toggle-blind-mode").addEventListener("change", (e) => {
      settings.blindMode = e.target.checked;
      saveSettings();
    });
    document.querySelectorAll("#tol-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        settings.toleranceCents = Number(b.dataset.tol);
        saveSettings();
        renderSettingsModal();
      });
    });
    document.getElementById("bridge-low-select").addEventListener("change", (e) => {
      settings.bridgeLow = Number(e.target.value);
      if (settings.bridgeHigh < settings.bridgeLow) settings.bridgeHigh = settings.bridgeLow;
      saveSettings();
      renderSettingsModal();
    });
    document.getElementById("bridge-high-select").addEventListener("change", (e) => {
      settings.bridgeHigh = Number(e.target.value);
      if (settings.bridgeLow > settings.bridgeHigh) settings.bridgeLow = settings.bridgeHigh;
      saveSettings();
      renderSettingsModal();
    });
    document.getElementById("latency-slider").addEventListener("input", (e) => {
      settings.latencyMs = Number(e.target.value);
      document.getElementById("latency-val-label").textContent = `${settings.latencyMs} ms`;
      saveSettings();
    });
    document.getElementById("reset-goals-btn").addEventListener("click", () => {
      goalProgress = {};
      saveGoalProgress();
      renderScaleControls();
      renderVowelControls();
      renderRunControls();
      renderGoalsModal();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    renderScaleControls();
    renderVowelControls();
    renderRunControls();
    initAudio();
  });
})();
