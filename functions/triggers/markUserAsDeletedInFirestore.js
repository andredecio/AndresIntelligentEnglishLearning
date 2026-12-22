// --- Existing: Mark User as Deleted Function ---
// This function is triggered when a user is deleted from Firebase Authentication.
// It marks their corresponding Firestore document as deleted rather than removing it.
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js"; 
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

// Safe-guard Firebase Admin SDK initialization
if (getApps().length === 0) {
    initializeApp();
}

const handleUserDeletion = async (userRecord) => {
    const db = getFirestore();
    const userId = userRecord.uid;
    const userEmail = userRecord.email;

    functions.logger.log(`Auth user deletion detected for UID: ${userId}, Email: ${userEmail || 'N/A'}.`);

    const userDocRef = db.collection("users").doc(userId);

    try {
        const docSnapshot = await userDocRef.get();

        if (docSnapshot.exists) {
            await userDocRef.set({
                isDeleted: true,
                marketingConsent: false,
                marketingConsentAt: null,
                deletedAt: FieldValue.serverTimestamp(),
                "autoTopUp.mode": "manual",
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
            await userDocRef.collection("private").doc("classroom").delete().catch(() => {});
            functions.logger.log(`Firestore document for user ${userId} marked as deleted and private OAuth tokens cleared.`);
            return { status: "success", message: `Document for ${userId} marked as deleted.` };
        } else {
            functions.logger.log(`Firestore document for UID ${userId} not found. No marking needed as no data exists to retain.`);
            return { status: "success", message: `No document found for ${userId}.` };
        }
    } catch (error) {
        functions.logger.error(`Error marking user ${userId} as deleted in Firestore:`, error);
        throw new Error(`Failed to mark user as deleted: ${error.message}`);
    }
};

export const markUserAsDeletedInFirestore = regionalFunctions.auth.user().onDelete(handleUserDeletion);