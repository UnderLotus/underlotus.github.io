/* ============================================================
 * site.js —— DOM／互動層（不依賴 WebGL）
 * 負責：語系偵測與切換、TOC 目錄、ARCHIVE 卡、時鐘、預覽卡開關、事件匯流排
 * ============================================================ */
(function () {
  "use strict";

  var PROJECTS = window.PROJECTS || [];
  var UNMAPPED = window.UNMAPPED || { hidden: true };
  var SITE = window.SITE || {};

  var SUBLEVEL = window.SUBLEVEL || { sealed: [] };
  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var LANG_KEY = "underlotus:lang";
  var COPY = {
    zh: {
      htmlLang: "zh-Hant",
      "legend.mapped": "已登錄",
      "legend.sublevel": "地下",
      "about.lede": "興趣使然的開發者，與 Agent 一起施展魔法，將想像化為可能。",
      "sublevel.hint": "拖曳環視 · WASD 或點擊地板移動",
      unmappedTag: "未登錄",
      sublevelTag: "地下",
      sublevelAria: "進入 B1 地下",
      surfaceLabel: "↑ 地表",
      surfaceAria: "返回地表白色沙盤",
      sceneAria: "專案沙盤：白色模型數位地景",
      tocAria: "專案目錄",
      scrollCueAria: "前往 About 區段",
      chipsAria: "常用技術",
      backdropAria: "關閉專案詳情",
      closeAria: "關閉",
      langAria: "切換語言",
      openProjectAria: function (title) { return "開啟 " + title + " 專案詳情"; },
      fallback: "沙盤需要 WebGL — 請換個瀏覽器，或往下捲動檢視 PROJECT 專案清單。"
    },
    en: {
      htmlLang: "en",
      "legend.mapped": "MAPPED",
      "legend.sublevel": "SUBLEVEL",
      "about.lede": "A hobbyist developer crafting magic with agents, turning imagination into reality.",
      "sublevel.hint": "Drag to look · WASD or tap floor to move",
      unmappedTag: "OPEN SLOT",
      sublevelTag: "SUBLEVEL",
      sublevelAria: "Descend to sublevel B1",
      surfaceLabel: "↑ SURFACE",
      surfaceAria: "Return to surface diorama",
      sceneAria: "Project diorama: white-sand digital terrain",
      tocAria: "Project index",
      scrollCueAria: "Jump to About section",
      chipsAria: "Tech stack",
      backdropAria: "Close project details",
      closeAria: "Close",
      langAria: "Language",
      openProjectAria: function (title) { return "Open " + title + " project details"; },
      fallback: "WebGL is required for the diorama — try another browser or scroll down to view the PROJECT archive."
    }
  };

  function detectDefaultLang() {
    var primary = (navigator.languages && navigator.languages.length)
      ? navigator.languages[0]
      : (navigator.language || "");
    return /^zh([-_]|$)/i.test(String(primary)) ? "zh" : "en";
  }

  function loadInitialLang() {
    try {
      var saved = localStorage.getItem(LANG_KEY);
      if (saved === "zh" || saved === "en") return saved;
    } catch (e) { /* ignore storage restrictions */ }
    return detectDefaultLang();
  }

  var lang = loadInitialLang();
  var currentLayer = "surface";
  var transitioning = false;
  var currentId = null;
  var returnFocus = null;

  function layerProjects(layer) {
    return PROJECTS.filter(function (p) {
      return (p.layer || "surface") === layer;
    });
  }

  function t(key) {
    var dict = COPY[lang] || COPY.zh;
    return dict[key] !== undefined ? dict[key] : COPY.zh[key];
  }

  /* 供 sandbox.js 讀取目前語系與文案 */
  window.SITE_I18N = {
    getLang: function () { return lang; },
    t: t
  };

  /* ---------- 事件匯流排 ---------- */
  function bus(name, detail) {
    document.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  /* ---------- 語系套用 ---------- */
  function applyLang(nextLang, persist) {
    if (nextLang !== "zh" && nextLang !== "en") return;
    lang = nextLang;
    if (persist) {
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
    }
    document.documentElement.lang = t("htmlLang");

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      var val = t(key);
      if (typeof val === "string") el.textContent = val;
    });

    var ariaMap = [
      ["#scene", "sceneAria"],
      ["#toc", "tocAria"],
      [".mobile-scroll-cue", "scrollCueAria"],
      ["#about-chips", "chipsAria"],
      ["#card-backdrop", "backdropAria"],
      ["#card > .card-close", "closeAria"],
      ["#lang-switch", "langAria"]
    ];
    ariaMap.forEach(function (pair) {
      var node = document.querySelector(pair[0]);
      if (node) node.setAttribute("aria-label", t(pair[1]));
    });

    document.querySelectorAll("#lang-switch .lang-btn").forEach(function (btn) {
      var active = btn.getAttribute("data-lang") === lang;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    updateLayerSwitchLabel();
    buildToc();
    buildArchive();
    if (currentId) {
      var openProj = PROJECTS.find(function (x) { return x.id === currentId; });
      if (openProj) renderCard(openProj);
    }
    bus("site:lang", { lang: lang });
  }

  function bindLangSwitch() {
    var sw = document.getElementById("lang-switch");
    if (!sw) return;
    sw.querySelectorAll(".lang-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var next = btn.getAttribute("data-lang");
        if (next && next !== lang) applyLang(next, true);
      });
    });
  }

  /* ---------- 狀態點顏色 ---------- */
  function statusClass(status) {
    return (status === "LIVE" || status === "ACTIVE") ? "on" : "off";
  }

  function updateLayerSwitchLabel() {
    var btn = document.getElementById("layer-switch");
    if (!btn) return;
    if (currentLayer === "sublevel") {
      btn.textContent = t("surfaceLabel");
      btn.setAttribute("aria-label", t("surfaceAria"));
    } else {
      btn.textContent = "B1 ↓";
      btn.setAttribute("aria-label", t("sublevelAria"));
    }
  }

  function setLayerInstant(nextLayer, openId) {
    currentLayer = nextLayer;
    var inSub = (nextLayer === "sublevel");
    document.body.classList.toggle("in-sublevel", inSub);

    var surfEl = document.getElementById("scene");
    var subEl = document.getElementById("sublevel-scene");
    var subHud = document.getElementById("sublevel-hud");
    var legendEl = document.querySelector(".legend");
    var mastEl = document.getElementById("masthead-layer");

    if (surfEl) surfEl.hidden = inSub;
    if (subEl) subEl.hidden = !inSub;
    if (subHud) subHud.hidden = !inSub;
    if (legendEl) legendEl.hidden = inSub;
    if (mastEl) mastEl.textContent = inSub ? "SUBLEVEL / B1" : "DIORAMA";

    updateLayerSwitchLabel();
    buildToc();
    buildArchive();

    if (inSub) {
      if (window.SURFACE_CTRL) window.SURFACE_CTRL.pause();
      if (window.SUBLEVEL_CTRL) window.SUBLEVEL_CTRL.enter(openId || null);
    } else {
      if (window.SUBLEVEL_CTRL) window.SUBLEVEL_CTRL.leave();
      if (window.SURFACE_CTRL) window.SURFACE_CTRL.resume();
    }
  }

  function switchLayer(nextLayer, openId) {
    if (transitioning || (nextLayer === currentLayer && !openId)) return;
    if (nextLayer === currentLayer && openId) {
      openById(openId);
      return;
    }
    closeCard();
    var curtain = document.getElementById("descent");
    var readout = document.getElementById("descent-readout");
    var targetHash = nextLayer === "sublevel"
      ? (openId ? "#sublevel/" + openId : "#sublevel")
      : (location.pathname + location.search);

    if (!curtain || RM) {
      setLayerInstant(nextLayer, openId);
      if (history.replaceState) history.replaceState(null, "", targetHash);
      if (openId) openCard(openId);
      return;
    }

    transitioning = true;
    if (readout) {
      readout.textContent = nextLayer === "sublevel"
        ? "DESCENT // B1 · NO MAP DATA"
        : "ASCENT // SURFACE · DIORAMA";
    }
    curtain.classList.remove("is-up");
    curtain.classList.toggle("is-ascent", nextLayer === "surface");
    curtain.classList.add("active");

    setTimeout(function () {
      setLayerInstant(nextLayer, openId);
      if (history.replaceState) history.replaceState(null, "", targetHash);
      if (openId) openCard(openId);
      setTimeout(function () {
        curtain.classList.remove("active");
        transitioning = false;
      }, 220);
    }, 340);
  }

  /* ---------- TOC 目錄 ---------- */
  function buildToc() {
    var toc = document.getElementById("toc");
    if (!toc) return;
    var list = layerProjects(currentLayer);
    var html = "";
    list.forEach(function (p) {
      html +=
        '<button class="toc-item" data-id="' + p.id + '">' +
          '<i class="dot ' + statusClass(p.status) + '"></i>' +
          '<span class="idx">' + p.id + '</span>' +
          '<span class="toc-name">' + p.slug.toUpperCase() + '</span>' +
        '</button>';
    });
    if (currentLayer === "sublevel") {
      (SUBLEVEL.sealed || []).forEach(function (s) {
        html +=
          '<button class="toc-item is-sealed" data-id="' + s.id + '" disabled>' +
            '<i class="dot off"></i>' +
            '<span class="idx">' + s.id + '</span>' +
            '<span class="toc-name">' + s.name + '</span>' +
          '</button>';
      });
    } else {
      html +=
        '<button class="toc-item toc-sublevel" data-id="SUBLEVEL">' +
          '<i class="dot hatch"></i>' +
          '<span class="idx">B1 ↓</span>' +
          '<span class="toc-name">' + t("sublevelTag") + '</span>' +
        '</button>';
    }
    toc.innerHTML = html;
    toc.querySelectorAll(".toc-item:not(:disabled)").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-id");
        if (id === "SUBLEVEL") switchLayer("sublevel", null);
        else openById(id);
      });
    });
  }

  /* ---------- ARCHIVE 卡 ---------- */
  function buildArchive() {
    var grid = document.getElementById("archive-grid");
    if (!grid) return;
    var html = "";
    layerProjects(currentLayer).forEach(function (p) {
      var links = "";
      if (p.links.github) links += '<a href="' + p.links.github + '" target="_blank" rel="noopener">GITHUB ↗</a>';
      if (p.links.demo) links += '<a href="' + p.links.demo + '" target="_blank" rel="noopener">DEMO ↗</a>';
      var summary = (lang === "en") ? p.desc : p.zh;
      var entryLabel = currentLayer === "sublevel" ? (p.sector || "B1 · SUBLEVEL") : "PROJECT ENTRY";
      html +=
        '<article class="arc-card">' +
          '<div class="arc-head mono"><span>' + p.id + ' · ' + entryLabel + '</span><span>' + p.status + '</span></div>' +
          '<h3 class="arc-title">' + p.title + '</h3>' +
          '<p class="arc-slug mono">' + p.slug + '</p>' +
          '<p class="arc-summary" lang="' + (lang === "en" ? "en" : "zh-Hant") + '">' + summary + '</p>' +
          '<div class="arc-foot">' +
            '<ul class="arc-tags">' + p.tags.map(function (tTag) { return "<li>" + tTag + "</li>"; }).join("") + '</ul>' +
            '<div class="arc-links mono">' + links + '</div>' +
          '</div>' +
        '</article>';
    });
    grid.innerHTML = html;
  }

  /* ---------- 時鐘 ---------- */
  function tick() {
    var el = document.getElementById("clock");
    if (!el || !SITE.timezone) return;
    var now = new Date();
    var time = now.toLocaleTimeString("en-GB", {
      timeZone: SITE.timezone, hour12: false,
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
    var narrow = window.innerWidth <= 640;
    var date = now.toLocaleDateString("en-CA", { timeZone: SITE.timezone });
    el.textContent = narrow ? "T " + time : "T " + date + " " + time + " +08";
  }
  setInterval(tick, 1000);

  /* ---------- 預覽卡 ---------- */
  function renderCard(p) {
    var inner = document.getElementById("card-inner");
    var links = "";
    if (p.links.github) links += '<a href="' + p.links.github + '" target="_blank" rel="noopener">GITHUB ↗</a>';
    if (p.links.demo) links += '<a href="' + p.links.demo + '" target="_blank" rel="noopener">DEMO ↗</a>';
    var primary = (lang === "en") ? p.desc : p.zh;
    var primaryLang = (lang === "en") ? "en" : "zh-Hant";
    var secondary = (lang === "en") ? p.zh : p.desc;
    var secondaryLang = (lang === "en") ? "zh-Hant" : "en";
    inner.innerHTML =
      '<div class="card-head mono"><span>' + p.id + ' · PROJECT ENTRY</span></div>' +
      '<h2 class="card-title" id="card-title">' + p.title + '</h2>' +
      '<p class="card-slug mono">' + p.slug + '</p>' +
      '<p class="card-primary" lang="' + primaryLang + '">' + primary + '</p>' +
      '<p class="card-secondary" lang="' + secondaryLang + '">' + secondary + '</p>' +
      '<ul class="card-tags">' + p.tags.map(function (tTag) { return "<li>" + tTag + "</li>"; }).join("") + '</ul>' +
      '<dl class="card-meta mono">' +
        '<div class="row"><dt>STATUS</dt><dd>' + p.status + '</dd></div>' +
        '<div class="row"><dt>YEAR</dt><dd>' + p.year + '</dd></div>' +
        '<div class="row"><dt>ID</dt><dd>' + p.id + '</dd></div>' +
      '</dl>' +
      '<div class="card-links mono">' + links + '</div>';
    inner.scrollTop = 0;
  }

  function setTocActive(id) {
    document.querySelectorAll(".toc-item").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-id") === id);
    });
  }

  function openCard(id) {
    var p = PROJECTS.find(function (x) { return x.id === id; });
    if (!p) return;
    if (!currentId) returnFocus = document.activeElement;
    currentId = id;
    renderCard(p);
    var card = document.getElementById("card");
    var modal = window.innerWidth <= 640;
    card.inert = false;
    card.classList.add("open");
    card.setAttribute("aria-hidden", "false");
    card.setAttribute("aria-modal", modal ? "true" : "false");
    document.body.classList.add("card-open");
    var page = document.querySelector(".page");
    if (page && modal) page.inert = true;
    setTocActive(id);
    requestAnimationFrame(function () {
      var close = card.querySelector(".card-close");
      if (close) close.focus({ preventScroll: true });
    });
    if (history.replaceState) {
      history.replaceState(null, "", (p.layer === "sublevel" ? "#sublevel/" : "#") + id);
    }
  }

  function closeCard() {
    var card = document.getElementById("card");
    if (!card.classList.contains("open")) return;
    card.classList.remove("open");
    card.setAttribute("aria-hidden", "true");
    card.setAttribute("aria-modal", "false");
    card.inert = true;
    document.body.classList.remove("card-open");
    var page = document.querySelector(".page");
    if (page) page.inert = false;
    currentId = null;
    setTocActive(null);
    bus("site:close");
    if (history.replaceState && location.hash) {
      history.replaceState(null, "", currentLayer === "sublevel" ? "#sublevel" : (location.pathname + location.search));
    }
    if (returnFocus && typeof returnFocus.focus === "function") {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  /* 開啟一個地標（TOC／deep link 共用）：開卡 + 通知對應層 */
  function openById(id) {
    if (id === "UNMAPPED") return;
    var p = PROJECTS.find(function (x) { return x.id === id; });
    if (!p) return;
    if ((p.layer || "surface") !== currentLayer) {
      switchLayer(p.layer || "surface", id);
      return;
    }
    openCard(id);
    if (currentLayer === "sublevel") {
      if (window.SUBLEVEL_CTRL) window.SUBLEVEL_CTRL.focus(id);
    } else {
      bus("site:open", { id: id });
    }
  }

  /* ---------- 事件接線 ---------- */
  document.addEventListener("sandbox:select", function (e) {
    openCard(e.detail.id);
  });
  document.addEventListener("sandbox:close", closeCard);
  document.addEventListener("sandbox:descend", function () {
    switchLayer("sublevel", null);
  });
  document.addEventListener("sublevel:ascend", function () {
    switchLayer("surface", null);
  });
  var layerBtn = document.getElementById("layer-switch");
  if (layerBtn) {
    layerBtn.addEventListener("click", function () {
      switchLayer(currentLayer === "sublevel" ? "surface" : "sublevel", null);
    });
  }
  var backdrop = document.getElementById("card-backdrop");
  if (backdrop) backdrop.addEventListener("click", closeCard);
  var closeButton = document.querySelector("#card > .card-close");
  if (closeButton) closeButton.addEventListener("click", closeCard);
  /* 鍵盤 ESC 關卡 */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeCard();
  });

  /* deep link：#PRJ-XXX | #sublevel | #sublevel/EXP-XXX */
  function readHash() {
    var h = location.hash.replace(/^#/, "");
    if (!h) return;
    if (h === "sublevel") {
      setLayerInstant("sublevel", null);
      return;
    }
    if (h.indexOf("sublevel/") === 0) {
      var sid = h.slice("sublevel/".length);
      var sp = PROJECTS.find(function (p) { return p.id === sid && p.layer === "sublevel"; });
      setLayerInstant("sublevel", sp ? sid : null);
      if (sp) openCard(sid);
      return;
    }
    var found = PROJECTS.find(function (p) { return p.id === h; });
    if (found) openById(found.id);
  }
  window.addEventListener("hashchange", readHash);

  /* ---------- 啟動 ---------- */
  buildToc();
  bindLangSwitch();
  applyLang(lang, false);
  tick();
  readHash();
  var coordEl = document.getElementById("coord");
  if (coordEl && SITE.coordinate) coordEl.textContent = SITE.coordinate;
})();
