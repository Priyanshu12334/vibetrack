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
  "adhiya",
  "duji vaar pyar",
  "brown munde",
  "soch",
  "so high",
  "lahore",
  "chorni",
  "excuses",
]);

function isBannedSong(title) {
  const norm = String(title || "").trim().toLowerCase();
  return BANNED_TITLES.has(norm);
}

function getPrimaryArtistKey(artist) {
  return String(artist || "")
    .toLowerCase()
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
    .trim();
}

function selectDiverseSongs(candidates, limit = 5) {
  const selected = [];
  const usedArtists = new Set();
  const usedTitles = new Set();

  for (const song of candidates) {
    if (selected.length >= limit) break;
    const titleKey = String(song.title || "").trim().toLowerCase();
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

    const enrichedSongs = await enrichSongsWithItunes(analysis.songs);
    const excludeSet = new Set(excludeSongs.map((s) => s.toLowerCase()));
    const playableSongs = enrichedSongs.filter(
      (song) => Boolean(song.previewUrl && song.coverUrl) && !isBannedSong(song.title)
    );
    const freshSongs = playableSongs.filter(
      (song) => !excludeSet.has(String(song.title || "").trim().toLowerCase())
    );
    const fallbackSongs = playableSongs.filter((song) =>
      excludeSet.has(String(song.title || "").trim().toLowerCase())
    );
    const orderedPool = [...freshSongs, ...fallbackSongs];
    let workingSongs = selectDiverseSongs(orderedPool, 5);

    // Top-up pass if fewer than 5 diverse verified songs on the first pass
    if (workingSongs.length < 5) {
      const seenTitles = [
        ...new Set([
          ...excludeSongs,
          ...analysis.songs.map((s) => s.title).filter(Boolean),
        ]),
      ];
      try {
        const extraAnalysis = await analyzeImageVibe({
          buffer: req.file.buffer,
          mimeType: req.file.mimetype,
          language,
          excludeSongs: seenTitles,
        });
        if (extraAnalysis?.isValidSubject !== false && Array.isArray(extraAnalysis?.songs)) {
          const extraEnriched = await enrichSongsWithItunes(extraAnalysis.songs);
          const extraPlayable = extraEnriched.filter(
            (song) =>
              Boolean(song.previewUrl && song.coverUrl) && !isBannedSong(song.title)
          );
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
