// ============================================================
// Shared Studio State Bridge (localStorage)
// Syncs Daily Rings, Weekly Rhythm, Mascot Stage Levels,
// Solfege Combos/Survival/Bounties, Vocal Tiers/Ghosts,
// and Song Phrase Heat-Maps + 8-Step Campaign across all apps.
// ============================================================

(function (global) {
  "use strict";

  const STUDIO_KEY = "musicStudioState_v1";
  const SOLFEGE_PROGRESS_KEY = "solfegeTrainerProgress_v1";
  const VOCAL_GOALS_KEY = "vocalTrainerGoals_v1";
  const SCORER_HISTORY_KEY = "pitchScorerHistory_v1";

  const DAILY_TARGETS = {
    ear: 25,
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

  function getDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function defaultState() {
    return {
      daily: {},            // "YYYY-MM-DD": { ear: 0, voice: 0, song: 0 }
      ear: {
        bestCombo: 0,
        bestSurvival: {},   // stageId -> best survival score
        nemesisCleared: 0,
        goldCrowns: {}      // stageId -> true (cleared >= 92% at n=200)
      },
      vocal: {
        keyTiers: {},       // goalId -> { midi: { tier: "bronze"|"silver"|"gold", bestPct, bestErr } }
        vowelLocks: {},     // midi -> true (Zero-Drift Lock)
        ghostRuns: {}       // "preset-midi" -> { pct, err, points: [[t, m], ...] }
      },
      song: {
        activeSongName: "Risk It All",
        phraseBest: {},     // songKey -> { phraseIndex: { bestPct, startTime, endTime, crossesBridge } }
        fullBest: {},       // songKey -> bestPct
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
        daily: parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {},
        ear: {
          bestCombo: Number(parsed.ear?.bestCombo) || 0,
          bestSurvival: parsed.ear?.bestSurvival && typeof parsed.ear.bestSurvival === "object" ? parsed.ear.bestSurvival : {},
          nemesisCleared: Number(parsed.ear?.nemesisCleared) || 0,
          goldCrowns: parsed.ear?.goldCrowns && typeof parsed.ear.goldCrowns === "object" ? parsed.ear.goldCrowns : {}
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
          campaign: Array.isArray(parsed.song?.campaign) && parsed.song.campaign.length === SONG_CAMPAIGN_STEPS.length
            ? parsed.song.campaign.map(Boolean)
            : base.song.campaign
        }
      };
    } catch {
      return defaultState();
    }
  }

  function saveState(st) {
    try {
      localStorage.setItem(STUDIO_KEY, JSON.stringify(st));
    } catch {
      // Ignore quota issues
    }
  }

  function ensureToday(st) {
    const key = getDateKey();
    if (!st.daily[key]) {
      st.daily[key] = { ear: 0, voice: 0, song: 0 };
    }
    return st.daily[key];
  }

  // --- Recorders called by the 3 trainers ---
  function recordEarTrial({ count = 1, combo = 0, stageId = null, goldCrown = false } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.ear += count;
    if (combo > st.ear.bestCombo) st.ear.bestCombo = combo;
    if (stageId && goldCrown) st.ear.goldCrowns[stageId] = true;
    saveState(st);
    return st;
  }

  function recordSurvivalScore(stageId, score) {
    const st = loadState();
    const prev = st.ear.bestSurvival[stageId] || 0;
    const isPB = score > prev;
    if (isPB) st.ear.bestSurvival[stageId] = score;
    saveState(st);
    return { isPB, best: Math.max(prev, score) };
  }

  function recordNemesisCleared() {
    const st = loadState();
    st.ear.nemesisCleared = (st.ear.nemesisCleared || 0) + 1;
    saveState(st);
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

  function recordVoiceDrill({ goalId, midi, pct, medianErr = null, zeroDriftLock = false } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.voice += 1;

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

    saveState(st);
    return { isNewPB, tier: newTier };
  }

  function saveGhostRun(runKey, { pct, medianErr, points }) {
    const st = loadState();
    const prev = st.vocal.ghostRuns[runKey];
    const isBetter = !prev || pct > prev.pct || (pct === prev.pct && medianErr !== null && (prev.medianErr === null || medianErr < prev.medianErr));
    if (isBetter && Array.isArray(points) && points.length > 0) {
      // Compact downsample to keep localStorage tiny (~2KB per ghost)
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

  function recordSongScore({ songName, fullPct, phrases = [], bridgeLow = 64, bridgeHigh = 67, isFullTake = true } = {}) {
    const st = loadState();
    const today = ensureToday(st);
    today.song += 1;

    const songKey = normalizeSongKey(songName);
    if (songName) st.song.activeSongName = songName.replace(/\.[^.]+$/, "");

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

    saveState(st);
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

  function toggleCampaignStep(idx) {
    const st = loadState();
    if (idx >= 0 && idx < st.song.campaign.length) {
      st.song.campaign[idx] = !st.song.campaign[idx];
      saveState(st);
    }
    return st.song.campaign;
  }

  // --- Weekly Rhythm & Flexible Streak Calculator ---
  function computeStreakInfo(st) {
    const todayDate = new Date();
    const isDayActive = (dateKey) => {
      const d = st.daily[dateKey];
      return Boolean(d && (d.ear > 0 || d.voice > 0 || d.song > 0));
    };

    // Weekly strip (Mon..Sun of current week)
    const jsDay = todayDate.getDay(); // 0=Sun..6=Sat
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
      weekDays.push({
        label: dayLabels[i],
        key,
        active,
        isToday: key === getDateKey(todayDate)
      });
    }

    // Flexible streak (allows 1 automatic freeze day per 5 active days so life doesn't cause cliff churn)
    let streak = 0;
    let freezesUsed = 0;
    let totalActiveEver = Object.keys(st.daily).filter(isDayActive).length;
    const earnedFreezes = Math.min(2, Math.floor(totalActiveEver / 5));

    const cursor = new Date(todayDate);
    // If today isn't active yet, check starting from yesterday so streak isn't prematurely zeroed mid-day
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

  // --- Full Cross-App Snapshot for Studio Hub ---
  function getStudioSnapshot() {
    const st = loadState();
    const today = ensureToday(st);
    const streakInfo = computeStreakInfo(st);

    // 1) Read Solfege progress
    let solfegeRaw = {};
    try { solfegeRaw = JSON.parse(localStorage.getItem(SOLFEGE_PROGRESS_KEY) || "{}"); } catch {}
    let stagesMastered = 0;
    let goldCrowns = 0;
    let closestEarMission = null;

    for (let i = 1; i <= 13; i++) {
      const id = `stage-${i}`;
      const rec = solfegeRaw[id];
      const n = Array.isArray(rec?.trials) ? rec.trials.length : 0;
      const right = Array.isArray(rec?.trials) ? rec.trials.filter(Boolean).length : 0;
      const pct = n > 0 ? Math.round((right / n) * 100) : 0;
      if (rec?.mastered) stagesMastered++;
      if (st.ear.goldCrowns[id] || (n >= 200 && pct >= 92)) goldCrowns++;
      if (!rec?.mastered && !closestEarMission) {
        closestEarMission = { stageNum: i, n, pct, remaining: Math.max(0, 200 - n) };
      }
    }

    // 2) Read Vocal progress (merge legacy vocalTrainerGoals_v1 + new keyTiers)
    let vocalLegacy = {};
    try { vocalLegacy = JSON.parse(localStorage.getItem(VOCAL_GOALS_KEY) || "{}"); } catch {}
    const totalVocalKeys = 8 * 7 + 13; // 7 goals × 8 keys + Goal 5 × 13 keys = 69 keys
    let vocalPassed = 0;
    let vocalGold = 0;

    for (let g = 1; g <= 8; g++) {
      const gid = `g${g}`;
      const legacySet = new Set(Array.isArray(vocalLegacy[gid]) ? vocalLegacy[gid].map(String) : []);
      const tierMap = st.vocal.keyTiers[gid] || {};
      const allKeys = new Set([...legacySet, ...Object.keys(tierMap)]);
      allKeys.forEach((k) => {
        const t = tierMap[k]?.tier;
        if (t === "gold") { vocalGold++; vocalPassed++; }
        else if (t === "silver" || legacySet.has(k)) { vocalPassed++; }
      });
    }
    const vowelLocksCount = Object.keys(st.vocal.vowelLocks).length;

    // 3) Read Song progress
    let songHistory = [];
    try { songHistory = JSON.parse(localStorage.getItem(SCORER_HISTORY_KEY) || "[]"); } catch {}
    const songKeys = Object.keys(st.song.phraseBest);
    const activeSongKey = songKeys[0] || normalizeSongKey(st.song.activeSongName);
    const phraseMap = st.song.phraseBest[activeSongKey] || {};
    const phraseEntries = Object.entries(phraseMap).map(([idx, data]) => ({ index: Number(idx), ...data }));
    const totalPhrases = phraseEntries.length;
    const greenPhrases = phraseEntries.filter((p) => p.bestPct >= 85).length;
    const goldPhrases = phraseEntries.filter((p) => p.bestPct >= 93).length;
    const worstPhrase = phraseEntries
      .filter((p) => p.bestPct < 85)
      .sort((a, b) => a.bestPct - b.bestPct)[0] || null;
    const campaignDone = st.song.campaign.filter(Boolean).length;

    // 4) Daily ring percentages
    const rings = {
      ear:   { current: today.ear,   target: DAILY_TARGETS.ear,   pct: Math.min(100, Math.round((today.ear / DAILY_TARGETS.ear) * 100)) },
      voice: { current: today.voice, target: DAILY_TARGETS.voice, pct: Math.min(100, Math.round((today.voice / DAILY_TARGETS.voice) * 100)) },
      song:  { current: today.song,  target: DAILY_TARGETS.song,  pct: Math.min(100, Math.round((today.song / DAILY_TARGETS.song) * 100)) }
    };
    const closedRings = [rings.ear, rings.voice, rings.song].filter((r) => r.pct >= 100).length;

    // 5) Compute Living Stage visual levels (0..4)
    const earStageLevel = stagesMastered >= 10 ? 4 : stagesMastered >= 5 ? 3 : stagesMastered >= 2 ? 2 : (stagesMastered >= 1 || today.ear > 0) ? 1 : 0;
    const voiceStageLevel = vocalPassed >= 35 ? 4 : vocalPassed >= 16 ? 3 : vocalPassed >= 6 ? 2 : (vocalPassed >= 1 || today.voice > 0) ? 1 : 0;
    const songProgressFrac = totalPhrases > 0
      ? Math.max(greenPhrases / totalPhrases, campaignDone / 8)
      : campaignDone / 8;
    const crowdLevel = songProgressFrac >= 0.85 ? 4 : songProgressFrac >= 0.5 ? 3 : songProgressFrac >= 0.2 ? 2 : (songProgressFrac > 0 || today.song > 0 || songHistory.length > 0) ? 1 : 0;

    return {
      state: st,
      rings,
      closedRings,
      streakInfo,
      ear: {
        stagesMastered,
        goldCrowns,
        bestCombo: st.ear.bestCombo,
        nemesisCleared: st.ear.nemesisCleared,
        closestMission: closestEarMission,
        stageLevel: earStageLevel
      },
      vocal: {
        passedKeys: vocalPassed,
        totalKeys: totalVocalKeys,
        goldKeys: vocalGold,
        vowelLocksCount,
        stageLevel: voiceStageLevel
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
        crowdLevel
      }
    };
  }

  global.StudioState = {
    DAILY_TARGETS,
    SONG_CAMPAIGN_STEPS,
    loadState,
    recordEarTrial,
    recordSurvivalScore,
    recordNemesisCleared,
    computeVocalTier,
    tierRank,
    recordVoiceDrill,
    saveGhostRun,
    getGhostRun,
    recordSongScore,
    getSongPhraseMap,
    toggleCampaignStep,
    getStudioSnapshot
  };
})(typeof window !== "undefined" ? window : globalThis);
