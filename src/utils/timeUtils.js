export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function formatTime(seconds) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalTenths = Math.floor(safe * 10 + 1e-6);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mins = totalMinutes % 60;
  const hrs = Math.floor(totalMinutes / 60);

  const ss = String(secs).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}.${tenths}`;
  }
  return `${mm}:${ss}.${tenths}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * 計算影片時間軸各片段的起始、結束時間與總時長
 */
export function computeVideoTimeline(videoClips) {
  let cursor = 0;
  const segments = videoClips.map((clip) => {
    const speed = clamp(clip.speed ?? 1, 0.5, 2);
    const rawDuration = Math.max(0.1, (clip.trimEnd ?? 0) - (clip.trimStart ?? 0));
    const effectiveDuration = rawDuration / speed;
    const startTime = cursor;
    const endTime = cursor + effectiveDuration;
    cursor = endTime;
    return {
      ...clip,
      speed,
      rawDuration,
      effectiveDuration,
      startTime,
      endTime,
    };
  });

  return {
    segments,
    totalDuration: cursor,
  };
}

/**
 * 依據目前播放頭位置找到對應的影片片段與來源影片秒數
 */
export function findSegmentAtTime(segments, time) {
  if (!segments.length) return null;
  const safeTime = clamp(time, 0, segments[segments.length - 1].endTime);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const isLast = i === segments.length - 1;
    if (safeTime >= seg.startTime && (safeTime < seg.endTime || (isLast && safeTime <= seg.endTime))) {
      const offsetInClip = Math.max(0, safeTime - seg.startTime);
      const sourceTime = clamp(
        seg.trimStart + offsetInClip * seg.speed,
        seg.trimStart,
        seg.trimEnd
      );
      return { segment: seg, index: i, offsetInClip, sourceTime };
    }
  }
  return null;
}

/**
 * 將濾鏡設定轉為 CSS filter 字串（與 FFmpeg eq/hue 視覺一致）
 * brightness: -50 ~ 50
 * contrast: -50 ~ 50
 * grayscale: boolean
 */
export function buildCssFilter(filters) {
  if (!filters) return 'none';
  const brightnessVal = 1 + clamp(filters.brightness ?? 0, -50, 50) / 100;
  const contrastVal = 1 + clamp(filters.contrast ?? 0, -50, 50) / 100;
  const parts = [];
  if (Math.abs(brightnessVal - 1) > 0.001) {
    parts.push(`brightness(${brightnessVal.toFixed(2)})`);
  }
  if (Math.abs(contrastVal - 1) > 0.001) {
    parts.push(`contrast(${contrastVal.toFixed(2)})`);
  }
  if (filters.grayscale) {
    parts.push('grayscale(1)');
  }
  return parts.length ? parts.join(' ') : 'none';
}

export function hasCustomFilters(filters) {
  if (!filters) return false;
  return (
    Math.abs(filters.brightness ?? 0) > 0.1 ||
    Math.abs(filters.contrast ?? 0) > 0.1 ||
    Boolean(filters.grayscale)
  );
}

/**
 * 將單一片段依照時間軸區間 [tStart, tEnd] 切出新片段
 */
function sliceSegmentToClip(seg, tStart, tEnd) {
  const s = clamp(tStart, seg.startTime, seg.endTime);
  const e = clamp(tEnd, seg.startTime, seg.endTime);
  if (e - s < 0.05) return null;

  const speed = clamp(seg.speed ?? 1, 0.5, 2);
  const newTrimStart = clamp(
    seg.trimStart + (s - seg.startTime) * speed,
    seg.trimStart,
    seg.trimEnd
  );
  const newTrimEnd = clamp(
    seg.trimStart + (e - seg.startTime) * speed,
    seg.trimStart,
    seg.trimEnd
  );
  if (newTrimEnd - newTrimStart < 0.05) return null;

  return {
    id: generateId('vclip'),
    mediaId: seg.mediaId,
    name: seg.name,
    sourceDuration: seg.sourceDuration,
    trimStart: newTrimStart,
    trimEnd: newTrimEnd,
    speed,
    volume: seg.volume,
    muted: seg.muted,
    filters: { ...(seg.filters || { brightness: 0, contrast: 0, grayscale: false }) },
  };
}

/**
 * 只保留落在 [rangeStart, rangeEnd] 內的影片片段
 */
export function keepRangeClips(segments, rangeStart, rangeEnd) {
  const result = [];
  for (const seg of segments) {
    if (seg.endTime <= rangeStart || seg.startTime >= rangeEnd) continue;
    const clipped = sliceSegmentToClip(seg, Math.max(seg.startTime, rangeStart), Math.min(seg.endTime, rangeEnd));
    if (clipped) result.push(clipped);
  }
  return result;
}

/**
 * 刪除落在 [rangeStart, rangeEnd] 內的影片片段，前後自動接起
 */
export function deleteRangeClips(segments, rangeStart, rangeEnd) {
  const result = [];
  for (const seg of segments) {
    if (seg.endTime <= rangeStart || seg.startTime >= rangeEnd) {
      const intact = sliceSegmentToClip(seg, seg.startTime, seg.endTime);
      if (intact) result.push(intact);
      continue;
    }
    if (seg.startTime < rangeStart) {
      const left = sliceSegmentToClip(seg, seg.startTime, rangeStart);
      if (left) result.push(left);
    }
    if (seg.endTime > rangeEnd) {
      const right = sliceSegmentToClip(seg, rangeEnd, seg.endTime);
      if (right) result.push(right);
    }
  }
  return result;
}

/**
 * 在 rangeStart 與 rangeEnd 兩處分割，切出選取區間
 */
export function splitRangeClips(segments, rangeStart, rangeEnd) {
  const result = [];
  for (const seg of segments) {
    const cuts = [seg.startTime];
    if (rangeStart > seg.startTime + 0.08 && rangeStart < seg.endTime - 0.08) {
      cuts.push(rangeStart);
    }
    if (rangeEnd > seg.startTime + 0.08 && rangeEnd < seg.endTime - 0.08) {
      cuts.push(rangeEnd);
    }
    cuts.push(seg.endTime);

    for (let i = 0; i < cuts.length - 1; i += 1) {
      const piece = sliceSegmentToClip(seg, cuts[i], cuts[i + 1]);
      if (piece) result.push(piece);
    }
  }
  return result;
}
