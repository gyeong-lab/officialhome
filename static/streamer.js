(() => {
  const TURNS_PER_YEAR = 2; // 상반기 / 하반기
  const LAST_CFG_KEY = "chaeon_streamer_last_cfg_v1";

  const CONCEPTS = [
    {
      id: "dance",
      label: "💃 시그니처 댄스형",
      desc: "화려한 리액션과 퍼포먼스로 별풍선 수익을 극대화하는 스타일",
      tags: ["리액션 +8", "별풍선 보너스"],
      base: { dance: 52, talk: 40, charm: 48, gameSkill: 40 },
    },
    {
      id: "talk",
      label: "💬 소통 여왕형",
      desc: "재치 있는 입담과 드립으로 시청자 유입과 고정 팬을 모으는 스타일",
      tags: ["입담 +8", "시청자 보너스"],
      base: { dance: 40, talk: 52, charm: 48, gameSkill: 40 },
    },
    {
      id: "game",
      label: "🎮 예능·합방형",
      desc: "뛰어난 게임실력과 합방 케미로 대형 크루와 장기전을 노리는 스타일",
      tags: ["게임실력 +8", "합방 보너스"],
      base: { dance: 42, talk: 46, charm: 40, gameSkill: 56 },
    },
  ];

  const STAT_META = [
    { id: "dance", label: "리액션", icon: "💃", color: "#ec4899", max: 120 },
    { id: "talk", label: "입담", icon: "💬", color: "#8b5cf6", max: 120 },
    { id: "charm", label: "매력", icon: "✨", color: "#f59e0b", max: 120 },
    { id: "gameSkill", label: "게임실력", icon: "🎮", color: "#10b981", max: 120 },
  ];

  const UPGRADES = [
    {
      id: "petit",
      label: "✨ 피부과 & 쁘띠 시술 (🎈 50,000개)",
      cost: 50000,
      charm: 8,
      dance: 0,
      viewers: 140,
      msg: "피부과 & 쁘띠 시술 대성공! 캠빨이 미쳤습니다 (매력 +8, 시청자 +140명)",
    },
    {
      id: "surgery",
      label: "💖 눈·코 풀업그레이드 성형 (🎈 200,000개)",
      cost: 200000,
      charm: 18,
      dance: 2,
      viewers: 380,
      msg: "성형 대성공! 레전드 비주얼로 커뮤니티가 뒤집어졌습니다 (매력 +18, 시청자 +380명)",
    },
    {
      id: "remodel",
      label: "👑 풀페이스 여신 리모델링 (🎈 500,000개)",
      cost: 500000,
      charm: 32,
      dance: 6,
      viewers: 850,
      msg: "여신 강림! 풀페이스 리모델링으로 플랫폼 대표 미녀 등극 (매력 +32, 리액션 +6, 시청자 +850명)",
    },
  ];

  const SHOP_CATALOG = [
    { id: "ringlight", icon: "💡", name: "프로 링라이트 세트", stat: "charm", boost: 3, price: 3000000, desc: "매력 +3 상승" },
    { id: "mic", icon: "🎙️", name: "스튜디오 콘덴서 마이크", stat: "talk", boost: 3, price: 4500000, desc: "입담 +3 상승" },
    { id: "pc", icon: "🖥️", name: "커스텀 하이엔드 게이밍 PC", stat: "gameSkill", boost: 5, price: 7000000, desc: "게임실력 +5 상승" },
    { id: "camera", icon: "📷", name: "4K 미러리스 캠 세팅", stat: "charm", boost: 5, price: 15000000, desc: "매력 +5 상승" },
    { id: "bag", icon: "👜", name: "한정판 명품 미니백", stat: "charm", boost: 7, price: 32000000, desc: "매력 +7 상승" },
    { id: "studio", icon: "🪞", name: "방음 댄스 스튜디오", stat: "dance", boost: 7, price: 55000000, desc: "리액션 +7 상승" },
    { id: "car", icon: "🚙", name: "드림 오픈카", stat: "charm", boost: 10, price: 180000000, desc: "매력 +10 상승" },
    { id: "officetel", icon: "🏢", name: "강남 방송 오피스텔", stat: "gameSkill", boost: 12, price: 650000000, desc: "게임실력 +12 상승" },
    { id: "villa", icon: "🏝️", name: "한강뷰 펜트하우스", stat: "dance", boost: 14, price: 2500000000, desc: "리액션 +14 상승" },
  ];

  function buildSpeechChoices(contextLabel) {
    return [
      {
        label: "😊 평범하고 무난하게 소감 전하기 (성공 확률 95%)",
        fx: (g) => {
          if (Math.random() < 0.95) {
            g.viewers += 100;
            g.balloons += 80000;
            g.money += 80000 * 70;
            g.talk = clamp(g.talk + 2, 0, 120);
            g._lastChatKey = "speech_normal_ok";
            return `[성공] ${contextLabel} 무난한 소감으로 안정적인 호감을 얻었습니다! (입담 +2, 시청자 +100, +80,000개)`;
          }
          g._lastChatKey = "speech_normal_ok";
          return `[아쉬움] ${contextLabel} 소감이 살짝 밋밋해 큰 화제는 되지 못했습니다.`;
        },
      },
      {
        label: "🙇‍♀️ 겸손하게 모든 공을 팬들에게 돌리기 (성공 확률 85%)",
        fx: (g) => {
          if (Math.random() < 0.85) {
            g.viewers += 180;
            g.balloons += 150000;
            g.money += 150000 * 70;
            g.charm = clamp(g.charm + 4, 0, 120);
            g._lastChatKey = "speech_humble_ok";
            return `[성공] ${contextLabel} 진심 어린 겸손함으로 팬심이 단단해졌습니다! (매력 +4, 시청자 +180, +150,000개)`;
          }
          g.viewers = Math.max(20, g.viewers - 30);
          g._lastChatKey = "speech_humble_fail";
          return `[실패] 너무 과한 겸손에 가식 논란이 살짝 일었습니다 (시청자 -30)`;
        },
      },
      {
        label: "💃 즉흥 시그니처 리액션 세리머니 선보이기 (성공 확률 65%)",
        fx: (g) => {
          if (Math.random() < 0.65) {
            g.viewers += 280;
            g.balloons += 380000;
            g.money += 380000 * 70;
            g.dance = clamp(g.dance + 6, 0, 120);
            g._lastChatKey = "speech_dance_ok";
            return `[대성공] ${contextLabel} 즉흥 세리머니 클립 떡상!! (리액션 +6, 시청자 +280, +380,000개)`;
          }
          g.viewers = Math.max(20, g.viewers - 80);
          g._lastChatKey = "speech_dance_fail";
          return `[실패] 세리머니 도중 스텝이 꼬여 민망해졌습니다 (시청자 -80)`;
        },
      },
      {
        label: '🔥 도발적으로 "내가 플랫폼 원탑!" 선언하기 (성공 확률 45%)',
        fx: (g) => {
          if (Math.random() < 0.45) {
            g.viewers += 550;
            g.balloons += 650000;
            g.money += 650000 * 70;
            g.charm = clamp(g.charm + 7, 0, 120);
            g.talk = clamp(g.talk + 6, 0, 120);
            g._lastChatKey = "speech_provoke_ok";
            return `[대박] ${contextLabel} 압도적 카리스마 선언에 커뮤 올킬!! (매력 +7, 입담 +6, 시청자 +550, +650,000개)`;
          }
          g.viewers = Math.max(20, g.viewers - 220);
          g.charm = clamp(g.charm - 4, 15, 120);
          g._lastChatKey = "speech_provoke_fail";
          return `[역풍] 과도한 자신감에 타 팬덤 반발이 거셉니다 (시청자 -220, 매력 -4)`;
        },
      },
      {
        label: "😈 역대급 폭탄 발언 던지기 · 하이리스크 하이리턴 (성공 확률 25%)",
        fx: (g) => {
          if (Math.random() < 0.25) {
            g.viewers += 1100;
            g.balloons += 1300000;
            g.money += 1300000 * 70;
            g.dance = clamp(g.dance + 5, 0, 120);
            g.talk = clamp(g.talk + 5, 0, 120);
            g.charm = clamp(g.charm + 5, 0, 120);
            g.gameSkill = clamp(g.gameSkill + 5, 0, 120);
            g._lastChatKey = "speech_bomb_ok";
            return `[전설 등극!!] ${contextLabel} 역대급 사이다 어록으로 플랫폼을 찢었습니다!! (전 스탯 +5, 시청자 +1,100, +1,300,000개)`;
          }
          g.viewers = Math.max(20, g.viewers - 380);
          g.charm = clamp(g.charm - 6, 15, 120);
          g.talk = clamp(g.talk - 4, 15, 120);
          g._lastChatKey = "speech_bomb_fail";
          return `[대형 논란] 선 넘은 폭탄 발언으로 커뮤니티가 불탔습니다 (시청자 -380, 매력 -6, 입담 -4)`;
        },
      },
    ];
  }

  const EVENTS = [
    {
      title: "🎬 숏츠/클립 알고리즘 떡상!",
      desc: "어제 춘 시그니처 댄스 클립이 알고리즘을 타기 시작했습니다!",
      choices: [
        { label: "🔥 바로 후속 릴스/쇼츠 3연타 올리기", fx: (g) => { g.viewers += Math.round(180 + g.charm * 4); g.balloons += 140000; g.money += 140000 * 70; return "알고리즘 연타 성공! 신규 유입이 폭발했습니다 (+시청자, +140,000개)"; } },
        { label: "💬 생방에서 팬들과 함께 리액션 보기", fx: (g) => { g.viewers += Math.round(110 + g.talk * 3); g.talk += 4; return "따뜻한 소통으로 팬심이 단단해졌습니다 (입담 +4)"; } },
      ],
    },
    {
      title: "🏢 온나인 크루 오디션 제의!",
      desc: "온나인에서 게스트 합방 겸 오디션 제의가 들어왔습니다.",
      choices: [
        { label: "💃 자신 있게 시그니처 풀세트로 승부", fx: (g) => {
          const ok = (g.dance + g.charm + Math.random() * 40) >= 65;
          if (ok) { g.viewers += 420; g.balloons += 320000; g.money += 320000 * 70; g.crew = "온나인"; return "대성공! 온나인 멤버들과 케미 폭발 (+시청자 420, +320,000개)!"; }
          g.dance += 5; return "긴장해서 살짝 삐끗했지만 좋은 경험을 쌓았습니다 (리액션 +5)";
        } },
        { label: "🗣️ 재치 있는 입담으로 분위기 잡기", fx: (g) => {
          g.viewers += 220; g.talk += 6; g.balloons += 120000; g.money += 120000 * 70; return "예능감으로 분량을 뽑아냈습니다! (입담 +6, +120,000개)";
        } },
      ],
    },
    {
      title: "💖 큰손 열혈팬 등장!",
      desc: "닉네임부터 심상치 않은 팬이 시그니처를 연속으로 쏘기 시작했습니다.",
      choices: [
        { label: "🎉 리액션 혼을 갈아 넣어 춤추기", fx: (g) => { const gain = (2500 + g.dance * 45) * 100; g.balloons += gain; g.money += gain * 70; g.dance += 3; return `역대급 텐션! 별풍선 +${gain.toLocaleString()}개 달성`; } },
        { label: "💌 진심 어린 영상 방셀 & 프사, 배너 만들기", fx: (g) => { g.balloons += 160000; g.money += 160000 * 70; g.viewers += 160; g.charm += 4; return "정성 가득 영상 방셀 & 프사·배너 선물로 장기 충성 열혈팬이 되었습니다! (+160,000개, 매력 +4)"; } },
      ],
    },
    {
      title: "😈 악플러 도배 & 억까 발생",
      desc: "방송 중 갑자기 어그로 채팅이 몰려와 분위기가 어수선해졌습니다.",
      choices: [
        { label: "🛡️ 매니저 블랙 처리 후 쿨하게 넘기기", fx: (g) => { g.talk += 3; return "의연한 대처에 팬들이 박수를 보냈습니다! (입담 +3)"; } },
        { label: "😤 참지 않고 사이다 일침 날리기", fx: (g) => { g.viewers += 140; g.talk += 5; return "사이다 클립이 화제가 됐습니다! (입담 +5, 시청자 +140)"; } },
      ],
    },
    {
      title: "📸 역조공 팬미팅 / 굿즈 제작",
      desc: "오랜 팬들을 위해 특별한 이벤트를 열자는 의견이 나왔습니다.",
      choices: [
        { label: "🎀 포토카드 & 굿즈 풀세트 제작", fx: (g) => { g.charm += 6; g.viewers += 210; g.balloons += 180000; g.money += 180000 * 70; return "팬들 만족도 200%! 단골 시청자가 크게 늘었습니다 (+180,000개)"; } },
        { label: "🍗 치킨 기프티콘 100마리 쏘기", fx: (g) => { g.gameSkill += 4; g.viewers += 260; return "통 큰 역조공으로 커뮤니티 민심 떡상! (+시청자 260, 게임실력 +4)"; } },
      ],
    },
    {
      title: "😤 방셀 누락 & 지각 항의 폭주!",
      desc: "밀린 영상 방셀이 누락됐다거나 너무 늦었다는 팬들의 항의 글이 올라왔습니다!",
      choices: [
        { label: "🎬 밤새서 밀린 방셀 풀영상 + 사과 공지 올리기", fx: (g) => { g.viewers += 160; g.charm += 4; return "진정성 있는 야근 방셀로 민심을 회복했습니다! (매력 +4, 시청자 +160)"; } },
        { label: "☕ 늦은 대신 사비로 커피 기프티콘 역조공하기", fx: (g) => { g.money = Math.max(0, g.money - 500000); g.viewers += 220; return "통 큰 커피 역조공으로 원성이 환호로 바뀌었습니다! (보유자금 -50만 원, 시청자 +220)"; } },
      ],
    },
    {
      title: "🎂 스트리머 생일 축하 방송!",
      desc: "오늘은 기다리던 생일! 축하 도네와 별풍선이 쏟아지는 가운데, 생일 소감을 어떻게 말할까요?",
      choices: buildSpeechChoices("생일 방송"),
    },
    {
      title: "🚨 커뮤 인기글 박제! 해명방송 긴급 편성",
      desc: "어디 커뮤니티에 어제 방송 장면이 왜곡돼서 인기글로 올라갔습니다! 빨리 입장을 밝혀야 해요.",
      choices: [
        { label: "🎙️ 풀영상 타임라인 까고 정면 돌파 해명방송 켜기", fx: (g) => { g.viewers += 300; g.talk += 6; return "팩트로 깔끔하게 종결! 오히려 신규 유입이 폭발했습니다 (입담 +6, 시청자 +300)"; } },
        { label: "🙇‍♀️ 진심 어린 사과문 + 매니저 공지로 쿨하게 정리하기", fx: (g) => { g.charm += 3; g.viewers += 120; return "빠른 대처로 논란이 훈훈하게 마무리됐습니다 (매력 +3, 시청자 +120)"; } },
      ],
    },
  ];

  function buildAnniversaryEvent(annivYear) {
    return {
      title: `🎉 데뷔 ${annivYear}주년 기념 방송!`,
      desc: `어느덧 방송 데뷔 ${annivYear}주년을 맞이했습니다! 팬들 앞에서 어떤 기념 소감을 남길까요?`,
      choices: buildSpeechChoices(`${annivYear}주년`),
    };
  }

  function buildMercenaryEvent() {
    const targetCrew = "온나인";
    return {
      title: `💃 ${targetCrew} 일일 용병(엑셀) 제안!`,
      desc: `소속 크루가 없는 사이, ${targetCrew}에서 하루만 용병으로 와서 엑셀 방송을 뛰어달라는 제안이 왔습니다!`,
      choices: [
        {
          label: "🔥 풀텐션 댄스 & 벌칙까지 다 받고 엑셀 정산 받기",
          fx: (g) => {
            const gain = (2800 + g.dance * 35) * 100;
            g.balloons += gain;
            g.money += gain * 70;
            g.viewers += 320;
            return `${targetCrew} 일일 용병 레전드 활약! 엑셀 정산 +${gain.toLocaleString()}개 (시청자 +320)`;
          },
        },
        {
          label: "💬 분위기 띄우는 서브 MC 역할로 쏠쏠히 챙기기",
          fx: (g) => {
            g.balloons += 150000;
            g.money += 150000 * 70;
            g.talk += 5;
            g.viewers += 180;
            return `${targetCrew} 용병 방송 무사 완료! (+150,000개, 입담 +5, 시청자 +180)`;
          },
        },
      ],
    };
  }

  function buildCrewOfferEvent() {
    const targetCrew = "온나인";
    return {
      title: `🏢 ${targetCrew} 정식 입사 제안!`,
      desc: `${targetCrew} 대표에게 정식 크루 멤버 영입 제안이 왔습니다! 입사 시 엑셀 직급전과 크루 합방에 고정 참여할 수 있습니다.`,
      choices: [
        {
          label: `🤝 ${targetCrew} 정식 입사 수락! (계약금 +200,000개 · 직급전 합류)`,
          fx: (g) => {
            g.crew = targetCrew;
            g.crewRank = "🎀 시녀";
            g.balloons += 200000;
            g.money += 200000 * 70;
            g.viewers += 350;
            return `${targetCrew} 정식 멤버 합류!! 계약금 +200,000개 및 시청자 +350명 유입!`;
          },
        },
        {
          label: "🙅‍♀️ 지금은 개인 방송에 집중하기 (입사 거절)",
          fx: (g) => {
            g.viewers += 60;
            return "제안을 정중히 거절하고 개인 방송 팬덤을 다졌습니다 (+시청자 60)";
          },
        },
      ],
    };
  }

  function calcCrewRank(g, seasonBal) {
    const power = seasonBal / 10000 + g.dance * 1.4 + g.charm * 1.3 + g.viewers * 0.08;
    if (power >= 950 && seasonBal >= 3500000 && g.viewers >= 2200) return "👑 여왕";
    if (power >= 620 && seasonBal >= 1800000) return "👸 공주";
    if (power >= 420) return "💎 귀족";
    if (power >= 280) return "🎀 시녀";
    if (power >= 170) return "🧹 하녀";
    return "🐷 개돼지";
  }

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

  function getAvatarUrl(avatarId) {
    const preset = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
    return `/static/images/avatars/${preset.id}.png?v=20261212`;
  }

  function buildFemaleAvatarSvg(preset) {
    const p = preset || AVATARS[0];
    return `<img src="/static/images/avatars/${p.id}.png?v=20261212" alt="${p.name}" style="width:100%;height:100%;object-fit:contain;display:block;image-rendering:auto;" />`;
  }

  function renderAvatarSvg(avatarId) {
    const preset = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
    return buildFemaleAvatarSvg(preset);
  }

  let ctx = null;
  let game = null;
  let wizardOpen = false;
  let wizStep = 1;
  let wizState = {
    avatarId: "av1",
    name: "체온",
    age: 20,
    crew: "개인 방송",
    conceptId: "dance",
    focusStats: ["dance", "charm"],
  };
  let bound = false;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function formatWon(won) {
    const v = Math.max(0, Math.round(won || 0));
    if (v >= 100000000) return `${(v / 100000000).toFixed(1)}억 원`;
    if (v >= 10000) return `${Math.round(v / 10000).toLocaleString()}만 원`;
    return `${v.toLocaleString()}원`;
  }

  function pickShopItems(ownedItems = []) {
    const ownedIds = new Set((ownedItems || []).map((x) => x.id));
    const pool = SHOP_CATALOG.filter((x) => !ownedIds.has(x.id)).sort(() => Math.random() - 0.5);
    return pool.slice(0, 3).sort((a, b) => a.price - b.price);
  }

  function calcTier(g) {
    if ((g.grandAwards || 0) > 0) return "🏆 SOOP 대상";
    if (g.year >= 5 && (g.viewers >= 3500 || g.balloons >= 8000000)) return "🌟 SOOP 대상 후보";
    if (g.partnerStreamer || (g.year >= 5 && g.viewers >= 2500)) return "✨ 파트너 스트리머";
    if (g.bestStreamer || (g.year >= 4 && g.viewers >= 1200)) return "💎 베스트 스트리머";
    if (g.crew && g.crew !== "개인 방송") return `🏢 ${g.crew}`;
    if (g.viewers >= 120 || g.balloons >= 120000) return "🌱 루키 스트리머";
    return "📦 방구석 하꼬";
  }

  function calcScore(g) {
    const viewerPts = Math.round((g.peakViewers || 0) * 3);
    const balloonPts = Math.round((g.balloons || 0) * 0.002);
    const awardPts =
      (g.rookieAward ? 2000 : 0) +
      (g.bestStreamer ? 3000 : 0) +
      (g.partnerStreamer ? 5000 : 0) +
      (g.grandAwards || 0) * 8000;
    const rankPts = g.rankPoints || 0;
    return viewerPts + balloonPts + awardPts + rankPts;
  }

  function calcGrade(score) {
    if (score >= 32000) return "S+";
    if (score >= 22000) return "S";
    if (score >= 13000) return "A";
    if (score >= 6000) return "B";
    return "C";
  }

  function calcOvr(g) {
    return Math.min(99, Math.max(30, Math.round(((g.dance || 0) + (g.talk || 0) + (g.charm || 0) + (g.gameSkill || 0)) / 4)));
  }

  function startNewCareerFromWizard() {
    const name = (wizState.name || "").trim().slice(0, 20) || "체온";
    const cMeta = CONCEPTS.find((c) => c.id === wizState.conceptId) || CONCEPTS[0];
    try {
      localStorage.setItem(LAST_CFG_KEY, JSON.stringify({
        avatarId: wizState.avatarId,
        name,
        age: wizState.age,
        crew: wizState.crew,
        conceptId: cMeta.id,
        focusStats: wizState.focusStats,
      }));
    } catch (_) {}

    const initOvr = calcOvr({
      dance: cMeta.base.dance,
      talk: cMeta.base.talk,
      charm: cMeta.base.charm,
      gameSkill: cMeta.base.gameSkill,
    });

    game = {
      name,
      avatarId: wizState.avatarId,
      conceptId: cMeta.id,
      conceptLabel: cMeta.label,
      focusStats: [...wizState.focusStats],
      year: 1,
      half: 1,
      age: Number(wizState.age) || 20,
      dance: cMeta.base.dance,
      talk: cMeta.base.talk,
      charm: cMeta.base.charm,
      gameSkill: cMeta.base.gameSkill,
      viewers: 18,
      peakViewers: 18,
      peakOvr: initOvr,
      prevSeasonOvr: initOvr,
      ovrDelta: 0,
      peakOvrYear: new Date().getFullYear(),
      balloons: 0,
      money: 0,
      awards: 0,
      viralCount: 0,
      sponsorCount: 0,
      turnsPlayed: 0,
      crew: wizState.crew || "개인 방송",
      crewRank: "",
      queenCount: 0,
      grandAwards: 0,
      rankPoints: 0,
      rookieAward: false,
      bestStreamer: false,
      partnerStreamer: false,
      crewSeasons: { [wizState.crew || "개인 방송"]: 1 },
      trophies: [],
      awardRecords: [],
      seasonHistory: [],
      shopItems: pickShopItems(),
      shopBoughtThisSeason: false,
      ownedItems: [],
      showShopModal: false,
      showFocusModal: false,
      seasonSummary: null,
      activeTab: "home",
      yearStartSnapshot: {
        ovr: initOvr,
        dance: cMeta.base.dance,
        talk: cMeta.base.talk,
        charm: cMeta.base.charm,
        gameSkill: cMeta.base.gameSkill,
        balloons: 0,
        money: 0,
        awards: 0,
        grandAwards: 0,
      },
      turnBalloons: 0,
      turnBadges: [],
      pendingEvent: null,
      pendingBroadcast: false,
      pendingUpgrade: false,
      pendingCrewMove: false,
      lastEventFeedback: "",
      upgradeCount: 0,
      finished: false,
      resultSaved: null,
      chatFeed: [
        { badge: "열혈팬", user: "체온지킴이", text: `와 ${name} 데뷔 방송 드디어 켰다!! 오늘부터 1일차 정착합니다 💖`, tag: "데뷔" },
        { badge: "구독자", user: "별풍선장인", text: "캠 각도랑 비주얼 미쳤네 ㄷㄷ 바로 즐찾 누르고 갑니다", tag: "데뷔" },
        { badge: "시청자", user: "유동123", text: "여캠 신입 맞음?? 텐션 벌써 프로급인데 ㅋㅋㅋ", tag: "데뷔" },
      ],
      logs: [`🎬 ${Number(wizState.age) || 20}세 신입 스트리머 '${name}' (${cMeta.label}) 방송 데뷔!`],
    };
    wizardOpen = false;
    renderStage();
  }

  const CHAT_NICKS = [
    "체온업", "별풍선장인", "방셀대기중", "온나인팬", "새벽감성", "실버단",
    "도네폭격기", "클립장인", "리액션감별사", "고정닉", "여캠감별사", "밤샘시청자",
    "치킨기부천사", "유동77", "팬닉단단", "별풍쏘는곰", "알고리즘유입", "오늘도출석",
    "닉변장인", "하꼬수호단", "초코우유", "밤하늘별", "캠빨인정", "단골손님"
  ];
  const MANAGER_NICKS = ["매니저_서아", "총괄매니저", "매니저_민수", "채팅관리자"];
  const CHAT_BADGES = [
    { name: "열혈팬", color: "#ec4899" },
    { name: "구독자", color: "#2563eb" },
    { name: "시청자", color: "#64748b" },
  ];
  const MANAGER_BADGE = { name: "매니저", color: "#10b981" };
  const MANAGER_CHATS = {
    normal: [
      { text: "방제 및 공지 수정했습니다! 다들 매너 채팅 부탁드려요~", s: "neu" },
      { text: "잠시 후 시그니처 타임 시작합니다! 📌", s: "neu" },
      { text: "방셀·팬닉 문의는 쪽지로 남겨주세요~", s: "neu" },
      { text: "도배 및 분란 조장 채팅은 제재합니다 🛡️", s: "neu" },
    ],
    alert: [
      { text: "어그로·도배 채팅은 바로 블랙 처리 중입니다 🛡️", s: "neu" },
      { text: "잠시 채팅창 얼리고 공지 정리하겠습니다! 매너 지켜주세요", s: "neu" },
      { text: "허위사실 유포 및 뇌절 채팅 즉시 강퇴합니다 ⚠️", s: "neu" },
    ],
  };

  function pushChatReaction(kind) {
    if (!game) return;
    const pool = {
      dance: [
        { text: "ㄷㄷ 방금 시그니처 댄스 폼 미쳤다;; 클립 바로 땄음", s: "pos" },
        { text: "리액션 퀄리티 보소 ㅋㅋㅋ 풍선 안 쏠 수가 없네 🎈", s: "pos" },
        { text: "ㅋㅋㅋㅋㅋㅋㅋㅋㅋ", s: "neu" },
        { text: "고라니다 고라니 ㅋㅋㅋ", s: "neu" },
      ],
      talk: [
        { text: "입담 미쳤다 ㅋㅋㅋ 오늘 노가리 레전드네 시간 순삭", s: "pos" },
        { text: "드립력 무슨 일이야 ㅋㅋㅋㅋ 채팅창 다 뒤집어졌네", s: "pos" },
        { text: "ㅋㅋㅋㅋㅋㅋㅋㅋㅋ", s: "neu" },
        { text: "고라니다 고라니 ㅋㅋ 아 개웃기네", s: "neu" },
      ],
      charm: [
        { text: "오늘 캠빨 실화냐;; 조명 바꾼 거 신의 한 수", s: "pos" },
        { text: "와 비주얼 물올랐다 진짜 아이돌인 줄 ㄷㄷ", s: "pos" },
        { text: "방셀 언제 오나요 ㅎㅎ", s: "neu" },
      ],
      collab: [
        { text: "대형 합방 케미 미쳤다 ㅋㅋㅋㅋ 분량 다 챙기네", s: "pos" },
        { text: "합방 텐션 개웃기네 ㅋㅋㅋㅋ 클립 각이다", s: "neu" },
        { text: "고라니다 고라니 ㅋㅋㅋ", s: "neu" },
      ],
      game: [
        { text: "와 피지컬 미쳤다 ㄷㄷ 티어 바로 떡상하겠는데??", s: "pos" },
        { text: "솔랭 캐리력 실화냐 ㅋㅋㅋ 게임 방송도 개재밌네 🎮", s: "pos" },
        { text: "아 님아 ㅋㅋㅋㅋㅋㅋㅋ", s: "neu" },
      ],
      upgrade: [
        { text: "헐 비주얼 업그레이드 실화?? 분위기 확 달라져서 더 예뻐짐 ㄷㄷ", s: "pos" },
        { text: "와 오늘 방송 켜자마자 미모 레전드 찍었네 👑", s: "pos" },
      ],
      event: [
        { text: "오늘 방송 레전드네 ㅋㅋㅋ", s: "pos" },
        { text: "ㅋㅋㅋㅋㅋㅋㅋㅋㅋ", s: "neu" },
        { text: "고라니다 고라니 ㅋㅋㅋ", s: "neu" },
        { text: "도파민 풀충전 ㅋㅋ 오늘 텐션 미쳤네", s: "neu" },
      ],
      shop: [
        "플렉스 미쳤다 ㄷㄷ 역시 잘 나가는 여캠은 다르네",
        "장비 업그레이드 하니까 화질이랑 분위기 바로 사네 ✨",
      ],
      award: [
        "와 수상 축하해요!! 🎉 역시 갓캠이네 ㄷㄷ",
        "드디어 달았구나 ㅠㅠ 지금까지 방송 본 보람이 있다 💖",
      ],
      speech_normal_ok: [
        { text: "무난하게 소감 잘 말했네 ㅎㅎ 깔끔하다", s: "neu" },
        { text: "안정감 있고 보기 좋다~ 앞으로도 화이팅!", s: "pos" },
      ],
      speech_humble_ok: [
        { text: "역시 겸손해~~ 팬들 챙기는 거 진짜 감동 ㅠㅠ", s: "pos" },
        { text: "공을 다 팬들한테 돌리는 거 봐 인성 갓이네 💖", s: "pos" },
        { text: "이렇게 겸손하니까 더 오래 응원하고 싶어진다 ❤️", s: "pos" },
      ],
      speech_humble_fail: [
        { text: "음.. 너무 겸손한 척하는 거 아님? ㅋ", s: "neg" },
        { text: "뭔가 살짝 어색한 멘트네 ㅋㅋ", s: "neu" },
      ],
      speech_dance_ok: [
        { text: "즉흥 세리머니 폼 미쳤다 ㄷㄷ 클립 바로 땄음!!", s: "pos" },
        { text: "와 리액션 진짜 찢었네 🎈🎈 오늘 레전드!", s: "pos" },
      ],
      speech_dance_fail: [
        { text: "아 스텝 꼬인 거 개웃기네 ㅋㅋㅋㅋ", s: "neg" },
        { text: "긴장했나 봐 살짝 민망한데 귀엽네 ㅋ", s: "neu" },
      ],
      speech_provoke_ok: [
        { text: "크으 내가 원탑 선언 ㄷㄷ 카리스마 미쳤다!!", s: "pos" },
        { text: "자신감 개멋있네 진짜 폼 오른 거 인정 🔥", s: "pos" },
      ],
      speech_provoke_fail: [
        { text: "어우 이건 좀 과한데;; 타 방 팬들 몰려오겠다", s: "neg" },
        { text: "거품 논란 뜨겠는데 ㅋㅋㅋ 멘트 조심해야 할 듯", s: "neg" },
      ],
      speech_bomb_ok: [
        { text: "와 사이다 어록 레전드 ㅋㅋㅋㅋ 커뮤 다 뒤집어졌다!!", s: "pos" },
        { text: "멘트 미쳤다 ㄷㄷ 오늘 플랫폼 찢었네 🔥🔥", s: "pos" },
      ],
      speech_bomb_fail: [
        { text: "아 선 넘었네;; 커뮤 지금 불타는 중 🔥", s: "neg" },
        { text: "해명방송 각이네 ㄷㄷ 채팅창 난리났다", s: "neg" },
      ],
      crew_transfer: [
        { text: "가지마~~ 나 버리고 떠나더니 꼴좋다! 거기서 개돼지 직급이나 달겠지 ㅋ", s: "neg" },
        { text: "새 크루 가서 👑 여왕 직급까지 떡상 가즈아!! 무조건 응원해 💖", s: "pos" },
        { text: "오 이적 오피셜 떴네 ㄷㄷ 새 크루 합방 케미 어떨지 궁금하다", s: "neu" },
      ],
      crew_graduate: [
        { text: "가지마~~ ㅠㅠ 크루 합방 보는 맛으로 봤는데 너무 아쉽다;;", s: "neg" },
        { text: "그동안 수고했어!! 개인 방송에서도 끝까지 응원할게 💖", s: "pos" },
        { text: "명예 졸업 깔끔하네 ㅎㅎ 이제 솔방 집중하나 보다", s: "neu" },
      ],
      crew_stay: [
        { text: "의리 미쳤다!! 역시 우리 크루 지킴이 💖", s: "pos" },
        { text: "남아줘서 고마워요 앞으로도 화이팅!", s: "pos" },
        { text: "재계약 했구나 이번 시즌 직급전도 기대됨", s: "neu" },
      ],
    }[kind] || [{ text: "오늘 방송도 꿀잼이었다 ㅋㅋㅋ 내일 또 보자!", s: "pos" }];

    const tag = `${game.year}년차 ${game.half === 1 ? "상" : "하"}`;
    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, kind.startsWith("crew_") ? 3 : 2);
    const usedNicks = new Set((game.chatFeed || []).slice(0, 6).map((x) => x.user));
    const pickUniqueNick = (list) => {
      const avail = list.filter((n) => !usedNicks.has(n));
      const src = avail.length ? avail : list;
      const chosen = src[Math.floor(Math.random() * src.length)];
      usedNicks.add(chosen);
      return chosen;
    };
    const added = [];
    picked.forEach((raw) => {
      const txt = typeof raw === "string" ? raw : raw.text;
      const sent = (typeof raw === "object" && raw.s) || (kind.includes("fail") ? "neg" : "pos");
      const b = CHAT_BADGES[Math.floor(Math.random() * CHAT_BADGES.length)];
      const nick = pickUniqueNick(CHAT_NICKS);
      const item = { badge: b.name, badgeColor: b.color, user: nick, text: txt, tag, sentiment: sent };
      game.chatFeed.unshift(item);
      added.push(item);
    });
    if (Math.random() < 0.35) {
      const isAlert = kind.includes("fail") || kind === "crew_leave" || kind === "protest";
      const mgrPool = isAlert ? MANAGER_CHATS.alert : MANAGER_CHATS.normal;
      const mgrMsg = mgrPool[Math.floor(Math.random() * mgrPool.length)];
      const mgrNick = pickUniqueNick(MANAGER_NICKS);
      const mgrItem = { badge: MANAGER_BADGE.name, badgeColor: MANAGER_BADGE.color, user: mgrNick, text: mgrMsg.text, tag, sentiment: mgrMsg.s };
      game.chatFeed.unshift(mgrItem);
      added.push(mgrItem);
    }
    if (game.chatFeed.length > 40) game.chatFeed.length = 40;
    return added;
  }

  function getSentimentStyle(c) {
    let s = c && c.sentiment;
    if (!s) {
      const t = (c && c.text) || "";
      if (/꼴좋|배신|가지마|실망|선 넘|논란|역풍|거품|어색|민망/.test(t)) s = "neg";
      else if (/축하|미쳤|최고|응원|감동|갓|떡상|수고|레전드|고마|화이팅|꿀잼/.test(t)) s = "pos";
      else s = "neu";
    }
    if (s === "pos") return { bg: "#f0fdf4", border: "#86efac", label: "긍정", labelBg: "#16a34a" };
    if (s === "neg") return { bg: "#fef2f2", border: "#fca5a5", label: "부정", labelBg: "#dc2626" };
    return { bg: "#f8fafc", border: "#cbd5e1", label: "일반", labelBg: "#64748b" };
  }

  function addLog(msg) {
    if (!game) return;
    game.logs.unshift(`[${game.year}년차 ${game.half === 1 ? "상" : "하"}반기] ${msg}`);
    if (game.logs.length > 40) game.logs.pop();
  }

  function focusBonus(statId, baseGain) {
    if (!game || !Array.isArray(game.focusStats)) return baseGain;
    return game.focusStats.includes(statId) ? Math.round(baseGain * 1.35) : baseGain;
  }

  function advanceTurn(actionId, upgradeMeta) {
    if (!game || game.finished || game.pendingEvent || game.seasonSummary) return;
    game.pendingBroadcast = false;

    const conceptMult = game.conceptId === "dance" ? 1.15 : 1.0;
    const talkMult = game.conceptId === "talk" ? 1.15 : 1.0;
    const gameMult = game.conceptId === "game" ? 1.15 : 1.0;

    const prevBalloons = game.balloons;
    game.turnBadges = [];

    if (actionId === "dance") {
      const gain = focusBonus("dance", Math.round((5 + Math.random() * 4) * conceptMult));
      const bal = Math.round((250 + game.dance * 28 + game.viewers * 1.4) * conceptMult * 100);
      game.dance = clamp(game.dance + gain, 0, 120);
      game.balloons += bal;
      game.money += bal * 70;
      game.viewers += Math.round(25 + game.charm * 0.9);
      addLog(`💃 시그니처 댄스 방송! 리액션 +${gain}, 별풍선 +${bal.toLocaleString()}개`);
      pushChatReaction("dance");
    } else if (actionId === "talk") {
      const gain = focusBonus("talk", Math.round((5 + Math.random() * 4) * talkMult));
      const vGain = Math.round((45 + game.talk * 1.8) * talkMult);
      const bal = Math.round((180 + game.talk * 16 + game.viewers * 0.9) * 100);
      game.talk = clamp(game.talk + gain, 0, 120);
      game.viewers += vGain;
      game.balloons += bal;
      game.money += bal * 70;
      addLog(`💬 소통 방송! 입담 +${gain}, 시청자 +${vGain}명, 별풍선 +${bal.toLocaleString()}개`);
      pushChatReaction("talk");
    } else if (actionId === "charm") {
      const gain = focusBonus("charm", Math.round(5 + Math.random() * 4));
      game.charm = clamp(game.charm + gain, 0, 120);
      game.viewers += Math.round(20 + game.charm * 0.8);
      addLog(`✨ 캠 세팅 & 비주얼 관리! 매력 +${gain}`);
      pushChatReaction("charm");
    } else if (actionId === "collab") {
      const chance = clamp(0.45 + (game.talk + game.charm + game.gameSkill) / 360 + (game.conceptId === "game" ? 0.12 : 0), 0.35, 0.9);
      if (Math.random() < chance) {
        const vGain = Math.round((140 + game.viewers * 0.18) * gameMult);
        const bal = Math.round((900 + game.dance * 20 + game.viewers * 1.6) * gameMult * 100);
        game.viewers += vGain;
        game.balloons += bal;
        game.money += bal * 70;
        addLog(`🤝 대형 합방 대성공! 시청자 +${vGain}명, 별풍선 +${bal.toLocaleString()}개!`);
      } else {
        game.talk = clamp(game.talk + 3, 0, 120);
        addLog("😅 합방에서 조금 묻혔지만 경험치를 얻었습니다 (입담 +3)");
      }
      pushChatReaction("collab");
    } else if (actionId === "game") {
      const gain = focusBonus("gameSkill", Math.round((6 + Math.random() * 4) * gameMult));
      const bal = Math.round((160 + game.gameSkill * 14 + game.viewers * 0.8) * gameMult * 100);
      game.gameSkill = clamp(game.gameSkill + gain, 0, 120);
      game.balloons += bal;
      game.money += bal * 70;
      game.viewers += Math.round(30 + game.gameSkill * 0.8);
      addLog(`🎮 솔랭 & 게임 실력 연마! 게임실력 +${gain}, 별풍선 +${bal.toLocaleString()}개`);
      pushChatReaction("game");
    } else if (actionId === "upgrade" && upgradeMeta) {
      if (game.balloons < upgradeMeta.cost) return;
      game.balloons -= upgradeMeta.cost;
      game.charm = clamp(game.charm + upgradeMeta.charm, 0, 120);
      game.dance = clamp(game.dance + upgradeMeta.dance, 0, 120);
      game.viewers += upgradeMeta.viewers;
      game.upgradeCount += 1;
      game.pendingUpgrade = false;
      addLog(`💉 ${upgradeMeta.msg}`);
      pushChatReaction("upgrade");
    }

    if (game.half === 2) {
      const calYear = new Date().getFullYear() + game.year - 1;
      if (game.year <= 3 && !game.rookieAward && (game.viewers >= 100 || game.balloons >= 250000)) {
        game.rookieAward = true;
        game.awards += 1;
        game.balloons += 150000;
        game.money += 150000 * 70;
        game.trophies.push("🌱");
        game.awardRecords.push({ name: "SOOP 연말 시상식 신인상", year: calYear });
        game.turnBadges.push("🌱 신인상");
        pushChatReaction("award");
      }
      if (game.year >= 4 && !game.bestStreamer && (game.viewers >= 1200 || game.balloons >= 2500000)) {
        game.bestStreamer = true;
        game.awards += 1;
        game.balloons += 250000;
        game.money += 250000 * 70;
        game.trophies.push("💎");
        game.awardRecords.push({ name: "SOOP 베스트 스트리머 선정", year: calYear });
        game.turnBadges.push("💎 베스트 스트리머");
        pushChatReaction("award");
      }
      if (game.year >= 5 && !game.partnerStreamer && (game.viewers >= 2500 || game.balloons >= 6000000)) {
        game.partnerStreamer = true;
        game.awards += 1;
        game.balloons += 400000;
        game.money += 400000 * 70;
        game.trophies.push("✨");
        game.awardRecords.push({ name: "SOOP 파트너 스트리머 선정", year: calYear });
        game.turnBadges.push("✨ 파트너 스트리머");
        pushChatReaction("award");
      }
      if (game.year >= 6 && calcOvr(game) >= 82 && game.viewers >= 4500 && game.balloons >= 12000000) {
        const scoreNow = calcScore(game);
        if (scoreNow >= 38000 && Math.random() < 0.20) {
          game.awards += 1;
          game.grandAwards += 1;
          game.balloons += 500000;
          game.money += 500000 * 70;
          game.trophies.push("🏆");
          game.awardRecords.push({ name: "SOOP 연말 시상식 대상/인기상", year: calYear });
          game.turnBadges.push("🏆 SOOP 대상");
          pushChatReaction("award");
        }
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

    const curCrew = game.crew || calcTier(game).replace(/^[^\s]+\s/, "");
    game.crewSeasons[curCrew] = (game.crewSeasons[curCrew] || 0) + 1;
    game.seasonHistory.push({
      label: `${calYearNow} · ${game.half === 1 ? "상" : "하"}`,
      age: game.age,
      crew: curCrew,
      viewers: game.viewers,
      balloons: gainedBalloons,
      ovr: curOvr,
      badges: [...game.turnBadges],
    });

    const noCrew = game.crew === "개인 방송" || game.crew === "신인 크루";
    if (game.half === 1) {
      if (noCrew && (game.viewers >= 120 || game.year >= 2) && Math.random() < 0.42) {
        game.pendingEvent = buildCrewOfferEvent();
      } else if (!noCrew && game.year >= 3 && Math.random() < 0.22) {
        const otherCrews = ["온나인", "메이저 크루", "스타즈 크루"].filter((c) => c !== game.crew);
        const nextCrew = otherCrews[Math.floor(Math.random() * otherCrews.length)] || "메이저 크루";
        game.pendingEvent = {
          title: `🔄 ${game.crew} 재계약 · 이적 시즌!`,
          desc: `현재 ${game.crew}에서 활동 중입니다. 타 크루 스카우트 제의도 들어왔는데, 앞으로의 진로를 선택할까요?`,
          choices: [
            {
              label: `🔄 ${nextCrew}로 전격 이적하기 (이적료 +180,000개)`,
              fx: (g) => {
                const old = g.crew;
                g.crew = nextCrew;
                g.crewRank = "🎀 시녀";
                g.balloons += 180000;
                g.money += 180000 * 70;
                g.viewers += 220;
                g._lastChatKey = "crew_transfer";
                return `${old} → ${nextCrew} 전격 이적! (+180,000개, 시청자 +220명)`;
              },
            },
            {
              label: `🎓 ${game.crew} 명예 졸업하고 개인 방송 복귀하기 (+150,000개)`,
              fx: (g) => {
                const old = g.crew;
                g.crew = "개인 방송";
                g.crewRank = "";
                g.balloons += 150000;
                g.money += 150000 * 70;
                g.viewers += 180;
                g._lastChatKey = "crew_graduate";
                return `${old} 명예 졸업! 개인 방송으로 홀로서기를 시작합니다 (+150,000개, 시청자 +180명)`;
              },
            },
            {
              label: `🤝 ${game.crew} 잔류하고 의리 지키기 (+100,000개)`,
              fx: (g) => {
                g.balloons += 100000;
                g.money += 100000 * 70;
                g.charm += 3;
                g._lastChatKey = "crew_stay";
                return `${game.crew} 잔류 결정! 팬들의 호감도가 상승했습니다 (+100,000개, 매력 +3)`;
              },
            },
          ],
        };
      } else if (game.year === 2 || game.year === 3 || (game.year >= 4 && Math.random() < 0.35)) {
        game.pendingEvent = buildAnniversaryEvent(game.year - 1);
      } else if (noCrew && Math.random() < 0.35) {
        game.pendingEvent = buildMercenaryEvent();
      } else if (Math.random() < 0.5) {
        game.pendingEvent = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      }
    } else if (noCrew && game.year >= 2 && Math.random() < 0.4) {
      game.pendingEvent = buildCrewOfferEvent();
    }

    if (game.half < TURNS_PER_YEAR) {
      game.half += 1;
    } else {
      // Year completed -> apply aging curve if age >= 28, check auto-retire, build Season Summary
      if (game.age >= 28) {
        const decay =
          game.age >= 39 ? 18 : game.age >= 37 ? 13 : game.age >= 35 ? 9 : game.age >= 31 ? 3 : 2;
        const randExtra = () => Math.floor(Math.random() * (game.age >= 35 ? 3 : 2));
        game.dance = clamp(game.dance - (decay + randExtra()), 20, 120);
        game.talk = clamp(game.talk - Math.max(1, (game.age >= 35 ? Math.round(decay * 0.8) : decay - 1) + randExtra()), 20, 120);
        game.charm = clamp(game.charm - (decay + randExtra()), 20, 120);
        game.gameSkill = clamp(game.gameSkill - (decay + randExtra()), 20, 120);
        if (game.age >= 32) {
          const viewerKeep = game.age >= 35
            ? Math.max(0.55, 0.86 - (game.age - 34) * 0.06)
            : Math.max(0.72, 0.96 - (game.age - 31) * 0.02);
          game.viewers = Math.max(20, Math.round(game.viewers * viewerKeep));
        }
        if (game.age >= 35) {
          addLog(`⏳ ${game.age}세 에이징 커브로 능력치가 크게 하락했습니다! (연간 -${decay}~${decay + 2})`);
        }
      }

      const snap = game.yearStartSnapshot;
      const newOvr = calcOvr(game);
      game.ovrDelta = newOvr - snap.ovr;
      game.prevSeasonOvr = snap.ovr;
      const finishedYear = game.year;
      const seasonBal = Math.max(0, game.balloons - snap.balloons);
      let yearCrewRank = "";
      if (game.crew && game.crew !== "개인 방송" && game.crew !== "신인 크루") {
        yearCrewRank = calcCrewRank(game, seasonBal);
        game.crewRank = yearCrewRank;
        const rankPtMap = { "👑 여왕": 4000, "👸 공주": 2000, "💎 귀족": 1000, "🎀 시녀": 400, "🧹 하녀": 150, "🐷 개돼지": 0 };
        game.rankPoints += rankPtMap[yearCrewRank] || 0;
        if (yearCrewRank === "👑 여왕") {
          game.queenCount += 1;
          game.trophies.push("👑");
          addLog(`👑 ${game.crew} 엑셀 직급전 [여왕] 등극!! (통산 여왕 ${game.queenCount}회)`);
        } else {
          addLog(`📋 ${game.crew} 엑셀 직급전 결과: [${yearCrewRank}] 달성!`);
        }
      }

      if ((game.age >= 28 && newOvr <= 36) || game.age >= 45) {
        game.autoRetiredReason =
          game.age >= 45
            ? "최고령(45세) 도달로 인한 명예 은퇴"
            : "세월의 흐름으로 능력치가 하락해 자동 은퇴";
        finishCareer();
        return;
      }

      game.seasonSummary = {
        year: finishedYear,
        prevOvr: snap.ovr,
        newOvr,
        ovrDelta: newOvr - snap.ovr,
        viewers: game.viewers,
        seasonBalloons: seasonBal,
        seasonMoney: Math.max(0, game.money - snap.money),
        danceDelta: game.dance - snap.dance,
        talkDelta: game.talk - snap.talk,
        charmDelta: game.charm - snap.charm,
        gameSkillDelta: game.gameSkill - snap.gameSkill,
        awardsGained: game.awards - snap.awards,
        grandAwardsGained: (game.grandAwards || 0) - (snap.grandAwards || 0),
        yearAwardsText: game.turnBadges.join(", "),
        crewRank: yearCrewRank,
      };

      // Queue milestone speech interview if won an award or reached 귀족/공주/여왕
      const milestones = [...game.turnBadges];
      if (["👑 여왕", "👸 공주", "💎 귀족"].includes(yearCrewRank)) {
        milestones.push(`${game.crew} ${yearCrewRank}`);
      }
      if (milestones.length > 0) {
        const label = milestones.join(" · ");
        game.pendingEvent = {
          title: `🎤 [${label}] 달성 소감 인터뷰!`,
          desc: `축하합니다! ${label} 달성을 기념해 시청자들과 커뮤니티에 어떤 한마디를 남길까요?`,
          choices: buildSpeechChoices(label),
        };
      }

      game.year += 1;
      game.half = 1;
      game.age += 1;
      game.shopItems = pickShopItems(game.ownedItems);
      game.shopBoughtThisSeason = false;
      game.yearStartSnapshot = {
        ovr: newOvr,
        dance: game.dance,
        talk: game.talk,
        charm: game.charm,
        gameSkill: game.gameSkill,
        balloons: game.balloons,
        money: game.money,
        awards: game.awards,
        grandAwards: game.grandAwards || 0,
      };
    }

    renderStage();
  }

  function resolveEvent(choiceIdx) {
    if (!game || !game.pendingEvent) return;
    const ch = game.pendingEvent.choices[choiceIdx];
    if (ch) {
      game._lastChatKey = "";
      const msg = ch.fx(game);
      const chatKey = game._lastChatKey || "event";
      game.peakViewers = Math.max(game.peakViewers, game.viewers);
      const curOvr = calcOvr(game);
      if (curOvr > game.peakOvr) {
        game.peakOvr = curOvr;
        game.peakOvrYear = new Date().getFullYear() + game.year - 1;
      }
      game.lastEventFeedback = msg;
      addLog(`⚡ ${game.pendingEvent.title} → ${msg}`);
      game.lastEventComments = pushChatReaction(chatKey) || [];
    }
    game.pendingEvent = null;
    renderStage();
  }

  function buyShopItem(itemId) {
    if (!game || game.shopBoughtThisSeason) return;
    const item = (game.shopItems || []).find((x) => x.id === itemId);
    if (!item || game.money < item.price || (game.ownedItems || []).some((x) => x.id === itemId)) return;
    game.money -= item.price;
    const maxVal = 120;
    game[item.stat] = clamp((game[item.stat] || 0) + item.boost, 0, maxVal);
    game.shopBoughtThisSeason = true;
    game.ownedItems.push(item);
    game.shopItems = (game.shopItems || []).filter((x) => x.id !== itemId);
    game.showShopModal = false;
    addLog(`🛍️ 상점 구매: ${item.icon} ${item.name} (${item.desc})`);
    pushChatReaction("shop");
    renderStage();
  }

  async function finishCareer() {
    if (!game || game.finished) return;
    game.finished = true;
    game.seasonSummary = null;
    game.showShopModal = false;
    game.showFocusModal = false;
    const score = calcScore(game);
    const grade = calcGrade(score);
    const finalTier = calcTier(game);
    const summary = `${game.yearsPlayed || game.year}년차 은퇴 · 최고 ${game.peakViewers.toLocaleString()}명 · 누적 ${game.balloons.toLocaleString()}개`;

    const user = ctx && ctx.getUser ? ctx.getUser() : null;
    if (!user) {
      game.saveError = "로그인한 상태로 은퇴를 완료해야 명예의 전당에 등록됩니다.";
    } else if (ctx && ctx.api) {
      try {
        const res = await ctx.api("/api/games/streamer/finish", {
          method: "POST",
          body: JSON.stringify({
            streamer_name: game.name,
            concept: game.conceptId,
            final_tier: finalTier,
            peak_viewers: Math.round(game.peakViewers || 0),
            total_balloons: Math.round(game.balloons || 0),
            awards_count: Math.round(game.awards || 0),
            years_played: Math.max(1, Math.min(100, Math.round(game.year || 1))),
            career_score: Math.round(score || 0),
            grade,
            summary_text: summary,
          }),
        });
        game.resultSaved = res;
        game.saveError = "";
        await refreshLeaderboard();
      } catch (err) {
        console.warn("streamer finish save error:", err);
        game.saveError = (err && err.message) ? `명예의 전당 등록 실패: ${err.message}` : "명예의 전당 등록에 실패했습니다.";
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

    c.strokeStyle = "rgba(255,255,255,0.03)";
    c.lineWidth = 24;
    for (let x = -H; x < W + H; x += 72) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + H * 0.65, H);
      c.stroke();
    }

    c.strokeStyle = "rgba(251, 191, 36, 0.45)";
    c.lineWidth = 4;
    roundRectPath(c, 16, 16, W - 32, H - 32, 28);
    c.stroke();

    c.fillStyle = "#94a3b8";
    c.font = "700 20px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.textAlign = "left";
    c.fillText("하꼬에서 100만 여캠까지", 48, 62);
    c.textAlign = "right";
    c.fillText(`${startYr}–${endYr}`, W - 48, 62);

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

    c.textAlign = "right";
    c.fillStyle = "#fbbf24";
    c.font = "900 72px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText(String(g.awards), W - 48, 175);
    c.fillStyle = "#cbd5e1";
    c.font = "800 18px 'Pretendard', 'Noto Sans KR', sans-serif";
    c.fillText("SOOP AWARDS", W - 48, 204);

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
      c.textAlign = "center";
      c.fillStyle = "#ffffff";
      c.font = "900 40px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText(g.name, W / 2, 376);
      c.fillStyle = "#cbd5e1";
      c.font = "600 20px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText(`${g.turnsPlayed}시즌 · ${crewEntries.length}개 단계 · ${g.age}세 은퇴`, W / 2, 412);

      c.font = "28px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
      c.fillText(trophyIcons.slice(0, 12).join(" "), W / 2, 464);

      c.strokeStyle = "rgba(255,255,255,0.14)";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(48, 496);
      c.lineTo(W - 48, 496);
      c.stroke();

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

      c.beginPath();
      c.moveTo(48, 738);
      c.lineTo(W - 48, 738);
      c.stroke();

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

      c.fillStyle = "#64748b";
      c.font = "700 17px 'Pretendard', 'Noto Sans KR', sans-serif";
      c.fillText("체온 공홈 · 여캠 키우기", W / 2, 998);

      const link = document.createElement("a");
      link.download = `${g.name || "여캠"}_커리어카드.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    };

    const img = new Image();
    img.onload = () => {
      c.save();
      roundRectPath(c, avX + 6, avY + 6, avSize - 12, avSize - 12, 24);
      c.clip();
      c.drawImage(img, avX + 6, avY + 6, avSize - 12, avSize - 12);
      c.restore();
      finishAndDownload();
    };
    img.onerror = () => {
      finishAndDownload();
    };
    img.src = getAvatarUrl(g.avatarId);
  }

  function renderWizard() {
    const wizEl = document.getElementById("streamer-wizard");
    if (!wizEl) return;
    wizEl.innerHTML = "";

    const card = document.createElement("div");
    card.className = "sk-wiz-card";

    const dots = [1, 2, 3, 4].map((s) => `<span class="sk-wiz-dot${wizStep === s ? " active" : ""}"></span>`).join("");
    const topBar = document.createElement("div");
    topBar.className = "sk-wiz-top";
    topBar.innerHTML = `
      <button type="button" class="btn btn-outline btn-sm" id="sk-wiz-back">←</button>
      <div class="sk-wiz-dots">${dots}</div>
      <button type="button" class="btn btn-outline btn-sm" id="sk-wiz-rand">${wizStep === 2 ? "랜덤" : `${wizStep}/4`}</button>
    `;
    card.appendChild(topBar);

    const body = document.createElement("div");

    if (wizStep === 1) {
      const preset = AVATARS.find((a) => a.id === wizState.avatarId) || AVATARS[0];
      body.innerHTML = `
        <div class="sk-wiz-sub">나의 여캠 인생을 시작해요</div>
        <div class="sk-wiz-title">스트리머의 모습을<br>골라 주세요</div>
        <div class="sk-wiz-panel">
          <div class="streamer-avatar-preview-row">
            <div class="streamer-avatar-preview" id="sk-wiz-av-prev">${buildFemaleAvatarSvg(preset)}</div>
            <div class="streamer-avatar-preview-meta">
              <strong id="sk-wiz-av-name">${preset.name}</strong>
              <span class="muted small" id="sk-wiz-av-desc">${preset.desc}</span>
            </div>
          </div>
          <div class="streamer-avatar-grid" id="sk-wiz-av-grid"></div>
        </div>
        <button type="button" class="sk-wiz-btn-primary" id="sk-wiz-next">이 아바타로 할게요</button>
      `;
      card.appendChild(body);
      wizEl.appendChild(card);

      const grid = card.querySelector("#sk-wiz-av-grid");
      AVATARS.forEach((av) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `streamer-avatar-opt${av.id === wizState.avatarId ? " active" : ""}`;
        b.innerHTML = buildFemaleAvatarSvg(av);
        b.addEventListener("click", () => {
          wizState.avatarId = av.id;
          renderWizard();
        });
        grid.appendChild(b);
      });
    } else if (wizStep === 2) {
      let lastCfg = null;
      try { lastCfg = JSON.parse(localStorage.getItem(LAST_CFG_KEY) || "null"); } catch (_) {}
      body.innerHTML = `
        <div class="sk-wiz-sub">20세, 방구석에서 시작해요</div>
        <div class="sk-wiz-title">어떤 여캠으로<br>살아볼까요?</div>
        ${lastCfg ? `
          <div class="sk-wiz-panel" style="margin-bottom:10px">
            <div class="row-between">
              <div><strong class="small">지난 설정 불러오기</strong><div class="muted small">${lastCfg.name} · ${lastCfg.age}세 · ${lastCfg.crew || "개인 방송"}</div></div>
              <button type="button" class="btn btn-outline btn-sm" id="sk-wiz-load-last">불러오기</button>
            </div>
          </div>` : ""}
        <div class="sk-wiz-panel">
          <label class="small" style="font-weight:800; color:#334155">닉네임
            <input type="text" id="sk-wiz-name" value="${wizState.name}" maxlength="20" placeholder="예: 체온" />
          </label>
          <div class="sk-wiz-row">
            <span class="small muted">데뷔 나이</span>
            <select id="sk-wiz-age" style="width:auto">
              ${[19, 20, 21, 22, 23].map((a) => `<option value="${a}" ${Number(wizState.age) === a ? "selected" : ""}>${a}세</option>`).join("")}
            </select>
          </div>
          <div class="sk-wiz-row">
            <span class="small muted">시작 소속</span>
            <strong class="small">🎤 개인 방송</strong>
          </div>
          <div class="sk-wiz-row">
            <span class="small muted">플랫폼</span>
            <strong class="small">KR · SOOP</strong>
          </div>
        </div>
        <button type="button" class="sk-wiz-btn-primary" id="sk-wiz-next">다음</button>
      `;
      card.appendChild(body);
      wizEl.appendChild(card);

      const loadBtn = card.querySelector("#sk-wiz-load-last");
      if (loadBtn && lastCfg) {
        loadBtn.addEventListener("click", () => {
          wizState = { ...wizState, ...lastCfg, crew: "개인 방송" };
          renderWizard();
        });
      }
    } else if (wizStep === 3) {
      body.innerHTML = `
        <div class="sk-wiz-sub">${wizState.name || "체온"} · SOOP 데뷔</div>
        <div class="sk-wiz-title">방송 스타일을<br>골라 주세요</div>
        <div class="form-stack" id="sk-wiz-styles"></div>
        <button type="button" class="sk-wiz-btn-primary" id="sk-wiz-next">이 스타일로 할게요</button>
      `;
      card.appendChild(body);
      wizEl.appendChild(card);

      const stWrap = card.querySelector("#sk-wiz-styles");
      CONCEPTS.forEach((c) => {
        const item = document.createElement("div");
        item.className = `sk-style-card${wizState.conceptId === c.id ? " active" : ""}`;
        item.innerHTML = `
          <div class="row-between">
            <strong>${c.label}</strong>
            <span>${wizState.conceptId === c.id ? "🔵" : "⚪"}</span>
          </div>
          <div class="muted small" style="margin-top:4px">${c.desc}</div>
          <div style="display:flex; gap:6px; margin-top:8px">
            ${c.tags.map((t) => `<span class="badge-pink">${t}</span>`).join("")}
          </div>
          <div class="mt-12">
            ${STAT_META.map((sm) => {
              const val = c.base[sm.id];
              const pct = Math.min(100, Math.round((val / sm.max) * 100));
              return `<div class="sk-style-bar-row"><span class="muted">${sm.label}</span><div class="sk-style-track"><div class="sk-style-fill" style="width:${pct}%"></div></div><strong>${val}</strong></div>`;
            }).join("")}
          </div>
        `;
        item.addEventListener("click", () => {
          wizState.conceptId = c.id;
          renderWizard();
        });
        stWrap.appendChild(item);
      });
    } else if (wizStep === 4) {
      const cMeta = CONCEPTS.find((c) => c.id === wizState.conceptId) || CONCEPTS[0];
      body.innerHTML = `
        <div class="sk-wiz-sub">${cMeta.label}</div>
        <div class="sk-wiz-title">집중해서 키울 능력치를<br>골라 주세요</div>
        <div class="muted small" style="margin-bottom:10px">최대 2개까지 고를 수 있어요. 고른 능력치가 훨씬 빨리 자라고, 커리어 중 바꿀 수 있어요.</div>
        <div class="form-stack" id="sk-wiz-focus"></div>
        <button type="button" class="sk-wiz-btn-primary" id="sk-wiz-next" ${wizState.focusStats.length === 0 ? "disabled" : ""}>여캠 데뷔하기</button>
      `;
      card.appendChild(body);
      wizEl.appendChild(card);

      const fWrap = card.querySelector("#sk-wiz-focus");
      STAT_META.forEach((sm) => {
        const active = wizState.focusStats.includes(sm.id);
        const row = document.createElement("button");
        row.type = "button";
        row.className = `sk-focus-row${active ? " active" : ""}`;
        row.innerHTML = `
          <span>${sm.icon} ${sm.label} <span class="muted small">(${cMeta.base[sm.id]})</span></span>
          <span class="sk-focus-check">${active ? "✓" : ""}</span>
        `;
        row.addEventListener("click", () => {
          if (active) {
            wizState.focusStats = wizState.focusStats.filter((x) => x !== sm.id);
          } else if (wizState.focusStats.length < 2) {
            wizState.focusStats = [...wizState.focusStats, sm.id];
          } else {
            wizState.focusStats = [wizState.focusStats[1], sm.id];
          }
          renderWizard();
        });
        fWrap.appendChild(row);
      });
    }

    const backBtn = card.querySelector("#sk-wiz-back");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        if (wizStep > 1) {
          wizStep -= 1;
          renderWizard();
        } else {
          wizardOpen = false;
          renderStage();
        }
      });
    }
    const randBtn = card.querySelector("#sk-wiz-rand");
    if (randBtn && wizStep === 2) {
      randBtn.addEventListener("click", () => {
        const names = ["체온", "하늘", "유리", "서연", "민지", "다현"];
        wizState.name = names[Math.floor(Math.random() * names.length)];
        wizState.age = 19 + Math.floor(Math.random() * 5);
        wizState.avatarId = AVATARS[Math.floor(Math.random() * AVATARS.length)].id;
        renderWizard();
      });
    }
    const nextBtn = card.querySelector("#sk-wiz-next");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (wizStep === 2) {
          const nIn = card.querySelector("#sk-wiz-name");
          const aIn = card.querySelector("#sk-wiz-age");
          if (nIn) wizState.name = nIn.value.trim() || "체온";
          if (aIn) wizState.age = Number(aIn.value) || 20;
          wizState.crew = "개인 방송";
        }
        if (wizStep < 4) {
          wizStep += 1;
          renderWizard();
        } else {
          startNewCareerFromWizard();
        }
      });
    }
  }

  function renderStage() {
    const setupEl = document.getElementById("streamer-setup");
    const wizEl = document.getElementById("streamer-wizard");
    const playEl = document.getElementById("streamer-play");
    if (!setupEl || !playEl) return;

    if (!game) {
      if (wizardOpen && wizEl) {
        setupEl.classList.add("hidden");
        wizEl.classList.remove("hidden");
        playEl.classList.add("hidden");
        renderWizard();
      } else {
        setupEl.classList.remove("hidden");
        if (wizEl) wizEl.classList.add("hidden");
        playEl.classList.add("hidden");
      }
      return;
    }

    setupEl.classList.add("hidden");
    if (wizEl) wizEl.classList.add("hidden");
    playEl.classList.remove("hidden");
    playEl.innerHTML = "";

    const tier = calcTier(game);
    const score = calcScore(game);
    const curOvr = calcOvr(game);

    // Final Retirement Dark-Gold Card
    if (game.finished) {
      const grade = calcGrade(score);
      const startYr = new Date().getFullYear();
      const endYr = startYr + game.year - 1;
      const conceptShort = game.conceptId === "dance" ? "DANCE" : game.conceptId === "talk" ? "TALK" : "GAME";
      const rankNum = game.resultSaved ? game.resultSaved.rank : "-";
      const statTotal = game.dance + game.talk + game.charm + game.gameSkill;

      const trophyIcons = [
        ...Array(game.grandAwards || 0).fill("🏆"),
        ...Array(game.queenCount || 0).fill("👑"),
        ...(game.rookieAward ? ["🌱"] : []),
        ...(game.bestStreamer ? ["💎"] : []),
        ...(game.partnerStreamer ? ["✨"] : []),
        ...(game.balloons >= 3000000 ? ["🎈", "🎈"] : game.balloons >= 1000000 ? ["🎈"] : []),
        "🎀",
      ].slice(0, 18);

      const crewEntries = Object.entries(game.crewSeasons || { "개인 방송": game.turnsPlayed || 1 }).slice(-5);
      const crewIconMap = {
        "방구석 하꼬": "📦",
        "루키 스트리머": "🌱",
        "파트너 BJ": "✨",
        "메이저 크루": "🏢",
        "온나인": "🏢",
        "블랙라벨 크루": "🖤",
        "로얄 엑셀": "👑",
        "스타즈 크루": "🌟",
        "베스트 BJ": "💎",
        "SOOP 대상 후보": "🌟",
        "SOOP 대상": "🏆",
      };

      const resCard = document.createElement("div");
      resCard.className = "streamer-kickru-card";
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
        ${game.saveError ? `<div style="margin-top:8px; font-size:.82rem; color:#fda4af; font-weight:600">※ ${game.saveError}</div>` : ""}
        <div class="sk-divider"></div>
        <div class="sk-pill-row">
          <span class="sk-gold-pill">수상·선정 ${game.awards}</span>
          ${game.partnerStreamer ? `<span class="sk-gold-pill">파트너 스트리머</span>` : game.bestStreamer ? `<span class="sk-gold-pill">베스트 스트리머</span>` : ""}
          ${game.rookieAward ? `<span class="sk-gold-pill">SOOP 신인상</span>` : ""}
          ${game.queenCount > 0 ? `<span class="sk-gold-pill">크루 여왕 ${game.queenCount}회</span>` : ""}
          <span class="sk-gold-pill">총스탯 ${statTotal}</span>
          <span class="sk-gold-pill">${tier}</span>
        </div>
        <div class="sk-crew-row">
          ${crewEntries
            .map(([cName, cnt]) => `<div class="sk-crew-item"><div class="sk-crew-circle">${crewIconMap[cName] || "🎤"}</div><div class="sk-crew-season">${cnt}시즌</div></div>`)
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
        downloadCareerCardImage({ game, grade, startYr, endYr, conceptShort, rankNum, statTotal, trophyIcons, crewEntries, crewIconMap, tier, score });
      });

      const replayBtn = document.createElement("button");
      replayBtn.type = "button";
      replayBtn.className = "btn btn-pink btn-sm";
      replayBtn.textContent = "🔄 새로운 인생 시작 (회귀)";
      replayBtn.addEventListener("click", () => {
        game = null;
        wizardOpen = false;
        renderStage();
      });

      btnRow.appendChild(saveImgBtn);
      btnRow.appendChild(replayBtn);
      resCard.appendChild(btnRow);
      playEl.appendChild(resCard);

      // Career Story / Biography Card
      const debutAge = Math.max(18, game.age - (game.year - 1));
      const crewList = Object.keys(game.crewSeasons || {}).filter((k) => k !== "개인 방송");
      const crewDesc = crewList.length
        ? `방송 도중 <strong>${crewList.join(", ")}</strong> 소속으로 크루 활동에 뛰어들며 합방과 엑셀 직급전을 경험했고${game.queenCount > 0 ? `, 특히 치열한 직급전에서 <span class="sk-story-hl">👑 여왕 ${game.queenCount}회</span>에 오르며 독보적인 존재감을 뽐냈습니다.` : game.crewRank ? `, 최종 크루 직급 <strong>${game.crewRank}</strong>까지 기록했습니다.` : "."}`
        : `크루에 얽매이지 않고 처음부터 끝까지 <strong>개인 방송</strong> 외길을 걸으며 묵묵히 자신만의 팬덤을 키워냈습니다.`;

      const awardNames = [];
      if (game.rookieAward) awardNames.push("🌱 SOOP 신인상");
      if (game.bestStreamer) awardNames.push("💎 베스트 스트리머");
      if (game.partnerStreamer) awardNames.push("✨ 파트너 스트리머");
      if ((game.grandAwards || 0) > 0) awardNames.push(`🏆 SOOP 대상 ${game.grandAwards}회`);

      const awardDesc = awardNames.length
        ? `그 결과 <strong>${awardNames.join(" · ")}</strong>을(를) 품에 안으며 플랫폼 역사에 굵직한 발자취를 남겼습니다.`
        : `비록 시상식 트로피와는 인연이 닿지 않았지만, 매 시즌 팬들과 진심으로 호흡하며 꾸준한 사랑을 받았습니다.`;

      const flexDesc =
        game.ownedItems.length > 0 || game.upgradeCount > 0
          ? `꾸준히 모은 자금으로 ${game.ownedItems.length > 0 ? `<strong>${game.ownedItems.map((i) => `${i.icon} ${i.name}`).slice(-3).join(", ")}</strong> 등을 장만하고` : ""}${game.ownedItems.length > 0 && game.upgradeCount > 0 ? ", " : ""}${game.upgradeCount > 0 ? `비주얼 업그레이드 ${game.upgradeCount}회로 자기 관리를 멈추지 않으며 ` : ""}프로 스트리머다운 면모를 보여줬습니다.`
          : `화려한 사치보다 본업인 방송에 모든 에너지를 쏟아부으며 진정성으로 승부했습니다.`;

      const storyCard = document.createElement("div");
      storyCard.className = "sk-story-card";
      storyCard.innerHTML = `
        <div class="sk-story-header">
          <div class="sk-story-title">📖 ${game.name}의 여캠 인생 이야기</div>
          <span class="badge-pink">${startYr}–${endYr}</span>
        </div>

        <div class="sk-story-chapter">
          <div class="sk-story-chap-tag">1장 · 방구석 하꼬에서의 첫 캠</div>
          <div class="sk-story-body">
            <strong>${startYr}년</strong>, ${debutAge}세의 나이에 <strong>${game.conceptLabel}</strong> 스타일로 조용히 첫 방송을 켠 <strong>${game.name}</strong>.
            시청자 몇십 명 남짓의 작은 방에서 시작했지만, 특유의 매력과 성실함으로 조금씩 단골 팬들을 모아가기 시작했습니다.
          </div>
        </div>

        <div class="sk-story-chapter" style="border-left-color:#2563eb">
          <div class="sk-story-chap-tag" style="color:#1d4ed8">2장 · 크루와 자기관리의 시간</div>
          <div class="sk-story-body">
            ${crewDesc}
            또한 ${flexDesc}
          </div>
        </div>

        <div class="sk-story-chapter" style="border-left-color:#f59e0b">
          <div class="sk-story-chap-tag" style="color:#b45309">3장 · 빛났던 전성기와 기록</div>
          <div class="sk-story-body">
            <strong>${game.peakOvrYear}년</strong>에는 종합 능력치 <span class="sk-story-hl">OVR ${game.peakOvr}</span>로 커리어 하이 전성기를 맞이했고,
            최고 평균 시청자 <strong>${game.peakViewers.toLocaleString()}명</strong>, 누적 별풍선 <span class="sk-story-hl">🎈 ${game.balloons.toLocaleString()}개</span>(추정 수익 <strong>${formatWon(game.balloons * 70)}</strong>)라는 눈부신 기록을 세웠습니다.
            ${awardDesc}
          </div>
        </div>

        <div class="sk-story-chapter" style="border-left-color:#10b981">
          <div class="sk-story-chap-tag" style="color:#047857">에필로그 · 아름다운 박수 속 은퇴</div>
          <div class="sk-story-body">
            <strong>${endYr}년</strong>, ${game.age}세에 <strong>${game.turnsPlayed}시즌</strong>의 대장정을 마무리하며 ${game.autoRetiredReason ? `<strong>${game.autoRetiredReason}</strong>로 ` : ""}은퇴를 맞이했습니다.
            최종 등급 <strong>${tier} (${grade}등급 · ${score.toLocaleString()}점)</strong>으로 팬들의 오랜 기억 속에 영원한 레전드로 남게 되었습니다.
          </div>
        </div>
      `;
      playEl.appendChild(storyCard);
      return;
    }

    // Season End Summary Screen (Images 1, 2, 3 style)
    if (game.seasonSummary) {
      const s = game.seasonSummary;
      const calYr = new Date().getFullYear() + s.year - 1;
      const reviewMsg =
        s.grandAwardsGained > 0
          ? "🏆 대상 수상! 플랫폼을 지배한 레전드 시즌"
          : s.awardsGained > 0
            ? `🎉 ${s.yearAwardsText || "시상식 수상"}! 빛나는 성장을 이룬 시즌`
            : s.crewRank === "👑 여왕"
              ? "크루 직급전 여왕 등극! 압도적 존재감의 시즌"
              : s.ovrDelta >= 4
                ? "가파른 성장세! 차세대 간판 여캠으로 도약한 시즌"
                : s.seasonBalloons >= 500000
                  ? "탄탄한 팬덤과 수익을 입증한 알찬 시즌"
                  : "경험치를 쌓으며 다음 도약을 준비한 시즌";

      const sumCard = document.createElement("div");
      sumCard.className = "sk-res-wrap";
      sumCard.innerHTML = `
        <div>
          <div class="sk-res-kicker">${s.year}년차 시즌 · ${game.crew}</div>
          <div class="sk-res-title">${calYr} 시즌 결과</div>
          <div class="sk-res-sub">${game.conceptLabel} · ${game.age - 1}세 · ${tier}</div>
        </div>

        <div class="sk-review-box">
          <div class="sk-review-tag">SEASON REVIEW</div>
          <div class="sk-review-text">${reviewMsg}</div>
        </div>

        <div class="sk-tile-grid-3">
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">평균 시청자</div><div class="sk-stat-tile-val">${s.viewers.toLocaleString()}명</div></div>
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">시즌 별풍선</div><div class="sk-stat-tile-val">🎈 ${s.seasonBalloons.toLocaleString()}</div></div>
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">시즌 수익</div><div class="sk-stat-tile-val">${formatWon(s.seasonMoney)}</div></div>
        </div>

        <div class="sk-tile-grid-4">
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">크루 직급</div><div class="sk-stat-tile-val">${s.crewRank || "-"}</div></div>
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">올해 수상</div><div class="sk-stat-tile-val">${s.yearAwardsText || (s.awardsGained > 0 ? `🎉 ${s.awardsGained}회` : "-")}</div></div>
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">커리어 점수</div><div class="sk-stat-tile-val">${score.toLocaleString()}</div></div>
          <div class="sk-stat-tile"><div class="sk-stat-tile-lbl">누적 별풍선</div><div class="sk-stat-tile-val">${game.balloons.toLocaleString()}</div></div>
        </div>

        <div class="sk-ovr-banner">
          <span class="sk-ovr-banner-lbl">OVR 변화</span>
          <span class="sk-ovr-banner-val">${s.prevOvr} <span style="color:#60a5fa">→</span> ${s.newOvr}</span>
        </div>

        <div class="sk-tile-grid-4">
          <div class="sk-stat-tile">
            <div class="sk-stat-tile-lbl">리액션</div>
            <div class="sk-stat-tile-val">${game.dance}</div>
            <div class="sk-stat-tile-delta">${s.danceDelta >= 0 ? `+${s.danceDelta}` : s.danceDelta}</div>
          </div>
          <div class="sk-stat-tile">
            <div class="sk-stat-tile-lbl">입담</div>
            <div class="sk-stat-tile-val">${game.talk}</div>
            <div class="sk-stat-tile-delta">${s.talkDelta >= 0 ? `+${s.talkDelta}` : s.talkDelta}</div>
          </div>
          <div class="sk-stat-tile">
            <div class="sk-stat-tile-lbl">매력</div>
            <div class="sk-stat-tile-val">${game.charm}</div>
            <div class="sk-stat-tile-delta">${s.charmDelta >= 0 ? `+${s.charmDelta}` : s.charmDelta}</div>
          </div>
          <div class="sk-stat-tile">
            <div class="sk-stat-tile-lbl">게임실력</div>
            <div class="sk-stat-tile-val">${game.gameSkill}</div>
            <div class="sk-stat-tile-delta">${s.gameSkillDelta >= 0 ? `+${s.gameSkillDelta}` : s.gameSkillDelta}</div>
          </div>
        </div>

        <div class="sk-detail-card">
          <div class="sk-detail-head">▼ 상세 기록</div>
          <div class="sk-detail-grid">
            <div class="sk-detail-cell"><span class="sk-detail-k">최고 시청자</span><span class="sk-detail-v">${game.peakViewers.toLocaleString()}명</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">최고 OVR</span><span class="sk-detail-v">${game.peakOvr}</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">보유 자금</span><span class="sk-detail-v">${formatWon(game.money)}</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">방송 시즌</span><span class="sk-detail-v">${game.turnsPlayed}턴</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">크루 여왕</span><span class="sk-detail-v">${game.queenCount}회</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">SOOP 대상</span><span class="sk-detail-v">${game.grandAwards || 0}회</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">SOOP 신인상</span><span class="sk-detail-v">${game.rookieAward ? "수상" : "-"}</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">베스트 스트리머</span><span class="sk-detail-v">${game.bestStreamer ? "선정" : "-"}</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">파트너 스트리머</span><span class="sk-detail-v">${game.partnerStreamer ? "선정" : "-"}</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">비주얼 시술</span><span class="sk-detail-v">${game.upgradeCount}회</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">보유 아이템</span><span class="sk-detail-v">${game.ownedItems.length}개</span></div>
            <div class="sk-detail-cell"><span class="sk-detail-k">현재 나이</span><span class="sk-detail-v">${game.age - 1}세</span></div>
          </div>
        </div>

        <button type="button" class="sk-wiz-btn-primary" id="sk-sum-ok">확인</button>
      `;
      playEl.appendChild(sumCard);
      sumCard.querySelector("#sk-sum-ok").addEventListener("click", () => {
        game.seasonSummary = null;
        renderStage();
      });
      return;
    }

    // Toss/Kickru Dashboard (Image 3)
    const dash = document.createElement("div");
    dash.className = "sk-dash-wrap";

    // Profile Header Card
    const focusNames = (game.focusStats || []).map((id) => (STAT_META.find((m) => m.id === id) || {}).label).filter(Boolean).join(", ");
    const profCard = document.createElement("div");
    profCard.className = "sk-dash-card";
    profCard.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px">
        <div class="streamer-play-avatar">${renderAvatarSvg(game.avatarId)}</div>
        <div style="flex:1">
          <div class="muted small">${game.name} · 🏢 ${game.crew}${game.crewRank ? ` (${game.crewRank})` : ""} · ${game.age}세</div>
          <div class="sk-ovr-big">종합 능력치 ${curOvr}</div>
          ${game.ovrDelta > 0 ? `<div class="sk-delta-up">지난 시즌보다 +${game.ovrDelta}</div>` : game.ovrDelta < 0 ? `<div class="muted small" style="color:#2563eb">지난 시즌보다 ${game.ovrDelta} · ${game.year}년차</div>` : `<div class="muted small">${game.year}년차 ${game.half === 1 ? "상반기" : "하반기"} · ${tier}</div>`}
        </div>
      </div>
      <div class="sk-kpi3">
        <div><div class="sk-kpi3-lbl">방송 시즌</div><div class="sk-kpi3-val">${game.turnsPlayed}</div></div>
        <div><div class="sk-kpi3-lbl">누적 별풍선</div><div class="sk-kpi3-val">${game.balloons.toLocaleString()}</div></div>
        <div><div class="sk-kpi3-lbl">보유 자금</div><div class="sk-kpi3-val">${formatWon(game.money)}</div></div>
      </div>
    `;
    dash.appendChild(profCard);

    if (game.activeTab === "home") {
      if (game.lastEventFeedback && !game.pendingEvent) {
        const isBad = game.lastEventFeedback.includes("실패") || game.lastEventFeedback.includes("역풍") || game.lastEventFeedback.includes("논란");
        const fbCard = document.createElement("div");
        fbCard.className = "sk-dash-card";
        fbCard.style.borderLeft = `4px solid ${isBad ? "#dc2626" : "#2563eb"}`;
        const commentsHtml = (game.lastEventComments || [])
          .map((c) => {
            const st = getSentimentStyle(c);
            return `
          <div style="background:${st.bg}; border:1px solid ${st.border}; border-radius:10px; padding:8px 10px; margin-top:6px">
            <span style="background:${st.labelBg}; color:#fff; font-size:0.66rem; font-weight:800; padding:1px 6px; border-radius:999px; margin-right:4px">${st.label}</span>
            <span style="background:${c.badgeColor || "#ec4899"}; color:#fff; font-size:0.66rem; font-weight:800; padding:1px 6px; border-radius:999px; margin-right:5px">${c.badge}</span>
            <strong style="font-size:0.82rem; color:#0f172a">${c.user}</strong>
            <span style="font-size:0.85rem; color:#334155; margin-left:6px">${c.text}</span>
          </div>`;
          })
          .join("");
        fbCard.innerHTML = `
          <div class="row-between">
            <span class="sk-review-tag" style="color:${isBad ? "#dc2626" : "#2563eb"}">소감 · 이벤트 실시간 반응</span>
            <button type="button" class="btn btn-outline btn-sm" id="sk-fb-close" style="padding:2px 8px">✕</button>
          </div>
          <div class="sk-review-text" style="font-size:0.9rem; color:#0f172a; margin-top:4px">${game.lastEventFeedback}</div>
          ${commentsHtml}
        `;
        dash.appendChild(fbCard);
        fbCard.querySelector("#sk-fb-close").addEventListener("click", () => {
          game.lastEventFeedback = "";
          game.lastEventComments = [];
          renderStage();
        });
      }
      if (game.pendingEvent) {
        const evBox = document.createElement("div");
        evBox.className = "sk-dash-card";
        evBox.innerHTML = `<h4>⚡ 돌발 이벤트: ${game.pendingEvent.title}</h4><p class="small muted">${game.pendingEvent.desc}</p>`;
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
        dash.appendChild(evBox);
      } else if (game.pendingUpgrade) {
        const upgBox = document.createElement("div");
        upgBox.className = "sk-dash-card";
        upgBox.innerHTML = `<h4>💉 성형 & 비주얼 업그레이드</h4><p class="small muted">보유 별풍선으로 비주얼과 시청자 유입을 한 단계 끌어올립니다. (보유: 🎈 ${game.balloons.toLocaleString()}개)</p>`;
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
        dash.appendChild(upgBox);
      } else if (game.pendingCrewMove) {
        const cmBox = document.createElement("div");
        cmBox.className = "sk-dash-card";
        cmBox.innerHTML = `<h4>🏢 크루 진로 결정 (${game.crew})</h4><p class="small muted">현재 소속 크루를 명예 졸업하거나, 다른 크루로 이적할 수 있습니다.</p>`;
        const chWrap = document.createElement("div");
        chWrap.className = "form-stack mt-12";

        const gradBtn = document.createElement("button");
        gradBtn.type = "button";
        gradBtn.className = "btn btn-pink btn-sm";
        gradBtn.textContent = `🎓 ${game.crew} 명예 졸업 (개인 방송 복귀 · +150,000개)`;
        gradBtn.addEventListener("click", () => {
          const old = game.crew;
          game.crew = "개인 방송";
          game.crewRank = "";
          game.balloons += 150000;
          game.money += 150000 * 70;
          game.viewers += 180;
          game.pendingCrewMove = false;
          game.lastEventFeedback = `🎓 ${old} 명예 졸업! 개인 방송으로 복귀했습니다 (+150,000개, 시청자 +180명)`;
          game.lastEventComments = pushChatReaction("crew_graduate") || [];
          addLog(`🎓 ${old} 명예 졸업! 개인 방송으로 복귀했습니다 (+150,000개)`);
          renderStage();
        });
        chWrap.appendChild(gradBtn);

        ["온나인", "메이저 크루", "스타즈 크루"]
          .filter((c) => c !== game.crew)
          .forEach((nextCrew) => {
            const trBtn = document.createElement("button");
            trBtn.type = "button";
            trBtn.className = "btn btn-outline btn-sm";
            trBtn.textContent = `🔄 ${nextCrew}로 이적하기 (계약금 +180,000개)`;
            trBtn.addEventListener("click", () => {
              const old = game.crew;
              game.crew = nextCrew;
              game.crewRank = "🎀 시녀";
              game.balloons += 180000;
              game.money += 180000 * 70;
              game.viewers += 220;
              game.pendingCrewMove = false;
              game.lastEventFeedback = `🔄 ${old} → ${nextCrew} 전격 이적!! (+180,000개, 시청자 +220명)`;
              game.lastEventComments = pushChatReaction("crew_transfer") || [];
              addLog(`🔄 ${old} → ${nextCrew} 전격 이적!! (+180,000개)`);
              renderStage();
            });
            chWrap.appendChild(trBtn);
          });

        const stayBtn = document.createElement("button");
        stayBtn.type = "button";
        stayBtn.className = "btn btn-outline btn-sm";
        stayBtn.textContent = "↩️ 현재 크루 잔류하기";
        stayBtn.addEventListener("click", () => {
          game.pendingCrewMove = false;
          renderStage();
        });
        chWrap.appendChild(stayBtn);

        cmBox.appendChild(chWrap);
        dash.appendChild(cmBox);
      } else if (game.pendingBroadcast) {
        const introCard = document.createElement("div");
        introCard.className = "sk-dash-card";
        introCard.innerHTML = `
          <div class="muted small">다음 이야기</div>
          <div style="font-size:1.38rem; font-weight:900; color:#0f172a; margin:4px 0 6px">이번 시즌 방송 활동</div>
          <div class="muted small">${game.year}년차 ${game.half === 1 ? "상반기" : "하반기"}에 집중할 방송 활동을 골라 보세요.</div>
        `;
        dash.appendChild(introCard);

        const listCard = document.createElement("div");
        listCard.className = "sk-dash-card";
        listCard.innerHTML = `
          <div class="row-between" style="margin-bottom:8px">
            <strong style="font-size:1rem; color:#0f172a">선택 가능한 활동</strong>
            <span class="muted small">5개</span>
          </div>
        `;
        [
          { id: "dance", icon: "💃", bg: "#fdf2f8", title: "시그니처 댄스 연습", sub: "리액션 성장 · 별풍선 수익 중심" },
          { id: "talk", icon: "💬", bg: "#f5f3ff", title: "소통/노가리 방송", sub: "입담 성장 · 시청자 유입 중심" },
          { id: "charm", icon: "✨", bg: "#fffbeb", title: "캠 & 비주얼 관리", sub: "매력 성장 · 시청자 유입" },
          { id: "collab", icon: "🤝", bg: "#eff6ff", title: "대형 크루 합방 도전", sub: "성공 시 별풍선·시청자 대박" },
          { id: "game", icon: "🎮", bg: "#ecfdf5", title: "솔랭 & 게임 실력 연마", sub: "게임실력 성장 · 합방 성공률 상승" },
        ].forEach((a) => {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "sk-todo-item";
          row.innerHTML = `
            <div class="sk-todo-left">
              <div class="sk-todo-icon" style="background:${a.bg}">${a.icon}</div>
              <div>
                <div style="font-weight:800; color:#0f172a">${a.title}</div>
                <div class="muted small">${a.sub}</div>
              </div>
            </div>
            <span class="muted">›</span>
          `;
          row.addEventListener("click", () => advanceTurn(a.id));
          listCard.appendChild(row);
        });
        dash.appendChild(listCard);

        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "sk-retire-btn";
        backBtn.textContent = "↩️ 홈으로 돌아가기";
        backBtn.addEventListener("click", () => {
          game.pendingBroadcast = false;
          renderStage();
        });
        dash.appendChild(backBtn);
      } else {
        // 확인할 일 Card (Image 3)
        const todoCard = document.createElement("div");
        todoCard.className = "sk-dash-card";
        todoCard.innerHTML = `<strong style="font-size:1rem; color:#0f172a">확인할 일</strong>`;

        const actItem = document.createElement("button");
        actItem.type = "button";
        actItem.className = "sk-todo-item mt-12";
        actItem.innerHTML = `
          <div class="sk-todo-left">
            <div class="sk-todo-icon" style="background:#f1f5f9">🎬</div>
            <div>
              <div style="font-weight:800; color:#0f172a">이번 시즌 방송 활동 정하기<span class="sk-red-dot"></span></div>
              <div class="muted small">${game.year}년차 ${game.half === 1 ? "상반기" : "하반기"} · 활동 선택하기</div>
            </div>
          </div>
          <span class="muted">›</span>
        `;
        actItem.addEventListener("click", () => {
          game.pendingBroadcast = true;
          renderStage();
        });

        const focusItem = document.createElement("button");
        focusItem.type = "button";
        focusItem.className = "sk-todo-item";
        focusItem.innerHTML = `
          <div class="sk-todo-left">
            <div class="sk-todo-icon" style="background:#eff6ff; color:#2563eb">📈</div>
            <div><div style="font-weight:800; color:#0f172a">집중 육성 중</div><div class="muted small">${focusNames || "선택 안 됨"}</div></div>
          </div>
          <span class="muted">›</span>
        `;
        focusItem.addEventListener("click", () => {
          game.showFocusModal = true;
          renderStage();
        });

        const upgItem = document.createElement("button");
        upgItem.type = "button";
        upgItem.className = "sk-todo-item";
        upgItem.innerHTML = `
          <div class="sk-todo-left">
            <div class="sk-todo-icon" style="background:#fdf2f8; color:#ec4899">💉</div>
            <div><div style="font-weight:800; color:#0f172a">성형 & 비주얼 업그레이드</div><div class="muted small">별풍선으로 매력/시청자 떡상</div></div>
          </div>
          <span class="muted">›</span>
        `;
        upgItem.addEventListener("click", () => {
          game.pendingUpgrade = true;
          renderStage();
        });

        todoCard.appendChild(actItem);
        todoCard.appendChild(focusItem);
        todoCard.appendChild(upgItem);
        if (game.crew && game.crew !== "개인 방송") {
          const crewItem = document.createElement("button");
          crewItem.type = "button";
          crewItem.className = "sk-todo-item";
          crewItem.innerHTML = `
            <div class="sk-todo-left">
              <div class="sk-todo-icon" style="background:#f0f9ff; color:#0284c7">🏢</div>
              <div><div style="font-weight:800; color:#0f172a">크루 졸업 / 이적하기</div><div class="muted small">현재 소속: ${game.crew}</div></div>
            </div>
            <span class="muted">›</span>
          `;
          crewItem.addEventListener("click", () => {
            game.pendingCrewMove = true;
            renderStage();
          });
          todoCard.appendChild(crewItem);
        }
        dash.appendChild(todoCard);

        // Shop Card (Image 3)
        const shopCard = document.createElement("button");
        shopCard.type = "button";
        shopCard.className = "sk-dash-card";
        shopCard.style.textAlign = "left";
        shopCard.style.cursor = "pointer";
        const allShopOwned = (game.ownedItems || []).length >= SHOP_CATALOG.length;
        const hasShopDot = !game.shopBoughtThisSeason && (game.shopItems || []).length > 0;
        const shopCardTitle = allShopOwned ? "모든 상품을 보유 중이에요" : "새 상품이 입고됐어요";
        const shopCardSub = allShopOwned
          ? "상점의 모든 아이템을 구매했어요."
          : game.shopBoughtThisSeason
            ? "이번 시즌 구매를 완료했어요."
            : "번 돈으로 한 시즌에 하나를 살 수 있어요.";
        shopCard.innerHTML = `
          <div class="row-between">
            <div>
              <div style="font-weight:800; color:#0f172a">${shopCardTitle}${hasShopDot ? '<span class="sk-red-dot"></span>' : ""}</div>
              <div class="muted small" style="margin-top:2px">${shopCardSub}</div>
            </div>
            <div style="display:flex; align-items:center; gap:4px; font-size:1.35rem">
              ${(game.shopItems || []).map((i) => `<span>${i.icon}</span>`).join("")}
              <span class="muted" style="font-size:1rem; margin-left:4px">›</span>
            </div>
          </div>
        `;
        shopCard.addEventListener("click", () => {
          game.showShopModal = true;
          renderStage();
        });
        dash.appendChild(shopCard);

        if (game.year >= 2) {
          const retBtn = document.createElement("button");
          retBtn.type = "button";
          retBtn.className = "sk-retire-btn";
          retBtn.textContent = "지금 은퇴하기";
          retBtn.addEventListener("click", finishCareer);
          dash.appendChild(retBtn);
        }
      }
    } else if (game.activeTab === "reactions") {
      const logCard = document.createElement("div");
      logCard.className = "sk-dash-card";
      logCard.innerHTML = `<div class="row-between"><strong>💬 실시간 채팅 & 커뮤 댓글</strong><span class="muted small">시청자 ${game.viewers.toLocaleString()}명 시청 중</span></div>`;
      const chatList = document.createElement("div");
      chatList.className = "form-stack mt-12";
      chatList.style.maxHeight = "340px";
      chatList.style.overflowY = "auto";
      chatList.innerHTML = (game.chatFeed || []).map((c) => {
        const st = getSentimentStyle(c);
        return `
        <div style="background:${st.bg}; border:1px solid ${st.border}; border-radius:12px; padding:10px 12px">
          <div class="row-between" style="margin-bottom:4px">
            <div style="display:flex; align-items:center; gap:5px">
              <span style="background:${st.labelBg}; color:#fff; font-size:0.68rem; font-weight:800; padding:2px 6px; border-radius:999px">${st.label}</span>
              <span style="background:${c.badgeColor || "#ec4899"}; color:#fff; font-size:0.7rem; font-weight:800; padding:2px 7px; border-radius:999px">${c.badge}</span>
              <strong style="font-size:0.86rem; color:#0f172a">${c.user}</strong>
            </div>
            <span class="muted" style="font-size:0.74rem">${c.tag || ""}</span>
          </div>
          <div style="font-size:0.88rem; color:#334155; line-height:1.4">${c.text}</div>
        </div>
      `;
      }).join("");
      logCard.appendChild(chatList);
      dash.appendChild(logCard);
    } else if (game.activeTab === "seasons") {
      const sCard = document.createElement("div");
      sCard.className = "sk-dash-card";
      sCard.innerHTML = `<strong>📊 시즌별 커리어 히스토리 (${game.seasonHistory.length}시즌)</strong>`;
      const list = document.createElement("div");
      list.className = "sk-history-list mt-12";
      list.innerHTML = game.seasonHistory.length
        ? game.seasonHistory.map((s) => `
          <div class="sk-history-row" style="background:#f8fafc; border-color:#e2e8f0">
            <div><strong style="color:#0f172a">${s.label} · ${s.age}세</strong> <span class="muted small">(${s.crew})</span></div>
            <div class="muted small">👥 ${s.viewers.toLocaleString()}명 · 🎈 +${s.balloons.toLocaleString()}개 · OVR ${s.ovr}</div>
          </div>`).join("")
        : `<div class="muted small mt-12">아직 완료한 시즌이 없습니다. 홈에서 방송 활동을 시작해 보세요!</div>`;
      sCard.appendChild(list);
      dash.appendChild(sCard);
    } else if (game.activeTab === "profile") {
      const stCard = document.createElement("div");
      stCard.className = "sk-dash-card";
      stCard.innerHTML = `<strong>👤 능력치 & 보유 아이템</strong>`;
      STAT_META.forEach((sm) => {
        const val = game[sm.id];
        const pct = Math.min(100, Math.round((val / sm.max) * 100));
        const isFocus = (game.focusStats || []).includes(sm.id);
        const row = document.createElement("div");
        row.className = "streamer-stat-row mt-12";
        row.innerHTML = `
          <div class="row-between small"><span>${sm.icon} ${sm.label} ${isFocus ? '<span class="badge-pink">집중 육성</span>' : ""}</span><strong>${val}</strong></div>
          <div class="streamer-bar"><div class="streamer-bar-fill" style="width:${pct}%; background:${sm.color}"></div></div>
        `;
        stCard.appendChild(row);
      });
      const owned = document.createElement("div");
      owned.className = "mt-12";
      owned.innerHTML = `<strong class="small">🛍️ 보유 아이템 (${game.ownedItems.length}개)</strong><div class="muted small" style="margin-top:4px">${game.ownedItems.length ? game.ownedItems.map((i) => `${i.icon} ${i.name}`).join(" · ") : "아직 구매한 아이템이 없습니다."}</div>`;
      stCard.appendChild(owned);
      dash.appendChild(stCard);
    } else if (game.activeTab === "records") {
      const recCard = document.createElement("div");
      recCard.className = "sk-detail-card";
      recCard.innerHTML = `
        <div class="sk-detail-head">▼ 현재 커리어 상세 기록</div>
        <div class="sk-detail-grid">
          <div class="sk-detail-cell"><span class="sk-detail-k">최고 시청자</span><span class="sk-detail-v">${game.peakViewers.toLocaleString()}명</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">최고 OVR</span><span class="sk-detail-v">${game.peakOvr} (${game.peakOvrYear})</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">커리어 점수</span><span class="sk-detail-v">${score.toLocaleString()}점</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">누적 별풍선</span><span class="sk-detail-v">${game.balloons.toLocaleString()}</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">SOOP 대상</span><span class="sk-detail-v">${game.grandAwards || 0}회</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">SOOP 신인상</span><span class="sk-detail-v">${game.rookieAward ? "수상" : "-"}</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">베스트 스트리머</span><span class="sk-detail-v">${game.bestStreamer ? "선정" : "-"}</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">파트너 스트리머</span><span class="sk-detail-v">${game.partnerStreamer ? "선정" : "-"}</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">크루 여왕</span><span class="sk-detail-v">${game.queenCount}회</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">비주얼 시술</span><span class="sk-detail-v">${game.upgradeCount}회</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">보유 아이템</span><span class="sk-detail-v">${game.ownedItems.length}개</span></div>
          <div class="sk-detail-cell"><span class="sk-detail-k">현재 나이</span><span class="sk-detail-v">${game.age}세</span></div>
        </div>
      `;
      dash.appendChild(recCard);
    }

    // Bottom 5-tab Nav (Image 3)
    const nav = document.createElement("div");
    nav.className = "sk-bottom-nav";
    [
      { id: "home", icon: "🏠", label: "홈" },
      { id: "reactions", icon: "💬", label: "반응" },
      { id: "seasons", icon: "📊", label: "시즌" },
      { id: "profile", icon: "👤", label: "스트리머" },
      { id: "records", icon: "🏆", label: "기록" },
    ].forEach((t) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `sk-nav-btn${game.activeTab === t.id ? " active" : ""}`;
      b.innerHTML = `<span style="font-size:1.15rem">${t.icon}</span><span>${t.label}</span>`;
      b.addEventListener("click", () => {
        game.activeTab = t.id;
        renderStage();
      });
      nav.appendChild(b);
    });
    dash.appendChild(nav);
    playEl.appendChild(dash);

    // Shop Modal (Image 1)
    if (game.showShopModal) {
      const ov = document.createElement("div");
      ov.className = "sk-shop-overlay";
      ov.innerHTML = `
        <div class="sk-shop-modal">
          <div class="row-between">
            <strong style="font-size:1.12rem; color:#0f172a">상점</strong>
            <button type="button" class="btn btn-outline btn-sm" id="sk-shop-close">✕</button>
          </div>
          <div class="row-between mt-12">
            <div><div class="muted small">이번 시즌 입고</div><strong style="color:#0f172a">하나를 골라 보세요</strong></div>
            <div style="text-align:right"><div class="muted small">보유 자금</div><strong style="color:#0f172a">${formatWon(game.money)}</strong></div>
          </div>
          <div class="form-stack mt-12" id="sk-shop-list"></div>
          <p class="muted small mt-12">한 시즌에 하나만 살 수 있고, 다음 시즌에 새 상품 3개가 들어와요. 비쌀수록 능력치가 더 많이 올라요.</p>
        </div>
      `;
      const list = ov.querySelector("#sk-shop-list");
      const availShopItems = (game.shopItems || []).filter((it) => !(game.ownedItems || []).some((o) => o.id === it.id));
      if (!availShopItems.length) {
        list.innerHTML = `<div class="muted small" style="text-align:center; padding:18px 0">${(game.ownedItems || []).length >= SHOP_CATALOG.length ? "🎉 상점의 모든 상품을 이미 구매했습니다!" : "이번 시즌 입고 상품을 모두 구매했어요."}</div>`;
      }
      availShopItems.forEach((it) => {
        const canBuy = !game.shopBoughtThisSeason && game.money >= it.price;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "sk-shop-row";
        row.disabled = !canBuy;
        row.innerHTML = `
          <div style="display:flex; align-items:center; gap:12px">
            <span style="font-size:1.85rem">${it.icon}</span>
            <div><strong style="color:#0f172a">${it.name}</strong><div class="muted small">${it.desc}</div></div>
          </div>
          <strong style="color:${canBuy ? "#2563eb" : "#94a3b8"}">${formatWon(it.price)}</strong>
        `;
        row.addEventListener("click", () => buyShopItem(it.id));
        list.appendChild(row);
      });
      ov.querySelector("#sk-shop-close").addEventListener("click", () => {
        game.showShopModal = false;
        renderStage();
      });
      ov.addEventListener("click", (e) => {
        if (e.target === ov) {
          game.showShopModal = false;
          renderStage();
        }
      });
      playEl.appendChild(ov);
    }

    // Focus Stat Modal
    if (game.showFocusModal) {
      const ov = document.createElement("div");
      ov.className = "sk-shop-overlay";
      ov.innerHTML = `
        <div class="sk-shop-modal">
          <div class="row-between">
            <strong style="font-size:1.12rem; color:#0f172a">집중 육성 능력치 변경</strong>
            <button type="button" class="btn btn-outline btn-sm" id="sk-foc-close">✕</button>
          </div>
          <p class="muted small mt-12">최대 2개까지 선택할 수 있어요. 선택한 능력치가 더 빠르게 성장합니다.</p>
          <div class="form-stack mt-12" id="sk-foc-list"></div>
        </div>
      `;
      const fList = ov.querySelector("#sk-foc-list");
      STAT_META.forEach((sm) => {
        const active = (game.focusStats || []).includes(sm.id);
        const row = document.createElement("button");
        row.type = "button";
        row.className = `sk-focus-row${active ? " active" : ""}`;
        row.innerHTML = `<span>${sm.icon} ${sm.label} (${game[sm.id]})</span><span class="sk-focus-check">${active ? "✓" : ""}</span>`;
        row.addEventListener("click", () => {
          if (active && game.focusStats.length > 1) {
            game.focusStats = game.focusStats.filter((x) => x !== sm.id);
          } else if (!active && game.focusStats.length < 2) {
            game.focusStats = [...game.focusStats, sm.id];
          } else if (!active) {
            game.focusStats = [game.focusStats[1], sm.id];
          }
          renderStage();
        });
        fList.appendChild(row);
      });
      ov.querySelector("#sk-foc-close").addEventListener("click", () => {
        game.showFocusModal = false;
        renderStage();
      });
      ov.addEventListener("click", (e) => {
        if (e.target === ov) {
          game.showFocusModal = false;
          renderStage();
        }
      });
      playEl.appendChild(ov);
    }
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
      const startBtn = document.getElementById("streamer-start-btn");
      if (startBtn) {
        startBtn.addEventListener("click", () => {
          wizardOpen = true;
          wizStep = 1;
          renderStage();
        });
      }
    }
    renderStage();
    await refreshLeaderboard();
  }

  window.ChaeonStreamer = { initPage };
})();
