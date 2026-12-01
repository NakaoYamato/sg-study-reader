'use client';

import React, { useState } from 'react';
import { QuizQuestion } from '@/types/study';
import { CheckCircle2, RotateCcw, Sparkles, XCircle } from 'lucide-react';

type QuizPanelProps = {
  quizList: QuizQuestion[];
  isLoading: boolean;
  noticeMessage?: string;
  onGenerateQuiz: () => void;
};

export const QuizPanel: React.FC<QuizPanelProps> = ({
  quizList,
  isLoading,
  noticeMessage = '',
  onGenerateQuiz,
}) => {
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

  const answeredCount = quizList.filter((q) => selectedAnswers[q.id] !== undefined).length;
  const correctCount = quizList.filter(
    (q) => selectedAnswers[q.id] === q.answerIndex
  ).length;

  const handleSelectChoice = (questionId: string, choiceIndex: number) => {
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: choiceIndex,
    }));
  };

  const handleResetAnswers = () => {
    setSelectedAnswers({});
  };

  return (
    <div className="space-y-4">
      {/* 上部サマリ＆操作バー */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        <div className="font-medium text-slate-700">
          {quizList.length > 0 ? (
            <>
              解答済み: <span className="font-bold text-slate-900">{answeredCount} / {quizList.length}</span> 問
              <span className="ml-2 text-emerald-700">（正解: {correctCount} 問）</span>
            </>
          ) : (
            '練習問題がまだありません'
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={handleResetAnswers}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:min-h-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              解答リセット
            </button>
          )}
          <button
            type="button"
            onClick={onGenerateQuiz}
            disabled={isLoading}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:min-h-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isLoading ? '生成中...' : '新しい問題を生成'}
          </button>
        </div>
      </div>

      {noticeMessage && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {noticeMessage}
        </div>
      )}

      {quizList.length === 0 ? (
        <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
          まだ練習問題がありません。「新しい問題を生成」ボタンを押してください。
        </div>
      ) : (
        quizList.map((q, idx) => {
          const selectedIdx = selectedAnswers[q.id];
          const isAnswered = selectedIdx !== undefined;
          const isCorrect = isAnswered && selectedIdx === q.answerIndex;

          return (
            <div key={q.id} className="rounded-xl border border-slate-200 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-indigo-600">
                  第{idx + 1}問（{q.chapterLabel}）
                </p>
                {isAnswered && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      isCorrect
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {isCorrect ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        正解！
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" />
                        不正解（正解: {q.answerIndex + 1}）
                      </>
                    )}
                  </span>
                )}
              </div>

              <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-900">
                {q.question}
              </p>

              <div className="mt-3 space-y-2">
                {q.choices.map((choice, cIdx) => {
                  const isSelectedChoice = selectedIdx === cIdx;
                  const isCorrectChoice = q.answerIndex === cIdx;

                  let buttonStyle =
                    'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100';
                  if (isAnswered) {
                    if (isCorrectChoice) {
                      buttonStyle =
                        'border-emerald-400 bg-emerald-50 font-semibold text-emerald-900';
                    } else if (isSelectedChoice) {
                      buttonStyle =
                        'border-rose-400 bg-rose-50 font-semibold text-rose-900';
                    } else {
                      buttonStyle = 'border-slate-200 bg-white text-slate-500 opacity-75';
                    }
                  }

                  return (
                    <button
                      key={cIdx}
                      type="button"
                      onClick={() => handleSelectChoice(q.id, cIdx)}
                      className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition sm:min-h-0 ${buttonStyle}`}
                    >
                      <span>
                        {cIdx + 1}. {choice}
                      </span>
                      {isAnswered && isCorrectChoice && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      )}
                      {isAnswered && isSelectedChoice && !isCorrectChoice && (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      )}
                    </button>
                  );
                })}
              </div>

              {isAnswered && (
                <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-950">
                  <strong>解説：</strong>
                  {q.explanation}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
