# 全格式本機網頁影片剪輯器

純前端、零後端的網頁影片剪輯工具，使用 **Vite + React + Tailwind CSS v4 + `@ffmpeg/ffmpeg`（FFmpeg.wasm）** 開發。所有影片解碼、轉檔、剪輯與匯出皆在瀏覽器本機內完成，檔案絕不上傳雲端。

## 主要功能

- **隱私優先與防報錯環境設定**
  - `vite.config.js` 內建 `Cross-Origin-Opener-Policy: same-origin` 與 `Cross-Origin-Embedder-Policy: require-corp` 標頭。
  - `optimizeDeps.exclude` 排除 `@ffmpeg/ffmpeg` 與 `@ffmpeg/util`，並透過 `scripts/copy-ffmpeg.mjs` 自動將核心檔案複製至 `public/ffmpeg/` 同源載入（無需依賴外部 CDN）。
  - 介面頂部即時顯示 FFmpeg.wasm 引擎載入進度與 `COOP/COEP` 狀態指示燈。
- **全格式影片相容處理**
  - 支援拖曳上傳 `.mp4`、`.mov`、`.mkv`、`.avi`、`.wmv`、`.flv`、`.webm` 等影片與 `.mp3`、`.wav` 等音訊格式。
  - 偵測到非原生支援格式或瀏覽器 `<video>` 無法直接解碼時，自動提示並以 FFmpeg.wasm 快速轉封裝（Remux）或轉碼為相容 MP4 載入時間軸。
  - 內建一鍵生成 **6 秒範例影片**，無素材即可立即體驗。
- **深色多軌剪輯介面**
  - 左側素材清單、中央預覽播放器（支援 `16:9` 橫式 / `9:16` 直式切換）、右側屬性面板、下方多軌時間軸（影片軌、文字字幕軌、音訊軌）。
  - 支援頭尾裁剪（Trim）、播放頭分割（Split）、刪除、拖曳排序、時間軸縮放。
  - 影片屬性：播放速度（`0.5x ～ 2.0x`）、音量與靜音、簡單色彩濾鏡（亮度／對比度／黑白）。
  - 繁體中文字幕疊加：透過 `<canvas>` 繪製透明 PNG 圖層，支援多行換行、字級、顏色、半透明底框與上／中／下位置設定，匯出與預覽所見即所得。
- **快速匯出**
  - **極速無損剪輯（Stream Copy）**：秒速完成，僅適用裁剪與拼接，固定輸出 MP4。
  - **完整重新編碼匯出**：套用字幕、變速、濾鏡、背景音訊混音與比例裁切，支援 **MP4**、**WebM** 與 **GIF**。
  - 顯示即時轉檔進度條與 FFmpeg 執行日誌，完成後自動觸發下載。

## 常用快捷鍵

- `Space`：播放 / 暫停
- `S`：在播放頭位置分割片段
- `Delete` / `Backspace`：刪除選取項目

## 啟動方式

```bash
npm install
npm run dev
```

啟動後請開啟 `http://localhost:5188/`（預設固定於 `5188` 埠口）。

> 若在 Windows PowerShell 遇到 `.ps1` 執行原則限制，請改用 `npm.cmd install` 與 `npm.cmd run dev`。

## 正式建置

```bash
npm run build
npm run preview
```

> `public/ffmpeg/` 已列入 `.gitignore`，執行 `npm install`、`npm run dev` 或 `npm run build` 時會自動從 `node_modules/@ffmpeg/core` 複製產生，不需手動將大型 WASM 檔案提交至 Git。
