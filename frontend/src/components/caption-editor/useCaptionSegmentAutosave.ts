"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import { snapshotSignature, type CaptionSegmentSnapshot } from "./captionTiming";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

type SaveResponse = { job_id: string; version: number; updated_at: string };

type Options = {
  videoId: string | null;
  jobId: string | null;
  /** Autosave only runs for a completed job whose server state has been loaded. */
  enabled: boolean;
  snapshot: CaptionSegmentSnapshot[];
  debounceMs?: number;
  onSaved?: () => void | Promise<void>;
};

/**
 * Debounced, single-flight autosave of the edited caption timeline.
 *
 * - Saves only when the canonical snapshot differs from what the server has.
 * - One request in flight at a time; edits made meanwhile trigger one follow-up
 *   save with the newest state (never an out-of-order overwrite).
 * - Optimistic locking: the server version is sent with every save; a 409 stops
 *   autosave until the editor is reloaded (`markSynced` is called again).
 * - Pending edits are flushed when the tab is hidden or the editor unmounts.
 */
export function useCaptionSegmentAutosave({
  videoId,
  jobId,
  enabled,
  snapshot,
  debounceMs = 700,
  onSaved,
}: Options) {
  const signature = useMemo(() => snapshotSignature(snapshot), [snapshot]);
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const statusRef = useRef<AutosaveStatus>("idle");
  const versionRef = useRef(0);
  // null = the server state has not been loaded yet, so nothing may be saved.
  const syncedSignatureRef = useRef<string | null>(null);
  const latestRef = useRef({ snapshot, signature });
  const optionsRef = useRef({ videoId, jobId, enabled, onSaved });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const blockedRef = useRef(false);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const updateStatus = useCallback((next: AutosaveStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    (delay: number) => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flushRef.current();
      }, delay);
    },
    [clearTimer]
  );

  const flush = useCallback(async (): Promise<void> => {
    if (inFlightRef.current || blockedRef.current) return;
    const { videoId: currentVideoId, jobId: currentJobId, enabled: isEnabled } = optionsRef.current;
    const { snapshot: latestSnapshot, signature: latestSignature } = latestRef.current;
    if (!isEnabled || !currentVideoId || !currentJobId) return;

    const synced = syncedSignatureRef.current;
    if (synced === null || synced === latestSignature) return;

    inFlightRef.current = true;
    updateStatus("saving");
    try {
      const result = await apiFetch<SaveResponse>(
        `/api/videos/${currentVideoId}/captions/timeline`,
        {
          method: "PUT",
          body: JSON.stringify({
            job_id: currentJobId,
            version: versionRef.current,
            captions: latestSnapshot,
          }),
        }
      );
      versionRef.current = result.version;
      syncedSignatureRef.current = latestSignature;
      inFlightRef.current = false;
      setErrorMessage(null);
      void optionsRef.current.onSaved?.();

      if (latestRef.current.signature !== latestSignature) {
        // The user kept editing while this request was in flight.
        updateStatus("pending");
        schedule(0);
      } else {
        updateStatus("saved");
      }
    } catch (error) {
      inFlightRef.current = false;
      if (error instanceof ApiError && error.status === 409) {
        blockedRef.current = true;
        setErrorMessage(error.message);
        updateStatus("conflict");
      } else {
        setErrorMessage(
          error instanceof ApiError ? error.message : "Network error while saving captions."
        );
        updateStatus("error");
      }
    }
  }, [schedule, updateStatus]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  // Schedule a save whenever the timeline differs from the last synced state.
  useEffect(() => {
    latestRef.current = { snapshot, signature };
    optionsRef.current = { videoId, jobId, enabled, onSaved };

    if (!enabled || !videoId || !jobId) return;
    const synced = syncedSignatureRef.current;
    if (synced === null || blockedRef.current) return;

    if (signature === synced) {
      if (!inFlightRef.current) {
        clearTimer();
        if (statusRef.current === "pending") updateStatus("idle");
      }
      return;
    }

    // While a request is in flight its completion re-checks and reschedules.
    if (inFlightRef.current) return;
    updateStatus("pending");
    schedule(debounceMs);
  }, [snapshot, signature, videoId, jobId, enabled, onSaved, debounceMs, schedule, clearTimer, updateStatus]);

  /** Call whenever the server's version of the captions was just loaded / replaced. */
  const markSynced = useCallback(
    (serverSnapshot: CaptionSegmentSnapshot[], version: number) => {
      clearTimer();
      versionRef.current = version;
      syncedSignatureRef.current = snapshotSignature(serverSnapshot);
      blockedRef.current = false;
      setErrorMessage(null);
      updateStatus("idle");
    },
    [clearTimer, updateStatus]
  );

  const retry = useCallback(() => {
    if (blockedRef.current) return;
    clearTimer();
    void flushRef.current();
  }, [clearTimer]);

  // Flush when the tab is hidden and when the editor unmounts (e.g. "Back").
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimer();
        void flushRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearTimer();
      void flushRef.current();
    };
  }, [clearTimer]);

  // Warn before closing the tab while edits are not safely stored.
  const hasUnsavedWork = status === "pending" || status === "saving" || status === "error";
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedWork]);

  return { status, errorMessage, markSynced, retry };
}