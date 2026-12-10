/**
 * Quick exit — used in trauma-informed apps so a survivor can leave instantly
 * if someone walks in. Replaces history & redirects to a neutral site.
 */
export function quickExit() {
  try {
    // Clear temporary tab state. Navigation does not clear browser history.
    sessionStorage.clear();
  } catch {}
  // Conceal the current view immediately, even while the neutral page is loading.
  document.documentElement.style.visibility = "hidden";
  window.location.replace("https://www.google.com/search?q=weather");
}