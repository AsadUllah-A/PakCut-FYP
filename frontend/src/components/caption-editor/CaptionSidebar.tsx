"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LINES_PER_SCREEN_OPTIONS,
  canFillLines,
  chunkCaptionWordsIntoLines,
  wordsPerLineForLines,
} from "./captionLayout";
import { URDU_KEYBOARD_ATTRIBUTE } from "./urduKeyboardLayout";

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
  mode: "actions" | "style" | "insert-before" | "insert-after";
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
  linesPerScreen: number;
  /** False when the active motion layout draws its own shape and ignores the line count. */
  linesApplyToLayout: boolean;
  motionLayoutLabel: string;
  onUseLineLayout: () => void;
  onToggleTools: () => void;
  onCloseTools: () => void;
  onWordsPerPageChange: (value: number) => void;
  onLinesPerScreenChange: (value: number) => void;
  onJumpToTime: (time: number) => void;
  onSelectCaption: (id: string) => void;
  onSplitCaption: (captionId: string, wordId: string) => string | null;
  onMergeCaption: (captionId: string) => string | null;
  onInsertWords: (
    captionId: string,
    wordId: string,
    side: "before" | "after",
    text: string
  ) => string | null;
  onEditWord: (captionId: string, wordId: string, text: string) => string | null;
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
          data-urdu-input=""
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
          className="sk-field w-24 px-2 py-1 text-[13px]"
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
      className={`sk-key max-w-full break-words px-2.5 pt-[3px] pb-[5px] text-[13px] ${
        active ? "sk-key-on" : selected ? "sk-key-down" : ""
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
  linesPerScreen,
  linesApplyToLayout,
  motionLayoutLabel,
  onUseLineLayout,
  onToggleTools,
  onCloseTools,
  onWordsPerPageChange,
  onLinesPerScreenChange,
  onJumpToTime,
  onSelectCaption,
  onSplitCaption,
  onMergeCaption,
  onInsertWords,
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
  const [draftInsertText, setDraftInsertText] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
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
      setActionError(null);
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
      setActionError(null);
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
    setActionError(null);
    setDraftWordText(word.text);
    setEditError(null);
    editFinishedRef.current = false;
    setEditingWord({ captionId, wordId: word.id });
  }, []);

  useEffect(() => {
    if (!popover) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // The on-screen Urdu keyboard types into this popover, so it does not count as outside.
      if (
        !popoverRef.current?.contains(target) &&
        !target.closest(`[${URDU_KEYBOARD_ATTRIBUTE}]`)
      ) {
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
    const error = onEditWord(editingWord.captionId, editingWord.wordId, text);
    if (error) {
      setEditError(error);
      return;
    }
    editFinishedRef.current = true;
    setEditingWord(null);
    setEditError(null);
  }, [draftWordText, editingWord, onEditWord]);

  const commitInsertedWords = useCallback(() => {
    if (
      !popover ||
      (popover.mode !== "insert-before" && popover.mode !== "insert-after")
    ) {
      return;
    }
    const error = onInsertWords(
      popover.captionId,
      popover.wordId,
      popover.mode === "insert-before" ? "before" : "after",
      draftInsertText
    );
    if (error) {
      setActionError(error);
    } else {
      setPopover(null);
      setActionError(null);
      setDraftInsertText("");
    }
  }, [draftInsertText, onInsertWords, popover]);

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
    <div className="sk-panel relative flex w-full max-w-full shrink-0 flex-col gap-2 p-2 md:w-[316px]">
      <div className="flex h-7 shrink-0 items-center justify-between px-1">
        <span className="sk-label text-[13px] font-bold">
          CAPTIONS ({captions.length})
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleTools();
            }}
            aria-pressed={showCaptionTools}
            className={`sk-btn h-[27px] px-2.5 text-xs ${showCaptionTools ? "sk-btn-down" : ""}`}
          >
            <span>&lt;/&gt;</span> Tools
          </button>

          <span className="sk-lcd px-2 py-[7px] text-[11px]">
            {Math.floor(currentTime / 60).toString().padStart(2, "0")}
            :{(currentTime % 60).toFixed(2).padStart(5, "0")}
          </span>
        </div>
      </div>

      <div className="sk-well relative min-h-0 flex-1 overflow-hidden">
        {showCaptionTools && (
          <div
            className="sk-scroll absolute inset-0 z-10 flex flex-col overflow-y-auto rounded-[9px] bg-[#18191b]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-2">
              <h3 className="font-semibold text-white">Caption tools</h3>
              <button
                type="button"
                onClick={onCloseTools}
                aria-label="Close caption tools"
                className="sk-btn h-6 w-7 text-xs"
              >
                ✕
              </button>
            </div>

            <div className="p-3">
              <label className="sk-label mb-1.5 block text-xs">
                Words per screen
              </label>

              <div className="sk-well flex gap-1 p-1">
                {[3, 4, 6, 8, 10].map((num) => (
                  <button
                    type="button"
                    key={num}
                    onClick={() => onWordsPerPageChange(num)}
                    aria-pressed={wordsPerPage === num}
                    className={`sk-btn flex-1 py-1 text-xs ${wordsPerPage === num ? "sk-btn-on" : ""}`}
                  >
                    {num}
                  </button>
                ))}
              </div>

              <label className="sk-label mb-1.5 mt-4 block text-xs">
                Lines per screen
              </label>

              <div className="sk-well flex gap-1 p-1" role="group" aria-label="Lines per screen">
                {LINES_PER_SCREEN_OPTIONS.map((num) => {
                  const available = canFillLines(wordsPerPage, num);
                  return (
                    <button
                      type="button"
                      key={num}
                      disabled={!available}
                      aria-pressed={linesPerScreen === num}
                      title={
                        available
                          ? `${num} ${num === 1 ? "line" : "lines"} per screen`
                          : `Needs at least ${num} words per screen`
                      }
                      onClick={() => onLinesPerScreenChange(num)}
                      className={`sk-btn flex-1 py-1 text-xs ${linesPerScreen === num ? "sk-btn-on" : ""}`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
                Up to {wordsPerLineForLines(wordsPerPage, linesPerScreen)} words per line. The last
                screen of a caption can have fewer lines.
              </p>
              {!linesApplyToLayout && (
                <div
                  role="status"
                  className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200"
                >
                  The {motionLayoutLabel} motion layout draws its own shape, so the line count does
                  not apply to it.
                  <button
                    type="button"
                    onClick={onUseLineLayout}
                    className="sk-btn mt-1.5 w-full px-2 py-1 text-[11px]"
                  >
                    Use Line layout
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="sk-scroll flex h-full flex-col gap-1 overflow-y-auto p-1">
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
                className={`sk-row group flex shrink-0 cursor-pointer gap-2 px-2.5 pt-2.5 pb-3 ${
                  isSelected ? "sk-row-on" : ""
                }`}
              >
                <span className="mt-1.5 w-4 shrink-0 text-right text-[11px] font-semibold text-gray-500">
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
                        className="flex w-full flex-wrap justify-start gap-x-1.5 gap-y-2.5"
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
                <span
                  aria-hidden="true"
                  className={`sk-led mt-2.5 ${isActive ? "" : "sk-led-off"}`}
                />
              </div>
            );
          })}
        </div>
      </div>

      {popover && selectedPopoverWord && (
        <div
          ref={popoverRef}
          role="group"
          aria-label={`${
            popover.mode === "actions"
              ? "Actions"
              : popover.mode === "style"
                ? "Style"
                : "Insert words"
          } for ${selectedPopoverWord.text}`}
          className="sk-panel sk-scroll fixed z-[100] w-56 p-2"
          style={{
            left: popover.x,
            top: popover.y,
            maxHeight: "min(300px, calc(100vh - 16px))",
            overflowY: "auto",
          }}
        >
          {popover.mode === "actions" ? (
            <div className="flex flex-col gap-1">
              {([
                { action: "insert-before", label: "Add words before" },
                { action: "insert-after", label: "Add words after" },
                { action: "merge", label: "Merge with next caption" },
                { action: "split", label: "Split" },
                { action: "edit", label: "Edit" },
                { action: "style", label: "Style" },
              ] as const).map(({ action, label }) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => {
                    if (action === "insert-before" || action === "insert-after") {
                      setDraftInsertText("");
                      setActionError(null);
                      setPopover((current) => current ? { ...current, mode: action } : current);
                    } else if (action === "merge") {
                      const error = onMergeCaption(popover.captionId);
                      if (error) {
                        setActionError(error);
                      } else {
                        setPopover(null);
                        setActionError(null);
                      }
                    } else if (action === "split") {
                      const error = onSplitCaption(
                        popover.captionId,
                        selectedPopoverWord.id
                      );
                      if (error) {
                        setActionError(error);
                      } else {
                        setPopover(null);
                        setActionError(null);
                      }
                    } else if (action === "edit") {
                      beginWordEdit(popover.captionId, selectedPopoverWord);
                    } else {
                      setPopover((current) => current ? { ...current, mode: "style" } : current);
                    }
                  }}
                  className="sk-btn w-full !justify-start px-3 py-[7px] text-left text-xs"
                >
                  {label}
                </button>
              ))}
              {actionError && <p role="alert" className="px-3 py-1 text-[11px] text-red-400">{actionError}</p>}
            </div>
          ) : popover.mode === "style" ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="truncate text-xs font-semibold text-white">{selectedPopoverWord.text}</span>
                <button
                  type="button"
                  onClick={() => setPopover(null)}
                  aria-label="Close word style"
                  className="sk-btn h-6 w-7 text-xs"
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
                  className="sk-swatch mr-1 h-6 w-9"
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
                    style={
                      {
                        "--v": `${
                          (((selectedPopoverWord.style?.textSize ?? inheritedWordStyle.textSize) - 10) / 290) * 100
                        }%`,
                      } as React.CSSProperties
                    }
                    className="sk-range flex-1"
                  />
                  <span className="sk-lcd w-[42px] px-1.5 py-1.5 text-right text-[10px]">{selectedPopoverWord.style?.textSize ?? inheritedWordStyle.textSize}</span>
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
                  className="sk-field h-[30px] pl-3 text-xs"
                >
                  {[400, 600, 700, 900].map((weight) => (
                    <option key={weight} value={weight}>{weight}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => onResetWordStyle(popover.captionId, selectedPopoverWord.id)}
                className="sk-btn px-2 py-1.5 text-xs"
              >
                Reset to inherited style
              </button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                commitInsertedWords();
              }}
            >
              <label className="text-xs text-gray-300">
                Add words {popover.mode === "insert-before" ? "before" : "after"} “{selectedPopoverWord.text}”
                <input
                  type="text"
                  dir="auto"
                  data-urdu-input=""
                  autoFocus
                  maxLength={200}
                  value={draftInsertText}
                  onChange={(event) => {
                    setDraftInsertText(event.target.value);
                    setActionError(null);
                  }}
                  className="sk-field mt-1 w-full px-2 py-1.5 text-[13px]"
                />
              </label>
              {actionError && <p role="alert" className="text-[11px] text-red-400">{actionError}</p>}
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="sk-btn sk-btn-on flex-1 px-2 py-1.5 text-xs"
                >
                  Add words
                </button>
                <button
                  type="button"
                  onClick={() => setPopover((current) => current ? { ...current, mode: "actions" } : current)}
                  className="sk-btn px-2.5 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}