import crypto from 'node:crypto';
import path from 'node:path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const MAX_VIDEO_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB
export const MAX_PHOTO_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const R2_VIDEO_PREFIX = 'videos/';
export const R2_PHOTO_PREFIX = 'photos/';
const PRESIGN_EXPIRES_IN_SEC = 900; // 15 minutes

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/mp4v-es': 'mp4',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
};

const EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
};

const PHOTO_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

const PHOTO_EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
  endpoint: string;
}

export interface PresignedUploadInput {
  filename: string;
  contentType?: string;
  sizeBytes: number;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  publicUrl: string;
  storageKey: string;
  contentType: string;
  expiresInSec: number;
}

function normalizePublicUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function resolveR2Config(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim() || '';
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const bucketName = env.R2_BUCKET_NAME?.trim() || '';
  const publicUrl = normalizePublicUrl(env.R2_PUBLIC_URL || '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicUrl) {
    return null;
  }

  const explicitEndpoint = env.R2_ENDPOINT?.trim().replace(/\/+$/, '');
  const endpoint = explicitEndpoint || `https://${accountId}.r2.cloudflarestorage.com`;

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
    endpoint,
  };
}

export function isR2Configured(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveR2Config(env) !== null;
}

export function isSafeR2StorageKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith(R2_VIDEO_PREFIX) || trimmed.length > 256) return false;
  if (trimmed.includes('..')) return false;
  return /^videos\/[a-zA-Z0-9._-]+$/.test(trimmed);
}

export function extractR2StorageKeyFromUrl(
  videoUrl: string,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const config = resolveR2Config(env);
  if (!config) return undefined;

  const prefix = `${config.publicUrl}/`;
  if (!videoUrl.startsWith(prefix)) return undefined;

  const candidate = videoUrl.slice(prefix.length).split('?')[0].split('#')[0];
  return isSafeR2StorageKey(candidate) ? candidate : undefined;
}

export function resolveVideoTypeAndExt(
  filename: string,
  rawContentType?: string
): { contentType: string; ext: string } | null {
  const cleanMime = (rawContentType || '').split(';')[0].trim().toLowerCase();
  const rawExt = path.extname(filename).replace(/^\./, '').toLowerCase();

  if (cleanMime && cleanMime !== 'application/octet-stream') {
    const extFromMime = MIME_TO_EXT[cleanMime];
    if (!extFromMime) {
      return null;
    }
    const ext = EXT_TO_MIME[rawExt] ? rawExt : extFromMime;
    return { contentType: cleanMime, ext };
  }

  // Fallback for iPhone Safari / Files when browser omits file.type
  const mimeFromExt = EXT_TO_MIME[rawExt];
  if (!mimeFromExt) {
    return null;
  }
  return { contentType: mimeFromExt, ext: rawExt };
}

export function createR2Client(config: R2Config): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export async function createPresignedVideoUpload(
  input: PresignedUploadInput,
  env: NodeJS.ProcessEnv = process.env
): Promise<PresignedUploadResult> {
  const config = resolveR2Config(env);
  if (!config) {
    throw new Error('Хранилище Cloudflare R2 не настроено на сервере');
  }

  if (
    typeof input.sizeBytes !== 'number' ||
    !Number.isFinite(input.sizeBytes) ||
    input.sizeBytes <= 0
  ) {
    throw new Error('Некорректный размер видеофайла');
  }

  if (input.sizeBytes > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error(
      `Размер файла превышает допустимый лимит (${Math.round(
        MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024)
      )} МБ)`
    );
  }

  const resolved = resolveVideoTypeAndExt(input.filename || '', input.contentType);
  if (!resolved) {
    throw new Error('Неподдерживаемый формат видео. Используйте MP4, MOV, M4V или WebM');
  }

  const storageKey = `${R2_VIDEO_PREFIX}${Date.now()}-${crypto.randomUUID()}.${resolved.ext}`;
  const client = createR2Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: storageKey,
    ContentType: resolved.contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRES_IN_SEC,
  });

  return {
    uploadUrl,
    publicUrl: `${config.publicUrl}/${storageKey}`,
    storageKey,
    contentType: resolved.contentType,
    expiresInSec: PRESIGN_EXPIRES_IN_SEC,
  };
}

export async function deleteR2VideoObject(
  storageKey: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (!isSafeR2StorageKey(storageKey)) {
    return false;
  }

  const config = resolveR2Config(env);
  if (!config) {
    return false;
  }

  const client = createR2Client(config);
  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucketName,
      Key: storageKey,
    })
  );
  return true;
}

export function isSafeR2PhotoStorageKey(key: unknown): boolean {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith(R2_PHOTO_PREFIX) || trimmed.length > 256) return false;
  if (trimmed.includes('..')) return false;
  return /^photos\/[a-zA-Z0-9._-]+$/.test(trimmed);
}

export function extractR2PhotoStorageKeyFromUrl(
  photoUrl: string,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const config = resolveR2Config(env);
  if (!config) return undefined;

  const prefix = `${config.publicUrl}/`;
  if (!photoUrl.startsWith(prefix)) return undefined;

  const candidate = photoUrl.slice(prefix.length).split('?')[0].split('#')[0];
  return isSafeR2PhotoStorageKey(candidate) ? candidate : undefined;
}

export function resolvePhotoTypeAndExt(
  filename: string,
  rawContentType?: string
): { contentType: string; ext: string } | null {
  const cleanMime = (rawContentType || '').split(';')[0].trim().toLowerCase();
  const rawExt = path.extname(filename).replace(/^\./, '').toLowerCase();

  if (cleanMime && cleanMime !== 'application/octet-stream') {
    const extFromMime = PHOTO_MIME_TO_EXT[cleanMime];
    if (!extFromMime) {
      return null;
    }
    const normalizedMime = cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime;
    const ext = PHOTO_EXT_TO_MIME[rawExt] ? rawExt : extFromMime;
    return { contentType: normalizedMime, ext };
  }

  const mimeFromExt = PHOTO_EXT_TO_MIME[rawExt];
  if (!mimeFromExt) {
    return null;
  }
  return { contentType: mimeFromExt, ext: rawExt === 'jpeg' ? 'jpg' : rawExt };
}

export async function createPresignedPhotoUpload(
  input: PresignedUploadInput,
  env: NodeJS.ProcessEnv = process.env
): Promise<PresignedUploadResult> {
  const config = resolveR2Config(env);
  if (!config) {
    throw new Error('Хранилище Cloudflare R2 не настроено на сервере');
  }

  if (
    typeof input.sizeBytes !== 'number' ||
    !Number.isFinite(input.sizeBytes) ||
    input.sizeBytes <= 0
  ) {
    throw new Error('Некорректный размер фотографии');
  }

  if (input.sizeBytes > MAX_PHOTO_UPLOAD_BYTES) {
    throw new Error(
      `Размер фотографии превышает допустимый лимит (${Math.round(
        MAX_PHOTO_UPLOAD_BYTES / (1024 * 1024)
      )} МБ)`
    );
  }

  const resolved = resolvePhotoTypeAndExt(input.filename || '', input.contentType);
  if (!resolved) {
    throw new Error('Неподдерживаемый формат фото. Используйте JPEG, PNG, WebP или AVIF.');
  }

  const storageKey = `${R2_PHOTO_PREFIX}${Date.now()}-${crypto.randomUUID()}.${resolved.ext}`;
  const client = createR2Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: storageKey,
    ContentType: resolved.contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRES_IN_SEC,
  });

  return {
    uploadUrl,
    publicUrl: `${config.publicUrl}/${storageKey}`,
    storageKey,
    contentType: resolved.contentType,
    expiresInSec: PRESIGN_EXPIRES_IN_SEC,
  };
}

export async function deleteR2PhotoObject(
  storageKey: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (!isSafeR2PhotoStorageKey(storageKey)) {
    return false;
  }

  const config = resolveR2Config(env);
  if (!config) {
    return false;
  }

  const client = createR2Client(config);
  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucketName,
      Key: storageKey,
    })
  );
  return true;
}
