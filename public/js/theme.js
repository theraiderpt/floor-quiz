"use strict";

/* Loaded synchronously in <head> on every page, before the stylesheet's
   default (light) theme can paint, so a visitor who has already chosen
   dark doesn't see a flash of light first. The click handler waits for
   DOMContentLoaded since the toggle button itself hasn't parsed yet at
   this point in <head>. */
(function () {
  const KEY = "fq-theme";
  const THEMES = ["light", "dark", "xmas"];

  // Only a known stored theme opts out: everyone with nothing stored (or an
  // unknown value) gets the light default.
  function storedTheme() {
    try {
      const saved = localStorage.getItem(KEY);
      return THEMES.includes(saved) ? saved : "light";
    } catch { return "light"; }
  }

  function syncIcon(theme) {
    const btn = document.getElementById("themeToggle");
    if (!btn) return;
    const sun = btn.querySelector(".ic-sun");
    const moon = btn.querySelector(".ic-moon");
    const xmas = btn.querySelector(".ic-xmas");
    // The icon shows the next theme in the cycle (light -> dark -> xmas -> light).
    // SVG elements have no .hidden property, so toggle the attribute directly.
    if (moon) moon.toggleAttribute("hidden", theme !== "light");
    if (xmas) xmas.toggleAttribute("hidden", theme !== "dark");
    if (sun) sun.toggleAttribute("hidden", theme !== "xmas");
  }

  function syncSnow(theme) {
    if (!document.body) return;
    const existing = document.getElementById("xmasSnow");
    if (theme !== "xmas") {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const layer = document.createElement("div");
    layer.id = "xmasSnow";
    layer.className = "xmas-snow";
    layer.setAttribute("aria-hidden", "true");
    // Deterministic distribution so flakes spread evenly without clustering.
    const count = 24;
    for (let i = 0; i < count; i++) {
      const flake = document.createElement("span");
      flake.className = "xmas-flake";
      const size = 4 + (i % 4) * 2;
      const dur = 9 + ((i * 7) % 10);
      flake.style.left = ((i * 37 + 11) % 98) + "%";
      flake.style.width = size + "px";
      flake.style.height = size + "px";
      flake.style.opacity = String(0.28 + (i % 4) * 0.14);
      flake.style.animationDuration = dur + "s";
      flake.style.animationDelay = (-((i * 1.37) % dur)).toFixed(2) + "s";
      layer.appendChild(flake);
    }
    document.body.prepend(layer);
  }

  // Matches --bg in app.css, so the mobile browser chrome blends into the page.
  const GROUND = { light: "#dff1ff", dark: "#10223f", xmas: "#0f2d22" };

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    syncIcon(theme);
    syncSnow(theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = GROUND[theme] || GROUND.light;
  }

  // persist defaults to false so a page can impose a theme (the per-quiz
  // projector setting) without overwriting the visitor's own saved choice.
  function set(theme, opts) {
    const t = THEMES.includes(theme) ? theme : "light";
    if (opts && opts.persist) {
      try { localStorage.setItem(KEY, t); } catch { /* private browsing, etc: theme just won't stick */ }
    }
    apply(t);
  }

  // restore() puts back the visitor's own choice after a page imposed one.
  window.FQTheme = { set, restore: () => apply(storedTheme()) };

  apply(storedTheme());

  document.addEventListener("DOMContentLoaded", () => {
    const cur = document.documentElement.dataset.theme;
    syncIcon(cur);
    syncSnow(cur);
    const btn = document.getElementById("themeToggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const active = document.documentElement.dataset.theme;
      const next = THEMES[(THEMES.indexOf(active) + 1) % THEMES.length];
      set(next, { persist: true });
    });
  });
})();
