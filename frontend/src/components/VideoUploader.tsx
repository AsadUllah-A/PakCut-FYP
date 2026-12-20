
"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  MAX_VIDEO_SIZE_LABEL,
  SUPPORTED_FORMATS_LABEL,
  VIDEO_INPUT_ACCEPT,
  validateVideoFile,
} from "@/lib/video_upload";
import { apiFetch, ApiError } from "@/lib/api/client";
import {
  deleteVideoWorkflow,
  uploadVideoWorkflow,
  type VideoUploadSession,
  type UploadFailurePhase,
  VideoUploadError,
} from "@/lib/api/videos";

type VideoUploaderProps = {
  onFileChange?: (file: File | null) => void;
  onUploadSuccess?: (videoId: string, storagePath: string) => void;
};

type CaptionJobResponse = {
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  progress: number;
  error: string | null;
};

type CaptionError = {
  message: string;
  canRetry: boolean;
};

type UploadStatus =
  | "idle"
  | "initializing"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled";

const SPEAKING_LANGUAGES = ["urdu", "urdu_english_mix", "english"] as const;
const CAPTION_LANGUAGES = ["urdu", "roman_urdu", "english"] as const;
type SpeakingLanguage = (typeof SPEAKING_LANGUAGES)[number];
type CaptionLanguage = (typeof CAPTION_LANGUAGES)[number];

export default function VideoUploader({
  onFileChange,
  onUploadSuccess,
}: VideoUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const latestRequest = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const uploadSessionRef = useRef<VideoUploadSession | null>(null);
  const captionPollAbortRef = useRef<AbortController | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  // Upload States
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedVideoId, setUploadedVideoId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Popup States
  const [showMainPopup, setShowMainPopup] = useState(false);
  const [showCaptionsPopup, setShowCaptionsPopup] = useState(false);
  const [showAiEditPopup, setShowAiEditPopup] = useState(false);

  // Caption Generation Progress & Timer State
  const [isGeneratingCaptions, setIsGeneratingCaptions] = useState(false);
  const [captionProgress, setCaptionProgress] = useState(1);
  const [captionStatusText, setCaptionStatusText] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [captionError, setCaptionError] = useState<CaptionError | null>(null);

  // Selected Captions Language
  const [speakingLanguage, setSpeakingLanguage] =
    useState<SpeakingLanguage>("urdu");
  const [captionLanguage, setCaptionLanguage] =
    useState<CaptionLanguage>("roman_urdu");

  // AI Edit Options State
  const [editOptions, setEditOptions] = useState({
    deadAir: false,
    fillerWord: false,
    sceneDetection: false,
    manualTrimming: false,
    audioEnhancement: false,
    autoReframe: false,
  });

  const aiFeatures: Array<{
    key: keyof typeof editOptions;
    label: string;
    desc: string;
  }> = [
    {
      key: "deadAir",
      label: "Dead-air removal",
      desc: "Automatically detects and removes silent pauses.",
    },
    {
      key: "fillerWord",
      label: "Filler-word removal",
      desc: "Detects and cuts out 'ums' and 'ahs'.",
    },
    {
      key: "sceneDetection",
      label: "Scene detection",
      desc: "Identifies shot changes to split clips.",
    },
    {
      key: "manualTrimming",
      label: "Manual trimming",
      desc: "Timeline editor to cut unwanted sections.",
    },
    {
      key: "audioEnhancement",
      label: "Audio enhancement",
      desc: "Cleans background noise.",
    },
    {
      key: "autoReframe",
      label: "Auto reframe",
      desc: "Tracks main subject for vertical aspect ratio.",
    },
  ];

  // Live Timer Effect for Elapsed Time Calculation
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (isGeneratingCaptions) {
      timer = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setElapsedSeconds(0);
    }

    return () => clearInterval(timer);
  }, [isGeneratingCaptions]);

  useEffect(() => {
    if (!file) {
      setVideoUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setVideoUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  const getUploadErrorMessage = (
    error: unknown,
    phase: UploadFailurePhase | undefined,
  ) => {
    if (error instanceof VideoUploadError) {
      return error.message;
    }

    if (phase === "initialization") {
      return "Unable to connect to the server. Your video has not been uploaded. Please try again.";
    }

    if (phase === "storage") {
      return "Unable to upload your video to storage. Please check your connection and try again.";
    }

    if (phase === "completion") {
      return "The video was uploaded, but the server could not confirm it. Please retry.";
    }

    return "Your video could not be uploaded. Please try again.";
  };

  const startUpload = async (
    uploadFile: File,
    requestId: number,
    existingSession?: VideoUploadSession,
  ) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setUploadError(null);
    setUploadedVideoId(null);
    setUploadProgress(existingSession?.storageUploaded ? 100 : 0);
    setIsUploading(true);
    setUploadStatus("initializing");

    try {
      const videoId = await uploadVideoWorkflow(
        uploadFile,
        (progressPercent) => {
          if (requestId === latestRequest.current) {
            setUploadStatus("uploading");
            setUploadProgress(progressPercent);
          }
        },
        controller.signal,
        {
          existingSession,
          onSessionCreated: (session) => {
            if (requestId !== latestRequest.current) return;
            uploadSessionRef.current = session;
            setUploadStatus("uploading");
          },
          onStorageUploadComplete: () => {
            if (requestId !== latestRequest.current) return;
            setUploadProgress(100);
          },
        },
      );

      if (requestId !== latestRequest.current) return;

      setUploadedVideoId(videoId);
      setUploadProgress(100);
      setUploadStatus("completed");
      setIsUploading(false);
      abortControllerRef.current = null;
      onUploadSuccess?.(videoId, "");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }

      if (requestId !== latestRequest.current) return;

      const phase = err instanceof VideoUploadError ? err.phase : undefined;
      console.error("Video upload failed", {
        phase,
        status: err instanceof VideoUploadError ? err.status : undefined,
        error: err,
      });
      setIsUploading(false);
      setUploadStatus("failed");
      setUploadError(getUploadErrorMessage(err, phase));
      abortControllerRef.current = null;
    }
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    if (isUploading) return;

    const requestId = ++latestRequest.current;
    setError(null);

    if (files.length > 1) {
      setIsValidating(false);
      setError("Upload one video at a time.");
      return;
    }

    setIsValidating(true);
    const result = await validateVideoFile(files[0]);

    if (requestId !== latestRequest.current) return;

    setIsValidating(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    const validFile = result.file;
    setFile(validFile);
    onFileChange?.(validFile);
    setShowMainPopup(true);
    setUploadStatus("initializing");
    setUploadError(null);
    setUploadedVideoId(null);
    uploadSessionRef.current = null;
    await startUpload(validFile, requestId);
  };

  const handleRetryUpload = () => {
    if (!file || isUploading) return;
    const requestId = ++latestRequest.current;
    void startUpload(file, requestId, uploadSessionRef.current ?? undefined);
  };

  const openFileDialog = () => inputRef.current?.click();

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    void handleFiles(files);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFiles(Array.from(e.dataTransfer.files));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openFileDialog();
    }
  };

  const handleCancelCaptionGeneration = async () => {
    if (captionPollAbortRef.current) {
      captionPollAbortRef.current.abort();
      captionPollAbortRef.current = null;
    }

    const currentVideoId = uploadedVideoId;

    setIsGeneratingCaptions(false);
    setCaptionProgress(1);
    setCaptionStatusText("");

    if (currentVideoId) {
      try {
        await apiFetch(`/api/videos/${currentVideoId}/captions/cancel`, {
          method: "POST",
        });
      } catch (err) {
        console.warn("Backend cancel request error:", err);
      }
    }
  };

  const handleRemove = async () => {
    latestRequest.current += 1;

    if (isGeneratingCaptions) {
      await handleCancelCaptionGeneration();
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const videoIdToDelete = uploadedVideoId;

    setIsValidating(false);
    setIsUploading(false);
    setUploadStatus("cancelled");
    setUploadProgress(0);
    setUploadError(null);
    setUploadedVideoId(null);
    uploadSessionRef.current = null;
    setFile(null);
    setVideoUrl(null);
    setError(null);
    setShowMainPopup(false);
    setShowCaptionsPopup(false);
    setShowAiEditPopup(false);
    setIsGeneratingCaptions(false);
    setCaptionProgress(1);

    onFileChange?.(null);

    if (videoIdToDelete) {
      try {
        await deleteVideoWorkflow(videoIdToDelete);
      } catch (err) {
        console.error("Failed to delete video:", err);
      }
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins > 0 ? `${mins}m ` : ""}${secs}s`;
  };

  const getCaptionError = (error: unknown): CaptionError => {
    if (error instanceof ApiError) {
      switch (error.status) {
        case 0:
          return {
            message:
              "We couldn't connect to the caption service. Check your connection and try again.",
            canRetry: true,
          };
        case 400:
          return {
            message: "The caption request was invalid. Check your video and language selections, then try again.",
            canRetry: false,
          };
        case 401:
          return {
            message: "Your session has expired. Sign in again before generating captions.",
            canRetry: false,
          };
        case 403:
          return {
            message: "You don't have permission to generate captions for this video.",
            canRetry: false,
          };
        case 404:
          return {
            message: "This video or caption job could not be found. Upload the video again and retry.",
            canRetry: false,
          };
        case 409:
          return {
            message: "This video is not ready for caption generation yet. Please wait and try again.",
            canRetry: true,
          };
        case 408:
          return {
            message: "Caption generation timed out before it could start. Please try again.",
            canRetry: true,
          };
        case 413:
          return {
            message: "This video is too large for caption generation. Choose a smaller video.",
            canRetry: false,
          };
        case 422:
          return {
            message: "The selected language or video format is not supported. Check your selections and try again.",
            canRetry: false,
          };
        case 429:
          return {
            message: "Caption generation is temporarily busy. Please try again in a few moments.",
            canRetry: true,
          };
        case 502:
        case 503:
          return {
            message: "The caption service is temporarily unavailable. Please try again in a few moments.",
            canRetry: true,
          };
        default:
          return {
            message: "The caption service couldn't process this request. Please try again.",
            canRetry: error.status >= 500,
          };
      }
    }

    if (error instanceof Error) {
      const lowerMessage = error.message.toLowerCase();
      if (
        lowerMessage.includes("no audio") ||
        lowerMessage.includes("audio") ||
        lowerMessage.includes("media") ||
        lowerMessage.includes("unsupported format")
      ) {
        return {
          message:
            "We couldn't find a usable audio track in this video. Check the video and try again.",
          canRetry: false,
        };
      }
      if (
        lowerMessage.includes("worker_lease_expired") ||
        lowerMessage.includes("worker_unavailable")
      ) {
        return {
          message:
            "The caption processing service is currently unavailable. Your caption generation could not be completed. Please try again.",
          canRetry: true,
        };
      }
      if (
        lowerMessage.includes("transcription") ||
        lowerMessage.includes("deepgram") ||
        lowerMessage.includes("temporarily unavailable") ||
        lowerMessage.includes("timed out") ||
        lowerMessage.includes("timeout")
      ) {
        return {
          message:
            "The transcription service is temporarily unavailable. Please try again in a few moments.",
          canRetry: true,
        };
      }
    }

    return {
      message: "We couldn't generate captions for this video. Please try again.",
      canRetry: true,
    };
  };

  const startCaptionGeneration = async () => {
    if (isGeneratingCaptions) return;

    if (!uploadedVideoId) {
      setCaptionError({
        message: "Please wait until video upload finishes.",
        canRetry: false,
      });
      return;
    }

    if (
      !SPEAKING_LANGUAGES.includes(speakingLanguage) ||
      !CAPTION_LANGUAGES.includes(captionLanguage)
    ) {
      setCaptionError({
        message: "Select a valid speaking and caption language.",
        canRetry: false,
      });
      return;
    }

    setCaptionError(null);
    setIsGeneratingCaptions(true);
    setCaptionProgress(1);
    setElapsedSeconds(0);
    setCaptionStatusText("Queueing caption job...");

    captionPollAbortRef.current = new AbortController();
    const signal = captionPollAbortRef.current.signal;

    let isCompleted = false;

    try {
      const method =
        captionLanguage === "roman_urdu" ? "transliterate" : "direct";

      const createdJob = await apiFetch<CaptionJobResponse>(
        `/api/videos/${uploadedVideoId}/captions`,
        {
          method: "POST",
          body: JSON.stringify({
            speaking_language: speakingLanguage,
            caption_language: captionLanguage,
            method: method,
          }),
          signal,
        }
      );

      setCaptionProgress(
        Math.max(0, Math.min(100, createdJob.progress))
      );

      setCaptionStatusText(
        createdJob.status === "processing"
          ? `Transcribing audio (${createdJob.progress}%)...`
          : "Caption job queued..."
      );

      while (!isCompleted && !signal.aborted) {
        let status: CaptionJobResponse;
        let pollingFailures = 0;
        while (true) {
          try {
            status = await apiFetch<CaptionJobResponse>(
              `/api/videos/${uploadedVideoId}/captions`,
              { signal }
            );
            pollingFailures = 0;
            break;
          } catch (pollError: unknown) {
            if (pollError instanceof DOMException && pollError.name === "AbortError") {
              throw pollError;
            }

            const isTransient =
              pollError instanceof ApiError &&
              (pollError.status === 0 ||
                pollError.status === 408 ||
                pollError.status === 429 ||
                pollError.status >= 500);
            if (!isTransient || pollingFailures >= 2) {
              throw pollError;
            }

            pollingFailures += 1;
            setCaptionStatusText("Reconnecting to caption service...");
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }

        if (status.status === "failed") {
          throw new Error(status.error || "Caption processing failed");
        }

        if (status.status === "cancelled") {
          setIsGeneratingCaptions(false);
          setCaptionStatusText("Caption generation cancelled.");
          break;
        }

        const realProgress = Math.max(
          1,
          Math.min(99, status.progress)
        );

        setCaptionProgress(realProgress);

        if (status.status === "completed") {
          isCompleted = true;
          setCaptionProgress(100);
          setCaptionStatusText("Captions generated. Opening editor...");
          break;
        }

        setCaptionStatusText(
          status.status === "queued"
            ? "Caption job queued..."
            : `Transcribing audio (${realProgress}%)...`
        );

        await new Promise((resolve) => setTimeout(resolve, 800));
      }

      if (isCompleted && !signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        setShowCaptionsPopup(false);
        setIsGeneratingCaptions(false);

        router.push(
          `/caption-edit?videoId=${encodeURIComponent(
            uploadedVideoId
          )}&speakingLanguage=${encodeURIComponent(
            speakingLanguage
          )}&captionLanguage=${encodeURIComponent(captionLanguage)}`
        );
      }
    } catch (err: unknown) {
      setIsGeneratingCaptions(false);

      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }

      console.error("Caption generation failed", {
        videoId: uploadedVideoId,
        status: err instanceof ApiError ? err.status : undefined,
        error: err,
      });
      setCaptionError(getCaptionError(err));
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={VIDEO_INPUT_ACCEPT}
        onChange={handleInputChange}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />

      {!showMainPopup && !showCaptionsPopup && !showAiEditPopup && (
        <div
          role="button"
          tabIndex={0}
          onClick={openFileDialog}
          onKeyDown={handleKeyDown}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border border-dashed rounded-2xl p-16 flex flex-col items-center justify-center transition-all duration-300 cursor-pointer group focus:outline-none ${
            isDragging
              ? "border-green-500 bg-neutral-900/80"
              : "border-neutral-700 bg-neutral-900/30 hover:bg-neutral-900/80 hover:border-green-500/50"
          }`}
        >
          <div
            className={`mb-4 transition-all duration-300 ${
              isDragging ? "text-green-500 scale-110" : "text-gray-500"
            }`}
          >
            <svg className="w-12 h-12" fill="currentColor" viewBox="0 0 24 24">
              <path d="M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2zm0 2v12h16V6H4zm2 2h3v2H6V8zm0 4h3v2H6v-2zm0 4h3v2H6v-2zm5-8h7v2h-7V8zm0 4h7v2h-7v-2zm0 4h7v2h-7v-2z" />
            </svg>
          </div>

          <h3 className="text-xl font-semibold text-white mb-1">
            {isValidating
              ? "Checking your video…"
              : isDragging
                ? "Drop to upload"
                : "Drop your video here"}
          </h3>

          <p className="text-gray-400 text-sm mb-4">
            or click to browse
          </p>

          <p className="text-gray-500 text-xs">
            Supports {SUPPORTED_FORMATS_LABEL} · Up to {MAX_VIDEO_SIZE_LABEL}
          </p>
        </div>
      )}

      {error && (
        <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-center">
          <p role="alert" className="text-sm font-medium text-red-400">
            {error}
          </p>
        </div>
      )}

      {(showMainPopup || showCaptionsPopup || showAiEditPopup) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-[3px] p-4">
          {showMainPopup && !showCaptionsPopup && !showAiEditPopup && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-3xl flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center justify-between p-6 border-b border-neutral-900">
                <div>
                  <h2 className="text-2xl font-bold text-white">
                    Prepare Your Media
                  </h2>
                  <p className="text-sm text-gray-400 mt-1">
                    Select an action to perform on your uploaded video.
                  </p>
                </div>

                <button
                  onClick={handleRemove}
                  className="text-gray-400 hover:text-red-500 transition-colors p-2 rounded-lg hover:bg-neutral-900"
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="p-6 flex-1 overflow-hidden flex flex-col justify-center items-center bg-[#0a0a0a]">
                {videoUrl && (
                  <video
                    src={videoUrl}
                    controls
                    preload="metadata"
                    className="max-h-[35vh] w-auto max-w-full rounded-xl border border-neutral-800 shadow-lg"
                  />
                )}

                <div className="w-full mt-4 px-4 max-w-lg">
                  <div className="flex justify-between text-xs text-gray-400 mb-1">
                    <span>
                      {uploadStatus === "initializing"
                        ? "Starting upload ..."
                        : uploadStatus === "uploading"
                          ? "Uploading ..."
                          : uploadStatus === "completed"
                            ? "Upload Complete"
                            : uploadStatus === "failed"
                              ? "Upload Failed"
                              : uploadStatus === "cancelled"
                                ? "Upload Cancelled"
                                : "Ready to upload"}
                    </span>
                    <span>{uploadProgress}%</span>
                  </div>

                  <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        uploadStatus === "failed"
                          ? "bg-red-500"
                          : "bg-green-500"
                      }`}
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>

                  {uploadError && (
                    <div
                      role="alert"
                      className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-left"
                    >
                      <p className="text-sm leading-5 text-red-200">
                        {uploadError}
                      </p>
                    
                    </div>
                  )}
                </div>
              </div>

              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex flex-col sm:flex-row gap-6">
                <button
                  onClick={() => setShowCaptionsPopup(true)}
                  disabled={isUploading || uploadStatus !== "completed" || !uploadedVideoId}
                  className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-neutral-900 border border-neutral-800 rounded-xl hover:border-green-500/50 transition-all group disabled:opacity-50"
                >
                  <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <svg className="w-6 h-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                    </svg>
                  </div>

                  <div className="text-center">
                    <span className="block font-bold text-white group-hover:text-green-500 text-lg">
                      Create Captions
                    </span>
                    <span className="text-xs text-gray-400 mt-1 block">
                      Generate Urdu Captions
                    </span>
                  </div>
                </button>

                <button
                  onClick={() => setShowAiEditPopup(true)}
                  disabled={isUploading || uploadStatus !== "completed" || !uploadedVideoId}
                  className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-neutral-900 border border-neutral-800 rounded-xl hover:border-green-500/50 transition-all group disabled:opacity-50"
                >
                  <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <svg className="w-6 h-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a6 6 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A6 6 0 009 10.172V5L8 4z" />
                    </svg>
                  </div>

                  <div className="text-center">
                    <span className="block font-bold text-white group-hover:text-green-500 text-lg">
                      AI Edit Video
                    </span>
                    <span className="text-xs text-gray-400 mt-1 block">
                      AI-Powered Video Editing
                    </span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {showCaptionsPopup && (
            <div className="relative z-10 bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center p-6 border-b border-neutral-900 relative">
                {!isGeneratingCaptions && (
                  <button
                    onClick={() => setShowCaptionsPopup(false)}
                    className="absolute left-6 p-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                    </svg>
                  </button>
                )}

                <div className="w-full text-center">
                  <h2 className="text-xl font-bold text-white">
                    Create Captions
                  </h2>
                </div>
              </div>

              <div className="p-8 flex flex-col gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-3">
                    What is the speaking language?
                  </label>

                  <div className="relative">
                    <select
                      disabled={isGeneratingCaptions}
                      value={speakingLanguage}
                      onChange={(e) =>
                        setSpeakingLanguage(e.target.value as SpeakingLanguage)
                      }
                      className="w-full appearance-none bg-neutral-900 border border-neutral-800 text-white rounded-xl px-4 py-4 focus:outline-none focus:border-green-500 cursor-pointer disabled:opacity-50"
                    >
                      <option value="urdu">Urdu Only</option>
                      <option value="urdu_english_mix">Urdu + English mix</option>
                      <option value="english">English</option>
                    </select>

                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-5 text-gray-400">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-3">
                    Caption language
                  </label>

                  <div className="relative">
                    <select
                      disabled={isGeneratingCaptions}
                      value={captionLanguage}
                      onChange={(e) =>
                        setCaptionLanguage(e.target.value as CaptionLanguage)
                      }
                      className="w-full appearance-none bg-neutral-900 border border-neutral-800 text-white rounded-xl px-4 py-4 focus:outline-none focus:border-green-500 cursor-pointer disabled:opacity-50"
                    >
                      <option value="urdu">Urdu</option>
                      <option value="roman_urdu">Roman Urdu</option>
                      <option value="english">English</option>
                    </select>

                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-5 text-gray-400">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>
                </div>

                {captionError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-left"
                  >
                    <div className="flex items-start gap-3">
                      <svg
                        className="mt-0.5 h-5 w-5 shrink-0 text-red-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 9v3.75m0 3.75h.008M10.29 3.86l-7.5 13A1.5 1.5 0 004.1 19.1h15.8a1.5 1.5 0 001.3-2.24l-7.5-13a1.5 1.5 0 00-2.61 0z"
                        />
                      </svg>
                      <div className="min-w-0">
                        <h3 className="font-semibold text-red-300">
                          Caption Generation Failed
                        </h3>
                        <p className="mt-1 text-sm leading-5 text-red-200/90">
                          {captionError.message}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {/* Updated Caption Generation Loader */}
                {isGeneratingCaptions && (
                  <div className="bg-neutral-900/90 border border-neutral-800 p-5 rounded-xl">
                    <div className="flex items-center justify-center gap-3">
                      <svg
                        className="animate-spin h-5 w-5 text-green-500"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        />
                      </svg>

                      <span className="text-sm font-medium text-gray-200">
                        Generating captions...
                      </span>

                      <span className="text-xs text-gray-400 bg-neutral-800 px-2 py-1 rounded">
                        Time: {formatTime(elapsedSeconds)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex gap-4 justify-end">
                <button
                  onClick={
                    isGeneratingCaptions
                      ? handleCancelCaptionGeneration
                      : handleRemove
                  }
                  className="px-6 py-2.5 text-gray-300 bg-neutral-900 border border-neutral-800 rounded-lg hover:bg-neutral-800 hover:text-white transition-all"
                >
                  {isGeneratingCaptions ? "Cancel " : "Cancel"}
                </button>

                <button
                  onClick={startCaptionGeneration}
                  disabled={isUploading || isGeneratingCaptions}
                  className="px-8 py-2.5 bg-green-500 text-black font-semibold rounded-lg hover:bg-green-400 disabled:opacity-50 transition-all flex items-center gap-2"
                >
                  {isGeneratingCaptions ? (
                    <>
                      <svg
                        className="animate-spin h-4 w-4 text-black"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        />
                      </svg>
                      Generating...
                    </>
                  ) : (
                    "Generate Captions"
                  )}
                </button>
              </div>
            </div>
          )}

          {showAiEditPopup && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-4xl overflow-hidden flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center p-6 border-b border-neutral-900 relative">
                <button
                  onClick={() => setShowAiEditPopup(false)}
                  className="absolute left-6 p-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                  </svg>
                </button>

                <div className="w-full text-center">
                  <h2 className="text-xl font-bold text-white">
                    AI Edit Video
                  </h2>
                  <p className="text-xs text-gray-400 mt-1">
                    Select the automated operations you want to apply
                  </p>
                </div>
              </div>

              <div className="p-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {aiFeatures.map((feature) => (
                    <label
                      key={feature.key}
                      className={`relative flex items-center p-4 rounded-xl border cursor-pointer group ${
                        editOptions[feature.key]
                          ? "bg-green-500/10 border-green-500/50"
                          : "bg-neutral-900 border-neutral-800"
                      }`}
                    >
                      <div className="flex-shrink-0 mr-4">
                        <div
                          className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                            editOptions[feature.key]
                              ? "bg-green-500 border-green-500"
                              : "border-neutral-600 bg-neutral-950"
                          }`}
                        >
                          <svg
                            className={`w-3.5 h-3.5 text-black ${
                              editOptions[feature.key]
                                ? "opacity-100"
                                : "opacity-0"
                            }`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={3}
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        </div>
                      </div>

                      <div className="flex-1">
                        <span
                          className={`font-semibold ${
                            editOptions[feature.key]
                              ? "text-green-400"
                              : "text-gray-200"
                          }`}
                        >
                          {feature.label}
                        </span>
                      </div>

                      <input
                        type="checkbox"
                        checked={editOptions[feature.key]}
                        onChange={() =>
                          setEditOptions((prev) => ({
                            ...prev,
                            [feature.key]: !prev[feature.key],
                          }))
                        }
                        className="hidden"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex gap-4 justify-end">
                <button
                  onClick={handleRemove}
                  className="px-6 py-2.5 text-gray-300 bg-neutral-900 border border-neutral-800 rounded-lg hover:bg-neutral-800 hover:text-white"
                >
                  Cancel
                </button>

                <button
                  onClick={() => router.push("/ai-edit")}
                  disabled={isUploading}
                  className="px-8 py-2.5 bg-green-500 text-black font-semibold rounded-lg hover:bg-green-400 disabled:opacity-50"
                >
                  Continue
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
