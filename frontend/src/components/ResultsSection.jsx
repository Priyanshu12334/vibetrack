import { useRef, useState } from "react";
import { ImageOff, RefreshCw, RotateCcw, Sparkles } from "lucide-react";
import CopyButton from "./CopyButton.jsx";
import SongCard from "./SongCard.jsx";

export default function ResultsSection({
  results,
  onReset,
  onRefreshSongs,
  isRefreshing,
}) {
  const audioRefs = useRef([]);
  const [playingIndex, setPlayingIndex] = useState(null);

  const registerAudioRef = (index, el) => {
    audioRefs.current[index] = el;
  };

  const handleAudioPlay = (activeIndex) => {
    audioRefs.current.forEach((audioEl, idx) => {
      if (idx !== activeIndex && audioEl && !audioEl.paused) {
        audioEl.pause();
      }
    });
    setPlayingIndex(activeIndex);
  };

  const handleAudioEnded = (index) => {
    setPlayingIndex((current) => (current === index ? null : current));
  };

  if (results.isValidSubject === false) {
    return (
      <section className="mx-auto mt-14 w-full max-w-2xl pb-16">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/15 bg-zinc-900/65 px-6 py-10 text-center backdrop-blur-xl sm:p-12">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-zinc-300">
            <ImageOff className="h-5 w-5" />
          </div>
          <p className="font-display text-lg font-semibold text-white sm:text-xl">
            {results.rejectionMessage ||
              "Please upload a photo of a person, group, or pet to match the vibe."}
          </p>
          <button
            type="button"
            onClick={onReset}
            className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Try Another Photo</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto mt-14 w-full max-w-4xl space-y-10 pb-16">
      {/* Mood Summary Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-zinc-900/90 via-zinc-900/65 to-zinc-950/90 p-5 backdrop-blur-xl sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-start gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] leading-snug font-medium tracking-wide text-zinc-300 uppercase">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-300" />
              <span>
                Detected Vibe
                {results.detectedVibe ? `: ${results.detectedVibe}` : ""}
              </span>
            </div>
            <p className="text-sm leading-relaxed font-medium text-zinc-200 sm:text-base">
              {results.moodSummary}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onRefreshSongs}
              disabled={isRefreshing}
              className="inline-flex w-fit shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white hover:text-zinc-950 disabled:pointer-events-none disabled:opacity-50 sm:text-sm"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              />
              <span>{isRefreshing ? "Finding More..." : "More Songs"}</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={isRefreshing}
              className="inline-flex w-fit shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white hover:text-zinc-950 disabled:pointer-events-none disabled:opacity-50 sm:text-sm"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Try Another Photo</span>
            </button>
          </div>
        </div>
      </div>

      {/* 5 Song Cards */}
      {Array.isArray(results.songs) && results.songs.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-lg font-semibold tracking-tight text-white">
            Matched Songs
          </h2>
          <div className="space-y-4">
            {results.songs.map((song, idx) => (
              <SongCard
                key={`${song.title}-${idx}`}
                song={song}
                index={idx}
                isPlaying={playingIndex === idx}
                registerAudioRef={registerAudioRef}
                onAudioPlay={handleAudioPlay}
                onAudioEnded={handleAudioEnded}
              />
            ))}
          </div>
        </div>
      )}

      {/* 5 Aesthetic Captions Stack */}
      {Array.isArray(results.captions) && results.captions.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-semibold tracking-tight text-white">
            Aesthetic Captions
          </h2>
          <div className="flex flex-col gap-2.5">
            {results.captions.map((caption, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-zinc-900/50 px-4 py-3 backdrop-blur-xl transition hover:border-white/20"
              >
                <p className="text-sm text-zinc-200">{caption}</p>
                <CopyButton text={caption} label="Copy" className="shrink-0" />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
