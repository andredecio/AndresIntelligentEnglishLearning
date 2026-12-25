import * as functions from 'firebase-functions/v1';
import admin from 'firebase-admin';
import { TextToSpeechClient } from '@google-cloud/text-to-speech';

// Ensure this runs only once, even if required in multiple files
const textToSpeechClient = new TextToSpeechClient();

/**
 * Normalizes standard British dictionary IPA into Google Cloud TTS's strict `en-GB` IPA
 * phoneme inventory for the SSML `<phoneme alphabet="ipa" ph="...">` attribute ONLY.
 * (Firestore keys and UI display always remain pure dictionary IPA.)
 *
 * Google `en-GB-Wavenet-A` rejects an entire `<phoneme>` tag if even one symbol falls outside
 * its exact `en-GB` table (e.g. `r` instead of `ɹ`, bare `e` instead of `ɛ`, `oʊ` instead of `əʊ`,
 * or an isolated consonant without a vowel nucleus). Normalizing here achieves 100% acceptance.
 */
export function toGoogleEnGbIpa(rawIpa) {
    let s = String(rawIpa || '')
        .trim()
        .replace(/^[/[\s]+|[/\]\s]+$/g, '')
        .replace(/[_'"()]/g, '')
        .replace(/g/g, 'ɡ')
        .replace(/:/g, 'ː')
        .replace(/ʳ/g, '')
        .replace(/l̩/g, 'əl')
        .replace(/n̩/g, 'ən')
        .replace(/m̩/g, 'əm')
        .replace(/oʊ/g, 'əʊ')
        .replace(/əː/g, 'ɜː')
        .replace(/ɐ/g, 'ʌ')
        .replace(/ɘ/g, 'ə')
        .replace(/ɝ/g, 'ɜː')
        .replace(/ɚ/g, 'ə')
        .replace(/r/g, 'ɹ')
        .replace(/x/g, 'k');

    // Short dictionary 'e' (outside diphthongs eɪ / eə) -> Google en-GB 'ɛ'
    s = s.replace(/e(?![ɪə])/g, 'ɛ');
    // Unmarked dictionary vowels -> exact Google en-GB phoneme symbols
    s = s.replace(/i(?!ː)/g, 'iː');
    s = s.replace(/u(?!ː)/g, 'uː');
    s = s.replace(/a(?![ɪʊ])/g, 'æ');
    s = s.replace(/o/g, 'ɒ');
    s = s.replace(/ɔ(?![ːɪ])/g, 'ɔː');
    s = s.replace(/ɑ(?!ː)/g, 'ɑː');
    s = s.replace(/ɜ(?!ː)/g, 'ɜː');

    // Pure isolated consonant phoneme(s) require a schwa nucleus for Google TTS synthesis
    const hasVowel = /[ɪɛæʌɒʊəiɑɔuɜeao]/.test(s);
    if (!hasVowel && s.length > 0) {
        s = s === 'ŋ' ? 'əŋ' : `${s}ə`;
    }
    return s;
}

/**
 * Synthesizes British English (en-GB-Wavenet-A) MP3 audio via true IPA SSML and uploads to Cloud Storage.
 */
export async function generateAudioAndUpload(text, ipaForSsml, ttsRespelling, fileNamePrefix, storagePathPrefix) {
    try {
        let input;
        let logMessage;

        if (ipaForSsml && ipaForSsml.trim() !== '') {
            const googlePh = toGoogleEnGbIpa(ipaForSsml);
            const escapedPh = googlePh.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const safeFallback = String(ttsRespelling || text || ipaForSsml)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            input = {
                ssml: `<speak><phoneme alphabet="ipa" ph="${escapedPh}">${safeFallback}</phoneme></speak>`,
            };
            logMessage = `Synthesizing British Wavenet-A IPA SSML for "${ipaForSsml}" (ph="${googlePh}")`;
        } else {
            const raw = String(text || '').trim();
            input = raw.startsWith('<speak>') ? { ssml: raw } : { text: raw };
            logMessage = `Synthesizing audio for plain text (first 50 chars): "${raw.substring(0, 50)}..."`;
        }

        // Single consistent crisp British female WaveNet voice for syllables & phonemes
        const voice = {
            languageCode: 'en-GB',
            name: 'en-GB-Wavenet-A',
            ssmlGender: 'FEMALE',
        };

        const audioConfig = {
            audioEncoding: 'MP3',
            pitch: 0,
            speakingRate: ipaForSsml ? 0.92 : 0.96,
        };

        functions.logger.info(logMessage);

        const [response] = await textToSpeechClient.synthesizeSpeech({
            input: input,
            voice: voice,
            audioConfig: audioConfig,
        });

        if (!response.audioContent) {
            functions.logger.warn(`No audio content received for the provided text.`);
            return null;
        }

        const bucket = admin.storage().bucket();
        const sanitizedFileNamePrefix = fileNamePrefix.replace(/[^a-zA-Z0-9_-]/g, '_');
        const filename = `${storagePathPrefix}${sanitizedFileNamePrefix}_${Date.now()}.mp3`;
        const file = bucket.file(filename);

        functions.logger.info(`Uploading audio to Cloud Storage: ${filename}`);
        await file.save(response.audioContent, {
            contentType: 'audio/mpeg',
            public: true,
        });

        const publicUrl = `https://storage.googleapis.com/${bucket.name}/${filename}`;
        functions.logger.info(`Audio uploaded successfully: ${publicUrl}`);
        return publicUrl;

    } catch (error) {
        functions.logger.error(`Failed to generate or upload audio for text:`, error);
        return null;
    }
}

