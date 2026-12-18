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
    const playableSongs = enrichedSongs.filter((song) =>
      Boolean(song.previewUrl && song.coverUrl)
    );
    const freshSongs = playableSongs.filter(
      (song) => !excludeSet.has(String(song.title || "").trim().toLowerCase())
    );
    const fallbackSongs = playableSongs.filter((song) =>
      excludeSet.has(String(song.title || "").trim().toLowerCase())
    );
    let workingSongs = [...freshSongs, ...fallbackSongs].slice(0, 5);

    // Top-up pass if fewer than 5 candidates verified on iTunes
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
          const existingSet = new Set(
            workingSongs.map((s) => String(s.title || "").trim().toLowerCase())
          );
          for (const song of extraEnriched) {
            if (workingSongs.length >= 5) break;
            const key = String(song.title || "").trim().toLowerCase();
            if (song.previewUrl && song.coverUrl && !existingSet.has(key)) {
              existingSet.add(key);
              workingSongs.push(song);
            }
          }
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
