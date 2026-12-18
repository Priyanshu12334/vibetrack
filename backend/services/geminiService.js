import { GoogleGenAI, Type } from "@google/genai";

const MODEL_FALLBACK_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash",
];
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";
const RETRY_DELAY_MS = 1500;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isValidSubject: {
      type: Type.BOOLEAN,
      description:
        "True ONLY if the photo features a living subject (human, portrait, selfie, group photo, or animal/pet). False for screenshots, text, UI, memes, logos, food, objects, or empty scenes.",
    },
    rejectionMessage: {
      type: Type.STRING,
      description:
        "Friendly short message when isValidSubject is false; empty string when true.",
    },
    moodSummary: {
      type: Type.STRING,
      description: "1 short line describing the photo vibe.",
    },
    captions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Array of 5 short, one-line aesthetic captions.",
    },
    songs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          artist: { type: Type.STRING },
        },
        required: ["title", "artist"],
      },
      description: "Array of 7 candidate song objects.",
    },
  },
  required: ["isValidSubject", "rejectionMessage", "moodSummary", "captions", "songs"],
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isUnavailableError(err) {
  const status = err?.status ?? err?.statusCode;
  const msg = String(err?.message || "");
  return status === 503 || /503|UNAVAILABLE/i.test(msg);
}

const LANGUAGE_RULES = {
  Hindi:
    "STRICT LANGUAGE RULE: ALL 7 candidate songs MUST be strictly Hindi tracks. Zero Punjabi or English songs.",
  Punjabi:
    "STRICT LANGUAGE RULE: ALL 7 candidate songs MUST be strictly Punjabi tracks. Zero Hindi or English songs.",
  English:
    "STRICT LANGUAGE RULE: ALL 7 candidate songs MUST be strictly English tracks. Zero Hindi or Punjabi songs.",
  Mixed:
    "STRICT LANGUAGE RULE (MIXED): You MUST return 7 candidate songs split strictly across ALL 3 languages: 3 Hindi + 2 Punjabi + 2 English (ordered or interleaved so the final 5 working tracks ALWAYS include Hindi, Punjabi, AND English songs).",
};

const VIBE_HINTS = {
  Aesthetic: "dreamy, indie, soft, poetic, lo-fi, atmospheric",
  Romantic: "love, affectionate, heartfelt, warm, couple vibes",
  Sad: "heartbreak, emotional, melancholic, lonely, soulful",
  Chill: "relaxed, laid-back, easygoing, calm, evening drive",
  Swag: "confident, energetic, bold, attitude, hype, flex",
};

const VIBE_RULES = {
  Swag: 'HARD VIBE REQUIREMENT (Swag — confident, energetic, bold, attitude, hype, flex): ALL 7 tracks and ALL 5 captions MUST be hype, flex, energetic, bass-heavy tracks (e.g., "Ashke", "Pokito", "Jackpot", "Louis V", "Kaali Hoodie", "Kalaastar", "Wakhra Swag", "Timeless", "Daddy Cool"). DO NOT include slow, sad, or heartbreak songs.',
  Romantic:
    'HARD VIBE REQUIREMENT (Romantic — love, affectionate, heartfelt, warm, couple vibes): ALL 7 tracks and ALL 5 captions MUST be soft, love, soulful tracks (e.g., "High On You", "Ik Phul Motiya", "Deewane", "Arz Kiya Hai", "Jo Tum Mere Ho", "Deewaniyat", "Qubool", "Die With A Smile", "Birds of a Feather"). DO NOT include breakup, sad, or heartbreak songs.',
  Sad: 'HARD VIBE REQUIREMENT (Sad — heartbreak, emotional, melancholic, lonely, soulful): ALL 7 tracks and ALL 5 captions MUST be emotional, heartbreak tracks (e.g., "Barbaad", "Gehra Hua", "Fitratein", "Lose Control", "Siyaal", "Mirror Knows"). DO NOT include hype, party, or upbeat flex songs.',
  Chill:
    'HARD VIBE REQUIREMENT (Chill — relaxed, laid-back, easygoing, calm, evening drive): ONLY return smooth, relaxed, feel-good, lo-fi, effortless groove tracks and chill captions (e.g., "Kasturi", "Sitaare", "Espresso", "Saturn", "Never Left", "420 Miles", "Deewane"). STRICTLY FORBID sad, heartbreak, crying, melancholic, or emotional breakup songs (DO NOT include "Barbaad", "Gehra Hua", "Fitratein", "Lose Control", "Siyaal", "Mirror Knows").',
  Aesthetic:
    'HARD VIBE REQUIREMENT (Aesthetic — dreamy, indie, soft, poetic, lo-fi, atmospheric): ALL 7 tracks and ALL 5 captions MUST be dreamy, atmospheric, main-character tracks (e.g., "Birds of a Feather", "Beautiful Things", "Good Luck, Babe!", "Apple", "Dopamine", "No Shortcut", "Sitaare", "Deewane").',
};

const TRENDING_REFERENCE_POOL = [
  "2026 TRENDING INSTAGRAM REELS REFERENCE POOL (ONLY pick tracks from this pool that strictly match the selected language AND vibe — never pick a mismatched-mood song from this list):",
  '- Punjabi: Diljit Dosanjh ("Pokito"), Karan Aujla ("Ashke"), Cheema Y ("Jackpot", "Luxury", "Louis V", "Komagata Maru"), Shubh ("Never Left"), Guru Randhawa ("Dopamine"), Sidhu Moose Wala ("Kaali Hoodie", "Ghostface Killah"), Prem Dhillon ("Ik Phul Motiya", "Mirror Knows", "Siyaal", "Can\'t Stay Mad"), Jasmine Sandlas ("Laavan", "Jee Nai Lagda"), Arjan Dhillon ("No Shortcut", "420 Miles"), Jind Universe ("High On You"), Navaan Sandhu ("Deewane").',
  '- Hindi: Arijit Singh ("Gehra Hua", "Sitaare", "Kasturi", "Fitratein"), Neha Kakkar, Shreya Ghoshal, Jubin Nautiyal ("Barbaad"), Darshan Raval, Anuv Jain ("Arz Kiya Hai", "Jo Tum Mere Ho"), Vishal Mishra ("Deewaniyat", "Qubool"), Yo Yo Honey Singh ("Kalaastar"), Badshah ("Wakhra Swag"), King ("Daddy Cool").',
  '- English: Taylor Swift, Sabrina Carpenter ("Espresso", "Please Please Please"), Billie Eilish ("Birds of a Feather"), Chappell Roan ("Good Luck, Babe!"), The Weeknd ("Timeless"), Bruno Mars & Lady Gaga ("Die With A Smile"), Benson Boone ("Beautiful Things"), Teddy Swims ("Lose Control"), SZA ("Saturn"), Charli XCX ("Apple").',
].join("\n");

/**
 * Build the Gen-Z music curator prompt incorporating optional language and vibe filters.
 * Used identically for both Gemini and Groq Vision fallback.
 * @param {string | undefined} language
 * @param {string | undefined} vibe
 * @returns {string}
 */
function buildCuratorPrompt(language, vibe) {
  const languageInstruction =
    LANGUAGE_RULES[language] || LANGUAGE_RULES.Mixed;

  const vibeOverride = vibe
    ? `STRICT OVERRIDE: The user has explicitly selected the vibe: '${vibe}' (${VIBE_HINTS[vibe]}). ALL recommended songs and ALL 5 captions MUST strictly match a '${vibe}' mood/energy, even if the photo itself looks different. Do NOT ignore this override.`
    : "Target vibe/aesthetic: match the natural mood of the photo using the trending reference pool.";

  const vibeInstruction = vibe ? VIBE_RULES[vibe] : "";

  return [
    "You are a Gen-Z music curator with immaculate taste for Instagram stories, Reels, and photo dumps.",
    "First, validate the photo subject:",
    "- Set isValidSubject to true ONLY if the photo features a living subject such as a human(s), portrait, selfie, group photo, or animal/pet.",
    "- Set isValidSubject to false for screenshots, text, UI/websites, memes, logos, food, objects, or empty scenes.",
    '- If isValidSubject is false, set rejectionMessage to a friendly short message like "Please upload a photo of a person, group, or pet to match the vibe.", set moodSummary to "", and return empty arrays [] for captions and songs.',
    "",
    "When isValidSubject is true:",
    '- Set rejectionMessage to "".',
    "- Analyze the photo's lighting, colors, outfit, pose, setting, energy, and emotion.",
    languageInstruction,
    vibeOverride,
    ...(vibeInstruction ? [vibeInstruction] : []),
    "- BOTH the language rule and vibe requirement are mandatory simultaneously.",
    TRENDING_REFERENCE_POOL,
    "- Return strict JSON with exact keys:",
    "  * isValidSubject: boolean",
    "  * rejectionMessage: string",
    `  * moodSummary: 1 short, punchy line describing the photo's vibe${vibe ? ` framed through the '${vibe}' mood` : ""}.`,
    `  * captions: array of exactly 5 short, punchy, one-line Gen-Z Instagram captions (max ~6-8 words each so each fits on one line) that match the photo's outfit/pose/lighting${vibe ? ` AND strictly reflect the '${vibe}' mood/energy` : ""} — no generic cringe quotes.`,
    `  * songs: array of exactly 7 objects { "title": string, "artist": string } prioritizing the 2026 trending reference pool above while strictly following BOTH the language rule and ${vibe ? `the '${vibe}' vibe override` : "the photo's mood"}.`,
  ].join("\n");
}

/**
 * Parse and validate the JSON response from either Gemini or Groq.
 * @param {string} rawText
 */
function parseVibeResponse(rawText) {
  if (!rawText) {
    throw new Error("Empty response received from vision provider.");
  }

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  const parsed = JSON.parse(cleaned);

  if (
    typeof parsed.isValidSubject !== "boolean" ||
    typeof parsed.rejectionMessage !== "string" ||
    typeof parsed.moodSummary !== "string" ||
    !Array.isArray(parsed.captions) ||
    !Array.isArray(parsed.songs)
  ) {
    throw new Error("Response did not match the expected JSON structure.");
  }

  return parsed;
}

/**
 * Fallback to Groq's OpenAI-compatible Vision API when all Gemini models fail.
 * @param {{ base64Image: string, mimeType: string, prompt: string }} params
 */
async function analyzeWithGroq({ base64Image, mimeType, prompt }) {
  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) {
    throw new Error("GROQ_API_KEY is not configured for fallback.");
  }

  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${groqApiKey}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model: GROQ_VISION_MODEL,
      temperature: 0.8,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64Image}`,
              },
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    const err = new Error(`Groq API responded with ${response.status}: ${errText}`);
    err.statusCode = response.status;
    throw err;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  return parseVibeResponse(content);
}

/**
 * Analyze an image buffer with Gemini (primary) and fall back to Groq Vision API if all Gemini models fail.
 * @param {{ buffer: Buffer, mimeType: string, language?: string, vibe?: string }} params
 */
export async function analyzeImageVibe({ buffer, mimeType, language, vibe }) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;

  if (!geminiApiKey && !groqApiKey) {
    const err = new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server.");
    err.statusCode = 500;
    throw err;
  }

  const base64Image = buffer.toString("base64");
  const prompt = buildCuratorPrompt(language, vibe);
  let lastError = null;

  if (geminiApiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiApiKey });

    for (const model of MODEL_FALLBACK_CHAIN) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                inlineData: {
                  mimeType,
                  data: base64Image,
                },
              },
              prompt,
            ],
            config: {
              responseMimeType: "application/json",
              responseSchema: RESPONSE_SCHEMA,
              temperature: 0.8,
            },
          });

          const parsed = parseVibeResponse(response.text);
          console.log(`Responded via Gemini (${model})`);
          return parsed;
        } catch (err) {
          lastError = err;
          if (isUnavailableError(err) && attempt === 0) {
            console.warn(
              `Gemini ${model} returned 503 UNAVAILABLE. Retrying in ${RETRY_DELAY_MS}ms...`
            );
            await sleep(RETRY_DELAY_MS);
            continue;
          }
          console.warn(`Gemini ${model} failed (${err.message}). Trying next fallback model...`);
          break;
        }
      }
    }
  }

  if (groqApiKey) {
    try {
      const parsed = await analyzeWithGroq({ base64Image, mimeType, prompt });
      console.log(`Fallback succeeded via Groq (${GROQ_VISION_MODEL})`);
      return parsed;
    } catch (groqErr) {
      console.error(`Groq fallback failed: ${groqErr.message}`);
      lastError = groqErr;
    }
  }

  const finalError = new Error(
    "Servers are a bit busy right now. Please try again in a few seconds."
  );
  finalError.statusCode = isUnavailableError(lastError) ? 503 : 500;
  throw finalError;
}
