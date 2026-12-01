<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

# architect.md — SG Study Reader 設計ルール

## 1. 目的とターゲット
- 情報セキュリティマネジメント（SG）試験などの参考書PDFを、PCおよびiPhoneのブラウザで快適に読み進める学習Webアプリ。
- 主な機能：
  1. 各章へのワンタップジャンプ＆読了進捗（ページ履歴・進捗率）の可視化
  2. PDFテキスト選択からのマーカー付与、クリック/タップでのメモ・参考URL表示
  3. 選択語句・文脈をもとにした「AI用語解説」
  4. 参考書内容・マーカー・過去問傾向をもとにした「AI練習問題」の生成と解答・解説

## 2. 技術スタックと構成
- フレームワーク：Next.js（App Router, TypeScript, Tailwind CSS）
- PDF描画：`pdfjs-dist`（クライアント側で描画・テキストレイヤー取得）
- 永続化：
  - 初期段階はブラウザの `localStorage` / `IndexedDB` に保存
  - 後続フェーズでWebGemini連携によりクラウドDB（Supabase / PostgreSQL等）へ同期可能な抽象化レイヤ（`src/lib/storage.ts`）を維持すること

## 3. ディレクトリ・責務ルール
- `src/app/api/**`：外部AI API呼び出しおよびAPIキー管理は必ずサーバ側Route Handlerで行う（クライアントに秘密鍵を置かない）。
- `src/components/**`：UI部品（PDFビューア、章バー、マーカー/メモUI、クイズUI）を責務ごとに分割する。
- `src/data/**`：参考書の章・開始ページ定義などの静的マスタデータ。
- `src/types/**`：共有するTypeScript型定義。

## 4. UI / モバイル（iPhone Safari）ルール
- PCとiPhoneの両方で崩れないレスポンシブレイアウトを基本とする。
- 章ジャンプボタンや操作ボタンはタップしやすく、横スクロールや折り返しで画面幅をはみ出させない。
- 選択テキストの取得やポップアップ表示は、マウス操作・タッチ操作の双方で動作するように実装する。

## 5. 開発・運用ワークフロー
- Antigravity IDE では機能単位で小さく実装し、TypeScriptエラーやビルドエラーを残さない。
- GitHub管理、DB構築、本番Web公開（Vercel等）の手順や環境変数設計はWebGeminiと連携して進める。
<!-- END:nextjs-agent-rules -->
