// 원본 사진을 드라이브로 보낸다. 다 보낼 때까지 이 기기에 간직했다가 끊기면 다시 보낸다.
import { idToken, backupUrl, editMemo } from './store.js';

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('memo-originals', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function files(mode, fn) {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { db.close(); }
}

// 백업 주소가 정해져 있을 때만 간직한다.
export async function keep(id, file) {
  if (!await backupUrl()) return;
  const row = { id, type: file.type || 'image/jpeg', buf: await file.arrayBuffer() };
  await files('readwrite', s => s.put(row));
}
export const forget = id => files('readwrite', s => s.delete(id));

const base64 = (buf, type) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => no(r.error);
  r.readAsDataURL(new Blob([buf], { type }));
});

// 옮겨 적은 글을 받아 온다. { 메모ID: 글 파일 내용 }
export async function fetchTexts(ids) {
  const url = await backupUrl();
  if (!url) return {};
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ texts: ids.slice(0, 50), token: await idToken() }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error);
  return out.found;
}

let timer;
// report(남은 장수, 막혔는지)
export function send(report) {
  clearTimeout(timer);
  return navigator.locks.request('memo-backup', async () => {
    const ids = await files('readonly', s => s.getAllKeys());
    if (!ids.length) return;
    const url = await backupUrl();
    if (!url) return;
    let left = ids.length, stuck = false;
    for (const id of ids) {
      report(left, stuck);
      try {
        const { type, buf } = await files('readonly', s => s.get(id));
        // 글자로 보내야 앱스 스크립트가 받아 준다(CORS 사전 요청이 없다).
        const res = await fetch(url, { method: 'POST', body: JSON.stringify({ id, type, token: await idToken(), data: await base64(buf, type) }) });
        const out = await res.json();
        if (!out.ok) throw new Error(out.error);
        await forget(id);
        left--;
        editMemo(id, { bak: true }).catch(console.error);
      } catch (e) { console.error('원본 백업', id, e); stuck = true; }
    }
    report(left, stuck);
    if (left) timer = setTimeout(() => send(report), 60_000);
  }).catch(e => console.error('원본 백업', e));
}
