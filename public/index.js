// js/index.js — Version 1.01 for webpage logic (now using Modular ES Modules)

// --- Import necessary Firebase modules ---
// Import the initialized 'auth' and 'db' instances and social auth helpers from central Firebase services.
import { auth, db, signInWithGoogle, signInWithFacebook, callInitializeUserProfile } from './firebase-services.js'; // Adjust path if firebase-services.js is elsewhere

// Import specific functions from the Firebase Authentication SDK.
// IMPORTANT: Using Firebase SDK v12.3.0 from CDN.
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInAnonymously,
    sendEmailVerification,
    signOut
} from 'https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js';

// Import specific functions from the Firebase Firestore SDK.
// IMPORTANT: Using Firebase SDK v12.3.0 from CDN.
import {
    collection,
    doc,
    setDoc,
    serverTimestamp // Import serverTimestamp directly
} from 'https://www.gstatic.com/firebasejs/12.3.0/firebase-firestore.js';

// Import UI utility functions from ui-utilities.js.
import { displayError, clearError } from './ui-utilities.js';


document.addEventListener('DOMContentLoaded', () => {
    // 'auth', 'db', 'displayError', 'clearError', and Firebase SDK functions
    // are now imported directly, so no need for global access.

    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const signInEmailButton = document.getElementById('signInEmailButton');
    const signUpEmailButton = document.getElementById('signUpEmailButton');
    const signInGoogleButton = document.getElementById('signInGoogleButton');
    const signInFacebookButton = document.getElementById('signInFacebookButton');
    const signInAnonymousButton = document.getElementById('signInAnonymousButton');
    const errorMessageDiv = document.getElementById('error-message');

    // This is a local helper function specific to index.js, so it remains here.
    const getAuthErrorMessage = (errorCode) => {
        switch (errorCode) {
            case 'auth/invalid-email': return 'Please enter a valid email address.';
            case 'auth/user-disabled': return 'This account has been disabled.';
            case 'auth/user-not-found': return 'No account found with this email.';
            case 'auth/wrong-password': return 'Incorrect password.';
            case 'auth/invalid-credential': return 'Invalid email or password.';
            case 'auth/email-already-in-use': return 'Email already in use.';
            case 'auth/weak-password': return 'Password must be at least 6 characters.';
            case 'auth/network-request-failed': return 'Network error. Check your connection.';
            case 'auth/popup-closed-by-user': return 'Sign-in popup was closed before completing.';
            case 'auth/popup-blocked': return 'Browser blocked the sign-in popup. Please allow popups for this site.';
            case 'auth/account-exists-with-different-credential':
                return 'An account already exists with this email using a different sign-in provider (e.g., Email or Google). Please sign in with that method.';
            default: return `Unknown error: ${errorCode}`;
        }
    };

    // 🔹 Sign-Up Flow
    signUpEmailButton.addEventListener('click', async () => {
        // Using imported clearError
        clearError(errorMessageDiv);
        const email = emailInput.value.trim();
        const password = passwordInput.value;

        console.log("🔵 Sign-up button clicked");

        if (!email || !password) {
            console.log("⚠️ Missing email or password");
            // Using imported displayError
            displayError(errorMessageDiv, 'Please enter both email and password.');
            return;
        }

        if (password.length < 6) {
            console.log("⚠️ Password too short");
            // Using imported displayError
            displayError(errorMessageDiv, 'Password must be at least 6 characters long.');
            return;
        }

        try {
            sessionStorage.setItem("signingUp", "true");

            console.log("🔧 Creating Firebase Auth user...");
            // Use the modular 'createUserWithEmailAndPassword' function, passing the 'auth' instance
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;
            console.log("✅ User created:", user.uid);

            if (user.email) {
                console.log("📄 Creating Firestore user document...");
                // Use modular Firestore functions: collection, doc, setDoc, serverTimestamp
                const userDocRef = doc(db, "users", user.uid); // Create a document reference
                await setDoc(userDocRef, { // Use setDoc with the reference
                    email: user.email,
                    createdAt: serverTimestamp(), // Use imported serverTimestamp
                    authProvider: 'emailpassword',
                });
                console.log("✅ Firestore user document created.");
            }

            try {
                console.log("📤 Sending verification email...");
                // Use the modular 'sendEmailVerification' function
                await sendEmailVerification(user);
                console.log("✅ Verification email sent to:", user.email);
            } catch (emailError) {
                console.error("❌ Failed to send verification email:", emailError);
            }

            sessionStorage.removeItem("signingUp");
            // Use the modular 'signOut' function, passing the 'auth' instance
            await signOut(auth);
            console.log("👋 User signed out after registration.");

            window.location.href = 'verify_email_notice.html';

        } catch (error) {
            console.error("❌ Sign-up failed:", error);
            // Using imported displayError
            displayError(errorMessageDiv, `Sign-up failed: ${getAuthErrorMessage(error.code)}`);
            sessionStorage.removeItem("signingUp");
        }
    });

    // 🔹 Sign-In Flow
    signInEmailButton.addEventListener('click', async () => {
        // Using imported clearError
        clearError(errorMessageDiv);
        const email = emailInput.value.trim();
        const password = passwordInput.value;

        console.log("🔵 Sign-in button clicked");

        if (!email || !password) {
            console.log("⚠️ Missing email or password");
            // Using imported displayError
            displayError(errorMessageDiv, 'Please enter both email and password.');
            return;
        }

        try {
            // Use the modular 'signInWithEmailAndPassword' function, passing the 'auth' instance
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;
            console.log("✅ Signed in:", user.uid);

            if (!user.emailVerified) {
                console.warn("⚠️ Email not verified");
                // Use the modular 'signOut' function, passing the 'auth' instance
                await signOut(auth);
                // Using imported displayError
                displayError(errorMessageDiv, 'Please verify your email before signing in.');
                return;
            }

            try {
                await callInitializeUserProfile({ email: user.email || "", authProvider: "emailpassword" });
            } catch (initErr) {
                console.warn("Profile init note:", initErr.message);
            }

            window.location.href = 'AdminSystem.html';

        } catch (error) {
            console.error("❌ Sign-in failed:", error);
            // Using imported displayError
            displayError(errorMessageDiv, `Sign-in failed: ${error.code ? getAuthErrorMessage(error.code) : error.message}`);
        }
    });

    // 🔹 Google Sign-In
    if (signInGoogleButton) {
        signInGoogleButton.addEventListener('click', async () => {
            clearError(errorMessageDiv);
            try {
                const user = await signInWithGoogle();
                console.log("✅ Signed in with Google:", user.uid);
                window.location.href = 'AdminSystem.html';
            } catch (error) {
                console.error("❌ Google sign-in failed:", error);
                const msg = error.code === 'auth/invalid-credential'
                    ? (error.message || 'Google OAuth configuration error (invalid client secret).')
                    : (error.code ? getAuthErrorMessage(error.code) : error.message);
                displayError(errorMessageDiv, `Google sign-in failed: ${msg}`);
            }
        });
    }

    // 🔹 Facebook Sign-In
    if (signInFacebookButton) {
        signInFacebookButton.addEventListener('click', async () => {
            clearError(errorMessageDiv);
            try {
                const user = await signInWithFacebook();
                console.log("✅ Signed in with Facebook:", user.uid);
                window.location.href = 'AdminSystem.html';
            } catch (error) {
                console.error("❌ Facebook sign-in failed:", error);
                const msg = error.code === 'auth/invalid-credential'
                    ? (error.message || 'Facebook OAuth credential error.')
                    : (error.code ? getAuthErrorMessage(error.code) : error.message);
                displayError(errorMessageDiv, `Facebook sign-in failed: ${msg}`);
            }
        });
    }

    // 🔹 Anonymous Sign-In
    if (signInAnonymousButton) {
        signInAnonymousButton.addEventListener('click', async () => {
            // Using imported clearError
            clearError(errorMessageDiv);
            console.log("🟢 Continue as Guest clicked");

            try {
                // Use the modular 'signInAnonymously' function, passing the 'auth' instance
                const userCredential = await signInAnonymously(auth);
                const user = userCredential.user;
                console.log("✅ Signed in anonymously:", user.uid);

                window.location.href = 'AdminSystem.html';

            } catch (error) {
                console.error("❌ Anonymous sign-in failed:", error);
                // Using imported displayError
                displayError(errorMessageDiv, `Guest sign-in failed: ${getAuthErrorMessage(error.code)}`);
            }
        });
    }
});
