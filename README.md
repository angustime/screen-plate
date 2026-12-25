# 網版編號查詢（screen-plate）

用手機或電腦打開網址就能查詢網版編號的網頁。登入後可以使用，不用安裝。

- 正式網站：https://angustime.github.io/screen-plate/ （GitHub Pages，推上 `main` 後自動發布）
- 工作日誌：[WORKLOG.md](WORKLOG.md)
- 開發規則：[CLAUDE.md](CLAUDE.md)

> 這個 repo 是公開的，不放密碼、資料或後台程式。

## 功能
- 用編號或名稱搜尋
- 瀏覽現有字版：依版系列和名稱數篩選
- 新增、修改網版（有編輯權限的帳號）
- 匯出 EXCEL，並保留空白編號供紙本記錄
- 帳號密碼管理、異動記錄（總管理員）

## 檔案
| 檔案 | 內容 |
|---|---|
| `index.html`、`styles.css` | 畫面和樣式 |
| `app.js` | 登入、搜尋、編輯、匯出等功能 |
| `layout.js` | 版面計算 |
| `config.js` | 後台連線設定 |
| `manifest.webmanifest`、圖示 | 加入手機主畫面用 |
| `scripts/` | 開工檢查和收工備份 |

純 HTML、CSS、JavaScript，不需要安裝套件或打包。資料由另外的 Google Apps Script 後台提供。

## 常用指令
```powershell
node scripts/check-latest.mjs   # 開工：比較本機、GitHub、G 槽是否都是最新版
node scripts/backup.mjs         # 收工：推 GitHub，並存一份完整快照到 G 槽
```
收工備份會推上 `main`，網站會跟著重新發布。

## 換電腦
1. 安裝 Git 和 Node.js，執行 `git clone https://github.com/angustime/screen-plate.git C:\projects\screen-plate`。
2. GitHub 不能用時，把 G 槽備份資料夾 `snapshots` 裡最新的 zip 解壓縮，就是完整專案。
