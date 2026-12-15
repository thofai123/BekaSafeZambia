// The fixed dark colours of the sign-in screens, splash and after-login cover. These are the
// exact values Login.jsx always used and the manifest's theme colour; nothing new.
export const AUTH = {
  accent: "#E84B1D",
  accent2: "#c43a10",
  bg: "#1a0500",
  bgMid: "#3d0f00",
  splash: "#140f09", // manifest background_color and theme-color
};

export const AUTH_BG = `linear-gradient(160deg, ${AUTH.bg}, ${AUTH.bgMid}, ${AUTH.bg})`;
export const AUTH_HEADER = `linear-gradient(135deg, ${AUTH.accent2} 0%, ${AUTH.accent} 100%)`;
export const AUTH_BUTTON = `linear-gradient(135deg, ${AUTH.accent}, ${AUTH.accent2})`;
export const AUTH_GLOW = "0 8px 24px rgba(232,75,29,0.4)";

// State colours on the dark sign-in surfaces. Exact values of existing tokens, written as RGB so
// framer-motion can animate between them (it cannot animate hsl(var(--token))):
//   success  = --success hsl(160 60% 42%)   warning = --warning hsl(35 90% 55%)
//   error    = #ff7a5c, the error text colour Register.jsx already uses
export const STATE_RGB = {
  accent: "232,75,29",   // AUTH.accent
  accent2: "196,58,16",  // AUTH.accent2
  success: "43,171,129",
  warning: "244,157,37",
  error: "255,122,92",
};
export const rgba = (rgb, a) => `rgba(${rgb},${a})`;
export const AUTH_ERROR = "#ff7a5c";
