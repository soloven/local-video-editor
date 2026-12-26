import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

export default function TranscodeToast({ state }) {
  if (!state || !state.active) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-amber-500/40 bg-zinc-900/95 backdrop-blur-md shadow-2xl p-4 space-y-2.5">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
          <Loader2 className="w-5 h-5 text-amber-400 animate-spin" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-200 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{state.title || '正在自動轉換為相容 MP4'}</span>
          </p>
          <p className="text-xs text-zinc-300 truncate mt-0.5" title={state.fileName}>
            {state.fileName}
          </p>
          {state.reason && (
            <p className="text-[11px] text-zinc-400 mt-1">{state.reason}</p>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-zinc-400 truncate pr-2">{state.message}</span>
          <span className="font-mono text-amber-300 font-semibold shrink-0">
            {Math.round(state.progress)}%
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-500 to-yellow-400 transition-all duration-200"
            style={{ width: `${Math.min(100, Math.max(4, state.progress))}%` }}
          />
        </div>
      </div>
    </div>
  );
}
