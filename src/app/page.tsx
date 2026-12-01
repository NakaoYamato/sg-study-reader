'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChapterBar } from '@/components/ChapterBar';
import { PdfViewer } from '@/components/PdfViewer';
import {
  clearPdfFile,
  loadPdfFile,
  loadStudyState,
  savePdfFile,
  saveStudyState,
} from '@/lib/storage';
import { MarkerColor, QuizQuestion, StudyHighlight } from '@/types/study';
import { Sparkles, BookOpenCheck, StickyNote, HelpCircle, Trash2 } from 'lucide-react';

export default function HomePage() {
  const [pdfName, setPdfName] = useState<string>('');
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [totalPages, setTotalPages] = useState<number>(480);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [visitedPages, setVisitedPages] = useState<number[]>([1]);

  // テキスト選択・マーカー・メモ状態
  const [selectedText, setSelectedText] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<MarkerColor>('yellow');
  const [memoInput, setMemoInput] = useState<string>('');
  const [urlInput, setUrlInput] = useState<string>('');
  const [highlights, setHighlights] = useState<StudyHighlight[]>([]);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);

  // AI用語解説・練習問題（まずはAntigravity IDEでAPI接続する枠を用意）
  const [aiExplanation, setAiExplanation] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [quizList, setQuizList] = useState<QuizQuestion[]>([]);
  const [activeTab, setActiveTab] = useState<'reader' | 'quiz'>('reader');

  // 起動時にローカル保存データ（進捗・マーカー＆IndexedDBのPDF）を復元
  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const [savedState, savedPdf] = await Promise.all([loadStudyState(), loadPdfFile()]);
        if (!active) return;

        if (savedState) {
          setCurrentPage(savedState.currentPage);
          setTotalPages(savedState.totalPages);
          setVisitedPages(savedState.visitedPages);
          setHighlights(savedState.highlights);
          setPdfName(savedState.pdfName);
        }

        if (savedPdf) {
          setPdfData(savedPdf.data);
          setPdfName(savedPdf.name);
        }
      } finally {
        if (active) {
          setIsHydrated(true);
        }
      }
    };

    void restore();
    return () => {
      active = false;
    };
  }, []);

  // 進捗とマーカーを保存（復元完了後のみ実行）
  useEffect(() => {
    if (!isHydrated) return;
    void saveStudyState({
      pdfName,
      totalPages,
      currentPage,
      visitedPages,
      highlights,
    });
  }, [isHydrated, pdfName, totalPages, currentPage, visitedPages, highlights]);

  const handleGoToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, targetPage));
      setCurrentPage(clamped);
      setVisitedPages((prev) => (prev.includes(clamped) ? prev : [...prev, clamped]));
    },
    [totalPages]
  );

  const handleDocumentLoad = useCallback((numPages: number) => {
    setTotalPages(numPages);
    setCurrentPage((prev) => {
      const clamped = Math.max(1, Math.min(numPages, prev));
      setVisitedPages((visited) => (visited.includes(clamped) ? visited : [...visited, clamped]));
      return clamped;
    });
  }, []);

  const handleSelectPdfFile = async (file: File) => {
    try {
      const record = await savePdfFile(file);
      const isDifferentPdf = pdfName !== '' && pdfName !== record.name;
      setPdfData(record.data);
      setPdfName(record.name);
      if (isDifferentPdf) {
        setCurrentPage(1);
        setVisitedPages([1]);
      } else {
        handleGoToPage(1);
      }
    } catch {
      // IndexedDB保存失敗時もメモリ上で表示は継続
      const buffer = await file.arrayBuffer();
      setPdfData(buffer);
      setPdfName(file.name);
      handleGoToPage(1);
    }
  };

  const handlePdfUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void handleSelectPdfFile(file);
    e.target.value = '';
  };

  const handleClearPdf = async () => {
    await clearPdfFile();
    setPdfData(null);
    setPdfName('');
  };

  const handleSaveHighlight = () => {
    const targetText = selectedText.trim() || `${currentPage}ページ目のポイント`;
    const newItem: StudyHighlight = {
      id: crypto.randomUUID(),
      pageNumber: currentPage,
      selectedText: targetText,
      contextText: '',
      color: selectedColor,
      memo: memoInput.trim(),
      referenceUrl: urlInput.trim() || undefined,
      aiExplanation: aiExplanation || undefined,
      createdAt: new Date().toISOString(),
    };
    setHighlights((prev) => [newItem, ...prev]);
    setActiveHighlightId(newItem.id);
    setMemoInput('');
    setUrlInput('');
    setAiExplanation('');
  };

  const handleAskAiTerm = async () => {
    const term = selectedText.trim() || memoInput.trim();
    if (!term) {
      setAiExplanation('解説したい用語を選択するか、メモ欄に入力してください。');
      return;
    }
    setIsAiLoading(true);
    try {
      const res = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term, pageNumber: currentPage }),
      });
      if (!res.ok) {
        setAiExplanation(
          `「${term}」のAI解説API（/api/explain）はまだ未接続です。Antigravity IDEでRoute Handlerを実装するとここに解説が表示されます。`
        );
        return;
      }
      const data = await res.json();
      setAiExplanation(data.explanation ?? '解説を取得できませんでした。');
    } catch {
      setAiExplanation(
        `「${term}」のAI解説API（/api/explain）はまだ未接続です。Antigravity IDEで実装後に自動で繋がります。`
      );
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleGenerateSampleQuiz = async () => {
    setIsAiLoading(true);
    try {
      const res = await fetch('/api/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageNumber: currentPage,
          highlights: highlights.slice(0, 5),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.questions)) {
          setQuizList(data.questions);
          setActiveTab('quiz');
          return;
        }
      }
    } catch {
      // フォールバック用のサンプル問題を表示
    } finally {
      setIsAiLoading(false);
    }

    setQuizList([
      {
        id: 'sample-1',
        chapterLabel: `${currentPage}ページ周辺`,
        question: 'データベース障害発生時、コミット済みのトランザクションを更新後ログを使って復元する処理はどれか。',
        choices: ['ロールバック', 'ロールフォワード', 'チェックポイント', 'デッドロック解除'],
        answerIndex: 1,
        explanation: '更新後ログを用いて復元する処理はロールフォワードです（更新前ログで戻すのはロールバック）。',
      },
    ]);
    setActiveTab('quiz');
  };

  const activeHighlight = highlights.find((h) => h.id === activeHighlightId) ?? null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <ChapterBar
        currentPage={currentPage}
        totalPages={totalPages}
        visitedPages={visitedPages}
        onJumpPage={handleGoToPage}
      />

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-3 py-4 lg:grid-cols-12">
        {/* 左〜中央：PDFビューア＆モード切替エリア */}
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('reader')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${activeTab === 'reader'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
              >
                <BookOpenCheck className="h-3.5 w-3.5" />
                本文・マーカー
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('quiz')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${activeTab === 'quiz'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
              >
                <HelpCircle className="h-3.5 w-3.5" />
                AI練習問題 ({quizList.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                PDFを選ぶ
                <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="hidden" />
              </label>
              {pdfData && (
                <button
                  type="button"
                  onClick={() => void handleClearPdf()}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                  title="保存済みPDFを削除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  削除
                </button>
              )}
            </div>
          </div>

          {activeTab === 'reader' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="truncate">
                  選択中PDF: {pdfName || '未選択'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleGoToPage(currentPage - 1)}
                    disabled={currentPage <= 1}
                    className="rounded border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    前へ
                  </button>
                  <span className="min-w-16 text-center font-medium text-slate-700">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleGoToPage(currentPage + 1)}
                    disabled={currentPage >= totalPages}
                    className="rounded border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    次へ
                  </button>
                </div>
              </div>

              <PdfViewer
                pdfData={pdfData}
                pdfName={pdfName}
                currentPage={currentPage}
                onDocumentLoad={handleDocumentLoad}
                onSelectText={(text) => setSelectedText(text)}
                onSelectFile={(file) => void handleSelectPdfFile(file)}
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleGenerateSampleQuiz}
                  disabled={isAiLoading}
                  className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {isAiLoading ? '生成中...' : 'この章・マーカーからAI練習問題を生成'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {quizList.length === 0 ? (
                <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                  まだ練習問題がありません。「AI練習問題を生成」ボタンを押してください。
                </div>
              ) : (
                quizList.map((q, idx) => (
                  <div key={q.id} className="rounded-xl border border-slate-200 p-4">
                    <p className="text-xs font-semibold text-indigo-600">
                      第{idx + 1}問（{q.chapterLabel}）
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-900">{q.question}</p>
                    <ul className="mt-3 space-y-1.5 text-xs">
                      {q.choices.map((c, cIdx) => (
                        <li
                          key={cIdx}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700"
                        >
                          {cIdx + 1}. {c}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-900">
                      <strong>解説：</strong>
                      {q.explanation}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* 右：マーカー作成・AI用語解説・保存済みメモ一覧 */}
        <aside className="flex flex-col gap-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <StickyNote className="h-4 w-4 text-amber-500" />
              マーカー・メモ＆AI用語解説
            </h2>

            <div className="mt-3 space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  対象テキスト・用語
                </label>
                <input
                  type="text"
                  value={selectedText}
                  onChange={(e) => setSelectedText(e.target.value)}
                  placeholder="例：ロールフォワード、CVSS、WBS"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(['yellow', 'green', 'pink'] as MarkerColor[]).map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setSelectedColor(color)}
                      className={`h-6 w-6 rounded-full border-2 ${color === 'yellow'
                        ? 'bg-amber-200'
                        : color === 'green'
                          ? 'bg-emerald-200'
                          : 'bg-rose-200'
                        } ${selectedColor === color ? 'border-slate-900 scale-110' : 'border-transparent'}`}
                      aria-label={`${color}マーカー`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleAskAiTerm}
                  disabled={isAiLoading}
                  className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AIに用語解説を聞く
                </button>
              </div>

              {aiExplanation && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-slate-800">
                  <p className="mb-1 font-semibold text-blue-800">AI用語解説</p>
                  {aiExplanation}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600">メモ（意味・要点）</label>
                <textarea
                  rows={2}
                  value={memoInput}
                  onChange={(e) => setMemoInput(e.target.value)}
                  placeholder="自分の言葉でメモやポイントを記入..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600">解説・参考URL</label>
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveHighlight}
                className="w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                マーカーとメモを保存
              </button>
            </div>
          </div>

          {/* 保存済みマーカー一覧（クリックで詳細/メモ確認） */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-xs font-bold text-slate-700">
              保存済みマーカー・メモ（{highlights.length}件）
            </h3>
            <div className="mt-2.5 max-h-80 space-y-2 overflow-y-auto">
              {highlights.length === 0 ? (
                <p className="text-xs text-slate-400">まだマーカーはありません。</p>
              ) : (
                highlights.map((item) => {
                  const isOpen = activeHighlight?.id === item.id;
                  const badgeStyle =
                    item.color === 'yellow'
                      ? 'bg-amber-100 text-amber-900'
                      : item.color === 'green'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-rose-100 text-rose-900';

                  return (
                    <div
                      key={item.id}
                      onClick={() => setActiveHighlightId(isOpen ? null : item.id)}
                      className="cursor-pointer rounded-xl border border-slate-200 p-3 text-xs transition hover:border-slate-300"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded px-2 py-0.5 font-medium ${badgeStyle}`}>
                          {item.selectedText}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleGoToPage(item.pageNumber);
                          }}
                          className="text-[11px] font-medium text-blue-600 hover:underline"
                        >
                          {item.pageNumber}pへ
                        </button>
                      </div>

                      {isOpen && (
                        <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2 text-slate-700">
                          {item.memo && <p>メモ: {item.memo}</p>}
                          {item.aiExplanation && (
                            <p className="rounded bg-blue-50 p-2 text-slate-800">
                              AI解説: {item.aiExplanation}
                            </p>
                          )}
                          {item.referenceUrl && (
                            <a
                              href={item.referenceUrl}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-block break-all text-blue-600 underline"
                            >
                              {item.referenceUrl}
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}