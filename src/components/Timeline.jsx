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
} from 'lucide-react';
import { clamp, formatTime, hasCustomFilters } from '../utils/timeUtils.js';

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
  onAddSubtitle,
  onUpdateVideoClip,
  onReorderVideoClips,
  onUpdateSubtitle,
  onUpdateAudioClip,
  onDropMediaToTrack,
}) {
  const [zoom, setZoom] = useState(60); // px per second
  const [dragReorderId, setDragReorderId] = useState(null);
  const [dropTargetIdx, setDropTargetIdx] = useState(null);
  const [isTrimming, setIsTrimming] = useState(false);

  const trackAreaRef = useRef(null);
  const dragStateRef = useRef(null);

  const timelineSeconds = Math.max(15, Math.ceil(totalDuration + 6));
  const timelineWidth = timelineSeconds * zoom;

  // 尺規刻度間距
  const majorTick = zoom >= 90 ? 1 : zoom >= 45 ? 2 : 5;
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
      }
    };

    const handlePointerUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        setIsTrimming(false);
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
    onUpdateVideoClip,
    onUpdateSubtitle,
    onUpdateAudioClip,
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

  return (
    <section className="h-64 shrink-0 border-t border-zinc-800 bg-zinc-900 flex flex-col select-none">
      {/* 時間軸工具列 */}
      <div className="h-10 shrink-0 px-3 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(z - 15, 20, 160))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            title="縮小時間軸"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min="20"
            max="160"
            step="5"
            value={zoom}
            onChange={(e) => setZoom(parseInt(e.target.value, 10))}
            className="editor-slider w-24"
          />
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(z + 15, 20, 160))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            title="放大時間軸"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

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
