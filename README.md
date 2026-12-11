# CORS Header Proxy (Cloudflare Workers)

這是一個基於 [Cloudflare Workers](https://workers.cloudflare.com/) 的 CORS 代理伺服器。它的主要功能是作為中間人，協助前端網頁存取不支援 CORS（跨來源資源共用）的第三方 API。

本專案原始碼來源自 Cloudflare 官方範例：[CORS Header Proxy](https://developers.cloudflare.com/workers/examples/cors-header-proxy/)，並在安全性與參數設定上進行了強化。

## 運作原理

1. **接收請求**：代理伺服器接收帶有 `url` 查詢參數的 `GET`、`HEAD` 請求，並處理 preflight `OPTIONS`。
2. **安全性驗證**：
   - **來源驗證 (Frontend Origin Check)**：強制檢查請求必須包含 `Origin` 標頭，且必須在 `ALLOWED_FRONTEND_ORIGINS` 白名單內。
   - **目標驗證 (Target URL Check)**：起始網址須與 `ALLOWED_TARGET_URLS` 中的完整網址相符（含路徑與查詢參數）。轉址最多跟隨 5 次，每一跳的目的地都必須是 `ALLOWED_REDIRECT_ORIGINS` 允許的 HTTPS 來源。
3. **標頭清洗 (Header Scrubbing)**：
   - **請求標頭**：僅轉發必要的標頭（如 `Content-Type`, `Accept`, `User-Agent`）至目標 API，移除 `Cookie` 等敏感資訊。
   - **回應標頭**：僅回傳安全的回應標頭（如 `Cache-Control`, `Content-Type`），移除目標 API 可能回傳的 `Set-Cookie`。
4. **注入 CORS 標頭**：在回傳結果中自動加入適當的 `Access-Control-Allow-Origin`，讓瀏覽器允許跨網域讀取。

## 如何使用

### 代理請求

將目標網址帶入 `url` 查詢參數：

```js
const proxy = new URL("https://proxy.sitcon.org/");
proxy.searchParams.set("url", "https://anchor.fm/s/10a17491c/podcast/rss");
const response = await fetch(proxy);
```

## 設定與開發

### 白名單設定

在 [src/config.ts](src/config.ts) 中，您可以修改以下三個白名單：

- `ALLOWED_FRONTEND_ORIGINS`: 允許使用此代理服務的前端網域（例如 `https://sitcon.org`）。
- `ALLOWED_TARGET_URLS`: 允許抓取的完整目標網址。
- `ALLOWED_REDIRECT_ORIGINS`: 目標轉址時允許跟隨的 HTTPS 網域。

### 開發與部署

1. **安裝相依套件**：

   ```bash
   npm ci
   ```

2. **本地開發**：

   ```bash
   npm run dev
   ```

   執行型別檢查與測試。

   ```bash
   npm run typecheck
   npm test -- --run
   ```

3. **部署至 Cloudflare**：
   ```bash
   npm run deploy
   ```

## 授權與來源 (License and Attribution)

本專案採用 [MIT License](LICENSE)。

部分程式碼源自 Cloudflare, Inc. 提供之官方範例，其同樣採用 MIT 授權：

- **原始來源**: [Cloudflare Workers Examples - CORS Header Proxy](https://developers.cloudflare.com/workers/examples/cors-header-proxy/)
