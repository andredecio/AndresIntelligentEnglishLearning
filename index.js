import { genkit, z } from 'genkit';
import { googleAI, gemini20Flash } from '@genkit-ai/googleai';

// Initialize Genkit with the Google AI plugin
const ai = genkit({
  plugins: [googleAI()],
  model: gemini20Flash, // Set Gemini 2.0 Flash as the default model
});

// Define your first test Flow
export const helloFlow = ai.defineFlow(
  {
    name: 'helloFlow',
    inputSchema: z.string(),
    outputSchema: z.string(),
  },
  async (name) => {
    const response = await ai.generate(`Say hello to my student, ${name}!`);
    return response.text;
  }
);
