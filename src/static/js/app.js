// Resonance Client application helper, Mobile Navigation, User Preferences & Searchable Pickers
(function () {
  // Shared debounced helper to persist user-level preferences to SQLite via /api/preferences
  let pendingPatch = {};
  let saveTimer = null;

  window.saveUserPreferences = function saveUserPreferences(patch) {
    if (!patch || typeof patch !== "object") return;
    if (document.body?.dataset?.authenticated !== "1") return;
    Object.assign(pendingPatch, patch);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const payload = pendingPatch;
      pendingPatch = {};
      fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(() => {});
    }, 200);
  };
})();

document.addEventListener("DOMContentLoaded", () => {
  const isAuthenticated = document.body?.dataset?.authenticated === "1";

  // 0. Theme switcher (Oscuro -> OLED -> Claro)
  const THEMES = ["dark", "oled", "light"];
  const THEME_LABELS = {
    dark: "🌙 Oscuro",
    oled: "⬛ OLED",
    light: "☀️ Claro"
  };
  const THEME_COLORS = {
    dark: "#090d16",
    oled: "#000000",
    light: "#f8fafc"
  };

  function applyTheme(theme, persist) {
    const valid = THEMES.includes(theme) ? theme : "dark";
    document.documentElement.dataset.theme = valid;
    document.documentElement.style.colorScheme = valid === "light" ? "light" : "dark";
    try {
      localStorage.setItem("resonance.theme", valid);
    } catch (_) {}
    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) metaTheme.content = THEME_COLORS[valid];
    document.querySelectorAll("[data-theme-label]").forEach((el) => {
      el.textContent = THEME_LABELS[valid];
    });
    if (persist) {
      window.saveUserPreferences?.({ theme: valid });
    }
  }

  // Authenticated users load theme from server SSR data-theme; guests fall back to localStorage
  let initialTheme = document.documentElement.dataset.theme || "dark";
  if (!isAuthenticated) {
    try {
      const stored = localStorage.getItem("resonance.theme");
      if (THEMES.includes(stored)) initialTheme = stored;
    } catch (_) {}
  }
  applyTheme(initialTheme, false);

  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const current = document.documentElement.dataset.theme || "dark";
      const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
      applyTheme(next, true);
    });
  });

  // 0b. Desktop Left Sidebar collapse / expand (persisted at user level)
  const SIDEBAR_KEY = "resonance.sidebarCollapsed";
  const collapseBtn = document.getElementById("sidebar-collapse-btn");
  const expandBtn = document.getElementById("sidebar-expand-btn");

  function setSidebarCollapsed(collapsed) {
    document.documentElement.classList.toggle("sidebar-collapsed", collapsed);
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch (_) {}
    window.saveUserPreferences?.({ sidebar_collapsed: collapsed ? 1 : 0 });
  }

  collapseBtn?.addEventListener("click", () => setSidebarCollapsed(true));
  expandBtn?.addEventListener("click", () => setSidebarCollapsed(false));

  // 1. Highlight active route in Sidebar, Drawer, and Mobile Bottom Nav
  const currentPath = window.location.pathname;
  document.querySelectorAll(".nav-link, .bottom-nav-link").forEach((link) => {
    const href = link.getAttribute("href");
    if (!href) return;
    const isActive =
      href === "/"
        ? currentPath === "/"
        : currentPath === href || currentPath.startsWith(href + "/");
    if (isActive) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
  });

  // 2. Accent-insensitive live filter for large <select> song pickers
  const normalizeText = (str) =>
    (str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  document.querySelectorAll("input[data-filter-select]").forEach((input) => {
    const selectId = input.dataset.filterSelect;
    const countId = input.dataset.filterCount;
    const select = document.getElementById(selectId);
    if (!select) return;

    const countEl = countId ? document.getElementById(countId) : null;
    const allOptions = Array.from(select.options).map((opt) => ({
      value: opt.value,
      text: opt.text,
      normalized: normalizeText(opt.text),
      isPlaceholder: opt.value === ""
    }));
    const totalSongs = allOptions.filter((o) => !o.isPlaceholder).length;

    function applyFilter() {
      const query = normalizeText(input.value.trim());
      const prevValue = select.value;
      select.innerHTML = "";

      if (!query) {
        allOptions.forEach((o) => {
          const opt = document.createElement("option");
          opt.value = o.value;
          opt.textContent = o.text;
          if (o.value === prevValue) opt.selected = true;
          select.appendChild(opt);
        });
        if (countEl) {
          countEl.textContent = `${totalSongs} canciones disponibles`;
        }
        return;
      }

      const matches = allOptions.filter(
        (o) => !o.isPlaceholder && o.normalized.includes(query)
      );

      if (matches.length === 0) {
        const emptyOpt = document.createElement("option");
        emptyOpt.value = "";
        emptyOpt.textContent = `Sin coincidencias para "${input.value.trim()}"`;
        emptyOpt.disabled = true;
        emptyOpt.selected = true;
        select.appendChild(emptyOpt);
      } else {
        matches.forEach((o, idx) => {
          const opt = document.createElement("option");
          opt.value = o.value;
          opt.textContent = o.text;
          if (o.value === prevValue || (idx === 0 && !matches.some((m) => m.value === prevValue))) {
            opt.selected = true;
          }
          select.appendChild(opt);
        });
      }

      if (countEl) {
        countEl.textContent = `Mostrando ${matches.length} de ${totalSongs} canciones`;
      }
    }

    input.addEventListener("input", applyFilter);
    input.addEventListener("search", applyFilter);
  });

  // 2b. ChordPro Editor quick-insert directive chips
  document.querySelectorAll("[data-insert-snippet]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.insertTarget;
      const snippet = btn.dataset.insertSnippet || "";
      const textarea = document.getElementById(targetId);
      if (!textarea) return;

      const start = textarea.selectionStart ?? textarea.value.length;
      const end = textarea.selectionEnd ?? textarea.value.length;
      const prefix = start > 0 && textarea.value[start - 1] !== "\n" && snippet.startsWith("{") ? "\n" : "";
      const suffix = snippet.startsWith("{") ? "\n" : "";
      const toInsert = prefix + snippet + suffix;

      textarea.value = textarea.value.slice(0, start) + toInsert + textarea.value.slice(end);
      // Place cursor right before closing "}" if it's a comment/directive ending with ": }" or "| }"
      const cursorPos = snippet.endsWith(" }")
        ? start + prefix.length + snippet.length - 1
        : start + toInsert.length;
      textarea.focus();
      textarea.setSelectionRange(cursorPos, cursorPos);
      textarea.dispatchEvent(new Event("keyup", { bubbles: true }));
    });
  });

  // 3. Mobile Navigation Drawer
  const drawer = document.getElementById("mobile-drawer");
  const openBtn = document.getElementById("drawer-open");
  const closeBtn = document.getElementById("drawer-close");
  const appShell = document.querySelector(".app-container");

  if (!drawer || !openBtn || !appShell) return;

  const scroller = drawer.querySelector(".Drawer-scroller");
  const sheet = drawer.querySelector(".Drawer-sheet");
  if (!scroller || !sheet) return;

  let isDrawerOpen = false;

  // Fallback for browsers without scroll-driven animations (e.g., Firefox)
  if (!CSS.supports("animation-timeline: scroll()")) {
    scroller.addEventListener("scroll", () => {
      const sheetWidth = sheet.offsetWidth || 1;
      const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / sheetWidth));
      drawer.style.setProperty("--drawer-backdrop", String(ratio));
    });
  }

  async function openDrawer() {
    if (typeof drawer.showPopover === "function" && !drawer.matches(":popover-open")) {
      drawer.showPopover();
    }

    if (!CSS.supports("scroll-initial-target", "nearest")) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" });
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
    }

    scroller.scrollTo({ left: 0, behavior: "auto" });
  }

  function closeDrawer() {
    if (!isDrawerOpen && (typeof drawer.matches !== "function" || !drawer.matches(":popover-open"))) {
      return;
    }
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
  }

  function onDrawerOpened() {
    isDrawerOpen = true;
    appShell.inert = true;
    openBtn.setAttribute("aria-expanded", "true");
    sheet.focus({ preventScroll: true });
  }

  function onDrawerClosed() {
    const wasOpen = isDrawerOpen;
    isDrawerOpen = false;
    if (typeof drawer.hidePopover === "function" && drawer.matches(":popover-open")) {
      drawer.hidePopover();
    }
    appShell.inert = false;
    openBtn.setAttribute("aria-expanded", "false");
    if (wasOpen) {
      openBtn.focus({ preventScroll: true });
    }
  }

  const visibleThreshold = 1 / Math.max(window.innerWidth, 320);

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      if (entry.intersectionRatio < visibleThreshold) {
        onDrawerClosed();
      } else if (entry.intersectionRatio >= 0.99) {
        onDrawerOpened();
      }
    },
    { root: drawer, threshold: [visibleThreshold, 0.99] }
  );

  observer.observe(sheet);

  openBtn.addEventListener("click", openDrawer);
  if (closeBtn) {
    closeBtn.addEventListener("click", closeDrawer);
  }

  // Light-dismiss when tapping outside the drawer sheet
  drawer.addEventListener("click", (event) => {
    if (!sheet.contains(event.target)) {
      closeDrawer();
    }
  });

  // Escape key closes drawer
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isDrawerOpen) {
      closeDrawer();
    }
  });

  // Close drawer automatically if resized to desktop breakpoint
  const desktopMq = window.matchMedia("(min-width: 1024px)");
  desktopMq.addEventListener("change", (e) => {
    if (e.matches && isDrawerOpen) {
      onDrawerClosed();
    }
  });
});
