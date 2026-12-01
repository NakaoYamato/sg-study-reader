'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MarkerColor, StudyHighlight } from '@/types/study';
import { SelectionAnchorRect } from './PdfViewer';
import { ArrowDownToLine, GripHorizontal, Sparkles, Trash2, X } from 'lucide-react';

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

function computeBasePosition(anchorRect: SelectionAnchorRect, popupWidth: number) {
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

  const estimatedHeight = 290;
  const spaceBelow = vh - anchorRect.bottom - margin;
  const top =
    spaceBelow >= 200
      ? anchorRect.bottom + 8
      : Math.max(margin, Math.min(vh - estimatedHeight - margin, anchorRect.top - estimatedHeight - 8));

  return { left: clampedLeft, top };
}

function isPointInsideSelection(clientX: number, clientY: number): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return false;
  }
  const rects = Array.from(selection.getRangeAt(0).getClientRects());
  const pad = 8;
  return rects.some(
    (r) =>
      clientX >= r.left - pad &&
      clientX <= r.right + pad &&
      clientY >= r.top - pad &&
      clientY <= r.bottom + pad
  );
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
  const popupRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 375, h: 667 }
  );
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originDx: number;
    originDy: number;
  } | null>(null);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ポップアップと選択中の文以外をクリック／タップしたら非表示にする
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (popupRef.current && target && popupRef.current.contains(target)) {
        return;
      }
      if (isPointInsideSelection(e.clientX, e.clientY)) {
        return;
      }
      onCloseRef.current();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const popupWidth = Math.min(340, Math.max(250, viewport.w - 24));
  const basePos = computeBasePosition(anchorRect, popupWidth);
  const left = Math.max(8, Math.min(viewport.w - popupWidth - 8, basePos.left + dragOffset.dx));
  const top = Math.max(8, Math.min(viewport.h - 120, basePos.top + dragOffset.dy));

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originDx: dragOffset.dx,
      originDy: dragOffset.dy,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    setDragOffset({
      dx: state.originDx + (e.clientX - state.startX),
      dy: state.originDy + (e.clientY - state.startY),
    });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
  };

  return (
    <div
      ref={popupRef}
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${popupWidth}px`,
      }}
      className="fixed z-40 max-h-[72vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl"
      role="dialog"
      aria-label="マーカー・メモ作成"
    >
      {/* タイトルを省いたコンパクトなドラッグハンドルバー */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        style={{ touchAction: 'none' }}
        className="flex cursor-grab items-center justify-between gap-2 pb-1.5 active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 text-slate-400">
          <GripHorizontal className="h-4 w-4" />
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            {pageNumber}p
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-7 min-w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="閉じる"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2">
        <input
          type="text"
          value={selectedText}
          onChange={(e) => onChangeSelectedText(e.target.value)}
          placeholder="対象テキスト・用語"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(['yellow', 'green', 'pink'] as MarkerColor[]).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => onChangeColor(color)}
                className={`h-7 w-7 rounded-full border-2 transition sm:h-6 sm:w-6 ${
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
            className="flex min-h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Sparkles className="h-3 w-3" />
            {isAiLoading ? '解説中...' : 'AI用語解説'}
          </button>
        </div>

        {aiExplanation && (
          <div className="space-y-1.5 rounded-xl border border-blue-100 bg-blue-50/70 p-2 text-xs leading-relaxed text-slate-800">
            <p className="whitespace-pre-wrap">{aiExplanation}</p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const nextMemo = memoInput.trim()
                    ? `${memoInput.trim()}\n\n${aiExplanation}`
                    : aiExplanation;
                  onChangeMemo(nextMemo);
                }}
                className="inline-flex min-h-7 items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
              >
                <ArrowDownToLine className="h-3 w-3" />
                メモ欄に反映
              </button>
            </div>
          </div>
        )}

        <textarea
          rows={2}
          value={memoInput}
          onChange={(e) => onChangeMemo(e.target.value)}
          placeholder="メモ（意味・要点）..."
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
        />

        <input
          type="url"
          value={urlInput}
          onChange={(e) => onChangeUrl(e.target.value)}
          placeholder="参考URL (https://...)"
          className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
        />

        <button
          type="button"
          onClick={onSave}
          className="min-h-9 w-full rounded-xl bg-slate-900 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
        >
          保存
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
  const detailRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (detailRef.current && target && detailRef.current.contains(target)) {
        return;
      }
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 375;
  const popupWidth = Math.min(340, Math.max(240, vw - 24));
  const pos = computeBasePosition(anchorRect, popupWidth);

  const badgeStyle =
    highlight.color === 'yellow'
      ? 'bg-amber-100 text-amber-900'
      : highlight.color === 'green'
        ? 'bg-emerald-100 text-emerald-900'
        : 'bg-rose-100 text-rose-900';

  return (
    <div
      ref={detailRef}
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
