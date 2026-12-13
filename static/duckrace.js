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

  function totalDuckCount() {
    return participants.reduce((acc, p) => acc + Math.max(1, Number(p.count) || 1), 0);
  }

  function nextColor(idx) {
    return DUCK_COLORS[idx % DUCK_COLORS.length];
  }

  function addParticipantsFromText(rawText) {
    const tokens = String(rawText || "")
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) return 0;

    let added = 0;
    tokens.forEach((tok) => {
      // Support "닉네임*3" or "닉네임 x3"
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
    const countBadge = document.getElementById("duck-total-badge");
    if (countBadge) {
      countBadge.textContent = `참가자 ${participants.length}명 · 오리배 ${totalDuckCount()}대`;
    }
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
          // Randomize base speed slightly around 1/durationSec
          speedFactor: 0.92 + Math.random() * 0.16,
          burstTimer: Math.random() * 1.5,
          burstMult: 1,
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
    const width = Math.max(320, (wrap ? wrap.clientWidth : 760));
    const laneHeight = laneCount <= 6 ? 56 : laneCount <= 12 ? 44 : laneCount <= 20 ? 36 : 30;
    const height = Math.max(280, Math.min(720, 76 + laneCount * laneHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    return { width, height, dpr, laneHeight };
  }

  function drawDuckSprite(ctx, x, y, color, scale, bobY, label, rankBadge) {
    ctx.save();
    ctx.translate(x, y + bobY);

    // Water ripple behind duck
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-22 * scale, 9 * scale);
    ctx.quadraticCurveTo(-30 * scale, 12 * scale, -38 * scale, 9 * scale);
    ctx.moveTo(-18 * scale, 13 * scale);
    ctx.quadraticCurveTo(-26 * scale, 15 * scale, -33 * scale, 13 * scale);
    ctx.stroke();

    // Boat hull / duck body
    ctx.fillStyle = color;
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 4 * scale, 15 * scale, 9.5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wing detail
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.ellipse(-2 * scale, 5 * scale, 7 * scale, 4.5 * scale, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Duck head
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(10 * scale, -6 * scale, 7.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(12.5 * scale, -7.5 * scale, 1.5 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Orange beak
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.moveTo(16.5 * scale, -6.5 * scale);
    ctx.lineTo(23 * scale, -4.5 * scale);
    ctx.lineTo(16.5 * scale, -2.5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Nickname pill above duck
    ctx.font = `700 ${Math.max(10, Math.round(11.5 * Math.min(1.05, scale + 0.15)))}px Pretendard, sans-serif`;
    const txt = rankBadge ? `${rankBadge} ${label}` : label;
    const tw = ctx.measureText(txt).width;
    const padX = 6;
    const boxW = tw + padX * 2;
    const boxH = 18;
    const boxX = -boxW / 2;
    const boxY = -28 * scale - 8;

    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 9);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(txt, 0, boxY + boxH / 2 + 0.5);

    ctx.restore();
  }

  function drawScene(canvas, ducks, elapsed, totalDur) {
    const laneCount = Math.max(1, ducks.length);
    const { width, height, dpr, laneHeight } = resizeCanvas(canvas, laneCount);
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);

    // Water gradient background
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#0284c7");
    grad.addColorStop(0.5, "#0ea5e9");
    grad.addColorStop(1, "#0369a1");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle animated water waves
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1.5;
    const waveShift = (elapsed * 36) % 48;
    for (let y = 24; y < height; y += 34) {
      ctx.beginPath();
      for (let x = -48; x < width + 48; x += 24) {
        const wx = x - waveShift;
        const wy = y + Math.sin((x + elapsed * 60) * 0.04) * 3;
        if (x === -48) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();
    }

    const startX = 46;
    const finishX = width - 54;
    const trackLen = Math.max(120, finishX - startX);

    // Header bar inside canvas
    ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
    ctx.fillRect(0, 0, width, 34);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 12px Pretendard, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      winMode === "first" ? "🏁 우승 조건: 가장 먼저 결승선 통과!" : "🐢 우승 조건: 가장 늦게 결승선 통과 (꼴찌 우승)!",
      14,
      17
    );
    ctx.textAlign = "right";
    ctx.fillText(`${elapsed.toFixed(1)}초 / ${totalDur}초`, width - 14, 17);

    // Distance markers
    [0, 0.25, 0.5, 0.75, 1].forEach((frac) => {
      const mx = startX + trackLen * frac;
      ctx.strokeStyle = frac === 1 ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.22)";
      ctx.lineWidth = frac === 1 ? 3 : 1;
      ctx.setLineDash(frac === 1 ? [] : [5, 5]);
      ctx.beginPath();
      ctx.moveTo(mx, 38);
      ctx.lineTo(mx, height - 14);
      ctx.stroke();
      ctx.setLineDash([]);

      if (frac > 0 && frac < 1) {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.font = "600 10px Pretendard, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`${Math.round(frac * 100)}%`, mx, height - 8);
      }
    });

    // Checkered finish line
    const sq = 8;
    for (let fy = 38; fy < height - 14; fy += sq) {
      const isEven = Math.floor((fy - 38) / sq) % 2 === 0;
      ctx.fillStyle = isEven ? "#ffffff" : "#0f172a";
      ctx.fillRect(finishX - 4, fy, 8, Math.min(sq, height - 14 - fy));
    }

    // Lane dividers & ducks
    const topPad = 48;
    const usableH = height - topPad - 18;
    const stepY = usableH / laneCount;
    const scale = Math.max(0.62, Math.min(1.05, stepY / 50));

    // Order indicators for finished or leading
    const finishedOrder = [...ducks]
      .filter((d) => d.finished)
      .sort((a, b) => (a.finishTime || 0) - (b.finishTime || 0));

    ducks.forEach((d, i) => {
      const cy = topPad + stepY * (i + 0.5);
      if (i > 0) {
        ctx.strokeStyle = "rgba(255,255,255,0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(startX - 18, topPad + stepY * i);
        ctx.lineTo(finishX + 16, topPad + stepY * i);
        ctx.stroke();
      }
      const dx = startX + Math.min(1.03, d.progress) * trackLen;
      const bobY = d.finished ? 0 : Math.sin(elapsed * 6 + d.bobPhase) * 2.2;
      let badge = "";
      if (d.finished) {
        const fIdx = finishedOrder.indexOf(d);
        badge = fIdx === 0 ? "1st" : `${fIdx + 1}`;
      }
      drawDuckSprite(ctx, dx, cy, d.color, scale, bobY, d.label, badge);
    });

    ctx.restore();
  }

  function drawIdleTrack() {
    const canvas = document.getElementById("duck-canvas");
    if (!canvas) return;
    const ducks = buildDucks();
    drawScene(canvas, ducks.length ? ducks : [{ id: "0", owner: "체온", label: "체온", color: DUCK_COLORS[0], lane: 0, progress: 0, bobPhase: 0, finished: false }], 0, durationSec);
  }

  function renderResultPanel(ducks) {
    const resBox = document.getElementById("duck-result-box");
    const winBanner = document.getElementById("duck-winner-banner");
    const rankList = document.getElementById("duck-ranking-list");
    if (!resBox || !winBanner || !rankList) return;

    const sorted = [...ducks].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });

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
      const sorted = [...ducks].sort((a, b) => {
        if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.progress - a.progress;
      });
      const target = winMode === "first" ? sorted[0] : sorted[sorted.length - 1];
      leaderEl.textContent = target ? target.label : "-";
    }
  }

  function startRace() {
    if (!participants.length) {
      alert("최소 1명 이상의 참가자를 추가해 주세요!");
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

    raceState = { ducks, totalDur, running: true };
    const canvas = document.getElementById("duck-canvas");

    const step = (now) => {
      if (!raceState || !raceState.running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;
      const elapsed = (now - startTs) / 1000;

      let allFinished = true;
      ducks.forEach((d) => {
        if (d.finished) return;
        allFinished = false;
        d.burstTimer -= dt;
        if (d.burstTimer <= 0) {
          d.burstTimer = 0.35 + Math.random() * 0.85;
          // Exciting rubber-band + random surge
          d.burstMult = 0.65 + Math.random() * 0.85;
        }
        const baseVel = (1 / totalDur) * d.speedFactor;
        d.progress += baseVel * d.burstMult * dt;
        if (d.progress >= 1) {
          d.progress = 1;
          d.finished = true;
          d.finishTime = elapsed;
        }
      });

      if (canvas) drawScene(canvas, ducks, elapsed, totalDur);
      updateLiveStatus(ducks, elapsed);

      if (allFinished || elapsed >= totalDur * 1.45) {
        // Complete any remaining ducks cleanly
        ducks.forEach((d) => {
          if (!d.finished) {
            d.finished = true;
            d.finishTime = elapsed + (1 - d.progress) * 2.5;
            d.progress = 1;
          }
        });
        raceState.running = false;
        if (startBtn) startBtn.disabled = false;
        if (skipBtn) skipBtn.disabled = true;
        if (canvas) drawScene(canvas, ducks, elapsed, totalDur);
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
    const { ducks, totalDur } = raceState;
    ducks.forEach((d) => {
      if (!d.finished) {
        const remain = Math.max(0.01, 1 - d.progress);
        d.finishTime = totalDur * (0.85 + remain * (0.25 + Math.random() * 0.35));
        d.progress = 1;
        d.finished = true;
      }
    });
    raceState.running = false;
    const canvas = document.getElementById("duck-canvas");
    if (canvas) drawScene(canvas, ducks, totalDur, totalDur);
    updateLiveStatus(ducks, totalDur);
    renderResultPanel(ducks);
    const startBtn = document.getElementById("duck-start-btn");
    const skipBtn = document.getElementById("duck-skip-btn");
    if (startBtn) startBtn.disabled = false;
    if (skipBtn) skipBtn.disabled = true;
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
    const retryBtn = document.getElementById("duck-retry-btn");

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
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    }

    document.querySelectorAll("[data-duck-dur]").forEach((btn) => {
      btn.addEventListener("click", () => {
        durationSec = parseInt(btn.dataset.duckDur, 10) || 15;
        if (durSlider) durSlider.value = String(durationSec);
        if (durVal) durVal.textContent = `${durationSec}초`;
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    });

    document.querySelectorAll("[data-duck-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        winMode = btn.dataset.duckMode === "last" ? "last" : "first";
        document.querySelectorAll("[data-duck-mode]").forEach((b) => {
          b.classList.toggle("active", b.dataset.duckMode === winMode);
        });
        if (!raceState || !raceState.running) drawIdleTrack();
      });
    });

    if (startBtn) startBtn.addEventListener("click", startRace);
    if (skipBtn) skipBtn.addEventListener("click", finishImmediately);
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
