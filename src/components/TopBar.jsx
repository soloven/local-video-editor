import React from 'react';
import {
  Film,
  ShieldCheck,
  Download,
  RefreshCw,
  AlertCircle,
  Loader2,
} from 'lucide-react';

export default function TopBar({
  ffmpegStatus,
  onRetryLoad,
  canExport,
  onOpenExport,
}) {
  const { state, progress, message, crossOriginIsolated, sharedArrayBuffer } = ffmpegStatus;

  const isReady = state === 'ready';
  const isError = state === 'error';

  return (
    <header className="h-14 shrink-0 border-b border-zinc-800 bg-zinc-900/95 px-4 flex items-center justify-between gap-4 select-none">
      {/* 左側標題與隱私標籤 */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-950/50 shrink-0">
          <Film className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-wide text-zinc-100 truncate">
            全格式網頁影片剪輯器
          </h1>
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">純本機運算・檔案不上傳雲端</span>
          </div>
        </div>
      </div>

      {/* 中央 FFmpeg 引擎載入狀態 */}
      <div className="flex items-center gap-3 bg-zinc-950/80 border border-zinc-800 rounded-full px-3.5 py-1.5 max-w-md min-w-[240px]">
        {isReady ? (
          <>
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-50" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
            </span>
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="text-emerald-300 font-medium whitespace-nowrap">
                FFmpeg 引擎就緒
              </span>
              <span
                className={`hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-mono whitespace-nowrap ${
                  crossOriginIsolated && sharedArrayBuffer
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                }`}
                title={`crossOriginIsolated: ${crossOriginIsolated} | SharedArrayBuffer: ${sharedArrayBuffer}`}
              >
                {crossOriginIsolated && sharedArrayBuffer
                  ? 'COOP/COEP ✓'
                  : '單執行緒相容模式'}
              </span>
            </div>
          </>
        ) : isError ? (
          <>
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="text-xs text-rose-300 truncate" title={message}>
              {message || '引擎載入失敗'}
            </span>
            <button
              type="button"
              onClick={onRetryLoad}
              className="ml-auto inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              重試
            </button>
          </>
        ) : (
          <>
            <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
            <div className="flex flex-col flex-1 min-w-[160px] gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-amber-300 truncate max-w-[180px]">
                  {message || '正在載入 FFmpeg 引擎...'}
                </span>
                <span className="text-zinc-400 font-mono ml-2">
                  {Math.round(progress)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-200 ease-out"
                  style={{ width: `${Math.min(100, Math.max(4, progress))}%` }}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* 右側匯出按鈕 */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          disabled={!canExport || !isReady}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            canExport && isReady
              ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-950/60 cursor-pointer active:scale-[0.98]'
              : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
          }`}
          title={
            !isReady
              ? '請等待 FFmpeg 引擎載入完成'
              : !canExport
              ? '請先新增至少一個影片片段到時間軸'
              : '匯出影片'
          }
        >
          <Download className="w-4 h-4" />
          <span>匯出影片</span>
        </button>
      </div>
    </header>
  );
}
