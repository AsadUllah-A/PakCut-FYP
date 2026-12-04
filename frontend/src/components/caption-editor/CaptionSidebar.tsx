"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chunkCaptionWordsIntoLines } from "./captionLayout";

type WordStyle = {
  fontFamily?: string;
  fontWeight?: number;
  textSize?: number;
  color?: string;
  fontAssetId?: string;
};

type CaptionWord = {
  id: string;
  text: string;
  start: number;
  end: number;
  style?: WordStyle;
  lineBreakBefore?: boolean;
  lineBreakAfter?: boolean;
};

type CaptionItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  words: CaptionWord[];
};

type WordPopoverState = {
  captionId: string;
  wordId: string;
  mode: "actions" | "style";
  x: number;
  y: number;
};

type SelectedWord = {
  captionId: string;
  wordId: string;
};

type Props = {
  captions: CaptionItem[];
  currentTime: number;
  selectedCaptionId: string | null;
  captionDirection: "ltr" | "rtl";
  inheritedWordStyle: Required<Pick<WordStyle, "color" | "fontWeight" | "textSize">>;
  showCaptionTools: boolean;
  wordsPerPage: number;
  onToggleTools: () => void;
  onCloseTools: () => void;
  onWordsPerPageChange: (value: number) => void;
  onJumpToTime: (time: number) => void;
  onSelectCaption: (id: string) => void;
  onSplitCaption: (captionId: string, wordId: string) => string | null;
  onEditWord: (captionId: string, wordId: string, text: string) => void;
  onUpdateWordStyle: (captionId: string, wordId: string, updates: Partial<WordStyle>) => void;
  onResetWordStyle: (captionId: string, wordId: string) => void;
};

type WordTokenProps = {
  captionId: string;
  word: CaptionWord;
  active: boolean;
  selected: boolean;
  editing: boolean;
  draftText: string;
  editError: string | null;
  editorRef: React.RefObject<HTMLInputElement | null>;
  onSelect: (captionId: string, word: CaptionWord, target: HTMLButtonElement, clickCount: number) => void;
  onContextMenu: (captionId: string, word: CaptionWord, x: number, y: number) => void;
  onDoubleClick: (captionId: string, word: CaptionWord) => void;
  onDraftChange: (text: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onEditBlur: () => void;
};

const WordToken = memo(function WordToken({
  captionId,
  word,
  active,
  selected,
  editing,
  draftText,
  editError,
  editorRef,
  onSelect,
  onContextMenu,
  onDoubleClick,
  onDraftChange,
  onCommitEdit,
  onCancelEdit,
  onEditBlur,
}: WordTokenProps) {
  if (editing) {
    return (
      <span className="inline-flex max-w-full flex-col align-top">
        <input
          ref={editorRef}
          dir="auto"
          value={draftText}
          maxLength={200}
          aria-label={`Edit word: ${word.text}`}
          aria-invalid={Boolean(editError)}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onDraftChange(event.target.value)}
          onBlur={onEditBlur}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              onCommitEdit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onCancelEdit();
            }
          }}
          className="w-24 rounded border border-green-500 bg-[#111] px-1 py-0.5 text-xs text-white outline-none"
        />
        {editError && <span role="alert" className="max-w-40 text-[10px] text-red-400">{editError}</span>}
      </span>
    );
  }

  return (
    <button
      type="button"
      dir="auto"
      aria-label={`Caption word: ${word.text}`}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(captionId, word, event.currentTarget, event.detail);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onContextMenu(captionId, word, event.clientX, event.clientY);
      }}
      onDoubleClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDoubleClick(captionId, word);
      }}
      className={`max-w-full break-words rounded px-1 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-green-400 ${
        active
          ? "bg-green-500/20 text-green-400 font-semibold"
          : selected
            ? "bg-[#303033] text-white"
            : "text-gray-300 hover:bg-[#252527]"
      }`}
      style={{
        unicodeBidi: "isolate",
        ...(word.style?.color ? { color: word.style.color } : {}),
        ...(word.style?.fontFamily ? { fontFamily: word.style.fontFamily } : {}),
        ...(word.style?.fontWeight ? { fontWeight: word.style.fontWeight } : {}),
      }}
    >
      {word.text}
    </button>
  );
});

export default function CaptionSidebar({
  captions,
  currentTime,
  selectedCaptionId,
  captionDirection,
  inheritedWordStyle,
  showCaptionTools,
  wordsPerPage,
  onToggleTools,
  onCloseTools,
  onWordsPerPageChange,
  onJumpToTime,
  onSelectCaption,
  onSplitCaption,
  onEditWord,
  onUpdateWordStyle,
  onResetWordStyle,
}: Props) {
  const [selectedWord, setSelectedWord] = useState<SelectedWord | null>(null);
  const [popover, setPopover] = useState<WordPopoverState | null>(null);
  const [editingWord, setEditingWord] = useState<{
    captionId: string;
    wordId: string;
  } | null>(null);
  const [draftWordText, setDraftWordText] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const editorInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const editFinishedRef = useRef(false);

  const selectedPopoverWord = useMemo(
    () =>
      popover
        ? captions
            .find((caption) => caption.id === popover.captionId)
            ?.words.find((word) => word.id === popover.wordId) ?? null
        : null,
    [captions, popover]
  );

  const selectWord = useCallback(
    (captionId: string, word: CaptionWord, target: HTMLButtonElement, clickCount: number) => {
      setSelectedWord({ captionId, wordId: word.id });
      setSplitError(null);
      if (clickCount > 1) {
        setPopover(null);
        return;
      }
      const bounds = target.getBoundingClientRect();
      const width = 232;
      const height = 300;
      setPopover({
        captionId,
        wordId: word.id,
        mode: "actions",
        x: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
        y: Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - height - 8)),
      });
    },
    []
  );

  const openWordActions = useCallback(
    (captionId: string, word: CaptionWord, x: number, y: number) => {
      setSelectedWord({ captionId, wordId: word.id });
      setSplitError(null);
      const width = 232;
      const height = 300;
      setPopover({
        captionId,
        wordId: word.id,
        mode: "actions",
        x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
        y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
      });
    },
    []
  );

  const beginWordEdit = useCallback((captionId: string, word: CaptionWord) => {
    setPopover(null);
    setSplitError(null);
    setDraftWordText(word.text);
    setEditError(null);
    editFinishedRef.current = false;
    setEditingWord({ captionId, wordId: word.id });
  }, []);

  useEffect(() => {
    if (!popover) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (!popoverRef.current?.contains(event.target as Node)) {
        setPopover(null);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [popover]);

  useEffect(() => {
    if (editingWord) editorInputRef.current?.focus();
  }, [editingWord]);

  const saveWordEdit = useCallback(() => {
    if (!editingWord || editFinishedRef.current) return;
    const text = draftWordText.trim();
    if (!text) {
      setEditError("A word cannot be empty.");
      return;
    }
    if (/\s/u.test(text)) {
      setEditError("Enter one word only. Multi-word edits are not supported here.");
      return;
    }
    editFinishedRef.current = true;
    onEditWord(editingWord.captionId, editingWord.wordId, text);
    setEditingWord(null);
    setEditError(null);
  }, [draftWordText, editingWord, onEditWord]);

  const cancelWordEdit = useCallback(() => {
    editFinishedRef.current = true;
    setEditingWord(null);
    setEditError(null);
  }, []);

  const handleEditBlur = useCallback(() => {
    if (!editFinishedRef.current) saveWordEdit();
  }, [saveWordEdit]);

  useEffect(() => {
    if (!popover && !editingWord) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (editingWord) {
        event.preventDefault();
        cancelWordEdit();
      } else {
        setPopover(null);
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [cancelWordEdit, editingWord, popover]);

  return (
    <div className="relative flex w-full max-w-full shrink-0 flex-col border-r border-[#222] bg-[#141415] md:w-[320px]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#222] px-4">
        <span className="text-xs font-bold tracking-wider text-gray-400">
          CAPTIONS ({captions.length})
        </span>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleTools();
            }}
            className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors ${
              showCaptionTools
                ? "border-green-500/30 bg-green-500/10 text-green-400"
                : "border-transparent text-gray-400 hover:bg-[#222]"
            }`}
          >
            <span>&lt;/&gt;</span> Tools
          </button>

          <span className="font-mono text-xs text-gray-500">
            {Math.floor(currentTime / 60).toString().padStart(2, "0")}
            :{(currentTime % 60).toFixed(2).padStart(5, "0")}
          </span>
        </div>
      </div>

      <div className="custom-scrollbar relative flex-1 overflow-y-auto pb-10">
        {showCaptionTools && (
          <div
            className="absolute inset-0 z-10 flex flex-col bg-[#141415]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#222] p-4">
              <h3 className="font-semibold text-white">Caption tools</h3>
              <button
                type="button"
                onClick={onCloseTools}
                aria-label="Close caption tools"
                className="p-1 text-gray-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              <label className="mb-2 block text-xs text-gray-300">
                Words per screen
              </label>

              <div className="flex gap-2">
                {[3, 4, 6, 8, 10].map((num) => (
                  <button
                    type="button"
                    key={num}
                    onClick={() => onWordsPerPageChange(num)}
                    className={`flex-1 rounded border py-1.5 text-xs ${
                      wordsPerPage === num
                        ? "border-[#555] bg-[#2a2a2b] text-white"
                        : "border-[#333] bg-[#1a1a1a] text-gray-400 hover:border-[#444]"
                    }`}
                  >
                    {num}
                  </button>
                ))}
                {splitError && (
                  <p role="alert" className="px-3 py-1 text-[11px] text-red-400">
                    {splitError}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col">
          {captions.map((cap, index) => {
            const isActive = currentTime >= cap.start && currentTime <= cap.end;
            const isSelected = selectedCaptionId === cap.id;

            return (
              <div
                key={cap.id}
                onClick={() => {
                  onJumpToTime(cap.start);
                  onSelectCaption(cap.id);
                }}
                className={`group flex cursor-pointer gap-3 border-b border-[#222] p-4 transition-colors ${
                  isSelected
                    ? "border-r-4 border-r-green-500 bg-[#1a1a1b]"
                    : isActive
                      ? "border-r-4 border-r-green-500/50 bg-[#141415]"
                      : "border-r-4 border-r-transparent hover:bg-[#1a1a1b]"
                }`}
              >
                <span className="mt-1 w-3 text-right text-[10px] text-gray-500">
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1 text-right">
                  <div
                    dir={captionDirection}
                    style={{
                      direction: captionDirection,
                      unicodeBidi: "isolate",
                    }}
                  >
                    {chunkCaptionWordsIntoLines(cap.words, 500, captionDirection).map((line) => (
                      <div
                        key={line[0].id}
                        className="flex w-full flex-wrap justify-start gap-x-1.5 gap-y-1.5"
                      >
                        {line.map((word) => (
                          <WordToken
                            key={word.id}
                            captionId={cap.id}
                            word={word}
                            active={currentTime >= word.start && currentTime <= word.end}
                            selected={
                              selectedWord?.captionId === cap.id &&
                              selectedWord?.wordId === word.id
                            }
                            editing={editingWord?.captionId === cap.id && editingWord.wordId === word.id}
                            draftText={draftWordText}
                            editError={
                              editingWord?.captionId === cap.id && editingWord.wordId === word.id
                                ? editError
                                : null
                            }
                            editorRef={editorInputRef}
                            onSelect={selectWord}
                            onContextMenu={openWordActions}
                            onDoubleClick={beginWordEdit}
                            onDraftChange={(text) => {
                              setDraftWordText(text);
                              setEditError(null);
                            }}
                            onCommitEdit={saveWordEdit}
                            onCancelEdit={cancelWordEdit}
                            onEditBlur={handleEditBlur}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {popover && selectedPopoverWord && (
        <div
          ref={popoverRef}
          role="group"
          aria-label={`${popover.mode === "actions" ? "Actions" : "Style"} for ${selectedPopoverWord.text}`}
          className="fixed z-[100] w-56 rounded-md border border-[#3a3a3d] bg-[#202022] p-2 shadow-2xl"
          style={{
            left: popover.x,
            top: popover.y,
            maxHeight: "min(300px, calc(100vh - 16px))",
            overflowY: "auto",
          }}
        >
          {popover.mode === "actions" ? (
            <div className="flex flex-col gap-1">
              {(["split", "edit", "style"] as const).map((action) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => {
                    if (action === "split") {
                      const error = onSplitCaption(
                        popover.captionId,
                        selectedPopoverWord.id
                      );
                      if (error) {
                        setSplitError(error);
                      } else {
                        setPopover(null);
                        setSplitError(null);
                      }
                    } else if (action === "edit") {
                      beginWordEdit(popover.captionId, selectedPopoverWord);
                    } else {
                      setPopover((current) => current ? { ...current, mode: "style" } : current);
                    }
                  }}
                  className="rounded px-3 py-2 text-left text-xs capitalize text-gray-200 hover:bg-[#303033] focus:bg-[#303033] focus:outline-none"
                >
                  {action}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="truncate text-xs font-semibold text-white">{selectedPopoverWord.text}</span>
                <button
                  type="button"
                  onClick={() => setPopover(null)}
                  aria-label="Close word style"
                  className="px-1 text-gray-400 hover:text-white"
                >
                  ✕
                </button>
              </div>
              <label className="flex items-center justify-between text-xs text-gray-300">
                Color
                <input
                  type="color"
                  aria-label="Word color"
                  value={selectedPopoverWord.style?.color ?? inheritedWordStyle.color}
                  onChange={(event) =>
                    onUpdateWordStyle(popover.captionId, selectedPopoverWord.id, { color: event.target.value })
                  }
                  className="h-7 w-10 cursor-pointer rounded border border-[#444] bg-transparent"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-300">
                Size
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    aria-label="Word size"
                    min={10}
                    max={300}
                    step={1}
                    value={selectedPopoverWord.style?.textSize ?? inheritedWordStyle.textSize}
                    onChange={(event) =>
                      onUpdateWordStyle(popover.captionId, selectedPopoverWord.id, { textSize: Number(event.target.value) })
                    }
                    className="min-w-0 flex-1 accent-green-500"
                  />
                  <span className="w-8 text-right">{selectedPopoverWord.style?.textSize ?? inheritedWordStyle.textSize}</span>
                </div>
              </label>
              <label className="flex items-center justify-between text-xs text-gray-300">
                Weight
                <select
                  aria-label="Word weight"
                  value={selectedPopoverWord.style?.fontWeight ?? inheritedWordStyle.fontWeight}
                  onChange={(event) =>
                    onUpdateWordStyle(popover.captionId, selectedPopoverWord.id, { fontWeight: Number(event.target.value) })
                  }
                  className="rounded border border-[#444] bg-[#161618] px-2 py-1 text-xs text-white"
                >
                  {[400, 600, 700, 900].map((weight) => (
                    <option key={weight} value={weight}>{weight}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => onResetWordStyle(popover.captionId, selectedPopoverWord.id)}
                className="rounded border border-[#3b3b3e] px-2 py-1.5 text-left text-xs text-gray-300 hover:bg-[#303033]"
              >
                Reset to inherited style
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
