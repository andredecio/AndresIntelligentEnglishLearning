// firebase-services.js - The central hub for modular Firebase SDK initialization.

// --- 1. Import ALL necessary modular Firebase SDK functions ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut,
    GoogleAuthProvider,
    FacebookAuthProvider,
    signInWithPopup,
    linkWithCredential
} from "https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, query, where } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-storage.js";

// --- NEW: Centralized Region Configuration ---
export const REGION = 'asia-east2'; // Change this once to update your entire frontend!

// --- 2. Your Firebase project configuration (Auto-switches cleanly on Staging hostname) ---
const PROD_FIREBASE_CONFIG = {
    apiKey: "AIzaSyAPEIXnhZ7_CFU6mId54c3IBCFgzqye-3g",
    authDomain: "enduring-victor-460703-a2.firebaseapp.com",
    projectId: "enduring-victor-460703-a2",
    storageBucket: "enduring-victor-460703-a2.firebasestorage.app",
    messagingSenderId: "190391960875",
    appId: "1:190391960875:web:0585d07fcb53f52755316e",
    measurementId: "490452908"
};

const STAGING_FIREBASE_CONFIG = {
    apiKey: "AIzaSyA0tbc3xw0lNrZUX2T6s1gZxOca5_ZDYHE",
    authDomain: "ai-learning-staging-edu.firebaseapp.com",
    projectId: "ai-learning-staging-edu",
    storageBucket: "ai-learning-staging-edu.firebasestorage.app",
    messagingSenderId: "410485670511",
    appId: "1:410485670511:web:3ab81bd46e2bd45562c39a"
};

export const IS_STAGING = typeof window !== 'undefined' && (
    window.location.hostname === 'ai-learning-staging-edu.web.app' ||
    window.location.hostname === 'ai-learning-staging-edu.firebaseapp.com' ||
    window.location.hostname.startsWith('ai-learning-staging-edu--')
);

const firebaseConfig = IS_STAGING ? STAGING_FIREBASE_CONFIG : PROD_FIREBASE_CONFIG;

if (IS_STAGING && typeof document !== 'undefined') {
    const mountStagingPill = () => {
        if (document.getElementById('aiLearningStagingBadge')) return;
        const badge = document.createElement('div');
        badge.id = 'aiLearningStagingBadge';
        badge.textContent = 'STAGING · ISOLATED DB';
        badge.title = 'Isolated Staging Environment (ai-learning-staging-edu) — safe for testing, separate from Live production data';
        badge.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99999;pointer-events:none;padding:4px 12px;border-radius:999px;font-family:system-ui,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.08em;background:rgba(251,146,60,0.95);color:#0f172a;box-shadow:0 2px 12px rgba(251,146,60,0.45);border:1px solid rgba(255,237,213,0.7);';
        document.body?.appendChild(badge);
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountStagingPill, { once: true });
    } else {
        mountStagingPill();
    }
}

// --- 3. Initialize Firebase App and get service instances ---
export const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Specify your Cloud Functions region utilizing the centralized constant!
export const functions = getFunctions(app, REGION);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const facebookProvider = new FacebookAuthProvider();
facebookProvider.addScope("email");

// ... (Your existing Sections 4, 5, and 6 with Auth and Firestore helpers go here unchanged!)

// --- 4. Constant for Google OAuth Client ID ---
// This is exposed for use with Google Classroom integration (ModuleContent_Classroom.js).
export const GOOGLE_CLIENT_ID = "190391960875-g53jhbjrkbp0u42bg7bb9trufjjbmk1d.apps.googleusercontent.com";

// --- 5. Firebase Authentication Helper Functions (now modular) ---
// Modified: observeAuthState now fetches custom claims and user profile data
export function observeAuthState(callback) {
  // Use the modular onAuthStateChanged, passing the 'auth' instance
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      let augmentedUser = { // Initialize augmentedUser here for fallbacks
        ...user,
        customClaims: {},
        profile: null
      };

      try {
        // Force refresh ID token to ensure custom claims are up-to-date
        const idTokenResult = await user.getIdTokenResult(true);
        augmentedUser.customClaims = idTokenResult.claims;
        console.log("DEBUG FS: Custom claims fetched:", augmentedUser.customClaims);

        // Fetch user's profile document from Firestore
        console.log("DEBUG FS: Attempting to fetch user profile for UID:", user.uid);
        let rawUserProfile = await getDocument('users', user.uid); // Fetch raw profile

        // Auto-initialize USD wallet profile server-side for newly signed-in Google/Facebook/Email users
        if (!rawUserProfile && !user.isAnonymous) {
            try {
                await callInitializeUserProfile({
                    email: user.email || "",
                    displayName: user.displayName || "",
                    authProvider: user.providerData?.[0]?.providerId || "password"
                });
                rawUserProfile = await getDocument('users', user.uid);
            } catch (initErr) {
                console.warn("DEBUG FS: Server profile auto-init skipped or pending deploy:", initErr.message);
            }
        }

        // --- MAPPING LOGIC START ---
        if (rawUserProfile) {
            augmentedUser.profile = {
                ...rawUserProfile, // Keep all other fields from the raw profile
                // Map the Firestore field 'planid' to 'paymentPlanId' for legacy compatibility
                paymentPlanId: rawUserProfile.planid || null,
                // Standardize on USD (checking lowercase currency first, then legacy Currency)
                currency: rawUserProfile.currency || rawUserProfile.Currency || 'USD',
                currentBalance: typeof rawUserProfile.currentBalance === 'number' ? rawUserProfile.currentBalance : 0,
                lessonsCreatedCount: Number(rawUserProfile.lessonsCreatedCount ?? 0),
                uiLanguage: rawUserProfile.uiLanguage || 'en'
            };
        } else {
            augmentedUser.profile = {
                currency: 'USD',
                currentBalance: 0,
                lessonsCreatedCount: 0,
                uiLanguage: 'en',
                paymentPlanId: null
            };
        }
        // --- MAPPING LOGIC END ---

        console.log("DEBUG FS: Fetched user profile (raw data from Firestore):", rawUserProfile);
        console.log("DEBUG FS: Final Augmented user object before callback:", augmentedUser);
        console.log("DEBUG FS: Profile's currentBalance:", augmentedUser.profile ? augmentedUser.profile.currentBalance : "Profile is null or has no currentBalance field.");
        console.log("DEBUG FS: Profile's paymentPlanId (mapped from planid):", augmentedUser.profile ? augmentedUser.profile.paymentPlanId : "Profile is null or has no paymentPlanId field."); // Specific log for paymentPlanId
        console.log("DEBUG FS: Profile's currency (mapped from Currency):", augmentedUser.profile ? augmentedUser.profile.currency : "Profile is null or has no currency field."); // Specific log for currency

        callback(augmentedUser);
      } catch (error) {
        console.error("DEBUG FS: Error fetching user claims or profile:", error.message);
        // If an error fetching claims/profile, log it, but still pass the (partially) augmented user object
        console.log("DEBUG FS: Augmented user data (with error fallback):", augmentedUser);
        callback(augmentedUser);
      }
    } else {
      console.log("DEBUG FS: User is signed out.");
      callback(null);
    }
  });
}

let pendingLinkCredential = null;

async function applyPendingLinkIfAny(user) {
  if (!pendingLinkCredential || !user) return false;
  const credToLink = pendingLinkCredential;
  pendingLinkCredential = null;
  try {
    await linkWithCredential(user, credToLink);
    console.log("Successfully linked additional OAuth provider to existing account:", user.email);
    return true;
  } catch (linkErr) {
    console.warn("Pending provider link skipped/already linked:", linkErr.message);
    return false;
  }
}

export async function signInUserWithEmailAndPassword(email, password) {
  try {
    // Use the modular signInWithEmailAndPassword, passing the 'auth' instance
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    await applyPendingLinkIfAny(userCredential.user);
    console.log("Successfully signed in user:", userCredential.user.email);
    return userCredential.user;
  } catch (error) {
    console.error("Error signing in:", error.message);
    throw error;
  }
}

export async function signOutCurrentUser() {
  try {
    // Use the modular signOut, passing the 'auth' instance
    await signOut(auth);
    console.log("User signed out successfully.");
  } catch (error) {
    console.error("Error signing out:", error.message);
    throw error;
  }
}

export async function callInitializeUserProfile(payload = {}) {
  const fn = httpsCallable(functions, "initializeUserProfile");
  const res = await fn(payload);
  return res.data;
}

export async function signInWithGoogle() {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    await applyPendingLinkIfAny(cred.user);
    try {
      await callInitializeUserProfile({
        email: cred.user.email || "",
        displayName: cred.user.displayName || "",
        authProvider: "google.com"
      });
    } catch (err) {
      console.warn("initializeUserProfile post-Google sign-in note:", err.message);
    }
    return cred.user;
  } catch (error) {
    if (error?.code === "auth/account-exists-with-different-credential") {
      pendingLinkCredential = GoogleAuthProvider.credentialFromError(error);
      const email = error?.customData?.email || "";
      const emailInput = document.getElementById("loginEmail");
      if (emailInput && email) emailInput.value = email;
      throw new Error(
        `An account already exists for ${email || "this email"}. Sign in once with Email & Password or Facebook now — we'll automatically link Google to your existing wallet.`
      );
    }
    throw error;
  }
}

export async function signInWithFacebook() {
  try {
    const cred = await signInWithPopup(auth, facebookProvider);
    await applyPendingLinkIfAny(cred.user);
    try {
      await callInitializeUserProfile({
        email: cred.user.email || "",
        displayName: cred.user.displayName || "",
        authProvider: "facebook.com"
      });
    } catch (err) {
      console.warn("initializeUserProfile post-Facebook sign-in note:", err.message);
    }
    return cred.user;
  } catch (error) {
    if (error?.code === "auth/account-exists-with-different-credential") {
      pendingLinkCredential = FacebookAuthProvider.credentialFromError(error);
      const email = error?.customData?.email || "";
      const emailInput = document.getElementById("loginEmail");
      if (emailInput && email) emailInput.value = email;
      throw new Error(
        `An account already exists for ${email || "this email"}. Sign in once with Google or Email & Password now — we'll automatically link Facebook to your existing account and USD wallet.`
      );
    }
    throw error;
  }
}

// --- 6. Cloud Firestore Helper Functions (now modular) ---
export async function getDocument(collectionName, docId) {
  // Use modular collection and doc functions
  const docRef = doc(db, collectionName, docId);
  try {
    // Use modular getDoc function
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      console.log(`DEBUG FS: Document '${docId}' from '${collectionName}' found.`);
      const data = docSnap.data();
      console.log(`DEBUG FS: Document data for '${docId}':`, data);
      console.log(`DEBUG FS: Value of 'currentBalance' property in fetched data:`, data.currentBalance);
      console.log(`DEBUG FS: Value of 'planid' property in fetched data:`, data.planid); // Specific log for 'planid' from Firestore
      console.log(`DEBUG FS: Value of 'Currency' property in fetched data:`, data.Currency); // Specific log for 'Currency' from Firestore
      return data;
    } else {
      console.warn(`DEBUG FS: No such document '${docId}' in collection '${collectionName}'!`);
      return null;
    }
  } catch (error) {
    console.error(`DEBUG FS: Error getting document '${docId}' from '${collectionName}':`, error.message);
    throw error;
  }
}

export async function getCollectionDocs(collectionName) {
  // Use modular collection and getDocs functions
  const colRef = collection(db, collectionName);
  try {
    const querySnapshot = await getDocs(colRef);
    const docs = [];
    querySnapshot.forEach((d) => { // Renamed doc to d to avoid conflict with imported doc
      docs.push({ id: d.id, ...d.data() });
    });
    console.log(`DEBUG FS: Fetched ${docs.length} documents from collection '${collectionName}'.`);
    return docs;
  } catch (error) {
    console.error(`DEBUG FS: Error getting documents from collection '${collectionName}':`, error.message);
    throw error;
  }
}

export async function getLearningContentByCriteria(moduleType, imageStatus) {
  // Use modular collection, query, and where functions
  const learningContentRef = collection(db, "learningContent");
  const q = query(
      learningContentRef,
      where("MODULETYPE", "==", moduleType),
      where("imageStatus", "==", imageStatus)
  );

  try {
    const querySnapshot = await getDocs(q);
    const content = [];
    querySnapshot.forEach((d) => { // Renamed doc to d
      content.push({ id: d.id, ...d.data() });
    });
    console.log(`DEBUG FS: Fetched ${content.length} learning content documents for MODULETYPE: ${moduleType}, imageStatus: ${imageStatus}.`);
    return content;
  } catch (error) {
    console.error("DEBUG FS: Error querying learning content:", error.message);
    throw error;
  }
}
