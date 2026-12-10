// HTML/SVG templates for the visual identity. Each scene is drawn as separate transparent
// layers (background, headline, each element, characters) so FFmpeg can animate them independently.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const ICON_PATHS = {
  brain: '<path d="M30 14c-8 0-14 6-14 13-5 2-8 7-8 12 0 6 4 11 10 12 1 6 7 11 14 11V14Zm4 0v48c7 0 13-5 14-11 6-1 10-6 10-12 0-5-3-10-8-12 0-7-6-13-14-13Z"/>',
  robot: '<rect x="14" y="20" width="44" height="34" rx="9"/><circle cx="28" cy="36" r="5" fill="#14102B"/><circle cx="44" cy="36" r="5" fill="#14102B"/><rect x="33" y="8" width="6" height="12" rx="3"/><rect x="26" y="46" width="20" height="4" rx="2" fill="#14102B"/>',
  chat: '<path d="M10 14h52a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H30l-14 10v-10h-6a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z"/>',
  gear: '<path d="M36 8l6 2 1 8 6 3 7-4 5 5-4 7 3 6 8 1 2 6-2 6-8 1-3 6 4 7-5 5-7-4-6 3-1 8-6 2-6-2-1-8-6-3-7 4-5-5 4-7-3-6-8-1-2-6 2-6 8-1 3-6-4-7 5-5 7 4 6-3 1-8Z"/><circle cx="36" cy="36" r="10" fill="#14102B"/>',
  bolt: '<path d="M40 6 14 40h18l-6 26 28-36H36Z"/>',
  book: '<path d="M8 14c10-4 20-4 28 2v44c-8-6-18-6-28-2Zm56 0c-10-4-20-4-28 2v44c8-6 18-6 28-2Z"/>',
  warning: '<path d="M36 8 66 60H6Z"/><rect x="33" y="26" width="6" height="18" rx="3" fill="#14102B"/><circle cx="36" cy="51" r="3.5" fill="#14102B"/>',
  check: '<circle cx="36" cy="36" r="28"/><path d="m22 37 10 10 18-20" stroke="#14102B" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  cross: '<circle cx="36" cy="36" r="28"/><path d="m25 25 22 22m0-22L25 47" stroke="#14102B" stroke-width="7" stroke-linecap="round"/>',
  search: '<circle cx="30" cy="30" r="18" fill="none" stroke="currentColor" stroke-width="8"/><rect x="42" y="40" width="10" height="26" rx="5" transform="rotate(-45 47 53)"/>',
  chart: '<rect x="10" y="40" width="12" height="22" rx="3"/><rect x="30" y="26" width="12" height="36" rx="3"/><rect x="50" y="12" width="12" height="50" rx="3"/>',
  clock: '<circle cx="36" cy="36" r="28"/><path d="M36 20v17l11 7" stroke="#14102B" stroke-width="6" fill="none" stroke-linecap="round"/>',
  lock: '<rect x="14" y="30" width="44" height="34" rx="7"/><path d="M24 30v-8a12 12 0 0 1 24 0v8" stroke="currentColor" stroke-width="7" fill="none"/>',
  sparkles: '<path d="M30 6l5 17 17 5-17 5-5 17-5-17-17-5 17-5Zm24 30 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"/>',
  database: '<ellipse cx="36" cy="16" rx="24" ry="9"/><path d="M12 22v14c0 5 11 9 24 9s24-4 24-9V22c0 5-11 9-24 9s-24-4-24-9Zm0 20v14c0 5 11 9 24 9s24-4 24-9V42c0 5-11 9-24 9s-24-4-24-9Z"/>',
  arrow: '<path d="M8 30h38V16l20 20-20 20V42H8Z"/>',
  question: '<circle cx="36" cy="36" r="28"/><path d="M27 28a9 9 0 1 1 13 8c-3 2-4 3-4 7" stroke="#14102B" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="36" cy="52" r="3.5" fill="#14102B"/>',
  lightbulb: '<path d="M36 6a22 22 0 0 0-13 40v8h26v-8A22 22 0 0 0 36 6Z"/><rect x="25" y="58" width="22" height="8" rx="4"/>',
  coffee: '<path d="M10 24h42v18a18 18 0 0 1-18 18h-6A18 18 0 0 1 10 42Zm42 6h4a8 8 0 0 1 0 16h-4"/><path d="M22 6c-3 4 3 6 0 10m10-10c-3 4 3 6 0 10m10-10c-3 4 3 6 0 10" stroke="currentColor" stroke-width="3" fill="none"/>',
  money: '<rect x="6" y="18" width="60" height="36" rx="6"/><circle cx="36" cy="36" r="10" fill="#14102B"/>'
};
/** Buzi's signature: a kufi cap in woven kente stripes (original drawing, traditional Ghanaian colours). */
export function kenteHat(size = 64) {
  return `<svg viewBox="0 0 120 92" width="${size}" height="${Math.round(size * 92 / 120)}">
    <defs>
      <pattern id="kweave" width="32" height="24" patternUnits="userSpaceOnUse">
        <rect width="8" height="24" fill="#F2B705"/><rect x="8" width="8" height="24" fill="#0F7A3A"/>
        <rect x="16" width="8" height="24" fill="#E8590C"/><rect x="24" width="8" height="24" fill="#B91C1C"/>
        <rect y="10" width="16" height="4" fill="#111"/><rect x="16" y="20" width="16" height="4" fill="#111"/>
        <rect x="2" y="2" width="4" height="4" fill="#111"/><rect x="18" y="14" width="4" height="4" fill="#F2B705"/>
      </pattern>
      <pattern id="kband" width="16" height="14" patternUnits="userSpaceOnUse">
        <rect width="8" height="14" fill="#F2B705"/><rect x="8" width="8" height="14" fill="#111"/>
        <rect x="8" y="5" width="8" height="4" fill="#0F7A3A"/><rect y="5" width="8" height="4" fill="#E8590C"/>
      </pattern>
    </defs>
    <path d="M12 66C12 26 36 8 60 8s48 18 48 58Z" fill="url(#kweave)" stroke="#C9972F" stroke-width="4"/>
    <path d="M30 22C40 14 50 12 60 12" stroke="#fff" stroke-opacity=".35" stroke-width="4" fill="none" stroke-linecap="round"/>
    <rect x="6" y="62" width="108" height="20" rx="6" fill="url(#kband)" stroke="#C9972F" stroke-width="4"/>
  </svg>`;
}

/** Gold circuit traces in from the edges, like the Buzi AI Experience logo. Deterministic per seed. */
export function circuitSvg(color, seed = 1) {
  let x = seed * 9301 + 49297;
  const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const traces = [];
  for (let i = 0; i < 16; i++) {
    const left = i % 2 === 0;
    const y = 120 + rnd() * 1680;
    const run = 60 + rnd() * 160, diag = 40 + rnd() * 90, tail = 30 + rnd() * 120;
    const dir = rnd() > 0.5 ? 1 : -1;
    const x0 = left ? 0 : 1080, s = left ? 1 : -1;
    const x1 = x0 + s * run, x2 = x1 + s * diag, y2 = y + dir * diag, x3 = x2 + s * tail;
    traces.push(`<path d="M${x0} ${y.toFixed(0)}H${x1.toFixed(0)}L${x2.toFixed(0)} ${y2.toFixed(0)}H${x3.toFixed(0)}"/><circle cx="${x3.toFixed(0)}" cy="${y2.toFixed(0)}" r="7"/>`);
  }
  return `<svg class="circuit" viewBox="0 0 1080 1920" width="1080" height="1920"><g stroke="${color}" stroke-width="3" fill="none">${traces.join('')}</g></svg>`;
}

export const icon = (name, color, size = 120) =>
  `<svg viewBox="0 0 72 72" width="${size}" height="${size}" fill="${color}" style="color:${color}">${ICON_PATHS[name] || ICON_PATHS.sparkles}</svg>`;

/** Original robot characters. Poses change eyes, mouth and arms. */
export function robotSvg(who, pose, brand, size = 520) {
  const c = who === 'teacher' ? brand.colors.teacher : brand.colors.student;
  const dark = brand.colors.background;
  const eyes = {
    explaining: '<circle cx="-22" cy="0" r="11"/><circle cx="22" cy="0" r="11"/>',
    confused: '<circle cx="-22" cy="0" r="11"/><path d="M12 -6h22" stroke-width="7" stroke-linecap="round"/>',
    excited: '<path d="M-34 4l12-14 12 14M10 4l12-14 12 14" fill="none" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
    facepalm: '<path d="M-34 0h24M10 0h24" stroke-width="7" stroke-linecap="round"/>',
    thinking: '<circle cx="-22" cy="-6" r="9"/><circle cx="22" cy="-6" r="9"/>',
    glitching: '<rect x="-34" y="-10" width="24" height="20"/><rect x="10" y="-4" width="24" height="10"/>'
  }[pose] || '<circle cx="-22" cy="0" r="11"/><circle cx="22" cy="0" r="11"/>';
  const mouth = { excited: '<path d="M-20 30q20 22 40 0" fill="none" stroke-width="7" stroke-linecap="round"/>', confused: '<path d="M-16 34q8-8 16 0t16 0" fill="none" stroke-width="6" stroke-linecap="round"/>', facepalm: '<path d="M-14 34h28" stroke-width="6" stroke-linecap="round"/>' }[pose] || '<path d="M-16 30q16 12 32 0" fill="none" stroke-width="6" stroke-linecap="round"/>';
  const armR = pose === 'facepalm' ? 'M70 150 Q120 60 40 -10' : pose === 'excited' ? 'M70 150 Q140 80 150 0' : pose === 'explaining' ? 'M70 150 Q150 140 190 90' : 'M70 150 Q110 210 100 260';
  const armL = pose === 'excited' ? 'M-70 150 Q-140 80 -150 0' : 'M-70 150 Q-110 210 -100 260';
  const head = who === 'teacher'
    ? `<rect x="-95" y="-80" width="190" height="150" rx="34" fill="${c}"/><rect x="-75" y="-60" width="150" height="110" rx="20" fill="${dark}"/>
       <path d="M-70 -96 0 -130 70 -96 0 -66Z" fill="${dark}" stroke="${c}" stroke-width="6"/><path d="M50 -92v40" stroke="${brand.colors.accent}" stroke-width="6"/><circle cx="50" cy="-48" r="8" fill="${brand.colors.accent}"/>`
    : `<circle cx="0" cy="-5" r="100" fill="${c}"/><circle cx="0" cy="-5" r="74" fill="${dark}"/>
       <path d="M0 -105v-40" stroke="${c}" stroke-width="8"/><circle cx="0" cy="-150" r="14" fill="${brand.colors.accent}"/>`;
  const face = `<g fill="${who === 'teacher' ? c : brand.colors.text}" stroke="${who === 'teacher' ? c : brand.colors.text}">${eyes}${mouth}</g>`;
  const body = who === 'teacher'
    ? `<rect x="-80" y="90" width="160" height="200" rx="30" fill="${c}"/><rect x="-40" y="130" width="80" height="50" rx="10" fill="${dark}"/><path d="M-26 155h52" stroke="${brand.colors.accent}" stroke-width="6"/>`
    : `<rect x="-70" y="100" width="140" height="150" rx="60" fill="${c}"/><circle cx="0" cy="170" r="20" fill="${dark}"/>`;
  return `<svg viewBox="-260 -200 520 520" width="${size}" height="${size}">
    <path d="${armL}" stroke="${c}" stroke-width="22" fill="none" stroke-linecap="round"/><path d="${armR}" stroke="${c}" stroke-width="22" fill="none" stroke-linecap="round"/>
    ${body}${head}<g transform="translate(0 -5)">${face}</g></svg>`;
}

/** Extra room kept clear above the captions when the host circle is shown. */
const hostLift = (brand) => (brand.host?.enabled && brand.host.video ? 100 : 0);

/** Returns { css, layers: [{ id, html, role }] } for one storyboard scene. */
export function sceneLayers(board, brand, { palette = 'classic', episodeLabel = '' } = {}) {
  const C = brand.colors;
  const P = brand.palettes[palette] || brand.palettes.classic;
  const sa = brand.safeArea;
  const css = `
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1080px;height:1920px;background:transparent;font-family:'${brand.font}','Inter',system-ui,sans-serif;color:${C.text};overflow:hidden}
    .layer{position:absolute;inset:0}
    .bg{background:radial-gradient(1200px 900px at 50% 0%, ${P.backgroundAlt}, ${P.background} 70%)}
    .circuit{position:absolute;inset:0;opacity:.32}
    .circuit circle{fill:none}
    .grid{position:absolute;inset:0;background-image:linear-gradient(${C.primary}22 2px,transparent 2px),linear-gradient(90deg,${C.primary}22 2px,transparent 2px);background-size:90px 90px;mask-image:linear-gradient(transparent,#000 40%,#000 70%,transparent)}
    .blob{position:absolute;border-radius:50%;filter:blur(60px);opacity:.55}
    .brandtag{position:absolute;top:${sa.top - 120}px;left:${sa.sides}px;display:flex;gap:14px;align-items:center;font-weight:800;font-size:34px;letter-spacing:.5px;color:${C.muted}}
    .brandtag b{background:linear-gradient(180deg,#FFF1C1 0%,#F5C542 45%,#B07A1C 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
    .ep{position:absolute;top:${sa.top - 120}px;right:${sa.sides}px;font-weight:700;font-size:30px;color:${C.muted}}
    .headline{position:absolute;top:${sa.top}px;left:${sa.sides}px;right:${sa.sides}px;font-weight:900;font-size:92px;line-height:1.02;letter-spacing:-1.5px;text-transform:uppercase}
    .headline span{background:linear-gradient(180deg,#FFF1C1 0%,#F5C542 45%,#B07A1C 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
    .subline{position:absolute;top:${sa.top + 230}px;left:${sa.sides}px;right:${sa.sides}px;font-size:46px;font-weight:600;color:${C.muted}}
    .card{position:absolute;background:${C.backgroundAlt}EE;border:4px solid ${C.primary}88;border-radius:44px;padding:40px;box-shadow:0 30px 80px #0008}
    .cell{display:flex;gap:30px;align-items:center}
    .cell .t{font-weight:900;font-size:54px;color:${C.accent}}
    .cell .d{font-size:42px;font-weight:600;margin-top:6px;line-height:1.15}
    .num{flex:0 0 auto;width:110px;height:110px;border-radius:50%;background:linear-gradient(180deg,#F5C542,#B07A1C);color:#0A0A0A;display:grid;place-items:center;font-weight:900;font-size:60px}
    .bubble{position:absolute;max-width:780px;padding:34px 42px;border-radius:42px;font-size:46px;font-weight:600;line-height:1.2}
    .bubble.human{right:${sa.sides}px;background:${C.accent};color:#0A0A0A;border-bottom-right-radius:10px}
    .bubble.ai{left:${sa.sides}px;background:#fff;color:#0A0A0A;border-bottom-left-radius:10px}
    .bubble small{display:block;font-size:30px;opacity:.7;margin-bottom:8px;font-weight:800}
    .cmp{top:${sa.top + 280}px;width:440px;height:${1920 - brand.captions.safeBottomPx - 230 - hostLift(brand) - sa.top - 280}px;overflow:hidden}
    .cmp h3{font-size:50px;font-weight:900;margin-bottom:24px}
    .cmp li{font-size:42px;font-weight:600;line-height:1.2;margin:0 0 22px 0;list-style:none}
    .stat{position:absolute;top:520px;left:0;right:0;text-align:center}
    .stat .v{font-size:230px;font-weight:900;background:linear-gradient(180deg,#FFF1C1 0%,#F5C542 45%,#B07A1C 100%);-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:-6px;line-height:1}
    .stat .l{font-size:66px;font-weight:800;margin-top:24px;padding:0 ${sa.sides}px}
    .robot{position:absolute}
    .logo{position:absolute;top:340px;left:0;right:0;text-align:center;font-size:120px;font-weight:900;line-height:1;letter-spacing:-3px}
    .logo span{background:linear-gradient(180deg,#FFF1C1 0%,#F5C542 45%,#B07A1C 100%);-webkit-background-clip:text;background-clip:text;color:transparent}`;

  const layers = [];
  const add = (id, html, role = 'element') => layers.push({ id, role, html: `<div class="layer">${html}</div>` });
  const blobs = `<div class="blob" style="width:760px;height:760px;left:160px;top:-260px;background:${C.primary};opacity:.28"></div><div class="blob" style="width:600px;height:600px;right:-260px;top:1250px;background:${C.primary};opacity:.18"></div>`;
  add('bg', `<div class="layer bg"></div>${blobs}${circuitSvg(C.primary, (board.index ?? 0) + 3)}<div class="brandtag">${kenteHat(64)}<span>BUZI <b>AI EXPERIENCE</b></span></div><div class="ep">${esc(episodeLabel)}</div>`, 'background');

  const headline = (text) => {
    const words = esc(text).split(' ');
    const last = words.pop();
    return `<div class="headline">${words.join(' ')} <span>${last || ''}</span></div>`;
  };
  if (board.headline && !['big_stat', 'title_card', 'kinetic_text'].includes(board.layout)) add('headline', headline(board.headline), 'headline');
  if (board.subline && board.layout !== 'title_card') add('subline', `<div class="subline">${esc(board.subline)}</div>`, 'headline');

  const top0 = sa.top + 280;
  // Captions occupy the band above the bottom safe area; content must end above it.
  const contentBottom = 1920 - brand.captions.safeBottomPx - 230 - hostLift(brand);
  const avail = contentBottom - top0;
  switch (board.layout) {
    case 'bento_grid': {
      const cells = board.cells.slice(0, 4);
      cells.forEach((c, i) => {
        const wide = cells.length === 3 && i === 0;
        const col = wide ? 0 : (cells.length === 3 ? (i - 1) % 2 : i % 2);
        const row = wide ? 0 : (cells.length === 3 ? 1 : Math.floor(i / 2));
        const w = wide ? 900 : 435, left = sa.sides + col * 465, rowH = Math.floor((avail - 24) / 2);
        add(`cell${i}`, `<div class="card" style="left:${left}px;top:${top0 + row * (rowH + 24)}px;width:${w}px;height:${rowH}px;display:flex;flex-direction:column;justify-content:space-between">${icon(c.icon, C.accent, 130)}<div><div class="cell"><div class="t">${esc(c.label)}</div></div><div class="cell"><div class="d">${esc(c.detail)}</div></div></div></div>`);
      });
      break;
    }
    case 'steps': {
      board.cells.slice(0, 4).forEach((c, i, all) => {
        const h = Math.min(290, Math.floor((avail - (all.length - 1) * 24) / all.length));
        add(`cell${i}`, `<div class="card cell" style="left:${sa.sides}px;right:${sa.sides}px;top:${top0 + i * (h + 24)}px;height:${h}px;padding:28px 40px"><div class="num">${i + 1}</div>${icon(c.icon, C.teacher, 96)}<div><div class="t">${esc(c.label)}</div><div class="d">${esc(c.detail)}</div></div></div>`);
      });
      break;
    }
    case 'chat': {
      let y = top0 + 20;
      board.chat.slice(0, 4).forEach((m, i) => {
        if (y > contentBottom - 200) return;
        add(`msg${i}`, `<div class="bubble ${m.from}" style="top:${y}px"><small>${m.from === 'ai' ? 'AI' : 'YOU'}</small>${esc(m.text)}</div>`);
        y += 120 + Math.ceil(m.text.length / 26) * 58;
      });
      break;
    }
    case 'split_compare': {
      const k = board.compare;
      add('left', `<div class="card cmp" style="left:${sa.sides}px;border-color:${C.bad}"><h3 style="color:${C.bad}">${icon('cross', C.bad, 70)}<br>${esc(k.left_title)}</h3><ul>${k.left_points.slice(0, 3).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>`);
      add('right', `<div class="card cmp" style="right:${sa.sides}px;border-color:${C.good}"><h3 style="color:${C.good}">${icon('check', C.good, 70)}<br>${esc(k.right_title)}</h3><ul>${k.right_points.slice(0, 3).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>`);
      break;
    }
    case 'big_stat':
      add('headline', `<div class="headline" style="text-align:center">${esc(board.headline)}</div>`, 'headline');
      add('stat', `<div class="stat"><div class="v">${esc(board.stat.value)}</div><div class="l">${esc(board.stat.label)}</div></div>`);
      break;
    case 'title_card':
      add('title', `<div class="logo">${esc(board.headline).split(' ').slice(0, -1).join(' ')}<br><span>${esc(board.headline.split(' ').slice(-1)[0] || '')}</span></div>${board.subline ? `<div class="subline" style="top:640px;text-align:center">${esc(board.subline)}</div>` : ''}`, 'headline');
      break;
    case 'kinetic_text': {
      // Words are grouped two per line; each line is its own layer so lines enter one after another.
      const words = esc(board.headline || board.subline).split(' ').slice(0, 10);
      const rows = [];
      for (let i = 0; i < words.length; i += 2) rows.push(words.slice(i, i + 2).join(' '));
      const lineH = Math.min(210, Math.floor((contentBottom - sa.top) / rows.length));
      const longest = Math.max(...rows.map((r) => r.length));
      const fontPx = Math.min(Math.round(lineH * 0.8), Math.floor((1080 - 2 * sa.sides) / (longest * 0.66)));
      rows.forEach((r, i) => {
        add(`word${i}`, `<div style="position:absolute;left:${sa.sides}px;right:${sa.sides}px;top:${sa.top + i * lineH}px;white-space:nowrap;font-size:${fontPx}px;line-height:1;font-weight:900;text-transform:uppercase;letter-spacing:-2px;color:${i % 2 ? C.accent : C.text}">${r}</div>`);
      });
      break;
    }
    default:
      break;
  }

  // Characters: large on character moments and title cards, small under a big stat, never over content or captions.
  const roomy = ['character_moment', 'title_card', 'big_stat'];
  if (board.character !== 'none' && roomy.includes(board.layout)) {
    const size = board.layout === 'big_stat' ? 300 : 470;
    const y = contentBottom - size;
    const both = board.character === 'both';
    const pos = (who) => (both ? (who === 'teacher' ? 60 : 540) : 1080 / 2 - size / 2);
    if (board.character === 'teacher' || both) add('teacher', `<div class="robot" style="left:${pos('teacher')}px;top:${y}px">${robotSvg('teacher', board.character_pose, brand, size)}</div>`, 'character');
    if (board.character === 'student' || both) {
      const pose = both && board.character_pose === 'facepalm' ? 'excited' : board.character_pose;
      add('student', `<div class="robot" style="left:${pos('student')}px;top:${y + 30}px">${robotSvg('student', pose, brand, size * 0.9)}</div>`, 'character');
    }
  }
  return { css, layers };
}

export function coverHtml({ title, brand, episodeLabel = '', width = 1080, height = 1920 }) {
  const C = brand.colors;
  const words = esc(title).toUpperCase().split(' ');
  return `<!DOCTYPE html><html><head><style>
    *{margin:0;box-sizing:border-box} body{width:${width}px;height:${height}px;font-family:'${brand.font}',system-ui,sans-serif;
    background:radial-gradient(${width}px ${height * 0.6}px at 30% 20%, ${C.backgroundAlt}, ${C.background});color:${C.text};overflow:hidden;position:relative}
    h1{position:absolute;left:7%;right:7%;top:${height > width ? '14%' : '10%'};font-size:${height > width ? 140 : 96}px;line-height:.98;font-weight:900;letter-spacing:-3px}
    h1 span{background:linear-gradient(180deg,#FFF1C1 0%,#F5C542 45%,#B07A1C 100%);-webkit-background-clip:text;background-clip:text;color:transparent} .circuit{position:absolute;left:0;top:0;width:100%;height:100%;opacity:.3} .tag{display:flex;gap:16px;align-items:center;position:absolute;left:7%;bottom:5%;font-size:${height > width ? 44 : 34}px;font-weight:800;color:${C.muted}}
    .r{position:absolute;right:${height > width ? '-2%' : '2%'};bottom:${height > width ? '12%' : '-6%'}}
  </style></head><body>${circuitSvg(C.primary, 7).replace('<svg ', '<svg preserveAspectRatio="none" ')}<h1>${words.slice(0, -1).join(' ')} <span>${words.slice(-1)[0] || ''}</span></h1>
  <div class="r">${robotSvg('student', 'confused', brand, height > width ? 700 : 460)}</div><div class="tag">${kenteHat(height > width ? 80 : 60)}<span>BUZI AI EXPERIENCE</span></div></body></html>`;
}
