import { auth, db, isFirebaseConfigured, storage } from './firebase';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { StudyHighlight, ReadingProgress, QuizAttempt } from '@/types/study';
import { ChapterItem } from '@/data/sgChapters';

export type StudySyncPayload = {
  pdfName: string;
  pdfUrl?: string;
  progress: ReadingProgress;
  highlights: StudyHighlight[];
  quizHistory?: QuizAttempt[];
  chapters?: ChapterItem[];
  updatedAt: string;
};

/**
 * Firestoreはundefined値を含むオブジェクトの保存を拒否するため、再帰的に除外する
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        result[k] = stripUndefinedDeep(v);
      }
    }
    return result as T;
  }
  return value;
}

export async function signInWithGoogle(): Promise<User | null> {
  if (!auth || !isFirebaseConfigured) {
    throw new Error('Firebase認証が設定されていません。');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    // iPhone Safari等でポップアップがブロックされた場合はリダイレクト認証へフォールバック
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-environment'
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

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

// 進捗・マーカー・メモ・演習履歴をFirestoreへ保存
export async function saveStudyStateToFirestore(
  userId: string,
  bookId: string,
  payload: StudySyncPayload
): Promise<void> {
  if (!db || !isFirebaseConfigured) return;
  const docRef = doc(db, 'users', userId, 'books', bookId);
  await setDoc(docRef, stripUndefinedDeep(payload), { merge: true });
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

// Firestore上の学習データ変更をリアルタイム購読（PC / iPhone 同期用）
export function subscribeStudyStateFromFirestore(
  userId: string,
  bookId: string,
  onData: (payload: StudySyncPayload | null) => void,
  onError?: (err: Error) => void
): Unsubscribe | null {
  if (!db || !isFirebaseConfigured) return null;
  const docRef = doc(db, 'users', userId, 'books', bookId);
  return onSnapshot(
    docRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as StudySyncPayload) : null);
    },
    (err) => {
      onError?.(err);
    }
  );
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
    stripUndefinedDeep({
      chapters,
      updatedAt: new Date().toISOString(),
    }),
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
