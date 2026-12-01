export type ChapterItem = {
    id: string;
    label: string;
    title: string;
    startPage: number;
};

// 必要に応じてお手元のPDFの開始ページ番号に合わせて調整してください
export const SG_CHAPTERS: ChapterItem[] = [
    { id: 'ch1', label: '第1章', title: '情報セキュリティ基礎', startPage: 1 },
    { id: 'ch2', label: '第2章', title: '脅威とサイバー攻撃', startPage: 45 },
    { id: 'ch3', label: '第3章', title: '情報セキュリティ対策', startPage: 110 },
    { id: 'ch4', label: '第4章', title: '情報セキュリティ管理', startPage: 190 },
    { id: 'ch5', label: '第5章', title: '法務・コンプライアンス', startPage: 260 },
    { id: 'ch6', label: '第6章', title: 'マネジメント', startPage: 310 },
    { id: 'ch7', label: '第7章', title: 'テクノロジ', startPage: 375 },
    { id: 'ch8', label: '第8章', title: 'ストラテジ', startPage: 435 },
];