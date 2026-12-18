import { useEffect, useState } from "react";

const BAR_DELAYS = ["0ms", "150ms", "300ms", "100ms", "250ms", "50ms", "200ms"];

const LOADING_MESSAGES = [
  {
    title: "Finding songs that match your vibe...",
    subtitle: "Matching your photo with 5 trending songs & captions",
  },
  {
    title: "Scanning lighting, outfit and overall vibe...",
    subtitle: "Picking tracks that actually hit right",
  },
  {
    title: "Filtering viral Instagram and trending tracks...",
    subtitle: "No filler songs, only pure vibe",
  },
  {
    title: "Checking the mood for the perfect caption...",
    subtitle: "Almost ready\u2014tuning the final playlist",
  },
];

export default function EqualizerLoader() {
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    const intervalId = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, 5000);

    return () => clearInterval(intervalId);
  }, []);

  const current = LOADING_MESSAGES[messageIndex];

  return (
    <div
      aria-live="polite"
      className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-zinc-900/50 px-6 py-10 text-center backdrop-blur-xl"
    >
      <div className="mb-5 flex h-12 items-end gap-1.5" aria-hidden="true">
        {BAR_DELAYS.map((delay, idx) => (
          <span
            key={idx}
            style={{ animationDelay: delay }}
            className="animate-eq-bar h-full w-1.5 rounded-full bg-gradient-to-t from-zinc-500 via-zinc-200 to-white"
          />
        ))}
      </div>

      <div key={messageIndex} className="animate-fade-slide-up">
        <p className="font-display text-lg font-semibold tracking-tight text-white">
          {current.title}
        </p>
        <p className="mt-1 text-sm text-zinc-400">{current.subtitle}</p>
      </div>
    </div>
  );
}
