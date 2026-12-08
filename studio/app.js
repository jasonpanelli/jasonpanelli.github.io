// ============================================================
// Music Studio Hub — Stage, Concert Tour World Map, Trends & Sync
// ============================================================

(function () {
  "use strict";

  const SS = window.StudioState;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 26;

  const QUOTES_IDLE = [
    "“Ayyy-oh! Close one ring to light up the stadium.”",
    "“Ready when you are — let’s dial in your ear and internal pitch.”",
    "“Just 5 minutes gets the spotlights glowing.”"
  ];
  const QUOTES_ACTIVE = [
    "“Sounding electric! Keep those rings spinning.”",
    "“Spotlights are up — you’re building serious pitch memory.”",
    "“Stack a quick Delayed Echo or Sight-Sing set while your ear is warm!”"
  ];
  const QUOTES_STAR = [
    "“ALL 3 RINGS CLOSED! Sold-out stadium headliner tonight!”",
    "“Champion energy — Ear, Echo, and Sight-Singing all locked in!”",
    "“Aviators on. That’s how legends stack days.”"
  ];

  // Winding node coordinates from bottom (Stop 1) to summit (Stop 5)
  const MAP_NODE_COORDS = [
    { x: 96,  y: 388 }, // 1. Bedroom Practice
    { x: 262, y: 314 }, // 2. Coffeehouse Open Mic
    { x: 98,  y: 236 }, // 3. Underground Jazz Club
    { x: 260, y: 158 }, // 4. City Theater
    { x: 180, y: 78  }  // 5. Sold-Out Arena
  ];

  let activeTab = "stage";
  let selectedVenueIdx = null;

  function setRingArc(id, pct) {
    const el = document.getElementById(id);
    if (!el) return;
    const offset = RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(100, pct)) / 100);
    el.style.strokeDashoffset = String(offset.toFixed(1));
  }

  function pickNextMission(snap) {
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
          ? `Next up: Stage ${snap.ear.closestMission.stageNum} (${snap.ear.closestMission.n}/200)`
          : "All active stages cleared — sharpen with Survival Mode!"
      };
    }
    if (snap.rings.echo.pct < 100) {
      const rem = snap.rings.echo.target - snap.rings.echo.current;
      return {
        href: "../sightsing/?mode=echo",
        title: `Close your Delayed Echo Ring (${rem} left)`,
        sub: snap.echo && snap.echo.closestMission
          ? `Hold the phrase silently, then sing it back · Stage ${snap.echo.closestMission.stageNum}`
          : "Hear → silent hold → sing back to lock in audiation"
      };
    }
    if (snap.rings.sight.pct < 100) {
      const rem = snap.rings.sight.target - snap.rings.sight.current;
      return {
        href: "../sightsing/?mode=sight",
        title: `Close your Sight-Sing Ring (${rem} left)`,
        sub: snap.sightSing && snap.sightSing.closestMission
          ? `Blind solfege → voice recall · Stage ${snap.sightSing.closestMission.stageNum}`
          : "Keep building pure label → internal pitch recall"
      };
    }
    return {
      href: "../solfege/",
      title: "All 3 rings closed! Try a 3-Heart Survival run",
      sub: "Bonus round — see if you can set a new Personal Best streak."
    };
  }

  // ==================== RENDER: STAGE TAB ====================
  function renderStageTab(snap) {
    document.getElementById("streak-count").textContent = String(snap.streakInfo.streak);
    const freezePill = document.getElementById("freeze-pill");
    if (snap.streakInfo.freezesAvailable > 0) {
      freezePill.classList.remove("hidden");
      document.getElementById("freeze-count").textContent = String(snap.streakInfo.freezesAvailable);
    } else {
      freezePill.classList.add("hidden");
    }

    const syncCfg = SS.loadSyncConfig();
    document.getElementById("open-sync-btn").classList.toggle("is-synced", Boolean(syncCfg.url));

    const stageCard = document.getElementById("stage-card");
    const isStar = snap.closedRings === 3;
    const echoLvl = snap.echo ? snap.echo.stageLevel : 0;
    const sightLvl = snap.sightSing ? snap.sightSing.stageLevel : 0;
    stageCard.dataset.earLvl = String(snap.ear.stageLevel);
    stageCard.dataset.voiceLvl = String(echoLvl);
    stageCard.dataset.crowdLvl = String(sightLvl);
    stageCard.dataset.star = String(isStar);

    const moodBadge = document.getElementById("stage-mood-badge");
    moodBadge.classList.toggle("is-star", isStar);
    moodBadge.textContent = isStar ? "★ Headliner Mode" : snap.closedRings >= 1 ? "On Stage" : "Soundcheck";

    document.getElementById("stage-levels-text").textContent =
      `Lights Lv.${snap.ear.stageLevel} · Aura Lv.${echoLvl} · Crowd Lv.${sightLvl}`;

    const isSinging = snap.closedRings >= 1 || snap.rings.ear.current > 0 || snap.rings.echo.current > 0 || snap.rings.sight.current > 0;
    document.getElementById("mouth-chill").classList.toggle("hidden", isSinging);
    document.getElementById("mouth-sing").classList.toggle("hidden", !isSinging);
    document.getElementById("mascot-shades").classList.toggle("hidden", !isStar);

    const quotePool = isStar ? QUOTES_STAR : isSinging ? QUOTES_ACTIVE : QUOTES_IDLE;
    document.getElementById("mascot-quote").textContent = quotePool[0];

    document.getElementById("rings-sub").textContent = `${snap.closedRings}/3 rings closed today`;
    setRingArc("ring-ear-arc", snap.rings.ear.pct);
    setRingArc("ring-echo-arc", snap.rings.echo.pct);
    setRingArc("ring-sight-arc", snap.rings.sight.pct);
    document.getElementById("ring-ear-val").textContent = `${snap.rings.ear.current}/${snap.rings.ear.target}`;
    document.getElementById("ring-echo-val").textContent = `${snap.rings.echo.current}/${snap.rings.echo.target}`;
    document.getElementById("ring-sight-val").textContent = `${snap.rings.sight.current}/${snap.rings.sight.target}`;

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

    const mission = pickNextMission(snap);
    const mCard = document.getElementById("mission-card");
    mCard.href = mission.href;
    document.getElementById("mission-title").textContent = mission.title;
    document.getElementById("mission-sub").textContent = mission.sub;

    const earSkippedStr = snap.ear.stagesSkipped > 0 ? ` · ${snap.ear.stagesSkipped}⏭` : "";
    document.getElementById("lc-ear-pill").textContent =
      `${snap.ear.stagesMastered}/13 Mastered${earSkippedStr}${snap.ear.goldCrowns > 0 ? ` · 👑${snap.ear.goldCrowns}` : ""}`;
    document.getElementById("lc-ear-sub").textContent =
      `Best combo: ${snap.ear.bestCombo}× · Nemesis cleared: ${snap.ear.nemesisCleared}`;

    if (snap.echo) {
      const echoSkippedStr = snap.echo.stagesSkipped > 0 ? ` · ${snap.echo.stagesSkipped}⏭` : "";
      document.getElementById("lc-echo-pill").textContent =
        `${snap.echo.stagesMastered}/13 Mastered${echoSkippedStr}${snap.echo.goldCrowns > 0 ? ` · 👑${snap.echo.goldCrowns}` : ""}`;
      document.getElementById("lc-echo-sub").textContent =
        `Today: ${snap.echo.todayCount} seq · Best combo: ${snap.echo.bestCombo}× · 3s/5s/8s silent hold`;
    }

    if (snap.sightSing) {
      const ssSkippedStr = snap.sightSing.stagesSkipped > 0 ? ` · ${snap.sightSing.stagesSkipped}⏭` : "";
      document.getElementById("lc-sightsing-pill").textContent =
        `${snap.sightSing.stagesMastered}/13 Mastered${ssSkippedStr}${snap.sightSing.goldCrowns > 0 ? ` · 👑${snap.sightSing.goldCrowns}` : ""}`;
      document.getElementById("lc-sightsing-sub").textContent =
        `Today: ${snap.sightSing.todayCount} seq · Best combo: ${snap.sightSing.bestCombo}× · Blind label → voice`;
    }
  }

  // ==================== RENDER: CONCERT TOUR WORLD MAP ====================
  function renderTourMap(snap) {
    const { venues, currentVenueIdx } = snap.tour;
    if (selectedVenueIdx === null) selectedVenueIdx = currentVenueIdx;

    const curVenue = venues[currentVenueIdx];
    document.getElementById("tour-stop-badge").textContent = `Stop ${curVenue.num}/5`;
    document.getElementById("tour-summary-sub").textContent =
      `Currently playing: ${curVenue.icon} ${curVenue.name} (${curVenue.pct}% complete)`;

    const svg = document.getElementById("tour-map-svg");
    const parts = [];

    // Subtle starry night map backdrop
    parts.push(`
      <defs>
        <linearGradient id="mapBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0d1935" />
          <stop offset="50%" stop-color="#0b1328" />
          <stop offset="100%" stop-color="#080e1c" />
        </linearGradient>
      </defs>
      <rect width="360" height="440" fill="url(#mapBg)" />
      <circle cx="42" cy="40" r="1.4" fill="#7dd3fc" opacity="0.5" />
      <circle cx="315" cy="54" r="1.8" fill="#fbbf24" opacity="0.55" />
      <circle cx="290" cy="195" r="1.3" fill="#c084fc" opacity="0.45" />
      <circle cx="48" cy="290" r="1.5" fill="#38bdf8" opacity="0.4" />
      <circle cx="322" cy="365" r="1.5" fill="#34d399" opacity="0.4" />
    `);

    // Winding road segments connecting Stop 1 -> Stop 5
    for (let i = 0; i < MAP_NODE_COORDS.length - 1; i++) {
      const a = MAP_NODE_COORDS[i];
      const b = MAP_NODE_COORDS[i + 1];
      const midY = (a.y + b.y) / 2;
      const d = `M ${a.x} ${a.y} C ${a.x} ${midY}, ${b.x} ${midY}, ${b.x} ${b.y}`;
      const unlocked = i < currentVenueIdx || venues[i].cleared;

      parts.push(`
        <path d="${d}" fill="none" stroke="${unlocked ? "#38bdf8" : "#243247"}" stroke-width="${unlocked ? 5 : 4}" stroke-dasharray="${unlocked ? "none" : "6 6"}" stroke-linecap="round" opacity="${unlocked ? 0.85 : 0.7}" />
      `);
    }

    // Venue Nodes
    venues.forEach((v, idx) => {
      const pt = MAP_NODE_COORDS[idx];
      const isCurrent = idx === currentVenueIdx;
      const isSelected = idx === selectedVenueIdx;
      const nodeFill = v.cleared ? "#064e3b" : isCurrent ? "#0c4a6e" : "#151f33";
      const nodeStroke = v.cleared ? "#10b981" : isSelected ? "#38bdf8" : isCurrent ? "#7dd3fc" : "#334155";

      // Progress ring around venue node
      const ringC = 2 * Math.PI * 25;
      const ringOff = ringC * (1 - v.pct / 100);
      const labelOnLeft = pt.x > 200;
      const textX = idx === 4 ? pt.x : labelOnLeft ? pt.x - 38 : pt.x + 38;
      const textAnchor = idx === 4 ? "middle" : labelOnLeft ? "end" : "start";
      const textY = idx === 4 ? pt.y - 46 : pt.y - 4;

      parts.push(`
        <g class="map-node" data-vidx="${idx}">
          ${isCurrent ? `<circle class="map-beacon" cx="${pt.x}" cy="${pt.y}" r="26" fill="none" stroke="#38bdf8" stroke-width="2" />` : ""}
          <circle cx="${pt.x}" cy="${pt.y}" r="25" fill="${nodeFill}" stroke="${nodeStroke}" stroke-width="${isSelected ? 3 : 2}" />
          <circle cx="${pt.x}" cy="${pt.y}" r="25" fill="none" stroke="${v.cleared ? "#34d399" : "#38bdf8"}" stroke-width="3.2" stroke-dasharray="${ringC.toFixed(1)}" stroke-dashoffset="${ringOff.toFixed(1)}" transform="rotate(-90 ${pt.x} ${pt.y})" stroke-linecap="round" />
          <text x="${pt.x}" y="${pt.y + 7}" text-anchor="middle" font-size="18">${v.icon}</text>
          ${v.cleared ? `<circle cx="${pt.x + 19}" cy="${pt.y - 18}" r="8" fill="#10b981" /><text x="${pt.x + 19}" y="${pt.y - 14.5}" text-anchor="middle" fill="#041912" font-size="10" font-weight="900">✓</text>` : ""}
          <text x="${textX}" y="${textY}" text-anchor="${textAnchor}" fill="#f8fafc" font-size="12" font-weight="800">${v.num}. ${v.name}</text>
          <text x="${textX}" y="${textY + 14}" text-anchor="${textAnchor}" fill="${v.cleared ? "#6ee7b7" : "#94a3b8"}" font-size="10" font-weight="700">${v.cleared ? "Cleared ★" : `${v.pct}% complete`}</text>
        </g>
      `);
    });

    // Cute Mini Studio Singer Mascot standing right beside your current Tour Stop!
    // Outer <g> holds translate so CSS bob animation on inner <g> never overrides position.
    const mp = MAP_NODE_COORDS[currentVenueIdx];
    const mx = mp.x + (currentVenueIdx === 4 ? 50 : mp.x > 200 ? 48 : -48);
    const my = mp.y + 4;
    parts.push(`
      <g transform="translate(${mx - 18}, ${my - 26})">
        <g class="map-mascot-bob">
          <ellipse cx="18" cy="41" rx="11" ry="3.2" fill="rgba(2,6,23,0.65)" />
          <!-- White trousers with red stripe -->
          <rect x="12" y="32" width="5" height="8" rx="2" fill="#f8fafc" />
          <rect x="19" y="32" width="5" height="8" rx="2" fill="#f8fafc" />
          <line x1="12.8" y1="33" x2="12.8" y2="39" stroke="#ef4444" stroke-width="1.2" />
          <line x1="23.2" y1="33" x2="23.2" y2="39" stroke="#ef4444" stroke-width="1.2" />
          <!-- Yellow Wembley jacket + raised fist + half-mic pole -->
          <path d="M10 24 Q3 20 4 11" fill="none" stroke="#facc15" stroke-width="3.6" stroke-linecap="round" />
          <circle cx="4" cy="9.5" r="2.2" fill="#fde68a" />
          <rect x="9" y="21" width="18" height="13" rx="5" fill="#facc15" stroke="#ca8a04" stroke-width="1" />
          <rect x="15" y="21.5" width="6" height="11" rx="1.2" fill="#f8fafc" />
          <line x1="11" y1="25" x2="25" y2="25" stroke="#eab308" stroke-width="1.6" />
          <line x1="26" y1="35" x2="32" y2="16" stroke="#cbd5e1" stroke-width="1.8" stroke-linecap="round" />
          <circle cx="32.4" cy="15" r="2.2" fill="#94a3b8" stroke="#e2e8f0" stroke-width="0.7" />
          <!-- Head, dark swept hair, mustache -->
          <rect x="9" y="4" width="18" height="17" rx="7.5" fill="#fde68a" stroke="#f59e0b" stroke-width="0.9" />
          <path d="M8.5 11 C8.5 3, 13 0.5, 18.5 1 C24 1, 27.5 4, 27.5 11 C25.5 7, 22 6.5, 18 6.5 C14 6.5, 10.5 7.5, 8.5 11 Z" fill="#0f172a" />
          <circle cx="14.5" cy="11.5" r="1.5" fill="#0f172a" />
          <circle cx="21.5" cy="11.5" r="1.5" fill="#0f172a" />
          <path d="M13.5 16 Q16 13.8 18 14.8 Q20 13.8 22.5 16 Q20 16.9 18 16.1 Q16 16.9 13.5 16 Z" fill="#0f172a" />
        </g>
      </g>
    `);

    svg.innerHTML = parts.join("");

    // Bind venue node taps
    svg.querySelectorAll(".map-node").forEach((g) => {
      g.addEventListener("click", () => {
        selectedVenueIdx = Number(g.dataset.vidx);
        renderTourMap(snap);
      });
    });

    // Venue Detail Card below map
    const sv = venues[selectedVenueIdx];
    const detail = document.getElementById("venue-detail-card");
    detail.innerHTML = `
      <div class="card-header-row">
        <div>
          <div class="card-title">${sv.icon} Stop ${sv.num}: ${sv.name}</div>
          <div class="card-sub">${sv.subtitle}</div>
        </div>
        <span class="stage-pill${sv.cleared ? " is-star" : ""}">${sv.cleared ? "Cleared ★" : `${sv.pct}%`}</span>
      </div>
      <div class="venue-pillars-grid">
        <a href="../solfege/" class="vp-card">
          <span class="vp-kicker">🎧 Ear</span>
          <span class="vp-val">${sv.earDone}/${sv.earTotal}</span>
          <span class="vp-sub">Stages ${sv.earStages[0]}–${sv.earStages[sv.earStages.length - 1]} →</span>
        </a>
        <a href="../sightsing/?mode=echo" class="vp-card">
          <span class="vp-kicker">🗣️ Echo</span>
          <span class="vp-val">${sv.echoDone}/${sv.echoTotal}</span>
          <span class="vp-sub">Stages ${sv.earStages[0]}–${sv.earStages[sv.earStages.length - 1]} →</span>
        </a>
        <a href="../sightsing/?mode=sight" class="vp-card">
          <span class="vp-kicker">🎼 Sight-Sing</span>
          <span class="vp-val">${sv.sightDone}/${sv.sightTotal}</span>
          <span class="vp-sub">Stages ${sv.earStages[0]}–${sv.earStages[sv.earStages.length - 1]} →</span>
        </a>
      </div>
    `;
  }

  // ==================== RENDER: TRENDS & ACTIVITY LOG ====================
  function drawTrendChart(canvasId, series, {
    color = "#38bdf8",
    unit = "%",
    minY = 0,
    maxY = 100,
    goalLine = null,
    emptyText = "Complete a few sessions to plot your trend"
  } = {}) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    if (!series || series.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "600 13px -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(emptyText, W / 2, H / 2 + 4);
      ctx.textAlign = "left";
      return;
    }

    const padL = 38, padR = 16, padT = 16, padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const actualMax = Math.max(maxY, ...series.map((s) => s.value));
    const yOf = (v) => padT + ((actualMax - v) / Math.max(1, actualMax - minY)) * plotH;
    const xOf = (i) => series.length === 1 ? padL + plotW / 2 : padL + (i / (series.length - 1)) * plotW;

    // Horizontal reference grid
    ctx.font = "600 10px -apple-system, sans-serif";
    [minY, Math.round((minY + actualMax) / 2), actualMax].forEach((val) => {
      const y = yOf(val);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(`${val}${unit}`, 4, y + 3);
    });

    // Optional goal threshold line
    if (goalLine !== null && goalLine >= minY && goalLine <= actualMax) {
      const gy = yOf(goalLine);
      ctx.strokeStyle = "rgba(16, 185, 129, 0.5)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(W - padR, gy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Area fill under curve
    if (series.length > 1) {
      ctx.beginPath();
      series.forEach((pt, i) => {
        const x = xOf(i), y = yOf(pt.value);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(xOf(series.length - 1), H - padB);
      ctx.lineTo(xOf(0), H - padB);
      ctx.closePath();
      ctx.fillStyle = `${color}22`;
      ctx.fill();
    }

    // Line stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = "round";
    ctx.beginPath();
    series.forEach((pt, i) => {
      const x = xOf(i), y = yOf(pt.value);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Dots + X labels
    const labelEvery = series.length > 7 ? 2 : 1;
    series.forEach((pt, i) => {
      const x = xOf(i), y = yOf(pt.value);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();

      if (i % labelEvery === 0 || i === series.length - 1) {
        ctx.fillStyle = "#94a3b8";
        ctx.textAlign = "center";
        ctx.fillText(pt.label, x, H - 7);
      }
    });
    ctx.textAlign = "left";
  }

  function renderTrendsTab(snap) {
    const { earTrend, voiceTrend, log } = snap.trends;

    document.getElementById("trend-ear-latest").textContent =
      earTrend.length > 0 ? `Latest: ${earTrend[earTrend.length - 1].value}%` : "No data yet";
    document.getElementById("trend-voice-latest").textContent =
      voiceTrend.length > 0 ? `Latest: ${voiceTrend[voiceTrend.length - 1].value}¢` : "No data yet";

    drawTrendChart("chart-ear", earTrend, {
      color: "#38bdf8",
      unit: "%",
      minY: 0,
      maxY: 100,
      goalLine: 85,
      emptyText: "Complete ear sequences to see your accuracy climb"
    });
    drawTrendChart("chart-voice", voiceTrend, {
      color: "#10b981",
      unit: "¢",
      minY: 0,
      maxY: 40,
      goalLine: 15,
      emptyText: "Complete Delayed Echo or Sight-Singing sets to track precision"
    });

    const logList = document.getElementById("activity-log-list");
    logList.innerHTML = "";
    const filteredLog = (log || []).filter((e) => e.pillar !== "song");
    if (filteredLog.length === 0) {
      logList.innerHTML = `<div class="card-sub">No activity logged yet. Complete Ear, Delayed Echo, or Sight-Singing sets and your timeline will populate automatically!</div>`;
      return;
    }

    const icons = { ear: "🎧", echo: "🗣️", voice: "🎼" };
    filteredLog.slice(0, 40).forEach((entry) => {
      const row = document.createElement("div");
      row.className = "log-row";
      row.innerHTML = `
        <div class="log-left">
          <div class="log-badge log-${entry.pillar}">${icons[entry.pillar] || "♪"}</div>
          <div>
            <div class="log-title">${entry.title}</div>
            <div class="log-sub">${entry.date}${entry.detail ? ` · ${entry.detail}` : ""}</div>
          </div>
        </div>
        <span class="log-metric">${entry.metric}</span>
      `;
      logList.appendChild(row);
    });
  }

  function renderAll() {
    const snap = SS.getStudioSnapshot();
    renderStageTab(snap);
    renderTourMap(snap);
    renderTrendsTab(snap);
  }

  // ==================== CLOUD SYNC & BACKUP MODAL ====================
  function refreshTrialTelemetryStatus() {
    const el = document.getElementById("trial-queue-status");
    if (!el || !SS.getTrialQueueStats) return;
    const st = SS.getTrialQueueStats();
    const a = st.localArchiveBySheet;
    const pendingPart = st.pendingTotal > 0
      ? `${st.pendingTotal} queued for Sheet`
      : "0 queued (all synced)";
    el.textContent = `${pendingPart} · Local archive: ${a.EarTrials} Ear · ${a.SingTrials} Sing`;
    el.className = `sync-status${st.pendingTotal === 0 && st.localArchiveTotal > 0 ? " is-ok" : ""}`;
  }

  async function downloadTrialCsv(sheetName, filePrefix) {
    if (!SS.exportLocalTrialsCsv) return;
    const csv = SS.exportLocalTrialsCsv(sheetName);
    const lines = csv ? csv.split("\n").length - 1 : 0;
    const filename = `${filePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
    const el = document.getElementById("trial-queue-status");

    // 1) On iOS / mobile PWAs where <a download> on blobs is ignored, use native Share Sheet!
    try {
      const isTouch = typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0 || /iPhone|iPad|iPod/i.test(navigator.userAgent));
      if (isTouch && typeof File !== "undefined" && navigator.share && navigator.canShare) {
        const file = new File([csv], filename, { type: "text/csv;charset=utf-8" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          if (el) {
            el.textContent = `✓ Shared ${lines} ${sheetName} row${lines === 1 ? "" : "s"}!`;
            el.className = "sync-status is-ok";
          }
          return;
        }
      }
    } catch (err) {
      if (err && err.name === "AbortError") return; // User dismissed Share Sheet
    }

    // 2) Standard desktop / browser download (append to body for Safari compatibility)
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (el) {
        el.textContent = `⬇ Exported ${lines} ${sheetName} row${lines === 1 ? "" : "s"} to CSV!`;
        el.className = "sync-status is-ok";
      }
    } catch {
      // 3) Clipboard fallback if downloads are blocked
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(csv);
        if (el) {
          el.textContent = `📋 Copied ${lines} ${sheetName} rows to clipboard!`;
          el.className = "sync-status is-ok";
        }
      }
    }
  }

  function openSyncModal() {
    const cfg = SS.loadSyncConfig();
    document.getElementById("sync-url-input").value = cfg.url;
    document.getElementById("sync-token-input").value = cfg.token;
    document.getElementById("sync-auto-toggle").checked = cfg.autoSync;

    const status = document.getElementById("sync-status-msg");
    status.className = "sync-status";
    if (cfg.url && cfg.lastSyncAt) {
      status.textContent = `Connected · Last synced ${new Date(cfg.lastSyncAt).toLocaleString()}`;
      status.classList.add("is-ok");
    } else if (cfg.url) {
      status.textContent = "URL saved — tap Push or Pull to sync.";
    } else {
      status.textContent = "Not configured yet — progress is saved locally on this device.";
    }

    refreshTrialTelemetryStatus();
    document.getElementById("sync-backdrop").classList.remove("hidden");
  }

  function readSyncInputs() {
    return SS.saveSyncConfig({
      url: document.getElementById("sync-url-input").value,
      token: document.getElementById("sync-token-input").value,
      autoSync: document.getElementById("sync-auto-toggle").checked
    });
  }

  function setSyncStatus(msg, state = "") {
    const el = document.getElementById("sync-status-msg");
    el.textContent = msg;
    el.className = `sync-status${state ? ` is-${state}` : ""}`;
  }

  function bindEvents() {
    // 3 Hub Tabs
    document.querySelectorAll(".hub-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        activeTab = tab.dataset.tab;
        document.querySelectorAll(".hub-tab").forEach((t) => {
          const active = t.dataset.tab === activeTab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.id === `panel-${activeTab}`);
        });
        renderAll();
      });
    });

    // Mascot tap bounce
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
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); triggerJump(); }
    });

    // Sync Modal
    document.getElementById("open-sync-btn").addEventListener("click", openSyncModal);
    const closeSync = () => {
      readSyncInputs();
      document.getElementById("sync-backdrop").classList.add("hidden");
      renderAll();
    };
    document.getElementById("close-sync-btn").addEventListener("click", closeSync);
    document.getElementById("sync-backdrop").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeSync();
    });

    document.getElementById("sync-push-btn").addEventListener("click", async () => {
      readSyncInputs();
      setSyncStatus("Pushing studio state & queued trials to Google Sheet…");
      try {
        const res = await SS.pushToCloud();
        if (res && res.trialsPendingOldScript) {
          setSyncStatus("✓ State pushed — redeploy Apps Script (New Version) to sync raw trial tabs!", "err");
        } else {
          setSyncStatus("✓ Pushed to Google Sheet!", "ok");
        }
        refreshTrialTelemetryStatus();
        renderAll();
      } catch (err) {
        setSyncStatus(`Push failed: ${err.message}`, "err");
      }
    });

    document.getElementById("sync-pull-btn").addEventListener("click", async () => {
      readSyncInputs();
      setSyncStatus("Pulling latest state from Google Sheet…");
      try {
        const res = await SS.pullFromCloud({ onlyIfNewer: false });
        setSyncStatus(res.updated ? "✓ Pulled & restored latest cloud state!" : res.reason, "ok");
        renderAll();
      } catch (err) {
        setSyncStatus(`Pull failed: ${err.message}`, "err");
      }
    });

    const backfillBtn = document.getElementById("backfill-trials-btn");
    if (backfillBtn) {
      backfillBtn.addEventListener("click", async () => {
        readSyncInputs();
        const el = document.getElementById("trial-queue-status");
        if (el) {
          el.textContent = "Syncing local trial archive to Google Sheet…";
          el.className = "sync-status";
        }
        try {
          const res = await SS.backfillArchiveToCloud();
          if (res.sent === 0) {
            if (el) {
              el.textContent = "No local trials archived on this device yet.";
              el.className = "sync-status";
            }
          } else if (el) {
            el.textContent = `✓ Synced ${res.writtenTotal} new rows (${res.sent} checked, duplicates skipped)!`;
            el.className = "sync-status is-ok";
          }
        } catch (err) {
          if (el) {
            el.textContent = `Sync failed: ${err.message}`;
            el.className = "sync-status is-err";
          }
        }
      });
    }

    document.getElementById("export-ear-csv-btn").addEventListener("click", () => {
      downloadTrialCsv("EarTrials", "music_studio_ear_trials");
    });
    document.getElementById("export-sing-csv-btn").addEventListener("click", () => {
      downloadTrialCsv("SingTrials", "music_studio_sing_trials");
    });

    document.getElementById("export-backup-btn").addEventListener("click", () => {
      const bundle = SS.exportFullBackup();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `music_studio_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSyncStatus("✓ Backup JSON downloaded.", "ok");
    });

    document.getElementById("import-backup-input").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const bundle = JSON.parse(await file.text());
        SS.importFullBackup(bundle);
        setSyncStatus("✓ Backup JSON imported & restored!", "ok");
        renderAll();
      } catch (err) {
        setSyncStatus(`Import failed: ${err.message}`, "err");
      }
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();
    renderAll();

    // Auto-pull newer cloud state quietly if configured
    const cfg = SS.loadSyncConfig();
    if (cfg.url && cfg.autoSync) {
      try {
        const res = await SS.pullFromCloud({ onlyIfNewer: true });
        if (res.updated) renderAll();
      } catch {
        // Offline or network hiccup — local state works seamlessly
      }
    }
  });
})();
