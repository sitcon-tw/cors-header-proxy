# CORS Header Proxy

給 SITCON 前端讀取外部資源（如 Podcast RSS）用的 [Cloudflare Worker](https://workers.cloudflare.com/) CORS 代理。

## 使用方式

將目標網址帶入 `url` 查詢參數：

```js
const proxy = new URL("https://proxy.sitcon.org/");
proxy.searchParams.set("url", "https://anchor.fm/s/10a17491c/podcast/rss");
const response = await fetch(proxy);
```

- 僅支援 `GET`、`HEAD`（與 preflight `OPTIONS`）。
- `Origin` 與 `url` 都須在白名單內，且 `url` 必須完整相符（含路徑與查詢參數）。
- 目標若發生轉址，最多跟隨 5 次，且目的地須為白名單內的 HTTPS 網域。
- 僅保留基本的內容與快取標頭，不轉送 `Cookie`、`Authorization`、`Set-Cookie`。

## 白名單設定

修改 [src/config.ts](src/config.ts) 即可新增或調整允許項目：

- `ALLOWED_FRONTEND_ORIGINS`：允許使用此代理的前端網域（例如 `https://sitcon.org`）。
- `ALLOWED_TARGET_URLS`：允許抓取的完整目標網址。
- `ALLOWED_REDIRECT_ORIGINS`：目標轉址時允許跟隨的 HTTPS 網域。

## 開發與部署

```bash
npm ci                 # 安裝套件
npm run dev            # 本機啟動開發伺服器
npm run typecheck      # 型別檢查
npm test -- --run      # 執行測試
npm run deploy         # 部署至 Cloudflare Workers
```

## 授權

本專案採用 [MIT License](LICENSE)，修改自 Cloudflare 官方範例 [CORS Header Proxy](https://developers.cloudflare.com/workers/examples/cors-header-proxy/)（MIT 授權）。
