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
} from 'lucide-react';
import { MarkerColor, StudyHighlight } from '@/types/study';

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
  highlights: StudyHighlight[];
  onDocumentLoad: (totalPages: number) => void;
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

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfData,
  pdfName,
  currentPage,
  totalPages,
  highlights,
  onDocumentLoad,
  onPrevPage,
  onNextPage,
  onSelectText,
  onSelectionStateChange,
  onClickHighlight,
  onSelectFile,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [textLayerVersion, setTextLayerVersion] = useState<number>(0);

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

  const isSelectingRef = useRef<boolean>(false);

  const currentPageRef = useRef(currentPage);
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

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
  }, [pdfData]);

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

        // pdfjs-distがワーカーへバッファを転送(detach)しても元データを壊さないようコピーを渡す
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

  // 現在ページをCanvasとTextLayerに描画する
  useEffect(() => {
    if (!activePdfDoc || containerWidth <= 0) return;

    const canvas = canvasRef.current;
    const textLayerContainer = textLayerRef.current;
    if (!canvas || !textLayerContainer) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayer: TextLayer | null = null;

    const renderCurrentPage = async () => {
      setIsRenderingPage(true);
      setErrorMessage('');
      try {
        const pdfjsLib = await import('pdfjs-dist');
        const safePageNumber = Math.max(1, Math.min(activePdfDoc.numPages, currentPage));
        const page = await activePdfDoc.getPage(safePageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = containerWidth / baseViewport.width;
        const scale = Math.max(0.4, fitScale * zoom);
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

        // テキストレイヤーを再構築（pdf_viewer.css が参照する全スケール変数を設定）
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
        setErrorMessage(message);
      } finally {
        if (!cancelled) {
          setIsRenderingPage(false);
        }
      }
    };

    void renderCurrentPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [activePdfDoc, currentPage, containerWidth, zoom]);

  const pageHighlights = useMemo(
    () => highlights.filter((h) => h.pageNumber === currentPage),
    [highlights, currentPage]
  );

  const [highlightOverlays, setHighlightOverlays] = useState<HighlightOverlay[]>([]);

  // TextLayer描画後およびhighlights変更時にPDF上の下線と[...]位置を再計算
  useEffect(() => {
    const textLayerEl = textLayerRef.current;
    const wrapperEl = pageWrapperRef.current;
    if (!textLayerEl || !wrapperEl || !activePdfDoc || textLayerVersion === 0) {
      return;
    }
    const nextOverlays = computeHighlightOverlays(textLayerEl, wrapperEl, pageHighlights);
    setHighlightOverlays(nextOverlays);
  }, [activePdfDoc, pageHighlights, textLayerVersion]);

  const captureSelection = useCallback(() => {
    const callback = onSelectTextRef.current;
    const layer = textLayerRef.current;
    if (!callback || !layer) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const selected = selection.toString().replace(/\s+/g, ' ').trim();
    if (!selected) return;

    const anchorNode = selection.anchorNode;
    const focusNode = selection.focusNode;
    const isInsideLayer =
      (anchorNode && layer.contains(anchorNode)) ||
      (focusNode && layer.contains(focusNode));

    if (!isInsideLayer) return;

    const range = selection.getRangeAt(0);
    const domRect = range.getBoundingClientRect();
    callback({
      text: selected,
      pageNumber: currentPageRef.current,
      rect: toAnchorRect(domRect),
    });
  }, []);

  const selectionTimerRef = useRef<number | undefined>(undefined);

  const handleSelectionStart = () => {
    if (selectionTimerRef.current !== undefined) {
      window.clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = undefined;
    }
    isSelectingRef.current = true;
    onSelectionStateChangeRef.current?.(true);
  };

  const finishSelection = useCallback(
    (delayMs: number) => {
      if (selectionTimerRef.current !== undefined) {
        window.clearTimeout(selectionTimerRef.current);
      }
      selectionTimerRef.current = window.setTimeout(() => {
        selectionTimerRef.current = undefined;
        isSelectingRef.current = false;
        onSelectionStateChangeRef.current?.(false);
        captureSelection();
      }, delayMs);
    },
    [captureSelection]
  );

  // window上のpointerup/touchendとiPhoneのselectionchangeを監視し、選択完了後すぐポップアップを表示する
  useEffect(() => {
    if (!pdfData) return;

    const handleGlobalPointerUp = (e: PointerEvent) => {
      if (!isSelectingRef.current) return;
      const delay = e.pointerType === 'touch' ? 90 : 15;
      finishSelection(delay);
    };

    const handleSelectionChange = () => {
      const layer = textLayerRef.current;
      const selection = window.getSelection();
      if (!layer || !selection || selection.rangeCount === 0) return;

      const anchorNode = selection.anchorNode;
      const focusNode = selection.focusNode;
      const isInsideLayer =
        (anchorNode && layer.contains(anchorNode)) ||
        (focusNode && layer.contains(focusNode));
      if (!isInsideLayer) return;

      // ドラッグ中はpointerupで確定させるため、ここでは何もしない
      if (isSelectingRef.current) return;

      // スマホの選択ハンドル調整など、pointerdownを経由しない選択変更の確定を待つ
      onSelectionStateChangeRef.current?.(true);
      if (selectionTimerRef.current !== undefined) {
        window.clearTimeout(selectionTimerRef.current);
      }
      selectionTimerRef.current = window.setTimeout(() => {
        selectionTimerRef.current = undefined;
        onSelectionStateChangeRef.current?.(false);
        captureSelection();
      }, 180);
    };

    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('pointercancel', handleGlobalPointerUp);
    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('pointercancel', handleGlobalPointerUp);
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (selectionTimerRef.current !== undefined) {
        window.clearTimeout(selectionTimerRef.current);
      }
    };
  }, [pdfData, captureSelection, finishSelection]);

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
    <div className="flex w-full min-w-0 flex-col gap-2">
      {/* PDF描画エリア＋左右の細長い「前へ」「次へ」ボタン */}
      <div className="flex w-full min-w-0 items-stretch gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={onPrevPage}
          disabled={!onPrevPage || currentPage <= 1}
          className="flex w-7 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 sm:w-9"
          aria-label="前のページへ"
          title="前のページへ"
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline [writing-mode:vertical-rl]">前へ</span>
        </button>

        <div
          ref={containerRef}
          className="relative min-h-[320px] min-w-0 flex-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-2"
        >
          {(isLoadingDoc || isRenderingPage) && (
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
            <div className="mx-auto flex justify-center">
              <div
                ref={pageWrapperRef}
                className="relative bg-white shadow-sm"
                onMouseDown={handleSelectionStart}
                onMouseUp={() => finishSelection(15)}
                onTouchStart={handleSelectionStart}
                onTouchEnd={() => finishSelection(90)}
              >
                <canvas ref={canvasRef} className="block" />
                <div
                  ref={textLayerRef}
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
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onNextPage}
          disabled={!onNextPage || currentPage >= totalPages}
          className="flex w-7 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 sm:w-9"
          aria-label="次のページへ"
          title="次のページへ"
        >
          <ChevronRight className="h-4 w-4" />
          <span className="hidden sm:inline [writing-mode:vertical-rl]">次へ</span>
        </button>
      </div>

      {/* PDF表示下部の拡大・縮小コントロール */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
        <span className="min-w-0 flex-1 truncate font-medium text-slate-700" title={pdfName}>
          {pdfName}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            className="flex min-h-9 min-w-9 items-center justify-center rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-100 sm:min-h-0 sm:min-w-0 sm:p-1"
            aria-label="縮小"
            title="縮小"
          >
            <ZoomOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
          <span className="min-w-11 text-center font-medium">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
            className="flex min-h-9 min-w-9 items-center justify-center rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-100 sm:min-h-0 sm:min-w-0 sm:p-1"
            aria-label="拡大"
            title="拡大"
          >
            <ZoomIn className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="flex min-h-9 min-w-9 items-center justify-center rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-100 sm:min-h-0 sm:min-w-0 sm:p-1"
              aria-label="幅に合わせる"
              title="幅に合わせる"
            >
              <RotateCcw className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
