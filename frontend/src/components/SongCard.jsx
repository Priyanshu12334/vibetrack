import { useEffect, useRef, useState } from "react";
import { ExternalLink, Music, Pause, Play } from "lucide-react";
import CopyButton from "./CopyButton.jsx";

function SpotifyIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.503 17.306a.748.748 0 0 1-1.03.249c-2.82-1.723-6.37-2.112-10.553-1.157a.75.75 0 0 1-.334-1.462c4.576-1.045 8.5-.595 11.668 1.34a.75.75 0 0 1 .249 1.03zm1.469-3.266a.937.937 0 0 1-1.288.308c-3.228-1.984-8.15-2.559-11.969-1.4a.938.938 0 1 1-.544-1.795c4.362-1.324 9.784-.682 13.493 1.599a.937.937 0 0 1 .308 1.288zm.126-3.401c-3.871-2.299-10.258-2.51-13.954-1.388a1.125 1.125 0 1 1-.652-2.153c4.242-1.288 11.294-1.039 15.752 1.608a1.125 1.125 0 0 1-1.146 1.933z" />
    </svg>
  );
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function SongCard({
  song,
  index,
  isPlaying,
  registerAudioRef,
  onAudioPlay,
  onAudioEnded,
}) {
  const [imgError, setImgError] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const audioRef = useRef(null);

  const setRefs = (el) => {
    audioRef.current = el;
    registerAudioRef(index, el);
  };

  useEffect(() => {
    const audio = audioRef.current;
    setAudioError(false);
    setCurrentTime(0);
    setDuration(30);
    if (!audio) return;
    audio.pause();
    audio.load();
  }, [song.previewUrl]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || audioError) return;
    if (audio.paused) {
      try {
        if (audio.readyState === 0) {
          audio.load();
        }
        await audio.play();
      } catch {
        setAudioError(true);
        onAudioEnded(index);
      }
    } else {
      audio.pause();
    }
  };

  const handleSeekChange = (e) => {
    const audio = audioRef.current;
    const newTime = Number(e.target.value);
    if (!audio || !Number.isFinite(newTime)) return;
    audio.currentTime = newTime;
    setCurrentTime(newTime);
  };

  const progressPercent =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const spotifySearchUrl = `https://open.spotify.com/search/${encodeURIComponent(
    `${song.title} ${song.artist}`
  )}`;

  return (
    <article
      className={`group rounded-2xl border p-3.5 backdrop-blur-md transition-all duration-300 sm:p-5 ${
        isPlaying
          ? "border-indigo-400/50 bg-white/[0.05] shadow-[0_0_28px_-6px_rgba(129,140,248,0.28)]"
          : "border-white/10 bg-white/[0.03] hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.05] hover:shadow-lg hover:shadow-black/40"
      }`}
    >
      {/* Top Row: Compact Horizontal Poster + Info */}
      <div className="flex items-center gap-3.5">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-zinc-900/80 shadow-md shadow-black/40 sm:h-24 sm:w-24">
          {song.coverUrl && !imgError ? (
            <img
              src={song.coverUrl}
              alt={`${song.title} cover art`}
              onError={() => setImgError(true)}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500">
              <Music className="h-7 w-7 sm:h-8 sm:w-8" />
            </div>
          )}
          <span className="absolute top-1.5 left-1.5 rounded-full border border-white/15 bg-black/65 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-md">
            #{index + 1}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-white sm:text-lg">
              {song.title}
            </h3>
            <p className="truncate text-sm text-zinc-400">{song.artist}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <CopyButton
              text={song.title}
              label="Copy"
              className="px-2.5 py-1 text-[11px] sm:px-3 sm:py-1.5 sm:text-xs"
            />
            <a
              href={spotifySearchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-emerald-400/50 hover:bg-emerald-500/15 hover:text-emerald-300 sm:px-3.5 sm:py-1.5 sm:text-xs"
            >
              <SpotifyIcon className="h-3 w-3 text-emerald-400 sm:h-3.5 sm:w-3.5" />
              <span>Listen on Spotify</span>
              <ExternalLink className="h-2.5 w-2.5 opacity-70 sm:h-3 sm:w-3" />
            </a>
          </div>
        </div>
      </div>

          {/* Tight Modern Custom Audio Player */}
          {song.previewUrl && (
            <div className="mt-3">
              <audio
                ref={setRefs}
                preload="metadata"
                src={song.previewUrl}
                onPlay={() => onAudioPlay(index)}
                onPause={() => onAudioEnded(index)}
                onEnded={() => {
                  setCurrentTime(0);
                  onAudioEnded(index);
                }}
                onError={() => {
                  setAudioError(true);
                  onAudioEnded(index);
                }}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setDuration(d);
                }}
                onTimeUpdate={(e) => {
                  setCurrentTime(e.currentTarget.currentTime);
                }}
              />

              {audioError ? (
                <a
                  href={spotifySearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-black/40 px-3 py-2 text-xs text-zinc-300 transition hover:border-emerald-400/40 hover:text-emerald-300"
                >
                  <span className="inline-flex items-center gap-2">
                    <SpotifyIcon className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Open full track on Spotify</span>
                  </span>
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
              ) : (
                <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-black/40 px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? `Pause ${song.title}` : `Play ${song.title}`}
                    className={`inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all duration-200 ${
                      isPlaying
                        ? "bg-indigo-400 text-zinc-950 shadow-sm shadow-indigo-400/30 hover:bg-indigo-300"
                        : "bg-white text-zinc-950 hover:bg-zinc-200"
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="h-3 w-3 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-3 w-3 fill-current" />
                    )}
                  </button>

                  {isPlaying && (
                    <div
                      aria-hidden="true"
                      className="flex h-3.5 items-end gap-0.5 px-0.5"
                    >
                      <span
                        style={{ animationDelay: "0ms" }}
                        className="animate-eq-bar h-full w-0.5 rounded-full bg-indigo-400"
                      />
                      <span
                        style={{ animationDelay: "180ms" }}
                        className="animate-eq-bar h-full w-0.5 rounded-full bg-indigo-300"
                      />
                      <span
                        style={{ animationDelay: "90ms" }}
                        className="animate-eq-bar h-full w-0.5 rounded-full bg-indigo-400"
                      />
                      <span
                        style={{ animationDelay: "270ms" }}
                        className="animate-eq-bar h-full w-0.5 rounded-full bg-indigo-300"
                      />
                    </div>
                  )}

                  <div className="group/bar relative flex h-5 flex-1 items-center">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        style={{ width: `${progressPercent}%` }}
                        className={`h-full rounded-full transition-[width] duration-75 ${
                          isPlaying ? "bg-indigo-400" : "bg-white/80"
                        }`}
                      />
                    </div>
                    <div
                      style={{ left: `calc(${progressPercent}% - 6px)` }}
                      className={`pointer-events-none absolute h-3 w-3 rounded-full shadow-sm transition-transform duration-150 group-hover/bar:scale-110 ${
                        isPlaying ? "bg-indigo-300" : "bg-white"
                      }`}
                    />
                    <input
                      type="range"
                      min={0}
                      max={duration || 30}
                      step={0.1}
                      value={currentTime}
                      onChange={handleSeekChange}
                      aria-label="Seek audio preview"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>

                  <span className="shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>
                </div>
              )}
            </div>
          )}
    </article>
  );
}
