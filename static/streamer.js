(() => {
  const MAX_YEARS = 10;
  const TURNS_PER_YEAR = 2; // 상반기 / 하반기
  const CONCEPTS = [
    { id: "dance", label: "💃 댄스/리액션형", desc: "리액션 +8 · 별풍선 수익 보너스", bonus: { dance: 8, talk: 0, charm: 4, mental: 0 } },
    { id: "talk", label: "💬 소통/토크형", desc: "입담 +8 · 시청자 유입 보너스", bonus: { dance: 0, talk: 8, charm: 4, mental: 0 } },
    { id: "game", label: "🎮 종합게임/합방형", desc: "멘탈 +8 · 합방 성공률 보너스", bonus: { dance: 2, talk: 4, charm: 0, mental: 8 } },
  ];

  const EVENTS = [
    {
      title: "🎬 숏츠/클립 알고리즘 떡상!",
      desc: "어제 춘 시그니처 댄스 클립이 알고리즘을 타기 시작했습니다!",
      choices: [
        { label: "🔥 바로 후속 릴스/쇼츠 3연타 올리기", fx: (g) => { g.viewers += Math.round(180 + g.charm * 4); g.balloons += 1400; g.mental -= 8; return "알고리즘 연타 성공! 신규 유입이 폭발했습니다 (+시청자, +1,400개, 멘탈 -8)"; } },
        { label: "💬 생방에서 팬들과 함께 리액션 보기", fx: (g) => { g.viewers += Math.round(110 + g.talk * 3); g.talk += 4; g.mental += 4; return "따뜻한 소통으로 팬심이 단단해졌습니다 (입담 +4, 멘탈 +4)"; } },
      ],
    },
    {
      title: "🏢 메이저 크루 오디션 제의!",
      desc: "대형 크루에서 게스트 합방 겸 오디션 제의가 들어왔습니다.",
      choices: [
        { label: "💃 자신 있게 시그니처 풀세트로 승부", fx: (g) => {
          const ok = (g.dance + g.charm + Math.random() * 40) >= 65;
          if (ok) { g.viewers += 420; g.balloons += 3200; g.crew = "메이저 크루"; return "대성공! 크루 멤버들과 케미 폭발 (+시청자 420, +3,200개)!"; }
          g.mental -= 10; g.dance += 5; return "긴장해서 살짝 삐끗했지만 좋은 경험을 쌓았습니다 (리액션 +5, 멘탈 -10)";
        } },
        { label: "🗣️ 재치 있는 입담으로 분위기 잡기", fx: (g) => {
          g.viewers += 220; g.talk += 6; g.balloons += 1200; return "예능감으로 분량을 뽑아냈습니다! (입담 +6, +1,200개)";
        } },
      ],
    },
    {
      title: "💖 큰손 열혈팬 등장!",
      desc: "닉네임부터 심상치 않은 팬이 시그니처를 연속으로 쏘기 시작했습니다.",
      choices: [
        { label: "🎉 리액션 혼을 갈아 넣어 춤추기", fx: (g) => { const gain = 2500 + g.dance * 45; g.balloons += gain; g.mental -= 12; g.dance += 3; return `역대급 텐션! 별풍선 +${gain.toLocaleString()}개 달성 (멘탈 -12)`; } },
        { label: "💌 진심 어린 감사 편지 & 팬닉 달아주기", fx: (g) => { g.balloons += 1600; g.viewers += 160; g.charm += 4; return "장기 충성 열혈팬이 되었습니다! (+1,600개, 매력 +4)"; } },
      ],
    },
    {
      title: "😈 악플러 도배 & 억까 발생",
      desc: "방송 중 갑자기 어그로 채팅이 몰려와 분위기가 어수선해졌습니다.",
      choices: [
        { label: "🛡️ 매니저 블랙 처리 후 쿨하게 넘기기", fx: (g) => { g.mental += 5; g.talk += 3; return "의연한 대처에 팬들이 박수를 보냈습니다! (멘탈 +5, 입담 +3)"; } },
        { label: "😤 참지 않고 사이다 일침 날리기", fx: (g) => { g.viewers += 140; g.mental -= 8; g.talk += 5; return "사이다 클립이 화제가 됐지만 조금 지쳤습니다 (입담 +5, 멘탈 -8)"; } },
      ],
    },
    {
      title: "📸 역조공 팬미팅 / 굿즈 제작",
      desc: "오랜 팬들을 위해 특별한 이벤트를 열자는 의견이 나왔습니다.",
      choices: [
        { label: "🎀 포토카드 & 굿즈 풀세트 제작", fx: (g) => { g.charm += 6; g.viewers += 210; g.balloons += 1800; return "팬들 만족도 200%! 단골 시청자가 크게 늘었습니다 (+1,800개)"; } },
        { label: "🍗 치킨 기프티콘 100마리 쏘기", fx: (g) => { g.mental += 8; g.viewers += 260; return "통 큰 역조공으로 커뮤니티 민심 떡상! (+시청자 260, 멘탈 +8)"; } },
      ],
    },
  ];

  let ctx = null;
  let game = null;
  let selectedConcept = "dance";
  let bound = false;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function calcTier(g) {
    if (g.awards > 0 || (g.viewers >= 3500 && g.balloons >= 60000)) return "🏆 SOOP 대상";
    if (g.viewers >= 2200 || g.balloons >= 38000) return "🌟 SOOP 대상 후보";
    if (g.viewers >= 1200 || g.balloons >= 20000) return "💎 베스트 BJ";
    if (g.viewers >= 650 || g.balloons >= 10000) return "🏢 메이저 크루";
    if (g.viewers >= 300 || g.balloons >= 4000) return "✨ 파트너 BJ";
    if (g.viewers >= 120 || g.balloons >= 1200) return "🌱 루키 스트리머";
    return "📦 방구석 하꼬";
  }

  function calcScore(g) {
    const statSum = g.dance + g.talk + g.charm + g.mental;
    return Math.round(g.peakViewers * 4 + g.balloons * 0.25 + g.awards * 3000 + statSum * 25);
  }

  function calcGrade(score) {
    if (score >= 30000) return "S+";
    if (score >= 20000) return "S";
    if (score >= 12000) return "A";
    if (score >= 6000) return "B";
    return "C";
  }

  function calcOvr(g) {
    return Math.min(99, Math.max(40, Math.round((g.dance + g.talk + g.charm + g.mental * 0.7) / 3.4)));
  }

  function startNewCareer() {
    const nameIn = document.getElementById("streamer-name-input");
    const name = (nameIn ? nameIn.value : "").trim().slice(0, 20) || "체온";
    const cMeta = CONCEPTS.find((c) => c.id === selectedConcept) || CONCEPTS[0];
    game = {
      name,
      conceptId: cMeta.id,
      conceptLabel: cMeta.label,
      year: 1,
      half: 1, // 1=상반기, 2=하반기
      age: 20,
      dance: 15 + cMeta.bonus.dance,
      talk: 15 + cMeta.bonus.talk,
      charm: 15 + cMeta.bonus.charm,
      mental: 70 + cMeta.bonus.mental,
      viewers: 18,
      peakViewers: 18,
      peakOvr: 45,
      peakOvrYear: new Date().getFullYear(),
      balloons: 0,
      awards: 0,
      viralCount: 0,
      sponsorCount: 0,
      turnsPlayed: 0,
      crew: "개인 방송",
      crewSeasons: { "개인 방송": 1 },
      trophies: [],
      awardRecords: [],
      seasonHistory: [],
      turnBalloons: 0,
      turnBadges: [],
      pendingEvent: null,
      finished: false,
      resultSaved: null,
      logs: [`🎬 20세 신입 스트리머 '${name}' (${cMeta.label}) 방송 데뷔!`],
    };
    game.peakOvr = calcOvr(game);
    renderStage();
  }

  function addLog(msg) {
    if (!game) return;
    game.logs.unshift(`[${game.year}년차 ${game.half === 1 ? "상" : "하"}반기] ${msg}`);
    if (game.logs.length > 30) game.logs.pop();
  }

  function advanceTurn(actionId) {
    if (!game || game.finished || game.pendingEvent) return;

    const conceptMult = game.conceptId === "dance" ? 1.15 : 1.0;
    const talkMult = game.conceptId === "talk" ? 1.15 : 1.0;
    const gameMult = game.conceptId === "game" ? 1.15 : 1.0;

    const prevBalloons = game.balloons;
    game.turnBadges = [];

    if (actionId === "dance") {
      const gain = Math.round((5 + Math.random() * 4) * conceptMult);
      const bal = Math.round((250 + game.dance * 28 + game.viewers * 1.4) * conceptMult);
      game.dance = clamp(game.dance + gain, 0, 120);
      game.balloons += bal;
      game.viewers += Math.round(25 + game.charm * 0.9);
      game.mental = clamp(game.mental - 10, 0, 100);
      addLog(`💃 시그니처 댄스 방송! 리액션 +${gain}, 별풍선 +${bal.toLocaleString()}개 (멘탈 -10)`);
    } else if (actionId === "talk") {
      const gain = Math.round((5 + Math.random() * 4) * talkMult);
      const vGain = Math.round((45 + game.talk * 1.8) * talkMult);
      const bal = Math.round(180 + game.talk * 16 + game.viewers * 0.9);
      game.talk = clamp(game.talk + gain, 0, 120);
      game.viewers += vGain;
      game.balloons += bal;
      game.mental = clamp(game.mental - 7, 0, 100);
      addLog(`💬 소통 방송! 입담 +${gain}, 시청자 +${vGain}명, 별풍선 +${bal.toLocaleString()}개`);
    } else if (actionId === "charm") {
      const gain = Math.round(5 + Math.random() * 4);
      game.charm = clamp(game.charm + gain, 0, 120);
      game.mental = clamp(game.mental + 6, 0, 100);
      game.viewers += Math.round(20 + game.charm * 0.8);
      addLog(`✨ 캠 세팅 & 비주얼 관리! 매력 +${gain}, 멘탈 +6`);
    } else if (actionId === "collab") {
      const chance = clamp(0.45 + (game.talk + game.charm) / 300 + (game.conceptId === "game" ? 0.12 : 0), 0.35, 0.9);
      if (Math.random() < chance) {
        const vGain = Math.round((140 + game.viewers * 0.18) * gameMult);
        const bal = Math.round((900 + game.dance * 20 + game.viewers * 1.6) * gameMult);
        game.viewers += vGain;
        game.balloons += bal;
        game.mental = clamp(game.mental - 14, 0, 100);
        addLog(`🤝 대형 합방 대성공! 시청자 +${vGain}명, 별풍선 +${bal.toLocaleString()}개!`);
      } else {
        game.mental = clamp(game.mental - 16, 0, 100);
        game.talk = clamp(game.talk + 3, 0, 120);
        addLog("😅 합방에서 조금 묻혔지만 경험치를 얻었습니다 (입담 +3, 멘탈 -16)");
      }
    } else if (actionId === "rest") {
      const rec = 26 + Math.round(Math.random() * 8);
      game.mental = clamp(game.mental + rec, 0, 100);
      addLog(`🛌 달콤한 휴방 & 멘탈 케어! 멘탈 +${rec}`);
    }

    // Burnout check
    if (game.mental <= 15) {
      game.viewers = Math.max(10, Math.round(game.viewers * 0.85));
      addLog("⚠️ 번아웃이 와서 시청자가 일부 이탈했습니다! 휴방으로 멘탈을 챙기세요.");
    }

    // Year-end SOOP Awards check on half === 2
    if (game.half === 2 && game.year >= 4) {
      const scoreNow = calcScore(game);
      if (scoreNow >= 18000 && Math.random() < 0.45) {
        game.awards += 1;
        game.balloons += 5000;
        game.trophies.push("🏆");
        const calYear = new Date().getFullYear() + game.year - 1;
        game.awardRecords.push({ name: "SOOP 연말 시상식 대상/인기상", year: calYear });
        game.turnBadges.push("🏆 SOOP 대상");
        addLog(`🏆 ${game.year}년차 SOOP 연말 시상식 대상/인기상 수상!! (+5,000개)`);
      }
    }

    game.turnsPlayed += 1;
    const gainedBalloons = Math.max(0, game.balloons - prevBalloons);
    game.turnBalloons = gainedBalloons;
    game.peakViewers = Math.max(game.peakViewers, game.viewers);
    const curOvr = calcOvr(game);
    const calYearNow = new Date().getFullYear() + game.year - 1;
    if (curOvr > game.peakOvr) {
      game.peakOvr = curOvr;
      game.peakOvrYear = calYearNow;
    }
    const curCrew = calcTier(game).replace(/^[^\s]+\s/, "");
    game.crew = curCrew;
    game.crewSeasons[curCrew] = (game.crewSeasons[curCrew] || 0) + 1;
    game.seasonHistory.push({
      label: `${calYearNow} ${game.half === 1 ? "상" : "하"}반기`,
      age: game.age,
      crew: curCrew,
      viewers: game.viewers,
      balloons: gainedBalloons,
      ovr: curOvr,
      badges: [...game.turnBadges],
    });

    // Random event chance (45%) if not last turn
    const isLastTurn = game.year === MAX_YEARS && game.half === TURNS_PER_YEAR;
    if (!isLastTurn && Math.random() < 0.45) {
      game.pendingEvent = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      renderStage();
      return;
    }

    stepClock();
  }

  function resolveEvent(choiceIdx) {
    if (!game || !game.pendingEvent) return;
    const ch = game.pendingEvent.choices[choiceIdx];
    const msg = ch ? ch.fx(game) : "";
    game.dance = clamp(game.dance, 0, 120);
    game.talk = clamp(game.talk, 0, 120);
    game.charm = clamp(game.charm, 0, 120);
    game.mental = clamp(game.mental, 0, 100);
    game.peakViewers = Math.max(game.peakViewers, game.viewers);
    if (msg) addLog(msg);
    game.pendingEvent = null;
    stepClock();
  }

  function stepClock() {
    if (game.half === 1) {
      game.half = 2;
    } else if (game.year < MAX_YEARS) {
      game.year += 1;
      game.age += 1;
      game.half = 1;
    } else {
      finishCareer();
      return;
    }
    renderStage();
  }

  async function finishCareer() {
    if (!game || game.finished) return;
    game.finished = true;
    game.pendingEvent = null;
    const score = calcScore(game);
    const grade = calcGrade(score);
    const finalTier = calcTier(game);
    const summary = `${game.yearsPlayed || game.year}년차 은퇴 · 최고 ${game.peakViewers.toLocaleString()}명 · 누적 ${game.balloons.toLocaleString()}개`;
    addLog(`🎓 커리어 종료! 최종 등급 ${grade} (${finalTier}) · 총점 ${score.toLocaleString()}점`);

    const user = ctx && ctx.getUser ? ctx.getUser() : null;
    if (user) {
      try {
        const res = await ctx.api("/api/games/streamer/finish", {
          method: "POST",
          body: {
            streamer_name: game.name,
            concept: game.conceptLabel,
            final_tier: finalTier,
            grade,
            career_score: score,
            total_balloons: game.balloons,
            peak_viewers: game.peakViewers,
            awards_count: game.awards,
            years_played: game.year,
            summary_text: summary,
          },
        });
        game.resultSaved = res;
        ctx.showToast(`🎤 커리어 완주! 명예의 전당 전체 ${res.rank}위에 등록되었습니다!`);
        await refreshLeaderboard();
      } catch (err) {
        ctx.showToast(err.message || "커리어 저장 중 오류가 발생했습니다.");
      }
    }
    renderStage();
  }

  function renderStage() {
    const setupEl = document.getElementById("streamer-setup");
    const playEl = document.getElementById("streamer-play");
    if (!setupEl || !playEl) return;

    if (!game) {
      setupEl.classList.remove("hidden");
      playEl.classList.add("hidden");
      return;
    }
    setupEl.classList.add("hidden");
    playEl.classList.remove("hidden");
    playEl.innerHTML = "";

    const tier = calcTier(game);
    const score = calcScore(game);

    const headCard = document.createElement("div");
    headCard.className = "info-box";
    headCard.innerHTML = `
      <div class="row-between">
        <div>
          <strong style="font-size:1.1rem">🎤 ${game.name} (${game.age}세)</strong>
          <span class="badge-pink" style="margin-left:6px">${tier}</span>
        </div>
        <span class="badge-pink">${game.year}/${MAX_YEARS}년차 ${game.half === 1 ? "상반기" : "하반기"}</span>
      </div>
      <div class="streamer-kpis mt-12">
        <div><span class="muted small">평균 시청자</span><strong>${game.viewers.toLocaleString()}명</strong></div>
        <div><span class="muted small">누적 별풍선</span><strong>🎈 ${game.balloons.toLocaleString()}개</strong></div>
        <div><span class="muted small">수상 횟수</span><strong>🏆 ${game.awards}회</strong></div>
        <div><span class="muted small">현재 커리어 점수</span><strong>${score.toLocaleString()}점</strong></div>
      </div>
    `;
    playEl.appendChild(headCard);

    const statsCard = document.createElement("div");
    statsCard.className = "streamer-stats mt-12";
    const stats = [
      { label: "💃 리액션", val: game.dance, max: 120, color: "#ec4899" },
      { label: "💬 입담", val: game.talk, max: 120, color: "#8b5cf6" },
      { label: "✨ 매력", val: game.charm, max: 120, color: "#f59e0b" },
      { label: "🧠 멘탈", val: game.mental, max: 100, color: game.mental <= 20 ? "#ef4444" : "#10b981" },
    ];
    stats.forEach((s) => {
      const pct = Math.min(100, Math.round((s.val / s.max) * 100));
      const row = document.createElement("div");
      row.className = "streamer-stat-row";
      row.innerHTML = `
        <div class="row-between small"><span>${s.label}</span><strong>${s.val}</strong></div>
        <div class="streamer-bar"><div class="streamer-bar-fill" style="width:${pct}%; background:${s.color}"></div></div>
      `;
      statsCard.appendChild(row);
    });
    playEl.appendChild(statsCard);

    if (game.finished) {
      const grade = calcGrade(score);
      const startYr = new Date().getFullYear();
      const endYr = startYr + game.year - 1;
      const conceptShort = game.conceptId === "dance" ? "DANCE" : game.conceptId === "talk" ? "TALK" : "GAME";
      const rankNum = game.resultSaved ? game.resultSaved.rank : "-";
      const statTotal = game.dance + game.talk + game.charm + game.mental;

      const trophyIcons = [
        ...Array(game.awards).fill("🏆"),
        ...(game.viewers >= 3500 ? ["👑", "👑"] : game.viewers >= 1200 ? ["💎"] : []),
        ...(game.balloons >= 30000 ? ["🎈", "🎈"] : game.balloons >= 10000 ? ["🎈"] : []),
        ...(game.viralCount > 0 ? ["🔥"] : []),
        ...(game.sponsorCount > 0 ? ["💖"] : []),
        "🎀",
      ].slice(0, 18);

      const crewEntries = Object.entries(game.crewSeasons || { "개인 방송": game.turnsPlayed || 1 }).slice(-5);
      const crewIconMap = {
        "방구석 하꼬": "📦",
        "루키 스트리머": "🌱",
        "파트너 BJ": "✨",
        "메이저 크루": "🏢",
        "베스트 BJ": "💎",
        "SOOP 대상 후보": "🌟",
        "SOOP 대상": "🏆",
      };

      const resCard = document.createElement("div");
      resCard.className = "streamer-kickru-card mt-12";
      resCard.innerHTML = `
        <div class="sk-top-meta">
          <span>하꼬에서 100만 여캠까지</span>
          <span>${startYr}–${endYr}</span>
        </div>
        <div class="sk-hero-row">
          <div class="sk-hero-side">
            <div class="sk-big-gold">${game.peakOvr}</div>
            <div class="sk-sub-label">PEAK OVR</div>
            <div class="sk-pos">${conceptShort}</div>
            <div class="sk-country">SOOP KR</div>
            <div class="sk-num">${grade}등급</div>
          </div>
          <div class="sk-avatar-frame">
            <img src="/static/images/logo.jpg?v=20261120b" alt="${game.name}" />
          </div>
          <div class="sk-hero-side">
            <div class="sk-big-gold">${game.awards}</div>
            <div class="sk-sub-label">SOOP AWARDS</div>
          </div>
        </div>
        <div class="sk-player-name">${game.name}</div>
        <div class="sk-player-sub">${game.turnsPlayed}시즌 · ${crewEntries.length}개 단계 · ${game.age}세 은퇴</div>
        <div class="sk-trophies">${trophyIcons.map((t) => `<span>${t}</span>`).join("")}</div>
        <div class="sk-divider"></div>
        <div class="sk-stats-grid">
          <div><div class="sk-stat-val">${game.turnsPlayed}</div><div class="sk-stat-lbl">방송 시즌</div></div>
          <div><div class="sk-stat-val">${game.balloons.toLocaleString()}</div><div class="sk-stat-lbl">누적 별풍선</div></div>
          <div><div class="sk-stat-val">${game.peakViewers.toLocaleString()}</div><div class="sk-stat-lbl">최고 시청자</div></div>
          <div><div class="sk-stat-val">${score.toLocaleString()}</div><div class="sk-stat-lbl">커리어 점수</div></div>
          <div><div class="sk-stat-val">${rankNum}위</div><div class="sk-stat-lbl">명예의 전당</div></div>
          <div><div class="sk-stat-val">${statTotal}</div><div class="sk-stat-lbl">최종 총스탯</div></div>
        </div>
        <div class="sk-divider"></div>
        <div class="sk-pill-row">
          <span class="sk-gold-pill">대상 ${game.awards}</span>
          <span class="sk-gold-pill">총스탯 ${game.dance + game.talk + game.charm + game.mental}</span>
          <span class="sk-gold-pill">${tier}</span>
        </div>
        <div class="sk-crew-row">
          ${crewEntries
            .map(
              ([cName, cnt]) =>
                `<div class="sk-crew-item"><div class="sk-crew-circle">${crewIconMap[cName] || "🎤"}</div><div class="sk-crew-season">${cnt}시즌</div></div>`
            )
            .join("")}
        </div>
        <div class="sk-footer-brand">체온 공홈 · 여캠 키우기</div>
      `;
      const replayBtn = document.createElement("button");
      replayBtn.type = "button";
      replayBtn.className = "btn btn-pink btn-sm mt-12";
      replayBtn.textContent = "🔄 새로운 인생 시작 (회귀)";
      replayBtn.addEventListener("click", () => {
        game = null;
        renderStage();
      });
      resCard.appendChild(replayBtn);
      playEl.appendChild(resCard);

      // Persona Match + Career Records + Crew History + Season Timeline + Trophies
      const persona =
        game.dance >= game.talk && game.dance >= game.charm
          ? { title: "시그니처 댄스 퀸", sub: "화려한 리액션과 퍼포먼스로 시대를 지배한 슈퍼스타", pct: Math.min(99, 82 + Math.round(game.dance / 8)) }
          : game.talk >= game.charm
            ? { title: "입담 만렙 토크 여왕", sub: "재치 있는 소통과 예능감으로 팬심을 사로잡은 올라운더", pct: Math.min(99, 82 + Math.round(game.talk / 8)) }
            : { title: "비주얼 센터 아이돌형", sub: "압도적 매력과 팬서비스로 알고리즘을 점령한 스타", pct: Math.min(99, 82 + Math.round(game.charm / 8)) };

      const wonApprox = Math.round(game.balloons * 70);
      const wonLabel = wonApprox >= 100000000 ? `${(wonApprox / 100000000).toFixed(1)}억 원` : `${Math.round(wonApprox / 10000).toLocaleString()}만 원`;
      const bestSeason = (game.seasonHistory || []).reduce(
        (best, cur) => (!best || cur.balloons > best.balloons ? cur : best),
        null
      );

      const extraWrap = document.createElement("div");
      extraWrap.className = "form-stack mt-12";
      extraWrap.innerHTML = `
        <div class="sk-section-card">
          <div class="muted small">가장 닮은 스트리머 유형</div>
          <div class="row-between mt-12">
            <div>
              <strong style="font-size:1.08rem">${persona.title}</strong>
              <div class="muted small">${persona.sub}</div>
            </div>
            <span class="badge-pink">${persona.pct}% 일치</span>
          </div>
        </div>

        <div class="sk-section-card">
          <h4>📊 커리어 상세 기록</h4>
          <div class="sk-detail-list mt-12">
            <div class="row-between"><span class="muted small">최고 능력치</span><strong>${game.peakOvr} · ${game.peakOvrYear}년</strong></div>
            <div class="row-between"><span class="muted small">누적 수익 (추정)</span><strong>${wonLabel} (${game.balloons.toLocaleString()}개)</strong></div>
            <div class="row-between"><span class="muted small">최고의 시즌</span><strong>${bestSeason ? `${bestSeason.label} · 🎈 ${bestSeason.balloons.toLocaleString()}개` : "-"}</strong></div>
            <div class="row-between"><span class="muted small">최종 등급 / 티어</span><strong>${grade}등급 · ${tier}</strong></div>
          </div>
        </div>

        <div class="sk-section-card">
          <h4>🏢 활동했던 단계 (${crewEntries.length}곳)</h4>
          <div class="sk-detail-list mt-12">
            ${crewEntries.map(([cName, cnt]) => `<div class="row-between"><span>${crewIconMap[cName] || "🎤"} ${cName}</span><strong>${cnt}시즌</strong></div>`).join("")}
          </div>
        </div>

        <div class="sk-section-card">
          <h4>🏆 지금까지 모은 트로피 · 수상</h4>
          <div class="sk-detail-list mt-12">
            ${
              game.awardRecords.length
                ? game.awardRecords.map((a) => `<div class="row-between"><span>🏆 ${a.name}</span><span class="badge-pink">${a.year}</span></div>`).join("")
                : `<div class="muted small">시상식 수상 기록이 없습니다. 다음 회귀에서 SOOP 대상에 도전해 보세요!</div>`
            }
          </div>
        </div>

        <div class="sk-section-card">
          <h4>📜 커리어 히스토리 (${game.seasonHistory.length}시즌)</h4>
          <div class="sk-history-list mt-12">
            ${game.seasonHistory
              .map(
                (s) => `
              <div class="sk-history-row">
                <div>
                  <strong>${s.label} · ${s.age}세</strong> <span class="muted small">(${s.crew})</span>
                  ${s.badges.length ? `<span class="badge-pink" style="margin-left:4px">${s.badges.join(" ")}</span>` : ""}
                </div>
                <div class="muted small">👥 ${s.viewers.toLocaleString()}명 · 🎈 +${s.balloons.toLocaleString()}개 · OVR ${s.ovr}</div>
              </div>`
              )
              .join("")}
          </div>
        </div>
      `;
      playEl.appendChild(extraWrap);
    } else if (game.pendingEvent) {
      const evBox = document.createElement("div");
      evBox.className = "streamer-event-box mt-12";
      evBox.innerHTML = `<h4>⚡ 돌발 이벤트: ${game.pendingEvent.title}</h4><p class="small">${game.pendingEvent.desc}</p>`;
      const chWrap = document.createElement("div");
      chWrap.className = "form-stack mt-12";
      game.pendingEvent.choices.forEach((c, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = idx === 0 ? "btn btn-pink btn-sm" : "btn btn-outline btn-sm";
        b.textContent = c.label;
        b.addEventListener("click", () => resolveEvent(idx));
        chWrap.appendChild(b);
      });
      evBox.appendChild(chWrap);
      playEl.appendChild(evBox);
    } else {
      const actWrap = document.createElement("div");
      actWrap.className = "streamer-actions mt-12";
      const acts = [
        { id: "dance", label: "💃 시그니처 댄스 연습", cls: "btn btn-pink btn-sm" },
        { id: "talk", label: "💬 소통/노가리 방송", cls: "btn btn-pink btn-sm" },
        { id: "charm", label: "✨ 캠 & 비주얼 관리", cls: "btn btn-outline btn-sm" },
        { id: "collab", label: "🤝 대형 크루 합방 도전", cls: "btn btn-challenge btn-sm" },
        { id: "rest", label: "🛌 휴방 & 멘탈 케어", cls: "btn btn-outline btn-sm" },
      ];
      acts.forEach((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = a.cls;
        b.textContent = a.label;
        b.addEventListener("click", () => advanceTurn(a.id));
        actWrap.appendChild(b);
      });
      if (game.year >= 3) {
        const retBtn = document.createElement("button");
        retBtn.type = "button";
        retBtn.className = "btn btn-outline btn-sm";
        retBtn.textContent = "🎓 조기 은퇴하기";
        retBtn.addEventListener("click", finishCareer);
        actWrap.appendChild(retBtn);
      }
      playEl.appendChild(actWrap);
    }

    const logBox = document.createElement("div");
    logBox.className = "streamer-logs mt-12";
    logBox.innerHTML = game.logs.map((l) => `<div class="streamer-log-item">${l}</div>`).join("");
    playEl.appendChild(logBox);
  }

  async function refreshLeaderboard() {
    const lbWrap = document.getElementById("streamer-leaderboard");
    const histWrap = document.getElementById("streamer-my-history");
    const newsEl = document.getElementById("streamer-news-text");
    const chalSub = document.getElementById("streamer-challenge-sub");
    const user = ctx && ctx.getUser ? ctx.getUser() : null;

    if (lbWrap) {
      try {
        const data = await ctx.api("/api/games/streamer/leaderboard");
        const list = data.leaderboard || [];
        if (list.length && newsEl) {
          const top1 = list[0];
          newsEl.textContent = `역대 1위 ${top1.streamer_name} (${top1.grade}) · ${Number(top1.career_score).toLocaleString()}점 달성!`;
          if (chalSub) chalSub.textContent = `현재 1위 기록: ${top1.streamer_name} · 🎈 ${Number(top1.total_balloons).toLocaleString()}개`;
        }
        lbWrap.innerHTML = "";
        if (!list.length) {
          lbWrap.innerHTML = `<p class="muted small">아직 명예의 전당 기록이 없습니다. 첫 SOOP 대상에 도전해 보세요!</p>`;
        } else {
          list.forEach((item, idx) => {
            const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}위`;
            const row = document.createElement("div");
            row.className = "list-item row-between";
            row.innerHTML = `
              <div><strong>${medal} ${item.streamer_name}</strong> <span class="badge-pink">${item.grade}</span><div class="muted small">${item.nickname} · ${item.final_tier}</div></div>
              <div style="text-align:right"><strong>${Number(item.career_score).toLocaleString()}점</strong><div class="muted small">🎈 ${Number(item.total_balloons).toLocaleString()}개</div></div>
            `;
            lbWrap.appendChild(row);
          });
        }
      } catch (_) {}
    }

    if (histWrap) {
      if (!user) {
        histWrap.innerHTML = `<p class="muted small">로그인하면 내 전생 기록을 명예의 전당에 남길 수 있습니다.</p>`;
      } else {
        try {
          const me = await ctx.api("/api/games/streamer/me");
          const h = me.history || [];
          histWrap.innerHTML = "";
          if (!h.length) {
            histWrap.innerHTML = `<p class="muted small">아직 완료한 커리어가 없습니다.</p>`;
          } else {
            h.forEach((item) => {
              const row = document.createElement("div");
              row.className = "list-item row-between";
              row.innerHTML = `<span>${item.streamer_name} (${item.grade} · ${item.final_tier})</span><span class="badge-pink">${Number(item.career_score).toLocaleString()}점</span>`;
              histWrap.appendChild(row);
            });
          }
        } catch (_) {}
      }
    }
  }

  async function initPage(gameCtx) {
    ctx = gameCtx;
    if (!bound) {
      bound = true;
      const conceptsWrap = document.getElementById("streamer-concept-list");
      if (conceptsWrap) {
        conceptsWrap.innerHTML = "";
        CONCEPTS.forEach((c) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `pill${c.id === selectedConcept ? " active" : ""}`;
          btn.textContent = c.label;
          btn.title = c.desc;
          btn.addEventListener("click", () => {
            selectedConcept = c.id;
            Array.from(conceptsWrap.children).forEach((elBtn) => elBtn.classList.remove("active"));
            btn.classList.add("active");
            const descEl = document.getElementById("streamer-concept-desc");
            if (descEl) descEl.textContent = c.desc;
          });
          conceptsWrap.appendChild(btn);
        });
      }
      const startBtn = document.getElementById("streamer-start-btn");
      if (startBtn) startBtn.addEventListener("click", startNewCareer);
    }
    renderStage();
    await refreshLeaderboard();
  }

  window.ChaeonStreamer = { initPage };
})();
