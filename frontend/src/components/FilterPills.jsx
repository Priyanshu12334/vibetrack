const LANGUAGES = ["Mixed", "Hindi", "Punjabi", "English"];
const VIBES = ["Aesthetic", "Romantic", "Sad", "Chill", "Swag"];

export default function FilterPills({
  language,
  onLanguageChange,
  vibe,
  onVibeChange,
  disabled,
}) {
  return (
    <div className="space-y-4">
      <div>
        <span className="mb-2 block text-xs font-medium tracking-wider text-zinc-400 uppercase">
          Language
        </span>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((item) => {
            const active = language === item;
            return (
              <button
                key={item}
                type="button"
                disabled={disabled}
                onClick={() => onLanguageChange(item)}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-200 sm:text-sm ${
                  active
                    ? "border-white bg-white text-zinc-950 shadow-sm shadow-white/10"
                    : "border-white/10 bg-zinc-900/60 text-zinc-300 hover:border-white/25 hover:bg-zinc-800/80 hover:text-white"
                } disabled:pointer-events-none disabled:opacity-45`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-xs font-medium tracking-wider text-zinc-400 uppercase">
          Vibe <span className="normal-case text-zinc-500">(optional)</span>
        </span>
        <div className="flex flex-wrap gap-2">
          {VIBES.map((item) => {
            const active = vibe === item;
            return (
              <button
                key={item}
                type="button"
                disabled={disabled}
                onClick={() => onVibeChange(active ? "" : item)}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-200 sm:text-sm ${
                  active
                    ? "border-white bg-white text-zinc-950 shadow-sm shadow-white/10"
                    : "border-white/10 bg-zinc-900/60 text-zinc-300 hover:border-white/25 hover:bg-zinc-800/80 hover:text-white"
                } disabled:pointer-events-none disabled:opacity-45`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
