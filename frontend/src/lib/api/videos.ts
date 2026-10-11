import { createClient } from '@/lib/supabase/client';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

interface InitUploadResponse {
  video_id: string;
  upload_url: string;
  storage_path: string;
}

export async function uploadVideoWorkflow(
  file: File,
  onProgress?: (progressPercentage: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  // 1. Client instance create karein
  const supabase = createClient();

  // 2. Current Supabase Session se Auth Token lena
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new Error('User is not authenticated');
  }

  // 3. Step 1: Call /init-upload backend endpoint
  const initRes = await fetch(`${BACKEND_URL}/api/videos/init-upload`, {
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

  if (!initRes.ok) {
    const errorData = await initRes.json();
    throw new Error(errorData.detail || 'Failed to initialize upload');
  }

  const { video_id, upload_url }: InitUploadResponse = await initRes.json();

  // 4. Step 2: Direct PUT Request to Cloudflare R2 via Presigned URL
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const handleAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload aborted by user.', 'AbortError'));
    };

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    signal?.addEventListener('abort', handleAbort, { once: true });
    xhr.open('PUT', upload_url, true);
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      signal?.removeEventListener('abort', handleAbort);
      if (xhr.status === 200 || xhr.status === 204) {
        resolve();
      } else {
        reject(new Error(`Failed to upload video to storage. Status: ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', handleAbort);
      reject(new Error('Network error during video upload'));
    };
    xhr.onabort = () => {
      signal?.removeEventListener('abort', handleAbort);
      reject(new DOMException('Upload aborted by user.', 'AbortError'));
    };
    xhr.send(file);
  });

  // 5. Step 3: Call /complete-upload backend endpoint
  const completeRes = await fetch(`${BACKEND_URL}/api/videos/complete-upload`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ video_id }),
  });

  if (!completeRes.ok) {
    throw new Error('Failed to confirm video upload completion');
  }

  return video_id;
}

export async function deleteVideoWorkflow(videoId: string): Promise<void> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new Error('User is not authenticated');
  }

  const response = await fetch(`${BACKEND_URL}/api/videos/${videoId}`, {
    method: 'DELETE',
    headers: {
      'Authorization': `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.detail || 'Failed to delete video');
  }
}