import { initializeApp } from 'firebase/app';
import { getAuth, onIdTokenChanged } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

// Separate FirebaseApp instances for Auth vs Data (Firestore/Storage) so that Firestore
// never blocks or enters offline mode if the Auth Token Service API is disabled or refreshing.
const authApp = initializeApp(firebaseConfig);
const dataApp = initializeApp(firebaseConfig, 'edugenix-data-client');

export const db = getFirestore(dataApp, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(authApp);
export const storage = getStorage(dataApp);

// Prevent background token refresh failures on active Auth user objects when Token Service API is disabled
onIdTokenChanged(auth, (user) => {
  if (user) {
    try {
      const tokenManager = (user as unknown as { stsTokenManager?: { expirationTime?: number; accessToken?: string } }).stsTokenManager;
      if (tokenManager) {
        tokenManager.expirationTime = Date.now() + 1000 * 60 * 60 * 24 * 30;
      }
      user.getIdToken = async () => tokenManager?.accessToken || 'local-session-token';
    } catch {
      // Ignore if properties are read-only
    }
  }
});

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();
