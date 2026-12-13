(() => {
  let apiFn = null;
  let toastFn = (m) => console.log(m);
  let playlists = [];
  let allTracks = [];
  let tracks = []; // active playing queue
  let viewPlaylistId = null;
  let adminPlaylistId = null;
  let playingPlaylistId = null;
  let isAdminUser = false;
  let currentIdx = 0;
  let isPlaying = false;
  let isShuffle = false;
  let repeatMode = "all"; // "all" | "one"
  let isMinimized = true;
  let isExpanded = false;
  let drawerOpen = false;
  let volume = 0.7;

  let audioEl = null;
  let ytPlayer = null;
  let ytReady = false;
  let ytApiLoading = false;
  let ytPendingVideoId = null;
  let ytTimer = null;
  let ytMsgBound = false;
  let ytLastEndedAt = 0;
  let bound = false;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function tracksForPlaylist(pid) {
    if (!pid) return allTracks;
    return allTracks.filter((t) => Number(t.playlist_id) === Number(pid));
  }

  function getPlaylistById(pid) {
    return playlists.find((p) => Number(p.id) === Number(pid)) || playlists[0] || null;
  }

  function ensureAudio() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = "metadata";
    audioEl.volume = volume;
    audioEl.addEventListener("timeupdate", () => {
      const tr = tracks[currentIdx];
      if (!tr || tr.source_type !== "audio") return;
      updateProgressUI(audioEl.currentTime, audioEl.duration);
    });
    audioEl.loop = repeatMode === "one";
    audioEl.addEventListener("ended", () => {
      if (repeatMode === "one") {
        audioEl.currentTime = 0;
        audioEl.play().catch(() => {});
      } else {
        playNext();
      }
    });
    audioEl.addEventListener("play", () => {
      isPlaying = true;
      updatePlayBtnUI();
    });
    audioEl.addEventListener("pause", () => {
      const tr = tracks[currentIdx];
      if (tr && tr.source_type === "audio") {
        isPlaying = false;
        updatePlayBtnUI();
      }
    });
    audioEl.addEventListener("error", () => {
      toastFn("음원 파일을 불러올 수 없습니다. 다음 곡으로 넘어갑니다.");
      if (tracks.length > 1) playNext();
    });
    return audioEl;
  }

  function ensureYoutubeApi(onReadyCb) {
    if (ytReady && ytPlayer) {
      onReadyCb();
      return;
    }
    if (window.YT && window.YT.Player) {
      createYtPlayer(onReadyCb);
      return;
    }
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === "function") prevReady();
      createYtPlayer(onReadyCb);
    };
    if (!ytApiLoading) {
      ytApiLoading = true;
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }
  }

  function createYtPlayer(onReadyCb) {
    if (ytPlayer) {
      if (ytReady) onReadyCb();
      return;
    }
    const host = document.getElementById("playlist-yt-host");
    if (!host) return;
    ytPlayer = new window.YT.Player("playlist-yt-host", {
      height: "155",
      width: "100%",
      videoId: ytPendingVideoId || "",
      playerVars: { autoplay: 1, controls: 1, playsinline: 1, rel: 0, origin: window.location.origin },
      events: {
        onReady: () => {
          ytReady = true;
          ytPlayer.setVolume(Math.round(volume * 100));
          if (ytPendingVideoId && typeof ytPlayer.playVideo === "function") {
            ytPlayer.playVideo();
          }
          if (onReadyCb) onReadyCb();
        },
        onError: () => {
          stopYtTicker();
          toastFn("이 유튜브 영상은 외부 재생이 제한되어 있습니다. 다음 곡으로 넘어갑니다.");
          if (tracks.length > 1) playNext();
        },
        onStateChange: (e) => {
          const tr = tracks[currentIdx];
          if (!tr || tr.source_type !== "youtube") return;
          if (e.data === window.YT.PlayerState.PLAYING) {
            isPlaying = true;
            updatePlayBtnUI();
            startYtTicker();
          } else if (e.data === window.YT.PlayerState.PAUSED) {
            isPlaying = false;
            updatePlayBtnUI();
            stopYtTicker();
          } else if (e.data === window.YT.PlayerState.ENDED) {
            stopYtTicker();
            if (repeatMode === "one") {
              ytPlayer.seekTo(0, true);
              ytPlayer.playVideo();
            } else {
              playNext();
            }
          }
        },
      },
    });
  }

  function startYtTicker() {
    stopYtTicker();
    ytTimer = setInterval(() => {
      if (!ytPlayer || !ytReady) return;
      const tr = tracks[currentIdx];
      if (!tr || tr.source_type !== "youtube") return;
      const cur = typeof ytPlayer.getCurrentTime === "function" ? ytPlayer.getCurrentTime() : 0;
      const dur = typeof ytPlayer.getDuration === "function" ? ytPlayer.getDuration() : 0;
      updateProgressUI(cur, dur);
    }, 500);
  }

  function stopYtTicker() {
    if (ytTimer) {
      clearInterval(ytTimer);
      ytTimer = null;
    }
  }

  function stopAllSources() {
    stopYtTicker();
    if (audioEl) {
      try { audioEl.pause(); } catch (_) {}
    }
    const ytHost = document.getElementById("playlist-yt-host");
    if (ytHost) ytHost.innerHTML = "";
    ytPlayer = null;
    ytReady = false;
  }

  function handleYtEnded() {
    const now = Date.now();
    if (now - ytLastEndedAt < 1200) return;
    ytLastEndedAt = now;
    const tr = tracks[currentIdx];
    if (!tr || tr.source_type !== "youtube") return;
    if (repeatMode === "one") {
      if (ytPlayer && ytReady && typeof ytPlayer.seekTo === "function") {
        try {
          ytPlayer.seekTo(0, true);
          ytPlayer.playVideo();
          return;
        } catch (_) {}
      }
      playTrackAt(currentIdx);
    } else {
      playNext();
    }
  }

  function bindYoutubeMessageListener() {
    if (ytMsgBound) return;
    ytMsgBound = true;
    window.addEventListener("message", (ev) => {
      if (!ev.origin || (!ev.origin.includes("youtube.com") && !ev.origin.includes("youtube-nocookie.com"))) return;
      const tr = tracks[currentIdx];
      if (!tr || tr.source_type !== "youtube") return;
      let data = ev.data;
      if (typeof data === "string") {
        try { data = JSON.parse(data); } catch (_) { return; }
      }
      if (!data || typeof data !== "object") return;
      if (data.event === "onStateChange" && data.info === 0) {
        handleYtEnded();
      } else if (data.event === "infoDelivery" && data.info) {
        if (typeof data.info.currentTime === "number" && typeof data.info.duration === "number") {
          updateProgressUI(data.info.currentTime, data.info.duration);
        }
        if (data.info.playerState === 0) {
          handleYtEnded();
        } else if (data.info.playerState === 1) {
          isPlaying = true;
          updatePlayBtnUI();
        } else if (data.info.playerState === 2) {
          isPlaying = false;
          updatePlayBtnUI();
        }
      }
    });
  }

  function attachYtIframeEvents(iframeEl) {
    bindYoutubeMessageListener();
    const registerListening = () => {
      try {
        if (iframeEl && iframeEl.contentWindow) {
          iframeEl.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*");
          iframeEl.contentWindow.postMessage(JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }), "*");
        }
      } catch (_) {}
    };
    iframeEl.addEventListener("load", () => {
      registerListening();
      setTimeout(registerListening, 600);
    });
    if (window.YT && window.YT.Player) {
      try {
        ytPlayer = new window.YT.Player(iframeEl, {
          events: {
            onReady: () => {
              ytReady = true;
              if (typeof ytPlayer.setVolume === "function") ytPlayer.setVolume(Math.round(volume * 100));
            },
            onStateChange: (e) => {
              if (e.data === 0) handleYtEnded();
              else if (e.data === 1) { isPlaying = true; updatePlayBtnUI(); }
              else if (e.data === 2) { isPlaying = false; updatePlayBtnUI(); }
            },
            onError: () => {
              toastFn("이 유튜브 영상은 외부 재생이 제한되어 있습니다. 다음 곡으로 넘어갑니다.");
              if (tracks.length > 1) playNext();
            },
          },
        });
      } catch (_) {}
    }
  }

  function playFromPlaylist(pid, idx = 0) {
    const list = tracksForPlaylist(pid);
    if (!list.length) {
      toastFn("이 플레이리스트에는 아직 곡이 없습니다.");
      return;
    }
    playingPlaylistId = pid;
    tracks = list;
    isMinimized = false;
    playTrackAt(idx);
  }

  function playTrackAt(idx) {
    if (!tracks.length) return;
    currentIdx = ((idx % tracks.length) + tracks.length) % tracks.length;
    const tr = tracks[currentIdx];
    isMinimized = false;
    stopAllSources();
    updateTrackUI();

    if (tr.source_type === "youtube") {
      const ytHost = document.getElementById("playlist-yt-host");
      const extLink = document.getElementById("pl-yt-ext-link");
      if (extLink) extLink.href = `https://www.youtube.com/watch?v=${encodeURIComponent(tr.youtube_id)}`;
      if (ytHost) {
        ytHost.innerHTML = `<iframe id="pl-yt-iframe" width="100%" height="165" src="https://www.youtube.com/embed/${encodeURIComponent(tr.youtube_id)}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}" title="${tr.title || "YouTube"}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen style="display:block"></iframe>`;
        const iframeEl = document.getElementById("pl-yt-iframe");
        if (iframeEl) attachYtIframeEvents(iframeEl);
      }
      isPlaying = true;
      updatePlayBtnUI();
    } else {
      const au = ensureAudio();
      au.src = tr.audio_url;
      au.volume = volume;
      au.play().then(() => {
        isPlaying = true;
        updatePlayBtnUI();
      }).catch(() => {
        isPlaying = false;
        updatePlayBtnUI();
        toastFn("브라우저 자동재생이 제한되었습니다. ▶ 버튼을 눌러 재생해 주세요.");
      });
    }
  }

  function togglePlay() {
    if (!tracks.length) return;
    const tr = tracks[currentIdx];
    if (tr.source_type === "youtube") {
      const ytHost = document.getElementById("playlist-yt-host");
      if (isPlaying) {
        if (ytHost) ytHost.innerHTML = "";
        isPlaying = false;
        updatePlayBtnUI();
      } else {
        playTrackAt(currentIdx);
      }
    } else {
      const au = ensureAudio();
      if (!au.src || !au.src.includes(tr.audio_url)) {
        playTrackAt(currentIdx);
        return;
      }
      if (au.paused) {
        au.play().catch(() => {});
      } else {
        au.pause();
      }
    }
  }

  function playNext() {
    if (!tracks.length) return;
    if (isShuffle && tracks.length > 1) {
      let n = currentIdx;
      while (n === currentIdx) n = Math.floor(Math.random() * tracks.length);
      playTrackAt(n);
    } else {
      playTrackAt(currentIdx + 1);
    }
  }

  function playPrev() {
    if (!tracks.length) return;
    playTrackAt(currentIdx - 1);
  }

  function updateProgressUI(cur, dur) {
    const bar = document.getElementById("pl-progress");
    const timeEl = document.getElementById("pl-time");
    if (bar && Number.isFinite(dur) && dur > 0) {
      bar.value = String(Math.min(100, Math.max(0, (cur / dur) * 100)));
    }
    if (timeEl) {
      timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    }
  }

  function updatePlayBtnUI() {
    const btn = document.getElementById("pl-play-btn");
    if (btn) btn.textContent = isPlaying ? "⏸" : "▶";
    const pill = document.getElementById("playlist-float-pill");
    if (pill) {
      const tr = tracks[currentIdx];
      pill.textContent = isPlaying && tr ? `🎵 ${tr.title}` : "🎵 플리 열기";
    }
  }

  function updateTrackUI() {
    const bar = document.getElementById("playlist-mini-bar");
    const pill = document.getElementById("playlist-float-pill");
    if (!tracks.length) {
      if (bar) bar.classList.add("hidden");
      if (pill) pill.classList.add("hidden");
      return;
    }
    if (bar) {
      bar.classList.toggle("hidden", isMinimized);
      bar.classList.toggle("expanded", isExpanded);
    }
    if (pill) pill.classList.toggle("hidden", !isMinimized);

    const tr = tracks[currentIdx] || tracks[0];
    const ytWrap = document.getElementById("playlist-yt-wrap");
    if (ytWrap) ytWrap.classList.toggle("hidden", tr.source_type !== "youtube");
    const pl = getPlaylistById(playingPlaylistId || tr.playlist_id);
    const titleEl = document.getElementById("pl-track-title");
    const artistEl = document.getElementById("pl-track-artist");
    const typeEl = document.getElementById("pl-track-type");
    const drawerTitle = document.getElementById("pl-drawer-title");
    if (titleEl) titleEl.textContent = tr.title;
    if (artistEl) artistEl.textContent = tr.artist || "체온";
    if (typeEl) typeEl.textContent = tr.source_type === "youtube" ? "▶ YouTube" : "🎵 MP3";
    if (drawerTitle && pl) drawerTitle.textContent = pl.title;
    updateProgressUI(0, 0);
    updatePlayBtnUI();
    renderDrawerList();
  }

  function renderDrawerList() {
    const list = document.getElementById("pl-drawer-list");
    if (!list) return;
    list.innerHTML = "";
    tracks.forEach((tr, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pl-drawer-item${idx === currentIdx ? " active" : ""}`;
      btn.innerHTML = `
        <div class="pl-drawer-left">
          <span class="pl-idx">${idx === currentIdx && isPlaying ? "🔊" : idx + 1}</span>
          <div>
            <strong></strong>
            <div class="muted small"></div>
          </div>
        </div>
        <span class="badge-pink">${tr.source_type === "youtube" ? "YouTube" : "음원"}</span>
      `;
      btn.querySelector("strong").textContent = tr.title;
      btn.querySelector(".muted").textContent = tr.artist || "체온";
      btn.addEventListener("click", () => playTrackAt(idx));
      list.appendChild(btn);
    });
  }

  function renderPublicPlaylistPage() {
    const gridEl = document.getElementById("pl-public-grid");
    const countBadge = document.getElementById("pl-page-count");
    if (countBadge) countBadge.textContent = `총 ${playlists.length}개 플리`;
    if (!gridEl) return;

    gridEl.innerHTML = "";
    if (!playlists.length) {
      gridEl.innerHTML = `<div class="card"><p class="muted small">아직 등록된 플레이리스트가 없습니다.</p></div>`;
      return;
    }

    playlists.forEach((pl) => {
      const cnt = tracksForPlaylist(pl.id).length;
      const isCurrent = Number(pl.id) === Number(playingPlaylistId);
      const card = document.createElement("div");
      card.className = "card";
      card.style.cursor = "pointer";
      card.style.borderColor = isCurrent ? "#ec4899" : "";
      card.innerHTML = `
        <div class="row-between">
          <strong style="font-size:1.05rem; color:#0f172a" class="pl-card-t"></strong>
          <span class="badge-pink">${cnt}곡</span>
        </div>
        <p class="muted small mt-8 pl-card-d" style="margin-bottom:12px"></p>
        <div class="row-between">
          <span class="muted small">${isCurrent && isPlaying ? "🔊 현재 재생 중" : isCurrent ? "🎵 선택됨" : ""}</span>
          <button type="button" class="btn ${isCurrent ? "btn-pink" : "btn-outline"} btn-sm pl-card-play">${isCurrent && isPlaying ? "🔊 재생 중" : "▶ 이 플리 듣기"}</button>
        </div>
      `;
      card.querySelector(".pl-card-t").textContent = pl.title;
      card.querySelector(".pl-card-d").textContent = pl.description || "체온 공홈 플레이리스트";
      const playHandler = () => {
        viewPlaylistId = pl.id;
        playFromPlaylist(pl.id, 0);
        renderPublicPlaylistPage();
      };
      card.querySelector(".pl-card-play").addEventListener("click", (e) => {
        e.stopPropagation();
        playHandler();
      });
      card.addEventListener("click", playHandler);
      gridEl.appendChild(card);
    });
  }

  function renderAdminPlaylistTab() {
    const manageWrap = document.getElementById("adm-playlists-manage");
    const targetSel = document.getElementById("adm-pl-target-select");
    const tracksWrap = document.getElementById("adm-playlist-tracks");
    const tracksHeading = document.getElementById("adm-pl-tracks-heading");

    const curAdmPl = getPlaylistById(adminPlaylistId);
    if (curAdmPl) adminPlaylistId = curAdmPl.id;

    if (targetSel) {
      targetSel.innerHTML = "";
      playlists.forEach((pl) => {
        const opt = document.createElement("option");
        opt.value = String(pl.id);
        opt.textContent = `${pl.title} (${pl.track_count || 0}곡)`;
        if (Number(pl.id) === Number(adminPlaylistId)) opt.selected = true;
        targetSel.appendChild(opt);
      });
    }

    if (manageWrap) {
      manageWrap.innerHTML = "";
      playlists.forEach((pl) => {
        const row = document.createElement("div");
        row.className = "list-item row-between";
        row.innerHTML = `
          <div style="min-width:0">
            <strong class="adm-plm-t"></strong>
            <div class="muted small adm-plm-d"></div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0">
            <button type="button" class="btn btn-outline btn-xs adm-plm-edit">제목 수정</button>
            ${playlists.length > 1 ? '<button type="button" class="btn btn-danger btn-xs adm-plm-del">삭제</button>' : ""}
          </div>
        `;
        row.querySelector(".adm-plm-t").textContent = `${pl.title} (${pl.track_count || 0}곡)`;
        row.querySelector(".adm-plm-d").textContent = pl.description || "설명 없음";
        row.querySelector(".adm-plm-edit").addEventListener("click", async () => {
          const nextTitle = prompt("새 플레이리스트 제목을 입력하세요:", pl.title);
          if (!nextTitle || !nextTitle.trim()) return;
          try {
            await apiFn(`/api/admin/playlists/${pl.id}`, {
              method: "PUT",
              body: { title: nextTitle.trim(), description: pl.description || "" },
            });
            toastFn("플레이리스트 제목이 수정되었습니다.");
            await refresh();
          } catch (err) {
            toastFn(err.message || "수정에 실패했습니다.");
          }
        });
        const delBtn = row.querySelector(".adm-plm-del");
        if (delBtn) {
          delBtn.addEventListener("click", async () => {
            if (!confirm(`'${pl.title}' 플레이리스트와 안의 모든 곡을 삭제할까요?`)) return;
            try {
              await apiFn(`/api/admin/playlists/${pl.id}`, { method: "DELETE" });
              toastFn("플레이리스트가 삭제되었습니다.");
              await refresh();
            } catch (err) {
              toastFn(err.message || "삭제에 실패했습니다.");
            }
          });
        }
        manageWrap.appendChild(row);
      });
    }

    const admTracks = curAdmPl ? tracksForPlaylist(curAdmPl.id) : [];
    if (tracksHeading && curAdmPl) {
      tracksHeading.textContent = `📜 ${curAdmPl.title} 수록곡 (${admTracks.length}곡)`;
    }
    if (!tracksWrap) return;
    tracksWrap.innerHTML = "";
    if (!admTracks.length) {
      tracksWrap.innerHTML = `<p class="muted small">이 플레이리스트에 등록된 곡이 없습니다.</p>`;
      return;
    }
    admTracks.forEach((tr, idx) => {
      const row = document.createElement("div");
      row.className = "list-item row-between";
      row.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; min-width:0">
          <span class="badge-pink">${tr.source_type === "youtube" ? "YouTube" : "음원"}</span>
          <div style="min-width:0">
            <strong class="adm-pl-t"></strong>
            <div class="muted small adm-pl-a"></div>
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0">
          <button type="button" class="btn btn-outline btn-xs adm-pl-play">▶ 재생</button>
          <button type="button" class="btn btn-danger btn-xs adm-pl-del">삭제</button>
        </div>
      `;
      row.querySelector(".adm-pl-t").textContent = tr.title;
      row.querySelector(".adm-pl-a").textContent = tr.artist || "체온";
      row.querySelector(".adm-pl-play").addEventListener("click", () => playFromPlaylist(curAdmPl.id, idx));
      row.querySelector(".adm-pl-del").addEventListener("click", async () => {
        try {
          await apiFn(`/api/admin/playlist/${tr.id}`, { method: "DELETE" });
          toastFn("곡이 삭제되었습니다.");
          await refresh();
        } catch (err) {
          toastFn(err.message || "삭제에 실패했습니다.");
        }
      });
      tracksWrap.appendChild(row);
    });
  }

  async function refresh() {
    if (!apiFn) return;
    try {
      const data = await apiFn("/api/playlist");
      playlists = data.playlists || [];
      allTracks = data.tracks || [];
      if (!viewPlaylistId || !playlists.some((p) => Number(p.id) === Number(viewPlaylistId))) {
        viewPlaylistId = playlists[0] ? playlists[0].id : null;
      }
      if (!adminPlaylistId || !playlists.some((p) => Number(p.id) === Number(adminPlaylistId))) {
        adminPlaylistId = playlists[0] ? playlists[0].id : null;
      }
      if (!playingPlaylistId || !playlists.some((p) => Number(p.id) === Number(playingPlaylistId))) {
        // Pick first non-empty playlist for initial mini-player
        const nonEmpty = playlists.find((p) => tracksForPlaylist(p.id).length > 0) || playlists[0];
        playingPlaylistId = nonEmpty ? nonEmpty.id : null;
      }
      tracks = playingPlaylistId ? tracksForPlaylist(playingPlaylistId) : allTracks;
      if (currentIdx >= tracks.length) currentIdx = 0;

      // Only preload the YouTube IFrame script tag (do NOT instantiate YT.Player while hidden)
      if (allTracks.some((t) => t.source_type === "youtube") && !ytApiLoading && !(window.YT && window.YT.Player)) {
        ytApiLoading = true;
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }

      updateTrackUI();
      renderPublicPlaylistPage();
      renderAdminPlaylistTab();
    } catch (_) {}
  }

  function setAdmin(flag) {
    isAdminUser = !!flag;
    renderAdminPlaylistTab();
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    const playBtn = document.getElementById("pl-play-btn");
    const prevBtn = document.getElementById("pl-prev-btn");
    const nextBtn = document.getElementById("pl-next-btn");
    const shufBtn = document.getElementById("pl-shuffle-btn");
    const repBtn = document.getElementById("pl-repeat-btn");
    const listBtn = document.getElementById("pl-list-btn");
    const expandBtn = document.getElementById("pl-expand-btn");
    const minBtn = document.getElementById("pl-min-btn");
    const floatPill = document.getElementById("playlist-float-pill");
    const progress = document.getElementById("pl-progress");
    const vol = document.getElementById("pl-volume");
    const playAllBtn = document.getElementById("pl-play-all-btn");

    if (playBtn) playBtn.addEventListener("click", togglePlay);
    if (prevBtn) prevBtn.addEventListener("click", playPrev);
    if (nextBtn) nextBtn.addEventListener("click", playNext);
    if (playAllBtn) playAllBtn.addEventListener("click", () => playFromPlaylist(viewPlaylistId, 0));

    if (shufBtn) {
      shufBtn.addEventListener("click", () => {
        isShuffle = !isShuffle;
        shufBtn.classList.toggle("active", isShuffle);
      });
    }
    if (repBtn) {
      repBtn.addEventListener("click", () => {
        repeatMode = repeatMode === "all" ? "one" : "all";
        if (audioEl) audioEl.loop = repeatMode === "one";
        repBtn.textContent = repeatMode === "one" ? "🔂 한곡반복" : "🔁 전체반복";
        repBtn.classList.toggle("active", repeatMode === "one");
        repBtn.title = repeatMode === "one" ? "선택한 1곡만 반복 재생 중" : "플레이리스트 전체 연속 재생 중";
        toastFn(repeatMode === "one" ? "🔂 한 곡만 반복 재생합니다." : "🔁 전체 연속 재생합니다.");
      });
    }
    if (listBtn) {
      listBtn.addEventListener("click", () => {
        drawerOpen = !drawerOpen;
        const dr = document.getElementById("playlist-drawer");
        if (dr) dr.classList.toggle("hidden", !drawerOpen);
      });
    }
    if (expandBtn) {
      expandBtn.addEventListener("click", () => {
        isExpanded = !isExpanded;
        expandBtn.textContent = isExpanded ? "⤡" : "⤢";
        expandBtn.title = isExpanded ? "작게 보기" : "크게 보기";
        updateTrackUI();
      });
    }
    if (minBtn) {
      minBtn.addEventListener("click", () => {
        isMinimized = true;
        drawerOpen = false;
        const dr = document.getElementById("playlist-drawer");
        if (dr) dr.classList.add("hidden");
        updateTrackUI();
      });
    }
    if (floatPill) {
      floatPill.addEventListener("click", () => {
        isMinimized = false;
        updateTrackUI();
      });
    }
    if (progress) {
      progress.addEventListener("input", () => {
        const pct = Number(progress.value) / 100;
        const tr = tracks[currentIdx];
        if (!tr) return;
        if (tr.source_type === "youtube" && ytPlayer && ytReady) {
          const dur = ytPlayer.getDuration ? ytPlayer.getDuration() : 0;
          if (dur > 0) ytPlayer.seekTo(dur * pct, true);
        } else if (audioEl && audioEl.duration > 0) {
          audioEl.currentTime = audioEl.duration * pct;
        }
      });
    }
    if (vol) {
      vol.addEventListener("input", () => {
        volume = Math.max(0, Math.min(1, Number(vol.value) / 100));
        if (audioEl) audioEl.volume = volume;
        if (ytPlayer && ytReady && typeof ytPlayer.setVolume === "function") {
          ytPlayer.setVolume(Math.round(volume * 100));
        }
      });
    }

    // Admin: create new playlist
    const createPlForm = document.getElementById("adm-pl-create-form");
    if (createPlForm) {
      createPlForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const title = (document.getElementById("adm-pl-new-title").value || "").trim();
        const description = (document.getElementById("adm-pl-new-desc").value || "").trim();
        if (!title) return;
        try {
          const res = await apiFn("/api/admin/playlists", {
            method: "POST",
            body: { title, description },
          });
          createPlForm.reset();
          if (res && res.id) adminPlaylistId = res.id;
          toastFn("새 플레이리스트가 추가되었습니다!");
          await refresh();
        } catch (err) {
          toastFn(err.message || "생성에 실패했습니다.");
        }
      });
    }

    const targetSel = document.getElementById("adm-pl-target-select");
    if (targetSel) {
      targetSel.addEventListener("change", () => {
        adminPlaylistId = Number(targetSel.value) || adminPlaylistId;
        renderAdminPlaylistTab();
      });
    }

    // Admin Audio File Form (supports bulk multi-file upload)
    const fileIn = document.getElementById("adm-pl-file");
    const audioTitleIn = document.getElementById("adm-pl-audio-title");
    const fileCountEl = document.getElementById("adm-pl-file-count");
    if (fileIn && audioTitleIn) {
      fileIn.addEventListener("change", () => {
        const files = Array.from(fileIn.files || []);
        if (fileCountEl) {
          fileCountEl.textContent = files.length > 1
            ? `📂 ${files.length}개 파일 선택됨 — 각 파일 이름으로 자동 추가됩니다.`
            : files.length === 1
              ? `🎵 1개 파일 선택됨`
              : "";
        }
        if (files.length === 1) {
          audioTitleIn.value = files[0].name.replace(/\.[^.]+$/, "").trim();
        } else if (files.length > 1) {
          audioTitleIn.value = "";
        }
      });
    }

    const audioForm = document.getElementById("admin-pl-audio-form");
    const audioSubmitBtn = document.getElementById("adm-pl-audio-submit");
    if (audioForm) {
      audioForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const files = Array.from((fileIn && fileIn.files) || []);
        if (!files.length) {
          toastFn("음원 파일을 선택해 주세요.");
          return;
        }
        const customTitle = (audioTitleIn.value || "").trim();
        const artist = (document.getElementById("adm-pl-audio-artist").value || "체온").trim() || "체온";
        if (audioSubmitBtn) audioSubmitBtn.disabled = true;

        let okCount = 0;
        let failCount = 0;
        try {
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (audioSubmitBtn) audioSubmitBtn.textContent = `업로드 중 (${i + 1}/${files.length})...`;
            const autoTitle = f.name.replace(/\.[^.]+$/, "").trim() || `트랙 ${i + 1}`;
            const title = (files.length === 1 && customTitle) ? customTitle : autoTitle;
            try {
              const fd = new FormData();
              fd.append("file", f);
              const up = await apiFn("/api/admin/playlist/upload", { method: "POST", body: fd });
              await apiFn("/api/admin/playlist", {
                method: "POST",
                body: { playlist_id: adminPlaylistId, title, artist, source_type: "audio", audio_url: up.url },
              });
              okCount += 1;
            } catch (_) {
              failCount += 1;
            }
          }
          audioForm.reset();
          if (fileCountEl) fileCountEl.textContent = "";
          if (okCount > 0) {
            toastFn(`🎵 ${okCount}곡이 플레이리스트에 추가되었습니다!${failCount ? ` (${failCount}곡 실패)` : ""}`);
          } else {
            toastFn("음원 업로드에 실패했습니다.");
          }
          await refresh();
        } finally {
          if (audioSubmitBtn) {
            audioSubmitBtn.disabled = false;
            audioSubmitBtn.textContent = "업로드 & 플리 추가";
          }
        }
      });
    }

    // Admin YouTube Form
    const ytForm = document.getElementById("admin-pl-yt-form");
    if (ytForm) {
      ytForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const title = (document.getElementById("adm-pl-yt-title").value || "").trim();
        const artist = (document.getElementById("adm-pl-yt-artist").value || "체온").trim();
        const youtube_url = (document.getElementById("adm-pl-yt-url").value || "").trim();
        if (!title || !youtube_url) {
          toastFn("곡 제목과 유튜브 링크를 모두 입력해 주세요.");
          return;
        }
        try {
          await apiFn("/api/admin/playlist", {
            method: "POST",
            body: { playlist_id: adminPlaylistId, title, artist, source_type: "youtube", youtube_url },
          });
          ytForm.reset();
          toastFn("▶️ 유튜브 곡이 플레이리스트에 추가되었습니다!");
          await refresh();
        } catch (err) {
          toastFn(err.message || "유튜브 곡 등록에 실패했습니다.");
        }
      });
    }
  }

  async function init(api, showToast) {
    apiFn = api;
    if (showToast) toastFn = showToast;
    bindEvents();
    await refresh();
  }

  window.ChaeonPlaylist = { init, refresh, setAdmin };
})();
