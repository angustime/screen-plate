// 開工檢查：比較本機、GitHub、G 槽（Google 雲端硬碟）哪個最新，用提交紀錄判斷，不看檔案日期。
// 用法：node scripts/check-latest.mjs
// 只讀取和 git fetch，不會修改、覆蓋或刪除任何檔案。
// 規則：G:\我的雲端硬碟\AI_Projects_Backup\新專案開發規則.md
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { join, resolve } from 'node:path';

const PROJECT = resolve(import.meta.dirname, '..');
const NAME = '網版編號查詢_screen-plate'; // G 槽資料夾名稱
const REMOTE = 'origin'; // GitHub remote 名稱

let level = 0; // 0＝可以開工 1＝要先處理 2＝停下來問使用者
const say = (mark, text, lv = 0) => { console.log(`  ${mark} ${text}`); level = Math.max(level, lv); };
const git = (...a) => execFileSync('git', a, {
  cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).toString().trim();
const ok = (fn) => { try { fn(); return true; } catch { return false; } };
const has = (sha) => ok(() => git('cat-file', '-e', `${sha}^{commit}`));
const isOlder = (a, b) => ok(() => git('merge-base', '--is-ancestor', a, b));

// 平常是 G 槽，別台電腦代號可能不同。AI_BACKUP_ROOT 只給測試用。
function findBackupRoot() {
  if (process.env.AI_BACKUP_ROOT) return process.env.AI_BACKUP_ROOT;
  for (const letter of 'GCDEFHIJKLMNOPQRSTUVWXYZ') {
    for (const drive of ['我的雲端硬碟', 'My Drive']) {
      const p = `${letter}:\\${drive}\\AI_Projects_Backup`;
      if (existsSync(p)) return p;
    }
  }
  return '';
}

console.log(`===== 網版編號查詢 開工檢查（${hostname()}）=====`);

console.log('【本機】');
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const head = git('rev-parse', 'HEAD');
say('·', `分支 ${branch}，${git('log', '-1', '--format=%h %ci %s')}`);
const dirty = git('status', '--porcelain');
if (dirty) say('⚠', `有 ${dirty.split('\n').length} 個未提交的修改，先回報使用者，不要覆蓋`, 1);
else say('✅', '沒有未提交的修改');

console.log('【GitHub】');
if (!ok(() => git('fetch', '-q', REMOTE))) {
  say('❌', '連不上 GitHub，無法確認是不是最新版', 2);
} else {
  const locals = git('for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n');
  for (const b of new Set([branch, ...locals])) {
    const r = `${REMOTE}/${b}`;
    if (!ok(() => git('rev-parse', '--verify', '-q', `refs/remotes/${r}`))) {
      // 內容已經併進目前分支的舊分支不用提醒
      if (!isOlder(b, 'HEAD') || b === branch) say('⚠', `${b}：GitHub 沒有這個分支，還沒推上去`, 1);
      continue;
    }
    const [ahead, behind] = git('rev-list', '--left-right', '--count', `${b}...${r}`).split(/\s+/).map(Number);
    if (!ahead && !behind) say('✅', `${b}：本機和 GitHub 一樣`);
    else if (!ahead) say('⚠', `${b}：GitHub 較新 ${behind} 個提交 → ${dirty ? '有未提交的修改，先問使用者' : 'git pull --ff-only 更新，再補做 G 槽備份'}`, 1);
    else if (!behind) say('⚠', `${b}：本機較新 ${ahead} 個提交 → 執行收工備份推上去`, 1);
    else say('❌', `${b}：兩邊各有對方沒有的提交（本機 ${ahead}、GitHub ${behind}）→ 停下來問使用者`, 2);
  }
  const merged = git('for-each-ref', '--format=%(refname:lstrip=3)', `refs/remotes/${REMOTE}`).split('\n')
    .filter((b) => b && b !== 'HEAD' && !locals.includes(b) && !isOlder(`${REMOTE}/${b}`, 'HEAD') && !isOlder(`${REMOTE}/${b}`, `${REMOTE}/main`));
  for (const b of merged) say('⚠', `GitHub 有本機沒有的分支 ${b}，內容還沒併進來（可能是在外面用 Duet 改的）`, 1);
}

console.log('【G 槽】');
const root = findBackupRoot();
const base = root && join(root, NAME);
if (!root) say('❌', '找不到 Google 雲端硬碟的 AI_Projects_Backup，無法確認 G 槽版本', 2);
else checkDrive();

function checkDrive() {
  const json = join(base, 'latest.json');
  const txt = join(base, '最新版.txt');
  let rec;
  try {
    if (existsSync(json)) rec = JSON.parse(readFileSync(json, 'utf8').replace(/^\uFEFF/, ''));
    else if (existsSync(txt)) {
      const v = Object.fromEntries(readFileSync(txt, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split(/：(.*)/s)));
      rec = { time: v['時間'], computer: v['電腦'], head: v['HEAD'], dirty: v['未提交變更'] === '有', snapshot: v['快照'] };
    }
  } catch (e) {
    return say('❌', `G 槽的版本紀錄讀不出來：${e.message}`, 2);
  }
  if (!rec?.head) return say('⚠', 'G 槽還沒有版本紀錄，要做一次收工備份', 1);
  say('·', `${rec.time}，電腦 ${rec.computer}，提交 ${rec.head.slice(0, 7)}`);
  if (!has(rec.head)) say('❌', 'G 槽的提交是本機和 GitHub 都沒有的 → 停下來問使用者，不要覆蓋', 2);
  else if (git('rev-parse', rec.head) === head) say('✅', '和本機一樣');
  else if (isOlder(rec.head, 'HEAD')) say('⚠', 'G 槽較舊 → 執行收工備份補上', 1);
  else if (isOlder('HEAD', rec.head)) say('⚠', 'G 槽較新 → 先更新本機', 1);
  else say('⚠', 'G 槽最後一次備份的是別的分支，請確認目前分支是不是要開發的', 1);
  if (rec.dirty) say('⚠', '上次備份時有未提交的修改，那些修改只在 G 槽快照裡', 1);
  if (!rec.snapshot) return;
  const zip = join(base, 'snapshots', rec.snapshot);
  if (!existsSync(zip)) say('⚠', `找不到快照 ${rec.snapshot}，可能還在同步`, 1);
  else if (rec.snapshotSha256) {
    const same = statSync(zip).size === rec.snapshotBytes && createHash('sha256').update(readFileSync(zip)).digest('hex') === rec.snapshotSha256;
    if (same) say('✅', '快照檔案完整');
    else say('⚠', '快照內容和紀錄不符，可能還在同步或已損壞', 1);
  }
}

console.log(['結論：✅ 三邊一致，可以開工。', '結論：⚠ 先處理上面的 ⚠ 項目再開工。', '結論：❌ 不可以開工，請把 ❌ 項目回報使用者，不要自行覆蓋。'][level]);
