// 웹앱에서 올린 원본 사진을 내 드라이브에 저장하고, 옮겨 적은 글을 웹앱에 돌려주는 구글 앱스 스크립트.
// script.google.com 새 프로젝트에 붙여 넣고 "웹 앱"으로 배포한다.
const PROJECT = '파이어베이스-프로젝트-ID';
const PARENT = '드라이브-폴더-ID';
const FOLDER = '웹앱에서 올린 원본';

function doGet() {
  folder();
  return ContentService.createTextOutput('dad-memo backup ready');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    out = req.texts ? texts(req) : save(req);
  }
  catch (err) { out = { ok: false, error: String(err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function save({ id, token, type, data }) {
  if (!/^\w{20}$/.test(id) || !/^image\/[\w.+-]+$/.test(type)) return { ok: false, error: 'bad request' };
  // 가족으로 로그인한 사람만 이 메모를 읽을 수 있다. 읽히면 가족이 보낸 것이다.
  const res = read(`memos/${id}`, token);
  if (res.getResponseCode() !== 200) return { ok: false, error: `denied ${res.getResponseCode()}` };
  const date = JSON.parse(res.getContentText()).fields.date.stringValue;
  const ext = type.slice(6).replace('jpeg', 'jpg').replace(/\W.*/, '');
  const name = `${date}_${id}.${ext}`;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const dir = folder();
    if (!dir.getFilesByName(name).hasNext()) dir.createFile(Utilities.newBlob(Utilities.base64Decode(data), type, name));
  } finally { lock.releaseLock(); }
  return { ok: true };
}

// 사진과 같은 폴더에 "메모ID.txt"로 놓인 글을 찾아 돌려준다.
function texts({ texts: ids, token }) {
  if (!Array.isArray(ids) || ids.length > 50 || !ids.every(id => /^\w{20}$/.test(id))) return { ok: false, error: 'bad request' };
  const res = read('settings/backup', token);
  if (res.getResponseCode() !== 200) return { ok: false, error: `denied ${res.getResponseCode()}` };
  const dir = folder(), found = {};
  for (const id of ids) {
    const files = dir.getFilesByName(`${id}.txt`);
    if (files.hasNext()) found[id] = files.next().getBlob().getDataAsString('UTF-8');
  }
  return { ok: true, found };
}

function read(path, token) {
  return UrlFetchApp.fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${path}`,
    { headers: { Authorization: `Bearer ${token}` }, muteHttpExceptions: true });
}

function folder() {
  const parent = DriveApp.getFolderById(PARENT);
  const found = parent.getFoldersByName(FOLDER);
  return found.hasNext() ? found.next() : parent.createFolder(FOLDER);
}
