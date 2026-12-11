# 獨立管理後台：第一階段準備

## 2026-12-11 隔離準備（尚不可切換）

後續已部署獨立測試 Worker 及新測試 D1；沒有設定 Access 身分參數，端點目前全部拒絕，尚未完成 Access 配置及雲端登入驗收。資源與阻礙詳見 `docs/HANDOFF-2026-12-11.md`。

`server/admin-isolated.mjs` 是同一 Worker 內驗證 Access 與存取資料的唯讀原型，不跨 Service Binding 傳遞身分。每個請求都檢查 Access context、audience、核准信箱，再重新查資料庫中同信箱帳號是否啟用且為 admin；只允許會員清單和含未上架項目的課程清單讀取，以及測試首頁。其他物件、動作及全部寫入預設拒絕。測試以記憶體 SQLite 和模擬 Access context 隔離執行，並非真實 Cloudflare Access 或 D1 端對端驗證；尚未建立雲端測試 Worker、獨立測試 D1 或實作寫入後台。此原型不得連結正式 D1。日後新增寫入時須逐項定義對象及動作權限、驗證輸入、CSRF 防護與稽核，並另行測試；薪資和授權操作不在範圍。

### 舊入口盤點與繞過風險

| 入口 | 資料／動作 | 現有保護及風險 |
| --- | --- | --- |
| GET `/api/admin/status` | 管理狀態 | 舊網站 admin session；不經新 Access |
| GET `/api/admin/members` | 會員清單與篩選 | 舊網站 admin session；不經新 Access |
| GET `/api/admin/catalog` | 全課程（含未上架）及分類 | 舊網站 admin session；不經新 Access |
| POST `/api/admin/category` | 新增／修改分類，寫入稽核 | 舊網站 admin session 與同源檢查；不經新 Access |
| POST `/api/admin/course` | 新增／修改課程，寫入稽核 | 同上 |
| POST `/api/admin/role` | 變更會員角色、撤銷該會員 session、寫入角色與管理稽核 | 同上；可提升其他會員角色，屬高風險入口 |
| POST `/api/payments/ecpay/notify` | 綠界成功通知可寫入付款授權 | 簽章、訂單與金額檢查；非管理入口，也不經 Access。其獨立金流安全驗收未完成；不能因封鎖管理路徑認為此入口已處理 |
| CLI `account:create` / `account:role` | 本機 SQLite 建帳／改角色 | 明確指定 `AUTH_DB_PATH`；不可指向正式資料或私有備份；直接 D1／Cloudflare 控制台與遷移權限仍是獨立管理面 |

`/api/catalog` 公開已上架資料，`/api/my-courses` 依使用者讀取現有授權；學習、收藏與付款建單等各自使用會員 session，並非後台角色或授權管理介面。未發現一般 HTTP 手動新增／撤銷課程授權的管理端點；資料庫直接操作及付款回呼仍可影響授權。本機 `server/auth.mjs` 另提供 status／members 測試入口，不是已部署的 Worker。

### 切換與回復預案

程式新增可選 `LEGACY_ADMIN_DISABLED=true`，在舊 Worker 全部 `/api/admin` 命名空間回 404；預設未啟用，沒有改動線上設定。正式切換前先在完全獨立測試 Worker／D1 套用 migrations 和合成資料，建立專用 Access 應用及 allow policy；逐項驗證不同身分、失效、偽造標頭、讀寫／未知路徑、舊網址及正常會員功能。須先完成安全寫入與真正可用的管理介面、實際 PIN 驗收和回復演練，向使用者確認停用舊後台造成的影響並獲同意，才可部署。切換需記錄當時部署版本、設定及備份；切換時將開關設為 true 並部署已驗收版本，驗證舊 API 全部封鎖及一般會員登入／功能。

如需回復，使用 Cloudflare 版本回復到切換前記錄版本及其設定，確認流量與健康狀態；這會重新開放只有舊網站 session 保護的管理 API，須視為暫時降低防護並通知使用者。不能假定程式 rollback 會回復 D1 資料；如涉及資料變更，需依經驗證的備份及獨立程序還原。測試或正式切換都不得使用正式付款設定。

隔離回復演練已往返前一版並恢復目前版；匿名仍轉登入、隔離測試資料保留。此演練不等於正式回復驗收，也未測資料庫備份還原。Cloudflare 文件指出使用者 Access 登出會撤銷其所有應用 session，不應假設僅影響測試 Worker。參考 [Workers 版本回復](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)與 [Access session 管理](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)。

後續已將隔離 D1 匯出並還原至未綁定網站的新 D1，應用資料表和結構比對一致；詳見交接及驗收紀錄。此結果不等於正式資料備份或非空 session、授權資料的還原驗收。Cloudflare [匯出文件](https://developers.cloudflare.com/d1/best-practices/import-export-data/)指出匯出期間會阻塞資料庫請求；正式操作須另行規劃維護時段及敏感資料保護。

狀態：獨立閘道原型及 Cloudflare Access 已啟用；指定信箱登入後回報 authenticated，閘道仍沒有串接真實資料。現有管理 API 尚未加入這層保護。

- 獨立 Worker 不設定 Static Assets binding，以便直接接收 Cloudflare 已驗證的 `ctx.access`。預設拒絕沒有 Access 身分、預期 audience 或核准信箱的請求。
- 第一位管理者預定為使用者確認的信箱；部署前以 Worker 設定提供信箱及 Access 應用 audience，不把 Access 設定當成已完成。
- 此原型沒有資料庫或服務綁定；只能確認登入身分，不提供會員、課程或薪資資料。
- 測試 Worker：`pentaskill-admin-gateway`；啟用 Access 後未登入請求會轉向驗證頁。指定使用者回報完成一次性 PIN 登入後取得 authenticated 狀態。
- 版本庫中的 `wrangler.admin.jsonc` 不包含識別參數；重新部署前須安全地重新設定 `ADMIN_ACCESS_AUD` 與 `ADMIN_EMAIL`，否則閘道預設拒絕所有存取。
- 切換前須先建立獨立 Access 應用、一次性 PIN 與單一信箱 allow policy，實測核准與未核准身分；設定 Worker audience 和信箱後再驗證 Access。
- 真正接入管理資料前，須在資料服務端對每次請求驗證 Access 身分、網站帳號與細緻權限，並關閉或同等保護現有公開 Worker 的全部 `/api/admin/*` 入口；測試繞過舊網址、未驗證及越權請求。不得只保護新後台畫面。
- 切換前需要受控測試環境、回復方式及實際登入驗收；目前不修改正式網站、資料或 Access 規則。
- 原網站採 Static Assets，Cloudflare 文件指出其內部路由不會把 `ctx.access` 傳給使用者 Worker；不要直接依賴原 Worker 的 `ctx.access` 作為授權依據。
