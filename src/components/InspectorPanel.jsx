import React from 'react';
import {
  Sliders,
  Volume2,
  VolumeX,
  Scissors,
  Link2,
  Trash2,
  RotateCcw,
  Type,
  Music,
  Gauge,
  Sun,
  Contrast,
} from 'lucide-react';
import { formatTime } from '../utils/timeUtils.js';

const SPEED_PRESETS = [0.5, 1, 1.5, 2];
const COLOR_PRESETS = ['#ffffff', '#fde047', '#38bdf8', '#fb7185', '#4ade80', '#000000'];

export default function InspectorPanel({
  selectedItem,
  videoClips,
  subtitles,
  audioClips,
  totalDuration,
  onUpdateVideoClip,
  onUpdateSubtitle,
  onUpdateAudioClip,
  onSplitAtPlayhead,
  onMergeAdjacent,
  canMerge,
  isMerging,
  onDeleteSelected,
}) {
  if (!selectedItem) {
    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/70 p-4 flex flex-col justify-between select-none">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-4">
            <Sliders className="w-4 h-4 text-indigo-400" />
            <span>屬性面板</span>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-xs text-zinc-400 leading-relaxed">
            點選下方時間軸上的任一<strong className="text-zinc-200">影片片段</strong>、
            <strong className="text-zinc-200">文字字幕</strong>或
            <strong className="text-zinc-200">音訊片段</strong>，即可在此調整速度、音量、濾鏡或時間區間。
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/40 p-3 space-y-2">
          <p className="text-[11px] font-semibold text-zinc-400">常用快捷鍵</p>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">播放 / 暫停</span>
            <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">
              Space
            </kbd>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">播放頭分割</span>
            <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">
              S
            </kbd>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">合併相鄰片段</span>
            <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">
              M
            </kbd>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">新增選取區間 / 起 / 終</span>
            <div className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">R</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">I</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">O</kbd>
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">回復 / 重做</span>
            <div className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">Ctrl+Z</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">Ctrl+Y</kbd>
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">刪除選取項目</span>
            <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">
              Delete
            </kbd>
          </div>
        </div>
      </aside>
    );
  }

  // ===== 影片片段屬性 =====
  if (selectedItem.type === 'video') {
    const clip = videoClips.find((c) => c.id === selectedItem.id);
    if (!clip) return null;
    const filters = clip.filters || { brightness: 0, contrast: 0, grayscale: false };

    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/70 flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="text-xs font-semibold text-zinc-200 truncate">
              影片屬性
            </span>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
            {formatTime((clip.trimEnd - clip.trimStart) / (clip.speed || 1))}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
          {/* 檔名 */}
          <div>
            <p className="text-[11px] text-zinc-500 mb-1">片段來源</p>
            <p className="text-zinc-200 font-medium truncate" title={clip.name}>
              {clip.name}
            </p>
          </div>

          {/* 播放速度 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-zinc-300 font-medium">
                <Gauge className="w-3.5 h-3.5 text-indigo-400" />
                播放速度
              </span>
              <span className="font-mono text-indigo-300 font-semibold">
                {(clip.speed ?? 1).toFixed(2).replace(/\.00$/, '.0')}x
              </span>
            </div>
            <input
              type="range"
              min="0.5"
              max="2"
              step="0.05"
              value={clip.speed ?? 1}
              onChange={(e) =>
                onUpdateVideoClip(clip.id, { speed: parseFloat(e.target.value) })
              }
              className="editor-slider"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {SPEED_PRESETS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onUpdateVideoClip(clip.id, { speed: spd })}
                  className={`py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                    Math.abs((clip.speed ?? 1) - spd) < 0.01
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* 音量與靜音 */}
          <div className="space-y-2 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-zinc-300 font-medium">
                {clip.muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
                音量
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-zinc-300">
                  {clip.muted ? '已靜音' : `${Math.round((clip.volume ?? 1) * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateVideoClip(clip.id, { muted: !clip.muted })}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                    clip.muted
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {clip.muted ? '取消靜音' : '靜音'}
                </button>
              </div>
            </div>
            <input
              type="range"
              min="0"
              max="2"
              step="0.05"
              value={clip.volume ?? 1}
              disabled={clip.muted}
              onChange={(e) =>
                onUpdateVideoClip(clip.id, { volume: parseFloat(e.target.value) })
              }
              className="editor-slider disabled:opacity-40"
            />
          </div>

          {/* 簡單濾鏡 */}
          <div className="space-y-3 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300 font-medium">色彩濾鏡</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateVideoClip(clip.id, {
                    filters: { brightness: 0, contrast: 0, grayscale: false },
                  })
                }
                className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                重設
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Sun className="w-3 h-3" />
                  亮度
                </span>
                <span className="font-mono text-zinc-300">
                  {filters.brightness > 0 ? `+${filters.brightness}` : filters.brightness}%
                </span>
              </div>
              <input
                type="range"
                min="-50"
                max="50"
                step="1"
                value={filters.brightness}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    filters: { ...filters, brightness: parseInt(e.target.value, 10) },
                  })
                }
                className="editor-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Contrast className="w-3 h-3" />
                  對比度
                </span>
                <span className="font-mono text-zinc-300">
                  {filters.contrast > 0 ? `+${filters.contrast}` : filters.contrast}%
                </span>
              </div>
              <input
                type="range"
                min="-50"
                max="50"
                step="1"
                value={filters.contrast}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    filters: { ...filters, contrast: parseInt(e.target.value, 10) },
                  })
                }
                className="editor-slider"
              />
            </div>

            <label className="flex items-center justify-between cursor-pointer rounded-lg bg-zinc-950/70 border border-zinc-800 px-3 py-2">
              <span className="text-zinc-300">黑白濾鏡</span>
              <input
                type="checkbox"
                checked={Boolean(filters.grayscale)}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    filters: { ...filters, grayscale: e.target.checked },
                  })
                }
                className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
              />
            </label>
          </div>

          {/* 裁剪區間微調 */}
          <div className="space-y-2 pt-2 border-t border-zinc-800/80">
            <span className="text-zinc-300 font-medium block">裁剪範圍（秒）</span>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-zinc-500">起點</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max={Math.max(0, clip.trimEnd - 0.1).toFixed(2)}
                  value={Number(clip.trimStart.toFixed(2))}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val)) {
                      onUpdateVideoClip(clip.id, {
                        trimStart: Math.max(0, Math.min(val, clip.trimEnd - 0.1)),
                      });
                    }
                  }}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-zinc-500">終點</span>
                <input
                  type="number"
                  step="0.1"
                  min={(clip.trimStart + 0.1).toFixed(2)}
                  max={clip.sourceDuration.toFixed(2)}
                  value={Number(clip.trimEnd.toFixed(2))}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val)) {
                      onUpdateVideoClip(clip.id, {
                        trimEnd: Math.min(
                          clip.sourceDuration,
                          Math.max(val, clip.trimStart + 0.1)
                        ),
                      });
                    }
                  }}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
                />
              </label>
            </div>
          </div>

          {/* 快捷動作 */}
          <div className="pt-2 border-t border-zinc-800/80 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSplitAtPlayhead}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>分割</span>
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>刪除</span>
              </button>
            </div>
            <button
              type="button"
              disabled={!canMerge || isMerging}
              onClick={onMergeAdjacent}
              className={`w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg transition-colors ${
                canMerge && !isMerging
                  ? 'bg-cyan-500/15 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-500/35 cursor-pointer'
                  : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{isMerging ? '合併處理中...' : '合併相鄰片段'}</span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // ===== 文字字幕屬性 =====
  if (selectedItem.type === 'subtitle') {
    const sub = subtitles.find((s) => s.id === selectedItem.id);
    if (!sub) return null;

    return (
      <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/70 flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2">
          <Type className="w-4 h-4 text-amber-400" />
          <span className="text-xs font-semibold text-zinc-200">文字字幕屬性</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <label className="block space-y-1.5">
            <span className="text-zinc-300 font-medium">字幕內容</span>
            <textarea
              rows={3}
              value={sub.text}
              onChange={(e) => onUpdateSubtitle(sub.id, { text: e.target.value })}
              placeholder="輸入要疊加的繁體中文或英文文字..."
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg p-2.5 text-zinc-100 focus:outline-none focus:border-amber-400 resize-none"
            />
          </label>

          {/* 時間區間 */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">開始（秒）</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max={Math.max(0, sub.endTime - 0.1).toFixed(2)}
                value={Number(sub.startTime.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val)) {
                    onUpdateSubtitle(sub.id, {
                      startTime: Math.max(0, Math.min(val, sub.endTime - 0.1)),
                    });
                  }
                }}
                className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">結束（秒）</span>
              <input
                type="number"
                step="0.1"
                min={(sub.startTime + 0.1).toFixed(2)}
                max={Math.max(totalDuration || 30, sub.endTime + 5).toFixed(2)}
                value={Number(sub.endTime.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val)) {
                    onUpdateSubtitle(sub.id, {
                      endTime: Math.max(sub.startTime + 0.1, val),
                    });
                  }
                }}
                className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
              />
            </label>
          </div>

          {/* 字體大小 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300 font-medium">字體大小</span>
              <span className="font-mono text-zinc-300">{sub.fontSize || 34} px</span>
            </div>
            <input
              type="range"
              min="18"
              max="64"
              step="2"
              value={sub.fontSize || 34}
              onChange={(e) =>
                onUpdateSubtitle(sub.id, { fontSize: parseInt(e.target.value, 10) })
              }
              className="editor-slider"
            />
          </div>

          {/* 文字顏色 */}
          <div className="space-y-2">
            <span className="text-zinc-300 font-medium block">文字顏色</span>
            <div className="flex items-center gap-2">
              {COLOR_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateSubtitle(sub.id, { color: hex })}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                    sub.color === hex
                      ? 'border-amber-400 scale-110'
                      : 'border-zinc-600 hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                  title={hex}
                />
              ))}
              <input
                type="color"
                value={sub.color || '#ffffff'}
                onChange={(e) => onUpdateSubtitle(sub.id, { color: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                title="自訂顏色"
              />
            </div>
          </div>

          {/* 顯示位置 */}
          <div className="space-y-2">
            <span className="text-zinc-300 font-medium block">字幕位置</span>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { key: 'top', label: '上方' },
                { key: 'center', label: '置中' },
                { key: 'bottom', label: '下方' },
              ].map((pos) => (
                <button
                  key={pos.key}
                  type="button"
                  onClick={() => onUpdateSubtitle(sub.id, { position: pos.key })}
                  className={`py-1.5 rounded text-xs transition-colors cursor-pointer ${
                    (sub.position || 'bottom') === pos.key
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          {/* 背景框開關 */}
          <label className="flex items-center justify-between cursor-pointer rounded-lg bg-zinc-950/70 border border-zinc-800 px-3 py-2">
            <span className="text-zinc-300">半透明黑底框</span>
            <input
              type="checkbox"
              checked={sub.bgEnabled !== false}
              onChange={(e) =>
                onUpdateSubtitle(sub.id, { bgEnabled: e.target.checked })
              }
              className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
            />
          </label>

          <button
            type="button"
            onClick={onDeleteSelected}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>刪除此字幕</span>
          </button>
        </div>
      </aside>
    );
  }

  // ===== 音訊片段屬性 =====
  const ac = audioClips.find((a) => a.id === selectedItem.id);
  if (!ac) return null;

  return (
    <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/70 flex flex-col min-h-0">
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2">
        <Music className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-semibold text-zinc-200">音訊軌屬性</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        <div>
          <p className="text-[11px] text-zinc-500 mb-1">音訊來源</p>
          <p className="text-zinc-200 font-medium truncate" title={ac.name}>
            {ac.name}
          </p>
        </div>

        <label className="block space-y-1">
          <span className="text-zinc-300 font-medium">時間軸起點（秒）</span>
          <input
            type="number"
            step="0.1"
            min="0"
            value={Number(ac.startTime.toFixed(2))}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (Number.isFinite(val)) {
                onUpdateAudioClip(ac.id, { startTime: Math.max(0, val) });
              }
            }}
            className="w-full bg-zinc-950 border border-zinc-700 rounded px-2.5 py-1.5 font-mono text-zinc-100 focus:outline-none focus:border-emerald-400"
          />
        </label>

        {/* 音量 */}
        <div className="space-y-2 pt-2 border-t border-zinc-800/80">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium">音量</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-zinc-300">
                {ac.muted ? '已靜音' : `${Math.round((ac.volume ?? 1) * 100)}%`}
              </span>
              <button
                type="button"
                onClick={() => onUpdateAudioClip(ac.id, { muted: !ac.muted })}
                className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                  ac.muted
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                {ac.muted ? '取消靜音' : '靜音'}
              </button>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="2"
            step="0.05"
            value={ac.volume ?? 1}
            disabled={ac.muted}
            onChange={(e) =>
              onUpdateAudioClip(ac.id, { volume: parseFloat(e.target.value) })
            }
            className="editor-slider disabled:opacity-40"
          />
        </div>

        {/* 裁剪起訖 */}
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800/80">
          <label className="space-y-1">
            <span className="text-[10px] text-zinc-500">裁剪起點</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max={Math.max(0, ac.trimEnd - 0.1).toFixed(2)}
              value={Number(ac.trimStart.toFixed(2))}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isFinite(val)) {
                  onUpdateAudioClip(ac.id, {
                    trimStart: Math.max(0, Math.min(val, ac.trimEnd - 0.1)),
                  });
                }
              }}
              className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 font-mono text-zinc-100 focus:outline-none focus:border-emerald-400"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-zinc-500">裁剪終點</span>
            <input
              type="number"
              step="0.1"
              min={(ac.trimStart + 0.1).toFixed(2)}
              max={ac.sourceDuration.toFixed(2)}
              value={Number(ac.trimEnd.toFixed(2))}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isFinite(val)) {
                  onUpdateAudioClip(ac.id, {
                    trimEnd: Math.min(
                      ac.sourceDuration,
                      Math.max(val, ac.trimStart + 0.1)
                    ),
                  });
                }
              }}
              className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 font-mono text-zinc-100 focus:outline-none focus:border-emerald-400"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={onDeleteSelected}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>刪除音訊片段</span>
        </button>
      </div>
    </aside>
  );
}
