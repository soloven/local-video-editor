const NATIVE_VIDEO_EXTS = new Set(['mp4', 'webm']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma']);
const VIDEO_EXTS = new Set([
  'mp4',
  'mov',
  'mkv',
  'avi',
  'wmv',
  'flv',
  'webm',
  'm4v',
  'ts',
  'mts',
  '3gp',
  'ogv',
  'mpg',
  'mpeg',
  'vob',
  'asf',
  'rmvb',
]);

export function getFileExtension(filename = '') {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

export function isNativelySupportedVideoExt(filename = '') {
  return NATIVE_VIDEO_EXTS.has(getFileExtension(filename));
}

export function isAudioFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('audio/')) return true;
  return AUDIO_EXTS.has(getFileExtension(file.name));
}

export function isVideoFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('video/')) return true;
  return VIDEO_EXTS.has(getFileExtension(file.name));
}

export function getBaseName(filename = 'video') {
  const dotIdx = filename.lastIndexOf('.');
  return dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
}

/**
 * 以離屏 <video> 偵測瀏覽器是否能原生解碼與播放，並擷取縮圖
 */
export function probeVideoInBrowser(blobUrl, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      video.src = '';
      video.load();
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, reason: 'timeout' });
    }, timeoutMs);

    const captureFrame = () => {
      try {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h) return '';
        const targetW = 160;
        const targetH = Math.max(90, Math.round((h / w) * targetW));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, targetW, targetH);
        return canvas.toDataURL('image/jpeg', 0.72);
      } catch {
        return '';
      }
    };

    video.onerror = () => {
      finish({ ok: false, reason: 'error' });
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      if (duration <= 0 || width <= 0 || height <= 0) {
        finish({ ok: false, reason: 'invalid_metadata' });
        return;
      }

      const seekTarget = duration > 0.8 ? 0.5 : 0;
      const handleReady = () => {
        const thumbnailUrl = captureFrame();
        finish({ ok: true, duration, width, height, thumbnailUrl });
      };

      if (seekTarget > 0) {
        video.onseeked = handleReady;
        try {
          video.currentTime = seekTarget;
        } catch {
          handleReady();
        }
      } else {
        if (video.readyState >= 2) {
          handleReady();
        } else {
          video.onloadeddata = handleReady;
        }
      }
    };

    video.src = blobUrl;
  });
}

/**
 * 以離屏 <audio> 取得音訊長度
 */
export function probeAudioInBrowser(blobUrl, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let settled = false;

    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
      audio.load();
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, reason: 'timeout' });
    }, timeoutMs);

    audio.onerror = () => finish({ ok: false, reason: 'error' });
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (duration <= 0) {
        finish({ ok: false, reason: 'invalid_duration' });
        return;
      }
      finish({ ok: true, duration });
    };

    audio.src = blobUrl;
  });
}

/**
 * 將繁體中文字幕繪製成透明 PNG Uint8Array（與匯出解析度完全一致）
 * 支援自動換行、多行文字、描邊、半透明背景膠囊與垂直位置
 */
export async function renderSubtitleToPngBytes(subtitle, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  const text = (subtitle.text || '').trim();
  if (!text) {
    return canvasToPngBytes(canvas);
  }

  // 以 720p 基準縮放字級，確保 480p/720p/GIF 皆比例一致
  const scaleFactor = Math.min(width, height) / 720;
  const rawFontSize = subtitle.fontSize || 34;
  const fontSize = Math.max(12, Math.round(rawFontSize * scaleFactor));
  const lineHeight = Math.round(fontSize * 1.32);
  const paddingX = Math.round(fontSize * 0.6);
  const paddingY = Math.round(fontSize * 0.28);
  const maxTextWidth = width * 0.86;

  ctx.font = `700 ${fontSize}px "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 依據字元寬度進行多行自動換行（相容中文無空白換行）
  const paragraphs = text.split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const testLine = current + ch;
      if (ctx.measureText(testLine).width > maxTextWidth && current.length > 0) {
        lines.push(current);
        current = ch;
      } else {
        current = testLine;
      }
    }
    if (current) lines.push(current);
  }

  const blockHeight = lines.length * lineHeight;
  let maxLineWidth = 0;
  for (const line of lines) {
    maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line).width);
  }

  let centerY;
  const margin = Math.round(height * 0.08);
  if (subtitle.position === 'top') {
    centerY = margin + blockHeight / 2;
  } else if (subtitle.position === 'center') {
    centerY = height / 2;
  } else {
    centerY = height - margin - blockHeight / 2;
  }

  // 半透明背景膠囊
  if (subtitle.bgEnabled !== false) {
    const bgW = maxLineWidth + paddingX * 2;
    const bgH = blockHeight + paddingY * 2;
    const bgX = (width - bgW) / 2;
    const bgY = centerY - bgH / 2;
    const radius = Math.min(Math.round(fontSize * 0.35), bgH / 2);

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    roundRectPath(ctx, bgX, bgY, bgW, bgH, radius);
    ctx.fill();
    ctx.restore();
  }

  // 文字描邊與填色
  const startY = centerY - blockHeight / 2 + lineHeight / 2;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.14));
  ctx.fillStyle = subtitle.color || '#ffffff';

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;
    if (subtitle.bgEnabled === false) {
      ctx.strokeText(line, width / 2, y);
    }
    ctx.fillText(line, width / 2, y);
  });

  return canvasToPngBytes(canvas);
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function canvasToPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('無法生成字幕圖層 PNG'));
        return;
      }
      const buffer = await blob.arrayBuffer();
      resolve(new Uint8Array(buffer));
    }, 'image/png');
  });
}
