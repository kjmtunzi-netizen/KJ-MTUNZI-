import crypto from 'crypto';
import { Request, Response } from 'express';
import { asc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaChunks, mediaObjects } from '../db/schema.ts';

export type MediaCategory =
  | 'avatar'
  | 'group_avatar'
  | 'chat_image'
  | 'chat_video'
  | 'voice_note'
  | 'music_audio'
  | 'music_cover';

const CATEGORY_RULES: Record<
  MediaCategory,
  { maxBytes: number; allowedPrefixes: string[]; adminOnly?: boolean }
> = {
  avatar: { maxBytes: 10 * 1024 * 1024, allowedPrefixes: ['image/'] },
  group_avatar: { maxBytes: 10 * 1024 * 1024, allowedPrefixes: ['image/'] },
  chat_image: { maxBytes: 15 * 1024 * 1024, allowedPrefixes: ['image/'] },
  chat_video: { maxBytes: 45 * 1024 * 1024, allowedPrefixes: ['video/'] },
  voice_note: { maxBytes: 15 * 1024 * 1024, allowedPrefixes: ['audio/', 'video/webm'] },
  music_audio: { maxBytes: 45 * 1024 * 1024, allowedPrefixes: ['audio/'], adminOnly: true },
  music_cover: { maxBytes: 10 * 1024 * 1024, allowedPrefixes: ['image/'], adminOnly: true },
};

const CHUNK_SIZE = 1024 * 1024; // 1 MB chunks in PostgreSQL BYTEA

export function validateMediaUpload(
  category: string,
  mimeType: string,
  sizeBytes: number,
  userRole: string
): { valid: boolean; error?: string; status?: number } {
  if (!(category in CATEGORY_RULES)) {
    return { valid: false, error: 'Unsupported media category', status: 400 };
  }
  const rule = CATEGORY_RULES[category as MediaCategory];
  if (rule.adminOnly && userRole !== 'admin') {
    return { valid: false, error: 'Only KJ ADMIN can upload music assets', status: 403 };
  }
  if (sizeBytes <= 0 || sizeBytes > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    return { valid: false, error: `File size exceeds ${maxMb}MB limit`, status: 400 };
  }
  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  const allowed = rule.allowedPrefixes.some((prefix) => normalizedMime.startsWith(prefix));
  if (!allowed) {
    return { valid: false, error: `Unsupported file type (${normalizedMime}) for ${category}`, status: 400 };
  }
  return { valid: true };
}

export async function saveMediaObject(params: {
  uploaderId: number;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  category: MediaCategory;
}): Promise<{ id: string; url: string; sizeBytes: number; mimeType: string }> {
  const id = crypto.randomUUID();
  const safeFilename = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
  const cleanMime = params.mimeType.split(';')[0].trim() || 'application/octet-stream';

  try {
    await db.transaction(async (tx) => {
      await tx.insert(mediaObjects).values({
        id,
        uploaderId: params.uploaderId,
        filename: safeFilename,
        mimeType: cleanMime,
        sizeBytes: params.buffer.length,
        category: params.category,
      });

      const totalChunks = Math.max(1, Math.ceil(params.buffer.length / CHUNK_SIZE));
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, params.buffer.length);
        const slice = params.buffer.subarray(start, end);
        await tx.insert(mediaChunks).values({
          mediaId: id,
          chunkIndex: i,
          data: slice,
        });
      }
    });

    return {
      id,
      url: `/api/media/${id}`,
      sizeBytes: params.buffer.length,
      mimeType: cleanMime,
    };
  } catch (error) {
    console.error('Failed to store media object:', error);
    throw new Error('Failed to store uploaded file in cloud database.', { cause: error });
  }
}

export async function streamMediaObject(req: Request, res: Response) {
  const { id } = req.params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(400).json({ error: 'Invalid media ID' });
  }

  try {
    const metaRows = await db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, id))
      .limit(1);

    const meta = metaRows[0];
    if (!meta) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const chunks = await db
      .select({
        chunkIndex: mediaChunks.chunkIndex,
        data: mediaChunks.data,
      })
      .from(mediaChunks)
      .where(eq(mediaChunks.mediaId, id))
      .orderBy(asc(mediaChunks.chunkIndex));

    const fullBuffer = Buffer.concat(chunks.map((c) => Buffer.from(c.data)));
    const totalSize = fullBuffer.length;

    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      const chunk = fullBuffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', chunk.length);
      return res.end(chunk);
    }

    res.status(200);
    res.setHeader('Content-Length', totalSize);
    return res.end(fullBuffer);
  } catch (error) {
    console.error('Failed to stream media object:', error);
    return res.status(500).json({ error: 'Failed to retrieve media' });
  }
}
