// ============================================================
// Shared Studio State Bridge (localStorage + Google Sheets 2-Way Sync)
// Syncs Daily Rings, Weekly Rhythm, Activity Log, Trend Series,
// Skipped Stages, Mascot Stage & Tour Map, Vocal Tiers/Ghosts,
// and Song Phrase Heat-Maps + 8-Step Campaign across all apps.
// ============================================================

(function (global) {
  "use strict";

  const STUDIO_KEY = "musicStudioState_v1";
  const SYNC_CONFIG_KEY = "musicStudioSyncConfig_v1";
  const SOLFEGE_PROGRESS_KEY = "solfegeTrainerProgress_v1";
  const SOLFEGE_SETTINGS_KEY = "solfegeTrainerSettings_v2";
  const SIGHTSING_PROGRESS_KEY = "sightSingProgress_v1";
  const ECHO_PROGRESS_KEY = "delayedEchoProgress_v1";
  const SIGHTSING_SETTINGS_KEY = "sightSingSettings_v1";
  const VOCAL_GOALS_KEY = "vocalTrainerGoals_v1";
  const SCORER_HISTORY_KEY = "pitchScorerHistory_v1";
  const TRIAL_QUEUE_KEY = "musicStudioTrialQueue_v1";
  const TRIAL_ARCHIVE_KEY = "musicStudioLocalTrials_v1";

  const TRIAL_SCHEMAS = {
    EarTrials: [
      "TrialId", "Timestamp", "Date", "SessionId", "TrialInSession",
      "Mode", "WarmupPhase", "StageId", "Key", "RootMidi",
      "CadencePlayed", "Speed", "TargetOffsets", "TargetSolfege", "GuessedSolfege",
      "IsPerfect", "NoteAcc", "RtMs", "Replays", "FatigueTier"
    ],
    SingTrials: [
      "TrialId", "Timestamp", "Date", "SessionId", "App",
      "StageOrDrill", "EchoDelaySec", "RootNote", "TargetMidis", "TargetSolfege",
      "InTunePct", "MedianAbsErr", "MedianBias", "NoteErrorsCents", "ResultTier"
    ],
    SongTakes: [
      "TrialId", "Timestamp", "Date", "SongName", "Mode",
      "StartSec", "EndSec", "Speed", "RefBlend", "EchoHoldSec",
      "InTunePct", "CloseOrBetterPct", "MedianAbsErr", "MedianBias",
      "EvalNotes", "SkippedShort", "SlowScoops", "HoldDrifts"
    ]
  };

  const DAILY_TARGETS = {
    ear: 25,
    echo: 5,
    sight: 5,
    // Legacy targets kept for archived vocaltrainer/pitchscorer compatibility
    voice: 3,
    song: 1
  };

  const SONG_CAMPAIGN_STEPS = [
    "Pitch correctness with Bruno Mars singing",
    "Pitch correctness with instrumental only",
    "Pitch correctness with reference pitches/cadences only",
    "Identify bridges — correct pitch & voice register",
    "Integrate the words, line by line",
    "Record a strong performance line by line",
    "Record a strong performance one verse/chorus at a time",
    "Record a strong performance all the way through without stopping"
  ];

  // 5-Venue Concert Tour World Map (connects Ear · Delayed Echo · Sight-Sing across all 5 Key-Sense Phases!)
  const TOUR_VENUES = [
    {
      id: "v1",
      num: 1,
      name: "Bedroom Practice",
      icon: "🏠",
      earStages: [1, 2],
      subtitle: "Phase 1 · 1-Note Key Sense (Major & Full Range)"
    },
    {
      id: "v2",
      num: 2,
      name: "Coffeehouse Open Mic",
      icon: "☕",
      earStages: [3, 4, 5, 6],
      subtitle: "Phase 2 · 2-Note Free-Entry Phrases"
    },
    {
      id: "v3",
      num: 3,
      name: "Underground Jazz Club",
      icon: "🎷",
      earStages: [7, 8],
      subtitle: "Phase 3 · 3-Note Diatonic Melodies"
    },
    {
      id: "v4",
      num: 4,
      name: "City Theater",
      icon: "🎭",
      earStages: [9, 10, 11],
      subtitle: "Phase 4 · Chromatic Color in Key (1→2→3 Notes)"
    },
    {
      id: "v5",
      num: 5,
      name: "Sold-Out Arena",
      icon: "🏟️",
      earStages: [12, 13],
      subtitle: "Phase 5 · 4-Note Melodic Mastery"
    }
  ];

  function getDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function defaultState() {
    return {
      updatedAt: Date.now(),
      daily: {},            // "YYYY-MM-DD": { ear, earRight, voice, voiceErrSum, voiceErrN, song, songBestPct }
      log: [],              // [{ ts, date, pillar, title, metric, detail }] (up to 150 recent events)
      ear: {
        bestCombo: 0,
        bestSurvival: {},   // stageId -> best survival score
        nemesisCleared: 0,
        goldCrowns: {},     // stageId -> true
        skippedStages: {}   // stageId -> true
      },
      sightSing: {
        bestCombo: 0,
        goldCrowns: {},     // stageId -> true
        skippedStages: {}   // stageId -> true
      },
      echo: {
        bestCombo: 0,
        goldCrowns: {},     // stageId -> true
        skippedStages: {}   // stageId -> true
      },
      vocal: {
        keyTiers: {},       // goalId -> { midi: { tier, bestPct, bestErr } }
        vowelLocks: {},     // midi -> true
        ghostRuns: {}       // "preset-midi" -> { pct, medianErr, points }
      },
      song: {
        activeSongName: "Risk It All",
        phraseBest: {},     // songKey -> { phraseIndex: { bestPct, startTime, endTime, crossesBridge } }
        fullBest: {},       // songKey -> bestPct
        sections: {},       // songKey -> [{ id, name, startSec, endSec }]
        driveLinks: { ref: "", inst: "" }, // Stored locally + in your private Sheet only
        campaign: Array(SONG_CAMPAIGN_STEPS.length).fill(false)
      }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STUDIO_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        updatedAt: Number(parsed.updatedAt) || Date.now(),
        daily: parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {},
        log: Array.isArray(parsed.log) ? parsed.log : [],
        ear: {
          bestCombo: Number(parsed.ear?.bestCombo) || 0,
          bestSurvival: parsed.ear?.bestSurvival && typeof parsed.ear.bestSurvival === "object" ? parsed.ear.bestSurvival : {},
          nemesisCleared: Number(parsed.ear?.nemesisCleared) || 0,
          goldCrowns: parsed.ear?.goldCrowns && typeof parsed.ear.goldCrowns === "object" ? parsed.ear.goldCrowns : {},
          skippedStages: parsed.ear?.skippedStages && typeof parsed.ear.skippedStages === "object" ? parsed.ear.skippedStages : {}
        },
        sightSing: {
          bestCombo: Number(parsed.sightSing?.bestCombo) || 0,
          goldCrowns: parsed.sightSing?.goldCrowns && typeof parsed.sightSing.goldCrowns === "object" ? parsed.sightSing.goldCrowns : {},
          skippedStages: parsed.sightSing?.skippedStages && typeof parsed.sightSing.skippedStages === "object" ? parsed.sightSing.skippedStages : {}
        },
        echo: {
          bestCombo: Number(parsed.echo?.bestCombo) || 0,
          goldCrowns: parsed.echo?.goldCrowns && typeof parsed.echo.goldCrowns === "object" ? parsed.echo.goldCrowns : {},
          skippedStages: parsed.echo?.skippedStages && typeof parsed.echo.skippedStages === "object" ? parsed.echo.skippedStages : {}
        },
        vocal: {
          keyTiers: parsed.vocal?.keyTiers && typeof parsed.vocal.keyTiers === "object" ? parsed.vocal.keyTiers : {},
          vowelLocks: parsed.vocal?.vowelLocks && typeof parsed.vocal.vowelLocks === "object" ? parsed.vocal.vowelLocks : {},
          ghostRuns: parsed.vocal?.ghostRuns && typeof parsed.vocal.ghostRuns === "object" ? parsed.vocal.ghostRuns : {}
        },
        song: {
          activeSongName: parsed.song?.activeSongName || "Risk It All",
          phraseBest: parsed.song?.phraseBest && typeof parsed.song.phraseBest === "object" ? parsed.song.phraseBest : {},
          fullBest: parsed.song?.fullBest && typeof parsed.song.fullBest === "object" ? parsed.song.fullBest : {},
          sections: parsed.song?.sections && typeof parsed.song.sections === "object" ? parsed.song.sections : {},
          driveLinks: parsed.song?.driveLinks && typeof parsed.song.driveLinks === "object"
            ? { ref: String(parsed.song.driveLinks.ref || ""), inst: String(parsed.song.driveLinks.inst || "") }
            : { ref: "", inst: "" },
          campaign: Array.isArray(parsed.song?.campaign) && parsed.song.campaign.length === SONG_CAMPAIGN_STEPS.length
            ? parsed.song.campaign.map(Boolean)
            : base.song.campaign
        }
      };
    } catch {
      return defaultState();
    }
  }

  function saveState(st, { triggerAutoSync = false, logEntry = null } = {}) {
    st.updatedAt = Date.now();
    try {
      localStorage.setItem(STUDIO_KEY, JSON.stringify(st));
    } catch {
      // Ignore storage quota errors
    }
    if (triggerAutoSync) {
      scheduleAutoPush(logEntry);
    }
  }

  function ensureToday(st) {
    const key = getDateKey();
    if (!st.daily[key]) {
      st.daily[key] = {
        ear: 0, earRight: 0, earScored: 0, earScoredRight: 0,
        echo: 0, sightSing: 0,
        voice: 0, voiceErrSum: 0, voiceErrN: 0, song: 0, songBestPct: null
      };
    }
    const d = st.daily[key];
    if (typeof d.earRight !== "number") d.earRight = 0;
    if (typeof d.earScored !== "number") d.earScored = 0;
    if (typeof d.earScoredRight !== "number") d.earScoredRight = 0;
    if (typeof d.echo !== "number") d.echo = 0;
    if (typeof d.sightSing !== "number") d.sightSing = 0;
    if (typeof d.voiceErrSum !== "number") d.voiceErrSum = 0;
    if (typeof d.voiceErrN !== "number") d.voiceErrN = 0;
    return d;
  }

  function appendLog(st, { pillar, title, metric, detail = "" }) {
    const entry = {
      ts: Date.now(),
      date: getDateKey(),
      pillar,
      title,
      metric,
      detail
    };
    st.log.unshift(entry);
    if (st.log.length > 150) st.log.pop();
    return entry;
  }

  // --- Recorders called by the trainers ---
  function recordEarTrial({ count = 1, isPerfect = false, combo = 0, stageId = null, goldCrown = false, stageLabel = "", isWarmup = false } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.ear += count;
    if (isPerfect) today.earRight += count;
    if (!isWarmup) {
      today.earScored += count;
      if (isPerfect) today.earScoredRight += count;
    }
    if (combo > st.ear.bestCombo) st.ear.bestCombo = combo;
    if (stageId && goldCrown) st.ear.goldCrowns[stageId] = true;

    let logEntry = null;
    // Log meaningful ear milestones on scored trials only (keeps Warm-Up from inflating daily accuracy!)
    if (!isWarmup && today.earScored > 0 && today.earScored % 25 === 0) {
      const pct = Math.round((today.earScoredRight / today.earScored) * 100);
      logEntry = appendLog(st, {
        pillar: "ear",
        title: stageLabel ? `Ear Milestone · ${stageLabel}` : "Ear Training Block",
        metric: `${pct}% (${today.earScored} today)`,
        detail: combo >= 5 ? `Active combo ${combo}×` : "Daily Ear ring progress"
      });
    } else if (!isWarmup && goldCrown && stageId) {
      logEntry = appendLog(st, {
        pillar: "ear",
        title: `Gold Crown Unlocked · ${stageLabel || stageId}`,
        metric: "👑 ≥92%",
        detail: "200-trial Gold Mastery"
      });
    }

    saveState(st, { triggerAutoSync: Boolean(logEntry) || today.ear % 10 === 0, logEntry });
    return st;
  }

  function toggleStageSkipped(stageId) {
    const st = loadState();
    if (st.ear.skippedStages[stageId]) {
      delete st.ear.skippedStages[stageId];
    } else {
      st.ear.skippedStages[stageId] = true;
    }
    saveState(st, { triggerAutoSync: true });
    return Boolean(st.ear.skippedStages[stageId]);
  }

  function isStageSkipped(stageId) {
    const st = loadState();
    return Boolean(st.ear.skippedStages[stageId]);
  }

  function recordSightSingTrial({ mode = "sight", isPerfect = false, pct = 0, medianErr = null, combo = 0, stageId = null, stageLabel = "", goldCrown = false } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    const isEcho = mode === "echo";

    if (isEcho) {
      today.echo += 1;
    } else {
      today.sightSing += 1;
    }

    const modeCount = isEcho ? today.echo : today.sightSing;
    const earnedRingCredit = modeCount % 5 === 0;
    if (earnedRingCredit) {
      today.voice += 1; // legacy compatibility
    }

    if (medianErr !== null && Number.isFinite(medianErr)) {
      today.voiceErrSum += medianErr;
      today.voiceErrN += 1;
    }

    const bucket = isEcho ? st.echo : st.sightSing;
    if (combo > bucket.bestCombo) bucket.bestCombo = combo;
    if (stageId && goldCrown) bucket.goldCrowns[stageId] = true;

    let logEntry = null;
    if (earnedRingCredit) {
      logEntry = appendLog(st, {
        pillar: isEcho ? "echo" : "voice",
        title: `${isEcho ? "Delayed Echo Set" : "Sight-Singing Set"}${stageLabel ? ` · ${stageLabel}` : ""}`,
        metric: `${pct}%${medianErr !== null ? ` (${medianErr}¢)` : ""}`,
        detail: `${modeCount} ${isEcho ? "echo" : "sight-sing"} sequences today`
      });
    } else if (goldCrown && stageId) {
      logEntry = appendLog(st, {
        pillar: isEcho ? "echo" : "voice",
        title: `${isEcho ? "Delayed Echo" : "Sight-Singing"} Gold Crown · ${stageLabel || stageId}`,
        metric: "👑 ≥92%",
        detail: "200-trial Mastery"
      });
    }

    saveState(st, { triggerAutoSync: Boolean(logEntry) || modeCount % 5 === 0, logEntry });
    return { earnedRingCredit, todayCount: modeCount };
  }

  function toggleSightSingStageSkipped(stageId, mode = "sight") {
    const st = loadState();
    const bucket = mode === "echo" ? st.echo : st.sightSing;
    if (bucket.skippedStages[stageId]) {
      delete bucket.skippedStages[stageId];
    } else {
      bucket.skippedStages[stageId] = true;
    }
    saveState(st, { triggerAutoSync: true });
    return Boolean(bucket.skippedStages[stageId]);
  }

  function isSightSingStageSkipped(stageId, mode = "sight") {
    const st = loadState();
    const bucket = mode === "echo" ? st.echo : st.sightSing;
    return Boolean(bucket.skippedStages[stageId]);
  }

  function recordSurvivalScore(stageId, score) {
    const st = loadState();
    const prev = st.ear.bestSurvival[stageId] || 0;
    const isPB = score > prev;
    if (isPB) st.ear.bestSurvival[stageId] = score;
    const logEntry = score >= 5
      ? appendLog(st, {
          pillar: "ear",
          title: `3-Heart Survival (${stageId})`,
          metric: `Score ${score}${isPB ? " PB!" : ""}`,
          detail: isPB ? "New Personal Best" : `PB: ${Math.max(prev, score)}`
        })
      : null;
    saveState(st, { triggerAutoSync: true, logEntry });
    return { isPB, best: Math.max(prev, score) };
  }

  function recordNemesisCleared(pairLabel = "") {
    const st = loadState();
    st.ear.nemesisCleared = (st.ear.nemesisCleared || 0) + 1;
    const logEntry = appendLog(st, {
      pillar: "ear",
      title: pairLabel ? `Nemesis Cleared · ${pairLabel}` : "Nemesis Bounty Cleared",
      metric: "5/5 ✓",
      detail: `Total bounties cleared: ${st.ear.nemesisCleared}`
    });
    saveState(st, { triggerAutoSync: true, logEntry });
    return st.ear.nemesisCleared;
  }

  function computeVocalTier(pct, medianErr) {
    if (pct >= 92 && (medianErr === null || medianErr <= 14)) return "gold";
    if (pct >= 85) return "silver";
    if (pct >= 75) return "bronze";
    return null;
  }

  function tierRank(tier) {
    return tier === "gold" ? 3 : tier === "silver" ? 2 : tier === "bronze" ? 1 : 0;
  }

  function recordVoiceDrill({ goalId, midi, noteLabel = "", drillName = "", pct, medianErr = null, zeroDriftLock = false } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.voice += 1;
    if (medianErr !== null && Number.isFinite(medianErr)) {
      today.voiceErrSum += medianErr;
      today.voiceErrN += 1;
    }

    let isNewPB = false;
    let newTier = computeVocalTier(pct, medianErr);

    if (goalId && midi !== undefined) {
      if (!st.vocal.keyTiers[goalId]) st.vocal.keyTiers[goalId] = {};
      const key = String(midi);
      const prev = st.vocal.keyTiers[goalId][key] || { tier: null, bestPct: 0, bestErr: null };
      if (pct > prev.bestPct || (pct === prev.bestPct && medianErr !== null && (prev.bestErr === null || medianErr < prev.bestErr))) {
        isNewPB = prev.bestPct > 0 || pct >= 75;
        prev.bestPct = pct;
        if (medianErr !== null) prev.bestErr = medianErr;
      }
      if (tierRank(newTier) > tierRank(prev.tier)) {
        prev.tier = newTier;
      }
      st.vocal.keyTiers[goalId][key] = prev;
    }

    if (zeroDriftLock && midi !== undefined) {
      st.vocal.vowelLocks[String(midi)] = true;
    }

    const logEntry = appendLog(st, {
      pillar: "voice",
      title: `${drillName || "Vocal Drill"}${noteLabel ? ` · ${noteLabel}` : ""}`,
      metric: `${pct}%${medianErr !== null ? ` (${medianErr}¢)` : ""}`,
      detail: zeroDriftLock ? "Zero-Drift Lock 🔒" : newTier === "gold" ? "Gold Key ★" : newTier ? `${newTier[0].toUpperCase() + newTier.slice(1)} tier` : ""
    });

    saveState(st, { triggerAutoSync: true, logEntry });
    return { isNewPB, tier: newTier };
  }

  function saveGhostRun(runKey, { pct, medianErr, points }) {
    const st = loadState();
    const prev = st.vocal.ghostRuns[runKey];
    const isBetter = !prev || pct > prev.pct || (pct === prev.pct && medianErr !== null && (prev.medianErr === null || medianErr < prev.medianErr));
    if (isBetter && Array.isArray(points) && points.length > 0) {
      const compact = [];
      for (let i = 0; i < points.length; i += 2) {
        const m = points[i].smoothMidi ?? points[i].midi;
        if (m !== null) compact.push([Number(points[i].t.toFixed(2)), Number(m.toFixed(2))]);
      }
      st.vocal.ghostRuns[runKey] = { pct, medianErr, points: compact };
      saveState(st);
      return true;
    }
    return false;
  }

  function getGhostRun(runKey) {
    const st = loadState();
    return st.vocal.ghostRuns[runKey] || null;
  }

  function normalizeSongKey(name) {
    return (name || "default_song").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 48) || "default_song";
  }

  function recordSongScore({ songName, fullPct, medianErr = null, phrases = [], bridgeLow = 64, bridgeHigh = 67, isFullTake = true } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.song += 1;
    if (today.songBestPct === null || fullPct > today.songBestPct) {
      today.songBestPct = fullPct;
    }

    const cleanName = (songName || "Risk It All").replace(/\.[^.]+$/, "");
    const songKey = normalizeSongKey(songName);
    if (songName) st.song.activeSongName = cleanName;

    let fullDelta = null;
    if (isFullTake) {
      const prevFull = st.song.fullBest[songKey];
      if (prevFull !== undefined && fullPct > prevFull) {
        fullDelta = fullPct - prevFull;
      }
      if (prevFull === undefined || fullPct > prevFull) {
        st.song.fullBest[songKey] = fullPct;
      }
    }

    if (!st.song.phraseBest[songKey]) st.song.phraseBest[songKey] = {};
    const improvedPhrases = [];

    phrases.forEach((p) => {
      if (p.scoredFrames < 6) return;
      const pk = String(p.index);
      const prev = st.song.phraseBest[songKey][pk];
      const crossesBridge = p.maxMidi >= bridgeLow && p.minMidi <= bridgeHigh;
      if (!prev || p.inTunePct > prev.bestPct) {
        if (prev && p.inTunePct > prev.bestPct) {
          improvedPhrases.push({ index: p.index, delta: p.inTunePct - prev.bestPct, bestPct: p.inTunePct });
        }
        st.song.phraseBest[songKey][pk] = {
          bestPct: p.inTunePct,
          startTime: p.startTime,
          endTime: p.endTime,
          crossesBridge
        };
      }
    });

    const logEntry = appendLog(st, {
      pillar: "song",
      title: `${cleanName}${isFullTake ? "" : " (Section)"}`,
      metric: `${fullPct}%${medianErr !== null ? ` (${medianErr}¢)` : ""}`,
      detail: fullDelta ? `+${fullDelta}% NEW PB!` : improvedPhrases.length > 0 ? `${improvedPhrases.length} phrase PB${improvedPhrases.length > 1 ? "s" : ""}` : `${phrases.length} phrases scored`
    });

    saveState(st, { triggerAutoSync: true, logEntry });
    return {
      songKey,
      fullDelta,
      improvedPhrases,
      phraseMap: st.song.phraseBest[songKey]
    };
  }

  function getSongPhraseMap(songName) {
    const st = loadState();
    const songKey = normalizeSongKey(songName);
    return st.song.phraseBest[songKey] || {};
  }

  function getSongSections(songName) {
    const st = loadState();
    const songKey = normalizeSongKey(songName);
    return Array.isArray(st.song.sections[songKey]) ? st.song.sections[songKey] : [];
  }

  function saveSongSection(songName, { name, startSec, endSec }) {
    const st = loadState();
    const songKey = normalizeSongKey(songName);
    if (!Array.isArray(st.song.sections[songKey])) st.song.sections[songKey] = [];
    const entry = {
      id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: (name || "Section").trim().slice(0, 32),
      startSec: Number(startSec.toFixed(1)),
      endSec: Number(endSec.toFixed(1))
    };
    st.song.sections[songKey].push(entry);
    st.song.sections[songKey].sort((a, b) => a.startSec - b.startSec);
    saveState(st, { triggerAutoSync: true });
    return st.song.sections[songKey];
  }

  function deleteSongSection(songName, sectionId) {
    const st = loadState();
    const songKey = normalizeSongKey(songName);
    if (Array.isArray(st.song.sections[songKey])) {
      st.song.sections[songKey] = st.song.sections[songKey].filter((s) => s.id !== sectionId);
      saveState(st, { triggerAutoSync: true });
    }
    return st.song.sections[songKey] || [];
  }

  function saveDriveLinks({ ref, inst }) {
    const st = loadState();
    if (ref !== undefined) st.song.driveLinks.ref = String(ref).trim();
    if (inst !== undefined) st.song.driveLinks.inst = String(inst).trim();
    saveState(st, { triggerAutoSync: true });
    return st.song.driveLinks;
  }

  function extractDriveFileId(input) {
    const s = (input || "").trim();
    if (!s) return null;
    const m1 = s.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    if (m2) return m2[1];
    if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
    return null;
  }

  async function fetchDriveAudioViaAppsScript(driveLinkOrId) {
    const cfg = loadSyncConfig();
    if (!cfg.url) {
      throw new Error("Configure your Google Apps Script URL in Studio Hub -> Cloud Sync first.");
    }
    const fileId = extractDriveFileId(driveLinkOrId);
    if (!fileId) {
      throw new Error("Could not find a valid Google Drive file ID in that link.");
    }
    const sep = cfg.url.includes("?") ? "&" : "?";
    const url = `${cfg.url}${sep}action=driveFile&id=${encodeURIComponent(fileId)}&token=${encodeURIComponent(cfg.token || "")}`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.error) throw new Error(data.error);
    if (!data || !data.base64) throw new Error("Apps Script did not return audio data. Make sure you redeployed the updated studio/apps-script-sync.gs!");

    const binStr = atob(data.base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: data.mimeType || "audio/mpeg" });
    return new File([blob], data.name || `drive_${fileId.slice(0, 6)}.m4a`, { type: blob.type });
  }

  function toggleCampaignStep(idx) {
    const st = loadState();
    if (idx >= 0 && idx < st.song.campaign.length) {
      st.song.campaign[idx] = !st.song.campaign[idx];
      const logEntry = st.song.campaign[idx]
        ? appendLog(st, {
            pillar: "song",
            title: `Campaign Step ${idx + 1} Cleared`,
            metric: "✓ Seal",
            detail: SONG_CAMPAIGN_STEPS[idx]
          })
        : null;
      saveState(st, { triggerAutoSync: true, logEntry });
    }
    return st.song.campaign;
  }

  // --- Full Backup Export / Import & Google Sheets 2-Way Sync ---
  function loadSyncConfig() {
    try {
      const p = JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || "{}");
      return {
        url: typeof p.url === "string" ? p.url.trim() : "",
        token: typeof p.token === "string" ? p.token.trim() : "",
        autoSync: p.autoSync !== undefined ? Boolean(p.autoSync) : true,
        lastSyncAt: Number(p.lastSyncAt) || null
      };
    } catch {
      return { url: "", token: "", autoSync: true, lastSyncAt: null };
    }
  }

  function saveSyncConfig(cfg) {
    const next = {
      url: (cfg.url || "").trim(),
      token: (cfg.token || "").trim(),
      autoSync: cfg.autoSync !== undefined ? Boolean(cfg.autoSync) : true,
      lastSyncAt: cfg.lastSyncAt || loadSyncConfig().lastSyncAt || null
    };
    try { localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next)); } catch {}
    return next;
  }

  function exportFullBackup() {
    const safeRead = (k, fallback) => {
      try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
    };
    return {
      schemaVersion: 2,
      exportedAt: Date.now(),
      studioState: loadState(),
      solfegeProgress: safeRead(SOLFEGE_PROGRESS_KEY, {}),
      solfegeSettings: safeRead(SOLFEGE_SETTINGS_KEY, null),
      sightSingProgress: safeRead(SIGHTSING_PROGRESS_KEY, {}),
      delayedEchoProgress: safeRead(ECHO_PROGRESS_KEY, {}),
      sightSingSettings: safeRead(SIGHTSING_SETTINGS_KEY, null),
      vocalGoals: safeRead(VOCAL_GOALS_KEY, {}),
      pitchScorerHistory: safeRead(SCORER_HISTORY_KEY, [])
    };
  }

  function importFullBackup(bundle) {
    if (!bundle || typeof bundle !== "object") {
      throw new Error("Invalid backup file.");
    }
    if (bundle.studioState && typeof bundle.studioState === "object") {
      localStorage.setItem(STUDIO_KEY, JSON.stringify(bundle.studioState));
    }
    if (bundle.solfegeProgress && typeof bundle.solfegeProgress === "object") {
      localStorage.setItem(SOLFEGE_PROGRESS_KEY, JSON.stringify(bundle.solfegeProgress));
    }
    if (bundle.solfegeSettings && typeof bundle.solfegeSettings === "object") {
      localStorage.setItem(SOLFEGE_SETTINGS_KEY, JSON.stringify(bundle.solfegeSettings));
    }
    if (bundle.sightSingProgress && typeof bundle.sightSingProgress === "object") {
      localStorage.setItem(SIGHTSING_PROGRESS_KEY, JSON.stringify(bundle.sightSingProgress));
    }
    if (bundle.delayedEchoProgress && typeof bundle.delayedEchoProgress === "object") {
      localStorage.setItem(ECHO_PROGRESS_KEY, JSON.stringify(bundle.delayedEchoProgress));
    }
    if (bundle.sightSingSettings && typeof bundle.sightSingSettings === "object") {
      localStorage.setItem(SIGHTSING_SETTINGS_KEY, JSON.stringify(bundle.sightSingSettings));
    }
    if (bundle.vocalGoals && typeof bundle.vocalGoals === "object") {
      localStorage.setItem(VOCAL_GOALS_KEY, JSON.stringify(bundle.vocalGoals));
    }
    if (Array.isArray(bundle.pitchScorerHistory)) {
      localStorage.setItem(SCORER_HISTORY_KEY, JSON.stringify(bundle.pitchScorerHistory));
    }
  }

  // ============================================================
  // Lossless Raw Trial Logger (Offline Queue + Batched Sheets Flush)
  // ============================================================
  const sessionTracker = {}; // prefix -> { id, lastTs, count }
  let trialFlushTimer = null;
  let isFlushingTrials = false;

  function makeTrialId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function getSessionContext(prefix = "ear") {
    const now = Date.now();
    const cur = sessionTracker[prefix];
    if (!cur || (now - cur.lastTs) > 15 * 60 * 1000) {
      sessionTracker[prefix] = {
        id: `${prefix}_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        lastTs: now,
        count: 0
      };
    }
    sessionTracker[prefix].lastTs = now;
    sessionTracker[prefix].count += 1;
    return {
      sessionId: sessionTracker[prefix].id,
      trialInSession: sessionTracker[prefix].count
    };
  }

  function loadTrialQueue() {
    try {
      const p = JSON.parse(localStorage.getItem(TRIAL_QUEUE_KEY) || "{}");
      return {
        EarTrials: Array.isArray(p.EarTrials) ? p.EarTrials : [],
        SingTrials: Array.isArray(p.SingTrials) ? p.SingTrials : [],
        SongTakes: Array.isArray(p.SongTakes) ? p.SongTakes : []
      };
    } catch {
      return { EarTrials: [], SingTrials: [], SongTakes: [] };
    }
  }

  function saveTrialQueue(q) {
    try { localStorage.setItem(TRIAL_QUEUE_KEY, JSON.stringify(q)); } catch {}
  }

  function loadLocalArchive() {
    try {
      const p = JSON.parse(localStorage.getItem(TRIAL_ARCHIVE_KEY) || "{}");
      return {
        EarTrials: Array.isArray(p.EarTrials) ? p.EarTrials : [],
        SingTrials: Array.isArray(p.SingTrials) ? p.SingTrials : [],
        SongTakes: Array.isArray(p.SongTakes) ? p.SongTakes : []
      };
    } catch {
      return { EarTrials: [], SingTrials: [], SongTakes: [] };
    }
  }

  function appendLocalArchive(sheetName, rowObj) {
    try {
      const arc = loadLocalArchive();
      if (!arc[sheetName]) arc[sheetName] = [];
      arc[sheetName].push(rowObj);
      // Keep last 2,000 rows per sheet locally (full unlimited history lives in Google Sheets)
      const cap = sheetName === "EarTrials" ? 2000 : 1000;
      if (arc[sheetName].length > cap) {
        arc[sheetName] = arc[sheetName].slice(-cap);
      }
      localStorage.setItem(TRIAL_ARCHIVE_KEY, JSON.stringify(arc));
    } catch {
      // Ignore localStorage quota limits gracefully
    }
  }

  function getPendingCount(q) {
    return (q.EarTrials?.length || 0) + (q.SingTrials?.length || 0) + (q.SongTakes?.length || 0);
  }

  function queueTrialRow(sheetName, fields) {
    if (!TRIAL_SCHEMAS[sheetName]) return null;
    const now = new Date();
    const row = {
      TrialId: makeTrialId(),
      Timestamp: now.toISOString(),
      Date: getDateKey(now),
      ...fields
    };

    const q = loadTrialQueue();
    q[sheetName].push(row);
    // Cap offline queue at 5,000 rows per sheet as an extreme safeguard
    if (q[sheetName].length > 5000) q[sheetName].shift();
    saveTrialQueue(q);
    appendLocalArchive(sheetName, row);

    const cfg = loadSyncConfig();
    if (cfg.url && cfg.autoSync) {
      if (getPendingCount(q) >= 10) {
        if (trialFlushTimer) { clearTimeout(trialFlushTimer); trialFlushTimer = null; }
        flushTrialQueue().catch(() => {});
      } else {
        if (trialFlushTimer) clearTimeout(trialFlushTimer);
        trialFlushTimer = setTimeout(() => {
          trialFlushTimer = null;
          flushTrialQueue().catch(() => {});
        }, 15000);
      }
    }
    return row;
  }

  function logEarTrialRaw(data = {}) {
    const sess = getSessionContext("ear");
    return queueTrialRow("EarTrials", {
      SessionId: data.sessionId || sess.sessionId,
      TrialInSession: data.trialInSession ?? sess.trialInSession,
      Mode: data.mode || "scored",
      WarmupPhase: data.warmupPhase || "",
      StageId: data.stageId || "",
      Key: data.key || "",
      RootMidi: data.rootMidi ?? "",
      CadencePlayed: data.cadencePlayed || "none",
      Speed: data.speed || "",
      TargetOffsets: Array.isArray(data.targetOffsets) ? data.targetOffsets.join(",") : (data.targetOffsets || ""),
      TargetSolfege: Array.isArray(data.targetSolfege) ? data.targetSolfege.join(",") : (data.targetSolfege || ""),
      GuessedSolfege: Array.isArray(data.guessedSolfege) ? data.guessedSolfege.join(",") : (data.guessedSolfege || ""),
      IsPerfect: data.isPerfect ? 1 : 0,
      NoteAcc: data.noteAcc !== undefined && data.noteAcc !== null ? Number(Number(data.noteAcc).toFixed(3)) : "",
      RtMs: data.rtMs !== undefined && data.rtMs !== null ? Math.round(data.rtMs) : "",
      Replays: data.replays ?? 0,
      FatigueTier: data.fatigueTier ?? 0
    });
  }

  function logSingTrialRaw(data = {}) {
    const sess = getSessionContext(data.app || "sing");
    return queueTrialRow("SingTrials", {
      SessionId: data.sessionId || sess.sessionId,
      App: data.app || "sightsing",
      StageOrDrill: data.stageOrDrill || "",
      EchoDelaySec: data.echoDelaySec ?? "",
      RootNote: data.rootNote || "",
      TargetMidis: Array.isArray(data.targetMidis) ? data.targetMidis.join(",") : (data.targetMidis || ""),
      TargetSolfege: Array.isArray(data.targetSolfege) ? data.targetSolfege.join(",") : (data.targetSolfege || ""),
      InTunePct: data.inTunePct ?? "",
      MedianAbsErr: data.medianAbsErr ?? "",
      MedianBias: data.medianBias ?? "",
      NoteErrorsCents: Array.isArray(data.noteErrorsCents) ? data.noteErrorsCents.join(",") : (data.noteErrorsCents || ""),
      ResultTier: data.resultTier || ""
    });
  }

  function logSongTakeRaw(data = {}) {
    return queueTrialRow("SongTakes", {
      SongName: data.songName || "",
      Mode: data.mode || "bounce",
      StartSec: data.startSec !== undefined && data.startSec !== null ? Number(Number(data.startSec).toFixed(2)) : 0,
      EndSec: data.endSec !== undefined && data.endSec !== null ? Number(Number(data.endSec).toFixed(2)) : "",
      Speed: data.speed !== undefined && data.speed !== null ? Number(Number(data.speed).toFixed(2)) : 1,
      RefBlend: data.refBlend !== undefined && data.refBlend !== null ? Math.round(data.refBlend * 100) : "",
      EchoHoldSec: data.echoHoldSec ?? "",
      InTunePct: data.inTunePct ?? "",
      CloseOrBetterPct: data.closeOrBetterPct ?? "",
      MedianAbsErr: data.medianAbsErr ?? "",
      MedianBias: data.medianBias ?? "",
      EvalNotes: data.evalNotes ?? "",
      SkippedShort: data.skippedShort ?? "",
      SlowScoops: data.slowScoops ?? "",
      HoldDrifts: data.holdDrifts ?? ""
    });
  }

  function stripFlushedIds(flushedIdSet) {
    const cur = loadTrialQueue();
    Object.keys(TRIAL_SCHEMAS).forEach((sheetName) => {
      cur[sheetName] = (cur[sheetName] || []).filter((r) => !flushedIdSet.has(r.TrialId));
    });
    saveTrialQueue(cur);
  }

  async function flushTrialQueue({ keepalive = false } = {}) {
    const cfg = loadSyncConfig();
    if (!cfg.url) return { flushed: 0, skipped: "no_url" };
    if (isFlushingTrials) return { flushed: 0, skipped: "in_flight" };

    const q = loadTrialQueue();
    const totalPending = getPendingCount(q);
    if (totalPending === 0) return { flushed: 0 };

    // Send up to 200 rows per sheet per POST so keepalive/Apps Script stays super fast
    const batch = {};
    const sentIds = new Set();
    Object.keys(TRIAL_SCHEMAS).forEach((sheetName) => {
      const slice = (q[sheetName] || []).slice(0, 200);
      if (slice.length > 0) {
        batch[sheetName] = slice;
        slice.forEach((r) => sentIds.add(r.TrialId));
      }
    });

    isFlushingTrials = true;
    try {
      const res = await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "push",
          token: cfg.token,
          trialBatches: batch
        }),
        keepalive
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.error) throw new Error(data.error);

      if (!data || !data.written || typeof data.written !== "object") {
        throw new Error("Apps Script is still on an older version — paste studio/apps-script-sync.gs and deploy a New Version.");
      }

      stripFlushedIds(sentIds);
      saveSyncConfig({ ...cfg, lastSyncAt: Date.now() });
      return { flushed: sentIds.size, written: data.written };
    } finally {
      isFlushingTrials = false;
    }
  }

  function getTrialQueueStats() {
    const q = loadTrialQueue();
    const arc = loadLocalArchive();
    return {
      pendingTotal: getPendingCount(q),
      pendingBySheet: {
        EarTrials: q.EarTrials.length,
        SingTrials: q.SingTrials.length,
        SongTakes: q.SongTakes.length
      },
      localArchiveTotal: getPendingCount(arc),
      localArchiveBySheet: {
        EarTrials: arc.EarTrials.length,
        SingTrials: arc.SingTrials.length,
        SongTakes: arc.SongTakes.length
      }
    };
  }

  function csvEscape(v) {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  async function backfillArchiveToCloud() {
    const cfg = loadSyncConfig();
    if (!cfg.url) throw new Error("No Google Apps Script Web App URL configured.");
    const arc = loadLocalArchive();
    const sheetNames = Object.keys(TRIAL_SCHEMAS);
    const totalRows = sheetNames.reduce((s, n) => s + (arc[n]?.length || 0), 0);
    if (totalRows === 0) return { sent: 0, writtenTotal: 0, writtenBySheet: {} };

    let sent = 0;
    let writtenTotal = 0;
    const writtenBySheet = {};
    const sentIds = new Set();

    for (const sheetName of sheetNames) {
      const rows = arc[sheetName] || [];
      for (let i = 0; i < rows.length; i += 200) {
        const slice = rows.slice(i, i + 200);
        const res = await fetch(cfg.url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "push",
            token: cfg.token,
            trialBatches: { [sheetName]: slice }
          })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.error) throw new Error(data.error);
        if (!data || !data.written || typeof data.written !== "object") {
          throw new Error("Apps Script is still on an older version — paste studio/apps-script-sync.gs and deploy a New Version.");
        }
        const w = Number(data.written[sheetName]) || 0;
        writtenBySheet[sheetName] = (writtenBySheet[sheetName] || 0) + w;
        writtenTotal += w;
        sent += slice.length;
        slice.forEach((r) => sentIds.add(r.TrialId));
      }
    }

    if (sentIds.size > 0) stripFlushedIds(sentIds);
    saveSyncConfig({ ...cfg, lastSyncAt: Date.now() });
    return { sent, writtenTotal, writtenBySheet };
  }

  function exportLocalTrialsCsv(sheetName = "EarTrials") {
    const headers = TRIAL_SCHEMAS[sheetName];
    if (!headers) return "";
    const arc = loadLocalArchive();
    const rows = arc[sheetName] || [];
    const lines = [headers.join(",")];
    rows.forEach((r) => {
      lines.push(headers.map((h) => csvEscape(r[h])).join(","));
    });
    return lines.join("\n");
  }

  // Flush queued trials automatically when user leaves or backgrounds the app
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flushTrialQueue({ keepalive: true }).catch(() => {});
      }
    });
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", () => {
      flushTrialQueue({ keepalive: true }).catch(() => {});
    });
  }

  let autoPushTimer = null;
  function scheduleAutoPush(logEntry = null) {
    const cfg = loadSyncConfig();
    if (!cfg.url || !cfg.autoSync) return;
    if (autoPushTimer) clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      pushToCloud(logEntry).catch(() => {});
    }, 1500);
  }

  async function pushToCloud(logEntry = null) {
    const cfg = loadSyncConfig();
    if (!cfg.url) throw new Error("No Google Apps Script Web App URL configured.");

    // Piggyback any pending trial rows right into this sync POST!
    const q = loadTrialQueue();
    const trialBatches = {};
    const sentIds = new Set();
    if (!isFlushingTrials) {
      Object.keys(TRIAL_SCHEMAS).forEach((sheetName) => {
        const slice = (q[sheetName] || []).slice(0, 200);
        if (slice.length > 0) {
          trialBatches[sheetName] = slice;
          slice.forEach((r) => sentIds.add(r.TrialId));
        }
      });
    }

    const payload = {
      action: "push",
      token: cfg.token,
      backup: exportFullBackup(),
      logEntry,
      trialBatches: sentIds.size > 0 ? trialBatches : undefined
    };

    if (sentIds.size > 0) isFlushingTrials = true;
    try {
      // text/plain avoids CORS preflight OPTIONS on Google Apps Script Web Apps
      const res = await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.error) throw new Error(data.error);

      const trialsConfirmed = Boolean(data && data.written && typeof data.written === "object");
      if (sentIds.size > 0 && trialsConfirmed) stripFlushedIds(sentIds);
      saveSyncConfig({ ...cfg, lastSyncAt: Date.now() });
      return { ...data, trialsConfirmed, trialsPendingOldScript: sentIds.size > 0 && !trialsConfirmed };
    } finally {
      if (sentIds.size > 0) isFlushingTrials = false;
    }
  }

  async function pullFromCloud({ onlyIfNewer = false } = {}) {
    const cfg = loadSyncConfig();
    if (!cfg.url) throw new Error("No Google Apps Script Web App URL configured.");

    const sep = cfg.url.includes("?") ? "&" : "?";
    const url = `${cfg.url}${sep}action=pull&token=${encodeURIComponent(cfg.token || "")}`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.error) throw new Error(data.error);
    if (!data || !data.backup) return { updated: false, reason: "Cloud sheet is empty yet." };

    const localTs = loadState().updatedAt || 0;
    const remoteTs = data.backup.studioState?.updatedAt || data.backup.exportedAt || 0;
    if (onlyIfNewer && remoteTs <= localTs) {
      saveSyncConfig({ ...cfg, lastSyncAt: Date.now() });
      return { updated: false, reason: "Local device is already up to date." };
    }

    importFullBackup(data.backup);
    saveSyncConfig({ ...cfg, lastSyncAt: Date.now() });
    return { updated: true, remoteTs };
  }

  // --- Weekly Rhythm, Trends & Tour Map Snapshot ---
  function computeStreakInfo(st) {
    const todayDate = new Date();
    const isDayActive = (dateKey) => {
      const d = st.daily[dateKey];
      return Boolean(d && (d.ear > 0 || d.echo > 0 || d.sightSing > 0 || d.voice > 0 || d.song > 0));
    };

    const jsDay = todayDate.getDay();
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const weekDays = [];
    const dayLabels = ["M", "T", "W", "T", "F", "S", "S"];
    let activeThisWeek = 0;

    for (let i = 0; i < 7; i++) {
      const d = new Date(todayDate);
      d.setDate(todayDate.getDate() + mondayOffset + i);
      const key = getDateKey(d);
      const active = isDayActive(key);
      if (active) activeThisWeek++;
      weekDays.push({ label: dayLabels[i], key, active, isToday: key === getDateKey(todayDate) });
    }

    let streak = 0;
    let freezesUsed = 0;
    const totalActiveEver = Object.keys(st.daily).filter(isDayActive).length;
    const earnedFreezes = Math.min(2, Math.floor(totalActiveEver / 5));

    const cursor = new Date(todayDate);
    if (!isDayActive(getDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }

    for (let back = 0; back < 365; back++) {
      const key = getDateKey(cursor);
      if (isDayActive(key)) {
        streak++;
      } else if (freezesUsed < earnedFreezes) {
        freezesUsed++;
      } else {
        break;
      }
      cursor.setDate(cursor.getDate() - 1);
    }

    return {
      streak,
      activeThisWeek,
      weekGoal: 5,
      freezesAvailable: Math.max(0, earnedFreezes - freezesUsed),
      weekDays
    };
  }

  function getStudioSnapshot() {
    const st = loadState();
    const today = ensureToday(st);
    const streakInfo = computeStreakInfo(st);

    // 1) Solfege progress (respecting skipped stages!)
    let solfegeRaw = {};
    try { solfegeRaw = JSON.parse(localStorage.getItem(SOLFEGE_PROGRESS_KEY) || "{}"); } catch {}
    let stagesMastered = 0;
    let stagesSkipped = 0;
    let highestClearedStage = 0;
    let goldCrowns = 0;
    let closestEarMission = null;
    const stageStatusMap = {};

    for (let i = 1; i <= 13; i++) {
      const id = `ks-${i}`;
      const rec = solfegeRaw[id];
      const skipped = Boolean(st.ear.skippedStages[id]);
      const n = Array.isArray(rec?.trials) ? rec.trials.length : 0;
      const right = Array.isArray(rec?.trials) ? rec.trials.filter(Boolean).length : 0;
      const pct = n > 0 ? Math.round((right / n) * 100) : 0;
      const mastered = Boolean(rec?.mastered);

      stageStatusMap[i] = { id, mastered, skipped, n, pct };
      if (mastered) {
        stagesMastered++;
        highestClearedStage = Math.max(highestClearedStage, i);
      } else if (skipped) {
        stagesSkipped++;
      }
      if (st.ear.goldCrowns[id] || (n >= 200 && pct >= 92)) goldCrowns++;
      if (!mastered && !skipped && !closestEarMission) {
        closestEarMission = { stageNum: i, n, pct, remaining: Math.max(0, 200 - n) };
      }
    }

    // 2) Vocal progress
    let vocalLegacy = {};
    try { vocalLegacy = JSON.parse(localStorage.getItem(VOCAL_GOALS_KEY) || "{}"); } catch {}
    const totalVocalKeys = 8 * 7 + 13;
    let vocalPassed = 0;
    let vocalGold = 0;
    const vocalGoalCounts = {};

    for (let g = 1; g <= 8; g++) {
      const gid = `g${g}`;
      const legacySet = new Set(Array.isArray(vocalLegacy[gid]) ? vocalLegacy[gid].map(String) : []);
      const tierMap = st.vocal.keyTiers[gid] || {};
      const allKeys = new Set([...legacySet, ...Object.keys(tierMap)]);
      let gPassed = 0;
      allKeys.forEach((k) => {
        const t = tierMap[k]?.tier;
        if (t === "gold") { vocalGold++; vocalPassed++; gPassed++; }
        else if (t === "silver" || legacySet.has(k)) { vocalPassed++; gPassed++; }
      });
      vocalGoalCounts[gid] = { passed: gPassed, total: g === 5 ? 13 : 8 };
    }
    const vowelLocksCount = Object.keys(st.vocal.vowelLocks).length;

    // 2b) Sight-Singing & Delayed Echo 13-stage progress helpers
    function summarize13StageTrack(storageKey, skippedMap, crownsMap) {
      let raw = {};
      try { raw = JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch {}
      let mastered = 0;
      let skipped = 0;
      let highest = 0;
      let crowns = 0;
      let closestMission = null;
      const statusMap = {};
      for (let i = 1; i <= 13; i++) {
        const id = `ks-${i}`;
        const rec = raw[id];
        const isSkipped = Boolean(skippedMap && skippedMap[id]);
        const n = Array.isArray(rec?.trials) ? rec.trials.length : 0;
        const right = Array.isArray(rec?.trials) ? rec.trials.filter(Boolean).length : 0;
        const pct = n > 0 ? Math.round((right / n) * 100) : 0;
        const isMastered = Boolean(rec?.mastered);
        statusMap[i] = { id, mastered: isMastered, skipped: isSkipped, n, pct };
        if (isMastered) {
          mastered++;
          highest = Math.max(highest, i);
        } else if (isSkipped) {
          skipped++;
        }
        if ((crownsMap && crownsMap[id]) || (n >= 200 && pct >= 92)) crowns++;
        if (!isMastered && !isSkipped && !closestMission) {
          closestMission = { stageNum: i, n, pct, remaining: Math.max(0, 200 - n) };
        }
      }
      return { mastered, skipped, highest, crowns, closestMission, statusMap };
    }

    const ssSummary = summarize13StageTrack(SIGHTSING_PROGRESS_KEY, st.sightSing.skippedStages, st.sightSing.goldCrowns);
    const echoSummary = summarize13StageTrack(ECHO_PROGRESS_KEY, st.echo.skippedStages, st.echo.goldCrowns);

    // 3) Song progress (archived — kept for backwards compatibility)
    let songHistory = [];
    try { songHistory = JSON.parse(localStorage.getItem(SCORER_HISTORY_KEY) || "[]"); } catch {}
    const songKeys = Object.keys(st.song.phraseBest);
    const activeSongKey = songKeys[0] || normalizeSongKey(st.song.activeSongName);
    const phraseMap = st.song.phraseBest[activeSongKey] || {};
    const phraseEntries = Object.entries(phraseMap).map(([idx, data]) => ({ index: Number(idx), ...data }));
    const totalPhrases = phraseEntries.length;
    const greenPhrases = phraseEntries.filter((p) => p.bestPct >= 85).length;
    const goldPhrases = phraseEntries.filter((p) => p.bestPct >= 93).length;
    const worstPhrase = phraseEntries.filter((p) => p.bestPct < 85).sort((a, b) => a.bestPct - b.bestPct)[0] || null;
    const campaignDone = st.song.campaign.filter(Boolean).length;

    // 4) Daily rings (3 focused pillars: Ear · Delayed Echo · Sight-Sing)
    const rings = {
      ear:   { current: today.ear,       target: DAILY_TARGETS.ear,   pct: Math.min(100, Math.round((today.ear / DAILY_TARGETS.ear) * 100)) },
      echo:  { current: today.echo,      target: DAILY_TARGETS.echo,  pct: Math.min(100, Math.round((today.echo / DAILY_TARGETS.echo) * 100)) },
      sight: { current: today.sightSing, target: DAILY_TARGETS.sight, pct: Math.min(100, Math.round((today.sightSing / DAILY_TARGETS.sight) * 100)) },
      // Legacy aliases
      voice: { current: today.voice,     target: DAILY_TARGETS.voice, pct: Math.min(100, Math.round((today.voice / DAILY_TARGETS.voice) * 100)) },
      song:  { current: today.song,      target: DAILY_TARGETS.song,  pct: Math.min(100, Math.round((today.song / DAILY_TARGETS.song) * 100)) }
    };
    const closedRings = [rings.ear, rings.echo, rings.sight].filter((r) => r.pct >= 100).length;

    // 5) Stage Visual Levels (Lights = Ear, Aura = Delayed Echo, Crowd = Sight-Singing)
    const levelFor13 = (highest, todayCount) =>
      highest >= 11 ? 4 : highest >= 7 ? 3 : highest >= 3 ? 2 : (highest >= 1 || todayCount > 0) ? 1 : 0;

    const earStageLevel = levelFor13(highestClearedStage, today.ear);
    const echoStageLevel = levelFor13(echoSummary.highest, today.echo);
    const sightStageLevel = levelFor13(ssSummary.highest, today.sightSing);

    // 6) 5-Venue Concert Tour Map progress (Ear · Delayed Echo · Sight-Sing across all 5 Phases!)
    const tourVenues = TOUR_VENUES.map((v) => {
      const total = v.earStages.length;
      const earDone = v.earStages.filter((num) => stageStatusMap[num]?.mastered || stageStatusMap[num]?.skipped).length;
      const echoDone = v.earStages.filter((num) => echoSummary.statusMap[num]?.mastered || echoSummary.statusMap[num]?.skipped).length;
      const sightDone = v.earStages.filter((num) => ssSummary.statusMap[num]?.mastered || ssSummary.statusMap[num]?.skipped).length;

      const pct = Math.round(((earDone + echoDone + sightDone) / Math.max(1, 3 * total)) * 100);
      const cleared = pct >= 85;
      return {
        ...v,
        earDone,
        earTotal: total,
        echoDone,
        echoTotal: total,
        sightDone,
        sightTotal: total,
        pct,
        cleared
      };
    });

    // Mascot stands at the first venue that isn't cleared yet (or the Sold-Out Arena!)
    let currentVenueIdx = tourVenues.findIndex((v) => !v.cleared);
    if (currentVenueIdx === -1) currentVenueIdx = tourVenues.length - 1;

    // 7) Trend Series (last 14 active days; Ear uses pure scored trials when tracked!)
    const sortedDates = Object.keys(st.daily).sort();
    const earTrend = sortedDates
      .filter((d) => (st.daily[d].earScored > 0 ? st.daily[d].earScored : st.daily[d].ear) > 0)
      .slice(-14)
      .map((d) => {
        const day = st.daily[d];
        const useScored = (day.earScored || 0) > 0;
        const denom = useScored ? day.earScored : day.ear;
        const numer = useScored ? (day.earScoredRight || 0) : (day.earRight || 0);
        return {
          label: d.slice(5),
          value: Math.round((numer / denom) * 100),
          count: denom
        };
      });

    const voiceTrend = sortedDates
      .filter((d) => st.daily[d].voiceErrN > 0)
      .slice(-14)
      .map((d) => ({
        label: d.slice(5),
        value: Math.round(st.daily[d].voiceErrSum / st.daily[d].voiceErrN),
        count: (st.daily[d].echo || 0) + (st.daily[d].sightSing || 0)
      }));

    const songTrend = [...songHistory]
      .reverse()
      .slice(-14)
      .map((h, idx) => ({
        label: `T${idx + 1}`,
        value: Number(h.inTunePct) || 0,
        err: h.medianAbsErr
      }));

    return {
      state: st,
      rings,
      closedRings,
      streakInfo,
      ear: {
        stagesMastered,
        stagesSkipped,
        highestClearedStage,
        goldCrowns,
        bestCombo: st.ear.bestCombo,
        nemesisCleared: st.ear.nemesisCleared,
        closestMission: closestEarMission,
        stageLevel: earStageLevel
      },
      echo: {
        stagesMastered: echoSummary.mastered,
        stagesSkipped: echoSummary.skipped,
        highestClearedStage: echoSummary.highest,
        goldCrowns: echoSummary.crowns,
        bestCombo: st.echo.bestCombo,
        todayCount: today.echo || 0,
        closestMission: echoSummary.closestMission,
        stageLevel: echoStageLevel
      },
      sightSing: {
        stagesMastered: ssSummary.mastered,
        stagesSkipped: ssSummary.skipped,
        highestClearedStage: ssSummary.highest,
        goldCrowns: ssSummary.crowns,
        bestCombo: st.sightSing.bestCombo,
        todayCount: today.sightSing || 0,
        closestMission: ssSummary.closestMission,
        stageLevel: sightStageLevel
      },
      vocal: {
        passedKeys: vocalPassed,
        totalKeys: totalVocalKeys,
        goldKeys: vocalGold,
        vowelLocksCount,
        stageLevel: echoStageLevel
      },
      song: {
        activeSongName: st.song.activeSongName || "Risk It All",
        totalPhrases,
        greenPhrases,
        goldPhrases,
        worstPhrase,
        campaignDone,
        campaignTotal: SONG_CAMPAIGN_STEPS.length,
        takesSaved: songHistory.length,
        crowdLevel: sightStageLevel
      },
      tour: {
        venues: tourVenues,
        currentVenueIdx
      },
      trends: {
        earTrend,
        voiceTrend,
        songTrend,
        log: st.log
      }
    };
  }

  global.StudioState = {
    DAILY_TARGETS,
    SONG_CAMPAIGN_STEPS,
    TOUR_VENUES,
    loadState,
    recordEarTrial,
    toggleStageSkipped,
    isStageSkipped,
    recordSightSingTrial,
    toggleSightSingStageSkipped,
    isSightSingStageSkipped,
    recordSurvivalScore,
    recordNemesisCleared,
    computeVocalTier,
    tierRank,
    recordVoiceDrill,
    saveGhostRun,
    getGhostRun,
    recordSongScore,
    getSongPhraseMap,
    getSongSections,
    saveSongSection,
    deleteSongSection,
    saveDriveLinks,
    extractDriveFileId,
    fetchDriveAudioViaAppsScript,
    toggleCampaignStep,
    loadSyncConfig,
    saveSyncConfig,
    exportFullBackup,
    importFullBackup,
    pushToCloud,
    pullFromCloud,
    logEarTrialRaw,
    logSingTrialRaw,
    logSongTakeRaw,
    flushTrialQueue,
    backfillArchiveToCloud,
    getTrialQueueStats,
    exportLocalTrialsCsv,
    getStudioSnapshot
  };
})(typeof window !== "undefined" ? window : globalThis);
