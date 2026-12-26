import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Smartphone,
  Film,
  Maximize2,
  Minimize2,
  Scan,
} from 'lucide-react';
import {
  buildCssFilter,
  clamp,
  findSegmentAtTime,
  formatTime,
} from '../utils/timeUtils.js';

export default function PreviewPlayer({
  segments,
  totalDuration,
  audioClips,
  subtitles,
  mediaMap,
  playhead,
  setPlayhead,
  isPlaying,
  setIsPlaying,
  aspectRatio,
  setAspectRatio,
  fitMode,
  setFitMode,
  masterMuted,
  setMasterMuted,
}) {
  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const audioRefs = useRef(new Map());
  const playheadRef = useRef(playhead);
  const lastFrameRef = useRef(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  playheadRef.current = playhead;

  const activeInfo = findSegmentAtTime(segments, playhead);
  const activeSegment = activeInfo?.segment ?? null;
  const activeMedia = activeSegment ? mediaMap.get(activeSegment.mediaId) : null;
  const firstMedia = segments.length > 0 ? mediaMap.get(segments[0].mediaId) : null;

  // 追蹤外層預覽區實際可用寬高，確保畫布在任何視窗大小下皆精確等比縮放
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      const padY = parseFloat(style.paddingTop || '0') + parseFloat(style.paddingBottom || '0');
      const w = Math.max(0, el.clientWidth - padX);
      const h = Math.max(0, el.clientHeight - padY);
      setStageSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 計算畫布精確目標比例與像素寬高
  const refMedia = activeMedia || firstMedia;
  const targetRatio =
    aspectRatio === '9:16'
      ? 9 / 16
      : aspectRatio === '16:9'
      ? 16 / 9
      : refMedia?.width && refMedia?.height
      ? refMedia.width / refMedia.height
      : 16 / 9;

  let canvasWidth = 0;
  let canvasHeight = 0;
  if (stageSize.width > 0 && stageSize.height > 0) {
    if (stageSize.width / stageSize.height > targetRatio) {
      canvasHeight = Math.floor(stageSize.height);
      canvasWidth = Math.floor(canvasHeight * targetRatio);
    } else {
      canvasWidth = Math.floor(stageSize.width);
      canvasHeight = Math.floor(canvasWidth / targetRatio);
    }
  }

  // 目前時間點顯示中的字幕
  const visibleSubtitles = subtitles.filter(
    (sub) =>
      (sub.text || '').trim().length > 0 &&
      playhead >= sub.startTime &&
      playhead <= sub.endTime
  );

  // 同步 <video> 的 src、時間、播放速度與音量
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSegment || !activeMedia) return;

    const targetSrc = activeMedia.url;
    const isSameSrc = video.dataset.mediaId === activeMedia.id;
    if (!isSameSrc) {
      video.dataset.mediaId = activeMedia.id;
      video.src = targetSrc;
      video.load();
    }

    const desiredSourceTime = activeInfo.sourceTime;
    const syncTime = () => {
      if (Math.abs(video.currentTime - desiredSourceTime) > (isPlaying ? 0.25 : 0.04)) {
        try {
          video.currentTime = desiredSourceTime;
        } catch {
          // 尚未就緒時忽略
        }
      }
    };

    if (video.readyState >= 1) {
      syncTime();
    } else {
      const onLoaded = () => {
        syncTime();
        if (isPlaying) {
          video.play().catch(() => {});
        }
      };
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
      return () => video.removeEventListener('loadedmetadata', onLoaded);
    }

    video.playbackRate = activeSegment.speed;
    const effectiveVol = masterMuted || activeSegment.muted ? 0 : activeSegment.volume ?? 1;
    video.muted = effectiveVol <= 0.001;
    video.volume = clamp(effectiveVol, 0, 1);

    if (isPlaying) {
      if (video.paused) {
        video.play().catch(() => {});
      }
    } else if (!video.paused) {
      video.pause();
    }
  }, [activeMedia, activeSegment, activeInfo?.sourceTime, isPlaying, masterMuted]);

  // 同步背景音訊軌播放
  useEffect(() => {
    for (const ac of audioClips) {
      const el = audioRefs.current.get(ac.id);
      if (!el) continue;
      const dur = Math.max(0.1, ac.trimEnd - ac.trimStart);
      const inRange = playhead >= ac.startTime && playhead < ac.startTime + dur;
      const vol = masterMuted || ac.muted ? 0 : clamp(ac.volume ?? 1, 0, 1);
      el.volume = vol;
      el.muted = vol <= 0.001;

      if (inRange) {
        const target = clamp(ac.trimStart + (playhead - ac.startTime), ac.trimStart, ac.trimEnd);
        if (Math.abs(el.currentTime - target) > (isPlaying ? 0.25 : 0.05)) {
          try {
            el.currentTime = target;
          } catch {
            // 忽略
          }
        }
        if (isPlaying && el.paused) {
          el.play().catch(() => {});
        } else if (!isPlaying && !el.paused) {
          el.pause();
        }
      } else if (!el.paused) {
        el.pause();
      }
    }
  }, [audioClips, playhead, isPlaying, masterMuted]);

  // 使用 requestAnimationFrame 驅動時間軸播放頭前進
  useEffect(() => {
    if (!isPlaying || totalDuration <= 0) {
      lastFrameRef.current = null;
      return;
    }

    let rafId;
    const tick = (now) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const delta = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;

      const nextTime = playheadRef.current + delta;
      if (nextTime >= totalDuration) {
        setPlayhead(totalDuration);
        setIsPlaying(false);
        return;
      }
      setPlayhead(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, setPlayhead, setIsPlaying]);

  const handleTogglePlay = () => {
    if (totalDuration <= 0) return;
    if (!isPlaying && playhead >= totalDuration - 0.05) {
      setPlayhead(0);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleStep = (delta) => {
    setIsPlaying(false);
    setPlayhead(clamp(playhead + delta, 0, totalDuration));
  };

  const videoFilter = buildCssFilter(activeSegment?.filters);

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-zinc-950">
      {/* 預覽頂部比例切換列 */}
      <div className="h-10 shrink-0 px-3 border-b border-zinc-800/80 bg-zinc-900/50 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAspectRatio('original')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              aspectRatio === 'original'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
            }`}
            title="依照影片原本的長寬比例顯示"
          >
            <Scan className="w-3.5 h-3.5" />
            <span>原始比例</span>
          </button>
          <button
            type="button"
            onClick={() => setAspectRatio('16:9')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              aspectRatio === '16:9'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>16:9</span>
          </button>
          <button
            type="button"
            onClick={() => setAspectRatio('9:16')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              aspectRatio === '9:16'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>9:16</span>
          </button>

          <div className="w-px h-4 bg-zinc-700/80 mx-0.5" />

          <button
            type="button"
            onClick={() => setFitMode(fitMode === 'contain' ? 'cover' : 'contain')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              fitMode === 'contain'
                ? 'bg-zinc-800 text-emerald-300 border border-emerald-500/30 hover:bg-zinc-700'
                : 'bg-zinc-800 text-amber-300 border border-amber-500/30 hover:bg-zinc-700'
            }`}
            title={
              fitMode === 'contain'
                ? '目前為完整縮放（不裁切畫面），點擊切換為填滿裁切'
                : '目前為填滿裁切（無黑邊），點擊切換為完整縮放'
            }
          >
            {fitMode === 'contain' ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>完整縮放</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>填滿裁切</span>
              </>
            )}
          </button>
        </div>

        <div className="font-mono text-xs text-zinc-300 tabular-nums shrink-0 whitespace-nowrap">
          <span className="text-indigo-400 font-semibold">{formatTime(playhead)}</span>
          <span className="text-zinc-600 mx-1">/</span>
          <span className="text-zinc-400">{formatTime(totalDuration)}</span>
        </div>
      </div>

      {/* 預覽畫布容器 */}
      <div
        ref={stageRef}
        className="flex-1 flex items-center justify-center p-4 min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px]"
      >
        <div
          className="relative bg-black rounded-lg overflow-hidden shadow-2xl border border-zinc-800 flex items-center justify-center shrink-0"
          style={
            canvasWidth > 0 && canvasHeight > 0
              ? { width: `${canvasWidth}px`, height: `${canvasHeight}px` }
              : { width: '100%', height: '100%', maxWidth: '768px' }
          }
        >
          {activeMedia ? (
            <video
              ref={videoRef}
              playsInline
              className={`w-full h-full block ${
                fitMode === 'cover' ? 'object-cover' : 'object-contain'
              }`}
              style={{ filter: videoFilter }}
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-zinc-500 gap-2 p-6 text-center">
              <Film className="w-10 h-10 text-zinc-700" />
              <p className="text-sm font-medium text-zinc-400">預覽視窗</p>
              <p className="text-xs text-zinc-600">
                請從左側上傳影片或點擊「範例影片」並加入時間軸
              </p>
            </div>
          )}

          {/* 即時文字字幕疊加預覽（字級公式與 renderSubtitleToPngBytes 完全對齊） */}
          {visibleSubtitles.map((sub) => {
            const posClass =
              sub.position === 'top'
                ? 'top-[8%]'
                : sub.position === 'center'
                ? 'top-1/2 -translate-y-1/2'
                : 'bottom-[8%]';
            const minDim = Math.min(canvasWidth || 640, canvasHeight || 360);
            const scaledFontSize = Math.max(
              11,
              Math.round((minDim / 720) * (sub.fontSize || 34))
            );

            return (
              <div
                key={sub.id}
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 w-[88%] flex justify-center ${posClass}`}
              >
                <div
                  className={`font-bold text-center whitespace-pre-wrap break-words leading-snug ${
                    sub.bgEnabled !== false
                      ? 'bg-black/65 px-3 py-1 rounded-md'
                      : ''
                  }`}
                  style={{
                    color: sub.color || '#ffffff',
                    fontSize: `${scaledFontSize}px`,
                    textShadow:
                      sub.bgEnabled === false
                        ? '0 2px 4px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,0.9)'
                        : 'none',
                  }}
                >
                  {sub.text}
                </div>
              </div>
            );
          })}

          {/* 隱藏背景音訊播放元素 */}
          <div className="hidden">
            {audioClips.map((ac) => {
              const media = mediaMap.get(ac.mediaId);
              if (!media) return null;
              return (
                <audio
                  key={ac.id}
                  src={media.url}
                  preload="auto"
                  ref={(el) => {
                    if (el) {
                      audioRefs.current.set(ac.id, el);
                    } else {
                      audioRefs.current.delete(ac.id);
                    }
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* 播放控制列 */}
      <div className="h-12 shrink-0 border-t border-zinc-800/80 bg-zinc-900/70 px-4 flex items-center justify-center gap-3 select-none">
        <button
          type="button"
          onClick={() => {
            setIsPlaying(false);
            setPlayhead(0);
          }}
          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          title="跳至開頭"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => handleStep(-0.1)}
          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          title="後退 0.1 秒"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          disabled={totalDuration <= 0}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
            totalDuration > 0
              ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-950/60 cursor-pointer active:scale-95'
              : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
          }`}
          title="播放 / 暫停 (Space)"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => handleStep(0.1)}
          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          title="前進 0.1 秒"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-1" />

        <button
          type="button"
          onClick={() => setMasterMuted((m) => !m)}
          className={`p-2 rounded-lg transition-colors cursor-pointer ${
            masterMuted
              ? 'text-rose-400 bg-rose-500/15 hover:bg-rose-500/25'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
          }`}
          title={masterMuted ? '取消總靜音' : '總靜音'}
        >
          {masterMuted ? (
            <VolumeX className="w-4 h-4" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </button>
      </div>
    </section>
  );
}
