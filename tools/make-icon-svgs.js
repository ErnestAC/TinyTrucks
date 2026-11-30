// Generates the Tiny Trucks icon SVGs (single source of truth for web + Android).
//   node tools/make-icon-svgs.js
// Writes assets/icon/icon.svg (full rounded icon), icon-foreground.svg and icon-background.svg
// (Android adaptive-icon layers; the foreground keeps the truck inside the 66% safe zone).
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'assets', 'icon');
fs.mkdirSync(out, { recursive: true });

const defs = `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2f6bff"/>
      <stop offset="1" stop-color="#8a2cf2"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffd84a" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#ffd84a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75">
      <stop offset="0.6" stop-color="#0a0630" stop-opacity="0"/>
      <stop offset="1" stop-color="#0a0630" stop-opacity="0.5"/>
    </radialGradient>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a1572" stop-opacity="0.75"/>
      <stop offset="1" stop-color="#12093d" stop-opacity="0.9"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe55c"/>
      <stop offset="0.55" stop-color="#ffc21a"/>
      <stop offset="1" stop-color="#ff8f00"/>
    </linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3a5a94"/>
      <stop offset="1" stop-color="#0f1a33"/>
    </linearGradient>
    <radialGradient id="rim" cx="0.4" cy="0.35" r="0.7">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#aab4c0"/>
    </radialGradient>
    <linearGradient id="speed" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.85"/>
    </linearGradient>
    <linearGradient id="flag" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="#ff4a4a"/>
      <stop offset="1" stop-color="#d81b3c"/>
    </linearGradient>
  </defs>`;

// Background with a curved track surface + red/white kerb. `gy` = where the truck's wheels meet the
// ground in this variant, so the truck always sits on the track (it's drawn at different scales).
const background = (gy) => `
  <rect width="512" height="512" fill="url(#bg)"/>
  <circle cx="256" cy="${gy - 120}" r="230" fill="url(#glow)"/>
  <path d="M-10 ${gy + 18} Q256 ${gy - 24} 522 ${gy + 18} L522 522 L-10 522 Z" fill="url(#ground)"/>
  <path d="M-10 ${gy + 18} Q256 ${gy - 24} 522 ${gy + 18}" fill="none" stroke="#ffffff" stroke-width="11"/>
  <path d="M-10 ${gy + 18} Q256 ${gy - 24} 522 ${gy + 18}" fill="none" stroke="#ff3b4f" stroke-width="11" stroke-dasharray="30 30"/>
  <rect width="512" height="512" fill="url(#vignette)"/>`;

const wheel = (cx, cy) => {
  const holes = [0, 1, 2, 3, 4].map((i) => {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    return `<circle cx="${(cx + Math.cos(a) * 24).toFixed(1)}" cy="${(cy + Math.sin(a) * 24).toFixed(1)}" r="8" fill="#56606c"/>`;
  }).join('');
  return `
    <g>
      <circle cx="${cx}" cy="${cy}" r="77" fill="#121212"/>
      <circle cx="${cx}" cy="${cy}" r="70" fill="none" stroke="#2c2c2c" stroke-width="15" stroke-dasharray="15 10"/>
      <circle cx="${cx}" cy="${cy}" r="56" fill="#1d1d1d"/>
      <path d="M${cx - 52} ${cy - 30} A 60 60 0 0 1 ${cx + 10} ${cy - 60}" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="7" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="42" fill="url(#rim)"/>
      <circle cx="${cx}" cy="${cy}" r="42" fill="none" stroke="#7d8894" stroke-width="3"/>
      ${holes}
      <circle cx="${cx}" cy="${cy}" r="12" fill="#ffcc00" stroke="#b07a00" stroke-width="2"/>
    </g>`;
};

const speedLine = (x1, x2, y, w) => `<path d="M${x1} ${y} L${x2} ${y - w} Q${x2 + w + 2} ${y} ${x2} ${y + w} Z" fill="url(#speed)"/>`;

// The truck, drawn facing right (moving right); bounding box centre is about (232, 262).
// It's pitched nose-up a few degrees around the rear tyre's contact point, as if accelerating.
const truck = `
    <ellipse cx="270" cy="432" rx="205" ry="15" fill="#000" opacity="0.35"/>
    <g fill="#ffe9c2">
      <circle cx="74" cy="404" r="30" opacity="0.75"/>
      <circle cx="38" cy="384" r="21" opacity="0.55"/>
      <circle cx="104" cy="424" r="20" opacity="0.8"/>
      <circle cx="16" cy="410" r="13" opacity="0.4"/>
    </g>
    ${speedLine(2, 92, 196, 6)}${speedLine(-10, 84, 240, 7)}${speedLine(22, 90, 284, 5)}
    <g transform="rotate(-5 166 429)">
      <g stroke="#ffcc00" stroke-width="12" stroke-linecap="round">
        <line x1="150" y1="300" x2="170" y2="352"/>
        <line x1="372" y1="300" x2="352" y2="352"/>
      </g>
      <!-- antenna leans back; the pennant streams BEHIND the truck (to the left) -->
      <line x1="144" y1="224" x2="114" y2="84" stroke="#151515" stroke-width="6" stroke-linecap="round"/>
      <circle cx="114" cy="83" r="6" fill="#151515"/>
      <path d="M115 90 C100 80 84 98 58 90 C64 101 63 111 56 122 C80 130 96 114 117 121 Z" fill="url(#flag)"/>
      <path d="M115 97 C100 89 86 104 66 99" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="3" stroke-linecap="round"/>
      <!-- body -->
      <path d="M96 296 L110 238 Q114 224 130 222 L212 218 L240 168 Q246 158 258 158 L330 158 Q344 158 350 170 L374 216 L414 222 Q428 224 430 240 L436 294 Q436 312 418 312 L114 314 Q96 314 96 296 Z" fill="url(#body)" stroke="#7a3d00" stroke-width="5" stroke-linejoin="round"/>
      <path d="M258 165 L330 165" stroke="#ffffff" stroke-opacity="0.5" stroke-width="5" stroke-linecap="round"/>
      <path d="M126 231 L206 227" stroke="#ffffff" stroke-opacity="0.45" stroke-width="5" stroke-linecap="round"/>
      <path d="M372 226 L410 230" stroke="#ffffff" stroke-opacity="0.45" stroke-width="5" stroke-linecap="round"/>
      <path d="M250 176 L322 176 Q330 176 334 184 L352 214 L224 216 L242 184 Q245 177 250 176 Z" fill="url(#glass)"/>
      <path d="M258 182 L292 182 L272 210 L240 210 Z" fill="#ffffff" opacity="0.2"/>
      <rect x="118" y="258" width="306" height="16" rx="8" fill="#1a2a52"/>
      <rect x="410" y="232" width="22" height="15" rx="5" fill="#fffbe0"/>
      <rect x="99" y="236" width="11" height="20" rx="4" fill="#ff3b4f"/>
      <!-- race number on the door -->
      <circle cx="262" cy="262" r="23" fill="#ffffff" stroke="#1a2a52" stroke-width="5"/>
      <text x="262" y="275" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="36" fill="#1a2a52">7</text>
      <!-- wheel wells: dark cut-outs in the body, edged by a fender arch that follows the tyre -->
      ${[166, 356].map((cx) => `
      <path d="M${cx - 75} 313 A 84 84 0 0 1 ${cx + 75} 313 Z" fill="#24140a"/>
      <path d="M${cx - 75} 313 A 84 84 0 0 1 ${cx + 75} 313" fill="none" stroke="#1a2a52" stroke-width="11" stroke-linecap="round"/>`).join('')}
      ${wheel(166, 352)}
      ${wheel(356, 352)}
    </g>`;

// Where the wheels touch the ground for a given truck scale (truck is centred on (256, 262)).
const groundAt = (scale) => Math.round(262 + (429 - 262) * scale) - 14;

const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}${inner}\n</svg>\n`;

// Full icon: rounded square with the truck large.
fs.writeFileSync(path.join(out, 'icon.svg'), svg(`
  <clipPath id="round"><rect width="512" height="512" rx="116"/></clipPath>
  <g clip-path="url(#round)">${background(groundAt(0.9))}
    <g transform="translate(256 262) scale(0.9) translate(-232 -262)">${truck}
    </g>
  </g>`));

// Adaptive layers (full-bleed; the launcher applies its own mask).
fs.writeFileSync(path.join(out, 'icon-background.svg'), svg(background(groundAt(0.6))));
fs.writeFileSync(path.join(out, 'icon-foreground.svg'), svg(`
  <g transform="translate(256 262) scale(0.6) translate(-232 -262)">${truck}
  </g>`));
// Legacy round launcher icon.
fs.writeFileSync(path.join(out, 'icon-round.svg'), svg(`
  <clipPath id="circ"><circle cx="256" cy="256" r="256"/></clipPath>
  <g clip-path="url(#circ)">${background(groundAt(0.78))}
    <g transform="translate(256 262) scale(0.78) translate(-232 -262)">${truck}
    </g>
  </g>`));
// Maskable web icon (PWA): background + safe-zone foreground in one image.
fs.writeFileSync(path.join(out, 'icon-maskable.svg'), svg(`${background(groundAt(0.6))}
  <g transform="translate(256 262) scale(0.6) translate(-232 -262)">${truck}
  </g>`));
console.log('wrote', fs.readdirSync(out).join(', '));
