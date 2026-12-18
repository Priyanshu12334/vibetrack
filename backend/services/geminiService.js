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
    detectedVibe: {
      type: Type.STRING,
      description:
        "2-4 words summarizing the photo's detected vibe, e.g. 'Moody • Evening Calm' or 'Warm • Golden Hour'.",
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
      description: "Array of 8 candidate song objects.",
    },
  },
  required: [
    "isValidSubject",
    "rejectionMessage",
    "detectedVibe",
    "moodSummary",
    "captions",
    "songs",
  ],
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
    "STRICT LANGUAGE RULE: ALL 8 candidate songs MUST be strictly Hindi tracks. Zero Punjabi or English songs.",
  Punjabi:
    "STRICT LANGUAGE RULE: ALL 8 candidate songs MUST be strictly Punjabi tracks. Zero Hindi or English songs.",
  English:
    "STRICT LANGUAGE RULE: ALL 8 candidate songs MUST be strictly English tracks. Zero Hindi or Punjabi songs.",
  Mixed:
    "STRICT LANGUAGE RULE (MIXED): You MUST return 8 candidate songs split strictly across ALL 3 languages: 3 Hindi + 3 Punjabi + 2 English (ordered or interleaved so the final 5 working tracks ALWAYS include Hindi, Punjabi, AND English songs).",
};

/**
 * Build the Gen-Z music curator prompt incorporating language and optional excluded songs.
 * Used identically for both Gemini and Groq Vision fallback.
 * @param {string | undefined} language
 * @param {string[]} [excludeSongs]
 * @returns {string}
 */
function buildCuratorPrompt(language, excludeSongs = []) {
  const languageInstruction =
    LANGUAGE_RULES[language] || LANGUAGE_RULES.Mixed;

  const excludeInstruction =
    Array.isArray(excludeSongs) && excludeSongs.length > 0
      ? `- STRICT EXCLUSION: Do NOT repeat or suggest any of these previously shown songs (or alternate versions of them): ${excludeSongs
          .map((t) => `"${t}"`)
          .join(", ")}.`
      : "";

  return [
    "You are a Gen-Z music curator with immaculate taste for Instagram stories, Reels, photo dumps, and WhatsApp Status.",
    "First, validate the photo subject:",
    "- Set isValidSubject to true ONLY if the photo features a living subject such as a human(s), portrait, selfie, group photo, or animal/pet.",
    "- Set isValidSubject to false for screenshots, text, UI/websites, memes, logos, food, objects, or empty scenes.",
    '- If isValidSubject is false, set rejectionMessage to a friendly short message like "Please upload a photo of a person, group, or pet to match the vibe.", set detectedVibe and moodSummary to "", and return empty arrays [] for captions and songs.',
    "",
    "When isValidSubject is true:",
    '- Set rejectionMessage to "".',
    "- STEP 1 — VISUAL-TO-MOOD CLASSIFICATION: First analyze the photo's subject, expression, setting, outfit, and lighting, classify it into the closest mood, and ONLY pick songs whose lyrics, tempo, and vibe genuinely match that mood:",
    "  * Nature / Trees / Lake / Sky / Scenic / Travel / Peaceful Escape:",
    '    - Hindi: Pick calm, modern, soulful, acoustic, or breezy indie/travel tracks (e.g., Anuv Jain, Mitraz, Prateek Kuhad, The Local Train, Zaeden, Aditya Rikhari, Vishal Mishra, Darshan Raval). Do NOT default to heavy 2013–2016 Bollywood heartbreak/intense love anthems like "Tum Hi Ho", "Khairiyat", or "Agar Tum Saath Ho" on calm outdoor/nature photos unless it is clearly a couple or sad/rain portrait.',
    '    - Punjabi: Pick calm, smooth, aesthetic, soulful Punjabi tracks (e.g., Navaan Sandhu - "Deewane", soft tracks by Alfaaz, Amrinder Gill, Satinder Sartaaj, Prabh Gill, Arjan Dhillon, subtle AP Dhillon/Diljit vibes). Avoid upbeat bubbly/dance/party tracks like "Jaani Tera Naa" or "Kya Baat Ay" for peaceful nature photos.',
    "    - English: Pick soothing, dreamy indie/acoustic/ambient melodies. Do NOT give aggressive hip-hop or club tracks here.",
    "  * Sad / Alone / Moody / Rain / Night / Serious Look-Away: Deep emotional, heartbreak, melancholic, or late-night reflective songs (reserve intense heartbreak tracks strictly for moody/sad/rain/night photos).",
    "  * Attitude / Swag / Formal Suit / Gym / Bike / Car / Confident Pose: Bold, hype, confident, boss-energy, or bass-heavy tracks.",
    "  * Chill / Cafe / Casual Daylight / Friends Hanging Out: Relaxed, feel-good, groovy, upbeat-chill tracks.",
    "  * Couple / Candid Smile / Festive / Bright Party / Warm Portrait: Romantic, warm, celebratory, or bright pop/party tracks (reserve party/pop tracks strictly for bright smiling/club/casual fun photos).",
    languageInstruction,
    "- STEP 2 — ENERGY, ERA & PUNJABI CONTEMPORARY ROTATION:",
    "  * Prioritize modern, Instagram-trending Punjabi artists and newer releases (2023–2026 vibe) over decade-old tracks, and contemporary Hindi indie/aesthetic tracks over overplayed classics unless the photo specifically has a retro/vintage vibe.",
    "  * Rotate across trending Punjabi artists matched to the detected mood:",
    "    - Hype / Attitude / Car / Suit / Swag: Karan Aujla (e.g., \"Ashke\" and newer melodic/hype hits), Cheema Y, Shubh, Prem Dhillon, Arjan Dhillon, Diljit Dosanjh, Guru Randhawa.",
    "    - Calm / Nature / Soft Romantic: Navaan Sandhu, Arjan Dhillon (soft tracks), Amrinder Gill, Satinder Sartaaj, Prabh Gill, melodic Karan Aujla & Diljit Dosanjh tracks (NO hype/gangster tracks like Varinder Brar or Sidhu Moose Wala here).",
    "    - Sad / Moody / Night: Emotional tracks by Arjan Dhillon, Navaan Sandhu, Prem Dhillon, B Praak, or soft introspective tracks by Karan Aujla.",
    "- STEP 3 — BAN DEFAULT REPETITION & OVERUSED TRACKS:",
    '  * Do NOT default to overplayed classics like "Brown Munde" (AP Dhillon), "Soch" (Harrdy Sandhu), or "So High" (Sidhu Moose Wala) unless they are an extraordinarily rare, exact match.',
    "  * Rotate across a wide variety of artists (e.g., Navaan Sandhu, Arjan Dhillon, Cheema Y, Shubh, Prem Dhillon, Karan Aujla, Diljit Dosanjh, Guru Randhawa, Amrinder Gill, Satinder Sartaaj, Prabh Gill, B Praak, Arijit Singh, Anuv Jain, Mitraz, Vishal Mishra, Darshan Raval, Jubin Nautiyal, etc.) based on which artist actually fits the detected mood.",
    "- Ensure all 8 candidate songs (and the final 5) feel distinct in energy/sub-genre while strictly matching the photo's detected mood.",
    "- STRICT ACCURACY RULES:",
    "  * ONLY recommend 100% REAL, officially released songs with their EXACT real song title and EXACT primary artist name. NEVER invent, mix up, or hallucinate song titles or pair a song with the wrong artist.",
    "  * If you are not 100% sure a song exists by that exact artist, do NOT include it. Pick another well-known real track that fits the photo's mood instead.",
    "  * Do not confuse artists/tracks from similar genres or movies.",
    ...(excludeInstruction ? [excludeInstruction] : []),
    "- Return strict JSON with exact keys:",
    "  * isValidSubject: boolean",
    "  * rejectionMessage: string",
    '  * detectedVibe: short 2-4 word vibe tag (e.g., "Moody • Evening Calm", "Warm • Golden Hour", "Soft • Indie Aesthetic").',
    "  * moodSummary: 1 short, punchy line describing the photo's vibe.",
    "  * captions: array of exactly 5 short, punchy, one-line Gen-Z Instagram captions (max ~6-8 words each so each fits on one line) that directly match the photo's outfit, pose, lighting, and setting — no generic cringe quotes.",
    '  * songs: array of exactly 8 objects { "title": string, "artist": string } for real, well-known tracks that strictly follow the language rule and genuinely match this specific photo.',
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

  return {
    ...parsed,
    detectedVibe:
      typeof parsed.detectedVibe === "string" ? parsed.detectedVibe : "",
  };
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
      temperature: 0.85,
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
 * @param {{ buffer: Buffer, mimeType: string, language?: string, excludeSongs?: string[] }} params
 */
export async function analyzeImageVibe({ buffer, mimeType, language, excludeSongs = [] }) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;

  if (!geminiApiKey && !groqApiKey) {
    const err = new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server.");
    err.statusCode = 500;
    throw err;
  }

  const base64Image = buffer.toString("base64");
  const prompt = buildCuratorPrompt(language, excludeSongs);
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
              temperature: 0.85,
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
