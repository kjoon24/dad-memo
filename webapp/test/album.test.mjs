// npm test 로 에뮬레이터 안에서 실행한다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp, getApps } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  writeBatch, serverTimestamp, Bytes, setLogLevel,
} from 'firebase/firestore';
import { withOrder } from '../scripts/seed.mjs';
import { parseTranscript } from '../src/transcript.js';

const project = 'demo-dad-memo', FAMILY = 'family@dad-memo.example', owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
setLogLevel('silent');

function client(name) {
  const app = initializeApp({ apiKey: 'demo', projectId: project }, name);
  const auth = getAuth(app), db = getFirestore(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return { auth, db };
}
const family = client('family'), stranger = client('stranger'), nobody = client('nobody');
const memo = () => ({ y: 2026, s: 1228, d: '2026. 12. 28. (월)', date: '2026-12-28', t: '시험', g: [], b: [], n: [], up: true, at: serverTimestamp() });
const denied = p => assert.rejects(p, { code: 'permission-denied' });

function upload(db, id, data = memo(), size = 1000) {
  const b = writeBatch(db);
  b.set(doc(db, 'memos', id), data);
  b.set(doc(db, 'photos', id), { img: Bytes.fromUint8Array(new Uint8Array(size)) });
  b.set(doc(db, 'thumbs', id), { img: Bytes.fromUint8Array(new Uint8Array(100)) });
  return b.commit();
}

before(async () => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE', headers: owner });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${project}/accounts`, { method: 'DELETE', headers: owner });
  const made = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${project}/accounts`, {
    method: 'POST', headers: owner, body: JSON.stringify({ email: FAMILY, password: 'test-password', emailVerified: true }) });
  assert.ok(made.ok, await made.text());
  const old = await fetch(`http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/memos/000`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { t: { stringValue: '옛 메모' }, y: { integerValue: '2021' } } }) });
  assert.ok(old.ok, await old.text());
  await signInWithEmailAndPassword(family.auth, FAMILY, 'test-password');
  await createUserWithEmailAndPassword(stranger.auth, 'someone@else.example', 'test-password');
});

after(() => Promise.all(getApps().map(deleteApp)));

test('가족만 읽을 수 있다', async () => {
  assert.equal((await getDocs(collection(family.db, 'memos'))).size >= 1, true);
  await denied(getDocs(collection(stranger.db, 'memos')));
  await denied(getDoc(doc(nobody.db, 'photos', '000')));
});

test('가족만 올릴 수 있다', async () => {
  await upload(family.db, 'new1');
  assert.equal((await getDoc(doc(family.db, 'photos', 'new1'))).data().img.toUint8Array().length, 1000);
  await denied(upload(stranger.db, 'new2'));
  await denied(upload(nobody.db, 'new3'));
});

test('올린 메모는 고치고 숨길 수 있지만 완전히 지울 수는 없다', async () => {
  await upload(family.db, 'new4');
  const ref = doc(family.db, 'memos', 'new4');
  await updateDoc(ref, { t: '고친 제목', b: ['한 줄'], g: ['기도'] });
  await updateDoc(ref, { hidden: true });
  await denied(deleteDoc(ref));
  await denied(updateDoc(ref, { up: false }));
  await denied(setDoc(doc(family.db, 'photos', 'new4'), { img: Bytes.fromUint8Array(new Uint8Array(5)) }));
});

test('처음 옮겨 온 메모는 바뀌지 않는다', async () => {
  await denied(updateDoc(doc(family.db, 'memos', '000'), { t: 'x' }));
  await denied(upload(family.db, '000'));
});

test('백업 주소는 가족이 읽기만 한다', async () => {
  const ref = doc(family.db, 'settings', 'backup');
  await getDoc(ref);
  await denied(setDoc(ref, { url: 'https://x.example' }));
  await denied(getDoc(doc(stranger.db, 'settings', 'backup')));
  await updateDoc(doc(family.db, 'memos', 'new1'), { bak: true });
  await updateDoc(doc(family.db, 'memos', 'new1'), { b: ['글'], tx: true });
});

test('모양이 다른 메모와 너무 큰 사진은 막는다', async () => {
  await denied(upload(family.db, 'bad1', { ...memo(), extra: 1 }));
  await denied(upload(family.db, 'bad2', memo(), 1_000_001));
  await denied(setDoc(doc(family.db, 'photos', 'orphan'), { img: Bytes.fromUint8Array(new Uint8Array(5)) }));
});

test('날짜 없는 메모는 앞 메모 자리에 남는다', () => {
  const d = ['2021년 표어', '2021. 5. 14. (금)', '날짜 없음', '2021. 5. 21.'].map((d, i) => ({ i, y: 2021, d }));
  assert.deepEqual(withOrder([...d, { i: 4, y: 2022, d: '날짜 없음' }]).map(m => m.s), [0, 514, 514, 521, 0]);
});

test('글 파일은 맞는 모양만 받는다', () => {
  const ok = parseTranscript('{"date":"2026-12-25","title":" 성탄 ","body":["첫 줄 ","",3],"topics":["기도","없는 주제"],"notes":[]}', ['감사·찬양', '기도']);
  assert.deepEqual(ok, { title: '성탄', date: '2026-12-25', b: ['첫 줄'], n: [], g: ['기도'] });
  assert.equal(parseTranscript('{"date":"2026-02-31","body":["가"]}', []).date, null);
  for (const bad of ['', 'null', '{"body":[]}', '{"body":"글"}']) assert.equal(parseTranscript(bad, []), null);
});
