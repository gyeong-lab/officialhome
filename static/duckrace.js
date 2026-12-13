(() => {
  const DUCK_COLORS = [
    "#facc15", "#fb7185", "#38bdf8", "#34d399", "#a78bfa",
    "#fb923c", "#f472b6", "#2dd4bf", "#60a5fa", "#f87171",
    "#a3e635", "#e879f9", "#fbbf24", "#22d3ee", "#818cf8"
  ];

  let bound = false;
  let rafId = null;
  let raceState = null;

  // Config state
  let participants = [
    { name: "체온", count: 1, color: DUCK_COLORS[0] },
    { name: "핑꾸", count: 1, color: DUCK_COLORS[1] },
    { name: "별풍선", count: 1, color: DUCK_COLORS[2] },
    { name: "매니저", count: 1, color: DUCK_COLORS[3] },
  ];
  let durationSec = 15;
  let winMode = "first"; // "first" | "last"
  let bgmEnabled = true;
  let hazardsEnabled = true;

  // Lightweight Web Audio Arcade Duck-Race BGM + SFX
  let audioCtx = null;
  let bgmTimer = null;
  let bgmStep = 0;

  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, dur, type = "triangle", gainVal = 0.08, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx || !bgmEnabled || !freq) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function playStartHorn() {
    if (!bgmEnabled) return;
    playTone(523.25, 0.12, "square", 0.06, 0);
    playTone(659.25, 0.12, "square", 0.06, 0.14);
    playTone(783.99, 0.28, "square", 0.08, 0.28);
  }

  function playWinFanfare() {
    if (!bgmEnabled) return;
    const notes = [
      [523.25, 0.11, 0],
      [659.25, 0.11, 0.11],
      [783.99, 0.11, 0.22],
      [1046.5, 0.38, 0.34],
      [783.99, 0.12, 0.56],
      [1046.5, 0.45, 0.70],
    ];
    notes.forEach(([f, d, dl]) => playTone(f, d, "triangle", 0.11, dl));
  }

  function playHazardSfx(kind) {
    if (!bgmEnabled) return;
    if (kind === "shock") {
      playTone(880, 0.06, "sawtooth", 0.09, 0);
      playTone(440, 0.08, "sawtooth", 0.09, 0.06);
      playTone(980, 0.08, "sawtooth", 0.09, 0.14);
    } else if (kind === "meteor") {
      playTone(180, 0.18, "sawtooth", 0.12, 0);
      playTone(95, 0.28, "triangle", 0.14, 0.08);
    } else {
      playTone(360, 0.12, "sine", 0.09, 0);
      playTone(260, 0.18, "sine", 0.09, 0.1);
    }
  }

  const BGM_LEAD = [
    523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33,
    523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 0,
    698.46, 880.0, 1046.5, 880.0, 783.99, 659.25, 587.33, 659.25,
    783.99, 659.25, 587.33, 523.25, 587.33, 659.25, 523.25, 0,
  ];
  const BGM_BASS = [
    130.81, 0, 196.0, 0, 146.83, 0, 196.0, 0,
    130.81, 0, 164.81, 0, 196.0, 0, 130.81, 0,
    174.61, 0, 220.0, 0, 196.0, 0, 164.81, 0,
    146.83, 0, 196.0, 0, 130.81, 0, 130.81, 0,
  ];

  function startRaceBgm() {
    stopRaceBgm();
    if (!bgmEnabled) return;
    bgmStep = 0;
    playStartHorn();
    bgmTimer = setInterval(() => {
      if (!bgmEnabled || !raceState || !raceState.running) {
        stopRaceBgm();
        return;
      }
      const idx = bgmStep % BGM_LEAD.length;
      if (BGM_LEAD[idx]) playTone(BGM_LEAD[idx], 0.14, "square", 0.038, 0);
      if (BGM_BASS[idx]) playTone(BGM_BASS[idx], 0.16, "triangle", 0.075, 0);
      bgmStep += 1;
    }, 175);
  }

  function stopRaceBgm() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function totalDuckCount() {
    return participants.reduce((acc, p) => acc + Math.max(1, Number(p.count) || 1), 0);
  }

  function nextColor(idx) {
    return DUCK_COLORS[idx % DUCK_COLORS.length];
  }

  function updateSummaryBadges() {
    const badge = document.getElementById("duck-total-badge");
    if (badge) {
      const modeTxt = winMode === "first" ? "선착순 1등" : "꼴찌 우승";
      badge.textContent = `참가자 ${participants.length}명 · 오리배 ${totalDuckCount()}대 · ${durationSec}초 · ${modeTxt}`;
    }
    const finEl = document.getElementById("duck-hud-finished");
    if (finEl && (!raceState || !raceState.running)) {
      finEl.textContent = `0 / ${totalDuckCount()}`;
    }
    const timeEl = document.getElementById("duck-hud-time");
    if (timeEl && (!raceState || !raceState.running)) {
      timeEl.textContent = `0.0초 / ${durationSec}초`;
    }
  }

  function addParticipantsFromText(rawText) {
    const tokens = String(rawText || "")
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) return 0;

    let added = 0;
    tokens.forEach((tok) => {
      let name = tok;
      let cnt = 1;
      const m = tok.match(/^(.+?)\s*[*xX]\s*(\d+)$/);
      if (m) {
        name = m[1].trim();
        cnt = Math.max(1, Math.min(20, parseInt(m[2], 10) || 1));
      }
      if (!name) return;
      name = name.slice(0, 20);
      const existing = participants.find((p) => p.name === name);
      if (existing) {
        existing.count = Math.min(20, existing.count + cnt);
      } else {
        participants.push({
          name,
          count: cnt,
          color: nextColor(participants.length),
        });
      }
      added += 1;
    });
    return added;
  }

  function renderParticipantList() {
    const listEl = document.getElementById("duck-participant-list");
    updateSummaryBadges();
    if (!listEl) return;

    listEl.innerHTML = "";
    if (!participants.length) {
      listEl.innerHTML = `<p class="muted small" style="margin:6px 0">참가자를 추가해 주세요. (예: 닉네임 입력 후 추가)</p>`;
      return;
    }

    participants.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = "duck-p-row";
      row.innerHTML = `
        <div class="duck-p-left">
          <span class="duck-color-dot" style="background:${p.color}"></span>
          <strong class="duck-p-name"></strong>
        </div>
        <div class="duck-p-controls">
          <button type="button" class="btn btn-outline btn-xs duck-dec" title="오리 개수 줄이기">−</button>
          <span class="duck-p-cnt">${p.count}마리</span>
          <button type="button" class="btn btn-outline btn-xs duck-inc" title="오리 개수 늘리기">+</button>
          <button type="button" class="btn btn-outline btn-xs duck-del" title="삭제">✕</button>
        </div>
      `;
      row.querySelector(".duck-p-name").textContent = p.name;
      row.querySelector(".duck-dec").addEventListener("click", () => {
        if (p.count > 1) {
          p.count -= 1;
          renderParticipantList();
          drawIdleTrack();
        }
      });
      row.querySelector(".duck-inc").addEventListener("click", () => {
        if (p.count < 20) {
          p.count += 1;
          renderParticipantList();
          drawIdleTrack();
        }
      });
      row.querySelector(".duck-del").addEventListener("click", () => {
        participants.splice(idx, 1);
        renderParticipantList();
        drawIdleTrack();
      });
      listEl.appendChild(row);
    });
  }

  function buildDucks() {
    const ducks = [];
    let laneIdx = 0;
    participants.forEach((p) => {
      const cnt = Math.max(1, Number(p.count) || 1);
      for (let i = 0; i < cnt; i++) {
        const label = cnt > 1 ? `${p.name} #${i + 1}` : p.name;
        ducks.push({
          id: `${laneIdx}`,
          owner: p.name,
          label,
          color: p.color,
          lane: laneIdx,
          progress: 0, // 0..1
          speedFactor: 0.88 + Math.random() * 0.24,
          burstTimer: Math.random() * 1.1,
          burstMult: 1,
          isTurbo: false,
          stunTimer: 0,
          stunKind: "",
          bobPhase: Math.random() * Math.PI * 2,
          finished: false,
          finishTime: null,
        });
        laneIdx += 1;
      }
    });
    return ducks;
  }

  function resizeCanvas(canvas, laneCount) {
    const wrap = canvas.parentElement;
    const width = Math.max(320, (wrap ? wrap.clientWidth : 1080));
    const maxViewportH = Math.max(420, Math.min(720, window.innerHeight - 255));
    const idealPerLane = laneCount <= 5 ? 78 : laneCount <= 10 ? 54 : laneCount <= 18 ? 40 : 30;
    const height = Math.max(380, Math.min(maxViewportH, 92 + laneCount * idealPerLane));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    return { width, height, dpr };
  }

  function drawDuckSprite(ctx, x, y, color, scale, bobY, label, rankNum, isTurbo, isFocusTarget, stunKind, stunTimer, elapsed) {
    ctx.save();
    const shakeX = stunTimer > 0 ? Math.sin(elapsed * 45) * 3.5 : 0;
    const shakeY = stunTimer > 0 ? Math.cos(elapsed * 38) * 2.2 : 0;
    ctx.translate(x + shakeX, y + bobY + shakeY);

    // Water wake / turbo splash
    ctx.strokeStyle = isTurbo ? "rgba(253, 224, 71, 0.9)" : "rgba(255,255,255,0.68)";
    ctx.lineWidth = isTurbo ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(-24 * scale, 9 * scale);
    ctx.quadraticCurveTo(-34 * scale, 13 * scale, -44 * scale, 9 * scale);
    ctx.moveTo(-20 * scale, 14 * scale);
    ctx.quadraticCurveTo(-28 * scale, 17 * scale, -36 * scale, 14 * scale);
    ctx.stroke();

    // Highlight glow for current 1st/contender
    if (isFocusTarget) {
      ctx.save();
      ctx.strokeStyle = "rgba(253, 224, 71, 0.95)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(2 * scale, 2 * scale, 22 * scale, 16 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Duck body
    ctx.fillStyle = color;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 4 * scale, 16 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wing
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    ctx.beginPath();
    ctx.ellipse(-2 * scale, 5 * scale, 7.5 * scale, 4.8 * scale, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Duck head
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(10.5 * scale, -6.5 * scale, 8 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(13 * scale, -8 * scale, 1.7 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Beak
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.moveTo(17.5 * scale, -7 * scale);
    ctx.lineTo(24.5 * scale, -4.5 * scale);
    ctx.lineTo(17.5 * scale, -2 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Nickname + live rank badge above duck
    const rankStr = rankNum === 1 ? "👑1위" : `${rankNum}위`;
    const stunIcon = stunTimer > 0 ? (stunKind === "shock" ? " ⚡감전!" : stunKind === "meteor" ? " ☄️충돌!" : " 🌀휘청!") : "";
    const fullTxt = `${rankStr} ${label}${stunIcon || (isTurbo ? " 🔥" : "")}`;
    ctx.font = `800 ${Math.max(10.5, Math.round(12 * Math.min(1.08, scale + 0.12)))}px Pretendard, sans-serif`;
    const tw = ctx.measureText(fullTxt).width;
    const padX = 7;
    const boxW = tw + padX * 2;
    const boxH = 19;
    const boxX = -boxW / 2;
    const boxY = -30 * scale - 9;

    ctx.fillStyle = stunTimer > 0 ? "rgba(220, 38, 38, 0.92)" : rankNum === 1 ? "rgba(190, 24, 93, 0.92)" : "rgba(15, 23, 42, 0.82)";
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 9.5);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fullTxt, 0, boxY + boxH / 2 + 0.5);

    // Hazard visual animations directly on struck ducks!
    if (stunTimer > 0) {
      if (stunKind === "shock") {
        // Jagged yellow lightning bolt striking from above
        ctx.save();
        ctx.strokeStyle = "#fef08a";
        ctx.shadowColor = "#facc15";
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3.2;
        const jx = Math.sin(elapsed * 55) * 4;
        ctx.beginPath();
        ctx.moveTo(jx - 8, -110 * scale);
        ctx.lineTo(jx + 7, -75 * scale);
        ctx.lineTo(jx - 5, -50 * scale);
        ctx.lineTo(jx + 9, -25 * scale);
        ctx.lineTo(0, -2 * scale);
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      } else if (stunKind === "meteor") {
        // Falling fiery meteor during initial impact (stunTimer > 0.75) + expanding splash ring
        ctx.save();
        if (stunTimer > 0.78) {
          const dropFrac = Math.max(0, Math.min(1, (stunTimer - 0.78) / 0.52));
          const mx = 48 * dropFrac;
          const my = -125 * dropFrac;
          // Fire trail
          const tGrad = ctx.createLinearGradient(mx + 22, my - 30, mx, my);
          tGrad.addColorStop(0, "rgba(251, 146, 60, 0)");
          tGrad.addColorStop(1, "rgba(239, 68, 68, 0.95)");
          ctx.strokeStyle = tGrad;
          ctx.lineWidth = 12 * scale;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(mx + 26, my - 36);
          ctx.lineTo(mx, my);
          ctx.stroke();
          // Meteor rock
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.arc(mx, my, 10 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fef08a";
          ctx.beginPath();
          ctx.arc(mx - 2, my - 2, 5 * scale, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Impact shockwave ring
          const ringP = 1 - stunTimer / 0.78;
          ctx.strokeStyle = `rgba(251, 146, 60, ${Math.max(0, 1 - ringP)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(0, 4 * scale, (18 + ringP * 32) * scale, (10 + ringP * 16) * scale, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Spinning water whirlpool around duck
        ctx.save();
        ctx.translate(0, 5 * scale);
        ctx.rotate(elapsed * 9);
        ctx.strokeStyle = "rgba(186, 230, 253, 0.95)";
        ctx.lineWidth = 2.4;
        for (let r = 10; r <= 24; r += 7) {
          ctx.beginPath();
          ctx.arc(0, 0, r * scale, r * 0.4, r * 0.4 + Math.PI * 1.4);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    ctx.restore();
  }

  function getSortedDucks(ducks) {
    return [...ducks].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
  }

  function drawScene(canvas, ducks, elapsed, totalDur, camState) {
    const laneCount = Math.max(1, ducks.length);
    const { width, height, dpr } = resizeCanvas(canvas, laneCount);
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);

    // Long world track for camera-follow excitement!
    const worldStartX = 110;
    const worldTrackLen = Math.max(2400, totalDur * 210);
    const worldFinishX = worldStartX + worldTrackLen;

    const sorted = getSortedDucks(ducks);
    const focusDuck = winMode === "first" ? sorted[0] : sorted[sorted.length - 1];
    const focusWorldX = focusDuck ? worldStartX + Math.min(1.02, focusDuck.progress) * worldTrackLen : worldStartX;

    // Camera targets focus duck around 62% of screen width so you see ahead & trailing pack
    const targetCamX = Math.max(0, Math.min(worldFinishX + 180 - width, focusWorldX - width * 0.62));
    if (camState) {
      camState.x += (targetCamX - camState.x) * 0.14;
    }
    const camX = camState ? camState.x : 0;

    // Water gradient background
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#0369a1");
    grad.addColorStop(0.5, "#0ea5e9");
    grad.addColorStop(1, "#0284c7");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Parallax scrolling water waves
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1.6;
    const waveOffset = (camX * 0.85 + elapsed * 34) % 56;
    for (let y = 70; y < height; y += 38) {
      ctx.beginPath();
      for (let x = -56; x < width + 56; x += 28) {
        const wx = x - waveOffset;
        const wy = y + Math.sin((x + camX + elapsed * 55) * 0.035) * 3.2;
        if (x === -56) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();
    }

    // World-space vertical distance markers (every 10%)
    for (let step = 0; step <= 10; step++) {
      const frac = step / 10;
      const wx = worldStartX + worldTrackLen * frac;
      const sx = wx - camX;
      if (sx < -60 || sx > width + 60) continue;

      ctx.strokeStyle = frac === 1 ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.22)";
      ctx.lineWidth = frac === 1 ? 3 : 1.2;
      ctx.setLineDash(frac === 1 ? [] : [6, 6]);
      ctx.beginPath();
      ctx.moveTo(sx, 66);
      ctx.lineTo(sx, height - 16);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = "700 11px Pretendard, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(frac === 0 ? "START" : frac === 1 ? "FINISH 🏁" : `${Math.round(frac * 100)}%`, sx, height - 8);
    }

    // Checkered finish line in world space
    const finScreenX = worldFinishX - camX;
    if (finScreenX >= -20 && finScreenX <= width + 20) {
      const sq = 10;
      for (let fy = 66; fy < height - 18; fy += sq) {
        const isEven = Math.floor((fy - 66) / sq) % 2 === 0;
        ctx.fillStyle = isEven ? "#ffffff" : "#0f172a";
        ctx.fillRect(finScreenX - 5, fy, 10, Math.min(sq, height - 18 - fy));
      }
    }

    // Top HUD + Minimap bar on canvas
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fillRect(0, 0, width, 60);

    // Live Top 3 / Contender text
    const top1 = sorted[0];
    const top2 = sorted[1];
    const top3 = sorted[2];
    const lastDuck = sorted[sorted.length - 1];
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 12.5px Pretendard, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const statusText =
      winMode === "first"
        ? `🥇 ${top1 ? top1.label : "-"}   🥈 ${top2 ? top2.label : "-"}   🥉 ${top3 ? top3.label : "-"}`
        : `🐢 꼴찌(우승후보): ${lastDuck ? lastDuck.label : "-"}   |   🥇 선두: ${top1 ? top1.label : "-"}`;
    ctx.fillText(statusText, 14, 18);

    ctx.textAlign = "right";
    ctx.font = "700 11.5px Pretendard, sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.fillText(`${elapsed.toFixed(1)}초 / ${totalDur}초`, width - 14, 18);

    // Minimap track (0% -> 100%)
    const mmX = 14;
    const mmW = width - 28;
    const mmY = 38;
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.roundRect(mmX, mmY, mmW, 10, 5);
    ctx.fill();

    // Camera viewport box on minimap
    const camFracStart = Math.max(0, (camX - worldStartX) / worldTrackLen);
    const camFracEnd = Math.min(1, (camX + width - worldStartX) / worldTrackLen);
    if (camFracEnd > camFracStart) {
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(mmX + camFracStart * mmW, mmY - 2, Math.max(12, (camFracEnd - camFracStart) * mmW), 14);
    }

    // Minimap dots for every duck
    ducks.forEach((d) => {
      const dotX = mmX + Math.min(1, d.progress) * mmW;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(dotX, mmY + 5, d === focusDuck ? 5.2 : 3.6, 0, Math.PI * 2);
      ctx.fill();
      if (d === focusDuck) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });

    // Lane dividers & ducks in camera space
    const topPad = 76;
    const usableH = height - topPad - 22;
    const stepY = usableH / laneCount;
    const scale = Math.max(0.68, Math.min(1.15, stepY / 50));

    ducks.forEach((d, i) => {
      const cy = topPad + stepY * (i + 0.5);
      if (i > 0) {
        ctx.strokeStyle = "rgba(255,255,255,0.13)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, topPad + stepY * i);
        ctx.lineTo(width, topPad + stepY * i);
        ctx.stroke();
      }
      const wx = worldStartX + Math.min(1.03, d.progress) * worldTrackLen;
      const sx = wx - camX;
      // If off-screen to the left, show an arrow indicator at left edge
      if (sx < -36) {
        ctx.save();
        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        ctx.beginPath();
        ctx.roundRect(8, cy - 11, 88, 22, 11);
        ctx.fill();
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(19, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 10.5px Pretendard, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const rankNum = sorted.indexOf(d) + 1;
        ctx.fillText(`◀ ${rankNum}위 ${d.label.slice(0, 6)}`, 27, cy + 0.5);
        ctx.restore();
        return;
      }

      const bobY = d.finished ? 0 : Math.sin(elapsed * 6.5 + d.bobPhase) * 2.5;
      const rankNum = sorted.indexOf(d) + 1;
      drawDuckSprite(ctx, sx, cy, d.color, scale, bobY, d.label, rankNum, d.isTurbo, d === focusDuck, d.stunKind, d.stunTimer, elapsed);
    });

    // Active Hazard Alert Banner on canvas
    if (raceState && raceState.hazardBanner && raceState.hazardBannerTimer > 0) {
      const msg = raceState.hazardBanner;
      ctx.font = "800 13.5px Pretendard, sans-serif";
      const bw = Math.min(width - 28, ctx.measureText(msg).width + 32);
      const bx = (width - bw) / 2;
      const by = 68;
      ctx.fillStyle = "rgba(185, 28, 28, 0.92)";
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 32, 999);
      ctx.fill();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(msg, width / 2, by + 16.5);
    }

    ctx.restore();
  }

  function drawIdleTrack() {
    const canvas = document.getElementById("duck-canvas");
    if (!canvas) return;
    const ducks = buildDucks();
    drawScene(
      canvas,
      ducks.length ? ducks : [{ id: "0", owner: "체온", label: "체온", color: DUCK_COLORS[0], lane: 0, progress: 0, bobPhase: 0, finished: false }],
      0,
      durationSec,
      { x: 0 }
    );
  }

  function renderResultPanel(ducks) {
    const resBox = document.getElementById("duck-result-box");
    const winBanner = document.getElementById("duck-winner-banner");
    const rankList = document.getElementById("duck-ranking-list");
    if (!resBox || !winBanner || !rankList) return;

    const sorted = getSortedDucks(ducks);
    const winner = winMode === "first" ? sorted[0] : sorted[sorted.length - 1];
    resBox.classList.remove("hidden");

    winBanner.innerHTML = `
      <div class="duck-winner-tag">${winMode === "first" ? "🏁 선착순 1등 우승!" : "🐢 꼴찌 도착 우승!"}</div>
      <div class="duck-winner-name">🏆 ${winner ? winner.owner : "-"}</div>
      <div class="muted small">${winner ? `${winner.label} · 완주 시간 ${(winner.finishTime || durationSec).toFixed(2)}초` : ""}</div>
    `;

    rankList.innerHTML = "";
    const displayOrder = winMode === "first" ? sorted : [...sorted].reverse();
    displayOrder.forEach((d, idx) => {
      const row = document.createElement("div");
      row.className = "list-item row-between";
      const medal = idx === 0 ? "🏆" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}위`;
      row.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px">
          <strong>${medal}</strong>
          <span class="duck-color-dot" style="background:${d.color}"></span>
          <span>${d.label}</span>
        </div>
        <span class="muted small">${d.finishTime ? `${d.finishTime.toFixed(2)}초` : `${Math.round(d.progress * 100)}%`}</span>
      `;
      rankList.appendChild(row);
    });
  }

  function stopRaceLoop() {
    stopRaceBgm();
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function updateLiveStatus(ducks, elapsed) {
    const timerEl = document.getElementById("duck-hud-time");
    const leaderEl = document.getElementById("duck-hud-leader");
    const finEl = document.getElementById("duck-hud-finished");
    const finishedCnt = ducks.filter((d) => d.finished).length;
    if (timerEl) timerEl.textContent = `${elapsed.toFixed(1)}초 / ${durationSec}초`;
    if (finEl) finEl.textContent = `${finishedCnt} / ${ducks.length}`;
    if (leaderEl && ducks.length) {
      const sorted = getSortedDucks(ducks);
      const target = winMode === "first" ? sorted[0] : sorted[sorted.length - 1];
      leaderEl.textContent = target ? target.label : "-";
    }
  }

  function startRace() {
    if (!participants.length) {
      alert("참가자를 최소 1명 이상 추가해 주세요!");
      return;
    }
    stopRaceLoop();
    const ducks = buildDucks();
    const resBox = document.getElementById("duck-result-box");
    if (resBox) resBox.classList.add("hidden");

    const startBtn = document.getElementById("duck-start-btn");
    const skipBtn = document.getElementById("duck-skip-btn");
    if (startBtn) startBtn.disabled = true;
    if (skipBtn) skipBtn.disabled = false;

    const totalDur = Math.max(5, Math.min(60, Number(durationSec) || 15));
    const startTs = performance.now();
    let prevTs = startTs;
    const camState = { x: 0 };

    // Schedule 1~3 random mid-race hazard triggers
    const hazardTriggers = [];
    if (hazardsEnabled && ducks.length >= 2) {
      const count = totalDur >= 25 ? 3 : totalDur >= 12 ? 2 : 1;
      for (let h = 0; h < count; h++) {
        const minF = 0.22 + h * 0.24;
        const maxF = Math.min(0.84, minF + 0.18);
        hazardTriggers.push({ frac: minF + Math.random() * (maxF - minF), fired: false });
      }
    }

    raceState = { ducks, totalDur, camState, running: true, hazardBanner: "", hazardBannerTimer: 0 };
    const canvas = document.getElementById("duck-canvas");
    startRaceBgm();

    const triggerRandomHazard = () => {
      const active = ducks.filter((d) => !d.finished);
      if (!active.length) return;
      const kinds = [
        { id: "shock", icon: "⚡", name: "전기 충격", stun: 1.5, knock: 0 },
        { id: "meteor", icon: "☄️", name: "운석 낙하", stun: 1.3, knock: 0.028 },
        { id: "whirl", icon: "🌀", name: "물 소용돌이", stun: 1.6, knock: 0.01 },
      ];
      const k = kinds[Math.floor(Math.random() * kinds.length)];
      const hitCount = Math.max(1, Math.min(active.length - 1 || 1, Math.ceil(active.length * 0.38)));
      const byLead = [...active].sort((a, b) => b.progress - a.progress);
      const victims = [];
      // 75% chance to target 1st/2nd place leader so lead upsets happen!
      if (byLead.length >= 2 && Math.random() < 0.75) {
        const topPick = byLead[Math.random() < 0.7 ? 0 : 1];
        victims.push(topPick);
      }
      const restPool = active.filter((d) => !victims.includes(d)).sort(() => Math.random() - 0.5);
      while (victims.length < hitCount && restPool.length) {
        victims.push(restPool.shift());
      }
      victims.forEach((v) => {
        v.stunKind = k.id;
        v.stunTimer = k.stun;
        v.isTurbo = false;
        if (k.knock > 0) v.progress = Math.max(0.01, v.progress - k.knock);
      });
      const names = victims.slice(0, 3).map((v) => v.label).join(", ") + (victims.length > 3 ? ` 외 ${victims.length - 3}명` : "");
      raceState.hazardBanner = `${k.icon} ${k.name} 발생! (${names} 피해!)`;
      raceState.hazardBannerTimer = 2.4;
      playHazardSfx(k.id);
    };

    const step = (now) => {
      if (!raceState || !raceState.running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;
      const elapsed = (now - startTs) / 1000;
      if (raceState.hazardBannerTimer > 0) raceState.hazardBannerTimer = Math.max(0, raceState.hazardBannerTimer - dt);

      const maxProg = ducks.reduce((m, d) => Math.max(m, d.progress), 0);
      hazardTriggers.forEach((ht) => {
        if (!ht.fired && maxProg >= ht.frac) {
          ht.fired = true;
          triggerRandomHazard();
        }
      });

      let allFinished = true;
      ducks.forEach((d) => {
        if (d.finished) return;
        allFinished = false;
        if (d.stunTimer > 0) {
          d.stunTimer = Math.max(0, d.stunTimer - dt);
        } else {
          d.burstTimer -= dt;
          if (d.burstTimer <= 0) {
            d.burstTimer = 0.35 + Math.random() * 0.85;
            d.burstMult = 0.55 + Math.random() * 1.1;
            d.isTurbo = d.burstMult > 1.32;
          }
        }
        const stunSlow = d.stunTimer > 0 ? 0.16 : 1;
        const baseVel = (1 / totalDur) * d.speedFactor;
        d.progress += baseVel * d.burstMult * stunSlow * dt;
        if (d.progress >= 1) {
          d.progress = 1;
          d.finished = true;
          d.finishTime = elapsed;
        }
      });

      if (canvas) drawScene(canvas, ducks, elapsed, totalDur, camState);
      updateLiveStatus(ducks, elapsed);

      if (allFinished || elapsed >= totalDur * 1.45) {
        ducks.forEach((d) => {
          if (!d.finished) {
            d.finished = true;
            d.finishTime = elapsed + (1 - d.progress) * 2.5;
            d.progress = 1;
          }
        });
        raceState.running = false;
        stopRaceBgm();
        playWinFanfare();
        if (startBtn) startBtn.disabled = false;
        if (skipBtn) skipBtn.disabled = true;
        if (canvas) drawScene(canvas, ducks, elapsed, totalDur, camState);
        renderResultPanel(ducks);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  }

  function finishImmediately() {
    if (!raceState || !raceState.running) return;
    stopRaceLoop();
    const { ducks, totalDur, camState } = raceState;
    ducks.forEach((d) => {
      if (!d.finished) {
        const remain = Math.max(0.01, 1 - d.progress);
        d.finishTime = totalDur * (0.85 + remain * (0.25 + Math.random() * 0.35));
        d.progress = 1;
        d.finished = true;
      }
    });
    raceState.running = false;
    stopRaceBgm();
    playWinFanfare();
    const canvas = document.getElementById("duck-canvas");
    if (canvas) drawScene(canvas, ducks, totalDur, totalDur, camState);
    updateLiveStatus(ducks, totalDur);
    renderResultPanel(ducks);
    const startBtn = document.getElementById("duck-start-btn");
    const skipBtn = document.getElementById("duck-skip-btn");
    if (startBtn) startBtn.disabled = false;
    if (skipBtn) skipBtn.disabled = true;
  }

  function resetRace() {
    stopRaceLoop();
    raceState = null;
    const resBox = document.getElementById("duck-result-box");
    if (resBox) resBox.classList.add("hidden");
    const startBtn = document.getElementById("duck-start-btn");
    const skipBtn = document.getElementById("duck-skip-btn");
    if (startBtn) startBtn.disabled = false;
    if (skipBtn) skipBtn.disabled = true;
    const leaderEl = document.getElementById("duck-hud-leader");
    if (leaderEl) leaderEl.textContent = "-";
    updateSummaryBadges();
    drawIdleTrack();
  }

  function setSettingsModalOpen(open) {
    const modal = document.getElementById("duck-settings-modal");
    if (modal) modal.classList.toggle("hidden", !open);
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    const addInput = document.getElementById("duck-add-input");
    const addBtn = document.getElementById("duck-add-btn");
    const bulkClearBtn = document.getElementById("duck-clear-btn");
    const sampleBtn = document.getElementById("duck-sample-btn");
    const allIncBtn = document.getElementById("duck-all-inc");
    const allDecBtn = document.getElementById("duck-all-dec");
    const durSlider = document.getElementById("duck-duration-slider");
    const durVal = document.getElementById("duck-duration-val");
    const startBtn = document.getElementById("duck-start-btn");
    const skipBtn = document.getElementById("duck-skip-btn");
    const resetBtn = document.getElementById("duck-reset-btn");
    const retryBtn = document.getElementById("duck-retry-btn");
    const openSettingsBtn = document.getElementById("duck-open-settings-btn");
    const bgmBtn = document.getElementById("duck-bgm-btn");
    const hazardChk = document.getElementById("duck-hazard-chk");
    const closeSettingsBtn = document.getElementById("duck-close-settings-btn");
    const applySettingsBtn = document.getElementById("duck-apply-settings-btn");
    const settingsModal = document.getElementById("duck-settings-modal");

    if (hazardChk) {
      hazardChk.addEventListener("change", () => {
        hazardsEnabled = !!hazardChk.checked;
      });
    }

    if (bgmBtn) {
      bgmBtn.addEventListener("click", () => {
        bgmEnabled = !bgmEnabled;
        bgmBtn.textContent = bgmEnabled ? "🔊 브금 ON" : "🔇 브금 OFF";
        if (!bgmEnabled) stopRaceBgm();
        else if (raceState && raceState.running) startRaceBgm();
      });
    }

    if (openSettingsBtn) openSettingsBtn.addEventListener("click", () => setSettingsModalOpen(true));
    if (closeSettingsBtn) closeSettingsBtn.addEventListener("click", () => setSettingsModalOpen(false));
    if (applySettingsBtn) applySettingsBtn.addEventListener("click", () => setSettingsModalOpen(false));
    if (settingsModal) {
      settingsModal.addEventListener("click", (e) => {
        if (e.target === settingsModal) setSettingsModalOpen(false);
      });
    }

    const doAdd = () => {
      if (!addInput) return;
      if (addParticipantsFromText(addInput.value) > 0) {
        addInput.value = "";
        renderParticipantList();
        drawIdleTrack();
      }
    };

    if (addBtn) addBtn.addEventListener("click", doAdd);
    if (addInput) {
      addInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          doAdd();
        }
      });
    }

    if (bulkClearBtn) {
      bulkClearBtn.addEventListener("click", () => {
        participants = [];
        renderParticipantList();
        drawIdleTrack();
      });
    }
    if (sampleBtn) {
      sampleBtn.addEventListener("click", () => {
        participants = [
          { name: "체온", count: 1, color: DUCK_COLORS[0] },
          { name: "핑꾸", count: 1, color: DUCK_COLORS[1] },
          { name: "별풍선", count: 1, color: DUCK_COLORS[2] },
          { name: "매니저", count: 1, color: DUCK_COLORS[3] },
          { name: "열혈팬", count: 1, color: DUCK_COLORS[4] },
        ];
        renderParticipantList();
        drawIdleTrack();
      });
    }
    if (allIncBtn) {
      allIncBtn.addEventListener("click", () => {
        participants.forEach((p) => { p.count = Math.min(20, p.count + 1); });
        renderParticipantList();
        drawIdleTrack();
      });
    }
    if (allDecBtn) {
      allDecBtn.addEventListener("click", () => {
        participants.forEach((p) => { p.count = Math.max(1, p.count - 1); });
        renderParticipantList();
        drawIdleTrack();
      });
    }

    if (durSlider) {
      durSlider.addEventListener("input", () => {
        durationSec = Math.max(5, Math.min(60, parseInt(durSlider.value, 10) || 15));
        if (durVal) durVal.textContent = `${durationSec}초`;
        updateSummaryBadges();
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    }

    document.querySelectorAll("[data-duck-dur]").forEach((btn) => {
      btn.addEventListener("click", () => {
        durationSec = parseInt(btn.dataset.duckDur, 10) || 15;
        if (durSlider) durSlider.value = String(durationSec);
        if (durVal) durVal.textContent = `${durationSec}초`;
        updateSummaryBadges();
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    });

    document.querySelectorAll("[data-duck-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        winMode = btn.dataset.duckMode === "last" ? "last" : "first";
        document.querySelectorAll("[data-duck-mode]").forEach((b) => {
          b.classList.toggle("active", b.dataset.duckMode === winMode);
        });
        updateSummaryBadges();
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    });

    if (startBtn) startBtn.addEventListener("click", startRace);
    if (skipBtn) skipBtn.addEventListener("click", finishImmediately);
    if (resetBtn) resetBtn.addEventListener("click", resetRace);
    if (retryBtn) retryBtn.addEventListener("click", startRace);
  }

  function initPage() {
    bindEvents();
    renderParticipantList();
    if (!raceState || !raceState.running) {
      drawIdleTrack();
    }
  }

  window.ChaeonDuckRace = { initPage };
})();
