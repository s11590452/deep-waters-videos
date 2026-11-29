(() => {
  "use strict";

  // ---------- Setup ----------
  const cfg = window.APP_CONFIG || {};
  const DEMO = !cfg.SUPABASE_URL || cfg.SUPABASE_URL.startsWith("PASTE_") || !window.supabase;
  // Accept the URL even if it was pasted with "/rest/v1/" or a trailing slash on the end.
  const baseUrl = DEMO ? "" : String(cfg.SUPABASE_URL).trim().replace(/\/(rest|auth)\/v1\/?$/, "").replace(/\/+$/, "");
  const db = DEMO ? null : window.supabase.createClient(baseUrl, String(cfg.SUPABASE_ANON_KEY).trim());

  const $ = (id) => document.getElementById(id);
  let videos = [];
  let isAdmin = false;
  let openMonths = null; // month folders the viewer has open ("YYYY-MM")
  let monthObserver = null;

  // ---------- YouTube helpers ----------
  // Accepts youtu.be/ID, youtube.com/watch?v=ID, /shorts/ID, /live/ID, /embed/ID, or a bare ID.
  function parseYouTubeId(input) {
    const s = String(input || "").trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    let url;
    try { url = new URL(s.includes("://") ? s : "https://" + s); } catch { return null; }
    const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
    let id = null;
    if (host === "youtu.be") {
      id = url.pathname.split("/")[1];
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else {
        const m = url.pathname.match(/^\/(shorts|live|embed|v)\/([^/?#]+)/);
        if (m) id = m[2];
      }
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }
  const thumbUrl = (id) => `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
  const embedUrl = (id) => `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0&modestbranding=1&autoplay=1`;
  const watchUrl = (id) => `https://youtu.be/${id}`;
  window.parseYouTubeId = parseYouTubeId; // exposed for quick testing

  // ---------- Google Drive helpers ----------
  const driveThumbUrl = (id) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w400`;
  const driveEmbedUrl = (id) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
  // Opening the file page directly (not embedded) lets the Google Drive app or a signed-in Safari play it.
  const driveFileUrl = (id) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
  const driveFolderUrl =(id) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

  // ---------- Date helpers (dates stored as YYYY-MM-DD, treated as local) ----------
  const toLocalDate = (ymd) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(y, m - 1, d); };
  const todayYMD = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fmtDay = (ymd) => toLocalDate(ymd).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const fmtWeekday = (ymd) => toLocalDate(ymd).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const fmtWeekdayOnly = (ymd) => toLocalDate(ymd).toLocaleDateString(undefined, { weekday: "long" });
  const fmtMonthShort = (ym) => toLocalDate(ym + "-01").toLocaleDateString(undefined, { month: "short" }) + " ’" + ym.slice(2, 4);
  const fmtMonth = (ym) => toLocalDate(ym + "-01").toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const fmtShort =(ymd) => toLocalDate(ymd).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });

  // ---------- Data layer ----------
  const DEMO_KEY = "dwg-demo-videos";
  const demoSeed = () => {
    const back = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    return [
      { id: "d1", title: "Guard passing – knee cut", notes: "Underhook first, then slide the knee.", practice_date: back(0), youtube_id: "jNQXAC9IVRw", created_at: "3" },
      { id: "d2", title: "Positional sparring – half guard", notes: "", practice_date: back(0), youtube_id: "jNQXAC9IVRw", created_at: "2" },
      { id: "d3", title: "Back takes from turtle", notes: "Seatbelt grip, hooks in, finish with RNC.", practice_date: back(2), youtube_id: "jNQXAC9IVRw", created_at: "1" },
      { id: "d4", title: "Takedowns – single leg", notes: "", practice_date: back(7), youtube_id: "jNQXAC9IVRw", created_at: "0" },
    ];
  };
  const demoLoad = () => {
    try { const raw = localStorage.getItem(DEMO_KEY); if (raw) return JSON.parse(raw); } catch {}
    return demoSeed();
  };
  const demoSave = (list) => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(list)); } catch {} };

  // Videos the admin added in the app (YouTube links, stored in Supabase).
  async function fetchYouTubeVideos() {
    if (DEMO) return demoLoad();
    const { data, error } = await db
      .from("videos")
      .select("*")
      .order("practice_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  }

  // Practices imported from the gym's Google Drive (listed in drive-practices.json).
  async function fetchDrivePractices() {
    const res = await fetch("drive-practices.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("drive-practices.json: HTTP " + res.status);
    const list = await res.json();
    return list.map((p) => ({
      id: "drive-" + p.folder_id,
      source: "drive",
      title: p.title,
      practice_date: p.practice_date,
      notes: p.notes || null,
      folder_id: p.folder_id,
      clips: p.clips || [],
      created_at: "",
    }));
  }

  // Load both sources; if one fails, still show the other.
  async function fetchVideos() {
    const results = await Promise.allSettled([fetchYouTubeVideos(), fetchDrivePractices()]);
    const ok = results.filter((r) => r.status === "fulfilled");
    results.filter((r) => r.status === "rejected").forEach((r) => console.error(r.reason));
    if (!ok.length) throw results[0].reason;
    return ok.flatMap((r) => r.value);
  }

  async function addVideo(row) {
    if (DEMO) {
      const list = demoLoad();
      list.push({ ...row, id: "d" + Date.now(), created_at: String(Date.now()) });
      demoSave(list);
      return;
    }
    const { error } = await db.from("videos").insert(row);
    if (error) throw error;
  }

  async function deleteVideo(id) {
    if (DEMO) { demoSave(demoLoad().filter((v) => v.id !== id)); return; }
    const { error } = await db.from("videos").delete().eq("id", id);
    if (error) throw error;
  }

  // ---------- Rendering ----------
  function sortVideos(list) {
    return [...list].sort((a, b) =>
      b.practice_date.localeCompare(a.practice_date) || String(b.created_at).localeCompare(String(a.created_at)));
  }

  function el(tag, props = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of children) if (c != null) n.append(c);
    return n;
  }

  function render() {
    const list = $("list");
    list.innerHTML = "";
    if (!videos.length) {
      list.append(el("div", { class: "empty" }, "No practice videos yet.", isAdmin ? el("br") : null, isAdmin ? "Add one above." : null));
      return;
    }
    const sorted = sortVideos(videos);

    // Group into month folders (newest first).
    const months = [];
    for (const v of sorted) {
      const key = v.practice_date.slice(0, 7);
      if (!months.length || months[months.length - 1].key !== key) months.push({ key, items: [] });
      months[months.length - 1].items.push(v);
    }
    if (!openMonths) openMonths = new Set([months[0].key]); // newest month starts open

    // Quick stats + latest practice, shown large at the top.
    const clipCount = (v) => (v.source === "drive" ? v.clips.length : 1);
    const clipTotal = sorted.reduce((n, v) => n + clipCount(v), 0);
    list.append(
      el("div", { class: "stats" },
        stat(sorted.length, "Practices"), stat(clipTotal, "Clips"), stat(months.length, "Months")),
      el("div", { class: "section-label" }, "Latest"),
      tile(sorted[0], "hero"));

    // Sticky month bar: tap a month to jump to (and open) its folder.
    const folders = {};
    const chips = {};
    const bar = el("nav", { class: "month-bar", "aria-label": "Jump to month" });
    for (const m of months) {
      chips[m.key] = el("button", { type: "button", class: "chip", onclick: () => jumpTo(m.key) }, fmtMonthShort(m.key));
      bar.append(chips[m.key]);
    }
    const jumpTo = (key) => {
      const f = folders[key];
      f.open = true;
      f.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveChip(key);
    };
    const setActiveChip = (key) => {
      for (const [k, c] of Object.entries(chips)) c.classList.toggle("on", k === key);
      chips[key].scrollIntoView({ block: "nearest", inline: "center" });
    };
    list.append(el("div", { class: "section-label" }, "All practices"), bar);

    for (const m of months) {
      const n = m.items.length;
      const clips = m.items.reduce((t, v) => t + clipCount(v), 0);
      const folder = el("details", { class: "month", "data-key": m.key });
      folders[m.key] = folder;
      folder.open = openMonths.has(m.key);
      folder.addEventListener("toggle", () => { folder.open ? openMonths.add(m.key) : openMonths.delete(m.key); });
      folder.append(el("summary", {},
        el("span", { class: "folder-icon", "aria-hidden": "true" }),
        el("span", { class: "month-text" },
          el("span", { class: "month-name" }, fmtMonth(m.key)),
          el("span", { class: "month-sub" }, `${n} ${n === 1 ? "practice" : "practices"} · ${clips} clips`)),
        el("span", { class: "chev", "aria-hidden": "true" })));
      const grid = el("div", { class: "grid" });
      m.items.forEach((v, i) => grid.append(tile(v, "", i)));
      folder.append(grid);
      list.append(folder);
    }

    // Highlight the month currently on screen in the sticky bar.
    if (monthObserver) monthObserver.disconnect();
    if ("IntersectionObserver" in window) {
      monthObserver = new IntersectionObserver((entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActiveChip(hit.target.dataset.key);
      }, { rootMargin: "-120px 0px -60% 0px" });
      Object.values(folders).forEach((f) => monthObserver.observe(f));
    }
    chips[months[0].key].classList.add("on");
  }

  function stat(value, label) {
    return el("div", { class: "stat-box" }, el("strong", {}, String(value)), el("span", {}, label));
  }

  // Practice / Open Mat / Seminar / Event, from the name.
  function practiceType(title) {
    if (/open mat/i.test(title)) return { key: "openmat", label: "Open Mat" };
    if (/seminar/i.test(title)) return { key: "seminar", label: "Seminar" };
    if (/practice/i.test(title)) return { key: "practice", label: "Practice" };
    return { key: "event", label: "Event" };
  }

  // One practice card: thumbnail on top, name and day underneath. kind = "hero" for the big latest card.
  function tile(v, kind = "", index = 0) {
    const isDrive = v.source === "drive";
    const nClips = isDrive ? v.clips.length : 1;
    const thumbSrc = isDrive ? (v.clips[0] ? driveThumbUrl(v.clips[0].id) : "") : thumbUrl(v.youtube_id);
    const img = el("img", { src: thumbSrc, alt: "", loading: kind === "hero" ? "eager" : "lazy" });
    img.addEventListener("load", () => img.classList.add("loaded"));
    img.addEventListener("error", () => img.remove());
    const type = practiceType(v.title);
    const d = toLocalDate(v.practice_date);
    const dateChip = el("span", { class: "date-chip", "aria-hidden": "true" },
      el("span", { class: "dm" }, d.toLocaleDateString(undefined, { month: "short" })),
      el("span", { class: "dd" }, String(d.getDate())));
    const typeChip = type.key !== "practice" ? el("span", { class: "type-chip t-" + type.key }, type.label) : null;
    const clipsChip = nClips > 1 ? el("span", { class: "clips-chip" }, `${nClips} clips`) : null;
    const body = el("div", { class: "tile-body" },
      el("h4", {}, v.title),
      el("p", { class: "tile-meta" }, kind === "hero" ? fmtDay(v.practice_date) : fmtWeekdayOnly(v.practice_date)),
      v.notes ? el("p", { class: "tile-notes" }, v.notes) : null);
    if (isAdmin && !isDrive) {
      body.append(el("button", { class: "del", type: "button", onclick: (e) => { e.stopPropagation(); onDelete(v); } }, "Delete"));
    }
    return el("div", {
      class: "tile " + kind, role: "button", tabindex: "0", "aria-label": `Play ${v.title}`,
      style: `--i:${Math.min(index, 12)}`,
      onclick: () => openPlayer(v),
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPlayer(v); } },
    }, el("div", { class: "thumb" }, img, dateChip, typeChip, clipsChip, el("span", { class: "play", "aria-hidden": "true" })), body);
  }

  function setAdmin(on) {
    isAdmin = on;
    $("admin-panel").hidden = !on;
    $("admin-link").hidden = on;
    render();
  }

  async function refresh() {
    try {
      videos = await fetchVideos();
      render();
    } catch (err) {
      $("list").innerHTML = "";
      $("list").append(el("div", { class: "empty" }, "Couldn't load videos. Check your connection and try again."));
      console.error(err);
    }
  }

  // ---------- Player ----------
  function openPlayer(v) {
    $("p-title").textContent = v.title;
    $("p-date").textContent = fmtShort(v.practice_date);
    $("p-notes").textContent = v.notes || "";
    const clipsBox = $("p-clips");
    clipsBox.innerHTML = "";
    if (v.source === "drive") {
      const play = (i) => {
        $("p-frame").src = driveEmbedUrl(v.clips[i].id);
        $("p-drive").href = driveFileUrl(v.clips[i].id);
        [...clipsBox.children].forEach((b, j) => b.classList.toggle("on", i === j));
      };
      $("p-drive").hidden = false;
      $("p-hint").hidden = false;
      if (v.clips.length > 1) {
        v.clips.forEach((c, i) => clipsBox.append(
          el("button", { type: "button", class: "clip", title: c.name, onclick: () => play(i) }, `Clip ${i + 1}`)));
      }
      clipsBox.hidden = v.clips.length < 2;
      play(0);
      $("p-yt").href = driveFolderUrl(v.folder_id);
      $("p-yt").textContent = "All files & photos in Drive ↗";
    } else {
      clipsBox.hidden = true;
      $("p-drive").hidden = true;
      $("p-hint").hidden = true;
      $("p-frame").src = embedUrl(v.youtube_id);
      $("p-yt").href = watchUrl(v.youtube_id);
      $("p-yt").textContent = "Open in YouTube app ↗";
    }
    $("player").showModal();
  }
  function closePlayer() { $("player").close(); }
  $("player").addEventListener("close", () => { $("p-frame").src = "about:blank"; });
  $("p-close").addEventListener("click", closePlayer);
  $("player").addEventListener("click", (e) => { if (e.target === $("player")) closePlayer(); });

  // ---------- Admin: login / logout ----------
  $("admin-link").addEventListener("click", () => { $("l-msg").textContent = ""; $("login").showModal(); });
  $("l-close").addEventListener("click", () => $("login").close());
  $("login").addEventListener("click", (e) => { if (e.target === $("login")) $("login").close(); });

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("l-msg");
    msg.className = "msg"; msg.textContent = "Logging in…";
    if (DEMO) { $("login").close(); setAdmin(true); return; }
    const { error } = await db.auth.signInWithPassword({ email: $("l-email").value.trim(), password: $("l-pass").value });
    if (error) {
      msg.className = "msg err";
      msg.textContent = /invalid login credentials/i.test(error.message) ? "Wrong email or password." : "Login failed: " + error.message;
      return;
    }
    $("l-pass").value = "";
    $("login").close();
  });

  $("logout-btn").addEventListener("click", async () => {
    if (DEMO) { setAdmin(false); return; }
    await db.auth.signOut();
  });

  // ---------- Admin: add / delete ----------
  $("f-date").value = todayYMD();

  $("f-url").addEventListener("input", () => {
    const box = $("url-preview");
    const raw = $("f-url").value.trim();
    box.innerHTML = "";
    if (!raw) { box.hidden = true; return; }
    const id = parseYouTubeId(raw);
    box.hidden = false;
    box.classList.toggle("bad", !id);
    if (id) box.append(el("img", { src: thumbUrl(id), alt: "" }), el("span", {}, "Looks good ✓"));
    else box.append(el("span", {}, "That doesn't look like a YouTube link."));
  });

  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("add-msg");
    const id = parseYouTubeId($("f-url").value);
    if (!id) { msg.className = "msg err"; msg.textContent = "Please paste a valid YouTube link."; return; }
    const row = {
      youtube_id: id,
      title: $("f-title").value.trim(),
      practice_date: $("f-date").value,
      notes: $("f-notes").value.trim() || null,
    };
    $("add-btn").disabled = true;
    msg.className = "msg"; msg.textContent = "Saving…";
    try {
      await addVideo(row);
      $("add-form").reset();
      $("f-date").value = todayYMD();
      $("url-preview").hidden = true;
      msg.className = "msg ok"; msg.textContent = "Added!";
      await refresh();
    } catch (err) {
      console.error(err);
      msg.className = "msg err"; msg.textContent = "Couldn't save: " + (err.message || "unknown error");
    } finally {
      $("add-btn").disabled = false;
    }
  });

  async function onDelete(v) {
    if (!confirm(`Delete "${v.title}"?\n\n(This removes it from the app only – the video stays on YouTube.)`)) return;
    try { await deleteVideo(v.id); await refresh(); }
    catch (err) { alert("Couldn't delete: " + (err.message || "unknown error")); }
  }

  // ---------- Start ----------
  if (DEMO) {
    $("demo-banner").hidden = false;
  } else {
    db.auth.getSession().then(({ data }) => setAdmin(!!data.session));
    db.auth.onAuthStateChange((_evt, session) => setAdmin(!!session));
  }
  refresh();
})();
