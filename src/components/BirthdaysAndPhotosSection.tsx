import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cake,
  Camera,
  Check,
  ImagePlus,
  Link2,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  BIRTHDAY_MONTHS,
  MAX_PHOTO_UPLOAD_BYTES,
  buildBirthMonthDay,
  formatBirthMonthDayRu,
  formatDaysUntilRu,
  getUpcomingBirthdays,
  parseBirthMonthDay,
} from '../data/birthdayConfig';
import { formatPersonnelDisplay, getAlmatyDateKey } from '../data/dutyRosterConfig';
import { BoardPhoto, BoardState, PhotoCategory } from '../types/board';
import { optimizePhotoForUpload } from '../utils/imageOptimizer';

interface PhotoUploadStatus {
  r2Enabled: boolean;
  localFallbackEnabled: boolean;
  isCloudRun: boolean;
  maxSizeBytes: number;
}

interface BirthdaysAndPhotosSectionProps {
  state: BoardState;
  onUpdatePersonnelBirthday: (
    id: string,
    birthMonthDay: string | null
  ) => Promise<{ ok: boolean; error?: string }>;
  onAddPhotos: (
    items: Array<{
      category: PhotoCategory;
      personnelId?: string;
      caption?: string;
      url: string;
      storageKey?: string;
      mimeType?: string;
      sizeBytes?: number;
    }>
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdatePhoto: (
    id: string,
    patch: {
      category?: PhotoCategory;
      personnelId?: string;
      caption?: string;
      url?: string;
      storageKey?: string;
      mimeType?: string;
      sizeBytes?: number;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeletePhoto: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onNotify: (message: string) => void;
}

type GalleryFilter = 'all' | 'personnel' | 'team';

export function BirthdaysAndPhotosSection({
  state,
  onUpdatePersonnelBirthday,
  onAddPhotos,
  onUpdatePhoto,
  onDeletePhoto,
  onNotify,
}: BirthdaysAndPhotosSectionProps) {
  const [todayKey] = useState<string>(() => getAlmatyDateKey(0));
  const [uploadStatus, setUploadStatus] = useState<PhotoUploadStatus | null>(null);

  // Birthday editor state (uses existing personnel directory)
  const [selectedPersonId, setSelectedPersonId] = useState<string>('');
  const [birthMonth, setBirthMonth] = useState<number | ''>('');
  const [birthDay, setBirthDay] = useState<number | ''>('');
  const [isSavingBirth, setIsSavingBirth] = useState(false);
  const [birthError, setBirthError] = useState<string | null>(null);

  // Photo upload form state
  const [photoTargetCategory, setPhotoTargetCategory] = useState<PhotoCategory>('personnel');
  const [photoTargetPersonnelId, setPhotoTargetPersonnelId] = useState<string>('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoInputMode, setPhotoInputMode] = useState<'file' | 'url'>('file');
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  // Photo management state
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>('all');
  const [editingCaptionPhotoId, setEditingCaptionPhotoId] = useState<string | null>(null);
  const [editCaptionValue, setEditCaptionValue] = useState('');
  const [replacingPhotoId, setReplacingPhotoId] = useState<string | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);

  const fileUploadBlockedInProd = Boolean(
    uploadStatus && !uploadStatus.r2Enabled && !uploadStatus.localFallbackEnabled
  );

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/photos/upload-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PhotoUploadStatus | null) => {
        if (!cancelled && data && typeof data.r2Enabled === 'boolean') {
          setUploadStatus(data);
          if (!data.r2Enabled && !data.localFallbackEnabled) {
            setPhotoInputMode('url');
          }
        }
      })
      .catch(() => {
        // ignore status check errors
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sortedPersonnel = useMemo(() => {
    return [...state.personnel].sort((a, b) => {
      const ln = a.lastName.localeCompare(b.lastName, 'ru');
      if (ln !== 0) return ln;
      return a.firstName.localeCompare(b.firstName, 'ru');
    });
  }, [state.personnel]);

  const personnelMap = useMemo(
    () => new Map(state.personnel.map((p) => [p.id, p])),
    [state.personnel]
  );

  useEffect(() => {
    if (sortedPersonnel.length === 0) {
      setSelectedPersonId('');
      setPhotoTargetPersonnelId('');
      return;
    }
    if (!selectedPersonId || !personnelMap.has(selectedPersonId)) {
      setSelectedPersonId(sortedPersonnel[0].id);
    }
    if (!photoTargetPersonnelId || !personnelMap.has(photoTargetPersonnelId)) {
      setPhotoTargetPersonnelId(sortedPersonnel[0].id);
    }
  }, [sortedPersonnel, personnelMap, selectedPersonId, photoTargetPersonnelId]);

  useEffect(() => {
    if (!selectedPersonId) {
      setBirthMonth('');
      setBirthDay('');
      return;
    }
    const person = personnelMap.get(selectedPersonId);
    const parsed = parseBirthMonthDay(person?.birthMonthDay);
    if (parsed) {
      setBirthMonth(parsed.month);
      setBirthDay(parsed.day);
    } else {
      setBirthMonth('');
      setBirthDay('');
    }
    setBirthError(null);
  }, [selectedPersonId, personnelMap]);

  const maxDaysInSelectedMonth = useMemo(() => {
    if (typeof birthMonth !== 'number') return 31;
    return BIRTHDAY_MONTHS[birthMonth - 1]?.maxDays ?? 31;
  }, [birthMonth]);

  useEffect(() => {
    if (typeof birthDay === 'number' && birthDay > maxDaysInSelectedMonth) {
      setBirthDay(maxDaysInSelectedMonth);
    }
  }, [birthDay, maxDaysInSelectedMonth]);

  const birthdaySummary = useMemo(
    () => getUpcomingBirthdays(state.personnel, todayKey),
    [state.personnel, todayKey]
  );

  const handleSaveBirthday = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPersonId || isSavingBirth) return;
    setBirthError(null);

    if ((birthMonth === '' && birthDay !== '') || (birthMonth !== '' && birthDay === '')) {
      setBirthError('Выберите и месяц, и день рождения (или оставьте оба поля пустыми для очистки).');
      return;
    }

    const combined = buildBirthMonthDay(birthMonth, birthDay);
    if (birthMonth !== '' && !combined) {
      setBirthError('Некорректная дата рождения.');
      return;
    }

    setIsSavingBirth(true);
    const res = await onUpdatePersonnelBirthday(selectedPersonId, combined ?? null);
    setIsSavingBirth(false);
    if (!res.ok) {
      setBirthError(res.error || 'Не удалось сохранить дату рождения');
      return;
    }
    onNotify(
      combined
        ? `Дата рождения сохранена (${formatBirthMonthDayRu(combined)})`
        : 'Дата рождения очищена'
    );
  };

  const handleClearSelectedBirthday = async () => {
    if (!selectedPersonId || isSavingBirth) return;
    setIsSavingBirth(true);
    setBirthError(null);
    const res = await onUpdatePersonnelBirthday(selectedPersonId, null);
    setIsSavingBirth(false);
    if (!res.ok) {
      setBirthError(res.error || 'Не удалось очистить дату рождения');
      return;
    }
    setBirthMonth('');
    setBirthDay('');
    onNotify('Дата рождения очищена');
  };

  const uploadOptimizedFileToStorage = async (
    rawFile: File
  ): Promise<{
    url: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    originalSizeBytes: number;
  }> => {
    const optimized = await optimizePhotoForUpload(rawFile);
    const maxBytes = uploadStatus?.maxSizeBytes ?? MAX_PHOTO_UPLOAD_BYTES;
    if (optimized.file.size > maxBytes) {
      throw new Error(
        `Файл «${rawFile.name}» даже после оптимизации превышает ${Math.round(
          maxBytes / (1024 * 1024)
        )} МБ.`
      );
    }

    // Prefer Cloudflare R2 direct upload when configured on the server
    if (uploadStatus?.r2Enabled) {
      const presignRes = await fetch('/api/photos/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: optimized.file.name,
          contentType: optimized.file.type || 'image/jpeg',
          sizeBytes: optimized.file.size,
        }),
      });
      const presignPayload = (await presignRes.json().catch(() => ({}))) as {
        uploadUrl?: string;
        publicUrl?: string;
        storageKey?: string;
        contentType?: string;
        error?: string;
      };
      if (
        !presignRes.ok ||
        !presignPayload.uploadUrl ||
        !presignPayload.publicUrl ||
        !presignPayload.storageKey
      ) {
        throw new Error(presignPayload.error || 'Не удалось получить ссылку загрузки R2.');
      }

      const contentType = presignPayload.contentType || optimized.file.type || 'image/jpeg';
      const putRes = await fetch(presignPayload.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: optimized.file,
      });
      if (!putRes.ok) {
        throw new Error(`Ошибка загрузки фото в Cloudflare R2 (HTTP ${putRes.status}).`);
      }

      return {
        url: presignPayload.publicUrl,
        storageKey: presignPayload.storageKey,
        mimeType: contentType,
        sizeBytes: optimized.file.size,
        originalSizeBytes: optimized.originalSizeBytes,
      };
    }

    if (uploadStatus && !uploadStatus.r2Enabled && !uploadStatus.localFallbackEnabled) {
      throw new Error(
        'Загрузка файлов отключена в production: Cloudflare R2 не настроен (локальный диск контейнера не сохраняет фото после обновления). Настройте R2_* или используйте HTTPS-ссылку.'
      );
    }

    // Fallback in local dev/preview only (blocked in Cloud Run production)
    const uploadRes = await fetch(
      `/api/photos/upload-local?filename=${encodeURIComponent(
        optimized.file.name
      )}&contentType=${encodeURIComponent(optimized.file.type || 'image/jpeg')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': optimized.file.type || 'image/jpeg' },
        body: optimized.file,
      }
    );
    const localPayload = (await uploadRes.json().catch(() => ({}))) as {
      publicUrl?: string;
      storageKey?: string;
      contentType?: string;
      sizeBytes?: number;
      error?: string;
    };
    if (!uploadRes.ok || !localPayload.publicUrl || !localPayload.storageKey) {
      throw new Error(localPayload.error || 'Не удалось загрузить фотографию на сервер.');
    }

    return {
      url: localPayload.publicUrl,
      storageKey: localPayload.storageKey,
      mimeType: localPayload.contentType || optimized.file.type || 'image/jpeg',
      sizeBytes: localPayload.sizeBytes ?? optimized.file.size,
      originalSizeBytes: optimized.originalSizeBytes,
    };
  };

  const handleUploadFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || isUploadingPhotos) return;
    if (fileUploadBlockedInProd) {
      setPhotoError(
        'Загрузка файлов отключена в Cloud Run: подключите Cloudflare R2 (R2_*) или добавляйте фотографии по HTTPS-ссылке.'
      );
      return;
    }
    if (photoTargetCategory === 'personnel' && !photoTargetPersonnelId) {
      setPhotoError('Сначала выберите военнослужащего из справочника.');
      return;
    }

    setPhotoError(null);
    setIsUploadingPhotos(true);
    const fileArray = Array.from(files);
    const uploadedItems: Array<{
      category: PhotoCategory;
      personnelId?: string;
      caption?: string;
      url: string;
      storageKey?: string;
      mimeType?: string;
      sizeBytes?: number;
    }> = [];

    let totalOrig = 0;
    let totalOpt = 0;

    try {
      for (let i = 0; i < fileArray.length; i += 1) {
        const current = fileArray[i];
        setUploadProgressText(`Оптимизация и загрузка ${i + 1} из ${fileArray.length}: ${current.name}`);
        const result = await uploadOptimizedFileToStorage(current);
        totalOrig += result.originalSizeBytes;
        totalOpt += result.sizeBytes;
        uploadedItems.push({
          category: photoTargetCategory,
          ...(photoTargetCategory === 'personnel'
            ? { personnelId: photoTargetPersonnelId }
            : {}),
          ...(photoCaption.trim() ? { caption: photoCaption.trim() } : {}),
          url: result.url,
          storageKey: result.storageKey,
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
        });
      }

      const saveRes = await onAddPhotos(uploadedItems);
      if (!saveRes.ok) {
        throw new Error(saveRes.error || 'Не удалось сохранить фотографии в базе');
      }

      setPhotoCaption('');
      if (multiFileInputRef.current) {
        multiFileInputRef.current.value = '';
      }
      const savedPct =
        totalOrig > totalOpt && totalOrig > 0
          ? ` (сжато на ${Math.round(((totalOrig - totalOpt) / totalOrig) * 100)}%)`
          : '';
      onNotify(`Загружено фотографий: ${uploadedItems.length}${savedPct}`);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Не удалось загрузить фотографии');
    } finally {
      setIsUploadingPhotos(false);
      setUploadProgressText(null);
    }
  };

  const handleAddPhotoByUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (isUploadingPhotos) return;
    const cleanUrl = photoUrlInput.trim();
    if (!cleanUrl) return;
    if (photoTargetCategory === 'personnel' && !photoTargetPersonnelId) {
      setPhotoError('Выберите военнослужащего из справочника.');
      return;
    }

    setPhotoError(null);
    setIsUploadingPhotos(true);
    const res = await onAddPhotos([
      {
        category: photoTargetCategory,
        ...(photoTargetCategory === 'personnel'
          ? { personnelId: photoTargetPersonnelId }
          : {}),
        ...(photoCaption.trim() ? { caption: photoCaption.trim() } : {}),
        url: cleanUrl,
      },
    ]);
    setIsUploadingPhotos(false);

    if (!res.ok) {
      setPhotoError(res.error || 'Не удалось добавить фотографию по ссылке');
      return;
    }

    setPhotoUrlInput('');
    setPhotoCaption('');
    onNotify('Фотография добавлена в галерею');
  };

  const handleReplacePhotoSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !replacingPhotoId) return;
    const targetId = replacingPhotoId;
    const file = files[0];
    setPhotoError(null);
    setIsUploadingPhotos(true);
    setUploadProgressText(`Замена фото: ${file.name}`);

    try {
      const uploaded = await uploadOptimizedFileToStorage(file);
      const res = await onUpdatePhoto(targetId, {
        url: uploaded.url,
        storageKey: uploaded.storageKey,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
      });
      if (!res.ok) {
        throw new Error(res.error || 'Не удалось заменить фотографию');
      }
      onNotify('Фотография заменена');
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Ошибка при замене фотографии');
    } finally {
      setIsUploadingPhotos(false);
      setUploadProgressText(null);
      setReplacingPhotoId(null);
      if (replaceFileInputRef.current) {
        replaceFileInputRef.current.value = '';
      }
    }
  };

  const handleSaveCaption = async (e: FormEvent, photo: BoardPhoto) => {
    e.preventDefault();
    const res = await onUpdatePhoto(photo.id, { caption: editCaptionValue.trim() });
    if (!res.ok) {
      setPhotoError(res.error || 'Не удалось сохранить подпись');
      return;
    }
    setEditingCaptionPhotoId(null);
    onNotify('Подпись к фото обновлена');
  };

  const handleRemovePhoto = async (photo: BoardPhoto) => {
    const res = await onDeletePhoto(photo.id);
    if (!res.ok) {
      setPhotoError(res.error || 'Не удалось удалить фотографию');
      return;
    }
    onNotify('Фотография удалена');
  };

  const filteredPhotos = useMemo(() => {
    if (galleryFilter === 'all') return state.photos;
    return state.photos.filter((p) => p.category === galleryFilter);
  }, [state.photos, galleryFilter]);

  const formatSizeKb = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  };

  return (
    <section
      id="section-birthdays-photos"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#252A33]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0">
            <Cake className="w-4 h-4 text-[#C8A24A]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
              ДНИ РОЖДЕНИЯ И ФОТОГАЛЕРЕЯ
            </h2>
            <p className="text-xs text-[#8D97A5]">
              Привязано к существующему справочнику ({state.personnel.length} чел.) · Фотографий:{' '}
              {state.photos.length}
            </p>
          </div>
        </div>

        <span className="text-xs font-mono tabular-nums text-[#C8A24A] whitespace-nowrap">
          С датой рождения: {birthdaySummary.totalWithBirthdays} / {state.personnel.length}
        </span>
      </div>

      {/* Honest R2 Status Notice */}
      {uploadStatus && !uploadStatus.r2Enabled && (
        <div
          className={`p-3.5 rounded-xl flex items-start gap-2.5 text-xs ${
            fileUploadBlockedInProd
              ? 'bg-[#2A1719] border border-[#D94848]/60 text-[#FFD4D4]'
              : 'bg-[#241C12] border border-[#C8A24A]/50 text-[#F2D99B]'
          }`}
        >
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              fileUploadBlockedInProd ? 'text-[#EF5350]' : 'text-[#C8A24A]'
            }`}
          />
          <div className="space-y-1 leading-relaxed">
            <p
              className={`font-semibold ${
                fileUploadBlockedInProd ? 'text-[#FFE6E6]' : 'text-[#F7E3AE]'
              }`}
            >
              {fileUploadBlockedInProd
                ? 'Cloudflare R2 не настроен — локальная загрузка файлов отключена в Cloud Run'
                : 'Cloudflare R2 ещё не настроен на сервере (режим разработки)'}
            </p>
            {fileUploadBlockedInProd ? (
              <p>
                Временный диск контейнера Cloud Run стирается при перезапуске и каждом деплое,
                поэтому загрузка файлов с устройства без R2 заблокирована для защиты от потери
                данных. Подключите переменные <code>R2_*</code> в Cloud Run или добавляйте
                фотографии по внешней <strong>HTTPS-ссылке</strong>. Даты рождения и ссылки
                сохраняются в основной базе данных постоянно.
              </p>
            ) : (
              <p>
                Даты рождения сохраняются постоянно в базе данных. Локально загруженные фотографии
                работают только в локальной разработке, а в Cloud Run без подключённого R2 они
                запрещены, чтобы файлы не терялись при обновлении. Для облачного хранения подключите{' '}
                <code>R2_*</code> или используйте HTTPS-ссылки.
              </p>
            )}
          </div>
        </div>
      )}

      {/* 1. Birthday Assignment by Existing Personnel Directory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form
          onSubmit={handleSaveBirthday}
          className="lg:col-span-7 bg-[#13161B] border border-[#262C36] rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#F3F5F8]">
              Указать дату рождения военнослужащего
            </h3>
            <span className="text-[11px] text-[#8D97A5]">День и месяц (без года)</span>
          </div>

          {sortedPersonnel.length === 0 ? (
            <p className="text-xs text-[#8D97A5] py-2">
              Сначала добавьте военнослужащих в разделе «График нарядов → Справочник».
            </p>
          ) : (
            <>
              <div>
                <label
                  htmlFor="bday-person"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Военнослужащий из справочника
                </label>
                <select
                  id="bday-person"
                  value={selectedPersonId}
                  onChange={(e) => setSelectedPersonId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                >
                  {sortedPersonnel.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPersonnelDisplay(p)}
                      {p.birthMonthDay ? ` — ${formatBirthMonthDayRu(p.birthMonthDay)}` : ' (дата не указана)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="bday-month"
                    className="block text-xs font-medium text-[#A9B3C1] mb-1"
                  >
                    Месяц
                  </label>
                  <select
                    id="bday-month"
                    value={birthMonth}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBirthMonth(v ? Number(v) : '');
                    }}
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                  >
                    <option value="">— Месяц —</option>
                    {BIRTHDAY_MONTHS.map((m) => (
                      <option key={m.month} value={m.month}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bday-day"
                    className="block text-xs font-medium text-[#A9B3C1] mb-1"
                  >
                    День
                  </label>
                  <select
                    id="bday-day"
                    value={birthDay}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBirthDay(v ? Number(v) : '');
                    }}
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                  >
                    <option value="">— День —</option>
                    {Array.from({ length: maxDaysInSelectedMonth }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {birthError && <p className="text-xs text-red-400">{birthError}</p>}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {personnelMap.get(selectedPersonId)?.birthMonthDay && (
                  <button
                    type="button"
                    disabled={isSavingBirth}
                    onClick={() => void handleClearSelectedBirthday()}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1A1E25] border border-[#2E3440] text-xs font-medium text-[#B8C1CE] hover:text-red-300"
                  >
                    Очистить дату
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingBirth || !selectedPersonId}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-50 text-[#111317] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSavingBirth ? 'Сохранение...' : 'Сохранить дату'}</span>
                </button>
              </div>
            </>
          )}
        </form>

        {/* Upcoming Birthdays Preview Card */}
        <div className="lg:col-span-5 bg-[#13161B] border border-[#262C36] rounded-xl p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-[#F3F5F8]">
            Ближайшие по календарю
          </h3>
          {birthdaySummary.totalWithBirthdays === 0 ? (
            <p className="text-xs text-[#858F9E] py-3">
              Пока ни для одного военнослужащего не указана дата рождения.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
              {[...birthdaySummary.todayBirthdays, ...birthdaySummary.upcomingBirthdays]
                .slice(0, 6)
                .map((entry) => (
                  <button
                    key={entry.member.id}
                    type="button"
                    onClick={() => setSelectedPersonId(entry.member.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                      entry.isToday
                        ? 'bg-[#C8A24A]/15 border-[#C8A24A]/65'
                        : 'bg-[#181B22] border-[#262C36] hover:border-[#C8A24A]/40'
                    }`}
                  >
                    <span className="text-xs font-semibold text-[#F2F5F9] truncate">
                      {formatPersonnelDisplay(entry.member)}
                    </span>
                    <span
                      className={`text-[11px] font-mono shrink-0 ${
                        entry.isToday ? 'text-[#F6D373] font-bold' : 'text-[#9AA4B2]'
                      }`}
                    >
                      {formatBirthMonthDayRu(entry.birthMonthDay)} ·{' '}
                      {formatDaysUntilRu(entry.daysUntil)}
                    </span>
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. Photo Upload Form (Personnel or Team Album) */}
      <div className="bg-[#13161B] border border-[#262C36] rounded-xl p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F3F5F8]">
              Загрузка фотографий для табло
            </h3>
            <p className="text-[11px] text-[#8D97A5]">
              Автоматическая оптимизация до 1920px для Smart TV · Поддержка множественного выбора
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#101216] border border-[#262B33] rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setPhotoInputMode('file')}
              className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 ${
                photoInputMode === 'file'
                  ? 'bg-[#252A34] text-[#F3F5F8]'
                  : 'text-[#8F98A6] hover:text-[#D5DCE6]'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-[#C8A24A]" />
              <span>Файлы</span>
            </button>
            <button
              type="button"
              onClick={() => setPhotoInputMode('url')}
              className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 ${
                photoInputMode === 'url'
                  ? 'bg-[#252A34] text-[#F3F5F8]'
                  : 'text-[#8F98A6] hover:text-[#D5DCE6]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 text-[#C8A24A]" />
              <span>По ссылке</span>
            </button>
          </div>
        </div>

        {/* Category + Personnel Selection */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#A9B3C1] mb-1">
              Куда добавить фото
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPhotoTargetCategory('personnel')}
                className={`min-h-[42px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  photoTargetCategory === 'personnel'
                    ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                    : 'bg-[#181B22] border-[#2C323E] text-[#BCC5D1]'
                }`}
              >
                <Cake className="w-3.5 h-3.5" />
                <span>Именинник</span>
              </button>
              <button
                type="button"
                onClick={() => setPhotoTargetCategory('team')}
                className={`min-h-[42px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  photoTargetCategory === 'team'
                    ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                    : 'bg-[#181B22] border-[#2C323E] text-[#BCC5D1]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Коллектив</span>
              </button>
            </div>
          </div>

          {photoTargetCategory === 'personnel' && (
            <div>
              <label
                htmlFor="photo-person-select"
                className="block text-xs font-medium text-[#A9B3C1] mb-1"
              >
                Военнослужащий (из справочника)
              </label>
              <select
                id="photo-person-select"
                value={photoTargetPersonnelId}
                onChange={(e) => setPhotoTargetPersonnelId(e.target.value)}
                disabled={sortedPersonnel.length === 0}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
              >
                {sortedPersonnel.length === 0 ? (
                  <option value="">Справочник пуст</option>
                ) : (
                  sortedPersonnel.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPersonnelDisplay(p)}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div className={photoTargetCategory === 'team' ? 'md:col-span-2' : ''}>
            <label
              htmlFor="photo-caption"
              className="block text-xs font-medium text-[#A9B3C1] mb-1"
            >
              Подпись на табло (необязательно)
            </label>
            <input
              id="photo-caption"
              type="text"
              maxLength={160}
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              placeholder={
                photoTargetCategory === 'team'
                  ? 'Например: Построение подразделения'
                  : 'Например: Награждение'
              }
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
            />
          </div>
        </div>

        {photoInputMode === 'file' ? (
          <div>
            <input
              ref={multiFileInputRef}
              id="photo-multi-file"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/*"
              disabled={
                fileUploadBlockedInProd ||
                isUploadingPhotos ||
                (photoTargetCategory === 'personnel' && sortedPersonnel.length === 0)
              }
              onChange={(e) => void handleUploadFilesSelected(e.target.files)}
              className="sr-only"
            />
            <label
              htmlFor="photo-multi-file"
              className={`w-full min-h-[86px] px-4 py-3 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                fileUploadBlockedInProd ||
                isUploadingPhotos ||
                (photoTargetCategory === 'personnel' && sortedPersonnel.length === 0)
                  ? 'border-[#2A303A] bg-[#101216]/70 text-[#7A8494] cursor-not-allowed'
                  : 'border-[#38404E] bg-[#101216] text-[#DCE2EA] hover:border-[#C8A24A] cursor-pointer'
              }`}
            >
              <ImagePlus className="w-5 h-5 text-[#C8A24A]" />
              <span className="text-sm font-medium">
                {fileUploadBlockedInProd
                  ? 'Загрузка файлов недоступна без Cloudflare R2 — используйте режим «По ссылке»'
                  : uploadProgressText || 'Выбрать одну или несколько фотографий'}
              </span>
              <span className="text-xs text-[#7E8796]">
                {fileUploadBlockedInProd
                  ? 'Настройте переменные R2_* в Cloud Run для загрузки фото с устройства'
                  : 'JPEG, PNG, WebP, фото с iPhone (HEIC в совместимых браузерах) · сжатие до 1920px'}
              </span>
            </label>
          </div>
        ) : (
          <form onSubmit={handleAddPhotoByUrl} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              required
              value={photoUrlInput}
              onChange={(e) => setPhotoUrlInput(e.target.value)}
              placeholder="https://example.com/photo.jpg"
              className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
            />
            <button
              type="submit"
              disabled={isUploadingPhotos || !photoUrlInput.trim()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-50 text-[#111317] text-sm font-bold whitespace-nowrap"
            >
              Добавить по ссылке
            </button>
          </form>
        )}

        {photoError && (
          <p
            role="alert"
            className="px-3 py-2 rounded-lg bg-[#2A1719] border border-[#D94848]/50 text-xs text-[#FFC7C7]"
          >
            {photoError}
          </p>
        )}
      </div>

      {/* Hidden input for "Replace Photo" action */}
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/*"
        onChange={(e) => void handleReplacePhotoSelected(e.target.files)}
        className="sr-only"
      />

      {/* 3. Uploaded Photos Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-semibold text-[#D6DCE5]">
            Загруженные фотографии ({filteredPhotos.length})
          </h3>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#121418] border border-[#262B33] rounded-xl">
            {(
              [
                { key: 'all', label: 'Все' },
                { key: 'personnel', label: 'Именинники' },
                { key: 'team', label: 'Коллектив' },
              ] as { key: GalleryFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setGalleryFilter(tab.key)}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg ${
                  galleryFilter === tab.key
                    ? 'bg-[#252A34] text-[#F3F5F8]'
                    : 'text-[#8F98A6] hover:text-[#D5DCE6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredPhotos.length === 0 ? (
          <div className="rounded-xl bg-[#13161B] border border-dashed border-[#2B313C] p-6 text-center">
            <Camera className="w-6 h-6 text-[#7E8796] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#B7C0CE]">
              Фотографий в выбранной категории пока нет
            </p>
            <p className="text-xs text-[#7E8796] mt-1">
              Загрузите фотографии военнослужащих или общие снимки для блока «НАШ КОЛЛЕКТИВ».
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredPhotos.map((photo) => {
              const owner = photo.personnelId ? personnelMap.get(photo.personnelId) : undefined;
              const isLocalTemp =
                photo.url.startsWith('/api/photos/file/') ||
                photo.storageKey?.startsWith('local:photos/');
              const isR2 = Boolean(photo.storageKey?.startsWith('photos/'));
              const isEditingCap = editingCaptionPhotoId === photo.id;

              return (
                <div
                  key={photo.id}
                  className="rounded-xl bg-[#13161B] border border-[#262C36] overflow-hidden flex flex-col"
                >
                  <div className="relative h-40 bg-[#0E1014] overflow-hidden">
                    <img
                      src={photo.url}
                      alt={owner ? formatPersonnelDisplay(owner) : photo.caption || 'Фото'}
                      className="w-full h-full object-cover object-top"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#111317]/85 border border-white/10 text-[10px] font-semibold text-[#F6D373]">
                      {photo.category === 'personnel' ? 'Именинник' : 'Наш коллектив'}
                    </span>
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-[#111317]/85 border border-white/10 text-[10px] font-mono text-[#CBD3DF]">
                      {isR2 ? 'R2' : isLocalTemp ? 'Локально' : 'URL'}
                      {photo.sizeBytes ? ` · ${formatSizeKb(photo.sizeBytes)}` : ''}
                    </span>
                  </div>

                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#F3F5F8] truncate">
                        {owner ? formatPersonnelDisplay(owner) : 'Альбом «НАШ КОЛЛЕКТИВ»'}
                      </p>

                      {isEditingCap ? (
                        <form
                          onSubmit={(e) => void handleSaveCaption(e, photo)}
                          className="mt-1.5 flex items-center gap-1"
                        >
                          <input
                            type="text"
                            maxLength={160}
                            value={editCaptionValue}
                            onChange={(e) => setEditCaptionValue(e.target.value)}
                            placeholder="Подпись..."
                            className="flex-1 min-w-0 px-2 py-1 rounded bg-[#101216] border border-[#C8A24A] text-xs text-[#F3F5F8]"
                          />
                          <button
                            type="submit"
                            aria-label="Сохранить подпись"
                            className="p-1.5 rounded bg-[#C8A24A] text-[#111317]"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCaptionPhotoId(null)}
                            aria-label="Отмена"
                            className="p-1.5 rounded bg-[#1D2129] text-[#B8C1CE]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <p className="text-xs text-[#95A0AE] mt-0.5 line-clamp-2">
                          {photo.caption || 'Без подписи'}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[#222731] flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        disabled={isUploadingPhotos || fileUploadBlockedInProd}
                        title={
                          fileUploadBlockedInProd
                            ? 'Замена файлом недоступна без Cloudflare R2'
                            : undefined
                        }
                        onClick={() => {
                          setReplacingPhotoId(photo.id);
                          replaceFileInputRef.current?.click();
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[11px] font-medium text-[#D5DCE6] hover:border-[#C8A24A]/60 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3 text-[#C8A24A]" />
                        <span>Заменить</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCaptionPhotoId(photo.id);
                            setEditCaptionValue(photo.caption || '');
                          }}
                          aria-label="Изменить подпись"
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-[#F6D373] flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemovePhoto(photo)}
                          aria-label="Удалить фото"
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-red-300 hover:border-red-500/45 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
