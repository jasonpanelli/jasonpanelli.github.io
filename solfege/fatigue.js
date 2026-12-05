// ============================================================
// Solfege Session Fatigue & Form Monitor
//
// Calibrated two-sample z-test + short-tail check + persistence
// against a post-warmup session baseline (same stage only).
// Designed to ignore warm-up weakness, temporary lulls, hard
// degree clusters, and careful slower thinking at high accuracy,
// while gradually surfacing genuine sustained decline.
// ============================================================

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SolfegeFatigueMonitor = factory();
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  const DEFAULT_CONFIG = {
    warmupTrials: 8,         // First 8 trials excluded from baseline (warm-up)
    minBaseTrials: 12,       // Minimum post-warmup baseline trials before judging
    recentWindow: 16,        // Rolling recent comparison window
    tailWindow: 6,           // Short tail window (must still be depressed to avoid post-lull ghost alerts)
    idleResetMs: 15 * 60 * 1000, // 15-minute gap starts a fresh session
    maxValidRtMs: 25000,     // >25s treated as interruption (excluded from RT baseline)
    minRtMs: 350,
    maxReplaysCap: 4,
    freezeZ: 1.6,            // Freeze baseline end during active dip so fatigue doesn't dilute baseline
    unfreezeZ: 0.7,
    minZAccForCorr: 1.65,    // Accuracy z-score required before RT/replays can add corroboration
    minTailDrop: 0.06,       // Latest 6 trials must still be at least 6pp below baseline
    z1: 2.30,                // Tier 1 ("Form dipping") combined z threshold
    minZAcc1: 1.80,
    minDrop1: 0.09,          // At least 9pp accuracy drop vs baseline
    persist1: 6,             // Sustained across 6 consecutive evaluations
    z2: 2.90,                // Tier 2 ("Sustained dip") combined z threshold
    minZAcc2: 2.25,
    minDrop2: 0.13,          // At least 13pp accuracy drop vs baseline
    persist2: 10
  };

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function mean(arr) {
    if (!arr.length) return 0;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function variance(arr, m) {
    if (arr.length < 2) return 0.04;
    let s = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i] - m;
      s += d * d;
    }
    return s / (arr.length - 1);
  }

  function createMonitor(customConfig = {}) {
    const cfg = { ...DEFAULT_CONFIG, ...customConfig };

    let contextKey = null;
    let effectiveWarmupTrials = cfg.warmupTrials;
    let trials = []; // { acc, adjAcc, logRt, rtMs, replays, ts }
    let frozenBaseEnd = null;
    let tier1Streak = 0;
    let tier2Streak = 0;
    let tier = 0;
    let dismissed = false;
    let lastTrialTs = null;
    let lastSnapshot = null;

    function reset(newContextKey = contextKey, { warmupOverride = null } = {}) {
      contextKey = newContextKey;
      effectiveWarmupTrials = warmupOverride !== null ? warmupOverride : cfg.warmupTrials;
      trials = [];
      frozenBaseEnd = null;
      tier1Streak = 0;
      tier2Streak = 0;
      tier = 0;
      dismissed = false;
      lastTrialTs = null;
      lastSnapshot = buildSnapshot();
      return lastSnapshot;
    }

    function startWarmedUp(newContextKey = contextKey) {
      // Coming straight out of Warm-Up Mode: only skip 2 opening trials instead of 8!
      return reset(newContextKey, { warmupOverride: 2 });
    }

    function setContext(newContextKey) {
      if (newContextKey !== contextKey) {
        reset(newContextKey);
      }
    }

    function dismissForSession() {
      dismissed = true;
      lastSnapshot = buildSnapshot();
      return lastSnapshot;
    }

    function buildCurvePoints() {
      // 8-trial moving average of raw accuracy for the Stats sparkline
      const pts = [];
      const win = 8;
      for (let i = 0; i < trials.length; i++) {
        const start = Math.max(0, i - win + 1);
        let sum = 0;
        for (let j = start; j <= i; j++) sum += trials[j].acc;
        pts.push({
          t: i + 1,
          accPct: Math.round((sum / (i - start + 1)) * 100)
        });
      }
      return pts;
    }

    function buildSnapshot(evalStats = null) {
      const n = trials.length;
      const minEval = effectiveWarmupTrials + cfg.minBaseTrials + cfg.recentWindow;

      let phase = "warmup";
      let statusLabel = "Warming up";
      if (n >= effectiveWarmupTrials && n < minEval) {
        phase = "building";
        statusLabel = "Building baseline";
      } else if (n >= minEval) {
        if (tier === 2) {
          phase = "sustained";
          statusLabel = "Sustained dip";
        } else if (tier === 1) {
          phase = "dipping";
          statusLabel = "Form dipping";
        } else {
          phase = "steady";
          statusLabel = "Steady";
        }
      }

      const recentSlice = trials.slice(Math.max(0, n - cfg.recentWindow));
      const rawRecentAccPct = recentSlice.length > 0 ? Math.round(mean(recentSlice.map((t) => t.acc)) * 100) : null;

      return {
        contextKey,
        n,
        minEvalTrials: minEval,
        warmupTrials: effectiveWarmupTrials,
        phase,
        statusLabel,
        tier,
        visibleTier: dismissed ? 0 : tier,
        dismissed,
        baseAccPct: evalStats ? Math.round(evalStats.rawBaseAcc * 100) : null,
        recentAccPct: evalStats ? Math.round(evalStats.rawRecAcc * 100) : rawRecentAccPct,
        accDropPct: evalStats ? Math.round(evalStats.accDrop * 100) : 0,
        baseRtSec: evalStats && evalStats.baseRtSec != null ? Number(evalStats.baseRtSec.toFixed(1)) : null,
        recentRtSec: evalStats && evalStats.recRtSec != null ? Number(evalStats.recRtSec.toFixed(1)) : null,
        rtSlowPct: evalStats ? Math.round(evalStats.rtSlowPct * 100) : 0,
        baseReplays: evalStats ? Number(evalStats.baseRep.toFixed(2)) : null,
        recentReplays: evalStats ? Number(evalStats.recRep.toFixed(2)) : null,
        replayDelta: evalStats ? Number((evalStats.recRep - evalStats.baseRep).toFixed(2)) : 0,
        zAcc: evalStats ? Number(evalStats.zAcc.toFixed(2)) : 0,
        zComb: evalStats ? Number(evalStats.zComb.toFixed(2)) : 0,
        curve: buildCurvePoints()
      };
    }

    function recordTrial({
      acc,
      expectedAcc = null,
      stageAvgAcc = null,
      rtMs = null,
      replays = 0,
      now = Date.now(),
      context = contextKey
    }) {
      if (context !== contextKey) {
        reset(context);
      } else if (lastTrialTs !== null && (now - lastTrialTs) > cfg.idleResetMs) {
        reset(context);
      }
      lastTrialTs = now;

      const cleanAcc = clamp(Number(acc) || 0, 0, 1);

      // Gentle difficulty normalization (50% shrinkage prevents over-correcting noisy priors)
      let adjAcc = cleanAcc;
      if (expectedAcc !== null && stageAvgAcc !== null && isFinite(expectedAcc) && isFinite(stageAvgAcc)) {
        const diffOffset = clamp(expectedAcc - stageAvgAcc, -0.25, 0.25);
        adjAcc = clamp(cleanAcc - 0.5 * diffOffset, 0, 1);
      }

      const validRt = (rtMs !== null && isFinite(rtMs) && rtMs >= 0 && rtMs <= cfg.maxValidRtMs)
        ? clamp(rtMs, cfg.minRtMs, cfg.maxValidRtMs)
        : null;
      const logRt = validRt !== null ? Math.log(validRt) : null;
      const cleanReplays = clamp(Number(replays) || 0, 0, cfg.maxReplaysCap);

      trials.push({
        acc: cleanAcc,
        adjAcc,
        rtMs: validRt,
        logRt,
        replays: cleanReplays,
        ts: now
      });

      const n = trials.length;
      const W = cfg.recentWindow;
      const warm = effectiveWarmupTrials;

      if (n < warm + cfg.minBaseTrials + W) {
        lastSnapshot = buildSnapshot(null);
        return lastSnapshot;
      }

      const recentStart = n - W;
      const baseEnd = frozenBaseEnd !== null ? Math.min(frozenBaseEnd, recentStart) : recentStart;
      const baseSlice = trials.slice(warm, baseEnd);
      const recentSlice = trials.slice(recentStart, n);
      const tailSlice = trials.slice(n - cfg.tailWindow, n);

      const baseAdj = baseSlice.map((t) => t.adjAcc);
      const recAdj = recentSlice.map((t) => t.adjAcc);
      const mBase = mean(baseAdj);
      const mRec = mean(recAdj);
      const mTail = mean(tailSlice.map((t) => t.adjAcc));

      const rawBaseAcc = mean(baseSlice.map((t) => t.acc));
      const rawRecAcc = mean(recentSlice.map((t) => t.acc));

      // Welch two-sample SE with variance floor so 100% streaks don't divide by ~0
      const vBase = Math.max(0.025, variance(baseAdj, mBase));
      const vRec = Math.max(0.025, variance(recAdj, mRec));
      const seAcc = Math.sqrt(vBase / baseAdj.length + vRec / recAdj.length);

      const accDrop = mBase - mRec;
      const tailDrop = mBase - mTail;
      const zAcc = accDrop / seAcc;

      // Response time corroboration (log-RT)
      const baseLogRts = baseSlice.map((t) => t.logRt).filter((v) => v !== null);
      const recLogRts = recentSlice.map((t) => t.logRt).filter((v) => v !== null);
      let zRt = 0;
      let rtSlowPct = 0;
      let baseRtSec = null;
      let recRtSec = null;
      if (baseLogRts.length >= 6 && recLogRts.length >= 6) {
        const mbR = mean(baseLogRts);
        const mrR = mean(recLogRts);
        baseRtSec = Math.exp(mbR) / 1000;
        recRtSec = Math.exp(mrR) / 1000;
        rtSlowPct = Math.max(0, Math.exp(mrR - mbR) - 1);
        const seR = Math.sqrt(
          Math.max(0.02, variance(baseLogRts, mbR)) / baseLogRts.length +
          Math.max(0.02, variance(recLogRts, mrR)) / recLogRts.length
        );
        zRt = Math.max(0, (mrR - mbR) / seR);
      }

      // Replay frequency corroboration
      const baseReps = baseSlice.map((t) => t.replays);
      const recReps = recentSlice.map((t) => t.replays);
      const baseRep = mean(baseReps);
      const recRep = mean(recReps);
      const seRep = Math.sqrt(
        Math.max(0.08, variance(baseReps, baseRep)) / baseReps.length +
        Math.max(0.08, variance(recReps, recRep)) / recReps.length
      );
      const zRep = Math.max(0, (recRep - baseRep) / seRep);

      // Corroboration only boosts when accuracy itself is meaningfully dipping
      const corrBonus = zAcc >= cfg.minZAccForCorr
        ? Math.min(0.85, 0.22 * zRt + 0.14 * zRep)
        : 0;
      const zComb = zAcc + corrBonus;

      // Freeze baseline end during active dip so fatigue tail doesn't mask itself
      if (zComb >= cfg.freezeZ && frozenBaseEnd === null) {
        frozenBaseEnd = recentStart;
      } else if (zComb < cfg.unfreezeZ) {
        frozenBaseEnd = null;
      }

      // Short-tail check ensures temporary lulls that have already recovered never alert
      const tailStillDown = tailDrop >= cfg.minTailDrop;

      if (zComb >= cfg.z1 && zAcc >= cfg.minZAcc1 && accDrop >= cfg.minDrop1 && tailStillDown) {
        tier1Streak += 1;
      } else if (!tailStillDown || zComb < cfg.z1 - 0.5) {
        tier1Streak = Math.max(0, tier1Streak - 2);
      } else {
        tier1Streak = Math.max(0, tier1Streak - 1);
      }

      if (zComb >= cfg.z2 && zAcc >= cfg.minZAcc2 && accDrop >= cfg.minDrop2 && tailStillDown) {
        tier2Streak += 1;
      } else if (!tailStillDown || zComb < cfg.z2 - 0.5) {
        tier2Streak = Math.max(0, tier2Streak - 2);
      } else {
        tier2Streak = Math.max(0, tier2Streak - 1);
      }

      if (tier2Streak >= cfg.persist2 && tier >= 1) {
        tier = 2;
      } else if (tier1Streak >= cfg.persist1) {
        tier = (tier === 2 && tier2Streak >= Math.floor(cfg.persist2 / 2)) ? 2 : 1;
      } else if (tier1Streak === 0) {
        tier = 0;
      }

      lastSnapshot = buildSnapshot({
        rawBaseAcc,
        rawRecAcc,
        accDrop,
        baseRtSec,
        recRtSec,
        rtSlowPct,
        baseRep,
        recRep,
        zAcc,
        zComb
      });
      return lastSnapshot;
    }

    function getSnapshot() {
      return lastSnapshot || buildSnapshot(null);
    }

    lastSnapshot = buildSnapshot(null);

    return {
      recordTrial,
      getSnapshot,
      setContext,
      reset,
      startWarmedUp,
      dismissForSession,
      DEFAULT_CONFIG
    };
  }

  // ============================================================
  // Guided 3-Phase Ear Warm-Up Readiness Monitor
  // Phase 1 (Anchor, trials 1-3): 2-note diatonic/stage anchors, fixed key, full cadence
  // Phase 2 (Stretch, trials 4-6): Real stage length & pool, full cadence
  // Phase 3 (Ready Check, trials 7+): Real stage settings; fires isReady when
  //         stage-calibrated accuracy + low replays + settled pace align!
  // ============================================================
  function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
  }

  function createWarmupMonitor({
    anchorCount = 3,
    stretchCount = 3,
    minStageTrials = 6,
    recentWindow = 6,
    capTrials = 15,
    maxValidRtMs = 25000
  } = {}) {
    let trials = []; // { acc, rtMs, replays, isStageDifficulty }
    let stageHistAcc = null; // 0..1 or null

    function reset({ stageHistoricalAcc = null } = {}) {
      trials = [];
      stageHistAcc = (typeof stageHistoricalAcc === "number" && isFinite(stageHistoricalAcc))
        ? clamp(stageHistoricalAcc, 0.4, 1.0)
        : null;
      return getSnapshot();
    }

    function getPhaseInfo(nextTrialIdx = trials.length) {
      if (nextTrialIdx < anchorCount) {
        return { phase: "anchor", phaseIndex: 1, phaseLabel: "1 · Anchor" };
      }
      if (nextTrialIdx < anchorCount + stretchCount) {
        return { phase: "stretch", phaseIndex: 2, phaseLabel: "2 · Stretch" };
      }
      return { phase: "ready_check", phaseIndex: 3, phaseLabel: "3 · Lock-In" };
    }

    function getAccTarget() {
      if (stageHistAcc !== null) {
        return clamp(stageHistAcc - 0.05, 0.65, 0.85);
      }
      return 0.80;
    }

    function recordTrial({ acc, rtMs = null, replays = 0 }) {
      const idx = trials.length;
      const isStageDifficulty = idx >= anchorCount;
      const validRt = (rtMs !== null && isFinite(rtMs) && rtMs >= 0 && rtMs <= maxValidRtMs)
        ? clamp(rtMs, 350, maxValidRtMs)
        : null;
      trials.push({
        acc: clamp(Number(acc) || 0, 0, 1),
        rtMs: validRt,
        replays: clamp(Number(replays) || 0, 0, 4),
        isStageDifficulty
      });
      return getSnapshot();
    }

    function getSnapshot() {
      const n = trials.length;
      const stageTrials = trials.filter((t) => t.isStageDifficulty);
      const stageN = stageTrials.length;
      const accTarget = getAccTarget();
      const info = getPhaseInfo(n);

      const recentSlice = stageTrials.slice(Math.max(0, stageN - recentWindow));
      const recentAcc = recentSlice.length > 0 ? mean(recentSlice.map((t) => t.acc)) : null;

      const repSlice = stageTrials.slice(Math.max(0, stageN - 5));
      const recentAvgReplays = repSlice.length > 0 ? mean(repSlice.map((t) => t.replays)) : null;

      const allValidRts = trials.map((t) => t.rtMs).filter((v) => v !== null);
      const recentRts = stageTrials.slice(Math.max(0, stageN - 4)).map((t) => t.rtMs).filter((v) => v !== null);
      const earlyRts = trials.slice(0, Math.min(4, trials.length)).map((t) => t.rtMs).filter((v) => v !== null);

      const recentMedRtMs = recentRts.length >= 2 ? median(recentRts) : (allValidRts.length > 0 ? median(allValidRts) : null);
      const earlyMedRtMs = earlyRts.length >= 2 ? median(earlyRts) : null;

      // Pace is settled if either already crisp (<= 3.8s) or at/faster than opening warm-up pace (+15% margin)
      const paceSettled = recentMedRtMs === null
        || recentMedRtMs <= 3800
        || (earlyMedRtMs !== null && recentMedRtMs <= earlyMedRtMs * 1.15);

      const accMet = recentAcc !== null && recentAcc >= accTarget;
      const fluencyMet = recentAvgReplays === null || recentAvgReplays <= 1.0;

      const isReady = stageN >= minStageTrials && accMet && fluencyMet && paceSettled;
      const isCapReached = !isReady && n >= capTrials;

      // Smooth progress bar toward warm-up readiness (~9-10 trials typical)
      const targetTypical = anchorCount + minStageTrials;
      let progressPct = Math.min(95, Math.round((n / targetTypical) * 100));
      if (isReady) progressPct = 100;

      return {
        n,
        stageN,
        minStageTrials,
        anchorCount,
        stretchCount,
        capTrials,
        phase: isReady ? "warmed_up" : info.phase,
        phaseIndex: isReady ? 3 : info.phaseIndex,
        phaseLabel: isReady ? "Warmed Up!" : info.phaseLabel,
        progressPct,
        recentAccPct: recentAcc !== null ? Math.round(recentAcc * 100) : null,
        accTargetPct: Math.round(accTarget * 100),
        recentMedRtSec: recentMedRtMs !== null ? Number((recentMedRtMs / 1000).toFixed(1)) : null,
        recentAvgReplays: recentAvgReplays !== null ? Number(recentAvgReplays.toFixed(1)) : null,
        accMet,
        fluencyMet,
        paceSettled,
        isReady,
        isCapReached
      };
    }

    return {
      reset,
      recordTrial,
      getSnapshot,
      getPhaseInfo
    };
  }

  return { createMonitor, createWarmupMonitor, DEFAULT_CONFIG };
});
