(() => {
  const _initNow = new Date();
  const state = {
    user: null,
    csrfToken: null,
    page: "home",
    boardTab: "all",
    boardSort: "latest",
    noticeSubTab: "soop",
    noticePage: 1,
    ledgerPage: 1,
    sigCategory: "all",
    sigSort: "asc",
    sigKeyword: "",
    allSignatures: [],
    boardTabs: [
      { id: "free", label: "자유게시판" },
      { id: "fanart", label: "팬아트" },
      { id: "clip", label: "레전드 클립" },
      { id: "qna", label: "질문/건의" },
      { id: "emoticon", label: "😊 이모티콘" },
    ],
    calYear: _initNow.getFullYear(),
    calMonth: _initNow.getMonth() + 1, // 1-12
    streamStatus: null,
  };

  const TAB_LABELS = {
    notice: "공지",
    free: "자유",
    fanart: "팬아트",
    clip: "클립",
    qna: "질문/건의",
    emoticon: "이모티콘",
  };

  const CAL_CAT_LABELS = {
    live: "정규방송",
    collab: "합방",
    event: "이벤트",
    rest: "휴방",
  };

  // Safe DOM helper (never uses innerHTML for untrusted text)
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "className") node.className = v;
      else if (k === "textContent") node.textContent = v;
      else if (k === "dataset") Object.assign(node.dataset, v);
      else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === undefined || v === null || v === false) {
        continue;
      } else if (v === true) {
        node.setAttribute(k, "");
      } else {
        node.setAttribute(k, v);
      }
    }
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.add("hidden"), 2800);
  }

  async function api(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };
    const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
    if (options.body !== undefined && !isFormData) {
      headers["Content-Type"] = "application/json";
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && state.csrfToken) {
      headers["X-CSRF-Token"] = state.csrfToken;
    }
    const res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
      body: options.body !== undefined ? (isFormData ? options.body : JSON.stringify(options.body)) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      let msg = `요청 처리 중 오류가 발생했습니다. (HTTP ${res.status})`;
      if (typeof data.detail === "string") msg = data.detail;
      else if (Array.isArray(data.detail)) msg = data.detail.map((d) => d.msg || JSON.stringify(d)).join(", ");
      throw new Error(msg);
    }
    return data;
  }

  function formatDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16).replace("T", " ");
    const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 16).replace("T", " ");
  }

  // Modal helpers
  function openModal(title, contentNode) {
    document.getElementById("modal-title").textContent = title;
    const body = document.getElementById("modal-body");
    clear(body);
    body.appendChild(contentNode);
    document.getElementById("modal-backdrop").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modal-backdrop").classList.add("hidden");
    const params = new URLSearchParams(window.location.search);
    if (params.has("post")) {
      history.replaceState(null, "", window.location.pathname);
    }
  }

  // Auth & Header UI
  async function refreshMe() {
    const data = await api("/api/auth/me");
    state.user = data.user;
    state.csrfToken = data.csrf_token;
    renderAuthArea();
    renderHomeUserBox();
    renderSoopLinkSection();
    loadEmoticons();
  }

  const PROFILE_MARKS = {
    0: { icon: "🐶", label: "Lv.0 개돼지" },
    1: { icon: "🏝️", label: "Lv.1 온딴섬" },
    2: { icon: "⛓️", label: "Lv.2 죄수번호 486" },
    3: { icon: "🧹", label: "Lv.3 하녀" },
    4: { icon: "👑", label: "Lv.4 공주" },
    5: { icon: "👑", label: "Lv.5 여왕" },
  };
  const PROFILE_ENHANCE_RATES = { 0: 60, 1: 40, 2: 25, 3: 12, 4: 5 };

  function getProfileRankName(level) {
    const meta = PROFILE_MARKS[Number(level || 0)];
    return meta ? meta.label.replace(/^Lv\.\d+\s*/, "") : "개돼지";
  }

  const PRINCESS_CROWN_SVG =
    '<svg viewBox="0 0 24 20" width="18" height="15" aria-hidden="true">' +
    '<path d="M2 15 L4 6 L9 10 L12 3 L15 10 L20 6 L22 15 Z" fill="#f9a8d4" stroke="#ec4899" stroke-width="1.4" stroke-linejoin="round"/>' +
    '<rect x="2" y="15.5" width="20" height="2.6" rx="1.2" fill="#f472b6" stroke="#db2777" stroke-width="1"/>' +
    '<circle cx="12" cy="3" r="1.6" fill="#fff1f2" stroke="#ec4899" stroke-width="1"/>' +
    '<circle cx="4" cy="6" r="1.2" fill="#fde047"/>' +
    '<circle cx="20" cy="6" r="1.2" fill="#fde047"/>' +
    '<circle cx="12" cy="11.5" r="1.7" fill="#fdf2f8" stroke="#db2777" stroke-width="0.9"/>' +
    "</svg>";

  const QUEEN_CROWN_SVG =
    '<svg viewBox="0 0 26 22" width="21" height="18" aria-hidden="true">' +
    '<path d="M2 16 L3.5 6 L8 11 L13 2.5 L18 11 L22.5 6 L24 16 Z" fill="#facc15" stroke="#b45309" stroke-width="1.4" stroke-linejoin="round"/>' +
    '<rect x="2" y="16.5" width="22" height="3.2" rx="1.4" fill="#f59e0b" stroke="#92400e" stroke-width="1"/>' +
    '<circle cx="13" cy="2.5" r="1.9" fill="#f43f5e" stroke="#fff" stroke-width="0.8"/>' +
    '<circle cx="3.5" cy="6" r="1.4" fill="#fef08a"/>' +
    '<circle cx="22.5" cy="6" r="1.4" fill="#fef08a"/>' +
    '<circle cx="8.5" cy="13" r="1.4" fill="#38bdf8"/>' +
    '<circle cx="13" cy="12" r="1.8" fill="#ec4899" stroke="#fff" stroke-width="0.7"/>' +
    '<circle cx="17.5" cy="13" r="1.4" fill="#38bdf8"/>' +
    "</svg>";

  function createRoleBadge(role) {
    if (role === "admin") {
      const span = el("span", {
        className: "role-badge role-badge-broadcaster",
        title: "방송인 공식 인증",
      });
      span.innerHTML =
        `<svg viewBox="0 0 24 24" aria-hidden="true">` +
        `<circle cx="12" cy="12" r="10.5" fill="#ec4899"/>` +
        `<path d="M7.8 12.2l2.8 2.8 5.6-5.8" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</svg>`;
      return span;
    }
    if (role === "staff") {
      const span = el("span", {
        className: "role-badge role-badge-staff",
        title: "관리자",
      });
      span.innerHTML =
        `<svg viewBox="0 0 24 24" aria-hidden="true">` +
        `<path d="M12 2.2l7.8 3.3v5.9c0 4.9-3.3 9.3-7.8 10.7-4.5-1.4-7.8-5.8-7.8-10.7V5.5L12 2.2z" fill="#1e293b"/>` +
        `<path d="M9 12.1l2.1 2.1 4-4.2" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</svg>`;
      return span;
    }
    return null;
  }

  function createProfileMark(level) {
    if (level === null || level === undefined || level === "") return null;
    const lv = Number(level);
    if (!Number.isFinite(lv) || lv < 0 || lv > 5) return null;
    const meta = PROFILE_MARKS[lv];
    const span = el("span", {
      className: `profile-mark profile-lv-${lv}`,
      title: meta.label,
    });
    if (lv === 4) {
      span.innerHTML = PRINCESS_CROWN_SVG;
    } else if (lv === 5) {
      span.innerHTML = QUEEN_CROWN_SVG;
    } else {
      span.textContent = meta.icon;
    }
    return span;
  }

  function openProfileEnhanceModal() {
    if (!state.user) return showToast("로그인 후 이용할 수 있습니다.");
    const wrap = el("div", { className: "form-stack" });

    const renderEnhanceBody = () => {
      clear(wrap);
      const lv = Number(state.user.profile_level || 0);
      const tickets = Number(state.user.profile_tickets || 0);
      const nextRate = PROFILE_ENHANCE_RATES[lv];
      const curMeta = PROFILE_MARKS[lv];
      const nextMeta = PROFILE_MARKS[lv + 1];

      const previewBox = el("div", { className: "info-box", style: "text-align:center; padding:18px" }, [
        el("div", { className: "muted small", textContent: "현재 내 닉네임 뱃지" }),
        el("div", { style: "font-size:1.35rem; font-weight:800; margin:10px 0" }, [
          createProfileMark(lv) || el("span", { textContent: "👤 " }),
          el("span", { textContent: state.user.nickname }),
        ]),
        el("div", { className: "badge-pink", textContent: curMeta ? curMeta.label : `Lv.${lv}` }),
      ]);

      const infoRow = el("div", { className: "list-item row-between" }, [
        el("span", { textContent: "보유 프로필 강화권" }),
        el("strong", { style: "color:var(--pink-600)", textContent: `${tickets}장` }),
      ]);

      const probRow = el("div", { className: "list-item row-between" }, [
        el("span", { textContent: lv >= 5 ? "강화 상태" : `다음 단계 (${curMeta.label} → ${nextMeta ? nextMeta.label : ""})` }),
        el("strong", { textContent: lv >= 5 ? "최고 등급 [여왕] 달성!" : `성공 확률 ${nextRate}%` }),
      ]);

      const rankChips = [0, 1, 2, 3, 4, 5].map((rLv) => {
        const rm = PROFILE_MARKS[rLv];
        const rateTxt = rLv > 0 ? ` (${PROFILE_ENHANCE_RATES[rLv - 1]}%)` : "";
        return el("span", { className: "suika-evo-chip" }, [
          createProfileMark(rLv),
          document.createTextNode(`${rm.label.replace(/^Lv\.\d+\s*/, "")}${rateTxt}`),
        ]);
      });

      const tableCard = el("div", { className: "form-stack" }, [
        el("div", { className: "suika-evo-strip" }, rankChips),
        el("div", { className: "muted small", textContent: "⚠️ 강화 실패 시 레벨이 1단계 하락합니다! (Lv.0 개돼지 미만으로는 내려가지 않음)" }),
      ]);

      const btnRow = el("div", { className: "row-gap", style: "justify-content:flex-end" });
      if (lv < 5) {
        const enhanceBtn = el("button", {
          type: "button",
          className: "btn btn-pink",
          textContent: tickets > 0 ? `✨ 강화하기 (${nextRate}%)` : "강화권이 없습니다",
          disabled: tickets <= 0,
          onClick: async () => {
            enhanceBtn.disabled = true;
            try {
              const res = await api("/api/profile/enhance", { method: "POST" });
              state.user.profile_level = res.new_level;
              state.user.profile_tickets = res.profile_tickets;
              renderAuthArea();
              renderHomeUserBox();
              showToast(res.message);
              renderEnhanceBody();
            } catch (err) {
              showToast(err.message);
              enhanceBtn.disabled = false;
            }
          },
        });
        btnRow.appendChild(enhanceBtn);
      }
      if (tickets <= 0 && lv < 5) {
        btnRow.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "🛍️ 상점으로 이동",
            onClick: () => {
              closeModal();
              switchPage("points");
              const shopPill = document.querySelector('#points-subtabs .pill[data-ptab="shop"]');
              if (shopPill) shopPill.click();
            },
          })
        );
      }

      wrap.appendChild(previewBox);
      wrap.appendChild(infoRow);
      wrap.appendChild(probRow);
      wrap.appendChild(tableCard);
      wrap.appendChild(btnRow);
    };

    renderEnhanceBody();
    openModal("✨ 프로필 뱃지", wrap);
  }

  function createAvatarNode(avatarUrl, size = 34) {
    const wrap = document.createElement("span");
    wrap.className = "user-avatar-node";
    wrap.style.width = `${size}px`;
    wrap.style.height = `${size}px`;
    if (avatarUrl) {
      const img = document.createElement("img");
      img.src = avatarUrl;
      img.alt = "프로필";
      wrap.appendChild(img);
    } else {
      const iconSize = Math.max(14, Math.round(size * 0.62));
      wrap.innerHTML = `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2.25c-4.42 0-8 2.24-8 5v.75h16v-.75c0-2.76-3.58-5-8-5z"/></svg>`;
    }
    return wrap;
  }

  function getThemeMode() {
    try {
      const saved = localStorage.getItem("chaeon_theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch (_) {}
    return "light";
  }

  function syncThemeSegmentUI(mode) {
    const seg = document.getElementById("md-theme-segment");
    if (!seg) return;
    seg.querySelectorAll("[data-theme-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeMode === mode);
    });
  }

  function applyTheme(modeOrBool) {
    const mode =
      typeof modeOrBool === "string"
        ? modeOrBool
        : modeOrBool
          ? "dark"
          : "light";
    const prefersDark =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = mode === "dark" || (mode === "system" && prefersDark);
    document.body.classList.toggle("dark-mode", isDark);
    try {
      localStorage.setItem("chaeon_theme", mode);
    } catch (_) {}
    syncThemeSegmentUI(mode);
  }

  function isDarkTheme() {
    return document.body.classList.contains("dark-mode");
  }

  function renderMenuDrawerUser() {
    const panel = document.getElementById("md-user-panel");
    if (!panel) return;
    clear(panel);

    if (state.user) {
      const lv = Number(state.user.profile_level || 0);
      const markEl = createProfileMark(lv);
      const subRow = el("div", { className: "md-profile-sub" }, [
        markEl || document.createTextNode("👤 "),
        document.createTextNode(`${getProfileRankName(lv)} · ${(state.user.points || 0).toLocaleString()}P`),
      ]);

      panel.appendChild(
        el(
          "button",
          {
            type: "button",
            className: "md-profile-row",
            onClick: () => {
              closeMenuDrawer();
              switchPage("account");
            },
          },
          [
            createAvatarNode(state.user.avatar_url, 46),
            el("div", { className: "md-profile-meta" }, [
              el("div", { className: "md-profile-name", style: { display: "flex", alignItems: "center", gap: "5px" } }, [
                el("span", { textContent: state.user.nickname }),
                createRoleBadge(state.user.role),
              ]),
              subRow,
            ]),
            el("span", { className: "md-chevron", textContent: "›" }),
          ]
        )
      );

      panel.appendChild(
        el("div", { className: "md-quick-row" }, [
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                openMyProfileModal();
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "📝" }), el("span", { textContent: "내 글" })]
          ),
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                switchPage("account");
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "👤" }), el("span", { textContent: "내 계정" })]
          ),
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                openPushSettingsModal();
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "⚙️" }), el("span", { textContent: "설정" })]
          ),
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: async () => {
                closeMenuDrawer();
                await api("/api/auth/logout", { method: "POST" });
                state.user = null;
                state.csrfToken = null;
                showToast("로그아웃되었습니다.");
                renderAuthArea();
                renderHomeUserBox();
                renderSoopLinkSection();
                if (state.page === "admin" || state.page === "account") switchPage("home");
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "↪️" }), el("span", { textContent: "로그아웃" })]
          ),
        ])
      );
    } else {
      panel.appendChild(
        el(
          "button",
          {
            type: "button",
            className: "md-profile-row",
            onClick: () => {
              closeMenuDrawer();
              showLoginModal();
            },
          },
          [
            createAvatarNode(null, 46),
            el("div", { className: "md-profile-meta" }, [
              el("div", { className: "md-profile-name", textContent: "로그인이 필요합니다" }),
              el("div", { className: "md-profile-sub", textContent: "로그인하고 포인트를 적립해 보세요" }),
            ]),
            el("span", { className: "md-chevron", textContent: "›" }),
          ]
        )
      );

      panel.appendChild(
        el("div", { className: "md-quick-row cols-3" }, [
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                showLoginModal();
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "🔑" }), el("span", { textContent: "로그인" })]
          ),
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                showRegisterModal();
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "✨" }), el("span", { textContent: "회원가입" })]
          ),
          el(
            "button",
            {
              type: "button",
              className: "md-quick-btn",
              onClick: () => {
                closeMenuDrawer();
                openPushSettingsModal();
              },
            },
            [el("span", { className: "md-quick-ico", textContent: "⚙️" }), el("span", { textContent: "설정" })]
          ),
        ])
      );
    }
  }

  function renderAuthArea() {
    const area = document.getElementById("auth-area");
    const adminBtn = document.getElementById("nav-admin-btn");
    const noticeWriteBtn = document.getElementById("notice-write-btn");
    clear(area);

    if (state.user) {
      refreshHeaderNotifications();
      const lv = Number(state.user.profile_level || 0);
      const markEl = createProfileMark(lv);
      const initial = (state.user.nickname || "회").slice(0, 1);

      const profileWrap = el("div", { className: "header-icon-wrap", id: "header-profile-wrap" });
      const profileBtn = el("button", {
        type: "button",
        id: "header-profile-btn",
        className: "header-icon-btn",
        title: `${state.user.nickname} · 내 프로필 메뉴`,
      });
      if (state.user.avatar_url) {
        profileBtn.style.padding = "0";
        profileBtn.style.overflow = "hidden";
        profileBtn.appendChild(createAvatarNode(state.user.avatar_url, 34));
      } else {
        profileBtn.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>`;
      }

      const profileDd = el("div", { id: "header-profile-dropdown", className: "header-dropdown header-profile-dropdown hidden" }, [
        el("div", { className: "hp-head" }, [
          createAvatarNode(state.user.avatar_url, 38),
          el("div", { style: { minWidth: "0" } }, [
            el("div", { style: { display: "flex", alignItems: "center", gap: "5px" } }, [
              el("strong", { style: { fontSize: "0.95rem" }, textContent: state.user.nickname }),
              createRoleBadge(state.user.role),
            ]),
            el("div", { className: "hp-sub" }, [
              markEl || document.createTextNode("👤 "),
              document.createTextNode(`${getProfileRankName(lv)} · ${state.user.points.toLocaleString()}P`),
            ]),
          ]),
        ]),
        el("div", { className: "hp-divider" }),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              openProfileEnhanceModal();
            },
          },
          [
            el("span", { textContent: "✨" }),
            el("span", { textContent: `프로필 뱃지 · 강화${state.user.profile_tickets ? ` (${state.user.profile_tickets}장)` : ""}` }),
          ]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              switchPage("account");
            },
          },
          [el("span", { textContent: "⚙️" }), el("span", { textContent: "내 계정 (프로필 · 사진)" })]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              openMyProfileModal();
            },
          },
          [el("span", { textContent: "📝" }), el("span", { textContent: "내 글 · 댓글 보기" })]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              switchPage("emoticons");
            },
          },
          [el("span", { textContent: "🎀" }), el("span", { textContent: "내 이모티콘" })]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              switchPage("points");
            },
          },
          [el("span", { textContent: "🪙" }), el("span", { textContent: "포인트 · SOOP 연동" })]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: () => {
              closeHeaderDropdowns();
              openPushSettingsModal();
            },
          },
          [el("span", { textContent: "🔔" }), el("span", { textContent: "푸시 알림 설정" })]
        ),
        el(
          "button",
          {
            type: "button",
            className: "hp-item",
            onClick: (e) => {
              const nextDark = !isDarkTheme();
              applyTheme(nextDark);
              const labelSpan = e.currentTarget.querySelectorAll("span")[1];
              const iconSpan = e.currentTarget.querySelectorAll("span")[0];
              if (iconSpan) iconSpan.textContent = nextDark ? "☀️" : "🌙";
              if (labelSpan) labelSpan.textContent = nextDark ? "라이트 모드" : "다크 모드";
              showToast(nextDark ? "🌙 다크 모드가 켜졌습니다." : "☀️ 라이트 모드가 켜졌습니다.");
            },
          },
          [
            el("span", { textContent: isDarkTheme() ? "☀️" : "🌙" }),
            el("span", { textContent: isDarkTheme() ? "라이트 모드" : "다크 모드" }),
          ]
        ),
        el("div", { className: "hp-divider" }),
        el(
          "button",
          {
            type: "button",
            className: "hp-item hp-logout",
            onClick: async () => {
              closeHeaderDropdowns();
              await api("/api/auth/logout", { method: "POST" });
              state.user = null;
              state.csrfToken = null;
              showToast("로그아웃되었습니다.");
              renderAuthArea();
              renderHomeUserBox();
              renderSoopLinkSection();
              if (state.page === "admin") switchPage("home");
            },
          },
          [el("span", { textContent: "🚪" }), el("span", { textContent: "로그아웃" })]
        ),
      ]);

      profileBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = profileDd.classList.contains("hidden");
        closeHeaderDropdowns(willOpen ? "header-profile-dropdown" : "");
        profileDd.classList.toggle("hidden", !willOpen);
      });

      profileWrap.appendChild(profileBtn);
      profileWrap.appendChild(profileDd);
      area.appendChild(profileWrap);
      const isAdmin = state.user.role === "admin" || state.user.role === "staff";
      adminBtn.classList.toggle("hidden", !isAdmin);
      noticeWriteBtn.classList.toggle("hidden", !isAdmin);
      if (window.ChaeonPlaylist) window.ChaeonPlaylist.setAdmin(isAdmin);
    } else {
      adminBtn.classList.add("hidden");
      noticeWriteBtn.classList.add("hidden");
      if (window.ChaeonPlaylist) window.ChaeonPlaylist.setAdmin(false);
      area.appendChild(
        el("button", {
          className: "btn btn-outline btn-sm",
          textContent: "로그인",
          onClick: showLoginModal,
        })
      );
      area.appendChild(
        el("button", {
          className: "btn btn-pink btn-sm",
          textContent: "회원가입",
          onClick: showRegisterModal,
        })
      );
    }
    renderMenuDrawerUser();
  }

  function renderHomeUserBox() {
    const ptsEl = document.getElementById("home-points");
    const soopEl = document.getElementById("home-soop-status");
    const shopPtsEl = document.getElementById("shop-my-points");
    if (state.user) {
      refreshHeaderNotifications();
      ptsEl.textContent = `${state.user.points.toLocaleString()} P`;
      shopPtsEl.textContent = `보유: ${state.user.points.toLocaleString()} P`;
      soopEl.textContent = state.user.soop_verified
        ? `SOOP 연동됨 (${state.user.soop_id})`
        : "SOOP 미연동 (포인트 탭에서 연동)";
    } else {
      ptsEl.textContent = "- P";
      shopPtsEl.textContent = "보유: - P";
      soopEl.textContent = "로그인 후 출석/연동 가능";
    }
  }

  async function openMyProfileModal() {
    if (!state.user) return;
    try {
      const data = await api("/api/me/activity");
      const u = data.user;
      const myPosts = data.posts || [];
      const myComments = data.comments || [];
      const ROLE_LABEL = { admin: "방송인(주인)", staff: "관리자(매니저)", user: "일반팬" };

      const pushRow = el("div", { className: "row-gap mt-12", style: "justify-content:space-between" });
      const renderProfilePushRow = async () => {
        clear(pushRow);
        let isSub = false;
        let curSub = null;
        let reg = null;
        if ("serviceWorker" in navigator && "PushManager" in window) {
          reg = await getServiceWorkerReg();
          if (reg) curSub = await reg.pushManager.getSubscription().catch(() => null);
          isSub = Boolean(curSub);
        }
        pushRow.appendChild(
          el("span", {
            className: "small",
            textContent: isSub ? "🔔 푸시 알림: 켜짐" : "🔕 푸시 알림: 꺼짐",
            style: isSub ? "font-weight:700; color:#059669" : "color:#6b7280",
          })
        );
        const btnGroup = el("div", { className: "row-gap" }, [
          el("button", {
            type: "button",
            className: isSub ? "btn btn-outline btn-sm" : "btn btn-pink btn-sm",
            textContent: isSub ? "🔕 알림 끄기" : "🔔 알림 켜기",
            onClick: async () => {
              if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
                return showToast("현재 브라우저에서는 푸시 알림을 지원하지 않습니다. (아이폰은 '홈 화면에 추가' 후 이용)");
              }
              try {
                if (isSub && curSub) {
                  await api("/api/push/unsubscribe", { method: "POST", body: { endpoint: curSub.endpoint } });
                  await curSub.unsubscribe();
                  showToast("🔕 푸시 알림이 꺼졌습니다.");
                } else {
                  const keyRes = await api("/api/push/vapid-public-key");
                  if (!reg || !keyRes.supported || !keyRes.public_key) {
                    return showToast("서버 푸시 알림 설정이 준비되지 않았습니다.");
                  }
                  const perm = await Notification.requestPermission();
                  if (perm !== "granted") {
                    return showToast("브라우저 알림 권한을 허용해 주세요.");
                  }
                  const sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(keyRes.public_key),
                  });
                  const subJson = sub.toJSON();
                  await api("/api/push/subscribe", {
                    method: "POST",
                    body: {
                      endpoint: sub.endpoint,
                      keys: { p256dh: subJson.keys.p256dh, auth: subJson.keys.auth },
                      notify_live: true,
                      notify_notice: true,
                      notify_personal: true,
                    },
                  });
                  showToast("🔔 푸시 알림이 켜졌습니다!");
                }
                await renderProfilePushRow();
              } catch (err) {
                showToast(err.message || "알림 설정 변경 중 오류가 발생했습니다.");
              }
            },
          }),
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "⚙️ 세부",
            title: "알림 항목 세부 설정",
            onClick: () => openPushSettingsModal(),
          }),
        ]);
        pushRow.appendChild(btnGroup);
      };
      renderProfilePushRow();

      const summaryCard = el("div", { className: "info-box" }, [
        el("div", { className: "row-gap", style: "justify-content:space-between" }, [
          el("strong", { style: "font-size:1.05rem", textContent: `${u.nickname} (${u.username})` }),
          el("span", { className: "badge-pink", textContent: ROLE_LABEL[u.role] || u.role }),
        ]),
        el("div", { className: "row-gap mt-12", style: "justify-content:space-between" }, [
          el("span", { textContent: `보유 포인트: ${u.points.toLocaleString()} P`, style: "font-weight:800; color:#db2777" }),
          el("span", { className: "muted small", textContent: `SOOP 연동: ${u.soop_verified ? u.soop_id : "미연동"}` }),
        ]),
        pushRow,
      ]);

      const postsWrap = el("div", { className: "list-stack mt-12" });
      if (!myPosts.length) {
        postsWrap.appendChild(el("p", { className: "muted small", textContent: "아직 작성한 게시글이 없습니다." }));
      } else {
        myPosts.forEach((p) => {
          postsWrap.appendChild(
            el("div", {
              className: "list-item",
              style: "cursor:pointer",
              onClick: () => openPostDetail(p.id),
            }, [
              el("div", {}, [
                el("span", { className: "badge-pink", textContent: TAB_LABELS[p.tab] || p.tab }),
                p.is_anonymous ? el("span", { className: "badge-pink", textContent: "익명" }) : null,
                el("strong", { textContent: ` ${p.title}` }),
                el("div", { className: "muted small", textContent: `추천 ${p.like_count} · 댓글 ${p.comment_count} · 조회 ${p.views}` }),
              ]),
              el("span", { className: "muted small", textContent: formatDate(p.created_at).slice(0, 10) }),
            ])
          );
        });
      }

      const commentsWrap = el("div", { className: "list-stack mt-12 hidden" });
      if (!myComments.length) {
        commentsWrap.appendChild(el("p", { className: "muted small", textContent: "아직 작성한 댓글이 없습니다." }));
      } else {
        myComments.forEach((c) => {
          commentsWrap.appendChild(
            el("div", {
              className: "list-item",
              style: "cursor:pointer",
              onClick: () => openPostDetail(c.post_id),
            }, [
              el("div", {}, [
                el("strong", { textContent: c.content }),
                el("div", { className: "muted small", textContent: `원글: ${c.post_title}` }),
              ]),
              el("span", { className: "muted small", textContent: formatDate(c.created_at).slice(0, 10) }),
            ])
          );
        });
      }

      const btnPosts = el("button", { type: "button", className: "pill active", textContent: `📝 내가 쓴 글 (${myPosts.length})` });
      const btnComments = el("button", { type: "button", className: "pill", textContent: `💬 내가 쓴 댓글 (${myComments.length})` });

      btnPosts.addEventListener("click", () => {
        btnPosts.classList.add("active");
        btnComments.classList.remove("active");
        postsWrap.classList.remove("hidden");
        commentsWrap.classList.add("hidden");
      });
      btnComments.addEventListener("click", () => {
        btnComments.classList.add("active");
        btnPosts.classList.remove("active");
        commentsWrap.classList.remove("hidden");
        postsWrap.classList.add("hidden");
      });

      const body = el("div", {}, [
        summaryCard,
        el("div", { className: "tab-pills mt-12" }, [btnPosts, btnComments]),
        postsWrap,
        commentsWrap,
      ]);
      openModal("내 프로필 & 활동 내역", body);
    } catch (err) {
      showToast(err.message);
    }
  }

  function isStaffOrAdmin() {
    return Boolean(state.user && (state.user.role === "admin" || state.user.role === "staff"));
  }

  function showLoginModal() {
    const userInput = el("input", { type: "text", required: "true", placeholder: "아이디 입력" });
    const pwInput = el("input", { type: "password", required: "true", placeholder: "비밀번호 입력" });
    const form = el("form", { className: "form-stack" }, [
      el("label", {}, ["아이디", userInput]),
      el("label", {}, ["비밀번호", pwInput]),
      el("button", { type: "submit", className: "btn btn-pink", textContent: "로그인" }),
    ]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/auth/login", {
          method: "POST",
          body: { username: userInput.value, password: pwInput.value },
        });
        state.user = res.user;
        state.csrfToken = res.csrf_token;
        closeModal();
        showToast(`${res.user.nickname}님 환영합니다!`);
        renderAuthArea();
        renderHomeUserBox();
        loadPointsPage();
      } catch (err) {
        showToast(err.message);
      }
    });
    openModal("로그인", form);
  }

  function showRegisterModal() {
    const userInput = el("input", { type: "text", required: "true", placeholder: "영문/숫자/_ 3~24자" });
    const nickInput = el("input", { type: "text", required: "true", placeholder: "사이트에서 쓸 닉네임" });
    const pwInput = el("input", { type: "password", required: "true", placeholder: "8자 이상 비밀번호" });
    const form = el("form", { className: "form-stack" }, [
      el("label", {}, ["아이디", userInput]),
      el("label", {}, ["닉네임", nickInput]),
      el("label", {}, ["비밀번호 (8자 이상)", pwInput]),
      el("button", { type: "submit", className: "btn btn-pink", textContent: "가입하기 (+2000P)" }),
    ]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/auth/register", {
          method: "POST",
          body: { username: userInput.value, nickname: nickInput.value, password: pwInput.value },
        });
        state.user = res.user;
        state.csrfToken = res.csrf_token;
        closeModal();
        showToast("회원가입 완료! 환영 포인트 2,000P가 지급되었습니다.");
        renderAuthArea();
        renderHomeUserBox();
        loadPointsPage();
      } catch (err) {
        showToast(err.message);
      }
    });
    openModal("회원가입", form);
  }

  function closePostDetailView() {
    ["board", "notice"].forEach((k) => {
      const lv = document.getElementById(`${k}-list-view`);
      const dv = document.getElementById(`${k}-detail-view`);
      if (lv) lv.classList.remove("hidden");
      if (dv) {
        dv.classList.add("hidden");
        dv.innerHTML = "";
      }
    });
  }

  // Navigation
  function switchPage(pageName, pushUrl = true, keepDetail = false) {
    state.page = pageName;
    if (!keepDetail) closePostDetailView();
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${pageName}`));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.page === pageName));

    if (pushUrl) {
      const targetUrl = pageName === "home" ? "/" : `/${pageName}`;
      if (window.location.pathname + window.location.search !== targetUrl) {
        history.pushState({ page: pageName }, "", targetUrl);
      }
    }

    if (pageName === "home") loadHome();
    else if (pageName === "notice") loadNotices();
    else if (pageName === "board") loadBoard();
    else if (pageName === "signatures") loadSignatures();
    else if (pageName === "emoticons") loadEmoticonsPage();
    else if (pageName === "calendar") loadCalendar();
    else if (pageName === "points") loadPointsPage();
    else if (pageName === "game") loadGamePage();
    else if (pageName === "gift") loadGiftPage();
    else if (pageName === "playlist" && window.ChaeonPlaylist) window.ChaeonPlaylist.refresh();
    else if (pageName === "account") loadAccountPage();
    else if (pageName === "admin") loadAdminPage();
  }

  const MARQUEE_FONT_MAP = {
    default: "inherit",
    Jua: "'Jua', sans-serif",
    Gaegu: "'Gaegu', cursive",
    "Noto Sans KR": "'Noto Sans KR', sans-serif",
    "Nanum Myeongjo": "'Nanum Myeongjo', serif",
  };

  function renderHomeMarquee(marquee) {
    const bar = document.getElementById("home-marquee-bar");
    const badge = document.getElementById("home-marquee-badge");
    const track = document.getElementById("home-marquee-track");
    if (!bar || !badge || !track) return;
    const text = (marquee?.text || "").trim();
    const label = (marquee?.label || "📢 공지").trim() || "📢 공지";
    const textColor = (marquee?.text_color || "#9d174d").trim() || "#9d174d";
    const fontKey = (marquee?.font_family || "default").trim() || "default";
    const fontCss = MARQUEE_FONT_MAP[fontKey] || "inherit";
    if (!text) {
      bar.classList.add("hidden");
      clear(track);
      return;
    }
    badge.textContent = label;
    track.style.color = textColor;
    track.style.fontFamily = fontCss;
    clear(track);
    bar.classList.remove("hidden");

    const viewport = track.parentElement;
    const targetWidth = Math.max(viewport ? viewport.clientWidth : 0, 900);
    const group1 = el("div", { className: "marquee-group" });
    group1.appendChild(el("span", { className: "marquee-item", textContent: text }));
    track.appendChild(group1);

    // Repeat items until one half is wider than the viewport so -50% loops seamlessly
    while (group1.scrollWidth < targetWidth + 160 && group1.children.length < 30) {
      group1.appendChild(el("span", { className: "marquee-item", textContent: text }));
    }
    const group2 = group1.cloneNode(true);
    track.appendChild(group2);

    const durationSec = Math.max(12, Math.round(group1.scrollWidth / 55));
    track.style.animation = "none";
    void track.offsetWidth;
    track.style.animation = `marqueeScroll ${durationSec}s linear infinite`;
  }

  // Home
  async function loadHome() {
    const homeNow = new Date();
    const homeYear = homeNow.getFullYear();
    const homeMonth = homeNow.getMonth() + 1;
    const ym = `${homeYear}-${String(homeMonth).padStart(2, "0")}`;

    const renderHomeCalendar = (calEvents, broadcastDays) => {
      const evWrap = document.getElementById("home-events");
      if (!evWrap) return;
      clear(evWrap);
      const evByDay = {};
      (calEvents || []).forEach((ev) => {
        const dNum = Number((ev.event_date || "").split("-")[2]);
        if (!evByDay[dNum]) evByDay[dNum] = [];
        evByDay[dNum].push(ev);
      });
      const vodByDay = {};
      (broadcastDays || []).forEach((b) => {
        if ((b.date || "").startsWith(ym + "-")) {
          const dNum = Number(b.date.split("-")[2]);
          if (!vodByDay[dNum]) vodByDay[dNum] = [];
          vodByDay[dNum].push(b);
        }
      });

      evWrap.appendChild(el("div", { className: "mini-cal-header", textContent: `${homeYear}년 ${homeMonth}월` }));
      evWrap.appendChild(
        el("div", { className: "mini-cal-weekdays" }, ["일", "월", "화", "수", "목", "금", "토"].map((w) => el("div", { textContent: w })))
      );

      const miniGrid = el("div", { className: "mini-cal-grid" });
      const firstWd = new Date(homeYear, homeMonth - 1, 1).getDay();
      const totalDays = new Date(homeYear, homeMonth, 0).getDate();
      const nowDate = new Date();
      const isCurMonth = nowDate.getFullYear() === homeYear && nowDate.getMonth() + 1 === homeMonth;
      const todayDay = nowDate.getDate();

      for (let i = 0; i < firstWd; i++) {
        miniGrid.appendChild(el("div", { className: "mini-cal-day empty" }));
      }
      for (let d = 1; d <= totalDays; d++) {
        const dayEvs = evByDay[d] || [];
        const dayVods = vodByDay[d] || [];
        const dots = dayEvs.length
          ? el(
              "div",
              { className: "mini-cal-dots" },
              dayEvs.slice(0, 3).map((ev) => el("span", { className: "mini-cal-dot", style: `background:${ev.color || "#ec4899"}` }))
            )
          : null;
        const onBadge = dayVods.length
          ? el("span", {
              className: "mini-cal-on",
              textContent: dayVods[0].start_time ? `ON ${dayVods[0].start_time}` : "방송ON",
            })
          : null;
        const tipLines = [
          ...dayVods.map((v) => `📺 ${v.start_time || ""} 방송 ON · ${v.title}`),
          ...dayEvs.map((ev) => `📅 ${ev.start_time} ${ev.title}`),
        ];
        miniGrid.appendChild(
          el(
            "div",
            {
              className: `mini-cal-day${isCurMonth && d === todayDay ? " today" : ""}${dayVods.length ? " has-vod" : ""}`,
              title: tipLines.join("\n") || `${ym}-${String(d).padStart(2, "0")}`,
              onClick: () => switchPage("calendar"),
            },
            [el("span", { textContent: String(d) }), onBadge, dots]
          )
        );
      }
      evWrap.appendChild(miniGrid);

      const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, "0")}-${String(nowDate.getDate()).padStart(2, "0")}`;
      const upcomingHomeEvents = (calEvents || [])
        .filter((ev) => (ev.event_date || "") >= todayStr)
        .sort((a, b) => `${a.event_date} ${a.start_time || ""}`.localeCompare(`${b.event_date} ${b.start_time || ""}`));
      if (!upcomingHomeEvents.length) {
        evWrap.appendChild(el("p", { className: "muted small mt-12", textContent: "예정된 방송일정이 없습니다." }));
      } else {
        upcomingHomeEvents.slice(0, 3).forEach((ev) => {
          const evColor = ev.color || "#ec4899";
          evWrap.appendChild(
            el("div", { className: "list-item", style: `border-left: 4px solid ${evColor}` }, [
              el("div", {}, [
                el("span", {
                  className: "badge-pink",
                  style: `background:${evColor}; color:#fff`,
                  textContent: CAL_CAT_LABELS[ev.category] || ev.category,
                }),
                el("strong", { textContent: ` ${ev.title}` }),
              ]),
              el("span", { className: "muted small", textContent: `${ev.event_date} ${ev.start_time}` }),
            ])
          );
        });
      }
    };

    let cachedCalEvents = [];
    let cachedBroadcastDays = [];

    // 1. Marquee (fast local DB)
    api("/api/marquee")
      .then((marquee) => renderHomeMarquee(marquee))
      .catch(() => renderHomeMarquee({ label: "📢 공지", text: "" }));

    // 2. Stream status (fast local DB)
    api("/api/stream/status")
      .then((stream) => {
        const liveLink = document.getElementById("home-live-link");
        const liveText = document.getElementById("home-live-text");
        if (liveLink && liveText) {
          const isLive = Boolean(stream.is_live);
          liveLink.classList.toggle("on", isLive);
          liveLink.href = stream.live_url || "https://www.sooplive.com/station/leeso0403";
          liveText.textContent = isLive
            ? `LIVE 방송 중 · ${stream.title} (${(stream.viewers || 0).toLocaleString()}명 시청) ↗`
            : `OFFLINE · 체온 SOOP 방송국 바로가기 ↗`;
        }
      })
      .catch(() => {
        const liveText = document.getElementById("home-live-text");
        if (liveText) liveText.textContent = "OFFLINE · 체온 SOOP 방송국 바로가기 ↗";
      });

    // 3. Calendar (fast local DB — renders immediately without waiting for SOOP VODs)
    api(`/api/calendar?month=${ym}`)
      .then((cal) => {
        cachedCalEvents = cal.events || [];
        renderHomeCalendar(cachedCalEvents, cachedBroadcastDays);
      })
      .catch(() => renderHomeCalendar([], cachedBroadcastDays));

    // 4. SOOP Notices (independent)
    api("/api/soop/notices")
      .then((notices) => {
        const noticeWrap = document.getElementById("home-notices");
        if (!noticeWrap) return;
        clear(noticeWrap);
        const soopNotices = notices.posts || [];
        if (!soopNotices.length) {
          noticeWrap.appendChild(el("p", { className: "muted", textContent: "SOOP 공지사항이 없거나 불러오는 중입니다." }));
          return;
        }
        soopNotices.slice(0, 4).forEach((p) => {
          noticeWrap.appendChild(
            el(
              "div",
              {
                className: "list-item",
                style: "cursor:pointer",
                onClick: () => window.open(p.url, "_blank", "noopener,noreferrer"),
              },
              [
                el("div", { className: "row-gap", style: "flex:1; min-width:0" }, [
                  p.thumbnail ? el("img", { className: "soop-thumb-sm", src: p.thumbnail, alt: p.title, loading: "lazy" }) : null,
                  el("div", { style: "min-width:0" }, [
                    p.is_pinned ? el("span", { className: "badge-pink badge-pin", textContent: "공지" }) : null,
                    el("span", { textContent: ` ${p.title}`, style: "font-weight:700" }),
                  ]),
                ]),
                el("span", { className: "muted small", textContent: `${(p.reg_date || "").slice(0, 10)} ↗` }),
              ]
            )
          );
        });
      })
      .catch(() => {
        const noticeWrap = document.getElementById("home-notices");
        if (noticeWrap) {
          clear(noticeWrap);
          noticeWrap.appendChild(el("p", { className: "muted", textContent: "SOOP 공지사항을 불러오지 못했습니다." }));
        }
      });

    // 5. SOOP VODs (independent — updates VOD grid and calendar ON badges)
    const vodsRes = await api("/api/soop/vods").catch(() => ({ vods: [], broadcast_days: [] }));
    cachedBroadcastDays = vodsRes.broadcast_days || [];
    renderHomeCalendar(cachedCalEvents, cachedBroadcastDays);

    const vodWrap = document.getElementById("home-vods");
    clear(vodWrap);
    const vods = vodsRes.vods || [];
    if (!vods.length) {
      vodWrap.appendChild(
        el("div", { className: "row-gap", style: "grid-column: 1 / -1; flex-wrap:wrap" }, [
          el("span", { className: "muted", textContent: "다시보기 영상을 불러오는 중이거나 일시적으로 가져오지 못했습니다." }),
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "🔄 다시 불러오기",
            onClick: () => loadHome(),
          }),
        ])
      );
    } else {
      vods.forEach((v) => {
        vodWrap.appendChild(
          el(
            "div",
            {
              className: "vod-card",
              onClick: () => window.open(v.url, "_blank", "noopener,noreferrer"),
            },
            [
              el("div", { className: "vod-thumb" }, [
                v.thumb ? el("img", { src: v.thumb, alt: v.title, loading: "lazy" }) : null,
                el("span", { className: "vod-play-badge", textContent: "▶ 다시보기" }),
              ]),
              el("div", { className: "vod-body" }, [
                el("div", { className: "vod-title", textContent: v.title, title: v.title }),
                el("div", { className: "muted small", textContent: `${(v.reg_date || "").slice(0, 10)}` }),
              ]),
            ]
          )
        );
      });
    }
  }

  // Posts (Notice & Board)
  function showEditPostModal(post) {
    const tabSelect = el("select", {}, [
      el("option", { value: "notice", textContent: "공지사항" }),
      el("option", { value: "free", textContent: "자유게시판" }),
      el("option", { value: "fanart", textContent: "팬아트" }),
      el("option", { value: "clip", textContent: "레전드 클립" }),
      el("option", { value: "qna", textContent: "질문/건의" }),
      el("option", { value: "emoticon", textContent: "이모티콘 게시판" }),
    ]);
    tabSelect.value = post.tab;
    const titleInput = el("input", { type: "text", required: "true", maxlength: "120", value: post.title });
    const contentInput = el("textarea", { rows: "6", required: "true", maxlength: "5000" });
    contentInput.value = post.content;
    const pinCheck = el("input", { type: "checkbox" });
    pinCheck.checked = Boolean(post.is_pinned);

    const form = el("form", { className: "form-stack" }, [
      el("label", {}, ["게시판", tabSelect]),
      el("label", {}, ["제목", titleInput]),
      el("label", {}, ["내용", contentInput]),
      el("label", { className: "checkbox-row" }, [pinCheck, "상단 고정"]),
      el("button", { type: "submit", className: "btn btn-pink", textContent: "수정 저장" }),
    ]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api(`/api/posts/${post.id}`, {
          method: "PUT",
          body: {
            tab: tabSelect.value,
            title: titleInput.value,
            content: contentInput.value,
            is_pinned: pinCheck.checked,
          },
        });
        closeModal();
        showToast("게시글이 수정되었습니다.");
        if (state.page === "notice") loadNotices();
        else if (state.page === "home") loadHome();
        else loadBoard();
      } catch (err) {
        showToast(err.message);
      }
    });
    openModal("게시글 수정", form);
  }

  function makeLikeButton(post, onToggled = null) {
    const btn = el("button", {
      type: "button",
      className: `btn btn-sm ${post.liked_by_me ? "btn-pink" : "btn-outline"}`,
      textContent: `💗 추천 ${post.like_count || 0}`,
      onClick: async (e) => {
        e.stopPropagation();
        if (!state.user) return showToast("로그인 후 추천할 수 있습니다.");
        try {
          const res = await api(`/api/posts/${post.id}/like`, { method: "POST" });
          post.liked_by_me = res.liked;
          post.like_count = res.like_count;
          btn.className = `btn btn-sm ${res.liked ? "btn-pink" : "btn-outline"}`;
          btn.textContent = `💗 추천 ${res.like_count}`;
          if (onToggled) onToggled(res);
        } catch (err) {
          showToast(err.message);
        }
      },
    });
    return btn;
  }

  function renderPostList(container, posts) {
    clear(container);
    if (!posts.length) {
      container.appendChild(el("p", { className: "muted", textContent: "등록된 게시글이 없습니다." }));
      return;
    }
    const adminMode = isStaffOrAdmin();
    posts.forEach((p) => {
      const badges = [];
      if (p.is_hidden) badges.push(el("span", { className: "badge-pink", style: "background:#f3f4f6; color:#374151", textContent: "🔒 비공개" }));
      if (p.is_pinned) badges.push(el("span", { className: "badge-pink badge-pin", textContent: "고정" }));
      badges.push(el("span", { className: "badge-pink", textContent: TAB_LABELS[p.tab] || p.tab }));

      const rightControls = el("div", { className: "row-gap" }, [
        el("span", { className: "post-meta", style: "display:inline-flex; align-items:center; gap:5px;" }, [
          createAvatarNode(p.is_anonymous ? "" : p.author_avatar_url, 22),
          createProfileMark(p.author_profile_level),
          document.createTextNode(p.author_nickname),
          createRoleBadge(p.is_anonymous ? "" : p.author_role),
          document.createTextNode(` · ${formatDate(p.created_at).slice(0, 10)} · 조회 ${p.views}`),
        ]),
        makeLikeButton(p),
      ]);
      if (adminMode) {
        rightControls.appendChild(
          el("button", {
            className: "btn btn-outline btn-sm",
            textContent: p.is_hidden ? "공개" : "비공개",
            onClick: async (e) => {
              e.stopPropagation();
              const res = await api(`/api/posts/${p.id}/hide`, { method: "POST" });
              showToast(res.is_hidden ? "게시글이 비공개 처리되었습니다." : "게시글이 공개되었습니다.");
              if (state.page === "notice") loadNotices();
              else loadBoard();
            },
          })
        );
        if (state.user && Number(p.author_id) === Number(state.user.id)) {
          rightControls.appendChild(
            el("button", {
              className: "btn btn-outline btn-sm",
              textContent: "수정",
              onClick: (e) => {
                e.stopPropagation();
                showEditPostModal(p);
              },
            })
          );
        }
        rightControls.appendChild(
          el("button", {
            className: "btn btn-danger btn-sm",
            textContent: "삭제",
            onClick: async (e) => {
              e.stopPropagation();
              await api(`/api/posts/${p.id}`, { method: "DELETE" });
              showToast("게시글이 삭제되었습니다.");
              if (state.page === "notice") loadNotices();
              else loadBoard();
            },
          })
        );
      }

      container.appendChild(
        el("div", { className: "post-row", onClick: () => openPostDetail(p.id) }, [
          el("div", { className: "post-title-wrap" }, [
            ...badges,
            el("span", { className: "post-title", textContent: p.title }),
            el("span", { className: "muted small", textContent: `[${p.comment_count || 0}]` }),
          ]),
          rightControls,
        ])
      );
    });
  }

  async function loadNotices() {
    const siteContainer = document.getElementById("site-notice-list");
    const soopContainer = document.getElementById("notice-list");
    const pagWrap = document.getElementById("notice-pagination");
    const isSoop = state.noticeSubTab === "soop";
    soopContainer.classList.toggle("hidden", !isSoop);
    pagWrap.classList.toggle("hidden", !isSoop);
    siteContainer.classList.toggle("hidden", isSoop);

    const q = (document.getElementById("notice-search-input")?.value || "").trim().toLowerCase();
    clear(siteContainer);
    clear(soopContainer);
    soopContainer.appendChild(el("p", { className: "muted", style: "padding:16px", textContent: "SOOP 공지사항을 불러오는 중..." }));

    try {
      const [siteData, soopData] = await Promise.all([
        api("/api/posts?tab=notice"),
        api(`/api/soop/notices?page=${state.noticePage}`),
      ]);
      const adminMode = isStaffOrAdmin();
      const sitePosts = (siteData.posts || []).filter(
        (p) => !q || p.title.toLowerCase().includes(q) || p.content.toLowerCase().includes(q)
      );

      sitePosts.forEach((p, idx) => {
        const titleLine = el("div", { className: "nt-title-line" }, [
          el("span", { className: "post-title", textContent: p.title }),
          el("span", { className: "muted small", textContent: `[${p.comment_count || 0}]` }),
          makeLikeButton(p),
          adminMode && state.user && Number(p.author_id) === Number(state.user.id)
            ? el("button", {
                className: "btn btn-outline btn-sm",
                textContent: "수정",
                onClick: (e) => { e.stopPropagation(); showEditPostModal(p); },
              })
            : null,
          adminMode
            ? el("button", {
                className: "btn btn-danger btn-sm",
                textContent: "삭제",
                onClick: async (e) => {
                  e.stopPropagation();
                  await api(`/api/posts/${p.id}`, { method: "DELETE" });
                  showToast("공지가 삭제되었습니다.");
                  loadNotices();
                },
              })
            : null,
        ]);

        siteContainer.appendChild(
          el("div", { className: `notice-table-row${p.is_pinned ? " pinned" : ""}`, onClick: () => openPostDetail(p.id) }, [
            el("div", { className: "nt-col-badge" }, [
              el("span", {
                className: p.is_pinned ? "badge-pink badge-pin" : "badge-pink",
                textContent: p.is_pinned ? "공지" : String(sitePosts.length - idx),
              }),
            ]),
            el("div", { className: "nt-col-title" }, [titleLine]),
            el("div", { className: "nt-col-author" }, [
              createProfileMark(p.author_profile_level),
              document.createTextNode(p.author_nickname),
              createRoleBadge(p.author_role),
            ]),
            el("div", { className: "nt-col-date", textContent: formatDate(p.created_at).slice(0, 10) }),
            el("div", { className: "nt-col-views", textContent: String(p.views) }),
          ])
        );
      });

      const soopPosts = (soopData.posts || []).filter(
        (p) => !q || p.title.toLowerCase().includes(q) || (p.preview || "").toLowerCase().includes(q)
      );
      clear(soopContainer);
      if (!soopPosts.length && !sitePosts.length) {
        soopContainer.appendChild(el("p", { className: "muted", style: "padding:16px", textContent: "검색된 공지사항이 없습니다." }));
        return;
      }
      soopPosts.forEach((p) => {
        const imgs = p.images || [];
        const thumbRow = imgs.length
          ? el(
              "div",
              { className: "soop-thumb-row" },
              imgs.slice(0, 3).map((src) =>
                el("img", { className: "soop-thumb-lg", src, alt: p.title, loading: "lazy" })
              )
            )
          : null;

        soopContainer.appendChild(
          el(
            "div",
            {
              className: `notice-table-row${p.is_pinned ? " pinned" : ""}`,
              onClick: () => window.open(p.url, "_blank", "noopener,noreferrer"),
            },
            [
              el("div", { className: "nt-col-badge" }, [
                el("span", { className: "badge-pink", textContent: "SOOP" }),
              ]),
              el("div", { className: "nt-col-title" }, [
                el("div", { className: "nt-title-line" }, [
                  el("span", { className: "post-title", textContent: p.title }),
                  el("span", { className: "muted small", textContent: `[${p.comment_cnt || 0}]` }),
                  el("span", { className: "muted small", textContent: "↗" }),
                ]),
                p.preview ? el("div", { className: "muted small", textContent: p.preview }) : null,
                thumbRow,
              ]),
              el("div", { className: "nt-col-author", textContent: p.author }),
              el("div", { className: "nt-col-date", textContent: (p.reg_date || "").slice(0, 10) }),
              el("div", { className: "nt-col-views", textContent: String(p.read_cnt) }),
            ]
          )
        );
      });

      const pagWrap = document.getElementById("notice-pagination");
      clear(pagWrap);
      const cur = soopData.current_page || 1;
      const last = soopData.last_page || 1;
      if (last > 1) {
        const goNoticePage = (nextPage) => {
          state.noticePage = nextPage;
          loadNotices();
          window.scrollTo({ top: 0, behavior: "smooth" });
        };
        const btnRow = el("div", { className: "row-gap", style: "width:100%; justify-content:center; flex-wrap:wrap" }, [
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "◀ 이전",
            disabled: cur <= 1,
            onClick: () => {
              if (cur > 1) goNoticePage(cur - 1);
            },
          }),
        ]);
        const startP = Math.max(1, cur - 2);
        const endP = Math.min(last, cur + 2);
        for (let pNum = startP; pNum <= endP; pNum++) {
          btnRow.appendChild(
            el("button", {
              type: "button",
              className: `btn btn-sm ${pNum === cur ? "btn-pink" : "btn-outline"}`,
              textContent: String(pNum),
              onClick: () => goNoticePage(pNum),
            })
          );
        }
        btnRow.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "다음 ▶",
            disabled: cur >= last,
            onClick: () => {
              if (cur < last) goNoticePage(cur + 1);
            },
          })
        );
        pagWrap.appendChild(btnRow);
        pagWrap.appendChild(
          el("div", {
            className: "muted small",
            style: "width:100%; text-align:center",
            textContent: `${cur} / ${last}페이지 · 총 ${(soopData.total || 0).toLocaleString()}건`,
          })
        );
      }
    } catch (err) {
      clear(soopContainer);
      soopContainer.appendChild(el("p", { className: "muted", style: "padding:16px", textContent: err.message }));
    }
  }

  async function loadBoard() {
    const q = document.getElementById("board-search-input").value.trim();
    const url = `/api/posts?tab=${encodeURIComponent(state.boardTab)}&sort=${encodeURIComponent(state.boardSort)}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
    const data = await api(url);
    const filtered = state.boardTab === "all"
      ? (data.posts || []).filter((p) => p.tab !== "notice")
      : (data.posts || []);
    renderPostList(document.getElementById("board-list"), filtered);
  }

  async function openPostDetail(postId, pushUrl = true) {
    try {
      const [data, popRes, liveRes] = await Promise.all([
        api(`/api/posts/${postId}`),
        api("/api/posts?tab=all&sort=popular").catch(() => ({ posts: [] })),
        api("/api/stream/status").catch(() => ({})),
      ]);
      const p = data.post;
      const targetSection = p.tab === "notice" ? "notice" : "board";
      switchPage(targetSection, false, true);

      if (pushUrl) {
        const basePath = targetSection === "notice" ? "/notice" : "/board";
        const targetUrl = `${basePath}?post=${postId}`;
        if (window.location.pathname + window.location.search !== targetUrl) {
          history.pushState({ page: targetSection, postId }, "", targetUrl);
        }
      }

      const listView = document.getElementById(`${targetSection}-list-view`);
      const detailView = document.getElementById(`${targetSection}-detail-view`);
      if (!detailView) return;
      if (listView) listView.classList.add("hidden");
      detailView.classList.remove("hidden");
      clear(detailView);
      window.scrollTo({ top: 0, behavior: "smooth" });

      const adminMode = isStaffOrAdmin();
      const commentsList = data.comments || [];

      // Preload emoticons if needed
      const allTextForEmo = [p.content || "", ...commentsList.map((c) => c.content || "")].join(" ");
      const neededIds = Array.from(allTextForEmo.matchAll(/\[\[이모티콘:(\d+)\]\]/g)).map((m) => m[1]);
      if (neededIds.some((eid) => !EMOTICON_MAP[eid])) {
        await loadEmoticons();
      }

      // Main article card
      const backBtn = el("button", {
        type: "button",
        className: "btn btn-outline btn-sm",
        textContent: "← 목록으로",
        onClick: () => {
          closePostDetailView();
          const basePath = targetSection === "notice" ? "/notice" : "/board";
          history.pushState({ page: targetSection }, "", basePath);
          if (targetSection === "notice") loadNotices();
          else loadBoard();
        },
      });

      const topActions = el("div", { className: "row-gap" });
      if (adminMode) {
        topActions.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "📂 이동",
            onClick: () => {
              const allTargets = [
                { id: "notice", label: "📢 공지사항" },
                ...(state.boardTabs || []),
              ];
              const sel = el(
                "select",
                {},
                allTargets.map((t) => el("option", { value: t.id, textContent: t.label }))
              );
              sel.value = allTargets.some((t) => t.id === p.tab) ? p.tab : allTargets[0].id;
              const form = el("form", { className: "form-stack" }, [
                el("label", {}, ["이동할 게시판 선택", sel]),
                el("div", { className: "row-gap", style: "justify-content:flex-end" }, [
                  el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "이동하기" }),
                ]),
              ]);
              form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const nextTab = sel.value;
                try {
                  await api(`/api/posts/${p.id}/move`, { method: "POST", body: { tab: nextTab } });
                  closeModal();
                  showToast(`📂 '${TAB_LABELS[nextTab] || nextTab}' 게시판으로 이동되었습니다.`);
                  loadBoard();
                  loadNotices();
                  openPostDetail(p.id, false);
                } catch (err) {
                  showToast(err.message || "게시글 이동에 실패했습니다.");
                }
              });
              openModal("게시물 이동", form);
            },
          })
        );
        topActions.appendChild(
          el("button", {
            className: "btn btn-outline btn-sm",
            textContent: p.is_hidden ? "공개로 전환" : "비공개",
            onClick: async () => {
              const res = await api(`/api/posts/${p.id}/hide`, { method: "POST" });
              showToast(res.is_hidden ? "게시글이 비공개 처리되었습니다." : "게시글이 공개되었습니다.");
              openPostDetail(p.id, false);
            },
          })
        );
        if (state.user && Number(p.author_id) === Number(state.user.id)) {
          topActions.appendChild(
            el("button", {
              className: "btn btn-outline btn-sm",
              textContent: "수정",
              onClick: () => showEditPostModal(p),
            })
          );
        }
        topActions.appendChild(
          el("button", {
            className: "btn btn-danger btn-sm",
            textContent: "삭제",
            onClick: async () => {
              await api(`/api/posts/${p.id}`, { method: "DELETE" });
              showToast("삭제되었습니다.");
              backBtn.click();
            },
          })
        );
      }

      const bodyNode = el("div", { className: "post-read-body" });
      renderRichPostBody(bodyNode, p.content);

      const attachWrap = el("div", { className: "attach-gallery" });
      (p.attachments || []).forEach((att) => {
        if (att.kind === "image") {
          attachWrap.appendChild(el("img", { className: "attach-img", src: att.url, alt: att.name || "첨부 이미지" }));
        } else if (att.kind === "video") {
          attachWrap.appendChild(el("video", { className: "attach-video", src: att.url, controls: "true", playsinline: "true" }));
        } else if (att.kind === "audio") {
          attachWrap.appendChild(
            el("div", { className: "card", style: "padding:10px 12px; width:100%" }, [
              el("div", { className: "muted small", style: "margin-bottom:6px; font-weight:700", textContent: `🎵 ${att.name || "첨부 오디오"}` }),
              el("audio", { src: att.url, controls: "true", preload: "metadata", style: "width:100%" }),
            ])
          );
        }
      });

      const shareBtn = el("button", {
        type: "button",
        className: "btn btn-outline btn-sm",
        textContent: "🔗 링크 복사",
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(window.location.href);
            showToast("게시글 링크가 복사되었습니다!");
          } catch (_) {
            showToast(window.location.href);
          }
        },
      });

      const authorInitial = (p.author_nickname || "익").slice(0, 1);
      const articleCard = el("div", { className: "post-read-card" }, [
        el("div", { className: "post-read-topbar" }, [backBtn, topActions]),
        el("div", { className: "post-read-title-row" }, [
          el("span", { className: "post-read-badge", textContent: TAB_LABELS[p.tab] || p.tab }),
          el("h1", { className: "post-read-title", textContent: p.title }),
        ]),
        el("div", { className: "post-read-author-bar" }, [
          createAvatarNode(p.is_anonymous ? "" : p.author_avatar_url, 38),
          el("div", {}, [
            el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
              createProfileMark(p.author_profile_level),
              el("strong", { textContent: p.author_nickname }),
              createRoleBadge(p.is_anonymous ? "" : p.author_role),
            ]),
            el("div", {
              className: "muted small",
              textContent: `${formatDate(p.created_at)} · 조회 ${p.views} · 댓글 ${commentsList.length}`,
            }),
          ]),
        ]),
        bodyNode,
        (p.attachments || []).length ? attachWrap : null,
        el("div", { className: "post-read-like-row" }, [
          makeLikeButton(p, () => {
            if (targetSection === "notice") loadNotices();
            else loadBoard();
          }),
          shareBtn,
        ]),
      ]);

      // Comments Card (with Best Comments + Like + Reply + Avatars)
      const commentsWrap = el("div", { className: "mt-12" });
      const bestComments = [...commentsList]
        .filter((c) => Number(c.like_count || 0) >= 1)
        .sort((a, b) => Number(b.like_count || 0) - Number(a.like_count || 0))
        .slice(0, 3);

      let bestBox = null;
      if (bestComments.length) {
        bestBox = el("div", { className: "best-comments-box" }, [
          el("div", { className: "best-comments-title", textContent: "베스트 댓글" }),
        ]);
        bestComments.forEach((bc) => {
          const bBody = el("div", { style: { marginTop: "3px", fontSize: "0.92rem" } });
          if (bc.content) renderRichPostBody(bBody, bc.content, false);
          bestBox.appendChild(
            el("div", { className: "post-comment-item", style: { padding: "8px 0" } }, [
              el("div", { style: { display: "flex", gap: "10px", minWidth: "0", flex: "1" } }, [
                createAvatarNode(bc.author_avatar_url, 32),
                el("div", { style: { minWidth: "0", flex: "1" } }, [
                  el("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } }, [
                    el("strong", { textContent: bc.author_nickname }),
                    createRoleBadge(bc.author_role),
                    createProfileMark(bc.author_profile_level),
                    el("span", { className: "best-badge", textContent: "BEST" }),
                    el("span", { className: "muted small", textContent: `· ${formatDate(bc.created_at)}` }),
                  ]),
                  bBody,
                ]),
              ]),
              el("div", { className: "row-gap" }, [
                el("span", { className: "muted small", textContent: `👍 ${bc.like_count}` }),
                el("button", {
                  type: "button",
                  className: "link-btn",
                  textContent: "댓글로 가기",
                  onClick: () => {
                    const elTarget = document.getElementById(`comment-row-${bc.id}`);
                    if (elTarget) elTarget.scrollIntoView({ behavior: "smooth", block: "center" });
                  },
                }),
              ]),
            ])
          );
        });
      }

      if (!commentsList.length) {
        commentsWrap.appendChild(el("p", { className: "muted small", textContent: "첫 번째 댓글을 남겨 보세요!" }));
      }
      const commentInput = el("textarea", { placeholder: "댓글을 남겨 보세요.", maxlength: "1000" });

      commentsList.forEach((c) => {
        const cBody = el("div", { style: { marginTop: "4px", fontSize: "0.95rem", lineHeight: "1.55" } });
        if (c.content) renderRichPostBody(cBody, c.content, false);
        const cImg = c.image_url
          ? el("img", {
              src: c.image_url,
              alt: "댓글 이미지",
              style: {
                display: "block",
                maxWidth: "260px",
                maxHeight: "260px",
                borderRadius: "12px",
                marginTop: "8px",
                objectFit: "cover",
                cursor: "pointer",
              },
              onClick: () => window.open(c.image_url, "_blank", "noopener,noreferrer"),
            })
          : null;

        const likeBtn = el("button", {
          type: "button",
          className: `comment-like-btn${c.liked_by_me ? " liked" : ""}`,
          textContent: `👍 ${c.like_count || 0}`,
          onClick: async () => {
            if (!state.user) return showToast("로그인 후 추천할 수 있습니다.");
            try {
              const res = await api(`/api/comments/${c.id}/like`, { method: "POST" });
              likeBtn.classList.toggle("liked", !!res.liked);
              likeBtn.textContent = `👍 ${res.like_count}`;
            } catch (err) {
              showToast(err.message);
            }
          },
        });

        const replyBtn = el("button", {
          type: "button",
          className: "link-btn",
          textContent: "답글",
          onClick: () => {
            if (!state.user) return showToast("로그인 후 답글을 작성할 수 있습니다.");
            const mention = `@${c.author_nickname} `;
            if (!commentInput.value.startsWith(mention)) {
              commentInput.value = `${mention}${commentInput.value}`;
            }
            commentInput.focus();
            commentInput.scrollIntoView({ behavior: "smooth", block: "center" });
          },
        });

        const cActions = el("div", { className: "row-gap" }, [likeBtn, replyBtn]);
        if (adminMode) {
          if (state.user && Number(c.author_id) === Number(state.user.id)) {
            cActions.appendChild(
              el("button", {
                className: "btn btn-outline btn-xs",
                textContent: "수정",
                onClick: () => {
                  const editInput = el("input", { type: "text", required: "true", maxlength: "1000", value: c.content });
                  const editForm = el("form", { className: "form-stack" }, [
                    el("label", {}, ["댓글 내용", editInput]),
                    el("button", { type: "submit", className: "btn btn-pink", textContent: "수정 저장" }),
                  ]);
                  editForm.addEventListener("submit", async (e) => {
                    e.preventDefault();
                    await api(`/api/comments/${c.id}`, { method: "PUT", body: { content: editInput.value } });
                    closeModal();
                    showToast("댓글이 수정되었습니다.");
                    openPostDetail(postId, false);
                  });
                  openModal("댓글 수정", editForm);
                },
              })
            );
          }
          cActions.appendChild(
            el("button", {
              className: "btn btn-danger btn-xs",
              textContent: "삭제",
              onClick: async () => {
                await api(`/api/comments/${c.id}`, { method: "DELETE" });
                showToast("댓글이 삭제되었습니다.");
                openPostDetail(postId, false);
              },
            })
          );
        }

        const isBest = bestComments.some((b) => Number(b.id) === Number(c.id));
        commentsWrap.appendChild(
          el("div", { id: `comment-row-${c.id}`, className: "post-comment-item" }, [
            el("div", { style: { display: "flex", gap: "10px", minWidth: "0", flex: "1" } }, [
              createAvatarNode(c.author_avatar_url, 34),
              el("div", { style: { minWidth: "0", flex: "1" } }, [
                el("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } }, [
                  el("strong", { textContent: c.author_nickname }),
                  createRoleBadge(c.author_role),
                  createProfileMark(c.author_profile_level),
                  isBest ? el("span", { className: "best-badge", textContent: "BEST" }) : null,
                  el("span", { className: "muted small", textContent: `· ${formatDate(c.created_at)}` }),
                ]),
                cBody,
                cImg,
              ]),
            ]),
            cActions,
          ])
        );
      });

      const commentCounter = el("span", { className: "muted small", textContent: "0 / 1,000" });
      commentInput.addEventListener("input", () => {
        commentCounter.textContent = `${commentInput.value.length} / 1,000`;
      });
      let commentImageUrl = "";
      const commentPreviewWrap = el("div", { className: "hidden", style: { marginTop: "8px", display: "flex", alignItems: "center", gap: "8px" } });
      const commentFileInput = el("input", { type: "file", accept: "image/*", className: "hidden" });
      const commentPhotoBtn = el("button", {
        type: "button",
        className: "btn btn-outline btn-xs",
        textContent: "📷 사진",
        onClick: () => {
          if (!state.user) return showToast("로그인 후 사진을 첨부할 수 있습니다.");
          commentFileInput.click();
        },
      });
      commentFileInput.addEventListener("change", async () => {
        if (!commentFileInput.files || !commentFileInput.files[0]) return;
        try {
          commentPhotoBtn.disabled = true;
          commentPhotoBtn.textContent = "업로드 중...";
          const fd = new FormData();
          fd.append("files", commentFileInput.files[0]);
          const up = await api("/api/uploads", { method: "POST", body: fd });
          const first = (up.files || [])[0];
          if (first && first.url) {
            commentImageUrl = first.url;
            clear(commentPreviewWrap);
            commentPreviewWrap.classList.remove("hidden");
            commentPreviewWrap.appendChild(
              el("img", {
                src: commentImageUrl,
                alt: "미리보기",
                style: { width: "68px", height: "68px", objectFit: "cover", borderRadius: "10px", border: "1px solid #fbcfe8" },
              })
            );
            commentPreviewWrap.appendChild(
              el("button", {
                type: "button",
                className: "btn btn-outline btn-xs",
                textContent: "✕ 사진 제거",
                onClick: () => {
                  commentImageUrl = "";
                  commentFileInput.value = "";
                  clear(commentPreviewWrap);
                  commentPreviewWrap.classList.add("hidden");
                },
              })
            );
          }
        } catch (err) {
          showToast(err.message || "사진 업로드에 실패했습니다.");
        } finally {
          commentPhotoBtn.disabled = false;
          commentPhotoBtn.textContent = "📷 사진";
        }
      });

      const { toggleBtn: commentEmojiBtn, pickerBox: commentEmojiPicker } = buildEmoticonPicker(commentInput, 5);
      const commentForm = el("form", { className: "post-comment-box" }, [
        commentInput,
        commentFileInput,
        commentPreviewWrap,
        el("div", { className: "post-comment-box-foot" }, [
          el("div", { className: "row-gap" }, [commentPhotoBtn, commentEmojiBtn, commentCounter]),
          el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "등록" }),
        ]),
      ]);
      commentForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!state.user) return showToast("로그인 후 댓글을 작성할 수 있습니다.");
        try {
          await api(`/api/posts/${postId}/comments`, {
            method: "POST",
            body: { content: commentInput.value, image_url: commentImageUrl },
          });
          openPostDetail(postId, false);
        } catch (err) {
          showToast(err.message);
        }
      });

      const commentsCard = el("div", { className: "post-read-card" }, [
        el("h3", { style: { margin: "0" }, textContent: `댓글 ${commentsList.length}` }),
        bestBox,
        commentsWrap,
        commentForm,
        commentEmojiPicker,
      ]);

      // Bottom popular posts list
      const popPosts = (popRes.posts || []).filter((x) => x.tab !== "notice").slice(0, 6);
      const bottomListCard = el("div", { className: "post-read-card" }, [
        el("div", { className: "row-between mb-8" }, [
          el("h3", { style: { margin: "0" }, textContent: "🔥 인기글" }),
          el("button", {
            type: "button",
            className: "link-btn",
            textContent: "전체 목록 →",
            onClick: () => backBtn.click(),
          }),
        ]),
      ]);
      popPosts.forEach((pp) => {
        bottomListCard.appendChild(
          el(
            "button",
            {
              type: "button",
              className: "post-side-row",
              onClick: () => openPostDetail(pp.id),
            },
            [
              el("span", { className: "post-side-title", textContent: `${pp.title}${pp.comment_count ? ` [${pp.comment_count}]` : ""}` }),
              el("span", { className: "muted small", textContent: `${pp.author_nickname} · 👍 ${pp.like_count}` }),
            ]
          )
        );
      });

      // Right Sidebar: Popular posts + Live Status
      const sidePopCard = el("div", { className: "card" }, [
        el("div", { className: "row-between mb-8" }, [
          el("strong", { textContent: "🔥 실시간 인기글" }),
          el("button", { type: "button", className: "link-btn", textContent: "전체 >", onClick: () => backBtn.click() }),
        ]),
      ]);
      popPosts.forEach((pp) => {
        sidePopCard.appendChild(
          el(
            "button",
            {
              type: "button",
              className: "post-side-row",
              onClick: () => openPostDetail(pp.id),
            },
            [
              el("span", { className: "post-side-title", textContent: `${pp.title}${pp.comment_count ? ` [${pp.comment_count}]` : ""}` }),
              el("span", { className: "muted small", textContent: `추천 ${pp.like_count}` }),
            ]
          )
        );
      });

      const sideLiveCard = el("div", { className: "card" }, [
        el("div", { className: "row-between mb-8" }, [
          el("strong", { textContent: liveRes.is_live ? "🔴 방송 중" : "⚪ 방송 상태" }),
          el("a", {
            href: liveRes.station_url || "https://www.sooplive.com/station/leeso0403",
            target: "_blank",
            rel: "noopener noreferrer",
            className: "link-btn",
            textContent: "방송국 ↗",
          }),
        ]),
        el("div", {
          className: "muted small",
          textContent: liveRes.is_live
            ? `체온 방송 중! ${liveRes.stream_title || ""}`
            : "현재 오프라인 상태입니다.",
        }),
      ]);

      const layout = el("div", { className: "post-read-layout" }, [
        el("div", { className: "post-read-main" }, [articleCard, commentsCard, bottomListCard]),
        el("aside", { className: "post-read-side" }, [sidePopCard, sideLiveCard]),
      ]);

      detailView.appendChild(layout);
    } catch (err) {
      showToast(err.message);
    }
  }

  const EMOTICON_MAP = {};
  const EMOTICON_PACKS_META = {};
  const OWNED_EMOTICON_PACKS = new Set();

  async function loadEmoticons() {
    try {
      const data = await api("/api/emoticons");
      const list = data.emoticons || [];
      Object.keys(EMOTICON_MAP).forEach((k) => delete EMOTICON_MAP[k]);
      Object.keys(EMOTICON_PACKS_META).forEach((k) => delete EMOTICON_PACKS_META[k]);
      OWNED_EMOTICON_PACKS.clear();
      list.forEach((em) => {
        EMOTICON_MAP[String(em.id)] = em;
      });
      (data.packs || []).forEach((p) => {
        const pn = (p.pack_name || "").trim();
        if (!pn) return;
        EMOTICON_PACKS_META[pn] = p;
        if (p.owned) OWNED_EMOTICON_PACKS.add(pn);
      });
      (data.owned_packs || []).forEach((pn) => {
        const trimmed = (pn || "").trim();
        if (trimmed) OWNED_EMOTICON_PACKS.add(trimmed);
      });
      return list;
    } catch {
      return [];
    }
  }

  function renderEmoticonNode(em) {
    if (em.image_url) {
      return el("img", {
        className: "inline-sticker-img",
        src: em.image_url,
        alt: em.name || "이모티콘",
        title: em.name || "이모티콘",
      });
    }
    return el("span", {
      className: "inline-sticker",
      textContent: em.glyph || "😊",
      title: em.name || "이모티콘",
    });
  }

  function extractYouTubeIds(text) {
    const ids = [];
    const seen = new Set();
    const regex = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/g;
    let m;
    while ((m = regex.exec(text)) !== null) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        ids.push(m[1]);
      }
    }
    return ids.slice(0, 3);
  }

  function extractSoopVodEmbeds(text) {
    const urls = [];
    const seen = new Set();
    const regex = /(?:https?:\/\/)?vod\.sooplive\.(?:com|co\.kr)\/player\/(\d+)(?:\/(catch))?(?:\/embed)?/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const id = m[1];
      const isCatch = Boolean(m[2]);
      const embedUrl = isCatch
        ? `https://vod.sooplive.com/player/${id}/catch/embed`
        : `https://vod.sooplive.com/player/${id}/embed`;
      if (!seen.has(embedUrl)) {
        seen.add(embedUrl);
        urls.push(embedUrl);
      }
    }
    return urls.slice(0, 3);
  }

  function renderRichPostBody(container, text, includeEmbeds = true) {
    clear(container);
    const parts = String(text || "").split(/(\[\[이모티콘:\d+\]\])/g);
    parts.forEach((part) => {
      const m = /^\[\[이모티콘:(\d+)\]\]$/.exec(part);
      if (m && EMOTICON_MAP[m[1]]) {
        container.appendChild(renderEmoticonNode(EMOTICON_MAP[m[1]]));
      } else if (part) {
        container.appendChild(document.createTextNode(part));
      }
    });
    if (includeEmbeds) {
      extractYouTubeIds(text || "").forEach((vid) => {
        container.appendChild(
          el("iframe", {
            className: "yt-embed",
            src: `https://www.youtube-nocookie.com/embed/${vid}`,
            title: "YouTube video",
            allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture",
            allowfullscreen: "true",
          })
        );
      });
      extractSoopVodEmbeds(text || "").forEach((embedUrl) => {
        container.appendChild(
          el("iframe", {
            className: "yt-embed",
            src: embedUrl,
            title: "SOOP VOD player",
            allow: "autoplay; fullscreen; picture-in-picture",
            allowfullscreen: "true",
          })
        );
      });
    }
  }

  function serializeRichEditor(editorEl) {
    let out = "";
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.nodeValue || "";
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const eid = node.getAttribute("data-emoticon-id");
      if (eid) {
        out += `[[이모티콘:${eid}]]`;
        return;
      }
      const tag = node.tagName;
      if (tag === "BR") {
        out += "\n";
        return;
      }
      const isBlock = tag === "DIV" || tag === "P";
      if (isBlock && out.length > 0 && !out.endsWith("\n")) {
        out += "\n";
      }
      node.childNodes.forEach(walk);
    };
    editorEl.childNodes.forEach(walk);
    return out.replace(/\u00a0/g, " ");
  }

  function createRichEditor(placeholder) {
    const editor = el("div", {
      className: "rich-editor",
      contenteditable: "true",
    });
    editor.setAttribute("data-placeholder", placeholder || "");
    const saveRange = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const rng = sel.getRangeAt(0);
        if (editor.contains(rng.commonAncestorContainer)) {
          editor._savedRange = rng.cloneRange();
        }
      }
    };
    editor.addEventListener("keyup", saveRange);
    editor.addEventListener("mouseup", saveRange);
    editor.addEventListener("blur", saveRange);
    editor.addEventListener("input", () => {
      if (editor.innerHTML === "<br>" || editor.innerHTML === "<div><br></div>") {
        editor.innerHTML = "";
      }
      saveRange();
    });
    editor.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData("text/plain");
      if (!text) return;
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const tn = document.createTextNode(text);
        range.insertNode(tn);
        range.setStartAfter(tn);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        saveRange();
      } else {
        editor.appendChild(document.createTextNode(text));
      }
    });
    return editor;
  }

  function buildEmoticonPicker(targetInput, maxCount = 10) {
    const pickerBox = el("div", { className: "emoji-picker-box hidden" });
    const emojiEntries = Object.values(EMOTICON_MAP);
    let refreshPickerGrid = null;
    if (!emojiEntries.length) {
      pickerBox.appendChild(el("p", { className: "muted small", textContent: "현재 등록된 이모티콘이 없습니다. (관리자가 이모티콘 탭에서 등록 가능)" }));
    } else {
      const packs = new Map();
      emojiEntries.forEach((em) => {
        const pName = (em.pack_name || "체온이모티콘(1)").trim() || "체온이모티콘(1)";
        if (!packs.has(pName)) packs.set(pName, []);
        packs.get(pName).push(em);
      });
      const packNames = Array.from(packs.keys());
      let activePack = packNames[0];
      const tabsRow = el("div", { className: "tab-pills mb-8", style: "margin-bottom:8px" });
      const emojiGrid = el("div", { className: "emoji-grid" });

      const renderPackGrid = (pName) => {
        activePack = pName;
        Array.from(tabsRow.children).forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.pack === activePack);
        });
        clear(emojiGrid);
        (packs.get(activePack) || []).forEach((em) => {
          const packMeta = EMOTICON_PACKS_META[activePack];
          const isOwned = !packMeta || packMeta.gift_cost === 0 || OWNED_EMOTICON_PACKS.has(activePack);
          const iconEl = em.image_url
            ? el("img", { src: em.image_url, alt: em.name, style: isOwned ? "" : "opacity:0.45" })
            : el("span", { textContent: em.glyph || "😊", style: isOwned ? "" : "opacity:0.45" });
          const labelEl = el("span", { className: "emoji-btn-label", textContent: isOwned ? (em.name || "") : `🔒 ${em.name || ""}` });
          emojiGrid.appendChild(
            el(
              "button",
              {
                type: "button",
                className: "emoji-btn",
                title: isOwned ? em.name : `${activePack} 구매 후 사용 가능 (${packMeta ? packMeta.gift_cost.toLocaleString() : 1000}P)`,
                onClick: () => {
                  if (!isOwned) {
                    showToast(`🔒 '${activePack}' 이모티콘을 이모티콘 탭에서 구매 후 사용할 수 있습니다.`);
                    return;
                  }
                  if (targetInput.isContentEditable) {
                    const count = targetInput.querySelectorAll("[data-emoticon-id]").length;
                    if (count >= maxCount) return showToast(`이모티콘은 최대 ${maxCount}개까지 넣을 수 있습니다.`);
                    const stickerNode = em.image_url
                      ? el("img", {
                          className: "inline-sticker-img",
                          src: em.image_url,
                          alt: em.name || "이모티콘",
                          title: em.name || "이모티콘",
                          contenteditable: "false",
                        })
                      : el("span", {
                          className: "inline-sticker",
                          textContent: em.glyph || "😊",
                          title: em.name || "이모티콘",
                          contenteditable: "false",
                        });
                    stickerNode.setAttribute("data-emoticon-id", String(em.id));

                    targetInput.focus();
                    const sel = window.getSelection();
                    let range = targetInput._savedRange;
                    if (!range && sel && sel.rangeCount > 0 && targetInput.contains(sel.getRangeAt(0).commonAncestorContainer)) {
                      range = sel.getRangeAt(0);
                    }
                    if (range && targetInput.contains(range.commonAncestorContainer)) {
                      range.deleteContents();
                      range.insertNode(stickerNode);
                      range.setStartAfter(stickerNode);
                      range.collapse(true);
                      if (sel) {
                        sel.removeAllRanges();
                        sel.addRange(range);
                      }
                      targetInput._savedRange = range.cloneRange();
                    } else {
                      targetInput.appendChild(stickerNode);
                      const newRange = document.createRange();
                      newRange.setStartAfter(stickerNode);
                      newRange.collapse(true);
                      if (sel) {
                        sel.removeAllRanges();
                        sel.addRange(newRange);
                      }
                      targetInput._savedRange = newRange.cloneRange();
                    }
                    return;
                  }

                  const count = (targetInput.value.match(/\[\[이모티콘:\d+\]\]/g) || []).length;
                  if (count >= maxCount) return showToast(`이모티콘은 최대 ${maxCount}개까지 넣을 수 있습니다.`);
                  const tag = `[[이모티콘:${em.id}]]`;
                  const start = targetInput.selectionStart ?? targetInput.value.length;
                  const end = targetInput.selectionEnd ?? targetInput.value.length;
                  targetInput.value = targetInput.value.slice(0, start) + tag + targetInput.value.slice(end);
                  targetInput.focus();
                  targetInput.setSelectionRange(start + tag.length, start + tag.length);
                  targetInput.dispatchEvent(new Event("input"));
                },
              },
              [iconEl, labelEl]
            )
          );
        });
      };

      packNames.forEach((pName) => {
        const pill = el("button", {
          type: "button",
          className: `pill${pName === activePack ? " active" : ""}`,
          textContent: `📦 ${pName}`,
          onClick: () => renderPackGrid(pName),
        });
        pill.dataset.pack = pName;
        tabsRow.appendChild(pill);
      });

      pickerBox.appendChild(tabsRow);
      pickerBox.appendChild(emojiGrid);
      renderPackGrid(activePack);
      refreshPickerGrid = () => renderPackGrid(activePack);
    }

    const toggleBtn = el("button", {
      type: "button",
      className: "btn btn-outline btn-sm",
      textContent: "😊 이모티콘",
      onClick: async () => {
        const willOpen = pickerBox.classList.contains("hidden");
        pickerBox.classList.toggle("hidden");
        if (willOpen) {
          await loadEmoticons();
          if (refreshPickerGrid) refreshPickerGrid();
        }
      },
    });
    return { toggleBtn, pickerBox };
  }

  async function loadEmoticonsPage() {
    const adminCard = document.getElementById("emoticon-admin-card");
    const canManage = isStaffOrAdmin();
    if (adminCard) adminCard.classList.toggle("hidden", !canManage);

    const list = await loadEmoticons();
    const gridWrap = document.getElementById("emoticons-grid");
    const countLabel = document.getElementById("emoticon-count-label");
    if (countLabel) countLabel.textContent = `${list.length}개`;
    if (!gridWrap) return;
    clear(gridWrap);
    if (!list.length) {
      gridWrap.appendChild(el("p", { className: "muted", textContent: "현재 등록된 이모티콘이 없습니다." }));
      return;
    }

    const groups = new Map();
    list.forEach((em) => {
      const pack = (em.pack_name || "체온이모티콘(1)").trim() || "체온이모티콘(1)";
      if (!groups.has(pack)) groups.set(pack, []);
      groups.get(pack).push(em);
    });

    gridWrap.style.display = "flex";
    gridWrap.style.flexDirection = "column";
    gridWrap.style.gap = "18px";

    groups.forEach((items, packName) => {
      const packMeta = EMOTICON_PACKS_META[packName];
      const packCost = packMeta ? Number(packMeta.gift_cost ?? 1000) : Number(items[0]?.gift_cost ?? 1000);
      const isOwned = packCost === 0 || OWNED_EMOTICON_PACKS.has(packName);
      const headerRight = el("div", { className: "row-gap" }, [
        el("span", { className: "badge-pink", textContent: `${items.length}개` }),
        packCost > 0
          ? el("span", { className: "badge-pink", textContent: `${packCost.toLocaleString()}P` })
          : el("span", { className: "badge-pink", textContent: "무료" }),
        isOwned
          ? el("span", { className: "badge-pink", style: "background:#d1fae5; color:#065f46", textContent: "✅ 보유 중" })
          : el("button", {
              type: "button",
              className: "btn btn-pink btn-sm",
              textContent: `🛒 ${packCost.toLocaleString()}P 구매하기`,
              onClick: async () => {
                if (!state.user) return showToast("로그인 후 구매할 수 있습니다.");
                try {
                  const res = await api("/api/emoticons/packs/purchase", {
                    method: "POST",
                    body: { pack_name: packName },
                  });
                  state.user.points = res.balance;
                  renderAuthArea();
                  renderHomeUserBox();
                  showToast(`🎉 '${packName}' 이모티콘을 구매했습니다! 이제 게시글/댓글에서 사용할 수 있어요.`);
                  await loadEmoticonsPage();
                } catch (err) {
                  showToast(err.message);
                }
              },
            }),
      ]);
      const packHeader = el("div", { className: "row-between" }, [
        el("h3", { textContent: `📦 ${packName}`, style: "margin:0" }),
        headerRight,
      ]);
      const packGrid = el("div", { className: "emoticon-grid" });

      items.forEach((em, idx) => {
        const preview = el(
          "div",
          { className: "emoticon-preview" },
          em.image_url ? [el("img", { src: em.image_url, alt: em.name })] : [em.glyph || "😊"]
        );
        const actions = el("div", { className: "row-gap" });
        if (canManage) {
          actions.appendChild(
            el("button", {
              type: "button",
              className: "btn btn-danger btn-sm",
              textContent: "삭제",
              onClick: async () => {
                try {
                  await api(`/api/emoticons/${em.id}`, { method: "DELETE" });
                  showToast("이모티콘이 삭제되었습니다.");
                  loadEmoticonsPage();
                } catch (err) {
                  showToast(err.message);
                }
              },
            })
          );
        }
        packGrid.appendChild(
          el("div", { className: "emoticon-card" }, [
            preview,
            el("div", { className: "emoticon-name", textContent: `${idx + 1}. ${em.name}` }),
            canManage ? actions : null,
          ])
        );
      });

      gridWrap.appendChild(el("div", { className: "form-stack" }, [packHeader, packGrid]));
    });
  }

  function showWritePostModal(defaultTab = "free", lockNotice = false) {
    if (!state.user) return showToast("로그인 후 작성할 수 있습니다.");
    const activeDefault = !lockNotice && state.boardTab !== "all" ? state.boardTab : defaultTab;
    const targetSection = lockNotice ? "notice" : "board";

    const tabSelect = el("select", {}, [
      ...(lockNotice ? [el("option", { value: "notice", textContent: "공지사항" })] : []),
      ...(!lockNotice
        ? (state.boardTabs || []).map((t) => el("option", { value: t.id, textContent: t.label }))
        : []),
    ]);
    tabSelect.value = activeDefault;

    const subHintBoard = el("strong", { textContent: TAB_LABELS[activeDefault] || "자유게시판" });
    tabSelect.addEventListener("change", () => {
      subHintBoard.textContent = TAB_LABELS[tabSelect.value] || tabSelect.value;
    });

    const titleInput = el("input", {
      type: "text",
      className: "pw-title-input",
      required: "true",
      maxlength: "120",
      placeholder: "제목을 써 주세요.",
    });
    const titleCounter = el("div", { className: "pw-char-count", textContent: "0/120" });
    titleInput.addEventListener("input", () => {
      titleCounter.textContent = `${titleInput.value.length}/120`;
    });

    const contentInput = createRichEditor("내용을 써 주세요. (YouTube 또는 SOOP VOD·캐치 URL을 붙여넣으면 영상이 자동 임베드됩니다)");
    const { toggleBtn: emojiToggleBtn, pickerBox } = buildEmoticonPicker(contentInput, 10);

    const makeToolBtn = (label, title, onClick) =>
      el("button", {
        type: "button",
        className: "pw-tool-btn",
        title,
        textContent: label,
        onMouseDown: (e) => e.preventDefault(),
        onClick,
      });

    const toolbar = el("div", { className: "pw-toolbar" }, [
      makeToolBtn("B", "굵게", () => { contentInput.focus(); document.execCommand("bold"); }),
      makeToolBtn("I", "기울임", () => { contentInput.focus(); document.execCommand("italic"); }),
      makeToolBtn("U", "밑줄", () => { contentInput.focus(); document.execCommand("underline"); }),
      makeToolBtn("S", "취소선", () => { contentInput.focus(); document.execCommand("strikeThrough"); }),
      el("span", { className: "pw-tool-sep" }),
      makeToolBtn("🔗 링크", "링크 삽입", () => {
        const url = prompt("삽입할 링크 URL을 입력하세요:", "https://");
        if (url && /^https?:\/\//i.test(url.trim())) {
          contentInput.focus();
          document.execCommand("insertText", false, ` ${url.trim()} `);
        }
      }),
      makeToolBtn("🎬 영상 링크", "YouTube / SOOP 영상 링크 삽입", () => {
        const url = prompt("YouTube 또는 SOOP VOD/캐치 링크를 입력하세요:", "https://");
        if (url && /^https?:\/\//i.test(url.trim())) {
          contentInput.focus();
          document.execCommand("insertText", false, `\n${url.trim()}\n`);
        }
      }),
      makeToolBtn("― 구분선", "구분선 삽입", () => {
        contentInput.focus();
        document.execCommand("insertText", false, "\n────────────\n");
      }),
    ]);

    // File attachments (max 4, photos & videos)
    const selectedFiles = [];
    const countLabel = el("span", { className: "muted small", textContent: "0/4" });
    const previewGrid = el("div", { className: "preview-grid hidden", style: "padding:10px 14px;" });
    const fileInput = el("input", {
      type: "file",
      multiple: "true",
      accept: "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,.mp3,.wav,audio/mpeg,audio/wav,audio/x-wav",
      className: "hidden",
    });

    function renderPreviews() {
      clear(previewGrid);
      countLabel.textContent = `${selectedFiles.length}/4`;
      previewGrid.classList.toggle("hidden", selectedFiles.length === 0);
      selectedFiles.forEach((f, idx) => {
        const objUrl = URL.createObjectURL(f);
        const isAudio = f.type.startsWith("audio/") || /\.(mp3|wav)$/i.test(f.name || "");
        const mediaNode = isAudio
          ? el("div", { style: "padding:8px; display:flex; flex-direction:column; gap:4px; align-items:center; justify-content:center; width:100%; height:100%; background:#fdf2f8" }, [
              el("span", { style: "font-size:1.4rem", textContent: "🎵" }),
              el("span", { className: "small", style: "font-size:0.72rem; font-weight:700; word-break:break-all; text-align:center", textContent: f.name }),
              el("audio", { src: objUrl, controls: "true", style: "width:100%; height:28px" }),
            ])
          : f.type.startsWith("video/")
            ? el("video", { src: objUrl, muted: "true" })
            : el("img", { src: objUrl, alt: f.name });
        previewGrid.appendChild(
          el("div", { className: "preview-item" }, [
            mediaNode,
            el("button", {
              type: "button",
              className: "preview-remove",
              textContent: "✕",
              onClick: (e) => {
                e.stopPropagation();
                selectedFiles.splice(idx, 1);
                renderPreviews();
              },
            }),
          ])
        );
      });
    }

    function addFiles(fileList) {
      for (const f of Array.from(fileList)) {
        if (selectedFiles.length >= 4) {
          showToast("파일은 최대 4개까지 첨부할 수 있습니다.");
          break;
        }
        const isAudio = f.type.startsWith("audio/") || /\.(mp3|wav)$/i.test(f.name || "");
        if (!f.type.startsWith("image/") && !f.type.startsWith("video/") && !isAudio) {
          showToast("사진, 영상, 또는 MP3/WAV 오디오 파일만 첨부할 수 있습니다.");
          continue;
        }
        selectedFiles.push(f);
      }
      renderPreviews();
    }

    fileInput.addEventListener("change", () => {
      addFiles(fileInput.files);
      fileInput.value = "";
    });

    const uploadBar = el("div", { className: "pw-upload-bar" }, [
      el("span", { textContent: "⬆️ 클릭하거나 파일을 끌어다 놓아 올려요 (사진·영상·MP3/WAV 최대 4개)" }),
      countLabel,
    ]);
    uploadBar.addEventListener("click", () => fileInput.click());
    uploadBar.addEventListener("dragover", (e) => { e.preventDefault(); uploadBar.classList.add("dragover"); });
    uploadBar.addEventListener("dragleave", () => uploadBar.classList.remove("dragover"));
    uploadBar.addEventListener("drop", (e) => {
      e.preventDefault();
      uploadBar.classList.remove("dragover");
      if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
    });

    const emojiBar = el("div", { className: "pw-emoji-bar" }, [
      emojiToggleBtn,
      el("span", { className: "muted small", textContent: "커서 자리에 들어가요 (최대 10개)" }),
    ]);
    emojiBar.addEventListener("click", (e) => {
      if (e.target !== emojiToggleBtn && !emojiToggleBtn.contains(e.target)) {
        emojiToggleBtn.click();
      }
    });

    const anonCheck = el("input", { type: "checkbox" });
    const pinCheck = el("input", { type: "checkbox" });
    const isAdmin = ["admin", "staff"].includes(state.user.role);

    const previewBox = el("div", { className: "pw-preview-box hidden" });
    const previewBtn = el("button", {
      type: "button",
      className: "btn btn-outline",
      textContent: "미리보기",
      onClick: () => {
        const isHidden = previewBox.classList.contains("hidden");
        if (isHidden) {
          clear(previewBox);
          previewBox.appendChild(el("div", { className: "muted small", style: "margin-bottom:8px; font-weight:700", textContent: "👀 작성 미리보기" }));
          previewBox.appendChild(el("h2", { style: "margin:0 0 12px; font-size:1.25rem", textContent: titleInput.value.trim() || "(제목 없음)" }));
          const bodyPreview = el("div", { className: "post-read-body" });
          renderRichPostBody(bodyPreview, serializeRichEditor(contentInput), true);
          previewBox.appendChild(bodyPreview);
          previewBox.classList.remove("hidden");
          previewBtn.textContent = "미리보기 닫기";
        } else {
          previewBox.classList.add("hidden");
          previewBtn.textContent = "미리보기";
        }
      },
    });

    const cancelBtn = el("button", {
      type: "button",
      className: "btn btn-outline",
      textContent: "취소",
      onClick: () => closePostDetailView(),
    });
    const submitBtn = el("button", { type: "submit", className: "btn btn-pink", textContent: "등록" });

    const form = el("form", { className: "post-write-card form-stack" }, [
      el("div", { className: "pw-sub-hint" }, [
        subHintBoard,
        document.createTextNode("에 글을 써요."),
      ]),
      el("div", { className: "pw-meta-row" }, [
        el("label", { style: "min-width:180px" }, [lockNotice ? "구분" : "게시판", tabSelect]),
        el("label", { className: "checkbox-row", style: "padding:8px 12px; border:1px solid var(--border); border-radius:10px" }, [
          anonCheck,
          el("span", { textContent: "🕵️ 익명으로 작성" }),
        ]),
        isAdmin
          ? el("label", { className: "checkbox-row", style: "padding:8px 12px; border:1px solid var(--border); border-radius:10px" }, [
              pinCheck,
              el("span", { textContent: "📌 상단 고정" }),
            ])
          : null,
      ]),
      el("label", {}, ["제목", titleInput, titleCounter]),
      el("div", { className: "form-stack", style: "gap:6px" }, [
        el("span", { style: "font-weight:600; font-size:0.9rem", textContent: "본문" }),
        el("div", { className: "pw-editor-box" }, [
          toolbar,
          contentInput,
          fileInput,
          uploadBar,
          previewGrid,
        ]),
      ]),
      emojiBar,
      pickerBox,
      el("div", { className: "muted small", textContent: "💡 YouTube / SOOP VOD·캐치 링크를 본문에 붙여넣으면 자동으로 영상 플레이어가 표시됩니다." }),
      previewBox,
      el("div", { className: "pw-footer-actions" }, [cancelBtn, previewBtn, submitBtn]),
    ]);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!titleInput.value.trim()) {
        showToast("제목을 입력해 주세요.");
        titleInput.focus();
        return;
      }
      const rawContent = serializeRichEditor(contentInput).trim();
      if (!rawContent) {
        showToast("내용을 입력하세요.");
        contentInput.focus();
        return;
      }
      if (rawContent.length > 5000) {
        showToast("내용은 5,000자 이하로 작성해주세요.");
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "등록 중...";
      try {
        let attachments = [];
        if (selectedFiles.length > 0) {
          const fd = new FormData();
          selectedFiles.forEach((f) => fd.append("files", f));
          const upRes = await fetch("/api/uploads", {
            method: "POST",
            headers: state.csrfToken ? { "X-CSRF-Token": state.csrfToken } : {},
            credentials: "same-origin",
            body: fd,
          });
          const upData = await upRes.json().catch(() => ({}));
          if (!upRes.ok) throw new Error(upData.detail || "파일 업로드에 실패했습니다.");
          attachments = upData.files || [];
        }

        const created = await api("/api/posts", {
          method: "POST",
          body: {
            tab: tabSelect.value,
            title: titleInput.value,
            content: rawContent,
            is_pinned: pinCheck.checked,
            is_anonymous: anonCheck.checked,
            attachments,
          },
        });
        showToast(
          created.awarded
            ? `게시글이 등록되었습니다. (+${created.awarded}P 적립!)`
            : "게시글이 등록되었습니다. (일일 글쓰기 포인트 3회 적립 완료)"
        );
        await refreshMe();
        if (tabSelect.value === "notice") loadNotices();
        else loadBoard();
        if (created && created.id) {
          openPostDetail(created.id, false);
        } else {
          closePostDetailView();
        }
      } catch (err) {
        showToast(err.message);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "등록";
      }
    });

    const listView = document.getElementById(`${targetSection}-list-view`);
    const detailView = document.getElementById(`${targetSection}-detail-view`);
    if (!listView || !detailView) return;

    clear(detailView);
    detailView.appendChild(
      el("div", { className: "pw-page-head" }, [
        el("div", { className: "pw-head-left" }, [
          el("span", { className: "pw-head-ico", textContent: "✏️" }),
          el("h1", { className: "pw-head-title", textContent: lockNotice ? "공지사항 작성" : "글쓰기" }),
        ]),
        el("button", {
          type: "button",
          className: "btn btn-outline btn-sm",
          textContent: "← 목록으로",
          onClick: () => closePostDetailView(),
        }),
      ])
    );
    detailView.appendChild(form);
    listView.classList.add("hidden");
    detailView.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => titleInput.focus(), 60);
  }

  // Signatures
  function showSignatureModal(existing = null) {
    const isEdit = Boolean(existing);
    const titleIn = el("input", { type: "text", required: "true", maxlength: "60", value: existing ? existing.title : "", placeholder: "예: 우치다" });
    const countIn = el("input", { type: "number", required: "true", min: "1", value: existing ? String(existing.balloon_count) : "", placeholder: "예: 101" });
    const clipIn = el("input", { type: "url", maxlength: "300", value: existing ? (existing.clip_url || "") : "", placeholder: "https://vod.sooplive.com/player/..." });
    const imgIn = el("input", { type: "text", maxlength: "300", value: existing ? (existing.image_url || "") : "", placeholder: "썸네일 이미지 URL (선택)" });
    const tagsIn = el("input", { type: "text", maxlength: "80", value: existing ? (existing.tags || "") : "", placeholder: "realhot,new,hot (선택)" });
    const descIn = el("input", { type: "text", maxlength: "200", value: existing ? (existing.description || "") : "", placeholder: "설명 (선택)" });

    const form = el("form", { className: "form-stack" }, [
      el("label", {}, ["시그니처 이름 *", titleIn]),
      el("label", {}, ["풍선 개수 *", countIn]),
      el("label", {}, ["클립 URL (선택)", clipIn]),
      el("label", {}, ["썸네일 URL (선택)", imgIn]),
      el("label", {}, ["태그 (realhot, new, hot)", tagsIn]),
      el("label", {}, ["설명", descIn]),
      el("div", { className: "modal-footer-end" }, [
        el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "취소", onClick: closeModal }),
        el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: isEdit ? "수정 저장" : "시그니처 등록" }),
      ]),
    ]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        title: titleIn.value,
        balloon_count: Number(countIn.value),
        category: "시그니처",
        description: descIn.value,
        badge: "💖",
        clip_url: clipIn.value,
        image_url: imgIn.value,
        tags: tagsIn.value,
      };
      try {
        if (isEdit) {
          await api(`/api/signatures/${existing.id}`, { method: "PUT", body: payload });
          showToast("시그니처가 수정되었습니다.");
        } else {
          await api("/api/signatures", { method: "POST", body: payload });
          showToast("시그니처가 등록되었습니다.");
        }
        closeModal();
        loadSignatures();
      } catch (err) {
        showToast(err.message);
      }
    });
    openModal(isEdit ? "시그니처 수정" : "새 시그니처 추가", form);
  }

  function renderFilteredSignatures() {
    const grid = document.getElementById("signatures-grid");
    const descEl = document.getElementById("sig-range-desc");
    clear(grid);

    const range = state.sigCategory;
    if (range === "new") descEl.textContent = "최근 새롭게 나온 시그입니다!";
    else if (range === "realhot") descEl.textContent = "최근 기간동안 자주 나왔던 시그입니다!";
    else if (range === "hot") descEl.textContent = "열혈 시그니처 목록입니다!";
    else descEl.textContent = "";

    let items = [...state.allSignatures];
    if (range !== "all") {
      items = items.filter((s) => {
        const num = Number(s.balloon_count);
        const tagList = (s.tags || "").split(",").map((t) => t.trim());
        if (range === "realhot" || range === "new" || range === "hot") return tagList.includes(range);
        if (range === "100s") return num >= 100 && num <= 199;
        if (range === "200s") return num >= 200 && num <= 299;
        if (range === "300s") return num >= 300 && num <= 399;
        if (range === "400to900") return num >= 400 && num <= 999;
        if (range === "1000s") return num >= 1000 && num <= 1999;
        if (range === "2000s") return num >= 2000 && num <= 2999;
        if (range === "3000s") return num >= 3000 && num <= 9999;
        if (range === "10000s") return num >= 10000;
        return true;
      });
    }

    const kw = state.sigKeyword.trim().toLowerCase();
    if (kw) {
      items = items.filter(
        (s) => s.title.toLowerCase().includes(kw) || String(s.balloon_count).includes(kw)
      );
    }

    if (state.sigSort === "asc") items.sort((a, b) => a.balloon_count - b.balloon_count);
    else if (state.sigSort === "desc") items.sort((a, b) => b.balloon_count - a.balloon_count);
    else if (state.sigSort === "korean") items.sort((a, b) => a.title.localeCompare(b.title, "ko"));

    if (!items.length) {
      grid.appendChild(el("p", { className: "muted", textContent: "검색 결과가 없습니다." }));
      return;
    }

    const adminMode = isStaffOrAdmin();
    items.forEach((s) => {
      const thumbChildren = [];
      if (s.image_url) {
        thumbChildren.push(el("img", { src: s.image_url, alt: s.title, loading: "lazy" }));
      } else {
        thumbChildren.push(el("div", { className: "sig-thumb-title", textContent: s.title }));
        thumbChildren.push(el("div", { className: "sig-thumb-num", textContent: `🎈 ${s.balloon_count.toLocaleString()}` }));
      }
      if (s.clip_url) {
        thumbChildren.push(el("span", { className: "sig-clip-badge", textContent: "▶ 클립" }));
      }

      const card = el(
        "div",
        {
          className: `sig-card${s.clip_url ? " has-clip" : ""}`,
          onClick: s.clip_url ? () => window.open(s.clip_url, "_blank", "noopener,noreferrer") : undefined,
        },
        [
          el("div", { className: "sig-thumb" }, thumbChildren),
          el("div", { className: "sig-card-body" }, [
            el("div", { className: "sig-card-title", textContent: s.title, title: s.title }),
            el("span", { className: "sig-count-pill", textContent: `🎈 ${s.balloon_count.toLocaleString()}개` }),
            adminMode
              ? el("div", { className: "row-gap", style: "margin-top:auto" }, [
                  el("button", {
                    className: "btn btn-outline btn-sm",
                    textContent: "수정",
                    onClick: (e) => {
                      e.stopPropagation();
                      showSignatureModal(s);
                    },
                  }),
                  el("button", {
                    className: "btn btn-danger btn-sm",
                    textContent: "삭제",
                    onClick: async (e) => {
                      e.stopPropagation();
                      await api(`/api/signatures/${s.id}`, { method: "DELETE" });
                      showToast("시그니처가 삭제되었습니다.");
                      loadSignatures();
                    },
                  }),
                ])
              : null,
          ]),
        ]
      );
      grid.appendChild(card);
    });
  }

  async function loadSignatures() {
    document.getElementById("sig-add-btn").classList.toggle("hidden", !isStaffOrAdmin());
    const data = await api("/api/signatures");
    state.allSignatures = data.signatures || [];
    renderFilteredSignatures();
  }

  // Calendar
  const EVENT_COLOR_PRESETS = [
    { hex: "#ec4899", name: "핑크" },
    { hex: "#8b5cf6", name: "퍼플" },
    { hex: "#3b82f6", name: "블루" },
    { hex: "#10b981", name: "민트" },
    { hex: "#f59e0b", name: "골드" },
    { hex: "#6b7280", name: "휴방/그레이" },
  ];

  function showCalendarEventModal(existing = null, defaultDate = "") {
    const isEdit = Boolean(existing);
    const titleIn = el("input", { type: "text", required: "true", maxlength: "80", value: existing ? existing.title : "", placeholder: "일정 제목" });
    const dateIn = el("input", { type: "date", required: "true", value: existing ? existing.event_date : defaultDate });
    const timeIn = el("input", { type: "time", required: "true", value: existing ? existing.start_time : "20:00" });
    const catSel = el("select", {}, [
      el("option", { value: "live", textContent: "정규 방송" }),
      el("option", { value: "collab", textContent: "합방" }),
      el("option", { value: "event", textContent: "이벤트" }),
      el("option", { value: "rest", textContent: "휴방" }),
    ]);
    catSel.value = existing ? existing.category : "live";
    const descIn = el("input", { type: "text", maxlength: "300", value: existing ? (existing.description || "") : "", placeholder: "일정 설명 (선택)" });

    const colorIn = el("input", { type: "color", value: existing?.color || "#ec4899" });
    const swatchWrap = el("div", { className: "color-swatches" });
    function syncSwatches() {
      swatchWrap.querySelectorAll(".color-swatch").forEach((b) => {
        b.classList.toggle("active", b.dataset.hex.toLowerCase() === colorIn.value.toLowerCase());
      });
    }
    EVENT_COLOR_PRESETS.forEach((p) => {
      swatchWrap.appendChild(
        el("button", {
          type: "button",
          className: "color-swatch",
          dataset: { hex: p.hex },
          style: `background:${p.hex}`,
          title: p.name,
          onClick: () => {
            colorIn.value = p.hex;
            syncSwatches();
          },
        })
      );
    });
    swatchWrap.appendChild(colorIn);
    colorIn.addEventListener("input", syncSwatches);
    syncSwatches();

    const footer = el("div", { className: "modal-footer-end" }, [
      isEdit
        ? el("button", {
            type: "button",
            className: "btn btn-danger btn-sm",
            textContent: "삭제",
            onClick: async () => {
              await api(`/api/calendar/${existing.id}`, { method: "DELETE" });
              closeModal();
              showToast("일정이 삭제되었습니다.");
              loadCalendar();
            },
          })
        : null,
      el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "취소", onClick: closeModal }),
      el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: isEdit ? "수정 저장" : "일정 등록" }),
    ]);

    const form = el("form", { className: "form-stack" }, [
      el("label", {}, ["일정 제목 *", titleIn]),
      el("label", {}, ["날짜 *", dateIn]),
      el("label", {}, ["시간 *", timeIn]),
      el("label", {}, ["구분", catSel]),
      el("label", {}, ["일정 색상", swatchWrap]),
      el("label", {}, ["설명", descIn]),
      footer,
    ]);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        title: titleIn.value,
        event_date: dateIn.value,
        start_time: timeIn.value,
        category: catSel.value,
        description: descIn.value,
        color: colorIn.value,
      };
      if (isEdit) {
        await api(`/api/calendar/${existing.id}`, { method: "PUT", body: payload });
        showToast("일정이 수정되었습니다.");
      } else {
        await api("/api/calendar", { method: "POST", body: payload });
        showToast("일정이 등록되었습니다.");
      }
      closeModal();
      loadCalendar();
    });
    openModal(isEdit ? "일정 수정 / 삭제" : "새 일정 추가", form);
  }

  async function loadCalendar() {
    const ym = `${state.calYear}-${String(state.calMonth).padStart(2, "0")}`;
    document.getElementById("cal-month-label").textContent = ym;
    const adminMode = isStaffOrAdmin();
    document.getElementById("cal-add-btn").classList.toggle("hidden", !adminMode);

    const data = await api(`/api/calendar?month=${ym}`);
    const events = data.events || [];

    const byDay = {};
    events.forEach((ev) => {
      const day = Number(ev.event_date.split("-")[2]);
      if (!byDay[day]) byDay[day] = [];
      byDay[day].push(ev);
    });

    const grid = document.getElementById("cal-grid");
    clear(grid);

    const firstWeekday = new Date(state.calYear, state.calMonth - 1, 1).getDay();
    const daysInMonth = new Date(state.calYear, state.calMonth, 0).getDate();
    const now = new Date();
    const isCurMonth = state.calYear === now.getFullYear() && state.calMonth === now.getMonth() + 1;
    const todayDay = now.getDate();

    for (let i = 0; i < firstWeekday; i++) {
      grid.appendChild(el("div", { className: "cal-cell empty" }));
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dayEvents = byDay[day] || [];
      const dayStr = `${ym}-${String(day).padStart(2, "0")}`;
      const isToday = isCurMonth && day === todayDay;
      const cell = el(
        "div",
        {
          className: `cal-cell${isToday ? " today" : ""}${adminMode ? " clickable" : ""}`,
          onClick: adminMode ? () => showCalendarEventModal(null, dayStr) : undefined,
        },
        [
          el("div", { className: "cal-day", textContent: isToday ? `${day} · 오늘` : String(day) }),
          ...dayEvents.map((ev) =>
            el("div", {
              className: "cal-chip",
              style: `background:${ev.color || "#ec4899"}`,
              textContent: `${ev.start_time} ${ev.title}`,
              title: `${ev.title}${ev.description ? ` (${ev.description})` : ""}`,
              onClick: adminMode
                ? (e) => {
                    e.stopPropagation();
                    showCalendarEventModal(ev);
                  }
                : undefined,
            })
          ),
        ]
      );
      grid.appendChild(cell);
    }

    const renderCalEventItem = (ev, isPast = false) => {
      const evColor = ev.color || "#ec4899";
      const rightBox = el("div", { className: "row-gap" }, [
        el("span", { className: "muted small", textContent: `${ev.event_date} ${ev.start_time}` }),
      ]);
      if (adminMode) {
        rightBox.appendChild(
          el("button", {
            className: "btn btn-outline btn-sm",
            textContent: "수정",
            onClick: () => showCalendarEventModal(ev),
          })
        );
        rightBox.appendChild(
          el("button", {
            className: "btn btn-danger btn-sm",
            textContent: "삭제",
            onClick: async () => {
              await api(`/api/calendar/${ev.id}`, { method: "DELETE" });
              showToast("일정이 삭제되었습니다.");
              loadCalendar();
            },
          })
        );
      }
      return el(
        "div",
        {
          className: "list-item",
          style: `border-left: 5px solid ${evColor}${isPast ? "; opacity: 0.75" : ""}`,
        },
        [
          el("div", {}, [
            el("span", {
              className: "badge-pink",
              style: `background:${evColor}; color:#fff`,
              textContent: CAL_CAT_LABELS[ev.category] || ev.category,
            }),
            el("strong", { textContent: ` ${ev.title}` }),
            el("div", { className: "muted small", textContent: ev.description }),
          ]),
          rightBox,
        ]
      );
    };

    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const upcomingEvents = events
      .filter((ev) => (ev.event_date || "") >= todayStr)
      .sort((a, b) => `${a.event_date} ${a.start_time || ""}`.localeCompare(`${b.event_date} ${b.start_time || ""}`));
    const pastEvents = events
      .filter((ev) => (ev.event_date || "") < todayStr)
      .sort((a, b) => `${b.event_date} ${b.start_time || ""}`.localeCompare(`${a.event_date} ${a.start_time || ""}`));

    const listWrap = document.getElementById("cal-event-list");
    clear(listWrap);
    if (!upcomingEvents.length) {
      listWrap.appendChild(
        el("p", {
          className: "muted",
          textContent: events.length ? "예정된 일정이 없습니다." : "이번 달 등록된 일정이 없습니다.",
        })
      );
    } else {
      upcomingEvents.forEach((ev) => listWrap.appendChild(renderCalEventItem(ev, false)));
    }

    const pastCard = document.getElementById("cal-past-card");
    const pastWrap = document.getElementById("cal-past-list");
    if (pastCard && pastWrap) {
      clear(pastWrap);
      pastCard.classList.toggle("hidden", !pastEvents.length);
      pastEvents.forEach((ev) => pastWrap.appendChild(renderCalEventItem(ev, true)));
    }
  }

  // Points & SOOP Link
  function renderSoopLinkSection() {
    const statusBox = document.getElementById("soop-link-status-box");
    const pendingBox = document.getElementById("soop-pending-box");
    const unlinkBtn = document.getElementById("soop-unlink-btn");

    clear(statusBox);
    clear(pendingBox);
    pendingBox.classList.add("hidden");
    unlinkBtn.classList.add("hidden");

    if (!state.user) {
      statusBox.textContent = "로그인하면 SOOP 아이디를 연동하고 채팅 포인트를 적립할 수 있습니다.";
      return;
    }

    if (state.user.soop_verified) {
      statusBox.appendChild(el("strong", { textContent: `✅ 연동 완료: ${state.user.soop_id}` }));
      statusBox.appendChild(el("div", { className: "muted small", textContent: "이제 방송 채팅 참여 시 자동으로 포인트가 적립됩니다." }));
      unlinkBtn.classList.remove("hidden");
    } else {
      statusBox.textContent = "아직 연동된 SOOP 아이디가 없습니다.";
    }

    if (state.user.soop_pending_id && state.user.soop_verify_code) {
      pendingBox.classList.remove("hidden");
      pendingBox.appendChild(
        el("div", {
          textContent: `인증 대기 중 (${state.user.soop_pending_id}) — 본인 SOOP 방송국 소개글에 아래 코드를 입력하고 저장한 뒤 확인 버튼을 누르세요:`,
        })
      );
      pendingBox.appendChild(
        el("div", { style: "margin:8px 0; font-size:1.1rem" }, [
          el("strong", { textContent: state.user.soop_verify_code }),
        ])
      );
      pendingBox.appendChild(
        el("div", {
          className: "muted small",
          textContent: "인증 완료 후에는 소개글에서 코드를 지우셔도 계속 연동 상태가 유지됩니다.",
        })
      );
      pendingBox.appendChild(
        el("div", { className: "row-gap mt-12" }, [
          el("button", {
            type: "button",
            className: "btn btn-pink btn-sm",
            textContent: "방송국 소개글로 인증 확인",
            onClick: async () => {
              try {
                const res = await api("/api/soop/link/verify-station", { method: "POST" });
                showToast(res.message || "SOOP 계정 인증 완료!");
                await refreshMe();
                renderHomeUserBox();
              } catch (err) {
                showToast(err.message);
              }
            },
          }),
        ])
      );
    }
  }

  async function refreshCollectorStatus() {
    const box = document.getElementById("collector-status-box");
    const logsWrap = document.getElementById("collector-logs");
    if (!box || !logsWrap) return;
    try {
      const st = await api("/api/integrations/soop/collector/status");
      if (state.user && typeof st.my_points === "number" && st.my_points !== Number(state.user.points)) {
        state.user.points = st.my_points;
        renderAuthArea();
        renderHomeUserBox();
      }
      clear(box);
      box.appendChild(el("strong", { textContent: st.status_text }));
      box.appendChild(
        el("div", {
          className: "muted small",
          textContent: `내 감지 채팅 ${st.messages_seen.toLocaleString()}건 · 내 자동 적립 ${st.points_awarded.toLocaleString()}P`,
        })
      );
      clear(logsWrap);
      if (!(st.recent_logs || []).length) {
        logsWrap.appendChild(el("div", { className: "muted small", textContent: "아직 자동 적립된 실시간 채팅 로그가 없습니다." }));
      } else {
        st.recent_logs.forEach((line) => {
          logsWrap.appendChild(el("div", { className: "list-item", textContent: line }));
        });
      }
    } catch {
      box.textContent = "수집기 상태를 불러오지 못했습니다.";
    }
  }

  async function loadPredictions() {
    const wrap = document.getElementById("predictions-list");
    const addBtn = document.getElementById("pred-add-btn");
    if (!wrap) return;
    const adminMode = isStaffOrAdmin();
    addBtn.classList.toggle("hidden", !adminMode);

    const data = await api("/api/predictions");
    const preds = data.predictions || [];
    clear(wrap);
    if (!preds.length) {
      wrap.appendChild(el("p", { className: "muted", textContent: "현재 등록된 승부예측이 없습니다." }));
      return;
    }

    const STATUS_BADGE = {
      open: "🟢 진행 중",
      locked: "🔒 마감됨",
      settled: "🏆 정산 완료",
      cancelled: "❌ 취소됨",
    };

    const OPTION_COLORS = ["#ec4899", "#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#06b6d4", "#6366f1", "#84cc16", "#f97316"];

    preds.forEach((pr) => {
      const options = pr.options || [];
      let selectedChoice = pr.my_bets && pr.my_bets.length ? String(pr.my_bets[0].choice) : "0";
      const optNodes = [];

      const barChildren = options.map((opt, idx) =>
        el("div", {
          style: `width:${opt.pct}%; height:100%; background:${OPTION_COLORS[idx % OPTION_COLORS.length]}`,
        })
      );

      options.forEach((opt, idx) => {
        const color = OPTION_COLORS[idx % OPTION_COLORS.length];
        const isWinner = pr.status === "settled" && String(pr.winner) === String(opt.index);
        const node = el(
          "div",
          {
            className: `pred-opt${isWinner ? " winner" : ""}${pr.status === "open" && selectedChoice === String(opt.index) ? " selected" : ""}`,
            style: `border-left: 4px solid ${color}`,
          },
          [
            el("div", { className: "row-gap", style: "justify-content:space-between" }, [
              el("strong", { textContent: `${idx + 1}. ${opt.label}` }),
              el("span", {
                className: "badge-pink",
                style: `background:${color}1a; color:${color}`,
                textContent: `${opt.pct}% · ${opt.odds}배`,
              }),
            ]),
            el("div", { className: "muted small", textContent: `${opt.pool.toLocaleString()}P (${opt.count}명)` }),
          ]
        );
        if (pr.status === "open") {
          node.addEventListener("click", () => {
            selectedChoice = String(opt.index);
            optNodes.forEach((n) => n.classList.remove("selected"));
            node.classList.add("selected");
          });
        }
        optNodes.push(node);
      });

      const betFormRow = pr.status === "open"
        ? (() => {
            const amtIn = el("input", { type: "number", min: "10", step: "10", placeholder: "베팅 포인트", style: "width:150px" });
            const betForm = el("form", { className: "row-gap" }, [
              amtIn,
              el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "+50", onClick: () => { amtIn.value = String((Number(amtIn.value) || 0) + 50); } }),
              el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "+100", onClick: () => { amtIn.value = String((Number(amtIn.value) || 0) + 100); } }),
              el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "+500", onClick: () => { amtIn.value = String((Number(amtIn.value) || 0) + 500); } }),
              el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "베팅하기" }),
            ]);
            betForm.addEventListener("submit", async (e) => {
              e.preventDefault();
              if (!state.user) return showToast("로그인 후 베팅할 수 있습니다.");
              const amt = Number(amtIn.value);
              if (!amt || amt <= 0) return showToast("베팅할 포인트를 입력하세요.");
              try {
                await api(`/api/predictions/${pr.id}/bet`, {
                  method: "POST",
                  body: { choice: selectedChoice, amount: amt },
                });
                const chosen = options.find((o) => String(o.index) === selectedChoice);
                showToast(`'${chosen ? chosen.label : selectedChoice}'에 ${amt.toLocaleString()}P 베팅 완료!`);
                await refreshMe();
                loadPointsPage();
              } catch (err) {
                showToast(err.message);
              }
            });
            return betForm;
          })()
        : null;

      const adminRow = adminMode
        ? el("div", { className: "row-gap" }, [
            pr.status === "open"
              ? el("button", {
                  className: "btn btn-outline btn-sm",
                  textContent: "베팅 마감",
                  onClick: async () => {
                    await api(`/api/predictions/${pr.id}/lock`, { method: "POST" });
                    showToast("베팅이 마감되었습니다.");
                    loadPredictions();
                  },
                })
              : null,
            ...(pr.status === "open" || pr.status === "locked"
              ? options.map((opt, idx) =>
                  el("button", {
                    className: "btn btn-pink btn-sm",
                    style: `background:${OPTION_COLORS[idx % OPTION_COLORS.length]}`,
                    textContent: `${opt.label} 승리`,
                    onClick: async () => {
                      await api(`/api/predictions/${pr.id}/settle`, {
                        method: "POST",
                        body: { winner: String(opt.index) },
                      });
                      showToast(`'${opt.label}' 승리로 정산 완료!`);
                      await refreshMe();
                      loadPointsPage();
                    },
                  })
                )
              : []),
            pr.status === "open" || pr.status === "locked"
              ? el("button", {
                  className: "btn btn-outline btn-sm",
                  textContent: "취소(환불)",
                  onClick: async () => {
                    await api(`/api/predictions/${pr.id}/cancel`, { method: "POST" });
                    showToast("승부예측 취소 및 환불 완료!");
                    await refreshMe();
                    loadPointsPage();
                  },
                })
              : null,
            el("button", {
              className: "btn btn-danger btn-sm",
              textContent: "삭제",
              onClick: async () => {
                await api(`/api/predictions/${pr.id}`, { method: "DELETE" });
                showToast("승부예측이 삭제되었습니다.");
                await refreshMe();
                loadPointsPage();
              },
            }),
          ])
        : null;

      const winOpt = options.find((o) => String(o.index) === String(pr.winner));
      const myBetText = (pr.my_bets || [])
        .map((mb) => {
          const opt = options.find((o) => String(o.index) === String(mb.choice));
          return `${opt ? opt.label : mb.choice} ${mb.amount.toLocaleString()}P${mb.payout > 0 ? ` (획득 ${mb.payout.toLocaleString()}P)` : ""}`;
        })
        .join(" · ");

      wrap.appendChild(
        el("div", { className: "pred-card" }, [
          el("div", { className: "pred-head" }, [
            el("strong", { style: "font-size:1.05rem", textContent: pr.title }),
            el("div", { className: "row-gap" }, [
              pr.closes_at_kst
                ? el("span", { className: "muted small", textContent: `⏰ 마감: ${pr.closes_at_kst}` })
                : null,
              el("span", {
                className: "badge-pink",
                textContent: pr.status === "settled" && winOpt ? `🏆 ${winOpt.label} 승리` : (STATUS_BADGE[pr.status] || pr.status),
              }),
            ]),
          ]),
          el("div", { className: "pred-bar-wrap" }, barChildren),
          el("div", { className: "pred-options-grid" }, optNodes),
          myBetText ? el("div", { className: "muted small", textContent: `내 베팅: ${myBetText}` }) : null,
          betFormRow,
          adminRow,
        ])
      );
    });
  }

  async function loadPointsPage() {
    try { renderSoopLinkSection(); } catch (_) {}
    try { renderHomeUserBox(); } catch (_) {}
    refreshCollectorStatus();
    loadPredictions();

    try {
      const shopData = await api("/api/shop/items");
      const shopGrid = document.getElementById("shop-grid");
      const shopAddBtn = document.getElementById("shop-add-btn");
      clear(shopGrid);
      const adminMode = isStaffOrAdmin();
      shopAddBtn.classList.toggle("hidden", !adminMode);

      if (!(shopData.items || []).length) {
        shopGrid.appendChild(el("p", { className: "muted", textContent: "현재 등록된 상품이 없습니다." }));
      }
      (shopData.items || []).forEach((item) => {
        const qtyInput = el("input", {
          type: "number",
          min: "1",
          max: String(Math.min(100, Math.max(1, Number(item.stock || 1)))),
          value: "1",
          style: "width:64px; padding:5px 8px; text-align:center",
          title: "교환 수량",
        });
        const actions = el("div", { className: "row-gap" }, [
          qtyInput,
          el("button", {
            className: "btn btn-pink btn-sm",
            textContent: "교환하기",
            onClick: async () => {
              if (!state.user) return showToast("로그인이 필요합니다.");
              const qty = Math.max(1, Math.min(100, Number(qtyInput.value || 1)));
              try {
                const res = await api("/api/shop/redeem", {
                  method: "POST",
                  body: { item_id: item.id, quantity: qty, note: "" },
                });
                showToast(
                  res.double_points_until
                    ? `${res.item_name} 적용 완료! (${formatDate(res.double_points_until)}까지 획득 포인트 2배)`
                    : res.is_profile_ticket
                      ? `✨ 프로필 강화권 ${res.quantity || qty}장 구매 완료! (보유 ${res.profile_tickets}장)`
                      : `${res.item_name} 교환 완료! (자동 승인)`
                );
                await refreshMe();
                loadPointsPage();
                if (res.is_profile_ticket) openProfileEnhanceModal();
              } catch (err) {
                showToast(err.message);
              }
            },
          }),
        ]);
        if (adminMode) {
          actions.appendChild(
            el("button", {
              className: "btn btn-outline btn-sm",
              textContent: "수정",
              onClick: () => {
                const nameIn = el("input", { type: "text", required: "true", maxlength: "60", value: item.name });
                const costIn = el("input", { type: "number", required: "true", min: "1", value: String(item.cost) });
                const stockIn = el("input", { type: "number", required: "true", min: "0", value: String(item.stock) });
                const descIn = el("input", { type: "text", required: "true", maxlength: "200", value: item.description });
                const form = el("form", { className: "form-stack" }, [
                  el("label", {}, ["상품명", nameIn]),
                  el("label", {}, ["필요 포인트", costIn]),
                  el("label", {}, ["재고", stockIn]),
                  el("label", {}, ["설명", descIn]),
                  el("button", { type: "submit", className: "btn btn-pink", textContent: "수정 저장" }),
                ]);
                form.addEventListener("submit", async (e) => {
                  e.preventDefault();
                  await api(`/api/shop/items/${item.id}`, {
                    method: "PUT",
                    body: {
                      name: nameIn.value,
                      cost: Number(costIn.value),
                      stock: Number(stockIn.value),
                      description: descIn.value,
                    },
                  });
                  closeModal();
                  showToast("상품이 수정되었습니다.");
                  loadPointsPage();
                });
                openModal("상점 상품 수정", form);
              },
            })
          );
          actions.appendChild(
            el("button", {
              className: "btn btn-danger btn-sm",
              textContent: "삭제",
              onClick: async () => {
                await api(`/api/shop/items/${item.id}`, { method: "DELETE" });
                showToast("상품이 삭제되었습니다.");
                loadPointsPage();
              },
            })
          );
        }
        shopGrid.appendChild(
          el("div", { className: "shop-card" }, [
            el("div", {}, [
              el("strong", { textContent: item.name }),
              el("p", { className: "muted small", textContent: item.description }),
            ]),
            el("div", { className: "row-gap", style: "justify-content:space-between" }, [
              el("span", { className: "badge-pink", textContent: `${item.cost.toLocaleString()} P · 재고 ${item.stock}` }),
              actions,
            ]),
          ])
        );
      });
    } catch (_) {}

    const ledgerWrap = document.getElementById("ledger-list");
    const ledgerPag = document.getElementById("ledger-pagination");
    const redWrap = document.getElementById("my-redemptions-list");

    if (!state.user) {
      clear(ledgerWrap);
      if (ledgerPag) clear(ledgerPag);
      clear(redWrap);
      ledgerWrap.appendChild(el("p", { className: "muted", textContent: "로그인 후 확인할 수 있습니다." }));
      redWrap.appendChild(el("p", { className: "muted", textContent: "로그인 후 확인할 수 있습니다." }));
      return;
    }

    let ledgerRes = { ledger: [] };
    let redRes = { redemptions: [] };
    try {
      [ledgerRes, redRes] = await Promise.all([
        api(`/api/points/ledger?page=${state.ledgerPage || 1}&per_page=10`),
        api("/api/redemptions/me"),
      ]);
    } catch (err) {
      clear(ledgerWrap);
      if (ledgerPag) clear(ledgerPag);
      ledgerWrap.appendChild(el("p", { className: "muted small", textContent: err.message || "포인트 원장을 불러오지 못했습니다." }));
      return;
    }

    clear(ledgerWrap);
    if (ledgerPag) {
      clear(ledgerPag);
      ledgerPag.style.flexDirection = "column";
      ledgerPag.style.alignItems = "center";
    }
    clear(redWrap);

    if (!(ledgerRes.ledger || []).length) {
      ledgerWrap.appendChild(el("p", { className: "muted small", textContent: "포인트 내역이 없습니다." }));
    }
    (ledgerRes.ledger || []).forEach((l) => {
      const sign = l.delta >= 0 ? `+${l.delta}` : String(l.delta);
      ledgerWrap.appendChild(
        el("div", { className: "list-item" }, [
          el("div", {}, [
            el("strong", { textContent: l.reason }),
            el("div", { className: "muted small", textContent: formatDate(l.created_at) }),
          ]),
          el("strong", {
            style: `color:${l.delta >= 0 ? "#db2777" : "#6b7280"}`,
            textContent: `${sign}P (잔액 ${l.balance_after.toLocaleString()}P)`,
          }),
        ])
      );
    });

    if (ledgerPag) {
      const cur = ledgerRes.page || 1;
      const last = ledgerRes.total_pages || 1;
      if (last > 1) {
        const goLedgerPage = (p) => {
          state.ledgerPage = p;
          loadPointsPage();
        };
        const btnRow = el("div", { className: "row-gap", style: "width:100%; justify-content:center; flex-wrap:wrap" }, [
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "◀ 이전",
            disabled: cur <= 1,
            onClick: () => { if (cur > 1) goLedgerPage(cur - 1); },
          }),
        ]);
        const startP = Math.max(1, cur - 2);
        const endP = Math.min(last, cur + 2);
        for (let pNum = startP; pNum <= endP; pNum++) {
          btnRow.appendChild(
            el("button", {
              type: "button",
              className: `btn btn-sm ${pNum === cur ? "btn-pink" : "btn-outline"}`,
              textContent: String(pNum),
              onClick: () => goLedgerPage(pNum),
            })
          );
        }
        btnRow.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "다음 ▶",
            disabled: cur >= last,
            onClick: () => { if (cur < last) goLedgerPage(cur + 1); },
          })
        );
        ledgerPag.appendChild(btnRow);
        ledgerPag.appendChild(
          el("div", {
            className: "muted small",
            style: "width:100%; text-align:center",
            textContent: `${cur} / ${last}페이지 · 총 ${(ledgerRes.total || 0).toLocaleString()}건`,
          })
        );
      }
    }

    (redRes.redemptions || []).forEach((r) => {
      redWrap.appendChild(
        el("div", { className: "list-item" }, [
          el("div", {}, [
            el("strong", { textContent: r.item_name }),
            el("div", { className: "muted small", textContent: `${r.cost}P · ${formatDate(r.created_at)}` }),
          ]),
          el("span", { className: "badge-pink", textContent: r.status }),
        ])
      );
    });
  }

  let activeGameTab = "suika";
  let gameTabsBound = false;

  function loadGamePage() {
    const gameCtx = {
      api,
      getUser: () => state.user,
      onPointsChanged: (newPoints) => {
        if (state.user && typeof newPoints === "number") {
          state.user.points = newPoints;
          renderAuthArea();
          renderHomeUserBox();
        }
      },
      showToast,
    };

    const showGameTab = (tabName) => {
      activeGameTab = ["omok", "memory", "streamer", "duckrace", "rps", "chaeonland", "jurumable"].includes(tabName) ? tabName : "suika";
      document.querySelectorAll("#game-tabs .pill").forEach((b) => {
        b.classList.toggle("active", b.dataset.gtab === activeGameTab);
      });
      const suikaPanel = document.getElementById("game-panel-suika");
      const omokPanel = document.getElementById("game-panel-omok");
      const memoryPanel = document.getElementById("game-panel-memory");
      const streamerPanel = document.getElementById("game-panel-streamer");
      const duckracePanel = document.getElementById("game-panel-duckrace");
      const rpsPanel = document.getElementById("game-panel-rps");
      const chaeonlandPanel = document.getElementById("game-panel-chaeonland");
      const jurumablePanel = document.getElementById("game-panel-jurumable");
      if (suikaPanel) suikaPanel.classList.toggle("hidden", activeGameTab !== "suika");
      if (omokPanel) omokPanel.classList.toggle("hidden", activeGameTab !== "omok");
      if (memoryPanel) memoryPanel.classList.toggle("hidden", activeGameTab !== "memory");
      if (streamerPanel) streamerPanel.classList.toggle("hidden", activeGameTab !== "streamer");
      if (duckracePanel) duckracePanel.classList.toggle("hidden", activeGameTab !== "duckrace");
      if (rpsPanel) rpsPanel.classList.toggle("hidden", activeGameTab !== "rps");
      if (chaeonlandPanel) chaeonlandPanel.classList.toggle("hidden", activeGameTab !== "chaeonland");
      if (jurumablePanel) jurumablePanel.classList.toggle("hidden", activeGameTab !== "jurumable");

      if (activeGameTab === "suika" && window.ChaeonSuika) {
        window.ChaeonSuika.initPage(gameCtx);
      } else if (activeGameTab === "omok" && window.ChaeonOmok) {
        window.ChaeonOmok.initPage(gameCtx);
      } else if (activeGameTab === "memory" && window.ChaeonMemory) {
        window.ChaeonMemory.initPage(gameCtx);
      } else if (activeGameTab === "streamer" && window.ChaeonStreamer) {
        window.ChaeonStreamer.initPage(gameCtx);
      } else if (activeGameTab === "duckrace" && window.ChaeonDuckRace) {
        window.ChaeonDuckRace.initPage(gameCtx);
      } else if (activeGameTab === "rps" && window.ChaeonRps) {
        window.ChaeonRps.initPage(gameCtx);
      } else if (activeGameTab === "chaeonland" && window.ChaeonLand) {
        window.ChaeonLand.initPage(gameCtx);
      } else if (activeGameTab === "jurumable" && window.ChaeonJurumable) {
        window.ChaeonJurumable.initPage(gameCtx);
      }
    };

    if (!gameTabsBound) {
      gameTabsBound = true;
      document.querySelectorAll("#game-tabs .pill").forEach((btn) => {
        btn.addEventListener("click", () => showGameTab(btn.dataset.gtab));
      });
    }

    showGameTab(activeGameTab);
  }

  // Gift Page
  let currentGiftType = "point";

  async function loadGiftPage() {
    const ptsBadge = document.getElementById("gift-my-points");
    ptsBadge.textContent = state.user ? `보유: ${state.user.points.toLocaleString()} P` : "보유: - P";

    const opts = await api("/api/gifts/options");

    const itemSel = document.getElementById("gift-item-select");
    clear(itemSel);
    if (!(opts.items || []).length) {
      itemSel.appendChild(el("option", { value: "", textContent: "현재 상점에 등록된 아이템이 없습니다." }));
    } else {
      opts.items.forEach((it) => {
        itemSel.appendChild(el("option", { value: String(it.id), textContent: `${it.name} (${it.cost.toLocaleString()}P · 재고 ${it.stock})` }));
      });
    }

    const emoSel = document.getElementById("gift-emoticon-select");
    clear(emoSel);
    if (!(opts.emoticons || []).length) {
      emoSel.appendChild(el("option", { value: "", textContent: "현재 등록된 이모티콘이 없습니다." }));
    } else {
      opts.emoticons.forEach((em) => {
        emoSel.appendChild(el("option", { value: em.id, textContent: `${em.name} (${em.cost}P)` }));
      });
    }

    const recWrap = document.getElementById("gift-received-list");
    const sentWrap = document.getElementById("gift-sent-list");
    const voucherWrap = document.getElementById("my-vouchers-list");
    const voucherHint = document.getElementById("gift-voucher-owned-hint");
    const adminVoucherCard = document.getElementById("gift-admin-voucher-card");
    clear(recWrap);
    clear(sentWrap);
    if (voucherWrap) clear(voucherWrap);
    if (adminVoucherCard) adminVoucherCard.classList.toggle("hidden", !isStaffOrAdmin());

    if (!state.user) {
      recWrap.appendChild(el("p", { className: "muted", textContent: "로그인 후 확인할 수 있습니다." }));
      sentWrap.appendChild(el("p", { className: "muted", textContent: "로그인 후 확인할 수 있습니다." }));
      if (voucherWrap) voucherWrap.appendChild(el("p", { className: "muted", textContent: "로그인 후 확인할 수 있습니다." }));
      if (voucherHint) voucherHint.textContent = "로그인 후 보유 장수를 확인할 수 있습니다.";
      return;
    }

    const [myGifts, myVouchers] = await Promise.all([api("/api/gifts/me"), api("/api/vouchers/me")]);
    const vCounts = myVouchers.counts || { "1000": 0, "5000": 0, "10000": 0 };
    if (voucherHint) {
      voucherHint.textContent = `내 보유: +1,000P ${vCounts["1000"] || 0}장 · +5,000P ${vCounts["5000"] || 0}장 · +10,000P ${vCounts["10000"] || 0}장`;
    }
    if (voucherWrap) {
      const tiers = [1000, 5000, 10000];
      const totalV = tiers.reduce((acc, v) => acc + (vCounts[String(v)] || 0), 0);
      if (totalV === 0) {
        voucherWrap.appendChild(el("p", { className: "muted small", textContent: "보유 중인 선물권이 없습니다." }));
      } else {
        tiers.forEach((val) => {
          const cnt = vCounts[String(val)] || 0;
          if (!cnt) return;
          voucherWrap.appendChild(
            el("div", { className: "list-item" }, [
              el("div", {}, [
                el("strong", { textContent: `🎟️ +${val.toLocaleString()}P 선물권` }),
                el("div", { className: "muted small", textContent: `현재 ${cnt}장 보유 중` }),
              ]),
              el("button", {
                type: "button",
                className: "btn btn-pink btn-sm",
                textContent: `선물권 열기 (+${val.toLocaleString()}P)`,
                onClick: async () => {
                  try {
                    const res = await api("/api/vouchers/open", {
                      method: "POST",
                      body: { point_value: val },
                    });
                    showToast(`🎉 선물권을 열어 +${res.awarded.toLocaleString()}P를 받았습니다!`);
                    await refreshMe();
                    loadGiftPage();
                  } catch (err) {
                    showToast(err.message);
                  }
                },
              }),
            ])
          );
        });
      }
    }
    if (!(myGifts.received || []).length) {
      recWrap.appendChild(el("p", { className: "muted small", textContent: "받은 선물이 없습니다." }));
    } else {
      myGifts.received.forEach((g) => {
        recWrap.appendChild(
          el("div", { className: "list-item" }, [
            el("div", {}, [
              el("strong", { textContent: `${g.title}` }),
              el("div", { className: "muted small", textContent: `보낸이: ${g.sender_nickname}${g.message ? ` · "${g.message}"` : ""}` }),
            ]),
            el("span", { className: "muted small", textContent: formatDate(g.created_at).slice(0, 10) }),
          ])
        );
      });
    }

    if (!(myGifts.sent || []).length) {
      sentWrap.appendChild(el("p", { className: "muted small", textContent: "보낸 선물이 없습니다." }));
    } else {
      myGifts.sent.forEach((g) => {
        sentWrap.appendChild(
          el("div", { className: "list-item" }, [
            el("div", {}, [
              el("strong", { textContent: `${g.title}` }),
              el("div", { className: "muted small", textContent: `받는이: ${g.recipient_nickname}${g.message ? ` · "${g.message}"` : ""}` }),
            ]),
            el("span", { className: "badge-pink", textContent: g.cost > 0 ? `-${g.cost.toLocaleString()}P` : "선물권" }),
          ])
        );
      });
    }
  }

  function switchAdminTab(tabName) {
    document.querySelectorAll("#admin-tabs .pill").forEach((p) => p.classList.toggle("active", p.dataset.atab === tabName));
    const panels = {
      overview: document.getElementById("admin-tab-overview"),
      broadcast: document.getElementById("admin-tab-broadcast"),
      members: document.getElementById("admin-tab-members"),
      balances: document.getElementById("admin-tab-balances"),
      shop: document.getElementById("admin-tab-shop"),
      content: document.getElementById("admin-tab-content"),
      playlist: document.getElementById("admin-tab-playlist"),
      chaeonland: document.getElementById("admin-tab-chaeonland"),
    };
    Object.entries(panels).forEach(([k, node]) => {
      if (node) node.classList.toggle("hidden", k !== tabName);
    });
    if (tabName === "broadcast") loadAdminBroadcastTab();
    if (tabName === "chaeonland") loadAdminChaeonLandTab();
    if (tabName === "playlist" && window.ChaeonPlaylist) {
      window.ChaeonPlaylist.refresh();
    }
  }

  let admChaeonLandBound = false;

  async function loadAdminChaeonLandTab() {
    if (!isStaffOrAdmin()) return;
    const tbody = document.getElementById("adm-cl-tbody");
    const summaryEl = document.getElementById("adm-cl-summary");
    const searchEl = document.getElementById("adm-cl-search");
    const outcomeEl = document.getElementById("adm-cl-outcome");
    if (!tbody) return;

    if (!admChaeonLandBound) {
      admChaeonLandBound = true;
      const refreshBtn = document.getElementById("adm-cl-refresh-btn");
      const clearBtn = document.getElementById("adm-cl-clear-btn");
      if (refreshBtn) refreshBtn.addEventListener("click", () => loadAdminChaeonLandTab());
      if (searchEl) searchEl.addEventListener("input", () => loadAdminChaeonLandTab());
      if (outcomeEl) outcomeEl.addEventListener("change", () => loadAdminChaeonLandTab());
      if (clearBtn) {
        clearBtn.addEventListener("click", async () => {
          if (!confirm("체온랜드 24시간 기록을 모두 비우시겠습니까?")) return;
          await api("/api/admin/chaeonland/logs", { method: "DELETE" });
          showToast("체온랜드 기록을 비웠습니다.");
          loadAdminChaeonLandTab();
        });
      }
    }

    const q = searchEl ? searchEl.value.trim() : "";
    const outcome = outcomeEl ? outcomeEl.value : "";
    const qs = new URLSearchParams();
    if (q) qs.set("q", q);
    if (outcome) qs.set("outcome", outcome);

    try {
      const data = await api(`/api/admin/chaeonland/logs${qs.toString() ? `?${qs.toString()}` : ""}`);
      const sm = data.summary || { total: 0, wins: 0, losses: 0, max_streak: 0 };
      if (summaryEl) {
        summaryEl.textContent = `24시간 총 ${sm.total}회 · 성공 ${sm.wins} · 실패 ${sm.losses} · 최고 ${sm.max_streak}연승`;
      }
      const logs = data.logs || [];
      clear(tbody);
      if (!logs.length) {
        tbody.appendChild(
          el("tr", {}, [el("td", { colSpan: 7, className: "muted", style: "text-align:center", textContent: "최근 24시간 기록이 없습니다." })])
        );
        return;
      }
      logs.forEach((row) => {
        const who = row.username ? `${row.nickname} (${row.username})` : row.nickname || "비회원";
        const vals = Array.isArray(row.dice_values) ? row.dice_values : [];
        const rollDesc = vals.length === 2 ? `${vals[0]} + ${vals[1]} = ${row.total}` : `${row.total}`;
        const parity = row.total % 2 === 1 ? "홀" : "짝";
        const isWin = row.outcome === "win";
        const streakTxt = isWin
          ? `${row.streak}연승`
          : row.streak > 0
            ? `종료 (직전 ${row.streak}연승)`
            : "-";
        tbody.appendChild(
          el("tr", {}, [
            el("td", { className: "small muted", textContent: row.kst_time || formatDate(row.created_at) }),
            el("td", { textContent: who }),
            el("td", { textContent: `${row.dice_count}개` }),
            el("td", { textContent: row.pick === "odd" ? "홀" : "짝" }),
            el("td", { textContent: `${rollDesc} (${parity})` }),
            el("td", {}, [
              el("span", {
                className: isWin ? "badge-pink" : "muted small",
                textContent: isWin ? "성공" : "실패",
              }),
            ]),
            el("td", { textContent: streakTxt }),
          ])
        );
      });
    } catch (err) {
      clear(tbody);
      tbody.appendChild(
        el("tr", {}, [el("td", { colSpan: 7, className: "muted", style: "text-align:center", textContent: err.message || "불러오기 실패" })])
      );
    }
  }

  let admBroadcastBound = false;
  let admLastRouletteData = null;
  let admBroadcastTimer = null;

  async function loadAdminBroadcastTab() {
    if (!isStaffOrAdmin()) return;
    bindAdminBroadcastEvents();
    if (!admBroadcastTimer) {
      admBroadcastTimer = setInterval(() => {
        const panel = document.getElementById("admin-tab-broadcast");
        if (state.page === "admin" && panel && !panel.classList.contains("hidden")) {
          loadAdminBroadcastTab();
        }
      }, 10000);
    }

    const sessSel = document.getElementById("adm-rl-session-filter");
    const onlyTargetsEl = document.getElementById("adm-rl-only-targets");
    const onlyPendingEl = document.getElementById("adm-rl-only-pending");
    const qs = new URLSearchParams();
    if (sessSel && sessSel.value) qs.set("session_name", sessSel.value);
    if (onlyTargetsEl && onlyTargetsEl.checked) qs.set("only_targets", "true");
    if (onlyPendingEl && onlyPendingEl.checked) qs.set("only_pending", "true");

    try {
      const data = await api(`/api/admin/roulette?${qs.toString()}`);
      admLastRouletteData = data;

      const colBadge = document.getElementById("adm-roulette-collector-badge");
      if (colBadge) {
        colBadge.textContent = data.collector_connected
          ? `🟢 생방송 자동 수집 중 · ${data.collector_status || ""}`
          : `⚪ ${data.collector_status || "방송 시작 시 자동 수집됩니다"}`;
      }

      const targetsIn = document.getElementById("adm-roulette-targets");
      const sessionIn = document.getElementById("adm-roulette-session");
      const autoSpinIn = document.getElementById("adm-roulette-auto-spin");
      if (targetsIn) targetsIn.value = (data.target_counts || []).join(", ");
      if (sessionIn) sessionIn.value = data.active_session || "오늘 방송";
      if (autoSpinIn) autoSpinIn.checked = Boolean(data.auto_spin_on_live);

      const spinPendingBtn = document.getElementById("adm-rl-spin-pending-btn");
      if (spinPendingBtn) {
        const waitCnt = (data.logs || []).filter((l) => l.result_text === "룰렛 결과 대기중").length;
        spinPendingBtn.classList.toggle("hidden", waitCnt === 0);
        spinPendingBtn.textContent = `🎲 대기중 ${waitCnt}건 추첨`;
      }

      const chipsWrap = document.getElementById("adm-roulette-target-chips");
      if (chipsWrap) {
        clear(chipsWrap);
        (data.target_counts || []).forEach((cnt) => {
          chipsWrap.appendChild(
            el("button", {
              type: "button",
              className: "pill",
              style: "padding:4px 10px; font-size:0.82rem",
              textContent: `🎯 ${cnt.toLocaleString()}개`,
              title: "클릭 시 단건 기록 개수에 자동 입력",
              onClick: () => {
                const cIn = document.getElementById("adm-rl-count");
                if (cIn) {
                  cIn.value = String(cnt);
                  cIn.focus();
                }
              },
            })
          );
        });
      }

      if (sessSel) {
        const prev = sessSel.value;
        clear(sessSel);
        sessSel.appendChild(el("option", { value: "", textContent: "전체 회차" }));
        (data.sessions || []).forEach((sn) => {
          sessSel.appendChild(el("option", { value: sn, textContent: sn }));
        });
        if (prev && (data.sessions || []).includes(prev)) sessSel.value = prev;
      }

      const totalsWrap = document.getElementById("adm-roulette-pending-totals");
      const totalBadge = document.getElementById("adm-rl-total-pending-badge");
      const totals = data.pending_totals || [];
      if (totalBadge) {
        const activeCount = totals.filter((t) => t.remaining_spins > 0).length;
        totalBadge.textContent = `남은 항목 ${activeCount}종`;
      }
      if (totalsWrap) {
        clear(totalsWrap);
        if (!totals.length) {
          totalsWrap.appendChild(el("p", { className: "muted small", textContent: "아직 집계된 당첨 항목이 없습니다." }));
        } else {
          totals.forEach((t) => {
            const isAllDone = t.remaining_spins === 0;
            const donorTxt = (t.donors_list || [])
              .map((d) => `${d.donor_nick}${d.donor_id ? `(${d.donor_id})` : ""}${d.spins > 1 ? `×${d.spins}` : ""}`)
              .join(", ");
            const hasAmount = Boolean(t.unit) || Number(t.remaining_amount) > 1;
            const titleTxt = isAllDone
              ? `${t.task_name} (완료!)`
              : hasAmount
                ? `${t.task_name} 총 ${Number(t.remaining_amount).toLocaleString()}${t.unit || "번"}`
                : t.remaining_spins > 1
                  ? `${t.task_name} × ${t.remaining_spins}건`
                  : `${t.task_name}`;
            totalsWrap.appendChild(
              el("div", { className: `rl-task-card${isAllDone ? " done" : ""}` }, [
                el("div", { style: "min-width:0" }, [
                  el("strong", {
                    textContent: titleTxt,
                  }),
                  el("div", {
                    className: "rl-task-sub",
                    textContent: isAllDone
                      ? `${t.done_spins}번 당첨 모두 완료`
                      : `${t.remaining_spins}번 남음${t.done_spins ? ` · 완료 ${t.done_spins}번` : ""}`,
                  }),
                  donorTxt
                    ? el("div", {
                        className: "rl-task-sub",
                        style: "color:#be185d; font-weight:600",
                        textContent: `후원: ${donorTxt}`,
                      })
                    : null,
                ]),
                el("button", {
                  type: "button",
                  className: `btn btn-sm ${isAllDone ? "btn-done-red" : "btn-outline"}`,
                  textContent: isAllDone ? "완료됨" : "완료",
                  onClick: async () => {
                    await api("/api/admin/roulette/logs/complete-result", {
                      method: "POST",
                      body: {
                        result_text: t.result_text,
                        is_done: !isAllDone,
                        session_name: sessSel ? sessSel.value : "",
                      },
                    });
                    loadAdminBroadcastTab();
                  },
                }),
              ])
            );
          });
        }
      }

      const wheelSel = document.getElementById("adm-rl-wheel-select");
      const wheelBtns = document.getElementById("adm-rl-wheel-quick-btns");
      const wheels = data.wheels || {};
      const wheelKeys = Object.keys(wheels).sort((a, b) => Number(a) - Number(b));
      if (wheelSel && wheelBtns) {
        const prevW = wheelSel.value;
        clear(wheelSel);
        wheelKeys.forEach((k) => {
          wheelSel.appendChild(el("option", { value: k, textContent: `${Number(k).toLocaleString()}개 · ${wheels[k].name}` }));
        });
        if (prevW && wheels[prevW]) wheelSel.value = prevW;

        const renderWheelQuick = () => {
          const curK = wheelSel.value || wheelKeys[0];
          const wObj = wheels[curK];
          clear(wheelBtns);
          if (!wObj) return;
          const wCntIn = document.getElementById("adm-rl-wheel-count");
          const wNameIn = document.getElementById("adm-rl-wheel-name");
          const wItemsIn = document.getElementById("adm-rl-wheel-items");
          if (wCntIn && document.getElementById("adm-rl-wheel-form")?.classList.contains("hidden")) {
            wCntIn.value = curK;
            if (wNameIn) wNameIn.value = wObj.name || "";
            if (wItemsIn) wItemsIn.value = (wObj.items || []).map((it) => `${it.label} ${it.prob}%`).join("\n");
          }

          (wObj.items || []).forEach((it) => {
            wheelBtns.appendChild(
              el("button", {
                type: "button",
                className: "btn btn-outline btn-sm",
                textContent: `+ ${it.label} (${it.prob}%)`,
                title: "클릭하면 바로 당첨 기록에 추가됩니다",
                onClick: async () => {
                  const nick =
                    (document.getElementById("adm-rl-wheel-donor")?.value || "").trim() ||
                    (document.getElementById("adm-rl-nick")?.value || "").trim() ||
                    "시청자";
                  const activeFilterSess = document.getElementById("adm-rl-session-filter")?.value || "";
                  try {
                    await api("/api/admin/roulette/logs", {
                      method: "POST",
                      body: {
                        donor_nick: nick,
                        balloon_count: Number(curK),
                        result_text: it.label,
                        memo: `${wObj.name} 빠른기록`,
                        session_name: activeFilterSess,
                      },
                    });
                    const msg = `🎲 [${nick} · ${Number(curK).toLocaleString()}개 ${wObj.name}] → ${it.label} 기록됨!`;
                    const msgEl = document.getElementById("adm-rl-wheel-result-msg");
                    if (msgEl) msgEl.textContent = msg;
                    showToast(msg);
                    await loadAdminBroadcastTab();
                  } catch (err) {
                    showToast(err.message || "빠른 기록 추가에 실패했습니다.");
                  }
                },
              })
            );
          });
        };
        wheelSel.onchange = () => {
          const testCntIn = document.getElementById("adm-rl-test-count");
          if (testCntIn && wheelSel.value) testCntIn.value = wheelSel.value;
          renderWheelQuick();
        };
        const testCntInInit = document.getElementById("adm-rl-test-count");
        if (testCntInInit && !prevW && wheelSel.value) {
          testCntInInit.value = wheelSel.value;
        }
        renderWheelQuick();
      }

      const byCountWrap = document.getElementById("adm-roulette-by-count");
      if (byCountWrap) {
        clear(byCountWrap);
        const list = data.by_count || [];
        if (!list.length) {
          byCountWrap.appendChild(el("p", { className: "muted small", textContent: "집계된 룰렛 기록이 없습니다." }));
        } else {
          list.forEach((row) => {
            const resSummary = (row.results_list || []).map((r) => `${r.result}×${r.count}`).join(" · ");
            byCountWrap.appendChild(
              el("div", { className: "list-item" }, [
                el("div", {}, [
                  el("div", { className: "row-gap" }, [
                    el("span", { className: "badge-pink", textContent: `🎈 ${Number(row.balloon_count).toLocaleString()}개` }),
                    el("strong", { textContent: `총 ${row.total_spins}회` }),
                    row.pending_count ? el("span", { className: "muted small", textContent: `(미완료 ${row.pending_count}건)` }) : null,
                  ]),
                  el("div", { className: "muted small", style: "margin-top:4px", textContent: resSummary || "-" }),
                ]),
              ])
            );
          });
        }
      }

      const byDonorWrap = document.getElementById("adm-roulette-by-donor");
      if (byDonorWrap) {
        clear(byDonorWrap);
        const list = data.by_donor || [];
        if (!list.length) {
          byDonorWrap.appendChild(el("p", { className: "muted small", textContent: "시청자별 당첨 내역이 없습니다." }));
        } else {
          list.forEach((row) => {
            const resSummary = (row.results_list || []).map((r) => `${r.result}×${r.count}`).join(", ");
            byDonorWrap.appendChild(
              el("div", { className: "list-item" }, [
                el("div", {}, [
                  el("div", { className: "row-gap" }, [
                    el("strong", { textContent: row.donor_nick }),
                    row.donor_id ? el("span", { className: "muted small", textContent: `(${row.donor_id})` }) : null,
                    el("span", { className: "badge-pink", textContent: `${row.total_spins}회 (${Number(row.total_balloons).toLocaleString()}개)` }),
                    row.pending_count ? el("span", { className: "muted small", textContent: `미완료 ${row.pending_count}` }) : null,
                  ]),
                  el("div", { className: "muted small", style: "margin-top:4px", textContent: resSummary }),
                ]),
              ])
            );
          });
        }
      }

      const summaryEl = document.getElementById("adm-roulette-summary-line");
      const rawLogs = data.logs || [];
      const searchKw = (document.getElementById("adm-rl-search")?.value || "").trim().toLowerCase();
      const logs = searchKw
        ? rawLogs.filter((l) =>
            `${l.donor_nick} ${l.donor_id || ""} ${l.balloon_count} ${l.result_text} ${l.memo || ""}`.toLowerCase().includes(searchKw)
          )
        : rawLogs;
      if (summaryEl) {
        const pendingCnt = logs.filter((l) => !l.is_done).length;
        summaryEl.textContent = `총 ${logs.length}건 · 미완료 ${pendingCnt}건`;
      }

      const logsWrap = document.getElementById("adm-roulette-logs");
      if (logsWrap) {
        clear(logsWrap);
        if (!logs.length) {
          logsWrap.appendChild(
            el("tr", {}, [
              el("td", {
                colSpan: "6",
                className: "muted small",
                style: "text-align:center; padding:20px",
                textContent: "조건에 맞는 룰렛 기록이 없습니다.",
              }),
            ])
          );
        } else {
          logs.forEach((item) => {
            const dtTxt = formatDate(item.created_at).slice(5, 16);
            logsWrap.appendChild(
              el("tr", { className: item.is_done ? "rl-log-done" : "" }, [
                el("td", { className: "muted small", style: "white-space:nowrap", textContent: dtTxt }),
                el("td", {}, [
                  el("strong", { textContent: item.donor_nick }),
                  item.donor_id ? el("span", { className: "muted small", textContent: ` (${item.donor_id})` }) : null,
                ]),
                el("td", { style: "white-space:nowrap" }, [
                  el("span", { className: "badge-pink", textContent: `${Number(item.balloon_count).toLocaleString()}개` }),
                ]),
                el("td", { className: "rl-res-txt", style: "font-weight:700", textContent: item.result_text }),
                el("td", { className: "muted small", textContent: item.memo || "-" }),
                el("td", { style: "white-space:nowrap" }, [
                  el("div", { className: "row-gap", style: "gap:4px" }, [
                    el("button", {
                      type: "button",
                      className: `btn btn-xs ${item.is_done ? "btn-done-red" : "btn-outline"}`,
                      textContent: item.is_done ? "완료됨" : "완료",
                      onClick: async () => {
                        await api(`/api/admin/roulette/logs/${item.id}`, {
                          method: "PATCH",
                          body: { is_done: !item.is_done },
                        });
                        loadAdminBroadcastTab();
                      },
                    }),
                    el("button", {
                      type: "button",
                      className: "btn btn-outline btn-xs",
                      textContent: "수정",
                      onClick: () => {
                        const resIn = el("input", {
                          type: "text",
                          value: item.result_text || "",
                          maxLength: "80",
                          required: true,
                          placeholder: "예: 스쿼트 3회",
                        });
                        const memoIn = el("input", {
                          type: "text",
                          value: item.memo || "",
                          maxLength: "160",
                          placeholder: "메모 (선택)",
                        });
                        const form = el("form", { className: "form-stack" }, [
                          el("label", {}, ["룰렛 결과", resIn]),
                          el("label", {}, ["메모", memoIn]),
                          el("div", { className: "row-gap", style: "justify-content:flex-end" }, [
                            el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "💾 저장" }),
                          ]),
                        ]);
                        form.addEventListener("submit", async (e) => {
                          e.preventDefault();
                          const nextRes = resIn.value.trim();
                          if (!nextRes) return showToast("룰렛 결과를 입력해 주세요.");
                          try {
                            await api(`/api/admin/roulette/logs/${item.id}`, {
                              method: "PATCH",
                              body: {
                                result_text: nextRes,
                                memo: memoIn.value.trim(),
                              },
                            });
                            closeModal();
                            showToast("✏️ 룰렛 결과가 수정되었습니다.");
                            await loadAdminBroadcastTab();
                          } catch (err) {
                            showToast(err.message || "수정에 실패했습니다.");
                          }
                        });
                        openModal(`룰렛 결과 수정 (${item.donor_nick} · ${Number(item.balloon_count).toLocaleString()}개)`, form);
                      },
                    }),
                    el("button", {
                      type: "button",
                      className: "btn btn-danger btn-xs",
                      textContent: "삭제",
                      onClick: async () => {
                        await api(`/api/admin/roulette/logs/${item.id}`, { method: "DELETE" });
                        loadAdminBroadcastTab();
                      },
                    }),
                  ]),
                ]),
              ])
            );
          });
        }
      }
    } catch (err) {
      showToast(err.message || "방송 룰렛 데이터를 불러오지 못했습니다.");
    }
  }

  function bindAdminBroadcastEvents() {
    if (admBroadcastBound) return;
    admBroadcastBound = true;

    const settingsToggle = document.getElementById("adm-rl-settings-toggle");
    const settingsClose = document.getElementById("adm-rl-settings-close");
    const settingsDrawer = document.getElementById("adm-rl-settings-drawer");
    if (settingsToggle && settingsDrawer) {
      const syncToggleLabel = () => {
        const isHidden = settingsDrawer.classList.contains("hidden");
        settingsToggle.textContent = isHidden ? "🎯 기록 · 설정 열기" : "🎯 기록 · 설정 닫기";
      };
      settingsToggle.addEventListener("click", () => {
        settingsDrawer.classList.toggle("hidden");
        syncToggleLabel();
      });
      if (settingsClose) {
        settingsClose.addEventListener("click", () => {
          settingsDrawer.classList.add("hidden");
          syncToggleLabel();
        });
      }
    }

    const testBtn = document.getElementById("adm-rl-test-btn");
    if (testBtn) {
      testBtn.addEventListener("click", async () => {
        const nick =
          (document.getElementById("adm-rl-wheel-donor")?.value || "").trim() ||
          "테스트팬";
        const count = Number(document.getElementById("adm-rl-test-count")?.value || 100);
        const resultText = (document.getElementById("adm-rl-test-result")?.value || "").trim();
        const msgEl = document.getElementById("adm-rl-wheel-result-msg");
        try {
          const res = await api("/api/admin/roulette/test-donation", {
            method: "POST",
            body: { donor_nick: nick, balloon_count: count, auto_spin: true, result_text: resultText },
          });
          const msg = res.recorded
            ? `🧪 [${res.donor_nick} · ${Number(res.balloon_count).toLocaleString()}개] → ${res.result_text} 테스트 기록됨!`
            : (res.reason || "대상 개수가 아닙니다.");
          if (msgEl) msgEl.textContent = msg;
          showToast(msg);
          await loadAdminBroadcastTab();
        } catch (err) {
          if (msgEl) msgEl.textContent = err.message || "테스트 실패";
          showToast(err.message);
        }
      });
    }

    const settingsForm = document.getElementById("adm-roulette-settings-form");
    if (settingsForm) {
      settingsForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const raw = (document.getElementById("adm-roulette-targets")?.value || "").trim();
        const nums = raw
          .split(/[,\s/]+/)
          .map((x) => parseInt(x.replace(/[^\d]/g, ""), 10))
          .filter((n) => Number.isFinite(n) && n >= 1);
        if (!nums.length) return showToast("1 이상의 별풍선 개수를 쉼표로 입력해 주세요.");
        const sess = (document.getElementById("adm-roulette-session")?.value || "").trim() || "오늘 방송";
        const autoSpin = Boolean(document.getElementById("adm-roulette-auto-spin")?.checked);
        try {
          await api("/api/admin/roulette/settings", {
            method: "PUT",
            body: { target_counts: nums, active_session: sess, auto_spin_on_live: autoSpin },
          });
          showToast("🎯 특정 개수 룰렛 설정이 저장되었습니다.");
          loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const spinPendingBtn = document.getElementById("adm-rl-spin-pending-btn");
    if (spinPendingBtn) {
      spinPendingBtn.addEventListener("click", async () => {
        const sess = document.getElementById("adm-rl-session-filter")?.value || "";
        try {
          const res = await api(`/api/admin/roulette/spin-pending${sess ? `?session_name=${encodeURIComponent(sess)}` : ""}`, {
            method: "POST",
          });
          showToast(
            res.spun_count > 0
              ? `🎲 대기중 ${res.spun_count}건 자동 추첨 완료! (남은 대기 ${res.remaining_pending}건)`
              : "추첨할 수 있는 룰렛 판이 없거나 대기 항목이 없습니다."
          );
          await loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message || "대기중 추첨에 실패했습니다.");
        }
      });
    }

    const addForm = document.getElementById("adm-roulette-add-form");
    if (addForm) {
      addForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await api("/api/admin/roulette/logs", {
            method: "POST",
            body: {
              donor_nick: document.getElementById("adm-rl-nick").value,
              balloon_count: Number(document.getElementById("adm-rl-count").value),
              result_text: document.getElementById("adm-rl-result").value,
              memo: document.getElementById("adm-rl-memo").value,
            },
          });
          document.getElementById("adm-rl-nick").value = "";
          document.getElementById("adm-rl-result").value = "";
          document.getElementById("adm-rl-memo").value = "";
          showToast("🎲 룰렛 당첨 내역이 기록되었습니다.");
          loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const bulkForm = document.getElementById("adm-roulette-bulk-form");
    if (bulkForm) {
      bulkForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const rawText = (document.getElementById("adm-rl-bulk-text")?.value || "").trim();
        if (!rawText) return showToast("붙여넣을 내역을 입력해 주세요.");
        const filterTargets = Boolean(document.getElementById("adm-rl-filter-targets")?.checked);
        try {
          const res = await api("/api/admin/roulette/logs/bulk", {
            method: "POST",
            body: { raw_text: rawText, filter_to_targets: filterTargets },
          });
          document.getElementById("adm-rl-bulk-text").value = "";
          showToast(
            `✅ 신규 ${res.inserted_count}건 · 대기갱신 ${res.updated_pending || 0}건 (중복제외 ${res.skipped_duplicate || 0}건 · 비대상 ${res.skipped_non_target}건 · 미인식 ${res.unparsed_count}건)`
          );
          loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    ["adm-rl-session-filter", "adm-rl-only-targets", "adm-rl-only-pending"].forEach((id) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener("change", () => loadAdminBroadcastTab());
    });
    const rlSearchIn = document.getElementById("adm-rl-search");
    if (rlSearchIn) rlSearchIn.addEventListener("input", () => loadAdminBroadcastTab());
    const rlRefreshBtn = document.getElementById("adm-rl-refresh-btn");
    if (rlRefreshBtn) rlRefreshBtn.addEventListener("click", () => loadAdminBroadcastTab());
    document.querySelectorAll("#adm-rl-subtabs .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const target = pill.dataset.rltab;
        document.querySelectorAll("#adm-rl-subtabs .pill").forEach((p) => p.classList.toggle("active", p === pill));
        ["logs", "donors", "counts"].forEach((k) => {
          const panel = document.getElementById(`adm-rl-panel-${k}`);
          if (panel) panel.classList.toggle("hidden", k !== target);
        });
      });
    });

    const csvBtn = document.getElementById("adm-rl-export-csv");
    if (csvBtn) {
      csvBtn.addEventListener("click", async () => {
        const logs = (admLastRouletteData && admLastRouletteData.logs) || [];
        if (!logs.length) return showToast("내보낼 기록이 없습니다.");
        const sessSel = document.getElementById("adm-rl-session-filter");
        const onlyTargetsEl = document.getElementById("adm-rl-only-targets");
        const onlyPendingEl = document.getElementById("adm-rl-only-pending");
        const qs = new URLSearchParams();
        if (sessSel && sessSel.value) qs.set("session_name", sessSel.value);
        if (onlyTargetsEl && onlyTargetsEl.checked) qs.set("only_targets", "true");
        if (onlyPendingEl && onlyPendingEl.checked) qs.set("only_pending", "true");
        try {
          const res = await fetch(`/api/admin/roulette/export.xlsx?${qs.toString()}`, {
            credentials: "same-origin",
          });
          if (!res.ok) throw new Error("엑셀 파일 생성에 실패했습니다.");
          const blob = await res.blob();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `roulette_logs_${new Date().toISOString().slice(0, 10)}.xlsx`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        } catch (err) {
          showToast(err.message || "엑셀 다운로드에 실패했습니다.");
        }
      });
    }

    const clearBtn = document.getElementById("adm-rl-clear-btn");
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        const sess = document.getElementById("adm-rl-session-filter")?.value || "";
        const msg = sess ? `'${sess}' 회차의 룰렛 기록을 모두 비울까요?` : "전체 룰렛 기록을 모두 비울까요?";
        if (!confirm(msg)) return;
        try {
          await api(`/api/admin/roulette/logs${sess ? `?session_name=${encodeURIComponent(sess)}` : ""}`, { method: "DELETE" });
          showToast("룰렛 기록을 비웠습니다.");
          loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const spinBtn = document.getElementById("adm-rl-spin-btn");
    if (spinBtn) {
      spinBtn.addEventListener("click", async () => {
        const wheels = (admLastRouletteData && admLastRouletteData.wheels) || {};
        const curK = document.getElementById("adm-rl-wheel-select")?.value || Object.keys(wheels)[0];
        const wObj = wheels[curK];
        if (!wObj || !(wObj.items || []).length) return showToast("룰렛 항목이 없습니다.");
        const items = wObj.items;
        const totalW = items.reduce((acc, it) => acc + Math.max(0, Number(it.prob || 0)), 0);
        let picked = items[items.length - 1];
        if (totalW > 0) {
          let r = Math.random() * totalW;
          for (const it of items) {
            r -= Math.max(0, Number(it.prob || 0));
            if (r <= 0) {
              picked = it;
              break;
            }
          }
        } else {
          picked = items[Math.floor(Math.random() * items.length)];
        }
        const nick =
          (document.getElementById("adm-rl-wheel-donor")?.value || "").trim() ||
          (document.getElementById("adm-rl-nick")?.value || "").trim() ||
          "시청자";
        const activeFilterSess = document.getElementById("adm-rl-session-filter")?.value || "";
        const msgEl = document.getElementById("adm-rl-wheel-result-msg");
        try {
          await api("/api/admin/roulette/logs", {
            method: "POST",
            body: {
              donor_nick: nick,
              balloon_count: Number(curK),
              result_text: picked.label,
              memo: `${wObj.name} (${picked.prob}%)`,
              session_name: activeFilterSess,
            },
          });
          const msg = `🎉 [${nick} · ${Number(curK).toLocaleString()}개 ${wObj.name}] → ${picked.label} 당첨!`;
          if (msgEl) msgEl.textContent = msg;
          showToast(msg);
          await loadAdminBroadcastTab();
        } catch (err) {
          if (msgEl) msgEl.textContent = err.message || "룰렛 돌리기 실패";
          showToast(err.message);
        }
      });
    }

    const wheelAddBtn = document.getElementById("adm-rl-wheel-add-btn");
    const wheelToggleBtn = document.getElementById("adm-rl-wheel-edit-toggle");
    const wheelDeleteBtn = document.getElementById("adm-rl-wheel-delete-btn");
    const wheelForm = document.getElementById("adm-rl-wheel-form");
    if (wheelAddBtn && wheelForm) {
      wheelAddBtn.addEventListener("click", () => {
        const wCntIn = document.getElementById("adm-rl-wheel-count");
        const wNameIn = document.getElementById("adm-rl-wheel-name");
        const wItemsIn = document.getElementById("adm-rl-wheel-items");
        if (wCntIn) wCntIn.value = "";
        if (wNameIn) wNameIn.value = "";
        if (wItemsIn) wItemsIn.value = "";
        wheelForm.classList.remove("hidden");
        if (wCntIn) wCntIn.focus();
      });
    }
    if (wheelDeleteBtn) {
      wheelDeleteBtn.addEventListener("click", async () => {
        const wheelSel = document.getElementById("adm-rl-wheel-select");
        const wheels = (admLastRouletteData && admLastRouletteData.wheels) || {};
        const curK = wheelSel?.value || Object.keys(wheels)[0];
        if (!curK || !wheels[curK]) return showToast("삭제할 룰렛이 없습니다.");
        if (!confirm(`${Number(curK).toLocaleString()}개 · ${wheels[curK].name} 룰렛을 삭제할까요?`)) return;
        try {
          await api(`/api/admin/roulette/wheels/${encodeURIComponent(curK)}`, { method: "DELETE" });
          if (wheelForm) wheelForm.classList.add("hidden");
          showToast(`🗑️ ${Number(curK).toLocaleString()}개 룰렛이 삭제되었습니다.`);
          await loadAdminBroadcastTab();
        } catch (err) {
          showToast(err.message || "룰렛 삭제에 실패했습니다.");
        }
      });
    }
    if (wheelToggleBtn && wheelForm) {
      wheelToggleBtn.addEventListener("click", () => {
        const wheels = (admLastRouletteData && admLastRouletteData.wheels) || {};
        const curK = document.getElementById("adm-rl-wheel-select")?.value || Object.keys(wheels)[0];
        const wObj = curK ? wheels[curK] : null;
        if (wheelForm.classList.contains("hidden") && wObj) {
          const wCntIn = document.getElementById("adm-rl-wheel-count");
          const wNameIn = document.getElementById("adm-rl-wheel-name");
          const wItemsIn = document.getElementById("adm-rl-wheel-items");
          if (wCntIn) wCntIn.value = curK;
          if (wNameIn) wNameIn.value = wObj.name || "";
          if (wItemsIn) wItemsIn.value = (wObj.items || []).map((it) => `${it.label} ${it.prob}%`).join("\n");
        }
        wheelForm.classList.toggle("hidden");
      });
      wheelForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const cntRaw = (document.getElementById("adm-rl-wheel-count")?.value || "").trim();
        const nameRaw = (document.getElementById("adm-rl-wheel-name")?.value || "").trim();
        const rawItems = document.getElementById("adm-rl-wheel-items")?.value || "";
        const hasBulkHeaders = rawItems
          .split(/\r?\n/)
          .some((ln) => {
            const s = ln.trim();
            return s && !s.endsWith("%") && !s.startsWith("총 확률") && /^\d[\d,]*\s*개?\s*[:\-]?\s+\S+/.test(s);
          });
        try {
          let selectTarget = "";
          if (!cntRaw || hasBulkHeaders) {
            const res = await api("/api/admin/roulette/wheels/bulk", {
              method: "POST",
              body: { raw_text: rawItems },
            });
            wheelForm.classList.add("hidden");
            showToast(`🎡 ${res.saved_count}개 룰렛 판이 자동 정리되어 저장되었습니다!`);
            selectTarget = (res.saved_counts && res.saved_counts[0]) || "";
          } else {
            const savedCnt = String(Number(cntRaw));
            if (!savedCnt || Number(savedCnt) < 1) return showToast("별풍선 개수를 입력해 주세요.");
            await api("/api/admin/roulette/wheels", {
              method: "PUT",
              body: {
                balloon_count: Number(savedCnt),
                wheel_name: nameRaw,
                raw_items: rawItems,
              },
            });
            wheelForm.classList.add("hidden");
            showToast("🎡 룰렛 판이 저장되었습니다!");
            selectTarget = savedCnt;
          }
          await loadAdminBroadcastTab();
          const wheelSel = document.getElementById("adm-rl-wheel-select");
          if (wheelSel && selectTarget && wheelSel.querySelector(`option[value="${selectTarget}"]`)) {
            wheelSel.value = selectTarget;
            wheelSel.dispatchEvent(new Event("change"));
          }
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  function renderAdminBalances(users = []) {
    const listWrap = document.getElementById("admin-balances-list");
    const summaryEl = document.getElementById("adm-total-points-summary");
    if (!listWrap) return;
    clear(listWrap);

    const totalPts = users.reduce((acc, u) => acc + Number(u.points || 0), 0);
    if (summaryEl) summaryEl.textContent = `총 ${users.length}명 · 합계 ${totalPts.toLocaleString()}P`;

    const kw = (document.getElementById("adm-balance-search")?.value || "").trim().toLowerCase();
    const sortMode = document.getElementById("adm-balance-sort")?.value || "desc";
    const ROLE_LABEL = { admin: "방송인", staff: "관리자(매니저)", user: "일반팬" };

    const filtered = users
      .filter((u) => {
        if (!kw) return true;
        return (
          u.username.toLowerCase().includes(kw) ||
          u.nickname.toLowerCase().includes(kw) ||
          (u.soop_id || "").toLowerCase().includes(kw)
        );
      })
      .slice()
      .sort((a, b) => {
        if (sortMode === "asc") return a.points - b.points || a.id - b.id;
        if (sortMode === "id") return a.id - b.id;
        return b.points - a.points || a.id - b.id;
      });

    if (!filtered.length) {
      listWrap.appendChild(el("p", { className: "muted small", textContent: "조건에 맞는 회원이 없습니다." }));
      return;
    }

    const nowMs = Date.now();
    filtered.forEach((u, idx) => {
      const hasDouble = Boolean(u.double_points_until && new Date(u.double_points_until).getTime() > nowMs);
      const soopText = u.soop_verified && u.soop_id ? `SOOP: ${u.soop_id}` : "SOOP 미연동";
      listWrap.appendChild(
        el("div", { className: "list-item" }, [
          el("div", {}, [
            el("div", { className: "row-gap" }, [
              el("strong", { textContent: `${idx + 1}. ${u.nickname} (${u.username})` }),
              el("span", { className: "badge-pink", textContent: ROLE_LABEL[u.role] || u.role }),
              hasDouble ? el("span", { className: "badge-pink", style: "background:#fef3c7; color:#92400e", textContent: "⚡ 2배 적용중" }) : null,
            ]),
            el("div", { className: "muted small", textContent: soopText }),
          ]),
          el("div", { className: "row-gap" }, [
            el("strong", { style: "color:var(--pink-600); font-size:1.05rem", textContent: `${Number(u.points || 0).toLocaleString()} P` }),
            el("button", {
              type: "button",
              className: "btn btn-outline btn-sm",
              textContent: "지급/회수",
              onClick: () => {
                switchAdminTab("overview");
                const ptUser = document.getElementById("adm-pt-user");
                if (ptUser) {
                  ptUser.value = u.username;
                  ptUser.focus();
                }
              },
            }),
          ]),
        ])
      );
    });
  }

  function renderBoardTabs() {
    const wrap = document.getElementById("board-tabs");
    if (!wrap) return;
    const validIds = new Set((state.boardTabs || []).map((t) => t.id));
    if (state.boardTab !== "all" && !validIds.has(state.boardTab)) {
      state.boardTab = "all";
    }
    clear(wrap);
    const items = [{ id: "all", label: "전체" }, ...(state.boardTabs || [])];
    items.forEach((t) => {
      const btn = el("button", {
        type: "button",
        className: `pill${state.boardTab === t.id ? " active" : ""}`,
        dataset: { tab: t.id },
        textContent: t.label,
        onClick: () => {
          document.querySelectorAll("#board-tabs .pill").forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          state.boardTab = t.id;
          loadBoard();
        },
      });
      wrap.appendChild(btn);
    });
  }

  function renderAdminBoardTabs() {
    const listWrap = document.getElementById("adm-board-tabs-list");
    if (!listWrap) return;
    clear(listWrap);
    const tabs = state.boardTabs || [];
    tabs.forEach((t) => {
      listWrap.appendChild(
        el("div", { className: "row-gap", style: "background:var(--bg-soft, #fdf2f8); border:1px solid var(--border, #fbcfe8); border-radius:999px; padding:4px 10px" }, [
          el("span", { style: "font-weight:700; font-size:0.86rem", textContent: t.label }),
          el("button", {
            type: "button",
            className: "btn btn-danger btn-xs",
            textContent: "삭제",
            disabled: tabs.length <= 1,
            onClick: async () => {
              if (!confirm(`'${t.label}' 게시판을 삭제할까요? (기존 글은 '전체'에서 계속 볼 수 있습니다)`)) return;
              try {
                const res = await api(`/api/admin/board-tabs/${encodeURIComponent(t.id)}`, { method: "DELETE" });
                applyBoardTabs(res.tabs);
                showToast(`🗑️ '${t.label}' 게시판이 삭제되었습니다.`);
              } catch (err) {
                showToast(err.message || "게시판 삭제에 실패했습니다.");
              }
            },
          }),
        ])
      );
    });
  }

  function applyBoardTabs(tabs) {
    if (!Array.isArray(tabs) || !tabs.length) return;
    state.boardTabs = tabs;
    Object.keys(TAB_LABELS).forEach((k) => {
      if (k !== "notice") delete TAB_LABELS[k];
    });
    TAB_LABELS.notice = "공지";
    tabs.forEach((t) => {
      TAB_LABELS[t.id] = t.label;
    });
    renderBoardTabs();
    renderAdminBoardTabs();
  }

  async function loadBoardTabs() {
    try {
      const res = await api("/api/board-tabs");
      if (res && Array.isArray(res.tabs)) applyBoardTabs(res.tabs);
    } catch (_) {}
  }

  // Admin
  async function loadAdminPage() {
    if (!state.user || !["admin", "staff"].includes(state.user.role)) return;
    loadBoardTabs();
    const [stream, redRes, usersRes] = await Promise.all([
      api("/api/stream/status").catch((e) => ({ _err: e.message || "stream error" })),
      api("/api/admin/redemptions").catch((e) => ({ _err: e.message || "redemptions error", redemptions: [] })),
      api("/api/admin/users").catch((e) => ({ _err: e.message || "users error", users: [] })),
    ]);

    try {
      const admIsLive = document.getElementById("adm-is-live");
      const admTitle = document.getElementById("adm-stream-title");
      const admCat = document.getElementById("adm-stream-cat");
      const admBanner = document.getElementById("adm-stream-banner");
      if (admIsLive) admIsLive.checked = Boolean(stream.is_live);
      if (admTitle) admTitle.value = stream.title || "";
      if (admCat) admCat.value = stream.category || "";
      if (admBanner) admBanner.value = stream.notice_banner || "";
    } catch (_) {}

    try {
      const mq = await api("/api/marquee");
      const mqLabel = document.getElementById("adm-marquee-label");
      const mqText = document.getElementById("adm-marquee-text");
      const mqColor = document.getElementById("adm-marquee-color");
      const mqFont = document.getElementById("adm-marquee-font");
      if (mqLabel) mqLabel.value = mq.label || "📢 공지";
      if (mqText) mqText.value = mq.text || "";
      if (mqColor) mqColor.value = mq.text_color || "#9d174d";
      if (mqFont) mqFont.value = mq.font_family || "default";
    } catch (_) {}

    const usersList = usersRes.users || [];
    state.adminUsers = usersList;
    try { renderAdminBalances(state.adminUsers); } catch (e) { console.error("renderAdminBalances:", e); }
    try { renderAdminBulkGiftUsers(state.adminUsers); } catch (e) { console.error("renderAdminBulkGiftUsers:", e); }
    loadAdminBulkGiftOptions();

    const usersWrap = document.getElementById("admin-users-list");
    if (usersWrap) {
      clear(usersWrap);
      if (usersRes._err) {
        usersWrap.appendChild(el("p", { className: "muted small", style: "color:#e11d48", textContent: `회원 목록 오류: ${usersRes._err}` }));
      } else {
        const searchKw = (document.getElementById("adm-user-search")?.value || "").trim().toLowerCase();
        const ROLE_LABEL = { admin: "방송인", staff: "관리자(매니저)", user: "일반팬" };
        const filteredUsers = usersList.filter((u) => {
          if (!searchKw) return true;
          return (
            (u.username || "").toLowerCase().includes(searchKw) ||
            (u.nickname || "").toLowerCase().includes(searchKw) ||
            (u.soop_id || "").toLowerCase().includes(searchKw)
          );
        });
        if (!filteredUsers.length) {
          usersWrap.appendChild(el("p", { className: "muted small", textContent: "표시할 회원이 없습니다." }));
        }
        filteredUsers.forEach((u) => {
      const isTempBanned = Boolean(u.ban_until && new Date(u.ban_until) > new Date());
      const isBanned = Boolean(u.is_blacklisted || isTempBanned);
      const banLabel = u.is_blacklisted
        ? "⛔ 영구정지(블랙)"
        : isTempBanned
          ? `⏳ 기간정지 (~${u.ban_until.slice(0, 10)})`
          : "";

      const right = el("div", { className: "row-gap" });
      const hasBroadcasterPerm = state.user.role === "admin" || state.user.username === "1234gung";
      const canManageBan = u.role !== "admin" && u.username !== "1234gung" && (hasBroadcasterPerm || u.role === "user");
      const canDelete = canManageBan && u.id !== state.user.id;

      if (canManageBan) {
        right.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "관리",
            onClick: () => openUserManageModal(u, isBanned),
          })
        );
      }
      if (canDelete) {
        right.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-danger btn-sm",
            textContent: "탈퇴",
            onClick: () => confirmDeleteUser(u),
          })
        );
      }

      const metaParts = [`${u.points.toLocaleString()}P · SOOP: `];
      if (u.soop_verified && u.soop_id) {
        metaParts.push(
          el("a", {
            href: `https://www.sooplive.com/station/${encodeURIComponent(u.soop_id)}`,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "link-btn",
            textContent: `${u.soop_id} ↗`,
          })
        );
      } else if (u.soop_pending_id) {
        metaParts.push(`인증대기 (${u.soop_pending_id})`);
      } else {
        metaParts.push("미연동");
      }
      if (u.ban_reason) metaParts.push(` · 사유: ${u.ban_reason}`);

      usersWrap.appendChild(
        el("div", { className: "list-item" }, [
          el("div", {}, [
            el("div", { className: "row-gap" }, [
              el("strong", { textContent: `${u.nickname} (${u.username})` }),
              el("span", { className: "badge-pink", textContent: ROLE_LABEL[u.role] || u.role }),
              banLabel ? el("span", { className: "badge-pink", style: "background:#fee2e2; color:#b91c1c", textContent: banLabel }) : null,
            ]),
            el("div", { className: "muted small" }, metaParts),
          ]),
          right,
        ])
      );
    });
      }
    }

    const wrap = document.getElementById("admin-redemptions-list");
    if (wrap) {
      clear(wrap);
      if (redRes._err) {
        wrap.appendChild(el("p", { className: "muted small", style: "color:#e11d48", textContent: `교환 신청 오류: ${redRes._err}` }));
      } else {
        if (!(redRes.redemptions || []).length) {
          wrap.appendChild(el("p", { className: "muted small", textContent: "상점 교환 신청 내역이 없습니다." }));
        }
        (redRes.redemptions || []).forEach((r) => {
          wrap.appendChild(
            el("div", { className: "list-item" }, [
              el("div", {}, [
                el("strong", { textContent: `${r.nickname} (${r.username}) — ${r.item_name}` }),
                el("div", { className: "muted small", textContent: `${r.cost}P · 상태: ${r.status}` }),
              ]),
              r.status === "pending"
                ? el("div", { className: "row-gap" }, [
                    el("button", {
                      className: "btn btn-pink btn-sm",
                      textContent: "승인",
                      onClick: async () => {
                        await api(`/api/admin/redemptions/${r.id}`, {
                          method: "PATCH",
                          body: { status: "approved" },
                        });
                        loadAdminPage();
                      },
                    }),
                    el("button", {
                      className: "btn btn-danger btn-sm",
                      textContent: "반려(환불)",
                      onClick: async () => {
                        await api(`/api/admin/redemptions/${r.id}`, {
                          method: "PATCH",
                          body: { status: "rejected" },
                        });
                        loadAdminPage();
                      },
                    }),
                  ])
                : el("span", { className: "badge-pink", textContent: r.status }),
            ])
          );
        });
      }
    }

    const lookupInput = document.getElementById("adm-soop-lookup-input");
    try { await runAdminSoopLookup(lookupInput ? lookupInput.value : ""); } catch (_) {}
    try { await loadSoopSdkCard(); } catch (_) {}
  }

  let soopSdkInstance = null;
  let soopSdkConnected = false;

  function updateSoopSdkUi(cfg = null) {
    const statusEl = document.getElementById("adm-sdk-status");
    const connBtn = document.getElementById("adm-sdk-connect-btn");
    if (!statusEl || !connBtn) return;
    if (soopSdkConnected) {
      statusEl.textContent = "🟢 공식 SDK 연결됨";
      connBtn.textContent = "공식 SDK 연결 해제";
    } else if (cfg && cfg.has_token) {
      statusEl.textContent = "✅ 토큰 준비됨 (연결 가능)";
      connBtn.textContent = "공식 SDK 채팅 수집 시작";
    } else if (cfg && cfg.client_id && cfg.has_secret) {
      statusEl.textContent = "🔑 키 저장됨 (토큰 발급 필요)";
      connBtn.textContent = "공식 SDK 채팅 수집 시작";
    } else {
      statusEl.textContent = "미설정";
      connBtn.textContent = "공식 SDK 채팅 수집 시작";
    }
  }

  async function loadSoopSdkCard() {
    try {
      const params = new URLSearchParams(window.location.search);
      const oauthCode = params.get("code");
      if (oauthCode) {
        try {
          await api("/api/admin/soop-sdk/token", {
            method: "POST",
            body: { code: oauthCode, redirect_uri: `${window.location.origin}/admin` },
          });
          showToast("SOOP OAuth 토큰 발급이 완료되었습니다!");
          history.replaceState({ page: "admin" }, "", "/admin");
        } catch (err) {
          showToast(err.message);
        }
      }
      const cfg = await api("/api/admin/soop-sdk/config");
      state.soopSdkConfig = cfg;
      const cidInput = document.getElementById("adm-sdk-client-id");
      const secInput = document.getElementById("adm-sdk-client-secret");
      if (cidInput) cidInput.value = cfg.client_id || "";
      if (secInput) secInput.placeholder = cfg.has_secret ? "저장됨 (변경 시에만 입력)" : "Client Secret 입력";
      updateSoopSdkUi(cfg);
    } catch {
      // ignore if not admin
    }
  }

  async function connectSoopSdk() {
    if (!window.SOOP || !window.SOOP.ChatSDK) {
      return showToast("SOOP Chat SDK 스크립트를 불러오지 못했습니다. 네트워크를 확인하세요.");
    }
    let cfg = await api("/api/admin/soop-sdk/config");
    if (!cfg.client_id || !cfg.has_token) {
      return showToast("먼저 Client ID/Secret 저장 및 토큰 발급을 진행해 주세요.");
    }
    if (cfg.token_expires_at && cfg.token_expires_at < Math.floor(Date.now() / 1000) + 60 && cfg.has_refresh) {
      try {
        const ref = await api("/api/admin/soop-sdk/refresh", { method: "POST" });
        cfg.access_token = ref.access_token;
      } catch {
        // fallback to existing token
      }
    }

    try {
      const sdk = new window.SOOP.ChatSDK(cfg.client_id);
      if (typeof sdk.init === "function") sdk.init();
      sdk.setAuth(cfg.access_token);
      sdk.handleMessageReceived(async (action, message) => {
        if ((action === "MESSAGE" || action === "MANAGER_MESSAGE") && message && message.userId && message.message) {
          try {
            await api("/api/integrations/soop/sdk-message", {
              method: "POST",
              body: {
                user_id: String(message.userId),
                nickname: String(message.userNickname || ""),
                message: String(message.message),
                action,
              },
            });
          } catch {
            // silent retry on next message
          }
        }
      });
      if (typeof sdk.handleChatClosed === "function") {
        sdk.handleChatClosed(() => {
          soopSdkConnected = false;
          soopSdkInstance = null;
          updateSoopSdkUi(state.soopSdkConfig);
          showToast("SOOP 공식 Chat SDK 연결이 종료되었습니다.");
        });
      }
      if (typeof sdk.handleError === "function") {
        sdk.handleError((code, msg) => {
          showToast(`SOOP SDK 오류 (${code}): ${msg}`);
        });
      }
      await sdk.connect();
      soopSdkInstance = sdk;
      soopSdkConnected = true;
      updateSoopSdkUi(cfg);
      showToast("SOOP 공식 Chat SDK 연결 성공! 실시간 채팅 수집을 시작합니다.");
    } catch (err) {
      soopSdkConnected = false;
      updateSoopSdkUi(cfg);
      showToast(`SDK 연결 실패: ${err.message || err}`);
    }
  }

  function disconnectSoopSdk() {
    try {
      if (soopSdkInstance && typeof soopSdkInstance.disconnect === "function") {
        soopSdkInstance.disconnect();
      }
    } catch {
      // ignore
    }
    soopSdkInstance = null;
    soopSdkConnected = false;
    updateSoopSdkUi(state.soopSdkConfig);
    showToast("SOOP 공식 Chat SDK 연결이 해제되었습니다.");
  }

  async function runAdminSoopLookup(q = "") {
    const resWrap = document.getElementById("admin-soop-lookup-result");
    if (!resWrap) return;
    clear(resWrap);
    try {
      const data = await api(`/api/admin/soop-lookup?q=${encodeURIComponent((q || "").trim())}`);
      const list = data.users || [];
      if (!list.length) {
        resWrap.appendChild(el("p", { className: "muted small", textContent: "조건에 맞는 회원이 없습니다." }));
        return;
      }
      resWrap.appendChild(el("div", { className: "muted small", style: "margin-bottom:4px; font-weight:700", textContent: `총 ${list.length}명` }));
      const nowMs = Date.now();
      list.forEach((u) => {
        const isTempBanned = Boolean(u.ban_until && new Date(u.ban_until).getTime() > nowMs);
        const banBadge = u.is_blacklisted
          ? el("span", { className: "badge-pink", style: "background:#fee2e2; color:#b91c1c", textContent: "⛔ 활동금지" })
          : isTempBanned
            ? el("span", { className: "badge-pink", style: "background:#fef3c7; color:#92400e", textContent: "⏳ 일시정지" })
            : null;

        const soopBadge = u.soop_verified && u.soop_id
          ? el("span", { className: "badge-pink", textContent: u.soop_silent_link ? `✅ ${u.soop_id} (관리자 지정)` : `✅ ${u.soop_id}` })
          : u.soop_pending_id
            ? el("span", { className: "badge-pink", style: "background:#fef3c7; color:#92400e", textContent: `⏳ 대기: ${u.soop_pending_id}` })
            : el("span", { className: "muted small", textContent: "미연동" });

        resWrap.appendChild(
          el(
            "div",
            {
              className: "list-item",
              style: "cursor:pointer",
              onClick: () => openSoopUserActionModal(u),
            },
            [
              el("div", {}, [
                el("div", { className: "row-gap" }, [
                  createProfileMark(u.profile_level),
                  el("strong", { textContent: `${u.nickname} (${u.username})` }),
                  createRoleBadge(u.role),
                  banBadge,
                ]),
                el("div", { className: "muted small", textContent: `보유 ${Number(u.points || 0).toLocaleString()}P · 눌러서 SOOP 상세/제재` }),
              ]),
              soopBadge,
            ]
          )
        );
      });
    } catch (err) {
      resWrap.appendChild(el("p", { className: "muted small", textContent: err.message }));
    }
  }

  function buildAdminSoopLinkBox(u) {
    const soopIn = el("input", {
      type: "text",
      maxlength: "40",
      value: u.soop_id || u.soop_pending_id || "",
      placeholder: "예: soop_user123 (비우고 해제 가능)",
    });
    const linkBtn = el("button", {
      type: "button",
      className: "btn btn-pink btn-sm",
      textContent: "🔗 SOOP 연동 지정",
      onClick: async () => {
        const val = soopIn.value.trim();
        if (!val) return showToast("연동할 SOOP 아이디를 입력해 주세요.");
        linkBtn.disabled = true;
        try {
          const res = await api(`/api/admin/users/${u.id}/soop-link`, {
            method: "POST",
            body: { soop_id: val },
          });
          closeModal();
          showToast(`${u.nickname}님에게 SOOP 계정(${res.soop_id})이 즉시 연동되었습니다! 이제 채팅 시 포인트가 적립됩니다.`);
          if (state.user && Number(u.id) === Number(state.user.id)) await refreshMe();
          loadAdminPage();
        } catch (err) {
          showToast(err.message);
        } finally {
          linkBtn.disabled = false;
        }
      },
    });
    const rowChildren = [soopIn, linkBtn];
    if (u.soop_verified && u.soop_id) {
      rowChildren.push(
        el("button", {
          type: "button",
          className: "btn btn-outline btn-sm",
          textContent: "연동 해제",
          onClick: async () => {
            try {
              await api(`/api/admin/users/${u.id}/soop-link`, {
                method: "POST",
                body: { soop_id: "" },
              });
              closeModal();
              showToast(`${u.nickname}님의 SOOP 연동이 해제되었습니다.`);
              if (state.user && Number(u.id) === Number(state.user.id)) await refreshMe();
              loadAdminPage();
            } catch (err) {
              showToast(err.message);
            }
          },
        })
      );
    }
    return el("div", { className: "info-box form-stack", style: "gap:8px" }, [
      el("strong", { textContent: "🔗 관리자 직접 SOOP 계정 지정 (채팅 포인트 즉시 적립)" }),
      el("div", { className: "muted small", textContent: "회원이 !인증 하지 않아도 관리자가 SOOP 아이디를 지정하면 즉시 채팅 포인트가 적립됩니다. (일반 회원 화면에는 연동 표시가 뜨지 않고 관리자만 확인 가능)" }),
      el("div", { className: "row-gap", style: "flex-wrap:wrap" }, rowChildren),
    ]);
  }

  function openSoopUserActionModal(u) {
    const nowMs = Date.now();
    const isTempBanned = Boolean(u.ban_until && new Date(u.ban_until).getTime() > nowMs);
    const isBanned = Boolean(u.is_blacklisted || isTempBanned);
    const stack = el("div", { className: "form-stack" });
    const lv = Number(u.profile_level || 0);
    const markMeta = PROFILE_MARKS[lv];
    stack.appendChild(
      el("div", { className: "row-gap" }, [
        el("span", { className: "muted small", textContent: "프로필 뱃지:" }),
        createProfileMark(lv),
        el("span", { className: "badge-pink", textContent: markMeta ? markMeta.label : `Lv.${lv}` }),
      ])
    );

    const soopInfo = u.soop_verified && u.soop_id
      ? el("div", { className: "info-box" }, [
          el("div", {}, [el("strong", { textContent: `✅ 연동된 SOOP 계정: ${u.soop_id}` })]),
          el("a", {
            href: u.soop_station_url || `https://www.sooplive.com/station/${encodeURIComponent(u.soop_id)}`,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "btn btn-outline btn-sm mt-12",
            textContent: "SOOP 방송국 열기 ↗",
          }),
        ])
      : u.soop_pending_id
        ? el("div", { className: "info-box", textContent: `⏳ SOOP 인증 대기 중: ${u.soop_pending_id}` })
        : el("div", { className: "info-box", textContent: "❌ 연동된 SOOP 계정이 없습니다." });
    stack.appendChild(soopInfo);
    stack.appendChild(buildAdminSoopLinkBox(u));

    const statusText = u.is_blacklisted
      ? `⛔ 현재 영구 활동금지 상태 (사유: ${u.ban_reason || "-"})`
      : isTempBanned
        ? `⏳ 현재 활동일시정지 중 (~${formatDate(u.ban_until)} · 사유: ${u.ban_reason || "-"})`
        : "✅ 현재 정상 활동 중";
    stack.appendChild(el("div", { className: "muted small", textContent: statusText }));

    const canSanction = u.role !== "admin" && u.username !== "1234gung" && (state.user.role === "admin" || state.user.username === "1234gung" || u.role === "user");
    if (canSanction) {
      const reasonIn = el("input", { type: "text", maxlength: "120", placeholder: "제재 사유 입력 (선택)" });
      stack.appendChild(el("label", {}, ["제재 사유", reasonIn]));

      const applyBan = async (payload, okMsg) => {
        try {
          await api(`/api/admin/users/${u.id}/ban`, { method: "POST", body: payload });
          closeModal();
          showToast(okMsg);
          loadAdminPage();
        } catch (err) {
          showToast(err.message);
        }
      };

      const btnGrid = el("div", { className: "row-gap", style: "flex-wrap:wrap" }, [
        el("button", {
          type: "button",
          className: "btn btn-outline btn-sm",
          textContent: "⏳ 1시간 정지",
          onClick: () => applyBan({ mode: "temp", hours: 1, reason: reasonIn.value }, `${u.nickname}님 1시간 활동일시정지 처리 완료`),
        }),
        el("button", {
          type: "button",
          className: "btn btn-outline btn-sm",
          textContent: "⏳ 하루 정지",
          onClick: () => applyBan({ mode: "temp", days: 1, reason: reasonIn.value }, `${u.nickname}님 하루 활동일시정지 처리 완료`),
        }),
        el("button", {
          type: "button",
          className: "btn btn-outline btn-sm",
          textContent: "⏳ 일주일 정지",
          onClick: () => applyBan({ mode: "temp", days: 7, reason: reasonIn.value }, `${u.nickname}님 일주일 활동일시정지 처리 완료`),
        }),
        el("button", {
          type: "button",
          className: "btn btn-danger btn-sm",
          textContent: "⛔ 활동금지(영구)",
          onClick: () => applyBan({ mode: "black", reason: reasonIn.value }, `${u.nickname}님 영구 활동금지 처리 완료`),
        }),
        el("button", {
          type: "button",
          className: "btn btn-pink btn-sm",
          textContent: "✅ 모든 제재 해제",
          onClick: () => applyBan({ mode: "unban" }, `${u.nickname}님의 모든 제재가 해제되었습니다.`),
        }),
      ]);
      if (u.id !== state.user.id) {
        btnGrid.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-danger btn-sm",
            textContent: "🗑️ 계정 삭제",
            onClick: () => confirmDeleteUser(u),
          })
        );
      }
      stack.appendChild(btnGrid);
    }

    openModal(`${u.nickname} (${u.username}) SOOP · 제재`, stack);
  }

  async function handleAttendance() {
    if (!state.user) return showToast("로그인 후 출석체크를 할 수 있습니다.");
    try {
      const res = await api("/api/points/attendance", { method: "POST" });
      showToast(`출석체크 완료! +${res.awarded}P 적립`);
      await refreshMe();
      if (state.page === "points") loadPointsPage();
    } catch (err) {
      showToast(err.message);
    }
  }

  // Event Bindings
  function bindEvents() {
    document.getElementById("brand-home").addEventListener("click", () => switchPage("home"));
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchPage(btn.dataset.page));
    });
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchPage(btn.dataset.goto));
    });

    document.getElementById("modal-close-btn").addEventListener("click", closeModal);
    document.getElementById("modal-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "modal-backdrop") closeModal();
    });

    document.getElementById("home-attendance-btn").addEventListener("click", handleAttendance);
    document.getElementById("points-attendance-btn").addEventListener("click", handleAttendance);

    document.getElementById("notice-write-btn").addEventListener("click", () => showWritePostModal("notice", true));
    document.getElementById("board-write-btn").addEventListener("click", () => showWritePostModal("free", false));
    document.getElementById("shop-add-btn").addEventListener("click", () => {
      const nameIn = el("input", { type: "text", required: "true", maxlength: "60", placeholder: "상품명" });
      const costIn = el("input", { type: "number", required: "true", min: "1", placeholder: "필요 포인트" });
      const stockIn = el("input", { type: "number", required: "true", min: "0", value: "10" });
      const descIn = el("input", { type: "text", required: "true", maxlength: "200", placeholder: "상품 설명" });
      const form = el("form", { className: "form-stack" }, [
        el("label", {}, ["상품명", nameIn]),
        el("label", {}, ["필요 포인트", costIn]),
        el("label", {}, ["재고 수량", stockIn]),
        el("label", {}, ["설명", descIn]),
        el("button", { type: "submit", className: "btn btn-pink", textContent: "상품 등록" }),
      ]);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await api("/api/shop/items", {
            method: "POST",
            body: {
              name: nameIn.value,
              cost: Number(costIn.value),
              stock: Number(stockIn.value),
              description: descIn.value,
            },
          });
          closeModal();
          showToast("상품이 등록되었습니다.");
          loadPointsPage();
        } catch (err) {
          showToast(err.message);
        }
      });
      openModal("포인트 상점 상품 추가", form);
    });

    renderBoardTabs();

    document.getElementById("board-search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      loadBoard();
    });
    document.getElementById("board-sort-select").addEventListener("change", (e) => {
      state.boardSort = e.target.value;
      loadBoard();
    });
    document.getElementById("notice-search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      state.noticePage = 1;
      loadNotices();
    });
    document.querySelectorAll("#notice-subtabs .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#notice-subtabs .pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        state.noticeSubTab = pill.dataset.ntab;
        loadNotices();
      });
    });

    document.querySelectorAll("#sig-categories .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#sig-categories .pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        state.sigCategory = pill.dataset.cat;
        renderFilteredSignatures();
      });
    });

    document.getElementById("sig-search-input").addEventListener("input", (e) => {
      state.sigKeyword = e.target.value;
      renderFilteredSignatures();
    });
    document.getElementById("sig-sort-select").addEventListener("change", (e) => {
      state.sigSort = e.target.value;
      renderFilteredSignatures();
    });
    document.getElementById("sig-add-btn").addEventListener("click", () => showSignatureModal(null));

    document.getElementById("cal-prev").addEventListener("click", () => {
      state.calMonth -= 1;
      if (state.calMonth < 1) { state.calMonth = 12; state.calYear -= 1; }
      loadCalendar();
    });
    document.getElementById("cal-next").addEventListener("click", () => {
      state.calMonth += 1;
      if (state.calMonth > 12) { state.calMonth = 1; state.calYear += 1; }
      loadCalendar();
    });
    document.getElementById("cal-add-btn").addEventListener("click", () => {
      const ym = `${state.calYear}-${String(state.calMonth).padStart(2, "0")}`;
      showCalendarEventModal(null, `${ym}-20`);
    });

    // SOOP Link Request
    document.getElementById("soop-link-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.user) return showToast("로그인 후 이용 가능합니다.");
      try {
        const res = await api("/api/soop/link/request", {
          method: "POST",
          body: { soop_id: document.getElementById("soop-id-input").value },
        });
        state.user.soop_pending_id = res.soop_pending_id;
        state.user.soop_verify_code = res.soop_verify_code;
        renderSoopLinkSection();
        showToast(`인증 코드(${res.soop_verify_code})가 발급되었습니다!`);
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("soop-unlink-btn").addEventListener("click", async () => {
      await api("/api/soop/link", { method: "DELETE" });
      showToast("SOOP 연동이 해제되었습니다.");
      await refreshMe();
    });

    document.getElementById("collector-refresh-btn").addEventListener("click", refreshCollectorStatus);

    document.querySelectorAll("#gift-type-tabs .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#gift-type-tabs .pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        currentGiftType = pill.dataset.gtype;
        document.getElementById("gift-field-point").classList.toggle("hidden", currentGiftType !== "point");
        document.getElementById("gift-field-voucher").classList.toggle("hidden", currentGiftType !== "voucher");
        document.getElementById("gift-field-item").classList.toggle("hidden", currentGiftType !== "item");
        document.getElementById("gift-field-emoticon").classList.toggle("hidden", currentGiftType !== "emoticon");
      });
    });

    document.getElementById("gift-send-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.user) return showToast("로그인 후 선물할 수 있습니다.");
      try {
        const payload = {
          recipient: document.getElementById("gift-recipient").value,
          gift_type: currentGiftType,
          message: document.getElementById("gift-message").value,
        };
        if (currentGiftType === "point") payload.amount = Number(document.getElementById("gift-amount").value);
        else if (currentGiftType === "voucher") {
          payload.voucher_value = Number(document.getElementById("gift-voucher-value").value);
          payload.quantity = Number(document.getElementById("gift-voucher-qty").value || 1);
        }
        else if (currentGiftType === "item") payload.item_id = Number(document.getElementById("gift-item-select").value) || null;
        else if (currentGiftType === "emoticon") payload.emoticon_id = document.getElementById("gift-emoticon-select").value;

        const res = await api("/api/gifts/send", { method: "POST", body: payload });
        showToast(`${res.recipient}님께 '${res.title}' 선물을 보냈습니다!`);
        e.target.reset();
        await refreshMe();
        loadGiftPage();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("admin-voucher-grant-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/admin/vouchers/grant", {
          method: "POST",
          body: {
            recipient: document.getElementById("adm-voucher-recipient").value,
            point_value: Number(document.getElementById("adm-voucher-value").value),
            quantity: Number(document.getElementById("adm-voucher-qty").value || 1),
            message: document.getElementById("adm-voucher-msg").value,
          },
        });
        showToast(`${res.recipient}님께 +${res.point_value.toLocaleString()}P 선물권 ${res.quantity}장을 지급했습니다!`);
        e.target.reset();
        document.getElementById("adm-voucher-qty").value = "1";
        loadGiftPage();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.querySelectorAll("#points-subtabs .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#points-subtabs .pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        const target = pill.dataset.ptab;
        document.querySelectorAll(".ptab-panel").forEach((panel) => {
          panel.classList.toggle("hidden", panel.id !== `ptab-${target}`);
        });
      });
    });

    document.getElementById("pred-add-btn").addEventListener("click", () => {
      const titleIn = el("input", { type: "text", required: "true", maxlength: "120", placeholder: "예: 오늘 게임 1등은 누구?" });
      const optsWrap = el("div", { className: "form-stack" });
      const optInputs = [];

      function addOptionRow(placeholder = "") {
        if (optInputs.length >= 10) return showToast("항목은 최대 10개까지 추가할 수 있습니다.");
        const inp = el("input", { type: "text", required: "true", maxlength: "40", placeholder: placeholder || `항목 ${optInputs.length + 1}` });
        optInputs.push(inp);
        const row = el("div", { className: "row-gap" }, [
          inp,
          optInputs.length > 2
            ? el("button", {
                type: "button",
                className: "btn btn-danger btn-sm",
                textContent: "✕",
                onClick: () => {
                  const idx = optInputs.indexOf(inp);
                  if (idx >= 0) optInputs.splice(idx, 1);
                  row.remove();
                },
              })
            : null,
        ]);
        inp.style.flex = "1";
        optsWrap.appendChild(row);
      }

      addOptionRow("항목 1 (예: 체온 승)");
      addOptionRow("항목 2 (예: 상대 승)");

      const addOptBtn = el("button", {
        type: "button",
        className: "btn btn-outline btn-sm",
        textContent: "+ 항목 추가 (최대 10개)",
        onClick: () => addOptionRow(),
      });

      const closesIn = el("input", { type: "datetime-local" });
      function setPresetMinutes(mins) {
        const d = new Date(Date.now() + mins * 60000);
        const pad = (n) => String(n).padStart(2, "0");
        closesIn.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }

      const form = el("form", { className: "form-stack" }, [
        el("label", {}, ["승부예측 제목 *", titleIn]),
        el("div", { className: "row-gap", style: "justify-content:space-between" }, [
          el("strong", { className: "small", textContent: "예측 항목 (2~10개)" }),
          addOptBtn,
        ]),
        optsWrap,
        el("label", {}, ["베팅 자동 마감 시간 (비워두면 수동 마감)", closesIn]),
        el("div", { className: "row-gap" }, [
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "5분 뒤", onClick: () => setPresetMinutes(5) }),
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "10분 뒤", onClick: () => setPresetMinutes(10) }),
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "30분 뒤", onClick: () => setPresetMinutes(30) }),
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "1시간 뒤", onClick: () => setPresetMinutes(60) }),
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "마감 없음", onClick: () => { closesIn.value = ""; } }),
        ]),
        el("div", { className: "modal-footer-end" }, [
          el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "취소", onClick: closeModal }),
          el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "승부예측 열기" }),
        ]),
      ]);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const options = optInputs.map((i) => i.value.trim()).filter(Boolean);
        if (options.length < 2) return showToast("최소 2개 이상의 항목을 입력하세요.");
        try {
          await api("/api/predictions", {
            method: "POST",
            body: { title: titleIn.value, options, closes_at: closesIn.value || null },
          });
          closeModal();
          showToast("새 승부예측이 열렸습니다!");
          loadPredictions();
        } catch (err) {
          showToast(err.message);
        }
      });
      openModal("새 승부예측 만들기", form);
    });

  // Admin forms
    document.querySelectorAll("#admin-tabs .pill").forEach((pill) => {
      if (!pill.dataset.atab) return;
      pill.addEventListener("click", () => switchAdminTab(pill.dataset.atab));
    });
    document.getElementById("adm-balance-search").addEventListener("input", () => {
      renderAdminBalances(state.adminUsers || []);
    });
    document.getElementById("adm-balance-sort").addEventListener("change", () => {
      renderAdminBalances(state.adminUsers || []);
    });

    document.getElementById("admin-stream-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/stream/status", {
          method: "PUT",
          body: {
            is_live: document.getElementById("adm-is-live").checked,
            title: document.getElementById("adm-stream-title").value,
            category: document.getElementById("adm-stream-cat").value,
            notice_banner: document.getElementById("adm-stream-banner").value,
          },
        });
        showToast("방송 상태가 저장되었습니다.");
      } catch (err) {
        showToast(err.message);
      }
    });

    const marqueeForm = document.getElementById("admin-marquee-form");
    if (marqueeForm) {
      marqueeForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const res = await api("/api/admin/marquee", {
            method: "PUT",
            body: {
              label: document.getElementById("adm-marquee-label").value,
              text: document.getElementById("adm-marquee-text").value,
              text_color: document.getElementById("adm-marquee-color")?.value || "#9d174d",
              font_family: document.getElementById("adm-marquee-font")?.value || "default",
            },
          });
          renderHomeMarquee(res);
          showToast(res.text ? "📣 상단 전광판이 저장되었습니다!" : "📣 전광판 문구가 비워져 숨김 처리되었습니다.");
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    document.getElementById("admin-points-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/admin/points/adjust", {
          method: "POST",
          body: {
            username: document.getElementById("adm-pt-user").value,
            delta: Number(document.getElementById("adm-pt-delta").value),
            reason: document.getElementById("adm-pt-reason").value,
          },
        });
        showToast(`${res.username}님 잔액: ${res.new_balance.toLocaleString()}P`);
        await refreshMe();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("admin-role-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const target = document.getElementById("adm-role-target").value;
        const role = document.getElementById("adm-role-select").value;
        const res = await api("/api/admin/users/role-by-name", {
          method: "POST",
          body: { target, role },
        });
        showToast(`${res.nickname}님 권한이 '${role}'(으)로 변경되었습니다.`);
        e.target.reset();
        await refreshMe();
        loadAdminPage();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("adm-user-search").addEventListener("input", () => {
      loadAdminPage();
    });

    const btabForm = document.getElementById("admin-board-tab-form");
    if (btabForm) {
      btabForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const inp = document.getElementById("adm-btab-label");
        const label = (inp?.value || "").trim();
        if (!label) return;
        try {
          const res = await api("/api/admin/board-tabs", { method: "POST", body: { label } });
          if (inp) inp.value = "";
          applyBoardTabs(res.tabs);
          showToast(`➕ '${label}' 게시판이 추가되었습니다.`);
        } catch (err) {
          showToast(err.message || "게시판 추가에 실패했습니다.");
        }
      });
    }

    document.getElementById("admin-sig-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const cat = document.getElementById("adm-sig-cat").value;
      const tags = cat === "NEW" ? "new" : cat === "열혈" ? "hot" : "";
      try {
        await api("/api/signatures", {
          method: "POST",
          body: {
            title: document.getElementById("adm-sig-title").value,
            balloon_count: Number(document.getElementById("adm-sig-count").value),
            category: cat,
            tags,
            badge: document.getElementById("adm-sig-badge").value,
            description: document.getElementById("adm-sig-desc").value,
          },
        });
        showToast("시그니처가 등록되었습니다.");
        e.target.reset();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("admin-cal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/calendar", {
          method: "POST",
          body: {
            title: document.getElementById("adm-cal-title").value,
            event_date: document.getElementById("adm-cal-date").value,
            start_time: document.getElementById("adm-cal-time").value,
            category: document.getElementById("adm-cal-cat").value,
            description: document.getElementById("adm-cal-desc").value,
            color: document.getElementById("adm-cal-color").value,
          },
        });
        showToast("일정이 등록되었습니다.");
        e.target.reset();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("emoticon-create-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      const origBtnText = submitBtn ? submitBtn.textContent : "이모티콘 등록";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "⏳ 등록 중...";
      }
      try {
        const packName = (document.getElementById("emo-pack")?.value || "").trim() || "체온이모티콘(1)";
        const giftCostRaw = Number(document.getElementById("emo-gift-cost")?.value ?? 1000);
        const giftCost = Number.isFinite(giftCostRaw) && giftCostRaw >= 0 ? Math.floor(giftCostRaw) : 1000;
        const baseName = document.getElementById("emo-name").value.trim();
        const glyph = document.getElementById("emo-glyph").value.trim();
        const fileInput = document.getElementById("emo-file");
        const files = Array.from((fileInput && fileInput.files) || []);

        if (files.length > 0) {
          const uploaded = [];
          const chunkSize = 4;
          for (let i = 0; i < files.length; i += chunkSize) {
            if (submitBtn) {
              submitBtn.textContent = `⏳ 업로드 중... (${Math.min(i + chunkSize, files.length)}/${files.length})`;
            }
            const fd = new FormData();
            files.slice(i, i + chunkSize).forEach((f) => fd.append("files", f));
            const up = await api("/api/uploads", { method: "POST", body: fd });
            (up.files || []).forEach((f) => uploaded.push(f));
          }
          if (!uploaded.length) {
            throw new Error("업로드된 이미지가 없습니다. 파일 형식(PNG/JPG/GIF/WEBP)과 용량(15MB 이하)을 확인해주세요.");
          }
          const items = uploaded.map((uf, idx) => {
            const rawStem = String(uf.name || "").replace(/\.[^.]+$/, "").trim();
            const itemName = baseName
              ? (uploaded.length > 1 ? `${baseName} ${idx + 1}` : baseName)
              : (rawStem || `${packName} ${idx + 1}`);
            return { name: itemName.slice(0, 40), pack_name: packName, glyph: "", image_url: uf.url, gift_cost: giftCost };
          });
          await api("/api/emoticons/batch", {
            method: "POST",
            body: { pack_name: packName, gift_cost: giftCost, items },
          });
          showToast(`📦 [${packName}] 이모티콘 ${items.length}개가 한 묶음(${giftCost.toLocaleString()}P)으로 등록되었습니다!`);
        } else {
          if (!baseName) return showToast("이모티콘 이름을 입력하거나 이미지 파일을 선택하세요.");
          await api("/api/emoticons", {
            method: "POST",
            body: { name: baseName, pack_name: packName, glyph, image_url: "", gift_cost: giftCost },
          });
          showToast(`📦 [${packName}] 이모티콘(${giftCost.toLocaleString()}P)이 등록되었습니다!`);
        }
        e.target.reset();
        const packInput = document.getElementById("emo-pack");
        if (packInput) packInput.value = packName;
        const costInput = document.getElementById("emo-gift-cost");
        if (costInput) costInput.value = String(giftCost);
        await loadEmoticonsPage();
      } catch (err) {
        showToast(err.message || "이모티콘 등록 중 오류가 발생했습니다.");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = origBtnText;
        }
      }
    });

    document.getElementById("admin-soop-lookup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      await runAdminSoopLookup(document.getElementById("adm-soop-lookup-input").value);
    });
    const soopLookupToggle = document.getElementById("adm-soop-lookup-toggle");
    const soopLookupBody = document.getElementById("admin-soop-lookup-body");
    if (soopLookupToggle && soopLookupBody) {
      soopLookupToggle.addEventListener("click", () => {
        const collapsed = soopLookupBody.classList.toggle("hidden");
        soopLookupToggle.textContent = collapsed ? "펼치기" : "접기";
      });
    }

    document.getElementById("admin-sdk-config-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/admin/soop-sdk/config", {
          method: "PUT",
          body: {
            client_id: document.getElementById("adm-sdk-client-id").value,
            client_secret: document.getElementById("adm-sdk-client-secret").value,
          },
        });
        document.getElementById("adm-sdk-client-secret").value = "";
        showToast("SOOP API 키가 저장되었습니다.");
        await loadSoopSdkCard();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("adm-sdk-oauth-btn").addEventListener("click", () => {
      const clientId = (document.getElementById("adm-sdk-client-id")?.value || "").trim();
      if (!clientId) return showToast("먼저 Client ID를 입력하고 저장해 주세요.");
      const authUrl = `https://openapi.sooplive.com/auth/code?client_id=${encodeURIComponent(clientId)}&scope=broad_access_chatinfo`;
      window.location.href = authUrl;
    });

    document.getElementById("adm-sdk-cert-btn").addEventListener("click", async () => {
      const cert = (document.getElementById("adm-sdk-cert-num")?.value || "").trim();
      if (!cert) return showToast("SOOP 앱 6자리 인증번호를 입력하세요.");
      try {
        await api("/api/admin/soop-sdk/token", {
          method: "POST",
          body: { certification_number: cert },
        });
        document.getElementById("adm-sdk-cert-num").value = "";
        showToast("SOOP 액세스 토큰 발급 완료! 이제 연결할 수 있습니다.");
        await loadSoopSdkCard();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById("adm-sdk-connect-btn").addEventListener("click", async () => {
      if (soopSdkConnected) disconnectSoopSdk();
      else await connectSoopSdk();
    });

    document.getElementById("admin-shop-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/shop/items", {
          method: "POST",
          body: {
            name: document.getElementById("adm-shop-name").value,
            cost: Number(document.getElementById("adm-shop-cost").value),
            stock: Number(document.getElementById("adm-shop-stock").value),
            description: document.getElementById("adm-shop-desc").value,
          },
        });
        showToast("상점 상품이 등록되었습니다.");
        e.target.reset();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  function confirmDeleteUser(u) {
    const errBox = el("div", { className: "muted small", style: "color:#b91c1c" });
    const confirmBtn = el("button", { type: "button", className: "btn btn-danger btn-sm", textContent: "탈퇴 확정" });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "처리 중...";
      errBox.textContent = "";
      try {
        await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
        closeModal();
        showToast(`${u.nickname} (${u.username}) 회원이 탈퇴(삭제) 처리되었습니다.`);
        await loadAdminPage();
      } catch (err) {
        errBox.textContent = err.message || "삭제 중 오류가 발생했습니다.";
        showToast(err.message || "삭제 중 오류가 발생했습니다.");
        confirmBtn.disabled = false;
        confirmBtn.textContent = "탈퇴 확정";
      }
    });
    const confirmBox = el("div", { className: "form-stack" }, [
      el("p", {
        textContent: `정말 '${u.nickname} (${u.username})' 회원을 탈퇴(삭제) 시키겠습니까?`,
      }),
      el("p", {
        className: "muted small",
        textContent: "탈퇴 처리 후에는 되돌릴 수 없으며, 해당 계정의 활동 데이터도 함께 삭제됩니다.",
      }),
      errBox,
      el("div", { className: "modal-footer-end" }, [
        el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "취소", onClick: closeModal }),
        confirmBtn,
      ]),
    ]);
    openModal("회원 강제 탈퇴 확인", confirmBox);
  }

  function openUserManageModal(u, isBanned) {
    const stack = el("div", { className: "form-stack" });
    stack.appendChild(buildAdminSoopLinkBox(u));

    if (state.user.role === "admin" || state.user.username === "1234gung") {
      const roleSelect = el("select", {}, [
        el("option", { value: "user", textContent: "일반팬" }),
        el("option", { value: "staff", textContent: "관리자(매니저)" }),
      ]);
      roleSelect.value = u.role === "staff" ? "staff" : "user";
      stack.appendChild(
        el("div", { className: "row-gap" }, [
          roleSelect,
          el("button", {
            type: "button",
            className: "btn btn-pink btn-sm",
            textContent: "권한 저장",
            onClick: async () => {
              await api(`/api/admin/users/${u.id}/role`, {
                method: "PATCH",
                body: { role: roleSelect.value },
              });
              closeModal();
              showToast(`${u.nickname}님 권한이 변경되었습니다.`);
              loadAdminPage();
            },
          }),
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "👑 방송인으로 승격",
            onClick: () => {
              const confirmForm = el("form", { className: "form-stack" }, [
                el("p", { textContent: `정말 '${u.nickname} (${u.username})'님을 방송인(최고관리자)으로 승격하시겠습니까?` }),
                el("div", { className: "modal-footer-end" }, [
                  el("button", { type: "button", className: "btn btn-outline btn-sm", textContent: "취소", onClick: closeModal }),
                  el("button", { type: "submit", className: "btn btn-pink btn-sm", textContent: "방송인 승격 확정" }),
                ]),
              ]);
              confirmForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                await api(`/api/admin/users/${u.id}/transfer-owner`, { method: "POST" });
                closeModal();
                showToast(`${u.nickname}님이 방송인으로 승격되었습니다.`);
                await refreshMe();
                loadAdminPage();
              });
              openModal("방송인 승격", confirmForm);
            },
          }),
        ])
      );
    }

    stack.appendChild(
      el("button", {
        type: "button",
        className: "btn btn-pink btn-sm",
        textContent: "✅ 모든 제재 해제",
        onClick: async () => {
          await api(`/api/admin/users/${u.id}/ban`, { method: "POST", body: { mode: "unban" } });
          closeModal();
          showToast(`${u.nickname}님의 모든 제재가 해제되었습니다.`);
          loadAdminPage();
        },
      })
    );
    if (!isBanned) {
      const daysIn = el("input", { type: "number", min: "1", max: "3650", value: "7", style: "width:90px" });
      const reasonIn = el("input", { type: "text", maxlength: "120", placeholder: "정지 사유", style: "flex:1" });
      stack.appendChild(
        el("div", { className: "row-gap", style: "flex-wrap:wrap" }, [
          daysIn,
          reasonIn,
          el("button", {
            type: "button",
            className: "btn btn-outline btn-sm",
            textContent: "기간정지",
            onClick: async () => {
              await api(`/api/admin/users/${u.id}/ban`, {
                method: "POST",
                body: { mode: "temp", days: Number(daysIn.value || 7), reason: reasonIn.value },
              });
              closeModal();
              showToast(`${u.nickname}님 ${daysIn.value}일 정지 처리 완료`);
              loadAdminPage();
            },
          }),
          el("button", {
            type: "button",
            className: "btn btn-danger btn-sm",
            textContent: "블랙(영구정지)",
            onClick: async () => {
              await api(`/api/admin/users/${u.id}/ban`, {
                method: "POST",
                body: { mode: "black", reason: reasonIn.value },
              });
              closeModal();
              showToast(`${u.nickname}님 영구정지(블랙) 처리 완료`);
              loadAdminPage();
            },
          }),
        ])
      );
    }

    if (u.role !== "admin" && u.id !== state.user.id && (state.user.role === "admin" || u.role === "user")) {
      stack.appendChild(
        el("button", {
          type: "button",
          className: "btn btn-danger btn-sm",
          textContent: "회원 강제 탈퇴",
          onClick: () => confirmDeleteUser(u),
        })
      );
    }

    openModal(`${u.nickname} (${u.username}) 관리`, stack);
  }

  let admBulkGiftSelected = new Set();
  let admBulkGiftBound = false;

  async function loadAdminBulkGiftOptions() {
    try {
      const [shopRes, emoRes] = await Promise.all([
        api("/api/shop/items").catch(() => ({ items: [] })),
        api("/api/emoticons").catch(() => ({ emoticons: [] })),
      ]);
      const itemSel = document.getElementById("adm-gift-item");
      if (itemSel) {
        clear(itemSel);
        (shopRes.items || []).forEach((it) => {
          itemSel.appendChild(el("option", { value: String(it.id), textContent: `${it.name} (${Number(it.cost).toLocaleString()}P)` }));
        });
      }
      const packSel = document.getElementById("adm-gift-pack");
      if (packSel) {
        clear(packSel);
        const packs = Array.from(new Set((emoRes.emoticons || []).map((e) => e.pack_name || "체온이모티콘(1)")));
        packs.forEach((pk) => {
          packSel.appendChild(el("option", { value: pk, textContent: pk }));
        });
      }
    } catch (_) {}
  }

  function renderAdminBulkGiftUsers(users) {
    const listWrap = document.getElementById("adm-gift-user-list");
    const cntBadge = document.getElementById("adm-gift-selected-count");
    const searchIn = document.getElementById("adm-gift-user-search");
    if (cntBadge) cntBadge.textContent = `${admBulkGiftSelected.size}명 선택됨`;
    if (!listWrap) return;

    const kw = (searchIn ? searchIn.value : "").trim().toLowerCase();
    const validUsers = (users || []).filter((u) => !u.is_blacklisted && (!kw || `${u.nickname} ${u.username} ${u.soop_id || ""}`.toLowerCase().includes(kw)));
    clear(listWrap);
    if (!validUsers.length) {
      listWrap.appendChild(el("p", { className: "muted small", textContent: "조건에 맞는 회원이 없습니다." }));
      return;
    }

    validUsers.forEach((u) => {
      const uid = Number(u.id);
      const isSel = admBulkGiftSelected.has(uid);
      const chk = el("input", { type: "checkbox" });
      chk.checked = isSel;
      chk.style.cssText = "width:18px; height:18px; accent-color:#ec4899; cursor:pointer; flex-shrink:0;";
      const row = el(
        "label",
        {
          className: "list-item row-between",
          style: `cursor:pointer; padding:7px 10px; ${isSel ? "background:#fff1f2; border-color:#f472b6;" : ""}`,
        },
        [
          el("div", { style: "display:flex; align-items:center; gap:8px;" }, [
            chk,
            el("strong", { textContent: u.nickname }),
            el("span", { className: "muted small", textContent: `(${u.username}${u.soop_id ? ` · ${u.soop_id}` : ""})` }),
          ]),
          el("span", { className: "muted small", textContent: `${Number(u.points || 0).toLocaleString()}P` }),
        ]
      );
      chk.addEventListener("change", () => {
        if (chk.checked) admBulkGiftSelected.add(uid);
        else admBulkGiftSelected.delete(uid);
        row.style.background = chk.checked ? "#fff1f2" : "";
        row.style.borderColor = chk.checked ? "#f472b6" : "";
        if (cntBadge) cntBadge.textContent = `${admBulkGiftSelected.size}명 선택됨`;
      });
      listWrap.appendChild(row);
    });

    if (!admBulkGiftBound) {
      admBulkGiftBound = true;
      const typeSel = document.getElementById("adm-gift-type");
      const amtWrap = document.getElementById("adm-gift-amount-wrap");
      const itemWrap = document.getElementById("adm-gift-item-wrap");
      const packWrap = document.getElementById("adm-gift-pack-wrap");
      if (typeSel) {
        typeSel.addEventListener("change", () => {
          const v = typeSel.value;
          const amtInput = document.getElementById("adm-gift-amount");
          if (amtWrap) amtWrap.classList.remove("hidden");
          if (amtInput) {
            if (v === "point") {
              amtInput.disabled = false;
              amtInput.min = "1";
              if (Number(amtInput.value || 0) <= 0) amtInput.value = "1000";
            } else {
              amtInput.value = "0";
              amtInput.min = "0";
              amtInput.disabled = true;
            }
          }
          if (itemWrap) itemWrap.classList.toggle("hidden", v !== "item");
          if (packWrap) packWrap.classList.toggle("hidden", v !== "emoticon");
        });
      }
      if (searchIn) {
        searchIn.addEventListener("input", () => renderAdminBulkGiftUsers(state.adminUsers || []));
      }
      const checkAllBtn = document.getElementById("adm-gift-check-all");
      if (checkAllBtn) {
        checkAllBtn.addEventListener("click", () => {
          const curKw = (searchIn ? searchIn.value : "").trim().toLowerCase();
          const matched = (state.adminUsers || []).filter(
            (u) => !u.is_blacklisted && (!curKw || `${u.nickname} ${u.username} ${u.soop_id || ""}`.toLowerCase().includes(curKw))
          );
          matched.forEach((u) => admBulkGiftSelected.add(Number(u.id)));
          renderAdminBulkGiftUsers(state.adminUsers || []);
          showToast(`✅ ${matched.length}명 전체 선택되었습니다.`);
        });
      }
      const uncheckAllBtn = document.getElementById("adm-gift-uncheck-all");
      if (uncheckAllBtn) {
        uncheckAllBtn.addEventListener("click", () => {
          admBulkGiftSelected.clear();
          renderAdminBulkGiftUsers(state.adminUsers || []);
          showToast("선택이 모두 해제되었습니다.");
        });
      }

      const sendBulk = async (sendAll) => {
        const gType = typeSel ? typeSel.value : "point";
        const amount = Number(document.getElementById("adm-gift-amount")?.value || 0);
        const itemId = Number(document.getElementById("adm-gift-item")?.value || 0);
        const pack = document.getElementById("adm-gift-pack")?.value || "";
        const message = document.getElementById("adm-gift-msg")?.value || "";
        if (!sendAll && admBulkGiftSelected.size === 0) {
          return showToast("선물을 받을 회원을 1명 이상 체크해 주세요.");
        }
        if (sendAll && !confirm("정말 전체 회원에게 선물을 뿌릴까요?")) return;
        try {
          const res = await api("/api/admin/gifts/bulk", {
            method: "POST",
            body: {
              gift_type: gType,
              amount: gType === "point" ? amount : null,
              item_id: gType === "item" ? itemId : null,
              emoticon_pack: gType === "emoticon" ? pack : null,
              message,
              recipient_ids: sendAll ? [] : Array.from(admBulkGiftSelected),
              send_all: sendAll,
            },
          });
          showToast(`🎁 ${res.sent_count}명에게 [${res.title}] 선물을 보냈습니다!`);
          loadAdminPage();
        } catch (err) {
          showToast(err.message || "선물 발송에 실패했습니다.");
        }
      };

      const sendSelBtn = document.getElementById("adm-gift-send-selected-btn");
      const sendAllBtn = document.getElementById("adm-gift-send-all-btn");
      if (sendSelBtn) sendSelBtn.addEventListener("click", () => sendBulk(false));
      if (sendAllBtn) sendAllBtn.addEventListener("click", () => sendBulk(true));
    }
  }


  async function syncFromLocation() {
    const path = window.location.pathname.replace(/^\/+|\/+$/g, "");
    const validPages = ["home", "notice", "board", "signatures", "emoticons", "calendar", "points", "game", "gift", "playlist", "account", "admin"];
    const targetPage = validPages.includes(path) ? path : "home";
    switchPage(targetPage, false);

    const postParam = new URLSearchParams(window.location.search).get("post");
    if (postParam && /^\d+$/.test(postParam)) {
      await openPostDetail(Number(postParam), false);
    } else {
      document.getElementById("modal-backdrop").classList.add("hidden");
    }
  }

  function initInstallBanner() {
    const banner = document.getElementById("install-banner");
    const installBtn = document.getElementById("install-app-btn");
    const dismissBtn = document.getElementById("install-dismiss-btn");
    if (!banner || !installBtn || !dismissBtn) return;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const isDismissed = () => localStorage.getItem("chaeon_install_dismissed_v2") === "1";

    if (!isStandalone && !isDismissed()) {
      banner.classList.remove("hidden");
    }

    let deferredPrompt = null;
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
    });

    installBtn.addEventListener("click", async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice && choice.outcome === "accepted") {
          banner.classList.add("hidden");
          localStorage.setItem("chaeon_install_dismissed_v2", "1");
        }
        return;
      }
      const guide = el("div", { className: "form-stack" }, [
        el("p", { textContent: "브라우저 메뉴에서 홈 화면에 추가하면 앱처럼 바로 실행할 수 있습니다." }),
        el("div", { className: "info-box small" }, [
          el("div", { textContent: "📱 Android (Chrome): 우측 상단 ⋮ 메뉴 → '앱 설치' 또는 '홈 화면에 추가'" }),
          el("div", { className: "mt-12", textContent: "🍎 iPhone (Safari): 하단 공유 버튼(⬆️) → '홈 화면에 추가'" }),
          el("div", { className: "mt-12", textContent: "💻 PC (Chrome): 우측 상단 ⋮ → '전송, 저장 및 공유' → '페이지 앱으로 설치...'" }),
          el("div", { className: "mt-12", textContent: "💻 PC (Edge): 우측 상단 ⋯ → '앱' → '이 사이트를 앱으로 설치'" }),
        ]),
        el("div", { className: "modal-footer-end" }, [
          el("button", { type: "button", className: "btn btn-pink btn-sm", textContent: "확인", onClick: closeModal }),
        ]),
      ]);
      openModal("📱 체온 공홈 앱 설치 방법", guide);
    });

    dismissBtn.addEventListener("click", () => {
      banner.classList.add("hidden");
      localStorage.setItem("chaeon_install_dismissed_v2", "1");
    });
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  let swRegPromise = null;
  function getServiceWorkerReg() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    if (!swRegPromise) {
      swRegPromise = navigator.serviceWorker.register("/sw.js").catch(() => null);
    }
    return swRegPromise;
  }

  async function openPushSettingsModal() {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return showToast("현재 브라우저에서는 푸시 알림을 지원하지 않습니다. (아이폰은 '홈 화면에 추가' 후 이용)");
    }
    const reg = await getServiceWorkerReg();
    const keyRes = await api("/api/push/vapid-public-key").catch(() => ({ supported: false }));
    if (!reg || !keyRes.supported || !keyRes.public_key) {
      return showToast("서버 푸시 알림 설정이 준비되지 않았습니다.");
    }
    const curSub = await reg.pushManager.getSubscription();
    const meRes = await api(`/api/push/me?endpoint=${encodeURIComponent(curSub ? curSub.endpoint : "")}`).catch(() => ({
      subscribed: false,
      notify_live: true,
      notify_notice: true,
      notify_personal: true,
    }));

    const liveChk = el("input", { type: "checkbox" });
    liveChk.checked = Boolean(meRes.notify_live);
    const noticeChk = el("input", { type: "checkbox" });
    noticeChk.checked = Boolean(meRes.notify_notice);
    const personalChk = el("input", { type: "checkbox" });
    personalChk.checked = Boolean(meRes.notify_personal);

    const permText = Notification.permission === "granted"
      ? "✅ 브라우저 알림 허용됨"
      : Notification.permission === "denied"
        ? "⛔ 브라우저 알림 차단됨 (브라우저 주소창 자물쇠에서 알림 허용 필요)"
        : "🔔 알림 권한 미설정 (아래 저장 시 권한 요청됨)";

    const box = el("div", { className: "form-stack" }, [
      el("div", { className: "info-box small", textContent: permText }),
      el("label", { className: "row-gap" }, [liveChk, "🔴 체온 방송 시작(LIVE) 알림"]),
      el("label", { className: "row-gap" }, [noticeChk, "📢 새 공지사항 / 방송일정 등록 알림"]),
      el("label", { className: "row-gap" }, [personalChk, "🎁 선물 / 내 글 댓글 도착 알림 (로그인 시)"]),
      el("p", {
        className: "muted small",
        textContent: "💡 아이폰(iOS)은 Safari 공유 버튼 → '홈 화면에 추가'로 설치한 앱에서 알림 신청을 누르셔야 알림이 울립니다.",
      }),
      el("div", { className: "row-gap" }, [
        el("button", {
          type: "button",
          className: "btn btn-pink btn-sm",
          textContent: curSub ? "💾 알림 설정 저장" : "🔔 알림 켜기",
          onClick: async () => {
            try {
              const perm = await Notification.requestPermission();
              if (perm !== "granted") {
                return showToast("알림 권한이 허용되지 않았습니다.");
              }
              let sub = await reg.pushManager.getSubscription();
              if (!sub) {
                sub = await reg.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: urlBase64ToUint8Array(keyRes.public_key),
                });
              }
              const subJson = sub.toJSON();
              await api("/api/push/subscribe", {
                method: "POST",
                body: {
                  endpoint: sub.endpoint,
                  keys: { p256dh: subJson.keys.p256dh, auth: subJson.keys.auth },
                  notify_live: liveChk.checked,
                  notify_notice: noticeChk.checked,
                  notify_personal: personalChk.checked,
                },
              });
              closeModal();
              showToast("🔔 푸시 알림이 설정되었습니다!");
            } catch (err) {
              showToast(err.message || "알림 설정 중 오류가 발생했습니다.");
            }
          },
        }),
        curSub
          ? el("button", {
              type: "button",
              className: "btn btn-outline btn-sm",
              textContent: "🔕 알림 끄기",
              onClick: async () => {
                try {
                  await api("/api/push/unsubscribe", { method: "POST", body: { endpoint: curSub.endpoint } });
                  await curSub.unsubscribe();
                  closeModal();
                  showToast("푸시 알림이 해제되었습니다.");
                } catch (err) {
                  showToast(err.message || "알림 해제 중 오류가 발생했습니다.");
                }
              },
            })
          : null,
      ]),
    ]);
    openModal("🔔 폰 · PC 푸시 알림 신청", box);
  }

  let accountPageBound = false;

  function loadAccountPage() {
    if (!state.user) {
      showToast("로그인 후 이용할 수 있습니다.");
      switchPage("home");
      return;
    }
    const nickEl = document.getElementById("acc-nickname");
    const avPrev = document.getElementById("acc-avatar-preview");
    const soopEl = document.getElementById("acc-soop-status");
    if (nickEl) nickEl.textContent = state.user.nickname;
    if (avPrev) {
      clear(avPrev);
      avPrev.appendChild(createAvatarNode(state.user.avatar_url, 72));
    }
    if (soopEl) {
      soopEl.textContent = state.user.soop_verified ? `연결됨 (${state.user.soop_id})` : "미연동";
    }

    if (!accountPageBound) {
      accountPageBound = true;
      const nickBtn = document.getElementById("acc-nick-btn");
      const avFile = document.getElementById("acc-avatar-file");
      const avUpBtn = document.getElementById("acc-avatar-upload-btn");
      const avResetBtn = document.getElementById("acc-avatar-reset-btn");

      if (nickBtn) {
        nickBtn.addEventListener("click", async () => {
          const next = prompt("새 닉네임을 입력하세요 (2~16자):", state.user?.nickname || "");
          if (!next || !next.trim() || next.trim() === state.user?.nickname) return;
          try {
            const res = await api("/api/me/nickname", { method: "POST", body: { nickname: next.trim() } });
            state.user = res.user;
            renderAuthArea();
            loadAccountPage();
            showToast("닉네임이 변경되었습니다.");
          } catch (err) {
            showToast(err.message);
          }
        });
      }

      if (avUpBtn && avFile) {
        avUpBtn.addEventListener("click", () => avFile.click());
        avFile.addEventListener("change", async () => {
          if (!avFile.files || !avFile.files[0]) return;
          try {
            avUpBtn.disabled = true;
            avUpBtn.textContent = "업로드 중...";
            const fd = new FormData();
            fd.append("files", avFile.files[0]);
            const up = await api("/api/uploads", { method: "POST", body: fd });
            const first = (up.files || [])[0];
            if (first && first.url) {
              const res = await api("/api/me/avatar", { method: "POST", body: { avatar_url: first.url } });
              state.user = res.user;
              renderAuthArea();
              loadAccountPage();
              showToast("프로필 사진이 변경되었습니다!");
            }
          } catch (err) {
            showToast(err.message || "프로필 사진 업로드에 실패했습니다.");
          } finally {
            avUpBtn.disabled = false;
            avUpBtn.textContent = "사진 올리기";
            avFile.value = "";
          }
        });
      }

      if (avResetBtn) {
        avResetBtn.addEventListener("click", async () => {
          try {
            const res = await api("/api/me/avatar", { method: "POST", body: { avatar_url: "" } });
            state.user = res.user;
            renderAuthArea();
            loadAccountPage();
            showToast("기본 프로필 사진으로 변경되었습니다.");
          } catch (err) {
            showToast(err.message);
          }
        });
      }
    }
  }

  async function init() {
    applyTheme(getThemeMode());
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if (getThemeMode() === "system") applyTheme("system");
      });
    }
    initInstallBanner();
    getServiceWorkerReg();
    initHeaderTools();
    const pushBtn = document.getElementById("open-push-btn");
    if (pushBtn) pushBtn.addEventListener("click", openPushSettingsModal);
    bindEvents();
    window.addEventListener("popstate", () => {
      syncFromLocation();
    });
    if (window.ChaeonPlaylist) {
      window.ChaeonPlaylist.init(api, showToast);
    }
    await Promise.all([
      loadBoardTabs(),
      refreshMe().then(() => {
        if (state.user && state.page === "admin") loadAdminPage();
        else if (state.user && state.page === "account") loadAccountPage();
        else if (state.user && state.page === "gift") loadGiftPage();
      }),
      loadEmoticons().catch(() => {}),
      syncFromLocation(),
    ]);
  }

  let headerSearchTimer = null;

  function openMenuDrawer() {
    closeHeaderDropdowns();
    renderMenuDrawerUser();
    syncThemeSegmentUI(getThemeMode());
    const drawer = document.getElementById("menu-drawer");
    const backdrop = document.getElementById("menu-drawer-backdrop");
    if (backdrop) backdrop.classList.remove("hidden");
    if (drawer) {
      drawer.classList.remove("hidden");
      drawer.setAttribute("aria-hidden", "false");
    }
    document.body.style.overflow = "hidden";
  }

  function closeMenuDrawer() {
    const drawer = document.getElementById("menu-drawer");
    const backdrop = document.getElementById("menu-drawer-backdrop");
    if (backdrop) backdrop.classList.add("hidden");
    if (drawer) {
      drawer.classList.add("hidden");
      drawer.setAttribute("aria-hidden", "true");
    }
    document.body.style.overflow = "";
  }

  function closeHeaderDropdowns(exceptId = "") {
    ["header-search-dropdown", "header-noti-dropdown", "header-profile-dropdown"].forEach((id) => {
      if (id === exceptId) return;
      const node = document.getElementById(id);
      if (node) node.classList.add("hidden");
    });
  }

  async function runHeaderSearch(rawQuery) {
    const dd = document.getElementById("header-search-dropdown");
    if (!dd) return;
    const q = (rawQuery || "").trim();
    if (!q) {
      dd.classList.add("hidden");
      dd.innerHTML = "";
      return;
    }
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
      const sigs = data.signatures || [];
      const members = data.members || [];
      const posts = data.posts || [];
      clear(dd);

      if (!sigs.length && !members.length && !posts.length) {
        dd.appendChild(el("p", { className: "muted small", textContent: `'${q}' 검색 결과가 없습니다.` }));
        dd.classList.remove("hidden");
        return;
      }

      if (sigs.length) {
        const grp = el("div", { className: "hd-search-group" }, [
          el("div", { className: "hd-section-title", textContent: `💃 시그니처 (${sigs.length})` }),
        ]);
        sigs.forEach((s) => {
          const row = el(
            "button",
            {
              type: "button",
              className: "hd-search-row",
              onClick: async () => {
                closeHeaderDropdowns();
                await switchPage("signatures");
                const sigIn = document.getElementById("sig-search-input");
                if (sigIn) {
                  sigIn.value = String(s.balloon_count);
                  sigIn.dispatchEvent(new Event("input", { bubbles: true }));
                }
              },
            },
            [
              el("strong", { textContent: `${s.balloon_count}개 · ${s.title}` }),
              el("span", { className: "muted small", textContent: "이동 →" }),
            ]
          );
          grp.appendChild(row);
        });
        dd.appendChild(grp);
      }

      if (members.length) {
        const grp = el("div", { className: "hd-search-group" }, [
          el("div", { className: "hd-section-title", textContent: `👤 회원 (${members.length})` }),
        ]);
        members.forEach((m) => {
          const row = el(
            "button",
            {
              type: "button",
              className: "hd-search-row",
              onClick: async () => {
                closeHeaderDropdowns();
                await switchPage("gift");
                const recIn = document.getElementById("gift-recipient");
                if (recIn) recIn.value = m.nickname;
              },
            },
            [
              el("strong", { textContent: `${m.nickname}${m.soop_id ? ` (${m.soop_id})` : ""}` }),
              el("span", { className: "muted small", textContent: "선물하기 →" }),
            ]
          );
          grp.appendChild(row);
        });
        dd.appendChild(grp);
      }

      if (posts.length) {
        const grp = el("div", { className: "hd-search-group" }, [
          el("div", { className: "hd-section-title", textContent: `📝 게시글 (${posts.length})` }),
        ]);
        posts.forEach((p) => {
          const row = el(
            "button",
            {
              type: "button",
              className: "hd-search-row",
              onClick: async () => {
                closeHeaderDropdowns();
                await switchPage(p.tab === "notice" ? "notice" : "board");
                await openPostDetail(p.id);
              },
            },
            [
              el("strong", { textContent: p.title }),
              el("span", { className: "muted small", textContent: p.author_nickname }),
            ]
          );
          grp.appendChild(row);
        });
        dd.appendChild(grp);
      }

      dd.classList.remove("hidden");
    } catch (err) {
      clear(dd);
      dd.appendChild(el("p", { className: "muted small", textContent: (err && err.message) || "검색 중 오류가 발생했습니다." }));
      dd.classList.remove("hidden");
    }
  }

  async function refreshHeaderNotifications() {
    const badge = document.getElementById("header-noti-badge");
    const dd = document.getElementById("header-noti-dropdown");
    if (!state.user) {
      if (badge) badge.classList.add("hidden");
      if (dd && !dd.classList.contains("hidden")) {
        clear(dd);
        dd.appendChild(el("p", { className: "muted small", textContent: "로그인하면 댓글·좋아요·선물 알림을 확인할 수 있습니다." }));
      }
      return;
    }
    try {
      const data = await api("/api/notifications");
      const unread = Number(data.unread_count || 0);
      if (badge) {
        badge.textContent = unread > 99 ? "99+" : String(unread);
        badge.classList.toggle("hidden", unread <= 0);
      }
      if (dd) {
        clear(dd);
        const head = el("div", { className: "row-between mb-8" }, [
          el("strong", { textContent: `🔔 내 알림 (${unread}건 안 읽음)` }),
          el("div", { style: { display: "flex", gap: "6px" } }, [
            unread > 0
              ? el("button", {
                  type: "button",
                  className: "btn btn-outline btn-xs",
                  textContent: "모두 읽음",
                  onClick: async () => {
                    await api("/api/notifications/read", { method: "POST" });
                    await refreshHeaderNotifications();
                  },
                })
              : null,
            el("button", {
              type: "button",
              className: "btn btn-outline btn-xs",
              textContent: "푸시 설정",
              onClick: () => {
                closeHeaderDropdowns();
                openPushSettingsModal();
              },
            }),
          ]),
        ]);
        dd.appendChild(head);

        const list = data.notifications || [];
        if (!list.length) {
          dd.appendChild(el("p", { className: "muted small", textContent: "새로운 댓글, 좋아요, 선물 알림이 아직 없습니다." }));
        } else {
          list.forEach((n) => {
            const item = el(
              "button",
              {
                type: "button",
                className: `hd-noti-item${n.is_read ? "" : " unread"}`,
                onClick: async () => {
                  if (!n.is_read) {
                    try {
                      await api(`/api/notifications/read?notification_id=${n.id}`, { method: "POST" });
                    } catch (_) {}
                  }
                  closeHeaderDropdowns();
                  await refreshHeaderNotifications();
                  if (n.link_page === "board" && n.link_id) {
                    await switchPage("board");
                    await openPostDetail(n.link_id);
                  } else if (n.link_page) {
                    await switchPage(n.link_page);
                  }
                },
              },
              [
                el("div", { className: "row-between" }, [
                  el("strong", { style: { fontSize: "0.84rem" }, textContent: n.title }),
                  el("span", { className: "muted small", textContent: formatDate(n.created_at) }),
                ]),
                n.body ? el("div", { className: "muted small", style: { marginTop: "3px" }, textContent: n.body }) : null,
              ]
            );
            dd.appendChild(item);
          });
        }
      }
    } catch (_) {}
  }

  function initHeaderTools() {
    const searchIn = document.getElementById("header-search-input");
    const searchBtn = document.getElementById("header-search-btn");
    const menuBtn = document.getElementById("header-menu-btn");
    const menuDrawer = document.getElementById("menu-drawer");
    const menuBackdrop = document.getElementById("menu-drawer-backdrop");
    const menuClose = document.getElementById("menu-drawer-close");
    const notiBtn = document.getElementById("header-noti-btn");
    const notiDd = document.getElementById("header-noti-dropdown");

    if (searchIn) {
      searchIn.addEventListener("input", () => {
        clearTimeout(headerSearchTimer);
        headerSearchTimer = setTimeout(() => runHeaderSearch(searchIn.value), 220);
      });
      searchIn.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(headerSearchTimer);
          runHeaderSearch(searchIn.value);
        }
      });
      searchIn.addEventListener("focus", () => {
        if (searchIn.value.trim()) runHeaderSearch(searchIn.value);
      });
    }
    if (searchBtn && searchIn) {
      searchBtn.addEventListener("click", () => runHeaderSearch(searchIn.value));
    }

    if (menuBtn && menuDrawer) {
      menuBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = !menuDrawer.classList.contains("hidden");
        if (isOpen) closeMenuDrawer();
        else openMenuDrawer();
      });
      if (menuClose) menuClose.addEventListener("click", closeMenuDrawer);
      if (menuBackdrop) menuBackdrop.addEventListener("click", closeMenuDrawer);
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !menuDrawer.classList.contains("hidden")) {
          closeMenuDrawer();
        }
      });
      menuDrawer.querySelectorAll("[data-menu-page]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const targetPage = btn.dataset.menuPage;
          const targetGtab = btn.dataset.menuGtab;
          const targetBtab = btn.dataset.menuBtab;
          const targetBsort = btn.dataset.menuBsort;
          closeMenuDrawer();
          if (targetPage === "board") {
            if (targetBtab) {
              state.boardTab = targetBtab;
              document.querySelectorAll("#board-tabs .pill").forEach((p) => {
                p.classList.toggle("active", p.dataset.tab === targetBtab);
              });
            }
            const sortSel = document.getElementById("board-sort-select");
            state.boardSort = targetBsort || "latest";
            if (sortSel) sortSel.value = state.boardSort;
          }
          await switchPage(targetPage);
          if (targetPage === "game" && targetGtab) {
            const gbtn = document.querySelector(`#game-tabs .pill[data-gtab="${targetGtab}"]`);
            if (gbtn) gbtn.click();
          }
        });
      });
      menuDrawer.querySelectorAll("[data-menu-action]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const action = btn.dataset.menuAction;
          closeMenuDrawer();
          if (action === "profile-enhance") {
            openProfileEnhanceModal();
          }
        });
      });
      menuDrawer.querySelectorAll("[data-theme-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mode = btn.dataset.themeMode || "light";
          applyTheme(mode);
          const labels = { system: "🖥️ 시스템 테마", light: "☀️ 라이트 모드", dark: "🌙 다크 모드" };
          showToast(`${labels[mode] || mode}로 변경되었습니다.`);
        });
      });
    }

    if (notiBtn && notiDd) {
      notiBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const willOpen = notiDd.classList.contains("hidden");
        closeHeaderDropdowns(willOpen ? "header-noti-dropdown" : "");
        notiDd.classList.toggle("hidden", !willOpen);
        if (willOpen) {
          await refreshHeaderNotifications();
        }
      });
    }

    document.addEventListener("click", (e) => {
      if (
        !e.target.closest("#header-search-wrap") &&
        !e.target.closest("#header-menu-wrap") &&
        !e.target.closest("#header-noti-wrap") &&
        !e.target.closest("#header-profile-wrap")
      ) {
        closeHeaderDropdowns();
      }
    });
  }

  init();
})();
