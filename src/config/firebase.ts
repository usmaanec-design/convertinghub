import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY ||
    'AIzaSyDVBvzaEv3t6kY1vGzk7aa7Zp9hy6OmsbQ',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    'convertinghub-official.firebaseapp.com',
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || 'convertinghub-official',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    'convertinghub-official.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '1054539236517',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    '1:1054539236517:web:1f27aeb7a64a7fa500b94c'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Ensure local persistence across app restarts, PWAs & TWA
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('[ConvertingHub Auth] Persistence setup notice:', err);
});

// Firestore is loaded lazily (see loadFirestore) so its large client never
// enters the initial bundle. Only signed-in users ever need it.
let dbPromise: Promise<Firestore> | null = null;
export const getDb = (): Promise<Firestore> => {
  if (!dbPromise) {
    dbPromise = import('firebase/firestore').then((m) => m.getFirestore(app));
  }
  return dbPromise;
};

/** Load Firestore on demand (signed-in flows only) + a db instance. */
export const loadFirestore = async () => {
  const [fs, db] = await Promise.all([import('firebase/firestore'), getDb()]);
  return { db, ...fs };
};

export const googleProvider = new GoogleAuthProvider();
// Avoid forcing select_account on every click so login is fluent and instant
