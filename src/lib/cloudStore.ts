import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getTodayISO } from './sm2';
import type {
  BookmarkRecord,
  LearnerAudience,
  RecitationRecord,
  SurahProgress,
  UserPreferences,
} from '../types/quran';

const LOCAL_KEYS = {
  prefs: 'rattil_prefs_v1',
  progress: 'rattil_progress_v1',
  recitations: 'rattil_recitations_v1',
  bookmarks: 'rattil_bookmarks_v1',
};

export const DEFAULT_PREFS: UserPreferences = {
  displayName: 'طالب القرآن',
  audience: 'adults',
  dailyGoalAyahs: 5,
  streakDays: 0,
  lastActiveDate: getTodayISO(),
  totalMemorizedAyahs: 0,
  totalRecitations: 0,
};

function sanitizeText(val: string | undefined | null, maxLen: number): string {
  return String(val || '')
    .trim()
    .slice(0, maxLen);
}

// ---------------------------------------------------------------------------
// LocalStorage Guest Persistence
// ---------------------------------------------------------------------------
export function loadLocalState(): {
  prefs: UserPreferences;
  progress: Record<number, SurahProgress>;
  recitations: RecitationRecord[];
  bookmarks: BookmarkRecord[];
} {
  try {
    const rawPrefs = localStorage.getItem(LOCAL_KEYS.prefs);
    const rawProgress = localStorage.getItem(LOCAL_KEYS.progress);
    const rawRec = localStorage.getItem(LOCAL_KEYS.recitations);
    const rawBm = localStorage.getItem(LOCAL_KEYS.bookmarks);
    return {
      prefs: rawPrefs ? { ...DEFAULT_PREFS, ...JSON.parse(rawPrefs) } : DEFAULT_PREFS,
      progress: rawProgress ? JSON.parse(rawProgress) : {},
      recitations: rawRec ? JSON.parse(rawRec) : [],
      bookmarks: rawBm ? JSON.parse(rawBm) : [],
    };
  } catch {
    return {
      prefs: DEFAULT_PREFS,
      progress: {},
      recitations: [],
      bookmarks: [],
    };
  }
}

export function saveLocalPrefs(prefs: UserPreferences) {
  try {
    localStorage.setItem(LOCAL_KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function saveLocalProgress(progress: Record<number, SurahProgress>) {
  try {
    localStorage.setItem(LOCAL_KEYS.progress, JSON.stringify(progress));
  } catch {
    // ignore
  }
}

export function saveLocalRecitations(recitations: RecitationRecord[]) {
  try {
    localStorage.setItem(LOCAL_KEYS.recitations, JSON.stringify(recitations.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function saveLocalBookmarks(bookmarks: BookmarkRecord[]) {
  try {
    localStorage.setItem(LOCAL_KEYS.bookmarks, JSON.stringify(bookmarks.slice(0, 100)));
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Firestore Sync Layer (Strictly Owner-Scoped Under /users/{uid})
// ---------------------------------------------------------------------------
export async function loadCloudState(uid: string, fallbackDisplayName?: string): Promise<{
  prefs: UserPreferences;
  progress: Record<number, SurahProgress>;
  recitations: RecitationRecord[];
  bookmarks: BookmarkRecord[];
}> {
  const userPath = `users/${uid}`;
  let prefs: UserPreferences = {
    ...DEFAULT_PREFS,
    displayName: sanitizeText(fallbackDisplayName, 80) || DEFAULT_PREFS.displayName,
  };

  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const data = userSnap.data();
      prefs = {
        displayName: sanitizeText(data.displayName, 80) || DEFAULT_PREFS.displayName,
        audience: data.audience === 'kids' ? 'kids' : 'adults',
        dailyGoalAyahs: Number(data.dailyGoalAyahs) || 5,
        streakDays: Number(data.streakDays) || 0,
        lastActiveDate: sanitizeText(data.lastActiveDate, 20) || getTodayISO(),
        totalMemorizedAyahs: Number(data.totalMemorizedAyahs) || 0,
        totalRecitations: Number(data.totalRecitations) || 0,
      };
    } else {
      await setDoc(userRef, {
        uid,
        displayName: prefs.displayName,
        audience: prefs.audience,
        dailyGoalAyahs: prefs.dailyGoalAyahs,
        streakDays: prefs.streakDays,
        lastActiveDate: prefs.lastActiveDate,
        totalMemorizedAyahs: prefs.totalMemorizedAyahs,
        totalRecitations: prefs.totalRecitations,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const progressMap: Record<number, SurahProgress> = {};
  const progressPath = `users/${uid}/progress`;
  try {
    const pSnap = await getDocs(collection(db, 'users', uid, 'progress'));
    pSnap.forEach((docSnap) => {
      const d = docSnap.data();
      const num = Number(d.surahNumber);
      if (num >= 1 && num <= 114) {
        progressMap[num] = {
          surahNumber: num,
          surahName: sanitizeText(d.surahName, 80),
          memorizedAyahs: Number(d.memorizedAyahs) || 0,
          totalAyahs: Number(d.totalAyahs) || 1,
          status:
            d.status === 'mastered' || d.status === 'review' || d.status === 'learning'
              ? d.status
              : 'new',
          easeFactor: Number(d.easeFactor) || 2.5,
          intervalDays: Number(d.intervalDays) || 1,
          repetitions: Number(d.repetitions) || 0,
          nextReviewDate: sanitizeText(d.nextReviewDate, 20) || getTodayISO(),
          lastAccuracy: Number(d.lastAccuracy) || 0,
          bestAccuracy: Number(d.bestAccuracy) || 0,
        };
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, progressPath);
  }

  const recitations: RecitationRecord[] = [];
  const recPath = `users/${uid}/recitations`;
  try {
    const rQuery = collection(db, 'users', uid, 'recitations');
    const rSnap = await getDocs(rQuery);
    rSnap.forEach((docSnap) => {
      const d = docSnap.data();
      recitations.push({
        id: docSnap.id,
        surahNumber: Number(d.surahNumber) || 1,
        surahName: sanitizeText(d.surahName, 80),
        ayahRange: sanitizeText(d.ayahRange, 40),
        accuracy: Number(d.accuracy) || 0,
        sm2Quality: Number(d.sm2Quality) || 0,
        overallRating: sanitizeText(d.overallRating, 60),
        inputMode: d.inputMode === 'audio' ? 'audio' : 'text',
        transcriptExcerpt: sanitizeText(d.transcriptExcerpt, 240),
        teacherSummary: sanitizeText(d.teacherSummary, 400),
        mistakesCount: Number(d.mistakesCount) || 0,
        audience: d.audience === 'kids' ? 'kids' : 'adults',
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : getTodayISO(),
      });
    });
    recitations.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, recPath);
  }

  const bookmarks: BookmarkRecord[] = [];
  const bmPath = `users/${uid}/bookmarks`;
  try {
    const bSnap = await getDocs(collection(db, 'users', uid, 'bookmarks'));
    bSnap.forEach((docSnap) => {
      const d = docSnap.data();
      bookmarks.push({
        id: docSnap.id,
        surahNumber: Number(d.surahNumber) || 1,
        surahName: sanitizeText(d.surahName, 80),
        ayahNumber: Number(d.ayahNumber) || 1,
        ayahText: sanitizeText(d.ayahText, 800),
        personalNote: sanitizeText(d.personalNote, 500),
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : getTodayISO(),
        updatedAt: d.updatedAt?.toDate ? d.updatedAt.toDate().toISOString() : getTodayISO(),
      });
    });
    bookmarks.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, bmPath);
  }

  // Silence unused import lint warnings if orderBy/limit are used later
  void orderBy;
  void limit;

  return { prefs, progress: progressMap, recitations: recitations.slice(0, 50), bookmarks };
}

export async function saveCloudPrefs(uid: string, prefs: UserPreferences): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: sanitizeText(prefs.displayName, 80) || 'طالب القرآن',
      audience: (prefs.audience === 'kids' ? 'kids' : 'adults') as LearnerAudience,
      dailyGoalAyahs: Math.max(1, Math.min(50, Math.round(prefs.dailyGoalAyahs))),
      streakDays: Math.max(0, Math.min(9999, Math.round(prefs.streakDays))),
      lastActiveDate: sanitizeText(prefs.lastActiveDate, 20) || getTodayISO(),
      totalMemorizedAyahs: Math.max(0, Math.min(6236, Math.round(prefs.totalMemorizedAyahs))),
      totalRecitations: Math.max(0, Math.min(99999, Math.round(prefs.totalRecitations))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCloudSurahProgress(uid: string, prog: SurahProgress): Promise<void> {
  const docId = `s_${prog.surahNumber}`;
  const path = `users/${uid}/progress/${docId}`;
  try {
    const ref = doc(db, 'users', uid, 'progress', docId);
    const snap = await getDoc(ref);
    const mutablePayload = {
      surahName: sanitizeText(prog.surahName, 80),
      memorizedAyahs: Math.max(0, Math.min(286, Math.round(prog.memorizedAyahs))),
      totalAyahs: Math.max(1, Math.min(286, Math.round(prog.totalAyahs))),
      status: prog.status,
      easeFactor: Math.max(1.3, Math.min(5, Number(prog.easeFactor.toFixed(2)))),
      intervalDays: Math.max(1, Math.min(365, Math.round(prog.intervalDays))),
      repetitions: Math.max(0, Math.min(1000, Math.round(prog.repetitions))),
      nextReviewDate: sanitizeText(prog.nextReviewDate, 20) || getTodayISO(),
      lastAccuracy: Math.max(0, Math.min(100, Math.round(prog.lastAccuracy))),
      bestAccuracy: Math.max(0, Math.min(100, Math.round(prog.bestAccuracy))),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, mutablePayload);
    } else {
      await setDoc(ref, {
        ...mutablePayload,
        surahNumber: Math.max(1, Math.min(114, Math.round(prog.surahNumber))),
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudRecitation(uid: string, rec: RecitationRecord): Promise<void> {
  const docId = rec.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `r_${Date.now()}`;
  const path = `users/${uid}/recitations/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'recitations', docId), {
      ownerId: uid,
      surahNumber: Math.max(1, Math.min(114, Math.round(rec.surahNumber))),
      surahName: sanitizeText(rec.surahName, 80),
      ayahRange: sanitizeText(rec.ayahRange, 40),
      accuracy: Math.max(0, Math.min(100, Math.round(rec.accuracy))),
      sm2Quality: Math.max(0, Math.min(5, Math.round(rec.sm2Quality))),
      overallRating: sanitizeText(rec.overallRating, 60),
      inputMode: rec.inputMode === 'audio' ? 'audio' : 'text',
      transcriptExcerpt: sanitizeText(rec.transcriptExcerpt, 240),
      teacherSummary: sanitizeText(rec.teacherSummary, 400),
      mistakesCount: Math.max(0, Math.min(500, Math.round(rec.mistakesCount))),
      audience: rec.audience === 'kids' ? 'kids' : 'adults',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveCloudBookmark(uid: string, bm: BookmarkRecord): Promise<void> {
  const docId = `b_${bm.surahNumber}_${bm.ayahNumber}`;
  const path = `users/${uid}/bookmarks/${docId}`;
  try {
    const ref = doc(db, 'users', uid, 'bookmarks', docId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        personalNote: sanitizeText(bm.personalNote, 500),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        surahNumber: Math.max(1, Math.min(114, Math.round(bm.surahNumber))),
        surahName: sanitizeText(bm.surahName, 80),
        ayahNumber: Math.max(1, Math.min(286, Math.round(bm.ayahNumber))),
        ayahText: sanitizeText(bm.ayahText, 800),
        personalNote: sanitizeText(bm.personalNote, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudBookmark(uid: string, bmId: string): Promise<void> {
  const path = `users/${uid}/bookmarks/${bmId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', bmId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
