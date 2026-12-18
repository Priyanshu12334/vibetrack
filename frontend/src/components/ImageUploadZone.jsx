import { useRef, useState } from "react";
import { ImagePlus, Upload, X } from "lucide-react";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export default function ImageUploadZone({
  previewUrl,
  fileName,
  onFileSelect,
  onRemove,
  onError,
  disabled,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onError("Please upload a valid image file (JPG, PNG, WEBP, etc.).");
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      onError("Image is too large. Maximum allowed size is 5 MB.");
      return;
    }
    onError(null);
    onFileSelect(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const droppedFile = e.dataTransfer.files?.[0];
    handleFile(droppedFile);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleInputChange = (e) => {
    const selectedFile = e.target.files?.[0];
    handleFile(selectedFile);
    e.target.value = "";
  };

  if (previewUrl) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/60 p-3 backdrop-blur-xl transition-all duration-300">
        <div className="relative flex h-56 items-center justify-center overflow-hidden rounded-xl bg-zinc-950 sm:h-64">
          {/* Blurred ambient backdrop for portrait/non-16:9 photos */}
          <img
            src={previewUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-2xl select-none"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-black/35"
          />

          <img
            src={previewUrl}
            alt="Selected photo preview"
            className="relative z-10 h-full w-full object-contain"
          />
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label="Remove image"
            className="absolute top-3 right-3 z-20 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/70 text-zinc-200 backdrop-blur-md transition hover:scale-105 hover:bg-white hover:text-black disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {fileName && (
          <div className="mt-2.5 flex items-center justify-between px-1 text-xs text-zinc-400">
            <span className="truncate">{fileName}</span>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled}
              className="ml-4 shrink-0 cursor-pointer font-medium text-zinc-300 underline-offset-4 transition hover:text-white hover:underline disabled:opacity-40"
            >
              Change photo
            </button>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          onChange={handleInputChange}
          className="hidden"
        />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !disabled) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      className={`group relative flex h-56 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center backdrop-blur-xl transition-all duration-300 sm:h-64 ${
        isDragging
          ? "border-white/50 bg-white/[0.07] scale-[1.01]"
          : "border-white/15 bg-zinc-900/45 hover:border-white/30 hover:bg-zinc-900/65"
      } ${disabled ? "pointer-events-none opacity-50" : ""}`}
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-300 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:border-white/25 group-hover:text-white">
        {isDragging ? (
          <Upload className="h-6 w-6" />
        ) : (
          <ImagePlus className="h-6 w-6" />
        )}
      </div>
      <p className="text-sm font-medium text-zinc-100 sm:text-base">
        Drop your photo here, or{" "}
        <span className="text-white underline decoration-white/30 underline-offset-4 group-hover:decoration-white">
          browse
        </span>
      </p>
      <p className="mt-1.5 text-xs text-zinc-500">
        PNG, JPG, WEBP up to 5 MB • Processed in memory, never saved
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleInputChange}
        className="hidden"
      />
    </div>
  );
}
