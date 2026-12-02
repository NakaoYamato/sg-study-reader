export type MarkerColor = 'yellow' | 'green' | 'pink';

export type StudyHighlight = {
    id: string;
    pageNumber: number;
    selectedText: string;
    contextText: string;
    color: MarkerColor;
    memo: string;
    referenceUrl?: string;
    aiExplanation?: string;
    createdAt: string;
};

export type ReadingProgress = {
    currentPage: number;
    totalPages: number;
    visitedPages: number[]; // 「どこまで読んだか」の記録
};

export type QuizQuestion = {
    id: string;
    chapterLabel: string;
    question: string;
    choices: string[];
    answerIndex: number;
    explanation: string;
};

export type QuizAttempt = {
    id: string;
    questionId: string;
    chapterLabel: string;
    question: string;
    selectedIndex: number;
    answerIndex: number;
    isCorrect: boolean;
    answeredAt: string;
};