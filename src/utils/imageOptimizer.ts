const MAX_IMAGE_DIMENSION = 1920;
const JPEG_QUALITY = 0.89;
const KEEP_ORIGINAL_MAX_BYTES = 450 * 1024;
const SKIP_COMPRESSION_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface OptimizedPhotoResult {
  file: File;
  width: number;
  height: number;
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  wasCompressed: boolean;
}

export function isHeicLikeFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/heic-sequence' ||
    mime === 'image/heif-sequence' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

export function isSupportedPhotoCandidate(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const name = file.name.toLowerCase();
  return /\.(jpe?g|png|webp|avif|heic|heif)$/i.test(name);
}

interface DecodedImageSource {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = objectUrl;
    });

    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function optimizePhotoForUpload(file: File): Promise<OptimizedPhotoResult> {
  if (!isSupportedPhotoCandidate(file)) {
    throw new Error(
      `Файл «${file.name}» не является поддерживаемым изображением (используйте JPEG, PNG, WebP или фото с iPhone).`
    );
  }

  let decoded: DecodedImageSource;
  try {
    decoded = await decodeImageFile(file);
  } catch {
    if (isHeicLikeFile(file)) {
      throw new Error(
        `Формат HEIC (${file.name}) не поддерживается этим браузером для обработки. На iPhone включите «Настройки → Камера → Форматы → Наиболее совместимый» или выберите/сохраните фото в JPEG.`
      );
    }
    throw new Error(
      `Не удалось прочитать изображение «${file.name}». Попробуйте выбрать файл в формате JPEG или PNG.`
    );
  }

  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);
    const longestSide = Math.max(srcW, srcH);
    const scale = longestSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / longestSide : 1;
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const cleanMime = (file.type || '').toLowerCase();
    // If already compact, standard Smart TV format, and within 1920px, keep as-is
    if (
      scale === 1 &&
      file.size <= KEEP_ORIGINAL_MAX_BYTES &&
      SKIP_COMPRESSION_MIMES.has(cleanMime)
    ) {
      return {
        file,
        width: targetW,
        height: targetH,
        originalSizeBytes: file.size,
        optimizedSizeBytes: file.size,
        wasCompressed: false,
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Браузер не смог подготовить графический контекст для оптимизации фото.');
    }

    // Fill dark background in case source PNG/WebP/HEIC has alpha channel
    ctx.fillStyle = '#111317';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY);
    });

    if (!blob) {
      throw new Error(`Не удалось сжать фотографию «${file.name}».`);
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '').trim() || 'photo';
    const optimizedFile = new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    // If re-encoding somehow became larger while dimensions didn't change and original is already JPEG/PNG/WebP, keep original
    if (
      scale === 1 &&
      optimizedFile.size >= file.size &&
      SKIP_COMPRESSION_MIMES.has(cleanMime)
    ) {
      return {
        file,
        width: targetW,
        height: targetH,
        originalSizeBytes: file.size,
        optimizedSizeBytes: file.size,
        wasCompressed: false,
      };
    }

    return {
      file: optimizedFile,
      width: targetW,
      height: targetH,
      originalSizeBytes: file.size,
      optimizedSizeBytes: optimizedFile.size,
      wasCompressed: true,
    };
  } finally {
    decoded.cleanup();
  }
}
