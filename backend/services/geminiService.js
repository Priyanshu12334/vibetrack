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
    detectedVibe: {
      type: Type.STRING,
      description:
        "Exact vibe, lighting, setting, outfit, energy, and attitude visible in the photo (2-4 words, e.g. 'Moody • Night Drive' or 'Breezy • Daylight Hills').",
    },
    moodSummary: {
      type: Type.STRING,
      description:
        "1 short line describing the photo's mood, lighting, setting, outfit, and energy.",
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
      description: "Array of candidate song objects.",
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

function getLanguageRule(language, candidateCount) {
  if (language === "Hindi") {
    return `STRICT LANGUAGE RULE (100% PURE HINDI ONLY): ALL ${candidateCount} candidate songs MUST be 100% pure Hindi tracks (Bollywood / Indian Hindi Indie). ZERO Punjabi songs and ZERO English songs are allowed.`;
  }
  if (language === "Punjabi") {
    return `STRICT LANGUAGE RULE (100% PURE PUNJABI ONLY): ALL ${candidateCount} candidate songs MUST be 100% pure Punjabi tracks. ZERO Hindi or Bollywood songs (no Akhiyaan, Samjhawan, Kinna Sona, etc.) and ZERO English songs are allowed.`;
  }
  if (language === "English") {
    return `STRICT LANGUAGE RULE (100% PURE ENGLISH ONLY): ALL ${candidateCount} candidate songs MUST be 100% pure English tracks. ZERO Hindi songs and ZERO Punjabi songs are allowed.`;
  }

  const splitText =
    candidateCount >= 15
      ? "6 Hindi + 6 Punjabi + 3 English"
      : "4 Hindi + 4 Punjabi + 2 English";
  return `STRICT LANGUAGE RULE (MIXED): Only Mixed mode combines languages. Return ${candidateCount} candidate songs split strictly across ALL 3 languages: ${splitText} so the final 5 tracks contain exactly 4 Hindi/Punjabi tracks (positions #1-#4) and 1 fresh aesthetic English track (position #5).`;
}

function getLanguageSpecificGuidance(language) {
  if (language === "Hindi") {
    return [
      "  * Style descriptor (2024–2026 Instagram Aesthetic): Fresh Hindi indie & modern pop vibes like Talwiinder, Osho Jain, Paresh Pahuja, sufr / Arpit Bala, Mitraz, Aditya Rikhari, Darshan Raval (only calm/good-vibe, non-cringe tracks) tailored to the photo's exact vibe.",
      "  * ZERO Punjabi or English songs allowed in Hindi mode.",
      '  * STRICTLY BAN — NEVER suggest these Hindi songs: "Tum Hi Ho", "Judaai", "Kaise Hua", "Baarishein", "Raabta", "Agar Tum Saath Ho", "Channa Mereya", "Kho Gaye Hum Kahan", "Bulleya", "O Bedardeya", "Saari Duniya Jalaa Denge", "Husn", "Ik Lamha", "Jashn-E-Bahaaraa", "Kasoor", "Musafir", "Banjaara", "Kinna Sona", "Maan Meri Jaan", "Dooriyan", "Faasle", "Tere Bina", "Akhiyaan Gulaab", "Soch Na Sake", "Agar Ho Tum", "Pehla Pyaar", "Tu Hi Disda", "Rubaru", "Sahiba", "Bairan", "Khairiyat", "Ve Maahi", "Alag Aasmaan", "Tu Kahaan", "Iktara", "Iktara (Male Version)", "Sun Saathiya", "Dil Mere", "Nadaan Parinde", "Kahin To", "Phir Se Ud Chala", "Dil Chahta Hai", "Aao Milo Chalo", "Levels", "Pehli Dafa", "Tujhe Kitna Chahne Lage", "Matargashti", "Pehle Bhi Main", "Beh Chala", "Bekhayali", "Bol Na Halke Halke", "Tujhko Jo Paaya", "Intezaar", "Diamond", "Maahi", "Tujhe Bhula Diya", "Pehli Si Muhabbat", "Dil Kyun Yeh Mera", "Jeene Laga Hoon".',
    ];
  }

  if (language === "Punjabi") {
    return [
      "  * Style descriptor (2024–2026 Instagram Aesthetic): Clean, stylish, calm or classy-swag Punjabi vibes from artists like Parmish Verma, Armaan Gill, Jass Manak, Kunwarr, Navaan Sandhu, Cheema Y, Karan Aujla, MXRCI (max 1 song per primary artist) tailored to the photo's exact vibe.",
      "  * ZERO Hindi or Bollywood songs allowed in Punjabi mode.",
      '  * STRICTLY BAN — NEVER suggest these Punjabi/other songs: "Adhiya", "Duji Vaar Pyar", "Brown Munde", "Soch", "So High", "Lahore", "Chorni", "Excuses", "Lehanga", "Tere Te", "Jind Mahi", "Sohne Lagde", "Qismat", "Hauli Hauli", "Naah", "Mann Bharrya", "Bapu Zimidar", "Dollar", "Same Beef", "High (feat. MXRCI)", "Check It Out", "Kante", "Levels", "Akhiyaan", "Samjhawan", "Kinna Sona", "Diamond".',
    ];
  }

  if (language === "English") {
    return [
      "  * Style descriptor (2024–2026 Instagram Aesthetic): Fresh English indie-pop, R&B, dreamy aesthetic, night-drive, or upbeat-chill tracks matching the photo's exact vibe.",
      "  * ZERO Hindi or Punjabi songs allowed in English mode.",
      '  * STRICTLY BAN — NEVER suggest: "Levels", or heavy depressing breakup tracks.',
    ];
  }

  // Mixed mode
  return [
    "  * Style descriptors (2024–2026 Instagram Aesthetic):",
    "    - Hindi aesthetic/chill style: Fresh indie & modern pop vibes like Talwiinder, Osho Jain, Paresh Pahuja, sufr / Arpit Bala, Mitraz, Aditya Rikhari, Darshan Raval (only calm/good-vibe, non-cringe tracks).",
    "    - Punjabi aesthetic/smooth style: Clean, stylish, calm or classy-swag vibes from artists like Parmish Verma, Armaan Gill, Jass Manak, Kunwarr, Navaan Sandhu, Cheema Y, Karan Aujla, MXRCI.",
    "    - English aesthetic style: Fresh indie-pop, R&B, dreamy aesthetic, or night-drive tracks.",
    '  * STRICTLY BAN — NEVER suggest these Hindi songs: "Tum Hi Ho", "Judaai", "Kaise Hua", "Baarishein", "Raabta", "Agar Tum Saath Ho", "Channa Mereya", "Kho Gaye Hum Kahan", "Bulleya", "O Bedardeya", "Saari Duniya Jalaa Denge", "Husn", "Ik Lamha", "Jashn-E-Bahaaraa", "Kasoor", "Musafir", "Banjaara", "Kinna Sona", "Maan Meri Jaan", "Dooriyan", "Faasle", "Tere Bina", "Akhiyaan Gulaab", "Soch Na Sake", "Agar Ho Tum", "Pehla Pyaar", "Tu Hi Disda", "Rubaru", "Sahiba", "Bairan", "Khairiyat", "Ve Maahi", "Alag Aasmaan", "Tu Kahaan", "Iktara", "Iktara (Male Version)", "Sun Saathiya", "Dil Mere", "Nadaan Parinde", "Kahin To", "Phir Se Ud Chala", "Dil Chahta Hai", "Aao Milo Chalo", "Levels", "Pehli Dafa", "Tujhe Kitna Chahne Lage", "Matargashti", "Pehle Bhi Main", "Beh Chala", "Bekhayali", "Bol Na Halke Halke", "Tujhko Jo Paaya", "Intezaar", "Diamond", "Maahi", "Tujhe Bhula Diya", "Pehli Si Muhabbat", "Dil Kyun Yeh Mera", "Jeene Laga Hoon".',
    '  * STRICTLY BAN — NEVER suggest these Punjabi songs: "Adhiya", "Duji Vaar Pyar", "Brown Munde", "Soch", "So High", "Lahore", "Chorni", "Excuses", "Lehanga", "Tere Te", "Jind Mahi", "Sohne Lagde", "Qismat", "Hauli Hauli", "Naah", "Mann Bharrya", "Bapu Zimidar", "Dollar", "Same Beef", "High (feat. MXRCI)", "Check It Out", "Kante", "Diamond".',
  ];
}

function getMoodGuidance() {
  return [
    "  * Car / Night / Dark Portrait -> confident, bass-heavy, moody, or night-drive tracks.",
    "  * Nature / Daylight / Hills / Sky / Travel -> calm, breezy, acoustic, or scenic travel tracks.",
    "  * Clean Mirror Selfie / Casual Fit -> effortless, smooth, chill aesthetic tracks.",
    "  * Friends Group / Candid Laugh -> upbeat, feel-good, social vibe tracks.",
    "  * Formal Suit / Gym / Attitude Pose -> bold, hype, boss-energy, or high-confidence tracks.",
  ];
}

/**
 * Build the Gen-Z music curator prompt incorporating language, candidate count, and excluded songs.
 * Used identically for both Gemini and Groq Vision fallback.
 * @param {string | undefined} language
 * @param {string[]} [excludeSongs]
 * @param {number} [candidateCount]
 * @returns {string}
 */
function buildCuratorPrompt(language, excludeSongs = [], candidateCount = 15) {
  const languageInstruction = getLanguageRule(language, candidateCount);
  const moodLines = getMoodGuidance();
  const languageSpecificLines = getLanguageSpecificGuidance(language);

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
    "When isValidSubject is true, follow this TWO-STEP PHOTO-FIRST MATCHING process strictly in order:",
    '- Set rejectionMessage to "".',
    "- STEP 1 — OUTPUT `detectedVibe` & `moodSummary` FIRST: Carefully analyze the photo's exact mood, lighting, setting, outfit, energy, and attitude visible in the photo. Classify it using these mappings:",
    ...moodLines,
    "- STEP 2 — OUTPUT `songs` STRICTLY MATCHING THAT EXACT `detectedVibe` (NOT generic popular songs):",
    languageInstruction,
    "  * MODERN 2024–2026 INSTAGRAM AESTHETIC ONLY: Only pick contemporary, Gen-Z Instagram-worthy tracks (2024–2026 vibe). Strictly avoid old pre-2019 Bollywood or Punjabi tracks unless the photo is explicitly retro/vintage.",
    "  * NO GANGSTER / AGGRESSIVE TRACKS: Strictly avoid gangster, guns, violence, beef, diss, or overly aggressive Sidhu Moose Wala tracks (and similar heavy rap/diss songs).",
    "  * NO MOTIVATIONAL / HUSTLE TRACKS: Strictly avoid gym, grind, struggle, or motivational anthems in both Hindi and Punjabi.",
    '  * NO EMOTIONAL / SAD / HEARTBREAK / CRINGE: Strictly avoid crying, breakup, overly dramatic, or cheesy romantic ("pyar wale") songs unless the photo is explicitly a couple photo.',
    ...languageSpecificLines,
    `  * DIVERSITY RULE: Never return more than 1 song by the same primary artist in the 5-song result (aim for ${candidateCount} completely distinct primary artists across the ${candidateCount} candidates).`,
    "  * NEVER suggest lofi, slowed, reverb, remix, mashup, unplugged, acoustic cover, or cinematic versions — ONLY original studio track titles.",
    "  * STRICT ACCURACY: ONLY recommend 100% REAL, officially released songs with their EXACT real song title and EXACT primary artist name. Never invent or pair a song with the wrong artist.",
    ...(excludeInstruction ? [excludeInstruction] : []),
    "- Return strict JSON with keys in this exact order:",
    "  1. isValidSubject: boolean",
    "  2. rejectionMessage: string",
    '  3. detectedVibe: short 2-4 word vibe tag capturing mood, lighting, setting, outfit, and energy (e.g., "Moody • Night Drive", "Breezy • Daylight Hills").',
    "  4. moodSummary: 1 short, punchy line describing the photo's exact vibe.",
    "  5. captions: array of exactly 5 short, punchy, one-line Gen-Z Instagram captions (max ~6-8 words each) matching the photo's outfit, pose, lighting, and setting.",
    `  6. songs: array of exactly ${candidateCount} objects { "title": string, "artist": string } freshly chosen for this specific photo's detectedVibe.`,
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
      temperature: 0.9,
      top_p: 0.9,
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
 * @param {{ buffer: Buffer, mimeType: string, language?: string, excludeSongs?: string[], candidateCount?: number }} params
 */
export async function analyzeImageVibe({
  buffer,
  mimeType,
  language,
  excludeSongs = [],
  candidateCount = 15,
}) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;

  if (!geminiApiKey && !groqApiKey) {
    const err = new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server.");
    err.statusCode = 500;
    throw err;
  }

  const base64Image = buffer.toString("base64");
  const prompt = buildCuratorPrompt(language, excludeSongs, candidateCount);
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
              temperature: 0.9,
              topP: 0.9,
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
