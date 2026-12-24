"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import { isSameTimeline, snapshotSignature, type CaptionSegmentSnapshot } from "./captionTiming";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

type SaveResponse = { job_id: string; version: number; updated_at: string };
type ServerTimeline = {
  job_id: string;
  captions?: Parameters<typeof isSameTimeline>[1];
  captions_version?: number;
};

/** Delays between automatic retries; the last one repeats until the save succeeds. */
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000, 30000];
/** A sleeping backend can take about a minute to answer; after that, start a new attempt. */
const REQUEST_TIMEOUT_MS = 75000;

/** Errors that can go away by themselves: network, login refresh, rate limit, server error. */
const isTemporaryError = (error: unknown): boolean =>
  !(error instanceof ApiError) ||
  [0, 401, 408, 425, 429].includes(error.status) ||
  error.status >= 500;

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
 * - Temporary failures (network, sleeping server) are retried until they succeed. When only
 *   the response of a save was lost, the retry adopts the version that save created.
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
  // Changes whenever the server state is loaded, so the comparison below runs again.
  const [syncRevision, setSyncRevision] = useState(0);

  const statusRef = useRef<AutosaveStatus>("idle");
  const versionRef = useRef(0);
  // null = the server state has not been loaded yet, so nothing may be saved.
  const syncedSignatureRef = useRef<string | null>(null);
  const latestRef = useRef({ snapshot, signature });
  const optionsRef = useRef({ videoId, jobId, enabled, onSaved });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const blockedRef = useRef(false);
  const failedAttemptsRef = useRef(0);
  // Changes with every markSynced, so a response that belongs to an older state is ignored.
  const generationRef = useRef(0);
  // Snapshots whose save failed without an answer. The server may still have stored one.
  const unconfirmedRef = useRef<CaptionSegmentSnapshot[][]>([]);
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
    if (synced === null) return;
    if (synced === latestSignature && unconfirmedRef.current.length === 0) return;

    inFlightRef.current = true;
    const generation = generationRef.current;
    updateStatus("saving");

    const finish = (version: number, savedSignature: string) => {
      versionRef.current = version;
      syncedSignatureRef.current = savedSignature;
      failedAttemptsRef.current = 0;
      unconfirmedRef.current = [];
      setErrorMessage(null);
      if (latestRef.current.signature !== savedSignature) {
        // The user kept editing while this request was in flight.
        updateStatus("pending");
        schedule(0);
      } else {
        updateStatus("saved");
      }
    };

    try {
      const result = await apiFetch<SaveResponse>(
        `/api/videos/${currentVideoId}/captions/timeline`,
        {
          method: "PUT",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          body: JSON.stringify({
            job_id: currentJobId,
            version: versionRef.current,
            captions: latestSnapshot,
          }),
        }
      );
      inFlightRef.current = false;
      if (generation !== generationRef.current) {
        setSyncRevision((revision) => revision + 1);
        return;
      }
      void optionsRef.current.onSaved?.();
      finish(result.version, latestSignature);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && unconfirmedRef.current.length > 0) {
        // An earlier save may have reached the server although its response was lost.
        const server = await apiFetch<ServerTimeline>(`/api/videos/${currentVideoId}/captions`, {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }).catch(() => null);
        const stored =
          server?.job_id === currentJobId
            ? unconfirmedRef.current.find((item) => isSameTimeline(item, server.captions ?? []))
            : undefined;
        if (generation === generationRef.current && (stored || !server)) {
          inFlightRef.current = false;
          if (stored) {
            void optionsRef.current.onSaved?.();
            finish(server?.captions_version ?? versionRef.current, snapshotSignature(stored));
          } else {
            // The check itself failed: try again later instead of reporting a conflict.
            updateStatus("error");
            schedule(RETRY_DELAYS_MS[1]);
          }
          return;
        }
      }

      inFlightRef.current = false;
      if (generation !== generationRef.current) {
        setSyncRevision((revision) => revision + 1);
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        blockedRef.current = true;
        setErrorMessage(error.message);
        updateStatus("conflict");
      } else {
        setErrorMessage(
          error instanceof ApiError ? error.message : "Network error while saving captions."
        );
        updateStatus("error");
        if (isTemporaryError(error)) {
          unconfirmedRef.current = [...unconfirmedRef.current.slice(-4), latestSnapshot];
          const attempt = Math.min(failedAttemptsRef.current, RETRY_DELAYS_MS.length - 1);
          failedAttemptsRef.current += 1;
          schedule(RETRY_DELAYS_MS[attempt]);
        } else if (latestRef.current.signature !== latestSignature) {
          // Rejected, but the user already changed something since: try the newer state.
          schedule(debounceMs);
        }
      }
    }
  }, [debounceMs, schedule, updateStatus]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  // Always save the newest state and options. Kept apart from the scheduling below, because
  // the editor re-renders several times per second while the video plays.
  useEffect(() => {
    latestRef.current = { snapshot, signature };
    optionsRef.current = { videoId, jobId, enabled, onSaved };
  }, [snapshot, signature, videoId, jobId, enabled, onSaved]);

  // Schedule a save whenever the timeline differs from the last synced state. This must depend
  // on the content (signature) only: running it on every render restarted the delay each time,
  // so nothing was saved while the video played.
  useEffect(() => {
    if (!enabled || !videoId || !jobId) return;
    const synced = syncedSignatureRef.current;
    if (synced === null || blockedRef.current) return;

    // After an unanswered save the server may hold something else, so save this state as well.
    if (signature === synced && unconfirmedRef.current.length === 0) {
      if (!inFlightRef.current) {
        clearTimer();
        if (statusRef.current === "pending" || statusRef.current === "error") {
          setErrorMessage(null);
          updateStatus("idle");
        }
      }
      return;
    }

    // While a request is in flight its completion re-checks and reschedules.
    if (inFlightRef.current) return;
    updateStatus("pending");
    schedule(debounceMs);
  }, [signature, syncRevision, videoId, jobId, enabled, debounceMs, schedule, clearTimer, updateStatus]);

  /** Call whenever the server's version of the captions was just loaded / replaced. */
  const markSynced = useCallback(
    (serverSnapshot: CaptionSegmentSnapshot[], version: number) => {
      clearTimer();
      versionRef.current = version;
      syncedSignatureRef.current = snapshotSignature(serverSnapshot);
      blockedRef.current = false;
      failedAttemptsRef.current = 0;
      unconfirmedRef.current = [];
      generationRef.current += 1;
      setErrorMessage(null);
      updateStatus("idle");
      setSyncRevision((revision) => revision + 1);
    },
    [clearTimer, updateStatus]
  );

  /** Save pending edits right away instead of waiting for the delay. */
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
    const onOnline = () => {
      clearTimer();
      void flushRef.current();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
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