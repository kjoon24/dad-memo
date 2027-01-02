import { init, onUser, signIn, lock, watchMemos, image, newId, addMemo, editMemo } from './store.js';
import { keep, forget, send, fetchTexts } from './backup.js';
import { parseTranscript } from './transcript.js';
import { shrink } from './image.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOPICS = ['기도', '감사·찬양', '겸손', '사랑·용서', '믿음·신앙생활', '구원·복음', '성령·하나님', '성경 공부', '교회', '삶·가족', '책·필사', '표어·새해'];

const RECENT = 7 * 24 * 60 * 60 * 1000; // 올린 지 일주일까지 '최근 올린 메모'에 둔다

let D = [], shown = [], cur = null;
const st = { y: null, g: null, q: '' };
const title = m => m.t || '제목 없는 메모';
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 날짜 칸의 값(YYYY-MM-DD)에서 연도, 정렬값, 보여 줄 날짜를 만든다.
function dateFields(date) {
  const [y, m, d] = date.split('-').map(Number);
  const wd = '일월화수목금토'[new Date(y, m - 1, d).getDay()];
  return { date, y, s: m * 100 + d, d: `${y}. ${m}. ${d}. (${wd})` };
}

/* ---- 사진 불러오기 ---- */
function load(el) {
  const [kind, id] = el.dataset.src.split('/');
  image(kind, id).then(u => { el.src = u; }, () => { el.alt = '사진을 불러오지 못했어요'; });
}
const io = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); load(e.target); }
}, { rootMargin: '400px' });
const hook = root => root.querySelectorAll('img[data-src]:not([src])').forEach(el => io.observe(el));

/* ---- 목록 ---- */
const yearsOf = () => [...new Set(D.map(m => m.y))].sort((a, b) => b - a);

function chips() {
  const years = yearsOf();
  const cy = y => D.filter(m => m.y === y).length, cg = g => D.filter(m => m.g.includes(g)).length;
  $('years').innerHTML = `<button class="chip" data-y="" aria-pressed="${st.y == null}">모든 연도</button>`
    + years.map(y => `<button class="chip" data-y="${y}" aria-pressed="${st.y === y}">${y}년<small>${cy(y)}</small></button>`).join('');
  $('topics').innerHTML = `<button class="chip" data-g="" aria-pressed="${st.g == null}">모든 주제</button>`
    + TOPICS.map(g => `<button class="chip" data-g="${esc(g)}" aria-pressed="${st.g === g}">${esc(g)}<small>${cg(g)}</small></button>`).join('');
}

function match(m) {
  if (st.y != null && m.y !== st.y) return false;
  if (st.g && !m.g.includes(st.g)) return false;
  if (st.q) {
    const hay = [m.d, m.t, ...m.b, ...m.g].join(' ').toLowerCase();
    if (!st.q.toLowerCase().split(/\s+/).every(w => hay.includes(w))) return false;
  }
  return true;
}

// 최신 연도부터, 연도 안에서는 1월부터
const order = (a, b) => b.y - a.y || a.s - b.s || (a.i ?? 1e6) - (b.i ?? 1e6) || (a.at?.toMillis() ?? 0) - (b.at?.toMillis() ?? 0);

const card = m => `<button class="card" data-id="${esc(m.id)}"><img data-src="thumbs/${esc(m.id)}" alt="${esc(title(m))} 메모 사진"><div class="c"><div class="d">${esc(m.d)}</div><div class="t">${esc(title(m))}</div><div class="tags">${m.g.map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div></div></button>`;

function render() {
  const filtering = st.y != null || st.g || st.q;
  shown = D.filter(match);
  $('count').textContent = shown.length === D.length ? `메모 ${D.length}편` : `메모 ${shown.length}편 (전체 ${D.length}편 중)`;
  $('reset').hidden = !filtering;
  if (!shown.length) {
    $('list').innerHTML = `<div class="empty">${D.length ? '맞는 메모가 없습니다. 거르기를 바꿔 보세요.' : '아직 메모가 없습니다.'}</div>`;
    return;
  }
  const groups = [];
  for (const m of shown) {
    if (groups.at(-1)?.y !== m.y) groups.push({ y: m.y, ms: [] });
    groups.at(-1).ms.push(m);
  }
  const recent = filtering ? [] : D.filter(m => m.up && m.at.toMillis() > Date.now() - RECENT).sort((a, b) => b.at.toMillis() - a.at.toMillis());
  const motto = y => D.find(m => !m.up && m.d === `${y}년 표어`)?.t.replace(/^\d{4}\s*/, '');
  $('list').innerHTML = (recent.length ? `<section class="recent"><h2>최근 올린 메모</h2><div class="strip">${recent.map(card).join('')}</div></section>` : '')
    + groups.map(g => `<section class="ygroup"><h2>${g.y}년 <span>${g.ms.length}편</span></h2>${motto(g.y) ? `<div class="motto">그해 표어 · ${esc(motto(g.y))}</div>` : ''}<div class="grid">${g.ms.map(card).join('')}</div></section>`).join('');
  hook($('list'));
}

function update(all) {
  D = all.filter(m => !m.hidden).sort(order);
  pullTexts();
  const years = yearsOf();
  $('stat').innerHTML = D.length ? `<span><b>${D.length}</b>편</span><span><b>${years.length}</b>년 (${years.at(-1)}–${years[0]})</span>` : '';
  chips();
  render();
  if (cur) { D.some(m => m.id === cur) ? open(cur, true) : close(); } else fromHash();
}

/* ---- 자세히 보기 ---- */
function open(id, keepScroll) {
  const m = D.find(x => x.id === id);
  if (!m) return;
  cur = id;
  const list = shown.some(x => x.id === id) ? shown : D, k = list.findIndex(x => x.id === id);
  $('pos').textContent = `${k + 1} / ${list.length}`;
  $('prev').disabled = k <= 0;
  $('next').disabled = k >= list.length - 1;
  $('prev').dataset.to = list[k - 1]?.id ?? '';
  $('next').dataset.to = list[k + 1]?.id ?? '';
  const body = m.b.length
    ? m.b.map(l => `<p${/^[•\-–]/.test(l) ? ' class="li"' : ''}>${esc(l)}</p>`).join('')
    : `<div class="todo"><p>${m.bak ? '글은 하루에 몇 번 자동으로 옮겨져요. 기다리지 않고 직접 적으셔도 돼요.' : '아직 글로 옮기지 않은 메모예요.'}</p><button class="big sub" data-edit>글 적기</button></div>`;
  const top = $('vbody').scrollTop;
  $('vbody').innerHTML = `<div class="pair"><div class="photo"><img alt="${esc(title(m))} 원본 메모 사진" id="big" data-src="photos/${esc(id)}"><div class="hint">사진을 누르면 크게 볼 수 있어요</div></div>
  <div class="text"><div class="d">${esc(m.d)}</div><h2>${esc(title(m))}</h2><div class="tags">${m.g.map(g => `<button class="tag" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
  <div class="body">${body}</div>${(m.n ?? []).map(n => `<div class="note"><b>옮긴이 메모</b> · ${esc(n)}</div>`).join('')}
  ${m.bak ? '<p class="kept">원본 사진이 드라이브에 보관되어 있어요.</p>' : ''}
  ${m.up ? '<div class="edit"><button class="ib" data-edit>날짜·제목·글 고치기</button></div>' : ''}</div></div>`;
  $('vbody').scrollTop = keepScroll ? top : 0;
  load($('big'));
  $('view').classList.add('open');
  document.body.style.overflow = 'hidden';
  syncSoon();
}
function close() {
  const el = cur && document.querySelector(`.card[data-id="${CSS.escape(cur)}"]`);
  cur = null;
  $('view').classList.remove('open');
  document.body.style.overflow = '';
  syncSoon();
  if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); }
}
function fromHash() {
  if (going) return;
  const m = /^#m-([\w-]+)$/.exec(location.hash);
  if (m) open(m[1]);
}
function zoom(on) {
  $('zoom').className = on ? 'zoom open fit' : 'zoom';
  syncSoon();
}

/* ---- 뒤로가기 ----
   거르기와 열린 화면(메모, 올리기·고치기 창, 큰 사진) 수만큼 방문 기록을 쌓아 둔다.
   그래서 휴대폰의 뒤로가기는 앱을 끄지 않고 바로 앞 화면으로 돌아간다. */
history.scrollRestoration = 'manual';
const isOpen = id => $(id).classList.contains('open');
const filtered = () => st.y != null || !!st.g || !!st.q;
const depth = () => filtered() + !!cur + isOpen('sheet') + isOpen('zoom');
function clearFilter() {
  clearTimeout(qt);
  st.y = st.g = null;
  st.q = $('q').value = '';
  chips(); render(); syncSoon();
}
let going = false, queued = false;
function syncSoon() {
  if (queued) return;
  queued = true; // 한 번에 닫고 여는 일은 묶어서 맞춘다
  queueMicrotask(() => { queued = false; sync(); });
}
function sync() {
  if (going) return;
  const home = location.pathname + location.search, url = cur ? '#m-' + cur : home;
  if (!history.state) history.replaceState({ n: 0 }, '', home);
  let n = history.state.n;
  const want = depth();
  if (n > want) { going = true; history.go(want - n); return; }
  if (n === want) history.replaceState({ n }, '', url);
  while (n < want) history.pushState({ n: ++n }, '', url);
}
addEventListener('popstate', () => {
  if (going) { going = false; sync(); return; }
  const n = history.state?.n ?? 0;
  while (depth() > n) {
    if (isOpen('zoom')) zoom(false);
    else if (isOpen('sheet')) { closeSheet(); if (isOpen('sheet')) break; } // 올리는 중에는 닫지 않는다
    else if (cur) close();
    else clearFilter();
  }
  if (!cur) fromHash();
  syncSoon();
});

/* ---- 올리기와 고치기 화면 ---- */
let onGo = null, busy = false;
function sheet(html, go, action) {
  $('sbody').innerHTML = `<div class="sin">${html}</div>`;
  $('sbody').scrollTop = 0;
  $('sfoot').hidden = !go;
  $('sgo').textContent = go ?? '';
  $('sgo').disabled = false;
  onGo = action;
  say('');
  $('sheet').classList.add('open');
  document.body.style.overflow = 'hidden';
  syncSoon();
}
function say(text, bad) { $('smsg').textContent = text; $('smsg').classList.toggle('bad', !!bad); }
function closeSheet() {
  if (busy) { say('올리는 중이에요. 잠시만 기다려 주세요.'); return; }
  drafts.forEach(d => URL.revokeObjectURL(d.url));
  drafts = [];
  $('sheet').classList.remove('open');
  if (!cur) document.body.style.overflow = '';
  syncSoon();
}
// 오래 걸리면 안내한다. 인터넷이 끊기면 commit은 연결될 때까지 기다린다.
async function patient(job) {
  const t = setTimeout(() => say('인터넷이 느려요. 화면을 닫지 말고 기다려 주세요.'), 15000);
  try { return await job; } finally { clearTimeout(t); }
}

let drafts = [];
function choose(files) {
  const now = new Date();
  for (const file of files) {
    const taken = new Date(file.lastModified || now);
    drafts.push({ file, url: URL.createObjectURL(file), date: isoDay(taken > now ? now : taken), t: '' });
  }
  if (drafts.length) showDrafts();
}
function showDrafts() {
  sheet(`<h2>이 사진을 올릴까요?</h2>${drafts.map((d, k) => `<div class="item" data-k="${k}">
    <img src="${d.url}" alt="고른 사진 ${k + 1}">
    <label class="field">메모 날짜<input type="date" data-f="date" value="${d.date}" max="${isoDay(new Date())}" required></label>
    <label class="field">제목 <small>(안 적으셔도 돼요)</small><input type="text" data-f="t" maxlength="100" value="${esc(d.t)}"></label>
    <button class="link" data-drop="${k}">이 사진 빼기</button></div>`).join('')}`,
  drafts.length > 1 ? `사진 ${drafts.length}장 올리기` : '올리기', upload);
}
async function upload() {
  if (drafts.some(d => !d.date)) { say('메모 날짜를 골라 주세요.', true); return; }
  if (!navigator.onLine) { say('인터넷이 끊겨 있어요. 연결한 뒤 다시 눌러 주세요.', true); return; }
  busy = true;
  $('sgo').disabled = true;
  $('sbody').inert = true;
  const total = drafts.length;
  let last = null, failed = '';
  for (let n = 1; drafts.length; n++) {
    say(total > 1 ? `올리는 중이에요 (${n}/${total})` : '올리는 중이에요');
    const d = drafts[0];
    let small;
    try { small = await shrink(d.file); } catch { failed = '이 사진은 열 수 없어요. 빼고 다시 올려 주세요.'; break; }
    try {
      const id = newId();
      await keep(id, d.file).catch(e => console.error('원본 간직', e));
      try { await patient(addMemo(id, { ...dateFields(d.date), t: d.t.trim(), g: [], b: [], n: [] }, small)); }
      catch (e) { forget(id).catch(console.error); throw e; }
      last = id;
    } catch (e) { console.error(e); failed = '올리지 못했어요. 잠시 뒤 다시 눌러 주세요.'; break; }
    URL.revokeObjectURL(d.url);
    drafts.shift();
  }
  busy = false;
  $('sbody').inert = false;
  if (last) backup();
  if (failed) {
    const sent = total - drafts.length;
    showDrafts();
    say((sent ? `${sent}장은 올렸어요. ` : '') + failed, true);
    return;
  }
  sheet(`<div class="done"><div class="ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>
    <h2>메모 ${total}장을 올렸어요</h2><p>가족 모두 바로 볼 수 있어요.</p>
    <div class="pick"><button class="big" data-see="${esc(last)}">올린 메모 보기</button><button class="big sub" data-more>더 올리기</button></div></div>`);
}

function backup() {
  send((left, stuck) => {
    $('bk').hidden = !left;
    $('bk').textContent = stuck ? `원본 사진 ${left}장은 아직 드라이브에 못 보냈어요. 앱을 열어 두면 다시 보내요.`
      : `원본 사진 ${left}장을 드라이브에 보관하는 중이에요. 앱을 잠시 열어 두세요.`;
  });
}

// 옮겨 적은 글이 드라이브에 있으면 아직 글이 없는 메모에 넣는다. 앱을 열 때와 다시 볼 때 한 번씩 묻는다.
const asked = new Set();
async function pullTexts() {
  const ids = D.filter(m => m.up && m.bak && !m.b.length && !m.tx && !asked.has(m.id)).map(m => m.id).slice(0, 50);
  if (!ids.length) return;
  ids.forEach(id => asked.add(id));
  try {
    for (const [id, text] of Object.entries(await fetchTexts(ids))) {
      const m = D.find(x => x.id === id), r = parseTranscript(text, TOPICS);
      if (!r) console.error('글 파일 모양이 달라요', id);
      if (!r || !m || m.b.length || m.tx) continue;
      await editMemo(id, { ...(r.date ? dateFields(r.date) : {}), t: m.t || r.title, b: r.b, n: r.n, g: m.g.length ? m.g : r.g, tx: true });
    }
  } catch (e) { console.error('글 받아 오기', e); }
}

function edit(id) {
  const m = D.find(x => x.id === id);
  if (!m?.up) return;
  const picked = new Set(m.g);
  sheet(`<h2>메모 고치기</h2>
    <label class="field">메모 날짜<input type="date" id="e-date" value="${esc(m.date)}" required></label>
    <label class="field">제목<input type="text" id="e-t" maxlength="100" value="${esc(m.t)}"></label>
    <label class="field">옮겨 적은 글<textarea id="e-b">${esc(m.b.join('\n'))}</textarea></label>
    <div class="field">주제<div class="picktags" id="e-g">${TOPICS.map(g => `<button class="chip" data-t="${esc(g)}" aria-pressed="${picked.has(g)}">${esc(g)}</button>`).join('')}</div></div>
    <button class="link danger" id="e-del">이 메모 지우기</button>`, '저장하기', async () => {
    const date = $('e-date').value;
    if (!date) { say('메모 날짜를 골라 주세요.', true); return; }
    const b = $('e-b').value.split('\n').map(l => l.trimEnd()).filter(Boolean);
    if (b.length > 500) { say('글이 너무 길어요. 500줄까지 적을 수 있어요.', true); return; }
    const g = [...$('e-g').querySelectorAll('[aria-pressed=true]')].map(x => x.dataset.t);
    await store(id, { ...dateFields(date), t: $('e-t').value.trim(), b, g });
  });
  $('e-g').addEventListener('click', e => {
    const c = e.target.closest('.chip');
    if (c) c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true');
  });
  $('e-del').addEventListener('click', e => {
    if (!e.target.dataset.sure) {
      e.target.dataset.sure = 1;
      e.target.textContent = '정말 지우려면 한 번 더 눌러 주세요';
      return;
    }
    store(id, { hidden: true });
  });
}
async function store(id, patch) {
  busy = true;
  $('sgo').disabled = true;
  say('저장하는 중이에요');
  try { await patient(editMemo(id, patch)); busy = false; closeSheet(); }
  catch (e) { console.error(e); busy = false; $('sgo').disabled = false; say('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.', true); }
}

/* ---- 앱으로 설치하기 ---- */
let installer = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('install').hidden = installed();
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; });
addEventListener('appinstalled', () => { installer = null; $('install').hidden = true; });
$('install').onclick = install;
async function install() {
  if (samsung) { toChrome(); return; }
  if (installer) {
    const e = installer;
    installer = null; // 한 번만 쓸 수 있다
    await e.prompt();
    return;
  }
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const steps = /KAKAOTALK/i.test(ua)
    ? ['카카오톡 안에서는 설치할 수 없어요. 메뉴에서 <b>다른 브라우저로 열기</b>를 눌러 주세요.', '열린 화면에서 이 버튼을 다시 눌러 주세요.']
    : ios ? ['브라우저의 <b>공유</b> 버튼을 눌러 주세요.', '<b>홈 화면에 추가</b>를 눌러 주세요.']
    : ['브라우저의 <b>메뉴</b> 버튼을 눌러 주세요.', '<b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 눌러 주세요.'];
  sheet(`<h2>앱으로 설치하기</h2><ol class="steps">${steps.map(s => `<li>${s}</li>`).join('')}</ol>`);
}

/* ---- 삼성 인터넷 ----
   크롬은 사진 목록을 스스로 띄우지만 삼성 인터넷은 휴대폰의 앱 목록에 맡겨서, 갤러리가 빠지면 웹에서 넣을 방법이 없다. accept와 multiple을 어떻게 바꿔도 같아서(2027-01 갤럭시에서 확인) 크롬으로 안내한다. */
const samsung = /Android.*SamsungBrowser/.test(navigator.userAgent);
const chromeLink = `intent://${location.host}/?install#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent('https://play.google.com/store/apps/details?id=com.android.chrome')};end`;
function toChrome(picking) {
  sheet(`<h2>${picking ? '갤러리에서 고르려면 크롬이 필요해요' : '크롬으로 설치해 주세요'}</h2>
    <p class="lead">삼성 인터넷에서는 사진을 고를 때 갤러리가 안 나올 수 있어요. 크롬으로 한 번만 다시 설치하면 갤러리에서 바로 고를 수 있어요.</p>
    <div class="pick"><a class="big" href="${esc(chromeLink)}">크롬으로 열기</a>${picking ? '<button class="big sub" data-files>그냥 파일에서 고르기</button>' : ''}</div>
    <p class="lead after">크롬이 열리지 않으면 <button class="link" data-copy>앨범 주소 복사</button>를 누르고, 크롬을 열어 주소 칸에 붙여 넣어 주세요.</p>`);
}
// 삼성 인터넷에서 넘어왔으면 로그인한 뒤 설치를 바로 권한다.
function welcome() {
  if (!new URLSearchParams(location.search).has('install')) return;
  history.replaceState(history.state, '', location.pathname + location.hash);
  if (installed() || samsung) return;
  sheet(`<h2>이제 앱으로 설치해 주세요</h2><p class="lead">설치가 끝나면 새로 생긴 아이콘으로 열어 주세요. 삼성 인터넷으로 설치한 예전 앱은 지우셔도 돼요. 메모는 그대로 있어요.</p>
    <div class="pick"><button class="big" data-install>앱으로 설치하기</button></div>`);
}
const gallery = () => samsung ? toChrome(true) : $('fgal').click();

/* ---- 누르기 ---- */
$('cam').onclick = () => $('fcam').click();
$('gal').onclick = $('fab').onclick = gallery;
for (const f of [$('fcam'), $('fgal')]) f.addEventListener('change', () => { choose([...f.files]); f.value = ''; });
new IntersectionObserver(([e]) => { $('fab').hidden = e.isIntersecting; }).observe($('up'));

$('sclose').onclick = closeSheet;
$('sgo').onclick = () => onGo?.();
$('sbody').addEventListener('input', e => {
  const k = e.target.closest('.item')?.dataset.k;
  if (k != null) drafts[k][e.target.dataset.f] = e.target.value;
});
$('sbody').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.drop) {
    URL.revokeObjectURL(drafts.splice(+b.dataset.drop, 1)[0].url);
    drafts.length ? showDrafts() : closeSheet();
  }
  if (b.dataset.see) { closeSheet(); open(b.dataset.see); }
  if ('more' in b.dataset) { closeSheet(); gallery(); }
  if ('files' in b.dataset) { closeSheet(); $('fgal').click(); }
  if ('install' in b.dataset) { closeSheet(); install(); }
  if ('copy' in b.dataset) {
    navigator.clipboard.writeText(`${location.origin}/?install`).then(() => { b.textContent = '복사했어요'; }, () => { b.textContent = location.host; });
  }
});

$('years').onclick = e => { const b = e.target.closest('.chip'); if (b) { st.y = b.dataset.y ? +b.dataset.y : null; chips(); render(); syncSoon(); } };
$('topics').onclick = e => { const b = e.target.closest('.chip'); if (b) { st.g = b.dataset.g || null; chips(); render(); syncSoon(); } };
let qt;
$('q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { st.q = e.target.value.trim(); render(); syncSoon(); }, 150); });
$('reset').onclick = clearFilter;
$('list').onclick = e => { const c = e.target.closest('.card'); if (c) open(c.dataset.id); };
$('close').onclick = close;
$('prev').onclick = $('next').onclick = e => { if (e.currentTarget.dataset.to) open(e.currentTarget.dataset.to); };
$('vbody').onclick = e => {
  if (e.target.id === 'big' && e.target.src) { $('zimg').src = e.target.src; zoom(true); }
  if (e.target.closest('[data-edit]')) edit(cur);
  const g = e.target.closest('.tag[data-g]');
  if (g) { st.g = g.dataset.g; st.y = null; chips(); render(); close(); scrollTo({ top: document.querySelector('.bar').offsetTop }); }
};
$('zoom').onclick = () => $('zoom').classList.toggle('fit');
$('zclose').onclick = () => zoom(false);
addEventListener('keydown', e => {
  if ($('zoom').classList.contains('open')) { if (e.key === 'Escape') zoom(false); return; }
  if ($('sheet').classList.contains('open')) { if (e.key === 'Escape') closeSheet(); return; }
  if (!cur) return;
  if (e.key === 'Escape') close();
  if (e.key === 'ArrowLeft') $('prev').click();
  if (e.key === 'ArrowRight') $('next').click();
});
document.addEventListener('visibilitychange', () => { if (stop && !document.hidden) { asked.clear(); pullTexts(); } });
addEventListener('online', () => { if (stop) backup(); });
addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });

/* ---- 들어가기 ---- */
$('forget').onclick = async () => { await lock(); location.reload(); };
$('lf').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('pw').value;
  if (!pw) return;
  $('go').disabled = true;
  $('go').textContent = '여는 중…';
  $('err').textContent = '';
  try { await signIn(pw); } catch (x) {
    $('err').textContent = {
      'auth/too-many-requests': '여러 번 틀려서 잠시 막혔어요. 몇 분 뒤 다시 해 주세요.',
      'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
    }[x.code] ?? '비밀번호가 맞지 않아요. 다시 넣어 주세요.';
  }
  $('go').disabled = false;
  $('go').textContent = '열기';
});

let stop = null;
await init();
onUser(user => {
  stop?.();
  stop = null;
  $('lock').classList.toggle('hide', !!user);
  $('lf').hidden = !!user;
  if (!user) return;
  welcome();
  stop = watchMemos(update, e => { console.error(e); $('list').innerHTML = '<div class="empty">메모를 불러오지 못했어요. 새로고침해 주세요.</div>'; });
  backup();
});
