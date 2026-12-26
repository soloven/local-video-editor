import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
  Film,
  Music,
  VolumeX,
  Link2,
  Layers,
  Loader2,
  SlidersHorizontal,
  Play,
  Crop,
  X,
  Undo2,
  Redo2,
  Plus,
  Maximize2,
} from 'lucide-react';
import {
  clamp,
  computeOutsideIntervals,
  formatTime,
  hasCustomFilters,
  normalizeRanges,
} from '../utils/timeUtils.js';

const RANGE_COLORS = [
  {
    border: 'border-cyan-400',
    bg: 'bg-cyan-400/12',
    bar: 'bg-cyan-500/85 hover:bg-cyan-400',
    handle: 'bg-cyan-400 hover:bg-white',
    pillActive: 'bg-cyan-500 text-zinc-950 font-semibold',
    pillIdle: 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/25',
  },
  {
    border: 'border-violet-400',
    bg: 'bg-violet-400/12',
    bar: 'bg-violet-500/85 hover:bg-violet-400',
    handle: 'bg-violet-400 hover:bg-white',
    pillActive: 'bg-violet-500 text-white font-semibold',
    pillIdle: 'bg-violet-500/15 text-violet-200 border border-violet-500/40 hover:bg-violet-500/25',
  },
  {
    border: 'border-amber-400',
    bg: 'bg-amber-400/12',
    bar: 'bg-amber-500/85 hover:bg-amber-400',
    handle: 'bg-amber-400 hover:bg-white',
    pillActive: 'bg-amber-400 text-zinc-950 font-semibold',
    pillIdle: 'bg-amber-500/15 text-amber-200 border border-amber-500/40 hover:bg-amber-500/25',
  },
  {
    border: 'border-emerald-400',
    bg: 'bg-emerald-400/12',
    bar: 'bg-emerald-500/85 hover:bg-emerald-400',
    handle: 'bg-emerald-400 hover:bg-white',
    pillActive: 'bg-emerald-400 text-zinc-950 font-semibold',
    pillIdle: 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/40 hover:bg-emerald-500/25',
  },
];

export default function Timeline({
  segments,
  totalDuration,
  subtitles,
  audioClips,
  mediaMap,
  playhead,
  setPlayhead,
  setIsPlaying,
  selectedItem,
  setSelectedItem,
  onSplitAtPlayhead,
  onMergeAdjacent,
  onMergeAll,
  onMergePair,
  isMerging,
  onDeleteSelected,
  canUndo,
  canRedo,
  undoCount,
  onUndo,
  onRedo,
  onBeginEdit,
  onEndEdit,
  selectionRanges,
  activeRangeId,
  setActiveRangeId,
  onAddRange,
  onRemoveRange,
  onClearRanges,
  onUpdateRange,
  onPlayRange,
  onKeepRanges,
  onDeleteRanges,
  onSplitRanges,
  onAddSubtitle,
  onUpdateVideoClip,
  onReorderVideoClips,
  onUpdateSubtitle,
  onUpdateAudioClip,
  onDropMediaToTrack,
}) {
  const [zoom, setZoom] = useState(60); // px per second
  const [viewportWidth, setViewportWidth] = useState(0);
  const [dragReorderId, setDragReorderId] = useState(null);
  const [dropTargetIdx, setDropTargetIdx] = useState(null);
  const [isTrimming, setIsTrimming] = useState(false);

  const trackAreaRef = useRef(null);
  const dragStateRef = useRef(null);
  const prevDurationRef = useRef(0);

  // 追蹤時間軸可視寬度
  useEffect(() => {
    const el = trackAreaRef.current;
    if (!el) return;
    const update = () => setViewportWidth(el.clientWidth || 0);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 計算「完整顯示整段影片」的縮放倍率與動態下限
  const fitZoom =
    totalDuration > 0 && viewportWidth > 100
      ? clamp((viewportWidth - 84) / totalDuration, 2, 120)
      : 60;
  const minZoom = Math.min(20, Math.max(2, Math.floor(fitZoom * 0.9)));

  // 初次載入長影片時自動縮放至可完整看到頭尾
  useEffect(() => {
    if (prevDurationRef.current === 0 && totalDuration > 0 && viewportWidth > 80) {
      if (totalDuration * zoom > viewportWidth - 64) {
        setZoom(fitZoom);
        if (trackAreaRef.current) trackAreaRef.current.scrollLeft = 0;
      }
    }
    prevDurationRef.current = totalDuration;
  }, [totalDuration, viewportWidth, zoom, fitZoom]);

  const handleFitAll = () => {
    setZoom(fitZoom);
    if (trackAreaRef.current) {
      trackAreaRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  };

  const scrollRangeIntoView = (rng) => {
    const el = trackAreaRef.current;
    if (!el || !rng) return;
    const leftEdge = rng.start * zoom;
    const rightEdge = rng.end * zoom;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (leftEdge < viewLeft + 20 || rightEdge > viewRight - 20) {
      const target = Math.max(0, (leftEdge + rightEdge) / 2 - el.clientWidth / 2);
      el.scrollTo({ left: target, behavior: 'smooth' });
    }
  };

  const timelineSeconds = Math.max(15, Math.ceil(totalDuration + 4));
  const timelineWidth = Math.max(
    viewportWidth,
    Math.ceil(Math.max(totalDuration, 10) * zoom) + 72
  );

  // 自適應時間尺規刻度（避免縮小檢視長影片時標籤重疊）
  const majorTick =
    zoom >= 90 ? 1 : zoom >= 45 ? 2 : zoom >= 18 ? 5 : zoom >= 9 ? 10 : zoom >= 4 ? 30 : 60;
  const ticks = [];
  for (let t = 0; t <= timelineSeconds; t += majorTick) {
    ticks.push(t);
  }

  // 全域 pointer move / up 處理：播放頭拖曳、裁剪手把、字幕／音訊拖移
  useEffect(() => {
    const handlePointerMove = (e) => {
      const state = dragStateRef.current;
      if (!state) return;

      const deltaPx = e.clientX - state.startX;
      const deltaSec = deltaPx / zoom;

      if (state.mode === 'scrub') {
        const rect = trackAreaRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
        const nextTime = clamp(x / zoom, 0, Math.max(0, totalDuration));
        setPlayhead(nextTime);
        return;
      }

      if (state.mode === 'video-trim-left') {
        const rawDelta = deltaSec * state.speed;
        const nextStart = clamp(
          state.origTrimStart + rawDelta,
          0,
          state.origTrimEnd - 0.2
        );
        onUpdateVideoClip(state.id, { trimStart: nextStart });
        return;
      }

      if (state.mode === 'video-trim-right') {
        const rawDelta = deltaSec * state.speed;
        const nextEnd = clamp(
          state.origTrimEnd + rawDelta,
          state.origTrimStart + 0.2,
          state.sourceDuration
        );
        onUpdateVideoClip(state.id, { trimEnd: nextEnd });
        return;
      }

      if (state.mode === 'sub-move') {
        const duration = state.origEnd - state.origStart;
        const nextStart = Math.max(0, state.origStart + deltaSec);
        onUpdateSubtitle(state.id, {
          startTime: nextStart,
          endTime: nextStart + duration,
        });
        return;
      }

      if (state.mode === 'sub-trim-left') {
        const nextStart = clamp(state.origStart + deltaSec, 0, state.origEnd - 0.2);
        onUpdateSubtitle(state.id, { startTime: nextStart });
        return;
      }

      if (state.mode === 'sub-trim-right') {
        const nextEnd = Math.max(state.origStart + 0.2, state.origEnd + deltaSec);
        onUpdateSubtitle(state.id, { endTime: nextEnd });
        return;
      }

      if (state.mode === 'audio-move') {
        const nextStart = Math.max(0, state.origStart + deltaSec);
        onUpdateAudioClip(state.id, { startTime: nextStart });
        return;
      }

      if (state.mode === 'audio-trim-left') {
        const maxShift = state.origTrimEnd - state.origTrimStart - 0.2;
        const shift = clamp(deltaSec, -state.origTrimStart, maxShift);
        const nextTrimStart = state.origTrimStart + shift;
        const nextStartTime = Math.max(0, state.origStart + shift);
        onUpdateAudioClip(state.id, {
          trimStart: nextTrimStart,
          startTime: nextStartTime,
        });
        return;
      }

      if (state.mode === 'audio-trim-right') {
        const nextEnd = clamp(
          state.origTrimEnd + deltaSec,
          state.origTrimStart + 0.2,
          state.sourceDuration
        );
        onUpdateAudioClip(state.id, { trimEnd: nextEnd });
        return;
      }

      if (state.mode === 'range-start') {
        const nextStart = clamp(state.origStart + deltaSec, 0, state.origEnd - 0.2);
        onUpdateRange(state.id, { start: nextStart, end: state.origEnd });
        setPlayhead(nextStart);
        return;
      }

      if (state.mode === 'range-end') {
        const nextEnd = clamp(state.origEnd + deltaSec, state.origStart + 0.2, totalDuration);
        onUpdateRange(state.id, { start: state.origStart, end: nextEnd });
        setPlayhead(nextEnd);
        return;
      }

      if (state.mode === 'range-move') {
        const dur = state.origEnd - state.origStart;
        const maxStart = Math.max(0, totalDuration - dur);
        const nextStart = clamp(state.origStart + deltaSec, 0, maxStart);
        onUpdateRange(state.id, { start: nextStart, end: nextStart + dur });
        setPlayhead(nextStart);
      }
    };

    const handlePointerUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        setIsTrimming(false);
        onEndEdit?.();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [
    zoom,
    totalDuration,
    setPlayhead,
    onUpdateRange,
    onUpdateVideoClip,
    onUpdateSubtitle,
    onUpdateAudioClip,
    onEndEdit,
  ]);

  const startScrub = (e) => {
    setIsPlaying(false);
    const rect = trackAreaRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
    setPlayhead(clamp(x / zoom, 0, Math.max(0, totalDuration)));
    dragStateRef.current = { mode: 'scrub', startX: e.clientX };
  };

  const beginDragAction = (e, state) => {
    e.stopPropagation();
    e.preventDefault();
    setIsTrimming(true);
    if (state.mode !== 'scrub') {
      onBeginEdit?.();
    }
    dragStateRef.current = { ...state, startX: e.clientX };
  };

  // HTML5 拖放：排序影片片段 或 從素材庫拖入軌道
  const handleTrackDrop = (e, targetTrackKind) => {
    e.preventDefault();
    const mediaId = e.dataTransfer.getData('application/x-editor-media-id');
    const mediaKind = e.dataTransfer.getData('application/x-editor-media-kind');
    if (mediaId && mediaKind === targetTrackKind) {
      onDropMediaToTrack(mediaId);
    }
    setDragReorderId(null);
    setDropTargetIdx(null);
  };

  const handleVideoReorderDrop = (e, targetIdx) => {
    e.preventDefault();
    e.stopPropagation();
    const reorderClipId = e.dataTransfer.getData('application/x-editor-video-clip-id');
    if (reorderClipId) {
      onReorderVideoClips(reorderClipId, targetIdx);
    } else {
      const mediaId = e.dataTransfer.getData('application/x-editor-media-id');
      const mediaKind = e.dataTransfer.getData('application/x-editor-media-kind');
      if (mediaId && mediaKind === 'video') {
        onDropMediaToTrack(mediaId, targetIdx);
      }
    }
    setDragReorderId(null);
    setDropTargetIdx(null);
  };

  const activeRange =
    selectionRanges.find((r) => r.id === activeRangeId) || selectionRanges[0] || null;
  const outsideIntervals =
    selectionRanges.length > 0 ? computeOutsideIntervals(totalDuration, selectionRanges) : [];
  const totalSelectedSeconds = normalizeRanges(selectionRanges).reduce(
    (sum, r) => sum + (r.end - r.start),
    0
  );

  return (
    <section
      className={`${
        selectionRanges.length > 0 ? 'h-80' : 'h-64'
      } shrink-0 border-t border-zinc-800 bg-zinc-900 flex flex-col select-none transition-[height] duration-150`}
    >
      {/* 時間軸工具列 */}
      <div className="h-10 shrink-0 px-3 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          {/* 回復 / 重做 */}
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              canUndo
                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title={`回復上一個動作 (Ctrl+Z)${undoCount ? `・可回復 ${undoCount} 步` : ''}`}
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>回復</span>
          </button>

          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              canRedo
                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="重做 (Ctrl+Y / Ctrl+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span>重做</span>
          </button>

          <div className="w-px h-4 bg-zinc-700/80 mx-0.5" />

          <button
            type="button"
            onClick={onAddRange}
            disabled={totalDuration < 0.3 || isMerging}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              totalDuration >= 0.3 && !isMerging
                ? selectionRanges.length > 0
                  ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/50 cursor-pointer'
                  : 'bg-zinc-800 hover:bg-cyan-500/20 text-cyan-200 border border-cyan-500/35 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="新增一個起終點選取區間 (R)"
          >
            {selectionRanges.length > 0 ? (
              <Plus className="w-3.5 h-3.5" />
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5" />
            )}
            <span>{selectionRanges.length > 0 ? `新增區間 (${selectionRanges.length})` : '選取區間'}</span>
          </button>

          <button
            type="button"
            onClick={onSplitAtPlayhead}
            disabled={segments.length === 0 || isMerging}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              segments.length > 0 && !isMerging
                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="在目前播放頭位置分割影片 (S)"
          >
            <Scissors className="w-3.5 h-3.5 text-indigo-400" />
            <span>分割</span>
          </button>

          <button
            type="button"
            onClick={onMergeAdjacent}
            disabled={segments.length < 2 || isMerging}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              segments.length >= 2 && !isMerging
                ? 'bg-zinc-800 hover:bg-cyan-600/30 text-cyan-200 border border-cyan-500/30 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="將目前選取片段與相鄰片段貼起來成一段 (M)"
          >
            {isMerging ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span>合併相鄰</span>
          </button>

          <button
            type="button"
            onClick={onMergeAll}
            disabled={segments.length < 2 || isMerging}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              segments.length >= 2 && !isMerging
                ? 'bg-zinc-800 hover:bg-indigo-600/30 text-indigo-200 border border-indigo-500/30 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="將影片軌上所有片段一次合併成一整段"
          >
            <Layers className="w-3.5 h-3.5 text-indigo-300" />
            <span>全部合併</span>
          </button>

          <button
            type="button"
            onClick={onAddSubtitle}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition-colors cursor-pointer"
            title="在目前播放頭位置新增文字字幕"
          >
            <Type className="w-3.5 h-3.5 text-amber-400" />
            <span>+ 文字字幕</span>
          </button>

          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={!selectedItem}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              selectedItem
                ? 'bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="刪除目前選取的片段 (Delete)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>刪除</span>
          </button>
        </div>

        {/* 縮放控制 */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleFitAll}
            disabled={totalDuration <= 0}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
              totalDuration > 0
                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer'
                : 'bg-zinc-800/40 text-zinc-600 cursor-not-allowed'
            }`}
            title="自動縮放時間軸以完整顯示整支影片頭尾"
          >
            <Maximize2 className="w-3 h-3 text-cyan-300" />
            <span>完整顯示</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(z - Math.max(2, Math.round(z * 0.25)), minZoom, 160))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            title="縮小時間軸"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={minZoom}
            max="160"
            step="1"
            value={Math.max(minZoom, zoom)}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            className="editor-slider w-24"
          />
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(z + Math.max(2, Math.round(z * 0.25)), minZoom, 160))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            title="放大時間軸"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 多區間選取快捷操作列（有區間時顯示） */}
      {selectionRanges.length > 0 && activeRange && (
        <div className="shrink-0 border-b border-cyan-500/30 bg-cyan-950/30 text-xs">
          {/* 第一行：區間膠囊列表 + 批次動作 */}
          <div className="min-h-8 px-3 py-1 flex items-center justify-between gap-2 overflow-x-auto">
            <div className="flex items-center gap-1.5 shrink-0">
              {selectionRanges.map((rng, idx) => {
                const palette = RANGE_COLORS[idx % RANGE_COLORS.length];
                const isActive = rng.id === activeRange.id;
                return (
                  <div
                    key={rng.id}
                    onClick={() => {
                      setActiveRangeId(rng.id);
                      setPlayhead(rng.start);
                      scrollRangeIntoView(rng);
                    }}
                    className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-mono cursor-pointer transition-all whitespace-nowrap ${
                      isActive ? palette.pillActive : palette.pillIdle
                    }`}
                    title={`點擊切換到區間 #${idx + 1}`}
                  >
                    <span>#{idx + 1}</span>
                    <span className="opacity-85">
                      {formatTime(rng.start)}–{formatTime(rng.end)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveRange(rng.id);
                      }}
                      className="p-0.5 rounded-full hover:bg-black/25 cursor-pointer"
                      title={`移除區間 #${idx + 1}`}
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })}
              <span className="text-[11px] font-mono text-zinc-400 ml-1 whitespace-nowrap">
                共 {formatTime(totalSelectedSeconds)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onPlayRange}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 text-emerald-400" />
                <span>播放此區</span>
              </button>
              <button
                type="button"
                onClick={onKeepRanges}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
              >
                <Crop className="w-3 h-3" />
                <span>
                  {selectionRanges.length > 1
                    ? `保留這 ${selectionRanges.length} 個區間`
                    : '保留區間'}
                </span>
              </button>
              <button
                type="button"
                onClick={onDeleteRanges}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/40 text-[11px] cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                <span>
                  {selectionRanges.length > 1
                    ? `刪除這 ${selectionRanges.length} 個區間`
                    : '刪除區間'}
                </span>
              </button>
              <button
                type="button"
                onClick={onSplitRanges}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] cursor-pointer whitespace-nowrap"
              >
                <Scissors className="w-3 h-3 text-indigo-300" />
                <span>切出區間</span>
              </button>
              <button
                type="button"
                onClick={onClearRanges}
                className="px-1.5 py-0.5 rounded text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                title="清除所有選取區間"
              >
                清除
              </button>
            </div>
          </div>

          {/* 第二行：目前作用中區間的數值微調 */}
          <div className="h-7 px-3 border-t border-cyan-500/15 bg-zinc-950/40 flex items-center gap-2 text-[11px] overflow-x-auto">
            <span className="text-zinc-400 whitespace-nowrap">
              微調區間 #{selectionRanges.findIndex((r) => r.id === activeRange.id) + 1}：
            </span>
            <label className="inline-flex items-center gap-1 text-zinc-300">
              <span className="text-cyan-400">起</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max={Math.max(0, activeRange.end - 0.2).toFixed(2)}
                value={Number(activeRange.start.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val)) {
                    const nextStart = clamp(val, 0, activeRange.end - 0.2);
                    onUpdateRange(activeRange.id, { start: nextStart, end: activeRange.end });
                    setPlayhead(nextStart);
                  }
                }}
                className="w-16 bg-zinc-950 border border-cyan-500/40 rounded px-1.5 py-0.5 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-cyan-400"
              />
            </label>
            <span className="text-zinc-500">～</span>
            <label className="inline-flex items-center gap-1 text-zinc-300">
              <span className="text-cyan-400">終</span>
              <input
                type="number"
                step="0.1"
                min={(activeRange.start + 0.2).toFixed(2)}
                max={totalDuration.toFixed(2)}
                value={Number(activeRange.end.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val)) {
                    const nextEnd = clamp(val, activeRange.start + 0.2, totalDuration);
                    onUpdateRange(activeRange.id, { start: activeRange.start, end: nextEnd });
                    setPlayhead(nextEnd);
                  }
                }}
                className="w-16 bg-zinc-950 border border-cyan-500/40 rounded px-1.5 py-0.5 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-cyan-400"
              />
            </label>
            <span className="font-mono text-cyan-200 whitespace-nowrap">
              （長 {formatTime(activeRange.end - activeRange.start)}）
            </span>
          </div>
        </div>
      )}

      {/* 軌道主區域：左側軌頭 + 右側可捲動軌道 */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 左側軌道標題欄 */}
        <div className="w-28 shrink-0 border-r border-zinc-800 bg-zinc-950/90 flex flex-col">
          <div className="h-7 border-b border-zinc-800 px-2 flex items-center text-[10px] font-mono text-zinc-500">
            時間尺規
          </div>
          <div className="h-16 border-b border-zinc-800/80 px-2.5 flex items-center gap-1.5 text-xs text-indigo-300 font-medium">
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span>影片軌</span>
          </div>
          <div className="h-12 border-b border-zinc-800/80 px-2.5 flex items-center gap-1.5 text-xs text-amber-300 font-medium">
            <Type className="w-3.5 h-3.5 shrink-0" />
            <span>字幕軌</span>
          </div>
          <div className="flex-1 px-2.5 flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
            <Music className="w-3.5 h-3.5 shrink-0" />
            <span>音訊軌</span>
          </div>
        </div>

        {/* 右側可水平捲動時間軸 */}
        <div
          ref={trackAreaRef}
          className="flex-1 overflow-x-auto overflow-y-hidden relative bg-zinc-950"
        >
          <div className="relative h-full flex flex-col" style={{ width: `${timelineWidth}px` }}>
            {/* 時間尺規 */}
            <div
              onPointerDown={startScrub}
              className="h-7 shrink-0 border-b border-zinc-800 bg-zinc-900/70 relative cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  className="absolute top-0 bottom-0 border-l border-zinc-700/80"
                  style={{ left: `${sec * zoom}px` }}
                >
                  <span className="text-[10px] font-mono text-zinc-400 pl-1 leading-none mt-1 block">
                    {formatTime(sec)}
                  </span>
                </div>
              ))}
            </div>

            {/* 影片軌 */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleTrackDrop(e, 'video')}
              className="h-16 shrink-0 border-b border-zinc-800/80 relative bg-indigo-950/10"
            >
              {segments.length === 0 ? (
                <div className="absolute inset-0 flex items-center pl-4 text-xs text-zinc-600 pointer-events-none">
                  將左側影片素材拖曳至此，或點擊「加入時間軸」
                </div>
              ) : (
                segments.map((seg, idx) => {
                  const isSelected =
                    selectedItem?.type === 'video' && selectedItem?.id === seg.id;
                  const media = mediaMap.get(seg.mediaId);
                  const widthPx = Math.max(24, seg.effectiveDuration * zoom);
                  const leftPx = seg.startTime * zoom;
                  const filtered = hasCustomFilters(seg.filters);

                  return (
                    <div
                      key={seg.id}
                      draggable={!isTrimming}
                      onDragStart={(e) => {
                        if (isTrimming) {
                          e.preventDefault();
                          return;
                        }
                        setDragReorderId(seg.id);
                        e.dataTransfer.setData('application/x-editor-video-clip-id', seg.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragReorderId && dragReorderId !== seg.id) {
                          setDropTargetIdx(idx);
                        }
                      }}
                      onDragLeave={() => {
                        if (dropTargetIdx === idx) setDropTargetIdx(null);
                      }}
                      onDrop={(e) => handleVideoReorderDrop(e, idx)}
                      onDragEnd={() => {
                        setDragReorderId(null);
                        setDropTargetIdx(null);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItem({ type: 'video', id: seg.id });
                      }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden flex items-center cursor-grab active:cursor-grabbing transition-shadow ${
                        isSelected
                          ? 'ring-2 ring-indigo-400 bg-indigo-600/40 z-10'
                          : 'border border-indigo-500/50 bg-indigo-900/45 hover:bg-indigo-800/55'
                      } ${dragReorderId === seg.id ? 'opacity-50' : ''}`}
                      style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    >
                      {/* 拖曳排序插入指示線 */}
                      {dropTargetIdx === idx && (
                        <div className="absolute left-0 top-0 bottom-0 w-1 bg-cyan-400 z-30" />
                      )}

                      {/* 縮圖背景 */}
                      {media?.thumbnailUrl && (
                        <img
                          src={media.thumbnailUrl}
                          alt=""
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
                        />
                      )}

                      {/* 片段標籤資訊 */}
                      <div className="relative z-10 px-2.5 min-w-0 flex-1 pointer-events-none">
                        <p className="text-[11px] font-semibold text-white truncate drop-shadow">
                          {seg.name}
                        </p>
                        <div className="flex items-center gap-1 mt-0.5 text-[10px] font-mono text-indigo-100/90">
                          <span>{formatTime(seg.effectiveDuration)}</span>
                          {Math.abs(seg.speed - 1) > 0.01 && (
                            <span className="px-1 rounded bg-black/50 text-cyan-300">
                              {seg.speed.toFixed(1)}x
                            </span>
                          )}
                          {filtered && (
                            <span className="px-1 rounded bg-black/50 text-amber-300">
                              濾鏡
                            </span>
                          )}
                          {seg.muted && (
                            <VolumeX className="w-3 h-3 text-rose-300" />
                          )}
                        </div>
                      </div>

                      {/* 左側裁剪手把 */}
                      <div
                        onPointerDown={(e) =>
                          beginDragAction(e, {
                            mode: 'video-trim-left',
                            id: seg.id,
                            origTrimStart: seg.trimStart,
                            origTrimEnd: seg.trimEnd,
                            sourceDuration: seg.sourceDuration,
                            speed: seg.speed,
                          })
                        }
                        className="absolute left-0 top-0 bottom-0 w-2 bg-indigo-400/80 hover:bg-white cursor-ew-resize z-20 flex items-center justify-center"
                        title="拖曳裁剪片段開頭"
                      >
                        <div className="w-0.5 h-4 bg-indigo-950 rounded-full" />
                      </div>

                      {/* 右側裁剪手把 */}
                      <div
                        onPointerDown={(e) =>
                          beginDragAction(e, {
                            mode: 'video-trim-right',
                            id: seg.id,
                            origTrimStart: seg.trimStart,
                            origTrimEnd: seg.trimEnd,
                            sourceDuration: seg.sourceDuration,
                            speed: seg.speed,
                          })
                        }
                        className="absolute right-0 top-0 bottom-0 w-2 bg-indigo-400/80 hover:bg-white cursor-ew-resize z-20 flex items-center justify-center"
                        title="拖曳裁剪片段結尾"
                      >
                        <div className="w-0.5 h-4 bg-indigo-950 rounded-full" />
                      </div>
                    </div>
                  );
                })
              )}

              {/* 接縫黏合鈕：點擊直接把左右相鄰兩段貼起來成一段 */}
              {segments.length >= 2 &&
                segments.slice(1).map((seg, offsetIdx) => {
                  const rightIdx = offsetIdx + 1;
                  const seamLeft = seg.startTime * zoom;
                  return (
                    <button
                      key={`seam_${seg.id}`}
                      type="button"
                      disabled={isMerging}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMergePair?.(rightIdx - 1, rightIdx);
                      }}
                      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-5 h-5 rounded-full bg-zinc-900/95 hover:bg-cyan-500 text-cyan-300 hover:text-zinc-950 border border-cyan-400/70 shadow-md flex items-center justify-center transition-all hover:scale-110 cursor-pointer disabled:opacity-40"
                      style={{ left: `${seamLeft}px` }}
                      title="把左右兩段貼起來合併成一段"
                    >
                      <Link2 className="w-3 h-3" />
                    </button>
                  );
                })}
            </div>

            {/* 文字字幕軌 */}
            <div className="h-12 shrink-0 border-b border-zinc-800/80 relative bg-amber-950/5">
              {subtitles.map((sub) => {
                const isSelected =
                  selectedItem?.type === 'subtitle' && selectedItem?.id === sub.id;
                const widthPx = Math.max(24, (sub.endTime - sub.startTime) * zoom);
                const leftPx = sub.startTime * zoom;

                return (
                  <div
                    key={sub.id}
                    onPointerDown={(e) => {
                      setSelectedItem({ type: 'subtitle', id: sub.id });
                      beginDragAction(e, {
                        mode: 'sub-move',
                        id: sub.id,
                        origStart: sub.startTime,
                        origEnd: sub.endTime,
                      });
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden flex items-center cursor-move ${
                      isSelected
                        ? 'ring-2 ring-amber-300 bg-amber-500/45 z-10'
                        : 'border border-amber-500/50 bg-amber-600/30 hover:bg-amber-600/40'
                    }`}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                  >
                    <span className="px-2.5 text-[11px] font-medium text-amber-100 truncate pointer-events-none">
                      {sub.text || '（空白字幕）'}
                    </span>

                    <div
                      onPointerDown={(e) => {
                        setSelectedItem({ type: 'subtitle', id: sub.id });
                        beginDragAction(e, {
                          mode: 'sub-trim-left',
                          id: sub.id,
                          origStart: sub.startTime,
                          origEnd: sub.endTime,
                        });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-1.5 bg-amber-400/80 hover:bg-white cursor-ew-resize z-20"
                    />
                    <div
                      onPointerDown={(e) => {
                        setSelectedItem({ type: 'subtitle', id: sub.id });
                        beginDragAction(e, {
                          mode: 'sub-trim-right',
                          id: sub.id,
                          origStart: sub.startTime,
                          origEnd: sub.endTime,
                        });
                      }}
                      className="absolute right-0 top-0 bottom-0 w-1.5 bg-amber-400/80 hover:bg-white cursor-ew-resize z-20"
                    />
                  </div>
                );
              })}
            </div>

            {/* 音訊軌 */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleTrackDrop(e, 'audio')}
              className="flex-1 relative bg-emerald-950/5"
            >
              {audioClips.length === 0 ? (
                <div className="absolute inset-0 flex items-center pl-4 text-xs text-zinc-600 pointer-events-none">
                  可上傳 MP3 / WAV 等背景音樂並拖入音訊軌
                </div>
              ) : (
                audioClips.map((ac) => {
                  const isSelected =
                    selectedItem?.type === 'audio' && selectedItem?.id === ac.id;
                  const dur = Math.max(0.2, ac.trimEnd - ac.trimStart);
                  const widthPx = Math.max(24, dur * zoom);
                  const leftPx = ac.startTime * zoom;

                  return (
                    <div
                      key={ac.id}
                      onPointerDown={(e) => {
                        setSelectedItem({ type: 'audio', id: ac.id });
                        beginDragAction(e, {
                          mode: 'audio-move',
                          id: ac.id,
                          origStart: ac.startTime,
                        });
                      }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden flex items-center cursor-move ${
                        isSelected
                          ? 'ring-2 ring-emerald-300 bg-emerald-600/45 z-10'
                          : 'border border-emerald-500/50 bg-emerald-700/30 hover:bg-emerald-700/45'
                      }`}
                      style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    >
                      {/* 簡易裝飾波形條 */}
                      <div className="absolute inset-0 opacity-20 bg-[repeating-linear-gradient(90deg,#34d399_0px,#34d399_2px,transparent_2px,transparent_6px)] pointer-events-none" />
                      <div className="relative z-10 px-2.5 flex items-center gap-1 min-w-0 pointer-events-none">
                        {ac.muted && <VolumeX className="w-3 h-3 text-rose-300 shrink-0" />}
                        <span className="text-[11px] font-medium text-emerald-100 truncate">
                          {ac.name}
                        </span>
                      </div>

                      <div
                        onPointerDown={(e) => {
                          setSelectedItem({ type: 'audio', id: ac.id });
                          beginDragAction(e, {
                            mode: 'audio-trim-left',
                            id: ac.id,
                            origStart: ac.startTime,
                            origTrimStart: ac.trimStart,
                            origTrimEnd: ac.trimEnd,
                            sourceDuration: ac.sourceDuration,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-1.5 bg-emerald-400/80 hover:bg-white cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          setSelectedItem({ type: 'audio', id: ac.id });
                          beginDragAction(e, {
                            mode: 'audio-trim-right',
                            id: ac.id,
                            origTrimStart: ac.trimStart,
                            origTrimEnd: ac.trimEnd,
                            sourceDuration: ac.sourceDuration,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-1.5 bg-emerald-400/80 hover:bg-white cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })
              )}
            </div>

            {/* 多區間選取可視化區塊（各自獨立起終點手把與中間平移） */}
            {selectionRanges.length > 0 && totalDuration > 0 && (
              <>
                {/* 所有未被選中區域的柔和暗幕 */}
                {outsideIntervals.map((gap, idx) => (
                  <div
                    key={`gap_${idx}`}
                    className="pointer-events-none absolute top-0 bg-black/55 z-[15]"
                    style={{
                      left: `${gap.start * zoom}px`,
                      width: `${Math.max(0, (gap.end - gap.start) * zoom)}px`,
                      height: '92px',
                    }}
                  />
                ))}

                {/* 各個選取區間區塊 */}
                {selectionRanges.map((rng, idx) => {
                  const palette = RANGE_COLORS[idx % RANGE_COLORS.length];
                  const isActive = activeRange && rng.id === activeRange.id;
                  return (
                    <div
                      key={rng.id}
                      className={`absolute top-0 border-y-2 ${palette.border} ${palette.bg} pointer-events-none ${
                        isActive ? 'z-[27] ring-1 ring-white/40' : 'z-[22] opacity-90'
                      }`}
                      style={{
                        left: `${rng.start * zoom}px`,
                        width: `${Math.max(12, (rng.end - rng.start) * zoom)}px`,
                        height: '92px',
                      }}
                    >
                      {/* 尺規頂部中間平移握把條 */}
                      <div
                        onPointerDown={(e) => {
                          setIsPlaying(false);
                          setActiveRangeId(rng.id);
                          beginDragAction(e, {
                            mode: 'range-move',
                            id: rng.id,
                            origStart: rng.start,
                            origEnd: rng.end,
                          });
                        }}
                        className={`pointer-events-auto absolute top-0 left-2.5 right-2.5 h-6 ${palette.bar} text-zinc-950 flex items-center justify-center text-[10px] font-mono font-bold cursor-grab active:cursor-grabbing rounded-b shadow overflow-hidden whitespace-nowrap px-1`}
                        title={`區間 #${idx + 1}：按住左右平移（保持長度不變）`}
                        data-testid={`range-move-bar-${idx}`}
                      >
                        #{idx + 1} {formatTime(rng.end - rng.start)}
                      </div>

                      {/* 左側「起點」伸縮手把 */}
                      <div
                        onPointerDown={(e) => {
                          setIsPlaying(false);
                          setActiveRangeId(rng.id);
                          beginDragAction(e, {
                            mode: 'range-start',
                            id: rng.id,
                            origStart: rng.start,
                            origEnd: rng.end,
                          });
                        }}
                        className={`pointer-events-auto absolute top-0 bottom-0 -left-1.5 w-3 ${palette.handle} cursor-ew-resize flex flex-col items-center justify-start pt-0.5 rounded-l shadow-md`}
                        title={`拖曳調整區間 #${idx + 1} 起點`}
                        data-testid={`range-start-handle-${idx}`}
                      >
                        <span className="text-[8px] font-bold text-zinc-950 leading-none">起</span>
                        <div className="w-0.5 h-6 bg-zinc-950/70 rounded-full mt-5" />
                      </div>

                      {/* 右側「終點」伸縮手把 */}
                      <div
                        onPointerDown={(e) => {
                          setIsPlaying(false);
                          setActiveRangeId(rng.id);
                          beginDragAction(e, {
                            mode: 'range-end',
                            id: rng.id,
                            origStart: rng.start,
                            origEnd: rng.end,
                          });
                        }}
                        className={`pointer-events-auto absolute top-0 bottom-0 -right-1.5 w-3 ${palette.handle} cursor-ew-resize flex flex-col items-center justify-start pt-0.5 rounded-r shadow-md`}
                        title={`拖曳調整區間 #${idx + 1} 終點`}
                        data-testid={`range-end-handle-${idx}`}
                      >
                        <span className="text-[8px] font-bold text-zinc-950 leading-none">終</span>
                        <div className="w-0.5 h-6 bg-zinc-950/70 rounded-full mt-5" />
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {/* 紅色可拖曳播放頭 */}
            <div
              className="absolute top-0 bottom-0 w-px bg-rose-500 z-30 pointer-events-none"
              style={{ left: `${playhead * zoom}px` }}
            >
              <div
                onPointerDown={startScrub}
                className="pointer-events-auto absolute -top-0 -left-2 w-4 h-3.5 bg-rose-500 rounded-b-sm shadow cursor-ew-resize flex items-center justify-center"
              >
                <div className="w-0.5 h-1.5 bg-white/80 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
