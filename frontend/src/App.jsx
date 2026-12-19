import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Disc3,
  Github,
  Linkedin,
  Mail,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import ImageUploadZone from "./components/ImageUploadZone.jsx";
import FilterPills from "./components/FilterPills.jsx";
import EqualizerLoader from "./components/EqualizerLoader.jsx";
import ResultsSection from "./components/ResultsSection.jsx";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");
const API_URL = `${API_BASE_URL}/api/analyze`;

function normalizeSongTitle(title) {
  return String(title || "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(feat\.?|ft\.?)\b.*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export default function App() {
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [language, setLanguage] = useState("Mixed");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [shownSongs, setShownSongs] = useState([]);
  const [error, setError] = useState(null);
  const [results, setResults] = useState(null);
  const resultsRef = useRef(null);

  const scrollToResults = () => {
    requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  // Clean up object URLs to avoid memory leaks
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleFileSelect = (file) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setResults(null);
    setShownSongs([]);
    setError(null);
  };

  const handleRemoveImage = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setImageFile(null);
    setPreviewUrl(null);
    setResults(null);
    setShownSongs([]);
    setError(null);
  };

  const handleReset = () => {
    handleRemoveImage();
    setLanguage("Mixed");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const fetchAnalysis = async (excludeList = []) => {
    const formData = new FormData();
    formData.append("image", imageFile);
    if (language) {
      formData.append("language", language);
    }
    if (excludeList.length > 0) {
      formData.append("excludeSongs", JSON.stringify(excludeList));
    }

    const response = await fetch(API_URL, {
      method: "POST",
      body: formData,
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const rawMsg = data?.error || "";
      const isServerBusy =
        response.status >= 500 ||
        /503|500|UNAVAILABLE|^\s*\{/i.test(rawMsg);
      throw new Error(
        isServerBusy
          ? "Servers are a bit busy right now. Please tap Try Again in a few seconds."
          : rawMsg || `Request failed with status ${response.status}.`
      );
    }

    return data;
  };

  const handleAnalyze = async () => {
    if (!imageFile || loading || refreshing) return;

    setLoading(true);
    setError(null);
    setResults(null);
    setShownSongs([]);

    try {
      const data = await fetchAnalysis([]);
      const titles = Array.isArray(data?.songs)
        ? data.songs.map((s) => normalizeSongTitle(s.title)).filter(Boolean)
        : [];
      setShownSongs([...new Set(titles)]);
      setResults(data);
      scrollToResults();
    } catch (err) {
      const msg = err?.message || "";
      const isServerBusy = /503|500|UNAVAILABLE|^\s*\{/i.test(msg);
      setError(
        isServerBusy
          ? "Servers are a bit busy right now. Please tap Try Again in a few seconds."
          : msg || "Something went wrong while analyzing your photo."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleMoreSongs = async () => {
    if (!imageFile || loading || refreshing) return;

    setRefreshing(true);
    setError(null);

    try {
      const data = await fetchAnalysis(shownSongs);
      const newTitles = Array.isArray(data?.songs)
        ? data.songs.map((s) => normalizeSongTitle(s.title)).filter(Boolean)
        : [];
      setShownSongs((prev) => [...new Set([...prev, ...newTitles])]);
      setResults(data);
    } catch (err) {
      const msg = err?.message || "";
      const isServerBusy = /503|500|UNAVAILABLE|^\s*\{/i.test(msg);
      setError(
        isServerBusy
          ? "Servers are a bit busy right now. Please tap Try Again in a few seconds."
          : msg || "Something went wrong while fetching more songs."
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      {/* Hero Section with subtle low-opacity grid background */}
      <header className="relative overflow-hidden px-4 pt-14 pb-10 sm:px-6 sm:pt-20 sm:pb-12">
        <div
          aria-hidden="true"
          className="hero-grid-bg pointer-events-none absolute inset-0"
        />

        <div className="relative mx-auto max-w-2xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1 text-xs font-medium text-zinc-300 backdrop-blur-md">
            <Disc3 className="h-3.5 w-3.5 text-white" />
            <span>AI Photo-to-Song Matcher</span>
          </div>

          <h1 className="font-display text-[34px] leading-tight font-bold tracking-tight text-white sm:text-6xl">
            VibeTrack
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm text-zinc-400 sm:text-base">
            No more scrolling for the right song&mdash;upload a photo and match
            tracks for your Stories, Posts &amp; Status.
          </p>
        </div>

        {/* Upload & Controls Card */}
        <div className="relative mx-auto mt-10 max-w-2xl space-y-6 rounded-3xl border border-white/[0.08] bg-zinc-950/75 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl sm:p-7">
          <ImageUploadZone
            previewUrl={previewUrl}
            fileName={imageFile?.name}
            onFileSelect={handleFileSelect}
            onRemove={handleRemoveImage}
            onError={setError}
            disabled={loading || refreshing}
          />

          {loading ? (
            <EqualizerLoader />
          ) : (
            <>
              <FilterPills
                language={language}
                onLanguageChange={setLanguage}
                disabled={loading || refreshing}
              />

              {error && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span className="break-words">{error}</span>
                  </div>
                  {imageFile && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="inline-flex w-fit shrink-0 cursor-pointer items-center gap-1.5 self-start text-xs font-medium text-red-200 underline underline-offset-4 hover:text-white sm:self-center"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Try Another Photo
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleAnalyze}
                disabled={!imageFile || loading}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-white/10 transition-all duration-200 hover:bg-zinc-200 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none sm:text-base"
              >
                <Sparkles className="h-4 w-4" />
                <span>Find My Vibe</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content: Results (no grid background here) */}
      <main ref={resultsRef} className="flex-1 scroll-mt-6 px-4 sm:px-6">
        {refreshing && (
          <div className="mx-auto mt-14 w-full max-w-4xl pb-16">
            <EqualizerLoader />
          </div>
        )}
        {results && !loading && !refreshing && (
          <ResultsSection
            results={results}
            onReset={handleReset}
            onRefreshSongs={handleMoreSongs}
            isRefreshing={refreshing}
          />
        )}
      </main>

      {/* Minimal Dark Footer */}
      <footer className="mt-16 border-t border-white/10 px-4 py-6 text-sm text-zinc-400 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-3 sm:flex-row">
          <p>
            &copy; {new Date().getFullYear()} VibeTrack
            <span className="mx-2 text-zinc-600">&middot;</span>
            Built by{" "}
            <a
              href="https://priyanshusuyal.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-zinc-200 underline-offset-4 transition hover:text-white hover:underline"
            >
              Priyanshu Suyal
            </a>
          </p>

          <div className="flex items-center gap-5">
            <a
              href="https://github.com/Priyanshu12334"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition hover:text-white"
            >
              <Github className="h-4 w-4" />
              <span>GitHub</span>
            </a>
            <a
              href="https://www.linkedin.com/in/priyanshu-suyal-5732b224a"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition hover:text-white"
            >
              <Linkedin className="h-4 w-4" />
              <span>LinkedIn</span>
            </a>
            <a
              href="mailto:suyalpriyanshu2@gmail.com"
              className="inline-flex items-center gap-1.5 transition hover:text-white"
            >
              <Mail className="h-4 w-4" />
              <span>Contact</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
