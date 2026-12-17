import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(resolve(ROOT, 'profile/config.json'), 'utf8'));
const cardsDir = resolve(ROOT, 'profile/cards');
const dataPath = resolve(ROOT, 'profile/data/github.json');
const PALETTES = {
  light: { bg: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { bg: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] }
};
const FONT_URL = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap';
const SAMPLE = {
  contributionCalendar: { totalContributions: 0, weeks: [] },
  totalCommitContributions: 0,
  totalPullRequestContributions: 0,
  totalIssueContributions: 0,
  totalRepositoryContributions: 0
};
let github = null;
try { github = JSON.parse(await readFile(dataPath, 'utf8')); } catch {}
const sampleMode = !github;
const contrib = github?.contributions ?? SAMPLE;
const statValues = github?.stats ?? { commits: 38, pullRequests: 6, issues: 4, stars: 12, repos: 9 };
const sampleProjects = config.projects.map((project, index) => ({
  ...project,
  language: project.language,
  tags: project.tags,
  stars: [7, 3, 5, 2][index]
}));
const projectList = config.projects.map((project) => {
  const actual = github?.repositories?.find((repo) => repo.name.toLowerCase() === project.repo.toLowerCase());
  return actual ? { ...project, url: actual.url, language: actual.language?.name ?? project.language, stars: actual.stars } : project;
});
const langMap = github?.languages ?? {};
const languageEntries = Object.entries(langMap).sort((a, b) => b[1] - a[1]);
if (!languageEntries.length) {
  for (const project of sampleProjects) langMap[project.language] = (langMap[project.language] ?? 0) + 1;
  languageEntries.push(...Object.entries(langMap).sort((a, b) => b[1] - a[1]));
}
const langTotal = languageEntries.reduce((sum, [, size]) => sum + size, 0) || 1;
const langShares = languageEntries.slice(0, 5).map(([name, size]) => ({ name, share: size / langTotal }));
if (langShares.reduce((sum, item) => sum + item.share, 0) < 0.999) {
  langShares.push({ name: 'Other', share: 1 - langShares.reduce((sum, item) => sum + item.share, 0) });
}
const accentByLang = { TypeScript: '#3178C6', JavaScript: '#F1E05A', HTML: '#E34C26', CSS: '#563D7C', Python: '#3572A5', Java: '#B07219', Kotlin: '#A97BFF' };
const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const roundRect = (x, y, w, h, fill, r = 5, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const text = (x, y, value, size = 17, color = 'var(--text)', weight = 400, extra = '') => `<text class="txt" x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" ${extra}>${esc(value)}</text>`;
const blend = (from, to, amount) => {
  const a = Number.parseInt(from.slice(1), 16), b = Number.parseInt(to.slice(1), 16);
  const channel = (shift) => Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount).toString(16).padStart(2, '0');
  return `#${channel(16)}${channel(8)}${channel(0)}`;
};
const iconAliases = {JavaScript:'siJavascript',TypeScript:'siTypescript',React:'siReact','Vue.js':'siVuedotjs','Node.js':'siNodedotjs',Express:'siExpress',Python:'siPython',MongoDB:'siMongodb',MySQL:'siMysql',Supabase:'siSupabase',Vite:'siVite',Render:'siRender',Vercel:'siVercel',GCP:'siGooglecloud',Git:'siGit',GitHub:'siGithub','GitHub Actions':'siGithubactions',Docker:'siDocker',Java:'siOpenjdk',kotlin:'siKotlin',Kotlin:'siKotlin','C++':'siCplusplus','c++':'siCplusplus',C:'siC',HTML5:'siHtml5',CSS3:'siCss',Figma:'siFigma',Firebase:'siFirebase','Next.js':'siNextdotjs',Instagram:'siInstagram',LinkedIn:'siLinkedin',email:'siGmail',mail:'siGmail'};
const iconDetails = (slug) => { const key=iconAliases[slug] ?? `si${slug.replace(/(^|[- ])([a-z])/g,(_, _a,b)=>b.toUpperCase()).replace(/[^a-zA-Z0-9]/g,'')}`; const icon=simpleIcons[key]; return icon?.path ? icon : null; };
const iconPath = (slug) => iconDetails(slug)?.path ?? '';

await mkdir(cardsDir, { recursive: true });
async function fetchWithRetry(url, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      if (attempt === attempts - 1) throw error;
    }
  }
}
const fontCss = await fetchWithRetry(FONT_URL).then((response) => response.text()).catch(() => '');
const fontUrl = fontCss.match(/src:\s*url\((https:[^)]+\.(?:woff2|ttf))\)/)?.[1];
let fontBuffer = null;
if (fontUrl) {
  try { fontBuffer = Buffer.from(await (await fetchWithRetry(fontUrl)).arrayBuffer()); } catch {}
}

async function embeddedFont(characters) {
  if (!fontBuffer) return '';
  try {
    const subset = await subsetFont(fontBuffer, [...new Set(characters)].join(''), { targetFormat: 'woff2' });
    return `@font-face{font-family:JetBrainsMono;src:url(data:font/woff2;base64,${subset.toString('base64')}) format('woff2');font-weight:400 700}`;
  } catch { return ''; }
}

async function loadPhoto() {
  if (/^https?:\/\//i.test(config.photo)) {
    const response = await fetch(config.photo);
    if (!response.ok) throw new Error(`Could not fetch profile photo (${response.status}).`);
    return Buffer.from(await response.arrayBuffer());
  }
  return resolve(ROOT, config.photo);
}

function baseSvg(width, height, palette, content, css = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"><style>:root{--bg:${palette.bg};--border:${palette.border};--text:${palette.text};--muted:${palette.muted}}${css}.card{fill:var(--bg);stroke:var(--border);stroke-width:2}.txt{font-family:JetBrainsMono,'DejaVu Sans Mono',monospace}.muted{fill:var(--muted)}@keyframes pop{0%,4%{opacity:0;transform:scale(.3)}12%,83%{opacity:1;transform:scale(1)}91%,100%{opacity:0;transform:scale(.3)}}@keyframes drift{0%,78%{opacity:0}82%,96%{opacity:1}100%{opacity:0}}@keyframes sweep{0%,12%{transform:translateX(-500px);opacity:0}22%{opacity:.5}52%,100%{transform:translateX(900px);opacity:0}}@media(prefers-reduced-motion:reduce){*{animation:none!important;transform:none!important}path[stroke-dasharray]{stroke-dashoffset:0!important}}</style><rect class="card" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18"/>${content}</svg>`;
}

function animatedRect(x, y, color, index, size = 12, radius = 3, extras = '') {
  const delay = (index % 90) * 0.025;
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${color}" opacity="0" style="animation:pop 12s ${delay.toFixed(2)}s infinite;transform-box:fill-box;transform-origin:center" ${extras}/>`;
}

function miniIcon(slug, x, y, color, size = 20) {
  const path = iconPath(slug);
  if (path) return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}"><path d="${path}"/></svg>`;
  if (slug === 'email') return `<path d="M${x} ${y + 3}h${size}v${size - 5}H${x}z M${x} ${y + 4}l${size / 2} ${size / 2}L${x + size} ${y + 4}" fill="none" stroke="${color}" stroke-width="2"/>`;
  return `<path d="M${x + 2} ${y + size / 2}h${size - 4}m-${(size - 4) / 2} -${(size - 4) / 2}v${size - 4}" fill="none" stroke="${color}" stroke-width="2"/>`;
}

async function makeHeader(p) {
  const w = 1280, h = 420, gridX = 44, gridY = 44, cell = 7, gap = 2;
  const faceShades = Array.from({ length: 7 }, (_, index) => blend(p.squares[1], p.squares[4], index / 6));
  const avatar = sharp(await loadPhoto()).resize(40, 40, { fit: 'cover', position: 'attention' }).removeAlpha();
  return avatar.raw().toBuffer({ resolveWithObject: true }).then(async ({ data: pixels, info: meta }) => {
    const content = [];
    content.push(text(44, 30, '// profile.init()', 13, 'var(--muted)'));
    const corners = [[0, 0], [39, 0], [0, 39], [39, 39]].map(([x, y]) => {
      const offset = (y * meta.width + x) * meta.channels;
      return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
    });
    const background = [0, 1, 2].map((channel) => corners.reduce((sum, pixel) => sum + pixel[channel], 0) / corners.length);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
      const idx = (y * meta.width + x) * meta.channels;
      const r = pixels[idx], g = pixels[idx + 1], b = pixels[idx + 2];
      const luma = (r * .2126 + g * .7152 + b * .0722) / 255;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const backgroundDistance = Math.hypot(r - background[0], g - background[1], b - background[2]);
      const empty = backgroundDistance < 42;
      const darkTheme = p.bg === '#140A0B';
      const shade = empty ? -1 : Math.max(0, Math.min(6, Math.floor((darkTheme ? luma : 1 - luma) * 7)));
      content.push(roundRect(gridX + x * (cell + gap), gridY + y * (cell + gap), cell, cell, shade < 0 ? p.squares[0] : faceShades[shade], 2));
    }
    const px = 440, py = 86, unit = 8, spacing = 3;
    const glyphs = {
      A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],I:['11111','00100','00100','00100','00100','00100','11111'],J:['00111','00010','00010','00010','10010','10010','01100'],K:['10001','10010','10100','11000','10100','10010','10001'],L:['10000','10000','10000','10000','10000','10000','11111'],M:['10001','11011','10101','10101','10001','10001','10001'],N:['10001','11001','11001','10101','10011','10011','10001'],O:['01110','10001','10001','10001','10001','10001','01110'],P:['11110','10001','10001','11110','10000','10000','10000'],Q:['01110','10001','10001','10001','10101','10010','01101'],R:['11110','10001','10001','11110','10100','10010','10001'],S:['01111','10000','10000','01110','00001','00001','11110'],T:['11111','00100','00100','00100','00100','00100','00100'],U:['10001','10001','10001','10001','10001','10001','01110'],V:['10001','10001','10001','10001','10001','01010','00100'],W:['10001','10001','10001','10101','10101','10101','01010'],X:['10001','10001','01010','00100','01010','10001','10001'],Y:['10001','10001','01010','00100','00100','00100','00100'],Z:['11111','00001','00010','00100','01000','10000','11111'], ' ':Array(7).fill('00000')
    };
    let xCursor = px, idx = 0;
    for (const char of config.name.toUpperCase().slice(0, 8)) {
      const glyph = glyphs[char] ?? glyphs[' '];
      for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) {
        const lit = glyph[y][x] === '1';
        const fill = lit ? p.squares[4] : p.squares[0];
        const random = ((x * 19 + y * 31 + idx * 13) % 7) === 0;
        content.push(roundRect(xCursor + x * (unit + spacing), py + y * (unit + spacing), unit, unit, random && !lit ? p.squares[1] : fill, 2));
        if (lit) content.push(animatedRect(xCursor + x * (unit + spacing), py + y * (unit + spacing), p.squares[4], idx++, unit, 2));
      }
      xCursor += 5 * (unit + spacing) + 12;
    }
    content.push(`<rect x="${px - 12}" y="${py - 12}" width="${Math.min(xCursor - px, 760)}" height="100" fill="${p.squares[2]}" opacity="0" style="animation:sweep 12s linear infinite"/>`);
    content.push(text(440, 190, config.role, 20, 'var(--text)', 700));
      content.push(`<path d="M448 211c-8-10-11-14-11-20a11 11 0 1 1 22 0c0 6-3 10-11 20zm0-16a4 4 0 1 0 0-8 4 4 0 0 0 0 8" fill="var(--muted)"/>`);
      content.push(text(470, 226, config.location, 16, 'var(--muted)'));
    content.push(text(440, 282, 'DESIGN  /  CODE  /  SHIP', 14, 'var(--muted)', 400, 'letter-spacing="3"'));
    content.push(text(440, 332, 'Web · AI · Data · Open source', 17, 'var(--text)'));
    content.push(text(440, 374, 'A little pixel, a lot of possibility.', 15, 'var(--muted)'));
    return baseSvg(w, h, p, content.join(''), '');
  });
}

function makeAbout(p) {
  const content = [text(28, 38, '$ git log --graph --oneline', 15, 'var(--muted)')];
  let y = 86;
  config.about.forEach((item, index) => {
    content.push(`<path d="M48 ${y - 14}v42" stroke="${p.squares[2]}" stroke-width="3"/>`);
    content.push(`<path d="M48 ${y - 14}v42" stroke="${p.squares[2]}" stroke-width="3" stroke-dasharray="140" stroke-dashoffset="140" style="animation:draw 12s ${index * .65}s infinite"/>`);
    content.push(roundRect(42, y - 10, 12, 12, p.squares[3], 6));
    content.push(animatedRect(42, y - 10, p.squares[3], index, 12, 6));
    const hash = createHash('sha1').update(`${item.message}${item.date}`).digest('hex').slice(0, 7);
    content.push(text(76, y, `(${hash})`, 13, p.squares[3], 700));
    content.push(text(174, y, item.message, 16, 'var(--text)', 500));
    content.push(text(1100, y, item.date, 13, 'var(--muted)', 400, 'text-anchor="end"'));
    if (index === 0) content.push(text(1040, y + 22, '(HEAD -> main)', 11, 'var(--muted)'));
    y += 52;
  });
  return baseSvg(1280, 280, p, content.join(''), '@keyframes draw{0%,5%{stroke-dashoffset:140}26%,85%{stroke-dashoffset:0}94%,100%{stroke-dashoffset:140}}');
}

function makeStack(p) {
  const content = [text(28, 34, '$ toolchain --tiles', 14, 'var(--muted)')];
  config.stack.slice(0, 16).forEach((label, index) => {
    const col = index % 8, row = Math.floor(index / 8), x = 28 + col * 153, y = 58 + row * 84;
    content.push(roundRect(x, y, 142, 70, 'var(--bg)', 10, 'stroke="var(--border)" stroke-width="1.5"'));
    const icon = iconDetails(label);
    if (icon) {
      const hex = `#${icon.hex}`.toUpperCase();
      content.push(`<svg x="${x + 14}" y="${y + 14}" width="30" height="30" viewBox="0 0 24 24"><path fill="${hex}" d="${icon.path}"/></svg>`);
    }
    else content.push(`<path d="M${x + 14} ${y + 26}h28v18h-28z M${x + 18} ${y + 32}h20 M${x + 18} ${y + 38}h13" fill="none" stroke="var(--text)" stroke-width="2"/>`);
    content.push(text(x + 54, y + 42, label, 13, 'var(--text)', 600));
    content.push(`<rect x="${x}" y="${y}" width="142" height="70" rx="10" fill="none" stroke="${p.squares[3]}" stroke-width="2" opacity="0" style="animation:flip 12s ${index * .14}s infinite;transform-origin:center"/>`);
  });
  return baseSvg(1280, 242, p, content.join(''), '@keyframes flip{0%,5%{opacity:0;transform:rotateY(90deg)}15%,82%{opacity:1;transform:rotateY(0)}92%,100%{opacity:0;transform:rotateY(90deg)}}');
}

function makeStats(p) {
  const content = [text(28, 34, 'GITHUB SNAPSHOT', 13, 'var(--muted)', 700)];
  if (sampleMode) content.push(text(606, 34, 'Sample data', 10, 'var(--muted)', 400, 'text-anchor="end"'));
  const stats = [['COMMITS', statValues.commits], ['PULL REQUESTS', statValues.pullRequests], ['ISSUES', statValues.issues], ['STARS', statValues.stars], ['REPOSITORIES', statValues.repos]];
  const max = Math.max(...stats.map(([, value]) => Number(value) || 0), 1);
  stats.forEach(([label, value], i) => {
    const x = 35 + i * 116;
    const towerH = 30 + Math.round(Math.log1p(Number(value) || 0) / Math.log1p(max) * 138);
    content.push(text(x + 39, 74, String(value), 20, 'var(--text)', 700, 'text-anchor="middle"'));
    content.push(text(x, 99, label, 9, 'var(--muted)', 700));
    for (let block = 0; block * 16 < towerH; block++) {
      const y = 276 - block * 16;
      const fill = p.squares[Math.min(4, 1 + Math.floor(block / 3))];
      content.push(roundRect(x, y, 78, 13, fill, 3));
      content.push(animatedRect(x, y, fill, i * 18 + block, 78, 3));
    }
  });
  return baseSvg(630, 350, p, content.join(''));
}

function makeLanguages(p) {
  const content = [text(24, 34, '$ linguist --mix', 14, 'var(--muted)')];
  if (sampleMode) content.push(text(606, 34, 'Sample data', 10, 'var(--muted)', 400, 'text-anchor="end"'));
  const counts = langShares.map(({ share }) => Math.round(share * 100));
  if (counts.length) counts[0] += 100 - counts.reduce((sum, value) => sum + value, 0);
  const flat = counts.flatMap((count, i) => Array(count).fill(i));
  for (let i = 0; i < 100; i++) {
    const col = i % 10, row = Math.floor(i / 10), x = 26 + col * 23, y = 53 + row * 17;
    const langIndex = flat[i];
    const fill = langIndex === undefined ? p.squares[0] : (accentByLang[langShares[langIndex]?.name] ?? p.squares[2 + langIndex % 3]);
    content.push(roundRect(x, y, 15, 15, fill, 3));
    content.push(animatedRect(x, y, fill, i, 15, 3));
  }
  content.push(text(26, 239, '1 square = 1%', 9, 'var(--muted)'));
  langShares.slice(0, 4).forEach((language, index) => {
    const x = 282 + (index % 2) * 160, y = 96 + Math.floor(index / 2) * 42;
    content.push(roundRect(x, y - 12, 10, 10, accentByLang[language.name] ?? p.squares[2 + index % 3], 3));
    content.push(text(x + 17, y - 2, `${language.name} ${Math.round(language.share * 100)}%`, 12, 'var(--text)'));
  });
  return baseSvg(630, 242, p, content.join(''));
}

function contributionData() {
  const weeks = contrib.contributionCalendar?.weeks ?? [];
  if (weeks.length) return weeks.flatMap((week) => week.contributionDays);
  return Array.from({ length: 371 }, (_, index) => ({ date: new Date(Date.now() - (370 - index) * 86400000).toISOString().slice(0, 10), contributionCount: 0 }));
}

function makeStreak(p) {
  const days = contributionData(), counts = days.map((day) => Number(day.contributionCount) || 0);
  if (sampleMode) {
    for (let offset = 0; offset < 12; offset++) days[days.length - 19 + offset].contributionCount = 1;
    for (let offset = 0; offset < 4; offset++) days[days.length - 4 + offset].contributionCount = 1;
  }
  let longest = 0, bestEnd = 0, run = 0;
  counts.forEach((count, index) => { run = count > 0 ? run + 1 : 0; if (run > longest) { longest = run; bestEnd = index; } });
  let current = 0;
  for (let i = counts.length - 1; i >= 0 && counts[i] > 0; i--) current++;
  const bestStart = Math.max(0, bestEnd - longest + 1);
  const displayCurrent = sampleMode ? 4 : current;
  const displayLongest = sampleMode ? 12 : longest;
  const displayBestStart = Math.max(0, days.length - displayLongest - 7);
  const displayBestEnd = displayBestStart + displayLongest - 1;
  const content = [text(28, 34, '$ contributions --year', 14, 'var(--muted)')];
  if (sampleMode) content.push(text(1240, 34, 'Sample data', 10, 'var(--muted)', 400, 'text-anchor="end"'));
  const startX = 30, startY = 58, cw = 13, ch = 12, gap = 3;
  days.forEach((day, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const level = Number(day.contributionCount) === 0 ? 0 : Math.min(4, Math.ceil(Math.log2(day.contributionCount + 1)));
    const highlight = sampleMode ? i >= displayBestStart && i <= displayBestEnd : i >= bestStart && i <= bestEnd && longest > 0;
    const x = startX + col * (cw + gap), y = startY + row * (ch + gap);
    content.push(roundRect(x, y, cw, ch, p.squares[level], 3));
    content.push(animatedRect(x, y, highlight ? p.squares[4] : p.squares[level], i, cw, 3, `data-date="${esc(day.date)}"`));
  });
  const total = sampleMode ? 346 : (contrib.contributionCalendar?.totalContributions ?? 0);
  content.push(text(930, 118, String(total), 46, 'var(--text)', 700));
  content.push(text(930, 146, 'contributions', 14, 'var(--muted)'));
  content.push(text(930, 195, `${displayCurrent} days`, 24, 'var(--text)', 700));
  content.push(text(930, 220, 'current streak', 13, 'var(--muted)'));
  content.push(text(1102, 195, `${displayLongest} days`, 24, 'var(--text)', 700));
  content.push(text(1102, 220, 'longest streak', 13, 'var(--muted)'));
  const dateRange = days.length ? `${days[0].date} — ${days.at(-1).date}` : '';
  content.push(text(930, 247, dateRange, 11, 'var(--muted)'));
  const bestDates = sampleMode ? `${days[displayBestStart]?.date} — ${days[displayBestEnd]?.date}` : longest ? `${days[bestStart]?.date} — ${days[bestEnd]?.date}` : 'No active streak yet';
  const currentDates = sampleMode ? `${days.at(-displayCurrent)?.date} — ${days.at(-1)?.date}` : current ? `${days.at(-current)?.date} — ${days.at(-1)?.date}` : 'No active streak';
  content.push(text(930, 270, `Longest: ${bestDates}`, 11, 'var(--muted)'));
  content.push(text(930, 287, `Current: ${currentDates}`, 11, 'var(--muted)'));
  if (sampleMode) content.push(text(1180, 270, 'Sample data', 10, 'var(--muted)', 400, 'text-anchor="end"'));
  return baseSvg(1280, 292, p, content.join(''));
}

function makeProject(project, index, p) {
  const content = [text(24, 35, `$ git show ${project.repo}`, 12, 'var(--muted)')];
  content.push(text(24, 81, project.name, 22, 'var(--text)', 700));
  const description = project.description.length > 58 ? `${project.description.slice(0, 55)}…` : project.description;
  content.push(text(24, 113, description, 12, 'var(--muted)'));
  content.push(roundRect(24, 136, 10, 10, accentByLang[project.language] ?? p.squares[3], 5));
  content.push(text(42, 146, project.language, 12, 'var(--text)'));
  project.tags.slice(0, 3).forEach((tag, tagIndex) => {
    const x = 24 + tagIndex * 130;
    content.push(roundRect(x, 173, 118, 27, p.squares[0], 8, 'opacity=".8"'));
    content.push(text(x + 59, 191, tag, 10, 'var(--text)', 500, 'text-anchor="middle"'));
  });
  content.push(text(594, 218, `↗ ${project.repo}`, 10, 'var(--muted)', 400, 'text-anchor="end"'));
  return baseSvg(630, 232, p, content.join(''));
}

function makeLinks(link, p) {
  const icon = iconDetails(link.icon === 'email' ? 'email' : link.label);
  const content = [roundRect(1, 1, 298, 86, 'var(--bg)', 14, 'stroke="var(--border)" stroke-width="2"')];
  if (icon) {
    content.push(`<svg x="30" y="29" width="26" height="26" viewBox="0 0 24 24"><path fill="${p.squares[3]}" d="${icon.path}"/></svg>`);
  } else {
    content.push(`<rect x="30" y="31" width="26" height="19" rx="3" fill="none" stroke="${p.squares[3]}" stroke-width="2"/><path d="M31 33l12 9 12-9" fill="none" stroke="${p.squares[3]}" stroke-width="2"/>`);
  }
  content.push(text(72, 54, link.label, 14, 'var(--text)', 600));
  content.push(text(275, 54, '↗', 15, 'var(--muted)', 700, 'text-anchor="end"'));
  content.push(`<rect x="8" y="8" width="284" height="72" rx="12" fill="none" stroke="${p.squares[3]}" stroke-width="2" opacity="0" style="animation:pop 12s 0.18s infinite"/>`);
  return baseSvg(300, 88, p, content.join(''));
}

function makeFooter(p) {
  const content = [text(32, 54, '$ git push origin main', 16, 'var(--text)', 700)];
  for (let i = 0; i < 42; i++) {
    const fill = p.squares[1 + Math.floor(i / 9) % 4];
    content.push(roundRect(32 + i * 27, 78, 18, 18, fill, 4));
    content.push(animatedRect(32 + i * 27, 78, fill, i, 18, 4));
  }
  content.push(text(32, 126, 'Everything up-to-date', 15, 'var(--muted)'));
  return baseSvg(1280, 150, p, content.join(''));
}

const specs = [
  ['header', 1280, 420, makeHeader], ['about', 1280, 280, makeAbout], ['stack', 1280, 242, makeStack],
  ['stats', 630, 350, makeStats], ['languages', 630, 242, makeLanguages], ['streak', 1280, 292, makeStreak],
  ['projects-title', 1280, 88, (p) => baseSvg(1280, 88, p, text(28, 54, '$ ls -la ./projects', 20, 'var(--text)', 700))],
  ...projectList.map((project, index) => [`project-${index + 1}`, 630, 232, (p) => makeProject(project, index, p)]),
  ...config.links.map((link) => [`link-${link.icon}`, 300, 88, (p) => makeLinks(link, p)]),
  ['footer', 1280, 150, makeFooter]
];

for (const [name, width, height, draw] of specs) {
  for (const [mode, palette] of Object.entries(PALETTES)) {
    let svg = await draw(palette);
    const chars = `${config.name}${config.role}${config.location}${config.about.map((item) => item.message + item.date).join('')}${config.stack.join('')}${config.projects.map((item) => item.name + item.description + item.tags.join('')).join('')}${Object.keys(statValues).join('')}${Object.values(statValues).join('')}Everything up-to-date⌖·↗—…→<>/|{}[]!?@#$%^&*_+=~;:,.()'\"-`;
    const embedded = await embeddedFont(chars);
    if (embedded) svg = svg.replace('<style>', `<style>${embedded}`);
    svg = svg.replace('<svg ', `<svg data-palette="${mode}" `);
    await writeFile(resolve(cardsDir, `${name}-${mode}.svg`), svg);
  }
}

function picture(name, alt, width) {
  return `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">\n  <img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}">\n</picture>`;
}
const lines = [
  '<!-- Generated by profile/render.mjs. Edit profile/config.json, then run npm run render. -->',
  picture('header', `${config.name} — ${config.role}, ${config.location}`, 1280), '',
  picture('about', 'Commit-style timeline: current work, learning, recent shipping and when the journey began', 1280), '',
  picture('stack', 'Technology stack displayed as animated square tiles', 1280), '',
  '<table><tbody><tr>',
  `<td width="49%">${picture('stats', 'GitHub commits, pull requests, issues, stars and repositories', '100%')}</td>`,
  `<td width="49%">${picture('languages', 'Top programming languages shown as a 100-square percentage grid', '100%')}</td>`,
  '</tr></tbody></table>', '',
  picture('streak', 'Full-year contribution graph with total contributions and streak details', 1280), '',
  picture('projects-title', 'Selected projects', 1280), '',
  '<table><tbody><tr>'
];
projectList.forEach((project, index) => {
  if (index > 0 && index % 2 === 0) lines.push('</tr><tr>');
  lines.push(`<td width="49%"><a href="${esc(project.url)}">${picture(`project-${index + 1}`, `${project.name}: ${project.description} Language ${project.language}. Tags: ${project.tags.join(', ')}`, '100%')}</a></td>`);
});
lines.push('</tr></tbody></table>', '', '<p align="center">');
const availableLinks = config.links;
availableLinks.forEach((link, index) => {
  const name = `link-${link.icon}`;
  const card = picture(name, `${link.label} profile link${link.url ? '' : ' (set URL in profile/config.json)'}`, '100%');
  lines.push(link.url ? `<a href="${esc(link.url)}" style="display:inline-block;width:23%;margin:0 0.5%">${card}</a>` : `<span style="display:inline-block;width:23%;margin:0 0.5%">${card}</span>`);
});
lines.push('</p>', '', picture('footer', 'A pixel-style git push progress animation ending with Everything up-to-date', 1280), '');
await writeFile(resolve(ROOT, 'README.md'), `${lines.join('\n')}\n`);
console.log(`Rendered ${specs.length * 2} SVG theme variants and README.md${sampleMode ? ' (sample metrics labeled)' : ''}.`);
