"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { apiFetch, apiFetchBlob, ApiError } from "@/lib/api/client";
import { fontCoverageError, readFontCoverage, type FontCoverage } from "./fontCoverage";

export type FontAsset = {
  id: string;
  display_name: string;
  family_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
};

type FontAssetListResponse = {
  fonts: FontAsset[];
};

type CustomFontUploadProps = {
  selectedFontId: string | null;
  requiredFontIds?: string[];
  /** "rtl" for Urdu captions, "ltr" for English and Roman Urdu. */
  captionDirection: "ltr" | "rtl";
  onSelect: (font: FontAsset | null) => void;
  onFontsReadyChange?: (ready: boolean, error: string | null) => void;
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = [".ttf", ".otf"];
const ENGLISH_PREVIEW = "Hello, this is my custom font.";
const URDU_PREVIEW = "یہ میرا منتخب کردہ فونٹ ہے۔";

const formatFileSize = (size: number) => {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

export default function CustomFontUpload({
  selectedFontId,
  requiredFontIds = [],
  captionDirection,
  onSelect,
  onFontsReadyChange,
}: CustomFontUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const loadedFontsRef = useRef<Map<string, FontFace>>(new Map());
  const coverageRef = useRef<Map<string, FontCoverage | null>>(new Map());
  const [fonts, setFonts] = useState<FontAsset[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const unloadFont = useCallback((fontId: string) => {
    const loadedFont = loadedFontsRef.current.get(fontId);
    if (!loadedFont) return;
    document.fonts.delete(loadedFont);
    loadedFontsRef.current.delete(fontId);
  }, []);

  const loadFont = useCallback(
    async (font: FontAsset) => {
      if (loadedFontsRef.current.has(font.id)) return;

      const blob = await apiFetchBlob(`/api/videos/fonts/${font.id}/file`);
      coverageRef.current.set(font.id, readFontCoverage(await blob.arrayBuffer()));
      const objectUrl = URL.createObjectURL(blob);
      objectUrlsRef.current.add(objectUrl);
      try {
        const fontFace = new FontFace(font.family_name, `url(${objectUrl})`);
        await fontFace.load();
        document.fonts.add(fontFace);
        loadedFontsRef.current.set(font.id, fontFace);
      } finally {
        URL.revokeObjectURL(objectUrl);
        objectUrlsRef.current.delete(objectUrl);
      }
    },
    [],
  );

  const loadFonts = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    onFontsReadyChange?.(false, null);
    try {
      const response = await apiFetch<FontAssetListResponse>("/api/videos/fonts");
      setFonts(response.fonts);
      const selected = response.fonts.find((font) => font.id === selectedFontId);
      if (selectedFontId && !selected) {
        onSelect(null);
      }
      const required = response.fonts.filter(
        (font) => font.id === selectedFontId || requiredFontIds.includes(font.id)
      );
      const missingRequired = requiredFontIds.some(
        (fontId) => !response.fonts.some((font) => font.id === fontId)
      );
      if (missingRequired) {
        throw new Error("A saved word style uses an uploaded font that is no longer available.");
      }
      await Promise.all(required.map(loadFont));
      onFontsReadyChange?.(true, null);
    } catch (loadError) {
      const message = getErrorMessage(loadError, "Uploaded fonts could not be loaded.");
      setError(message);
      onFontsReadyChange?.(false, message);
    } finally {
      setIsLoading(false);
    }
  }, [loadFont, onFontsReadyChange, onSelect, requiredFontIds, selectedFontId]);

  useEffect(() => {
    void loadFonts();
  }, [loadFonts]);

  useEffect(() => {
    return () => {
      loadedFontsRef.current.forEach((fontFace) => document.fonts.delete(fontFace));
      loadedFontsRef.current.clear();
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current.clear();
    };
  }, []);

  const selectFont = async (font: FontAsset | null) => {
    setError(null);
    setStatus(null);
    if (!font) {
      if (selectedFontId) unloadFont(selectedFontId);
      onSelect(null);
      onFontsReadyChange?.(true, null);
      return;
    }
    onFontsReadyChange?.(false, null);
    try {
      await loadFont(font);
      const coverageError = fontCoverageError(
        coverageRef.current.get(font.id),
        captionDirection
      );
      if (coverageError) {
        // Keep the current font: the captions stay valid, so exporting is still possible.
        setError(coverageError);
        onFontsReadyChange?.(true, null);
        return;
      }
      onSelect(font);
      onFontsReadyChange?.(true, null);
      setStatus(`${font.display_name} selected.`);
    } catch (loadError) {
      const message = getErrorMessage(loadError, "The selected font could not be previewed.");
      setError(message);
      onFontsReadyChange?.(false, message);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(extension)) {
      setError("Only .ttf and .otf files are supported.");
      return;
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      setError("Font files must be larger than 0 bytes and no larger than 10 MB.");
      return;
    }

    const coverageError = fontCoverageError(
      readFontCoverage(await file.arrayBuffer()),
      captionDirection
    );
    if (coverageError) {
      setStatus(null);
      setError(coverageError);
      return;
    }

    setIsUploading(true);
    setError(null);
    setStatus("Uploading font...");
    try {
      const body = new FormData();
      body.append("file", file);
      const uploaded = await apiFetch<FontAsset>("/api/videos/fonts", {
        method: "POST",
        body,
      });
      setFonts((existing) => [uploaded, ...existing.filter((font) => font.id !== uploaded.id)]);
      await selectFont(uploaded);
      setStatus(`${uploaded.display_name} uploaded and selected.`);
    } catch (uploadError) {
      setError(getErrorMessage(uploadError, "Font upload failed."));
      setStatus(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async () => {
    const selected = fonts.find((font) => font.id === selectedFontId);
    if (!selected) return;

    setIsRemoving(true);
    setError(null);
    setStatus(null);
    try {
      await apiFetch<void>(`/api/videos/fonts/${selected.id}`, { method: "DELETE" });
      unloadFont(selected.id);
      setFonts((existing) => existing.filter((font) => font.id !== selected.id));
      onSelect(null);
      setStatus(`${selected.display_name} removed.`);
    } catch (removeError) {
      setError(getErrorMessage(removeError, "Font could not be removed."));
    } finally {
      setIsRemoving(false);
    }
  };

  const selectedFont = fonts.find((font) => font.id === selectedFontId) ?? null;

  return (
    <section className="mb-3.5 space-y-3">
      <div>
        <label className="sk-label text-xs block mb-1">Custom Font</label>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="sk-btn w-full px-3 py-1.5 text-xs"
        >
          {isUploading ? "Uploading..." : "Upload Your Font ↑"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".ttf,.otf,font/ttf,font/otf"
          onChange={handleUpload}
          className="hidden"
        />
        <p className="mt-1.5 text-[10px] text-gray-400">Supported formats: TTF, OTF · Maximum size: 10 MB</p>
      </div>

      {isLoading ? (
        <p className="text-xs text-gray-400">Loading your font library...</p>
      ) : fonts.length === 0 ? (
        <p className="text-xs text-gray-400">No custom font uploaded.</p>
      ) : (
        <div className="space-y-2">
          <label className="sk-label text-xs block">Your Fonts</label>
          <select
            value={selectedFontId ?? ""}
            onChange={(event) => {
              const next = fonts.find((font) => font.id === event.target.value) ?? null;
              void selectFont(next);
            }}
            className="sk-field w-full h-[30px] px-3 text-xs"
          >
            <option value="">
              {captionDirection === "rtl" ? "Noto Sans Arabic (default)" : "Sans Serif (default)"}
            </option>
            {fonts.map((font) => (
              <option key={font.id} value={font.id}>
                {font.display_name}
              </option>
            ))}
          </select>
        </div>
      )}

      {selectedFont && (
        <div className="sk-card cursor-default space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-xs text-white" title={selectedFont.display_name}>
              {selectedFont.display_name}
            </span>
            <span className="shrink-0 text-[10px] text-gray-500">
              {formatFileSize(selectedFont.file_size)}
            </span>
          </div>
          <div
            className="space-y-1 text-sm text-white"
            style={{ fontFamily: `"${selectedFont.family_name}", sans-serif` }}
          >
            <p>{ENGLISH_PREVIEW}</p>
            <p dir="rtl">{URDU_PREVIEW}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void selectFont(selectedFont)}
              className="sk-btn px-2.5 py-1 text-[11px]"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="sk-btn px-2.5 py-1 text-[11px]"
            >
              Replace
            </button>
            <button
              type="button"
              onClick={() => void handleRemove()}
              disabled={isRemoving}
              className="sk-btn sk-btn-danger px-2.5 py-1 text-[11px]"
            >
              {isRemoving ? "Removing..." : "Remove"}
            </button>
          </div>
        </div>
      )}

      {status && <p className="text-xs text-green-400">{status}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </section>
  );
}