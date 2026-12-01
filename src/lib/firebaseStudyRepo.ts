import { db, storage } from './firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { StudyHighlight, ReadingProgress } from '@/types/study';

export type StudySyncPayload = {
    pdfName: string;
    pdfUrl?: string;
    progress: ReadingProgress;
    highlights: StudyHighlight[];
    updatedAt: string;
};

// PDFファイルをFirebase Storageへアップロードし、ダウンロードURLを返す
export async function uploadStudyPdf(userId: string, file: File): Promise<string> {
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
    const docRef = doc(db, 'users', userId, 'books', bookId);
    await setDoc(docRef, payload, { merge: true });
}

// Firestoreから学習データを読み込み
export async function loadStudyStateFromFirestore(
    userId: string,
    bookId: string
): Promise<StudySyncPayload | null> {
    const docRef = doc(db, 'users', userId, 'books', bookId);
    const snap = await getDoc(docRef);
    return snap.exists() ? (snap.data() as StudySyncPayload) : null;
}