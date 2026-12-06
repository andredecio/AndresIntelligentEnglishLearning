import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage'; // 👈 Added getStorage
import { generateAudioAndUpload } from './generateAudioAndUpload.js'; 
import { getPhonemeIDsFromSyllableIPA } from './ipaUtils.js';

if (getApps().length === 0) {
    initializeApp();
}

export async function parseAndLinkSyllables(ipa, ttsRespelling = '') {
    if (!ipa) return [];

    const normalizedIpa = ipa.replace(/[ˈˌ\/]/g, '.'); // Convert stress/slashes to dots
    const ipaWords = normalizedIpa.split(/\s+/).filter(Boolean);
    const respellingWords = ttsRespelling ? ttsRespelling.split(/\s+/).filter(Boolean) : [];

    const syllableIds = [];
    for (let w = 0; w < ipaWords.length; w++) {
        const ipaWord = ipaWords[w];
        const respellingWord = (respellingWords.length === ipaWords.length) ? respellingWords[w] : '';

        const ipaParts = ipaWord.split('.').map(s => s.trim()).filter(Boolean);
        const respellingParts = respellingWord ? respellingWord.split('-').map(s => s.trim()).filter(Boolean) : [];

        for (let i = 0; i < ipaParts.length; i++) {
            const syllableIpa = ipaParts[i];
            const syllableRespelling = (respellingParts.length === ipaParts.length) ? respellingParts[i] : syllableIpa;

            const id = await getOrCreateSyllableDocument(syllableIpa, syllableRespelling);
            if (id) syllableIds.push(id);
        }
    }
    return syllableIds; // Retains exact sequential order
}

export async function getOrCreateSyllableDocument(syllableIpa, ttsRespelling = '') {
    if (!syllableIpa) return null;

    const firestore = getFirestore();
    const bucket = getStorage().bucket(); // 👈 Direct storage reference
    
    const cleanId = syllableIpa.replace(/[ˈˌ\/]/g, '').trim(); 
    if (!cleanId) return null;

    const docRef = firestore.collection('syllables').doc(cleanId);
    const snap = await docRef.get();    

    // 🚀 STEP 1: Verify document exists AND the audio file physically exists in Storage
    let audioFileExists = false;
    if (snap.exists && snap.data().audioUrl) {
        const fileRef = bucket.file(`syllable_audio/syllable_${cleanId}.mp3`);
        [audioFileExists] = await fileRef.exists(); //
    }

    // 👉 Only skip if both the database and the file are valid
    if (snap.exists && audioFileExists) {
        return snap.id;
    }

    // 🚀 STEP 2: Generate/Repair missing audio file
    const textToSpeak = ttsRespelling || cleanId;
    const audioUrl = await generateAudioAndUpload(
        textToSpeak, textToSpeak, textToSpeak, cleanId, 'syllable_audio/'
    );
    
    const phonemeIds = getPhonemeIDsFromSyllableIPA(cleanId);
    const docPayload = {
        MODULEID: cleanId,
        MODULETYPE: 'SYLLABLE',
        TITLE: cleanId,
        IPA: cleanId,
        DESCRIPTION: `Audio and details for the English syllable "${cleanId}".`,
        normalizedTitle: cleanId.toLowerCase(),
        audioUrl,
        MODULEID_ARRAY: phonemeIds,
        updatedAt: FieldValue.serverTimestamp(),
    };

    if (!snap.exists) {
        docPayload.createdAt = FieldValue.serverTimestamp();
        await docRef.set(docPayload);
    } else {
        await docRef.update(docPayload); // 👉 Repairs the dead database reference
    }

    return cleanId;
}