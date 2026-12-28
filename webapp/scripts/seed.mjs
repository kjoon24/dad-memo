// 잠긴 옛 앨범(../enc)을 풀어 Firestore로 옮긴다.
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';

const ENC = new URL('../../enc/', import.meta.url);
const read = p => readFile(new URL(p, ENC));

export async function openAlbum(password) {
  const { salt, it } = JSON.parse(await read('meta.json'));
  const base = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: Buffer.from(salt, 'hex'), iterations: it, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const dec = async p => {
    const b = await read(p);
    return Buffer.from(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)));
  };
  return { memos: withOrder(JSON.parse(await dec('data.bin'))), dec };
}

export const memoId = i => String(i).padStart(3, '0');

// 정렬값 s = 월*100+일. 날짜가 없는 메모는 앞 메모의 값을 이어받아 옛 순서를 지킨다.
export function withOrder(memos) {
  let year = 0, last = 0;
  return memos.map(({ est, ...m }) => {
    if (m.y !== year) { year = m.y; last = 0; }
    const hit = /^(\d{4})\. ?(\d{1,2})\. ?(\d{1,2})\./.exec(m.d);
    if (hit) last = Math.max(last, hit[2] * 100 + +hit[3]);
    return { ...m, s: last };
  });
}

const value = v => Buffer.isBuffer(v) ? { bytesValue: v.toString('base64') }
  : Array.isArray(v) ? { arrayValue: { values: v.map(value) } }
  : typeof v === 'number' ? { integerValue: String(v) }
  : { stringValue: v };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, value(v)]));

export async function seed({ base, headers, project, password, log = () => {} }) {
  const { memos, dec } = await openAlbum(password);
  const root = `projects/${project}/databases/(default)/documents`;
  let n = 0;
  const one = async m => {
    const id = memoId(m.i);
    const put = (col, data) => ({ update: { name: `${root}/${col}/${id}`, fields: fields(data) } });
    const [photo, thumb] = await Promise.all([dec(`p/${id}.bin`), dec(`t/${id}.bin`)]);
    const res = await fetch(`${base}/v1/${root}:commit`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ writes: [put('memos', m), put('photos', { img: photo }), put('thumbs', { img: thumb })] }),
    });
    if (!res.ok) throw new Error(`메모 ${id}을(를) 옮기지 못했습니다: ${res.status} ${await res.text()}`);
    log(++n, memos.length);
  };
  const queue = [...memos];
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
  return memos.length;
}
