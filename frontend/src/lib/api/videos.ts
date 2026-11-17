import { createClient } from '@/lib/supabase/client';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

export type UploadFailurePhase = 'initialization' | 'storage' | 'completion';

export interface VideoUploadSession {
  video_id: string;
  upload_url: string;
  storageUploaded: boolean;
}

export class VideoUploadError extends Error {
  constructor(
    public readonly phase: UploadFailurePhase,
    message: string,
    public readonly status = 0,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'VideoUploadError';
  }
}

interface InitUploadResponse {
  video_id: string;
  upload_url: string;
  storage_path: string;
}

interface UploadWorkflowOptions {
  existingSession?: VideoUploadSession;
  onSessionCreated?: (session: VideoUploadSession) => void;
  onStorageUploadComplete?: () => void;
}

function getHttpFailureMessage(
  phase: UploadFailurePhase,
  status: number,
): string {
  if (status === 401) {
    return 'Your session has expired. Please sign in again.';
  }
  if (status === 403) {
    return 'You do not have permission to upload this video.';
  }
  if (status === 413) {
    return 'This video is too large to upload. Please choose a smaller video.';
  }
  if (status === 408 || status === 429 || status >= 500) {
    return phase === 'completion'
      ? 'The video was uploaded, but the server could not confirm it. Please retry.'
      : 'The server is temporarily unavailable. Please try again.';
  }
  return phase === 'initialization'
    ? 'The server could not start your upload. Please check the file and try again.'
    : 'The video upload could not be completed. Please try again.';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export async function uploadVideoWorkflow(
  file: File,
  onProgress?: (progressPercentage: number) => void,
  signal?: AbortSignal,
  options: UploadWorkflowOptions = {},
): Promise<string> {
  const supabase = createClient();

  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new VideoUploadError(
      'initialization',
      'Your session has expired. Please sign in again.',
      401,
    );
  }

  let uploadSession = options.existingSession;

  if (!uploadSession) {
    let initRes: Response;
    try {
      initRes = await fetch(`${BACKEND_URL}/api/videos/init-upload`, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          file_name: file.name,
          file_size: file.size,
        }),
      });
    } catch (error) {
      if (isAbortError(error)) throw error;
      throw new VideoUploadError(
        'initialization',
        'Unable to connect to the server. Your video has not been uploaded. Please try again.',
        0,
        error,
      );
    }

    if (!initRes.ok) {
      throw new VideoUploadError(
        'initialization',
        getHttpFailureMessage('initialization', initRes.status),
        initRes.status,
      );
    }

    try {
      const { video_id, upload_url }: InitUploadResponse = await initRes.json();
      uploadSession = {
        video_id,
        upload_url,
        storageUploaded: false,
      };
      options.onSessionCreated?.(uploadSession);
    } catch (error) {
      throw new VideoUploadError(
        'initialization',
        'The server returned an invalid upload response. Please try again.',
        initRes.status,
        error,
      );
    }
  }

  if (!uploadSession) {
    throw new VideoUploadError(
      'initialization',
      'The upload could not be initialized. Please try again.',
    );
  }

  if (!uploadSession.storageUploaded) {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      let settled = false;
      const rejectAbort = () => {
        if (settled) return;
        settled = true;
        xhr.abort();
        reject(new DOMException('Upload aborted by user.', 'AbortError'));
      };

      if (signal?.aborted) {
        rejectAbort();
        return;
      }

      signal?.addEventListener('abort', rejectAbort, { once: true });
      xhr.open('PUT', uploadSession.upload_url, true);
      xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');

      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
      }

      const cleanup = () => {
        signal?.removeEventListener('abort', rejectAbort);
      };

      xhr.onload = () => {
        cleanup();
        if (settled) return;
        settled = true;
        if (xhr.status === 200 || xhr.status === 204) {
          resolve();
        } else {
          reject(
            new VideoUploadError(
              'storage',
              'Unable to upload your video to storage. Please try again.',
              xhr.status,
            ),
          );
        }
      };

      xhr.onerror = () => {
        cleanup();
        if (settled) return;
        settled = true;
        reject(
          new VideoUploadError(
            'storage',
            'Unable to upload your video to storage. Please check your connection and try again.',
            0,
          ),
        );
      };

      xhr.onabort = () => {
        cleanup();
        if (settled) return;
        settled = true;
        reject(new DOMException('Upload aborted by user.', 'AbortError'));
      };

      xhr.send(file);
    });

    uploadSession.storageUploaded = true;
    options.onStorageUploadComplete?.();
    onProgress?.(100);
  }

  let completeRes: Response;
  try {
    completeRes = await fetch(`${BACKEND_URL}/api/videos/complete-upload`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ video_id: uploadSession.video_id }),
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new VideoUploadError(
      'completion',
      'The video was uploaded, but the server could not confirm it. Please retry.',
      0,
      error,
    );
  }

  if (!completeRes.ok) {
    throw new VideoUploadError(
      'completion',
      getHttpFailureMessage('completion', completeRes.status),
      completeRes.status,
    );
  }

  return uploadSession.video_id;
}

export async function deleteVideoWorkflow(videoId: string): Promise<void> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new Error('User is not authenticated');
  }

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/api/videos/${videoId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });
  } catch (error) {
    throw new Error('Unable to connect to the server while removing the video.', {
      cause: error,
    });
  }

  if (!response.ok) {
    throw new Error('The video could not be removed. Please try again.');
  }
}