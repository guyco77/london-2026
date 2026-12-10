/* London 2026 family trip PWA. Plain JS, no build step. */
'use strict';

const TZ = 'Europe/London';
const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const STATUS = {
  booked: {label: '✅ הוזמן', cls: 'booked'},
  planned: {label: '🗓️ מתוכנן', cls: 'planned'},
  optional: {label: '✨ אופציונלי', cls: 'optional'},
  tobook: {label: '⏳ צריך להזמין', cls: 'tobook'},
  task: {label: '📝 משימה', cls: 'task'}
};
const MODE_ICON = {walk: '🚶', tube: '🚇', train: '🚆', shuttle: '🚌', bus: '🚌', taxi: '🚕', info: 'ℹ️', ticket: '🎟️'};
const WX = {0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️', 51: '🌦️', 53: '🌦️', 55: '🌧️', 61: '🌧️', 63: '🌧️', 65: '🌧️', 71: '🌨️', 73: '🌨️', 75: '❄️', 80: '🌦️', 81: '🌧️', 82: '⛈️', 95: '⛈️'};

let DATA = null;
let state = {tab: 'today', todayView: 'today', tripDay: null};
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('ldn26.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ldn26.' + k, JSON.stringify(v)); } catch {} }
};

/* ---------- time (always London) ---------- */
function londonNow() {
  const override = new URLSearchParams(location.search).get('now'); // e.g. ?now=2026-12-13T12:30 for testing
  if (override) { const [d, t = '00:00'] = override.split('T'); return {date: d, time: t.slice(0, 5)}; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).formatToParts(new Date()).map(x => [x.type, x.value]));
  return {date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`};
}
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayDiff = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
const weekday = iso => HE_DAYS[new Date(iso + 'T12:00:00Z').getUTCDay()];
const dm = iso => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}`;
const fmtAgo = ts => { const m = Math.round((Date.now() - ts) / 6e4); return m < 1 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : `לפני ${Math.round(m / 60)} שע׳`; };
const hhmm = ts => new Intl.DateTimeFormat('he-IL', {timeZone: TZ, hour: '2-digit', minute: '2-digit'}).format(ts);

function evEnd(e) { return e.end || e.time; }
function isSkipped(e) { return e.skip || (store.get('skip', {})[e.id]); }

/* next upcoming / ongoing event across the trip */
function findNext(now) {
  for (const d of DATA.days) {
    if (d.date < now.date) continue;
    for (const e of d.events) {
      if (!e.time || isSkipped(e) || e.status === 'task') continue;
      if (d.date > now.date || evEnd(e) >= now.time) return {day: d, ev: e};
    }
  }
  return null;
}

/* ---------- data ---------- */
async function loadData() {
  try {
    const r = await fetch('data.json?t=' + Date.now(), {cache: 'no-store'});
    if (!r.ok) throw new Error(r.status);
    DATA = await r.json();
    store.set('data', DATA); store.set('dataFetched', Date.now());
  } catch (err) {
    DATA = store.get('data', null);
    if (!DATA) { const r = await fetch('data.json'); DATA = await r.json(); }
  }
}

/* live info: weather (Open-Meteo, free, no key) and TfL line status. Cached with a fetch time. */
async function loadWeather() {
  const c = store.get('wx', null);
  if (c && Date.now() - c.at < 3 * 3600e3) return c;
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=51.54&longitude=-0.14&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunset&timezone=Europe%2FLondon&forecast_days=16');
    const j = await r.json(); const out = {at: Date.now(), days: {}};
    j.daily.time.forEach((t, i) => out.days[t] = {code: j.daily.weather_code[i], max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]), rain: j.daily.precipitation_probability_max[i], sunset: (j.daily.sunset[i] || '').slice(11, 16)});
    store.set('wx', out); return out;
  } catch { return c; }
}
async function loadTfl() {
  const c = store.get('tfl', null);
  if (c && Date.now() - c.at < 10 * 60e3) return c;
  try {
    const r = await fetch('https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line/Status');
    const j = await r.json();
    const bad = j.map(l => ({name: l.name, s: l.lineStatuses?.[0]?.statusSeverityDescription || '', sev: l.lineStatuses?.[0]?.statusSeverity ?? 10, reason: l.lineStatuses?.[0]?.reason || ''})).filter(l => l.sev < 10);
    const out = {at: Date.now(), total: j.length, bad};
    store.set('tfl', out); return out;
  } catch { return c; }
}

/* ---------- rendering helpers ---------- */
function chip(status) { const s = STATUS[status] || STATUS.planned; return `<span class="chip st-${s.cls}">${s.label}</span>`; }
function timeCell(e) {
  if (!e.time) return `<div class="tm"><span class="tt">${esc(e.timeText || '')}</span></div>`;
  const pre = e.approx ? '~' : '';
  return `<div class="tm">${pre}${esc(e.time)}${e.end ? `<small>עד ${e.endApprox || e.approx ? '~' : ''}${esc(e.end)}</small>` : ''}${e.tz === 'IL' ? '<small>שעון ישראל</small>' : ''}</div>`;
}
function eventCard(e, d, now, nextId) {
  const past = d.date < now.date || (d.date === now.date && e.time && evEnd(e) < now.time);
  const skipped = isSkipped(e);
  const isNext = nextId === e.id;
  const s = STATUS[e.status] || STATUS.planned;
  return `<div class="ev b-${s.cls}${isNext ? ' next' : ''}${past ? ' past' : ''}${skipped ? ' skip' : ''}" id="ev-${e.id}">
    ${isNext ? '<span class="nexttag">הבא בתור</span>' : ''}
    ${timeCell(e)}
    <div>
      <div class="ttl">${esc(e.title)}</div>
      ${e.notes ? `<div class="nt">${esc(e.notes)}</div>` : ''}
      <div class="row">
        ${chip(e.status)}
        ${skipped ? '<span class="chip st-task">🚫 לא עושים</span>' : ''}
        ${e.route ? `<button class="btn sm" data-route="${e.route}">🧭 איך מגיעים?</button>` : (e.place ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${gmaps(null, e.place)}">📍 מפה</a>` : '')}
        ${e.link ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(e.link)}">🔗 אתר</a>` : ''}
        ${e.status === 'optional' && !e.skip ? `<button class="toggle" data-skip="${e.id}">${skipped ? '↩️ בכל זאת עושים' : 'לא עושים'}</button>` : ''}
      </div>
    </div>
  </div>`;
}
const gmaps = (from, to) => `https://www.google.com/maps/dir/?api=1${from ? '&origin=' + encodeURIComponent(from) : ''}&destination=${encodeURIComponent(to)}&travelmode=transit`;
const amaps = (from, to) => `https://maps.apple.com/?${from ? 'saddr=' + encodeURIComponent(from) + '&' : ''}daddr=${encodeURIComponent(to)}&dirflg=r`;

function routeHtml(id, opts = {}) {
  const r = DATA.routes[id]; if (!r) return '';
  return `${opts.title !== false ? `<h3>🧭 ${esc(r.title)}</h3>` : ''}
  <ol class="steps">${r.steps.map((s, i) => `<li><span class="n ${s.mode}">${MODE_ICON[s.mode] || (i + 1)}</span><div><b>${i + 1}.</b> ${esc(s.text)}${s.look ? `<div><span class="look">🔎 ${esc(s.look)}</span></div>` : ''}${s.time ? `<div class="tmx">⏱ ${esc(s.time)}</div>` : ''}</div></li>`).join('')}</ol>
  <div class="maps"><a class="btn" target="_blank" rel="noopener" href="${gmaps(r.from, r.to)}">Google Maps</a><a class="btn ghost" target="_blank" rel="noopener" href="${amaps(r.from, r.to)}">Apple Maps</a></div>
  <p class="note">${r.verified ? 'המסלול מבוסס על התכנון המפורט של הטיול.' : 'המסלול הוא הצעה.'} זמנים הם הערכה. לבדוק ביום עצמו במפות או ב־TfL.</p>`;
}
function openSheet(html) { $('#sheet-content').innerHTML = html; $('#sheet').hidden = false; }
function closeSheet() { $('#sheet').hidden = true; }

function liveMeta(d, wx, tfl, now) {
  const bits = [];
  const w = wx?.days?.[d.date];
  if (w) bits.push(`<span class="pill">${WX[w.code] || '🌡️'} ${w.min}°–${w.max}° · גשם ${w.rain ?? '?'}%</span>`, `<span class="pill">🌇 שקיעה ${w.sunset}</span>`);
  else bits.push(`<span class="pill">🌡️ תחזית תופיע כשבוע לפני</span>`);
  if (tfl && d.date === now.date) {
    bits.push(tfl.bad.length ? `<span class="pill warn" data-tfl>🚇 שיבושים ב־${tfl.bad.length} קווים · ${fmtAgo(tfl.at)}</span>` : `<span class="pill ok" data-tfl>🚇 Tube תקין · נבדק ${hhmm(tfl.at)}</span>`);
  }
  return bits.join('');
}

/* ---------- screens ---------- */
let WXC = null, TFLC = null;
function renderToday() {
  const now = londonNow();
  const first = DATA.days[0].date, last = DATA.days[DATA.days.length - 1].date;
  let html = '';
  let target;
  if (now.date < first) {
    const n = dayDiff(now.date, first);
    html += `<div class="hero"><div class="countdown"><b>${n}</b>${n === 1 ? 'יום' : 'ימים'} עד לונדון ✈️</div></div>`;
    target = state.todayView === 'tomorrow' ? DATA.days[1] : DATA.days[0];
    html += `<div class="seg" style="margin-top:12px"><button data-tv="today" class="${state.todayView === 'today' ? 'on' : ''}">יום ראשון בטיול</button><button data-tv="tomorrow" class="${state.todayView === 'tomorrow' ? 'on' : ''}">היום השני</button></div>`;
  } else if (now.date > last) {
    return `<div class="hero"><div class="t">ברוכים השבים הביתה 🏠</div><div class="s">מקווים שהיה טיול מדהים.</div></div>`;
  } else {
    const want = state.todayView === 'tomorrow' ? addDays(now.date, 1) : now.date;
    target = DATA.days.find(d => d.date === want) || DATA.days[DATA.days.length - 1];
    html += `<div class="seg"><button data-tv="today" class="${state.todayView === 'today' ? 'on' : ''}">היום</button><button data-tv="tomorrow" class="${state.todayView === 'tomorrow' ? 'on' : ''}">מחר</button></div>`;
  }
  const next = findNext(now);
  html += dayBlock(target, now, next?.ev.id, true);
  if (next && next.day.date !== target.date && now.date >= first) {
    html += `<h3>הבא בתור</h3>` + eventCard(next.ev, next.day, now, next.ev.id);
  }
  html += installHint();
  return html;
}
function dayBlock(d, now, nextId, live) {
  const ix = DATA.days.indexOf(d) + 1;
  return `<div class="hero">
    <div class="d">יום ${weekday(d.date)} · ${dm(d.date)} · יום ${ix} בטיול</div>
    <div class="t">${d.emoji || ''} ${esc(d.label)}</div>
    <div class="s">${esc(d.summary || '')}</div>
    ${live ? `<div class="meta" id="live">${liveMeta(d, WXC, TFLC, now)}</div>` : ''}
  </div>
  ${d.alert ? `<div class="alert">⚠️ <span>${esc(d.alert)}</span></div>` : ''}
  <div class="list">${d.events.map(e => eventCard(e, d, now, nextId)).join('')}</div>`;
}
function isInstalled() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function phoneKind() {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inApp = /FBAN|FBAV|Instagram|Line\/|WhatsApp|wv\)|; wv/i.test(ua);
  if (ios) return {os: 'ios', inApp: inApp || /CriOS|FxiOS|EdgiOS/i.test(ua) ? (/CriOS/i.test(ua) ? 'chrome' : inApp ? 'app' : 'other') : null};
  if (/android/i.test(ua)) return {os: 'android', inApp: inApp ? 'app' : null, samsung: /SamsungBrowser/i.test(ua)};
  return {os: 'desktop'};
}
const SHARE_SVG = '<svg width="20" height="22" viewBox="0 0 20 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px"><path d="M10 15V2M5 7l5-5 5 5"/><path d="M4 11H2v11h16V11h-2"/></svg>';
function installGuideHtml() {
  const k = phoneKind();
  const step = (n, html) => `<li><span class="n">${n}</span><div>${html}</div></li>`;
  let body;
  if (k.os === 'ios') {
    body = (k.inApp === 'app' ? `<div class="alert">⚠️ פתחתם את הקישור מתוך אפליקציה (כמו וואטסאפ). קודם לחצו על ⋯ או על סמל המצפן ובחרו <b>„פתיחה ב־Safari״</b>.</div>` : '')
      + `<ol class="steps big">${[
        step(1, `לחצו על כפתור <b>השיתוף</b> ${SHARE_SVG} בתחתית המסך.<div class="tmx">לא רואים אותו? לחצו קודם על <b>⋯</b> (שלוש נקודות) ליד שורת הכתובת, ואז על „שיתוף״.</div>`),
        step(2, `גללו מעט למטה ובחרו <b>„הוספה למסך הבית״</b> <span class="look">Add to Home Screen</span>`),
        step(3, `ודאו ש„פתיחה כאפליקציית רשת״ מסומן (אם מופיע), ולחצו <b>„הוספה״</b> למעלה.`),
        step(4, `זהו! מעכשיו פותחים את <b>לונדון 2026</b> 🎡 ממסך הבית.`)].join('')}</ol>`;
  } else if (k.os === 'android') {
    body = (k.inApp ? `<div class="alert">⚠️ פתחתם את הקישור מתוך אפליקציה. לחצו על ⋮ למעלה ובחרו <b>„פתיחה ב־Chrome״</b>.</div>` : '')
      + (deferredPrompt ? `<p><button class="btn red" data-install style="font-size:17px;padding:12px 18px">📲 התקנה בלחיצה אחת</button></p><p class="note">או ידנית:</p>` : '')
      + `<ol class="steps big">${(k.samsung ? [
        step(1, `לחצו על תפריט <b>≡</b> בתחתית המסך.`),
        step(2, `בחרו <b>„הוספת דף אל״</b> ← <b>„מסך הבית״</b>.`),
        step(3, `לחצו <b>„הוספה״</b>.`)] : [
        step(1, `לחצו על <b>⋮</b> (שלוש נקודות) בפינה העליונה של Chrome.`),
        step(2, `בחרו <b>„התקנת אפליקציה״</b> או <b>„הוספה למסך הבית״</b> <span class="look">Install app / Add to Home screen</span>`),
        step(3, `לחצו <b>„התקנה״</b> (או „הוספה״) לאישור.`)]).concat(step(k.samsung ? 4 : 4, `זהו! מעכשיו פותחים את <b>לונדון 2026</b> 🎡 ממסך הבית.`)).join('')}</ol>`;
  } else {
    body = `<p>את האפליקציה מתקינים בטלפון: פתחו את הקישור באייפון (Safari) או באנדרואיד (Chrome) ותופיע הדרכה.</p>`;
  }
  return `<div class="guide"><div class="gicon"><img src="icons/icon-192.png" alt="" width="64" height="64"></div>
    <h2 style="text-align:center;margin-top:8px">שמים את לונדון 2026 במסך הבית</h2>
    <p style="text-align:center;margin-top:0">${k.os === 'ios' ? '📱 הדרכה לאייפון' : k.os === 'android' ? '📱 הדרכה לאנדרואיד' : ''} · כך הלו״ז זמין בלחיצה אחת, גם בלי אינטרנט.</p>
    ${body}
    <div class="maps" style="justify-content:center;margin-top:14px"><button class="btn ghost" data-close data-guidelater>אחר כך</button></div></div>`;
}
function maybeShowGuide() {
  if (isInstalled() || phoneKind().os === 'desktop') return;
  const last = store.get('guideShown', 0);
  if (Date.now() - last < 20 * 3600e3) return;
  store.set('guideShown', Date.now());
  openSheet(installGuideHtml());
}
function installHint() {
  if (isInstalled() || store.get('hideInstall', false)) return '';
  return `<div class="install"><b>📲 עוד לא במסך הבית?</b> <span class="note">כך האפליקציה נפתחת מהר ועובדת בלי אינטרנט.</span>
  <div class="maps"><button class="btn" data-guide>איך מתקינים</button><button class="toggle" data-hideinstall>הסתר</button></div></div>`;
}

function renderTrip() {
  const now = londonNow();
  if (!state.tripDay) state.tripDay = DATA.days.find(d => d.date === now.date)?.date || DATA.days[0].date;
  const d = DATA.days.find(x => x.date === state.tripDay);
  const all = DATA.days.flatMap(x => x.events);
  const cnt = s => all.filter(e => e.status === s).length;
  let html = `<div class="days">${DATA.days.map(x => `<button data-day="${x.date}" class="${x.date === state.tripDay ? 'on' : ''}${x.date === now.date ? ' today' : ''}"><small>${weekday(x.date)}</small><b>${dm(x.date)}</b><small>${x.emoji || ''}</small></button>`).join('')}</div>`;
  html += dayBlock(d, now, findNext(now)?.ev.id, false);
  html += `<h2>סטטוס הזמנות</h2><div class="stats">
    <div class="stat st-booked"><b>${cnt('booked')}</b>הוזמנו</div>
    <div class="stat st-tobook"><b>${cnt('tobook')}</b>צריך להזמין</div>
    <div class="stat st-optional"><b>${cnt('optional')}</b>אופציונליים</div></div>`;
  const tobook = all.filter(e => e.status === 'tobook');
  if (tobook.length) html += `<div class="card">${tobook.map(e => { const dd = DATA.days.find(x => x.events.includes(e)); return `<div class="ticket"><div><b>${esc(e.title)}</b><small>${dm(dd.date)} · ${esc(e.time || '')}</small></div>${e.link ? `<a class="btn sm red" target="_blank" rel="noopener" href="${esc(e.link)}">להזמנה</a>` : ''}</div>`; }).join('')}</div>`;
  const groups = {high: '🔴 דחוף', trip: '🧳 בזמן הטיול', decide: '🤔 החלטות פתוחות'};
  const dotc = {high: 'var(--red)', trip: 'var(--planned)', decide: 'var(--optional)'};
  html += `<h2>משימות פתוחות</h2>`;
  for (const [g, name] of Object.entries(groups)) {
    const ts = DATA.tasks.filter(t => t.priority === g); if (!ts.length) continue;
    html += `<h3>${name}</h3><div class="card">${ts.map(t => `<div class="task${t.done ? ' done' : ''}"><span class="dot" style="background:${dotc[g]}"></span><div>${t.done ? '✅ ' : ''}${esc(t.text)}${t.link ? ` · <a target="_blank" rel="noopener" href="${esc(t.link)}">קישור</a>` : ''}</div></div>`).join('')}</div>`;
  }
  html += `<p class="note">רק ההורים מעדכנים את הלו״ז. כל עדכון מופיע אצל כולם בפתיחה הבאה של האפליקציה. „לא עושים״ נשמר רק במכשיר שבו סימנתם.</p>`;
  return html;
}

function renderNav() {
  const now = londonNow();
  let html = `<h2>🧭 איך מגיעים</h2><p class="note">הוראות צעד אחר צעד לכל מעבר. לחצו לפתיחה.</p>`;
  for (const d of DATA.days) {
    const ids = [...new Set(d.events.map(e => e.route).filter(Boolean))];
    if (!ids.length) continue;
    html += `<h3>${d.emoji || ''} ${weekday(d.date)} ${dm(d.date)}${d.date === now.date ? ' · היום' : ''}</h3>`;
    html += ids.map(id => { const r = DATA.routes[id]; return `<details class="route"${d.date === now.date ? ' open' : ''}><summary><span>${esc(r.title)}<small>${r.steps.length} שלבים</small></span><span>▾</span></summary><div class="inner">${routeHtml(id, {title: false})}</div></details>`; }).join('');
  }
  html += `<h2>🏨 המלון</h2><div class="card"><b>${esc(DATA.hotel.name)}</b><br>${esc(DATA.hotel.address)}<div class="maps"><a class="btn" target="_blank" rel="noopener" href="${gmaps(null, DATA.hotel.q)}">ניווט למלון</a><a class="btn ghost" target="_blank" rel="noopener" href="${amaps(null, DATA.hotel.q)}">Apple Maps</a></div></div>`;
  const tix = DATA.days.flatMap(d => d.events.filter(e => e.ticket).map(e => ({e, d})));
  html += `<h2>🎟️ כרטיסים</h2><div class="card">${tix.map(({e, d}) => `<div class="ticket"><div><b>${esc(e.title)}</b><small>${weekday(d.date)} ${dm(d.date)}${e.time ? ' · ' + e.time : ''}</small></div>${chip(e.status)}</div>`).join('')}</div>
  <div class="card"><b>🔒 איפה הכרטיסים עצמם?</b><p style="margin:6px 0 0">הכרטיסים, הברקודים ומספרי ההזמנה <b>לא</b> נשמרים באפליקציה הזו, כדי שלא יהיו חשופים. הם נמצאים באימייל של ההורים.</p>
  <p style="margin:8px 0 0"><b>לשמירה אופליין (להורים):</b></p>
  <ul style="margin:4px 0 0;padding-inline-start:20px"><li>iPhone: לפתוח את ה־PDF מהמייל ← שיתוף ← „שמירה בקבצים״ (או Apple Wallet אם יש כפתור).</li><li>Android: לפתוח את ה־PDF ← הורדה, או Google Wallet אם יש כפתור.</li><li>לבדוק במצב טיסה שהקבצים נפתחים.</li></ul></div>`;
  html += `<h2>🔗 קישורים שימושיים</h2><div class="card">${DATA.links.map(l => `<div class="ticket"><span>${esc(l.name)}</span><a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(l.url)}">פתיחה</a></div>`).join('')}</div>`;
  return html;
}

/* ---------- Ask: offline answers from the schedule + hand-off to an AI chat ---------- */
const PLACES = [
  [/הארי|פוטר|וורנר|warner|harry|אולפנ/i, ['d5-wb']], [/מלך האריות|lion|ליציאום|lyceum|תיאטרון|הצגה/i, ['d4-lionking']],
  [/absurd|אבסורד|טייגר|tiger|westfield|ווסטפילד/i, ['d4-absurd']], [/וינטר|ווינטר|winter|wonderland|פארק שעשועים|מתקנים|ice slide|מגלש/i, ['d6-ww', 'd6-slide', 'd6-rides']],
  [/sky|סקיי|גן השמיים/i, ['d7-sky']], [/מוזיאון|טבע|דינוזאור|nhm/i, ['d7-nhm']], [/london eye|לונדון איי|אייי?|גלגל/i, ['d8-eye']],
  [/ביג בן|big ben|פרלמנט|westminster/i, ['d8-bigben']], [/טוסו|tussaud|שעווה/i, ['d2-tussauds']], [/שורדיץ|shoreditch|סיור אוכל|sweetart|london lady/i, ['d3-tour']],
  [/קמדן|camden market/i, ['d9-camden']], [/טיסה|טסים|נחיתה|שדה|הית׳?רו|heathrow/i, ['d1-flight', 'd9-flight', 'd9-taxi']], [/uniqlo|יוניקלו|בגדים/i, ['d1-uniqlo']],
  [/carnaby|קרנבי/i, ['d2-carnaby']], [/covent|קובנט/i, ['d2-covent']], [/chinatown|צ׳?יינה ?טאון/i, ['d4-chinatown']], [/outernet|אאוטרנט/i, ['d2-outernet']]
];
function findEv(id) { for (const d of DATA.days) for (const e of d.events) if (e.id === id) return {d, e}; return null; }
function dayFromQ(q, now) {
  if (/מחרתיים/.test(q)) return addDays(now.date, 2);
  if (/מחר/.test(q)) return addDays(now.date, 1);
  if (/היום|עכשיו/.test(q)) return now.date;
  const m = q.match(/(\d{1,2})[./](12)/); if (m) return `2026-12-${m[1].padStart(2, '0')}`;
  for (let i = 0; i < 7; i++) if (q.includes('יום ' + HE_DAYS[i]) || q.includes('ב' + HE_DAYS[i])) return DATA.days.find(d => new Date(d.date + 'T12:00:00Z').getUTCDay() === i)?.date;
  return null;
}
function answer(q) {
  const now = londonNow();
  const inTrip = now.date >= DATA.days[0].date && now.date <= DATA.days.at(-1).date;
  const refDate = dayFromQ(q, now) || (inTrip ? now.date : DATA.days[0].date);
  let hits = []; for (const [re, ids] of PLACES) if (re.test(q)) hits.push(...ids);
  hits = hits.map(findEv).filter(Boolean);
  const day = DATA.days.find(d => d.date === refDate);
  const out = [];
  const evLine = ({d, e}) => `<b>${esc(e.title)}</b> · ${weekday(d.date)} ${dm(d.date)}${e.time ? `, ${e.approx ? '~' : ''}${e.time}` : e.timeText ? `, ${esc(e.timeText)}` : ''} ${chip(e.status)}${e.notes ? `<div class="nt">${esc(e.notes)}</div>` : ''}`;

  if (/שביתה|strike/i.test(q)) {
    out.push(`🚇 <b>שביתת Underground</b>: לפי התכנון, ב־17.12 ו־18.12 עלולים להיות שיבושים.<ul><li>17.12: נוסעים באוטובוס 24 ממרכז קמדן ל־Westminster, ומקצים 55–80 דקות מדלת לדלת.</li><li>18.12: יום קליל בקמדן. לשדה נוסעים במונית, בלי קשר לשביתה.</li><li>לבדוק מצב עדכני בערב 16.12 ובבוקר 17–18.12.</li></ul><a class="btn sm" target="_blank" rel="noopener" href="https://tfl.gov.uk/status-updates/strikes">מצב השביתה ב־TfL</a>`);
    if (TFLC) out.push(TFLC.bad.length ? `כרגע יש שיבושים ב: ${TFLC.bad.map(l => esc(l.name) + ' (' + esc(l.s) + ')').join(', ')}. <span class="note">נבדק ${fmtAgo(TFLC.at)}</span>` : `כרגע כל קווי ה־Tube תקינים. <span class="note">נבדק ${fmtAgo(TFLC.at)}</span>`);
    return out;
  }
  if (/כרטיס|הזמנו|הוזמן|הזמנה|qr|ברקוד/i.test(q) && !hits.length) {
    const tb = DATA.days.flatMap(d => d.events.filter(e => e.status === 'tobook').map(e => ({d, e})));
    out.push(`🎟️ הכרטיסים עצמם נמצאים באימייל של ההורים (לא באפליקציה). עוד צריך להזמין:` + tb.map(x => `<div style="margin-top:6px">${evLine(x)}</div>`).join(''));
    return out;
  }
  if (/לאכול|אוכל|ארוח|רעב|צהריים|ערב/.test(q)) {
    const meals = (day?.events || []).filter(e => /ארוח|אוכל|צהריים|ערב|לאכול|נשנוש/.test(e.title + e.notes));
    if (meals.length) out.push(`🍽️ ב־${weekday(day.date)} ${dm(day.date)}:` + meals.map(e => `<div style="margin-top:6px">${evLine({d: day, e})}</div>`).join(''));
    else if (day) out.push(`🍽️ אין ארוחה מתוכננת בלו״ז של ${dm(day.date)}. אפשר לאכול בין הפעילויות. הנה סדר היום כדי למצוא זמן:` + day.events.filter(e => e.time).map(e => `<div>• ${e.time} ${esc(e.title)}</div>`).join(''));
    return out;
  }
  const wantsRoute = /איך|מגיעים|רכבת|שאטל|אוטובוס|תחנה|נוסעים|דרך|מסלול|ניווט|tube|רציף/i.test(q);
  const wantsWhen = /מתי|שעה|יוצאים|יציאה|מתחיל/i.test(q);
  if (hits.length) {
    for (const h of hits.slice(0, 3)) {
      out.push(evLine(h));
      const leave = h.d.events.find(e => /יציאה|יוצאים/.test(e.title) && e.time);
      if (wantsWhen && leave && leave.id !== h.e.id) out.push(`🚪 יציאה מהמלון ב־${leave.approx ? '~' : ''}${leave.time}.`);
      const rid = h.e.route || h.d.events.find(e => e.route && e.time && h.e.time && e.time <= h.e.time && e.route.startsWith('hotel'))?.route || h.d.events.find(e => e.route)?.route;
      if (wantsRoute && rid) out.push(routeHtml(rid));
      else if (rid) out.push(`<button class="btn sm" data-route="${rid}">🧭 איך מגיעים?</button>`);
    }
    return out;
  }
  if (/שאטל/.test(q)) { out.push(routeHtml('hotel-wb')); return out; }
  if (/רכבת/.test(q)) { out.push('🚆 הרכבת היחידה בתכנון היא בדרך להארי פוטר (14.12).' + routeHtml('hotel-wb')); return out; }
  if (wantsWhen || /מה עושים|מה עכשיו|הבא|לו״ז|לוז|תוכנית/.test(q) || wantsRoute) {
    if (day && dayFromQ(q, now)) {
      const lv = day.events.find(e => /יציאה|יוצאים/.test(e.title) && e.time) || day.events.find(e => e.time);
      if (wantsWhen && lv) out.push(`🚪 <b>${/יציאה|יוצאים/.test(lv.title) ? 'יוצאים מהמלון' : 'מתחילים'} ב־${lv.approx ? '~' : ''}${lv.time}</b> (${esc(lv.title)})`);
      out.push(`🗓️ ${weekday(day.date)} ${dm(day.date)} · ${esc(day.label)}` + day.events.map(e => `<div style="margin-top:6px">${evLine({d: day, e})}</div>`).join(''));
      if (wantsRoute) { const r = day.events.find(e => e.route); if (r) out.push(routeHtml(r.route)); }
    } else {
      const n = findNext(now);
      if (n) { out.push(`⏭️ הדבר הבא:<div style="margin-top:6px">${evLine({d: n.day, e: n.ev})}</div>`); if (n.ev.route) out.push(wantsRoute ? routeHtml(n.ev.route) : `<button class="btn sm" data-route="${n.ev.route}">🧭 איך מגיעים?</button>`); }
    }
    return out;
  }
  return [];
}
function aiPrompt(q) {
  const now = londonNow();
  const days = DATA.days.filter(d => d.date >= now.date).slice(0, 3);
  const ctx = (days.length ? days : DATA.days.slice(0, 2)).map(d => `${dm(d.date)} (${weekday(d.date)}): ` + d.events.map(e => `${e.time || e.timeText || ''} ${e.title} [${(STATUS[e.status] || {}).label.replace(/^\S+ /, '')}]`).join('; ')).join('\n');
  return `אנחנו משפחה בטיול בלונדון, לינה ב־${DATA.hotel.name} בקמדן. שעון לונדון עכשיו: ${now.time}. הלו״ז הקרוב שלנו:\n${ctx}\n\nשאלה: ${q}\nענו בעברית, בקצרה, והבחינו בין מה שהוזמן לבין הצעה.`;
}
function renderAsk() {
  const hist = state.askHist || [];
  return `<h2>💬 שאלו את המדריך</h2>
  <form class="ask-in" id="askf"><input id="askq" placeholder="למשל: מתי יוצאים מחר?" autocomplete="off" enterkeyhint="send"><button class="btn">שאל</button></form>
  <div class="chips">${['מה הדבר הבא?', 'מתי יוצאים מחר?', 'איך מגיעים להארי פוטר?', 'איפה השאטל?', 'יש זמן לאכול היום?', 'מה עושים אם יש שביתה?', 'מה עוד צריך להזמין?'].map(c => `<button data-q="${c}">${c}</button>`).join('')}</div>
  <div id="answers">${hist.map(h => h.html).join('') || '<p class="note">התשובות כאן מגיעות מהלו״ז המשפחתי ועובדות גם בלי אינטרנט.</p>'}</div>`;
}
function ask(q) {
  q = q.trim(); if (!q) return;
  const parts = answer(q);
  const enc = encodeURIComponent(aiPrompt(q));
  const ai = `<div class="maps"><a class="btn sm ghost" target="_blank" rel="noopener" href="https://chatgpt.com/?q=${enc}">שאלו את ChatGPT</a><a class="btn sm ghost" target="_blank" rel="noopener" href="https://claude.ai/new?q=${enc}">שאלו את Claude</a></div><div class="src">שאלה פתוחה? הכפתורים שולחים את השאלה עם הלו״ז הקרוב (בלי פרטי הזמנות). לשימוש ההורים או בחשבון שמתאים לגיל.</div>`;
  const body = parts.length ? parts.map(p => `<div style="margin-top:6px">${p}</div>`).join('') + `<div class="src">מבוסס על הלו״ז המשפחתי (עודכן ${new Date(DATA.updated).toLocaleDateString('he-IL')}). זמנים מתוכננים הם הערכה.</div>` + ai
    : `לא מצאתי תשובה בלו״ז. נסו לנסח עם שם מקום או יום (למשל „מתי מלך האריות?״), או שאלו צ׳אט:` + ai;
  const html = `<div class="bubble q">${esc(q)}</div><div class="bubble">${body}</div>`;
  state.askHist = [{q, html}, ...(state.askHist || [])].slice(0, 6);
  render();
}

/* ---------- shell ---------- */
function render() {
  const app = $('#app');
  app.innerHTML = state.tab === 'today' ? renderToday() : state.tab === 'trip' ? renderTrip() : state.tab === 'nav' ? renderNav() : renderAsk();
  app.innerHTML += `<div class="foot">עודכן לאחרונה: ${new Date(DATA.updated).toLocaleString('he-IL', {timeZone: TZ, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'})}${DATA.updatedNote ? ' · ' + esc(DATA.updatedNote) : ''}<br>כל השעות לפי שעון לונדון</div>`;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
  $('#clock').textContent = `שעון לונדון ${londonNow().time}`;
  if (state.tab === 'today' && londonNow().date >= DATA.days[0].date) { const n = $('.ev.next'); if (n && !state.scrolled) { state.scrolled = true; setTimeout(() => n.scrollIntoView({block: 'center', behavior: 'smooth'}), 200); } }
}
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; if (DATA) render(); if (!$('#sheet').hidden && $('.guide')) $('#sheet-content').innerHTML = installGuideHtml(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; closeSheet(); });

document.addEventListener('click', async e => {
  const t = e.target.closest('button, [data-tfl]'); if (!t) { if (e.target.closest('[data-close]')) closeSheet(); return; }
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.tab) { state.tab = t.dataset.tab; state.scrolled = false; window.scrollTo(0, 0); return render(); }
  if (t.dataset.tv) { state.todayView = t.dataset.tv; return render(); }
  if (t.dataset.day) { state.tripDay = t.dataset.day; return render(); }
  if (t.dataset.route) return openSheet(routeHtml(t.dataset.route));
  if (t.dataset.q) return ask(t.dataset.q);
  if (t.dataset.skip) { const s = store.get('skip', {}); s[t.dataset.skip] ? delete s[t.dataset.skip] : s[t.dataset.skip] = 1; store.set('skip', s); return render(); }
  if (t.dataset.guide !== undefined) return openSheet(installGuideHtml());
  if (t.dataset.hideinstall !== undefined) { store.set('hideInstall', true); return render(); }
  if (t.dataset.install !== undefined && deferredPrompt) { deferredPrompt.prompt(); deferredPrompt.userChoice.finally(() => { deferredPrompt = null; closeSheet(); render(); }); return; }
  if (t.dataset.tfl !== undefined && TFLC) return openSheet(`<h3>🚇 מצב הקווים</h3>${TFLC.bad.length ? TFLC.bad.map(l => `<div class="card"><b>${esc(l.name)}</b> · ${esc(l.s)}<div class="nt">${esc(l.reason)}</div></div>`).join('') : '<p>כל הקווים תקינים.</p>'}<p class="note">מקור: TfL. נבדק ${fmtAgo(TFLC.at)} (${hhmm(TFLC.at)}).</p><a class="btn" target="_blank" rel="noopener" href="https://tfl.gov.uk/tube-dlr-overground/status/">TfL Status</a>`);
});
document.addEventListener('submit', e => { if (e.target.id === 'askf') { e.preventDefault(); ask($('#askq').value); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
function netState() { $('#net').hidden = navigator.onLine; }
addEventListener('online', () => { netState(); refreshLive(); }); addEventListener('offline', netState);

async function refreshLive() {
  [WXC, TFLC] = await Promise.all([loadWeather(), loadTfl()]);
  const live = $('#live'); if (live && state.tab === 'today') render();
}
function staleCheck() {
  const fetched = store.get('dataFetched', 0);
  if (!navigator.onLine && fetched && Date.now() - fetched > 12 * 3600e3) {
    const b = $('#banner'); b.hidden = false; b.innerHTML = `<span>⚠️ אין אינטרנט. הלו״ז נטען ${fmtAgo(fetched)} וייתכן שאינו מעודכן.</span>`;
  }
}

/* ---------- pull to refresh ---------- */
function setupPull() {
  const ind = document.createElement('div');
  ind.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top) + 64px);left:50%;transform:translate(-50%,-60px);background:#14213d;color:#fff;padding:6px 14px;border-radius:20px;font-size:14px;z-index:50;opacity:0;transition:opacity .15s;pointer-events:none';
  document.body.appendChild(ind);
  let y0 = null, dy = 0, busy = false;
  const show = (txt, off) => { ind.textContent = txt; ind.style.opacity = 1; ind.style.transform = `translate(-50%,${off}px)`; };
  const hide = () => { ind.style.opacity = 0; ind.style.transform = 'translate(-50%,-60px)'; };
  addEventListener('touchstart', e => { y0 = (!busy && DATA && scrollY <= 0 && $('#sheet').hidden) ? e.touches[0].clientY : null; dy = 0; }, {passive: true});
  addEventListener('touchmove', e => { if (y0 === null) return; dy = e.touches[0].clientY - y0; if (dy > 10) show(dy > 80 ? '↻ שחררו לרענון' : '↓ משכו לרענון', Math.min(dy / 2, 50) - 40); }, {passive: true});
  addEventListener('touchend', async () => {
    if (y0 === null) return; y0 = null;
    if (dy <= 80) return hide();
    busy = true; show('⏳ מרענן…', 10);
    const old = DATA.version;
    try {
      const r = await fetch('data.json?t=' + Date.now(), {cache: 'no-store'});
      if (!r.ok) throw new Error(r.status);
      DATA = await r.json(); store.set('data', DATA); store.set('dataFetched', Date.now());
      show(DATA.version !== old ? '✅ הלו״ז עודכן' : '✅ הלו״ז מעודכן', 10);
    } catch { show('⚠️ אין חיבור, מוצג הלו״ז השמור', 10); }
    store.set('wx', null); store.set('tfl', null);
    render(); refreshLive();
    navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
    setTimeout(() => { hide(); busy = false; }, 1400);
  });
}

(async function init() {
  setupPull();
  netState();
  WXC = store.get('wx', null); TFLC = store.get('tfl', null);
  await loadData();
  render(); staleCheck();
  refreshLive();
  setInterval(() => { if (state.tab === 'today' && $('#sheet').hidden && document.activeElement?.id !== 'askq') render(); }, 60e3);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const old = DATA.version; await loadData();
    if (DATA.version !== old) { const b = $('#banner'); b.hidden = false; b.innerHTML = `<span>🔄 הלו״ז עודכן: ${esc(DATA.updatedNote || '')}</span><button onclick="this.parentElement.hidden=true">סגירה</button>`; }
    render(); refreshLive();
  });
  maybeShowGuide();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 30 * 60e3);
    }).catch(() => {});
    // a new app version took over: reload once so everyone runs the latest code
    let reloaded = false; const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && hadController) { reloaded = true; location.reload(); } });
  }
  setInterval(async () => { if (document.visibilityState !== 'visible' || !navigator.onLine) return; const old = DATA.version; await loadData(); if (DATA.version !== old) { render(); const b = $('#banner'); b.hidden = false; b.innerHTML = `<span>🔄 הלו״ז עודכן: ${esc(DATA.updatedNote || '')}</span><button onclick="this.parentElement.hidden=true">סגירה</button>`; } }, 15 * 60e3);
})();
