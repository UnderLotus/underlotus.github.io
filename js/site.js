/* ============================================================
 * site.js —— DOM／互動層（不依賴 WebGL）
 * 負責：語系偵測與切換、TOC 目錄、ARCHIVE 卡、時鐘、預覽卡開關、事件匯流排
 * ============================================================ */
(function () {
  "use strict";

  var PROJECTS = window.PROJECTS || [];
  var UNMAPPED = window.UNMAPPED || { hidden: true };
  var SITE = window.SITE || {};

  var LANG_KEY = "underlotus:lang";
  var COPY = {
    zh: {
      htmlLang: "zh-Hant",
      "legend.mapped": "已登錄",
      "legend.unmapped": "未登錄",
      "about.lede": "興趣使然的開發者，與 Agent 一起施展魔法，將想像化為可能。",
      unmappedTag: "未登錄",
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
      "legend.unmapped": "UNMAPPED",
      "about.lede": "A hobbyist developer crafting magic with agents, turning imagination into reality.",
      unmappedTag: "OPEN SLOT",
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
  var currentId = null;
  var returnFocus = null;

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

  /* ---------- TOC 目錄 ---------- */
  function buildToc() {
    var toc = document.getElementById("toc");
    if (!toc) return;
    var html = "";
    PROJECTS.forEach(function (p) {
      html +=
        '<button class="toc-item" data-id="' + p.id + '">' +
          '<i class="dot ' + statusClass(p.status) + '"></i>' +
          '<span class="idx">' + p.id + '</span>' +
          '<span class="toc-name">' + p.slug.toUpperCase() + '</span>' +
        '</button>';
    });
    if (!UNMAPPED.hidden) {
      html +=
        '<button class="toc-item" data-id="UNMAPPED" disabled>' +
          '<i class="dot off"></i>' +
          '<span class="idx">--</span>' +
          '<span class="toc-name">UNMAPPED</span>' +
        '</button>';
    }
    toc.innerHTML = html;
    toc.querySelectorAll(".toc-item").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openById(btn.getAttribute("data-id"));
      });
    });
  }

  /* ---------- ARCHIVE 卡 ---------- */
  function buildArchive() {
    var grid = document.getElementById("archive-grid");
    if (!grid) return;
    var html = "";
    PROJECTS.forEach(function (p) {
      var links = "";
      if (p.links.github) links += '<a href="' + p.links.github + '" target="_blank" rel="noopener">GITHUB ↗</a>';
      if (p.links.demo) links += '<a href="' + p.links.demo + '" target="_blank" rel="noopener">DEMO ↗</a>';
      var summary = (lang === "en") ? p.desc : p.zh;
      html +=
        '<article class="arc-card">' +
          '<div class="arc-head mono"><span>' + p.id + ' · PROJECT ENTRY</span><span>' + p.status + '</span></div>' +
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
      history.replaceState(null, "", "#" + id);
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
      history.replaceState(null, "", location.pathname + location.search);
    }
    if (returnFocus && typeof returnFocus.focus === "function") {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  /* 開啟一個地標（TOC／deep link 共用）：開卡 + 通知沙盤 */
  function openById(id) {
    if (id === "UNMAPPED") return;
    openCard(id);
    bus("site:open", { id: id });
  }

  /* ---------- 事件接線 ---------- */
  /* 沙盤點擊地標 → 開卡；點空白 → 關卡 */
  document.addEventListener("sandbox:select", function (e) {
    openCard(e.detail.id);
  });
  document.addEventListener("sandbox:close", closeCard);
  var backdrop = document.getElementById("card-backdrop");
  if (backdrop) backdrop.addEventListener("click", closeCard);
  var closeButton = document.querySelector("#card > .card-close");
  if (closeButton) closeButton.addEventListener("click", closeCard);
  /* 鍵盤 ESC 關卡 */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeCard();
  });

  /* deep link：#PRJ-XXX */
  function readHash() {
    var h = location.hash.replace("#", "");
    if (h && PROJECTS.some(function (p) { return p.id === h; })) {
      openById(h);
    }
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
