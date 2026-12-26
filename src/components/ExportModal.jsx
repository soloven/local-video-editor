import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Zap,
  Sparkles,
  Download,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Terminal,
} from 'lucide-react';
import { formatBytes, hasCustomFilters } from '../utils/timeUtils.js';
import { exportProject, computeExportDimensions } from '../services/ffmpegService.js';

export default function ExportModal({
  isOpen,
  onClose,
  videoClips,
  audioClips,
  subtitles,
  mediaMap,
  aspectRatio,
  fitMode = 'contain',
}) {
  const [mode, setMode] = useState('reencode'); // 'copy' | 'reencode'
  const [format, setFormat] = useState('mp4'); // 'mp4' | 'webm' | 'gif'
  const [quality, setQuality] = useState('hd'); // 'hd' | 'sd'
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [logs, setLogs] = useState([]);
  const [showLogs, setShowLogs] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { url, filename, size }
  const logEndRef = useRef(null);

  const firstMedia = videoClips.length > 0 ? mediaMap.get(videoClips[0].mediaId) : null;
  const hdDims = computeExportDimensions(aspectRatio, format, 'hd', firstMedia);
  const sdDims = computeExportDimensions(aspectRatio, format, 'sd', firstMedia);
  const ratioLabel =
    aspectRatio === 'original' ? '原始比例' : aspectRatio;

  const hasEffects =
    subtitles.some((s) => (s.text || '').trim().length > 0) ||
    audioClips.some((a) => !a.muted) ||
    aspectRatio !== 'original' ||
    videoClips.some(
      (c) =>
        Math.abs((c.speed ?? 1) - 1) > 0.01 ||
        c.muted ||
        Math.abs((c.volume ?? 1) - 1) > 0.01 ||
        hasCustomFilters(c.filters)
    );

  // 初次打開時智慧推薦模式：沒有特效時預設極速無損
  useEffect(() => {
    if (isOpen) {
      setMode(hasEffects ? 'reencode' : 'copy');
      setFormat('mp4');
      setError('');
      setProgress(0);
      setStatusMessage('');
      setLogs([]);
      setResult((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
    }
  }, [isOpen, hasEffects]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  if (!isOpen) return null;

  const triggerDownload = (url, filename) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleExport = async () => {
    setIsExporting(true);
    setError('');
    setProgress(2);
    setStatusMessage('正在初始化匯出任務...');
    setLogs([]);
    if (result?.url) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }

    try {
      const output = await exportProject({
        videoClips,
        audioClips,
        subtitles,
        mediaMap,
        aspectRatio,
        fitMode,
        mode,
        format: mode === 'copy' ? 'mp4' : format,
        quality,
        onProgress: (p, msg) => {
          setProgress(p);
          if (msg) setStatusMessage(msg);
        },
        onLog: (line) => {
          setLogs((prev) => [...prev.slice(-120), line]);
        },
      });

      const url = URL.createObjectURL(output.blob);
      const nextResult = {
        url,
        filename: output.filename,
        size: output.blob.size,
      };
      setResult(nextResult);
      setProgress(100);
      setStatusMessage('匯出完成，已自動開始下載！');
      triggerDownload(url, output.filename);
    } catch (err) {
      setError(err?.message || String(err));
      setStatusMessage('匯出過程發生錯誤');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* 標題 */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-zinc-100">匯出影片</h2>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              全程於瀏覽器內使用 FFmpeg.wasm 運算，不消耗網路上傳流量
            </p>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 內容區 */}
        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* 匯出模式雙卡 */}
          <div className="space-y-2">
            <p className="text-zinc-300 font-semibold">選擇匯出模式</p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setMode('copy');
                  setFormat('mp4');
                }}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                  mode === 'copy'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/40'
                    : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-emerald-400 font-semibold mb-1">
                  <Zap className="w-4 h-4" />
                  <span>極速無損剪輯</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Stream Copy 直接複製串流，秒速完成、零畫質損失。僅適用裁剪與拼接，輸出固定為 MP4。
                </p>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => setMode('reencode')}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                  mode === 'reencode'
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40'
                    : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-indigo-400 font-semibold mb-1">
                  <Sparkles className="w-4 h-4" />
                  <span>完整重新編碼</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  完整套用文字字幕、變速、音量、濾鏡、背景音訊與 {ratioLabel}（{fitMode === 'cover' ? '填滿裁切' : '完整縮放'}）。
                </p>
              </button>
            </div>

            {mode === 'copy' && hasEffects && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  偵測到時間軸包含字幕、變速、濾鏡、音訊軌或自訂比例設定；「極速無損剪輯」<strong>不會</strong>套用這些效果。如需保留請改選「完整重新編碼」。
                </span>
              </div>
            )}
          </div>

          {/* 輸出格式 */}
          <div className="space-y-2">
            <p className="text-zinc-300 font-semibold">輸出格式</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'mp4', label: 'MP4 (H.264)', desc: '最通用相容' },
                { key: 'webm', label: 'WebM (VP8)', desc: '網頁串流格式' },
                { key: 'gif', label: 'GIF 動圖', desc: '無聲循環動畫' },
              ].map((opt) => {
                const disabled = isExporting || (mode === 'copy' && opt.key !== 'mp4');
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => setFormat(opt.key)}
                    className={`rounded-lg border p-2.5 text-left transition-all ${
                      disabled
                        ? 'opacity-40 cursor-not-allowed border-zinc-800 bg-zinc-950/30'
                        : format === opt.key
                        ? 'border-indigo-500 bg-indigo-500/15 cursor-pointer'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700 cursor-pointer'
                    }`}
                  >
                    <p className="font-semibold text-zinc-100">{opt.label}</p>
                    <p className="text-[10px] text-zinc-400 mt-0.5">
                      {mode === 'copy' && opt.key !== 'mp4' ? '僅完整編碼支援' : opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 畫質選擇（重新編碼非 GIF） */}
          {mode === 'reencode' && format !== 'gif' && (
            <div className="space-y-2">
              <p className="text-zinc-300 font-semibold">輸出解析度</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setQuality('hd')}
                  className={`py-2 px-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    quality === 'hd'
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  標準 HD（{hdDims.width}×{hdDims.height}）
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setQuality('sd')}
                  className={`py-2 px-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    quality === 'sd'
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  快速 SD（{sdDims.width}×{sdDims.height}）
                </button>
              </div>
            </div>
          )}

          {/* 即時進度條 */}
          {(isExporting || progress > 0 || error) && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-zinc-200 font-medium">
                  {isExporting ? (
                    <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                  ) : error ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>{statusMessage}</span>
                </span>
                <span className="font-mono text-indigo-300 font-semibold">
                  {Math.round(progress)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    error
                      ? 'bg-rose-500'
                      : result
                      ? 'bg-emerald-500'
                      : 'bg-gradient-to-r from-indigo-500 to-violet-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </div>
              {error && <p className="text-[11px] text-rose-300 mt-1">{error}</p>}
            </div>
          )}

          {/* 完成下載卡片 */}
          {result && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-emerald-300 font-semibold">匯出成功！</p>
                <p className="text-[11px] text-zinc-300 truncate mt-0.5">
                  {result.filename}（{formatBytes(result.size)}）
                </p>
              </div>
              <button
                type="button"
                onClick={() => triggerDownload(result.url, result.filename)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>重新下載</span>
              </button>
            </div>
          )}

          {/* FFmpeg 簡易日誌 */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowLogs((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-[11px] text-zinc-400 hover:text-zinc-200 bg-zinc-900/60 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Terminal className="w-3.5 h-3.5" />
                FFmpeg 執行日誌（{logs.length}）
              </span>
              <span>{showLogs ? '收合' : '展開'}</span>
            </button>
            {showLogs && (
              <div className="h-32 overflow-y-auto p-2.5 font-mono text-[10px] leading-relaxed text-zinc-400 space-y-0.5">
                {logs.length === 0 ? (
                  <p className="text-zinc-600">開始匯出後將在此顯示即時日誌...</p>
                ) : (
                  logs.map((line, idx) => (
                    <div key={idx} className="break-all">
                      {line}
                    </div>
                  ))
                )}
                <div ref={logEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* 底部操作按鈕 */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/95 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
          >
            關閉
          </button>
          <button
            type="button"
            disabled={isExporting || videoClips.length === 0}
            onClick={handleExport}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-semibold transition-all ${
              isExporting || videoClips.length === 0
                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-950/50 cursor-pointer'
            }`}
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>轉檔匯出中...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>開始匯出 {mode === 'copy' ? 'MP4' : format.toUpperCase()}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
