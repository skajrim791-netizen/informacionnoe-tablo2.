import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  computeBackupSummary,
  formatBackupKindRu,
  formatBackupTimestampRu,
} from '../data/backupConfig';
import type {
  BackupPreviewResult,
  BoardBackupListItem,
  BoardBackupSummary,
  BoardState,
} from '../types/board';

interface StorageStatusPayload {
  ready: boolean;
  backend: 'file' | 'firestore';
  backupBackend?: 'file' | 'firestore';
  isCloudRun?: boolean;
  isCloudRunProd: boolean;
  isEphemeralStorage?: boolean;
  isSharedPreview?: boolean;
  r2Configured?: boolean;
  schemaVersion?: number;
  docSizeBytes?: number;
  maxDocBytes?: number | null;
  error: string | null;
}

interface BackupSectionProps {
  state: BoardState;
  storageError: string | null;
  onStateRestored: (nextState: BoardState) => void;
  onNotify: (message: string) => void;
}

interface PendingRestoreSource {
  label: string;
  backupId?: string;
  backupPayload?: unknown;
  preview: BackupPreviewResult;
}

const SUMMARY_ROWS: Array<{
  key: keyof Pick<
    BoardBackupSummary,
    | 'personnelCount'
    | 'birthdaysCount'
    | 'photosCount'
    | 'dutySchedulesCount'
    | 'dailySchedulesCount'
    | 'battalionEventsCount'
    | 'announcementsCount'
    | 'videosCount'
  >;
  label: string;
}> = [
  { key: 'personnelCount', label: 'Справочник личного состава' },
  { key: 'birthdaysCount', label: 'Указано дней рождения' },
  { key: 'photosCount', label: 'Фотографии в галерее' },
  { key: 'dutySchedulesCount', label: 'График нарядов (дней)' },
  { key: 'dailySchedulesCount', label: 'Распорядок дня (дней)' },
  { key: 'battalionEventsCount', label: 'Мероприятия «Сейчас в батальоне»' },
  { key: 'announcementsCount', label: 'Опубликованные объявления' },
  { key: 'videosCount', label: 'Видеоролики в плейлисте' },
];

export function BackupSection({
  state,
  storageError,
  onStateRestored,
  onNotify,
}: BackupSectionProps) {
  const [storageStatus, setStorageStatus] = useState<StorageStatusPayload | null>(null);
  const [backups, setBackups] = useState<BoardBackupListItem[]>([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [backupsError, setBackupsError] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreSource | null>(null);
  const [confirmOlderOverwrite, setConfirmOlderOverwrite] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentSummary = computeBackupSummary(state);

  const loadStorageStatus = useCallback(async () => {
    try {
      const statusRes = await fetch('/api/board/storage-status', { cache: 'no-store' });
      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as StorageStatusPayload;
        setStorageStatus(statusData);
      }
    } catch {
      // ignore transient status poll error
    }
  }, []);

  const loadBackupInfo = useCallback(async () => {
    setIsLoadingBackups(true);
    setBackupsError(null);
    try {
      const [statusRes, listRes] = await Promise.all([
        fetch('/api/board/storage-status', { cache: 'no-store' }),
        fetch('/api/board/backups', { cache: 'no-store' }),
      ]);

      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as StorageStatusPayload;
        setStorageStatus(statusData);
      }

      if (listRes.ok) {
        const listData = (await listRes.json()) as {
          backups?: BoardBackupListItem[];
        };
        setBackups(Array.isArray(listData.backups) ? listData.backups : []);
      } else {
        const err = (await listRes.json().catch(() => ({}))) as { error?: string };
        setBackupsError(err.error || 'Не удалось загрузить список резервных копий');
      }
    } catch {
      setBackupsError('Сервер временно недоступен для получения списка резервных копий');
    } finally {
      setIsLoadingBackups(false);
    }
  }, []);

  useEffect(() => {
    void loadBackupInfo();
  }, [loadBackupInfo]);

  useEffect(() => {
    if (!state.updatedAt) return;
    void loadStorageStatus();
  }, [loadStorageStatus, state.updatedAt]);

  const triggerJsonDownload = async (url: string, fallbackName: string) => {
    setIsExporting(true);
    setRestoreError(null);
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || `Ошибка экспорта (HTTP ${res.status})`);
      }

      const contentDisp = res.headers.get('content-disposition') || '';
      const filenameMatch = /filename="([^"]+)"/i.exec(contentDisp);
      const filename = filenameMatch?.[1] || fallbackName;

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      onNotify(`Резервная копия сохранена: ${filename}`);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Не удалось скачать резервную копию');
    } finally {
      setIsExporting(false);
    }
  };

  const requestPreview = async (params: {
    label: string;
    backupId?: string;
    backupPayload?: unknown;
  }) => {
    setIsPreviewing(true);
    setRestoreError(null);
    setConfirmOlderOverwrite(false);
    try {
      const res = await fetch('/api/board/backup/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          params.backupId
            ? { backupId: params.backupId }
            : { backup: params.backupPayload }
        ),
      });
      const payload = (await res.json().catch(() => ({}))) as BackupPreviewResult & {
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'Файл резервной копии не прошёл проверку целостности');
      }
      setPendingRestore({
        label: params.label,
        backupId: params.backupId,
        backupPayload: params.backupPayload,
        preview: payload,
      });
    } catch (err) {
      setPendingRestore(null);
      setRestoreError(err instanceof Error ? err.message : 'Ошибка проверки резервной копии');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreError(null);

    if (file.size > 2 * 1024 * 1024) {
      setRestoreError('Размер JSON-файла превышает допустимый лимит 2 МБ.');
      e.target.value = '';
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      await requestPreview({
        label: `Файл: ${file.name}`,
        backupPayload: parsed,
      });
    } catch (err) {
      setPendingRestore(null);
      setRestoreError(
        err instanceof Error && !err.message.includes('JSON')
          ? err.message
          : 'Файл не является корректным JSON документом резервной копии.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || isRestoring) return;
    if (pendingRestore.preview.requiresExplicitConfirmation && !confirmOlderOverwrite) {
      setRestoreError(
        'Установите флажок подтверждения перезаписи более старой или меньшей по объёму копией.'
      );
      return;
    }

    setIsRestoring(true);
    setRestoreError(null);
    try {
      const res = await fetch('/api/board/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(pendingRestore.backupId
            ? { backupId: pendingRestore.backupId }
            : { backup: pendingRestore.backupPayload }),
          confirmOlderOverwrite,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        preRestoreBackupId?: string;
        state?: BoardState;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.state) {
        throw new Error(payload.error || 'Не удалось выполнить восстановление');
      }

      onStateRestored(payload.state);
      setPendingRestore(null);
      setConfirmOlderOverwrite(false);
      await loadBackupInfo();
      onNotify('Данные успешно восстановлены (страховочная копия pre-restore сохранена)');
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Ошибка восстановления');
    } finally {
      setIsRestoring(false);
    }
  };

  const effectiveStorageError =
    storageError || (storageStatus && !storageStatus.ready ? storageStatus.error : null);

  return (
    <section
      id="section-backup"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#252A33]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4 text-[#C8A24A]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
              ЗАЩИТА ДАННЫХ И РЕЗЕРВНЫЕ КОПИИ
            </h2>
            <p className="text-xs text-[#8D97A5]">
              БД:{' '}
              {storageStatus?.backend === 'firestore'
                ? 'Firestore (постоянная облачная БД)'
                : 'Временное файловое хранилище (.data/board-state.json)'}{' '}
              · Медиа R2: {storageStatus?.r2Configured ? 'подключён' : 'не настроен'}
              {typeof storageStatus?.docSizeBytes === 'number' && storageStatus.docSizeBytes > 0
                ? storageStatus.maxDocBytes
                  ? ` · Документ: ${Math.round(storageStatus.docSizeBytes / 1024)} / ${Math.round(
                      storageStatus.maxDocBytes / 1024
                    )} КБ`
                  : ` · Состояние: ${Math.round(storageStatus.docSizeBytes / 1024)} КБ`
                : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isExporting || Boolean(effectiveStorageError)}
          onClick={() =>
            void triggerJsonDownload('/api/board/backup/export', 'board-backup.json')
          }
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 text-[#111317] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>{isExporting ? 'Подготовка...' : 'Скачать JSON-копию'}</span>
        </button>
      </div>

      {/* Ephemeral File Storage / Large Document Notice */}
      {storageStatus?.isEphemeralStorage && !effectiveStorageError && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-[#231B12] border border-[#C8A24A]/55 flex items-start gap-2.5 text-xs text-[#F2D99B]"
        >
          <AlertTriangle className="w-4 h-4 text-[#C8A24A] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#F7E3AE]">
              Используется временное локальное хранилище (.data/board-state.json)
            </p>
            <p>
              В режиме Preview или при отсутствии Firestore в Cloud Run локальный диск может
              очиститься при пересборке или повторной публикации. Перед обновлением скачивайте
              JSON-копию или подключите постоянное хранилище Firestore и Cloudflare R2.
            </p>
          </div>
        </div>
      )}

      {storageStatus?.backend === 'firestore' &&
        typeof storageStatus.docSizeBytes === 'number' &&
        storageStatus.docSizeBytes > 750_000 && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-[#231B12] border border-[#C8A24A]/65 flex items-start gap-2.5 text-xs text-[#F2D99B]"
          >
            <AlertTriangle className="w-4 h-4 text-[#C8A24A] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-[#F7E3AE]">
                Размер документа Firestore приближается к лимиту 1 МБ
              </p>
              <p>
                Сейчас занято {Math.round(storageStatus.docSizeBytes / 1024)} КБ из 1024 КБ.
                Удалите неактуальные объявления или старые записи, чтобы сохранение оставалось
                доступным.
              </p>
            </div>
          </div>
        )}

      {/* Storage Blocked / Error Alert */}
      {effectiveStorageError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#2A1719] border border-[#D94848]/70 flex items-start gap-2.5 text-xs text-[#FFD6D6]"
        >
          <AlertTriangle className="w-4 h-4 text-[#EF5350] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-[#FFE8E8]">
              Запись временно заблокирована для защиты данных (HTTP 503)
            </p>
            <p>{effectiveStorageError}</p>
          </div>
        </div>
      )}

      {/* Current Saved Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-xl bg-[#13161B] border border-[#262C36]">
          <p className="text-[11px] text-[#8D97A5]">Личный состав</p>
          <p className="text-base font-bold text-[#F3F5F8] font-mono tabular-nums mt-0.5">
            {currentSummary.personnelCount} чел.
          </p>
          <p className="text-[11px] text-[#C8A24A]">
            Дней рождения: {currentSummary.birthdaysCount}
          </p>
        </div>
        <div className="p-3 rounded-xl bg-[#13161B] border border-[#262C36]">
          <p className="text-[11px] text-[#8D97A5]">Фотогалерея</p>
          <p className="text-base font-bold text-[#F3F5F8] font-mono tabular-nums mt-0.5">
            {currentSummary.photosCount} фото
          </p>
          <p className="text-[11px] text-[#8D97A5]">Ссылки и R2 сохраняются</p>
        </div>
        <div className="p-3 rounded-xl bg-[#13161B] border border-[#262C36]">
          <p className="text-[11px] text-[#8D97A5]">Расписания и события</p>
          <p className="text-base font-bold text-[#F3F5F8] font-mono tabular-nums mt-0.5">
            {currentSummary.dutySchedulesCount} / {currentSummary.dailySchedulesCount} /{' '}
            {currentSummary.battalionEventsCount}
          </p>
          <p className="text-[11px] text-[#8D97A5]">Наряды / День / Батальон</p>
        </div>
        <div className="p-3 rounded-xl bg-[#13161B] border border-[#262C36]">
          <p className="text-[11px] text-[#8D97A5]">Последнее изменение</p>
          <p className="text-xs font-semibold text-[#F3F5F8] mt-1">
            {formatBackupTimestampRu(currentSummary.updatedAt)}
          </p>
          <p className="text-[11px] text-[#7C9070] inline-flex items-center gap-1 mt-0.5">
            <ShieldCheck className="w-3 h-3" />
            <span>SHA-256 контроль</span>
          </p>
        </div>
      </div>

      {/* Upload & Restore from JSON file */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-[#13161B] border border-[#262C36] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <FileJson className="w-4 h-4 text-[#C8A24A]" />
            <h3 className="text-sm font-semibold text-[#F3F5F8]">
              Восстановление из JSON-файла
            </h3>
          </div>
          <p className="text-xs text-[#9AA4B2] leading-relaxed">
            Перед применением сервер проверит структуру, версию схемы, контрольную сумму
            SHA-256, покажет таблицу «Было / Станет» и создаст страховочную копию{' '}
            <code>pre-restore</code>. Объекты в Cloudflare R2 при восстановлении не удаляются.
          </p>

          <input
            ref={fileInputRef}
            id="backup-upload-json"
            type="file"
            accept=".json,application/json"
            disabled={isPreviewing || isRestoring || Boolean(effectiveStorageError)}
            onChange={(e) => void handleFileSelected(e)}
            className="sr-only"
          />
          <label
            htmlFor="backup-upload-json"
            className={`w-full min-h-[82px] px-4 py-3 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1 text-center transition-colors ${
              isPreviewing || isRestoring || Boolean(effectiveStorageError)
                ? 'border-[#2A303A] bg-[#101216]/70 text-[#7A8494] cursor-not-allowed'
                : 'border-[#38404E] bg-[#101216] text-[#DCE2EA] hover:border-[#C8A24A] cursor-pointer'
            }`}
          >
            <Upload className="w-5 h-5 text-[#C8A24A]" />
            <span className="text-xs sm:text-sm font-semibold">
              {isPreviewing ? 'Проверка файла...' : 'Выбрать файл board-backup-*.json'}
            </span>
            <span className="text-[11px] text-[#7E8796]">
              Только предпросмотр без мгновенной перезаписи
            </span>
          </label>
        </div>

        {/* Automatic Server Backups List */}
        <div className="lg:col-span-7 bg-[#13161B] border border-[#262C36] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-[#C8A24A] shrink-0" />
              <h3 className="text-sm font-semibold text-[#F3F5F8] truncate">
                Автоматические копии на сервере ({backups.length})
              </h3>
            </div>
            <button
              type="button"
              disabled={isLoadingBackups}
              onClick={() => void loadBackupInfo()}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1A1E25] border border-[#2E343F] text-xs font-medium text-[#D5DCE6] hover:border-[#C8A24A]/60 inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#C8A24A] ${isLoadingBackups ? 'animate-spin' : ''}`}
              />
              <span>Обновить</span>
            </button>
          </div>

          {backupsError && (
            <p className="text-xs text-red-300 bg-[#2A1719] border border-[#D94848]/40 rounded-lg px-3 py-2">
              {backupsError}
            </p>
          )}

          {backups.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#858F9E] bg-[#101216] border border-[#232832] rounded-lg">
              Автоматические копии появятся после сохранения первых изменений или сброса.
            </div>
          ) : (
            <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
              {backups.map((item) => (
                <div
                  key={item.backupId}
                  className="p-2.5 rounded-lg bg-[#101216] border border-[#262C36] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.kind === 'daily'
                            ? 'bg-[#C8A24A]/15 border border-[#C8A24A]/45 text-[#F6D373]'
                            : 'bg-[#252A34] border border-[#3B4252] text-[#D7E0EC]'
                        }`}
                      >
                        {formatBackupKindRu(item.kind)}
                      </span>
                      <span className="font-mono text-[11px] text-[#9AA4B2]">
                        {formatBackupTimestampRu(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8D97A5] mt-1 font-mono truncate">
                      Л/с: {item.summary.personnelCount} · Фото: {item.summary.photosCount} ·
                      Наряды: {item.summary.dutySchedulesCount} · ДР: {item.summary.birthdaysCount}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() =>
                        void triggerJsonDownload(
                          `/api/board/backups/${encodeURIComponent(item.backupId)}/export`,
                          `${item.backupId}.json`
                        )
                      }
                      aria-label={`Скачать копию ${item.backupId}`}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1A1E25] border border-[#2E3440] text-[11px] font-medium text-[#CBD3DF] hover:border-[#C8A24A]/60 inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPreviewing || isRestoring}
                      onClick={() =>
                        void requestPreview({
                          label: `${formatBackupKindRu(item.kind)} (${formatBackupTimestampRu(
                            item.createdAt
                          )})`,
                          backupId: item.backupId,
                        })
                      }
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#242A34] border border-[#394252] hover:border-[#C8A24A] text-[11px] font-semibold text-[#F3F5F8] inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#C8A24A]" />
                      <span>Проверить</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {restoreError && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-xl bg-[#2A1719] border border-[#D94848]/60 text-xs text-[#FFD2D2] flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-[#EF5350] shrink-0" />
          <span>{restoreError}</span>
        </div>
      )}

      {/* Dry-run Preview & Confirmation Dialog ("Было / Станет") */}
      {pendingRestore && (
        <div className="p-4 rounded-xl bg-[#111419] border border-[#C8A24A]/70 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#252A34]">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#95B486] font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Проверка структуры и контрольной суммы SHA-256 пройдена</span>
              </div>
              <h4 className="text-sm font-bold text-[#F3F5F8] truncate">
                Предпросмотр восстановления: {pendingRestore.label}
              </h4>
              <p className="text-[11px] text-[#8D97A5]">
                Создана: {formatBackupTimestampRu(pendingRestore.preview.createdAt)} · Версия схемы:{' '}
                {pendingRestore.preview.schemaVersion}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingRestore(null);
                setConfirmOlderOverwrite(false);
              }}
              aria-label="Закрыть предпросмотр"
              className="min-h-[34px] min-w-[34px] rounded-lg bg-[#1A1E25] text-[#9AA4B2] hover:text-[#F3F5F8] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#262C36] text-[#8D97A5] text-left">
                  <th className="py-1.5 pr-3 font-medium">Раздел</th>
                  <th className="py-1.5 px-3 font-medium">Было (сейчас)</th>
                  <th className="py-1.5 pl-3 font-medium">Станет (из копии)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#20252E]">
                {SUMMARY_ROWS.map((row) => {
                  const beforeVal = pendingRestore.preview.before[row.key];
                  const afterVal = pendingRestore.preview.after[row.key];
                  const changed = beforeVal !== afterVal;
                  const decreased = afterVal < beforeVal;
                  return (
                    <tr key={row.key}>
                      <td className="py-1.5 pr-3 text-[#DCE2EA]">{row.label}</td>
                      <td className="py-1.5 px-3 font-mono tabular-nums text-[#9AA4B2]">
                        {beforeVal}
                      </td>
                      <td
                        className={`py-1.5 pl-3 font-mono tabular-nums font-semibold ${
                          decreased
                            ? 'text-[#FF9E9E]'
                            : changed
                              ? 'text-[#F6D373]'
                              : 'text-[#95B486]'
                        }`}
                      >
                        {afterVal}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pendingRestore.preview.warnings.length > 0 && (
            <div className="p-3 rounded-lg bg-[#241C12] border border-[#C8A24A]/55 space-y-1.5 text-xs text-[#F2D99B]">
              <p className="font-semibold text-[#F7E3AE] flex items-center gap-1.5">
                <Archive className="w-4 h-4 text-[#C8A24A]" />
                <span>Предупреждение перед перезаписью</span>
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                {pendingRestore.preview.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {pendingRestore.preview.requiresExplicitConfirmation && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#2A1719] border border-[#D94848]/55 cursor-pointer text-xs text-[#FFD8D8]">
              <input
                type="checkbox"
                checked={confirmOlderOverwrite}
                onChange={(e) => setConfirmOlderOverwrite(e.target.checked)}
                className="mt-0.5 accent-[#C8A24A]"
              />
              <span>
                Я подтверждаю перезапись текущего состояния базы этой резервной копией (перед
                применением сервер автоматически сохранит текущую базу в{' '}
                <code>pre-restore</code>).
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingRestore(null);
                setConfirmOlderOverwrite(false);
              }}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#1A1E25] border border-[#2E343F] text-xs sm:text-sm font-medium text-[#CBD3DF]"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={
                isRestoring ||
                (pendingRestore.preview.requiresExplicitConfirmation && !confirmOlderOverwrite)
              }
              onClick={() => void handleConfirmRestore()}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 text-[#111317] text-xs sm:text-sm font-bold inline-flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isRestoring ? 'Восстановление...' : 'Восстановить данные'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
