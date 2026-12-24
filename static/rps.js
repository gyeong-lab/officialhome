(function () {
  const STORAGE_KEY = "chaeon_rps_stats_v1";
  const CHOICES = {
    scissors: { id: "scissors", label: "가위", emoji: "✌️" },
    rock: { id: "rock", label: "바위", emoji: "✊" },
    paper: { id: "paper", label: "보", emoji: "🖐️" },
  };
  const CHOICE_KEYS = ["scissors", "rock", "paper"];

  let bound = false;
  let spinning = false;
  let soundOn = true;
  let audioCtx = null;

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          streak: Math.max(0, Number(parsed.streak) || 0),
          best: Math.max(0, Number(parsed.best) || 0),
          wins: Math.max(0, Number(parsed.wins) || 0),
          games: Math.max(0, Number(parsed.games) || 0),
        };
      }
    } catch (_) {}
    return { streak: 0, best: 0, wins: 0, games: 0 };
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
    if (kind === "tick") {
      playTone(520, 0.045, "square", 0.04);
    } else if (kind === "win") {
      playTone(523.25, 0.08, "triangle", 0.09, 0);
      playTone(659.25, 0.08, "triangle", 0.09, 0.07);
      playTone(783.99, 0.16, "triangle", 0.1, 0.14);
    } else if (kind === "draw") {
      playTone(440, 0.09, "sine", 0.07, 0);
      playTone(440, 0.12, "sine", 0.06, 0.1);
    } else if (kind === "lose") {
      playTone(349.23, 0.1, "sawtooth", 0.06, 0);
      playTone(261.63, 0.18, "sawtooth", 0.06, 0.1);
    }
  }

  function judge(mine, ai) {
    if (mine === ai) return "draw";
    if (
      (mine === "scissors" && ai === "paper") ||
      (mine === "rock" && ai === "scissors") ||
      (mine === "paper" && ai === "rock")
    ) {
      return "win";
    }
    return "lose";
  }

  function renderStats(st) {
    const streakEl = document.getElementById("rps-streak-val");
    const bestEl = document.getElementById("rps-best-val");
    const recordEl = document.getElementById("rps-record-sub");
    if (streakEl) streakEl.textContent = `${st.streak}승`;
    if (bestEl) bestEl.textContent = `최고 ${st.best}연승`;
    if (recordEl) {
      const rate = st.games > 0 ? Math.round((st.wins / st.games) * 100) : 0;
      recordEl.textContent = `전적 ${st.games}전 ${st.wins}승 (승률 ${rate}%)`;
    }
  }

  function setButtonsDisabled(disabled) {
    document.querySelectorAll(".rps-choice-btn").forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function playRound(myKey) {
    if (spinning || !CHOICES[myKey]) return;
    spinning = true;
    setButtonsDisabled(true);

    const aiEmojiEl = document.getElementById("rps-ai-emoji");
    const aiLabelEl = document.getElementById("rps-ai-label");
    const myPickEl = document.getElementById("rps-my-pick");
    const resBarEl = document.getElementById("rps-result-bar");
    const ringEl = document.getElementById("rps-ring");

    const mine = CHOICES[myKey];
    if (myPickEl) myPickEl.textContent = `내 선택: ${mine.emoji} ${mine.label}`;
    if (resBarEl) {
      resBarEl.className = "rps-result-bar";
      resBarEl.textContent = "가위... 바위... 보! 🎲";
    }
    if (ringEl) ringEl.classList.add("spinning");

    let step = 0;
    const spinTimer = setInterval(() => {
      const tmp = CHOICES[CHOICE_KEYS[step % 3]];
      if (aiEmojiEl) aiEmojiEl.textContent = tmp.emoji;
      if (aiLabelEl) aiLabelEl.textContent = `${tmp.label}...`;
      playSfx("tick");
      step += 1;
    }, 70);

    setTimeout(() => {
      clearInterval(spinTimer);
      if (ringEl) ringEl.classList.remove("spinning");

      const aiKey = CHOICE_KEYS[Math.floor(Math.random() * CHOICE_KEYS.length)];
      const ai = CHOICES[aiKey];
      if (aiEmojiEl) aiEmojiEl.textContent = ai.emoji;
      if (aiLabelEl) aiLabelEl.textContent = `${ai.label}!`;

      const outcome = judge(myKey, aiKey);
      const st = loadStats();
      st.games += 1;

      if (outcome === "win") {
        st.wins += 1;
        st.streak += 1;
        if (st.streak > st.best) st.best = st.streak;
        if (resBarEl) {
          resBarEl.className = "rps-result-bar win";
          resBarEl.textContent = `✓ 성공! ${mine.label} 승 · ${st.streak}연승! 🔥`;
        }
        playSfx("win");
      } else if (outcome === "draw") {
        if (resBarEl) {
          resBarEl.className = "rps-result-bar draw";
          resBarEl.textContent = `🤝 비겼습니다! 연승 유지 (${st.streak}연승)`;
        }
        playSfx("draw");
      } else {
        const prevStreak = st.streak;
        st.streak = 0;
        if (resBarEl) {
          resBarEl.className = "rps-result-bar lose";
          resBarEl.textContent = prevStreak > 0
            ? `💥 패배! ${prevStreak}연승에서 초기화되었습니다`
            : `💥 아쉽다! AI(${ai.label}) 승 · 다시 도전!`;
        }
        playSfx("lose");
      }

      saveStats(st);
      renderStats(st);
      spinning = false;
      setButtonsDisabled(false);
    }, 290);
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    document.querySelectorAll(".rps-choice-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        playRound(btn.dataset.rps);
      });
    });

    const soundBtn = document.getElementById("rps-sound-btn");
    if (soundBtn) {
      soundBtn.addEventListener("click", () => {
        soundOn = !soundOn;
        soundBtn.textContent = soundOn ? "🔊 효과음 ON" : "🔇 효과음 OFF";
      });
    }

    const resetBtn = document.getElementById("rps-reset-btn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (spinning) return;
        const st = loadStats();
        st.streak = 0;
        saveStats(st);
        renderStats(st);
        const resBarEl = document.getElementById("rps-result-bar");
        if (resBarEl) {
          resBarEl.className = "rps-result-bar";
          resBarEl.textContent = "연승이 0승으로 초기화되었습니다. 가위·바위·보를 선택하세요!";
        }
      });
    }
  }

  window.ChaeonRps = {
    initPage() {
      bindEvents();
      renderStats(loadStats());
    },
  };
})();
