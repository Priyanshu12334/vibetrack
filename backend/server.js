import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { analyzeImageVibe } from "./services/geminiService.js";
import { enrichSongsWithItunes } from "./services/itunesService.js";

const ALLOWED_LANGUAGES = ["Hindi", "Punjabi", "English", "Mixed"];
const ALLOWED_VIBES = ["Aesthetic", "Romantic", "Sad", "Chill", "Swag"];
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

    const vibe = normalizeOption(req.body?.vibe, ALLOWED_VIBES);
    if (vibe === null) {
      return res.status(400).json({
        error: `Invalid vibe. Allowed values: ${ALLOWED_VIBES.join(", ")}.`,
      });
    }

    console.log("[Analyze]", { language: language || "Mixed", vibe: vibe || "auto" });

    const analysis = await analyzeImageVibe({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      language,
      vibe,
    });

    if (analysis.isValidSubject === false) {
      return res.json({
        isValidSubject: false,
        rejectionMessage:
          analysis.rejectionMessage ||
          "Please upload a photo of a person, group, or pet to match the vibe.",
        moodSummary: "",
        captions: [],
        songs: [],
      });
    }

    const enrichedSongs = await enrichSongsWithItunes(analysis.songs);
    const workingSongs = enrichedSongs
      .filter((song) => Boolean(song.previewUrl && song.coverUrl))
      .slice(0, 5);

    return res.json({
      isValidSubject: true,
      rejectionMessage: "",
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
