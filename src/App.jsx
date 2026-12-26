import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import TopBar from './components/TopBar.jsx';
import MediaLibrary from './components/MediaLibrary.jsx';
import PreviewPlayer from './components/PreviewPlayer.jsx';
import InspectorPanel from './components/InspectorPanel.jsx';
import Timeline from './components/Timeline.jsx';
import TranscodeToast from './components/TranscodeToast.jsx';
import ExportModal from './components/ExportModal.jsx';
import {
  loadFFmpeg,
  transcodeToCompatibleMp4,
  generateSampleVideo,
  exportProject,
} from './services/ffmpegService.js';
import {
  getFileExtension,
  isAudioFile,
  isNativelySupportedVideoExt,
  isVideoFile,
  probeAudioInBrowser,
  probeVideoInBrowser,
} from './services/mediaProbe.js';
import {
  clamp,
  computeVideoTimeline,
  createNextRange,
  deleteMultipleRangesClips,
  findSegmentAtTime,
  generateId,
  keepMultipleRangesClips,
  splitMultipleRangesClips,
} from './utils/timeUtils.js';

const MAX_HISTORY = 50;

function cloneSnapshot({ videoClips, subtitles, audioClips, selectionRanges, activeRangeId, mediaItems }) {
  return {
    videoClips: videoClips.map((c) => ({
      ...c,
      filters: { ...(c.filters || { brightness: 0, contrast: 0, grayscale: false }) },
    })),
    subtitles: subtitles.map((s) => ({ ...s })),
    audioClips: audioClips.map((a) => ({ ...a })),
    selectionRanges: selectionRanges.map((r) => ({ ...r })),
    activeRangeId,
    mediaItems: mediaItems.map((m) => ({ ...m })),
  };
}

export default function App() {
  const [ffmpegStatus, setFfmpegStatus] = useState({
    state: 'loading', // 'loading' | 'ready' | 'error'
    progress: 0,
    message: '準備載入 FFmpeg 引擎...',
    crossOriginIsolated: typeof window !== 'undefined' ? Boolean(window.crossOriginIsolated) : false,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
  });

  const [mediaItems, setMediaItems] = useState([]);
  const [videoClips, setVideoClips] = useState([]);
  const [subtitles, setSubtitles] = useState([]);
  const [audioClips, setAudioClips] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null); // { type: 'video'|'subtitle'|'audio', id }

  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectionRanges, setSelectionRanges] = useState([]); // [{ id, start, end }]
  const [activeRangeId, setActiveRangeId] = useState(null);
  const [playRangeOnly, setPlayRangeOnly] = useState(false);
  const [historyPast, setHistoryPast] = useState([]);
  const [historyFuture, setHistoryFuture] = useState([]);
  const [aspectRatio, setAspectRatio] = useState('original');
  const [fitMode, setFitMode] = useState('contain');
  const [masterMuted, setMasterMuted] = useState(false);

  const [transcodeState, setTranscodeState] = useState({
    active: false,
    fileName: '',
    reason: '',
    progress: 0,
    message: '',
  });
  const [notice, setNotice] = useState(null); // { type: 'error'|'info'|'success', text }
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isWindowDragOver, setIsWindowDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const mergeCountRef = useRef(0);
  const isPointerEditingRef = useRef(false);
  const lastContinuousPushRef = useRef(0);

  // 最新狀態 Ref（供 pushHistory / Undo / Redo 穩定存取）
  const stateRef = useRef({});
  stateRef.current = {
    videoClips,
    subtitles,
    audioClips,
    selectionRanges,
    activeRangeId,
    mediaItems,
  };

  const pushHistory = useCallback(() => {
    const snap = cloneSnapshot(stateRef.current);
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setHistoryFuture([]);
  }, []);

  const pushContinuousHistory = useCallback(() => {
    if (isPointerEditingRef.current) return;
    const now = Date.now();
    if (now - lastContinuousPushRef.current > 700) {
      pushHistory();
    }
    lastContinuousPushRef.current = now;
  }, [pushHistory]);

  const handleBeginEdit = useCallback(() => {
    isPointerEditingRef.current = true;
    pushHistory();
  }, [pushHistory]);

  const handleEndEdit = useCallback(() => {
    isPointerEditingRef.current = false;
  }, []);

  const showNotice = useCallback((text, type = 'info') => {
    setNotice({ text, type });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  // 初始化載入 FFmpeg.wasm
  const initFFmpeg = useCallback(async () => {
    setFfmpegStatus((prev) => ({
      ...prev,
      state: 'loading',
      progress: 4,
      message: '正在初始化 FFmpeg 引擎...',
    }));
    try {
      const info = await loadFFmpeg((progress, message) => {
        setFfmpegStatus((prev) => ({
          ...prev,
          state: progress >= 100 ? 'ready' : 'loading',
          progress,
          message,
        }));
      });
      setFfmpegStatus({
        state: 'ready',
        progress: 100,
        message: 'FFmpeg 引擎就緒',
        crossOriginIsolated: info.crossOriginIsolated,
        sharedArrayBuffer: info.sharedArrayBuffer,
      });
    } catch (err) {
      setFfmpegStatus((prev) => ({
        ...prev,
        state: 'error',
        message: err?.message || 'FFmpeg 載入失敗',
      }));
    }
  }, []);

  useEffect(() => {
    initFFmpeg();
  }, [initFFmpeg]);

  // 計算素材 Map 與影片時間軸
  const mediaMap = useMemo(() => {
    const map = new Map();
    for (const item of mediaItems) {
      map.set(item.id, item);
    }
    return map;
  }, [mediaItems]);

  const { segments, totalDuration } = useMemo(
    () => computeVideoTimeline(videoClips),
    [videoClips]
  );

  const activeRange = useMemo(
    () => selectionRanges.find((r) => r.id === activeRangeId) || selectionRanges[0] || null,
    [selectionRanges, activeRangeId]
  );

  // 刪除素材時確保播放頭與選取區間不超過總長度
  useEffect(() => {
    if (playhead > totalDuration) {
      setPlayhead(totalDuration);
    }
    if (totalDuration <= 0.2) {
      if (selectionRanges.length > 0) {
        setSelectionRanges([]);
        setActiveRangeId(null);
      }
      setPlayRangeOnly(false);
    } else if (selectionRanges.length > 0) {
      let changed = false;
      const clamped = selectionRanges
        .map((r) => {
          const s = clamp(r.start, 0, Math.max(0, totalDuration - 0.2));
          const e = clamp(r.end, s + 0.2, totalDuration);
          if (Math.abs(s - r.start) > 0.001 || Math.abs(e - r.end) > 0.001) {
            changed = true;
          }
          return { ...r, start: s, end: e };
        })
        .filter((r) => r.end - r.start >= 0.19);
      if (clamped.length !== selectionRanges.length) changed = true;
      if (changed) {
        setSelectionRanges(clamped);
        if (activeRangeId && !clamped.some((r) => r.id === activeRangeId)) {
          setActiveRangeId(clamped[0]?.id ?? null);
        }
      }
    }
  }, [totalDuration, playhead, selectionRanges, activeRangeId]);

  // 播放區間模式下，抵達目前作用中區間終點自動暫停
  useEffect(() => {
    if (playRangeOnly && isPlaying && activeRange && playhead >= activeRange.end - 0.02) {
      setPlayhead(activeRange.end);
      setIsPlaying(false);
      setPlayRangeOnly(false);
    }
  }, [playRangeOnly, isPlaying, activeRange, playhead]);

  // 回復上一個動作（Undo）與重做（Redo）
  const applySnapshot = useCallback((snap) => {
    setIsPlaying(false);
    setPlayRangeOnly(false);
    setMediaItems(snap.mediaItems);
    setVideoClips(snap.videoClips);
    setSubtitles(snap.subtitles);
    setAudioClips(snap.audioClips);
    setSelectionRanges(snap.selectionRanges);
    setActiveRangeId(snap.activeRangeId);
    setSelectedItem(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (isMerging || historyPast.length === 0) return;
    const prevSnap = historyPast[historyPast.length - 1];
    const currentSnap = cloneSnapshot(stateRef.current);
    setHistoryPast((prev) => prev.slice(0, -1));
    setHistoryFuture((prev) => [currentSnap, ...prev.slice(0, MAX_HISTORY - 1)]);
    applySnapshot(prevSnap);
    showNotice('已回復上一個動作', 'info');
  }, [isMerging, historyPast, applySnapshot, showNotice]);

  const handleRedo = useCallback(() => {
    if (isMerging || historyFuture.length === 0) return;
    const nextSnap = historyFuture[0];
    const currentSnap = cloneSnapshot(stateRef.current);
    setHistoryFuture((prev) => prev.slice(1));
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), currentSnap]);
    applySnapshot(nextSnap);
    showNotice('已重做上一個動作', 'info');
  }, [isMerging, historyFuture, applySnapshot, showNotice]);

  // 新增素材至時間軸
  const handleAddToTimeline = useCallback(
    (media, insertIdx = null) => {
      pushHistory();
      if (media.kind === 'video') {
        const clip = {
          id: generateId('vclip'),
          mediaId: media.id,
          name: media.name,
          sourceDuration: media.duration,
          trimStart: 0,
          trimEnd: media.duration,
          speed: 1,
          volume: 1,
          muted: false,
          filters: { brightness: 0, contrast: 0, grayscale: false },
        };
        setVideoClips((prev) => {
          if (insertIdx === null || insertIdx < 0 || insertIdx > prev.length) {
            return [...prev, clip];
          }
          const copy = [...prev];
          copy.splice(insertIdx, 0, clip);
          return copy;
        });
        setSelectedItem({ type: 'video', id: clip.id });
      } else {
        const ac = {
          id: generateId('aclip'),
          mediaId: media.id,
          name: media.name,
          sourceDuration: media.duration,
          startTime: playhead,
          trimStart: 0,
          trimEnd: media.duration,
          volume: 0.8,
          muted: false,
        };
        setAudioClips((prev) => [...prev, ac]);
        setSelectedItem({ type: 'audio', id: ac.id });
      }
    },
    [playhead, pushHistory]
  );

  // 處理檔案匯入（包含全格式偵測與自動 FFmpeg 轉檔）
  const handleFilesAdded = useCallback(
    async (files) => {
      for (const file of files) {
        const ext = getFileExtension(file.name);
        const audio = isAudioFile(file);
        const video = isVideoFile(file) || (!audio && file.type === '');

        if (audio) {
          const url = URL.createObjectURL(file);
          const probe = await probeAudioInBrowser(url);
          if (!probe.ok) {
            URL.revokeObjectURL(url);
            showNotice(`無法讀取音訊檔案「${file.name}」，請確認格式是否正確。`, 'error');
            continue;
          }
          const item = {
            id: generateId('aud'),
            kind: 'audio',
            name: file.name,
            file,
            url,
            size: file.size,
            duration: probe.duration,
            transcoded: false,
          };
          setMediaItems((prev) => [...prev, item]);
          handleAddToTimeline(item);
          showNotice(`已匯入音訊：${file.name}`, 'success');
          continue;
        }

        if (!video) {
          showNotice(`不支援的檔案類型：${file.name}`, 'error');
          continue;
        }

        const isNativeExt = isNativelySupportedVideoExt(file.name);
        const initialUrl = URL.createObjectURL(file);
        let probe = null;
        let needsTranscode = !isNativeExt;
        let reason = isNativeExt ? '' : `副檔名為 .${ext || '未知'}（非 MP4/WebM 原生相容格式）`;

        if (isNativeExt) {
          probe = await probeVideoInBrowser(initialUrl);
          if (!probe.ok) {
            needsTranscode = true;
            reason =
              probe.reason === 'error'
                ? '瀏覽器 <video> 解碼失敗（可能為不支援的編碼，如 HEVC/AC3）'
                : '瀏覽器無法讀取影片資訊';
          }
        }

        if (!needsTranscode && probe?.ok) {
          const item = {
            id: generateId('vid'),
            kind: 'video',
            name: file.name,
            file,
            url: initialUrl,
            size: file.size,
            duration: probe.duration,
            width: probe.width,
            height: probe.height,
            thumbnailUrl: probe.thumbnailUrl,
            transcoded: false,
          };
          setMediaItems((prev) => [...prev, item]);
          handleAddToTimeline(item);
          showNotice(`已匯入影片：${file.name}`, 'success');
          continue;
        }

        // 需要透過 FFmpeg.wasm 自動轉封裝／轉碼為相容 MP4
        URL.revokeObjectURL(initialUrl);
        showNotice(`偵測到不相容格式「${file.name}」，將自動呼叫 FFmpeg 轉換為相容 MP4`, 'info');
        setTranscodeState({
          active: true,
          fileName: file.name,
          reason,
          progress: 5,
          message: '準備啟動轉檔...',
        });

        try {
          const tryRemuxFirst = !['avi', 'wmv', 'asf', 'rmvb'].includes(ext);
          const converted = await transcodeToCompatibleMp4(file, {
            tryRemuxFirst,
            onProgress: (p, msg) => {
              setTranscodeState((prev) => ({
                ...prev,
                active: true,
                progress: p,
                message: msg || prev.message,
              }));
            },
          });

          const item = {
            id: generateId('vid'),
            kind: 'video',
            name: converted.file.name,
            file: converted.file,
            url: converted.url,
            size: converted.blob.size,
            duration: converted.probe.duration,
            width: converted.probe.width,
            height: converted.probe.height,
            thumbnailUrl: converted.probe.thumbnailUrl,
            transcoded: true,
            remuxed: converted.remuxed,
          };
          setMediaItems((prev) => [...prev, item]);
          handleAddToTimeline(item);
          showNotice(
            converted.remuxed
              ? `已極速轉封裝為相容 MP4：${file.name}`
              : `已自動轉碼為相容 MP4：${file.name}`,
            'success'
          );
        } catch (err) {
          showNotice(`轉檔失敗（${file.name}）：${err?.message || err}`, 'error');
        } finally {
          setTranscodeState({
            active: false,
            fileName: '',
            reason: '',
            progress: 0,
            message: '',
          });
        }
      }
    },
    [handleAddToTimeline, showNotice]
  );

  // 一鍵生成範例影片
  const handleGenerateSample = useCallback(async () => {
    setIsGeneratingSample(true);
    try {
      showNotice('正在使用 FFmpeg 生成 6 秒範例影片...', 'info');
      const file = await generateSampleVideo();
      await handleFilesAdded([file]);
    } catch (err) {
      showNotice(`範例影片生成失敗：${err?.message || err}`, 'error');
    } finally {
      setIsGeneratingSample(false);
    }
  }, [handleFilesAdded, showNotice]);

  // 刪除素材並清除時間軸上的關聯片段（保留 ObjectURL 以支援 Ctrl+Z 完整回復）
  const handleDeleteMedia = useCallback(
    (mediaId) => {
      pushHistory();
      setMediaItems((prev) => prev.filter((m) => m.id !== mediaId));
      setVideoClips((prev) => prev.filter((c) => c.mediaId !== mediaId));
      setAudioClips((prev) => prev.filter((a) => a.mediaId !== mediaId));
      setSelectedItem(null);
    },
    [pushHistory]
  );

  // 更新片段屬性
  const handleUpdateVideoClip = useCallback(
    (id, patch) => {
      pushContinuousHistory();
      setVideoClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    },
    [pushContinuousHistory]
  );

  const handleUpdateSubtitle = useCallback(
    (id, patch) => {
      pushContinuousHistory();
      setSubtitles((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    },
    [pushContinuousHistory]
  );

  const handleUpdateAudioClip = useCallback(
    (id, patch) => {
      pushContinuousHistory();
      setAudioClips((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    [pushContinuousHistory]
  );

  // 拖曳排序影片片段
  const handleReorderVideoClips = useCallback(
    (clipId, targetIdx) => {
      const fromIdx = videoClips.findIndex((c) => c.id === clipId);
      if (fromIdx === -1 || fromIdx === targetIdx) return;
      pushHistory();
      setVideoClips((prev) => {
        const fi = prev.findIndex((c) => c.id === clipId);
        if (fi === -1 || fi === targetIdx) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(fi, 1);
        copy.splice(targetIdx, 0, moved);
        return copy;
      });
    },
    [videoClips, pushHistory]
  );

  // 從素材庫拖放至軌道
  const handleDropMediaToTrack = useCallback(
    (mediaId, insertIdx = null) => {
      const media = mediaMap.get(mediaId);
      if (media) handleAddToTimeline(media, insertIdx);
    },
    [mediaMap, handleAddToTimeline]
  );

  // 在播放頭分割目前影片片段
  const handleSplitAtPlayhead = useCallback(() => {
    const info = findSegmentAtTime(segments, playhead);
    if (!info) {
      showNotice('請將播放頭移至欲分割的影片片段中間。', 'info');
      return;
    }
    const { segment, index, sourceTime } = info;
    if (sourceTime <= segment.trimStart + 0.15 || sourceTime >= segment.trimEnd - 0.15) {
      showNotice('分割位置太靠近片段邊緣，請再往中間移動。', 'info');
      return;
    }

    const leftClip = {
      id: generateId('vclip'),
      mediaId: segment.mediaId,
      name: segment.name,
      sourceDuration: segment.sourceDuration,
      trimStart: segment.trimStart,
      trimEnd: sourceTime,
      speed: segment.speed,
      volume: segment.volume,
      muted: segment.muted,
      filters: { ...(segment.filters || { brightness: 0, contrast: 0, grayscale: false }) },
    };

    const rightClip = {
      id: generateId('vclip'),
      mediaId: segment.mediaId,
      name: segment.name,
      sourceDuration: segment.sourceDuration,
      trimStart: sourceTime,
      trimEnd: segment.trimEnd,
      speed: segment.speed,
      volume: segment.volume,
      muted: segment.muted,
      filters: { ...(segment.filters || { brightness: 0, contrast: 0, grayscale: false }) },
    };

    pushHistory();
    setVideoClips((prev) => {
      const copy = [...prev];
      copy.splice(index, 1, leftClip, rightClip);
      return copy;
    });
    setSelectedItem({ type: 'video', id: rightClip.id });
    showNotice('已成功於播放頭位置分割片段', 'success');
  }, [segments, playhead, pushHistory, showNotice]);

  // 合併／貼合指定區間的影片片段為單一片段
  const handleMergeVideoClips = useCallback(
    async (startIdx, endIdx) => {
      if (isMerging) return;
      if (startIdx < 0 || endIdx <= startIdx || endIdx >= videoClips.length) return;

      const targetClips = videoClips.slice(startIdx, endIdx + 1);
      const first = targetClips[0];
      const last = targetClips[targetClips.length - 1];

      // 檢查是否符合「瞬間無縫還原」條件（同素材、時間連續、速度/音量/靜音/濾鏡完全相同）
      const filtersEqual = (a, b) => {
        const fa = a || { brightness: 0, contrast: 0, grayscale: false };
        const fb = b || { brightness: 0, contrast: 0, grayscale: false };
        return (
          (fa.brightness ?? 0) === (fb.brightness ?? 0) &&
          (fa.contrast ?? 0) === (fb.contrast ?? 0) &&
          Boolean(fa.grayscale) === Boolean(fb.grayscale)
        );
      };

      let canLosslessRestore = true;
      for (let i = 0; i < targetClips.length - 1; i += 1) {
        const curr = targetClips[i];
        const next = targetClips[i + 1];
        if (
          curr.mediaId !== next.mediaId ||
          Math.abs((curr.trimEnd ?? 0) - (next.trimStart ?? 0)) >= 0.08 ||
          Math.abs((curr.speed ?? 1) - (next.speed ?? 1)) > 0.001 ||
          Math.abs((curr.volume ?? 1) - (next.volume ?? 1)) > 0.001 ||
          Boolean(curr.muted) !== Boolean(next.muted) ||
          !filtersEqual(curr.filters, next.filters)
        ) {
          canLosslessRestore = false;
          break;
        }
      }

      if (canLosslessRestore) {
        pushHistory();
        const mergedClip = {
          id: generateId('vclip'),
          mediaId: first.mediaId,
          name: first.name,
          sourceDuration: first.sourceDuration,
          trimStart: first.trimStart,
          trimEnd: last.trimEnd,
          speed: first.speed,
          volume: first.volume,
          muted: first.muted,
          filters: { ...(first.filters || { brightness: 0, contrast: 0, grayscale: false }) },
        };
        setVideoClips((prev) => {
          const copy = [...prev];
          copy.splice(startIdx, endIdx - startIdx + 1, mergedClip);
          return copy;
        });
        setSelectedItem({ type: 'video', id: mergedClip.id });
        showNotice(`已無縫合併 ${targetClips.length} 個片段成一段！`, 'success');
        return;
      }

      // 跨區間／跨素材／不同屬性 → 透過 FFmpeg.wasm 精準合併為單一 MP4
      if (ffmpegStatus.state !== 'ready') {
        showNotice('FFmpeg 引擎尚未就緒，請稍候再試。', 'info');
        return;
      }

      setIsPlaying(false);
      setIsMerging(true);
      setTranscodeState({
        active: true,
        title: '正在合併影片片段為一段',
        fileName: `共 ${targetClips.length} 個片段`,
        reason: '將保留各片段裁剪區間、速度、音量與濾鏡效果',
        progress: 5,
        message: '準備合併任務...',
      });

      try {
        const output = await exportProject({
          videoClips: targetClips,
          audioClips: [],
          subtitles: [],
          mediaMap,
          aspectRatio: 'original',
          fitMode: 'contain',
          mode: 'reencode',
          format: 'mp4',
          quality: 'hd',
          onProgress: (p, msg) => {
            setTranscodeState((prev) => ({
              ...prev,
              active: true,
              progress: p,
              message: msg || prev.message,
            }));
          },
        });

        mergeCountRef.current += 1;
        const mergedFileName = `合併片段_${mergeCountRef.current}.mp4`;
        const mergedFile = new File([output.blob], mergedFileName, { type: 'video/mp4' });
        const mergedUrl = URL.createObjectURL(output.blob);
        const probe = await probeVideoInBrowser(mergedUrl, 8000);
        if (!probe.ok) {
          URL.revokeObjectURL(mergedUrl);
          throw new Error('合併後的影片無法正常解析，請再試一次。');
        }

        const newMedia = {
          id: generateId('vid'),
          kind: 'video',
          name: mergedFileName,
          file: mergedFile,
          url: mergedUrl,
          size: output.blob.size,
          duration: probe.duration,
          width: probe.width,
          height: probe.height,
          thumbnailUrl: probe.thumbnailUrl,
          transcoded: false,
        };

        const mergedClip = {
          id: generateId('vclip'),
          mediaId: newMedia.id,
          name: newMedia.name,
          sourceDuration: newMedia.duration,
          trimStart: 0,
          trimEnd: newMedia.duration,
          speed: 1,
          volume: 1,
          muted: false,
          filters: { brightness: 0, contrast: 0, grayscale: false },
        };

        pushHistory();
        setMediaItems((prev) => [...prev, newMedia]);
        setVideoClips((prev) => {
          const copy = [...prev];
          copy.splice(startIdx, endIdx - startIdx + 1, mergedClip);
          return copy;
        });
        setSelectedItem({ type: 'video', id: mergedClip.id });
        showNotice(`已成功將 ${targetClips.length} 個片段合併為「${mergedFileName}」！`, 'success');
      } catch (err) {
        showNotice(`合併失敗：${err?.message || err}`, 'error');
      } finally {
        setIsMerging(false);
        setTranscodeState({
          active: false,
          title: '',
          fileName: '',
          reason: '',
          progress: 0,
          message: '',
        });
      }
    },
    [isMerging, videoClips, ffmpegStatus.state, mediaMap, pushHistory, showNotice]
  );

  const handleMergeAdjacent = useCallback(() => {
    if (videoClips.length < 2) {
      showNotice('時間軸至少需要 2 個影片片段才能合併。', 'info');
      return;
    }
    if (selectedItem?.type === 'video') {
      const idx = videoClips.findIndex((c) => c.id === selectedItem.id);
      if (idx !== -1) {
        if (idx < videoClips.length - 1) {
          handleMergeVideoClips(idx, idx + 1);
        } else {
          handleMergeVideoClips(idx - 1, idx);
        }
        return;
      }
    }
    handleMergeVideoClips(0, 1);
  }, [videoClips, selectedItem, handleMergeVideoClips, showNotice]);

  const handleMergeAll = useCallback(() => {
    if (videoClips.length < 2) return;
    handleMergeVideoClips(0, videoClips.length - 1);
  }, [videoClips.length, handleMergeVideoClips]);

  // 新增文字字幕
  const handleAddSubtitle = useCallback(() => {
    pushHistory();
    const start = Math.max(0, playhead);
    const defaultLen = 3;
    const end = totalDuration > 0 ? Math.min(Math.max(start + 0.5, totalDuration), start + defaultLen) : start + defaultLen;
    const newSub = {
      id: generateId('sub'),
      text: '在這裡輸入字幕文字',
      startTime: start,
      endTime: end,
      fontSize: 34,
      color: '#ffffff',
      position: 'bottom',
      bgEnabled: true,
    };
    setSubtitles((prev) => [...prev, newSub]);
    setSelectedItem({ type: 'subtitle', id: newSub.id });
  }, [playhead, totalDuration, pushHistory]);

  // 刪除目前選取項目
  const handleDeleteSelected = useCallback(() => {
    if (!selectedItem) return;
    pushHistory();
    if (selectedItem.type === 'video') {
      setVideoClips((prev) => prev.filter((c) => c.id !== selectedItem.id));
    } else if (selectedItem.type === 'subtitle') {
      setSubtitles((prev) => prev.filter((s) => s.id !== selectedItem.id));
    } else if (selectedItem.type === 'audio') {
      setAudioClips((prev) => prev.filter((a) => a.id !== selectedItem.id));
    }
    setSelectedItem(null);
  }, [selectedItem, pushHistory]);

  // ===== 多區間選取（起點～終點）操作 =====
  const handleAddRange = useCallback(() => {
    if (totalDuration < 0.3) {
      showNotice('請先加入至少一段影片才能選取區間。', 'info');
      return;
    }
    pushHistory();
    const next = createNextRange(selectionRanges, playhead, totalDuration);
    setSelectionRanges((prev) => [...prev, next]);
    setActiveRangeId(next.id);
    setPlayhead(next.start);
  }, [totalDuration, selectionRanges, playhead, pushHistory, showNotice]);

  const handleRemoveRange = useCallback(
    (id) => {
      pushHistory();
      setSelectionRanges((prev) => {
        const filtered = prev.filter((r) => r.id !== id);
        if (activeRangeId === id) {
          setActiveRangeId(filtered[0]?.id ?? null);
        }
        return filtered;
      });
      setPlayRangeOnly(false);
    },
    [activeRangeId, pushHistory]
  );

  const handleClearRanges = useCallback(() => {
    if (selectionRanges.length === 0) return;
    pushHistory();
    setSelectionRanges([]);
    setActiveRangeId(null);
    setPlayRangeOnly(false);
  }, [selectionRanges.length, pushHistory]);

  const handleUpdateRange = useCallback(
    (id, patch) => {
      pushContinuousHistory();
      setSelectionRanges((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
      );
    },
    [pushContinuousHistory]
  );

  const handleSetRangeIn = useCallback(() => {
    if (totalDuration < 0.3) return;
    const t = clamp(playhead, 0, Math.max(0, totalDuration - 0.2));
    pushHistory();
    if (!activeRange) {
      const next = { id: generateId('rng'), start: t, end: Math.min(totalDuration, t + Math.min(3, totalDuration - t)) };
      setSelectionRanges([next]);
      setActiveRangeId(next.id);
      return;
    }
    const nextEnd = activeRange.end <= t + 0.2 ? Math.min(totalDuration, t + 0.2) : activeRange.end;
    setSelectionRanges((prev) =>
      prev.map((r) => (r.id === activeRange.id ? { ...r, start: t, end: nextEnd } : r))
    );
  }, [totalDuration, playhead, activeRange, pushHistory]);

  const handleSetRangeOut = useCallback(() => {
    if (totalDuration < 0.3) return;
    const t = clamp(playhead, 0.2, totalDuration);
    pushHistory();
    if (!activeRange) {
      const next = { id: generateId('rng'), start: Math.max(0, t - Math.min(3, t)), end: t };
      setSelectionRanges([next]);
      setActiveRangeId(next.id);
      return;
    }
    const nextStart = activeRange.start >= t - 0.2 ? Math.max(0, t - 0.2) : activeRange.start;
    setSelectionRanges((prev) =>
      prev.map((r) => (r.id === activeRange.id ? { ...r, start: nextStart, end: t } : r))
    );
  }, [totalDuration, playhead, activeRange, pushHistory]);

  const handlePlayRange = useCallback(() => {
    if (!activeRange) return;
    setPlayhead(activeRange.start);
    setPlayRangeOnly(true);
    setIsPlaying(true);
  }, [activeRange]);

  const handleKeepRanges = useCallback(() => {
    if (!selectionRanges.length) return;
    const nextClips = keepMultipleRangesClips(segments, selectionRanges);
    if (!nextClips.length) {
      showNotice('選取區間內沒有有效的影片內容。', 'error');
      return;
    }
    pushHistory();
    const count = selectionRanges.length;
    setVideoClips(nextClips);
    setSelectedItem({ type: 'video', id: nextClips[0].id });
    setPlayhead(0);
    setPlayRangeOnly(false);
    setSelectionRanges([]);
    setActiveRangeId(null);
    showNotice(
      count > 1 ? `已保留這 ${count} 個選取區間（可按 Ctrl+Z 回復）！` : '已保留選取區間（可按 Ctrl+Z 回復）！',
      'success'
    );
  }, [selectionRanges, segments, pushHistory, showNotice]);

  const handleDeleteRanges = useCallback(() => {
    if (!selectionRanges.length) return;
    const nextClips = deleteMultipleRangesClips(segments, selectionRanges, totalDuration);
    if (!nextClips.length) {
      showNotice('不能刪除整支影片，請調整選取區間後再試。', 'info');
      return;
    }
    pushHistory();
    const count = selectionRanges.length;
    setVideoClips(nextClips);
    setSelectedItem(null);
    setPlayhead(0);
    setPlayRangeOnly(false);
    setSelectionRanges([]);
    setActiveRangeId(null);
    showNotice(
      count > 1 ? `已刪除這 ${count} 個區間並自動接起（可按 Ctrl+Z 回復）！` : '已刪除選取區間（可按 Ctrl+Z 回復）！',
      'success'
    );
  }, [selectionRanges, segments, totalDuration, pushHistory, showNotice]);

  const handleSplitRanges = useCallback(() => {
    if (!selectionRanges.length) return;
    const nextClips = splitMultipleRangesClips(segments, selectionRanges);
    if (nextClips.length === segments.length) {
      showNotice('區間起終點已與片段邊界重疊，無需額外分割。', 'info');
      return;
    }
    pushHistory();
    setVideoClips(nextClips);
    setPlayRangeOnly(false);
    setSelectionRanges([]);
    setActiveRangeId(null);
    showNotice('已依所有選取區間切出獨立片段（可按 Ctrl+Z 回復）！', 'success');
  }, [selectionRanges, segments, pushHistory, showNotice]);

  // 全域鍵盤快捷鍵（輸入框內不觸發，但 Ctrl+Z / Ctrl+Y 例外）
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (showExportModal) return;

      const isMod = e.ctrlKey || e.metaKey;
      const tag = e.target?.tagName?.toLowerCase();
      const inInput = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if (isMod && (e.key === 'z' || e.key === 'Z')) {
        if (!inInput) {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
        }
        return;
      }
      if (isMod && (e.key === 'y' || e.key === 'Y')) {
        if (!inInput) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }

      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (totalDuration > 0) {
          setPlayRangeOnly(false);
          if (!isPlaying && playhead >= totalDuration - 0.05) {
            setPlayhead(0);
          }
          setIsPlaying((prev) => !prev);
        }
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleMergeAdjacent();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleAddRange();
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        handleSetRangeIn();
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        handleSetRangeOut();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedItem) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showExportModal,
    totalDuration,
    isPlaying,
    playhead,
    selectedItem,
    handleUndo,
    handleRedo,
    handleSplitAtPlayhead,
    handleMergeAdjacent,
    handleAddRange,
    handleSetRangeIn,
    handleSetRangeOut,
    handleDeleteSelected,
  ]);

  // 全視窗拖曳檔案匯入遮罩
  const handleWindowDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsWindowDragOver(true);
  };

  const handleWindowDragLeave = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsWindowDragOver(false);
  };

  const handleWindowDrop = (e) => {
    if (!e.dataTransfer?.files?.length) {
      setIsWindowDragOver(false);
      dragDepthRef.current = 0;
      return;
    }
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsWindowDragOver(false);
    handleFilesAdded(Array.from(e.dataTransfer.files));
  };

  return (
    <div
      className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden relative"
      onDragEnter={handleWindowDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      {/* 頂部狀態與操作列 */}
      <TopBar
        ffmpegStatus={ffmpegStatus}
        onRetryLoad={initFFmpeg}
        canExport={videoClips.length > 0}
        onOpenExport={() => {
          setIsPlaying(false);
          setShowExportModal(true);
        }}
      />

      {/* 上半部三欄工作區 */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        <MediaLibrary
          mediaItems={mediaItems}
          onFilesAdded={handleFilesAdded}
          onAddToTimeline={handleAddToTimeline}
          onDeleteMedia={handleDeleteMedia}
          onGenerateSample={handleGenerateSample}
          isGeneratingSample={isGeneratingSample}
          ffmpegReady={ffmpegStatus.state === 'ready'}
        />

        <PreviewPlayer
          segments={segments}
          totalDuration={totalDuration}
          audioClips={audioClips}
          subtitles={subtitles}
          mediaMap={mediaMap}
          playhead={playhead}
          setPlayhead={setPlayhead}
          isPlaying={isPlaying}
          setIsPlaying={setIsPlaying}
          aspectRatio={aspectRatio}
          setAspectRatio={setAspectRatio}
          fitMode={fitMode}
          setFitMode={setFitMode}
          masterMuted={masterMuted}
          setMasterMuted={setMasterMuted}
        />

        <InspectorPanel
          selectedItem={selectedItem}
          videoClips={videoClips}
          subtitles={subtitles}
          audioClips={audioClips}
          totalDuration={totalDuration}
          onUpdateVideoClip={handleUpdateVideoClip}
          onUpdateSubtitle={handleUpdateSubtitle}
          onUpdateAudioClip={handleUpdateAudioClip}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onMergeAdjacent={handleMergeAdjacent}
          canMerge={videoClips.length >= 2}
          isMerging={isMerging}
          onDeleteSelected={handleDeleteSelected}
        />
      </main>

      {/* 下方多軌時間軸 */}
      <Timeline
        segments={segments}
        totalDuration={totalDuration}
        subtitles={subtitles}
        audioClips={audioClips}
        mediaMap={mediaMap}
        playhead={playhead}
        setPlayhead={setPlayhead}
        setIsPlaying={setIsPlaying}
        selectedItem={selectedItem}
        setSelectedItem={setSelectedItem}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onMergeAdjacent={handleMergeAdjacent}
        onMergeAll={handleMergeAll}
        onMergePair={(leftIdx, rightIdx) => handleMergeVideoClips(leftIdx, rightIdx)}
        isMerging={isMerging}
        onDeleteSelected={handleDeleteSelected}
        canUndo={historyPast.length > 0 && !isMerging}
        canRedo={historyFuture.length > 0 && !isMerging}
        undoCount={historyPast.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onBeginEdit={handleBeginEdit}
        onEndEdit={handleEndEdit}
        selectionRanges={selectionRanges}
        activeRangeId={activeRange?.id ?? null}
        setActiveRangeId={setActiveRangeId}
        onAddRange={handleAddRange}
        onRemoveRange={handleRemoveRange}
        onClearRanges={handleClearRanges}
        onUpdateRange={handleUpdateRange}
        onPlayRange={handlePlayRange}
        onKeepRanges={handleKeepRanges}
        onDeleteRanges={handleDeleteRanges}
        onSplitRanges={handleSplitRanges}
        onAddSubtitle={handleAddSubtitle}
        onUpdateVideoClip={handleUpdateVideoClip}
        onReorderVideoClips={handleReorderVideoClips}
        onUpdateSubtitle={handleUpdateSubtitle}
        onUpdateAudioClip={handleUpdateAudioClip}
        onDropMediaToTrack={handleDropMediaToTrack}
      />

      {/* 全頁拖曳上傳遮罩 */}
      {isWindowDragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 bg-indigo-950/60 backdrop-blur-sm border-4 border-dashed border-indigo-400 flex flex-col items-center justify-center gap-3">
          <UploadCloud className="w-16 h-16 text-indigo-300" />
          <p className="text-xl font-bold text-white">放開即可匯入影片或音訊檔案</p>
          <p className="text-sm text-indigo-200">
            所有檔案皆在瀏覽器本機處理，絕不上傳雲端
          </p>
        </div>
      )}

      {/* 自動轉碼進度卡片 */}
      <TranscodeToast state={transcodeState} />

      {/* 輕量狀態提示條 */}
      {notice && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-xs font-medium shadow-xl border backdrop-blur-md transition-all ${
            notice.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
              : notice.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
              : 'bg-zinc-900/95 border-zinc-700 text-zinc-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 匯出視窗 */}
      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        videoClips={videoClips}
        audioClips={audioClips}
        subtitles={subtitles}
        mediaMap={mediaMap}
        aspectRatio={aspectRatio}
        fitMode={fitMode}
      />
    </div>
  );
}
