import type { AdminEpisode } from "../../../shared/types";
import { api, ApiError } from "../api";

const TRIES = 4;

/** Reads how long a recording is, using the browser's own player. */
export function measure(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const finish = (work: () => void) => {
      URL.revokeObjectURL(url);
      work();
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => finish(() =>
      Number.isFinite(audio.duration) ? resolve(Math.round(audio.duration * 1000)) : reject(new Error("We couldn't tell how long that recording is. Export it again as MP3.")));
    audio.onerror = () => finish(() => reject(new Error("That file doesn't play. Use an MP3 or M4A file.")));
    audio.src = url;
  });
}

async function sendPart(path: string, part: Blob): Promise<{ partNumber: number; etag: string }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await api(path, { method: "PUT", raw: part });
    } catch (error) {
      const worthRetrying = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!worthRetrying || attempt === TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

export async function uploadAudio(episodeId: string, file: File, durationMs: number, onProgress: (done: number) => void): Promise<AdminEpisode> {
  const base = `/admin/episodes/${episodeId}/uploads`;
  const { uploadId, partBytes } = await api<{ uploadId: string; partBytes: number }>(base, { method: "POST", body: { bytes: file.size, durationMs } });
  const parts = [];
  for (let start = 0, number = 1; start < file.size; start += partBytes, number++) {
    // Without a plain type, the browser would label the part with the file's own.
    parts.push(await sendPart(`${base}/${uploadId}/${number}`, file.slice(start, start + partBytes, "application/octet-stream")));
    onProgress(Math.min(1, (start + partBytes) / file.size));
  }
  return api(`${base}/${uploadId}/finish`, { method: "POST", body: { parts } });
}
