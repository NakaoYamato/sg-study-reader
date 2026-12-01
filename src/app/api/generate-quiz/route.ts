import { NextRequest, NextResponse } from 'next/server';
import { AiBusyError, AiConfigError, generateAiJson } from '@/lib/aiClient';
import { QuizQuestion, StudyHighlight } from '@/types/study';

type GenerateQuizRequestBody = {
  pageNumber?: unknown;
  chapterLabel?: unknown;
  chapterTitle?: unknown;
  highlights?: unknown;
};

type RawQuizResponse = {
  questions?: Array<{
    id?: unknown;
    chapterLabel?: unknown;
    question?: unknown;
    choices?: unknown;
    answerIndex?: unknown;
    explanation?: unknown;
  }>;
};

function sanitizeHighlights(raw: unknown): Array<Pick<StudyHighlight, 'pageNumber' | 'selectedText' | 'memo'>> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 8)
    .map((item) => {
      const record = item as Partial<StudyHighlight>;
      return {
        pageNumber: typeof record.pageNumber === 'number' ? record.pageNumber : 1,
        selectedText: typeof record.selectedText === 'string' ? record.selectedText.slice(0, 200) : '',
        memo: typeof record.memo === 'string' ? record.memo.slice(0, 200) : '',
      };
    })
    .filter((item) => item.selectedText.length > 0);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as GenerateQuizRequestBody;
    const pageNumber =
      typeof body.pageNumber === 'number' && Number.isFinite(body.pageNumber)
        ? Math.max(1, Math.floor(body.pageNumber))
        : 1;
    const chapterLabel =
      typeof body.chapterLabel === 'string' && body.chapterLabel.trim()
        ? body.chapterLabel.trim()
        : `${pageNumber}ページ周辺`;
    const chapterTitle =
      typeof body.chapterTitle === 'string' ? body.chapterTitle.trim() : '';

    const highlights = sanitizeHighlights(body.highlights);
    const highlightText =
      highlights.length > 0
        ? highlights
            .map(
              (h, idx) =>
                `${idx + 1}. [${h.pageNumber}p] ${h.selectedText}${h.memo ? `（メモ: ${h.memo}）` : ''}`
            )
            .join('\n')
        : '（保存済みマーカーはまだありません。現在の章・ページテーマに基づいて出題してください）';

    const systemPrompt = [
      'あなたは情報セキュリティマネジメント試験（SG）の作問担当者です。',
      '学習中の章・ページおよび保存済みマーカーをもとに、SG試験（科目A・科目B）の傾向に沿った4択練習問題を3問作成してください。',
      '必ず以下のJSON形式のみを出力してください：',
      '{',
      '  "questions": [',
      '    {',
      '      "id": "q1",',
      '      "chapterLabel": "章ラベル",',
      '      "question": "問題文",',
      '      "choices": ["選択肢1", "選択肢2", "選択肢3", "選択肢4"],',
      '      "answerIndex": 0,',
      '      "explanation": "正解と他の選択肢が誤りである理由の簡潔な解説"',
      '    }',
      '  ]',
      '}',
      '注意：choicesは必ず4つ、answerIndexは0〜3の整数にしてください。',
    ].join('\n');

    const userPrompt = [
      `現在の学習位置: ${chapterLabel}${chapterTitle ? `（${chapterTitle}）` : ''} / ${pageNumber}ページ`,
      `保存済みマーカー・メモ:\n${highlightText}`,
    ].join('\n\n');

    const rawResult = await generateAiJson<RawQuizResponse>({
      systemPrompt,
      userPrompt,
    });

    const rawQuestions = Array.isArray(rawResult.questions) ? rawResult.questions : [];
    const questions: QuizQuestion[] = rawQuestions
      .map((q, idx): QuizQuestion | null => {
        const questionText = typeof q.question === 'string' ? q.question.trim() : '';
        const choices = Array.isArray(q.choices)
          ? q.choices
              .map((c) => (typeof c === 'string' ? c.trim() : ''))
              .filter(Boolean)
              .slice(0, 4)
          : [];
        const answerIndex =
          typeof q.answerIndex === 'number' &&
          Number.isInteger(q.answerIndex) &&
          q.answerIndex >= 0 &&
          q.answerIndex < 4
            ? q.answerIndex
            : 0;
        const explanation =
          typeof q.explanation === 'string' ? q.explanation.trim() : '';

        if (!questionText || choices.length !== 4 || !explanation) {
          return null;
        }

        return {
          id:
            typeof q.id === 'string' && q.id.trim()
              ? `${q.id.trim()}-${Date.now()}-${idx}`
              : `ai-q-${Date.now()}-${idx}`,
          chapterLabel:
            typeof q.chapterLabel === 'string' && q.chapterLabel.trim()
              ? q.chapterLabel.trim()
              : chapterLabel,
          question: questionText,
          choices,
          answerIndex,
          explanation,
        };
      })
      .filter((item): item is QuizQuestion => item !== null);

    if (questions.length === 0) {
      return NextResponse.json(
        { error: '練習問題のJSON生成に失敗しました。もう一度お試しください。' },
        { status: 500 }
      );
    }

    return NextResponse.json({ questions });
  } catch (err) {
    if (err instanceof AiConfigError || err instanceof AiBusyError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    const message =
      err instanceof Error ? err.message : '練習問題の生成中にエラーが発生しました。';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
