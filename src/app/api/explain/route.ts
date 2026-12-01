import { NextRequest, NextResponse } from 'next/server';
import { AiBusyError, AiConfigError, generateAiText } from '@/lib/aiClient';

type ExplainRequestBody = {
  term?: unknown;
  pageNumber?: unknown;
  chapterLabel?: unknown;
  chapterTitle?: unknown;
  contextText?: unknown;
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ExplainRequestBody;
    const term = typeof body.term === 'string' ? body.term.trim() : '';

    if (!term) {
      return NextResponse.json(
        { error: '解説する用語または文章を入力してください。' },
        { status: 400 }
      );
    }

    const clippedTerm = term.slice(0, 600);
    const pageNumber =
      typeof body.pageNumber === 'number' && Number.isFinite(body.pageNumber)
        ? body.pageNumber
        : undefined;
    const chapterLabel =
      typeof body.chapterLabel === 'string' ? body.chapterLabel.trim() : '';
    const chapterTitle =
      typeof body.chapterTitle === 'string' ? body.chapterTitle.trim() : '';
    const contextText =
      typeof body.contextText === 'string' ? body.contextText.trim().slice(0, 600) : '';

    const contextLines = [
      chapterLabel || chapterTitle ? `章: ${chapterLabel} ${chapterTitle}`.trim() : '',
      pageNumber ? `ページ: ${pageNumber}p` : '',
      contextText ? `周辺文脈: ${contextText}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const systemPrompt = [
      'あなたは情報処理技術者試験「情報セキュリティマネジメント試験（SG）」の専門講師です。',
      '科目A（基礎知識）と科目B（実践的なセキュリティ管理・インシデント対応の事例問題）の双方の観点から、学習者が理解しやすい簡潔で正確な解説を日本語で作成してください。',
      '構成の目安：',
      '1. 一言での定義・要点',
      '2. SG試験（科目A・科目B）での出題ポイントや実務での意味',
      '3. 混同しやすい関連用語との違い（該当する場合）',
      '全体で200〜350文字程度にまとめ、そのままノート・メモに貼れる読みやすい文章にしてください。',
    ].join('\n');

    const userPrompt = [
      `対象用語・文章: ${clippedTerm}`,
      contextLines ? `\n${contextLines}` : '',
    ].join('');

    const explanation = await generateAiText({
      systemPrompt,
      userPrompt,
    });

    return NextResponse.json({ explanation });
  } catch (err) {
    if (err instanceof AiConfigError || err instanceof AiBusyError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    const message =
      err instanceof Error ? err.message : 'AI解説の生成中にエラーが発生しました。';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
