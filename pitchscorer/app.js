// ============================================================
// Song Pitch Scorer — Logic Pro Bounce Mode + Live Mic Loop Mode
// Uses shared/pitch-engine.js (YIN pitch extraction & scoring)
// ============================================================

(function () {
  "use strict";

  const PE = window.PitchEngine;
  const SETTINGS_KEY = "pitchScorerSettings_v1";
  const HISTORY_KEY = "pitchScorerHistory_v1";

  let settings = loadSettings();
  let takeHistory = loadHistory();

  // --- Audio & Analysis State ---
  let audioCtx = null;
  let activeMode = "bounce"; // "bounce" | "live"

  let refAudioBuffer = null;
  let refFileUrl = null;
  let refPoints = null;      // Array of { t, midi, smoothMidi }
  let refMidiNotes = [];     // Quantized MIDI-like note blocks: { startTime, endTime, midi, noteName }
  let refDuration = 0;
  let refName = "";

  let instAudioBuffer = null;
  let instFileUrl = null;
  let userAudioBuffer = null;
  let userPoints = null;
  let userName = "";
  let userStartOffsetSec = 0; // Non-zero when recording a loop section starting at t > 0
  let lastTakeMeta = { mode: "bounce", startSec: 0, endSec: null, speed: 1, refBlend: 0, echoHoldSec: "" };

  let currentScore = null;
  let lastStudioRes = null;     // { fullDelta, improvedPhrases, phraseMap }
  let selectedPhraseIdx = null; // null = full take, or index into currentScore.phrases
  let phraseSort = "time";      // "time" | "worst"

  // Playback / Recording
  const recorder = new PE.RawMicRecorder();
  let activePlaybackSources = [];
  let activeAudioElements = [];
  let isPlayingSelection = false;
  let isLoopPlaying = false;
  let playheadRaf = null;
  let isLiveRecording = false;
  let liveTimers = [];
  let liveSpeed = 1.0;
  let selectedSpeed = 1.0;
  let activeSectionId = null;
  let livePitchTrail = [];      // [{ t, midi, tier }] live sung overlay during recording
  let liveRecentMidis = [];     // 3-frame median smoother for crisp live trail
  let liveWallStartMs = 0;
  let livePlayStartSec = 0;
  let livePlaySpeed = 1.0;
  let liveCurrentSongSec = 0;
  let songEchoDelaySec = 3;     // 0 | 3 | 5
  let songEchoPhase = "idle";   // "idle" | "listening" | "holding" | "recording"
  let songEchoRaf = null;

  // --- Storage ---
  function loadSettings() {
    try {
      const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {
        inTuneCents: [20, 25, 35].includes(p.inTuneCents) ? p.inTuneCents : 25,
        timingMs: [80, 120, 180].includes(p.timingMs) ? p.timingMs : 120,
        bridgeLow: Number.isInteger(p.bridgeLow) ? p.bridgeLow : 64,
        bridgeHigh: Number.isInteger(p.bridgeHigh) ? p.bridgeHigh : 67,
        octaveFolded: Boolean(p.octaveFolded),
        vibratoSmooth: p.vibratoSmooth !== undefined ? Boolean(p.vibratoSmooth) : true,
        blindLive: p.blindLive !== undefined ? Boolean(p.blindLive) : false,
        latencyMs: Number.isFinite(p.latencyMs) ? p.latencyMs : 70
      };
    } catch {
      return {
        inTuneCents: 25,
        timingMs: 120,
        bridgeLow: 64,
        bridgeHigh: 67,
        octaveFolded: false,
        vibratoSmooth: true,
        blindLive: true,
        latencyMs: 70
      };
    }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function loadHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(takeHistory)); } catch {}
  }

  // --- Helpers ---
  function getAudioCtx() {
    if (!audioCtx || audioCtx.state === "closed") {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const mins = Math.floor(s / 60);
    const rem = Math.floor(s % 60);
    return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
  }

  function formatTimePrecise(sec) {
    const s = Math.max(0, sec);
    const mins = Math.floor(s / 60);
    const rem = (s % 60).toFixed(1).padStart(4, "0");
    return `${mins}:${rem}`;
  }

  function showError(msg) {
    const el = document.getElementById("error-banner");
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.classList.remove("hidden");
      el.textContent = msg;
    }
  }

  function stopPlayback() {
    activePlaybackSources.forEach((s) => {
      try { s.stop(); } catch {}
    });
    activePlaybackSources = [];
    activeAudioElements.forEach((el) => {
      try { el.pause(); } catch {}
    });
    activeAudioElements = [];
    liveTimers.forEach((t) => clearTimeout(t));
    liveTimers = [];
    if (playheadRaf) {
      cancelAnimationFrame(playheadRaf);
      playheadRaf = null;
    }
    if (songEchoRaf) {
      cancelAnimationFrame(songEchoRaf);
      songEchoRaf = null;
    }
    songEchoPhase = "idle";
    const echoBanner = document.getElementById("song-echo-banner");
    if (echoBanner) echoBanner.classList.add("hidden");
    const echoBtn = document.getElementById("song-echo-btn");
    if (echoBtn) {
      echoBtn.classList.remove("is-active");
      echoBtn.textContent = "🗣️ Echo Drill";
    }
    const ph = document.getElementById("timeline-playhead");
    if (ph) ph.classList.add("hidden");
    isPlayingSelection = false;
    isLoopPlaying = false;
    const playBtn = document.getElementById("play-window-btn");
    if (playBtn) playBtn.textContent = "▶ Play Selection";
    const prevBtn = document.getElementById("live-preview-btn");
    if (prevBtn) prevBtn.textContent = "▶ Play Loop";
    if (refPoints && refPoints.length > 0) {
      const { startSec } = getLiveLoopBounds();
      liveCurrentSongSec = startSec;
      renderLiveGuideCanvas(startSec);
    }
  }

  // --- File Decoding & Pitch Extraction ---
  async function decodeAudioFile(file) {
    const arrayBuf = await file.arrayBuffer();
    const ctx = getAudioCtx();
    return await ctx.decodeAudioData(arrayBuf.slice(0));
  }

  async function handleRefFile(file) {
    if (!file) return;
    showError("");
    stopPlayback();

    const drop = document.getElementById("ref-drop");
    const label = document.getElementById("ref-file-label");
    const meta = document.getElementById("ref-file-meta");
    const progWrap = document.getElementById("ref-progress-wrap");
    const progFill = document.getElementById("ref-progress-fill");
    const progPct = document.getElementById("ref-progress-pct");

    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!Array.isArray(data.points) || data.points.length === 0) {
          throw new Error("Invalid pitch JSON format.");
        }
        refAudioBuffer = null;
        refPoints = data.points;
        rebuildRefMidiNotes();
        refDuration = data.duration || data.points[data.points.length - 1].t;
        refName = data.name || file.name;
        drop.classList.add("is-loaded");
        label.textContent = `✓ ${refName} (Pitch JSON)`;
        meta.textContent = `${formatTime(refDuration)} · ${refMidiNotes.length} target MIDI notes`;
        document.getElementById("export-ref-btn").classList.remove("hidden");
      } else {
        progWrap.classList.remove("hidden");
        progFill.style.width = "5%";
        progPct.textContent = "Decoding…";

        refAudioBuffer = await decodeAudioFile(file);
        if (refFileUrl) URL.revokeObjectURL(refFileUrl);
        refFileUrl = URL.createObjectURL(file);
        refDuration = refAudioBuffer.duration;
        refName = file.name;

        refPoints = await PE.extractPitchContour(refAudioBuffer, {
          hopMs: 20,
          smoothRadius: 2,
          onProgress: (p) => {
            const pct = Math.round(p * 100);
            progFill.style.width = `${pct}%`;
            progPct.textContent = `${pct}%`;
          }
        });
        rebuildRefMidiNotes();

        progWrap.classList.add("hidden");
        drop.classList.add("is-loaded");
        label.textContent = `✓ ${file.name}`;
        meta.textContent = `${formatTime(refDuration)} · ${refMidiNotes.length} target MIDI notes (cached locally)`;
        document.getElementById("export-ref-btn").classList.remove("hidden");

        if (window.PitchAudioCache) {
          window.PitchAudioCache.saveTrack("ref", {
            name: file.name,
            blob: file,
            duration: refDuration,
            points: refPoints
          });
        }
      }

      // Auto-populate sensible Live Mode section window
      const endInput = document.getElementById("loop-end-input");
      if (Number(endInput.value) > refDuration || Number(endInput.value) === 15) {
        endInput.value = String(Math.min(15, Math.max(4, Math.floor(refDuration))));
      }
      updateSectionDurationLabel();
      renderSavedSections();
      updateLiveButtonsState();

      if (userPoints) {
        runScoring();
      }
    } catch (err) {
      progWrap.classList.add("hidden");
      showError(`Could not load reference file: ${err.message || err}`);
    }
  }

  async function handleUserFile(file) {
    if (!file) return;
    showError("");
    stopPlayback();

    const drop = document.getElementById("user-drop");
    const label = document.getElementById("user-file-label");
    const meta = document.getElementById("user-file-meta");
    const progWrap = document.getElementById("user-progress-wrap");
    const progFill = document.getElementById("user-progress-fill");
    const progPct = document.getElementById("user-progress-pct");

    try {
      progWrap.classList.remove("hidden");
      progFill.style.width = "5%";
      progPct.textContent = "Decoding…";

      userAudioBuffer = await decodeAudioFile(file);
      userName = file.name;
      userStartOffsetSec = 0;
      lastTakeMeta = {
        mode: "bounce",
        startSec: 0,
        endSec: userAudioBuffer.duration,
        speed: 1,
        refBlend: 0,
        echoHoldSec: ""
      };

      userPoints = await PE.extractPitchContour(userAudioBuffer, {
        hopMs: 20,
        smoothRadius: 2,
        onProgress: (p) => {
          const pct = Math.round(p * 100);
          progFill.style.width = `${pct}%`;
          progPct.textContent = `${pct}%`;
        }
      });

      progWrap.classList.add("hidden");
      drop.classList.add("is-loaded");
      label.textContent = `✓ ${file.name}`;
      meta.textContent = `${formatTime(userAudioBuffer.duration)} · analyzed`;

      if (refPoints) {
        selectedPhraseIdx = null;
        runScoring();
      } else {
        showError("Now load your Reference Vocal (Step 1) to score this take.");
      }
    } catch (err) {
      progWrap.classList.add("hidden");
      showError(`Could not decode vocal bounce: ${err.message || err}`);
    }
  }

  async function handleInstFile(file) {
    if (!file) return;
    showError("");
    try {
      instAudioBuffer = await decodeAudioFile(file);
      if (instFileUrl) URL.revokeObjectURL(instFileUrl);
      instFileUrl = URL.createObjectURL(file);
      const drop = document.getElementById("inst-drop");
      drop.classList.add("is-loaded");
      document.getElementById("inst-file-label").textContent = `✓ ${file.name}`;
      document.getElementById("inst-file-meta").textContent = `${formatTime(instAudioBuffer.duration)} (cached locally)`;
      document.getElementById("mix-inst-chk").checked = true;

      if (window.PitchAudioCache) {
        window.PitchAudioCache.saveTrack("inst", {
          name: file.name,
          blob: file,
          duration: instAudioBuffer.duration
        });
      }
      updateSectionDurationLabel();
      updateLiveButtonsState();
    } catch (err) {
      showError(`Could not decode instrumental file: ${err.message || err}`);
    }
  }

  function exportRefPitchJson() {
    if (!refPoints) return;
    const payload = {
      version: 1,
      name: refName,
      duration: refDuration,
      points: refPoints
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(refName || "reference").replace(/\.[^.]+$/, "")}_pitchmap.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function rebuildRefMidiNotes() {
    refMidiNotes = (refPoints && refPoints.length > 0 && PE.extractMidiNotesFromContour)
      ? PE.extractMidiNotesFromContour(refPoints, { useSmoothed: settings.vibratoSmooth })
      : [];
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  // --- Scoring ---
  function runScoring({ recordStudio = true } = {}) {
    if (!refPoints || !userPoints) return;
    if (refMidiNotes.length === 0) rebuildRefMidiNotes();

    // Slice quantized MIDI target notes to active window if this was a live loop recording
    let noteSlice = refMidiNotes;
    if (userStartOffsetSec > 0 && userAudioBuffer) {
      const endT = userStartOffsetSec + userAudioBuffer.duration + 0.25;
      noteSlice = refMidiNotes.filter((n) => n.endTime >= userStartOffsetSec - 0.15 && n.startTime <= endT);
    }

    if (noteSlice.length > 0 && PE.scoreAgainstMidiNotes) {
      currentScore = PE.scoreAgainstMidiNotes(noteSlice, userPoints, {
        inTuneCents: settings.inTuneCents,
        closeCents: settings.inTuneCents + 20,
        timingWindowSec: settings.timingMs / 1000,
        octaveFolded: settings.octaveFolded,
        useSmoothed: settings.vibratoSmooth
      });
    } else {
      let refSlice = refPoints;
      if (userStartOffsetSec > 0 && userAudioBuffer) {
        const endT = userStartOffsetSec + userAudioBuffer.duration + 0.25;
        refSlice = refPoints.filter((p) => p.t >= userStartOffsetSec - 0.15 && p.t <= endT);
      }
      currentScore = PE.scoreAgainstReference(refSlice, userPoints, {
        inTuneCents: settings.inTuneCents,
        closeCents: settings.inTuneCents + 20,
        timingWindowSec: settings.timingMs / 1000,
        octaveFolded: settings.octaveFolded,
        useSmoothed: settings.vibratoSmooth
      });
    }

    if (!currentScore || currentScore.scoredFrames === 0) {
      showError("No overlapping sung notes found between your take and the reference vocal. Check that both tracks start at the same bar (or adjust your Live Mode Start/End section).");
      return;
    }

    if (recordStudio && window.StudioState) {
      lastStudioRes = window.StudioState.recordSongScore({
        songName: refName || "Risk It All",
        fullPct: currentScore.inTunePct,
        medianErr: currentScore.medianAbsErr,
        phrases: currentScore.phrases,
        bridgeLow: settings.bridgeLow,
        bridgeHigh: settings.bridgeHigh,
        isFullTake: userStartOffsetSec === 0
      });
      if (window.StudioState.logSongTakeRaw) {
        window.StudioState.logSongTakeRaw({
          songName: refName || "Risk It All",
          mode: lastTakeMeta.mode,
          startSec: lastTakeMeta.startSec,
          endSec: lastTakeMeta.endSec,
          speed: lastTakeMeta.speed,
          refBlend: lastTakeMeta.refBlend,
          echoHoldSec: lastTakeMeta.echoHoldSec,
          inTunePct: currentScore.inTunePct,
          closeOrBetterPct: currentScore.closeOrBetterPct,
          medianAbsErr: currentScore.medianAbsErr,
          medianBias: currentScore.medianBias,
          evalNotes: currentScore.evaluatedNotes ?? "",
          skippedShort: currentScore.skippedShortNotes ?? "",
          slowScoops: currentScore.slowScoopCount ?? "",
          holdDrifts: currentScore.holdDriftCount ?? ""
        });
      }
    }

    showError("");
    document.getElementById("results-section").classList.remove("hidden");
    renderScorecard();
  }

  function renderScorecard() {
    if (!currentScore) return;
    const s = currentScore;

    const diagParts = [];
    if (s.skippedShortNotes > 0) diagParts.push(`${s.skippedShortNotes} short <160ms skipped`);
    if (s.slowScoopCount > 0) diagParts.push(`↗ ${s.slowScoopCount} slow scoop${s.slowScoopCount === 1 ? "" : "s"}`);
    if (s.holdDriftCount > 0) diagParts.push(`↘ ${s.holdDriftCount} hold drift${s.holdDriftCount === 1 ? "" : "s"}`);
    const diagSuffix = diagParts.length > 0 ? ` · ${diagParts.join(" · ")}` : "";

    document.getElementById("score-meta-line").textContent =
      `Note-core scoring (vibrato-centered) · ±${settings.inTuneCents}¢${diagSuffix}`;

    // Show +X% NEW PB! badge when beating previous best
    const pbBadge = document.getElementById("pb-delta-badge");
    if (lastStudioRes && lastStudioRes.fullDelta && lastStudioRes.fullDelta > 0) {
      pbBadge.textContent = `+${lastStudioRes.fullDelta}% NEW PB!`;
      pbBadge.classList.remove("hidden");
    } else if (lastStudioRes && lastStudioRes.improvedPhrases && lastStudioRes.improvedPhrases.length > 0) {
      const bestImp = lastStudioRes.improvedPhrases.sort((a, b) => b.delta - a.delta)[0];
      pbBadge.textContent = `Phrase ${bestImp.index} +${bestImp.delta}% PB!`;
      pbBadge.classList.remove("hidden");
    } else {
      pbBadge.classList.add("hidden");
    }

    const inTuneEl = document.getElementById("kpi-intune");
    inTuneEl.textContent = `${s.inTunePct}%`;
    inTuneEl.className = `kpi-value ${s.inTunePct >= 85 ? "is-good" : s.inTunePct >= 70 ? "is-mid" : "is-bad"}`;

    document.getElementById("kpi-close").textContent = `${s.closeOrBetterPct}%`;
    document.getElementById("kpi-mederr").textContent = s.medianAbsErr !== null ? `${s.medianAbsErr}¢` : "—";

    const biasEl = document.getElementById("kpi-bias");
    if (s.medianBias === null) {
      biasEl.textContent = "—";
    } else if (Math.abs(s.medianBias) <= 4) {
      biasEl.textContent = "Centered";
      biasEl.className = "kpi-value is-good";
    } else {
      biasEl.textContent = `${s.medianBias > 0 ? "+" : ""}${s.medianBias}¢ ${s.medianBias > 0 ? "sharp" : "flat"}`;
      biasEl.className = `kpi-value ${Math.abs(s.medianBias) <= 15 ? "is-mid" : "is-bad"}`;
    }

    renderHeatmap();
    renderPhrasesList();
    renderOverlayCanvas();
  }

  function renderHeatmap() {
    const wrap = document.getElementById("heatmap-wrap");
    const container = document.getElementById("phrase-heatmap");
    const summaryEl = document.getElementById("heatmap-summary");
    if (!currentScore || currentScore.phrases.length === 0) {
      wrap.classList.add("hidden");
      return;
    }

    const savedMap = window.StudioState ? window.StudioState.getSongPhraseMap(refName || "Risk It All") : {};
    wrap.classList.remove("hidden");
    container.innerHTML = "";

    let greenOrGold = 0;
    let goldCount = 0;

    currentScore.phrases.forEach((p, idx) => {
      const savedBest = savedMap[String(p.index)]?.bestPct;
      const pct = savedBest !== undefined ? Math.max(savedBest, p.inTunePct) : p.inTunePct;
      if (pct >= 85) greenOrGold++;
      if (pct >= 93) goldCount++;

      const tier = pct >= 93 ? "gold" : pct >= 85 ? "good" : pct >= 70 ? "mid" : "bad";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `hm-tile tier-${tier}${selectedPhraseIdx === idx ? " is-selected" : ""}`;
      btn.textContent = String(p.index);
      btn.title = `Phrase ${p.index}: Best ${pct}% (Tap to zoom)`;
      btn.addEventListener("click", () => {
        selectedPhraseIdx = selectedPhraseIdx === idx ? null : idx;
        renderHeatmap();
        renderPhrasesList();
        renderOverlayCanvas();
      });
      container.appendChild(btn);
    });

    summaryEl.textContent = `${greenOrGold}/${currentScore.phrases.length} Green${goldCount > 0 ? ` · ${goldCount} ★ Gold` : ""}`;
  }

  function getActiveWindowBounds() {
    if (!currentScore || currentScore.frameResults.length === 0) return { t0: 0, t1: 10 };
    if (selectedPhraseIdx !== null && currentScore.phrases[selectedPhraseIdx]) {
      const p = currentScore.phrases[selectedPhraseIdx];
      return { t0: Math.max(0, p.startTime - 0.35), t1: p.endTime + 0.35 };
    }
    const frames = currentScore.frameResults;
    return { t0: frames[0].t, t1: frames[frames.length - 1].t };
  }

  function renderOverlayCanvas() {
    if (!currentScore) return;
    const canvas = document.getElementById("overlay-canvas");
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const { t0, t1 } = getActiveWindowBounds();
    const visible = currentScore.frameResults.filter((f) => f.t >= t0 && f.t <= t1);
    const visibleNotes = Array.isArray(currentScore.scoredNotes)
      ? currentScore.scoredNotes.filter((n) => n.endTime >= t0 && n.startTime <= t1)
      : [];

    const titleEl = document.getElementById("overlay-title");
    const resetBtn = document.getElementById("reset-zoom-btn");
    if (selectedPhraseIdx !== null && currentScore.phrases[selectedPhraseIdx]) {
      const p = currentScore.phrases[selectedPhraseIdx];
      titleEl.textContent = `Pitch Overlay — Phrase ${p.index} (${formatTimePrecise(p.startTime)} – ${formatTimePrecise(p.endTime)})`;
      resetBtn.classList.remove("hidden");
    } else {
      titleEl.textContent = `Pitch Overlay — Full Window (${formatTime(t0)} – ${formatTime(t1)})`;
      resetBtn.classList.add("hidden");
    }

    // Auto-frame pitch bounds cleanly from target MIDI notes (eliminating stray sub-octave glitches!)
    const allMidis = [];
    if (visibleNotes.length > 0) {
      visibleNotes.forEach((n) => allMidis.push(n.midi));
      visible.forEach((f) => {
        if (f.userMidi !== null && f.refMidi !== null) {
          let dm = f.userMidi;
          if (settings.octaveFolded) dm += Math.round((f.refMidi - f.userMidi) / 12) * 12;
          if (Math.abs(dm - f.refMidi) <= 6) allMidis.push(dm);
        }
      });
    } else {
      visible.forEach((f) => {
        if (f.refMidi !== null) allMidis.push(f.refMidi);
        if (f.userMidi !== null) allMidis.push(f.userMidi);
      });
    }
    if (allMidis.length === 0) return;

    let minMidi = Math.floor(Math.min(...allMidis)) - 2;
    let maxMidi = Math.ceil(Math.max(...allMidis)) + 2;
    if (maxMidi - minMidi < 10) {
      const mid = (minMidi + maxMidi) / 2;
      minMidi = Math.floor(mid - 5);
      maxMidi = Math.ceil(mid + 5);
    }
    const spanT = Math.max(0.5, t1 - t0);
    const padL = 48, padR = 14, padT = 18, padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (t) => padL + ((t - t0) / spanT) * plotW;
    const yOf = (m) => padT + ((maxMidi - m) / Math.max(1, maxMidi - minMidi)) * plotH;

    // Bridge band shading
    const bLow = Math.max(minMidi, settings.bridgeLow);
    const bHigh = Math.min(maxMidi, settings.bridgeHigh);
    if (bHigh > bLow) {
      ctx.fillStyle = "rgba(168, 85, 247, 0.14)";
      ctx.fillRect(padL, yOf(bHigh), plotW, yOf(bLow) - yOf(bHigh));
      ctx.fillStyle = "rgba(216, 180, 254, 0.72)";
      ctx.font = "700 10px -apple-system, sans-serif";
      ctx.fillText("BRIDGE", W - padR - 46, yOf(bHigh) + 12);
    }

    // Horizontal semitone grid lines
    ctx.font = "600 10px -apple-system, sans-serif";
    const stepMidi = maxMidi - minMidi > 16 ? 2 : 1;
    for (let m = Math.ceil(minMidi); m <= Math.floor(maxMidi); m += stepMidi) {
      const y = yOf(m);
      ctx.strokeStyle = m % 12 === 0 ? "rgba(148, 163, 184, 0.25)" : "rgba(148, 163, 184, 0.09)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.fillText(PE.midiToDisplayName(m), 6, y + 3);
    }

    // Time ticks along bottom
    const tickStep = spanT <= 10 ? 1 : spanT <= 30 ? 5 : 15;
    for (let t = Math.ceil(t0 / tickStep) * tickStep; t <= t1; t += tickStep) {
      const x = xOf(t);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, H - padB);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(formatTime(t), x - 10, H - 8);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // 1) Clean MIDI-Quantized Target Note Boxes (height = ±inTuneCents tolerance!)
    const semitonePx = plotH / Math.max(1, maxMidi - minMidi);
    const boxH = Math.max(11, (settings.inTuneCents / 50) * semitonePx);

    if (visibleNotes.length > 0) {
      visibleNotes.forEach((n) => {
        const bx0 = xOf(n.startTime);
        const bx1 = xOf(n.endTime);
        const bw = Math.max(4, bx1 - bx0);
        const by = yOf(n.midi) - boxH / 2;

        // Short passing/ornament notes (<160ms): subtle dashed visual box, unscored!
        if (n.isPassingNote || n.tier === "unscored") {
          drawRoundedRect(ctx, bx0, by + 2, bw, Math.max(7, boxH - 4), 3);
          ctx.fillStyle = "rgba(148, 163, 184, 0.08)";
          ctx.fill();
          ctx.save();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
          return;
        }

        const fillCol = n.tier === "good"
          ? "rgba(16, 185, 129, 0.16)"
          : n.tier === "close"
          ? "rgba(245, 158, 11, 0.16)"
          : n.tier === "off"
          ? "rgba(244, 63, 94, 0.14)"
          : "rgba(148, 163, 184, 0.14)";
        const strokeCol = n.tier === "good"
          ? "rgba(52, 211, 153, 0.55)"
          : n.tier === "close"
          ? "rgba(251, 191, 36, 0.55)"
          : n.tier === "off"
          ? "rgba(251, 113, 133, 0.5)"
          : "rgba(226, 232, 240, 0.45)";

        drawRoundedRect(ctx, bx0, by, bw, boxH, 4);
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Crisp center pitch line inside box
        ctx.strokeStyle = "rgba(248, 250, 252, 0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx0 + 2, yOf(n.midi));
        ctx.lineTo(bx0 + bw - 2, yOf(n.midi));
        ctx.stroke();

        if (bw >= 24) {
          ctx.fillStyle = "rgba(241, 245, 249, 0.78)";
          ctx.font = "700 9px -apple-system, sans-serif";
          ctx.fillText(n.noteName, bx0 + 4, yOf(n.midi) + 3);
        }

        // Non-punishing micro-marker above box for slow scoop (↗) or hold drift (↘/↗)
        if (n.hasSlowScoop || n.hasHoldDrift) {
          ctx.font = "700 9px -apple-system, sans-serif";
          ctx.fillStyle = "#7dd3fc";
          const tag = n.hasSlowScoop ? "↗scoop" : `${n.driftCents < 0 ? "↘" : "↗"}${n.driftCents}¢`;
          ctx.fillText(tag, bx0 + 2, Math.max(padT + 9, by - 3));
        }
      });
    }

    // 2) Single Clean User Sung Pitch Line (visually gliding in/out of the MIDI boxes!)
    const plotPts = Array.isArray(currentScore.userPlotPoints)
      ? currentScore.userPlotPoints.filter((p) => p.t >= t0 && p.t <= t1)
      : visible.map((f) => ({ t: f.t, midi: f.userMidi, refMidi: f.refMidi, tier: f.tier }));

    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    let prevUser = null;
    plotPts.forEach((pt) => {
      if (pt.midi === null) { prevUser = null; return; }
      let displayMidi = pt.midi;
      if (settings.octaveFolded) {
        const refM = pt.refMidi !== undefined ? pt.refMidi : lookupRefMidiAt(pt.t);
        if (refM !== null) {
          displayMidi += Math.round((refM - pt.midi) / 12) * 12;
        }
      }
      if (displayMidi < minMidi - 2 || displayMidi > maxMidi + 2) {
        prevUser = null;
        return;
      }
      const x = xOf(pt.t);
      const y = yOf(displayMidi);
      const col = pt.tier === "good"
        ? "#10b981"
        : pt.tier === "close"
        ? "#f59e0b"
        : pt.tier === "off"
        ? "#f43f5e"
        : pt.tier === "edge"
        ? "rgba(125, 211, 252, 0.55)" // Soft cyan for onset scoops & release falls (unpenalized phrasing!)
        : "rgba(148, 163, 184, 0.32)"; // Smooth neutral transitions between note boxes

      if (prevUser && pt.t - prevUser.t < 0.09 && Math.abs(displayMidi - prevUser.m) < 6) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(prevUser.x, prevUser.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else if (pt.tier !== "gap") {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      prevUser = { x, y, t: pt.t, m: displayMidi };
    });

    ctx.restore();
  }

  function renderPhrasesList() {
    const list = document.getElementById("phrases-list");
    list.innerHTML = "";
    if (!currentScore || currentScore.phrases.length === 0) {
      list.innerHTML = `<div class="card-sub">No distinct phrases detected.</div>`;
      return;
    }

    const items = currentScore.phrases.map((p, idx) => ({ p, idx }));
    if (phraseSort === "worst") {
      items.sort((a, b) => a.p.inTunePct - b.p.inTunePct);
    }

    items.forEach(({ p, idx }) => {
      const crossesBridge = p.maxMidi >= settings.bridgeLow && p.minMidi <= settings.bridgeHigh;
      const scoreClass = p.inTunePct >= 85 ? "is-good" : p.inTunePct >= 70 ? "is-mid" : "is-bad";
      const biasStr = p.medianBias === null
        ? "No vocal overlap"
        : Math.abs(p.medianBias) <= 4
        ? "Centered"
        : `${p.medianBias > 0 ? "+" : ""}${p.medianBias}¢ ${p.medianBias > 0 ? "sharp" : "flat"}`;
      const worstStr = p.worstPoint
        ? ` · Worst: ${PE.midiToDisplayName(p.worstPoint.refMidi)} (${p.worstPoint.cents > 0 ? "+" : ""}${Math.round(p.worstPoint.cents)}¢)`
        : "";
      const styleNotes = [];
      if (p.slowScoopCount > 0) styleNotes.push(`↗ ${p.slowScoopCount} slow scoop`);
      if (p.worstDriftNote) {
        const d = p.worstDriftNote.driftCents;
        styleNotes.push(`${d < 0 ? "↘" : "↗"} ${p.worstDriftNote.noteName} ${d > 0 ? "+" : ""}${d}¢ drift`);
      }
      const styleStr = styleNotes.length > 0 ? ` · ${styleNotes.join(" · ")}` : "";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `phrase-row${selectedPhraseIdx === idx ? " is-selected" : ""}`;
      btn.innerHTML = `
        <div class="phrase-left">
          <div class="phrase-top-line">
            <span class="phrase-title">Phrase ${p.index}</span>
            <span class="phrase-time">${formatTimePrecise(p.startTime)} – ${formatTimePrecise(p.endTime)}</span>
            ${crossesBridge ? `<span class="bridge-tag">Bridge</span>` : ""}
          </div>
          <div class="phrase-sub">${PE.midiToDisplayName(p.minMidi)}–${PE.midiToDisplayName(p.maxMidi)} · ${biasStr}${worstStr}${styleStr}</div>
        </div>
        <span class="phrase-score ${scoreClass}">${p.inTunePct}%</span>
      `;
      btn.addEventListener("click", () => {
        selectedPhraseIdx = selectedPhraseIdx === idx ? null : idx;
        renderHeatmap();
        renderPhrasesList();
        renderOverlayCanvas();
      });
      list.appendChild(btn);
    });
  }

  // --- Playback Mixer for Selected Phrase / Take ---
  function togglePlaySelection() {
    if (isPlayingSelection) {
      stopPlayback();
      return;
    }

    const ctx = getAudioCtx();
    const { t0, t1 } = getActiveWindowBounds();
    const dur = Math.max(0.2, t1 - t0);

    const playRef = document.getElementById("mix-ref-chk").checked && refAudioBuffer;
    const playUser = document.getElementById("mix-user-chk").checked && userAudioBuffer;
    const playInst = document.getElementById("mix-inst-chk").checked && instAudioBuffer;

    if (!playRef && !playUser && !playInst) {
      showError("No audio buffer selected to play (import audio stems, or toggle Ref / Me / Inst).");
      return;
    }

    stopPlayback();
    isPlayingSelection = true;
    document.getElementById("play-window-btn").textContent = "■ Stop";

    const startTrack = (buf, offset, gainVal) => {
      if (!buf || offset >= buf.duration) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = gainVal;
      src.connect(gain);
      gain.connect(ctx.destination);
      const clampedOffset = Math.max(0, offset);
      const clampedDur = Math.min(dur, buf.duration - clampedOffset);
      if (clampedDur > 0.05) {
        src.start(0, clampedOffset, clampedDur);
        activePlaybackSources.push(src);
      }
    };

    if (playRef) startTrack(refAudioBuffer, t0, 0.72);
    if (playUser) startTrack(userAudioBuffer, t0 - userStartOffsetSec, 0.9);
    if (playInst) startTrack(instAudioBuffer, t0, 0.45);

    const endTimer = setTimeout(() => stopPlayback(), dur * 1000 + 120);
    liveTimers.push(endTimer);
  }

  // --- Live Mic Loop & Section Practice Mode ---
  function getTotalSongDuration() {
    return Math.max(
      refDuration || 0,
      instAudioBuffer ? instAudioBuffer.duration : 0,
      Number(document.getElementById("loop-end-input").value) || 15
    );
  }

  function updateLiveButtonsState() {
    const hasBacking = Boolean(instAudioBuffer || refAudioBuffer || instFileUrl || refFileUrl);
    const hasRefAudio = Boolean(refAudioBuffer || refFileUrl);
    document.getElementById("live-preview-btn").disabled = !hasBacking;
    document.getElementById("live-record-btn").disabled = !(hasBacking || refPoints);
    const echoBtn = document.getElementById("song-echo-btn");
    if (echoBtn) echoBtn.disabled = !hasRefAudio;
  }

  function updateSectionDurationLabel() {
    const s = Math.max(0, Number(document.getElementById("loop-start-input").value) || 0);
    const e = Math.max(s + 1, Number(document.getElementById("loop-end-input").value) || s + 10);
    const dur = e - s;
    document.getElementById("section-dur-label").textContent = `${formatTime(s)} → ${formatTime(e)} (${dur.toFixed(1)}s)`;

    const echoHint = document.getElementById("song-echo-hint");
    if (echoHint) {
      if (dur > 15) {
        echoHint.textContent = `Window is ${dur.toFixed(0)}s — Echo Drill works best on 4–12s phrases!`;
        echoHint.classList.add("is-long");
      } else {
        echoHint.textContent = "Hear Ref → Silent Hold → Sing w/ Instrumental Only (best on 4–12s phrases)";
        echoHint.classList.remove("is-long");
      }
    }

    const total = Math.max(1, getTotalSongDuration());
    const win = document.getElementById("timeline-window");
    if (win) {
      const leftPct = Math.min(100, (s / total) * 100);
      const widthPct = Math.max(2, Math.min(100 - leftPct, ((e - s) / total) * 100));
      win.style.left = `${leftPct}%`;
      win.style.width = `${widthPct}%`;
    }
    if (!isLoopPlaying && !isLiveRecording) {
      liveCurrentSongSec = s;
      renderLiveGuideCanvas(s);
    }
  }

  function renderSavedSections() {
    const list = document.getElementById("saved-sections-list");
    const countLabel = document.getElementById("sections-count-label");
    const tlLayer = document.getElementById("timeline-sections-layer");
    if (!list || !window.StudioState) return;

    const songTitle = refName || "Risk It All";
    const sections = window.StudioState.getSongSections(songTitle);
    countLabel.textContent = `${sections.length} saved`;
    list.innerHTML = "";
    if (tlLayer) tlLayer.innerHTML = "";

    const total = Math.max(1, getTotalSongDuration());
    if (sections.length === 0) {
      list.innerHTML = `<span class="card-sub">No sections saved yet — set Start/End above and save Verse, Chorus, or Bridge!</span>`;
      return;
    }

    sections.forEach((sec) => {
      const chip = document.createElement("div");
      chip.className = `section-chip${activeSectionId === sec.id ? " is-active" : ""}`;

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.style.background = "none";
      selectBtn.style.border = "none";
      selectBtn.textContent = `${sec.name} (${formatTime(sec.startSec)}–${formatTime(sec.endSec)})`;
      selectBtn.addEventListener("click", () => {
        activeSectionId = sec.id;
        document.getElementById("loop-start-input").value = String(sec.startSec);
        document.getElementById("loop-end-input").value = String(sec.endSec);
        updateSectionDurationLabel();
        renderSavedSections();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "section-chip-del";
      delBtn.setAttribute("aria-label", `Delete ${sec.name}`);
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.StudioState.deleteSongSection(songTitle, sec.id);
        if (activeSectionId === sec.id) activeSectionId = null;
        renderSavedSections();
      });

      chip.appendChild(selectBtn);
      chip.appendChild(delBtn);
      list.appendChild(chip);

      if (tlLayer) {
        const mark = document.createElement("div");
        mark.className = "tl-sec-mark";
        mark.style.left = `${Math.min(100, (sec.startSec / total) * 100)}%`;
        mark.style.width = `${Math.max(1.5, ((sec.endSec - sec.startSec) / total) * 100)}%`;
        tlLayer.appendChild(mark);
      }
    });
  }

  function getLiveLoopBounds() {
    const startSec = Math.max(0, Number(document.getElementById("loop-start-input").value) || 0);
    const endSec = Math.max(startSec + 1, Number(document.getElementById("loop-end-input").value) || startSec + 15);
    const speed = selectedSpeed || 1;
    const blend = Number(document.getElementById("vocal-blend-slider").value) / 100;
    return { startSec, endSec, durSec: endSec - startSec, speed, blend };
  }

  // --- Live Scrolling Reference Pitch Guide + Real-Time Mic Overlay ---
  function findRefIndexAt(t) {
    if (!refPoints || refPoints.length === 0) return 0;
    let lo = 0, hi = refPoints.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (refPoints[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function lookupRefMidiAt(tSong) {
    // Prefer clean quantized MIDI target notes so live scoring matches the visual boxes!
    if (refMidiNotes && refMidiNotes.length > 0) {
      const tolT = 0.08;
      let best = null;
      let bestDist = Infinity;
      for (let i = 0; i < refMidiNotes.length; i++) {
        const n = refMidiNotes[i];
        if (n.startTime > tSong + tolT) break;
        if (n.endTime < tSong - tolT) continue;
        const dist = tSong >= n.startTime && tSong <= n.endTime
          ? 0
          : Math.min(Math.abs(tSong - n.startTime), Math.abs(tSong - n.endTime));
        if (dist < bestDist) {
          bestDist = dist;
          best = n.midi;
        }
      }
      return best;
    }
    if (!refPoints || refPoints.length === 0) return null;
    const idx = findRefIndexAt(tSong);
    let best = null;
    let bestDt = 0.09;
    for (let k = Math.max(0, idx - 3); k <= Math.min(refPoints.length - 1, idx + 3); k++) {
      const p = refPoints[k];
      const m = settings.vibratoSmooth ? (p.smoothMidi ?? p.midi) : p.midi;
      if (m === null) continue;
      const dt = Math.abs(p.t - tSong);
      if (dt < bestDt) {
        bestDt = dt;
        best = m;
      }
    }
    return best;
  }

  function getSectionMidiBounds(startSec, endSec) {
    let minM = Infinity;
    let maxM = -Infinity;
    if (refMidiNotes && refMidiNotes.length > 0) {
      for (let i = 0; i < refMidiNotes.length; i++) {
        const n = refMidiNotes[i];
        if (n.startTime > endSec + 1.5) break;
        if (n.endTime < startSec - 1.5) continue;
        if (n.midi < minM) minM = n.midi;
        if (n.midi > maxM) maxM = n.midi;
      }
    } else if (refPoints && refPoints.length > 0) {
      const i0 = findRefIndexAt(Math.max(0, startSec - 1));
      for (let i = i0; i < refPoints.length; i++) {
        const p = refPoints[i];
        if (p.t > endSec + 1) break;
        const m = p.smoothMidi ?? p.midi;
        if (m !== null) {
          if (m < minM) minM = m;
          if (m > maxM) maxM = m;
        }
      }
    }
    if (!isFinite(minM) || !isFinite(maxM)) {
      minM = 55;
      maxM = 70;
    }
    let lo = Math.floor(minM) - 2.5;
    let hi = Math.ceil(maxM) + 2.5;
    if (hi - lo < 10) {
      const mid = (lo + hi) / 2;
      lo = mid - 5;
      hi = mid + 5;
    }
    return { minMidi: lo, maxMidi: hi };
  }

  function renderLiveGuideCanvas(curSongSec) {
    const wrap = document.getElementById("live-guide-wrap");
    const canvas = document.getElementById("live-guide-canvas");
    const timeEl = document.getElementById("live-guide-time");
    if (!wrap || !canvas) return;

    if (!refPoints || refPoints.length === 0) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");

    const { startSec, endSec } = getLiveLoopBounds();
    if (timeEl) {
      timeEl.textContent = `${formatTimePrecise(curSongSec)} / ${formatTime(endSec)}`;
    }

    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // 7-second scrolling window: 2.0s behind Now + 5.0s lookahead ahead of Now
    const LOOKBACK = 2.0;
    const LOOKAHEAD = 5.0;
    const winStart = curSongSec - LOOKBACK;
    const winEnd = curSongSec + LOOKAHEAD;
    const spanT = LOOKBACK + LOOKAHEAD;

    const padL = 44, padR = 12, padT = 18, padB = 20;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const { minMidi, maxMidi } = getSectionMidiBounds(startSec, endSec);
    const xOf = (t) => padL + ((t - winStart) / spanT) * plotW;
    const yOf = (m) => padT + ((maxMidi - m) / (maxMidi - minMidi)) * plotH;
    const nowX = xOf(curSongSec);

    // 1) Horizontal pitch grid & note labels
    ctx.font = "600 10px -apple-system, sans-serif";
    ctx.textAlign = "left";
    const firstInt = Math.ceil(minMidi);
    const lastInt = Math.floor(maxMidi);
    const labelStep = (lastInt - firstInt) > 16 ? 3 : 2;
    for (let m = firstInt; m <= lastInt; m++) {
      const y = yOf(m);
      const isC = ((m % 12) + 12) % 12 === 0;
      ctx.strokeStyle = isC ? "rgba(148, 163, 184, 0.22)" : "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      if ((m - firstInt) % labelStep === 0 || isC) {
        ctx.fillStyle = isC ? "#cbd5e1" : "#64748b";
        ctx.fillText(PE.midiToDisplayName(m), 6, y + 3.5);
      }
    }

    // 2) Shaded Vocal Bridge band (E4–G4 default)
    const bLow = Math.max(minMidi, settings.bridgeLow);
    const bHigh = Math.min(maxMidi, settings.bridgeHigh);
    if (bHigh > bLow) {
      const yTop = yOf(bHigh);
      const yBot = yOf(bLow);
      ctx.fillStyle = "rgba(168, 85, 247, 0.14)";
      ctx.fillRect(padL, yTop, plotW, yBot - yTop);
      ctx.fillStyle = "rgba(216, 180, 254, 0.72)";
      ctx.fillText("BRIDGE", W - padR - 42, yTop + 11);
    }

    // 3) Vertical scrolling 1-second time markers + loop end curtain
    const firstSec = Math.max(0, Math.ceil(winStart));
    const lastSec = Math.floor(winEnd);
    ctx.fillStyle = "#64748b";
    for (let s = firstSec; s <= lastSec; s++) {
      const x = xOf(s);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, H - padB);
      ctx.stroke();
      ctx.fillText(formatTime(s), x - 11, H - 5);
    }

    if (endSec < winEnd && endSec > winStart) {
      const endX = xOf(endSec);
      ctx.fillStyle = "rgba(2, 6, 23, 0.48)";
      ctx.fillRect(endX, padT, Math.max(0, W - padR - endX), plotH);
      ctx.strokeStyle = "rgba(244, 63, 94, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(endX, padT);
      ctx.lineTo(endX, H - padB);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4) Quantized MIDI Target Note Boxes (clean piano-roll blocks scrolling across NOW!)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    const semitonePx = plotH / Math.max(1, maxMidi - minMidi);
    const boxH = Math.max(12, (settings.inTuneCents / 50) * semitonePx);

    if (refMidiNotes && refMidiNotes.length > 0) {
      for (let i = 0; i < refMidiNotes.length; i++) {
        const n = refMidiNotes[i];
        if (n.startTime > winEnd + 0.1) break;
        if (n.endTime < winStart - 0.1) continue;
        if (n.midi < minMidi - 1 || n.midi > maxMidi + 1) continue;

        const bx0 = xOf(n.startTime);
        const bx1 = xOf(n.endTime);
        const bw = Math.max(6, bx1 - bx0);
        const by = yOf(n.midi) - boxH / 2;
        const isActiveNow = curSongSec >= n.startTime && curSongSec <= n.endTime;

        drawRoundedRect(ctx, bx0, by, bw, boxH, 4);
        ctx.fillStyle = isActiveNow ? "rgba(56, 189, 248, 0.24)" : "rgba(226, 232, 240, 0.15)";
        ctx.fill();
        ctx.strokeStyle = isActiveNow ? "rgba(125, 211, 252, 0.95)" : "rgba(248, 250, 252, 0.72)";
        ctx.lineWidth = isActiveNow ? 2 : 1.4;
        ctx.stroke();

        // Crisp pitch center guide inside each box
        ctx.strokeStyle = isActiveNow ? "rgba(186, 230, 253, 0.55)" : "rgba(248, 250, 252, 0.24)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx0 + 3, yOf(n.midi));
        ctx.lineTo(bx0 + bw - 3, yOf(n.midi));
        ctx.stroke();

        if (bw >= 24) {
          ctx.fillStyle = isActiveNow ? "#f0f9ff" : "rgba(241, 245, 249, 0.85)";
          ctx.font = "700 9.5px -apple-system, sans-serif";
          ctx.fillText(n.noteName, bx0 + 4, yOf(n.midi) + 3.2);
        }
      }
    }

    // 5) Live Sung Pitch Overlay (real-time color-coded trail + glowing bead at Now!)
    if (!settings.blindLive && livePitchTrail.length > 0) {
      const colorForTier = (tier) =>
        tier === "good" ? "#34d399"
        : tier === "close" ? "#fbbf24"
        : tier === "off" ? "#fb7185"
        : "#38bdf8";

      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      let prev = null;
      for (let i = 0; i < livePitchTrail.length; i++) {
        const pt = livePitchTrail[i];
        if (pt.t < winStart - 0.1) continue;
        if (pt.t > winEnd + 0.1) break;
        if (pt.midi === null || pt.midi < minMidi - 2 || pt.midi > maxMidi + 2) {
          prev = null;
          continue;
        }
        const x = xOf(pt.t);
        const y = yOf(pt.midi);
        if (prev && pt.t - prev.t < 0.18 && Math.abs(pt.midi - prev.midi) < 6) {
          ctx.strokeStyle = colorForTier(pt.tier);
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        prev = { t: pt.t, midi: pt.midi, x, y, tier: pt.tier };
      }

      // Live glowing pitch bead on the Now line if singing recently (within 0.25s)
      const latest = livePitchTrail[livePitchTrail.length - 1];
      if (latest && latest.midi !== null && Math.abs(curSongSec - latest.t) < 0.35) {
        const by = Math.max(padT + 6, Math.min(H - padB - 6, yOf(latest.midi)));
        const col = colorForTier(latest.tier);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(nowX, by, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#080e1d";
        ctx.lineWidth = 2;
        ctx.stroke();

        const noteTxt = PE.midiToDisplayName(Math.round(latest.midi));
        ctx.fillStyle = col;
        ctx.font = "800 10px -apple-system, sans-serif";
        ctx.fillText(noteTxt, nowX + 8, by + 3.5);
      }
    }

    ctx.restore();

    // 6) Glowing Vertical "NOW" Playhead Line
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(nowX, padT);
    ctx.lineTo(nowX, H - padB);
    ctx.stroke();

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(nowX, padT);
    ctx.lineTo(nowX, H - padB);
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(nowX - 15, 2, 30, 13);
    ctx.fillStyle = "#061224";
    ctx.font = "800 8.5px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NOW", nowX, 11.5);
    ctx.restore();
  }

  function animatePlayhead(startSec, durSec, speed) {
    const ph = document.getElementById("timeline-playhead");
    const total = Math.max(1, getTotalSongDuration());
    liveWallStartMs = performance.now();
    livePlayStartSec = startSec;
    livePlaySpeed = speed;
    if (ph) ph.classList.remove("hidden");

    const tick = () => {
      if (!isLoopPlaying && !isLiveRecording && songEchoPhase !== "listening") {
        if (ph) ph.classList.add("hidden");
        return;
      }
      const elapsedSongSec = ((performance.now() - liveWallStartMs) / 1000) * speed;
      const curSongSec = Math.min(startSec + durSec, startSec + elapsedSongSec);
      liveCurrentSongSec = curSongSec;
      if (ph) ph.style.left = `${Math.min(100, (curSongSec / total) * 100)}%`;
      renderLiveGuideCanvas(curSongSec);
      playheadRaf = requestAnimationFrame(tick);
    };
    playheadRaf = requestAnimationFrame(tick);
  }

  function startPreviewLoopCycle() {
    const { startSec, durSec, speed, blend } = getLiveLoopBounds();
    const repeat = document.getElementById("repeat-loop-chk").checked;
    livePitchTrail = [];
    liveRecentMidis = [];
    playBackingSection(startSec, durSec, speed, blend);
    animatePlayhead(startSec, durSec, speed);

    const realMs = (durSec / speed) * 1000;
    const t = setTimeout(() => {
      if (!isLoopPlaying) return;
      // Cleanly stop previous audio elements before next iteration
      activePlaybackSources.forEach((s) => { try { s.stop(); } catch {} });
      activePlaybackSources = [];
      activeAudioElements.forEach((el) => { try { el.pause(); } catch {} });
      activeAudioElements = [];
      if (playheadRaf) { cancelAnimationFrame(playheadRaf); playheadRaf = null; }

      if (repeat) {
        startPreviewLoopCycle();
      } else {
        stopPlayback();
      }
    }, realMs + 80);
    liveTimers.push(t);
  }

  async function restoreCachedTracks() {
    if (!window.PitchAudioCache) return;
    try {
      const cachedRef = await window.PitchAudioCache.loadTrack("ref");
      if (cachedRef && cachedRef.points && cachedRef.points.length > 0) {
        refPoints = cachedRef.points;
        rebuildRefMidiNotes();
        refDuration = cachedRef.duration || refPoints[refPoints.length - 1].t;
        refName = cachedRef.name || "Cached Reference";
        if (cachedRef.blob) {
          if (refFileUrl) URL.revokeObjectURL(refFileUrl);
          refFileUrl = URL.createObjectURL(cachedRef.blob);
          decodeAudioFile(cachedRef.blob).then((buf) => {
            refAudioBuffer = buf;
            updateLiveButtonsState();
          }).catch(() => {});
        }
        const drop = document.getElementById("ref-drop");
        drop.classList.add("is-loaded");
        document.getElementById("ref-file-label").textContent = `✓ ${refName}`;
        document.getElementById("ref-file-meta").textContent =
          `${formatTime(refDuration)} · restored from local cache`;
        document.getElementById("export-ref-btn").classList.remove("hidden");
      }

      const cachedInst = await window.PitchAudioCache.loadTrack("inst");
      if (cachedInst && cachedInst.blob) {
        if (instFileUrl) URL.revokeObjectURL(instFileUrl);
        instFileUrl = URL.createObjectURL(cachedInst.blob);
        document.getElementById("inst-drop").classList.add("is-loaded");
        document.getElementById("inst-file-label").textContent = `✓ ${cachedInst.name}`;
        document.getElementById("inst-file-meta").textContent =
          `${formatTime(cachedInst.duration || 0)} · restored from local cache`;
        document.getElementById("mix-inst-chk").checked = true;
        decodeAudioFile(cachedInst.blob).then((buf) => {
          instAudioBuffer = buf;
          updateSectionDurationLabel();
          updateLiveButtonsState();
        }).catch(() => {});
      }

      const restoredDur = Math.max(refDuration || 0, cachedInst && cachedInst.duration ? cachedInst.duration : 0);
      const endInput = document.getElementById("loop-end-input");
      if (restoredDur > 0 && Number(endInput.value) > restoredDur) {
        endInput.value = String(Math.min(15, Math.max(1, Number(restoredDur.toFixed(1)))));
      }

      updateSectionDurationLabel();
      renderSavedSections();
      updateLiveButtonsState();
    } catch {
      // Ignore cache read errors
    }
  }

  function playBackingSection(startSec, durSec, speed, blend, { allowRefFallback = true } = {}) {
    // Use pitch-preserved HTMLAudioElement when slowed (<100%) so key never shifts!
    if (speed !== 1) {
      const startEl = (url, vol) => {
        if (!url || vol <= 0.001) return;
        const el = new Audio(url);
        el.preservesPitch = true;
        el.webkitPreservesPitch = true;
        el.mozPreservesPitch = true;
        el.playbackRate = speed;
        el.volume = Math.max(0, Math.min(1, vol));
        el.currentTime = startSec;
        el.play().catch(() => {});
        activeAudioElements.push(el);
      };
      if (instFileUrl) {
        startEl(instFileUrl, 0.85);
        if (refFileUrl && blend > 0) startEl(refFileUrl, blend * 0.85);
      } else if (refFileUrl && (allowRefFallback || blend > 0)) {
        startEl(refFileUrl, allowRefFallback ? Math.max(0.25, blend) : blend);
      }
      return;
    }

    const ctx = getAudioCtx();
    const startBuf = (buf, gainVal) => {
      if (!buf || startSec >= buf.duration || gainVal <= 0.001) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = gainVal;
      src.connect(gain);
      gain.connect(ctx.destination);
      const maxDur = Math.min(durSec, buf.duration - startSec);
      if (maxDur > 0.05) {
        src.start(0, startSec, maxDur);
        activePlaybackSources.push(src);
      }
    };

    if (instAudioBuffer) {
      startBuf(instAudioBuffer, 0.85);
      if (refAudioBuffer && blend > 0) startBuf(refAudioBuffer, blend * 0.85);
    } else if (refAudioBuffer && (allowRefFallback || blend > 0)) {
      startBuf(refAudioBuffer, allowRefFallback ? Math.max(0.25, blend) : blend);
    }
  }

  async function beginLiveRecordingSession({ startSec, durSec, speed, blend, allowRefFallback = true, bannerNote = null }) {
    liveSpeed = speed;
    userStartOffsetSec = startSec;
    livePitchTrail = [];
    liveRecentMidis = [];
    isLiveRecording = true;

    const btn = document.getElementById("live-record-btn");
    btn.classList.add("is-recording");
    btn.textContent = "■ Stop & Score";

    const banner = document.getElementById("live-rec-banner");
    const recText = document.getElementById("live-rec-text");
    banner.classList.remove("hidden");
    recText.textContent = bannerNote || (
      settings.blindLive
        ? `Recording ${formatTime(startSec)} → ${formatTime(startSec + durSec)} (blind mode)…`
        : "Listening… sing along with the scrolling guide"
    );

    playBackingSection(startSec, durSec, speed, blend, { allowRefFallback });
    animatePlayhead(startSec, durSec, speed);

    await recorder.start({
      onLevel: (rms) => {
        document.getElementById("live-mic-fill").style.width = `${Math.min(100, Math.round(rms * 520))}%`;
      },
      onLivePitch: settings.blindLive ? null : (res) => {
        const elapsedSongSec = ((performance.now() - liveWallStartMs) / 1000) * speed;
        const tSong = startSec + Math.max(0, elapsedSongSec - (settings.latencyMs / 1000) * speed);

        if (res.midi === null) {
          liveRecentMidis = [];
          livePitchTrail.push({ t: tSong, midi: null, tier: "gap" });
          return;
        }

        // Light 3-frame median smoothing to suppress single-frame octave glitches
        liveRecentMidis.push(res.midi);
        if (liveRecentMidis.length > 3) liveRecentMidis.shift();
        const sorted = [...liveRecentMidis].sort((a, b) => a - b);
        const smoothM = sorted[Math.floor(sorted.length / 2)];

        const refM = lookupRefMidiAt(tSong);
        let tier = "gap";
        let errLabel = "";
        if (refM !== null) {
          let diffCents = Math.round((smoothM - refM) * 100);
          if (settings.octaveFolded) {
            while (diffCents > 600) diffCents -= 1200;
            while (diffCents < -600) diffCents += 1200;
          }
          const absC = Math.abs(diffCents);
          tier = absC <= settings.inTuneCents ? "good" : absC <= settings.inTuneCents + 20 ? "close" : "off";
          errLabel = ` (${diffCents >= 0 ? "+" : ""}${diffCents}¢)`;
        }

        livePitchTrail.push({ t: tSong, midi: smoothM, tier });
        if (livePitchTrail.length > 2400) livePitchTrail.shift();
        recText.textContent = `Live: ${PE.midiToDisplayName(Math.round(smoothM))}${errLabel}`;
      }
    });

    const realMs = (durSec / speed) * 1000 + 250;
    const tEnd = setTimeout(() => {
      if (isLiveRecording) finishLiveRecord();
    }, realMs);
    liveTimers.push(tEnd);
  }

  async function toggleSongEchoDrill() {
    if (isLiveRecording) {
      await finishLiveRecord();
      return;
    }
    if (songEchoPhase === "listening" || songEchoPhase === "holding") {
      stopPlayback();
      return;
    }

    showError("");
    stopPlayback();

    // Request mic permission upfront on user click so auto-record starts cleanly after silent hold!
    try {
      await recorder.requestPermission();
    } catch {
      showError("Microphone permission denied. Enable microphone access to run Echo Drill.");
      return;
    }

    const { startSec, durSec, speed } = getLiveLoopBounds();
    const echoBtn = document.getElementById("song-echo-btn");
    const echoBanner = document.getElementById("song-echo-banner");
    const echoStatus = document.getElementById("song-echo-status-text");
    const echoCount = document.getElementById("song-echo-countdown");
    const echoFill = document.getElementById("song-echo-bar-fill");

    songEchoPhase = "listening";
    echoBtn.classList.add("is-active");
    echoBtn.textContent = "✕ Cancel Echo";
    echoBanner.classList.remove("hidden");
    echoBanner.classList.add("is-listening");
    echoStatus.textContent = "🎧 Step 1: Listen to Reference Vocal…";
    echoCount.textContent = "Listen";
    echoFill.style.width = "100%";

    livePitchTrail = [];
    liveRecentMidis = [];
    // Phase 1: Play section with Reference Vocal clearly audible (85%)
    playBackingSection(startSec, durSec, speed, 0.85, { allowRefFallback: true });
    animatePlayhead(startSec, durSec, speed);

    const listenRealMs = (durSec / speed) * 1000;
    const tAfterListen = setTimeout(() => {
      if (songEchoPhase !== "listening") return;
      // Stop reference audio cleanly before silent hold
      activePlaybackSources.forEach((s) => { try { s.stop(); } catch {} });
      activePlaybackSources = [];
      activeAudioElements.forEach((el) => { try { el.pause(); } catch {} });
      activeAudioElements = [];
      if (playheadRaf) { cancelAnimationFrame(playheadRaf); playheadRaf = null; }
      renderLiveGuideCanvas(startSec);

      const startYourTurn = () => {
        if (songEchoPhase !== "holding" && songEchoPhase !== "listening") return;
        songEchoPhase = "recording";
        echoBanner.classList.add("hidden");
        echoBtn.classList.remove("is-active");
        echoBtn.textContent = "🗣️ Echo Drill";
        const hasInst = Boolean(instAudioBuffer || instFileUrl);
        lastTakeMeta = {
          mode: "echo_drill",
          startSec,
          endSec: startSec + durSec,
          speed,
          refBlend: 0,
          echoHoldSec: songEchoDelaySec
        };
        beginLiveRecordingSession({
          startSec,
          durSec,
          speed,
          blend: 0, // MUTE reference vocal for Your Turn!
          allowRefFallback: false,
          bannerNote: hasInst
            ? "🎤 Your turn! Singing with Instrumental Only…"
            : "🎤 Your turn! Singing a cappella (no instrumental loaded)…"
        });
      };

      if (songEchoDelaySec <= 0) {
        startYourTurn();
        return;
      }

      // Phase 2: Silent Hold Countdown
      songEchoPhase = "holding";
      echoBanner.classList.remove("is-listening");
      echoStatus.textContent = "🧠 Step 2: Hold the phrase silently in your ear…";
      const holdMs = songEchoDelaySec * 1000;
      const holdStart = performance.now();

      const tickHold = () => {
        if (songEchoPhase !== "holding") return;
        const elapsed = performance.now() - holdStart;
        const remMs = Math.max(0, holdMs - elapsed);
        echoCount.textContent = `${Math.ceil(remMs / 1000)}s`;
        echoFill.style.width = `${Math.max(0, (remMs / holdMs) * 100).toFixed(1)}%`;
        if (remMs <= 0) {
          startYourTurn();
          return;
        }
        songEchoRaf = requestAnimationFrame(tickHold);
      };
      songEchoRaf = requestAnimationFrame(tickHold);
    }, listenRealMs + 60);
    liveTimers.push(tAfterListen);
  }

  async function toggleLiveRecord() {
    if (isLiveRecording) {
      await finishLiveRecord();
      return;
    }

    showError("");
    stopPlayback();

    try {
      await recorder.requestPermission();
    } catch {
      showError("Microphone permission denied. Enable microphone access to use Live Mic Mode.");
      return;
    }

    const { startSec, durSec, speed, blend } = getLiveLoopBounds();
    lastTakeMeta = {
      mode: "live",
      startSec,
      endSec: startSec + durSec,
      speed,
      refBlend: blend,
      echoHoldSec: ""
    };
    await beginLiveRecordingSession({ startSec, durSec, speed, blend, allowRefFallback: true });
  }

  async function finishLiveRecord() {
    isLiveRecording = false;
    stopPlayback();

    const btn = document.getElementById("live-record-btn");
    btn.classList.remove("is-recording");
    btn.textContent = "● Record & Score Section";
    document.getElementById("live-rec-banner").classList.add("hidden");

    const rec = recorder.stop(settings.latencyMs / 1000);
    if (!rec.audioBuffer || rec.durationSec < 0.4) {
      showError("Live recording was too short to score.");
      return;
    }

    userAudioBuffer = rec.audioBuffer;
    userName = `Live Take (${formatTime(userStartOffsetSec)})`;

    const extracted = await PE.extractPitchContour(userAudioBuffer, { hopMs: 20, smoothRadius: 2 });
    // Map recorded timestamps back to original song timeline (accounting for startSec & playback speed)
    userPoints = extracted.map((p) => ({
      ...p,
      t: Number((userStartOffsetSec + p.t * liveSpeed).toFixed(3))
    }));

    if (refPoints) {
      selectedPhraseIdx = null;
      runScoring();
    } else {
      showError("Recording captured! Load a Reference Vocal (Step 1) to score it.");
    }
  }

  // --- History & 8-Step Song Campaign Modal ---
  function renderHistoryModal() {
    // 1) 8-Step Song Campaign Checklist
    const campList = document.getElementById("campaign-list");
    const campHint = document.getElementById("campaign-progress-hint");
    if (campList && window.StudioState) {
      const st = window.StudioState.loadState();
      const steps = window.StudioState.SONG_CAMPAIGN_STEPS;
      const flags = st.song.campaign;
      const doneCount = flags.filter(Boolean).length;
      campHint.textContent = `${doneCount}/${steps.length} cleared`;
      campList.innerHTML = "";

      steps.forEach((label, idx) => {
        const row = document.createElement("label");
        row.className = `campaign-item${flags[idx] ? " is-done" : ""}`;
        row.innerHTML = `<input type="checkbox" ${flags[idx] ? "checked" : ""} /><span>${idx + 1}. ${label}</span>`;
        row.querySelector("input").addEventListener("change", () => {
          window.StudioState.toggleCampaignStep(idx);
          renderHistoryModal();
        });
        campList.appendChild(row);
      });
    }

    // 2) Saved Takes
    const list = document.getElementById("history-list");
    list.innerHTML = "";
    if (takeHistory.length === 0) {
      list.innerHTML = `<div class="card-sub">No saved takes yet. Score a take and tap "★ Save Take" to track progress over time.</div>`;
      return;
    }

    takeHistory.forEach((h) => {
      const row = document.createElement("div");
      row.className = "history-row";
      const cls = h.inTunePct >= 85 ? "is-good" : h.inTunePct >= 70 ? "is-mid" : "is-bad";
      row.innerHTML = `
        <div>
          <strong>${h.label}</strong>
          <div class="history-meta">${h.date} · Med err ${h.medianAbsErr ?? "—"}¢ · ${h.biasStr}</div>
        </div>
        <span class="phrase-score ${cls}">${h.inTunePct}%</span>
      `;
      list.appendChild(row);
    });
  }

  function renderSettingsModal() {
    document.getElementById("set-tol-label").textContent = `±${settings.inTuneCents}¢`;
    document.querySelectorAll("#set-tol-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.tol) === settings.inTuneCents);
    });

    document.getElementById("set-time-label").textContent = `±${settings.timingMs} ms`;
    document.querySelectorAll("#set-time-control .seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.time) === settings.timingMs);
    });

    const lowSel = document.getElementById("set-bridge-low");
    const highSel = document.getElementById("set-bridge-high");
    if (lowSel.options.length === 0) {
      for (let m = 55; m <= 76; m++) {
        lowSel.add(new Option(PE.midiToDisplayName(m), String(m)));
        highSel.add(new Option(PE.midiToDisplayName(m), String(m)));
      }
    }
    lowSel.value = String(settings.bridgeLow);
    highSel.value = String(settings.bridgeHigh);
    document.getElementById("set-bridge-label").textContent =
      `${PE.midiToDisplayName(settings.bridgeLow)} – ${PE.midiToDisplayName(settings.bridgeHigh)}`;

    document.getElementById("set-octave-fold").checked = settings.octaveFolded;
    document.getElementById("set-vibrato-smooth").checked = settings.vibratoSmooth;
    document.getElementById("set-blind-live").checked = settings.blindLive;
    document.getElementById("set-latency-slider").value = String(settings.latencyMs);
    document.getElementById("set-latency-label").textContent = `${settings.latencyMs} ms`;
  }

  function wireDropZone(labelEl, inputEl, onFile) {
    inputEl.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) onFile(e.target.files[0]);
    });
    ["dragenter", "dragover"].forEach((ev) => {
      labelEl.addEventListener(ev, (e) => {
        e.preventDefault();
        labelEl.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((ev) => {
      labelEl.addEventListener(ev, (e) => {
        e.preventDefault();
        labelEl.classList.remove("is-dragover");
      });
    });
    labelEl.addEventListener("drop", (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) onFile(f);
    });
  }

  // --- Bind Events ---
  function bindEvents() {
    // Mode Tabs
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        if (isLiveRecording) return;
        activeMode = tab.dataset.mode;
        document.querySelectorAll(".mode-tab").forEach((t) => {
          const active = t.dataset.mode === activeMode;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        document.getElementById("panel-bounce").classList.toggle("hidden", activeMode !== "bounce");
        document.getElementById("panel-live").classList.toggle("hidden", activeMode !== "live");
        if (activeMode === "live" && refPoints && refPoints.length > 0) {
          const { startSec } = getLiveLoopBounds();
          renderLiveGuideCanvas(isLoopPlaying || isLiveRecording ? liveCurrentSongSec : startSec);
        }
      });
    });

    wireDropZone(document.getElementById("ref-drop"), document.getElementById("ref-file-input"), handleRefFile);
    wireDropZone(document.getElementById("user-drop"), document.getElementById("user-file-input"), handleUserFile);
    wireDropZone(document.getElementById("inst-drop"), document.getElementById("inst-file-input"), handleInstFile);

    document.getElementById("export-ref-btn").addEventListener("click", exportRefPitchJson);

    // Google Drive Link Fetchers (via private Apps Script)
    const driveLinks = window.StudioState ? window.StudioState.loadState().song.driveLinks : { ref: "", inst: "" };
    if (driveLinks.ref) document.getElementById("ref-drive-input").value = driveLinks.ref;
    if (driveLinks.inst) document.getElementById("inst-drive-input").value = driveLinks.inst;

    document.getElementById("ref-drive-btn").addEventListener("click", async () => {
      const url = document.getElementById("ref-drive-input").value.trim();
      if (!url || !window.StudioState) return;
      const btn = document.getElementById("ref-drive-btn");
      btn.disabled = true;
      btn.textContent = "Fetching…";
      showError("");
      try {
        window.StudioState.saveDriveLinks({ ref: url });
        const file = await window.StudioState.fetchDriveAudioViaAppsScript(url);
        await handleRefFile(file);
      } catch (err) {
        showError(`Google Drive fetch failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Fetch";
      }
    });

    document.getElementById("inst-drive-btn").addEventListener("click", async () => {
      const url = document.getElementById("inst-drive-input").value.trim();
      if (!url || !window.StudioState) return;
      const btn = document.getElementById("inst-drive-btn");
      btn.disabled = true;
      btn.textContent = "Fetching…";
      showError("");
      try {
        window.StudioState.saveDriveLinks({ inst: url });
        const file = await window.StudioState.fetchDriveAudioViaAppsScript(url);
        await handleInstFile(file);
      } catch (err) {
        showError(`Google Drive fetch failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Fetch";
      }
    });

    // Live Mode & Section Looper Controls
    document.getElementById("vocal-blend-slider").addEventListener("input", (e) => {
      const v = Number(e.target.value);
      document.getElementById("blend-val-label").textContent =
        v === 0 ? "0% (Instrumental Only)" : v === 100 ? "100% (Full Reference)" : `${v}% Reference Blend`;
    });
    document.getElementById("loop-start-input").addEventListener("input", () => {
      activeSectionId = null;
      updateSectionDurationLabel();
      renderSavedSections();
    });
    document.getElementById("loop-end-input").addEventListener("input", () => {
      activeSectionId = null;
      updateSectionDurationLabel();
      renderSavedSections();
    });

    // Interactive Timeline click jumps loop window start (keeping window width)
    document.getElementById("section-timeline").addEventListener("click", (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const total = getTotalSongDuration();
      const { durSec } = getLiveLoopBounds();
      const newStart = Math.max(0, Math.min(total - 1, Math.round(frac * total * 2) / 2));
      const newEnd = Math.min(total, Number((newStart + durSec).toFixed(1)));
      document.getElementById("loop-start-input").value = String(newStart);
      document.getElementById("loop-end-input").value = String(Math.max(newStart + 1, newEnd));
      activeSectionId = null;
      updateSectionDurationLabel();
      renderSavedSections();
    });

    // Named Sections Save
    document.getElementById("save-section-btn").addEventListener("click", () => {
      if (!window.StudioState) return;
      const input = document.getElementById("section-name-input");
      const name = input.value.trim() || `Section ${window.StudioState.getSongSections(refName || "Risk It All").length + 1}`;
      const { startSec, endSec } = getLiveLoopBounds();
      window.StudioState.saveSongSection(refName || "Risk It All", { name, startSec, endSec });
      input.value = "";
      renderSavedSections();
    });

    // 60%–100% Speed Strip
    document.querySelectorAll("#live-speed-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        selectedSpeed = Number(b.dataset.speed) || 1;
        document.getElementById("speed-val-label").textContent = `${Math.round(selectedSpeed * 100)}%`;
        document.querySelectorAll("#live-speed-control .seg-btn").forEach((x) => {
          x.classList.toggle("active", Number(x.dataset.speed) === selectedSpeed);
        });
      });
    });

    document.getElementById("live-preview-btn").addEventListener("click", () => {
      if (isLoopPlaying || isPlayingSelection) {
        stopPlayback();
        return;
      }
      isLoopPlaying = true;
      document.getElementById("live-preview-btn").textContent = "■ Stop Loop";
      startPreviewLoopCycle();
    });
    document.getElementById("live-record-btn").addEventListener("click", toggleLiveRecord);
    document.getElementById("song-echo-btn").addEventListener("click", toggleSongEchoDrill);
    document.querySelectorAll("#song-echo-delay-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        songEchoDelaySec = Number(b.dataset.delay);
        document.querySelectorAll("#song-echo-delay-control .seg-btn").forEach((x) => {
          x.classList.toggle("active", Number(x.dataset.delay) === songEchoDelaySec);
        });
      });
    });

    // Scorecard Actions
    document.getElementById("play-window-btn").addEventListener("click", togglePlaySelection);
    document.getElementById("reset-zoom-btn").addEventListener("click", () => {
      selectedPhraseIdx = null;
      renderHeatmap();
      renderPhrasesList();
      renderOverlayCanvas();
    });
    document.getElementById("use-in-live-btn").addEventListener("click", () => {
      const { t0, t1 } = getActiveWindowBounds();
      document.getElementById("loop-start-input").value = Math.max(0, Number(t0.toFixed(1)));
      document.getElementById("loop-end-input").value = Number(t1.toFixed(1));
      updateSectionDurationLabel();
      document.querySelector('.mode-tab[data-mode="live"]').click();
    });

    document.querySelectorAll("#phrase-sort-control .mini-seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        phraseSort = b.dataset.sort;
        document.querySelectorAll("#phrase-sort-control .mini-seg-btn").forEach((x) => {
          x.classList.toggle("active", x.dataset.sort === phraseSort);
        });
        renderPhrasesList();
      });
    });

    document.getElementById("save-take-btn").addEventListener("click", () => {
      if (!currentScore) return;
      const today = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const bias = currentScore.medianBias;
      const biasStr = bias === null ? "—" : Math.abs(bias) <= 4 ? "Centered" : `${bias > 0 ? "+" : ""}${bias}¢`;
      takeHistory.unshift({
        label: userName || `Take #${takeHistory.length + 1}`,
        date: today,
        inTunePct: currentScore.inTunePct,
        medianAbsErr: currentScore.medianAbsErr,
        biasStr
      });
      if (takeHistory.length > 40) takeHistory.pop();
      saveHistory();
      const btn = document.getElementById("save-take-btn");
      btn.textContent = "✓ Saved!";
      setTimeout(() => { btn.textContent = "★ Save Take"; }, 1800);
    });

    // Modals
    document.getElementById("open-history-btn").addEventListener("click", () => {
      renderHistoryModal();
      document.getElementById("history-backdrop").classList.remove("hidden");
    });
    const closeHist = () => document.getElementById("history-backdrop").classList.add("hidden");
    document.getElementById("close-history-btn").addEventListener("click", closeHist);
    document.getElementById("done-history-btn").addEventListener("click", closeHist);
    document.getElementById("history-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeHist();
    });
    document.getElementById("clear-history-btn").addEventListener("click", () => {
      takeHistory = [];
      saveHistory();
      renderHistoryModal();
    });

    document.getElementById("open-settings-btn").addEventListener("click", () => {
      renderSettingsModal();
      document.getElementById("settings-backdrop").classList.remove("hidden");
    });
    const closeSet = () => {
      document.getElementById("settings-backdrop").classList.add("hidden");
      if (refPoints && userPoints) runScoring({ recordStudio: false });
    };
    document.getElementById("close-settings-btn").addEventListener("click", closeSet);
    document.getElementById("done-settings-btn").addEventListener("click", closeSet);
    document.getElementById("settings-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeSet();
    });

    document.querySelectorAll("#set-tol-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        settings.inTuneCents = Number(b.dataset.tol);
        saveSettings();
        renderSettingsModal();
      });
    });
    document.querySelectorAll("#set-time-control .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        settings.timingMs = Number(b.dataset.time);
        saveSettings();
        renderSettingsModal();
      });
    });
    document.getElementById("set-bridge-low").addEventListener("change", (e) => {
      settings.bridgeLow = Number(e.target.value);
      if (settings.bridgeHigh < settings.bridgeLow) settings.bridgeHigh = settings.bridgeLow;
      saveSettings();
      renderSettingsModal();
    });
    document.getElementById("set-bridge-high").addEventListener("change", (e) => {
      settings.bridgeHigh = Number(e.target.value);
      if (settings.bridgeLow > settings.bridgeHigh) settings.bridgeLow = settings.bridgeHigh;
      saveSettings();
      renderSettingsModal();
    });
    document.getElementById("set-octave-fold").addEventListener("change", (e) => {
      settings.octaveFolded = e.target.checked;
      saveSettings();
    });
    document.getElementById("set-vibrato-smooth").addEventListener("change", (e) => {
      settings.vibratoSmooth = e.target.checked;
      saveSettings();
    });
    document.getElementById("set-blind-live").addEventListener("change", (e) => {
      settings.blindLive = e.target.checked;
      const overlayChk = document.getElementById("live-overlay-chk");
      if (overlayChk) overlayChk.checked = !settings.blindLive;
      saveSettings();
      renderLiveGuideCanvas(liveCurrentSongSec);
    });

    const overlayChk = document.getElementById("live-overlay-chk");
    if (overlayChk) {
      overlayChk.checked = !settings.blindLive;
      overlayChk.addEventListener("change", (e) => {
        settings.blindLive = !e.target.checked;
        const setBlind = document.getElementById("set-blind-live");
        if (setBlind) setBlind.checked = settings.blindLive;
        saveSettings();
        renderLiveGuideCanvas(liveCurrentSongSec);
      });
    }
    document.getElementById("clear-cache-btn").addEventListener("click", async () => {
      if (window.PitchAudioCache) await window.PitchAudioCache.clearAllTracks();
      const btn = document.getElementById("clear-cache-btn");
      btn.textContent = "✓ Cache Cleared";
      setTimeout(() => { btn.textContent = "Clear Cached Audio"; }, 1800);
    });

    document.getElementById("set-latency-slider").addEventListener("input", (e) => {
      settings.latencyMs = Number(e.target.value);
      document.getElementById("set-latency-label").textContent = `${settings.latencyMs} ms`;
      saveSettings();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    updateSectionDurationLabel();
    renderSavedSections();
    updateLiveButtonsState();
    restoreCachedTracks();
  });
})();
