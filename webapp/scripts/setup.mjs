// 파이어베이스에 앨범을 설치한다. 여러 번 실행해도 된다. 고친 코드를 다시 올릴 때도 이것을 쓴다.
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { seed, openAlbum } from './seed.mjs';

const FAMILY = 'family@dad-memo.example';
const APP_NAME = 'dad-memo';

const gcloud = (...a) => execFileSync('gcloud', [...a, '--quiet'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const run = (cmd, args) => { if (spawnSync(cmd, args, { stdio: 'inherit' }).status !== 0) throw new Error(`실패: ${cmd} ${args.join(' ')}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

function ask(question, { hidden } = {}) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise(resolve => {
    rl.question(question, a => { rl.close(); if (hidden) console.log(); resolve(a.trim()); });
    if (hidden) rl._writeToOutput = () => {};
  });
}

async function pickProject() {
  if (process.argv[2]) return process.argv[2];
  const list = JSON.parse(gcloud('projects', 'list', '--filter=labels.firebase=enabled', '--format=json'));
  if (!list.length) throw new Error('파이어베이스 프로젝트가 없습니다. https://console.firebase.google.com 에서 먼저 만들어 주세요.');
  list.forEach((p, i) => console.log(`  ${i + 1}. ${p.name} (${p.projectId})`));
  for (;;) {
    const p = list[await ask('앨범을 올릴 프로젝트 번호: ') - 1];
    if (p) return p.projectId;
  }
}

const project = await pickProject();
console.log(`\n[1/7] ${project} 준비`);
gcloud('services', 'enable', 'firebase.googleapis.com', 'firestore.googleapis.com', 'firebaserules.googleapis.com',
  'firebasehosting.googleapis.com', 'identitytoolkit.googleapis.com', `--project=${project}`);

const headers = { authorization: `Bearer ${gcloud('auth', 'print-access-token')}`, 'x-goog-user-project': project };
async function api(url, method = 'GET', body) {
  const res = await fetch(url, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${method} ${url}: ${res.status} ${json.error?.message ?? ''}`), { status: res.status, reason: json.error?.message ?? '' });
  return json;
}

console.log('[2/7] 메모를 담을 데이터베이스');
const dbs = JSON.parse(gcloud('firestore', 'databases', 'list', `--project=${project}`, '--format=json'));
if (!dbs.some(d => d.name.endsWith('/(default)'))) {
  gcloud('firestore', 'databases', 'create', '--database=(default)', '--location=asia-northeast3', '--type=firestore-native', `--project=${project}`);
}

console.log('[3/7] 가족 비밀번호');
const authConfig = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
for (;;) {
  try { await api(authConfig); break; } catch (e) {
    if (!/CONFIGURATION_NOT_FOUND/.test(e.reason)) throw e;
    console.log(`  아래 주소에서 "시작하기"를 눌러 주세요.\n  https://console.firebase.google.com/project/${project}/authentication`);
    await ask('  눌렀으면 Enter: ');
  }
}
// 비밀번호 로그인만 켜고, 바깥 사람이 계정을 만들거나 가족 계정을 지우지 못하게 한다.
await api(`${authConfig}?updateMask=signIn.email.enabled,signIn.email.passwordRequired,client.permissions.disabledUserSignup,client.permissions.disabledUserDeletion`, 'PATCH', {
  signIn: { email: { enabled: true, passwordRequired: true } },
  client: { permissions: { disabledUserSignup: true, disabledUserDeletion: true } },
});
const accounts = `https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts`;
const found = (await api(`${accounts}:lookup`, 'POST', { email: [FAMILY] })).users?.[0];
let password;
do {
  password = await ask(found ? '  새 가족 비밀번호 (그대로 두려면 Enter): ' : '  새 가족 비밀번호 (여섯 자 이상, 화면에 안 보여요): ', { hidden: true });
  if (!password && found) break;
  if (password.length < 6) console.log('  여섯 자보다 짧아요.');
  else if (await ask('  한 번 더: ', { hidden: true }) !== password) { console.log('  두 번이 서로 달라요.'); password = ''; }
} while (password.length < 6);
if (found) {
  if (password) await api(`${accounts}:update`, 'POST', { localId: found.localId, password });
} else {
  await api(accounts, 'POST', { email: FAMILY, password, emailVerified: true });
}

console.log('[4/7] 웹앱 등록');
const fb = `https://firebase.googleapis.com/v1beta1/projects/${project}/webApps`;
const findApp = async () => (await api(fb)).apps?.find(a => a.displayName === APP_NAME);
let app = await findApp();
if (!app) {
  await api(fb, 'POST', { displayName: APP_NAME });
  for (let i = 0; !app && i < 20; i++) { await wait(1500); app = await findApp(); }
  if (!app) throw new Error('웹앱 등록이 늦어지고 있습니다. 잠시 뒤 다시 실행해 주세요.');
}
const { apiKey, authDomain, projectId, appId } = await api(`${fb}/${app.appId}/config`);
await writeFile(new URL('../public/config.json', import.meta.url), JSON.stringify({ apiKey, authDomain, projectId, appId }));

console.log('[5/7] 웹앱 올리기');
run('npm', ['run', 'build']);
const deploy = () => run('npx', ['firebase', 'deploy', '--only', 'firestore:rules,hosting', '--project', project]);
try { deploy(); } catch {
  console.log('  올리지 못했습니다. 구글 계정으로 다시 로그인한 뒤 한 번 더 해 봅니다.');
  run('npx', ['firebase', 'login', '--reauth', '--no-localhost']);
  deploy();
}

console.log('[6/7] 지금까지의 메모 옮기기');
const base = 'https://firestore.googleapis.com';
const seeded = await api(`${base}/v1/projects/${project}/databases/(default)/documents:runAggregationQuery`, 'POST', {
  structuredAggregationQuery: {
    structuredQuery: { from: [{ collectionId: 'memos' }], where: { fieldFilter: { field: { fieldPath: 'i' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: '0' } } } },
    aggregations: [{ alias: 'n', count: {} }],
  },
});
if (+seeded[0].result.aggregateFields.n.integerValue >= 151) {
  console.log('  이미 옮겨져 있어요.');
} else {
  let old;
  for (;;) {
    old = await ask('  지금 깃허브 앨범의 비밀번호: ', { hidden: true });
    try { await openAlbum(old); break; } catch { console.log('  비밀번호가 맞지 않아요.'); }
  }
  await seed({ base, headers, project, password: old, log: (n, all) => process.stdout.write(`\r  ${n}/${all}`) });
  console.log();
}
console.log('[7/7] 원본 사진을 드라이브에 백업');
const setting = `${base}/v1/projects/${project}/databases/(default)/documents/settings/backup`;
const now = await api(setting).then(d => d.fields?.url?.stringValue, e => { if (e.status === 404) return null; throw e; });
if (!now) console.log(`  백업 스크립트의 PROJECT 자리에 넣을 값: ${project}`);
for (;;) {
  const url = await ask(now ? '  새 백업 주소 (그대로 두려면 Enter): ' : '  앱스 스크립트 웹 앱 주소 (나중에 하려면 Enter): ');
  if (!url) break;
  const text = /^https:\/\/script\.google\.com\/.+\/exec$/.test(url) ? await fetch(url).then(r => r.text(), () => '') : '';
  if (text.trim() !== 'dad-memo backup ready') { console.log('  이 주소에서 백업 스크립트가 응답하지 않아요. 주소와 "액세스 권한: 모든 사용자"를 확인해 주세요.'); continue; }
  await api(setting, 'PATCH', { fields: { url: { stringValue: url } } });
  console.log('  백업을 켰어요.');
  break;
}
console.log(`\n다 됐어요! 앨범 주소: https://${project}.web.app`);
