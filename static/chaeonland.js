(function () {
  const STORAGE_KEY = "chaeon_land_stats_v1";

  const FACE_ROTATIONS = {
    1: { x: 0, y: 0 },
    2: { x: 0, y: -90 },
    3: { x: -90, y: 0 },
    4: { x: 90, y: 0 },
    5: { x: 0, y: 90 },
    6: { x: 0, y: 180 },
  };

  let bound = false;
  let rolling = false;
  let soundOn = true;
  let audioCtx = null;
  let selectedPick = "odd"; // "odd" | "even"
  let diceCount = 1; // 1 | 2
  let spinCount = 0;
  let ctxRef = null;
  let rewardsCache = Array(10).fill("");
  let savingRewards = false;

  function isManager() {
    const u = ctxRef && typeof ctxRef.getUser === "function" ? ctxRef.getUser() : null;
    return Boolean(u && (u.role === "admin" || u.role === "staff"));
  }

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          streak: Math.max(0, Number(p.streak) || 0),
          best: Math.max(7, Number(p.best) || 0),
          lastFinal: typeof p.lastFinal === "number" ? Math.max(0, p.lastFinal) : null,
          wins: Math.max(0, Number(p.wins) || 0),
          games: Math.max(0, Number(p.games) || 0),
        };
      }
    } catch (_) {}
    return { streak: 0, best: 7, lastFinal: null, wins: 0, games: 0 };
  }

  function saveStats(st) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (_) {}
  }

  function playTone(freq, dur, type = "triangle", gainVal = 0.08, delay = 0) {
    if (!soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch (_) {}
  }

  function playSfx(kind) {
    if (kind === "roll") {
      [0, 0.09, 0.19, 0.31, 0.45].forEach((d, idx) => {
        playTone(320 + idx * 45, 0.045, "triangle", 0.05, d);
      });
    } else if (kind === "win") {
      playTone(523.25, 0.09, "triangle", 0.09, 0);
      playTone(659.25, 0.09, "triangle", 0.09, 0.08);
      playTone(783.99, 0.14, "triangle", 0.1, 0.16);
      playTone(1046.5, 0.22, "triangle", 0.11, 0.25);
    } else if (kind === "lose") {
      playTone(330, 0.1, "sawtooth", 0.055, 0);
      playTone(246.94, 0.2, "sawtooth", 0.055, 0.11);
    } else if (kind === "pick") {
      playTone(620, 0.04, "sine", 0.05, 0);
    }
  }

  function renderRewardsList() {
    const listEl = document.getElementById("cl-rewards-list");
    const saveBtn = document.getElementById("cl-save-rewards-btn");
    if (!listEl) return;

    const editable = isManager();
    if (saveBtn) saveBtn.classList.toggle("hidden", !editable);

    const st = loadStats();
    listEl.innerHTML = "";

    for (let i = 0; i < 10; i++) {
      const tier = i + 1;
      const val = rewardsCache[i] || "";
      const isCurrent = st.streak === tier;

      const row = document.createElement("div");
      row.className = `cl-reward-row${isCurrent ? " active" : ""}`;

      const badge = document.createElement("span");
      badge.className = "cl-reward-tier";
      badge.textContent = `${tier}연승`;
      row.appendChild(badge);

      if (editable) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "cl-reward-input";
        input.maxLength = 60;
        input.value = val;
        input.placeholder = `${tier}연승 보상 입력`;
        input.dataset.tierIdx = String(i);
        input.addEventListener("input", () => {
          rewardsCache[i] = input.value;
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            saveRewardsToServer();
          }
        });
        row.appendChild(input);
      } else {
        const txt = document.createElement("span");
        txt.className = `cl-reward-text${val ? "" : " empty"}`;
        txt.textContent = val || "미정";
        row.appendChild(txt);
      }

      if (isCurrent) {
        const arrow = document.createElement("span");
        arrow.className = "cl-reward-arrow";
        arrow.textContent = "◀";
        row.appendChild(arrow);
      }

      listEl.appendChild(row);
    }
  }

  async function loadRewardsFromServer() {
    if (!ctxRef || typeof ctxRef.api !== "function") {
      renderRewardsList();
      return;
    }
    try {
      const res = await ctxRef.api("/api/games/chaeonland/rewards");
      if (res && Array.isArray(res.rewards)) {
        rewardsCache = Array.from({ length: 10 }, (_, idx) => String(res.rewards[idx] || ""));
      }
    } catch (_) {
      // Keep existing cache on transient network errors
    }
    renderRewardsList();
  }

  async function saveRewardsToServer() {
    if (savingRewards || !isManager() || !ctxRef || typeof ctxRef.api !== "function") return;
    savingRewards = true;
    const saveBtn = document.getElementById("cl-save-rewards-btn");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "저장 중...";
    }
    try {
      const payload = Array.from({ length: 10 }, (_, idx) => String(rewardsCache[idx] || "").trim().slice(0, 60));
      const res = await ctxRef.api("/api/games/chaeonland/rewards", {
        method: "PUT",
        body: { rewards: payload },
      });
      if (res && Array.isArray(res.rewards)) {
        rewardsCache = Array.from({ length: 10 }, (_, idx) => String(res.rewards[idx] || ""));
      }
      renderRewardsList();
      if (ctxRef.showToast) ctxRef.showToast("체온랜드 1~10연승 보상이 저장되었습니다.");
    } catch (err) {
      if (ctxRef.showToast) ctxRef.showToast(err.message || "보상 저장에 실패했습니다.");
    } finally {
      savingRewards = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "💾 저장";
      }
    }
  }

  function renderStats(st) {
    const streakEl = document.getElementById("cl-streak-val");
    const bestEl = document.getElementById("cl-best-val");
    const stagePillEl = document.getElementById("cl-stage-pill");
    const lastStreakEl = document.getElementById("cl-last-streak-val");
    if (streakEl) streakEl.textContent = `${st.streak}연승`;
    if (bestEl) bestEl.textContent = `${st.best}연승`;
    if (stagePillEl) stagePillEl.textContent = `🎲 ${st.streak}연승 도전중`;
    if (lastStreakEl) {
      lastStreakEl.textContent =
        st.lastFinal === null || st.lastFinal === undefined
          ? "🏁 직전 최종: -"
          : `🏁 직전 최종: ${st.lastFinal}연승`;
    }
    renderRewardsList();
  }

  function renderPickButtons() {
    document.querySelectorAll(".cl-pick-card").forEach((btn) => {
      const isSelected = btn.dataset.pick === selectedPick;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
    });
  }

  function renderDiceCount() {
    document.querySelectorAll(".cl-count-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.dcount) === diceCount);
    });
    const wrap2 = document.getElementById("cl-dice-cube-wrap-2");
    const stageRow = document.getElementById("cl-dice-stage-row");
    const oddSub = document.getElementById("cl-odd-sub");
    const evenSub = document.getElementById("cl-even-sub");
    if (wrap2) wrap2.classList.toggle("hidden", diceCount !== 2);
    if (stageRow) stageRow.classList.toggle("two-dice", diceCount === 2);
    if (oddSub) oddSub.textContent = diceCount === 2 ? "3 · 5 · 7 · 9 · 11" : "1 · 3 · 5";
    if (evenSub) evenSub.textContent = diceCount === 2 ? "2 · 4 · 6 · 8 · 10 · 12" : "2 · 4 · 6";
  }

  function setControlsDisabled(disabled) {
    const rollBtn = document.getElementById("cl-roll-btn");
    const leverBtn = document.getElementById("cl-lever-btn");
    const cubeBtn = document.getElementById("cl-dice-cube-wrap");
    const cubeBtn2 = document.getElementById("cl-dice-cube-wrap-2");
    if (rollBtn) rollBtn.disabled = disabled;
    if (leverBtn) leverBtn.disabled = disabled;
    if (cubeBtn) cubeBtn.classList.toggle("rolling", disabled);
    if (cubeBtn2) cubeBtn2.classList.toggle("rolling", disabled);
    document.querySelectorAll(".cl-pick-card, .cl-count-btn").forEach((b) => {
      b.disabled = disabled;
    });
  }

  function animateLeverPull() {
    const leverUnit = document.getElementById("cl-lever-unit");
    if (!leverUnit) return;
    leverUnit.classList.remove("pulling");
    void leverUnit.offsetWidth;
    leverUnit.classList.add("pulling");
    setTimeout(() => {
      leverUnit.classList.remove("pulling");
    }, 620);
  }

  function spawnConfetti() {
    const layer = document.getElementById("cl-confetti-layer");
    if (!layer) return;
    layer.innerHTML = "";
    const colors = ["#fde047", "#f472b6", "#60a5fa", "#4ade80", "#ffffff"];
    for (let i = 0; i < 18; i++) {
      const dot = document.createElement("span");
      dot.className = "cl-confetti-piece";
      dot.style.left = `${15 + Math.random() * 70}%`;
      dot.style.background = colors[i % colors.length];
      dot.style.setProperty("--tx", `${(Math.random() - 0.5) * 160}px`);
      dot.style.setProperty("--ty", `${-40 - Math.random() * 90}px`);
      dot.style.animationDelay = `${Math.random() * 0.12}s`;
      layer.appendChild(dot);
    }
    setTimeout(() => {
      if (layer) layer.innerHTML = "";
    }, 950);
  }

  function rollDice() {
    if (rolling) return;
    const nickInput = document.getElementById("cl-nickname-input");
    const playerNick = nickInput ? nickInput.value.trim() : "";
    if (!playerNick) {
      if (nickInput) {
        nickInput.classList.remove("cl-nick-error");
        void nickInput.offsetWidth;
        nickInput.classList.add("cl-nick-error");
        nickInput.focus();
      }
      const bannerEl = document.getElementById("cl-status-banner");
      if (bannerEl) {
        bannerEl.className = "cl-status-banner lose";
        bannerEl.textContent = "⚠️ 닉네임을 입력해야 주사위를 돌릴 수 있습니다!";
      }
      if (ctxRef && typeof ctxRef.showToast === "function") {
        ctxRef.showToast("닉네임을 먼저 입력해주세요!");
      }
      return;
    }
    if (!selectedPick) {
      selectedPick = "odd";
      renderPickButtons();
    }
    rolling = true;
    setControlsDisabled(true);
    animateLeverPull();

    const cubeEl = document.getElementById("cl-dice-cube");
    const cubeEl2 = document.getElementById("cl-dice-cube-2");
    const resultEl = document.getElementById("cl-result-pill");
    const bannerEl = document.getElementById("cl-status-banner");

    const rolled1 = Math.floor(Math.random() * 6) + 1;
    const rolled2 = diceCount === 2 ? Math.floor(Math.random() * 6) + 1 : 0;
    const total = rolled1 + rolled2;
    const isOdd = total % 2 === 1;
    const rolledType = isOdd ? "odd" : "even";
    const rolledLabel = isOdd ? "홀" : "짝";
    const sumText = diceCount === 2 ? `${rolled1} + ${rolled2} = ${total}` : `${rolled1}`;

    if (resultEl) {
      resultEl.className = "cl-result-pill";
      resultEl.textContent = "주사위 굴리는 중...";
    }
    if (bannerEl) {
      bannerEl.className = "cl-status-banner";
      const oddNums = diceCount === 2 ? "3·5·7·9·11" : "1·3·5";
      const evenNums = diceCount === 2 ? "2·4·6·8·10·12" : "2·4·6";
      bannerEl.textContent = `선택: ${selectedPick === "odd" ? `홀 (${oddNums})` : `짝 (${evenNums})`} · 행운을 빕니다!`;
    }

    spinCount += 1;
    const targetRot1 = FACE_ROTATIONS[rolled1];
    const extraX = spinCount * 720;
    const extraY = spinCount * 1080;
    if (cubeEl) {
      cubeEl.style.transform = `rotateX(${extraX + targetRot1.x}deg) rotateY(${extraY + targetRot1.y}deg)`;
    }
    if (diceCount === 2 && cubeEl2) {
      const targetRot2 = FACE_ROTATIONS[rolled2];
      cubeEl2.style.transform = `rotateX(${extraX + 360 + targetRot2.x}deg) rotateY(${extraY + 360 + targetRot2.y}deg)`;
    }
    playSfx("roll");

    setTimeout(() => {
      const st = loadStats();
      st.games += 1;
      const won = rolledType === selectedPick;

      if (won) {
        st.wins += 1;
        st.streak += 1;
        if (st.streak > st.best) st.best = st.streak;
        if (resultEl) {
          resultEl.className = "cl-result-pill win";
          resultEl.textContent = `결과: ${sumText} (${rolledLabel}) · 성공!`;
        }
        if (bannerEl) {
          bannerEl.className = "cl-status-banner win";
          bannerEl.textContent = `🎉 적중! ${sumText}(${rolledLabel}) · 현재 ${st.streak}연승!`;
        }
        spawnConfetti();
        playSfx("win");
      } else {
        const prevStreak = st.streak;
        st.lastFinal = prevStreak;
        st.streak = 0;
        if (resultEl) {
          resultEl.className = "cl-result-pill lose";
          resultEl.textContent = `결과: ${sumText} (${rolledLabel}) · 아쉽다!`;
        }
        if (bannerEl) {
          bannerEl.className = "cl-status-banner lose";
          bannerEl.textContent = `💥 빗나감! (${sumText} ${rolledLabel}) · 직전 최종 ${prevStreak}연승`;
        }
        playSfx("lose");
      }

      saveStats(st);
      renderStats(st);
      if (ctxRef && typeof ctxRef.api === "function") {
        ctxRef
          .api("/api/games/chaeonland/log", {
            method: "POST",
            body: {
              nickname: playerNick,
              dice_count: diceCount,
              pick: selectedPick,
              dice_values: diceCount === 2 ? [rolled1, rolled2] : [rolled1],
              total,
              outcome: won ? "win" : "lose",
              streak: won ? st.streak : st.lastFinal || 0,
            },
          })
          .catch((err) => {
            if (typeof console !== "undefined") console.warn("ChaeonLand log error:", err);
          });
      }
      rolling = false;
      setControlsDisabled(false);
    }, 760);
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    document.querySelectorAll(".cl-pick-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (rolling) return;
        selectedPick = btn.dataset.pick === "even" ? "even" : "odd";
        renderPickButtons();
        playSfx("pick");
      });
    });

    const rollBtn = document.getElementById("cl-roll-btn");
    if (rollBtn) rollBtn.addEventListener("click", rollDice);

    const leverBtn = document.getElementById("cl-lever-btn");
    if (leverBtn) leverBtn.addEventListener("click", rollDice);

    const cubeWrap = document.getElementById("cl-dice-cube-wrap");
    if (cubeWrap) cubeWrap.addEventListener("click", rollDice);

    const cubeWrap2 = document.getElementById("cl-dice-cube-wrap-2");
    if (cubeWrap2) cubeWrap2.addEventListener("click", rollDice);

    const nickInput = document.getElementById("cl-nickname-input");
    if (nickInput) {
      nickInput.addEventListener("input", () => {
        nickInput.classList.remove("cl-nick-error");
      });
      nickInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          rollDice();
        }
      });
    }

    document.querySelectorAll(".cl-count-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (rolling) return;
        diceCount = Number(btn.dataset.dcount) === 2 ? 2 : 1;
        renderDiceCount();
        playSfx("pick");
      });
    });

    const saveRewardsBtn = document.getElementById("cl-save-rewards-btn");
    if (saveRewardsBtn) saveRewardsBtn.addEventListener("click", saveRewardsToServer);

    const soundBtn = document.getElementById("cl-sound-btn");
    if (soundBtn) {
      soundBtn.addEventListener("click", () => {
        soundOn = !soundOn;
        soundBtn.textContent = soundOn ? "🔊 효과음 ON" : "🔇 효과음 OFF";
      });
    }

    const resetBtn = document.getElementById("cl-reset-btn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (rolling) return;
        const st = loadStats();
        st.streak = 0;
        saveStats(st);
        renderStats(st);
        const bannerEl = document.getElementById("cl-status-banner");
        if (bannerEl) {
          bannerEl.className = "cl-status-banner";
          bannerEl.textContent = "홀 또는 짝을 고른 후 레버나 주사위를 클릭하세요!";
        }
      });
    }
  }

  window.ChaeonLand = {
    initPage(ctx) {
      ctxRef = ctx || ctxRef;
      bindEvents();
      renderPickButtons();
      renderDiceCount();
      renderStats(loadStats());
      loadRewardsFromServer();
    },
  };
})();
