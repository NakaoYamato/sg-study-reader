'use client';

import React, { useState } from 'react';
import { QuizAttempt, QuizQuestion } from '@/types/study';
import { CheckCircle2, History, RotateCcw, Sparkles, XCircle } from 'lucide-react';

type QuizPanelProps = {
  quizList: QuizQuestion[];
  quizHistory: QuizAttempt[];
  isLoading: boolean;
  noticeMessage?: string;
  onGenerateQuiz: () => void;
  onRecordAttempt: (attempt: QuizAttempt) => void;
};

export const QuizPanel: React.FC<QuizPanelProps> = ({
  quizList,
  quizHistory,
  isLoading,
  noticeMessage = '',
  onGenerateQuiz,
  onRecordAttempt,
}) => {
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

  const answeredCount = quizList.filter((q) => selectedAnswers[q.id] !== undefined).length;
  const correctCount = quizList.filter(
    (q) => selectedAnswers[q.id] === q.answerIndex
  ).length;

  const handleSelectChoice = (question: QuizQuestion, choiceIndex: number) => {
    const alreadyAnswered = selectedAnswers[question.id] !== undefined;
    setSelectedAnswers((prev) => ({
      ...prev,
      [question.id]: choiceIndex,
    }));
    if (!alreadyAnswered) {
      onRecordAttempt({
        id: crypto.randomUUID(),
        questionId: question.id,
        chapterLabel: question.chapterLabel,
        question: question.question,
        selectedIndex: choiceIndex,
        answerIndex: question.answerIndex,
        isCorrect: choiceIndex === question.answerIndex,
        answeredAt: new Date().toISOString(),
      });
    }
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
                      onClick={() => handleSelectChoice(q, cIdx)}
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

      {/* 演習履歴（Firestore同期対象） */}
      {quizHistory.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <p className="flex items-center gap-1.5 font-bold text-slate-700">
            <History className="h-3.5 w-3.5 text-indigo-600" />
            最近の演習履歴（{quizHistory.length}件・正答率{' '}
            {Math.round(
              (quizHistory.filter((h) => h.isCorrect).length / quizHistory.length) * 100
            )}
            %）
          </p>
          <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
            {quizHistory.slice(0, 10).map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-slate-700" title={item.question}>
                  [{item.chapterLabel}] {item.question}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    item.isCorrect
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {item.isCorrect ? '正解' : '不正解'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
