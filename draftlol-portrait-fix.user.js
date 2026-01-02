// ==UserScript==
// @name         DraftLol Portrait Fix
// @namespace    https://github.com/Positive-/draftlol-portrait-fix
// @version      1.0.0
// @description  Fix missing pick/ban portraits on DraftLol only when needed (auto-detect + manual override + persistent cache + retries + stop when draft completes)
// @match        https://draftlol.dawe.gg/*
// @match        https://draftlol.gg/*
// @match        https://www.draftlol.gg/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @downloadURL  https://raw.githubusercontent.com/Positive-/draftlol-portrait-fix/main/draftlol-portrait-fix.user.js
// @updateURL    https://raw.githubusercontent.com/Positive-/draftlol-portrait-fix/main/draftlol-portrait-fix.user.js
// ==/UserScript==

(() => {
  "use strict";

  // ------------------------------------------------------------
  // Constants / selectors (based on DraftLol HTML)
  // ------------------------------------------------------------
  const DRAFT_CONTAINER_SELECTOR = ".roomContainer";
  const PICK_SELECTOR = ".champImage[data-id]";
  const BAN_SELECTOR = ".banChamp[data-id]";
  const TARGET_SELECTOR = `${PICK_SELECTOR},${BAN_SELECTOR}`;
  const PLACEHOLDER_TOKEN = "rectangle.png";
  const FEEDBACK_LINE = "Feedback: Discord @PingSpam";

  // Defensive: fallback color used ONLY while the element is between backgrounds.
  const SAFE_FALLBACK_BG = "rgb(25, 29, 35)";

  // Modes
  const MODE_KEY = "dl_portrait_fix_mode";
  const Mode = Object.freeze({
    AUTO: "auto",
    FORCE_ON: "force_on",
    FORCE_OFF: "force_off",
  });

  // Badge state
  const BADGE_ID = "__draftlol_portrait_fix_badge__";
  const MIN_KEY = "dl_fix_minimized";
  const USER_TOGGLED_KEY = "dl_fix_user_toggled";
  const AUTO_MINIMIZE_MS = 30_000;

  // Persistent URL cache
  const URL_CACHE_KEY = "dl_splash_url_cache_v1";
  const MAX_CACHE_IDS = 600;

  // Performance
  const MAX_CONCURRENCY = 4;

  // Stop conditions
  const DRAFT_COMPLETE_STABLE_MS = 8_000;

  // Detector
  const PROBE_TIMEOUT_MS = 900;
  const PROBE_SAMPLE_LIMIT = 3;

  // Style injection
  const STYLE_ID = "__draftlol_portrait_fix_style__";

  // ------------------------------------------------------------
  // Small utilities
  // ------------------------------------------------------------
  const now = () => Date.now();
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => root.querySelectorAll(sel);

  const isFiniteNumber = (n) => Number.isFinite(n);
  const toInt = (v) => Number(v);
  const isValidChampId = (id) => isFiniteNumber(id) && id >= 0;

  function escapeHtml(s) {
    return String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function modeLabel(m) {
    if (m === Mode.FORCE_ON) return "FORCE ON";
    if (m === Mode.FORCE_OFF) return "FORCE OFF";
    return "AUTO";
  }

  function getMode() {
    return GM_getValue(MODE_KEY, Mode.AUTO);
  }

  function setMode(m) {
    GM_setValue(MODE_KEY, m);
  }

  function setSessionUserToggled() {
    userToggledThisSession = true;
    GM_setValue(USER_TOGGLED_KEY, true);
  }

  // ------------------------------------------------------------
  // Style injection
  // ------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;

    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      .dl-fix-loading {
        position: relative !important;
      }
      .dl-fix-loading::after {
        content: "";
        position: absolute;
        width: 14px;
        height: 14px;
        right: 6px;
        top: 6px;
        border-radius: 50%;
        border: 2px solid rgba(255,255,255,0.65);
        border-top-color: rgba(255,255,255,0);
        animation: dl-fix-spin 0.8s linear infinite;
        pointer-events: none;
        opacity: 0.85;
      }
      @keyframes dl-fix-spin {
        from { transform: rotate(0deg); }
        to   { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(s);
  }
  ensureStyle();

  // ------------------------------------------------------------
  // Badge UI
  // ------------------------------------------------------------
  const storedMin = GM_getValue(MIN_KEY, null);
  let minimized = storedMin === null ? false : Boolean(storedMin);
  let userToggledThisSession = GM_getValue(USER_TOGGLED_KEY, false);

  let autoMinTimer = null;

  let lastTitle = "DraftLol Portrait Fix";
  let lastLines = ["Initializing..."];
  let lastMiniStatus = "Checking";

  function ensureBadge() {
    let b = document.getElementById(BADGE_ID);
    if (b) return b;

    b = document.createElement("div");
    b.id = BADGE_ID;
    b.style.position = "fixed";
    b.style.top = "12px";
    b.style.right = "12px";
    b.style.zIndex = "2147483647";
    b.style.padding = "8px 10px";
    b.style.borderRadius = "10px";
    b.style.font = "12px/1.2 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif";
    b.style.color = "#fff";
    b.style.background = "rgba(0,0,0,0.75)";
    b.style.boxShadow = "0 6px 18px rgba(0,0,0,0.35)";
    b.style.userSelect = "none";
    b.style.pointerEvents = "auto";
    b.style.cursor = "pointer";
    b.style.maxWidth = "300px";
    b.style.whiteSpace = "normal";

    document.body.appendChild(b);

    b.addEventListener("click", () => {
      setSessionUserToggled();
      minimized = !minimized;
      GM_setValue(MIN_KEY, minimized);
      renderBadge(lastTitle, lastLines, lastMiniStatus);
    });

    return b;
  }

  const badge = ensureBadge();

  function renderBadge(title, lines, miniStatus) {
    lastTitle = title;
    lastLines = Array.isArray(lines) ? lines : [String(lines)];
    lastMiniStatus = miniStatus || lastMiniStatus;

    if (minimized) {
      badge.textContent = `DraftLol Portrait Fix (${lastMiniStatus || "Status"})`;
      badge.style.padding = "6px 8px";
      badge.style.maxWidth = "220px";
      return;
    }

    const escapedTitle = escapeHtml(title);
    const escapedLines = lastLines.map(escapeHtml);
    badge.innerHTML = "<strong>" + escapedTitle + "</strong><br>" + escapedLines.join("<br>");
    badge.style.padding = "8px 10px";
    badge.style.maxWidth = "300px";
  }

  function scheduleAutoMinimizeIfNotNeeded(isNotNeeded) {
    if (autoMinTimer) {
      clearTimeout(autoMinTimer);
      autoMinTimer = null;
    }
    if (!isNotNeeded) return;
    if (minimized) return;
    if (userToggledThisSession) return;

    autoMinTimer = setTimeout(() => {
      if (minimized) return;
      if (GM_getValue(USER_TOGGLED_KEY, false)) return;
      minimized = true;
      GM_setValue(MIN_KEY, true);
      renderBadge(lastTitle, lastLines, lastMiniStatus);
    }, AUTO_MINIMIZE_MS);
  }

  function forceExpandBadge() {
    minimized = false;
    GM_setValue(MIN_KEY, false);
  }

  function setBadgeStatus(statusLine, extraLines, miniStatus, opts) {
    const options = opts || {};
    if (options.expand) forceExpandBadge();

    const m = getMode();
    const lines = [statusLine, `Mode: ${modeLabel(m)}`, FEEDBACK_LINE];

    if (Array.isArray(extraLines) && extraLines.length) {
      // Insert extra lines after status line (keeps mode/feedback consistent).
      lines.splice(1, 0, ...extraLines);
    }

    renderBadge("DraftLol Portrait Fix", lines, miniStatus || "Status");
    scheduleAutoMinimizeIfNotNeeded(Boolean(options.autoMinimize));
  }

  function showActiveBanner() {
    setBadgeStatus("Status: Active", null, "Active", { expand: true, autoMinimize: false });
  }

  function showNotNeededBanner() {
    setBadgeStatus("Status: Not needed (portraits loading normally)", null, "OK", {
      expand: false,
      autoMinimize: true,
    });
  }

  function showWaitingBanner() {
    setBadgeStatus("Status: Waiting for picks/bans...", null, "Waiting", {
      expand: true,
      autoMinimize: false,
    });
  }

  // ------------------------------------------------------------
  // Tampermonkey menu commands
  // ------------------------------------------------------------
  GM_registerMenuCommand("DraftLol Portrait Fix: Set AUTO", () => {
    setMode(Mode.AUTO);
    setSessionUserToggled();
    needsFixThisSession = false;
    refreshDecision(true);
  });

  GM_registerMenuCommand("DraftLol Portrait Fix: FORCE ON", () => {
    setMode(Mode.FORCE_ON);
    setSessionUserToggled();
    needsFixThisSession = true;
    startFix("Status: Active");
  });

  GM_registerMenuCommand("DraftLol Portrait Fix: FORCE OFF", () => {
    setMode(Mode.FORCE_OFF);
    setSessionUserToggled();
    stopFix("Status: Disabled (manual override)");
  });

  // ------------------------------------------------------------
  // Persistent URL cache
  // ------------------------------------------------------------
  let persistentCache = GM_getValue(URL_CACHE_KEY, {});
  let cacheDirty = false;
  let cacheFlushTimer = null;

  function getCachedUrl(id) {
    return persistentCache[String(id)] || null;
  }

  function trimCacheIfNeeded() {
    const keys = Object.keys(persistentCache);
    if (keys.length <= MAX_CACHE_IDS) return;

    // Preserve existing behavior: drop "oldest" key by Object.keys order.
    delete persistentCache[keys[0]];
  }

  function setCachedUrl(id, url) {
    const k = String(id);
    if (persistentCache[k] === url) return;

    persistentCache[k] = url;
    cacheDirty = true;

    trimCacheIfNeeded();

    if (cacheFlushTimer) return;
    cacheFlushTimer = setTimeout(() => {
      cacheFlushTimer = null;
      if (!cacheDirty) return;
      GM_setValue(URL_CACHE_KEY, persistentCache);
      cacheDirty = false;
    }, 1000);
  }

  // ------------------------------------------------------------
  // CommunityDragon helpers
  // ------------------------------------------------------------
  const toRaw = (p) =>
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/" +
    p.replace(/^\/lol-game-data\/assets\//i, "").toLowerCase();

  async function fetchChampionJson(id) {
    const url =
      "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champions/" +
      id +
      ".json";

    const r = await fetch(url, { cache: "force-cache" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  async function resolveSplashUrl(id) {
    const persisted = getCachedUrl(id);
    if (persisted) return persisted;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const j = await fetchChampionJson(id);
        const splashPath =
          j && j.skins
            ? (j.skins.find((s) => s && s.isBase) || j.skins[0] || {}).splashPath
            : null;

        const finalUrl = splashPath ? toRaw(splashPath) : null;
        if (finalUrl) setCachedUrl(id, finalUrl);
        return finalUrl;
      } catch {
        // eslint-disable-next-line no-await-in-loop
        await sleep(250 * (attempt + 1));
      }
    }

    return null;
  }

  // ------------------------------------------------------------
  // Work queue
  // ------------------------------------------------------------
  const inflightIds = new Set();
  const taskQueue = [];
  let running = 0;

  function enqueue(fn) {
    taskQueue.push(fn);
    pump();
  }

  function pump() {
    while (running < MAX_CONCURRENCY && taskQueue.length > 0) {
      const fn = taskQueue.shift();
      running++;

      Promise.resolve()
        .then(fn)
        .catch(() => {})
        .finally(() => {
          running--;
          pump();
        });
    }
  }

  // ------------------------------------------------------------
  // Draft state + stop logic
  // ------------------------------------------------------------
  let roomObserver = null;
  let roomContainer = null;

  let expectedSlots = null;
  let draftCompleteSinceTs = null;

  function getRoomContainer() {
    return qs(DRAFT_CONTAINER_SELECTOR);
  }

  function computeExpectedSlots(container) {
    const total = qsa(TARGET_SELECTOR, container).length;
    return total > 0 ? total : null;
  }

  function countFilledSlots(container) {
    const nodes = qsa(TARGET_SELECTOR, container);
    let filled = 0;

    nodes.forEach((el) => {
      const id = toInt(el.dataset.id);
      if (isValidChampId(id)) filled++;
    });

    return { filled, total: nodes.length };
  }

  // ------------------------------------------------------------
  // Detection: placeholder + remote probe
  // ------------------------------------------------------------
  function extractCssUrl(bgImage) {
    if (!bgImage || bgImage === "none") return null;
    const m = bgImage.match(/^url\(["']?(.*?)["']?\)$/i);
    return m ? m[1] : null;
  }

  function getBackgroundUrl(el) {
    return extractCssUrl(getComputedStyle(el).backgroundImage);
  }

  function isPlaceholderOrEmpty(el) {
    const url = getBackgroundUrl(el);
    if (!url) return true;
    return url.includes(PLACEHOLDER_TOKEN);
  }

  function probeImageLoad(url, timeoutMs) {
    return new Promise((resolve) => {
      let done = false;
      const img = new Image();

      const finish = (ok) => {
        if (done) return;
        done = true;
        img.onload = null;
        img.onerror = null;
        resolve(ok);
      };

      const t = setTimeout(() => finish(false), timeoutMs);

      img.onload = () => {
        clearTimeout(t);
        finish(true);
      };
      img.onerror = () => {
        clearTimeout(t);
        finish(false);
      };

      img.src = url;
    });
  }

  async function detectBrokenPortraits(container) {
    const filled = [];
    qsa(TARGET_SELECTOR, container).forEach((el) => {
      const id = toInt(el.dataset.id);
      if (!isValidChampId(id)) return;
      filled.push(el);
    });

    if (filled.length === 0) return false;

    // First pass: local placeholder check
    for (const el of filled) {
      if (isPlaceholderOrEmpty(el)) return true;
    }

    // Second pass: probe a few remote images
    const sample = filled.slice(0, PROBE_SAMPLE_LIMIT);
    for (const el of sample) {
      const url = getBackgroundUrl(el);
      if (!url) return true;
      if (url.includes("raw.communitydragon.org")) continue;

      // eslint-disable-next-line no-await-in-loop
      const ok = await probeImageLoad(url, PROBE_TIMEOUT_MS);
      if (!ok) return true;
    }

    return false;
  }

  // ------------------------------------------------------------
  // Apply logic (picks apply on wrapper)
  // ------------------------------------------------------------
  let needsFixThisSession = false;

  function getApplyTarget(el) {
    if (el.classList.contains("champImage")) {
      return el.closest(".champImageWrapper") || el;
    }
    return el;
  }

  function setBackground(target, url) {
    if (!target.style.backgroundColor) {
      target.style.backgroundColor = SAFE_FALLBACK_BG;
    }
    target.style.backgroundImage = `url("${url}")`;
    target.style.backgroundSize = "cover";
    target.style.backgroundRepeat = "no-repeat";
    target.style.backgroundPosition = "center";
  }

  function clearPlaceholderOnSource(el) {
    el.style.backgroundImage = "none";
  }

  function applyPortrait(el, url) {
    if (!url) return;

    const target = getApplyTarget(el);
    if (el.dataset.applied === url) return;

    setBackground(target, url);

    if (el.classList.contains("champImage")) {
      clearPlaceholderOnSource(el);
    }

    el.dataset.applied = url;

    needsFixThisSession = true;
    showActiveBanner();
  }

  // ------------------------------------------------------------
  // Fix runner
  // ------------------------------------------------------------
  function disconnectRoomObserver() {
    if (roomObserver) {
      roomObserver.disconnect();
      roomObserver = null;
    }
    roomContainer = null;
    expectedSlots = null;
    draftCompleteSinceTs = null;
  }

  function stopFix(reasonLine) {
    disconnectRoomObserver();
    setBadgeStatus(reasonLine, null, "Disabled", { expand: false, autoMinimize: false });
  }

  function setLoading(el, on) {
    const target = getApplyTarget(el);
    if (on) target.classList.add("dl-fix-loading");
    else target.classList.remove("dl-fix-loading");
  }

  function shouldWorkForElement() {
    const mode = getMode();
    return mode === Mode.FORCE_ON || (mode === Mode.AUTO && needsFixThisSession);
  }

  function handleSlotUpdate(el) {
    const id = toInt(el.dataset.id);
    if (!isValidChampId(id)) return;

    if (!shouldWorkForElement()) return;

    if (inflightIds.has(id)) return;
    inflightIds.add(id);

    setLoading(el, true);

    enqueue(async () => {
      try {
        const url = await resolveSplashUrl(id);
        if (url) applyPortrait(el, url);
      } finally {
        setLoading(el, false);
        inflightIds.delete(id);
      }
    });
  }

  function processAllFilled(container) {
    qsa(TARGET_SELECTOR, container).forEach((el) => {
      const id = toInt(el.dataset.id);
      if (!isValidChampId(id)) return;
      handleSlotUpdate(el);
    });
  }

  function checkDraftComplete() {
    if (!roomContainer) return;

    const info = countFilledSlots(roomContainer);
    if (!info.total) return;

    const expected = expectedSlots || info.total;
    if (info.filled >= expected) {
      if (draftCompleteSinceTs == null) draftCompleteSinceTs = now();

      const stableMs = now() - draftCompleteSinceTs;
      if (stableMs >= DRAFT_COMPLETE_STABLE_MS) {
        stopFix("Status: Stopped (draft complete)");
      }
    } else {
      draftCompleteSinceTs = null;
    }
  }

  function attachToRoom(container) {
    if (roomContainer === container && roomObserver) return;

    disconnectRoomObserver();
    roomContainer = container;
    expectedSlots = computeExpectedSlots(container);

    roomObserver = new MutationObserver((mutations) => {
      if (!getRoomContainer()) {
        stopFix("Status: Stopped (draft ended)");
        return;
      }

      for (const m of mutations) {
        if (m.type === "attributes" && m.attributeName === "data-id") {
          const el = m.target;
          if (el instanceof Element && el.matches(TARGET_SELECTOR)) {
            handleSlotUpdate(el);
          }
          continue;
        }

        if (m.type === "childList") {
          for (const n of m.addedNodes) {
            if (!(n instanceof Element)) continue;

            if (n.matches && n.matches(TARGET_SELECTOR)) {
              handleSlotUpdate(n);
            }

            if (n.querySelectorAll) {
              n.querySelectorAll(TARGET_SELECTOR).forEach((el) => handleSlotUpdate(el));
            }
          }
        }
      }

      checkDraftComplete();
    });

    roomObserver.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-id"],
    });
  }

  function startFix(statusLine) {
    forceExpandBadge();

    const container = getRoomContainer();
    if (!container) {
      stopFix("Status: Waiting for draft screen...");
      return;
    }

    attachToRoom(container);
    expectedSlots = expectedSlots ?? computeExpectedSlots(container);

    setBadgeStatus(statusLine, null, "Active", { expand: false, autoMinimize: false });
    processAllFilled(container);
  }

  // ------------------------------------------------------------
  // Decision logic
  // ------------------------------------------------------------
  let decisionInFlight = false;

  async function refreshDecision(force) {
    const doForce = Boolean(force);
    if (decisionInFlight && !doForce) return;

    decisionInFlight = true;
    try {
      const mode = getMode();
      const container = getRoomContainer();

      if (!container) {
        disconnectRoomObserver();
        setBadgeStatus("Status: Waiting for draft screen...", null, "Waiting", {
          expand: false,
          autoMinimize: false,
        });
        return;
      }

      attachToRoom(container);

      if (mode === Mode.FORCE_OFF) {
        needsFixThisSession = false;
        stopFix("Status: Disabled (manual override)");
        return;
      }

      if (mode === Mode.FORCE_ON) {
        needsFixThisSession = true;
        startFix("Status: Active");
        return;
      }

      // AUTO
      const filledInfo = countFilledSlots(container);

      if (needsFixThisSession) {
        startFix("Status: Active");
        return;
      }

      if (filledInfo.filled === 0) {
        showWaitingBanner();
        return;
      }

      const broken = await detectBrokenPortraits(container);
      if (broken) {
        needsFixThisSession = true;
        startFix("Status: Active");
        return;
      }

      showNotNeededBanner();
    } finally {
      decisionInFlight = false;
    }
  }

  // ------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------
  void refreshDecision(true);

  const recheckInterval = setInterval(() => {
    if (getMode() !== Mode.AUTO) return;
    if (!getRoomContainer()) return;
    void refreshDecision(false);
  }, 30_000);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refreshDecision(false);
  });

  window.addEventListener("beforeunload", () => {
    clearInterval(recheckInterval);
    disconnectRoomObserver();
  });

  // ------------------------------------------------------------
  // Debug helpers
  // ------------------------------------------------------------
  window.__draftlolPortraitFix = {
    stop: () => stopFix("Status: Stopped"),
    setAuto: () => {
      setMode(Mode.AUTO);
      needsFixThisSession = false;
      void refreshDecision(true);
    },
    setForceOn: () => {
      setMode(Mode.FORCE_ON);
      needsFixThisSession = true;
      startFix("Status: Active");
    },
    setForceOff: () => {
      setMode(Mode.FORCE_OFF);
      needsFixThisSession = false;
      stopFix("Status: Disabled (manual override)");
    },
  };
})();

