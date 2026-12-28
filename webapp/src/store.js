import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
  collection, doc, onSnapshot, getDoc, getDocFromCache, writeBatch, updateDoc, serverTimestamp, Bytes,
  terminate, clearIndexedDbPersistence,
} from 'firebase/firestore';

const FAMILY = 'family@dad-memo.example';
let auth, db;

export async function init() {
  const cfg = await (await fetch('config.json')).json();
  const app = initializeApp(cfg);
  auth = getAuth(app);
  // 한 번 본 사진은 기기에 남겨 두어 무료 사용량을 아낀다.
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ cacheSizeBytes: 300 * 1024 * 1024, tabManager: persistentMultipleTabManager() }),
  });
  if (cfg.emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
}

export const onUser = cb => onAuthStateChanged(auth, cb);
export const signIn = pw => signInWithEmailAndPassword(auth, FAMILY, pw);

export async function lock() {
  await signOut(auth);
  try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* 다른 탭이 열려 있으면 못 지운다 */ }
}

export const watchMemos = (cb, fail) => onSnapshot(collection(db, 'memos'), snap => {
  cb(snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })));
}, fail);

const urls = new Map();
export function image(kind, id) {
  const key = `${kind}/${id}`;
  if (!urls.has(key)) {
    const ref = doc(db, kind, id);
    const p = getDocFromCache(ref).catch(() => getDoc(ref)).then(s => {
      if (!s.exists()) throw new Error('사진이 없습니다');
      return URL.createObjectURL(new Blob([s.data().img.toUint8Array()], { type: 'image/jpeg' }));
    });
    p.catch(() => urls.delete(key));
    urls.set(key, p);
  }
  return urls.get(key);
}

export const newId = () => doc(collection(db, 'memos')).id;

export async function addMemo(id, memo, { photo, thumb }) {
  const ref = doc(db, 'memos', id);
  const batch = writeBatch(db);
  batch.set(ref, { ...memo, up: true, at: serverTimestamp() });
  batch.set(doc(db, 'photos', ref.id), { img: Bytes.fromUint8Array(photo) });
  batch.set(doc(db, 'thumbs', ref.id), { img: Bytes.fromUint8Array(thumb) });
  await batch.commit();
}

export const idToken = () => auth.currentUser.getIdToken();
export const backupUrl = async () => (await getDoc(doc(db, 'settings', 'backup'))).data()?.url;

export const editMemo = (id, patch) => updateDoc(doc(db, 'memos', id), patch);
