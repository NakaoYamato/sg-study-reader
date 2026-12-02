import { QuizAttempt, StudyHighlight } from '@/types/study';
import { ChapterItem } from '@/data/sgChapters';

export type StudyStateSnapshot = {
  pdfName: string;
  totalPages: number;
  currentPage: number;
  visitedPages: number[];
  highlights: StudyHighlight[];
  quizHistory?: QuizAttempt[];
};

export type StoredPdfRecord = {
  id: string;
  name: string;
  size: number;
  type: string;
  data: ArrayBuffer;
  updatedAt: string;
};

/**
 * 後続フェーズでクラウドDB（Supabase / PostgreSQL等）同期へ拡張可能な抽象化インターフェース
 */
export interface StudyStorageAdapter {
  saveState(state: StudyStateSnapshot): Promise<void>;
  loadState(): Promise<StudyStateSnapshot | null>;
  savePdf(file: File): Promise<StoredPdfRecord>;
  loadPdf(): Promise<StoredPdfRecord | null>;
  clearPdf(): Promise<void>;
}

const STATE_STORAGE_KEY = 'sg_study_reader_state_v1';
const IDB_NAME = 'sg_study_reader_db_v1';
const IDB_VERSION = 1;
const PDF_STORE_NAME = 'pdfs';
const CURRENT_PDF_KEY = 'current_pdf';

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function openPdfDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowser() || !('indexedDB' in window)) {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PDF_STORE_NAME)) {
        db.createObjectStore(PDF_STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

function runStoreRequest<T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openPdfDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(PDF_STORE_NAME, mode);
        const store = tx.objectStore(PDF_STORE_NAME);
        const req = executor(store);

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed.'));
        };
      })
  );
}

/**
 * 選択したPDFファイルをArrayBufferとしてIndexedDBに保存する
 */
export async function savePdfFile(file: File): Promise<StoredPdfRecord> {
  const buffer = await file.arrayBuffer();
  const record: StoredPdfRecord = {
    id: CURRENT_PDF_KEY,
    name: file.name,
    size: file.size,
    type: file.type || 'application/pdf',
    data: buffer,
    updatedAt: new Date().toISOString(),
  };

  await runStoreRequest('readwrite', (store) => store.put(record));
  return record;
}

/**
 * IndexedDBに保存されているPDFファイルを復元する
 */
export async function loadPdfFile(): Promise<StoredPdfRecord | null> {
  if (!isBrowser() || !('indexedDB' in window)) {
    return null;
  }
  try {
    const result = await runStoreRequest<StoredPdfRecord | undefined>('readonly', (store) =>
      store.get(CURRENT_PDF_KEY)
    );
    if (!result || !(result.data instanceof ArrayBuffer)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

/**
 * IndexedDBから保存済みPDFを削除する
 */
export async function clearPdfFile(): Promise<void> {
  if (!isBrowser() || !('indexedDB' in window)) {
    return;
  }
  await runStoreRequest('readwrite', (store) => store.delete(CURRENT_PDF_KEY));
}

/**
 * 学習進捗・マーカー状態をlocalStorageに保存する
 */
export async function saveStudyState(state: StudyStateSnapshot): Promise<void> {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 容量超過時などは無視
  }
}

/**
 * localStorageから学習進捗・マーカー状態を復元する
 */
export async function loadStudyState(): Promise<StudyStateSnapshot | null> {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudyStateSnapshot>;
    return {
      pdfName: typeof parsed.pdfName === 'string' ? parsed.pdfName : '',
      totalPages: typeof parsed.totalPages === 'number' && parsed.totalPages > 0 ? parsed.totalPages : 480,
      currentPage: typeof parsed.currentPage === 'number' && parsed.currentPage >= 1 ? parsed.currentPage : 1,
      visitedPages: Array.isArray(parsed.visitedPages) ? parsed.visitedPages : [1],
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      quizHistory: Array.isArray(parsed.quizHistory) ? parsed.quizHistory : [],
    };
  } catch {
    return null;
  }
}

export const localStudyStorage: StudyStorageAdapter = {
  saveState: saveStudyState,
  loadState: loadStudyState,
  savePdf: savePdfFile,
  loadPdf: loadPdfFile,
  clearPdf: clearPdfFile,
};

const CHAPTERS_STORAGE_PREFIX = 'sg_study_chapters_v1_';

export function saveLocalChapters(bookId: string, chapters: ChapterItem[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(`${CHAPTERS_STORAGE_PREFIX}${bookId}`, JSON.stringify(chapters));
  } catch {
    // 容量超過時などは無視
  }
}

export function loadLocalChapters(bookId: string): ChapterItem[] | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(`${CHAPTERS_STORAGE_PREFIX}${bookId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as ChapterItem[]) : null;
  } catch {
    return null;
  }
}
