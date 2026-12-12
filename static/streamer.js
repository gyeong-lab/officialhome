(() => {
  const MAX_YEARS = 10;
  const TURNS_PER_YEAR = 2; // 상반기 / 하반기
  const CONCEPTS = [
    { id: "dance", label: "💃 댄스/리액션형", desc: "리액션 +8 · 별풍선 수익 보너스", bonus: { dance: 8, talk: 0, charm: 4, mental: 0 } },
    { id: "talk", label: "💬 소통/토크형", desc: "입담 +8 · 시청자 유입 보너스", bonus: { dance: 0, talk: 8, charm: 4, mental: 0 } },
    { id: "game", label: "🎮 종합게임/합방형", desc: "멘탈 +8 · 합방 성공률 보너스", bonus: { dance: 2, talk: 4, charm: 0, mental: 8 } },
  ];

  const UPGRADES = [
    {
      id: "petit",
      label: "✨ 피부과 & 쁘띠 시술 (🎈 50,000개)",
      cost: 50000,
      charm: 8,
      dance: 0,
      viewers: 140,
      mental: -4,
      msg: "피부과 & 쁘띠 시술 대성공! 캠빨이 미쳤습니다 (매력 +8, 시청자 +140명, 멘탈 -4)",
    },
    {
      id: "surgery",
      label: "💖 눈·코 풀업그레이드 성형 (🎈 200,000개)",
      cost: 200000,
      charm: 18,
      dance: 2,
      viewers: 380,
      mental: -10,
      msg: "성형 대성공! 레전드 비주얼로 커뮤니티가 뒤집어졌습니다 (매력 +18, 시청자 +380명, 멘탈 -10)",
    },
    {
      id: "remodel",
      label: "👑 풀페이스 여신 리모델링 (🎈 500,000개)",
      cost: 500000,
      charm: 32,
      dance: 6,
      viewers: 850,
      mental: -14,
      msg: "여신 강림! 풀페이스 리모델링으로 플랫폼 대표 미녀 등극 (매력 +32, 리액션 +6, 시청자 +850명, 멘탈 -14)",
    },
  ];

  const EVENTS = [
    {
      title: "🎬 숏츠/클립 알고리즘 떡상!",
      desc: "어제 춘 시그니처 댄스 클립이 알고리즘을 타기 시작했습니다!",
      choices: [
        { label: "🔥 바로 후속 릴스/쇼츠 3연타 올리기", fx: (g) => { g.viewers += Math.round(180 + g.charm * 4); g.balloons += 140000; g.mental -= 8; return "알고리즘 연타 성공! 신규 유입이 폭발했습니다 (+시청자, +140,000개, 멘탈 -8)"; } },
        { label: "💬 생방에서 팬들과 함께 리액션 보기", fx: (g) => { g.viewers += Math.round(110 + g.talk * 3); g.talk += 4; g.mental += 4; return "따뜻한 소통으로 팬심이 단단해졌습니다 (입담 +4, 멘탈 +4)"; } },
      ],
    },
    {
      title: "🏢 온나인 크루 오디션 제의!",
      desc: "온나인에서 게스트 합방 겸 오디션 제의가 들어왔습니다.",
      choices: [
        { label: "💃 자신 있게 시그니처 풀세트로 승부", fx: (g) => {
          const ok = (g.dance + g.charm + Math.random() * 40) >= 65;
          if (ok) { g.viewers += 420; g.balloons += 320000; g.crew = "온나인"; return "대성공! 온나인 멤버들과 케미 폭발 (+시청자 420, +320,000개)!"; }
          g.mental -= 10; g.dance += 5; return "긴장해서 살짝 삐끗했지만 좋은 경험을 쌓았습니다 (리액션 +5, 멘탈 -10)";
        } },
        { label: "🗣️ 재치 있는 입담으로 분위기 잡기", fx: (g) => {
          g.viewers += 220; g.talk += 6; g.balloons += 120000; return "예능감으로 분량을 뽑아냈습니다! (입담 +6, +120,000개)";
        } },
      ],
    },
    {
      title: "💖 큰손 열혈팬 등장!",
      desc: "닉네임부터 심상치 않은 팬이 시그니처를 연속으로 쏘기 시작했습니다.",
      choices: [
        { label: "🎉 리액션 혼을 갈아 넣어 춤추기", fx: (g) => { const gain = (2500 + g.dance * 45) * 100; g.balloons += gain; g.mental -= 12; g.dance += 3; return `역대급 텐션! 별풍선 +${gain.toLocaleString()}개 달성 (멘탈 -12)`; } },
        { label: "💌 진심 어린 감사 편지 & 팬닉 달아주기", fx: (g) => { g.balloons += 160000; g.viewers += 160; g.charm += 4; return "장기 충성 열혈팬이 되었습니다! (+160,000개, 매력 +4)"; } },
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
        { label: "🎀 포토카드 & 굿즈 풀세트 제작", fx: (g) => { g.charm += 6; g.viewers += 210; g.balloons += 180000; return "팬들 만족도 200%! 단골 시청자가 크게 늘었습니다 (+180,000개)"; } },
        { label: "🍗 치킨 기프티콘 100마리 쏘기", fx: (g) => { g.mental += 8; g.viewers += 260; return "통 큰 역조공으로 커뮤니티 민심 떡상! (+시청자 260, 멘탈 +8)"; } },
      ],
    },
  ];

  const AVATARS = [
    { id: "av1", name: "체온 핑크 리본", desc: "긴 생머리 · 핑크 리본 & 크롭 가디건", hairStyle: "long", hair: "#2b213a", hairHi: "#4c3b63", outfit: "#ec4899", outfitSub: "#fbcfe8", acc: "ribbon", eye: "#3b2338", bg: "#fff1f2" },
    { id: "av2", name: "금발 트윈테일", desc: "양갈래 트윈테일 · 스카이 아이돌룩", hairStyle: "twintail", hair: "#eab308", hairHi: "#fde047", outfit: "#38bdf8", outfitSub: "#e0f2fe", acc: "star", eye: "#1d4ed8", bg: "#f0f9ff" },
    { id: "av3", name: "토끼귀 스트리머", desc: "애쉬 브라운 웨이브 · 바니 머리띠", hairStyle: "wavy", hair: "#7c584c", hairHi: "#a67c6e", outfit: "#f43f5e", outfitSub: "#ffe4e6", acc: "bunny", eye: "#581c87", bg: "#fff1f2" },
    { id: "av4", name: "라벤더 단발", desc: "상큼한 보브컷 · 베레모 패션", hairStyle: "bob", hair: "#9333ea", hairHi: "#c084fc", outfit: "#1e293b", outfitSub: "#e9d5ff", acc: "beret", eye: "#4c1d95", bg: "#faf5ff" },
    { id: "av5", name: "딸기우유 핑크", desc: "핑크 롱 웨이브 · 하트 핀", hairStyle: "wavy", hair: "#f472b6", hairHi: "#fbcfe8", outfit: "#ffffff", outfitSub: "#f9a8d4", acc: "heart", eye: "#be185d", bg: "#fdf2f8" },
    { id: "av6", name: "고양이귀 게이머", desc: "흑발 포니테일 · 캣이어 헤드셋", hairStyle: "ponytail", hair: "#1e293b", hairHi: "#475569", outfit: "#6366f1", outfitSub: "#c7d2fe", acc: "cat", eye: "#0f766e", bg: "#eef2ff" },
    { id: "av7", name: "체스넛 히메컷", desc: "단정한 히메컷 · 진주 헤어핀", hairStyle: "hime", hair: "#5c3a21", hairHi: "#8b5a36", outfit: "#be123c", outfitSub: "#fecdd3", acc: "pearl", eye: "#431407", bg: "#fff1f2" },
    { id: "av8", name: "만두머리 큐티", desc: "귀여운 뿌까 만두머리 · 체리 니트", hairStyle: "buns", hair: "#334155", hairHi: "#64748b", outfit: "#fb7185", outfitSub: "#ffe4e6", acc: "ribbon", eye: "#1e293b", bg: "#fff5f5" },
    { id: "av9", name: "실버 아이돌", desc: "은발 롱 헤어 · 미니 왕관", hairStyle: "long", hair: "#94a3b8", hairHi: "#e2e8f0", outfit: "#0f172a", outfitSub: "#fde68a", acc: "crown", eye: "#0284c7", bg: "#f8fafc" },
    { id: "av10", name: "코랄 단발 여신", desc: "코랄 숏단발 · 플라워 핀", hairStyle: "bob", hair: "#ea580c", hairHi: "#fdba74", outfit: "#10b981", outfitSub: "#d1fae5", acc: "star", eye: "#7c2d12", bg: "#ecfdf5" },
    { id: "av11", name: "민트 하이포니", desc: "민트 포니테일 · 스포티 후드", hairStyle: "ponytail", hair: "#0d9488", hairHi: "#5eead4", outfit: "#ec4899", outfitSub: "#fce7f3", acc: "headset", eye: "#115e59", bg: "#f0fdfa" },
    { id: "av12", name: "여왕님 골드", desc: "로즈골드 웨이브 · 티아라", hairStyle: "wavy", hair: "#d97706", hairHi: "#fcd34d", outfit: "#7e22ce", outfitSub: "#f3e8ff", acc: "crown", eye: "#701a75", bg: "#faf5ff" },
  ];

  function buildFemaleAvatarSvg(preset) {
    const p = preset || AVATARS[0];
    let backHair = "";
    let frontHair = `<path d="M25 36 Q32 22 50 22 Q68 22 75 36 Q71 29 63 31 Q55 26 50 32 Q45 26 37 31 Q29 29 25 36 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>`;
    if (p.hairStyle === "long") {
      backHair = `<path d="M23 34 Q20 62 24 84 L35 84 L35 55 L65 55 L65 84 L76 84 Q80 62 77 34 Q74 14 50 14 Q26 14 23 34 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2" stroke-linejoin="round"/>`;
    } else if (p.hairStyle === "wavy") {
      backHair = `<path d="M22 34 Q16 50 21 66 Q17 78 24 86 L36 86 L36 55 L64 55 L64 86 L76 86 Q83 78 79 66 Q84 50 78 34 Q73 14 50 14 Q27 14 22 34 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2" stroke-linejoin="round"/>`;
    } else if (p.hairStyle === "twintail") {
      backHair = `<path d="M23 32 Q10 38 11 66 Q12 80 21 82 Q26 68 27 46 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/><path d="M77 32 Q90 38 89 66 Q88 80 79 82 Q74 68 73 46 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/><circle cx="50" cy="36" r="26" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/>`;
    } else if (p.hairStyle === "bob") {
      backHair = `<path d="M22 36 Q20 56 26 62 L74 62 Q80 56 78 36 Q75 15 50 15 Q25 15 22 36 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/>`;
    } else if (p.hairStyle === "ponytail") {
      backHair = `<path d="M62 18 Q84 18 84 48 Q84 68 74 74 Q69 58 66 40 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/><circle cx="50" cy="36" r="26" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/>`;
    } else if (p.hairStyle === "hime") {
      backHair = `<path d="M23 34 L23 82 L33 82 L33 56 L67 56 L67 82 L77 82 L77 34 Q74 14 50 14 Q26 14 23 34 Z" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/>`;
      frontHair += `<rect x="24" y="34" width="7" height="24" rx="2" fill="${p.hair}" stroke="#1e293b" stroke-width="1.8"/><rect x="69" y="34" width="7" height="24" rx="2" fill="${p.hair}" stroke="#1e293b" stroke-width="1.8"/>`;
    } else if (p.hairStyle === "buns") {
      backHair = `<circle cx="24" cy="24" r="10" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/><circle cx="76" cy="24" r="10" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/><circle cx="50" cy="36" r="26" fill="${p.hair}" stroke="#1e293b" stroke-width="2.2"/>`;
    }

    let accessory = "";
    if (p.acc === "ribbon") {
      accessory = `<path d="M36 17 L46 21 L36 25 Z M56 17 L46 21 L56 25 Z" fill="${p.outfit}" stroke="#1e293b" stroke-width="1.6"/><circle cx="46" cy="21" r="2.6" fill="#fff" stroke="#1e293b" stroke-width="1.4"/>`;
    } else if (p.acc === "bunny") {
      accessory = `<ellipse cx="38" cy="11" rx="5" ry="10" transform="rotate(-12 38 11)" fill="#fff" stroke="#1e293b" stroke-width="2"/><ellipse cx="62" cy="11" rx="5" ry="10" transform="rotate(12 62 11)" fill="#fff" stroke="#1e293b" stroke-width="2"/><ellipse cx="38" cy="12" rx="2.4" ry="6" transform="rotate(-12 38 12)" fill="#fda4af"/><ellipse cx="62" cy="12" rx="2.4" ry="6" transform="rotate(12 62 12)" fill="#fda4af"/>`;
    } else if (p.acc === "beret") {
      accessory = `<ellipse cx="52" cy="17" rx="20" ry="7.5" transform="rotate(-8 52 17)" fill="${p.outfit}" stroke="#1e293b" stroke-width="2"/>`;
    } else if (p.acc === "cat" || p.acc === "headset") {
      accessory = `<path d="M25 34 Q25 11 50 11 Q75 11 75 34" fill="none" stroke="#1e293b" stroke-width="3"/><rect x="20" y="31" width="7" height="13" rx="3.5" fill="${p.outfit}" stroke="#1e293b" stroke-width="1.8"/><rect x="73" y="31" width="7" height="13" rx="3.5" fill="${p.outfit}" stroke="#1e293b" stroke-width="1.8"/>${p.acc === "cat" ? `<polygon points="28,17 34,6 40,15" fill="${p.outfit}" stroke="#1e293b" stroke-width="1.6"/><polygon points="72,17 66,6 60,15" fill="${p.outfit}" stroke="#1e293b" stroke-width="1.6"/>` : ""}`;
    } else if (p.acc === "crown") {
      accessory = `<polygon points="38,18 41,8 46,14 50,6 54,14 59,8 62,18" fill="#fbbf24" stroke="#1e293b" stroke-width="1.8" stroke-linejoin="round"/>`;
    } else if (p.acc === "heart") {
      accessory = `<path d="M64 21 C64 18 68 18 68 21 C68 18 72 18 72 21 C72 24 68 27 68 27 C68 27 64 24 64 21 Z" fill="#ec4899" stroke="#1e293b" stroke-width="1.4"/>`;
    } else if (p.acc === "star") {
      accessory = `<circle cx="31" cy="23" r="3.5" fill="#fde047" stroke="#1e293b" stroke-width="1.4"/><circle cx="69" cy="23" r="3.5" fill="#fde047" stroke="#1e293b" stroke-width="1.4"/>`;
    } else if (p.acc === "pearl") {
      accessory = `<circle cx="32" cy="26" r="2.4" fill="#fff" stroke="#1e293b" stroke-width="1.2"/><circle cx="36" cy="24" r="2.4" fill="#fff" stroke="#1e293b" stroke-width="1.2"/>`;
    }

    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${p.name}">
      <rect width="100" height="100" rx="18" fill="${p.bg}"/>
      ${backHair}
      <path d="M35 66 Q35 60 50 60 Q65 60 65 66 L69 92 L31 92 Z" fill="${p.outfit}" stroke="#1e293b" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M43 61 L50 69 L57 61 Z" fill="${p.outfitSub}" stroke="#1e293b" stroke-width="1.6" stroke-linejoin="round"/>
      <rect x="46" y="55" width="8" height="7" rx="2" fill="#ffe4d6"/>
      <circle cx="50" cy="40" r="19" fill="#ffe4d6" stroke="#1e293b" stroke-width="2.2"/>
      <ellipse cx="38" cy="44" rx="3.8" ry="2.2" fill="#fda4af" opacity="0.7"/>
      <ellipse cx="62" cy="44" rx="3.8" ry="2.2" fill="#fda4af" opacity="0.7"/>
      <ellipse cx="42" cy="40" rx="3.1" ry="4" fill="${p.eye}"/>
      <ellipse cx="58" cy="40" rx="3.1" ry="4" fill="${p.eye}"/>
      <circle cx="41" cy="38.5" r="1.2" fill="#ffffff"/>
      <circle cx="57" cy="38.5" r="1.2" fill="#ffffff"/>
      <path d="M46 47 Q50 51 54 47" fill="none" stroke="#be123c" stroke-width="1.8" stroke-linecap="round"/>
      ${frontHair}
      <path d="M34 25 Q50 18 66 25" fill="none" stroke="${p.hairHi}" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
      ${accessory}
    </svg>`;
  }

  function renderAvatarSvg(avatarId) {
    const preset = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
    return buildFemaleAvatarSvg(preset);
  }

  let ctx = null;
  let game = null;
  let selectedConcept = "dance";
  let selectedAvatarId = "av1";
  let bound = false;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function calcTier(g) {
    if (g.awards > 0 || (g.viewers >= 3500 && g.balloons >= 6000000)) return "🏆 SOOP 대상";
    if (g.viewers >= 2200 || g.balloons >= 3800000) return "🌟 SOOP 대상 후보";
    if (g.viewers >= 1200 || g.balloons >= 2000000) return "💎 베스트 BJ";
    if (g.viewers >= 650 || g.balloons >= 1000000) return "🏢 메이저 크루";
    if (g.viewers >= 300 || g.balloons >= 400000) return "✨ 파트너 BJ";
    if (g.viewers >= 120 || g.balloons >= 120000) return "🌱 루키 스트리머";
    return "📦 방구석 하꼬";
  }

  function calcScore(g) {
    const statSum = g.dance + g.talk + g.charm + g.mental;
    return Math.round(g.peakViewers * 4 + g.balloons * 0.0025 + g.awards * 3000 + statSum * 25);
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
      avatarId: selectedAvatarId,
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
      pendingUpgrade: false,
      upgradeCount: 0,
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

  function advanceTurn(actionId, upgradeMeta) {
    if (!game || game.finished || game.pendingEvent) return;

    const conceptMult = game.conceptId === "dance" ? 1.15 : 1.0;
    const talkMult = game.conceptId === "talk" ? 1.15 : 1.0;
    const gameMult = game.conceptId === "game" ? 1.15 : 1.0;

    const prevBalloons = game.balloons;
    game.turnBadges = [];

    if (actionId === "dance") {
      const gain = Math.round((5 + Math.random() * 4) * conceptMult);
      const bal = Math.round((250 + game.dance * 28 + game.viewers * 1.4) * conceptMult * 100);
      game.dance = clamp(game.dance + gain, 0, 120);
      game.balloons += bal;
      game.viewers += Math.round(25 + game.charm * 0.9);
      game.mental = clamp(game.mental - 10, 0, 100);
      addLog(`💃 시그니처 댄스 방송! 리액션 +${gain}, 별풍선 +${bal.toLocaleString()}개 (멘탈 -10)`);
    } else if (actionId === "talk") {
      const gain = Math.round((5 + Math.random() * 4) * talkMult);
      const vGain = Math.round((45 + game.talk * 1.8) * talkMult);
      const bal = Math.round((180 + game.talk * 16 + game.viewers * 0.9) * 100);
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
        const bal = Math.round((900 + game.dance * 20 + game.viewers * 1.6) * gameMult * 100);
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
    } else if (actionId === "upgrade" && upgradeMeta) {
      if (game.balloons < upgradeMeta.cost) return;
      game.balloons -= upgradeMeta.cost;
      game.charm = clamp(game.charm + upgradeMeta.charm, 0, 120);
      game.dance = clamp(game.dance + upgradeMeta.dance, 0, 120);
      game.viewers += upgradeMeta.viewers;
      game.mental = clamp(game.mental + upgradeMeta.mental, 0, 100);
      game.upgradeCount += 1;
      game.pendingUpgrade = false;
      addLog(`💉 ${upgradeMeta.msg}`);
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
        game.balloons += 500000;
        game.trophies.push("🏆");
        const calYear = new Date().getFullYear() + game.year - 1;
        game.awardRecords.push({ name: "SOOP 연말 시상식 대상/인기상", year: calYear });
        game.turnBadges.push("🏆 SOOP 대상");
        addLog(`🏆 ${game.year}년차 SOOP 연말 시상식 대상/인기상 수상!! (+500,000개)`);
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

  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function downloadCareerCardImage({ game: g, grade, startYr, endYr, conceptShort, rankNum, statTotal, trophyIcons, crewEntries, crewIconMap, tier, score }) {
    const W = 800;
    const H = 1040;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d");
    if (!c) return;

    const bgGrad = c.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#0f172a");
    bgGrad.addColorStop(0.55, "#172554");
    bgGrad.addColorStop(1, "#1e1b4b");
    c.fillStyle = bgGrad;
    c.fillRect(0, 0, W, H);

    // Subtle diagonal stripes
    c.strokeStyle = "rgba(255,255,255,0.03)";
    c.lineWidth = 24;
    for (let x = -H; x < W + H; x += 72) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + H * 0.65, H);
      c.stroke();
    }

    // Outer gold border
    c.strokeStyle = "rgba(251, 191, 36, 0.45)";
    c.lineWidth = 4;
    roundRectPath(c, 16, 16, W - 32, H - 32, 28);
    c.stroke();

    // Top meta
    c.fillStyle = "#94a3b8";
    c.font = "700 20px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.textAlign = "left";
    c.fillText("하꼬에서 100만 여캠까지", 48, 62);
    c.textAlign = "right";
    c.fillText(`${startYr}–${endYr}`, W - 48, 62);

    // Left hero
    c.textAlign = "left";
    c.fillStyle = "#fbbf24";
    c.font = "900 72px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText(String(g.peakOvr), 48, 175);
    c.fillStyle = "#cbd5e1";
    c.font = "800 18px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText("PEAK OVR", 48, 204);
    c.fillStyle = "#f8fafc";
    c.font = "900 28px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText(conceptShort, 48, 248);
    c.fillStyle = "#94a3b8";
    c.font = "700 18px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText("SOOP KR", 48, 276);
    c.fillStyle = "#fde047";
    c.font = "800 22px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText(`${grade}등급`, 48, 308);

    // Right hero
    c.textAlign = "right";
    c.fillStyle = "#fbbf24";
    c.font = "900 72px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText(String(g.awards), W - 48, 175);
    c.fillStyle = "#cbd5e1";
    c.font = "800 18px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText("SOOP AWARDS", W - 48, 204);

    // Center avatar frame
    const avSize = 216;
    const avX = (W - avSize) / 2;
    const avY = 104;
    roundRectPath(c, avX, avY, avSize, avSize, 30);
    c.fillStyle = "#ffffff";
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = "#fbbf24";
    c.stroke();

    const finishAndDownload = () => {
      // Name & subtitle
      c.textAlign = "center";
      c.fillStyle = "#ffffff";
      c.font = "900 40px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText(g.name, W / 2, 376);
      c.fillStyle = "#cbd5e1";
      c.font = "600 20px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText(`${g.turnsPlayed}시즌 · ${crewEntries.length}개 단계 · ${g.age}세 은퇴`, W / 2, 412);

      // Trophies
      c.font = "28px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
      c.fillText(trophyIcons.slice(0, 12).join(" "), W / 2, 464);

      // Divider
      c.strokeStyle = "rgba(255,255,255,0.14)";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(48, 496);
      c.lineTo(W - 48, 496);
      c.stroke();

      // 6 stats grid (3x2)
      const statItems = [
        [String(g.turnsPlayed), "방송 시즌"],
        [g.balloons.toLocaleString(), "누적 별풍선"],
        [g.peakViewers.toLocaleString(), "최고 시청자"],
        [score.toLocaleString(), "커리어 점수"],
        [`${rankNum}위`, "명예의 전당"],
        [String(statTotal), "최종 총스탯"],
      ];
      statItems.forEach(([val, lbl], idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = 160 + col * 240;
        const cy = 562 + row * 104;
        c.fillStyle = "#ffffff";
        c.font = "900 34px 'Pretendard', 'Noto Sans KR', sans-serif";
        c.fillText(val, cx, cy);
        c.fillStyle = "#94a3b8";
        c.font = "700 17px 'Pretendard', 'Noto Sans KR', sans-serif";
        c.fillText(lbl, cx, cy + 30);
      });

      // Divider 2
      c.beginPath();
      c.moveTo(48, 738);
      c.lineTo(W - 48, 738);
      c.stroke();

      // Gold pills
      const pills = [`대상 ${g.awards}`, `총스탯 ${statTotal}`, tier];
      c.font = "800 18px 'Pretendard', 'Noto Sans KR', sans-serif";
      const pillWidths = pills.map((t) => c.measureText(t).width + 34);
      const totalPW = pillWidths.reduce((a, b) => a + b, 0) + (pills.length - 1) * 14;
      let px = (W - totalPW) / 2;
      pills.forEach((t, i) => {
        const pw = pillWidths[i];
        roundRectPath(c, px, 766, pw, 42, 21);
        c.fillStyle = "rgba(251, 191, 36, 0.14)";
        c.fill();
        c.strokeStyle = "rgba(251, 191, 36, 0.65)";
        c.lineWidth = 2;
        c.stroke();
        c.fillStyle = "#fde68a";
        c.fillText(t, px + pw / 2, 793);
        px += pw + 14;
      });

      // Crew circles
      const cw = 110;
      const totalCW = crewEntries.length * cw;
      let cx0 = (W - totalCW) / 2 + cw / 2;
      crewEntries.forEach(([cName, cnt]) => {
        c.beginPath();
        c.arc(cx0, 876, 30, 0, Math.PI * 2);
        c.fillStyle = "rgba(255,255,255,0.08)";
        c.fill();
        c.strokeStyle = "rgba(255,255,255,0.22)";
        c.lineWidth = 2;
        c.stroke();
        c.font = "28px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
        c.fillStyle = "#ffffff";
        c.fillText(crewIconMap[cName] || "🎤", cx0, 886);
        c.font = "700 16px 'Pretendard', 'Noto Sans KR', sans-serif";
        c.fillStyle = "#cbd5e1";
        c.fillText(`${cnt}시즌`, cx0, 932);
        cx0 += cw;
      });

      // Footer
      c.fillStyle = "#64748b";
      c.font = "700 17px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText("체온 공홈 · 여캠 키우기", W / 2, 998);

      const link = document.createElement("a");
      link.download = `${g.name || "여캠"}_커리어카드.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    };

    const svgMarkup = renderAvatarSvg(g.avatarId);
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      c.save();
      roundRectPath(c, avX + 6, avY + 6, avSize - 12, avSize - 12, 24);
      c.clip();
      c.drawImage(img, avX + 6, avY + 6, avSize - 12, avSize - 12);
      c.restore();
      URL.revokeObjectURL(url);
      finishAndDownload();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      finishAndDownload();
    };
    img.src = url;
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
        <div style="display:flex; align-items:center; gap:10px">
          <div class="streamer-play-avatar">${renderAvatarSvg(game.avatarId)}</div>
          <div>
            <strong style="font-size:1.1rem">🎤 ${game.name} (${game.age}세)</strong>
            <span class="badge-pink" style="margin-left:6px">${tier}</span>
          </div>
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
        ...(game.balloons >= 3000000 ? ["🎈", "🎈"] : game.balloons >= 1000000 ? ["🎈"] : []),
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
        "온나인": "🏢",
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
            ${renderAvatarSvg(game.avatarId)}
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
      const btnRow = document.createElement("div");
      btnRow.className = "row-between mt-12";
      btnRow.style.gap = "8px";
      btnRow.style.flexWrap = "wrap";

      const saveImgBtn = document.createElement("button");
      saveImgBtn.type = "button";
      saveImgBtn.className = "btn btn-outline btn-sm";
      saveImgBtn.style.background = "rgba(255,255,255,0.12)";
      saveImgBtn.style.color = "#fef3c7";
      saveImgBtn.style.borderColor = "#f59e0b";
      saveImgBtn.textContent = "📸 결과 카드 이미지 저장";
      saveImgBtn.addEventListener("click", () => {
        downloadCareerCardImage({
          game,
          grade,
          startYr,
          endYr,
          conceptShort,
          rankNum,
          statTotal,
          trophyIcons,
          crewEntries,
          crewIconMap,
          tier,
          score,
        });
      });

      const replayBtn = document.createElement("button");
      replayBtn.type = "button";
      replayBtn.className = "btn btn-pink btn-sm";
      replayBtn.textContent = "🔄 새로운 인생 시작 (회귀)";
      replayBtn.addEventListener("click", () => {
        game = null;
        renderStage();
      });

      btnRow.appendChild(saveImgBtn);
      btnRow.appendChild(replayBtn);
      resCard.appendChild(btnRow);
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
    } else if (game.pendingUpgrade) {
      const upgBox = document.createElement("div");
      upgBox.className = "streamer-event-box mt-12";
      upgBox.innerHTML = `<h4>💉 성형 & 비주얼 업그레이드</h4><p class="small">보유 별풍선을 사용해 비주얼과 시청자 유입을 한 단계 끌어올립니다. (현재 보유: 🎈 ${game.balloons.toLocaleString()}개)</p>`;
      const chWrap = document.createElement("div");
      chWrap.className = "form-stack mt-12";
      UPGRADES.forEach((u, idx) => {
        const canAfford = game.balloons >= u.cost;
        const b = document.createElement("button");
        b.type = "button";
        b.className = idx === 0 ? "btn btn-pink btn-sm" : "btn btn-outline btn-sm";
        b.disabled = !canAfford;
        b.textContent = canAfford ? u.label : `${u.label} · 별풍선 부족`;
        b.addEventListener("click", () => advanceTurn("upgrade", u));
        chWrap.appendChild(b);
      });
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "btn btn-outline btn-sm";
      backBtn.textContent = "↩️ 돌아가기";
      backBtn.addEventListener("click", () => {
        game.pendingUpgrade = false;
        renderStage();
      });
      chWrap.appendChild(backBtn);
      upgBox.appendChild(chWrap);
      playEl.appendChild(upgBox);
    } else {
      const actWrap = document.createElement("div");
      actWrap.className = "streamer-actions mt-12";
      const acts = [
        { id: "dance", label: "💃 시그니처 댄스 연습", cls: "btn btn-pink btn-sm" },
        { id: "talk", label: "💬 소통/노가리 방송", cls: "btn btn-pink btn-sm" },
        { id: "charm", label: "✨ 캠 & 비주얼 관리", cls: "btn btn-outline btn-sm" },
        { id: "upgrade", label: "💉 성형 & 비주얼 업그레이드", cls: "btn btn-outline btn-sm" },
        { id: "collab", label: "🤝 대형 크루 합방 도전", cls: "btn btn-challenge btn-sm" },
        { id: "rest", label: "🛌 휴방 & 멘탈 케어", cls: "btn btn-outline btn-sm" },
      ];
      acts.forEach((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = a.cls;
        b.textContent = a.label;
        b.addEventListener("click", () => {
          if (a.id === "upgrade") {
            game.pendingUpgrade = true;
            renderStage();
            return;
          }
          advanceTurn(a.id);
        });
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
      const avatarGrid = document.getElementById("streamer-avatar-grid");
      const avatarPreview = document.getElementById("streamer-avatar-preview");
      const avatarLabel = document.getElementById("streamer-avatar-label");
      const avatarDesc = document.getElementById("streamer-avatar-desc");
      function updateAvatarPreview() {
        const preset = AVATARS.find((a) => a.id === selectedAvatarId) || AVATARS[0];
        if (avatarPreview) avatarPreview.innerHTML = buildFemaleAvatarSvg(preset);
        if (avatarLabel) avatarLabel.textContent = preset.name;
        if (avatarDesc) avatarDesc.textContent = preset.desc;
      }
      if (avatarGrid) {
        avatarGrid.innerHTML = "";
        AVATARS.forEach((av) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `streamer-avatar-opt${av.id === selectedAvatarId ? " active" : ""}`;
          btn.title = av.name;
          btn.innerHTML = buildFemaleAvatarSvg(av);
          btn.addEventListener("click", () => {
            selectedAvatarId = av.id;
            Array.from(avatarGrid.children).forEach((elBtn) => elBtn.classList.remove("active"));
            btn.classList.add("active");
            updateAvatarPreview();
          });
          avatarGrid.appendChild(btn);
        });
        updateAvatarPreview();
      }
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
