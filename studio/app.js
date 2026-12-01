// ============================================================
// Music Studio Hub — Living Concert Stage & Cross-App Progress
// ============================================================

(function () {
  "use strict";

  const SS = window.StudioState;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 26; // 163.36

  const QUOTES_IDLE = [
    "“Mic check! Close one ring to light up the stage.”",
    "“Ready when you are — let’s dial in the ear or warm up those scales.”",
    "“Just 5 minutes gets the spotlights glowing.”"
  ];
  const QUOTES_ACTIVE = [
    "“Sounding tight! Keep those rings spinning.”",
    "“Spotlights are up — you’re building serious pitch memory.”",
    "“Let’s flip one more weak phrase or key to Gold!”"
  ];
  const QUOTES_STAR = [
    "“ALL 3 RINGS CLOSED! Sold-out energy on stage tonight!”",
    "“Headliner status unlocked — ear, voice, and song all dialed in!”",
    "“Shades on. That’s how pros stack days.”"
  ];

  function setRingArc(id, pct) {
    const el = document.getElementById(id);
    if (!el) return;
    const offset = RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(100, pct)) / 100);
    el.style.strokeDashoffset = String(offset.toFixed(1));
  }

  function pickNextMission(snap) {
    // Prioritize closest finite finish line (Goal-Gradient)
    if (snap.song.worstPhrase) {
      const p = snap.song.worstPhrase;
      return {
        href: "../pitchscorer/",
        title: `Flip Phrase ${p.index}${p.crossesBridge ? " (Bridge)" : ""} on ${snap.song.activeSongName}`,
        sub: `Currently ${p.bestPct}% — loop it in Live Mode and push it past 85%!`
      };
    }
    if (snap.ear.closestMission && snap.ear.closestMission.n > 0 && snap.ear.closestMission.remaining <= 60) {
      const m = snap.ear.closestMission;
      return {
        href: "../solfege/",
        title: `${m.remaining} trials left to complete Stage ${m.stageNum}`,
        sub: `Current accuracy: ${m.pct}% — finish the 200-trial block!`
      };
    }
    if (snap.rings.ear.pct < 100) {
      const rem = snap.rings.ear.target - snap.rings.ear.current;
      return {
        href: "../solfege/",
        title: `Close your Ear Ring (${rem} sequences to go)`,
        sub: snap.ear.closestMission
          ? `Stage ${snap.ear.closestMission.stageNum} · ${snap.ear.closestMission.n}/200`
          : "All 13 stages mastered — sharpen with Survival Mode!"
      };
    }
    if (snap.rings.voice.pct < 100) {
      const rem = snap.rings.voice.target - snap.rings.voice.current;
      return {
        href: "../vocaltrainer/",
        title: `Close your Voice Ring (${rem} drill${rem === 1 ? "" : "s"} left)`,
        sub: `${snap.vocal.passedKeys}/${snap.vocal.totalKeys} keys passed · push a key to Gold!`
      };
    }
    if (snap.rings.song.pct < 100) {
      return {
        href: "../pitchscorer/",
        title: `Score a take of ${snap.song.activeSongName}`,
        sub: `${snap.song.campaignDone}/${snap.song.campaignTotal} campaign milestones cleared`
      };
    }
    return {
      href: "../solfege/",
      title: "All 3 rings closed! Try a 3-Heart Survival run",
      sub: "Bonus round — see if you can set a new Personal Best streak."
    };
  }

  function renderHub() {
    const snap = SS.getStudioSnapshot();

    // Streak & Freeze
    document.getElementById("streak-count").textContent = String(snap.streakInfo.streak);
    const freezePill = document.getElementById("freeze-pill");
    if (snap.streakInfo.freezesAvailable > 0) {
      freezePill.classList.remove("hidden");
      document.getElementById("freeze-count").textContent = String(snap.streakInfo.freezesAvailable);
    } else {
      freezePill.classList.add("hidden");
    }

    // Living Stage & Mascot state
    const stageCard = document.getElementById("stage-card");
    const isStar = snap.closedRings === 3;
    stageCard.dataset.earLvl = String(snap.ear.stageLevel);
    stageCard.dataset.voiceLvl = String(snap.vocal.stageLevel);
    stageCard.dataset.crowdLvl = String(snap.song.crowdLevel);
    stageCard.dataset.star = String(isStar);

    const moodBadge = document.getElementById("stage-mood-badge");
    moodBadge.classList.toggle("is-star", isStar);
    moodBadge.textContent = isStar
      ? "★ Headliner Mode"
      : snap.closedRings >= 1
      ? "On Stage"
      : "Soundcheck";

    document.getElementById("stage-levels-text").textContent =
      `Lights Lv.${snap.ear.stageLevel} · Aura Lv.${snap.vocal.stageLevel} · Crowd Lv.${snap.song.crowdLevel}`;

    // Mascot facial expression & shades
    const isSinging = snap.closedRings >= 1 || snap.rings.ear.current > 0 || snap.rings.voice.current > 0 || snap.rings.song.current > 0;
    document.getElementById("mouth-chill").classList.toggle("hidden", isSinging);
    document.getElementById("mouth-sing").classList.toggle("hidden", !isSinging);
    document.getElementById("mascot-shades").classList.toggle("hidden", !isStar);

    const quotePool = isStar ? QUOTES_STAR : isSinging ? QUOTES_ACTIVE : QUOTES_IDLE;
    document.getElementById("mascot-quote").textContent = quotePool[0];

    // 3 Daily Rings
    document.getElementById("rings-sub").textContent = `${snap.closedRings}/3 rings closed today`;
    setRingArc("ring-ear-arc", snap.rings.ear.pct);
    setRingArc("ring-voice-arc", snap.rings.voice.pct);
    setRingArc("ring-song-arc", snap.rings.song.pct);
    document.getElementById("ring-ear-val").textContent = `${snap.rings.ear.current}/${snap.rings.ear.target}`;
    document.getElementById("ring-voice-val").textContent = `${snap.rings.voice.current}/${snap.rings.voice.target}`;
    document.getElementById("ring-song-val").textContent = `${snap.rings.song.current}/${snap.rings.song.target}`;

    // Weekly strip
    const weekBadge = document.getElementById("week-goal-badge");
    weekBadge.textContent = `${snap.streakInfo.activeThisWeek}/${snap.streakInfo.weekGoal} days this week`;
    weekBadge.classList.toggle("is-goal", snap.streakInfo.activeThisWeek >= snap.streakInfo.weekGoal);

    const strip = document.getElementById("week-strip");
    strip.innerHTML = "";
    snap.streakInfo.weekDays.forEach((d) => {
      const cell = document.createElement("div");
      cell.className = "day-dot";
      if (d.active) cell.classList.add("is-active");
      if (d.isToday) cell.classList.add("is-today");
      cell.textContent = d.active ? `${d.label} ✓` : d.label;
      strip.appendChild(cell);
    });

    // Next Finish Line Mission
    const mission = pickNextMission(snap);
    const mCard = document.getElementById("mission-card");
    mCard.href = mission.href;
    document.getElementById("mission-title").textContent = mission.title;
    document.getElementById("mission-sub").textContent = mission.sub;

    // 3 Launch Cards
    document.getElementById("lc-ear-pill").textContent =
      `${snap.ear.stagesMastered}/13 Mastered${snap.ear.goldCrowns > 0 ? ` · 👑${snap.ear.goldCrowns}` : ""}`;
    document.getElementById("lc-ear-sub").textContent =
      `Best combo: ${snap.ear.bestCombo}× · Nemesis bounties cleared: ${snap.ear.nemesisCleared}`;

    document.getElementById("lc-voice-pill").textContent =
      `${snap.vocal.passedKeys}/${snap.vocal.totalKeys} Keys`;
    document.getElementById("lc-voice-sub").textContent =
      `Gold keys: ${snap.vocal.goldKeys} · Zero-Drift vowel locks: ${snap.vocal.vowelLocksCount}`;

    document.getElementById("lc-song-name").textContent = `Song Scorer · ${snap.song.activeSongName}`;
    document.getElementById("lc-song-pill").textContent = snap.song.totalPhrases > 0
      ? `${snap.song.greenPhrases}/${snap.song.totalPhrases} Green`
      : `${snap.song.campaignDone}/${snap.song.campaignTotal} Campaign`;
    document.getElementById("lc-song-sub").textContent = snap.song.totalPhrases > 0
      ? `Gold phrases: ${snap.song.goldPhrases} · Campaign: ${snap.song.campaignDone}/${snap.song.campaignTotal}`
      : `Takes saved: ${snap.song.takesSaved} · Track all 8 song milestones`;
  }

  function bindMascotTap() {
    const btn = document.getElementById("mascot-stage-btn");
    const mascot = document.getElementById("mascot-group");
    const quoteEl = document.getElementById("mascot-quote");
    let quoteIdx = 0;

    const triggerJump = () => {
      mascot.classList.remove("is-jump");
      void mascot.offsetWidth;
      mascot.classList.add("is-jump");
      if (navigator.vibrate) navigator.vibrate(12);

      const snap = SS.getStudioSnapshot();
      const pool = snap.closedRings === 3 ? QUOTES_STAR : snap.closedRings >= 1 ? QUOTES_ACTIVE : QUOTES_IDLE;
      quoteIdx = (quoteIdx + 1) % pool.length;
      quoteEl.textContent = pool[quoteIdx];
    };

    btn.addEventListener("click", triggerJump);
    btn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        triggerJump();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderHub();
    bindMascotTap();
  });
})();
