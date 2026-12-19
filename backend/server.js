import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { analyzeImageVibe } from "./services/geminiService.js";
import { enrichSongsWithItunes } from "./services/itunesService.js";

const ALLOWED_LANGUAGES = ["Hindi", "Punjabi", "English", "Mixed"];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

const app = express();
const PORT = process.env.PORT || 3000;

app.set("trust proxy", 1);

app.use(cors());
app.use(express.json());

// Max 12 requests per 15 minutes per IP
const analyzeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too many vibe checks right now. Please wait a few minutes and try again.",
  },
});

// Store uploaded image strictly in memory (zero disk writes)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith("image/")) {
      const err = new Error("Only image files are allowed.");
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

/**
 * Match an optional query/body string against an allowlist (case-insensitive).
 * Returns the canonical value or null if invalid.
 */
function normalizeOption(value, allowedValues) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  const normalized = String(value).trim().toLowerCase();
  return allowedValues.find((item) => item.toLowerCase() === normalized) ?? null;
}

function parseExcludeSongs(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  const str = String(raw).trim();
  if (!str) return [];
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item).trim()).filter(Boolean);
    }
  } catch {
    // Fall back to comma-separated list
  }
  return str.split(",").map((item) => item.trim()).filter(Boolean);
}

function normalizeTitleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(feat\.?|ft\.?)\b.*/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BANNED_TITLES = new Set([
  "tum hi ho",
  "judaai",
  "kaise hua",
  "baarishein",
  "raabta",
  "agar tum saath ho",
  "channa mereya",
  "kho gaye hum kahan",
  "bulleya",
  "o bedardeya",
  "saari duniya jalaa denge",
  "husn",
  "ik lamha",
  "jashn e bahaaraa",
  "kasoor",
  "musafir",
  "banjaara",
  "kinna sona",
  "maan meri jaan",
  "dooriyan",
  "faasle",
  "tere bina",
  "akhiyaan gulaab",
  "soch na sake",
  "agar ho tum",
  "pehla pyaar",
  "adhiya",
  "duji vaar pyar",
  "brown munde",
  "soch",
  "so high",
  "lahore",
  "chorni",
  "excuses",
  "lehanga",
  "tere te",
  "jind mahi",
  "sohne lagde",
  "qismat",
  "hauli hauli",
  "tu hi disda",
  "naah",
  "mann bharrya",
  "bapu zimidar",
  "rubaru",
  "sahiba",
  "bairan",
  "dollar",
  "same beef",
  "high",
  "check it out",
  "khairiyat",
  "ve maahi",
  "alag aasmaan",
  "kante",
  "tu kahaan",
  "iktara",
  "sun saathiya",
  "dil mere",
  "nadaan parinde",
  "kahin to",
  "phir se ud chala",
  "dil chahta hai",
  "aao milo chalo",
  "levels",
  "pehli dafa",
  "tujhe kitna chahne lage",
  "matargashti",
  "pehle bhi main",
  "beh chala",
  "bekhayali",
  "bol na halke halke",
  "tujhko jo paaya",
  "intezaar",
  "diamond",
  "maahi",
  "tujhe bhula diya",
  "pehli si muhabbat",
  "dil kyun yeh mera",
  "jeene laga hoon",
]);

const HINDI_ONLY_ARTISTS = new Set([
  "darshan raval",
  "rito riba",
  "banjaare",
  "aditya rikhari",
  "vishal mishra",
  "arijit singh",
  "jubin nautiyal",
  "shreya ghoshal",
  "mitraz",
  "zaeden",
  "atif aslam",
  "pritam",
  "anuv jain",
  "prateek kuhad",
  "the local train",
  "mohit chauhan",
  "shankar mahadevan",
  "shaan",
  "sonu nigam",
  "talwiinder",
  "osho jain",
  "paresh pahuja",
  "sufr",
  "arpit bala",
]);

const HINDI_ONLY_TITLES = new Set([
  "saajan ve",
  "dilruba dilnasheen",
  "tum se",
  "jahaan",
  "maahi ve",
  "mile jo sukoon",
  "alfaaz",
  "akhiyaan",
  "samjhawan",
]);

const PUNJABI_ONLY_ARTISTS = new Set([
  "karan aujla",
  "diljit dosanjh",
  "sidhu moose wala",
  "navaan sandhu",
  "arjan dhillon",
  "prem dhillon",
  "armaan gill",
  "jass manak",
  "parmish verma",
  "amrinder gill",
  "satinder sartaaj",
  "prabh gill",
  "cheema y",
  "shubh",
  "karan randhawa",
  "mxrci",
  "harrdy sandhu",
  "kunwarr",
  "ap dhillon",
  "guru randhawa",
]);

function matchesSelectedLanguage(song, language) {
  if (!language || language === "Mixed") return true;
  const artistKey = getPrimaryArtistKey(song?.artist);
  const titleKey = normalizeTitleKey(song?.title);

  if (language === "Punjabi") {
    if (HINDI_ONLY_ARTISTS.has(artistKey) || HINDI_ONLY_TITLES.has(titleKey)) {
      return false;
    }
  } else if (language === "Hindi") {
    if (PUNJABI_ONLY_ARTISTS.has(artistKey)) {
      return false;
    }
  } else if (language === "English") {
    if (
      HINDI_ONLY_ARTISTS.has(artistKey) ||
      HINDI_ONLY_TITLES.has(titleKey) ||
      PUNJABI_ONLY_ARTISTS.has(artistKey)
    ) {
      return false;
    }
  }

  return true;
}

function isValidPlayableSong(song, language) {
  const preview = typeof song?.previewUrl === "string" ? song.previewUrl.trim() : "";
  const cover = typeof song?.coverUrl === "string" ? song.coverUrl.trim() : "";
  return (
    preview.startsWith("https://") &&
    cover.startsWith("https://") &&
    !isBannedSong(song?.title) &&
    matchesSelectedLanguage(song, language)
  );
}

function isBannedSong(title) {
  return BANNED_TITLES.has(normalizeTitleKey(title));
}

function getPrimaryArtistKey(artist) {
  return String(artist || "")
    .toLowerCase()
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
    .trim();
}

function filterCandidatesBeforeLookup(candidates, excludeSet, language) {
  return (Array.isArray(candidates) ? candidates : []).filter((song) => {
    const key = normalizeTitleKey(song?.title);
    return (
      Boolean(key) &&
      !BANNED_TITLES.has(key) &&
      !excludeSet.has(key) &&
      matchesSelectedLanguage(song, language)
    );
  });
}

function isLikelyEnglishSong(song) {
  const artistKey = getPrimaryArtistKey(song?.artist);
  const titleKey = normalizeTitleKey(song?.title);
  const genre = String(song?._genre || "").toLowerCase();
  if (
    HINDI_ONLY_ARTISTS.has(artistKey) ||
    HINDI_ONLY_TITLES.has(titleKey) ||
    PUNJABI_ONLY_ARTISTS.has(artistKey)
  ) {
    return false;
  }
  if (/bollywood|indian|hindi|punjabi|desi|tamil|telugu/i.test(genre)) {
    return false;
  }
  return true;
}

function selectDiverseSongs(candidates, limit = 5, language = "Mixed") {
  const usedArtists = new Set();
  const usedTitles = new Set();

  if (!language || language === "Mixed") {
    const nonEnglishSelected = [];
    let englishTrack = null;

    // 1) Pick up to (limit - 1) Hindi/Punjabi songs for positions #1-#4
    for (const song of candidates) {
      if (nonEnglishSelected.length >= limit - 1) break;
      const titleKey = normalizeTitleKey(song.title);
      const artistKey = getPrimaryArtistKey(song.artist);
      if (!titleKey || usedTitles.has(titleKey)) continue;
      if (artistKey && usedArtists.has(artistKey)) continue;
      if (isLikelyEnglishSong(song)) continue;

      usedTitles.add(titleKey);
      if (artistKey) usedArtists.add(artistKey);
      nonEnglishSelected.push(song);
    }

    // 2) Pick exactly 1 English song for position #5 (last slot)
    for (const song of candidates) {
      const titleKey = normalizeTitleKey(song.title);
      const artistKey = getPrimaryArtistKey(song.artist);
      if (!titleKey || usedTitles.has(titleKey)) continue;
      if (artistKey && usedArtists.has(artistKey)) continue;
      if (!isLikelyEnglishSong(song)) continue;

      usedTitles.add(titleKey);
      if (artistKey) usedArtists.add(artistKey);
      englishTrack = song;
      break;
    }

    // 3) If still fewer than limit - 1 non-English tracks, fill remaining slots before English
    for (const song of candidates) {
      if (nonEnglishSelected.length >= (englishTrack ? limit - 1 : limit)) break;
      const titleKey = normalizeTitleKey(song.title);
      const artistKey = getPrimaryArtistKey(song.artist);
      if (!titleKey || usedTitles.has(titleKey)) continue;
      if (artistKey && usedArtists.has(artistKey)) continue;
      if (isLikelyEnglishSong(song)) continue;

      usedTitles.add(titleKey);
      if (artistKey) usedArtists.add(artistKey);
      nonEnglishSelected.push(song);
    }

    return englishTrack
      ? [...nonEnglishSelected, englishTrack].slice(0, limit)
      : nonEnglishSelected.slice(0, limit);
  }

  const selected = [];
  for (const song of candidates) {
    if (selected.length >= limit) break;
    const titleKey = normalizeTitleKey(song.title);
    const artistKey = getPrimaryArtistKey(song.artist);
    if (!titleKey || usedTitles.has(titleKey)) continue;
    if (artistKey && usedArtists.has(artistKey)) continue;
    usedTitles.add(titleKey);
    if (artistKey) usedArtists.add(artistKey);
    selected.push(song);
  }

  return selected;
}

function stripInternalFields(song) {
  const { _genre, ...publicSong } = song;
  return publicSong;
}

app.post("/api/analyze", analyzeLimiter, upload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "An image file is required under the 'image' field." });
    }

    const language = normalizeOption(req.body?.language, ALLOWED_LANGUAGES);
    if (language === null) {
      return res.status(400).json({
        error: `Invalid language. Allowed values: ${ALLOWED_LANGUAGES.join(", ")}.`,
      });
    }

    const excludeSongs = parseExcludeSongs(req.body?.excludeSongs);
    console.log("[Analyze]", {
      language: language || "Mixed",
      excludeCount: excludeSongs.length,
    });

    const analysis = await analyzeImageVibe({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      language,
      excludeSongs,
      candidateCount: 15,
    });

    if (analysis.isValidSubject === false) {
      return res.json({
        isValidSubject: false,
        rejectionMessage:
          analysis.rejectionMessage ||
          "Please upload a photo of a person, group, or pet to match the vibe.",
        detectedVibe: "",
        moodSummary: "",
        captions: [],
        songs: [],
      });
    }

    const excludeSet = new Set(
      excludeSongs.map((s) => normalizeTitleKey(s)).filter(Boolean)
    );

    const preFilteredCandidates = filterCandidatesBeforeLookup(
      analysis.songs,
      excludeSet,
      language
    );
    const enrichedSongs = await enrichSongsWithItunes(preFilteredCandidates);
    const freshPlayableSongs = enrichedSongs.filter((song) => {
      const key = normalizeTitleKey(song.title);
      return (
        Boolean(key) &&
        isValidPlayableSong(song, language) &&
        !excludeSet.has(key)
      );
    });
    const allPlayablePool = [...freshPlayableSongs];
    let workingSongs = selectDiverseSongs(allPlayablePool, 5, language);

    // Up to 2 quick retry passes if fewer than 5 diverse verified songs are collected
    // (or if Mixed mode is still missing its 1 English track at #5)
    const seenTitles = new Set([
      ...excludeSongs,
      ...analysis.songs.map((s) => s.title).filter(Boolean),
      ...workingSongs.map((s) => s.title).filter(Boolean),
    ]);

    const needsMixedEnglish = (songs) =>
      (!language || language === "Mixed") &&
      !songs.some((s) => isLikelyEnglishSong(s));

    for (
      let retry = 0;
      retry < 2 && (workingSongs.length < 5 || needsMixedEnglish(workingSongs));
      retry++
    ) {
      try {
        const extraAnalysis = await analyzeImageVibe({
          buffer: req.file.buffer,
          mimeType: req.file.mimetype,
          language,
          excludeSongs: [...seenTitles],
          candidateCount: 10,
        });
        if (
          extraAnalysis?.isValidSubject !== false &&
          Array.isArray(extraAnalysis?.songs)
        ) {
          for (const s of extraAnalysis.songs) {
            if (s?.title) seenTitles.add(s.title);
          }
          const extraFiltered = filterCandidatesBeforeLookup(
            extraAnalysis.songs,
            excludeSet,
            language
          );
          const extraEnriched = await enrichSongsWithItunes(extraFiltered);
          const extraPlayable = extraEnriched.filter((song) => {
            const key = normalizeTitleKey(song.title);
            return (
              Boolean(key) &&
              isValidPlayableSong(song, language) &&
              !excludeSet.has(key)
            );
          });
          allPlayablePool.push(...extraPlayable);
          workingSongs = selectDiverseSongs(allPlayablePool, 5, language);
          for (const s of workingSongs) {
            if (s?.title) seenTitles.add(s.title);
          }
        }
      } catch (topUpErr) {
        console.warn(`Top-up song pass ${retry + 1} failed:`, topUpErr.message);
        break;
      }
    }

    return res.json({
      isValidSubject: true,
      rejectionMessage: "",
      detectedVibe: analysis.detectedVibe || "",
      moodSummary: analysis.moodSummary,
      captions: analysis.captions,
      songs: workingSongs.map(stripInternalFields),
    });
  } catch (err) {
    return next(err);
  }
});

// Centralized error handler
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "Image size must be 5MB or less." });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  const statusCode = err.statusCode || 500;
  const message =
    statusCode >= 500
      ? err.message || "Internal server error."
      : err.message;

  if (statusCode >= 500) {
    console.error("[Server Error]", err);
  }

  return res.status(statusCode).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`VibeTrack backend listening on Port ${PORT}`);
});
