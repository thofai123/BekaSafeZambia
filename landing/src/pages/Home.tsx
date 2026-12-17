import { useEffect, useState } from "react";

// Line icons (24px grid, stroke drawn by CSS).
const I = {
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  build: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  hold: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/>',
  nav: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  eyeoff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M2 2l20 20"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  down: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
const svg = (d: string, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const PAGE_CSS = String.raw`
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{
  --deep:#fff2ec;--dark:#fbe1d4;
  --red:#c0390f;--red-mid:#d4450f;--red-bright:#ff5520;
  --amber:#f5893a;--amber-bright:#ffaa44;--green:#2eb87a;--green-bright:#3dd68c;--blue:#3b82f6;
  --text:#2a0a04;--muted:#7a4a3e;--dim:#a8786a;
  --line:rgba(192,57,15,0.12);--card:rgba(255,255,255,0.62);
  --ff:'Poppins',system-ui,sans-serif;
  --ease:cubic-bezier(.23,1,.32,1);
}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{background:linear-gradient(180deg,#fff2ec 0%,#ffe2d3 55%,#ffd0b8 100%);background-attachment:fixed;color:var(--text);font-family:var(--ff);line-height:1.6;overflow-x:hidden;-webkit-font-smoothing:antialiased}
a{color:inherit}
:focus-visible{outline:2px solid var(--red);outline-offset:3px;border-radius:6px}
.ic{width:22px;height:22px;flex:0 0 auto}
.wrap{max-width:1120px;margin:0 auto}
.sec{padding:7.5rem 1.5rem;scroll-margin-top:4rem}
.kicker{font-size:0.75rem;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:var(--red);margin-bottom:0.9rem}
h1,h2,h3{font-family:var(--ff);color:var(--text);text-wrap:balance}
h2{font-size:clamp(2rem,4.4vw,3.1rem);font-weight:700;line-height:1.08;letter-spacing:-0.03em;margin-bottom:1rem}
h3{font-size:1.08rem;font-weight:600;letter-spacing:-0.01em;line-height:1.3}
.lead{font-size:1.06rem;color:var(--muted);max-width:36rem;text-wrap:pretty}
.head{margin-bottom:3.2rem}
.head.center{text-align:center}
.head.center .lead{margin:0 auto}

/* NAV: a translucent floating bar; content scrolls under it */
nav{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100;width:min(1120px,calc(100% - 24px));height:58px;
  display:flex;align-items:center;gap:1.5rem;padding:0 8px 0 20px;
  background:rgba(255,242,236,0.72);backdrop-filter:blur(20px) saturate(1.6);-webkit-backdrop-filter:blur(20px) saturate(1.6);
  border:1px solid rgba(255,255,255,0.6);border-radius:20px;
  box-shadow:0 0 0 1px var(--line),0 8px 30px -12px rgba(192,57,15,0.3);transition:box-shadow 0.3s ease}
nav.scrolled{box-shadow:0 0 0 1px var(--line),0 12px 36px -10px rgba(192,57,15,0.38)}
.logo{font-size:1.3rem;font-weight:800;letter-spacing:0.04em;text-decoration:none;margin-right:auto}
.logo span{color:var(--red-bright)}
nav ul{list-style:none;display:flex;gap:1.9rem}
nav ul a{color:var(--muted);text-decoration:none;font-size:0.88rem;font-weight:500;transition:color 0.2s ease}
nav ul a:hover{color:var(--text)}
/* BUTTONS */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:0.55rem;height:52px;padding:0 1.6rem;border-radius:16px;
  font:inherit;font-size:1rem;font-weight:600;text-decoration:none;cursor:pointer;border:0;white-space:nowrap;
  transition:transform 160ms var(--ease),background-color 0.2s ease,box-shadow 0.2s ease}
.btn .ic{width:19px;height:19px}
.btn:active{transform:scale(0.97)}
.btn-primary{background:var(--red);color:#fff;box-shadow:0 10px 24px -10px rgba(192,57,15,0.75),inset 0 1px 0 rgba(255,255,255,0.18)}
.btn-ghost{background:rgba(255,255,255,0.6);color:var(--text);box-shadow:0 0 0 1px var(--line)}
.btn-sm{height:42px;padding:0 1.1rem;border-radius:12px;font-size:0.9rem}
@media(hover:hover) and (pointer:fine){
  .btn-primary:hover{background:var(--red-mid);box-shadow:0 14px 30px -10px rgba(192,57,15,0.8),inset 0 1px 0 rgba(255,255,255,0.18)}
  .btn-ghost:hover{background:rgba(255,255,255,0.9)}
}

/* HERO */
.hero{padding:8.5rem 1.5rem 4.5rem}
.hero-grid{max-width:1120px;margin:0 auto;display:grid;grid-template-columns:1.05fr 1fr;gap:3rem;align-items:center}
h1{font-size:clamp(2.7rem,5.6vw,4.6rem);font-weight:700;line-height:1.02;letter-spacing:-0.035em;margin-bottom:1.3rem}
h1 em{white-space:nowrap;font-style:normal;background:linear-gradient(90deg,var(--red-bright),var(--amber));-webkit-background-clip:text;background-clip:text;color:transparent}
.hero-sub{font-size:1.12rem;color:var(--muted);max-width:32rem;margin-bottom:2rem;text-wrap:pretty}
.cta-row{display:flex;gap:0.75rem;flex-wrap:wrap}
.get-app-alt{margin-top:0.9rem;font-size:0.86rem;color:var(--muted);max-width:30rem}
.get-app-alt[hidden]{display:none}
.get-app-alt a{color:var(--red);font-weight:600;text-underline-offset:2px}
.trust{display:flex;flex-wrap:wrap;gap:0.5rem 1.4rem;margin-top:2rem;font-size:0.86rem;color:var(--muted);list-style:none}
.trust li{display:flex;align-items:center;gap:6px}
.trust .ic{width:16px;height:16px;color:var(--green)}

/* DEMO: a phone running the real HELP flow, one 10s CSS loop */
.demo{display:flex;align-items:center;justify-content:center;gap:2rem;--pf:15px}
.phone{position:relative;font-size:var(--pf);width:18em;height:37.5em;flex:0 0 auto;border-radius:3em;padding:0.55em;background:#2a0a04;
  box-shadow:inset 0 0 0 0.12em rgba(255,255,255,0.18),0 50px 80px -30px rgba(120,30,8,0.55),0 20px 40px -20px rgba(120,30,8,0.4)}
.scr{position:relative;height:100%;border-radius:2.5em;overflow:hidden;background:#FFF4EA;color:#2B1608;display:flex;flex-direction:column}
.sb{display:flex;justify-content:space-between;align-items:center;padding:0.75em 1.5em 0;font-size:0.72em;font-weight:600;height:2.6em}
.island{position:absolute;top:0.6em;left:50%;transform:translateX(-50%);width:5.6em;height:1.6em;border-radius:1em;background:#2a0a04}
.sb-r{display:flex;gap:0.3em;align-items:center}
.sb-r i{display:block;width:0.32em;background:#2B1608;border-radius:1px}
.ph-top{display:flex;justify-content:flex-end;padding:0.5em 1em 0}
.ph-qx{display:flex;align-items:center;gap:0.3em;height:2.2em;padding:0 0.85em;border-radius:1.1em;background:#FFDDC4;color:#86594A;font-size:0.74em;font-weight:600}
.ph-qx .ic{width:1em;height:1em}
.ph-tag{text-align:center;margin-top:0.3em}
.ph-tag b{display:block;color:#E15519;font-size:1em;font-weight:600}
.ph-tag small{display:block;color:#86594A;font-size:0.64em;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;margin-top:0.15em}
.ph-mid{flex:1;display:grid;place-items:center;position:relative}
.ph-breathe{position:absolute;width:13.4em;height:13.4em;border-radius:50%;background:radial-gradient(closest-side,rgba(225,85,25,0.22),rgba(225,85,25,0))}
.ph-help{position:relative;width:10.6em;height:10.6em;border-radius:50%;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:radial-gradient(circle at 38% 32%,#fb923c 0%,#ea580c 80%);box-shadow:0 0.6em 1.6em -0.2em rgba(225,85,25,0.55);animation:d-press 10s linear infinite}
.ph-fill{position:absolute;left:0;right:0;bottom:0;height:100%;background:rgba(0,0,0,0.2);transform:scaleY(0);transform-origin:bottom;animation:d-fill 10s linear infinite}
.ph-help small{position:relative;color:rgba(26,15,8,0.7);font-size:0.62em;font-weight:700;letter-spacing:0.16em}
.ph-help strong{position:relative;color:#1A0F08;font-size:2.8em;font-weight:800;letter-spacing:-0.02em;line-height:1.05}
.ph-touch{position:absolute;width:3.4em;height:3.4em;border-radius:50%;background:rgba(255,255,255,0.35);box-shadow:0 0 0 0.15em rgba(255,255,255,0.55);top:calc(50% - 1.7em);left:calc(50% - 1.7em);opacity:0;animation:d-touch 10s linear infinite}
.ph-bot{padding:0 1.1em 0.6em}
.ph-alert{display:flex;align-items:center;gap:0.6em;background:#FFE9D8;border-radius:1em;padding:0.55em 0.5em 0.55em 0.9em;font-size:0.78em;font-weight:500;margin-bottom:0.7em;opacity:0;transform:translateY(0.5em);animation:d-alert 10s linear infinite}
.ph-alert i{width:0.6em;height:0.6em;border-radius:50%;background:#1F8F63}
.ph-alert span{flex:1}
.ph-alert b{background:#FFDDC4;color:#E15519;border-radius:1em;padding:0.4em 0.8em;font-weight:600}
.ph-row{display:flex;align-items:center;justify-content:space-between;margin-bottom:0.7em}
.ph-row b{display:block;font-size:0.82em;font-weight:600}
.ph-row small{display:block;font-size:0.62em;color:#86594A}
.ph-sw{width:2.6em;height:1.55em;border-radius:1em;background:#F6D3B8;position:relative;flex:0 0 auto}
.ph-sw::after{content:"";position:absolute;top:0.2em;left:0.2em;width:1.15em;height:1.15em;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,0.2)}
.ph-tiles{display:grid;grid-template-columns:1fr 1fr;gap:0.55em}
.ph-tiles span{display:flex;align-items:center;justify-content:center;gap:0.4em;height:3em;border-radius:1em;background:#FFE9D8;font-size:0.78em;font-weight:600}
.ph-tiles .ic{width:1.2em;height:1.2em;color:#E15519}
.ph-tabs{display:flex;justify-content:space-around;padding:0.6em 0.6em 1.1em;border-top:1px solid #F6D3B8;background:#FFF4EA}
.ph-tabs span{display:flex;flex-direction:column;align-items:center;gap:0.2em;font-size:0.56em;font-weight:600;color:#86594A}
.ph-tabs span:first-child{color:#E15519}
.ph-tabs .ic{width:1.9em;height:1.9em}
.ph-count{position:absolute;inset:0;background:#FFF4EA;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 1.4em;text-align:center;opacity:0;animation:d-count 10s linear infinite}
.ph-count p{color:#86594A;font-size:0.88em}
.ph-num{display:grid;margin:0.1em 0}
.ph-num span{grid-area:1/1;font-size:6.4em;font-weight:800;color:#E15519;line-height:1.08;opacity:0}
.ph-num .n3{animation:d-n3 10s linear infinite}
.ph-num .n2{animation:d-n2 10s linear infinite}
.ph-num .n1{animation:d-n1 10s linear infinite}
.ph-count small{display:block;color:#86594A;font-size:0.78em;margin:0.3em 0 1.6em}
.ph-cancel{width:100%;height:3.4em;border-radius:1.1em;background:#FFE9D8;display:grid;place-items:center;font-weight:700;font-size:0.95em}
.ph-toast{position:absolute;top:3em;left:0.9em;right:0.9em;display:flex;gap:0.6em;align-items:center;background:#2B1608;color:#FFF4EA;border-radius:1em;padding:0.8em 1em;font-size:0.76em;font-weight:500;
  box-shadow:0 0.8em 1.6em -0.6em rgba(43,22,8,0.5);opacity:0;transform:translateY(-1em);animation:d-toast 10s linear infinite}
.ph-toast .ic{width:1.3em;height:1.3em;color:#34C98E}
.steps{list-style:none;display:flex;flex-direction:column;gap:1.4rem;max-width:15rem}
.steps li{opacity:0.42;animation-duration:10s;animation-timing-function:linear;animation-iteration-count:infinite}
.steps li:nth-child(1){animation-name:d-s1}
.steps li:nth-child(2){animation-name:d-s2}
.steps li:nth-child(3){animation-name:d-s3}
.steps b{display:block;font-size:0.95rem;font-weight:600;margin-bottom:0.15rem}
.steps span{display:block;font-size:0.84rem;color:var(--muted);line-height:1.5}
.bar{height:3px;border-radius:3px;background:var(--line);margin-bottom:0.7rem;overflow:hidden}
.bar i{display:block;height:100%;background:var(--red-bright);transform:scaleX(0);transform-origin:left;animation-duration:10s;animation-timing-function:linear;animation-iteration-count:infinite}
.steps li:nth-child(1) .bar i{animation-name:d-b1}
.steps li:nth-child(2) .bar i{animation-name:d-b2}
.steps li:nth-child(3) .bar i{animation-name:d-b3;background:var(--green)}
.demo-note{margin-top:1rem;font-size:0.76rem;color:var(--dim)}
.demo.paused *{animation-play-state:paused !important}
@keyframes d-press{0%,9%{transform:scale(1)}10%,35%{transform:scale(0.96)}36%,100%{transform:scale(1)}}
@keyframes d-fill{0%,10%{transform:scaleY(0)}35%{transform:scaleY(1)}35.5%,100%{transform:scaleY(0)}}
@keyframes d-touch{0%,8.5%{opacity:0;transform:scale(1.3)}10%,34.5%{opacity:1;transform:scale(1)}36%,100%{opacity:0;transform:scale(1)}}
@keyframes d-count{0%,35%{opacity:0}37%,66%{opacity:1}68%,100%{opacity:0}}
@keyframes d-n3{0%,36%{opacity:0;transform:scale(0.9)}37.5%,46%{opacity:1;transform:scale(1)}47%,100%{opacity:0}}
@keyframes d-n2{0%,46.5%{opacity:0;transform:scale(0.9)}47.5%,56%{opacity:1;transform:scale(1)}57%,100%{opacity:0}}
@keyframes d-n1{0%,56.5%{opacity:0;transform:scale(0.9)}57.5%,66%{opacity:1;transform:scale(1)}67%,100%{opacity:0}}
@keyframes d-toast{0%,68%{opacity:0;transform:translateY(-1em)}70.5%,86%{opacity:1;transform:translateY(0)}89%,100%{opacity:0;transform:translateY(-1em)}}
@keyframes d-alert{0%,69%{opacity:0;transform:translateY(0.5em)}72%,94%{opacity:1;transform:translateY(0)}97%,100%{opacity:0;transform:translateY(0)}}
@keyframes d-s1{0%,8%{opacity:0.42}10%,35%{opacity:1}37%,100%{opacity:0.42}}
@keyframes d-s2{0%,35%{opacity:0.42}37%,66%{opacity:1}68%,100%{opacity:0.42}}
@keyframes d-s3{0%,67%{opacity:0.42}69%,94%{opacity:1}96%,100%{opacity:0.42}}
@keyframes d-b1{0%,10%{transform:scaleX(0)}35%,95%{transform:scaleX(1)}97%,100%{transform:scaleX(0)}}
@keyframes d-b2{0%,35%{transform:scaleX(0)}67%,95%{transform:scaleX(1)}97%,100%{transform:scaleX(0)}}
@keyframes d-b3{0%,67%{transform:scaleX(0)}94%,95%{transform:scaleX(1)}97%,100%{transform:scaleX(0)}}

/* HELPLINES */
.help-band{padding:0 1.5rem}
.help-card{max-width:1120px;margin:0 auto;display:flex;align-items:center;gap:1.2rem 2rem;flex-wrap:wrap;
  background:#fff;border-radius:22px;padding:1.2rem 1.4rem;box-shadow:0 0 0 1px var(--line),0 16px 40px -24px rgba(120,30,8,0.35)}
.help-card h2{font-size:1rem;font-weight:600;letter-spacing:-0.01em;margin:0}
.help-card p{font-size:0.82rem;color:var(--muted);margin-top:0.1rem}
.help-lines{display:flex;gap:0.6rem;flex-wrap:wrap;margin-left:auto}
.tel{display:inline-flex;align-items:center;gap:0.55rem;height:46px;padding:0 1rem 0 0.8rem;border-radius:14px;background:var(--deep);text-decoration:none;
  box-shadow:0 0 0 1px var(--line);transition:transform 160ms var(--ease),background-color 0.2s ease}
.tel:active{transform:scale(0.97)}
@media(hover:hover) and (pointer:fine){.tel:hover{background:var(--dark)}}
.tel .ic{width:17px;height:17px;color:var(--red)}
.tel b{font-size:1.05rem;font-weight:700;letter-spacing:0.01em}
.tel span{font-size:0.8rem;color:var(--muted);line-height:1.2}

/* HOW IT WORKS */
.flow{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:1.25rem;counter-reset:f}
.flow li{position:relative;padding-top:3.6rem}
.flow li::before{counter-increment:f;content:"0" counter(f);position:absolute;top:0;left:0;width:2.6rem;height:2.6rem;border-radius:14px;display:grid;place-items:center;
  font-size:0.85rem;font-weight:700;background:#fff;color:var(--red);box-shadow:0 0 0 1px var(--line),0 8px 20px -12px rgba(192,57,15,0.5)}
.flow li::after{content:"";position:absolute;top:1.3rem;left:3.4rem;right:0.2rem;height:1px;background:linear-gradient(90deg,rgba(192,57,15,0.3),rgba(192,57,15,0.05))}
.flow li:last-child::after{display:none}
.flow h3{margin-bottom:0.45rem}
.flow p{font-size:0.92rem;color:var(--muted)}

/* FEATURES: bento */
.bento{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem}
.tile{position:relative;background:var(--card);border-radius:24px;padding:1.6rem;box-shadow:0 0 0 1px var(--line);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:transform 0.25s var(--ease),box-shadow 0.25s ease}
@media(hover:hover) and (pointer:fine){.tile:hover{transform:translateY(-3px);box-shadow:0 0 0 1px rgba(192,57,15,0.2),0 18px 40px -22px rgba(120,30,8,0.45)}}
.tile.span2{grid-column:span 2}
.tile .ib{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:rgba(255,85,32,0.1);color:var(--red);margin-bottom:1.1rem}
.tile .ib.g{background:rgba(46,184,122,0.12);color:var(--green)}
.tile .ib.b{background:rgba(59,130,246,0.1);color:var(--blue)}
.tile .ib.a{background:rgba(245,137,58,0.13);color:#b8560f}
.tile h3{margin-bottom:0.4rem}
.tile p{font-size:0.92rem;color:var(--muted)}
.tile.hero-tile{background:linear-gradient(140deg,#ff5520 0%,#d4450f 55%,#c0390f 100%);color:#fff;overflow:hidden}
.tile.hero-tile h3{color:#fff;font-size:1.5rem;letter-spacing:-0.02em}
.tile.hero-tile p{color:rgba(255,255,255,0.88);max-width:28rem;font-size:1rem}
.tile.hero-tile .ib{background:rgba(255,255,255,0.18);color:#fff}
.tile.hero-tile::after{content:"";position:absolute;right:-70px;bottom:-70px;width:240px;height:240px;border-radius:50%;
  background:radial-gradient(circle at 38% 32%,#fb923c,#ea580c 80%);box-shadow:0 0 0 22px rgba(255,255,255,0.08),0 0 0 48px rgba(255,255,255,0.05)}
.tile.hero-tile > *{position:relative;z-index:1}
.pills{display:flex;flex-wrap:wrap;gap:0.45rem;margin-top:1.3rem;position:relative;z-index:1;max-width:26rem}
.pills span{font-size:0.78rem;font-weight:600;padding:0.35rem 0.75rem;border-radius:999px;background:rgba(255,255,255,0.18)}

/* SPLIT (online abuse) */
.split{display:grid;grid-template-columns:1fr 1.1fr;gap:3rem;align-items:start}
.list{list-style:none;display:flex;flex-direction:column;gap:0.75rem}
.list li{display:flex;gap:1rem;background:var(--card);border-radius:20px;padding:1.2rem 1.3rem;box-shadow:0 0 0 1px var(--line)}
.list .ib{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:rgba(255,85,32,0.1);color:var(--red);flex:0 0 auto}
.list h3{font-size:1rem;margin-bottom:0.2rem}
.list p{font-size:0.9rem;color:var(--muted)}

/* ROLES */
.roles{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem}
.role{background:var(--card);border-radius:24px;padding:1.8rem 1.6rem;box-shadow:0 0 0 1px var(--line)}
.role .ib{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;margin-bottom:1.1rem}
.role.s .ib{background:rgba(255,85,32,0.1);color:var(--red)}
.role.r .ib{background:rgba(46,184,122,0.12);color:var(--green)}
.role.a .ib{background:rgba(59,130,246,0.1);color:var(--blue)}
.role small{display:block;font-size:0.72rem;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted);margin-bottom:0.3rem}
.role h3{font-size:1.3rem;letter-spacing:-0.02em;margin-bottom:0.5rem}
.role > p{font-size:0.92rem;color:var(--muted);margin-bottom:1.2rem}
.role ul{list-style:none;border-top:1px solid var(--line)}
.role li{display:flex;gap:0.6rem;align-items:flex-start;font-size:0.9rem;padding:0.6rem 0;border-bottom:1px solid var(--line)}
.role li .ic{width:16px;height:16px;margin-top:0.25rem;color:var(--green)}

/* ZAMBIA */
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem;margin-bottom:1rem}
.stat{background:#fff;border-radius:24px;padding:1.8rem;box-shadow:0 0 0 1px var(--line)}
.stat b{display:block;font-size:3.4rem;font-weight:700;letter-spacing:-0.04em;line-height:1;color:var(--red);margin-bottom:0.6rem}
.stat span{font-size:0.92rem;color:var(--muted)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
.panel{background:var(--card);border-radius:24px;padding:1.8rem;box-shadow:0 0 0 1px var(--line)}
.panel h3{margin-bottom:0.35rem}
.panel > p{font-size:0.9rem;color:var(--muted);margin-bottom:1.2rem}
.chips{display:flex;flex-wrap:wrap;gap:0.5rem}
.chips span{font-size:0.86rem;font-weight:500;padding:0.5rem 0.9rem;border-radius:12px;background:#fff;box-shadow:0 0 0 1px var(--line)}
.langs{list-style:none}
.langs li{display:flex;justify-content:space-between;gap:1rem;padding:0.62rem 0;border-bottom:1px solid var(--line);font-size:0.92rem}
.langs li:last-child{border-bottom:0}
.langs b{font-weight:600}
.langs span{color:var(--muted);font-style:italic}

/* MISSION */
.mission{padding:7rem 1.5rem;text-align:center}
.mission p{max-width:52rem;margin:0 auto;font-size:clamp(1.5rem,3.2vw,2.3rem);font-weight:600;line-height:1.25;letter-spacing:-0.025em;text-wrap:balance}
.mission p span{color:var(--red-bright)}
.mission small{display:block;margin-top:1.4rem;font-size:0.8rem;color:var(--muted);letter-spacing:0.04em}

/* FINAL CTA */
.final{padding:0 1.5rem 6rem}
.final-card{position:relative;overflow:hidden;max-width:1120px;margin:0 auto;border-radius:32px;padding:4.5rem 2rem;text-align:center;color:#fff;
  background:linear-gradient(140deg,#ff5520 0%,#d4450f 50%,#c0390f 100%);box-shadow:0 40px 80px -40px rgba(120,30,8,0.7)}
.final-card::before{content:"";position:absolute;inset:auto -10% -60% -10%;height:120%;background:radial-gradient(closest-side,rgba(255,170,68,0.35),transparent)}
.final-card > *{position:relative}
.final-card h2{color:#fff;margin-bottom:0.9rem}
.final-card p{color:rgba(255,255,255,0.9);max-width:34rem;margin:0 auto 2rem;font-size:1.05rem}
.store-badges{display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;margin-bottom:1.6rem}
.store-badge{display:inline-flex;align-items:center;gap:0.7rem;background:#1a0805;color:#fff;padding:0.65rem 1.2rem 0.65rem 1rem;border-radius:14px;
  box-shadow:0 10px 26px -12px rgba(42,10,4,0.6),inset 0 0 0 1px rgba(255,255,255,0.08);cursor:default}
.store-badge svg{width:24px;height:24px;fill:#fff;flex:0 0 auto}
.store-badge > span{display:flex;flex-direction:column;line-height:1.1;text-align:left}
.store-badge small{font-size:0.66rem;opacity:0.75;letter-spacing:0.02em}
.store-badge strong{font-size:1.02rem;font-weight:600;letter-spacing:-0.01em}
.final-now{font-size:0.95rem;color:rgba(255,255,255,0.9);margin:0 auto !important}
.final-now a{color:#fff;font-weight:600;text-underline-offset:3px}

/* FOOTER */
footer{padding:3.5rem 1.5rem 2.5rem;border-top:1px solid var(--line);background:rgba(255,255,255,0.35)}
.foot{max-width:1120px;margin:0 auto;display:grid;grid-template-columns:1.6fr 1fr 1fr 1.2fr;gap:2rem}
.foot p{font-size:0.86rem;color:var(--muted);margin-top:0.6rem;max-width:18rem}
.foot h4{font-size:0.75rem;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted);margin-bottom:0.9rem}
.foot a{display:block;font-size:0.88rem;text-decoration:none;color:var(--text);margin-bottom:0.55rem;opacity:0.8;transition:opacity 0.2s ease}
.foot a:hover{opacity:1}
.foot-bottom{max-width:1120px;margin:2.5rem auto 0;padding-top:1.5rem;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:0.5rem 1.5rem;justify-content:space-between;font-size:0.78rem;color:var(--muted)}
.foot-bottom a{text-underline-offset:2px}

/* MOBILE MENU (React) */
.hamburger{display:none;width:42px;height:42px;border-radius:12px;border:0;background:rgba(42,10,4,0.07);align-items:center;justify-content:center;flex-direction:column;gap:4px;cursor:pointer;padding:0}
.hamburger span{display:block;width:17px;height:2px;background:var(--text);border-radius:2px;transition:transform 0.25s var(--ease),opacity 0.2s ease}
.hamburger.open span:nth-child(1){transform:translateY(6px) rotate(45deg)}
.hamburger.open span:nth-child(2){opacity:0}
.hamburger.open span:nth-child(3){transform:translateY(-6px) rotate(-45deg)}
.mobile-menu{position:fixed;top:78px;left:12px;right:12px;z-index:99;background:rgba(255,242,236,0.97);backdrop-filter:blur(20px) saturate(1.6);-webkit-backdrop-filter:blur(20px) saturate(1.6);
  border-radius:20px;box-shadow:0 0 0 1px var(--line),0 18px 40px -12px rgba(120,30,8,0.4);padding:0.6rem;display:flex;flex-direction:column;gap:0.2rem;
  opacity:0;transform:translateY(-8px) scale(0.98);transform-origin:top right;pointer-events:none;visibility:hidden;
  transition:opacity 0.18s ease,transform 0.18s var(--ease),visibility 0s linear 0.18s}
.mobile-menu.open{opacity:1;transform:none;pointer-events:auto;visibility:visible;transition:opacity 0.22s ease,transform 0.22s var(--ease)}
.mobile-menu a{padding:0.85rem 1rem;border-radius:14px;font-size:1rem;font-weight:500;color:var(--text);text-decoration:none}
.mobile-menu a:active{background:rgba(192,57,15,0.07)}
.mobile-menu .btn{margin-top:0.3rem;color:#fff}
.nav-slot{display:none}
@media(max-width:640px){.nav-slot{display:block}.hamburger{position:fixed;top:19px;right:19px;z-index:101}}
.mobile-scrim{position:fixed;inset:0;background:rgba(42,10,4,0.25);z-index:98;opacity:0;pointer-events:none;transition:opacity 0.2s ease}
.mobile-scrim.open{opacity:1;pointer-events:auto}
body.menu-open{overflow:hidden}

/* REVEAL */
.reveal{opacity:0;transform:translateY(14px);transition:opacity 0.6s var(--ease),transform 0.6s var(--ease)}
.reveal.in{opacity:1;transform:none}

/* RESPONSIVE */
@media(max-width:980px){
  nav ul{display:none}
  .hero-grid{grid-template-columns:1fr;gap:3.5rem;text-align:center}
  .hero-sub,.get-app-alt{margin-left:auto;margin-right:auto}
  .cta-row,.trust{justify-content:center}
  .bento{grid-template-columns:1fr 1fr}
  .flow{grid-template-columns:1fr 1fr;row-gap:2.2rem}
  .flow li:nth-child(2)::after{display:none}
  .split{grid-template-columns:1fr;gap:2rem}
  .roles{grid-template-columns:1fr}
  .foot{grid-template-columns:1fr 1fr}
}
@media(max-width:640px){
  .sec{padding:4.8rem 1.15rem}
  .hero{padding:6.6rem 1.15rem 3rem}
  nav{height:56px;padding:0 7px 0 16px;gap:8px}
  .nav-btn-desktop{display:none}
  .hamburger{display:flex}
  h1{font-size:clamp(2.35rem,10.6vw,3rem)}
  .hero-sub{font-size:1rem}
  .cta-row .btn{flex:1 1 100%}
  .demo{flex-direction:column;gap:1.6rem;--pf:13.5px}
  .steps{max-width:20rem;text-align:left;gap:1.1rem}
  .help-band{padding:0 1.15rem}
  .help-lines{margin-left:0;width:100%}
  .tel{flex:1 1 100%}
  .head{margin-bottom:2.2rem}
  .bento,.stats,.two{grid-template-columns:1fr}
  .tile.span2{grid-column:auto}
  .tile.hero-tile::after{width:150px;height:150px;right:-60px;bottom:-60px;box-shadow:0 0 0 16px rgba(255,255,255,0.08)}
  .tile.hero-tile p{padding-right:0.5rem}
  .flow{grid-template-columns:1fr;row-gap:0;padding-left:0}
  .flow li{padding:0 0 1.8rem 3.8rem}
  .flow li::before{top:0}
  .flow li::after,.flow li:nth-child(2)::after{display:block;top:2.9rem;bottom:0.3rem;left:1.3rem;right:auto;width:1px;height:auto;background:linear-gradient(180deg,rgba(192,57,15,0.3),rgba(192,57,15,0.06))}
  .flow li:last-child::after{display:none}
  .stat{padding:1.4rem 1.5rem;display:flex;align-items:center;gap:1.2rem}
  .stat b{font-size:2.6rem;margin:0;min-width:3.4rem}
  .final{padding:0 1.15rem 4rem}
  .final-card{padding:3.2rem 1.4rem;border-radius:26px}
  .foot{grid-template-columns:1fr 1fr;gap:1.6rem}
  .foot > div:first-child{grid-column:span 2}
}
@media(prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  .demo *{animation:none !important}
  .steps li{opacity:1}
  .reveal{transform:none;transition:opacity 0.3s ease}
  .btn,.tel,.tile{transition:none}
}
@media(prefers-reduced-transparency:reduce){
  nav,.mobile-menu{background:#fff2ec;backdrop-filter:none;-webkit-backdrop-filter:none}
}
`;

const DEMO = String.raw`
<div class="demo" id="demo" aria-hidden="true">
  <div class="phone">
    <div class="scr">
      <div class="island"></div>
      <div class="sb"><span>9:41</span><span class="sb-r"><i style="height:.45em"></i><i style="height:.65em"></i><i style="height:.85em"></i><i style="height:1.05em"></i></span></div>
      <div class="ph-top"><span class="ph-qx">${svg(I.x)}Quick exit</span></div>
      <div class="ph-tag"><b>Tapali ukwikalafye.</b><small>Bemba</small></div>
      <div class="ph-mid">
        <div class="ph-breathe"></div>
        <div class="ph-help"><div class="ph-fill"></div><small>HOLD TO GET</small><strong>HELP</strong></div>
        <div class="ph-touch"></div>
      </div>
      <div class="ph-bot">
        <div class="ph-alert"><i></i><span>Active emergency alert</span><b>I'm safe</b></div>
        <div class="ph-row"><div><b>Silent mode</b><small>No vibration or sound when you trigger</small></div><span class="ph-sw"></span></div>
        <div class="ph-tiles"><span>${svg(I.file)}Report</span><span>${svg(I.folder)}My cases</span></div>
      </div>
      <div class="ph-tabs"><span>${svg(I.home)}Home</span><span>${svg(I.book)}Resources</span><span>${svg(I.msg)}Ask</span><span>${svg(I.users)}Contacts</span><span>${svg(I.more)}More</span></div>
      <div class="ph-count"><p>Sending your emergency alert in</p><div class="ph-num"><span class="n3">3</span><span class="n2">2</span><span class="n1">1</span></div><small>Tap CANCEL to stop this alert before it is sent.</small><div class="ph-cancel">CANCEL</div></div>
      <div class="ph-toast">${svg(I.check)}Alert sent. The response team has your location.</div>
    </div>
  </div>
  <div>
    <ol class="steps">
      <li><div class="bar"><i></i></div><b>Press and hold HELP</b><span>Hold for about 2 seconds. Letting go early stops it.</span></li>
      <li><div class="bar"><i></i></div><b>3 seconds to cancel</b><span>So an accident or a child can't send an alert.</span></li>
      <li><div class="bar"><i></i></div><b>Help is alerted</b><span>Your alert and location reach the response team. No signal? It sends when you reconnect.</span></li>
    </ol>
    <p class="demo-note">Preview of the Android app. This picture is not a working button.</p>
  </div>
</div>`;

const PAGE_HTML = String.raw`
<nav id="nav" aria-label="Main">
  <a href="#top" class="logo" aria-label="BEKA home">BE<span>KA</span></a>
  <ul>
    <li><a href="#how">How it works</a></li>
    <li><a href="#features">Features</a></li>
    <li><a href="#who">Who it's for</a></li>
    <li><a href="#help-now">Helplines</a></li>
  </ul>
  <a href="https://app.safe4all.online" target="_blank" rel="noopener" class="btn btn-primary btn-sm nav-btn-desktop"><span data-app-label>Open BEKA</span></a>
  <span class="nav-slot" style="width:42px;flex:0 0 auto" aria-hidden="true"></span>
</nav>

<main id="top">
<section class="hero">
  <div class="hero-grid">
    <div>
      <h1>When seconds matter, <em>reach help</em> quietly.</h1>
      <p class="hero-sub">BEKA connects survivors of gender-based violence with responders, shelters and legal aid. One press and hold sends your alert and your location.</p>
      <div class="cta-row">
        <a id="get-app-hero" href="https://app.safe4all.online" target="_blank" rel="noopener" class="btn btn-primary"><span id="get-app-hero-label">Get BEKA</span></a>
        <a href="#how" class="btn btn-ghost">How it works</a>
      </div>
      <p id="get-app-alt" class="get-app-alt" hidden></p>
      <ul class="trust">
        <li>${svg(I.check)}Free for survivors</li>
        <li>${svg(I.check)}English, Bemba, Nyanja, Tonga, Lozi</li>
        <li>${svg(I.check)}Silent mode for discreet alerts</li>
      </ul>
    </div>
    ${DEMO}
  </div>
</section>

<section class="help-band" id="help-now" aria-labelledby="help-now-title">
  <div class="help-card">
    <div>
      <h2 id="help-now-title">In danger right now?</h2>
      <p>Call for help directly. These numbers are free.</p>
    </div>
    <div class="help-lines">
      <a class="tel" href="tel:991">${svg(I.phone)}<b>991</b><span>Police</span></a>
      <a class="tel" href="tel:933">${svg(I.phone)}<b>933</b><span>Lifeline Zambia<br>abuse and violence, 24/7</span></a>
      <a class="tel" href="tel:116">${svg(I.phone)}<b>116</b><span>Childline</span></a>
    </div>
  </div>
</section>

<section id="how" class="sec">
  <div class="wrap">
    <div class="head">
      <div class="kicker">How it works</div>
      <h2>From alert to assistance.</h2>
      <p class="lead">One alert starts everything that follows, and it keeps working on a weak connection.</p>
    </div>
    <ol class="flow">
      <li><h3>You raise an alert</h3><p>Press and hold HELP, or file a report. Your location goes with it. Offline, it waits and sends when you reconnect.</p></li>
      <li><h3>Your people know</h3><p>Up to five emergency contacts get an SMS with a link to your location.</p></li>
      <li><h3>Responders act</h3><p>Response units such as police VSU and shelters see your alert and location on a live map.</p></li>
      <li><h3>Your case is kept</h3><p>Evidence, statements and updates stay together in one case file, from alert to resolution.</p></li>
    </ol>
  </div>
</section>

<section id="features" class="sec" style="padding-top:0">
  <div class="wrap">
    <div class="head">
      <div class="kicker">Features</div>
      <h2>Everything a survivor needs,<br>in one quiet app.</h2>
    </div>
    <div class="bento">
      <div class="tile span2 hero-tile">
        <div class="ib">${svg(I.hold)}</div>
        <h3>Press and hold for help</h3>
        <p>A deliberate hold, then a short countdown, so alerts are never sent by accident. Your location travels with every alert.</p>
        <div class="pills"><span>Silent mode</span><span>3-second cancel</span><span>Works offline</span><span>Up to 5 contacts</span></div>
      </div>
      <div class="tile"><div class="ib">${svg(I.pin)}</div><h3>Live location</h3><p>Share a live location link with people you trust. Responders follow it on the alerts map.</p></div>
      <div class="tile"><div class="ib a">${svg(I.clip)}</div><h3>Report safely</h3><p>A guided three-step report across eight types of abuse. Stay anonymous if you choose.</p></div>
      <div class="tile"><div class="ib g">${svg(I.lock)}</div><h3>Evidence vault</h3><p>Photos, audio, documents and ZP Form 32s, time-stamped and kept with your case.</p></div>
      <div class="tile"><div class="ib g">${svg(I.file)}</div><h3>Statement builder</h3><p>Build your statement step by step and export it as a PDF with police reference numbers.</p></div>
      <div class="tile span2"><div class="ib b">${svg(I.build)}</div><h3>Find the right help nearby</h3><p>Police VSUs, hospitals, One Stop Centres, shelters, NGOs, social services and legal aid, organised by province, with contacts and on-call status.</p></div>
      <div class="tile"><div class="ib b">${svg(I.msg)}</div><h3>Private messaging</h3><p>Talk with your case team inside the app, tied to your case.</p></div>
    </div>
  </div>
</section>

<section id="services" class="sec" style="padding-top:0">
  <div class="wrap split">
    <div class="head" style="margin:0">
      <div class="kicker">Online abuse</div>
      <h2>When the abuse is online, too.</h2>
      <p class="lead">Technology-facilitated gender-based violence is real violence. BEKA helps you document it and get it dealt with.</p>
    </div>
    <ul class="list">
      <li><div class="ib">${svg(I.clip)}</div><div><h3>Report and document it</h3><p>Record what happened with the evidence properly kept, and get a coordinated response.</p></div></li>
      <li><div class="ib">${svg(I.key)}</div><div><h3>Secure your accounts</h3><p>Practical guidance to lock down your accounts, devices and online presence.</p></div></li>
      <li><div class="ib">${svg(I.eyeoff)}</div><div><h3>Get content taken down</h3><p>Help getting harmful or non-consensual content removed from platforms and websites.</p></div></li>
    </ul>
  </div>
</section>

<section id="who" class="sec" style="padding-top:0">
  <div class="wrap">
    <div class="head center">
      <div class="kicker">Who it's for</div>
      <h2>One platform. Three roles.</h2>
      <p class="lead">Survivors, the people who respond, and the people who make sure nothing falls through.</p>
    </div>
    <div class="roles">
      <div class="role s"><div class="ib">${svg(I.heart)}</div><small>Survivors</small><h3>You are not alone.</h3><p>Safety in your hands. Discreet, built for weak connections, in your own language.</p>
        <ul><li>${svg(I.check)}HELP with silent mode</li><li>${svg(I.check)}Live location for people you trust</li><li>${svg(I.check)}Anonymous reporting</li><li>${svg(I.check)}Evidence vault and statements</li><li>${svg(I.check)}Shelters, NGOs, VSUs and legal aid</li></ul></div>
      <div class="role r"><div class="ib">${svg(I.nav)}</div><small>Responders</small><h3>Reach them faster.</h3><p>Real-time alerts with precise locations, so every response is quicker and better informed.</p>
        <ul><li>${svg(I.check)}Instant alerts on your phone</li><li>${svg(I.check)}Live map with survivor locations</li><li>${svg(I.check)}Acknowledge and update cases</li><li>${svg(I.check)}Secure staff messaging</li><li>${svg(I.check)}Coordination across units</li></ul></div>
      <div class="role a"><div class="ib">${svg(I.grid)}</div><small>Administrators</small><h3>Oversight at every level.</h3><p>See the whole response system, from the first alert to the resolved case.</p>
        <ul><li>${svg(I.check)}Live alerts map and dashboard</li><li>${svg(I.check)}Response unit management</li><li>${svg(I.check)}Escalation monitoring</li><li>${svg(I.check)}Audit logs for accountability</li><li>${svg(I.check)}AI case summaries</li></ul></div>
    </div>
  </div>
</section>

<section class="sec" style="padding-top:0">
  <div class="wrap">
    <div class="head center">
      <div class="kicker">Built for Zambia</div>
      <h2>Made for here.</h2>
    </div>
    <div class="stats">
      <div class="stat"><b>10</b><span>provinces in the response directory</span></div>
      <div class="stat"><b>5</b><span>languages in the web app</span></div>
      <div class="stat"><b>3</b><span>ways in: Android app, web app and SMS alerts</span></div>
    </div>
    <div class="two">
      <div class="panel">
        <h3>Every form of gender-based violence</h3>
        <p>Report any of these, and every case is handled with care.</p>
        <div class="chips"><span>Physical violence</span><span>Sexual violence</span><span>Emotional abuse</span><span>Economic abuse</span><span>Stalking</span><span>Trafficking</span><span>Forced marriage</span><span>Other</span></div>
      </div>
      <div class="panel">
        <h3>In your language</h3>
        <p>"You are not alone", in the languages the web app speaks.</p>
        <ul class="langs">
          <li><b>Bemba</b><span>Tapali ukwikalafye.</span></li>
          <li><b>Nyanja</b><span>Simuli nokha.</span></li>
          <li><b>Tonga</b><span>Tamuli yeka yeka.</span></li>
          <li><b>Lozi</b><span>Ha mu inzi mwanaa.</span></li>
          <li><b>English</b><span>You are not alone.</span></li>
        </ul>
      </div>
    </div>
  </div>
</section>

<section class="mission">
  <p>No survivor should face danger without a path to safety. <span>BEKA closes that gap, one alert at a time.</span></p>
  <small>BekaSafeZambia · Republic of Zambia</small>
</section>

<section class="final">
  <div class="final-card">
    <div class="kicker" style="color:rgba(255,255,255,0.85)">Get BEKA</div>
    <h2>Coming soon to the app stores.</h2>
    <p id="final-cta-copy">BEKA is free for survivors, responders, NGOs, shelters and government agencies across Zambia. Open it in your browser on any phone or computer, and add it to your home screen.</p>
    <div class="store-badges">
      <span class="store-badge" role="img" aria-label="App Store: coming soon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.467 2.23-1.23 3.02-.82.86-2.15 1.52-3.26 1.43-.13-1.12.42-2.29 1.17-3.04.84-.85 2.27-1.49 3.32-1.41zM20.5 17.49c-.49 1.14-.73 1.65-1.36 2.66-.88 1.42-2.13 3.18-3.67 3.19-1.37.01-1.72-.89-3.58-.88-1.86.01-2.24.9-3.61.89-1.54-.01-2.72-1.6-3.6-3.01C2.21 16.5 1.92 11.96 3.45 9.62c1.08-1.66 2.79-2.63 4.39-2.63 1.63 0 2.66.9 4.01.9 1.31 0 2.11-.9 4-.9 1.43 0 2.94.78 4.02 2.13-3.53 1.94-2.96 6.99.63 8.37z"/></svg><span><small>Coming soon on the</small><strong>App Store</strong></span></span>
      <span class="store-badge" role="img" aria-label="Google Play: coming soon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 1.85a1.5 1.5 0 0 0-.6 1.2v17.9c0 .47.21.9.56 1.18l10.16-10.13L3.6 1.85zM14.84 13.04l2.84 2.84-11.6 6.68c-.18.1-.4.16-.62.14l9.38-9.66zm0-2.08L5.46 1.3c.2-.02.42.04.6.14l11.61 6.69-2.83 2.83zM21.5 11.1l-3.21-1.85-3.05 3.05 3.05 3.05 3.21-1.85a1.5 1.5 0 0 0 0-2.4z"/></svg><span><small>Coming soon on</small><strong>Google Play</strong></span></span>
    </div>
    <p class="final-now">Available now: <a href="https://app.safe4all.online" target="_blank" rel="noopener"><span data-app-label>open BEKA in your browser</span></a></p>
  </div>
</section>
</main>

<footer>
  <div class="foot">
    <div>
      <a href="#top" class="logo" style="opacity:1">BE<span>KA</span></a>
      <p>A BekaSafeZambia initiative for gender-based violence emergency response across the Republic of Zambia.</p>
    </div>
    <div>
      <h4>Platform</h4>
      <a href="#how">How it works</a>
      <a href="#features">Features</a>
      <a href="#services">Online abuse</a>
      <a href="#who">Who it's for</a>
      <a href="https://app.safe4all.online" target="_blank" rel="noopener"><span data-app-label>Open BEKA</span></a>
    </div>
    <div>
      <h4>Legal</h4>
      <a href="/terms">Terms of Service</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/cookies">Cookie Policy</a>
      <a href="#" data-cookie-settings>Cookie settings</a>
      <a href="mailto:support@safe4all.zm">Contact</a>
    </div>
    <div>
      <h4>Help now</h4>
      <a href="tel:991">Police: 991</a>
      <a href="tel:933">Lifeline Zambia: 933</a>
      <a href="tel:116">Childline: 116</a>
    </div>
  </div>
  <div class="foot-bottom">
    <span>© 2026 BekaSafeZambia · BEKA</span>
    <span>Developed by <a href="https://zcsi-foundation.org" target="_blank" rel="noopener noreferrer">Zambian Cybersecurity Initiative Foundation (ZCSIF)</a></span>
  </div>
</footer>`;

export function Home() {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("menu-open", menuOpen);
    if (menuOpen) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setMenuOpen(false);
      };
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("keydown", onKey);
        document.body.classList.remove("menu-open");
      };
    }
  }, [menuOpen]);

  useEffect(() => {
    const off: Array<() => void> = [];
    const on = (el: EventTarget | null, type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      if (!el) return;
      el.addEventListener(type, fn, opts);
      off.push(() => el.removeEventListener(type, fn));
    };

    document.querySelectorAll("[data-cookie-settings]").forEach((a) =>
      on(a, "click", (e) => {
        e.preventDefault();
        window.dispatchEvent(new Event("beka:cookie-settings"));
      }),
    );

    // Installation belongs to the app origin. Keep LAN testing on the visiting phone's host.
    const appUrl =
      import.meta.env.VITE_APP_URL ||
      (import.meta.env.DEV
        ? window.location.protocol + "//" + window.location.hostname + ":5173/beka/"
        : "https://app.safe4all.online/beka/");
    document.querySelectorAll<HTMLAnchorElement>('a[href="https://app.safe4all.online"]').forEach((a) => {
      a.href = appUrl;
    });

    // Android phones download the app (APK); iPhones and computers open the web app.
    const apkUrl = import.meta.env.VITE_ANDROID_APK_URL || "/downloads/beka.apk";
    const ua = navigator.userAgent;
    // Also catches Android browsers that hide it ("Desktop site" mode, Samsung Internet, tablets).
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform;
    const isAndroid =
      /Android/i.test(ua) ||
      platform === "Android" ||
      (/Linux/i.test(ua) && !/CrOS/i.test(ua) && navigator.maxTouchPoints > 1);
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const getAppLabel = document.getElementById("get-app-hero-label");
    const getAppAlt = document.getElementById("get-app-alt");
    if (getAppLabel && getAppAlt) {
      if (isAndroid) {
        getAppLabel.textContent = "Get BEKA";
        getAppAlt.textContent = "Downloads the app. If Android asks, allow installs from your browser.";
      } else if (isIOS) {
        getAppAlt.innerHTML =
          "Opens the web app. To keep it on your home screen, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.";
      } else {
        getAppAlt.innerHTML =
          'Opens the web app. On an Android phone? <a href="' + apkUrl + '" download="beka.apk">Download the app</a>.';
      }
      getAppAlt.hidden = false;
    }
    if (isAndroid) {
      document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
        if (a.href !== appUrl && a.getAttribute("href") !== "https://app.safe4all.online") return;
        a.href = apkUrl;
        a.setAttribute("download", "beka.apk");
        a.removeAttribute("target");
        const label = a.querySelector("[data-app-label]");
        if (label && a.id !== "get-app-hero") label.textContent = "Get the Android app";
      });
      const finalCopy = document.getElementById("final-cta-copy");
      if (finalCopy) {
        finalCopy.textContent =
          "BEKA is free for survivors, responders, NGOs, shelters and government agencies across Zambia. Download the Android app. If your phone asks, allow installs from your browser.";
      }
    }

    const nav = document.getElementById("nav");
    const onScroll = () => nav?.classList.toggle("scrolled", window.scrollY > 40);
    on(window, "scroll", onScroll, { passive: true });
    onScroll();

    // Pause the phone demo while it is off screen.
    const demo = document.getElementById("demo");
    const demoIo = new IntersectionObserver(([en]) => demo?.classList.toggle("paused", !en.isIntersecting));
    if (demo) demoIo.observe(demo);

    // Reveal on scroll, with a short stagger inside each group.
    const groups = document.querySelectorAll<HTMLElement>(".head, .flow, .bento, .list, .roles, .stats, .two, .mission p, .final-card, .help-card");
    const items: HTMLElement[] = [];
    groups.forEach((g) => {
      const kids = g.matches(".flow, .bento, .list, .roles, .stats, .two") ? Array.from(g.children) : [g];
      kids.forEach((el, i) => {
        (el as HTMLElement).classList.add("reveal");
        (el as HTMLElement).style.transitionDelay = Math.min(i, 5) * 60 + "ms";
        items.push(el as HTMLElement);
      });
    });
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            io.unobserve(en.target);
          }
        }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
    );
    items.forEach((el) => io.observe(el));

    return () => {
      off.forEach((f) => f());
      io.disconnect();
      demoIo.disconnect();
    };
  }, []);

  const closeMenu = () => setMenuOpen(false);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />
      <div dangerouslySetInnerHTML={{ __html: PAGE_HTML }} />
      <button
        id="hamburger"
        className={`hamburger${menuOpen ? " open" : ""}`}
        aria-label={menuOpen ? "Close menu" : "Open menu"}
        aria-expanded={menuOpen}
        aria-controls="mobile-menu"
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
      >
        <span />
        <span />
        <span />
      </button>
      <div
        id="mobile-menu"
        className={`mobile-menu${menuOpen ? " open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Main navigation"
        aria-hidden={!menuOpen}
      >
        <a href="#how" onClick={closeMenu}>How it works</a>
        <a href="#features" onClick={closeMenu}>Features</a>
        <a href="#services" onClick={closeMenu}>Online abuse</a>
        <a href="#who" onClick={closeMenu}>Who it's for</a>
        <a href="#help-now" onClick={closeMenu}>Helplines</a>
        <a href="https://app.safe4all.online" target="_blank" rel="noopener" className="btn btn-primary" onClick={closeMenu}>
          <span data-app-label>Open BEKA</span>
        </a>
      </div>
      <div id="mobile-scrim" className={`mobile-scrim${menuOpen ? " open" : ""}`} aria-hidden="true" onClick={closeMenu} />
    </>
  );
}
