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
]);

function isValidPlayableSong(song) {
  const preview = typeof song?.previewUrl === "string" ? song.previewUrl.trim() : "";
  const cover = typeof song?.coverUrl === "string" ? song.coverUrl.trim() : "";
  return (
    preview.startsWith("http") &&
    cover.startsWith("http") &&
    !isBannedSong(song?.title)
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

function filterCandidatesBeforeLookup(candidates, excludeSet) {
  return (Array.isArray(candidates) ? candidates : []).filter((song) => {
    const key = normalizeTitleKey(song?.title);
    return Boolean(key) && !BANNED_TITLES.has(key) && !excludeSet.has(key);
  });
}

function selectDiverseSongs(candidates, limit = 5) {
  const selected = [];
  const usedArtists = new Set();
  const usedTitles = new Set();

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
      excludeSet
    );
    const enrichedSongs = await enrichSongsWithItunes(preFilteredCandidates);
    const freshPlayableSongs = enrichedSongs.filter((song) => {
      const key = normalizeTitleKey(song.title);
      return Boolean(key) && isValidPlayableSong(song) && !excludeSet.has(key);
    });
    let workingSongs = selectDiverseSongs(freshPlayableSongs, 5);

    // Top-up pass if fewer than 5 diverse verified songs on the first pass
    if (workingSongs.length < 5) {
      const seenTitles = [
        ...new Set([
          ...excludeSongs,
          ...analysis.songs.map((s) => s.title).filter(Boolean),
          ...workingSongs.map((s) => s.title).filter(Boolean),
        ]),
      ];
      try {
        const extraAnalysis = await analyzeImageVibe({
          buffer: req.file.buffer,
          mimeType: req.file.mimetype,
          language,
          excludeSongs: seenTitles,
          candidateCount: 8,
        });
        if (extraAnalysis?.isValidSubject !== false && Array.isArray(extraAnalysis?.songs)) {
          const extraFiltered = filterCandidatesBeforeLookup(
            extraAnalysis.songs,
            excludeSet
          );
          const extraEnriched = await enrichSongsWithItunes(extraFiltered);
          const extraPlayable = extraEnriched.filter((song) => {
            const key = normalizeTitleKey(song.title);
            return Boolean(key) && isValidPlayableSong(song) && !excludeSet.has(key);
          });
          workingSongs = selectDiverseSongs([...workingSongs, ...extraPlayable], 5);
        }
      } catch (topUpErr) {
        console.warn("Top-up song pass failed:", topUpErr.message);
      }
    }

    return res.json({
      isValidSubject: true,
      rejectionMessage: "",
      detectedVibe: analysis.detectedVibe || "",
      moodSummary: analysis.moodSummary,
      captions: analysis.captions,
      songs: workingSongs,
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
