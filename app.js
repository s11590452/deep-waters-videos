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

  // ---------- Session types ----------
  const TYPES = { practice: "Practice", openmat: "Open Mat", event: "Event", seminar: "Seminar" };
  const isFriday = (ymd) => toLocalDate(ymd).getDay() === 5;
  const defaultTypeFor = (ymd) => (ymd && isFriday(ymd) ? "openmat" : "practice");
  const mmddyy = (ymd) => `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}/${ymd.slice(2, 4)}`;
  // Clip names drop a leading date ("11/30/26 Advanced" -> "Advanced").
  const stripDate = (t) => String(t || "").replace(/^\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s*[-–—:]?\s*/, "").trim();

  // Type of a YouTube row: the type picked when it was added; older rows are guessed from the title.
  function rowType(r) {
    if (r.session_type && TYPES[r.session_type]) return r.session_type;
    const t = r.title || "";
    if (/open mat/i.test(t)) return "openmat";
    if (/seminar/i.test(t)) return "seminar";
    if (/naga|newbreed|tournament|competition|event/i.test(t)) return "event";
    return defaultTypeFor(r.practice_date);
  }

  // YouTube videos with the same date and type become one practice with several clips.
  function groupYouTube(rows) {
    const groups = new Map();
    const ordered = [...rows].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    for (const r of ordered) {
      const type = rowType(r);
      const key = r.practice_date + "|" + type;
      if (!groups.has(key)) groups.set(key, { id: "yt-" + key, source: "youtube", practice_date: r.practice_date, session_type: type, clips: [], created_at: "" });
      const g = groups.get(key);
      g.clips.push({ rowId: r.id, youtube_id: r.youtube_id, rawTitle: r.title, name: stripDate(r.title), notes: r.notes || null, practice_date: r.practice_date, session_type: type });
      if (String(r.created_at) > g.created_at) g.created_at = String(r.created_at);
    }
    for (const g of groups.values()) {
      g.clips.forEach((c, i) => { if (!c.name) c.name = `Clip ${i + 1}`; });
      const first = g.clips[0];
      if ((g.session_type === "event" || g.session_type === "seminar") && stripDate(first.rawTitle)) {
        g.title = `${mmddyy(g.practice_date)} ${stripDate(first.rawTitle)}`;
      } else {
        g.title = `${mmddyy(g.practice_date)} ${TYPES[g.session_type]}`;
      }
      g.notes = (g.clips.find((c) => c.notes) || {}).notes || null;
    }
    return [...groups.values()];
  }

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
    const results = await Promise.allSettled([fetchYouTubeVideos().then(groupYouTube), fetchDrivePractices()]);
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

  const EDIT_BLOCKED = "The database didn't allow the change. Run the 'Session type' section of supabase-setup.sql in Supabase, then try again.";

  async function setType(rowIds, type) {
    if (DEMO) { demoSave(demoLoad().map((r) => (rowIds.includes(r.id) ? { ...r, session_type: type } : r))); return; }
    const { data, error } = await db.from("videos").update({ session_type: type }).in("id", rowIds).select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error(EDIT_BLOCKED);
  }

  async function updateVideo(rowId, fields) {
    if (DEMO) { demoSave(demoLoad().map((r) => (r.id === rowId ? { ...r, ...fields } : r))); return; }
    const { data, error } = await db.from("videos").update(fields).eq("id", rowId).select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error(EDIT_BLOCKED);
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

    // Latest practice, shown large at the top.
    const clipCount = (v) => v.clips.length;
    list.append(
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
    // Open the chosen month and close the others, then scroll to it once the layout settles.
    const jumpTo = (key) => {
      for (const [k, f] of Object.entries(folders)) f.open = k === key;
      openMonths = new Set([key]);
      setActiveChip(key);
      requestAnimationFrame(() => folders[key].scrollIntoView({ behavior: "smooth", block: "start" }));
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

  // Practice / Open Mat / Seminar / Event, from the name and day.
  // Fridays are open mat, so any Friday practice is tagged Open Mat.
  function practiceType(title, ymd, explicit) {
    if (explicit && TYPES[explicit]) return { key: explicit, label: TYPES[explicit] };
    if (/open mat/i.test(title)) return { key: "openmat", label: "Open Mat" };
    if (/seminar/i.test(title)) return { key: "seminar", label: "Seminar" };
    if (/practice/i.test(title)) {
      if (ymd && toLocalDate(ymd).getDay() === 5) return { key: "openmat", label: "Open Mat" };
      return { key: "practice", label: "Practice" };
    }
    return { key: "event", label: "Event" };
  }

  // One practice card: thumbnail on top, name and day underneath. kind = "hero" for the big latest card.
  function tile(v, kind = "", index = 0) {
    const isDrive = v.source === "drive";
    const nClips = v.clips.length;
    const thumbSrc = !v.clips[0] ? "" : isDrive ? driveThumbUrl(v.clips[0].id) : thumbUrl(v.clips[0].youtube_id);
    const img = el("img", { src: thumbSrc, alt: "", loading: kind === "hero" ? "eager" : "lazy" });
    img.addEventListener("load", () => img.classList.add("loaded"));
    img.addEventListener("error", () => img.remove());
    const type = practiceType(v.title, v.practice_date, v.session_type);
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
      $("p-admin").hidden = true;
    } else {
      // YouTube practice: one or more clips, named when they were added.
      $("p-drive").hidden = true;
      $("p-hint").hidden = true;
      const play = (i) => {
        const c = v.clips[i];
        currentClip = c;
        $("p-frame").src = embedUrl(c.youtube_id);
        $("p-yt").href = watchUrl(c.youtube_id);
        $("p-notes").textContent = c.notes || "";
        [...clipsBox.children].forEach((b, j) => b.classList.toggle("on", i === j));
      };
      if (v.clips.length > 1) {
        v.clips.forEach((c, i) => clipsBox.append(el("button", { type: "button", class: "clip", onclick: () => play(i) }, c.name)));
      }
      clipsBox.hidden = v.clips.length < 2;
      $("p-yt").textContent = "Open in YouTube app ↗";
      currentPractice = v;
      $("p-admin").hidden = !isAdmin;
      $("p-admin-msg").textContent = "";
      markSeg($("p-type"), v.session_type);
      play(0);
    }
    $("player").showModal();
  }

  let currentPractice = null;
  let currentClip = null;
  const markSeg = (seg, type) => seg.querySelectorAll("button").forEach((b) => {
    const on = b.dataset.type === type;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
  });

  // A friendlier message when the database is missing the new "type" column.
  const saveError = (err) => /session_type/i.test((err && err.message) || "")
    ? "The database needs a one-time update: run the 'Session type' lines from supabase-setup.sql in Supabase."
    : "Couldn't save: " + ((err && err.message) || "unknown error");

  $("p-type").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-type]");
    if (!b || !currentPractice || b.dataset.type === currentPractice.session_type) return;
    const msg = $("p-admin-msg");
    msg.className = "msg"; msg.textContent = "Saving…";
    try {
      await setType(currentPractice.clips.map((c) => c.rowId), b.dataset.type);
      closePlayer();
      await refresh();
    } catch (err) {
      msg.className = "msg err"; msg.textContent = saveError(err);
    }
  });

  // ---------- Admin: edit one clip ----------
  let editing = null; // the clip being edited
  let editType = "practice";
  const setEditType = (t) => {
    editType = t;
    markSeg($("e-type"), t);
    $("e-title-label").textContent = t === "event" || t === "seminar" ? "Event name / clip name" : "Clip name";
  };

  $("p-edit").addEventListener("click", () => {
    if (!currentClip) return;
    editing = currentClip;
    $("e-sub").textContent = currentPractice ? currentPractice.title : "";
    $("e-url").value = watchUrl(editing.youtube_id);
    $("e-date").value = editing.practice_date;
    setEditType(editing.session_type);
    $("e-title").value = stripDate(editing.rawTitle);
    $("e-notes").value = editing.notes || "";
    $("e-msg").className = "msg"; $("e-msg").textContent = "";
    showPreview($("e-preview"), "");
    closePlayer();
    $("edit").showModal();
  });
  $("e-type").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-type]");
    if (b) setEditType(b.dataset.type);
  });
  $("e-url").addEventListener("input", () => showPreview($("e-preview"), $("e-url").value));
  $("e-close").addEventListener("click", () => $("edit").close());
  $("edit").addEventListener("click", (e) => { if (e.target === $("edit")) $("edit").close(); });

  $("edit-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editing) return;
    const msg = $("e-msg");
    const id = parseYouTubeId($("e-url").value);
    if (!id) { msg.className = "msg err"; msg.textContent = "Please paste a valid YouTube link."; return; }
    const date = $("e-date").value;
    if (!date) { msg.className = "msg err"; msg.textContent = "Please pick a date."; return; }
    if (!confirmDate(date)) return;
    const fields = {
      youtube_id: id,
      title: $("e-title").value.trim() || mmddyy(date),
      practice_date: date,
      session_type: editType,
      notes: $("e-notes").value.trim() || null,
    };
    $("e-save").disabled = true;
    msg.className = "msg"; msg.textContent = "Saving…";
    try {
      await updateVideo(editing.rowId, fields);
      $("edit").close();
      await refresh();
    } catch (err) {
      console.error(err);
      msg.className = "msg err"; msg.textContent = saveError(err);
    } finally {
      $("e-save").disabled = false;
    }
  });

  // Guard against typos like 2062: ask before saving a date more than 3 days ahead.
  function confirmDate(ymd) {
    const ahead = (toLocalDate(ymd) - toLocalDate(todayYMD())) / 86400000;
    return ahead <= 3 || confirm(`That date is ${fmtShort(ymd)}, which is in the future. Save it anyway?`);
  }

  $("p-del").addEventListener("click", async () => {
    if (!currentClip) return;
    if (!confirm(`Delete the clip "${currentClip.name}"?\n\n(This removes it from the app only – the video stays on YouTube.)`)) return;
    try { await deleteVideo(currentClip.rowId); closePlayer(); await refresh(); }
    catch (err) { $("p-admin-msg").className = "msg err"; $("p-admin-msg").textContent = "Couldn't delete: " + (err.message || "unknown error"); }
  });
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
  let formType = defaultTypeFor($("f-date").value);
  let typeTouched = false;
  const setFormType = (t) => {
    formType = t;
    markSeg($("f-type"), t);
    const named = t === "event" || t === "seminar";
    $("f-title-label").textContent = named ? "Event name / clip name" : "Clip name";
    $("f-title").placeholder = named ? "e.g. NAGA Orlando" : "e.g. Advanced, All Levels, Round 1";
  };
  setFormType(formType);
  $("f-type").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-type]");
    if (!b) return;
    typeTouched = true;
    setFormType(b.dataset.type);
  });
  // Fridays default to Open Mat until a type is picked by hand.
  $("f-date").addEventListener("change", () => { if (!typeTouched && $("f-date").value) setFormType(defaultTypeFor($("f-date").value)); });

  function showPreview(box, value) {
    const raw = String(value || "").trim();
    box.innerHTML = "";
    if (!raw) { box.hidden = true; return; }
    const id = parseYouTubeId(raw);
    box.hidden = false;
    box.classList.toggle("bad", !id);
    if (id) box.append(el("img", { src: thumbUrl(id), alt: "" }), el("span", {}, "Looks good ✓"));
    else box.append(el("span", {}, "That doesn't look like a YouTube link."));
  }
  $("f-url").addEventListener("input", () => showPreview($("url-preview"), $("f-url").value));

  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("add-msg");
    const id = parseYouTubeId($("f-url").value);
    if (!id) { msg.className = "msg err"; msg.textContent = "Please paste a valid YouTube link."; return; }
    const date = $("f-date").value;
    if (!confirmDate(date)) return;
    const row = {
      youtube_id: id,
      title: $("f-title").value.trim() || mmddyy(date),
      practice_date: date,
      session_type: formType,
      notes: $("f-notes").value.trim() || null,
    };
    $("add-btn").disabled = true;
    msg.className = "msg"; msg.textContent = "Saving…";
    try {
      await addVideo(row);
      // Keep the date and type so the next clip of the same practice is quick to add.
      $("f-url").value = ""; $("f-title").value = ""; $("f-notes").value = "";
      $("url-preview").hidden = true;
      msg.className = "msg ok"; msg.textContent = `Added to ${mmddyy(date)} ${TYPES[formType]}!`;
      await refresh();
    } catch (err) {
      console.error(err);
      msg.className = "msg err"; msg.textContent = saveError(err);
    } finally {
      $("add-btn").disabled = false;
    }
  });

  // ---------- Start ----------
  if (DEMO) {
    $("demo-banner").hidden = false;
  } else {
    db.auth.getSession().then(({ data }) => setAdmin(!!data.session));
    db.auth.onAuthStateChange((_evt, session) => setAdmin(!!session));
  }
  refresh();
})();
