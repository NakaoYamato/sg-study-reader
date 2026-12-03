'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChapterItem, SG_CHAPTERS } from '@/data/sgChapters';
import {
  Settings2,
  Check,
  X,
  RotateCcw,
  ChevronDown,
  Cloud,
  LogIn,
  LogOut,
  Plus,
  Trash2,
} from 'lucide-react';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'error';

type Props = {
  currentPage: number;
  totalPages: number;
  visitedPages: number[];
  chapters: ChapterItem[];
  onJumpPage: (page: number) => void;
  onSaveChapters: (chapters: ChapterItem[]) => Promise<void>;
  isSavingChapters?: boolean;
  chapterSaveStatus?: string;
  userEmail?: string | null;
  syncStatus?: SyncStatus;
  syncErrorMessage?: string;
  isFirebaseEnabled?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
};

export const ChapterBar: React.FC<Props> = ({
  currentPage,
  totalPages,
  visitedPages,
  chapters,
  onJumpPage,
  onSaveChapters,
  isSavingChapters = false,
  chapterSaveStatus = '',
  userEmail = null,
  syncStatus = 'local',
  syncErrorMessage = '',
  isFirebaseEnabled = false,
  onSignIn,
  onSignOut,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [draftChapters, setDraftChapters] = useState<ChapterItem[]>(chapters);
  const headerRef = useRef<HTMLElement | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const lastDocHeightRef = useRef<number>(0);
  const suppressScrollUntilRef = useRef<number>(0);

  const progressPercent =
    totalPages > 0 ? Math.min(100, Math.round((visitedPages.length / totalPages) * 100)) : 0;

  // カーソル上部移動・上スクロール・外側タップでの表示/非表示制御
  useEffect(() => {
    lastScrollYRef.current = window.scrollY;
    lastDocHeightRef.current = document.documentElement.scrollHeight;

    const handleMouseMove = (e: MouseEvent) => {
      if (e.clientY <= 28) {
        setIsVisible(true);
      } else if (
        !isEditing &&
        headerRef.current &&
        !headerRef.current.contains(e.target as Node) &&
        e.clientY > headerRef.current.getBoundingClientRect().bottom + 16
      ) {
        setIsVisible(false);
      }
    };

    const handleScroll = () => {
      const currentY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight;

      // ページ切替等によるコンテンツ高さ変化で生じたscrollY変動は無視する
      if (docHeight !== lastDocHeightRef.current) {
        lastDocHeightRef.current = docHeight;
        lastScrollYRef.current = currentY;
        return;
      }

      // ボタン押下直後のレイアウト変化によるスクロール補正を無視する
      if (Date.now() < suppressScrollUntilRef.current) {
        lastScrollYRef.current = currentY;
        return;
      }

      const delta = currentY - lastScrollYRef.current;
      if (delta < -20) {
        setIsVisible(true);
      } else if (delta > 12 && !isEditing) {
        setIsVisible(false);
      }
      lastScrollYRef.current = currentY;
    };

    const handlePointerDownOutside = (e: PointerEvent) => {
      if (isEditing) return;
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        suppressScrollUntilRef.current = Date.now() + 450;
        setIsVisible(false);
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handlePointerDownOutside);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isEditing]);

  const showBar = isVisible || isEditing;

  const handleOpenEdit = () => {
    setDraftChapters(chapters.map((ch) => ({ ...ch })));
    setIsEditing(true);
  };

  const handleStartPageChange = (id: string, rawValue: string) => {
    const parsed = Number.parseInt(rawValue, 10);
    const nextPage = Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(Math.max(1, totalPages), parsed));
    setDraftChapters((prev) =>
      prev.map((ch) => (ch.id === id ? { ...ch, startPage: nextPage } : ch))
    );
  };

  const handleFieldChange = (id: string, field: 'label' | 'title', value: string) => {
    setDraftChapters((prev) =>
      prev.map((ch) => (ch.id === id ? { ...ch, [field]: value } : ch))
    );
  };

  const handleAddChapter = () => {
    const nextNum = draftChapters.length + 1;
    const defaultPage = Math.max(1, Math.min(Math.max(1, totalPages), currentPage));
    setDraftChapters((prev) => [
      ...prev,
      {
        id: `ch-${Date.now()}-${nextNum}`,
        label: `第${nextNum}章`,
        title: '新しい章',
        startPage: defaultPage,
      },
    ]);
  };

  const handleDeleteChapter = (id: string) => {
    setDraftChapters((prev) => prev.filter((ch) => ch.id !== id));
  };

  const handleSave = async () => {
    const cleaned = draftChapters
      .map((ch, idx) => ({
        ...ch,
        label: ch.label.trim() || `章${idx + 1}`,
        title: ch.title.trim(),
      }))
      .sort((a, b) => a.startPage - b.startPage);
    await onSaveChapters(cleaned);
    setIsEditing(false);
  };

  const handleResetDefaults = () => {
    setDraftChapters(SG_CHAPTERS.map((ch) => ({ ...ch })));
  };

  return (
    <>
      {/* 普段隠れているときの上部トリガー（ホバー＆スマホタップ用） */}
      {!showBar && (
        <div
          onMouseEnter={() => setIsVisible(true)}
          className="fixed inset-x-0 top-0 z-30 flex justify-center pt-0.5"
        >
          <button
            type="button"
            onClick={() => setIsVisible(true)}
            className="inline-flex items-center gap-1 rounded-b-lg border border-t-0 border-slate-200/90 bg-white/85 px-2.5 py-0.5 text-[10px] font-medium text-slate-600 shadow-sm backdrop-blur transition hover:bg-white"
            aria-label="読了進捗と章ジャンプを表示"
          >
            <ChevronDown className="h-3 w-3 text-slate-400" />
            <span>進捗 {progressPercent}%・章</span>
          </button>
        </div>
      )}

      <header
        ref={headerRef}
        className={`fixed inset-x-0 top-0 z-30 overflow-x-hidden border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur transition-all duration-200 ${
          showBar
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-full opacity-0'
        }`}
      >
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5">
        {/* 上段：現在ページと全体の読了進捗 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:gap-4 sm:text-sm">
          <div className="font-semibold text-slate-800">
            SG Study Reader
            <span className="ml-2 font-normal text-slate-500">
              {totalPages > 0 ? `${currentPage} / ${totalPages} ページ` : 'PDF未選択'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-600">読了進捗: {progressPercent}%</span>
            <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200 sm:w-36">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <button
              type="button"
              onClick={() => (isEditing ? setIsEditing(false) : handleOpenEdit())}
              className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition sm:min-h-0 ${
                isEditing
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="各章の先頭ページを編集"
            >
              <Settings2 className="h-3.5 w-3.5" />
              章ページ編集
            </button>

            {isFirebaseEnabled && (
              userEmail ? (
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                      syncStatus === 'error'
                        ? 'bg-rose-50 text-rose-700'
                        : syncStatus === 'syncing'
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-emerald-50 text-emerald-700'
                    }`}
                    title={syncErrorMessage || userEmail}
                  >
                    <Cloud className="h-3 w-3" />
                    {syncStatus === 'error'
                      ? '同期エラー'
                      : syncStatus === 'syncing'
                        ? '同期中...'
                        : '同期済み'}
                  </span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 sm:min-h-0"
                    title={`${userEmail} からログアウト`}
                  >
                    <LogOut className="h-3 w-3" />
                    ログアウト
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 sm:min-h-0"
                  title="GoogleアカウントでPC・iPhone間の学習データを同期"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Googleで同期
                </button>
              )
            )}
          </div>
        </div>

        {syncErrorMessage && (
          <p className="text-[11px] font-medium text-rose-600">{syncErrorMessage}</p>
        )}

        {chapterSaveStatus && !isEditing && (
          <p className="text-[11px] font-medium text-emerald-700">{chapterSaveStatus}</p>
        )}

        {/* 下段：各章へワンタップで飛べるボタン群（iPhoneでも横スクロールしやすい） */}
        <nav className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {chapters.map((ch) => {
            const isActive = currentPage >= ch.startPage;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onJumpPage(ch.startPage)}
                title={`${ch.label}: ${ch.title}（${ch.startPage}p〜）`}
                className={`min-h-9 shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition sm:min-h-0 sm:px-2.5 sm:py-1 ${
                  isActive
                    ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {ch.label}
                <span className="ml-1 text-[10px] opacity-70">({ch.startPage}p)</span>
              </button>
            );
          })}
        </nav>

        {/* 章の追加・編集・削除パネル */}
        {isEditing && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-inner">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                各章のジャンプ先を追加・編集・削除（Firebaseに保存）
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAddChapter}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  章を追加
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 sm:min-h-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  初期値に戻す
                </button>
              </div>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
              {draftChapters.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-500">
                  章がありません。「章を追加」から作成できます。
                </p>
              ) : (
                draftChapters.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2 text-xs"
                  >
                    <input
                      type="text"
                      value={ch.label}
                      onChange={(e) => handleFieldChange(ch.id, 'label', e.target.value)}
                      placeholder="章名（例: 第1章）"
                      className="w-24 rounded border border-slate-300 px-2 py-1 text-base font-medium text-slate-900 sm:text-xs"
                      aria-label="章ラベル"
                    />
                    <input
                      type="text"
                      value={ch.title}
                      onChange={(e) => handleFieldChange(ch.id, 'title', e.target.value)}
                      placeholder="タイトル（任意）"
                      className="min-w-28 flex-1 rounded border border-slate-300 px-2 py-1 text-base text-slate-700 sm:text-xs"
                      aria-label="章タイトル"
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, totalPages)}
                        value={ch.startPage}
                        onChange={(e) => handleStartPageChange(ch.id, e.target.value)}
                        className="w-16 rounded border border-slate-300 px-2 py-1 text-right text-base font-medium text-slate-900 sm:text-xs"
                        aria-label={`${ch.label}の先頭ページ`}
                      />
                      <span className="text-[11px] text-slate-500">p</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteChapter(ch.id)}
                        className="ml-1 inline-flex min-h-8 min-w-8 items-center justify-center rounded border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700 sm:min-h-0 sm:min-w-0 sm:p-1"
                        title={`${ch.label}を削除`}
                        aria-label={`${ch.label}を削除`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:min-h-0"
              >
                <X className="h-3.5 w-3.5" />
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={isSavingChapters}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 sm:min-h-0"
              >
                <Check className="h-3.5 w-3.5" />
                {isSavingChapters ? '保存中...' : '保存する'}
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
    </>
  );
};
