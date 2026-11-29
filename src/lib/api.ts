// In-memory auth token storage (never stored in localStorage or sessionStorage)
let memoryAuthToken: string | null = null;

export function setMemoryAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryAuthToken;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'KJ-CONNECT');

  if (memoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg = typeof data === 'object' && data?.error ? data.error : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export interface UploadedMediaResult {
  id: string;
  url: string;
  sizeBytes: number;
  mimeType: string;
}

export function uploadMediaWithProgress(
  file: Blob,
  filename: string,
  category:
    | 'avatar'
    | 'group_avatar'
    | 'chat_image'
    | 'chat_video'
    | 'voice_note'
    | 'music_audio'
    | 'music_cover',
  onProgress?: (percent: number) => void
): Promise<UploadedMediaResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'KJ-CONNECT');
    if (memoryAuthToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryAuthToken}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as UploadedMediaResult);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload'));

    const formData = new FormData();
    formData.append('category', category);
    formData.append('file', file, filename);
    xhr.send(formData);
  });
}
