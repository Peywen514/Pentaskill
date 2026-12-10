# 獨立管理後台：第一階段準備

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
