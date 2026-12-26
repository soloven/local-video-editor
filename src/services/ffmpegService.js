import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import { getFileExtension, probeVideoInBrowser, renderSubtitleToPngBytes } from './mediaProbe.js';
import { clamp, computeVideoTimeline } from '../utils/timeUtils.js';

let ffmpegInstance = null;
let loadedPromise = null;
let taskQueue = Promise.resolve();
let activeLogHandler = null;
let activeProgressHandler = null;

function enqueueTask(fn) {
  const next = taskQueue.then(fn, fn);
  taskQueue = next.catch(() => {});
  return next;
}

async function fetchWithProgress(url, onChunkProgress) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`無法載入引擎檔案：${url} (${response.status})`);
  }
  const contentLength = Number(response.headers.get('Content-Length') || 0);
  if (!response.body || contentLength <= 0) {
    const buffer = await response.arrayBuffer();
    onChunkProgress?.(1);
    return new Uint8Array(buffer);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onChunkProgress?.(Math.min(1, received / contentLength));
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export function isFFmpegLoaded() {
  return Boolean(ffmpegInstance && ffmpegInstance.loaded);
}

export function getIsolationStatus() {
  return {
    crossOriginIsolated: typeof window !== 'undefined' ? Boolean(window.crossOriginIsolated) : false,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
  };
}

/**
 * 同源載入 FFmpeg.wasm（從 public/ffmpeg/ 讀取，避免 CDN 與 COEP 問題）
 */
export async function loadFFmpeg(onProgress, onLog) {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    onProgress?.(100, '引擎已就緒');
    return getIsolationStatus();
  }
  if (loadedPromise) {
    return loadedPromise;
  }

  loadedPromise = (async () => {
    try {
      onProgress?.(5, '檢查瀏覽器隔離環境...');
      const instance = new FFmpeg();

      instance.on('log', ({ message }) => {
        onLog?.(message);
        activeLogHandler?.(message);
      });

      instance.on('progress', ({ progress }) => {
        if (typeof progress === 'number' && Number.isFinite(progress)) {
          activeProgressHandler?.(clamp(progress, 0, 1));
        }
      });

      const base = import.meta.env.BASE_URL || '/';
      onProgress?.(12, '下載 FFmpeg 核心腳本...');
      const coreJsBytes = await fetchWithProgress(`${base}ffmpeg/ffmpeg-core.js`, (p) => {
        onProgress?.(Math.round(12 + p * 8), '下載 FFmpeg 核心腳本...');
      });

      onProgress?.(20, '下載 FFmpeg WebAssembly 引擎...');
      const coreWasmBytes = await fetchWithProgress(`${base}ffmpeg/ffmpeg-core.wasm`, (p) => {
        onProgress?.(Math.round(20 + p * 68), `下載 FFmpeg WASM 核心 (${Math.round(p * 100)}%)`);
      });

      onProgress?.(90, '初始化 WebAssembly 執行環境...');
      const coreURL = URL.createObjectURL(
        new Blob([coreJsBytes], { type: 'text/javascript' })
      );
      const wasmURL = URL.createObjectURL(
        new Blob([coreWasmBytes], { type: 'application/wasm' })
      );

      await instance.load({
        coreURL,
        wasmURL,
      });

      ffmpegInstance = instance;
      onProgress?.(100, 'FFmpeg 引擎就緒');
      return getIsolationStatus();
    } catch (err) {
      loadedPromise = null;
      throw err;
    }
  })();

  return loadedPromise;
}

async function ensureEngine() {
  if (!ffmpegInstance || !ffmpegInstance.loaded) {
    await loadFFmpeg();
  }
  return ffmpegInstance;
}

async function safeDeleteFile(ff, name) {
  try {
    await ff.deleteFile(name);
  } catch {
    // 檔案可能不存在，忽略
  }
}

/**
 * 透過 ffmpeg -i 偵測檔案是否含有音軌
 */
async function probeHasAudio(ff, fileName) {
  const captured = [];
  const prev = activeLogHandler;
  activeLogHandler = (msg) => {
    captured.push(msg);
    prev?.(msg);
  };
  try {
    await ff.exec(['-i', fileName]);
  } catch {
    // 沒有指定輸出檔時 ffmpeg 會回傳非 0，屬於預期行為
  } finally {
    activeLogHandler = prev;
  }
  return captured.some((line) => /Stream\s+#\d+:\d+.*:\s*Audio:/i.test(line));
}

/**
 * 建立 FFmpeg atempo 濾鏡鏈（支援 0.5 ~ 2.0，若超出範圍會自動串接）
 */
function buildAtempoChain(speed) {
  let s = clamp(speed, 0.25, 4);
  const filters = [];
  while (s < 0.5) {
    filters.push('atempo=0.5');
    s /= 0.5;
  }
  while (s > 2.0) {
    filters.push('atempo=2.0');
    s /= 2.0;
  }
  filters.push(`atempo=${s.toFixed(4)}`);
  return filters.join(',');
}

/**
 * 將瀏覽器不相容影片在前端轉封裝或轉碼為相容的 MP4
 */
export async function transcodeToCompatibleMp4(
  file,
  { tryRemuxFirst = true, onProgress, onLog } = {}
) {
  return enqueueTask(async () => {
    const ff = await ensureEngine();
    const ext = getFileExtension(file.name) || 'bin';
    const uid = Date.now().toString(36);
    const inName = `in_${uid}.${ext}`;
    const outName = `out_${uid}.mp4`;
    const createdFiles = [inName, outName];

    const prevLog = activeLogHandler;
    const prevProg = activeProgressHandler;
    activeLogHandler = (msg) => onLog?.(msg);

    try {
      onProgress?.(5, '讀取本機檔案至引擎記憶體...');
      const data = await fetchFile(file);
      await ff.writeFile(inName, data);

      // 先嘗試快速無損轉封裝（對 .mov / .mkv / .flv 等 H.264 封裝特別快）
      if (tryRemuxFirst) {
        onProgress?.(18, '嘗試極速轉封裝（Remux）為 MP4...');
        activeProgressHandler = (p) => {
          onProgress?.(Math.round(18 + p * 30), '極速轉封裝中...');
        };
        try {
          const code = await ff.exec([
            '-y',
            '-i',
            inName,
            '-c:v',
            'copy',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            outName,
          ]);
          if (code === 0) {
            const remuxBytes = await ff.readFile(outName);
            const remuxBlob = new Blob([remuxBytes.buffer], { type: 'video/mp4' });
            const remuxUrl = URL.createObjectURL(remuxBlob);
            const probe = await probeVideoInBrowser(remuxUrl, 5000);
            if (probe.ok) {
              onProgress?.(100, '極速轉封裝完成');
              const baseName = file.name.replace(/\.[^.]+$/, '');
              const newFile = new File([remuxBlob], `${baseName}.mp4`, {
                type: 'video/mp4',
              });
              return { blob: remuxBlob, url: remuxUrl, file: newFile, remuxed: true, probe };
            }
            URL.revokeObjectURL(remuxUrl);
          }
        } catch {
          onLog?.('快速轉封裝不適用，改採完整轉碼為 H.264 MP4');
        }
        await safeDeleteFile(ff, outName);
      }

      // 完整轉碼為相容的 H.264 + AAC MP4
      onProgress?.(25, '瀏覽器無法直接解碼，正在完整轉碼為相容 MP4...');
      activeProgressHandler = (p) => {
        onProgress?.(Math.round(25 + p * 72), `轉碼相容 MP4 中 (${Math.round(p * 100)}%)...`);
      };

      const exitCode = await ff.exec([
        '-y',
        '-i',
        inName,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outName,
      ]);

      if (exitCode !== 0) {
        throw new Error(`FFmpeg 轉碼失敗（錯誤碼 ${exitCode}）`);
      }

      const outputBytes = await ff.readFile(outName);
      const blob = new Blob([outputBytes.buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const probe = await probeVideoInBrowser(url, 8000);
      if (!probe.ok) {
        URL.revokeObjectURL(url);
        throw new Error('轉碼後的檔案仍無法於瀏覽器播放，請確認原檔未損毀。');
      }

      const baseName = file.name.replace(/\.[^.]+$/, '');
      const newFile = new File([blob], `${baseName}.mp4`, { type: 'video/mp4' });
      onProgress?.(100, '已轉碼為相容 MP4');
      return { blob, url, file: newFile, remuxed: false, probe };
    } finally {
      activeLogHandler = prevLog;
      activeProgressHandler = prevProg;
      for (const f of createdFiles) {
        await safeDeleteFile(ff, f);
      }
    }
  });
}

/**
 * 以 FFmpeg 生成 6 秒含音效的測試範例影片，方便無素材時直接體驗
 */
export async function generateSampleVideo(onLog) {
  return enqueueTask(async () => {
    const ff = await ensureEngine();
    const outName = `sample_${Date.now().toString(36)}.mp4`;
    const prevLog = activeLogHandler;
    activeLogHandler = (msg) => onLog?.(msg);

    try {
      const code = await ff.exec([
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1280x720:rate=30:duration=6',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=44100:duration=6',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-shortest',
        '-movflags',
        '+faststart',
        outName,
      ]);

      if (code !== 0) {
        throw new Error(`範例影片生成失敗（錯誤碼 ${code}）`);
      }

      const bytes = await ff.readFile(outName);
      const blob = new Blob([bytes.buffer], { type: 'video/mp4' });
      return new File([blob], '範例影片_6秒.mp4', { type: 'video/mp4' });
    } finally {
      activeLogHandler = prevLog;
      await safeDeleteFile(ff, outName);
    }
  });
}

/**
 * 計算匯出解析度（確保寬高皆為偶數以符合 libx264 + yuv420p 要求）
 */
export function computeExportDimensions(aspectRatio, format, quality, firstMedia) {
  if (aspectRatio === '9:16') {
    if (format === 'gif') return { width: 270, height: 480 };
    if (quality === 'sd') return { width: 480, height: 854 };
    return { width: 720, height: 1280 };
  }
  if (aspectRatio === '16:9') {
    if (format === 'gif') return { width: 480, height: 270 };
    if (quality === 'sd') return { width: 854, height: 480 };
    return { width: 1280, height: 720 };
  }

  // original：依首段影片原始比例等比縮放至長邊上限
  const srcW = firstMedia?.width || 1280;
  const srcH = firstMedia?.height || 720;
  const maxLongEdge = format === 'gif' ? 480 : quality === 'sd' ? 854 : 1280;
  const longEdge = Math.max(srcW, srcH);
  const scale = Math.min(1, maxLongEdge / longEdge);
  const toEven = (n) => Math.max(2, Math.round(n / 2) * 2);
  return {
    width: toEven(srcW * scale),
    height: toEven(srcH * scale),
  };
}

/**
 * 匯出整個剪輯專案（支援 Stream Copy 極速無損 / 完整重新編碼 MP4, WebM, GIF）
 */
export async function exportProject({
  videoClips,
  audioClips,
  subtitles,
  mediaMap,
  aspectRatio,
  fitMode = 'contain',
  mode,
  format,
  quality = 'hd',
  onProgress,
  onLog,
}) {
  if (!videoClips.length) {
    throw new Error('時間軸上沒有任何影片片段可匯出。');
  }

  return enqueueTask(async () => {
    const ff = await ensureEngine();
    const createdFiles = [];
    const prevLog = activeLogHandler;
    const prevProg = activeProgressHandler;
    activeLogHandler = (msg) => onLog?.(msg);

    const writeTemp = async (name, data) => {
      await ff.writeFile(name, data);
      createdFiles.push(name);
    };

    try {
      const uid = Date.now().toString(36);
      const { segments, totalDuration } = computeVideoTimeline(videoClips);

      onProgress?.(4, '準備來源媒體檔案...');
      onLog?.(`[匯出] 模式：${mode === 'copy' ? '極速無損剪輯 (Stream Copy)' : '完整重新編碼'}｜格式：${format.toUpperCase()}`);

      // 將去重後的來源影片寫入虛擬檔案系統
      const mediaFileNameMap = new Map();
      let mediaIdx = 0;
      for (const seg of segments) {
        if (!mediaFileNameMap.has(seg.mediaId)) {
          const media = mediaMap.get(seg.mediaId);
          if (!media || !media.file) {
            throw new Error(`找不到素材檔案：${seg.name}`);
          }
          const ext = getFileExtension(media.file.name) || 'mp4';
          const vName = `src_v_${mediaIdx}_${uid}.${ext}`;
          mediaIdx += 1;
          onLog?.(`[載入] ${media.name} → ${vName}`);
          const bytes = await fetchFile(media.file);
          await writeTemp(vName, bytes);
          mediaFileNameMap.set(seg.mediaId, vName);
        }
      }

      // ===== 模式 A：極速無損剪輯 (Stream Copy) =====
      if (mode === 'copy') {
        const outName = `export_${uid}.mp4`;
        createdFiles.push(outName);

        if (segments.length === 1) {
          const seg = segments[0];
          const inName = mediaFileNameMap.get(seg.mediaId);
          const dur = Math.max(0.1, seg.trimEnd - seg.trimStart);
          onProgress?.(25, '正在執行極速無損裁剪...');
          activeProgressHandler = (p) => {
            onProgress?.(Math.round(25 + p * 70), '極速無損裁剪中...');
          };

          const args = [
            '-y',
            '-ss',
            seg.trimStart.toFixed(3),
            '-i',
            inName,
            '-t',
            dur.toFixed(3),
            '-c',
            'copy',
            '-avoid_negative_ts',
            'make_zero',
            '-movflags',
            '+faststart',
            outName,
          ];
          onLog?.(`[指令] ffmpeg ${args.join(' ')}`);
          const code = await ff.exec(args);
          if (code !== 0) {
            throw new Error(`極速無損剪輯失敗（錯誤碼 ${code}），建議改用「完整重新編碼匯出」。`);
          }
        } else {
          const listLines = [];
          for (let i = 0; i < segments.length; i += 1) {
            const seg = segments[i];
            const inName = mediaFileNameMap.get(seg.mediaId);
            const segOut = `seg_${i}_${uid}.mp4`;
            createdFiles.push(segOut);
            const dur = Math.max(0.1, seg.trimEnd - seg.trimStart);

            onProgress?.(
              Math.round(15 + (i / segments.length) * 55),
              `裁剪片段 ${i + 1}/${segments.length}...`
            );

            const args = [
              '-y',
              '-ss',
              seg.trimStart.toFixed(3),
              '-i',
              inName,
              '-t',
              dur.toFixed(3),
              '-c',
              'copy',
              '-avoid_negative_ts',
              'make_zero',
              segOut,
            ];
            onLog?.(`[指令] ffmpeg ${args.join(' ')}`);
            const code = await ff.exec(args);
            if (code !== 0) {
              throw new Error(`裁剪片段 ${i + 1} 失敗（錯誤碼 ${code}），請改用「完整重新編碼匯出」。`);
            }
            listLines.push(`file '${segOut}'`);
          }

          const listName = `concat_${uid}.txt`;
          await writeTemp(listName, new TextEncoder().encode(listLines.join('\n')));

          onProgress?.(78, '正在無損拼接所有片段...');
          const concatArgs = [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            listName,
            '-c',
            'copy',
            '-movflags',
            '+faststart',
            outName,
          ];
          onLog?.(`[指令] ffmpeg ${concatArgs.join(' ')}`);
          const code = await ff.exec(concatArgs);
          if (code !== 0) {
            throw new Error(`無損拼接失敗（可能因各片段編碼參數不同），請改用「完整重新編碼匯出」。`);
          }
        }

        const outBytes = await ff.readFile(outName);
        const blob = new Blob([outBytes.buffer], { type: 'video/mp4' });
        onProgress?.(100, '極速無損匯出完成！');
        return {
          blob,
          filename: `剪輯匯出_無損_${uid}.mp4`,
          mimeType: 'video/mp4',
        };
      }

      // ===== 模式 B：完整重新編碼匯出 =====
      const firstMedia = segments.length > 0 ? mediaMap.get(segments[0].mediaId) : null;
      const { width: outWidth, height: outHeight } = computeExportDimensions(
        aspectRatio,
        format,
        quality,
        firstMedia
      );

      // 偵測每支來源影片是否含音軌
      onProgress?.(10, '分析來源影片音軌資訊...');
      const hasAudioMap = new Map();
      for (const [mediaId, vName] of mediaFileNameMap.entries()) {
        const hasAud = await probeHasAudio(ff, vName);
        hasAudioMap.set(mediaId, hasAud);
        onLog?.(`[音軌] ${vName}: ${hasAud ? '包含音訊' : '無音訊（將自動補靜音）'}`);
      }

      // 準備音訊軌來源檔（排除靜音或無效片段）
      const activeAudioClips =
        format === 'gif'
          ? []
          : audioClips.filter((ac) => !ac.muted && (ac.volume ?? 1) > 0 && ac.trimEnd > ac.trimStart);

      const audioFileNameMap = new Map();
      let audSrcIdx = 0;
      for (const ac of activeAudioClips) {
        if (!audioFileNameMap.has(ac.mediaId)) {
          const media = mediaMap.get(ac.mediaId);
          if (!media || !media.file) continue;
          const ext = getFileExtension(media.file.name) || 'mp3';
          const aName = `src_a_${audSrcIdx}_${uid}.${ext}`;
          audSrcIdx += 1;
          onLog?.(`[音訊載入] ${media.name} → ${aName}`);
          const bytes = await fetchFile(media.file);
          await writeTemp(aName, bytes);
          audioFileNameMap.set(ac.mediaId, aName);
        }
      }

      // 準備文字字幕 PNG 透明圖層（100% 繁中與 Emoji 支援）
      const activeSubtitles = subtitles.filter(
        (sub) => (sub.text || '').trim().length > 0 && sub.endTime > sub.startTime
      );
      const subtitleFiles = [];
      if (activeSubtitles.length > 0) {
        onProgress?.(16, `正在渲染 ${activeSubtitles.length} 個繁體中文字幕圖層...`);
        for (let i = 0; i < activeSubtitles.length; i += 1) {
          const sub = activeSubtitles[i];
          const pngBytes = await renderSubtitleToPngBytes(sub, outWidth, outHeight);
          const sName = `sub_${i}_${uid}.png`;
          await writeTemp(sName, pngBytes);
          subtitleFiles.push({ sub, fileName: sName });
        }
      }

      // 建構 FFmpeg 輸入列表與索引
      // 重要：每個 segment 各自建立獨立 -ss / -t / -i 輸入，避免重複消費同一輸入串流造成同來源兩段合併內容錯亂
      const inputArgs = [];
      let nextInputIdx = 0;
      const segmentInputIdx = [];
      for (const seg of segments) {
        const vName = mediaFileNameMap.get(seg.mediaId);
        const rawDur = Math.max(0.05, seg.trimEnd - seg.trimStart);
        inputArgs.push(
          '-ss',
          seg.trimStart.toFixed(3),
          '-t',
          rawDur.toFixed(3),
          '-i',
          vName
        );
        segmentInputIdx.push(nextInputIdx);
        nextInputIdx += 1;
      }

      const audioInputIdxMap = new Map();
      for (const [mediaId, aName] of audioFileNameMap.entries()) {
        inputArgs.push('-i', aName);
        audioInputIdxMap.set(mediaId, nextInputIdx);
        nextInputIdx += 1;
      }

      const subInputItems = [];
      for (const item of subtitleFiles) {
        inputArgs.push('-i', item.fileName);
        subInputItems.push({ sub: item.sub, idx: nextInputIdx });
        nextInputIdx += 1;
      }

      // 建構 filter_complex
      const filterParts = [];
      const concatInputs = [];
      const targetFps = format === 'gif' ? 12 : 30;

      segments.forEach((seg, i) => {
        const vIdx = segmentInputIdx[i];
        const rawDur = Math.max(0.05, seg.trimEnd - seg.trimStart);
        const speed = seg.speed;

        const scaleFilter =
          fitMode === 'cover'
            ? [
                `scale=${outWidth}:${outHeight}:force_original_aspect_ratio=increase`,
                `crop=${outWidth}:${outHeight}`,
              ]
            : [
                `scale=${outWidth}:${outHeight}:force_original_aspect_ratio=decrease`,
                `pad=${outWidth}:${outHeight}:(ow-iw)/2:(oh-ih)/2:black`,
              ];

        const vChain = [
          `trim=duration=${rawDur.toFixed(3)}`,
          `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`,
          ...scaleFilter,
          'setsar=1',
          `fps=${targetFps}`,
        ];

        const brightness = clamp((seg.filters?.brightness ?? 0) / 100, -0.5, 0.5);
        const contrast = clamp(1 + (seg.filters?.contrast ?? 0) / 100, 0.5, 1.5);
        if (Math.abs(brightness) > 0.005 || Math.abs(contrast - 1) > 0.005) {
          vChain.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}`);
        }
        if (seg.filters?.grayscale) {
          vChain.push('hue=s=0');
        }
        vChain.push('format=yuv420p');

        const vLabel = `v${i}`;
        filterParts.push(`[${vIdx}:v]${vChain.join(',')}[${vLabel}]`);

        if (format !== 'gif') {
          const aLabel = `a${i}`;
          const hasAud = hasAudioMap.get(seg.mediaId);
          const vol = seg.muted ? 0 : clamp(seg.volume ?? 1, 0, 2);

          if (hasAud && vol > 0.001) {
            const aChain = [
              `atrim=duration=${rawDur.toFixed(3)}`,
              'asetpts=PTS-STARTPTS',
              buildAtempoChain(speed),
              `volume=${vol.toFixed(3)}`,
              'aresample=44100',
              'aformat=channel_layouts=stereo',
            ];
            filterParts.push(`[${vIdx}:a]${aChain.join(',')}[${aLabel}]`);
          } else {
            const effDur = seg.effectiveDuration.toFixed(3);
            filterParts.push(
              `anullsrc=r=44100:cl=stereo,atrim=0:${effDur},asetpts=PTS-STARTPTS[${aLabel}]`
            );
          }
          concatInputs.push(`[${vLabel}][${aLabel}]`);
        } else {
          concatInputs.push(`[${vLabel}]`);
        }
      });

      let currentVideoLabel = 'vbase';
      if (format === 'gif') {
        filterParts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=0[${currentVideoLabel}]`);
      } else {
        filterParts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=1[${currentVideoLabel}][abase]`);
      }

      // 疊加文字字幕
      subInputItems.forEach((item, idx) => {
        const start = Math.max(0, item.sub.startTime).toFixed(3);
        const end = Math.min(totalDuration + 0.05, item.sub.endTime).toFixed(3);
        const outLabel = `vsub${idx}`;
        filterParts.push(
          `[${currentVideoLabel}][${item.idx}:v]overlay=0:0:enable='between(t,${start},${end})'[${outLabel}]`
        );
        currentVideoLabel = outLabel;
      });

      // 處理最終視訊輸出與 GIF 調色盤
      if (format === 'gif') {
        filterParts.push(
          `[${currentVideoLabel}]split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse[vout]`
        );
        currentVideoLabel = 'vout';
      }

      // 混音：影片主音軌 + 外掛音訊軌
      let finalAudioLabel = 'abase';
      if (format !== 'gif') {
        const mixLabels = ['[abase]'];
        activeAudioClips.forEach((ac, idx) => {
          const aIdx = audioInputIdxMap.get(ac.mediaId);
          if (aIdx === undefined) return;
          const trimStart = ac.trimStart.toFixed(3);
          const trimEnd = ac.trimEnd.toFixed(3);
          const delayMs = Math.max(0, Math.round((ac.startTime ?? 0) * 1000));
          const vol = clamp(ac.volume ?? 1, 0, 2).toFixed(3);
          const label = `exta${idx}`;
          filterParts.push(
            `[${aIdx}:a]atrim=start=${trimStart}:end=${trimEnd},asetpts=PTS-STARTPTS,volume=${vol},aresample=44100,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs}[${label}]`
          );
          mixLabels.push(`[${label}]`);
        });

        if (mixLabels.length > 1) {
          filterParts.push(
            `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[aout]`
          );
          finalAudioLabel = 'aout';
        }
      }

      const filterComplex = filterParts.join(';');
      const ext = format === 'webm' ? 'webm' : format === 'gif' ? 'gif' : 'mp4';
      const outName = `export_${uid}.${ext}`;
      createdFiles.push(outName);

      onProgress?.(22, `正在重新編碼為 ${format.toUpperCase()} (${outWidth}×${outHeight})...`);
      activeProgressHandler = (p) => {
        onProgress?.(
          Math.round(22 + p * 75),
          `重新編碼 ${format.toUpperCase()} 中 (${Math.round(p * 100)}%)...`
        );
      };

      const buildArgs = (audioCodec = 'libopus') => {
        const base = ['-y', ...inputArgs, '-filter_complex', filterComplex, '-map', `[${currentVideoLabel}]`];
        if (format === 'mp4') {
          return [
            ...base,
            '-map',
            `[${finalAudioLabel}]`,
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-crf',
            quality === 'sd' ? '26' : '23',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            outName,
          ];
        }
        if (format === 'webm') {
          return [
            ...base,
            '-map',
            `[${finalAudioLabel}]`,
            '-c:v',
            'libvpx',
            '-deadline',
            'realtime',
            '-cpu-used',
            '8',
            '-crf',
            quality === 'sd' ? '34' : '30',
            '-b:v',
            quality === 'sd' ? '700k' : '1200k',
            '-c:a',
            audioCodec,
            '-b:a',
            '96k',
            outName,
          ];
        }
        // gif
        return [...base, '-loop', '0', outName];
      };

      let args = buildArgs('libopus');
      onLog?.(`[指令] ffmpeg ${args.join(' ')}`);
      let code = await ff.exec(args);

      // WebM 若 libopus 失敗自動嘗試 libvorbis
      if (code !== 0 && format === 'webm') {
        onLog?.('[提示] libopus 編碼失敗，改嘗試 libvorbis...');
        await safeDeleteFile(ff, outName);
        args = buildArgs('libvorbis');
        code = await ff.exec(args);
      }

      if (code !== 0) {
        throw new Error(`重新編碼失敗（錯誤碼 ${code}），請檢視下方日誌或嘗試降低畫質／縮短長度。`);
      }

      const outBytes = await ff.readFile(outName);
      const mimeType =
        format === 'webm' ? 'video/webm' : format === 'gif' ? 'image/gif' : 'video/mp4';
      const blob = new Blob([outBytes.buffer], { type: mimeType });
      onProgress?.(100, '匯出完成！');
      return {
        blob,
        filename: `剪輯匯出_${outWidth}x${outHeight}_${uid}.${ext}`,
        mimeType,
      };
    } finally {
      activeLogHandler = prevLog;
      activeProgressHandler = prevProg;
      for (const f of createdFiles) {
        await safeDeleteFile(ff, f);
      }
    }
  });
}
