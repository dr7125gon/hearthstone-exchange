# 獨立備援交易所（不使用 Cloudflare Worker / Durable Object）

前端：GitHub Pages（`docs/`）。交易 API：Supabase Edge Function。帳本：Supabase Postgres。
沿用原交易引擎及登入碼。備援模式預設待命；不得與原交易所同時操作同一本帳本。禁止自動雙寫、禁止以新空帳本覆蓋舊資料。

## 1. 建立後端
1. 建立自己的 Supabase 專案。
2. 在 SQL Editor 執行 `backup/schema.sql`。資料表開啟 RLS，只有服務角色能透過 RPC 傳入／讀取帳本。
3. 在 Edge Functions 建立名為 `hearthstone-backup` 的 Function，貼入 `backup/deploy-edge.js` 並部署。關閉平台的 Verify JWT（本程式以原交易所的專用登入碼和 session 驗證，並限制網頁 Origin）。
4. 在 Edge Functions Secrets 設定兩個高強度、不同的密鑰：`BACKUP_ADMIN_KEY`、`BACKUP_CRON_KEY`；`BACKUP_ALLOWED_ORIGIN` 預設為 `https://dr7125gon.github.io`。Supabase 服務角色金鑰使用內建環境變數，不可放在 GitHub 網頁、公開 repo 或對話。
5. 在 Supabase 啟用 pg_cron 與 pg_net，於 SQL Editor 按說明執行 `backup/cron.sql`（自行填自己的 URL 和 cron 密鑰）。每分鐘執行造市、IPO、利息、風控、結算；每五分鐘讀取排行榜，待命時不執行交易。
6. 確認以瀏覽器開啟 `https://PROJECT.supabase.co/functions/v1/hearthstone-backup/health`，初始應為 enabled:false、hasLedger:false。

## 2. GitHub Pages
Repository Settings → Pages → Deploy from a branch → `backup-exchange`、`/docs` → Save。
將 `docs/backend-config.js` 裡的 BACKUP_API_URL 填成公開的 Supabase 函式 URL（僅 URL，不是任何金鑰）。
發布後站址為 https://dr7125gon.github.io/hearthstone-exchange/ ；原 workers.dev 網頁不受影響。

## 3. 匯入既有帳本（首選）
- 先停用原交易所的交易與定時撮合，勿等配額重置後讓舊帳本繼續運作。確認後才可啟用備援。
- Cloudflare Data Studio 查詢 `SELECT n,body FROM state_chunks ORDER BY n;` 並匯出完整 JSON/CSV；若因配額鎖定讀不到，可用官方冷儲存匯出或等重置後先停止原站，再匯出 SQLite。需要同一時間點的全部列，不能分段匯出拼接不同版本。
- 私下保存匯出檔，不可上傳公共 GitHub。執行 `python backup/import-ledger.py FILE https://PROJECT.supabase.co/functions/v1/hearthstone-backup`。會要求確認原站停用，並以隱藏輸入方式詢問備援管理金鑰。
- 匯入前驗證帳本資金及股數守恆，伺服器拒絕覆蓋已存在的帳本。匯入不會立即開放交易。玩家在備援站以原登入碼重新登入。
- 若決定完整移轉，先開放備援站，之後禁止開啟舊 Worker 交易。回切至舊 Worker 需要停下備援站並另做完整資料遷移，不可直接切回舊帳本。
- 管理員可使用原管理員功能要求結算（原本就有確認模式，可採最近有效快照），不偽造不存在的最後排名。

## 4. 僅需要獨立緊急賽季時
管理者可向 `/control/seed` POST `{"mode":"isolated","confirm":"獨立賽季不合併"}`，再向 `/control/enable` POST `{"enabled":true}`，均需 X-Admin-Key。**這是新帳本，不能假裝原帳號或資產已轉移**。既有原站玩家可選擇重新註冊；未來不合併兩份資產。

## 維護
`npm ci && node backup/build.mjs` 會依現有 engine/API 產生單檔部署程式及靜態網頁；不會覆寫既有公開後端 URL。
Supabase 有獨立免費額度、CPU/流量限制，並非無限容量。預設使用具版本的原子 CAS，發生併發交易會讀取最新帳本後重試，避免雙重支出。實際線上效能需於專案建立後驗證。

## 5. 主／備援雙向切換、單方向複製（新版）
在 Cloudflare 與 Supabase 都設定相同的高強度秘密 `REPLICATION_KEY`。**不能放 repo、前端或公開連結。**
- Cloudflare secrets/variables：`REPLICATION_PEER_URL=https://PROJECT.supabase.co/functions/v1/hearthstone-backup/replication/export`；`REPLICATION_ROLE=active`（正常營運）或 `standby`（凍結原站）。保留既有資料庫 binding。建議在 dashboard 設為 secret 以免部署覆蓋。
- Supabase Edge secrets：`REPLICATION_PEER_URL=https://hearthstone-exchange.dr7125gon444.workers.dev/api/replication/export`。
- 正常時每五分鐘由待命站讀取唯一開放交易站的完整帳本，版本必須比上次新，通過資金／股數守恆檢查才原子更新。啟用交易的一側永不被對方覆寫。原站額度耗盡時保留最後成功備份，不以空資料覆蓋。
- 從原站切到備援：先設定 Cloudflare `REPLICATION_ROLE=standby`，看 `/api/replication/status` 確認角色。若原帳本可讀，備援網頁按「擷取已凍結來源」，再按「啟用備援交易」。如原帳本讀不到，只能以最後成功備份啟用，並接受最近幾分鐘交易可能回退。原站重新可用時仍需保持 standby。
- 備援交易期間原站每五分鐘反向擷取備援帳本。手動切回：先按「凍結備援交易」，再在原站 standby 時以管理金鑰 POST `/api/admin/replica-pull`，JSON `{"confirm":"來源已凍結"}`，確認已收到最後版本；這步是開放原站的先決條件。最後才調整原站角色 active 並部署，不可雙邊都開放。
- 備援站與主站都不可自動升級為 active。劇烈故障時必須由製作人先停止原站（包括其排程），避免重新上線後發生雙寫。若連狀態端點也失聯，緊急切換要求外部停用與明確確認。
- 兩地傳送的是完整私有帳本（包含雜湊及 session 雜湊），經 HTTPS 和共享秘密保護，只送至自己的另一個後端，不公開給 GitHub Pages。兩端都保持原登入碼登入。

## 共享公開行情
先在 Supabase SQL Editor 執行 `backup/public-market.sql`（獨立且僅供公開讀取的 bucket）。Edge Function 必須部署新的 `backup/deploy-edge.js`，並保留現有 service-role、同步金鑰及寫入端角色設定。每次成功接收主站帳本時，Edge 只上傳主站生成的公開投影，而非帳本；主站公開畫面直接讀 Storage，私人畫面與下單仍用權威交易 API。發布檔案失敗不影響帳本同步。主站和備援引擎同時支援日內券源與出借權益，必須先更新備援再開放新規則，否則舊備援會拒絕新格式帳本。切換交易站時仍需遵守原有單寫者交接流程。
