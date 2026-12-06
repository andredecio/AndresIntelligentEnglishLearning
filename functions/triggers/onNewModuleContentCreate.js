import * as functions from 'firebase-functions/v1';
import { regionalFunctions } from '../config.js'; 
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage'; 
import { generateAudioAndUpload } from '../helpers/generateAudioAndUpload.js';
import { getPhonemeIDsFromSyllableIPA } from '../helpers/ipaUtils.js';
import { processModuleImageGeneration } from '../helpers/processModuleImageGeneration.js';

if (getApps().length === 0) initializeApp();

function splitIpaIntoSyllables(ipa) {
    if (!ipa) return [];
    // Convert stress marks and slashes to dots and split strictly on dots
    const cleanIpa = ipa.replace(/[ˈˌ\/]/g, '.');
    return cleanIpa.split('.').map(s => s.trim()).filter(Boolean);
}

export const onNewModuleContentCreate = regionalFunctions.runWith({
    timeoutSeconds: 540, failurePolicy: true
}).firestore.document('learningContent/{docId}').onCreate(async (snap, ctx) => {
    const data = snap.data();
    const docId = ctx.params.docId;
    const db = getFirestore();
    const bucket = getStorage().bucket(); 

    const age = Date.now() - Date.parse(ctx.timestamp);
    if (age > 1000 * 60 * 60 * 24 * 2) return null;

    if (data.LESSON_ID) {
        try {
            await db.collection("LESSON").doc(data.LESSON_ID).update({
                MODULEID_ARRAY: FieldValue.arrayUnion(docId)
            });
        } catch (err) {
            throw new Error(`Failed to update LESSON: ${err.message}`);
        }
    }

    if (data.MODULETYPE === 'VOCABULARY') {
        try {
            let ipa = data.IPA || null;
            if (ipa) {
                const audioPath = `word_audio/word_${docId}.mp3`;
                const fileRef = bucket.file(audioPath);
                const [audioExists] = await fileRef.exists();

                let audio = null;
                if (!audioExists) {
                    audio = await generateAudioAndUpload(data.TITLE, ipa, data.ttsRespelling || "", `word_${docId}`, 'word_audio/');
                } else {
                    audio = `https://storage.googleapis.com/${bucket.name}/${audioPath}`;
                }

                const payload = { IPA: ipa };
                if (audio) payload.audioUrl = audio;

                // 👉 Prevent double processing by skipping if generator already populated it
                if (!data.MODULEID_ARRAY || data.MODULEID_ARRAY.length === 0) {
                    const syllables = splitIpaIntoSyllables(ipa);
                    const syllableIDs = [];
                    const syllColl = db.collection('syllables');
                    const batch = db.batch();

                    for (const syl of syllables) {
                        const sylId = syl.replace(/[.#$/[\]]/g, '_').toLowerCase();
                        const existingDoc = await syllColl.doc(sylId).get();
                        if (!existingDoc.exists) {
                            const sylAudio = await generateAudioAndUpload(syl, syl, "", `syllable_${sylId}`, 'syllable_audio/');
                            const phIds = getPhonemeIDsFromSyllableIPA(syl);
                            batch.set(syllColl.doc(sylId), {
                                MODULEID: sylId, MODULETYPE: 'SYLLABLE', TITLE: syl, IPA: syl,
                                audioUrl: sylAudio || null, MODULEID_ARRAY: phIds,
                                createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
                                normalizedTitle: syl.toLowerCase()
                            });
                        }
                        syllableIDs.push(sylId);
                    }

                    if (syllableIDs.length > 0) {
                        await batch.commit();
                        payload.MODULEID_ARRAY = FieldValue.arrayUnion(...syllableIDs);
                    }
                }
                await snap.ref.update(payload);
            }
        } catch (err) {
            throw err;
        }
    }

    if (data.MODULETYPE === 'LISTENINGSPEAKING') {
        const audioPath = `ListeningSpeaking_audio/word_${docId}.mp3`;
        const fileRef = bucket.file(audioPath);
        const [audioExists] = await fileRef.exists();

        let audio = null;
        if (!audioExists) {
            audio = await generateAudioAndUpload(data.DESCRIPTION, "", "", `word_${docId}`, 'ListeningSpeaking_audio/');
        } else {
            audio = `https://storage.googleapis.com/${bucket.name}/${audioPath}`;
        }
        if (audio) await snap.ref.update({ audioUrl: audio });
    }

    if (data.imageStatus === 'pending') {
        const imagePath = `module_images/${docId}.png`;
        const imageRef = bucket.file(imagePath);
        const [imageExists] = await imageRef.exists();

        if (!imageExists) {
            await processModuleImageGeneration(snap);
        } else {
            const imageUrl = `https://storage.googleapis.com/${bucket.name}/${imagePath}`;
            await snap.ref.update({ IMAGEURL: imageUrl, imageStatus: 'completed' });
        }
    }
    return null;
});
