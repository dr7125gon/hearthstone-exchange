# 爐石股市交易所

可部署的獨立全端原型，繁體中文操作介面。詳規見 SPEC.md。
**不會修改原排行榜網站。** Cloudflare 遠端尚未部署，需使用你自己的 Cloudflare 帳號。
 
## 本機測試（Node 22+）
解壓縮後在專案目錄執行：
```bash
npm test
npm run dev
```
開 http://localhost:8787 。本機每五分鐘讀取原排行榜，第一次同步即開始。測試資料保存在 local-state.json，與正式 Worker 完全分開。設定 ADMIN_KEY 環境變數才可使用管理後台，不要把密碼放進 Git。
 
## 正式部署（建議直接使用 Wrangler）
```bash
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put ADMIN_KEY
```
最後一個指令輸入你自己產生的高熵管理員金鑰（不必提供給 ChatGPT）。部署名稱 hearthstone-exchange，wrangler.toml 已定義獨立 SQLite Durable Object、網站資產及每分鐘排程（每五分鐘抓取行情）。無需建立 D1 或改原 Worker；Durable Object migration 會建立獨立 SQLite DB。
部署後使用 Wrangler 顯示的 workers.dev URL，先等待最多五至十分鐘首次快照，再註冊、發起 IPO。
 
部署後驗證：
1. 打開 /api/state，確認 source.season、source.end。原站仍維持原樣。
2. 先使用測試帳號確認 100 萬、造市商及結算池各增加 100 萬。
3. 12 月單人發起 IPO，30 分鐘倒數；1 月起自動兩人發起、兩小時認購。
4. 測限價、市價、撤單、放空、回補及麥斯。管理後台僅你持有的金鑰能使用。
5. 月底確認末榜及實際官方截止時間。若需要人工確認，用「確認月底結算」，不可提前結算。
 
## 原始碼

升級前請先讀 [SQLite 遷移、回退與後續接入說明](STORAGE.md)。新版寫入後，舊分段不再更新。

- src/engine/：純交易核心、IPO、造市、融券、下市、結算
- src/server/：API、登入、管理權限
- src/index.js、src/exchange.js：Cloudflare Worker、SQLite DO
- src/worker/、src/services/、src/storage/：排程、行情、備援與持久化
- public/：前端
- test/：自動測試；本機 Node 版本已驗證
- local.mjs：開發用 HTTP 伺服器
 
正式運行會受 Cloudflare 帳號方案與資源用量限制；測試前檢查帳號用量，不承諾永遠免費。此版本是虛擬股市遊戲，不是真實金錢交易。
