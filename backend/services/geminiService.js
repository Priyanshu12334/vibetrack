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
      ? "5 Hindi + 5 Punjabi + 5 English (interleaved: e.g. English, Hindi, Punjabi, English, Hindi, Punjabi...)"
      : "3 Hindi + 3 Punjabi + 4 English (interleaved)";
  return `STRICT LANGUAGE RULE (MIXED): Only Mixed mode combines languages. Return ${candidateCount} candidate songs split strictly across ALL 3 languages: ${splitText} so the final 5 working tracks ALWAYS include at least 1 fresh, aesthetic English track alongside Hindi and Punjabi songs.`;
}

function getLanguageSpecificGuidance(language, candidateCount) {
  if (language === "Hindi") {
    return [
      '  * Hindi Priority References (taste/vibe anchors — consider first ONLY when they genuinely match the photo): "Dilruba Dilnasheen" (Rito Riba), "Mile Jo Sukoon", "Saajan Ve" (Darshan Raval), "Tum Se", "Jahaan", "Maahi Ve", "Alfaaz".',
      "  * Also rotate across broader good-vibe Hindi artists matching the mood: Mitraz, Zaeden, Jubin Nautiyal, Vishal Mishra, Darshan Raval, Shreya Ghoshal.",
      '  * STRICTLY BAN — NEVER suggest these Hindi songs: "Tum Hi Ho", "Judaai", "Kaise Hua", "Baarishein", "Raabta", "Agar Tum Saath Ho", "Channa Mereya", "Kho Gaye Hum Kahan", "Bulleya", "O Bedardeya", "Saari Duniya Jalaa Denge", "Husn", "Ik Lamha", "Jashn-E-Bahaaraa", "Kasoor", "Musafir", "Banjaara", "Kinna Sona", "Maan Meri Jaan", "Dooriyan", "Faasle", "Tere Bina", "Akhiyaan Gulaab", "Soch Na Sake", "Agar Ho Tum", "Pehla Pyaar", "Tu Hi Disda", "Rubaru", "Sahiba", "Bairan", "Khairiyat", "Ve Maahi", "Alag Aasmaan", "Tu Kahaan", "Iktara", "Iktara (Male Version)", "Sun Saathiya", "Dil Mere", "Nadaan Parinde", "Kahin To", "Phir Se Ud Chala", "Dil Chahta Hai", "Aao Milo Chalo", "Levels", "Pehli Dafa", "Tujhe Kitna Chahne Lage", "Matargashti", "Pehle Bhi Main", "Beh Chala", "Bekhayali", "Bol Na Halke Halke", "Tujhko Jo Paaya", "Intezaar", "Diamond", "Maahi", "Tujhe Bhula Diya", "Pehli Si Muhabbat", "Dil Kyun Yeh Mera", "Jeene Laga Hoon".',
    ];
  }

  if (language === "Punjabi") {
    return [
      '  * Punjabi Priority References (taste/vibe anchors — consider first ONLY when they genuinely match the photo): "Ashke" (Karan Aujla), "Straight Up" (MXRCI), "Boyfriend" (Karan Aujla), "Deewane" (Navaan Sandhu — original version ONLY, NOT Cinematic), "Over and Over" (Armaan Gill), "Gulab" (Karan Randhawa), "For a Reason" (Karan Aujla), "High on You", "Piche Tere" (Kunwarr), "Tuu" (Harrdy Sandhu), "CEO" (Cheema Y).',
      "  * Also rotate across broader good-vibe Punjabi artists matching the mood: Parmish Verma, Arjan Dhillon, Prem Dhillon, Amrinder Gill, Satinder Sartaaj, Prabh Gill, Diljit Dosanjh, Jass Manak, Shubh.",
      "  * ZERO HINDI / BOLLYWOOD LEAKAGE: Every single song MUST be 100% pure Punjabi. NEVER suggest Hindi or Bollywood songs.",
      '  * STRICTLY BAN — NEVER suggest these Punjabi/other songs: "Adhiya", "Duji Vaar Pyar", "Brown Munde", "Soch", "So High", "Lahore", "Chorni", "Excuses", "Lehanga", "Tere Te", "Jind Mahi", "Sohne Lagde", "Qismat", "Hauli Hauli", "Naah", "Mann Bharrya", "Bapu Zimidar", "Dollar", "Same Beef", "High (feat. MXRCI)", "Check It Out", "Kante", "Levels", "Akhiyaan", "Samjhawan", "Kinna Sona", "Diamond".',
    ];
  }

  if (language === "English") {
    return [
      "  * Focus on fresh, contemporary, good-vibe, aesthetic English pop/indie/R&B/hip-hop tracks matching the photo's exact mood.",
      '  * STRICTLY BAN — NEVER suggest: "Levels", or heavy depressing breakup tracks.',
    ];
  }

  // Mixed mode
  return [
    "  * PRIORITY REFERENCE TRACKS (taste/vibe anchors — consider first ONLY when they genuinely match the photo):",
    '    - Hindi Priority References: "Dilruba Dilnasheen" (Rito Riba), "Mile Jo Sukoon", "Saajan Ve" (Darshan Raval), "Tum Se", "Jahaan", "Maahi Ve", "Alfaaz".',
    '    - Punjabi Priority References: "Ashke" (Karan Aujla), "Straight Up" (MXRCI), "Boyfriend" (Karan Aujla), "Deewane" (Navaan Sandhu — original version ONLY, NOT Cinematic), "Over and Over" (Armaan Gill), "Gulab" (Karan Randhawa), "For a Reason" (Karan Aujla), "High on You", "Piche Tere" (Kunwarr), "Tuu" (Harrdy Sandhu), "CEO" (Cheema Y).',
    "  * Also rotate across broader good-vibe artists matching the mood: Parmish Verma, Arjan Dhillon, Prem Dhillon, Amrinder Gill, Satinder Sartaaj, Prabh Gill, Diljit Dosanjh, Mitraz, Zaeden, Jubin Nautiyal.",
    '  * STRICTLY BAN — NEVER suggest these Hindi songs: "Tum Hi Ho", "Judaai", "Kaise Hua", "Baarishein", "Raabta", "Agar Tum Saath Ho", "Channa Mereya", "Kho Gaye Hum Kahan", "Bulleya", "O Bedardeya", "Saari Duniya Jalaa Denge", "Husn", "Ik Lamha", "Jashn-E-Bahaaraa", "Kasoor", "Musafir", "Banjaara", "Kinna Sona", "Maan Meri Jaan", "Dooriyan", "Faasle", "Tere Bina", "Akhiyaan Gulaab", "Soch Na Sake", "Agar Ho Tum", "Pehla Pyaar", "Tu Hi Disda", "Rubaru", "Sahiba", "Bairan", "Khairiyat", "Ve Maahi", "Alag Aasmaan", "Tu Kahaan", "Iktara", "Iktara (Male Version)", "Sun Saathiya", "Dil Mere", "Nadaan Parinde", "Kahin To", "Phir Se Ud Chala", "Dil Chahta Hai", "Aao Milo Chalo", "Levels", "Pehli Dafa", "Tujhe Kitna Chahne Lage", "Matargashti", "Pehle Bhi Main", "Beh Chala", "Bekhayali", "Bol Na Halke Halke", "Tujhko Jo Paaya", "Intezaar", "Diamond".',
    '  * STRICTLY BAN — NEVER suggest these Punjabi songs: "Adhiya", "Duji Vaar Pyar", "Brown Munde", "Soch", "So High", "Lahore", "Chorni", "Excuses", "Lehanga", "Tere Te", "Jind Mahi", "Sohne Lagde", "Qismat", "Hauli Hauli", "Naah", "Mann Bharrya", "Bapu Zimidar", "Dollar", "Same Beef", "High (feat. MXRCI)", "Check It Out", "Kante", "Diamond".',
  ];
}

function getMoodGuidance(language) {
  if (language === "Punjabi") {
    return [
      "  * Nature / Trees / Lake / Sky / Scenic / Travel / Peaceful Escape: Pick calm, smooth, aesthetic, soulful Punjabi tracks (e.g., Navaan Sandhu - \"Deewane\", Armaan Gill, Amrinder Gill, Satinder Sartaaj, Prabh Gill, Arjan Dhillon, subtle Diljit vibes). Avoid upbeat bubbly/dance/party tracks.",
      "  * Sad / Alone / Moody / Rain / Night / Serious Look-Away: Deep emotional or late-night reflective Punjabi tracks.",
      "  * Attitude / Swag / Formal Suit / Gym / Bike / Car / Confident Pose: Bold, hype, confident, boss-energy Punjabi tracks.",
      "  * Chill / Cafe / Casual Daylight / Friends Hanging Out: Relaxed, feel-good, groovy Punjabi tracks.",
      "  * Couple / Candid Smile / Festive / Warm Portrait: Warm, celebratory, or sweet melodic Punjabi tracks.",
    ];
  }

  if (language === "Hindi") {
    return [
      "  * Nature / Trees / Lake / Sky / Scenic / Travel / Peaceful Escape: Pick calm, modern, soulful, acoustic, or breezy indie/travel Hindi tracks (e.g., Mitraz, Zaeden, Aditya Rikhari, Vishal Mishra, Darshan Raval).",
      "  * Sad / Alone / Moody / Rain / Night / Serious Look-Away: Deep emotional or late-night reflective Hindi tracks.",
      "  * Attitude / Swag / Formal Suit / Gym / Bike / Car / Confident Pose: Bold, hype, confident Hindi tracks.",
      "  * Chill / Cafe / Casual Daylight / Friends Hanging Out: Relaxed, feel-good, groovy Hindi tracks.",
      "  * Couple / Candid Smile / Festive / Warm Portrait: Warm, celebratory, or sweet melodic Hindi tracks.",
    ];
  }

  if (language === "English") {
    return [
      "  * Nature / Trees / Lake / Sky / Scenic / Travel / Peaceful Escape: Soothing, dreamy indie/acoustic/ambient English melodies.",
      "  * Sad / Alone / Moody / Rain / Night / Serious Look-Away: Deep emotional or late-night reflective English tracks.",
      "  * Attitude / Swag / Formal Suit / Gym / Bike / Car / Confident Pose: Bold, hype, confident English tracks.",
      "  * Chill / Cafe / Casual Daylight / Friends Hanging Out: Relaxed, feel-good, groovy English tracks.",
      "  * Couple / Candid Smile / Festive / Warm Portrait: Warm, celebratory, or sweet melodic English tracks.",
    ];
  }

  return [
    "  * Nature / Trees / Lake / Sky / Scenic / Travel / Peaceful Escape: Calm, modern, soulful, acoustic, or breezy indie/travel tracks (Hindi indie, soulful Punjabi like Navaan Sandhu, soothing English melodies). Avoid aggressive hip-hop or dance/party tracks.",
    "  * Sad / Alone / Moody / Rain / Night / Serious Look-Away: Deep emotional or late-night reflective songs.",
    "  * Attitude / Swag / Formal Suit / Gym / Bike / Car / Confident Pose: Bold, hype, confident, boss-energy, or bass-heavy tracks.",
    "  * Chill / Cafe / Casual Daylight / Friends Hanging Out: Relaxed, feel-good, groovy, upbeat-chill tracks.",
    "  * Couple / Candid Smile / Festive / Bright Party / Warm Portrait: Warm, celebratory, or bright melodic tracks.",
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
  const moodLines = getMoodGuidance(language);
  const languageSpecificLines = getLanguageSpecificGuidance(language, candidateCount);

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
    ...moodLines,
    languageInstruction,
    "- STEP 2 — ENERGY, ERA, DIVERSITY & PRIORITY REFERENCE TRACKS:",
    '  * FRESH 2019–2026 ERA RULE: For Hindi and Punjabi, strictly prioritize modern, recent Gen-Z / Instagram-trending tracks released between 2019 and 2026. Do NOT suggest old 2000s–2015 Bollywood or Punjabi tracks unless the photo clearly has a retro/vintage aesthetic.',
    '  * STRICTLY AVOID heavy crying, breakup, overly dramatic, or depressing emotional songs across all modes. Also strictly avoid overly romantic ("pyar wale") love songs unless the photo is clearly a couple photo. Focus on calm, aesthetic, attitude, swag, chill, and good-vibe Gen-Z tracks.',
    ...languageSpecificLines,
    `  * DIVERSITY RULE: Never return more than 1 song by the same primary artist in the 5-song result (aim for ${candidateCount} completely distinct primary artists across the ${candidateCount} candidates).`,
    "- STEP 3 — VERSION & CONDITIONAL RULES:",
    "  * NEVER suggest lofi, slowed, reverb, remix, mashup, unplugged, acoustic cover, or cinematic versions — ONLY original studio track titles.",
    '  * RARE / CONDITIONAL — "Kabira": Use very rarely, ONLY on soulful travel/scenic solo shots.',
    '  * RARE / CONDITIONAL — "Jatti Jeone Morh Wargi": Use rarely, ONLY on strong bold/attitude photos.',
    '  * RARE / CONDITIONAL — "295": ONLY on genuine motivation/grind/gym photos. NEVER on casual portraits or car/swag photos.',
    '  * RARE / CONDITIONAL — "5 Taara": ONLY on group/friends photos (2+ people). NEVER on solo photos.',
    `- Ensure all ${candidateCount} candidate songs (and the final 5) feel distinct in energy/sub-genre while strictly matching the photo's detected mood.`,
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
    `  * songs: array of exactly ${candidateCount} objects { "title": string, "artist": string } for real, well-known tracks that strictly follow the language rule and genuinely match this specific photo.`,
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
