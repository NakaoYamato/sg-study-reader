'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ChapterBar, SyncStatus } from '@/components/ChapterBar';
import { HighlightDetailPopover, HighlightPopup } from '@/components/HighlightPopup';
import {
  getDisplayedPages,
  PdfViewer,
  PdfViewMode,
  SelectionAnchorRect,
  SpreadOffset,
} from '@/components/PdfViewer';
import { QuizPanel } from '@/components/QuizPanel';
import { ChapterItem, SG_CHAPTERS } from '@/data/sgChapters';
import { auth, isFirebaseConfigured } from '@/lib/firebase';
import {
  loadChaptersFromFirestore,
  saveChaptersToFirestore,
  saveStudyStateToFirestore,
  signInWithGoogle,
  signOutUser,
  subscribeStudyStateFromFirestore,
} from '@/lib/firebaseStudyRepo';
import {
  clearPdfFile,
  loadLocalChapters,
  loadPdfFile,
  loadStudyState,
  saveLocalChapters,
  savePdfFile,
  saveStudyState,
} from '@/lib/storage';
import { MarkerColor, QuizAttempt, QuizQuestion, StudyHighlight } from '@/types/study';
import {
  Sparkles,
  BookOpenCheck,
  HelpCircle,
  Trash2,
  ArrowUpRight,
  Pencil,
  Check,
  X,
} from 'lucide-react';

function getBookId(pdfName: string): string {
  return (pdfName || 'sg-default').replace(/[/\\]/g, '_');
}

export default function HomePage() {
  const [pdfName, setPdfName] = useState<string>('');
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [totalPages, setTotalPages] = useState<number>(480);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [visitedPages, setVisitedPages] = useState<number[]>([1]);
  const [viewMode, setViewMode] = useState<PdfViewMode>('single');
  const [spreadOffset, setSpreadOffset] = useState<SpreadOffset>(0);

  // 章マスタ（Firebase / ローカル保存）
  const [chapters, setChapters] = useState<ChapterItem[]>(SG_CHAPTERS);
  const [isSavingChapters, setIsSavingChapters] = useState<boolean>(false);
  const [chapterSaveStatus, setChapterSaveStatus] = useState<string>('');

  // テキスト選択ポップアップ・マーカー・メモ状態
  const [selectedText, setSelectedText] = useState<string>('');
  const [selectionPage, setSelectionPage] = useState<number | null>(null);
  const [selectionRect, setSelectionRect] = useState<SelectionAnchorRect | null>(null);
  const [isSelectingText, setIsSelectingText] = useState<boolean>(false);
  const [selectedColor, setSelectedColor] = useState<MarkerColor>('yellow');
  const [memoInput, setMemoInput] = useState<string>('');
  const [urlInput, setUrlInput] = useState<string>('');
  const [highlights, setHighlights] = useState<StudyHighlight[]>([]);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [editingHighlightId, setEditingHighlightId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    selectedText: string;
    pageNumber: number;
    color: MarkerColor;
    memo: string;
    referenceUrl: string;
  }>({
    selectedText: '',
    pageNumber: 1,
    color: 'yellow',
    memo: '',
    referenceUrl: '',
  });
  const [detailPopover, setDetailPopover] = useState<{
    highlight: StudyHighlight;
    rect: SelectionAnchorRect;
  } | null>(null);

  // AI用語解説・練習問題
  const [aiExplanation, setAiExplanation] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [quizList, setQuizList] = useState<QuizQuestion[]>([]);
  const [quizHistory, setQuizHistory] = useState<QuizAttempt[]>([]);
  const [quizNotice, setQuizNotice] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'reader' | 'quiz'>('reader');

  // Firebase認証・Firestore同期状態
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [syncErrorMessage, setSyncErrorMessage] = useState<string>('');
  const isApplyingRemoteRef = useRef<boolean>(false);
  const lastSyncedTimestampRef = useRef<string>('');

  // Firebase Auth 状態の監視
  useEffect(() => {
    if (!auth || !isFirebaseConfigured) return;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      if (!user) {
        setSyncStatus('local');
        setSyncErrorMessage('');
      }
    });
    return () => unsubscribe();
  }, []);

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
          setQuizHistory(savedState.quizHistory ?? []);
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

  // 進捗・マーカー・演習履歴をローカル保存（復元完了後のみ実行）
  useEffect(() => {
    if (!isHydrated) return;
    void saveStudyState({
      pdfName,
      totalPages,
      currentPage,
      visitedPages,
      highlights,
      quizHistory,
    });
  }, [isHydrated, pdfName, totalPages, currentPage, visitedPages, highlights, quizHistory]);

  // ログイン済み時：Firestoreとのリアルタイム双方向同期（PC / iPhone）
  useEffect(() => {
    if (!isHydrated || !authUser) return;
    const bookId = getBookId(pdfName);

    const unsubscribe = subscribeStudyStateFromFirestore(
      authUser.uid,
      bookId,
      (remote) => {
        if (!remote) {
          // Firestoreにまだデータがない場合は現在のローカル状態を初回保存
          const now = new Date().toISOString();
          lastSyncedTimestampRef.current = now;
          setSyncStatus('syncing');
          void saveStudyStateToFirestore(authUser.uid, bookId, {
            pdfName,
            progress: { currentPage, totalPages, visitedPages },
            highlights,
            quizHistory,
            chapters,
            updatedAt: now,
          })
            .then(() => {
              setSyncStatus('synced');
              setSyncErrorMessage('');
            })
            .catch((err) => {
              setSyncStatus('error');
              setSyncErrorMessage(err instanceof Error ? err.message : 'Firestore同期エラー');
            });
          return;
        }

        if (remote.updatedAt && remote.updatedAt === lastSyncedTimestampRef.current) {
          setSyncStatus('synced');
          return;
        }

        isApplyingRemoteRef.current = true;
        lastSyncedTimestampRef.current = remote.updatedAt ?? '';

        if (remote.progress) {
          if (typeof remote.progress.currentPage === 'number') {
            setCurrentPage(remote.progress.currentPage);
          }
          if (Array.isArray(remote.progress.visitedPages)) {
            setVisitedPages((prev) =>
              Array.from(new Set([...prev, ...remote.progress.visitedPages]))
            );
          }
        }
        if (Array.isArray(remote.highlights)) {
          setHighlights(remote.highlights);
        }
        if (Array.isArray(remote.quizHistory)) {
          setQuizHistory(remote.quizHistory);
        }
        if (Array.isArray(remote.chapters) && remote.chapters.length > 0) {
          setChapters(remote.chapters);
          saveLocalChapters(bookId, remote.chapters);
        }

        setSyncStatus('synced');
        setSyncErrorMessage('');
        window.setTimeout(() => {
          isApplyingRemoteRef.current = false;
        }, 50);
      },
      (err) => {
        setSyncStatus('error');
        setSyncErrorMessage(err.message || 'Firestoreの読み込みに失敗しました。');
      }
    );

    return () => {
      unsubscribe?.();
    };
    // bookId(pdfName)またはauthUserが変わったときに購読を張り直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated, authUser, pdfName]);

  // 進捗・マーカー・演習履歴・章設定の変更をデバウンスしてFirestoreへ保存
  useEffect(() => {
    if (!isHydrated || !authUser || isApplyingRemoteRef.current) return;
    const bookId = getBookId(pdfName);

    setSyncStatus('syncing');
    const timerId = window.setTimeout(() => {
      const now = new Date().toISOString();
      lastSyncedTimestampRef.current = now;
      void saveStudyStateToFirestore(authUser.uid, bookId, {
        pdfName,
        progress: { currentPage, totalPages, visitedPages },
        highlights,
        quizHistory,
        chapters,
        updatedAt: now,
      })
        .then(() => {
          setSyncStatus('synced');
          setSyncErrorMessage('');
        })
        .catch((err) => {
          setSyncStatus('error');
          setSyncErrorMessage(err instanceof Error ? err.message : 'Firestoreへの保存に失敗しました。');
        });
    }, 500);

    return () => window.clearTimeout(timerId);
  }, [
    isHydrated,
    authUser,
    pdfName,
    totalPages,
    currentPage,
    visitedPages,
    highlights,
    quizHistory,
    chapters,
  ]);

  // 各章の先頭ページ設定をFirebase（未ログイン・未設定時はローカル）から復元
  useEffect(() => {
    if (!isHydrated) return;
    let active = true;
    const bookId = getBookId(pdfName);

    const loadChapters = async () => {
      const localCached = loadLocalChapters(bookId);
      if (localCached && active) {
        setChapters(localCached);
      } else if (active) {
        setChapters(SG_CHAPTERS);
      }

      if (!authUser) return;
      try {
        const remoteChapters = await loadChaptersFromFirestore(authUser.uid, bookId);
        if (active && remoteChapters) {
          setChapters(remoteChapters);
          saveLocalChapters(bookId, remoteChapters);
        }
      } catch {
        // Firestore接続不可時はローカルキャッシュまたは初期値を使用
      }
    };

    void loadChapters();
    return () => {
      active = false;
    };
  }, [isHydrated, pdfName, authUser]);

  const handleSaveChapters = async (nextChapters: ChapterItem[]) => {
    const bookId = getBookId(pdfName);
    setIsSavingChapters(true);
    setChapterSaveStatus('');
    setChapters(nextChapters);
    saveLocalChapters(bookId, nextChapters);

    if (!authUser) {
      setChapterSaveStatus('ローカルに保存しました（同期するにはGoogleログインしてください）。');
      setIsSavingChapters(false);
      return;
    }

    try {
      const savedToFirebase = await saveChaptersToFirestore(
        authUser.uid,
        bookId,
        nextChapters
      );
      setChapterSaveStatus(
        savedToFirebase
          ? '各章の先頭ページをFirebaseに保存しました。'
          : 'ローカルに保存しました（Firebase未設定）。'
      );
    } catch {
      setChapterSaveStatus('ローカルに保存しました（Firebaseへの保存に失敗しました）。');
    } finally {
      setIsSavingChapters(false);
    }
  };

  const handleSignIn = async () => {
    try {
      setSyncErrorMessage('');
      await signInWithGoogle();
    } catch (err) {
      setSyncStatus('error');
      setSyncErrorMessage(err instanceof Error ? err.message : 'ログインに失敗しました。');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleRecordQuizAttempt = useCallback((attempt: QuizAttempt) => {
    setQuizHistory((prev) => [attempt, ...prev].slice(0, 100));
  }, []);

  const displayedPages = useMemo(
    () => getDisplayedPages(currentPage, totalPages, viewMode, spreadOffset),
    [currentPage, totalPages, viewMode, spreadOffset]
  );

  const markPagesVisited = useCallback((pages: number[]) => {
    setVisitedPages((prev) => {
      const missing = pages.filter((p) => !prev.includes(p));
      return missing.length > 0 ? [...prev, ...missing] : prev;
    });
  }, []);

  const handleGoToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, targetPage));
      setCurrentPage(clamped);
      const nextDisplayed = getDisplayedPages(clamped, totalPages, viewMode, spreadOffset);
      markPagesVisited(nextDisplayed);
    },
    [totalPages, viewMode, spreadOffset, markPagesVisited]
  );

  const handlePrevPage = useCallback(() => {
    const firstDisplayed = displayedPages[0] ?? currentPage;
    handleGoToPage(firstDisplayed - 1);
  }, [displayedPages, currentPage, handleGoToPage]);

  const handleNextPage = useCallback(() => {
    const lastDisplayed = displayedPages[displayedPages.length - 1] ?? currentPage;
    handleGoToPage(lastDisplayed + 1);
  }, [displayedPages, currentPage, handleGoToPage]);

  const handleChangeViewMode = useCallback(
    (mode: PdfViewMode) => {
      setViewMode(mode);
      const nextDisplayed = getDisplayedPages(currentPage, totalPages, mode, spreadOffset);
      markPagesVisited(nextDisplayed);
    },
    [currentPage, totalPages, spreadOffset, markPagesVisited]
  );

  const handleToggleSpreadOffset = useCallback(() => {
    setSpreadOffset((prev) => {
      const next: SpreadOffset = prev === 0 ? 1 : 0;
      const nextDisplayed = getDisplayedPages(currentPage, totalPages, viewMode, next);
      markPagesVisited(nextDisplayed);
      return next;
    });
  }, [currentPage, totalPages, viewMode, markPagesVisited]);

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
    const targetPage = selectionPage ?? currentPage;
    const targetText = selectedText.trim() || `${targetPage}ページ目のポイント`;
    const newItem: StudyHighlight = {
      id: crypto.randomUUID(),
      pageNumber: targetPage,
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
    setSelectedText('');
    setSelectionPage(null);
    setSelectionRect(null);
    setMemoInput('');
    setUrlInput('');
    setAiExplanation('');
    window.getSelection()?.removeAllRanges();
  };

  const handleCloseSelectionPopup = () => {
    setSelectionRect(null);
    setAiExplanation('');
  };

  const handleDeleteHighlight = (id: string) => {
    setHighlights((prev) => prev.filter((item) => item.id !== id));
    setActiveHighlightId((prev) => (prev === id ? null : prev));
    if (editingHighlightId === id) {
      setEditingHighlightId(null);
    }
  };

  const handleStartEditHighlight = (item: StudyHighlight) => {
    setActiveHighlightId(item.id);
    setEditingHighlightId(item.id);
    setEditDraft({
      selectedText: item.selectedText,
      pageNumber: item.pageNumber,
      color: item.color,
      memo: item.memo,
      referenceUrl: item.referenceUrl ?? '',
    });
  };

  const handleSaveEditHighlight = (id: string) => {
    const safePage = Math.max(1, Math.min(totalPages, editDraft.pageNumber || 1));
    setHighlights((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              selectedText: editDraft.selectedText.trim() || item.selectedText,
              pageNumber: safePage,
              color: editDraft.color,
              memo: editDraft.memo.trim(),
              referenceUrl: editDraft.referenceUrl.trim() || undefined,
            }
          : item
      )
    );
    setEditingHighlightId(null);
  };

  const handleJumpToHighlightPage = (pageNumber: number) => {
    setActiveTab('reader');
    handleGoToPage(pageNumber);
  };

  const getChapterForPage = useCallback(
    (pageNumber: number): ChapterItem | undefined => {
      return [...chapters]
        .sort((a, b) => a.startPage - b.startPage)
        .reverse()
        .find((ch) => pageNumber >= ch.startPage);
    },
    [chapters]
  );

  const handleAskAiTerm = async () => {
    const term = selectedText.trim() || memoInput.trim();
    if (!term) {
      setAiExplanation('解説したい用語を選択するか、メモ欄に入力してください。');
      return;
    }
    const targetPage = selectionPage ?? currentPage;
    const chapter = getChapterForPage(targetPage);

    setIsAiLoading(true);
    try {
      const res = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          term,
          pageNumber: targetPage,
          chapterLabel: chapter?.label,
          chapterTitle: chapter?.title,
        }),
      });
      const data = (await res.json()) as { explanation?: string; error?: string };
      if (!res.ok) {
        setAiExplanation(data.error ?? 'AI解説の取得に失敗しました。');
        return;
      }
      setAiExplanation(data.explanation ?? '解説を取得できませんでした。');
    } catch {
      setAiExplanation('通信エラーが発生しました。時間をおいて再度お試しください。');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleGenerateSampleQuiz = async () => {
    const chapter = getChapterForPage(currentPage);
    setIsAiLoading(true);
    setQuizNotice('');
    try {
      const res = await fetch('/api/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageNumber: currentPage,
          chapterLabel: chapter?.label,
          chapterTitle: chapter?.title,
          highlights: highlights.slice(0, 8),
        }),
      });
      const data = (await res.json()) as { questions?: QuizQuestion[]; error?: string };
      if (res.ok && Array.isArray(data.questions) && data.questions.length > 0) {
        setQuizList(data.questions);
        setActiveTab('quiz');
        return;
      }
      if (data.error) {
        setQuizNotice(`${data.error}（サンプル問題を表示しています）`);
      }
    } catch {
      setQuizNotice('AI問題生成の通信に失敗したため、サンプル問題を表示しています。');
    } finally {
      setIsAiLoading(false);
    }

    setQuizList([
      {
        id: `sample-${Date.now()}`,
        chapterLabel: chapter ? `${chapter.label} ${chapter.title}` : `${currentPage}ページ周辺`,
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
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
      <ChapterBar
        currentPage={currentPage}
        totalPages={totalPages}
        visitedPages={visitedPages}
        chapters={chapters}
        onJumpPage={handleGoToPage}
        onSaveChapters={handleSaveChapters}
        isSavingChapters={isSavingChapters}
        chapterSaveStatus={chapterSaveStatus}
        userEmail={authUser?.email ?? null}
        syncStatus={syncStatus}
        syncErrorMessage={syncErrorMessage}
        isFirebaseEnabled={isFirebaseConfigured}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      <main
        className={`mx-auto grid grid-cols-1 gap-3 px-2 py-2 sm:px-3 lg:grid-cols-12 ${
          viewMode === 'spread' ? 'max-w-[1600px]' : 'max-w-6xl'
        }`}
      >
        {/* 左〜中央：PDFビューア＆モード切替エリア */}
        <section
          className={`flex min-w-0 flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:p-3 ${
            viewMode === 'spread' ? 'lg:col-span-12' : 'lg:col-span-7'
          }`}
        >
          {activeTab === 'reader' ? (
            <>
              <PdfViewer
                pdfData={pdfData}
                pdfName={pdfName}
                currentPage={currentPage}
                totalPages={totalPages}
                viewMode={viewMode}
                spreadOffset={spreadOffset}
                highlights={highlights}
                onDocumentLoad={handleDocumentLoad}
                onChangeViewMode={handleChangeViewMode}
                onToggleSpreadOffset={handleToggleSpreadOffset}
                onPrevPage={handlePrevPage}
                onNextPage={handleNextPage}
                onSelectionStateChange={(selecting) => setIsSelectingText(selecting)}
                onSelectText={({ text, pageNumber, rect }) => {
                  setSelectedText(text);
                  setSelectionPage(pageNumber);
                  setSelectionRect(rect);
                  setDetailPopover(null);
                  setAiExplanation('');
                }}
                onClickHighlight={(highlight, rect) => {
                  setSelectionRect(null);
                  setDetailPopover({ highlight, rect });
                  setActiveHighlightId(highlight.id);
                }}
                onSelectFile={(file) => void handleSelectPdfFile(file)}
              />

              {/* PDF表示下部に移動したコントロール群 */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                <span className="min-w-0 flex-1 truncate">
                  選択中PDF: {pdfName || '未選択'}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrevPage}
                    disabled={(displayedPages[0] ?? currentPage) <= 1}
                    className="min-h-9 rounded border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 sm:min-h-0 sm:px-2.5 sm:py-1"
                  >
                    前へ
                  </button>
                  <span className="min-w-16 text-center font-medium text-slate-700">
                    {displayedPages.length === 2
                      ? `${displayedPages[0]}–${displayedPages[1]} / ${totalPages}`
                      : `${displayedPages[0] ?? currentPage} / ${totalPages}`}
                  </span>
                  <button
                    type="button"
                    onClick={handleNextPage}
                    disabled={(displayedPages[displayedPages.length - 1] ?? currentPage) >= totalPages}
                    className="min-h-9 rounded border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 sm:min-h-0 sm:px-2.5 sm:py-1"
                  >
                    次へ
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('reader')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white sm:min-h-0 sm:py-1.5"
                  >
                    <BookOpenCheck className="h-3.5 w-3.5" />
                    本文・マーカー
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('quiz')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 sm:min-h-0 sm:py-1.5"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    AI練習問題 ({quizList.length})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-0 sm:py-1.5">
                    PDFを選ぶ
                    <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="hidden" />
                  </label>
                  {pdfData && (
                    <button
                      type="button"
                      onClick={() => void handleClearPdf()}
                      className="flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 sm:min-h-0 sm:py-1.5"
                      title="保存済みPDFを削除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      削除
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleGenerateSampleQuiz}
                  disabled={isAiLoading}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:min-h-0 sm:w-auto sm:py-2"
                >
                  <Sparkles className="h-4 w-4" />
                  {isAiLoading ? '生成中...' : 'この章・マーカーからAI練習問題を生成'}
                </button>
              </div>
            </>
          ) : (
            <>
              <QuizPanel
                quizList={quizList}
                quizHistory={quizHistory}
                isLoading={isAiLoading}
                noticeMessage={quizNotice}
                onGenerateQuiz={() => void handleGenerateSampleQuiz()}
                onRecordAttempt={handleRecordQuizAttempt}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('reader')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 sm:min-h-0 sm:py-1.5"
                  >
                    <BookOpenCheck className="h-3.5 w-3.5" />
                    本文・マーカー
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('quiz')}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white sm:min-h-0 sm:py-1.5"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    AI練習問題 ({quizList.length})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-0 sm:py-1.5">
                    PDFを選ぶ
                    <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="hidden" />
                  </label>
                  {pdfData && (
                    <button
                      type="button"
                      onClick={() => void handleClearPdf()}
                      className="flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 sm:min-h-0 sm:py-1.5"
                      title="保存済みPDFを削除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      削除
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* 右／下部：保存済みマーカー・メモ一覧 */}
        <aside
          className={`flex min-w-0 flex-col gap-4 ${
            viewMode === 'spread' ? 'lg:col-span-12' : 'lg:col-span-5'
          }`}
        >
          {/* 保存済みマーカー一覧（クリック/タップで詳細/メモ確認） */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <h3 className="text-xs font-bold text-slate-700">
              保存済みマーカー・メモ（{highlights.length}件）
            </h3>
            <p className="mt-1 text-[11px] text-slate-500">
              PDF上の文字を選択すると、その場でマーカー・メモ＆AI用語解説ポップアップが開きます。
            </p>
            <div className="mt-2.5 max-h-[32rem] space-y-2 overflow-y-auto">
              {highlights.length === 0 ? (
                <p className="text-xs text-slate-400">まだマーカーはありません。</p>
              ) : (
                highlights.map((item) => {
                  const isOpen = activeHighlight?.id === item.id;
                  const isEditingThis = editingHighlightId === item.id;
                  const badgeStyle =
                    item.color === 'yellow'
                      ? 'bg-amber-100 text-amber-900'
                      : item.color === 'green'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-rose-100 text-rose-900';

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (!isEditingThis) {
                          setActiveHighlightId(isOpen ? null : item.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (!isEditingThis && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setActiveHighlightId(isOpen ? null : item.id);
                        }
                      }}
                      className="cursor-pointer rounded-xl border border-slate-200 p-3 text-xs transition hover:border-slate-300"
                    >
                      {/* 見出し行：テキスト + ジャンプボタン + 編集ボタン */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`min-w-0 break-words rounded px-2 py-1 font-medium ${badgeStyle}`}>
                          {item.selectedText}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleJumpToHighlightPage(item.pageNumber);
                            }}
                            className="inline-flex min-h-8 items-center gap-0.5 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 sm:min-h-0"
                            title={`${item.pageNumber}ページへジャンプ`}
                          >
                            {item.pageNumber}p
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isEditingThis) {
                                setEditingHighlightId(null);
                              } else {
                                handleStartEditHighlight(item);
                              }
                            }}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 sm:min-h-0"
                            title="マーカー・メモを編集"
                          >
                            <Pencil className="h-3 w-3" />
                            編集
                          </button>
                        </div>
                      </div>

                      {isEditingThis ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={editDraft.selectedText}
                              onChange={(e) =>
                                setEditDraft((prev) => ({ ...prev, selectedText: e.target.value }))
                              }
                              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
                              placeholder="対象テキスト"
                            />
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                max={Math.max(1, totalPages)}
                                value={editDraft.pageNumber}
                                onChange={(e) =>
                                  setEditDraft((prev) => ({
                                    ...prev,
                                    pageNumber: Number.parseInt(e.target.value, 10) || 1,
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-right text-base sm:text-xs"
                              />
                              <span className="text-[11px] text-slate-500">p</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {(['yellow', 'green', 'pink'] as MarkerColor[]).map((color) => (
                              <button
                                key={color}
                                type="button"
                                onClick={() => setEditDraft((prev) => ({ ...prev, color }))}
                                className={`h-7 w-7 rounded-full border-2 transition sm:h-6 sm:w-6 ${
                                  color === 'yellow'
                                    ? 'bg-amber-200'
                                    : color === 'green'
                                      ? 'bg-emerald-200'
                                      : 'bg-rose-200'
                                } ${editDraft.color === color ? 'scale-110 border-slate-900' : 'border-transparent'}`}
                                aria-label={`${color}マーカー`}
                              />
                            ))}
                          </div>

                          <textarea
                            rows={2}
                            value={editDraft.memo}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, memo: e.target.value }))
                            }
                            placeholder="メモ（意味・要点）..."
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
                          />

                          <input
                            type="url"
                            value={editDraft.referenceUrl}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, referenceUrl: e.target.value }))
                            }
                            placeholder="参考URL (https://...)"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-base sm:text-xs"
                          />

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingHighlightId(null)}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-0"
                            >
                              <X className="h-3.5 w-3.5" />
                              キャンセル
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditHighlight(item.id)}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 sm:min-h-0"
                            >
                              <Check className="h-3.5 w-3.5" />
                              保存
                            </button>
                          </div>
                        </div>
                      ) : isOpen && (
                        <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 text-slate-700">
                          {item.memo ? (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              <span className="font-semibold text-slate-800">メモ：</span>
                              {item.memo}
                            </p>
                          ) : null}

                          {item.aiExplanation && (
                            <p className="rounded bg-blue-50 p-2 leading-relaxed text-slate-800">
                              <span className="font-semibold text-blue-900">AI解説：</span>
                              {item.aiExplanation}
                            </p>
                          )}

                          {item.referenceUrl && (
                            <div>
                              <span className="font-semibold text-slate-800">参考URL：</span>
                              <a
                                href={item.referenceUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-block break-all text-blue-600 underline"
                              >
                                {item.referenceUrl}
                              </a>
                            </div>
                          )}

                          {!item.memo && !item.aiExplanation && !item.referenceUrl && (
                            <p className="text-slate-400">メモ・参考URLはまだ登録されていません。</p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleJumpToHighlightPage(item.pageNumber);
                              }}
                              className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 sm:min-h-0 sm:py-1.5"
                            >
                              該当ページへ飛ぶ（{item.pageNumber}p）
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteHighlight(item.id);
                              }}
                              className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-700 sm:min-h-0 sm:py-1.5"
                              aria-label="マーカーを削除"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              削除
                            </button>
                          </div>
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

      {/* PDF上で語句を選択した位置に表示するポップアップ（選択中は非表示） */}
      {selectionRect && !isSelectingText && (
        <HighlightPopup
          anchorRect={selectionRect}
          pageNumber={selectionPage ?? currentPage}
          selectedText={selectedText}
          selectedColor={selectedColor}
          memoInput={memoInput}
          urlInput={urlInput}
          aiExplanation={aiExplanation}
          isAiLoading={isAiLoading}
          onChangeSelectedText={setSelectedText}
          onChangeColor={setSelectedColor}
          onChangeMemo={setMemoInput}
          onChangeUrl={setUrlInput}
          onAskAiTerm={() => void handleAskAiTerm()}
          onSave={handleSaveHighlight}
          onClose={handleCloseSelectionPopup}
        />
      )}

      {/* PDF上の[...]クリックで表示する詳細ポップオーバー */}
      {detailPopover && (
        <HighlightDetailPopover
          highlight={detailPopover.highlight}
          anchorRect={detailPopover.rect}
          onDelete={handleDeleteHighlight}
          onClose={() => setDetailPopover(null)}
        />
      )}
    </div>
  );
}