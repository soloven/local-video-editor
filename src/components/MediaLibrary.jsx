import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  Plus,
  Film,
  Music,
  Sparkles,
  Trash2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { formatTime, formatBytes } from '../utils/timeUtils.js';

export default function MediaLibrary({
  mediaItems,
  onFilesAdded,
  onAddToTimeline,
  onDeleteMedia,
  onGenerateSample,
  isGeneratingSample,
  ffmpegReady,
}) {
  const fileInputRef = useRef(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesAdded(Array.from(e.dataTransfer.files));
    }
  };

  const handleDragStart = (e, item) => {
    e.dataTransfer.setData('application/x-editor-media-id', item.id);
    e.dataTransfer.setData('application/x-editor-media-kind', item.kind);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside className="w-72 shrink-0 border-r border-zinc-800 bg-zinc-900/70 flex flex-col min-h-0">
      {/* 標題 */}
      <div className="px-3.5 py-3 border-b border-zinc-800 flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
          素材清單 ({mediaItems.length})
        </span>
        <button
          type="button"
          onClick={onGenerateSample}
          disabled={!ffmpegReady || isGeneratingSample}
          className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border transition-colors ${
            ffmpegReady && !isGeneratingSample
              ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25 cursor-pointer'
              : 'border-zinc-700 bg-zinc-800/50 text-zinc-500 cursor-not-allowed'
          }`}
          title="使用 FFmpeg 在瀏覽器內直接生成 6 秒測試影片"
        >
          {isGeneratingSample ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
          <span>範例影片</span>
        </button>
      </div>

      {/* 上傳拖放區 */}
      <div className="p-3 border-b border-zinc-800/80">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
            isDragOver
              ? 'border-indigo-400 bg-indigo-500/15 scale-[0.99]'
              : 'border-zinc-700 bg-zinc-950/60 hover:border-indigo-500/60 hover:bg-zinc-900'
          }`}
        >
          <UploadCloud
            className={`w-7 h-7 mx-auto mb-1.5 ${
              isDragOver ? 'text-indigo-400' : 'text-zinc-400'
            }`}
          />
          <p className="text-xs font-medium text-zinc-200">
            拖曳或點擊上傳影片／音訊
          </p>
          <p className="text-[10px] text-zinc-500 mt-1 leading-relaxed">
            支援 MP4、MOV、MKV、AVI、WMV、FLV、WebM、MP3、WAV 等全格式
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,audio/*,.mkv,.flv,.wmv,.avi,.mov,.ts,.m4v,.mp3,.wav,.m4a,.aac,.ogg,.flac"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onFilesAdded(Array.from(e.target.files));
                e.target.value = '';
              }
            }}
          />
        </div>
      </div>

      {/* 素材列表 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
        {mediaItems.length === 0 ? (
          <div className="text-center py-8 px-3 text-zinc-500 text-xs leading-relaxed">
            尚未匯入任何素材。
            <br />
            可拖入影片檔，或點擊上方「範例影片」立即體驗完整剪輯流程。
          </div>
        ) : (
          mediaItems.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => handleDragStart(e, item)}
              className="group rounded-lg border border-zinc-800 bg-zinc-950/80 hover:border-zinc-600 transition-colors p-2 flex flex-col gap-2 cursor-grab active:cursor-grabbing"
            >
              <div className="flex gap-2.5 min-w-0">
                {/* 縮圖 */}
                <div className="w-16 h-12 rounded bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center relative">
                  {item.kind === 'audio' ? (
                    <Music className="w-5 h-5 text-emerald-400" />
                  ) : item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <Film className="w-5 h-5 text-indigo-400" />
                  )}
                  <span className="absolute bottom-0.5 right-0.5 bg-black/75 text-[9px] font-mono text-zinc-100 px-1 rounded">
                    {formatTime(item.duration)}
                  </span>
                </div>

                {/* 資訊 */}
                <div className="min-w-0 flex-1">
                  <p
                    className="text-xs font-medium text-zinc-200 truncate"
                    title={item.name}
                  >
                    {item.name}
                  </p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">
                    {item.kind === 'video'
                      ? `${item.width}×${item.height} · ${formatBytes(item.size)}`
                      : `音訊 · ${formatBytes(item.size)}`}
                  </p>
                  {item.transcoded && (
                    <span className="inline-flex items-center gap-1 mt-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <RefreshCw className="w-2.5 h-2.5" />
                      {item.remuxed ? '已快速轉封裝 MP4' : '已自動轉碼相容'}
                    </span>
                  )}
                </div>
              </div>

              {/* 操作按鈕 */}
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddToTimeline(item)}
                  className="flex-1 inline-flex items-center justify-center gap-1 text-[11px] py-1 px-2 rounded bg-zinc-800 hover:bg-indigo-600 text-zinc-200 hover:text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>加入時間軸</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMedia(item.id)}
                  className="p-1 rounded bg-zinc-800/70 hover:bg-rose-600/80 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  title="移除此素材（也會移除時間軸上的關聯片段）"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
