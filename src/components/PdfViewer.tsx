'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
  TextLayer,
} from 'pdfjs-dist';
import 'pdfjs-dist/web/pdf_viewer.css';
import {
  FileUp,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileText,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { MarkerColor, StudyHighlight } from '@/types/study';

export type PdfViewMode = 'single' | 'spread';
export type SpreadOffset = 0 | 1;

export type SelectionAnchorRect = {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
};

export type PdfTextSelection = {
  text: string;
  pageNumber: number;
  rect: SelectionAnchorRect;
};

type RelativeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type HighlightOverlay = {
  highlight: StudyHighlight;
  rects: RelativeRect[];
  badgePos: { left: number; top: number };
};

type PdfViewerProps = {
  pdfData: ArrayBuffer | null;
  pdfName: string;
  currentPage: number;
  totalPages: number;
  viewMode: PdfViewMode;
  spreadOffset: SpreadOffset;
  highlights: StudyHighlight[];
  onDocumentLoad: (totalPages: number) => void;
  onChangeViewMode: (mode: PdfViewMode) => void;
  onToggleSpreadOffset: () => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
  onSelectText?: (selection: PdfTextSelection) => void;
  onSelectionStateChange?: (isSelecting: boolean) => void;
  onClickHighlight?: (highlight: StudyHighlight, rect: SelectionAnchorRect) => void;
  onSelectFile?: (file: File) => void;
};

const UNDERLINE_COLOR_MAP: Record<MarkerColor, string> = {
  yellow: '#eab308',
  green: '#10b981',
  pink: '#f43f5e',
};

const BADGE_STYLE_MAP: Record<MarkerColor, string> = {
  yellow: 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200',
  green: 'border-emerald-400 bg-emerald-100 text-emerald-900 hover:bg-emerald-200',
  pink: 'border-rose-400 bg-rose-100 text-rose-900 hover:bg-rose-200',
};

export function getDisplayedPages(
  currentPage: number,
  totalPages: number,
  viewMode: PdfViewMode,
  spreadOffset: SpreadOffset
): number[] {
  const safeTotal = Math.max(1, totalPages);
  const clamped = Math.max(1, Math.min(safeTotal, currentPage));
  if (viewMode === 'single') {
    return [clamped];
  }

  // spreadOffset === 1 のときは1ページ目を表紙として単独表示し、以降 (2,3), (4,5)... にする
  if (spreadOffset === 1 && clamped === 1) {
    return [1];
  }

  const pairStart =
    spreadOffset === 0
      ? clamped % 2 === 1
        ? clamped
        : clamped - 1
      : clamped % 2 === 0
        ? clamped
        : clamped - 1;

  const safeStart = Math.max(1, pairStart);
  const second = safeStart + 1 <= safeTotal ? safeStart + 1 : null;
  return second ? [safeStart, second] : [safeStart];
}

function toAnchorRect(domRect: DOMRect): SelectionAnchorRect {
  return {
    top: domRect.top,
    left: domRect.left,
    bottom: domRect.bottom,
    right: domRect.right,
    width: domRect.width,
    height: domRect.height,
  };
}

/**
 * textLayer内のTextノード列から空白を除去した文字位置マップを作成し、
 * 保存済みハイライトの文・単語に対応するRangeの描画矩形を求める
 */
function computeHighlightOverlays(
  textLayerEl: HTMLElement,
  wrapperEl: HTMLElement,
  pageHighlights: StudyHighlight[]
): HighlightOverlay[] {
  if (pageHighlights.length === 0) return [];

  const walker = document.createTreeWalker(textLayerEl, NodeFilter.SHOW_TEXT);
  const charRefs: Array<{ node: Text; offset: number }> = [];
  let normalizedText = '';

  let currentNode = walker.nextNode();
  while (currentNode) {
    const textNode = currentNode as Text;
    const value = textNode.nodeValue ?? '';
    for (let i = 0; i < value.length; i += 1) {
      const ch = value[i];
      if (!/\s/.test(ch)) {
        charRefs.push({ node: textNode, offset: i });
        normalizedText += ch;
      }
    }
    currentNode = walker.nextNode();
  }

  if (charRefs.length === 0) return [];

  const wrapperRect = wrapperEl.getBoundingClientRect();
  const wrapperWidth = wrapperEl.clientWidth;
  const overlays: HighlightOverlay[] = [];

  for (const highlight of pageHighlights) {
    const query = highlight.selectedText.replace(/\s+/g, '');
    if (!query) continue;

    const startIndex = normalizedText.indexOf(query);
    if (startIndex === -1) continue;

    const endIndex = startIndex + query.length - 1;
    const startRef = charRefs[startIndex];
    const endRef = charRefs[endIndex];
    if (!startRef || !endRef) continue;

    const range = document.createRange();
    try {
      range.setStart(startRef.node, startRef.offset);
      range.setEnd(endRef.node, endRef.offset + 1);
    } catch {
      continue;
    }

    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 0.5 && r.height > 0.5
    );
    if (clientRects.length === 0) continue;

    const rects: RelativeRect[] = clientRects.map((r) => ({
      left: r.left - wrapperRect.left,
      top: r.top - wrapperRect.top,
      width: r.width,
      height: r.height,
    }));

    const lastRect = rects[rects.length - 1];
    const badgeLeft = Math.max(0, Math.min(wrapperWidth - 28, lastRect.left + lastRect.width + 2));
    const badgeTop = Math.max(0, lastRect.top + lastRect.height - 10);

    overlays.push({
      highlight,
      rects,
      badgePos: { left: badgeLeft, top: badgeTop },
    });
  }

  return overlays;
}

type PdfPageCanvasProps = {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  zoom: number;
  pageHighlights: StudyHighlight[];
  onRenderingChange: (pageNumber: number, rendering: boolean) => void;
  onRenderError: (message: string) => void;
  onMouseSelectionStart: (e: React.MouseEvent<HTMLDivElement>) => void;
  onTouchSelectionStart: () => void;
  onTouchSelectionEnd: () => void;
  onRegisterTextLayer: (pageNumber: number, el: HTMLDivElement | null) => void;
  onClickHighlight?: (highlight: StudyHighlight, rect: SelectionAnchorRect) => void;
};

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  targetWidth,
  zoom,
  pageHighlights,
  onRenderingChange,
  onRenderError,
  onMouseSelectionStart,
  onTouchSelectionStart,
  onTouchSelectionEnd,
  onRegisterTextLayer,
  onClickHighlight,
}) => {
  const pageWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [textLayerVersion, setTextLayerVersion] = useState<number>(0);
  const [highlightOverlays, setHighlightOverlays] = useState<HighlightOverlay[]>([]);

  const setTextLayerNode = useCallback(
    (el: HTMLDivElement | null) => {
      textLayerRef.current = el;
      onRegisterTextLayer(pageNumber, el);
    },
    [onRegisterTextLayer, pageNumber]
  );

  useEffect(() => {
    if (targetWidth <= 0) return;
    const canvas = canvasRef.current;
    const textLayerContainer = textLayerRef.current;
    if (!canvas || !textLayerContainer) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayer: TextLayer | null = null;

    const renderPage = async () => {
      onRenderingChange(pageNumber, true);
      onRenderError('');
      try {
        const pdfjsLib = await import('pdfjs-dist');
        const safePageNumber = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
        const page = await pdfDoc.getPage(safePageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = targetWidth / baseViewport.width;
        const scale = Math.max(0.3, fitScale * zoom);
        const viewport = page.getViewport({ scale });

        const outputScale = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform =
          outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

        renderTask = page.render({
          canvas,
          viewport,
          transform,
        });

        await renderTask.promise;
        if (cancelled) return;

        textLayerContainer.innerHTML = '';
        textLayerContainer.style.setProperty('--scale-factor', String(scale));
        textLayerContainer.style.setProperty('--user-unit', '1');
        textLayerContainer.style.setProperty('--total-scale-factor', String(scale));
        textLayerContainer.style.setProperty('--scale-round-x', '1px');
        textLayerContainer.style.setProperty('--scale-round-y', '1px');
        pdfjsLib.setLayerDimensions(textLayerContainer, viewport);

        textLayer = new pdfjsLib.TextLayer({
          textContentSource: page.streamTextContent(),
          container: textLayerContainer,
          viewport,
        });

        await textLayer.render();
        if (!cancelled) {
          setTextLayerVersion((v) => v + 1);
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'RenderingCancelledException' || name === 'AbortException') {
          return;
        }
        const message = err instanceof Error ? err.message : 'ページの描画に失敗しました。';
        onRenderError(message);
      } finally {
        if (!cancelled) {
          onRenderingChange(pageNumber, false);
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [pdfDoc, pageNumber, targetWidth, zoom, onRenderingChange, onRenderError]);

  useEffect(() => {
    const textLayerEl = textLayerRef.current;
    const wrapperEl = pageWrapperRef.current;
    if (!textLayerEl || !wrapperEl || textLayerVersion === 0) {
      return;
    }
    const nextOverlays = computeHighlightOverlays(textLayerEl, wrapperEl, pageHighlights);
    setHighlightOverlays(nextOverlays);
  }, [pageHighlights, textLayerVersion]);

  return (
    <div
      ref={pageWrapperRef}
      className="relative shrink-0 bg-white shadow-sm"
      onMouseDown={onMouseSelectionStart}
      onTouchStart={onTouchSelectionStart}
      onTouchEnd={onTouchSelectionEnd}
    >
      <canvas ref={canvasRef} className="block" />
      <div
        ref={setTextLayerNode}
        data-pdf-text-layer="true"
        className="textLayer select-text"
        style={{ WebkitUserSelect: 'text', userSelect: 'text' }}
      />

      {/* 保存済みマーカーの下線と[...]バッジ */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-visible">
        {highlightOverlays.map(({ highlight, rects, badgePos }) => (
          <React.Fragment key={highlight.id}>
            {rects.map((r, idx) => (
              <div
                key={`${highlight.id}-${idx}`}
                style={{
                  left: `${r.left}px`,
                  top: `${r.top}px`,
                  width: `${r.width}px`,
                  height: `${r.height}px`,
                  borderBottom: `2.5px solid ${UNDERLINE_COLOR_MAP[highlight.color]}`,
                }}
                className="pointer-events-none absolute"
              />
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClickHighlight?.(highlight, toAnchorRect(e.currentTarget.getBoundingClientRect()));
              }}
              style={{
                left: `${badgePos.left}px`,
                top: `${badgePos.top}px`,
              }}
              className={`pointer-events-auto absolute rounded border px-1 py-0 text-[10px] font-bold leading-tight shadow-sm transition ${BADGE_STYLE_MAP[highlight.color]}`}
              title="マーカー・メモを表示"
              aria-label={`マーカー「${highlight.selectedText}」の詳細を開く`}
            >
              [...]
            </button>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfData,
  pdfName,
  currentPage,
  totalPages,
  viewMode,
  spreadOffset,
  highlights,
  onDocumentLoad,
  onChangeViewMode,
  onToggleSpreadOffset,
  onPrevPage,
  onNextPage,
  onSelectText,
  onSelectionStateChange,
  onClickHighlight,
  onSelectFile,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textLayerRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [renderingPages, setRenderingPages] = useState<Record<number, boolean>>({});
  const [errorMessage, setErrorMessage] = useState<string>('');
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const onDocumentLoadRef = useRef(onDocumentLoad);
  useEffect(() => {
    onDocumentLoadRef.current = onDocumentLoad;
  }, [onDocumentLoad]);

  const onSelectTextRef = useRef(onSelectText);
  useEffect(() => {
    onSelectTextRef.current = onSelectText;
  }, [onSelectText]);

  const onSelectionStateChangeRef = useRef(onSelectionStateChange);
  useEffect(() => {
    onSelectionStateChangeRef.current = onSelectionStateChange;
  }, [onSelectionStateChange]);

  const isMouseSelectingRef = useRef<boolean>(false);
  const lastInputTypeRef = useRef<'mouse' | 'touch'>('mouse');
  const touchSelectionTimerRef = useRef<number | undefined>(undefined);

  const handleRegisterTextLayer = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      textLayerRefsMap.current.set(pageNumber, el);
    } else {
      textLayerRefsMap.current.delete(pageNumber);
    }
  }, []);

  const handleRenderingChange = useCallback((pageNumber: number, rendering: boolean) => {
    setRenderingPages((prev) => {
      if (prev[pageNumber] === rendering) return prev;
      return { ...prev, [pageNumber]: rendering };
    });
  }, []);

  // 全画面表示中のESCキー解除と背面スクロールロック
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // コンテナ幅の変化を監視してレスポンシブにフィットさせる
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextWidth = Math.max(0, el.clientWidth - 16);
      setContainerWidth(nextWidth);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pdfData, isFullscreen]);

  const activePdfDoc = pdfData ? pdfDoc : null;
  const activeError = pdfData ? errorMessage : '';

  // PDFバイナリ(ArrayBuffer)からPDFDocumentProxyを読み込む
  useEffect(() => {
    if (!pdfData) {
      return;
    }

    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    const loadDocument = async () => {
      setIsLoadingDoc(true);
      setErrorMessage('');
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(pdfData.slice(0)),
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        setPdfDoc(doc);
        onDocumentLoadRef.current(doc.numPages);
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : 'PDFの読み込みに失敗しました。';
          setErrorMessage(message);
          setPdfDoc(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDoc(false);
        }
      }
    };

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [pdfData]);

  const displayedPages = useMemo(
    () => getDisplayedPages(currentPage, activePdfDoc?.numPages ?? totalPages, viewMode, spreadOffset),
    [currentPage, activePdfDoc?.numPages, totalPages, viewMode, spreadOffset]
  );

  const pageTargetWidth = useMemo(() => {
    if (containerWidth <= 0) return 0;
    if (viewMode === 'spread' && displayedPages.length === 2) {
      return Math.max(120, Math.floor((containerWidth - 8) / 2));
    }
    return containerWidth;
  }, [containerWidth, viewMode, displayedPages.length]);

  const captureSelection = useCallback(() => {
    const callback = onSelectTextRef.current;
    if (!callback) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

    const selected = selection.toString().replace(/\s+/g, ' ').trim();
    if (!selected) return;

    const anchorNode = selection.anchorNode;
    const focusNode = selection.focusNode;

    let matchedPage: number | null = null;
    for (const [pageNum, layerEl] of textLayerRefsMap.current.entries()) {
      if (
        (anchorNode && layerEl.contains(anchorNode)) ||
        (focusNode && layerEl.contains(focusNode))
      ) {
        matchedPage = pageNum;
        break;
      }
    }

    if (matchedPage === null) return;

    const range = selection.getRangeAt(0);
    const domRect = range.getBoundingClientRect();
    callback({
      text: selected,
      pageNumber: matchedPage,
      rect: toAnchorRect(domRect),
    });
  }, []);

  const handleMouseSelectionStart = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    lastInputTypeRef.current = 'mouse';
    isMouseSelectingRef.current = true;
    onSelectionStateChangeRef.current?.(true);
  }, []);

  const handleTouchSelectionStart = useCallback(() => {
    lastInputTypeRef.current = 'touch';
    if (touchSelectionTimerRef.current !== undefined) {
      window.clearTimeout(touchSelectionTimerRef.current);
      touchSelectionTimerRef.current = undefined;
    }
    onSelectionStateChangeRef.current?.(true);
  }, []);

  const handleTouchSelectionEnd = useCallback(() => {
    if (touchSelectionTimerRef.current !== undefined) {
      window.clearTimeout(touchSelectionTimerRef.current);
    }
    touchSelectionTimerRef.current = window.setTimeout(() => {
      touchSelectionTimerRef.current = undefined;
      onSelectionStateChangeRef.current?.(false);
      captureSelection();
    }, 90);
  }, [captureSelection]);

  // 左クリック長押し選択のリリース時、即座にポップアップを表示する
  useEffect(() => {
    if (!pdfData) return;

    const handleWindowMouseUp = (e: MouseEvent) => {
      if (e.button !== 0 || !isMouseSelectingRef.current) return;
      isMouseSelectingRef.current = false;
      onSelectionStateChangeRef.current?.(false);
      window.requestAnimationFrame(() => {
        captureSelection();
      });
    };

    const handleSelectionChange = () => {
      // マウス操作時はwindow mouseupで確定するためselectionchangeでは隠さない
      if (lastInputTypeRef.current === 'mouse') return;

      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;

      const anchorNode = selection.anchorNode;
      const focusNode = selection.focusNode;
      let isInsideAnyLayer = false;
      for (const layerEl of textLayerRefsMap.current.values()) {
        if (
          (anchorNode && layerEl.contains(anchorNode)) ||
          (focusNode && layerEl.contains(focusNode))
        ) {
          isInsideAnyLayer = true;
          break;
        }
      }
      if (!isInsideAnyLayer) return;

      onSelectionStateChangeRef.current?.(true);
      if (touchSelectionTimerRef.current !== undefined) {
        window.clearTimeout(touchSelectionTimerRef.current);
      }
      touchSelectionTimerRef.current = window.setTimeout(() => {
        touchSelectionTimerRef.current = undefined;
        onSelectionStateChangeRef.current?.(false);
        captureSelection();
      }, 180);
    };

    window.addEventListener('mouseup', handleWindowMouseUp);
    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      window.removeEventListener('mouseup', handleWindowMouseUp);
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (touchSelectionTimerRef.current !== undefined) {
        window.clearTimeout(touchSelectionTimerRef.current);
      }
    };
  }, [pdfData, captureSelection]);

  const isRenderingAnyPage = displayedPages.some((p) => renderingPages[p]);
  const effectiveTotalPages = activePdfDoc?.numPages ?? totalPages;
  const canGoPrev = Boolean(onPrevPage) && displayedPages[0] > 1;
  const canGoNext =
    Boolean(onNextPage) && displayedPages[displayedPages.length - 1] < effectiveTotalPages;

  const handleContainerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    swipeStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
    };
  };

  const handleContainerTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;

    // テキスト選択中や拡大パン中はスワイプページ送りを発動させない
    const selectedText = window.getSelection()?.toString().trim();
    if (selectedText) return;

    const container = containerRef.current;
    if (
      container &&
      zoom > 1.05 &&
      container.scrollWidth > container.clientWidth + 6
    ) {
      return;
    }

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.time;

    if (dt < 600 && Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && canGoNext) {
        onNextPage?.();
      } else if (dx > 0 && canGoPrev) {
        onPrevPage?.();
      }
    }
  };

  if (!pdfData) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
        <FileUp className="h-8 w-8 text-slate-400" />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-700">
            参考書PDFを選択してください
          </p>
          <p className="text-xs text-slate-500">
            選択したPDFはブラウザ内（IndexedDB）に保存され、次回アクセス時も自動復元されます。
          </p>
        </div>
        {onSelectFile && (
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">
            PDFファイルを選ぶ
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onSelectFile(file);
              }}
              className="hidden"
            />
          </label>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-30 flex flex-col gap-2 bg-slate-100 p-1.5 sm:p-3'
          : 'flex w-full min-w-0 flex-col gap-2'
      }
    >
      {/* PDF描画エリア＋左右の細長い「前へ」「次へ」ボタン */}
      <div
        className={`flex w-full min-w-0 items-stretch gap-1 sm:gap-1.5 ${
          isFullscreen ? 'min-h-0 flex-1' : ''
        }`}
      >
        <button
          type="button"
          onClick={onPrevPage}
          disabled={!canGoPrev}
          className={`${
            isFullscreen ? 'hidden sm:flex' : 'flex'
          } w-7 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 sm:w-9`}
          aria-label="前のページへ"
          title="前のページへ"
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline [writing-mode:vertical-rl]">前へ</span>
        </button>

        <div
          ref={containerRef}
          onTouchStart={handleContainerTouchStart}
          onTouchEnd={handleContainerTouchEnd}
          className={`relative min-w-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-1 sm:p-1.5 ${
            isFullscreen ? 'h-full' : 'min-h-[260px]'
          }`}
        >
          {(isLoadingDoc || isRenderingAnyPage) && (
            <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-white shadow">
              <Loader2 className="h-3 w-3 animate-spin" />
              {isLoadingDoc ? 'PDF読込中...' : '描画中...'}
            </div>
          )}

          {activeError ? (
            <div className="flex min-h-[320px] items-center justify-center rounded-lg bg-rose-50 p-4 text-xs text-rose-700">
              {activeError}
            </div>
          ) : (
            activePdfDoc && (
              <div className="mx-auto flex w-fit items-start justify-center gap-2">
                {displayedPages.map((pageNum) => (
                  <PdfPageCanvas
                    key={pageNum}
                    pdfDoc={activePdfDoc}
                    pageNumber={pageNum}
                    targetWidth={pageTargetWidth}
                    zoom={zoom}
                    pageHighlights={highlights.filter((h) => h.pageNumber === pageNum)}
                    onRenderingChange={handleRenderingChange}
                    onRenderError={setErrorMessage}
                    onMouseSelectionStart={handleMouseSelectionStart}
                    onTouchSelectionStart={handleTouchSelectionStart}
                    onTouchSelectionEnd={handleTouchSelectionEnd}
                    onRegisterTextLayer={handleRegisterTextLayer}
                    onClickHighlight={onClickHighlight}
                  />
                ))}
              </div>
            )
          )}
        </div>

        <button
          type="button"
          onClick={onNextPage}
          disabled={!canGoNext}
          className={`${
            isFullscreen ? 'hidden sm:flex' : 'flex'
          } w-7 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 sm:w-9`}
          aria-label="次のページへ"
          title="次のページへ"
        >
          <ChevronRight className="h-4 w-4" />
          <span className="hidden sm:inline [writing-mode:vertical-rl]">次へ</span>
        </button>
      </div>

      {/* PDF表示下部の表示切替・拡大縮小・全画面コントロール */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-600 ${
          isFullscreen ? 'border border-slate-200 bg-white shadow-sm' : 'bg-slate-50'
        }`}
      >
        <span className="min-w-0 flex-1 truncate font-medium text-slate-700" title={pdfName}>
          {isFullscreen
            ? `${
                displayedPages.length === 2
                  ? `${displayedPages[0]}–${displayedPages[1]}`
                  : displayedPages[0]
              } / ${effectiveTotalPages} ページ`
            : pdfName}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* 単ページ / 見開き 切替 */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onChangeViewMode('single')}
              className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                viewMode === 'single'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileText className="h-3 w-3" />
              単ページ
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('spread')}
              className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                viewMode === 'spread'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Columns2 className="h-3 w-3" />
              見開き
            </button>
          </div>

          {viewMode === 'spread' && (
            <button
              type="button"
              onClick={onToggleSpreadOffset}
              className={`min-h-8 rounded-lg border px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                spreadOffset === 1
                  ? 'border-blue-300 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
              title="PDFに表紙が含まれる場合、見開きの組み合わせを1ページずらします"
            >
              {spreadOffset === 1 ? '表紙ズレ: 1p単独' : '表紙ズレ: なし'}
            </button>
          )}

          {/* 拡大・縮小 */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              className="flex min-h-8 min-w-8 items-center justify-center rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 sm:min-h-0 sm:min-w-0"
              aria-label="縮小"
              title="縮小"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-10 text-center font-medium">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
              className="flex min-h-8 min-w-8 items-center justify-center rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 sm:min-h-0 sm:min-w-0"
              aria-label="拡大"
              title="拡大"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="flex min-h-8 min-w-8 items-center justify-center rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 sm:min-h-0 sm:min-w-0"
                aria-label="幅に合わせる"
                title="幅に合わせる"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* 全画面切替 */}
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition sm:min-h-0 ${
              isFullscreen
                ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
            aria-label={isFullscreen ? '全画面を閉じる' : '全画面表示'}
            title={isFullscreen ? '全画面を閉じる (Esc)' : '全画面表示'}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                閉じる
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                全画面
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
