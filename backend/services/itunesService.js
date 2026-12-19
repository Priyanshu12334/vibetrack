const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const REQUEST_DELAY_MS = 150;
const UNWANTED_VERSION_REGEX =
  /\b(lofi|lo-?fi|slowed|reverb|remix|mashup|cinematic|unplugged|acoustic\s*cover|cover|instrumental|karaoke|vocals?\s*only|a\s*cappella|acapella|sped\s*up|nightcore|8d\s*audio)\b/i;
const COMPILATION_ALBUM_REGEX =
  /\b(heartbeats|bollywood|hits|essentials|collection|best\s*of|top\s*\d+|romantic|sad\s*songs|lo-?fi|remix|slowed|mashup|jukebox|anthology|platinum|superhits|evergreen)\b/i;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Normalize a track or artist string for fuzzy comparison:
 * strips parenthetical/bracketed suffixes and punctuation.
 * @param {string | undefined} text
 * @returns {string}
 */
function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reject non-original variants (Vocals Only, Instrumental, Karaoke, Slowed, Reverb, Remix)
 * unless the requested title itself explicitly asks for that term.
 * @param {{ trackName?: string, collectionName?: string }} candidate
 * @param {{ title: string }} requested
 * @returns {boolean}
 */
function isUnwantedVersion(candidate, requested) {
  const reqLower = String(requested.title || "").toLowerCase();
  const trackAndAlbum = `${candidate?.trackName || ""} ${candidate?.collectionName || ""}`;
  const match = trackAndAlbum.match(UNWANTED_VERSION_REGEX);
  if (!match) return false;
  return !reqLower.includes(match[0].toLowerCase());
}

/**
 * Strip "(From ...)" and redundant " - ..." suffixes (e.g., duplicating artist or movie name)
 * so display titles stay clean (e.g., "Kho Gaye Hum Kahan").
 * @param {string} rawTitle
 * @param {string} artistName
 * @param {string} requestedTitle
 * @returns {string}
 */
function cleanDisplayTitle(rawTitle, artistName, requestedTitle) {
  let cleaned = String(rawTitle || "")
    .replace(/\s*[\(\[]\s*from\s+[^)\]]+[\)\]]/gi, "")
    .trim();

  const dashIndex = cleaned.indexOf(" - ");
  if (dashIndex > 0) {
    const base = cleaned.slice(0, dashIndex).trim();
    const suffix = cleaned.slice(dashIndex + 3).trim();
    const normSuffix = normalizeText(suffix);
    const normArtist = normalizeText(artistName);
    const normBase = normalizeText(base);
    const normReq = normalizeText(requestedTitle);

    const duplicatesArtist =
      normArtist &&
      (normSuffix.includes(normArtist) ||
        normArtist.includes(normSuffix) ||
        normArtist
          .split(" ")
          .filter((w) => w.length > 2)
          .some((w) => normSuffix.includes(w)));

    if (duplicatesArtist || (normReq && normBase === normReq)) {
      cleaned = base;
    }
  }

  return cleaned || String(rawTitle || "").trim();
}

/**
 * Check whether an iTunes track result accurately matches the requested title & artist.
 * @param {{ trackName?: string, artistName?: string }} candidate
 * @param {{ title: string, artist: string }} requested
 * @returns {boolean}
 */
function isAccurateMatch(candidate, requested) {
  const reqTitle = normalizeText(requested.title);
  const reqArtist = normalizeText(requested.artist);
  const candTitle = normalizeText(candidate?.trackName);
  const candArtist = normalizeText(candidate?.artistName);

  if (!reqTitle || !reqArtist || !candTitle || !candArtist) {
    return false;
  }

  // Title check: substring match or >= 60% word overlap
  const reqTitleWords = reqTitle.split(" ").filter(Boolean);
  const candTitleWords = new Set(candTitle.split(" ").filter(Boolean));
  const titleOverlap = reqTitleWords.filter((w) => candTitleWords.has(w)).length;
  const titleMatches =
    candTitle.includes(reqTitle) ||
    reqTitle.includes(candTitle) ||
    titleOverlap / reqTitleWords.length >= 0.6;

  if (!titleMatches) {
    return false;
  }

  // Artist check: match against artistName (or featured artist in trackName)
  const candArtistPool = `${candArtist} ${candTitle}`;
  const reqArtistWords = reqArtist
    .split(" ")
    .filter((w) => w.length > 2 || reqArtist.length <= 4);
  const artistWordsToCheck =
    reqArtistWords.length > 0 ? reqArtistWords : reqArtist.split(" ");

  return (
    candArtist.includes(reqArtist) ||
    reqArtist.includes(candArtist) ||
    artistWordsToCheck.some((word) => candArtistPool.includes(word))
  );
}

/**
 * Upgrade iTunes 100x100 artwork URL to 600x600 resolution.
 * @param {string | undefined} artworkUrl
 * @returns {string | null}
 */
function upgradeArtworkUrl(artworkUrl) {
  if (typeof artworkUrl !== "string") return null;
  const trimmed = artworkUrl.trim();
  if (!trimmed.startsWith("https://")) return null;
  return trimmed.replace(/100x100bb/i, "600x600bb");
}

/**
 * Fetch iTunes results for a song with 1 automatic retry on failure.
 * @param {string} url
 */
async function fetchWithRetry(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error(`iTunes API responded with ${response.status}`);
      }

      return await response.json();
    } catch (err) {
      if (attempt === 1) throw err;
      await sleep(REQUEST_DELAY_MS);
    }
  }
}

/**
 * Return true if the album/collection looks like a generic compilation rather than
 * an original single or movie soundtrack release.
 * @param {{ collectionName?: string }} candidate
 * @returns {boolean}
 */
function isCompilationAlbum(candidate) {
  return COMPILATION_ALBUM_REGEX.test(candidate?.collectionName || "");
}

/**
 * Verify that an iTunes previewUrl is reachable and returns audio (not 403/404).
 * @param {string} url
 * @returns {Promise<boolean>}
 */
async function isPreviewReachable(url) {
  if (typeof url !== "string" || !url.trim().startsWith("https://")) {
    return false;
  }
  try {
    const res = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) return true;
    if (res.status === 405) {
      const rangeRes = await fetch(url, {
        method: "GET",
        headers: { Range: "bytes=0-1" },
        signal: AbortSignal.timeout(2500),
      });
      return rangeRes.ok || rangeRes.status === 206;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Look up a single song on the iTunes Search API (India storefront, limit 10).
 * Prioritizes original studio singles/soundtracks (rejecting Vocals Only, Instrumental,
 * Karaoke, Slowed, Reverb, Remix, and generic compilation albums) that accurately match
 * both title and artist and have a reachable 30s preview URL.
 * @param {{ title: string, artist: string }} song
 */
async function enrichSongWithItunes(song) {
  const params = new URLSearchParams({
    term: `${song.title} ${song.artist}`.trim(),
    entity: "song",
    country: "IN",
    limit: "10",
  });

  try {
    const data = await fetchWithRetry(`${ITUNES_SEARCH_URL}?${params.toString()}`);
    const results = Array.isArray(data?.results) ? data.results : [];
    const accurateMatches = results.filter(
      (item) =>
        typeof item?.previewUrl === "string" &&
        item.previewUrl.trim().startsWith("https://") &&
        typeof item?.artworkUrl100 === "string" &&
        item.artworkUrl100.trim().startsWith("https://") &&
        !isUnwantedVersion(item, song) &&
        isAccurateMatch(item, song)
    );

    const nonCompilations = accurateMatches.filter(
      (item) => !isCompilationAlbum(item)
    );
    const pool = nonCompilations.length > 0 ? nonCompilations : accurateMatches;

    // Prefer clean studio titles without extra parenthetical tags first
    const orderedPool = [
      ...pool.filter((item) => !/[\(\[]/.test(item.trackName || "")),
      ...pool.filter((item) => /[\(\[]/.test(item.trackName || "")),
    ];

    let match = null;
    for (const candidate of orderedPool) {
      if (await isPreviewReachable(candidate.previewUrl)) {
        match = candidate;
        break;
      }
    }

    if (!match) {
      console.warn(
        `No playable studio iTunes match for "${song.title}" by ${song.artist}; filtering out.`
      );
      return {
        ...song,
        previewUrl: null,
        coverUrl: null,
        trackUrl: null,
      };
    }

    return {
      title: cleanDisplayTitle(match.trackName || song.title, match.artistName || song.artist, song.title),
      artist: match.artistName || song.artist,
      previewUrl: match.previewUrl,
      coverUrl: upgradeArtworkUrl(match.artworkUrl100),
      trackUrl: match.trackViewUrl ?? null,
      _genre: match.primaryGenreName || "",
    };
  } catch (err) {
    console.warn(`iTunes lookup failed for "${song.title}" by ${song.artist}:`, err.message);
    return {
      ...song,
      previewUrl: null,
      coverUrl: null,
      trackUrl: null,
    };
  }
}

/**
 * Enrich an array of song suggestions sequentially with a 150ms delay
 * between requests to avoid iTunes rate-limiting.
 * @param {Array<{ title: string, artist: string }>} songs
 */
export async function enrichSongsWithItunes(songs) {
  const enriched = [];

  for (let i = 0; i < songs.length; i++) {
    if (i > 0) {
      await sleep(REQUEST_DELAY_MS);
    }
    enriched.push(await enrichSongWithItunes(songs[i]));
  }

  return enriched;
}
