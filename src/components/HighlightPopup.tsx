'use client';

import React, { useEffect, useState } from 'react';
import { MarkerColor, StudyHighlight } from '@/types/study';
import { SelectionAnchorRect } from './PdfViewer';
import { Sparkles, StickyNote, Trash2, X } from 'lucide-react';

type HighlightPopupProps = {
  anchorRect: SelectionAnchorRect;
  pageNumber: number;
  selectedText: string;
  selectedColor: MarkerColor;
  memoInput: string;
  urlInput: string;
  aiExplanation: string;
  isAiLoading: boolean;
  onChangeSelectedText: (val: string) => void;
  onChangeColor: (color: MarkerColor) => void;
  onChangeMemo: (val: string) => void;
  onChangeUrl: (val: string) => void;
  onAskAiTerm: () => void;
  onSave: () => void;
  onClose: () => void;
};

function computePopupPosition(anchorRect: SelectionAnchorRect, popupWidth: number) {
  if (typeof window === 'undefined') {
    return { left: 12, top: 80 };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  const clampedLeft = Math.max(
    margin,
    Math.min(vw - popupWidth - margin, anchorRect.left)
  );

  // 下側に十分なスペースがあれば選択箇所のすぐ下、なければ上側または画面内に収める
  const estimatedHeight = 360;
  const spaceBelow = vh - anchorRect.bottom - margin;
  const top =
    spaceBelow >= 220
      ? anchorRect.bottom + 8
      : Math.max(margin, Math.min(vh - estimatedHeight - margin, anchorRect.top - estimatedHeight - 8));

  return { left: clampedLeft, top };
}

export const HighlightPopup: React.FC<HighlightPopupProps> = ({
  anchorRect,
  pageNumber,
  selectedText,
  selectedColor,
  memoInput,
  urlInput,
  aiExplanation,
  isAiLoading,
  onChangeSelectedText,
  onChangeColor,
  onChangeMemo,
  onChangeUrl,
  onAskAiTerm,
  onSave,
  onClose,
}) => {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 375
  );

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const popupWidth = Math.min(360, Math.max(260, viewportWidth - 24));
  const pos = computePopupPosition(anchorRect, popupWidth);

  return (
    <div
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        width: `${popupWidth}px`,
      }}
      className="fixed z-40 max-h-[75vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl"
      role="dialog"
      aria-label="マーカー・メモ＆AI用語解説"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <StickyNote className="h-4 w-4 text-amber-500" />
          マーカー・メモ＆AI用語解説
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
            {pageNumber}p
          </span>
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-8 min-w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="閉じる"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 space-y-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-600">
            対象テキスト・用語
          </label>
          <input
            type="text"
            value={selectedText}
            onChange={(e) => onChangeSelectedText(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {(['yellow', 'green', 'pink'] as MarkerColor[]).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => onChangeColor(color)}
                className={`h-8 w-8 rounded-full border-2 transition sm:h-6 sm:w-6 ${
                  color === 'yellow'
                    ? 'bg-amber-200'
                    : color === 'green'
                      ? 'bg-emerald-200'
                      : 'bg-rose-200'
                } ${selectedColor === color ? 'scale-110 border-slate-900' : 'border-transparent'}`}
                aria-label={`${color}マーカー`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={onAskAiTerm}
            disabled={isAiLoading}
            className="flex min-h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:min-h-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isAiLoading ? '解説取得中...' : 'AIに用語解説を聞く'}
          </button>
        </div>

        {aiExplanation && (
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-2.5 text-xs leading-relaxed text-slate-800">
            <p className="mb-1 font-semibold text-blue-800">AI用語解説</p>
            {aiExplanation}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-medium text-slate-600">メモ（意味・要点）</label>
          <textarea
            rows={2}
            value={memoInput}
            onChange={(e) => onChangeMemo(e.target.value)}
            placeholder="自分の言葉でメモやポイントを記入..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-xs"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600">解説・参考URL</label>
          <input
            type="url"
            value={urlInput}
            onChange={(e) => onChangeUrl(e.target.value)}
            placeholder="https://..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-xs"
          />
        </div>

        <button
          type="button"
          onClick={onSave}
          className="min-h-10 w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          マーカーとメモを保存
        </button>
      </div>
    </div>
  );
};

type HighlightDetailPopoverProps = {
  highlight: StudyHighlight;
  anchorRect: SelectionAnchorRect;
  onDelete: (id: string) => void;
  onClose: () => void;
};

export const HighlightDetailPopover: React.FC<HighlightDetailPopoverProps> = ({
  highlight,
  anchorRect,
  onDelete,
  onClose,
}) => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 375;
  const popupWidth = Math.min(340, Math.max(240, vw - 24));
  const pos = computePopupPosition(anchorRect, popupWidth);

  const badgeStyle =
    highlight.color === 'yellow'
      ? 'bg-amber-100 text-amber-900'
      : highlight.color === 'green'
        ? 'bg-emerald-100 text-emerald-900'
        : 'bg-rose-100 text-rose-900';

  return (
    <div
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        width: `${popupWidth}px`,
      }}
      className="fixed z-40 max-h-[65vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xl"
      role="dialog"
      aria-label="保存済みマーカー詳細"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <span className={`min-w-0 break-words rounded px-2 py-0.5 font-semibold ${badgeStyle}`}>
          {highlight.selectedText}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="閉じる"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 space-y-2 text-slate-700">
        {highlight.memo && (
          <p className="whitespace-pre-wrap break-words leading-relaxed">
            <span className="font-semibold text-slate-800">メモ：</span>
            {highlight.memo}
          </p>
        )}

        {highlight.aiExplanation && (
          <p className="rounded-lg bg-blue-50 p-2 leading-relaxed text-slate-800">
            <span className="font-semibold text-blue-900">AI解説：</span>
            {highlight.aiExplanation}
          </p>
        )}

        {highlight.referenceUrl && (
          <div>
            <span className="font-semibold text-slate-800">参考URL：</span>
            <a
              href={highlight.referenceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block break-all text-blue-600 underline"
            >
              {highlight.referenceUrl}
            </a>
          </div>
        )}

        {!highlight.memo && !highlight.aiExplanation && !highlight.referenceUrl && (
          <p className="text-slate-400">メモ・参考URLはまだ登録されていません。</p>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={() => {
              onDelete(highlight.id);
              onClose();
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            削除
          </button>
        </div>
      </div>
    </div>
  );
};
