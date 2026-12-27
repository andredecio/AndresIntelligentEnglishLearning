// functions/index.js — Clean Modern 3-Layer AI Learning Backend (ESM)
import { initializeApp, getApps } from "firebase-admin/app";

if (getApps().length === 0) {
  initializeApp();
}

// --- Admin Custom Claims Utility ---
export { setAdminClaims } from "./helpers/setAdminClaims.js";

// --- Essential Account & Pricing Triggers ---
export { markUserAsDeletedInFirestore } from "./triggers/markUserAsDeletedInFirestore.js";
export { recalculateCustomerPrices } from "./triggers/recalculateCustomerPrices.js";

// --- USD Pay-As-You-Go Wallet, FX Rates, Referrals, Account Closure & Stripe Payment Functions ---
export {
  initializeUserProfile,
  getWalletOverview,
  updateWalletPreferences,
  savePlacementProfile,
  adminCreditWallet,
  seedUsdPricing
} from "./billing/walletFunctions.js";
export { refreshExchangeRates } from "./billing/exchangeRates.js";
export {
  createTopUpCheckoutSession,
  confirmTopUpCheckoutSession,
  createCardSetupSession,
  stripeWebhook,
  handleTopUpAction,
  processScheduledTopUps
} from "./billing/stripePayments.js";
export {
  setAdvocateTier,
  creditReferralEarnings,
  convertEarningsToWallet,
  requestReferralPayout,
  createConnectOnboardingLink
} from "./billing/referralFunctions.js";
export {
  sendCefrCertificateEmail,
  handleCertificateUnsubscribe
} from "./billing/certificateEmail.js";
export {
  requestAccountClosure,
  cancelAccountClosure,
  processAccountClosures
} from "./billing/accountClosure.js";

// --- Layer 1 & Layer 2 Lesson Studio, Genie, Word-Clearing & CDN Functions ---
export { validateCustomCurriculumItem } from "./lessonStudio/validateCustomItem.js";
export { prepareMainText } from "./lessonStudio/prepareMainText.js";
export { inspectVocabulary } from "./lessonStudio/inspectVocabulary.js";
export { compileLessonPayload } from "./lessonStudio/compileLessonPayload.js";
export { getLessonPayloadCdn } from "./lessonStudio/getLessonPayloadCdn.js";
export { askStudioGuide } from "./lessonStudio/studioGuideAi.js";
export { lookupWordClearing, evaluateWordClearingSentence } from "./lessonStudio/wordClearing.js";

// --- Layer 3 Advanced AI, Google Classroom Sync, Grading Sweeper & Lesson Exports ---
export { gradeAcousticQuiz, lessonChatTurn } from "./lessonStudio/advancedAiFunctions.js";
export { askStudentGuide } from "./lessonStudio/studentGuideAi.js";
export {
  publishLessonToClassroom,
  publishIntakeLevelCheckToClassroom,
  submitIntakePlacementResult,
  updateStudentCefrGroup,
  verifyClassroomBeforeRemoval,
  syncCourseClassroomRoster,
  submitLessonGradeToClassroom,
  exchangeClassroomAuthCode,
  saveLessonProgressCheckpoint,
  beaconLessonProgress,
  sweepTimedOutLessonAttempts
} from "./lessonStudio/classroomLessonSync.js";
export { exportLessonPdf, exportLessonPptx, exportLessonGoogleSlides } from "./lessonStudio/exportLessonFunctions.js";
