// js/AdminSystem_Auth.js (MODULARIZED VERSION)
// This module handles authentication, authorization (admin claims, payment plan, credit),
// and UI state for the Admin System, using Firebase Modular SDK.

// --- Import necessary Firebase modules ---
// Import the initialized 'auth' instance and helper functions from your central Firebase services file.
import {
    auth,
    observeAuthState,
    signInUserWithEmailAndPassword,
    signInWithGoogle,
    signInWithFacebook,
    signOutCurrentUser
} from './firebase-services.js'; // Adjust path if firebase-services.js is elsewhere

// Import UI utility functions.
import { displayError, showErrorPopup } from './ui-utilities.js'; // Adjust path if ui-utilities.js is elsewhere
import { ensureFxRatesLoaded, formatMoneyFromUsd, setDisplayCurrencyLocal } from './js/currencyHelper.js?v=wallet1';
import { WalletModal } from './js/WalletModal.js?v=tiers7';


document.addEventListener('DOMContentLoaded', () => {
    // --- References to HTML Elements ---
    const authSection = document.getElementById('authSection');
    const loginForm = document.getElementById('loginForm');
    const loginEmailInput = document.getElementById('loginEmail');
    const loginPasswordInput = document.getElementById('loginPassword');
    const loginErrorDiv = document.getElementById('loginError');
    const loadingSpinner = document.getElementById('loadingSpinner');
    const generatorSection = document.getElementById('generatorSection');
    const logoutButton = document.getElementById('logoutButton');
    const manageContentBtn = document.getElementById('manageContentBtn');
    const adminGoogleSignInBtn = document.getElementById('adminGoogleSignInBtn');
    const adminFacebookSignInBtn = document.getElementById('adminFacebookSignInBtn');
    const walletBalanceValue = document.getElementById('walletBalanceValue');
    const walletZeroNotice = document.getElementById('walletZeroNotice');
    const walletZeroAmount = document.getElementById('walletZeroAmount');
    const openWalletBtn = document.getElementById('openWalletBtn');
    const zeroNoticeTopUpBtn = document.getElementById('zeroNoticeTopUpBtn');
    const userEmailBadge = document.getElementById('userEmailBadge');

    const walletModal = window.__sharedWalletModal || new WalletModal();
    window.__sharedWalletModal = walletModal;

    let cachedBalanceUsd = 0;
    let cachedIsAdmin = false;

    const renderWalletReadout = () => {
        if (walletBalanceValue) {
            walletBalanceValue.textContent = formatMoneyFromUsd(cachedBalanceUsd);
        }
        if (walletZeroAmount) {
            walletZeroAmount.textContent = formatMoneyFromUsd(0);
        }
        if (walletZeroNotice) {
            walletZeroNotice.classList.toggle('hidden', cachedBalanceUsd > 0 || cachedIsAdmin);
        }
    };

    if (openWalletBtn) {
        openWalletBtn.addEventListener('click', () => walletModal.open({ initialTab: 'topup' }));
    }
    if (zeroNoticeTopUpBtn) {
        zeroNoticeTopUpBtn.addEventListener('click', () => walletModal.open({ initialTab: 'topup' }));
    }

    window.addEventListener('aiLearning:walletUpdated', (e) => {
        if (typeof e.detail?.currentBalanceUsd === 'number') {
            cachedBalanceUsd = e.detail.currentBalanceUsd;
            if (window.__currentStudioUser?.profile) {
                window.__currentStudioUser.profile.currentBalance = cachedBalanceUsd;
            }
        }
        renderWalletReadout();
    });

    window.addEventListener('aiLearning:currencyChanged', () => {
        renderWalletReadout();
    });

    // Flag to prevent multiple UI updates if observeAuthState fires rapidly or during initial load
    let isProcessingAuth = false;

    // --- Firebase Authentication State Listener ---
    // Use the modular 'observeAuthState' helper function from firebase-services.js.
    observeAuthState(async (augmentedUser) => {
        if (isProcessingAuth) return;
        isProcessingAuth = true;

        if (augmentedUser) {
            try {
                const customClaims = augmentedUser.customClaims || {};
                const userProfile = augmentedUser.profile || {};

                const isAdmin = Boolean(customClaims.admin);
                const currentBalance = typeof userProfile.currentBalance === 'number' ? userProfile.currentBalance : 0;
                const currency = userProfile.currency || 'USD';
                const isInCredit = currentBalance > 0;

                // Pure Pay-As-You-Go USD Wallet model:
                // Authenticated teachers can always sign in, view their USD wallet, manage courses/lessons,
                // and create $0.00 tab-only clones. AI generation enforces credit pre-authorization server-side.
                const authorizedForAdminSystem = !augmentedUser.isAnonymous;

                if (!authorizedForAdminSystem) {
                    showErrorPopup('Please sign in with Email, Google, or Facebook to access the Lesson Studio.');
                    await signOutCurrentUser();
                } else {
                    console.log(`Authorized ${isAdmin ? 'Admin' : 'Teacher'} (${augmentedUser.email}) — Wallet: $${currentBalance.toFixed(4)} ${currency}`);
                }

                // Expose current augmented user for shared LessonBuilderModal
                window.__currentStudioUser = augmentedUser;
                cachedBalanceUsd = currentBalance;
                cachedIsAdmin = isAdmin;

                await ensureFxRatesLoaded();
                if (userProfile.displayCurrency) {
                    setDisplayCurrencyLocal(userProfile.displayCurrency);
                }
                renderWalletReadout();

                if (userEmailBadge) {
                    userEmailBadge.textContent = augmentedUser.email || augmentedUser.displayName || 'Teacher';
                }

                // --- UI UPDATE AFTER AUTHORIZATION ---
                const marbleBg = document.getElementById('marbleBgLayer');
                if (authorizedForAdminSystem) {
                    authSection.style.display = 'none';
                    generatorSection.style.display = 'flex';
                    if (marbleBg) marbleBg.style.backgroundImage = 'url("assets/marble-streaky-gold.webp")';
                    loginErrorDiv.textContent = '';

                    // Handle return from Stripe Checkout / Card Setup
                    const urlParams = new URLSearchParams(window.location.search);
                    const walletStatus = urlParams.get('wallet');
                    const returnedSessionId = urlParams.get('session_id') || '';
                    if (walletStatus) {
                        urlParams.delete('wallet');
                        urlParams.delete('session_id');
                        const cleanUrl = `${window.location.pathname}${urlParams.toString() ? '?' + urlParams.toString() : ''}`;
                        window.history.replaceState({}, '', cleanUrl);
                        if (walletStatus === 'success') {
                            walletModal.open({
                                initialTab: 'topup',
                                confirmSessionId: returnedSessionId,
                                bannerMsg: '✓ Top-up successful! Your updated credit balance is now live in your wallet.'
                            });
                        } else if (walletStatus === 'card_saved') {
                            walletModal.open({
                                initialTab: 'rules',
                                bannerMsg: 'Payment card saved securely with Stripe for Auto-Top-Up!'
                            });
                        } else if (walletStatus === 'cancelled') {
                            walletModal.open({
                                initialTab: 'topup',
                                bannerMsg: 'Stripe Checkout was cancelled — no charge was made.',
                                bannerIsError: true
                            });
                        }
                    }
                } else {
                    authSection.style.display = 'block';
                    generatorSection.style.display = 'none';
                    if (marbleBg) marbleBg.style.backgroundImage = 'url("assets/marble-black-gold-prestige.webp")';
                }

            } catch (error) {
                console.error("Error processing user data or custom claims:", error);
                loginErrorDiv.textContent = `Error during authorization check: ${error.message}`;
                // Use the modular 'signOutCurrentUser' helper function
                await signOutCurrentUser();
            } finally {
                if (loadingSpinner) {
                   loadingSpinner.classList.add('hidden');
                }
                isProcessingAuth = false;
            }
        } else {
            // User signed out or no user found
            authSection.style.display = 'block';
            generatorSection.style.display = 'none';
            const marbleBgOut = document.getElementById('marbleBgLayer');
            if (marbleBgOut) marbleBgOut.style.backgroundImage = 'url("assets/marble-black-gold-prestige.webp")';
            if (loadingSpinner) {
                loadingSpinner.classList.add('hidden');
            }
            console.log("User signed out or no user found.");
            isProcessingAuth = false;
        }
    });


    // --- Login Form Submission Handler ---
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const email = loginEmailInput.value;
        const password = loginPasswordInput.value;
        loginErrorDiv.textContent = '';
        loadingSpinner.classList.remove('hidden');

        try {
            // Use the modular 'signInUserWithEmailAndPassword' helper function
            await signInUserWithEmailAndPassword(email, password);
            console.log("Login attempt successful. Waiting for auth state change to process.");
        } catch (error) {
            console.error("Login Error:", error);
            // Use the imported 'displayError' utility
            displayError(loginErrorDiv, `Login failed: ${error.message}`);
            loadingSpinner.classList.add('hidden');
        }
    });


    // --- Social Sign-In Handlers (Google & Facebook) ---
    if (adminGoogleSignInBtn) {
        adminGoogleSignInBtn.addEventListener('click', async () => {
            if (loginErrorDiv) loginErrorDiv.textContent = '';
            if (loadingSpinner) loadingSpinner.classList.remove('hidden');
            try {
                await signInWithGoogle();
            } catch (error) {
                console.error("Google Login Error:", error);
                displayError(loginErrorDiv, `Google login failed: ${error.message}`);
                if (loadingSpinner) loadingSpinner.classList.add('hidden');
            }
        });
    }

    if (adminFacebookSignInBtn) {
        adminFacebookSignInBtn.addEventListener('click', async () => {
            if (loginErrorDiv) loginErrorDiv.textContent = '';
            if (loadingSpinner) loadingSpinner.classList.remove('hidden');
            try {
                await signInWithFacebook();
            } catch (error) {
                console.error("Facebook Login Error:", error);
                displayError(loginErrorDiv, `Facebook login failed: ${error.message}`);
                if (loadingSpinner) loadingSpinner.classList.add('hidden');
            }
        });
    }

    // --- Logout Button Handler ---
    logoutButton.addEventListener('click', async () => {
        try {
            // Use the modular 'signOutCurrentUser' helper function
            await signOutCurrentUser();
            console.log("User logged out successfully.");
        } catch (error) {
            console.error("Logout Error:", error);
        }
    });

    // Event listener for the "Manage Module Content" button
    if (manageContentBtn) {
        manageContentBtn.addEventListener('click', () => {
            window.location.href = 'ModuleContent.html'; // Standard browser global
        });
    }

    // Initial check for loading spinner display if auth state is still resolving
    // This check should use the imported 'auth' instance directly
    if (auth && auth.currentUser === null) {
        loadingSpinner.classList.remove('hidden');
    }
});
