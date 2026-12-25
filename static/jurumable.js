(function () {
  const STORAGE_KEY = "chaeon_jurumable_v1";

  const SLOT_COORDS = [
    { col: 9, row: 6 },
    { col: 8, row: 6 },
    { col: 7, row: 6 },
    { col: 6, row: 6 },
    { col: 5, row: 6 },
    { col: 4, row: 6 },
    { col: 3, row: 6 },
    { col: 2, row: 6 },
    { col: 1, row: 6 },
    { col: 0, row: 6 },
    { col: 0, row: 5 },
    { col: 0, row: 4 },
    { col: 0, row: 3 },
    { col: 0, row: 2 },
    { col: 0, row: 1 },
    { col: 0, row: 0 },
    { col: 1, row: 0 },
    { col: 2, row: 0 },
    { col: 3, row: 0 },
    { col: 4, row: 0 },
    { col: 5, row: 0 },
    { col: 6, row: 0 },
    { col: 7, row: 0 },
    { col: 8, row: 0 },
    { col: 9, row: 0 },
    { col: 9, row: 1 },
    { col: 9, row: 2 },
    { col: 9, row: 3 },
    { col: 9, row: 4 },
    { col: 9, row: 5 },
  ];

  // Tile 0 is fixed START; tiles 1..29 are shuffled randomly while keeping exact same contents
  const BASE_TILES = [
    { id: 0, kind: "start", icon: "🏁", theme: "mint", title: "START 도착시 한잔", desc: "출발점! 한 바퀴 완주 시 소주 한 잔 🍶" },
    { id: 1, kind: "", icon: "🍶", theme: "mint", title: "소주 한잔", desc: "시원하게 소주 한 잔!" },
    { id: 2, kind: "bonus", icon: "🎲", theme: "lavender", title: "주사위 한번 더", desc: "보너스! 주사위를 한 번 더 굴립니다 🎲" },
    { id: 3, kind: "", icon: "💰", theme: "yellow", title: "벌금 50개", desc: "벌금 별풍선 50개!" },
    { id: 4, kind: "", icon: "💣", theme: "lavender", title: "꽝", desc: "무사 통과! 아무 일도 일어나지 않습니다 💣" },
    { id: 5, kind: "", icon: "🪜", theme: "sky", title: "방셀 사다리", desc: "방셀 사다리 타기 당첨! 🪜" },
    { id: 6, kind: "", icon: "🎤", theme: "pink", title: "노래 1절", desc: "노래 1절 부르기! 🎤" },
    { id: 7, kind: "", icon: "🌟", theme: "peach", title: "역팬 20개", desc: "역팬 20개 선물하기! ✨" },
    { id: 8, kind: "keep", icon: "🍾", theme: "mint", title: "술 한잔 KEEP", desc: "술 한 잔 적립(KEEP)! 🍾" },
    { id: 9, kind: "", icon: "🎶", theme: "peach", title: "랜덤시그", desc: "시그니처 중 랜덤 1곡 댄스 타임! 🎶" },
    { id: 10, kind: "", icon: "💬", theme: "pink", title: "체온칭찬 1가지", desc: "체온 칭찬 1가지 진심으로 하기 💬" },
    { id: 11, kind: "shield", icon: "🛡️", theme: "sky", title: "1회 방어권", desc: "원할 때 쓸 수 있는 1회 방어권 획득! 🛡️" },
    { id: 12, kind: "", icon: "🍶", theme: "mint", title: "소주 반잔", desc: "가볍게 소주 반 잔! 🍶" },
    { id: 13, kind: "", icon: "👆", theme: "yellow", title: "방제 변경권 (10분)", desc: "10분 동안 방송 제목 변경권! 👆" },
    { id: 14, kind: "", icon: "📸", theme: "pink", title: "캠 리액션", desc: "카메라 보고 리액션 발사! 📸" },
    { id: 15, kind: "", icon: "☁️", theme: "sky", title: "원하는 곳으로 이동", desc: "보드판에서 원하는 칸을 클릭해 바로 이동하세요! ☁️" },
    { id: 16, kind: "", icon: "🎙️", theme: "yellow", title: "진실게임 질문은 시청자가", desc: "시청자가 고른 진실게임 질문에 답하기! 🎙️" },
    { id: 17, kind: "", icon: "💵", theme: "mint", title: "벌금내노슈 100개", desc: "벌금 별풍선 100개! 💵" },
    { id: 18, kind: "", icon: "✨", theme: "yellow", title: "애교 한방", desc: "심쿵 애교 한 방 발사! ✨" },
    { id: 19, kind: "", icon: "🎮", theme: "lavender", title: "훈민정음 5분", desc: "5분 동안 외래어 금지! 훈민정음 챌린지 🎮" },
    { id: 20, kind: "", icon: "🟢", theme: "mint", title: "소주뚜껑에 한모금", desc: "소주 뚜껑에 딱 한 모금! 🟢" },
    { id: 21, kind: "", icon: "💌", theme: "pink", title: "쪽지셀카", desc: "정성 담긴 쪽지셀카 보내기! 💌" },
    { id: 22, kind: "back", icon: "⬅️", theme: "lavender", title: "뒤로 N칸 (다음 숫자만큼)", desc: "다음 주사위 숫자만큼 뒤로 이동! ⬅️" },
    { id: 23, kind: "", icon: "🥃", theme: "mint", title: "적립된 술 모조리 다 마시기", desc: "지금까지 적립(KEEP)된 술 전부 마시기! 🥃" },
    { id: 24, kind: "island", icon: "🏝️", theme: "sky", title: "무인도", desc: "무인도 표류! 더블이 나오거나 1회 방어권을 써야 탈출! 🏝️" },
    { id: 25, kind: "golden", icon: "🔑", theme: "yellow", title: "황금키", desc: "황금열쇠 카드를 뽑습니다! 🔑" },
    { id: 26, kind: "", icon: "💋", theme: "pink", title: "아봉 1분", desc: "1분 동안 아봉(음소거)! 💋" },
    { id: 27, kind: "", icon: "🎤", theme: "sky", title: "진실게임 질문은 방장이", desc: "방장이 직접 진실게임 질문하기! 🎤" },
    { id: 28, kind: "", icon: "🏋️", theme: "peach", title: "스쿼트 5개", desc: "자리에서 일어나 스쿼트 5개! 🏋️" },
    { id: 29, kind: "", icon: "🚫", theme: "yellow", title: "안주금지 (한바퀴 동안)", desc: "한 바퀴 돌 때까지 안주 금지! 🚫" },
  ];

  function makeRandomTileOrder() {
    const rest = Array.from({ length: 29 }, (_, i) => i + 1);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return [0, ...rest];
  }

  let TILES = [];
  function rebuildTiles(order) {
    const valid = Array.isArray(order) && order.length === 30 && order[0] === 0 ? order : makeRandomTileOrder();
    TILES = valid.map((tileId, posIdx) => ({
      ...BASE_TILES[tileId],
      idx: posIdx,
      col: SLOT_COORDS[posIdx].col,
      row: SLOT_COORDS[posIdx].row,
    }));
  }

  const PAWN_ICONS = ["🩷", "💚", "💛", "💙", "🐰", "🦆", "🐻", "👑", "🍓", "🔥"];
  const PAWN_COLORS = ["#ec4899", "#22c55e", "#eab308", "#3b82f6", "#a855f7", "#f97316"];
  const DICE_FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

  const GOLDEN_KEYS = [
    { title: "🍶 내 KEEP 술 전부 초기화", desc: "내가 쌓아둔 킵된 술을 한 번에 0개로 싹 비워주는 대박 찬스!", effect: "clear_keep" },
    { title: "👉 벌칙 떠넘기기 (지목권)", desc: "이번 턴 벌칙이나 술을 다른 말(참가자) 1명에게 그대로 넘기기!", effect: "" },
    { title: "🛡️ 황금 방패 (+2개)", desc: "1회 방어권 한 번에 +2개 획득!", effect: "add_shields_2" },
    { title: "🍤 안주금지 해금", desc: "안주금지 상태 즉시 해제 + 원하는 안주 크게 한 입 먹기!", effect: "" },
    { title: "✈️ START 직행 워프", desc: "즉시 출발점으로 이동해 +1바퀴 완주 처리! (도착 한 잔 면제)", effect: "warp_start" },
    { title: "🏝️ 무인도 (1턴 쉬기)", desc: "다음 내 차례 1번 건너뛰기! (원하면 방어권 1개로 즉시 탈출)", effect: "skip_turn" },
    { title: "📈 KEEP 술 2배 폭탄", desc: "현재 보유 중인 킵된 술 개수가 2배로 증가! (0개면 +1개)", effect: "double_keep" },
    { title: "💥 방어권 압수", desc: "보유 중인 1회 방어권 1개 소멸! (없으면 소주 반 잔)", effect: "lose_shield" },
    { title: "🍻 다같이 짠! (전체 원샷)", desc: "나 혼자 마시는 게 아니라 참가자 전원 같이 반 잔/한 잔!", effect: "" },
    { title: "🎭 말투 고정 3분", desc: "3분 동안 애교체 / 사극체 / 존댓말 중 시청자가 고른 말투 유지!", effect: "" },
  ];

  let bound = false;
  let rolling = false;
  let soundOn = true;
  let audioCtx = null;

  function defaultState() {
    return {
      diceCount: 2,
      camMode: "dark",
      activePlayerIdx: 0,
      pendingBackRoll: false,
      lastDice: [1, 1],
      lastLapNotice: "",
      tileOrder: makeRandomTileOrder(),
      players: [
        { id: 1, name: "체온", icon: "🩷", color: "#ec4899", pos: 0, laps: 0, pendingBack: false, inIsland: false, skipTurn: false, keepAlcohol: 0, shields: 0 },
        { id: 2, name: "참가자2", icon: "💚", color: "#22c55e", pos: 0, laps: 0, pendingBack: false, inIsland: false, skipTurn: false, keepAlcohol: 0, shields: 0 },
      ],
    };
  }

  let st = loadState();
  rebuildTiles(st.tileOrder);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.players) && parsed.players.length >= 1) {
          const order = Array.isArray(parsed.tileOrder) && parsed.tileOrder.length === 30 && parsed.tileOrder[0] === 0
            ? parsed.tileOrder
            : makeRandomTileOrder();
          return {
            diceCount: Math.min(3, Math.max(1, Number(parsed.diceCount) || 2)),
            camMode: ["dark", "chroma", "off"].includes(parsed.camMode) ? parsed.camMode : "dark",
            activePlayerIdx: Math.min(parsed.players.length - 1, Math.max(0, Number(parsed.activePlayerIdx) || 0)),
            pendingBackRoll: Boolean(parsed.pendingBackRoll),
            lastDice: Array.isArray(parsed.lastDice) ? parsed.lastDice : [1, 1],
            lastLapNotice: String(parsed.lastLapNotice || ""),
            tileOrder: order,
            players: parsed.players.slice(0, 4).map((p, i) => ({
              id: p.id || i + 1,
              name: String(p.name || `말 ${i + 1}`).slice(0, 14),
              icon: String(p.icon || PAWN_ICONS[i % PAWN_ICONS.length]),
              color: String(p.color || PAWN_COLORS[i % PAWN_COLORS.length]),
              pos: ((Number(p.pos) || 0) % SLOT_COORDS.length + SLOT_COORDS.length) % SLOT_COORDS.length,
              laps: Math.max(0, Number(p.laps) || 0),
              pendingBack: Boolean(p.pendingBack),
              inIsland: Boolean(p.inIsland),
              skipTurn: Boolean(p.skipTurn),
              keepAlcohol: Math.max(0, Number(p.keepAlcohol) || 0),
              shields: Math.max(0, Number(p.shields) || 0),
            })),
          };
        }
      }
    } catch (_) {}
    return defaultState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (_) {}
  }

  function playTone(freq, dur, type = "triangle", gainVal = 0.07, delay = 0) {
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

  function renderTopBadges() {
    const lapEl = document.getElementById("jm-lap-badge");
    const curP = st.players[st.activePlayerIdx] || st.players[0];
    if (lapEl && curP) {
      if (curP.laps > 0) {
        lapEl.textContent = `🏁 ${curP.name} · ${curP.laps}바퀴 완주!`;
        lapEl.classList.add("has-lap");
      } else {
        lapEl.textContent = `🏁 ${curP.name} · 0바퀴`;
        lapEl.classList.remove("has-lap");
      }
    }
    const noticeEl = document.getElementById("jm-lap-notice");
    if (noticeEl) {
      noticeEl.textContent = st.lastLapNotice || "";
      noticeEl.classList.toggle("hidden", !st.lastLapNotice);
    }
  }

  function renderDiceDisplay(values) {
    const box = document.getElementById("jm-dice-display");
    if (!box) return;
    box.innerHTML = "";
    values.forEach((v) => {
      const span = document.createElement("span");
      span.className = "jm-die-face";
      span.textContent = DICE_FACES[v] || String(v);
      box.appendChild(span);
    });
    const sum = values.reduce((a, b) => a + b, 0);
    const sumEl = document.getElementById("jm-dice-sum");
    if (sumEl) sumEl.textContent = `합계 ${sum}`;
  }

  function renderPawnsOnBoard() {
    const layer = document.getElementById("jm-pawns-layer");
    if (!layer) return;
    layer.innerHTML = "";

    // Group players on the same tile so overlapping pawns offset nicely
    const byPos = new Map();
    st.players.forEach((p, idx) => {
      if (!byPos.has(p.pos)) byPos.set(p.pos, []);
      byPos.get(p.pos).push({ p, idx });
    });

    byPos.forEach((group, pos) => {
      const tile = TILES[pos] || TILES[0];
      const baseLeft = ((tile.col + 0.5) / 10) * 100;
      const baseTop = ((tile.row + 0.5) / 7) * 100;
      group.forEach(({ p, idx }, gIdx) => {
        const offsets =
          group.length === 1
            ? [[0, 0]]
            : [
                [-1.4, -1.4],
                [1.4, -1.4],
                [-1.4, 1.4],
                [1.4, 1.4],
              ];
        const [ox, oy] = offsets[gIdx % offsets.length];
        const token = document.createElement("div");
        token.className = `jm-pawn${idx === st.activePlayerIdx ? " active" : ""}`;
        token.style.left = `${baseLeft + ox}%`;
        token.style.top = `${baseTop + oy}%`;
        token.style.borderColor = p.color;
        token.title = `${p.name} (${p.laps}바퀴 · ${tile.title}) — 드래그해서 원하는 칸으로 이동 가능`;
        token.innerHTML = `<span class="jm-pawn-ico">${p.icon}</span><span class="jm-pawn-tag" style="background:${p.color}">${p.name}</span>`;

        token.addEventListener("pointerdown", (ev) => {
          if (rolling) return;
          ev.preventDefault();
          ev.stopPropagation();
          st.activePlayerIdx = idx;
          const board = document.querySelector(".jm-board-wrap");
          if (!board) return;
          token.classList.add("dragging");
          const onMove = (mv) => {
            const rect = board.getBoundingClientRect();
            const xPct = Math.max(3, Math.min(97, ((mv.clientX - rect.left) / rect.width) * 100));
            const yPct = Math.max(5, Math.min(95, ((mv.clientY - rect.top) / rect.height) * 100));
            token.style.left = `${xPct}%`;
            token.style.top = `${yPct}%`;
          };
          const onUp = (up) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            token.classList.remove("dragging");
            const rect = board.getBoundingClientRect();
            const col = Math.max(0, Math.min(9, Math.floor(((up.clientX - rect.left) / rect.width) * 10)));
            const row = Math.max(0, Math.min(6, Math.floor(((up.clientY - rect.top) / rect.height) * 7)));
            const hit = TILES.find((t) => t.col === col && t.row === row);
            if (hit) {
              p.pos = hit.idx;
              p.pendingBack = hit.kind === "back";
              p.inIsland = hit.kind === "island";
              saveState();
              renderAll();
              renderTileInfo(hit.idx, hit.kind === "back" ? `⬅️ ${p.name} 뒤로 N칸 대기 → ` : `🖐️ ${p.name} 직접 이동 → `);
            } else {
              renderAll();
            }
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });

        layer.appendChild(token);
      });
    });
  }

  function renderPlayersBar() {
    const wrap = document.getElementById("jm-players-bar");
    if (!wrap) return;
    wrap.innerHTML = "";
    st.players.forEach((p, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `jm-player-chip${idx === st.activePlayerIdx ? " active" : ""}`;
      btn.style.borderColor = p.color;
      btn.innerHTML = `<span>${p.icon}</span><strong>${p.name}</strong><span class="muted small">${p.laps}바퀴${p.inIsland ? " 🏝️무인도" : p.skipTurn ? " ⏸️1턴쉼" : ""}</span>`;
      btn.addEventListener("click", () => {
        if (rolling) return;
        st.activePlayerIdx = idx;
        saveState();
        renderAll();
      });
      wrap.appendChild(btn);
    });
  }

  function renderInventoryBar() {
    const host = document.getElementById("jm-inventory-bar");
    if (!host) return;
    host.innerHTML = "";
    st.players.forEach((p) => {
      const card = document.createElement("div");
      card.className = "jm-inv-card";
      card.style.borderColor = p.color;

      const head = document.createElement("div");
      head.className = "jm-inv-head";
      head.innerHTML = `<span>${p.icon}</span><strong>${p.name} 보유 현황</strong>`;
      card.appendChild(head);

      const makeRow = (emoji, label, key) => {
        const row = document.createElement("div");
        row.className = "jm-inv-row";
        const count = Number(p[key] || 0);
        const left = document.createElement("span");
        left.innerHTML = `${emoji} ${label}: <strong>${count}개</strong>`;

        const btns = document.createElement("div");
        btns.className = "row-gap";
        btns.style.gap = "4px";

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "btn btn-outline btn-xs";
        addBtn.textContent = "+";
        addBtn.title = "1개 추가";
        addBtn.addEventListener("click", () => {
          p[key] = Number(p[key] || 0) + 1;
          saveState();
          renderInventoryBar();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-danger btn-xs";
        delBtn.textContent = "삭제";
        delBtn.disabled = count <= 0;
        delBtn.title = "1개 사용/삭제";
        delBtn.addEventListener("click", () => {
          if ((p[key] || 0) <= 0) return;
          p[key] = Number(p[key] || 0) - 1;
          saveState();
          renderInventoryBar();
        });

        btns.appendChild(addBtn);
        btns.appendChild(delBtn);
        row.appendChild(left);
        row.appendChild(btns);
        return row;
      };

      card.appendChild(makeRow("🍾", "킵된 술", "keepAlcohol"));
      card.appendChild(makeRow("🛡️", "1회 방어권", "shields"));
      if (p.inIsland || p.skipTurn) {
        const escBtn = document.createElement("button");
        escBtn.type = "button";
        escBtn.className = "btn btn-pink btn-xs";
        escBtn.disabled = Number(p.shields || 0) <= 0;
        escBtn.textContent = p.inIsland ? "🛡️ 방어권으로 무인도 탈출" : "🛡️ 방어권으로 1턴 쉬기 면제";
        escBtn.addEventListener("click", () => {
          if (rolling || Number(p.shields || 0) <= 0) return;
          p.shields -= 1;
          p.inIsland = false;
          p.skipTurn = false;
          saveState();
          renderAll();
        });
        card.appendChild(escBtn);
      }
      host.appendChild(card);
    });
  }

  function renderTileInfo(pos, prefix = "") {
    const tile = TILES[pos] || TILES[0];
    const titleEl = document.getElementById("jm-tile-title");
    const descEl = document.getElementById("jm-tile-desc");
    if (titleEl) titleEl.textContent = `${prefix}${tile.title}`;
    if (descEl) descEl.textContent = tile.desc;
  }

  function renderTilesHitbox(force = false) {
    const board = document.getElementById("jm-grid-board");
    if (!board || (!force && board.dataset.built === "1")) return;
    board.dataset.built = "1";
    board.querySelectorAll(".jm-cell").forEach((c) => c.remove());
    TILES.forEach((t) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = `jm-cell jm-t-${t.theme}`;
      cell.dataset.tileIdx = String(t.idx);
      cell.style.gridColumn = String(t.col + 1);
      cell.style.gridRow = String(t.row + 1);
      cell.title = `${t.title} — 클릭 시 현재 말 이동`;
      cell.innerHTML = `<span class="jm-cell-ico">${t.icon}</span><span class="jm-cell-lbl">${t.title}</span>`;
      cell.addEventListener("click", () => {
        if (rolling) return;
        const p = st.players[st.activePlayerIdx];
        if (!p) return;
        p.pos = t.idx;
        p.pendingBack = t.kind === "back";
        p.inIsland = t.kind === "island";
        saveState();
        renderAll();
        renderTileInfo(t.idx, t.kind === "back" ? `⬅️ ${p.name} 뒤로 N칸 대기 → ` : `📍 ${p.name} 이동 → `);
      });
      board.appendChild(cell);
    });
  }

  function renderPawnSettings() {
    const host = document.getElementById("jm-pawn-settings-list");
    if (!host) return;
    host.innerHTML = "";
    st.players.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = "jm-pawn-edit-row";

      const nameIn = document.createElement("input");
      nameIn.type = "text";
      nameIn.maxLength = 14;
      nameIn.value = p.name;
      nameIn.placeholder = `말 ${idx + 1} 이름`;
      nameIn.addEventListener("input", () => {
        p.name = nameIn.value.trim() || `말 ${idx + 1}`;
        saveState();
        renderPlayersBar();
        renderPawnsOnBoard();
        renderTopBadges();
      });

      const icoSel = document.createElement("select");
      PAWN_ICONS.forEach((ic) => {
        const opt = document.createElement("option");
        opt.value = ic;
        opt.textContent = ic;
        if (ic === p.icon) opt.selected = true;
        icoSel.appendChild(opt);
      });
      icoSel.addEventListener("change", () => {
        p.icon = icoSel.value;
        saveState();
        renderPlayersBar();
        renderPawnsOnBoard();
      });

      const colIn = document.createElement("input");
      colIn.type = "color";
      colIn.value = p.color;
      colIn.title = "말 색상";
      colIn.addEventListener("input", () => {
        p.color = colIn.value;
        saveState();
        renderPlayersBar();
        renderPawnsOnBoard();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-xs";
      delBtn.textContent = "삭제";
      delBtn.disabled = st.players.length <= 1;
      delBtn.addEventListener("click", () => {
        if (st.players.length <= 1) return;
        st.players.splice(idx, 1);
        if (st.activePlayerIdx >= st.players.length) st.activePlayerIdx = 0;
        saveState();
        renderAll();
        renderPawnSettings();
      });

      row.appendChild(icoSel);
      row.appendChild(nameIn);
      row.appendChild(colIn);
      row.appendChild(delBtn);
      host.appendChild(row);
    });
  }

  function renderCamZone() {
    const zone = document.getElementById("jm-center-cam-zone");
    if (zone) {
      zone.classList.remove("chroma", "off");
      if (st.camMode === "chroma") zone.classList.add("chroma");
      else if (st.camMode === "off") zone.classList.add("off");
    }
    document.querySelectorAll("[data-jm-cam]").forEach((b) => {
      b.classList.toggle("active", b.dataset.jmCam === st.camMode);
    });
  }

  function renderAll() {
    renderTopBadges();
    renderPlayersBar();
    renderInventoryBar();
    renderPawnsOnBoard();
    renderDiceDisplay(st.lastDice);
    renderCamZone();
    const rollBtn = document.getElementById("jm-roll-btn");
    const fsRollBtn = document.getElementById("jm-fs-roll-fab");
    const curP = st.players[st.activePlayerIdx] || st.players[0];
    if (rollBtn) {
      rollBtn.textContent = curP && curP.inIsland
        ? `🏝️ ${curP.name} 무인도 탈출 주사위! (더블)`
        : curP && curP.skipTurn
          ? `⏸️ ${curP.name} 1턴 쉬기 (다음 턴)`
          : curP && curP.pendingBack
            ? `⬅️ ${curP.name} 뒤로 갈 주사위 굴리기!`
            : "🎲 주사위 굴리기";
    }
    if (fsRollBtn) {
      fsRollBtn.textContent = curP && curP.inIsland
        ? `🏝️ 더블 탈출`
        : curP && curP.skipTurn
          ? `⏸️ 1턴 쉬기`
          : curP && curP.pendingBack
            ? `⬅️ 뒤로 굴리기`
            : "🎲 주사위";
    }
    if (curP) {
      document.querySelectorAll(".jm-cell").forEach((c) => {
        c.classList.toggle("current", Number(c.dataset.tileIdx) === curP.pos);
      });
      if (curP.inIsland) {
        renderTileInfo(curP.pos, `🏝️ ${curP.name} 무인도 표류 중 (더블 또는 방어권 탈출): `);
      } else if (curP.skipTurn) {
        renderTileInfo(curP.pos, `⏸️ ${curP.name} 1턴 쉬기 대기 중: `);
      } else if (curP.pendingBack) {
        renderTileInfo(curP.pos, `⬅️ ${curP.name} 뒤로 N칸 대기: `);
      } else {
        renderTileInfo(curP.pos, `현재 위치 (${curP.name}): `);
      }
    }
    document.querySelectorAll("[data-jm-dice]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.jmDice) === st.diceCount);
    });
  }

  function drawGoldenKey() {
    if (rolling) return;
    const card = GOLDEN_KEYS[Math.floor(Math.random() * GOLDEN_KEYS.length)];
    const curP = st.players[st.activePlayerIdx];
    const overlay = document.getElementById("jm-golden-overlay");
    const titleEl = document.getElementById("jm-golden-title");
    const descEl = document.getElementById("jm-golden-desc");
    if (titleEl) titleEl.textContent = card.title;
    if (descEl) descEl.textContent = curP ? `[${curP.name}] ${card.desc}` : card.desc;
    if (overlay) overlay.classList.remove("hidden");
    playTone(587.33, 0.08, "triangle", 0.08, 0);
    playTone(783.99, 0.08, "triangle", 0.08, 0.07);
    playTone(1046.5, 0.16, "triangle", 0.09, 0.14);

    if (curP) {
      if (card.effect === "clear_keep") {
        curP.keepAlcohol = 0;
      } else if (card.effect === "add_shields_2") {
        curP.shields = Number(curP.shields || 0) + 2;
      } else if (card.effect === "warp_start") {
        curP.pos = 0;
        curP.laps = Number(curP.laps || 0) + 1;
        curP.inIsland = false;
        curP.pendingBack = false;
        st.lastLapNotice = `🎉 ${curP.name} ${curP.laps}바퀴 돌았습니다!`;
      } else if (card.effect === "skip_turn") {
        curP.skipTurn = true;
      } else if (card.effect === "double_keep") {
        const curK = Number(curP.keepAlcohol || 0);
        curP.keepAlcohol = curK > 0 ? curK * 2 : 1;
      } else if (card.effect === "lose_shield") {
        if (Number(curP.shields || 0) > 0) {
          curP.shields -= 1;
        } else if (descEl) {
          descEl.textContent = `[${curP.name}] 방어권이 없어 소주 반 잔 벌칙! 🍶`;
        }
      }
      saveState();
      renderAll();
    }
  }

  const PIP_MAP = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };

  let centerDiceHideTimer = null;

  function hideCenterResult() {
    const card = document.getElementById("jm-center-result-card");
    if (card) card.classList.add("hidden");
  }

  function showCenterResult(p, tile, note = "") {
    const stage = document.getElementById("jm-center-dice-stage");
    if (stage) stage.classList.add("hidden");
    const card = document.getElementById("jm-center-result-card");
    const pawnEl = document.getElementById("jm-cr-pawn");
    const icoEl = document.getElementById("jm-cr-ico");
    const titleEl = document.getElementById("jm-cr-title");
    const descEl = document.getElementById("jm-cr-desc");
    if (pawnEl) {
      pawnEl.textContent = `${p.icon} ${p.name}${note ? ` · ${note}` : ""}`;
      pawnEl.style.borderColor = p.color;
    }
    if (icoEl) icoEl.textContent = tile.icon || "🎲";
    if (titleEl) titleEl.textContent = tile.title;
    if (descEl) descEl.textContent = tile.desc;
    if (card) card.classList.remove("hidden");
  }

  const TARGET_ROT = {
    1: [0, 0],
    2: [-90, 0],
    3: [0, -90],
    4: [0, 90],
    5: [90, 0],
    6: [0, 180],
  };

  function build3DCube(initialRot) {
    const wrap = document.createElement("div");
    wrap.className = "jm-die-wrap tossing";
    const shadow = document.createElement("div");
    shadow.className = "jm-die-shadow";
    const cube = document.createElement("div");
    cube.className = "jm-3d-cube";
    cube.style.transform = `rotateX(${initialRot[0]}deg) rotateY(${initialRot[1]}deg) rotateZ(${initialRot[2]}deg)`;

    for (let f = 1; f <= 6; f++) {
      const face = document.createElement("div");
      face.className = `jm-cube-face jm-face-${f}`;
      const active = PIP_MAP[f] || [4];
      for (let i = 0; i < 9; i++) {
        const pip = document.createElement("span");
        pip.className = "jm-pip";
        if (active.includes(i)) {
          pip.classList.add("on");
          if (f === 1) pip.classList.add("red");
        }
        face.appendChild(pip);
      }
      cube.appendChild(face);
    }
    wrap.appendChild(shadow);
    wrap.appendChild(cube);
    return { wrap, cube };
  }

  async function throwCenter3DDice(finalValues) {
    const stage = document.getElementById("jm-center-dice-stage");
    if (!stage) return;
    if (centerDiceHideTimer) {
      clearTimeout(centerDiceHideTimer);
      centerDiceHideTimer = null;
    }
    stage.classList.remove("hidden");
    stage.innerHTML = "";
    const cubes = finalValues.map((_, idx) => {
      const startRot = [
        -120 + idx * 45,
        -180 + idx * 60,
        -35 + idx * 25,
      ];
      const built = build3DCube(startRot);
      stage.appendChild(built.wrap);
      return built;
    });

    void stage.offsetWidth;
    cubes.forEach(({ cube }, idx) => {
      const v = finalValues[idx];
      const [rx, ry] = TARGET_ROT[v] || [0, 0];
      const spinX = rx + 720;
      const spinY = ry + 720 + idx * 360;
      cube.style.transform = `rotateX(${spinX}deg) rotateY(${spinY}deg) rotateZ(0deg)`;
    });

    await new Promise((r) => setTimeout(r, 680));
  }

  async function stepPawn(p, delta) {
    const dir = delta >= 0 ? 1 : -1;
    const total = Math.abs(delta);
    for (let s = 0; s < total; s++) {
      const prev = p.pos;
      p.pos = (p.pos + dir + TILES.length) % TILES.length;
      if (dir > 0 && (prev > p.pos || p.pos === 0)) {
        p.laps += 1;
        st.lastLapNotice = `🎉 ${p.name} ${p.laps}바퀴 돌았습니다!`;
        playTone(587.33, 0.1, "triangle", 0.09, 0);
        playTone(783.99, 0.16, "triangle", 0.1, 0.09);
      } else {
        playTone(dir > 0 ? 520 : 340, 0.04, "sine", 0.05);
      }
      renderPawnsOnBoard();
      renderTopBadges();
      await new Promise((r) => setTimeout(r, 140));
    }
  }

  async function rollDice() {
    if (rolling) return;
    const p = st.players[st.activePlayerIdx];
    if (!p) return;

    rolling = true;
    hideCenterResult();
    const rollBtn = document.getElementById("jm-roll-btn");
    const fsRollBtn = document.getElementById("jm-fs-roll-fab");
    if (rollBtn) rollBtn.disabled = true;
    if (fsRollBtn) fsRollBtn.disabled = true;

    if (p.skipTurn) {
      p.skipTurn = false;
      const skipTile = { icon: "⏸️", title: "1턴 쉬기 완료", desc: "이번 턴을 쉬고 다음 턴부터 다시 굴립니다!" };
      showCenterResult(p, skipTile, "1턴 휴식");
      if (st.players.length > 1) {
        st.activePlayerIdx = (st.activePlayerIdx + 1) % st.players.length;
      }
      saveState();
      renderAll();
      rolling = false;
      if (rollBtn) rollBtn.disabled = false;
      if (fsRollBtn) fsRollBtn.disabled = false;
      return;
    }

    const wasInIsland = Boolean(p.inIsland);
    const count = wasInIsland ? Math.max(2, st.diceCount) : st.diceCount;
    const finalDice = Array.from({ length: count }, () => Math.floor(Math.random() * 6) + 1);
    st.lastDice = finalDice;
    const steps = finalDice.reduce((a, b) => a + b, 0);

    playTone(320, 0.05, "triangle", 0.06, 0);
    playTone(420, 0.05, "triangle", 0.06, 0.08);
    playTone(520, 0.07, "triangle", 0.07, 0.18);
    await throwCenter3DDice(finalDice);
    renderDiceDisplay(finalDice);

    if (wasInIsland) {
      const isDouble = finalDice.length >= 2 && finalDice.every((v) => v === finalDice[0]);
      if (!isDouble) {
        showCenterResult(p, TILES[p.pos], `더블 실패 (${finalDice.join(", ")}) · 탈출 못함!`);
        if (st.players.length > 1) {
          st.activePlayerIdx = (st.activePlayerIdx + 1) % st.players.length;
        }
        saveState();
        renderAll();
        rolling = false;
        if (rollBtn) rollBtn.disabled = false;
        if (fsRollBtn) fsRollBtn.disabled = false;
        return;
      }
      p.inIsland = false;
    }

    const isBack = Boolean(p.pendingBack);
    p.pendingBack = false;
    await stepPawn(p, isBack ? -steps : steps);

    const landedTile = TILES[p.pos];
    if (landedTile.kind === "keep") {
      p.keepAlcohol = Number(p.keepAlcohol || 0) + 1;
    } else if (landedTile.kind === "shield") {
      p.shields = Number(p.shields || 0) + 1;
    }
    if (landedTile.kind === "island") {
      p.inIsland = true;
      renderTileInfo(p.pos, `🏝️ ${p.name} (${steps}칸 이동) → 무인도 표류! · `);
      showCenterResult(p, landedTile, `${steps}칸 이동 · 더블/방어권 탈출`);
      if (st.players.length > 1) {
        st.activePlayerIdx = (st.activePlayerIdx + 1) % st.players.length;
      }
    } else if (landedTile.kind === "back" && !isBack) {
      // "뒤로 N칸 (다음 숫자만큼)": keep turn & roll once more to go backward
      p.pendingBack = true;
      renderTileInfo(p.pos, `⬅️ ${p.name} (${steps}칸 이동) → 주사위 1번 더 굴려 뒤로 이동! · `);
      showCenterResult(p, landedTile, `${steps}칸 이동 · 뒤로 갈 주사위 굴리기!`);
    } else if (landedTile.kind === "bonus") {
      renderTileInfo(p.pos, `🎲 ${p.name} 보너스! 한 번 더! → `);
      showCenterResult(p, landedTile, `${steps}칸 이동 · 한 번 더!`);
    } else if (landedTile.kind === "golden") {
      renderTileInfo(p.pos, `🔑 ${p.name} (${steps}칸 이동) → 황금키 당첨! · `);
      showCenterResult(p, landedTile, `${steps}칸 이동`);
      if (st.players.length > 1) {
        st.activePlayerIdx = (st.activePlayerIdx + 1) % st.players.length;
      }
      saveState();
      renderAll();
      rolling = false;
      if (rollBtn) rollBtn.disabled = false;
      if (fsRollBtn) fsRollBtn.disabled = false;
      drawGoldenKey();
      return;
    } else {
      const moveNote = isBack ? `뒤로 ${steps}칸` : `${steps}칸 이동`;
      renderTileInfo(p.pos, `🎲 ${p.name} (${moveNote}) → `);
      showCenterResult(p, landedTile, moveNote);
      if (st.players.length > 1) {
        st.activePlayerIdx = (st.activePlayerIdx + 1) % st.players.length;
      }
    }
    saveState();
    renderAll();

    rolling = false;
    if (rollBtn) rollBtn.disabled = false;
    if (fsRollBtn) fsRollBtn.disabled = false;
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    const rollBtn = document.getElementById("jm-roll-btn");
    if (rollBtn) rollBtn.addEventListener("click", rollDice);
    const fsRollBtn = document.getElementById("jm-fs-roll-fab");
    if (fsRollBtn) fsRollBtn.addEventListener("click", rollDice);

    const crCard = document.getElementById("jm-center-result-card");
    if (crCard) crCard.addEventListener("click", hideCenterResult);

    const gkBtn = document.getElementById("jm-golden-key-btn");
    if (gkBtn) gkBtn.addEventListener("click", drawGoldenKey);

    const gkClose = document.getElementById("jm-golden-close-btn");
    const gkOverlay = document.getElementById("jm-golden-overlay");
    if (gkClose && gkOverlay) {
      gkClose.addEventListener("click", () => gkOverlay.classList.add("hidden"));
      gkOverlay.addEventListener("click", (e) => {
        if (e.target === gkOverlay) gkOverlay.classList.add("hidden");
      });
    }

    document.querySelectorAll("[data-jm-cam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        st.camMode = btn.dataset.jmCam || "dark";
        saveState();
        renderCamZone();
      });
    });

    document.querySelectorAll("[data-jm-dice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (rolling) return;
        st.diceCount = Number(btn.dataset.jmDice) || 2;
        st.lastDice = Array.from({ length: st.diceCount }, () => 1);
        saveState();
        renderAll();
      });
    });

    const toggleSetupBtn = document.getElementById("jm-pawn-setup-toggle");
    const setupDrawer = document.getElementById("jm-pawn-setup-drawer");
    if (toggleSetupBtn && setupDrawer) {
      toggleSetupBtn.addEventListener("click", () => {
        setupDrawer.classList.toggle("hidden");
        if (!setupDrawer.classList.contains("hidden")) renderPawnSettings();
      });
    }

    const addPawnBtn = document.getElementById("jm-add-pawn-btn");
    if (addPawnBtn) {
      addPawnBtn.addEventListener("click", () => {
        if (st.players.length >= 4) return;
        const n = st.players.length;
        st.players.push({
          id: Date.now(),
          name: `참가자${n + 1}`,
          icon: PAWN_ICONS[n % PAWN_ICONS.length],
          color: PAWN_COLORS[n % PAWN_COLORS.length],
          pos: 0,
          laps: 0,
          pendingBack: false,
          inIsland: false,
          skipTurn: false,
          keepAlcohol: 0,
          shields: 0,
        });
        saveState();
        renderAll();
        renderPawnSettings();
      });
    }

    const shuffleBtn = document.getElementById("jm-shuffle-btn");
    if (shuffleBtn) {
      shuffleBtn.addEventListener("click", () => {
        if (rolling) return;
        st.tileOrder = makeRandomTileOrder();
        rebuildTiles(st.tileOrder);
        st.players.forEach((p) => {
          p.pendingBack = TILES[p.pos]?.kind === "back";
        });
        saveState();
        renderTilesHitbox(true);
        renderAll();
      });
    }

    const resetBtn = document.getElementById("jm-reset-btn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (rolling) return;
        hideCenterResult();
        st.players.forEach((p) => {
          p.pos = 0;
          p.laps = 0;
          p.pendingBack = false;
          p.inIsland = false;
          p.skipTurn = false;
          p.keepAlcohol = 0;
          p.shields = 0;
        });
        st.activePlayerIdx = 0;
        st.lastLapNotice = "";
        saveState();
        renderAll();
      });
    }

    const soundBtn = document.getElementById("jm-sound-btn");
    if (soundBtn) {
      soundBtn.addEventListener("click", () => {
        soundOn = !soundOn;
        soundBtn.textContent = soundOn ? "🔊 효과음 ON" : "🔇 효과음 OFF";
      });
    }

    const fsBtn = document.getElementById("jm-fullscreen-btn");
    const shell = document.querySelector(".jm-shell");
    if (fsBtn && shell) {
      const syncFsBtn = () => {
        const isFs = Boolean(document.fullscreenElement === shell || shell.classList.contains("jm-fs"));
        fsBtn.textContent = isFs ? "✕ 전체화면 종료" : "⛶ 전체화면";
      };
      fsBtn.addEventListener("click", async () => {
        const isNativeFs = document.fullscreenElement === shell;
        const isCssFs = shell.classList.contains("jm-fs");
        if (isNativeFs) {
          try {
            await document.exitFullscreen();
          } catch (_) {}
          shell.classList.remove("jm-fs");
        } else if (isCssFs) {
          shell.classList.remove("jm-fs");
        } else {
          try {
            if (shell.requestFullscreen) {
              await shell.requestFullscreen();
            } else {
              shell.classList.add("jm-fs");
            }
          } catch (_) {
            shell.classList.add("jm-fs");
          }
        }
        syncFsBtn();
      });
      document.addEventListener("fullscreenchange", syncFsBtn);
    }
  }

  window.ChaeonJurumable = {
    initPage() {
      bindEvents();
      renderTilesHitbox();
      renderAll();
    },
  };
})();
