(() => {
  let apiFn = null;
  let toastFn = (m) => console.log(m);
  let tracks = [];
  let playlistTitle = "🎵 체온 공홈 플레이리스트";
  let isAdminUser = false;
  let currentIdx = 0;
  let isPlaying = false;
  let isShuffle = false;
  let repeatMode = "all"; // "all" | "one"
  let isMinimized = false;
  let drawerOpen = false;
  let volume = 0.7;

  let audioEl = null;
  let ytPlayer = null;
  let ytReady = false;
  let ytApiLoading = false;
  let ytPendingVideoId = null;
  let ytTimer = null;
  let bound = false;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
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
      height: "140",
      width: "240",
      videoId: ytPendingVideoId || "",
      playerVars: { autoplay: 0, controls: 0, playsinline: 1, rel: 0 },
      events: {
        onReady: () => {
          ytReady = true;
          ytPlayer.setVolume(Math.round(volume * 100));
          if (onReadyCb) onReadyCb();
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
    if (ytPlayer && ytReady && typeof ytPlayer.pauseVideo === "function") {
      try { ytPlayer.pauseVideo(); } catch (_) {}
    }
  }

  function playTrackAt(idx) {
    if (!tracks.length) return;
    currentIdx = ((idx % tracks.length) + tracks.length) % tracks.length;
    const tr = tracks[currentIdx];
    stopAllSources();
    updateTrackUI();

    if (tr.source_type === "youtube") {
      ytPendingVideoId = tr.youtube_id;
      ensureYoutubeApi(() => {
        if (!ytPlayer || !ytReady) return;
        ytPlayer.setVolume(Math.round(volume * 100));
        ytPlayer.loadVideoById(tr.youtube_id);
        ytPlayer.playVideo();
        isPlaying = true;
        updatePlayBtnUI();
      });
    } else {
      const au = ensureAudio();
      au.src = tr.audio_url;
      au.volume = volume;
      au.play().catch(() => {
        isPlaying = false;
        updatePlayBtnUI();
      });
    }
  }

  function togglePlay() {
    if (!tracks.length) return;
    const tr = tracks[currentIdx];
    if (tr.source_type === "youtube") {
      if (!ytReady || !ytPlayer) {
        playTrackAt(currentIdx);
        return;
      }
      if (isPlaying) {
        ytPlayer.pauseVideo();
        isPlaying = false;
      } else {
        const curId = typeof ytPlayer.getVideoData === "function" ? ytPlayer.getVideoData().video_id : "";
        if (curId !== tr.youtube_id) {
          ytPlayer.loadVideoById(tr.youtube_id);
        }
        ytPlayer.playVideo();
        isPlaying = true;
      }
      updatePlayBtnUI();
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
    if (bar) bar.classList.toggle("hidden", isMinimized);
    if (pill) pill.classList.toggle("hidden", !isMinimized);

    const tr = tracks[currentIdx] || tracks[0];
    const titleEl = document.getElementById("pl-track-title");
    const artistEl = document.getElementById("pl-track-artist");
    const typeEl = document.getElementById("pl-track-type");
    if (titleEl) titleEl.textContent = tr.title;
    if (artistEl) artistEl.textContent = tr.artist || "체온";
    if (typeEl) typeEl.textContent = tr.source_type === "youtube" ? "▶ YouTube" : "🎵 MP3";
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

  function renderAdminPlaylist() {
    const pageTitle = document.getElementById("pl-page-title");
    const drawerTitle = document.getElementById("pl-drawer-title");
    const metaIn = document.getElementById("pl-meta-title-input");
    const countBadge = document.getElementById("pl-page-count");
    if (pageTitle) pageTitle.textContent = playlistTitle;
    if (drawerTitle) drawerTitle.textContent = playlistTitle;
    if (metaIn && document.activeElement !== metaIn) metaIn.value = playlistTitle;
    if (countBadge) countBadge.textContent = `총 ${tracks.length}곡`;

    const wrap = document.getElementById("pl-page-list");
    if (!wrap) return;
    wrap.innerHTML = "";
    if (!tracks.length) {
      wrap.innerHTML = `<p class="muted small">아직 등록된 곡이 없습니다.${isAdminUser ? " 위에서 음원 파일이나 유튜브 링크를 추가해 주세요!" : ""}</p>`;
      return;
    }
    tracks.forEach((tr, idx) => {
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
          ${isAdminUser ? '<button type="button" class="btn btn-danger btn-xs adm-pl-del">삭제</button>' : ""}
        </div>
      `;
      row.querySelector(".adm-pl-t").textContent = tr.title;
      row.querySelector(".adm-pl-a").textContent = tr.artist || "체온";
      row.querySelector(".adm-pl-play").addEventListener("click", () => playTrackAt(idx));
      const delBtn = row.querySelector(".adm-pl-del");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          if (!apiFn) return;
          try {
            await apiFn(`/api/admin/playlist/${tr.id}`, { method: "DELETE" });
            toastFn("곡이 삭제되었습니다.");
            await refresh();
          } catch (err) {
            toastFn(err.message || "삭제에 실패했습니다.");
          }
        });
      }
      wrap.appendChild(row);
    });
  }

  async function refresh() {
    if (!apiFn) return;
    try {
      const data = await apiFn("/api/playlist");
      tracks = data.tracks || [];
      if (data.playlist_title) playlistTitle = data.playlist_title;
      if (currentIdx >= tracks.length) currentIdx = 0;
      updateTrackUI();
      renderAdminPlaylist();
    } catch (_) {}
  }

  function setAdmin(flag) {
    isAdminUser = !!flag;
    renderAdminPlaylist();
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
    const minBtn = document.getElementById("pl-min-btn");
    const floatPill = document.getElementById("playlist-float-pill");
    const progress = document.getElementById("pl-progress");
    const vol = document.getElementById("pl-volume");

    if (playBtn) playBtn.addEventListener("click", togglePlay);
    if (prevBtn) prevBtn.addEventListener("click", playPrev);
    if (nextBtn) nextBtn.addEventListener("click", playNext);

    if (shufBtn) {
      shufBtn.addEventListener("click", () => {
        isShuffle = !isShuffle;
        shufBtn.classList.toggle("active", isShuffle);
      });
    }
    if (repBtn) {
      repBtn.addEventListener("click", () => {
        repeatMode = repeatMode === "all" ? "one" : "all";
        repBtn.textContent = repeatMode === "one" ? "🔂" : "🔁";
        repBtn.title = repeatMode === "one" ? "한 곡 반복" : "전체 반복";
      });
    }
    if (listBtn) {
      listBtn.addEventListener("click", () => {
        drawerOpen = !drawerOpen;
        const dr = document.getElementById("playlist-drawer");
        if (dr) dr.classList.toggle("hidden", !drawerOpen);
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

    // Admin Playlist Title Form
    const metaForm = document.getElementById("pl-meta-form");
    if (metaForm) {
      metaForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const title = (document.getElementById("pl-meta-title-input").value || "").trim();
        if (!title) {
          toastFn("플레이리스트 제목을 입력해 주세요.");
          return;
        }
        try {
          await apiFn("/api/admin/playlist/meta", {
            method: "POST",
            body: { title },
          });
          toastFn("플레이리스트 제목이 저장되었습니다!");
          await refresh();
        } catch (err) {
          toastFn(err.message || "제목 저장에 실패했습니다.");
        }
      });
    }

    // Admin Audio File Form
    const fileIn = document.getElementById("adm-pl-file");
    const audioTitleIn = document.getElementById("adm-pl-audio-title");
    if (fileIn && audioTitleIn) {
      fileIn.addEventListener("change", () => {
        if (fileIn.files && fileIn.files[0] && !audioTitleIn.value.trim()) {
          audioTitleIn.value = fileIn.files[0].name.replace(/\.[^.]+$/, "");
        }
      });
    }

    const audioForm = document.getElementById("admin-pl-audio-form");
    if (audioForm) {
      audioForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!fileIn || !fileIn.files || !fileIn.files[0]) {
          toastFn("음원 파일을 선택해 주세요.");
          return;
        }
        const title = (audioTitleIn.value || "").trim();
        const artist = (document.getElementById("adm-pl-audio-artist").value || "체온").trim();
        if (!title) {
          toastFn("곡 제목을 입력해 주세요.");
          return;
        }
        try {
          const fd = new FormData();
          fd.append("file", fileIn.files[0]);
          const up = await apiFn("/api/admin/playlist/upload", { method: "POST", body: fd });
          await apiFn("/api/admin/playlist", {
            method: "POST",
            body: { title, artist, source_type: "audio", audio_url: up.url },
          });
          audioForm.reset();
          toastFn("🎵 음원 파일이 플레이리스트에 추가되었습니다!");
          await refresh();
        } catch (err) {
          toastFn(err.message || "음원 업로드에 실패했습니다.");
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
            body: { title, artist, source_type: "youtube", youtube_url },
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
