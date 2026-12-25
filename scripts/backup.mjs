// 收工備份：推送 GitHub，並把整個專案（含 .git 完整歷史）壓成一份快照存到 Google 雲端硬碟（G 槽）。
// 用法：node scripts/backup.mjs            （推 GitHub＋存 G 槽）
//       node scripts/backup.mjs --no-push  （不推 GitHub，只存 G 槽）
// 規則：G:\我的雲端硬碟\AI_Projects_Backup\新專案開發規則.md（備份位置只有 GitHub 和 G 槽）
//
// G 槽結構：AI_Projects_Backup\網版編號查詢_screen-plate\
//   snapshots\*.zip   每次收工一份，解壓縮就是完整專案；只保留最新 5 份，更舊的自動清掉
//   latest.json       最後一次備份的提交編號、快照檔名和雜湊（開工檢查會讀）
//   最新版.txt        同上，給人看的
//   backup-log.txt    每次備份一行
//
// 防止舊版蓋掉新版：
//   1. 本機比 GitHub 舊，或兩邊分岔 → 整個停止，什麼都不做。
//   2. G 槽記錄的提交是本機沒有的 → 不寫入 G 槽，請先回報使用者。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const PROJECT = resolve(import.meta.dirname, '..');
const NAME = '網版編號查詢_screen-plate'; // G 槽資料夾名稱
const REMOTE = 'origin'; // GitHub remote 名稱
const EXCLUDE = ['node_modules']; // 可以重新產生的東西
const SECRET_FILES = []; // 機密檔：不放進快照，存在時會提醒
const KEEP = 5; // G 槽保留幾份快照
const BOM = '\uFEFF'; // 讓 Windows 記事本正確顯示中文

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, {
  cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, ...opts,
}).toString().trim();
const git = (...a) => run('git', a);
const ok = (fn) => { try { fn(); return true; } catch { return false; } };
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const day = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())];
const time = [pad(now.getHours()), pad(now.getMinutes()), pad(now.getSeconds())];
const stamp = `${day.join('')}_${time.join('')}`;
const human = `${day.join('-')} ${time.join(':')}`;
const problems = [];

// 找 Google 雲端硬碟：平常是 G 槽，別台電腦代號可能不同。AI_BACKUP_ROOT 只給測試用。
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

// ---- 1. 跟 GitHub 比對，確定本機不是舊版 ----
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
if (branch === 'HEAD') {
  console.log('✗ 目前不在任何分支上，請先切回分支再備份，這次什麼都沒做。');
  process.exit(1);
}
const upstream = `${REMOTE}/${branch}`;
const fetched = ok(() => run('git', ['fetch', '-q', REMOTE], { timeout: 60000 }));
if (!fetched) {
  problems.push('連不上 GitHub：沒有推送，也無法確認本機是不是最新版。');
} else if (ok(() => git('rev-parse', '--verify', '-q', `refs/remotes/${upstream}`))) {
  const local = git('rev-parse', 'HEAD');
  const remote = git('rev-parse', upstream);
  let localHasRemote = ok(() => git('merge-base', '--is-ancestor', remote, local));
  if (!localHasRemote) {
    console.log(ok(() => git('merge-base', '--is-ancestor', local, remote))
      ? '✗ 本機比 GitHub 舊。請先 git pull --ff-only 再備份，這次什麼都沒做。'
      : '✗ 本機和 GitHub 各有對方沒有的提交（分岔）。請先問使用者怎麼合併，這次什麼都沒做。');
    process.exit(1);
  }
}

// ---- 2. 推送 GitHub ----
let pushed = 'no';
if (process.argv.includes('--no-push')) {
  pushed = 'skipped';
  console.log('· 依參數略過 GitHub 推送');
} else if (fetched) {
  const sent = ok(() => run('git', ['push', '-q', REMOTE, branch], { timeout: 120000 }));
  pushed = sent && git('rev-parse', upstream) === git('rev-parse', 'HEAD') ? 'ok' : 'failed';
  if (pushed === 'ok') console.log(`✓ GitHub：${upstream} = ${git('rev-parse', '--short', 'HEAD')}`);
  else problems.push('推送 GitHub 失敗，GitHub 上不是最新版。');
}

// ---- 3. G 槽：先確認那裡沒有本機缺少的提交 ----
const head = git('rev-parse', 'HEAD');
const short = git('rev-parse', '--short', 'HEAD');
const branches = git('for-each-ref', '--format=%(refname:short)=%(objectname:short)', 'refs/heads').split('\n').join(' ');
const dirty = git('status', '--porcelain') !== '';
const root = findBackupRoot();
const base = root && join(root, NAME);

function missingFromLocal() {
  const json = join(base, 'latest.json');
  const txt = join(base, '最新版.txt');
  let text = '';
  if (existsSync(json)) {
    const r = JSON.parse(readFileSync(json, 'utf8').replace(/^\uFEFF/, ''));
    text = `${r.head} ${r.branches ?? ''}`;
  } else if (existsSync(txt)) {
    text = readFileSync(txt, 'utf8').split(/\r?\n/).filter((l) => /^(HEAD|分支|所有分支)：/.test(l)).join(' ');
  }
  const shas = [...text.matchAll(/(?:^|[\s=：])([0-9a-f]{7,40})(?=\s|$)/g)].map((m) => m[1]);
  return shas.find((s) => !ok(() => git('cat-file', '-e', `${s}^{commit}`)));
}

if (!root) {
  problems.push('找不到 Google 雲端硬碟的 AI_Projects_Backup（沒有啟動或沒有登入），G 槽沒有備份。');
} else {
  try {
    const unknown = missingFromLocal();
    if (unknown) throw Error(`G 槽記錄的提交 ${unknown.slice(0, 7)} 是本機沒有的，可能有更新的進度。請先回報使用者`);
    saveSnapshot();
  } catch (e) {
    problems.push(`G 槽沒有備份成功：${e.message}`);
  }
}

// ---- 4. 建立快照、複製到 G 槽並核對 ----
function saveSnapshot() {
  const proj = basename(PROJECT);
  const zipName = `${NAME}_${stamp}_${short}.zip`;
  const tmpZip = join(tmpdir(), zipName);
  const snaps = join(base, 'snapshots');
  try {
    // Windows 內建 tar.exe：會包含隱藏的 .git；hdrcharset=UTF-8 讓中文檔名不會亂碼
    run('C:\\Windows\\System32\\tar.exe', ['--options', 'hdrcharset=UTF-8', '-a', '-c', '-f', tmpZip,
      ...[...EXCLUDE, ...SECRET_FILES].flatMap((p) => ['--exclude', `${proj}/${p}`]), '-C', dirname(PROJECT), proj]);
    const sha = sha256(tmpZip);
    const bytes = statSync(tmpZip).size;
    mkdirSync(snaps, { recursive: true });
    copyFileSync(tmpZip, join(snaps, zipName));
    if (sha256(join(snaps, zipName)) !== sha) throw Error('複製到 G 槽後內容不符');

    const info = { project: NAME, time: human, computer: hostname(), branch, head, branches, dirty, pushed, snapshot: zipName, snapshotBytes: bytes, snapshotSha256: sha };
    writeFileSync(join(base, 'latest.json'), JSON.stringify(info, null, 2) + '\n');
    writeFileSync(join(base, '最新版.txt'), `${BOM}時間：${human}\r\n電腦：${hostname()}\r\n目前分支：${branch}\r\nHEAD：${short}\r\n分支：${branches}\r\n未提交變更：${dirty ? '有' : '無'}\r\nGitHub 推送：${pushed}\r\n快照：${zipName}\r\n還原方式：解壓縮快照就是完整專案（含 .git）\r\n`);
    appendFileSync(join(base, 'backup-log.txt'), `${stamp}  computer=${hostname()}  branch=${branch}  HEAD=${short}  dirty=${dirty}  push=${pushed}  snapshot=${zipName} (${Math.round(bytes / 1024)}KB)  sha256=${sha}\n`);
    console.log(`✓ G 槽：${zipName}（${Math.round(bytes / 1024)} KB，複製後核對相符）`);
    // 只留最新 KEEP 份。走到這裡代表新快照已核對成功；刪掉的檔案會進 Google 雲端硬碟的垃圾桶
    const old = readdirSync(snaps).filter((f) => f.startsWith(`${NAME}_`) && /_\d{8}_\d{6}(_[0-9a-f]+)?\.zip$/.test(f) && f !== zipName).sort().reverse().slice(KEEP - 1);
    try {
      for (const f of old) rmSync(join(snaps, f));
      if (old.length) console.log(`✓ 快照只留最新 ${KEEP} 份，已清掉 ${old.length} 份舊的`);
    } catch (e) {
      console.log(`⚠ 舊快照沒有清完：${e.message}（新快照已存好）`);
    }
  } finally {
    rmSync(tmpZip, { force: true });
  }
}

// ---- 5. 結果 ----
if (dirty) console.log('⚠ 有未提交的修改：快照裡有，但 GitHub 沒有。');
for (const f of SECRET_FILES) if (existsSync(join(PROJECT, f))) console.log(`⚠ 機密檔 ${f} 沒有放進快照，也不在 GitHub。請問使用者要怎麼備份。`);
for (const p of problems) console.log(`✗ ${p}`);
console.log(problems.length ? '結果：有項目沒完成，請照實回報。' : '結果：全部完成。右下角的 Google 雲端硬碟顯示同步完成後才能關機。');
process.exit(problems.length ? 1 : 0);
