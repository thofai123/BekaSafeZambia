// Runs before the page is first painted (blocking script in <head>). It decides whether this
// page load starts with the splash or with the after-login cover, and if so paints the
// background dark straight away so nobody sees a white flash. Light-theme visits that show
// neither are left untouched.
//
// It lives in its own file rather than inline so it keeps working when the site's
// Content-Security-Policy only allows scripts from this site (script-src 'self').
// React reads the decision from window.__BEKA_BOOT__ (see src/lib/boot.js).
(function () {
  var boot = { splash: null, cover: false };
  try {
    var ss = window.sessionStorage;
    var path = location.pathname;
    var nav = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || {};
    var state = ss.getItem("beka_splash");
    if (ss.getItem("beka_fresh_login")) {
      boot.cover = true;
    } else if (!state) {
      // First page of this browser session. The splash plays here unless this page is excluded
      // or is a reload; either way it never plays later in the session.
      var excluded = /^\/console/.test(path) || /^\/beka\/(live|reset-password|register|forgot-password)/.test(path);
      if (!excluded && nav.type !== "reload") boot.splash = "play";
      ss.setItem("beka_splash", boot.splash ? "playing:" + Date.now() : "skipped");
    } else if (state.indexOf("playing:") === 0 && /^\/beka\/login/.test(path) && Date.now() - Number(state.slice(8)) < 4000) {
      // The splash was cut short by the redirect to the login page: carry on here.
      boot.splash = "continue";
    }
  } catch (e) {
    // No sessionStorage (some private modes): no splash and no cover, the app works as before.
  }
  window.__BEKA_BOOT__ = boot;
  if (boot.splash || boot.cover) {
    var style = document.createElement("style");
    style.id = "beka-boot-style";
    style.textContent = "html,body{background:" + (boot.cover ? "#1a0500" : "#140f09") + " !important}";
    document.head.appendChild(style);
  }
})();
