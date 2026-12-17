# 課程影片規劃

影片尚未提供；目前不建立雲端影片資源或啟用付費播放。建議未來採用 Cloudflare Stream，並為付費影片開啟 `requireSignedURLs`，避免只憑影片 ID 就能公開播放。

課程章節應有獨立的章節 ID，關聯課程 ID、播放順序、標題與 Stream 影片 ID。學員請求播放時，伺服器先驗證登入、該課程未撤銷的有效授權及章節可用狀態，再發放短效簽章播放憑證。播放器不得直接公開私有影片 ID 作為權限依據；課程下架、退款及封鎖帳號等情況也要檢查。

學習進度與成就需以會員 ID 和章節 ID 儲存；正式完成條件應在章節內容與播放方案確認後定義並測試，不能以示範影片播放進度當成已完成付費課程。串接前要確認 Stream 費用、播放域名、安全上傳方式、影片處理完成狀態、使用者與多裝置測試，以及資料備份和存取憑證設定。

參考：[Cloudflare Stream 私有影片與簽章播放](https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/)、[直接上傳](https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/)。

## 隔離驗收準備

- 學員播放器與後台上傳介面均預設關閉。隔離環境須另外設定 Stream binding、`COURSE_VIDEO_ENABLED`、`COURSE_VIDEO_ADMIN_ENABLED`、允許的最長秒數及 `STREAM_PLAYER_HOST`；播放器網域須是該隔離 Stream 帳號專用的 `customer-<代碼>.cloudflarestream.com`。上傳 API token 與其他秘密只能透過安全設定提供，不寫入 Git。
- 上傳介面採 tus 分段；上傳網址僅保留於目前頁面記憶體，暫停、斷線與失敗可在同一頁續傳。重新整理或關閉頁面後目前無法恢復；跨頁續傳與已完成上傳但綁定失敗後的持久復原仍待設計。
- 隔離後台可查詢已綁定章節的處理狀態、私人設定及可播放影片時長；使用 Access 身分與資料庫管理員身分限制查詢，回應不包含影片 ID。綁定回應若遺失，可重試同一影片，重試不會覆蓋其他影片或重複建立稽核紀錄。上述皆已以合成資料測試，尚未對真實 Stream 驗收。
- 播放憑證有效 15 分鐘；撤銷授權會阻止取得新憑證，不能立刻收回已簽發的憑證。真正的 Stream 播放、全螢幕、跨裝置播放進度及影片處理狀態仍須驗收，不能視為已完成。
- 後台上傳瀏覽器套件由 `npm run build:admin-video` 產生；修改 `src/admin-video.js`、`src/tus-upload.js` 或相依版本後應重新產生，測試會檢查來源是否一致。
- [Cloudflare Stream 計費](https://developers.cloudflare.com/stream/pricing/)目前以影片儲存容量每 1,000 分鐘每月 5 美元為單位預付，傳送量每 1,000 分鐘 1 美元另計；未完成的直接上傳會暫時預留其最大時長。實際帳號方案、額度及費用需在建立測試資源前核對。
