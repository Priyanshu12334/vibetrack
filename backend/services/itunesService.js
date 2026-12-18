const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const REQUEST_DELAY_MS = 150;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Upgrade iTunes 100x100 artwork URL to 600x600 resolution.
 * @param {string | undefined} artworkUrl
 * @returns {string | null}
 */
function upgradeArtworkUrl(artworkUrl) {
  if (!artworkUrl) return null;
  return artworkUrl.replace(/100x100bb/i, "600x600bb");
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
 * Look up a single song on the iTunes Search API (India storefront, limit 3).
 * Picks the best match with a preview URL when available.
 * @param {{ title: string, artist: string, reason: string }} song
 */
async function enrichSongWithItunes(song) {
  const params = new URLSearchParams({
    term: `${song.title} ${song.artist}`.trim(),
    entity: "song",
    country: "IN",
    limit: "3",
  });

  try {
    const data = await fetchWithRetry(`${ITUNES_SEARCH_URL}?${params.toString()}`);
    const results = Array.isArray(data?.results) ? data.results : [];
    const match = results.find((item) => item?.previewUrl) ?? results[0];

    return {
      ...song,
      previewUrl: match?.previewUrl ?? null,
      coverUrl: upgradeArtworkUrl(match?.artworkUrl100),
      trackUrl: match?.trackViewUrl ?? null,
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
 * @param {Array<{ title: string, artist: string, reason: string }>} songs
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
