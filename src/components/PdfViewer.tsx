'use client';

import React, { useEffect, useRef, useState } from 'react';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
  TextLayer,
} from 'pdfjs-dist';
import 'pdfjs-dist/web/pdf_viewer.css';
import { FileUp, ZoomIn, ZoomOut, RotateCcw, Loader2 } from 'lucide-react';

export type PdfTextSelection = {
  text: string;
  pageNumber: number;
};

type PdfViewerProps = {
  pdfData: ArrayBuffer | null;
  pdfName: string;
  currentPage: number;
  onDocumentLoad: (totalPages: number) => void;
  onSelectText?: (selection: PdfTextSelection) => void;
  onSelectFile?: (file: File) => void;
};

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfData,
  pdfName,
  currentPage,
  onDocumentLoad,
  onSelectText,
  onSelectFile,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const onDocumentLoadRef = useRef(onDocumentLoad);
  useEffect(() => {
    onDocumentLoadRef.current = onDocumentLoad;
  }, [onDocumentLoad]);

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

        // テキストレイヤーを再構築
        textLayerContainer.innerHTML = '';
        textLayerContainer.style.setProperty('--scale-factor', String(scale));
        textLayerContainer.style.width = `${Math.floor(viewport.width)}px`;
        textLayerContainer.style.height = `${Math.floor(viewport.height)}px`;

        textLayer = new pdfjsLib.TextLayer({
          textContentSource: page.streamTextContent(),
          container: textLayerContainer,
          viewport,
        });

        await textLayer.render();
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

  const onSelectTextRef = useRef(onSelectText);
  useEffect(() => {
    onSelectTextRef.current = onSelectText;
  }, [onSelectText]);

  const currentPageRef = useRef(currentPage);
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  const captureSelection = () => {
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

    if (isInsideLayer) {
      callback({ text: selected, pageNumber: currentPageRef.current });
    }
  };

  // iPhone Safariの選択ハンドル調整やPCドラッグ選択を確実に拾う
  useEffect(() => {
    if (!pdfData) return;
    let timerId: number | undefined;

    const handleSelectionChange = () => {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        captureSelection();
      }, 120);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [pdfData]);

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
      {/* 拡大・縮小コントロール */}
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

      {/* PDF描画エリア */}
      <div
        ref={containerRef}
        className="relative min-h-[320px] w-full max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-2"
      >
        {(isLoadingDoc || isRenderingPage) && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-white shadow">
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
              className="relative bg-white shadow-sm"
              onMouseUp={captureSelection}
              onTouchEnd={() => {
                window.setTimeout(captureSelection, 80);
              }}
            >
              <canvas ref={canvasRef} className="block" />
              <div
                ref={textLayerRef}
                className="textLayer select-text"
                style={{ WebkitUserSelect: 'text', userSelect: 'text' }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
