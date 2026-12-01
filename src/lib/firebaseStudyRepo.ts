import { db, isFirebaseConfigured, storage } from './firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { StudyHighlight, ReadingProgress } from '@/types/study';
import { ChapterItem } from '@/data/sgChapters';

export type StudySyncPayload = {
  pdfName: string;
  pdfUrl?: string;
  progress: ReadingProgress;
  highlights: StudyHighlight[];
  chapters?: ChapterItem[];
  updatedAt: string;
};

// PDFファイルをFirebase Storageへアップロードし、ダウンロードURLを返す
export async function uploadStudyPdf(userId: string, file: File): Promise<string> {
  if (!storage) {
    throw new Error('Firebase Storage is not configured.');
  }
  const safeName = `${Date.now()}_${file.name}`;
  const storageRef = ref(storage, `users/${userId}/pdfs/${safeName}`);
  await uploadBytes(storageRef, file);
  return getDownloadURL(storageRef);
}

// 進捗・マーカー・メモをFirestoreへ保存
export async function saveStudyStateToFirestore(
  userId: string,
  bookId: string,
  payload: StudySyncPayload
): Promise<void> {
  if (!db || !isFirebaseConfigured) return;
  const docRef = doc(db, 'users', userId, 'books', bookId);
  await setDoc(docRef, payload, { merge: true });
}

// Firestoreから学習データを読み込み
export async function loadStudyStateFromFirestore(
  userId: string,
  bookId: string
): Promise<StudySyncPayload | null> {
  if (!db || !isFirebaseConfigured) return null;
  const docRef = doc(db, 'users', userId, 'books', bookId);
  const snap = await getDoc(docRef);
  return snap.exists() ? (snap.data() as StudySyncPayload) : null;
}

// 各章の先頭ページ設定をFirestoreへ保存
export async function saveChaptersToFirestore(
  userId: string,
  bookId: string,
  chapters: ChapterItem[]
): Promise<boolean> {
  if (!db || !isFirebaseConfigured) {
    return false;
  }
  const docRef = doc(db, 'users', userId, 'books', bookId);
  await setDoc(
    docRef,
    {
      chapters,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  return true;
}

// Firestoreから各章の先頭ページ設定を読み込み
export async function loadChaptersFromFirestore(
  userId: string,
  bookId: string
): Promise<ChapterItem[] | null> {
  if (!db || !isFirebaseConfigured) {
    return null;
  }
  const docRef = doc(db, 'users', userId, 'books', bookId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<StudySyncPayload>;
  return Array.isArray(data.chapters) && data.chapters.length > 0 ? data.chapters : null;
}