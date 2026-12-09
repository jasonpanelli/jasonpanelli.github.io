// ============================================================
// Shared YIN Pitch Detection, Scoring & Raw PCM Mic Engine
// Used by both vocaltrainer/ and pitchscorer/
// ============================================================

(function (global) {
  "use strict";

  const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
  const TONE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  function freqToMidi(freq) {
    if (!freq || freq <= 0) return null;
    return 69 + 12 * Math.log2(freq / 440);
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function midiToDisplayName(midi) {
    const rounded = Math.round(midi);
    const octave = Math.floor(rounded / 12) - 1;
    return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${octave}`;
  }

  function midiToToneName(midi) {
    const rounded = Math.round(midi);
    const octave = Math.floor(rounded / 12) - 1;
    return `${TONE_NAMES[((rounded % 12) + 12) % 12]}${octave}`;
  }

  function centsBetween(midiA, midiB, octaveFolded = false) {
    let diff = (midiA - midiB) * 100;
    if (octaveFolded) {
      diff = ((((diff + 600) % 1200) + 1200) % 1200) - 600;
    }
    return diff;
  }

  function median(arr) {
    if (!arr || arr.length === 0) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  function computeRms(buf, start = 0, len = buf.length) {
    let sum = 0;
    const end = Math.min(buf.length, start + len);
    for (let i = start; i < end; i++) {
      sum += buf[i] * buf[i];
    }
    return Math.sqrt(sum / Math.max(1, end - start));
  }

  // ------------------------------------------------------------
  // YIN Pitch Detector (de Cheveigné & Kawahara, 2002)
  // High accuracy on human voice with parabolic sub-sample interpolation
  // ------------------------------------------------------------
  function detectPitchYIN(frame, sampleRate, {
    minFreq = 75,     // ~D2
    maxFreq = 1100,   // ~C#6
    threshold = 0.14,
    rmsGate = 0.012
  } = {}) {
    const rms = computeRms(frame);
    if (rms < rmsGate) {
      return { freq: null, midi: null, clarity: 0, rms };
    }

    const halfLen = Math.floor(frame.length / 2);
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
    const maxTau = Math.min(halfLen - 2, Math.ceil(sampleRate / minFreq));
    if (maxTau <= minTau) {
      return { freq: null, midi: null, clarity: 0, rms };
    }

    const diff = new Float32Array(maxTau + 1);
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < halfLen; i++) {
        const d = frame[i] - frame[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // Cumulative mean normalized difference function (CMNDF)
    const cmnd = new Float32Array(maxTau + 1);
    cmnd[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      runningSum += diff[tau];
      cmnd[tau] = runningSum === 0 ? 1 : (diff[tau] * tau) / runningSum;
    }

    // Find first local minimum below threshold
    let tauEstimate = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmnd[tau] < threshold) {
        while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    // Guard against harmonic lock-on (2x/3x harmonic dip on low chest notes):
    // If the first dip is only moderate (>0.045) while a 2x or 3x period lag is
    // dramatically cleaner (<65% of its CMNDF value), snap to the true fundamental.
    if (tauEstimate !== -1 && cmnd[tauEstimate] > 0.045) {
      let bestSubTau = tauEstimate;
      let bestSubVal = cmnd[tauEstimate];
      for (const mult of [2, 3]) {
        const center = Math.round(tauEstimate * mult);
        if (center > maxTau - 2) continue;
        const lo = Math.max(minTau, center - 3);
        const hi = Math.min(maxTau, center + 3);
        let localTau = center;
        let localVal = cmnd[center];
        for (let t = lo; t <= hi; t++) {
          if (cmnd[t] < localVal) {
            localVal = cmnd[t];
            localTau = t;
          }
        }
        if (localVal < cmnd[tauEstimate] * 0.65 && localVal < bestSubVal) {
          bestSubVal = localVal;
          bestSubTau = localTau;
        }
      }
      tauEstimate = bestSubTau;
    }

    // Fallback to global minimum if reasonably periodic
    if (tauEstimate === -1) {
      let bestTau = minTau;
      let bestVal = cmnd[minTau];
      for (let tau = minTau + 1; tau <= maxTau; tau++) {
        if (cmnd[tau] < bestVal) {
          bestVal = cmnd[tau];
          bestTau = tau;
        }
      }
      if (bestVal > 0.28) {
        return { freq: null, midi: null, clarity: 1 - bestVal, rms };
      }
      tauEstimate = bestTau;
    }

    // Parabolic interpolation around tauEstimate
    let betterTau = tauEstimate;
    if (tauEstimate > 1 && tauEstimate < maxTau) {
      const s0 = cmnd[tauEstimate - 1];
      const s1 = cmnd[tauEstimate];
      const s2 = cmnd[tauEstimate + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (Math.abs(denom) > 1e-9) {
        betterTau = tauEstimate + (s2 - s0) / denom;
      }
    }

    const freq = sampleRate / betterTau;
    if (freq < minFreq || freq > maxFreq) {
      return { freq: null, midi: null, clarity: 0, rms };
    }

    const clarity = Math.max(0, Math.min(1, 1 - cmnd[tauEstimate]));
    return {
      freq,
      midi: freqToMidi(freq),
      clarity,
      rms
    };
  }

  // Mix AudioBuffer down to mono Float32Array
  function audioBufferToMono(audioBuffer) {
    const len = audioBuffer.length;
    const chCount = audioBuffer.numberOfChannels;
    if (chCount === 1) {
      return audioBuffer.getChannelData(0);
    }
    const out = new Float32Array(len);
    for (let c = 0; c < chCount; c++) {
      const ch = audioBuffer.getChannelData(c);
      for (let i = 0; i < len; i++) {
        out[i] += ch[i] / chCount;
      }
    }
    return out;
  }

  // Median-smooth voiced MIDI contour to remove brief octave glitches & smooth vibrato
  function smoothContour(points, radius = 2) {
    if (!points || points.length === 0) return [];
    const n = points.length;
    return points.map((pt, idx) => {
      if (pt.midi === null) {
        return { ...pt, smoothMidi: null };
      }
      const neighbors = [];
      for (let j = Math.max(0, idx - radius); j <= Math.min(n - 1, idx + radius); j++) {
        if (points[j].midi !== null) {
          neighbors.push(points[j].midi);
        }
      }
      // Require at least 2 voiced neighbors so isolated 1-frame consonant blips are dropped
      if (neighbors.length < 2) {
        return { ...pt, midi: null, smoothMidi: null };
      }
      const med = median(neighbors);
      return { ...pt, smoothMidi: med };
    });
  }

  // Async chunked pitch contour extraction from an AudioBuffer (non-blocking for UI)
  async function extractPitchContour(audioBuffer, {
    hopMs = 20,
    frameSize = 2048,
    minFreq = 75,
    maxFreq = 1100,
    rmsGate = 0.012,
    threshold = 0.14,
    smoothRadius = 2,
    onProgress = null
  } = {}) {
    const sampleRate = audioBuffer.sampleRate;
    const mono = audioBufferToMono(audioBuffer);
    const hopSamples = Math.max(128, Math.round((hopMs / 1000) * sampleRate));

    // Adaptive RMS gate relative to track peak so quiet or loud bounces both track cleanly
    let peak = 0;
    for (let i = 0; i < mono.length; i += 8) {
      const a = Math.abs(mono[i]);
      if (a > peak) peak = a;
    }
    const effectiveGate = peak > 0.05 ? Math.max(rmsGate, peak * 0.032) : rmsGate;

    const totalFrames = Math.max(0, Math.floor((mono.length - frameSize) / hopSamples) + 1);
    const rawPoints = [];
    const frameBuf = new Float32Array(frameSize);
    const CHUNK = 180;

    for (let f = 0; f < totalFrames; f++) {
      const start = f * hopSamples;
      frameBuf.set(mono.subarray(start, start + frameSize));
      const res = detectPitchYIN(frameBuf, sampleRate, {
        minFreq,
        maxFreq,
        threshold,
        rmsGate: effectiveGate
      });
      const t = (start + frameSize / 2) / sampleRate;
      rawPoints.push({
        t: Number(t.toFixed(3)),
        midi: res.midi !== null ? Number(res.midi.toFixed(3)) : null,
        clarity: Number(res.clarity.toFixed(3)),
        rms: Number(res.rms.toFixed(4))
      });

      if (f % CHUNK === 0 && f > 0) {
        if (onProgress) onProgress(f / totalFrames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (onProgress) onProgress(1);
    return smoothContour(rawPoints, smoothRadius);
  }

  // ------------------------------------------------------------
  // Reference vs. User Pitch Scoring (Vibrato & Timing-Tolerant)
  // ------------------------------------------------------------
  function scoreAgainstReference(refPoints, userPoints, {
    inTuneCents = 25,
    closeCents = 45,
    timingWindowSec = 0.12,
    minVoicedRunFrames = 4, // ~80ms onset trim
    octaveFolded = false,
    useSmoothed = true,
    pauseGapSec = 0.65
  } = {}) {
    if (!refPoints || refPoints.length === 0) {
      return null;
    }

    // Build quick time-indexed lookup for userPoints
    const getMidi = (pt) => (useSmoothed ? (pt.smoothMidi ?? pt.midi) : pt.midi);

    // Filter out tiny <80ms voiced fragments from user track (consonants / breaths)
    const userValid = new Array(userPoints.length).fill(false);
    let runStart = -1;
    for (let i = 0; i <= userPoints.length; i++) {
      const voiced = i < userPoints.length && getMidi(userPoints[i]) !== null;
      if (voiced && runStart === -1) {
        runStart = i;
      } else if (!voiced && runStart !== -1) {
        if (i - runStart >= minVoicedRunFrames) {
          for (let k = runStart; k < i; k++) userValid[k] = true;
        }
        runStart = -1;
      }
    }

    // Trim first frame of each voiced onset to avoid consonant scoop artifacts
    const userClean = userPoints.map((pt, idx) => {
      if (!userValid[idx]) return { ...pt, cleanMidi: null };
      const isLeadingEdge = idx === 0 || !userValid[idx - 1];
      return { ...pt, cleanMidi: isLeadingEdge ? null : getMidi(pt) };
    });

    // Two-pointer window scan against reference voiced frames
    const frameResults = [];
    let uLeft = 0;

    for (let r = 0; r < refPoints.length; r++) {
      const rp = refPoints[r];
      const refMidi = getMidi(rp);
      if (refMidi === null) {
        frameResults.push({ t: rp.t, refMidi: null, userMidi: null, cents: null, tier: "silent" });
        continue;
      }

      while (uLeft < userClean.length && userClean[uLeft].t < rp.t - timingWindowSec) {
        uLeft++;
      }

      let bestUserMidi = null;
      let bestCents = null;
      let bestAbs = Infinity;

      for (let u = uLeft; u < userClean.length; u++) {
        const up = userClean[u];
        if (up.t > rp.t + timingWindowSec) break;
        if (up.cleanMidi === null) continue;
        const c = centsBetween(up.cleanMidi, refMidi, octaveFolded);
        const absC = Math.abs(c);
        if (absC < bestAbs) {
          bestAbs = absC;
          bestCents = c;
          bestUserMidi = up.cleanMidi;
        }
      }

      if (bestCents === null) {
        frameResults.push({ t: rp.t, refMidi, userMidi: null, cents: null, tier: "missed" });
      } else {
        const tier =
          bestAbs <= inTuneCents ? "good" :
          bestAbs <= closeCents  ? "close" : "off";
        frameResults.push({
          t: rp.t,
          refMidi,
          userMidi: bestUserMidi,
          cents: Number(bestCents.toFixed(1)),
          tier
        });
      }
    }

    // Aggregate global stats over matched sung frames
    const scored = frameResults.filter((f) => f.cents !== null);
    const refVoicedCount = frameResults.filter((f) => f.refMidi !== null).length;
    const goodCount = scored.filter((f) => f.tier === "good").length;
    const closeCount = scored.filter((f) => f.tier === "close").length;
    const offCount = scored.filter((f) => f.tier === "off").length;

    const inTunePct = scored.length > 0 ? Math.round((goodCount / scored.length) * 100) : 0;
    const closeOrBetterPct = scored.length > 0 ? Math.round(((goodCount + closeCount) / scored.length) * 100) : 0;
    const coveragePct = refVoicedCount > 0 ? Math.round((scored.length / refVoicedCount) * 100) : 0;

    const absErrors = scored.map((f) => Math.abs(f.cents));
    const signedErrors = scored.map((f) => f.cents);
    const medianAbsErr = absErrors.length > 0 ? Math.round(median(absErrors)) : null;
    const medianBias = signedErrors.length > 0 ? Math.round(median(signedErrors)) : null;

    // Auto-segment phrases based on silence gaps in the reference vocal
    const phrases = [];
    let pStartIdx = -1;
    let lastVoicedT = -1;

    const finalizePhrase = (startIdx, endIdx) => {
      const slice = frameResults.slice(startIdx, endIdx + 1);
      const refVoiced = slice.filter((f) => f.refMidi !== null);
      if (refVoiced.length < 8) return; // Skip tiny <160ms vocal artifacts
      const pScored = slice.filter((f) => f.cents !== null);
      const pGood = pScored.filter((f) => f.tier === "good").length;
      const pPct = pScored.length > 0 ? Math.round((pGood / pScored.length) * 100) : 0;
      const pBias = pScored.length > 0 ? Math.round(median(pScored.map((f) => f.cents))) : null;
      const pMedAbs = pScored.length > 0 ? Math.round(median(pScored.map((f) => Math.abs(f.cents)))) : null;

      // Find worst moment in phrase
      let worst = null;
      pScored.forEach((f) => {
        if (!worst || Math.abs(f.cents) > Math.abs(worst.cents)) worst = f;
      });

      const minMidi = Math.min(...refVoiced.map((f) => f.refMidi));
      const maxMidi = Math.max(...refVoiced.map((f) => f.refMidi));

      phrases.push({
        index: phrases.length + 1,
        startTime: refVoiced[0].t,
        endTime: refVoiced[refVoiced.length - 1].t,
        inTunePct: pPct,
        scoredFrames: pScored.length,
        refFrames: refVoiced.length,
        medianAbsErr: pMedAbs,
        medianBias: pBias,
        minMidi,
        maxMidi,
        worstPoint: worst
      });
    };

    for (let i = 0; i < frameResults.length; i++) {
      const f = frameResults[i];
      if (f.refMidi !== null) {
        if (pStartIdx === -1) {
          pStartIdx = i;
        } else if (f.t - lastVoicedT > pauseGapSec) {
          finalizePhrase(pStartIdx, i - 1);
          pStartIdx = i;
        }
        lastVoicedT = f.t;
      }
    }
    if (pStartIdx !== -1) {
      finalizePhrase(pStartIdx, frameResults.length - 1);
    }

    return {
      inTunePct,
      closeOrBetterPct,
      coveragePct,
      goodCount,
      closeCount,
      offCount,
      scoredFrames: scored.length,
      refVoicedFrames: refVoicedCount,
      medianAbsErr,
      medianBias,
      frameResults,
      phrases
    };
  }

  // ------------------------------------------------------------
  // Reference Vocal -> Clean MIDI-like Note Blocks (Piano-Roll Quantizer)
  // Strips vibrato phase wobble, rapid scoops/falls, and stray sub-octave blips
  // so singers compare cleanly against integer semitone target boxes.
  // ------------------------------------------------------------
  function extractMidiNotesFromContour(points, {
    minNoteDurSec = 0.085,
    maxMergeGapSec = 0.075,
    maxBreakGapSec = 0.095,
    hysteresisSemi = 0.62,
    useSmoothed = true
  } = {}) {
    if (!points || points.length === 0) return [];

    // 1) Collect voiced frames and strip isolated octave/sub-octave glitches
    const raw = points.map((p) => ({
      t: p.t,
      m: useSmoothed ? (p.smoothMidi ?? p.midi) : p.midi
    }));

    // Compute rough track vocal range (10th..90th percentile) to catch extreme sub-octave artifacts
    const allVoicedMidis = raw.filter((p) => p.m !== null).map((p) => p.m).sort((a, b) => a - b);
    if (allVoicedMidis.length === 0) return [];
    const p05 = allVoicedMidis[Math.floor(allVoicedMidis.length * 0.05)];
    const p95 = allVoicedMidis[Math.min(allVoicedMidis.length - 1, Math.floor(allVoicedMidis.length * 0.95))];

    // De-glitch: null out short (<80ms) frames jumping >7 semitones from local ±12-frame median
    const cleaned = raw.map((p, idx) => {
      if (p.m === null) return { t: p.t, m: null };
      const local = [];
      for (let k = Math.max(0, idx - 12); k <= Math.min(raw.length - 1, idx + 12); k++) {
        if (raw[k].m !== null) local.push(raw[k].m);
      }
      if (local.length >= 5) {
        const locMed = median(local);
        if (Math.abs(p.m - locMed) > 7.5 && (p.m < p05 - 3 || p.m > p95 + 3)) {
          return { t: p.t, m: null };
        }
      }
      return p;
    });

    // 2) Hysteresis semitone segmentation
    const rawSegs = [];
    let cur = null; // { midi, frames: [{t, m}], lastT }

    const flushCur = () => {
      if (cur && cur.frames.length > 0) {
        rawSegs.push(cur);
      }
      cur = null;
    };

    for (let i = 0; i < cleaned.length; i++) {
      const p = cleaned[i];
      if (p.m === null) {
        if (cur && p.t - cur.lastT > maxBreakGapSec) {
          flushCur();
        }
        continue;
      }

      if (!cur) {
        cur = { midi: Math.round(p.m), frames: [p], lastT: p.t };
        continue;
      }

      const gap = p.t - cur.lastT;
      if (gap > maxBreakGapSec) {
        flushCur();
        cur = { midi: Math.round(p.m), frames: [p], lastT: p.t };
      } else if (Math.abs(p.m - cur.midi) <= hysteresisSemi) {
        cur.frames.push(p);
        cur.lastT = p.t;
      } else {
        flushCur();
        cur = { midi: Math.round(p.m), frames: [p], lastT: p.t };
      }
    }
    flushCur();

    // 3) Convert to note blocks, drop short scoops/transitions (< minNoteDurSec), snap to integer MIDI
    const hopEst = points.length >= 2 ? Math.max(0.015, Math.min(0.04, points[1].t - points[0].t)) : 0.02;
    const filtered = [];
    for (const seg of rawSegs) {
      const startTime = seg.frames[0].t;
      const endTime = seg.frames[seg.frames.length - 1].t + hopEst;
      const dur = endTime - startTime;
      if (dur < minNoteDurSec || seg.frames.length < 3) continue;

      // Trim 15% edges inside each block to get the cleanest core pitch
      const trim = Math.floor(seg.frames.length * 0.15);
      const core = seg.frames.slice(trim, Math.max(trim + 1, seg.frames.length - trim));
      const medMidi = median(core.map((f) => f.m));
      const snappedMidi = Math.round(medMidi);

      filtered.push({
        startTime: Number(startTime.toFixed(3)),
        endTime: Number(endTime.toFixed(3)),
        midi: snappedMidi,
        rawMedianMidi: Number(medMidi.toFixed(3)),
        noteName: midiToDisplayName(snappedMidi)
      });
    }

    // 4) Merge consecutive identical MIDI notes separated by tiny consonant/breath dips
    const merged = [];
    for (const n of filtered) {
      const prev = merged[merged.length - 1];
      if (prev && prev.midi === n.midi && (n.startTime - prev.endTime) <= maxMergeGapSec) {
        prev.endTime = n.endTime;
      } else {
        merged.push({ ...n });
      }
    }

    return merged;
  }

  // ------------------------------------------------------------
  // Score User Vocal Contour Against Clean MIDI Note Blocks
  // Musical Note-Core Model (non-robotic):
  //  - Skips very short passing/grace notes (<160ms) from grading
  //  - Trims onset scoop grace window & release tail
  //  - Applies ~180ms vibrato-centering average to find true pitch center
  //  - Tracks Slow Scoops & Intra-Note Hold Drift separately (non-punishing)
  // ------------------------------------------------------------
  function scoreAgainstMidiNotes(refNotes, userPoints, {
    inTuneCents = 25,
    closeCents = 45,
    timingWindowSec = 0.12,
    minVoicedRunFrames = 4,
    minScoreNoteDurSec = 0.16,
    vibWindowSec = 0.18,
    octaveFolded = false,
    useSmoothed = true,
    pauseGapSec = 0.65,
    stepSec = 0.02
  } = {}) {
    if (!refNotes || refNotes.length === 0) return null;

    const getMidi = (pt) => (useSmoothed ? (pt.smoothMidi ?? pt.midi) : pt.midi);

    // Filter out tiny <80ms consonant fragments from user track & trim 1 onset frame
    const userValid = new Array(userPoints.length).fill(false);
    let runStart = -1;
    for (let i = 0; i <= userPoints.length; i++) {
      const voiced = i < userPoints.length && getMidi(userPoints[i]) !== null;
      if (voiced && runStart === -1) runStart = i;
      else if (!voiced && runStart !== -1) {
        if (i - runStart >= minVoicedRunFrames) {
          for (let k = runStart; k < i; k++) userValid[k] = true;
        }
        runStart = -1;
      }
    }

    const userClean = userPoints.map((pt, idx) => {
      if (!userValid[idx]) return { ...pt, cleanMidi: null };
      const isLeading = idx === 0 || !userValid[idx - 1];
      return { ...pt, cleanMidi: isLeading ? null : getMidi(pt) };
    });

    // Helper: vibrato-canceling moving average (~180ms = ~1 full cycle of 5.5Hz vibrato)
    const smoothVibratoCents = (samples) => {
      const halfW = vibWindowSec / 2;
      return samples.map((s, idx) => {
        let sum = 0;
        let cnt = 0;
        for (let k = idx; k >= 0; k--) {
          if (s.t - samples[k].t > halfW) break;
          sum += samples[k].rawCents;
          cnt++;
        }
        for (let k = idx + 1; k < samples.length; k++) {
          if (samples[k].t - s.t > halfW) break;
          sum += samples[k].rawCents;
          cnt++;
        }
        return { ...s, centerCents: cnt > 0 ? sum / cnt : s.rawCents };
      });
    };

    const frameResults = [];
    const scoredNotes = [];
    let uPtr = 0;

    for (let ni = 0; ni < refNotes.length; ni++) {
      const note = refNotes[ni];
      const dur = Math.max(0, note.endTime - note.startTime);
      const isShortPassing = dur < minScoreNoteDurSec;

      // Advance pointer conservatively
      while (uPtr < userClean.length && userClean[uPtr].t < note.startTime - timingWindowSec - 0.1) {
        uPtr++;
      }

      // Skip grading for very short passing/ornament notes (<160ms)
      if (isShortPassing) {
        scoredNotes.push({
          ...note,
          index: ni,
          duration: Number(dur.toFixed(3)),
          isPassingNote: true,
          coreStart: note.startTime,
          coreEnd: note.endTime,
          scoredFrames: 0,
          totalFrames: 0,
          inTunePct: null,
          medianCents: null,
          medianAbsErr: null,
          hasSlowScoop: false,
          scoopMs: 0,
          scoopDepthCents: 0,
          hasHoldDrift: false,
          driftCents: 0,
          tier: "unscored"
        });
        continue;
      }

      // 1) Collect matched user frames across the note span
      const rawMatched = [];
      let totalGridSteps = 0;
      for (let t = note.startTime; t <= note.endTime - stepSec * 0.4; t += stepSec) {
        totalGridSteps++;
        let bestMidi = null;
        let bestCents = null;
        let bestAbs = Infinity;

        for (let u = uPtr; u < userClean.length; u++) {
          const up = userClean[u];
          if (up.t < t - timingWindowSec) continue;
          if (up.t > t + timingWindowSec) break;
          if (up.cleanMidi === null) continue;
          const c = centsBetween(up.cleanMidi, note.midi, octaveFolded);
          const absC = Math.abs(c);
          if (absC < bestAbs) {
            bestAbs = absC;
            bestCents = c;
            bestMidi = up.cleanMidi;
          }
        }

        if (bestMidi !== null) {
          rawMatched.push({ t: Number(t.toFixed(3)), userMidi: bestMidi, rawCents: bestCents });
        }
      }

      // If too few frames matched (<4 frames / 80ms), treat as missed
      if (rawMatched.length < 4) {
        for (let t = note.startTime; t <= note.endTime - stepSec * 0.4; t += stepSec) {
          frameResults.push({
            t: Number(t.toFixed(3)),
            refMidi: note.midi,
            userMidi: null,
            cents: null,
            tier: "missed",
            noteIndex: ni,
            isCore: true
          });
        }
        scoredNotes.push({
          ...note,
          index: ni,
          duration: Number(dur.toFixed(3)),
          isPassingNote: false,
          coreStart: note.startTime,
          coreEnd: note.endTime,
          scoredFrames: 0,
          totalFrames: totalGridSteps,
          inTunePct: 0,
          medianCents: null,
          medianAbsErr: null,
          hasSlowScoop: false,
          scoopMs: 0,
          scoopDepthCents: 0,
          hasHoldDrift: false,
          driftCents: 0,
          tier: "missed"
        });
        continue;
      }

      // 2) Apply 180ms vibrato-centering moving average
      const vibCentered = smoothVibratoCents(rawMatched);

      // 3) Define Steady-State Core (forgiving onset scoop grace + release tail trim)
      const attackTrim = Math.min(0.13, dur * 0.22);
      const releaseTrim = Math.min(0.08, dur * 0.12);
      const coreStart = note.startTime + attackTrim;
      const coreEnd = note.endTime - releaseTrim;

      let coreSamples = vibCentered.filter((s) => s.t >= coreStart && s.t <= coreEnd);
      if (coreSamples.length < 3) {
        // Fallback for shorter notes (~160-240ms): keep the middle 60% of matched frames
        const cut = Math.floor(vibCentered.length * 0.2);
        coreSamples = vibCentered.slice(cut, Math.max(cut + 1, vibCentered.length - cut));
      }

      const coreCentsList = coreSamples.map((s) => s.centerCents);
      const noteMedCents = Math.round(median(coreCentsList));
      const noteMedAbs = Math.round(median(coreCentsList.map(Math.abs)));

      let coreGood = 0;
      coreSamples.forEach((s) => {
        const absC = Math.abs(s.centerCents);
        const tier = absC <= inTuneCents ? "good" : absC <= closeCents ? "close" : "off";
        if (tier === "good") coreGood++;
        frameResults.push({
          t: s.t,
          refMidi: note.midi,
          userMidi: s.userMidi,
          cents: Math.round(s.centerCents),
          tier,
          noteIndex: ni,
          isCore: true
        });
      });

      const notePct = Math.round((coreGood / coreSamples.length) * 100);
      let noteTier = "off";
      if (Math.abs(noteMedCents) <= inTuneCents || notePct >= 75) noteTier = "good";
      else if (Math.abs(noteMedCents) <= closeCents || notePct >= 45) noteTier = "close";

      // 4) Chronological user frames inside this note (no future-peeking timing window!)
      // Used strictly for expressive Scoop & Hold-Drift diagnostics so real pitch trajectory is preserved.
      const chronoFrames = [];
      for (let u = uPtr; u < userClean.length; u++) {
        const up = userClean[u];
        if (up.t < note.startTime - 0.04) continue;
        if (up.t > note.endTime + 0.04) break;
        if (up.cleanMidi === null) continue;
        chronoFrames.push({
          t: up.t,
          userMidi: up.cleanMidi,
          rawCents: centsBetween(up.cleanMidi, note.midi, octaveFolded)
        });
      }

      // Separate Diagnostic A: Slow Onset Scoop (only on notes that actually settle on/near pitch!)
      let hasSlowScoop = false;
      let scoopMs = 0;
      let scoopDepthCents = 0;
      let settledAtTime = coreStart;
      if (dur >= 0.28 && noteTier !== "off" && chronoFrames.length >= 8) {
        const firstSettledIdx = chronoFrames.findIndex((s) => Math.abs(s.rawCents) <= inTuneCents);
        if (firstSettledIdx >= 4) {
          const attackSlice = chronoFrames.slice(0, firstSettledIdx);
          const minAttackCents = Math.min(...attackSlice.map((s) => s.rawCents));
          const durScoopSec = chronoFrames[firstSettledIdx].t - chronoFrames[0].t;
          if (minAttackCents <= -45 && durScoopSec >= 0.16 && durScoopSec / dur >= 0.22) {
            hasSlowScoop = true;
            scoopMs = Math.round(durScoopSec * 1000);
            scoopDepthCents = Math.round(Math.abs(minAttackCents));
            settledAtTime = Math.max(coreStart, chronoFrames[firstSettledIdx].t);
          }
        }
      }

      // Separate Diagnostic B: Intra-Note Hold Drift (sustained notes >= 0.38s, measured AFTER settling)
      let hasHoldDrift = false;
      let driftCents = 0;
      if (dur >= 0.38 && chronoFrames.length >= 12) {
        const chronoVib = smoothVibratoCents(chronoFrames);
        const chronoCore = chronoVib.filter((s) => s.t >= settledAtTime && s.t <= coreEnd);
        if (chronoCore.length >= 10) {
          // Compare first third vs last third of steady-state core to measure real sustained sag/creep
          const third = Math.max(3, Math.floor(chronoCore.length / 3));
          const earlyMed = median(chronoCore.slice(0, third).map((s) => s.centerCents));
          const lateMed = median(chronoCore.slice(chronoCore.length - third).map((s) => s.centerCents));
          driftCents = Math.round(lateMed - earlyMed);
          if (Math.abs(driftCents) >= 16) {
            hasHoldDrift = true;
          }
        }
      }

      scoredNotes.push({
        ...note,
        index: ni,
        duration: Number(dur.toFixed(3)),
        isPassingNote: false,
        coreStart: Number(coreStart.toFixed(3)),
        coreEnd: Number(coreEnd.toFixed(3)),
        scoredFrames: coreSamples.length,
        totalFrames: totalGridSteps,
        inTunePct: notePct,
        medianCents: noteMedCents,
        medianAbsErr: noteMedAbs,
        hasSlowScoop,
        scoopMs,
        scoopDepthCents,
        hasHoldDrift,
        driftCents,
        tier: noteTier
      });
    }

    // Build clean user plot points:
    // - Inside an evaluable note's Steady-State Core -> colored by vibrato-centered core accuracy
    // - On onset scoops, release tails, or passing notes (<160ms) -> "edge" (soft translucent phrasing cue!)
    const userPlotPoints = [];
    const evaluableNotes = scoredNotes.filter((n) => !n.isPassingNote);
    let nIdx = 0;

    // Pre-compute light 180ms vibrato-centered midi for smooth visual coloring
    const halfVib = vibWindowSec / 2;
    const userPlotCentered = userClean.map((up, idx) => {
      if (up.cleanMidi === null) return null;
      let sum = 0, cnt = 0;
      for (let k = idx; k >= 0; k--) {
        if (up.t - userClean[k].t > halfVib) break;
        if (userClean[k].cleanMidi === null || Math.abs(userClean[k].cleanMidi - up.cleanMidi) > 1.8) break;
        sum += userClean[k].cleanMidi;
        cnt++;
      }
      for (let k = idx + 1; k < userClean.length; k++) {
        if (userClean[k].t - up.t > halfVib) break;
        if (userClean[k].cleanMidi === null || Math.abs(userClean[k].cleanMidi - up.cleanMidi) > 1.8) break;
        sum += userClean[k].cleanMidi;
        cnt++;
      }
      return cnt > 0 ? sum / cnt : up.cleanMidi;
    });

    for (let u = 0; u < userClean.length; u++) {
      const up = userClean[u];
      if (up.cleanMidi === null) {
        userPlotPoints.push({ t: up.t, midi: null, tier: "silent" });
        continue;
      }
      while (nIdx < evaluableNotes.length && evaluableNotes[nIdx].endTime < up.t - timingWindowSec) {
        nIdx++;
      }

      let bestAbs = Infinity;
      let bestTier = "gap";
      let insideCore = false;
      let insideAnyNote = false;

      for (let k = nIdx; k < evaluableNotes.length; k++) {
        const rn = evaluableNotes[k];
        if (rn.startTime > up.t + timingWindowSec) break;
        insideAnyNote = true;
        const inThisCore = up.t >= rn.coreStart - 0.03 && up.t <= rn.coreEnd + 0.03;
        if (!inThisCore) continue;
        insideCore = true;
        const evalMidi = userPlotCentered[u] !== null ? userPlotCentered[u] : up.cleanMidi;
        const c = Math.abs(centsBetween(evalMidi, rn.midi, octaveFolded));
        if (c < bestAbs) {
          bestAbs = c;
          bestTier = c <= inTuneCents ? "good" : c <= closeCents ? "close" : "off";
        }
      }

      userPlotPoints.push({
        t: up.t,
        midi: up.cleanMidi,
        tier: insideCore ? bestTier : (insideAnyNote ? "edge" : "gap")
      });
    }

    const scored = frameResults.filter((f) => f.cents !== null);
    const refVoicedCount = frameResults.length;
    const goodCount = scored.filter((f) => f.tier === "good").length;
    const closeCount = scored.filter((f) => f.tier === "close").length;
    const offCount = scored.filter((f) => f.tier === "off").length;

    const inTunePct = scored.length > 0 ? Math.round((goodCount / scored.length) * 100) : 0;
    const closeOrBetterPct = scored.length > 0 ? Math.round(((goodCount + closeCount) / scored.length) * 100) : 0;
    const coveragePct = refVoicedCount > 0 ? Math.round((scored.length / refVoicedCount) * 100) : 0;
    const medianAbsErr = scored.length > 0 ? Math.round(median(scored.map((f) => Math.abs(f.cents)))) : null;
    const medianBias = scored.length > 0 ? Math.round(median(scored.map((f) => f.cents))) : null;

    const skippedShortNotes = scoredNotes.filter((n) => n.isPassingNote).length;
    const slowScoopCount = scoredNotes.filter((n) => n.hasSlowScoop).length;
    const holdDriftCount = scoredNotes.filter((n) => n.hasHoldDrift).length;

    // Group MIDI notes into phrases separated by > pauseGapSec
    const phrases = [];
    let pNotes = [];
    const finalizePhrase = () => {
      if (pNotes.length === 0) return;
      const evalInPhrase = pNotes.filter((n) => !n.isPassingNote);
      if (evalInPhrase.length === 0) {
        pNotes = [];
        return;
      }
      const startTime = pNotes[0].startTime;
      const endTime = pNotes[pNotes.length - 1].endTime;
      const pFrames = frameResults.filter((f) => f.t >= startTime - 0.001 && f.t <= endTime + 0.001);
      const pScored = pFrames.filter((f) => f.cents !== null);
      const pGood = pScored.filter((f) => f.tier === "good").length;
      const pPct = pScored.length > 0 ? Math.round((pGood / pScored.length) * 100) : 0;
      const pMedAbs = pScored.length > 0 ? Math.round(median(pScored.map((f) => Math.abs(f.cents)))) : null;
      const pBias = pScored.length > 0 ? Math.round(median(pScored.map((f) => f.cents))) : null;
      const minMidi = Math.min(...evalInPhrase.map((n) => n.midi));
      const maxMidi = Math.max(...evalInPhrase.map((n) => n.midi));

      // Worst evaluable note by steady-state core error (not a random transition spike!)
      let worstNote = null;
      for (const n of evalInPhrase) {
        if (n.medianCents === null) continue;
        if (!worstNote || Math.abs(n.medianCents) > Math.abs(worstNote.medianCents)) worstNote = n;
      }
      const worstPoint = worstNote
        ? { refMidi: worstNote.midi, cents: worstNote.medianCents, t: worstNote.startTime }
        : null;

      const phraseScoops = evalInPhrase.filter((n) => n.hasSlowScoop);
      const phraseDrifts = evalInPhrase.filter((n) => n.hasHoldDrift);
      const worstDriftNote = phraseDrifts.length > 0
        ? phraseDrifts.sort((a, b) => Math.abs(b.driftCents) - Math.abs(a.driftCents))[0]
        : null;

      phrases.push({
        index: phrases.length + 1,
        startTime,
        endTime,
        inTunePct: pPct,
        scoredFrames: pScored.length,
        refFrames: pFrames.length,
        medianAbsErr: pMedAbs,
        medianBias: pBias,
        minMidi,
        maxMidi,
        worstPoint,
        noteCount: evalInPhrase.length,
        slowScoopCount: phraseScoops.length,
        holdDriftCount: phraseDrifts.length,
        worstDriftNote: worstDriftNote
          ? { noteName: worstDriftNote.noteName, driftCents: worstDriftNote.driftCents }
          : null
      });
      pNotes = [];
    };

    for (const sn of scoredNotes) {
      if (pNotes.length > 0 && sn.startTime - pNotes[pNotes.length - 1].endTime > pauseGapSec) {
        finalizePhrase();
      }
      pNotes.push(sn);
    }
    finalizePhrase();

    return {
      mode: "midi-notes",
      inTunePct,
      closeOrBetterPct,
      coveragePct,
      goodCount,
      closeCount,
      offCount,
      scoredFrames: scored.length,
      refVoicedFrames: refVoicedCount,
      medianAbsErr,
      medianBias,
      evaluatedNotes: evaluableNotes.length,
      skippedShortNotes,
      slowScoopCount,
      holdDriftCount,
      frameResults,
      scoredNotes,
      userPlotPoints,
      phrases
    };
  }

  // ------------------------------------------------------------
  // Vocal Scale Segmentation (aligns free-tempo sung notes to target MIDIs)
  // Uses monotonic dynamic programming so you don't need a rigid metronome!
  // ------------------------------------------------------------
  function scoreFreeScale(points, targetMidis, { inTuneCents = 25, closeCents = 45 } = {}) {
    const voiced = points.filter((p) => (p.smoothMidi ?? p.midi) !== null);
    const M = targetMidis.length;
    const N = voiced.length;

    if (N < M * 2) {
      return {
        ok: false,
        reason: "Too little singing detected — try singing a bit louder or closer to the mic.",
        notes: targetMidis.map((m, idx) => ({
          index: idx,
          targetMidi: m,
          sungMidi: null,
          cents: null,
          tier: "missed",
          startTime: null,
          endTime: null
        })),
        overallPct: 0,
        medianAbsErr: null
      };
    }

    // Monotonic DP: assign each voiced frame i (0..N-1) to target note j (0..M-1)
    // minimizing squared pitch distance + small transition penalty to prevent jitter
    const INF = 1e12;
    const dp = Array.from({ length: N }, () => new Float64Array(M).fill(INF));
    const back = Array.from({ length: N }, () => new Int16Array(M).fill(-1));

    const midis = voiced.map((p) => p.smoothMidi ?? p.midi);
    const STAY_COST = 0;
    const STEP_COST = 0.25; // Encourages clean sustained plateaus

    dp[0][0] = Math.pow(midis[0] - targetMidis[0], 2);

    for (let i = 1; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const err = Math.pow(midis[i] - targetMidis[j], 2);
        // Option 1: stay on note j
        let bestCost = dp[i - 1][j] + STAY_COST;
        let bestPrev = j;

        // Option 2: advance from note j-1 -> j
        if (j > 0) {
          const stepCandidate = dp[i - 1][j - 1] + STEP_COST;
          if (stepCandidate < bestCost) {
            bestCost = stepCandidate;
            bestPrev = j - 1;
          }
        }

        dp[i][j] = bestCost + err;
        back[i][j] = bestPrev;
      }
    }

    // Backtrack from end (best note near the end, preferring completing the scale)
    let curNote = M - 1;
    if (dp[N - 1][M - 1] >= INF / 2) {
      let bestEnd = 0;
      for (let j = 1; j < M; j++) {
        if (dp[N - 1][j] < dp[N - 1][bestEnd]) bestEnd = j;
      }
      curNote = bestEnd;
    }

    const assigned = new Int16Array(N);
    for (let i = N - 1; i >= 0; i--) {
      assigned[i] = curNote;
      curNote = back[i][curNote];
      if (curNote < 0) curNote = 0;
    }

    // Group frames per target note and trim 15% from each edge (transition scoops)
    const buckets = Array.from({ length: M }, () => []);
    for (let i = 0; i < N; i++) {
      buckets[assigned[i]].push(voiced[i]);
    }

    const notes = targetMidis.map((targetMidi, idx) => {
      const frames = buckets[idx];
      if (frames.length < 2) {
        return {
          index: idx,
          targetMidi,
          sungMidi: null,
          cents: null,
          tier: "missed",
          startTime: null,
          endTime: null
        };
      }
      const trim = Math.floor(frames.length * 0.15);
      const core = frames.slice(trim, Math.max(trim + 1, frames.length - trim));
      const medMidi = median(core.map((p) => p.smoothMidi ?? p.midi));
      const cents = Math.round((medMidi - targetMidi) * 100);
      const absC = Math.abs(cents);
      const tier = absC <= inTuneCents ? "good" : absC <= closeCents ? "close" : "off";

      return {
        index: idx,
        targetMidi,
        sungMidi: Number(medMidi.toFixed(3)),
        cents,
        tier,
        startTime: frames[0].t,
        endTime: frames[frames.length - 1].t
      };
    });

    const scoredNotes = notes.filter((n) => n.cents !== null);
    const goodNotes = scoredNotes.filter((n) => n.tier === "good").length;
    const overallPct = Math.round((goodNotes / targetMidis.length) * 100);
    const medianAbsErr = scoredNotes.length > 0
      ? Math.round(median(scoredNotes.map((n) => Math.abs(n.cents))))
      : null;

    return { ok: true, notes, overallPct, medianAbsErr };
  }

  // ------------------------------------------------------------
  // Timed Grid Scorer (for 100/110 BPM Eighth-Note Runs)
  // Evaluates each note slot against its exact scheduled time window
  // ------------------------------------------------------------
  function scoreTimedRun(points, targetMidis, {
    startOffsetSec = 0,
    noteDurSec = 0.3,
    inTuneCents = 28,
    closeCents = 50
  } = {}) {
    const notes = targetMidis.map((targetMidi, idx) => {
      const slotStart = startOffsetSec + idx * noteDurSec;
      const slotEnd = slotStart + noteDurSec;
      // Focus on central 70% of each eighth note to avoid transition glide edges
      const coreStart = slotStart + noteDurSec * 0.15;
      const coreEnd = slotEnd - noteDurSec * 0.15;

      const inCore = points.filter(
        (p) => p.t >= coreStart && p.t <= coreEnd && (p.smoothMidi ?? p.midi) !== null
      );
      const fallback = inCore.length > 0
        ? inCore
        : points.filter((p) => p.t >= slotStart && p.t <= slotEnd && (p.smoothMidi ?? p.midi) !== null);

      if (fallback.length === 0) {
        return {
          index: idx,
          targetMidi,
          sungMidi: null,
          cents: null,
          tier: "missed",
          startTime: slotStart,
          endTime: slotEnd
        };
      }

      const medMidi = median(fallback.map((p) => p.smoothMidi ?? p.midi));
      const cents = Math.round((medMidi - targetMidi) * 100);
      const absC = Math.abs(cents);
      const tier = absC <= inTuneCents ? "good" : absC <= closeCents ? "close" : "off";

      return {
        index: idx,
        targetMidi,
        sungMidi: Number(medMidi.toFixed(3)),
        cents,
        tier,
        startTime: slotStart,
        endTime: slotEnd
      };
    });

    const scored = notes.filter((n) => n.cents !== null);
    const good = scored.filter((n) => n.tier === "good").length;
    const overallPct = Math.round((good / targetMidis.length) * 100);
    const medianAbsErr = scored.length > 0
      ? Math.round(median(scored.map((n) => Math.abs(n.cents))))
      : null;

    return { ok: scored.length > 0, notes, overallPct, medianAbsErr };
  }

  // ------------------------------------------------------------
  // Encode Float32 PCM mono samples -> WAV Blob (for pitch-preserved 0.5x playback!)
  // ------------------------------------------------------------
  function encodeWavBlob(samples, sampleRate) {
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  // ------------------------------------------------------------
  // Raw PCM Microphone Recorder (disables call-DSP that kills sustained vowels)
  // ------------------------------------------------------------
  class RawMicRecorder {
    constructor() {
      this.stream = null;
      this.ctx = null;
      this.source = null;
      this.processor = null;
      this.silentGain = null;
      this.chunks = [];
      this.sampleRate = 44100;
      this.isRecording = false;
      this.onLevel = null;
      this.onLivePitch = null;
      this._liveBuf = new Float32Array(2048);
      this._livePos = 0;
    }

    async requestPermission() {
      if (this.stream && this.stream.active) return true;
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
      return true;
    }

    async start({ onLevel = null, onLivePitch = null } = {}) {
      await this.requestPermission();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!this.ctx || this.ctx.state === "closed") {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }

      this.sampleRate = this.ctx.sampleRate;
      this.chunks = [];
      this.onLevel = onLevel;
      this.onLivePitch = onLivePitch;
      this._livePos = 0;
      this.isRecording = true;

      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.processor = this.ctx.createScriptProcessor(2048, 1, 1);
      this.silentGain = this.ctx.createGain();
      this.silentGain.gain.value = 0;

      this.processor.onaudioprocess = (e) => {
        if (!this.isRecording) return;
        const input = e.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        this.chunks.push(copy);

        const rms = computeRms(copy);
        if (this.onLevel) this.onLevel(rms);

        if (this.onLivePitch) {
          const res = detectPitchYIN(copy, this.sampleRate, { rmsGate: 0.014 });
          this.onLivePitch(res);
        }
      };

      this.source.connect(this.processor);
      this.processor.connect(this.silentGain);
      this.silentGain.connect(this.ctx.destination);
    }

    stop(trimStartSec = 0) {
      this.isRecording = false;
      if (this.processor) {
        this.processor.disconnect();
        this.processor.onaudioprocess = null;
        this.processor = null;
      }
      if (this.source) {
        this.source.disconnect();
        this.source = null;
      }
      if (this.silentGain) {
        this.silentGain.disconnect();
        this.silentGain = null;
      }

      const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let pos = 0;
      for (const c of this.chunks) {
        merged.set(c, pos);
        pos += c.length;
      }

      const trimSamples = Math.max(0, Math.min(merged.length - 1, Math.round(trimStartSec * this.sampleRate)));
      const trimmed = trimSamples > 0 ? merged.subarray(trimSamples) : merged;

      const audioBuffer = this.ctx
        ? this.ctx.createBuffer(1, Math.max(1, trimmed.length), this.sampleRate)
        : null;
      if (audioBuffer && trimmed.length > 0) {
        audioBuffer.getChannelData(0).set(trimmed);
      }

      const wavBlob = encodeWavBlob(trimmed, this.sampleRate);
      return {
        samples: trimmed,
        sampleRate: this.sampleRate,
        durationSec: trimmed.length / this.sampleRate,
        audioBuffer,
        wavBlob
      };
    }

    release() {
      this.stop();
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
    }
  }

  global.PitchEngine = {
    NOTE_NAMES,
    TONE_NAMES,
    freqToMidi,
    midiToFreq,
    midiToDisplayName,
    midiToToneName,
    centsBetween,
    median,
    computeRms,
    detectPitchYIN,
    audioBufferToMono,
    smoothContour,
    extractPitchContour,
    extractMidiNotesFromContour,
    scoreAgainstReference,
    scoreAgainstMidiNotes,
    scoreFreeScale,
    scoreTimedRun,
    encodeWavBlob,
    RawMicRecorder
  };
})(typeof window !== "undefined" ? window : globalThis);
