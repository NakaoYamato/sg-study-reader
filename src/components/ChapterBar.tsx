'use client';

import React from 'react';
import { SG_CHAPTERS } from '@/data/sgChapters';

type Props = {
    currentPage: number;
    totalPages: number;
    visitedPages: number[];
    onJumpPage: (page: number) => void;
};

export const ChapterBar: React.FC<Props> = ({
    currentPage,
    totalPages,
    visitedPages,
    onJumpPage,
}) => {
    const progressPercent =
        totalPages > 0 ? Math.min(100, Math.round((visitedPages.length / totalPages) * 100)) : 0;

    return (
        <header className="sticky top-0 z-20 overflow-x-hidden border-b border-slate-200 bg-white/95 backdrop-blur">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5">
                {/* 上段：現在ページと全体の読了進捗 */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:gap-4 sm:text-sm">
                    <div className="font-semibold text-slate-800">
                        SG Study Reader
                        <span className="ml-2 font-normal text-slate-500">
                            {totalPages > 0 ? `${currentPage} / ${totalPages} ページ` : 'PDF未選択'}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-slate-600">読了進捗: {progressPercent}%</span>
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200 sm:w-36">
                            <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${progressPercent}%` }}
                            />
                        </div>
                    </div>
                </div>

                {/* 下段：各章へワンタップで飛べるボタン群（iPhoneでも横スクロールしやすい） */}
                <nav className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {SG_CHAPTERS.map((ch) => {
                        const isActive = currentPage >= ch.startPage;
                        return (
                            <button
                                key={ch.id}
                                type="button"
                                onClick={() => onJumpPage(ch.startPage)}
                                title={`${ch.label}: ${ch.title}（${ch.startPage}p〜）`}
                                className={`min-h-9 shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition sm:min-h-0 sm:px-2.5 sm:py-1 ${isActive
                                        ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                    }`}
                            >
                                {ch.label}
                            </button>
                        );
                    })}
                </nav>
            </div>
        </header>
    );
};