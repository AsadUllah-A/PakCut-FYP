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
import { uploadVideoWorkflow, deleteVideoWorkflow } from "@/lib/api/videos";

type VideoUploaderProps = {
  onFileChange?: (file: File | null) => void;
  onUploadSuccess?: (videoId: string, storagePath: string) => void;
};

export default function VideoUploader({ onFileChange, onUploadSuccess }: VideoUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const latestRequest = useRef(0);
  
  // AbortController to cancel ongoing HTTP uploads immediately
  const abortControllerRef = useRef<AbortController | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  // Upload States
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedVideoId, setUploadedVideoId] = useState<string | null>(null);

  // Popup States
  const [showMainPopup, setShowMainPopup] = useState(false);
  const [showCaptionsPopup, setShowCaptionsPopup] = useState(false);
  const [showAiEditPopup, setShowAiEditPopup] = useState(false);

  // Selected Captions Language
  const [captionLang, setCaptionLang] = useState("urdu");

  // AI Edit Options State
  const [editOptions, setEditOptions] = useState({
    deadAir: false,
    fillerWord: false,
    sceneDetection: false,
    manualTrimming: false,
    audioEnhancement: false,
    autoReframe: false,
  });

  const aiFeatures: Array<{ key: keyof typeof editOptions; label: string; desc: string }> = [
    { key: "deadAir", label: "Dead-air removal", desc: "Automatically detects and removes silent pauses to keep your video engaging." },
    { key: "fillerWord", label: "Filler-word removal", desc: "Detects and cuts out 'ums', 'ahs', and other repetitive filler words." },
    { key: "sceneDetection", label: "Scene detection", desc: "Identifies camera shot changes to automatically split your video into separate clips." },
    { key: "manualTrimming", label: "Manual trimming", desc: "Provides a timeline editor so you can manually cut out any unwanted sections." },
    { key: "audioEnhancement", label: "Audio enhancement", desc: "Cleans up background noise and makes voice audio sound studio-quality." },
    { key: "autoReframe", label: "Auto reframe", desc: "Dynamically tracks the main subject to fit vertical or square aspect ratios perfectly." },
  ];

  useEffect(() => {
    if (!file) {
      return;
    }
    const url = URL.createObjectURL(file);
    // The preview URL is an external resource synchronized with the selected file.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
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

    // Cancel any previous active upload controller
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      setIsUploading(true);
      setUploadProgress(0);

      const videoId = await uploadVideoWorkflow(
        validFile,
        (progressPercent) => {
          setUploadProgress(progressPercent);
        },
        abortControllerRef.current.signal
      );

      setUploadedVideoId(videoId);
      setIsUploading(false);
      onUploadSuccess?.(videoId, "");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        console.log("Upload aborted by user.");
        return;
      }
      setIsUploading(false);
      setError(err instanceof Error ? err.message : "Failed to upload video to Cloud storage.");
    }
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
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false);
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

  // PRODUCTION LEVEL CANCEL / REMOVE HANDLER
  const handleRemove = async () => {
    latestRequest.current += 1;

    // 1. Immediately Abort ongoing fetch/XHR network upload request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // 2. If upload was completed, clean up R2 storage & DB entry
    const videoIdToDelete = uploadedVideoId;

    // Reset local component states immediately for fast UI feedback
    setIsValidating(false);
    setIsUploading(false);
    setUploadProgress(0);
    setUploadedVideoId(null);
    setFile(null);
    setVideoUrl(null);
    setError(null);
    setShowMainPopup(false);
    setShowCaptionsPopup(false);
    setShowAiEditPopup(false);
    onFileChange?.(null);

    // 3. Trigger async backend deletion if file was already stored
    if (videoIdToDelete) {
      try {
        await deleteVideoWorkflow(videoIdToDelete);
        console.log(`Video ${videoIdToDelete} deleted successfully from DB and Cloudflare R2.`);
      } catch (err) {
        console.error("Failed to delete video from cloud storage:", err);
      }
    }
  };

  const handleCheckboxChange = (option: keyof typeof editOptions) => {
    setEditOptions((prev) => ({ ...prev, [option]: !prev[option] }));
  };

  const handleContinueAction = (mode: "captions" | "ai_edit") => {
    if (isUploading) {
      alert("Please wait until video upload to cloud storage completes.");
      return;
    }

    setShowMainPopup(false);
    setShowCaptionsPopup(false);
    setShowAiEditPopup(false);

    if (mode === "captions") {
      router.push(`/caption-edit?lang=${captionLang}`);
    } else {
      router.push("/ai-edit");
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

      {/* Default Upload Dropzone */}
      {!showMainPopup && !showCaptionsPopup && !showAiEditPopup && (
        <div
          role="button"
          tabIndex={0}
          onClick={openFileDialog}
          onKeyDown={handleKeyDown}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border border-dashed rounded-2xl p-16 flex flex-col items-center justify-center transition-all duration-300 cursor-pointer group focus:outline-none focus-visible:border-green-500 focus-visible:ring-2 focus-visible:ring-green-500/40 ${
            isDragging ? "border-green-500 bg-neutral-900/80" : "border-neutral-700 bg-neutral-900/30 hover:bg-neutral-900/80 hover:border-green-500/50"
          }`}
        >
          <div className={`mb-4 transition-all duration-300 group-hover:text-green-500 group-hover:scale-110 ${isDragging ? "text-green-500 scale-110" : "text-gray-500"}`}>
            <svg className="w-12 h-12" fill="currentColor" viewBox="0 0 24 24">
              <path d="M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2zm0 2v12h16V6H4zm2 2h3v2H6V8zm0 4h3v2H6v-2zm0 4h3v2H6v-2zm5-8h7v2h-7V8zm0 4h7v2h-7v-2zm0 4h7v2h-7v-2z" />
            </svg>
          </div>
          <h3 className="text-xl font-semibold text-white mb-1">
            {isValidating ? "Checking your video…" : isDragging ? "Drop to upload" : "Drop your video here"}
          </h3>
          <p className="text-gray-400 text-sm mb-4">or click to browse</p>
          <p className="text-gray-500 text-xs">Supports {SUPPORTED_FORMATS_LABEL} · Up to {MAX_VIDEO_SIZE_LABEL}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-400 text-center">{error}</p>
      )}

      {/* Popups Overlay */}
      {(showMainPopup || showCaptionsPopup || showAiEditPopup) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-[3px] p-4">
          
          {/* Main Popup */}
          {showMainPopup && !showCaptionsPopup && !showAiEditPopup && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-3xl flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center justify-between p-6 border-b border-neutral-900">
                <div>
                  <h2 className="text-2xl font-bold text-white">Prepare Your Media</h2>
                  <p className="text-sm text-gray-400 mt-1">Select an action to perform on your uploaded video.</p>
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
                {videoUrl && <video src={videoUrl} controls preload="metadata" className="max-h-[35vh] w-auto max-w-full rounded-xl border border-neutral-800 shadow-lg" />}
                <div className="w-full mt-4 px-4 max-w-lg">
                  <div className="flex justify-between text-xs text-gray-400 mb-1">
                    <span>{isUploading ? "Uploading ..." : "Upload Complete"}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                    <div className="h-full bg-green-500 transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                  </div>
                </div>
              </div>

              {/* Action Buttons as Cards */}
              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex flex-col sm:flex-row gap-6">
                <button onClick={() => setShowCaptionsPopup(true)} disabled={isUploading} className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-neutral-900 border border-neutral-800 rounded-xl hover:border-green-500/50 transition-all group shadow-sm hover:shadow-[0_0_20px_rgba(34,197,94,0.15)] disabled:opacity-50">
                  <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <svg className="w-6 h-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" /></svg>
                  </div>
                  <div className="text-center">
                    <span className="block font-bold text-white group-hover:text-green-500 text-lg">Create Captions</span>
                    <span className="text-xs text-gray-400 mt-1 block">Generate Roman Urdu Captions</span>
                  </div>
                </button>

                <button onClick={() => setShowAiEditPopup(true)} disabled={isUploading} className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-neutral-900 border border-neutral-800 rounded-xl hover:border-green-500/50 transition-all group shadow-sm hover:shadow-[0_0_20px_rgba(34,197,94,0.15)] disabled:opacity-50">
                  <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <svg className="w-6 h-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>
                  </div>
                  <div className="text-center">
                    <span className="block font-bold text-white group-hover:text-green-500 text-lg">AI Edit Video</span>
                    <span className="text-xs text-gray-400 mt-1 block">AI-Powered Video Editing</span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Create Captions Popup */}
          {showCaptionsPopup && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-xl overflow-hidden flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center p-6 border-b border-neutral-900 relative">
                <button onClick={() => setShowCaptionsPopup(false)} className="absolute left-6 p-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                </button>
                <div className="w-full text-center">
                  <h2 className="text-xl font-bold text-white">Create Captions</h2>
                  <p className="text-xs text-gray-400 mt-1">Configure language settings</p>
                </div>
              </div>

              <div className="p-8 flex flex-col gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-3">What is the speaking language?</label>
                  <div className="relative">
                    <select value={captionLang} onChange={(e) => setCaptionLang(e.target.value)} className="w-full appearance-none bg-neutral-900 border border-neutral-800 text-white rounded-xl px-4 py-4 focus:outline-none focus:border-green-500 cursor-pointer">
                      <option value="urdu">Roman Urdu / Urdu-English Mix</option>
                      <option value="english">English Only</option>
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-5 text-gray-400">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex gap-4 justify-end">
                <button onClick={handleRemove} className="px-6 py-2.5 text-gray-300 bg-neutral-900 border border-neutral-800 rounded-lg hover:bg-neutral-800 hover:text-white">Cancel</button>
                <button onClick={() => handleContinueAction("captions")} disabled={isUploading} className="px-8 py-2.5 bg-green-500 text-black font-semibold rounded-lg hover:bg-green-400 disabled:opacity-50">Continue</button>
              </div>
            </div>
          )}

          {/* AI Edit Video Popup */}
          {showAiEditPopup && (
            <div className="bg-neutral-950 border border-neutral-800 rounded-2xl w-full max-w-4xl overflow-hidden flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center p-6 border-b border-neutral-900 relative">
                <button onClick={() => setShowAiEditPopup(false)} className="absolute left-6 p-2 text-gray-400 hover:text-white hover:bg-neutral-900 rounded-lg">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                </button>
                <div className="w-full text-center">
                  <h2 className="text-xl font-bold text-white">AI Edit Video</h2>
                  <p className="text-xs text-gray-400 mt-1">Select the automated operations you want to apply</p>
                </div>
              </div>

              <div className="p-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {aiFeatures.map((feature) => (
                    <label key={feature.key} className={`relative flex items-center p-4 rounded-xl border cursor-pointer group ${editOptions[feature.key] ? 'bg-green-500/10 border-green-500/50 shadow-[0_0_15px_rgba(34,197,94,0.1)]' : 'bg-neutral-900 border-neutral-800 hover:border-neutral-700'}`}>
                      <div className="flex-shrink-0 mr-4">
                        <div className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${editOptions[feature.key] ? 'bg-green-500 border-green-500' : 'border-neutral-600 bg-neutral-950 group-hover:border-neutral-500'}`}>
                          <svg className={`w-3.5 h-3.5 text-black ${editOptions[feature.key] ? 'opacity-100' : 'opacity-0'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                        </div>
                      </div>
                      <div className="flex-1">
                        <span className={`font-semibold ${editOptions[feature.key] ? 'text-green-400' : 'text-gray-200'}`}>{feature.label}</span>
                      </div>
                      <input type="checkbox" checked={editOptions[feature.key]} onChange={() => handleCheckboxChange(feature.key)} className="hidden" />
                    </label>
                  ))}
                </div>
              </div>

              <div className="p-6 border-t border-neutral-900 bg-neutral-950 flex gap-4 justify-end">
                <button onClick={handleRemove} className="px-6 py-2.5 text-gray-300 bg-neutral-900 border border-neutral-800 rounded-lg hover:bg-neutral-800 hover:text-white">Cancel</button>
                <button onClick={() => handleContinueAction("ai_edit")} disabled={isUploading} className="px-8 py-2.5 bg-green-500 text-black font-semibold rounded-lg hover:bg-green-400 disabled:opacity-50">Continue</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}