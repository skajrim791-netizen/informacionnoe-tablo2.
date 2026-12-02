import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Cake,
  CalendarClock,
  CalendarRange,
  Check,
  Database,
  ExternalLink,
  EyeOff,
  Film,
  Info,
  LayoutGrid,
  Link2,
  Monitor,
  Newspaper,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  MAX_RSS_NEWS_ITEMS,
  RSS_CATEGORIES_ORDER,
  RSS_CATEGORY_META,
  getRssItemCategory,
  getRssItemSourceName,
} from '../data/rssConfig';
import {
  BoardState,
  DailyScheduleItem,
  DisplayMode,
  DutyGroupKey,
  DutySlotAssignment,
  PhotoCategory,
  Priority,
  RssNewsCategory,
} from '../types/board';
import { PRIORITY_CONFIG, formatRssDateTime, formatShortTime } from '../utils/formatters';
import { BackupSection } from './BackupSection';
import { BattalionEventsSection } from './BattalionEventsSection';
import { BirthdaysAndPhotosSection } from './BirthdaysAndPhotosSection';
import { DailyScheduleSection } from './DailyScheduleSection';
import { DutyRosterSection } from './DutyRosterSection';
import { TacticalLogo } from './TacticalLogo';

interface VideoUploadMeta {
  storageKey?: string;
  sizeBytes?: number;
  mimeType?: string;
}

interface AdminPanelProps {
  state: BoardState;
  storageError: string | null;
  onStateRestored: (nextState: BoardState) => void;
  onAddAnnouncement: (
    message: string,
    priority: Priority,
    title?: string,
    department?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateAnnouncement: (
    id: string,
    message: string,
    priority: Priority,
    title?: string,
    department?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteAnnouncement: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onSetDisplayMode: (mode: DisplayMode) => Promise<{ ok: boolean; error?: string }>;
  onAddVideo: (
    url: string,
    title?: string,
    meta?: VideoUploadMeta
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteVideo: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onSelectVideo: (index: number) => Promise<{ ok: boolean; error?: string }>;
  onSetTickerText: (text: string) => Promise<{ ok: boolean; error?: string }>;
  onResetDefaults: () => Promise<{ ok: boolean; error?: string }>;
  onAddPersonnel: (input: {
    rank: string;
    lastName: string;
    firstName: string;
    middleName: string;
    birthMonthDay?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdatePersonnel: (
    id: string,
    input: {
      rank: string;
      lastName: string;
      firstName: string;
      middleName: string;
      birthMonthDay?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdatePersonnelBirthday: (
    id: string,
    birthMonthDay: string | null
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeletePersonnel: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveDutyGroup: (
    date: string,
    groupKey: DutyGroupKey,
    assignments: DutySlotAssignment[]
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDutyGroup: (
    date: string,
    groupKey: DutyGroupKey
  ) => Promise<{ ok: boolean; error?: string }>;
  onDismissRssNews: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onRefreshRssNews: () => Promise<{
    ok: boolean;
    addedCount?: number;
    warning?: string;
    error?: string;
  }>;
  onSaveDailySchedule: (
    date: string,
    items: DailyScheduleItem[]
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearDailySchedule: (date: string) => Promise<{ ok: boolean; error?: string }>;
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
  onAddBattalionEvent: (input: {
    title: string;
    startDate: string;
    endDate: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateBattalionEvent: (
    id: string,
    input: {
      title: string;
      startDate: string;
      endDate: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteBattalionEvent: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenTv: () => void;
}

type MobileTab = 'compose' | 'list' | 'schedule' | 'events' | 'birthdays' | 'duty' | 'video' | 'backup';
type PriorityFilter = 'all' | Priority;

export function AdminPanel({
  state,
  storageError,
  onStateRestored,
  onAddAnnouncement,
  onUpdateAnnouncement,
  onDeleteAnnouncement,
  onSetDisplayMode,
  onAddVideo,
  onDeleteVideo,
  onSelectVideo,
  onSetTickerText,
  onResetDefaults,
  onAddPersonnel,
  onUpdatePersonnel,
  onUpdatePersonnelBirthday,
  onDeletePersonnel,
  onSaveDutyGroup,
  onDeleteDutyGroup,
  onDismissRssNews,
  onRefreshRssNews,
  onSaveDailySchedule,
  onClearDailySchedule,
  onAddPhotos,
  onUpdatePhoto,
  onDeletePhoto,
  onAddBattalionEvent,
  onUpdateBattalionEvent,
  onDeleteBattalionEvent,
  onOpenTv,
}: AdminPanelProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>('compose');
  const [filter, setFilter] = useState<PriorityFilter>('all');

  // Announcement composer state
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [justPublished, setJustPublished] = useState(false);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);

  // Inline edit announcement state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [editPriority, setEditPriority] = useState<Priority>('normal');
  const editMessageRef = useRef<HTMLTextAreaElement | null>(null);

  // Video playlist form state
  const [videoInputMode, setVideoInputMode] = useState<'upload' | 'url'>('upload');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [uploadProgressPct, setUploadProgressPct] = useState(0);
  const [uploadLoadedBytes, setUploadLoadedBytes] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [r2Status, setR2Status] = useState<{ enabled: boolean; maxSizeBytes: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadXhrRef = useRef<XMLHttpRequest | null>(null);

  // Ticker editor state
  const [tickerDraft, setTickerDraft] = useState(state.tickerText);
  const [isRefreshingRss, setIsRefreshingRss] = useState(false);
  const [rssCategoryFilter, setRssCategoryFilter] = useState<'all' | RssNewsCategory>('all');

  // Reset confirmation modal state
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Global action toast feedback
  const [toast, setToast] = useState<{ text: string; variant: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [storageStatus, setStorageStatus] = useState<{
    ready: boolean;
    backend: 'file' | 'firestore';
    isCloudRun?: boolean;
    isEphemeralStorage?: boolean;
    isSharedPreview?: boolean;
    docSizeBytes?: number;
  } | null>(null);

  const showToast = useCallback((text: string, variant: 'success' | 'error' = 'success') => {
    setToast({ text, variant });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      activeUploadXhrRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/videos/upload-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled?: boolean; maxSizeBytes?: number } | null) => {
        if (!cancelled && data && typeof data.enabled === 'boolean') {
          setR2Status({
            enabled: data.enabled,
            maxSizeBytes: typeof data.maxSizeBytes === 'number' ? data.maxSizeBytes : 500 * 1024 * 1024,
          });
        }
      })
      .catch(() => {
        // Ignore status check error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/board/storage-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ready?: boolean;
            backend?: 'file' | 'firestore';
            isCloudRun?: boolean;
            isEphemeralStorage?: boolean;
            isSharedPreview?: boolean;
            docSizeBytes?: number;
          } | null
        ) => {
          if (!cancelled && data && typeof data.backend === 'string') {
            setStorageStatus({
              ready: Boolean(data.ready),
              backend: data.backend,
              isCloudRun: Boolean(data.isCloudRun),
              isEphemeralStorage: Boolean(data.isEphemeralStorage),
              isSharedPreview: Boolean(data.isSharedPreview),
              docSizeBytes: typeof data.docSizeBytes === 'number' ? data.docSizeBytes : 0,
            });
          }
        }
      )
      .catch(() => {
        // ignore transient status poll error
      });
    return () => {
      cancelled = true;
    };
  }, [state.updatedAt]);

  useEffect(() => {
    setTickerDraft(state.tickerText);
  }, [state.tickerText]);

  // Auto-grow composer textarea
  useEffect(() => {
    const el = messageRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.max(120, Math.min(340, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [message, mobileTab]);

  // Auto-grow inline edit textarea
  useEffect(() => {
    const el = editMessageRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.max(96, Math.min(280, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [editMessage, editingId]);

  const switchMobileTab = (tab: MobileTab) => {
    setMobileTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    const res = await onAddAnnouncement(message, priority, title, department);
    if (!res.ok) {
      showToast(res.error || 'Не удалось опубликовать объявление', 'error');
      return;
    }
    setMessage('');
    setTitle('');
    setJustPublished(true);
    showToast('Объявление опубликовано на табло');
    window.setTimeout(() => setJustPublished(false), 2400);
  };

  const startEditing = (id: string) => {
    const item = state.announcements.find((a) => a.id === id);
    if (!item) return;
    setEditingId(item.id);
    setEditTitle(item.title || '');
    setEditDepartment(item.department || '');
    setEditMessage(item.message);
    setEditPriority(item.priority);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditTitle('');
    setEditDepartment('');
    setEditMessage('');
  };

  const handleSaveEdit = async (e: FormEvent, id: string) => {
    e.preventDefault();
    if (!editMessage.trim()) return;
    const res = await onUpdateAnnouncement(id, editMessage, editPriority, editTitle, editDepartment);
    if (!res.ok) {
      showToast(res.error || 'Не удалось сохранить изменения', 'error');
      return;
    }
    setEditingId(null);
    showToast('Изменения сохранены');
  };

  const handleDeleteAnnouncement = async (id: string) => {
    const res = await onDeleteAnnouncement(id);
    if (!res.ok) {
      showToast(res.error || 'Не удалось удалить объявление', 'error');
      return;
    }
    if (editingId === id) {
      cancelEditing();
    }
    showToast('Объявление удалено');
  };

  const handleModeChange = async (mode: DisplayMode) => {
    const res = await onSetDisplayMode(mode);
    if (!res.ok) {
      showToast(res.error || 'Не удалось переключить режим табло', 'error');
      return;
    }
    showToast(
      mode === 'video' ? 'Включён видеорежим на табло' : 'Включён показ объявлений'
    );
  };

  const handleAddVideo = async (e: FormEvent) => {
    e.preventDefault();
    if (!videoUrl.trim()) return;
    const res = await onAddVideo(videoUrl, videoTitle);
    if (!res.ok) {
      showToast(res.error || 'Не удалось добавить видео', 'error');
      return;
    }
    setVideoUrl('');
    setVideoTitle('');
    showToast('Видео добавлено в плейлист');
  };

  const formatFileSizeMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;

  const handleFileSelected = (file: File | null) => {
    setUploadError(null);
    setSelectedFile(file);
    if (file && !uploadTitle.trim()) {
      const stripped = file.name.replace(/\.[^/.]+$/, '').trim();
      if (stripped) {
        setUploadTitle(stripped);
      }
    }
  };

  const handleCancelUpload = () => {
    activeUploadXhrRef.current?.abort();
    activeUploadXhrRef.current = null;
    setIsUploadingVideo(false);
    setUploadProgressPct(0);
    setUploadLoadedBytes(0);
  };

  const handleUploadVideoFile = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile || isUploadingVideo) return;

    const maxBytes = r2Status?.maxSizeBytes ?? 500 * 1024 * 1024;
    if (selectedFile.size <= 0) {
      setUploadError('Выбран пустой файл.');
      return;
    }
    if (selectedFile.size > maxBytes) {
      setUploadError(`Файл больше ${Math.round(maxBytes / (1024 * 1024))} МБ.`);
      return;
    }

    setUploadError(null);
    setIsUploadingVideo(true);
    setUploadProgressPct(0);
    setUploadLoadedBytes(0);

    try {
      const presignRes = await fetch('/api/videos/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: selectedFile.name,
          contentType: selectedFile.type || '',
          sizeBytes: selectedFile.size,
        }),
      });

      const presignPayload = (await presignRes.json().catch(() => ({}))) as {
        uploadUrl?: string;
        publicUrl?: string;
        storageKey?: string;
        contentType?: string;
        error?: string;
      };

      if (!presignRes.ok || !presignPayload.uploadUrl || !presignPayload.publicUrl || !presignPayload.storageKey) {
        throw new Error(presignPayload.error || 'Сервер не выдал ссылку для загрузки.');
      }

      const contentType = presignPayload.contentType || selectedFile.type || 'video/mp4';

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        activeUploadXhrRef.current = xhr;

        xhr.open('PUT', presignPayload.uploadUrl!, true);
        xhr.setRequestHeader('Content-Type', contentType);

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            setUploadLoadedBytes(ev.loaded);
            setUploadProgressPct(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
          }
        };

        xhr.onload = () => {
          activeUploadXhrRef.current = null;
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Ошибка загрузки в хранилище R2 (HTTP ${xhr.status}).`));
          }
        };

        xhr.onerror = () => {
          activeUploadXhrRef.current = null;
          reject(new Error('Сетевая ошибка при передаче файла в R2 (проверьте интернет или CORS бакета).'));
        };

        xhr.onabort = () => {
          activeUploadXhrRef.current = null;
          reject(new Error('UPLOAD_ABORTED'));
        };

        xhr.send(selectedFile);
      });

      const cleanTitle =
        uploadTitle.trim() || selectedFile.name.replace(/\.[^/.]+$/, '').trim() || 'Видеоролик';

      const addRes = await onAddVideo(presignPayload.publicUrl, cleanTitle, {
        storageKey: presignPayload.storageKey,
        sizeBytes: selectedFile.size,
        mimeType: contentType,
      });

      if (!addRes.ok) {
        throw new Error(
          addRes.error || 'Файл загружен в R2, но сервер не смог сохранить запись в базе.'
        );
      }

      setSelectedFile(null);
      setUploadTitle('');
      setUploadProgressPct(0);
      setUploadLoadedBytes(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      showToast('Видео загружено и добавлено в плейлист');
    } catch (err) {
      if (err instanceof Error && err.message === 'UPLOAD_ABORTED') {
        showToast('Загрузка отменена');
      } else {
        setUploadError(err instanceof Error ? err.message : 'Не удалось загрузить видео');
      }
    } finally {
      setIsUploadingVideo(false);
    }
  };

  const handleSelectVideo = async (index: number, titleText: string) => {
    const selectRes = await onSelectVideo(index);
    if (!selectRes.ok) {
      showToast(selectRes.error || 'Не удалось выбрать видео', 'error');
      return;
    }
    const modeRes = await onSetDisplayMode('video');
    if (!modeRes.ok) {
      showToast(modeRes.error || 'Не удалось переключить режим табло', 'error');
      return;
    }
    showToast(`В эфире: ${titleText}`);
  };

  const handleDeleteVideo = async (id: string) => {
    const res = await onDeleteVideo(id);
    if (!res.ok) {
      showToast(res.error || 'Не удалось удалить видео', 'error');
      return;
    }
    showToast('Видео удалено из плейлиста');
  };

  const handleSaveTicker = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = tickerDraft.trim();
    const res = await onSetTickerText(cleaned);
    if (!res.ok) {
      showToast(res.error || 'Не удалось обновить бегущую строку', 'error');
      return;
    }
    showToast(cleaned ? 'Бегущая строка обновлена' : 'Бегущая строка очищена');
  };

  const handleResetDefaults = () => {
    setShowResetConfirm(true);
  };

  const handleConfirmResetDefaults = async () => {
    if (isResetting) return;
    setIsResetting(true);
    cancelEditing();
    const res = await onResetDefaults();
    setIsResetting(false);
    setShowResetConfirm(false);
    if (!res.ok) {
      showToast(res.error || 'Не удалось сбросить пример', 'error');
      return;
    }
    showToast('Демонстрационные данные восстановлены (копия pre-reset сохранена)');
  };

  const filteredAnnouncements = state.announcements
    .filter((item) => (filter === 'all' ? true : item.priority === filter))
    .sort((a, b) => {
      const weightDiff =
        PRIORITY_CONFIG[b.priority].weight - PRIORITY_CONFIG[a.priority].weight;
      if (weightDiff !== 0) return weightDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const urgentCount = state.announcements.filter((a) => a.priority === 'urgent').length;
  const importantCount = state.announcements.filter((a) => a.priority === 'important').length;

  const adminPriorityMeta: Record<
    Priority,
    {
      shortLabel: string;
      cardClass: string;
      headerStripClass: string;
      badgeClass: string;
      titleClass: string;
      icon: typeof Info;
    }
  > = {
    normal: {
      shortLabel: 'ОБЫЧНОЕ',
      cardClass: 'bg-[#16191F] border border-[#2A303A]',
      headerStripClass: 'bg-[#1B1F27]/60 border-b border-[#252A34]',
      badgeClass: 'bg-[#222730] border border-[#343C4A] text-[#A4AEBC]',
      titleClass: 'text-[#ECEFF4]',
      icon: Info,
    },
    important: {
      shortLabel: 'ВАЖНО',
      cardClass: 'bg-[#201B12] border border-[#C8A24A]/70',
      headerStripClass: 'bg-[#C8A24A]/[0.09] border-b border-[#C8A24A]/30',
      badgeClass: 'bg-[#C8A24A]/20 border border-[#C8A24A]/65 text-[#F6D373]',
      titleClass: 'text-[#FFF7E2]',
      icon: AlertTriangle,
    },
    urgent: {
      shortLabel: 'СРОЧНО',
      cardClass: 'bg-[#231417] border-[1.5px] border-[#D94848]/80',
      headerStripClass: 'bg-[#D94848]/[0.14] border-b border-[#D94848]/35',
      badgeClass: 'bg-[#C63636] border border-[#EF5350]/60 text-[#FFF6F6]',
      titleClass: 'text-[#FFFFFF]',
      icon: AlertOctagon,
    },
  };

  const priorityOptions: {
    value: Priority;
    label: string;
    activeClass: string;
    barClass: string;
    idleIconClass: string;
    icon: typeof Info;
  }[] = [
    {
      value: 'normal',
      label: 'Обычное',
      activeClass: 'bg-[#222730] border-[#6E7A8A] text-[#F2F4F8]',
      barClass: 'bg-[#8E99A8]',
      idleIconClass: 'text-[#8B95A3]',
      icon: Info,
    },
    {
      value: 'important',
      label: 'Важное',
      activeClass: 'bg-[#292112] border-[#C8A24A] text-[#F7D77E]',
      barClass: 'bg-[#C8A24A]',
      idleIconClass: 'text-[#C8A24A]/75',
      icon: AlertTriangle,
    },
    {
      value: 'urgent',
      label: 'Срочное',
      activeClass: 'bg-[#2C1518] border-[#D94848] text-[#FFD9D9]',
      barClass: 'bg-[#D94848]',
      idleIconClass: 'text-[#D94848]/80',
      icon: AlertOctagon,
    },
  ];

  const composerSection = (
    <section
      id="section-compose"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0"
    >
      <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#252A33]">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
          НОВОЕ ОБЪЯВЛЕНИЕ
        </h2>
        <span className="text-xs text-[#8D97A5] whitespace-nowrap">
          На экран сразу
        </span>
      </div>

      <form onSubmit={handlePublish} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label
              htmlFor="ann-title"
              className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
            >
              Заголовок (необязательно)
            </label>
            <input
              id="ann-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Совещание в 14:00"
              className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A] transition-colors"
            />
          </div>
          <div className="min-w-0">
            <label
              htmlFor="ann-dept"
              className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
            >
              Подразделение / источник
            </label>
            <input
              id="ann-dept"
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Оперативный дежурный"
              className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A] transition-colors"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="ann-message"
              className="block text-xs font-medium text-[#A9B3C1]"
            >
              Текст объявления
            </label>
            {message.length > 0 && (
              <span className="font-mono tabular-nums text-[11px] text-[#7D8796]">
                {message.length} симв.
              </span>
            )}
          </div>
          <textarea
            ref={messageRef}
            id="ann-message"
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Введите текст объявления для вывода на информационное табло..."
            className="w-full min-h-[120px] px-3.5 py-3 text-base sm:text-sm leading-relaxed bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A] resize-none overflow-y-auto transition-colors"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-[#A9B3C1] mb-2">
            Приоритет объявления
          </span>
          <div className="grid grid-cols-3 gap-2">
            {priorityOptions.map((opt) => {
              const Icon = opt.icon;
              const isSelected = priority === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPriority(opt.value)}
                  aria-pressed={isSelected}
                  className={`relative overflow-hidden min-h-[62px] px-2 py-2.5 rounded-xl border text-center flex flex-col items-center justify-center gap-1 transition-all active:scale-[0.97] ${
                    isSelected
                      ? opt.activeClass
                      : 'bg-[#13161B] border-[#292E38] text-[#98A2B0] hover:bg-[#1C2027] hover:text-[#E5EAF0]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isSelected ? '' : opt.idleIconClass
                    }`}
                  />
                  <span className="text-xs sm:text-sm font-semibold leading-tight">
                    {opt.label}
                  </span>
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0 left-3 right-3 h-0.5 rounded-full ${opt.barClass}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={!message.trim()}
          className="w-full min-h-[54px] px-5 py-3.5 rounded-xl bg-[#C8A24A] hover:bg-[#D5B25E] active:scale-[0.985] disabled:opacity-45 disabled:pointer-events-none text-[#111317] font-bold text-base sm:text-sm flex items-center justify-center gap-2.5 transition-all"
        >
          {justPublished ? (
            <>
              <Check className="w-5 h-5" />
              <span>Опубликовано на табло</span>
            </>
          ) : (
            <>
              <Send className="w-5 h-5" />
              <span>Опубликовать объявление</span>
            </>
          )}
        </button>

        {justPublished && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#1F2920] border border-[#7C9070]/50 text-xs sm:text-sm text-[#D7E6D2]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Check className="w-4 h-4 text-[#95B486] shrink-0" />
              <span className="truncate">Сообщение добавлено в эфир</span>
            </div>
            <button
              type="button"
              onClick={() => switchMobileTab('list')}
              className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-[#C8A24A] whitespace-nowrap shrink-0 py-1"
            >
              <span>К списку</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </form>
    </section>
  );

  const listSection = (
    <section
      id="section-list"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 flex flex-col min-w-0"
    >
      <div className="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-[#252A33]">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
            ОПУБЛИКОВАННЫЕ ОБЪЯВЛЕНИЯ
          </h2>
          <p className="text-xs text-[#8D97A5] mt-0.5 tabular-nums">
            Всего: {state.announcements.length} · Срочных: {urgentCount} · Важных:{' '}
            {importantCount}
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#14171C] border border-[#2B313B] text-[#A8B1BE] rounded-lg hover:text-[#EEF1F4] hover:bg-[#1E222A] active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Сбросить пример</span>
          <span className="sm:hidden">Сброс</span>
        </button>
      </div>

      {/* Priority Filter Tabs - strictly fits narrow mobile width with zero overflow */}
      <div className="grid grid-cols-4 gap-1 p-1 bg-[#121418] border border-[#262B33] rounded-xl mb-4">
        {(
          [
            { key: 'all', label: 'Все' },
            { key: 'urgent', label: 'Срочные' },
            { key: 'important', label: 'Важные' },
            { key: 'normal', label: 'Обычные' },
          ] as { key: PriorityFilter; label: string }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`min-h-[42px] px-1.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg transition-all active:scale-[0.97] truncate ${
              filter === tab.key
                ? 'bg-[#252A34] text-[#F3F5F8]'
                : 'text-[#8F98A6] hover:text-[#D5DCE6]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Announcements List */}
      <div className="space-y-3">
        {filteredAnnouncements.length === 0 ? (
          <div className="py-10 px-4 text-center bg-[#14171C] border border-[#252A33] rounded-xl">
            <p className="text-sm font-medium text-[#CBD2DC]">
              Нет объявлений в выбранной категории
            </p>
            <p className="text-xs text-[#7F8896] mt-1">
              Добавьте новое сообщение на вкладке публикации
            </p>
            <button
              type="button"
              onClick={() => switchMobileTab('compose')}
              className="lg:hidden mt-4 min-h-[44px] px-4 py-2 rounded-lg bg-[#C8A24A] text-[#111317] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-[0.97] transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Создать объявление</span>
            </button>
          </div>
        ) : (
          filteredAnnouncements.map((item) => {
            const pMeta = adminPriorityMeta[item.priority];
            const PriorityIcon = pMeta.icon;
            const isEditing = editingId === item.id;

            if (isEditing) {
              return (
                <form
                  key={item.id}
                  onSubmit={(e) => handleSaveEdit(e, item.id)}
                  className="bg-[#1C2028] border border-[#C8A24A]/70 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2C323D]">
                    <span className="text-xs font-semibold text-[#C8A24A]">
                      Редактирование объявления
                    </span>
                    <button
                      type="button"
                      onClick={cancelEditing}
                      aria-label="Отменить редактирование"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9AA4B2] hover:text-[#EEF1F4] hover:bg-[#272C36] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Заголовок (необязательно)"
                      aria-label="Заголовок объявления"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                    />
                    <input
                      type="text"
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      placeholder="Подразделение"
                      aria-label="Подразделение"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                    />
                  </div>

                  <textarea
                    ref={editMessageRef}
                    rows={3}
                    required
                    value={editMessage}
                    onChange={(e) => setEditMessage(e.target.value)}
                    aria-label="Текст объявления"
                    className="w-full min-h-[96px] px-3 py-2.5 text-base sm:text-sm leading-relaxed bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A] resize-none overflow-y-auto"
                  />

                  <div className="grid grid-cols-3 gap-1.5">
                    {priorityOptions.map((opt) => {
                      const isSelected = editPriority === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setEditPriority(opt.value)}
                          className={`relative overflow-hidden min-h-[42px] px-2 py-1.5 rounded-lg border text-xs font-semibold transition-all active:scale-[0.97] ${
                            isSelected
                              ? opt.activeClass
                              : 'bg-[#13161B] border-[#292E38] text-[#98A2B0]'
                          }`}
                        >
                          {opt.label}
                          {isSelected && (
                            <span
                              aria-hidden="true"
                              className={`absolute bottom-0 left-2 right-2 h-0.5 rounded-full ${opt.barClass}`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={cancelEditing}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-[#14171C] border border-[#2E343F] text-xs sm:text-sm font-medium text-[#B8C1CE] hover:text-[#EEF1F4] active:scale-[0.97] transition-all"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={!editMessage.trim()}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 text-[#111317] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 active:scale-[0.97] transition-all"
                    >
                      <Check className="w-4 h-4" />
                      <span>Сохранить</span>
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <article
                key={item.id}
                className={`${pMeta.cardClass} rounded-xl overflow-hidden min-w-0`}
              >
                {/* Instant-read priority header strip */}
                <div
                  className={`${pMeta.headerStripClass} px-4 py-2.5 flex items-center justify-between gap-2 text-xs`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 font-mono font-bold tracking-wider rounded-sm ${pMeta.badgeClass} whitespace-nowrap shrink-0`}
                    >
                      <PriorityIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{pMeta.shortLabel}</span>
                    </span>
                    {item.department && (
                      <span className="text-[#B4BECB] font-medium truncate">
                        · {item.department}
                      </span>
                    )}
                  </div>
                  <span className="font-mono tabular-nums text-[#8F99A8] whitespace-nowrap shrink-0">
                    {formatShortTime(item.createdAt)}
                  </span>
                </div>

                {/* Card content & compact actions */}
                <div className="p-4">
                  {item.title && (
                    <h3 className={`text-base font-semibold ${pMeta.titleClass} mb-1.5 break-words`}>
                      {item.title}
                    </h3>
                  )}

                  <p className="text-[15px] sm:text-sm text-[#D6DCE5] leading-relaxed break-words">
                    {item.message}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-white/[0.07] flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => startEditing(item.id)}
                      aria-label={`Редактировать объявление: ${item.title || item.message.slice(0, 24)}`}
                      className="min-h-[40px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14171C]/90 border border-[#2E343E] text-xs font-medium text-[#C5CEDB] hover:text-[#F4F6F9] hover:border-[#C8A24A]/60 active:scale-[0.97] transition-all"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Изменить</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAnnouncement(item.id)}
                      aria-label={`Удалить объявление: ${item.title || item.message.slice(0, 24)}`}
                      className="min-h-[40px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14171C]/90 border border-[#2E343E] text-xs font-medium text-[#B8C1CE] hover:text-red-300 hover:border-red-500/50 hover:bg-red-500/10 active:scale-[0.97] transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Удалить</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );

  const videoAndTickerSection = (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {/* Display Mode Switch */}
      <section className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#252A33]">
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
            РЕЖИМ ЭКРАНА ТАБЛО
          </h2>
          <span className="text-xs font-medium text-[#C8A24A] whitespace-nowrap">
            {state.displayMode === 'video' ? 'Видеорежим' : 'Объявления'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleModeChange('announcements')}
            className={`min-h-[50px] px-3 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.97] whitespace-nowrap ${
              state.displayMode === 'announcements'
                ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                : 'bg-[#121418] border-[#2C323C] text-[#BCC5D1] hover:bg-[#1D2128]'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span>Объявления</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('video')}
            className={`min-h-[50px] px-3 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.97] whitespace-nowrap ${
              state.displayMode === 'video'
                ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                : 'bg-[#121418] border-[#2C323C] text-[#BCC5D1] hover:bg-[#1D2128]'
            }`}
          >
            <Film className="w-4 h-4 shrink-0" />
            <span>Видеорежим</span>
          </button>
        </div>
      </section>

      {/* Video Playlist Manager */}
      <section
        id="section-video"
        className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#252A33]">
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
            ПЛЕЙЛИСТ ВИДЕО
          </h2>
          <span className="font-mono tabular-nums text-xs text-[#8D97A5]">
            {state.videos.length} рол.
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#121418] border border-[#262B33] rounded-xl mb-4">
          <button
            type="button"
            onClick={() => setVideoInputMode('upload')}
            className={`min-h-[42px] px-2.5 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] ${
              videoInputMode === 'upload'
                ? 'bg-[#252A34] text-[#F3F5F8]'
                : 'text-[#8F98A6] hover:text-[#D5DCE6]'
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-[#C8A24A] shrink-0" />
            <span>С телефона / файл</span>
          </button>
          <button
            type="button"
            onClick={() => setVideoInputMode('url')}
            className={`min-h-[42px] px-2.5 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] ${
              videoInputMode === 'url'
                ? 'bg-[#252A34] text-[#F3F5F8]'
                : 'text-[#8F98A6] hover:text-[#D5DCE6]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-[#C8A24A] shrink-0" />
            <span>По ссылке (URL)</span>
          </button>
        </div>

        {videoInputMode === 'upload' ? (
          <form onSubmit={handleUploadVideoFile} className="space-y-3 mb-4">
            {r2Status && !r2Status.enabled && (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#231B12] border border-[#C8A24A]/45 text-xs text-[#EBD399]">
                На сервере ещё не настроено подключение Cloudflare R2. После добавления
                переменных окружения R2 в Cloud Run загрузка с телефона заработает автоматически.
              </div>
            )}

            <div>
              <label
                htmlFor="vid-file"
                className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
              >
                Видео из галереи iPhone или устройства
              </label>
              <input
                ref={fileInputRef}
                id="vid-file"
                type="file"
                accept="video/mp4,video/quicktime,video/x-m4v,video/webm,video/*"
                disabled={isUploadingVideo}
                onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <label
                htmlFor="vid-file"
                className={`w-full min-h-[84px] px-4 py-3 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                  isUploadingVideo
                    ? 'border-[#2A303A] bg-[#121418]/70 text-[#7A8494] cursor-not-allowed'
                    : 'border-[#38404E] bg-[#121418] text-[#DCE2EA] hover:border-[#C8A24A] cursor-pointer'
                }`}
              >
                <Upload className="w-5 h-5 text-[#C8A24A]" />
                {selectedFile ? (
                  <>
                    <span className="text-sm font-medium text-[#F3F5F8] break-all line-clamp-1">
                      {selectedFile.name}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-[#8D97A5]">
                      {formatFileSizeMb(selectedFile.size)} · Нажмите, чтобы заменить
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium">Выбрать видео из галереи</span>
                    <span className="text-xs text-[#7E8796]">
                      MP4, MOV, M4V, WebM · до{' '}
                      {Math.round((r2Status?.maxSizeBytes ?? 500 * 1024 * 1024) / (1024 * 1024))} МБ
                    </span>
                  </>
                )}
              </label>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                disabled={isUploadingVideo}
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Название видеоролика (необязательно)"
                aria-label="Название загружаемого видеоролика"
                className="flex-1 min-h-[48px] px-3.5 py-2 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A] disabled:opacity-60"
              />
              {isUploadingVideo ? (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#2A191B] border border-[#D94848]/60 hover:bg-[#361E21] text-[#FFD9D9] text-sm font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                >
                  <X className="w-4 h-4" />
                  <span>Отмена</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!selectedFile || (r2Status !== null && !r2Status.enabled)}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 disabled:pointer-events-none text-[#111317] text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  <span>Загрузить видео</span>
                </button>
              )}
            </div>

            {isUploadingVideo && selectedFile && (
              <div className="p-3 rounded-lg bg-[#121418] border border-[#2C323C] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#CBD2DC] font-medium">Загрузка в облако R2...</span>
                  <span className="font-mono tabular-nums text-[#C8A24A] font-semibold">
                    {uploadProgressPct}% · {formatFileSizeMb(uploadLoadedBytes)} /{' '}
                    {formatFileSizeMb(selectedFile.size)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#22262F] overflow-hidden">
                  <div
                    className="h-full bg-[#C8A24A] transition-[width] duration-150 ease-linear"
                    style={{ width: `${uploadProgressPct}%` }}
                  />
                </div>
              </div>
            )}

            {uploadError && (
              <p
                role="alert"
                className="px-3 py-2 rounded-lg bg-[#2A1719] border border-[#D94848]/50 text-xs text-[#FFC7C7]"
              >
                {uploadError}
              </p>
            )}
          </form>
        ) : (
          <form onSubmit={handleAddVideo} className="space-y-3 mb-4">
            <div>
              <label
                htmlFor="vid-url"
                className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
              >
                URL видео (MP4, WebM или YouTube)
              </label>
              <input
                id="vid-url"
                type="text"
                required
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://example.com/video.mp4 или ссылка YouTube"
                className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={videoTitle}
                onChange={(e) => setVideoTitle(e.target.value)}
                placeholder="Название видеоролика (необязательно)"
                aria-label="Название видеоролика"
                className="flex-1 min-h-[48px] px-3.5 py-2 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
              />
              <button
                type="submit"
                disabled={!videoUrl.trim()}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#242A34] border border-[#394252] hover:bg-[#2E3542] disabled:opacity-45 text-[#F3F5F8] text-sm font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 text-[#C8A24A]" />
                <span>Добавить видео</span>
              </button>
            </div>
          </form>
        )}

        {/* Playlist Queue */}
        <div className="space-y-2">
          {state.videos.length === 0 ? (
            <p className="text-sm text-[#858F9E] py-4 text-center bg-[#14171C] border border-[#252A33] rounded-lg">
              Плейлист пуст. Загрузите видео с телефона или добавьте ссылку выше.
            </p>
          ) : (
            state.videos.map((vid, idx) => {
              const isCurrent = idx === state.activeVideoIndex;
              return (
                <div
                  key={vid.id}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-colors ${
                    isCurrent
                      ? 'bg-[#21252D] border-[#C8A24A]/70'
                      : 'bg-[#14171C] border-[#262B34]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectVideo(idx, vid.title)}
                    className="min-h-[46px] flex-1 min-w-0 flex items-center gap-3 text-left active:opacity-80 transition-opacity"
                  >
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-mono tabular-nums text-xs font-bold shrink-0 ${
                        isCurrent
                          ? 'bg-[#C8A24A] text-[#111317]'
                          : 'bg-[#1E222B] text-[#8F98A6]'
                      }`}
                    >
                      {isCurrent ? <Play className="w-4 h-4 fill-current" /> : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#EEF1F4] truncate">
                        {vid.title}
                      </p>
                      <p className="text-xs text-[#7E8796] truncate">
                        {isCurrent ? 'Текущий в очереди · ' : ''}
                        {vid.kind === 'youtube'
                          ? 'YouTube'
                          : vid.kind === 'demo'
                            ? 'Встроенный ролик'
                            : vid.storageKey
                              ? vid.sizeBytes
                                ? `Загружено (R2) · ${formatFileSizeMb(vid.sizeBytes)}`
                                : 'Загружено (R2)'
                              : vid.url}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteVideo(vid.id)}
                    aria-label={`Удалить видео: ${vid.title}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#8D97A5] hover:text-red-300 hover:bg-red-500/10 active:scale-95 transition-all shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Ticker Text Editor */}
      <section
        id="section-ticker"
        className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#252A33]">
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
            БЕГУЩАЯ СТРОКА
          </h2>
          <span className="text-xs text-[#8D97A5]">Нижняя лента ТВ</span>
        </div>

        <form onSubmit={handleSaveTicker} className="space-y-3">
          <textarea
            rows={3}
            value={tickerDraft}
            onChange={(e) => setTickerDraft(e.target.value)}
            aria-label="Текст бегущей строки"
            className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
          />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-[#7E8796]">
              Разделитель блоков: символ «·»
            </span>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-xl bg-[#242A34] border border-[#394252] hover:bg-[#2E3542] text-sm font-semibold text-[#F3F5F8] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              Обновить строку
            </button>
          </div>
        </form>

        {/* Multi-category RSS News in InfoTicker */}
        <div className="mt-5 pt-4 border-t border-[#252A33] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper className="w-4 h-4 text-[#C8A24A] shrink-0" />
              <h3 className="text-xs sm:text-sm font-semibold text-[#F3F5F8]">
                Новости в инфоленте ({state.rssNews.length} / {MAX_RSS_NEWS_ITEMS})
              </h3>
            </div>

            <button
              type="button"
              disabled={isRefreshingRss}
              onClick={async () => {
                setIsRefreshingRss(true);
                const res = await onRefreshRssNews();
                setIsRefreshingRss(false);
                if (!res.ok) {
                  showToast(res.error || 'Источники новостей временно недоступны', 'error');
                } else if ((res.addedCount ?? 0) > 0) {
                  showToast(
                    res.warning
                      ? `Загружено новостей: ${res.addedCount}. ${res.warning}`
                      : `Загружено новых новостей: ${res.addedCount}`
                  );
                } else if (res.warning) {
                  showToast(res.warning);
                } else {
                  showToast('Новых публикаций пока нет');
                }
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#14171C] border border-[#2E343F] hover:border-[#C8A24A]/60 text-xs font-medium text-[#D5DCE6] inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#C8A24A] ${isRefreshingRss ? 'animate-spin' : ''}`} />
              <span>{isRefreshingRss ? 'Проверка...' : 'Обновить RSS'}</span>
            </button>
          </div>

          <p className="text-[11px] text-[#8D97A5]">
            Категории: Минобороны РК, Казахстан и Мир (RU/KZ). Автообновление каждые 12 минут, дубли и реклама исключаются.
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRssCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                rssCategoryFilter === 'all'
                  ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                  : 'bg-[#14171C] border-[#2C323C] text-[#A8B2C0] hover:text-[#EEF1F4]'
              }`}
            >
              Все ({state.rssNews.length})
            </button>
            {RSS_CATEGORIES_ORDER.map((cat) => {
              const count = state.rssNews.filter((n) => getRssItemCategory(n) === cat).length;
              const isSelected = rssCategoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setRssCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    isSelected
                      ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                      : 'bg-[#14171C] border-[#2C323C] text-[#A8B2C0] hover:text-[#EEF1F4]'
                  }`}
                >
                  {RSS_CATEGORY_META[cat].label} ({count})
                </button>
              );
            })}
          </div>

          {(() => {
            const filteredRss =
              rssCategoryFilter === 'all'
                ? state.rssNews
                : state.rssNews.filter((n) => getRssItemCategory(n) === rssCategoryFilter);

            if (filteredRss.length === 0) {
              return (
                <p className="text-xs text-[#7E8796] py-2">
                  {state.rssNews.length === 0
                    ? 'Загруженных новостей пока нет или все скрыты.'
                    : 'В выбранной категории новостей пока нет.'}
                </p>
              );
            }

            return (
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {filteredRss.map((news) => {
                  const category = getRssItemCategory(news);
                  const categoryMeta = RSS_CATEGORY_META[category];
                  const sourceName = getRssItemSourceName(news);
                  return (
                    <div
                      key={news.id}
                      className="p-3 rounded-xl bg-[#13161B] border border-[#262C36] space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-md ${categoryMeta.badgeClass} text-[10px] font-bold tracking-wider whitespace-nowrap`}
                          >
                            {categoryMeta.tickerBadge}
                          </span>
                          <span className={`text-xs font-semibold ${categoryMeta.sourceTextClass}`}>
                            {sourceName}
                          </span>
                          {news.language && (
                            <span className="px-1.5 py-0.5 rounded bg-[#1B1F27] border border-[#2D3440] text-[10px] font-mono text-[#9BA5B4]">
                              {news.language === 'kk' ? 'KZ' : 'RU'}
                            </span>
                          )}
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#8E98A6] shrink-0">
                          {formatRssDateTime(news.publishedAt)}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm font-semibold text-[#F2F5F9] leading-snug">
                        {news.title}
                      </p>

                      {news.summary && news.summary !== news.title && (
                        <p className="text-xs text-[#9AA4B2] line-clamp-2 leading-relaxed">
                          {news.summary}
                        </p>
                      )}

                      <div className="pt-1 flex items-center justify-between gap-2">
                        <a
                          href={news.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#C8A24A] hover:underline"
                        >
                          <span>Открыть оригинал</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>

                        <button
                          type="button"
                          onClick={async () => {
                            const res = await onDismissRssNews(news.id);
                            if (res.ok) {
                              showToast('Новость скрыта из инфоленты');
                            } else if (res.error) {
                              showToast(res.error);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1A1E25] border border-[#2E3440] text-[11px] font-medium text-[#A8B2C0] hover:text-red-300 hover:border-red-500/45 transition-colors"
                        >
                          <EyeOff className="w-3 h-3" />
                          <span>Скрыть</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      </section>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#111317] text-[#EEF1F4] flex flex-col">
      {/* Top Bar Contract: Zone 1 Brand — Zone 2 Nav Links — Zone 3 Primary CTA */}
      <header className="sticky top-0 z-30 h-14 bg-[#15181E]/95 backdrop-blur-md border-b border-[#252A33] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-2 min-w-0">
          <TacticalLogo className="w-6 h-6 shrink-0" />
          <span className="font-display text-sm sm:text-lg font-bold tracking-[0.04em] text-[#F4F6F9] truncate">
            ИНФОРМАЦИОННОЕ ТАБЛО
          </span>
        </div>

        {/* Zone 2: Desktop Single-Line Navigation Links */}
        <nav className="hidden lg:flex items-center gap-2.5 xl:gap-4 text-xs xl:text-sm font-medium text-[#A3ADB9]">
          <a
            href="#section-compose"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Публикация
          </a>
          <a
            href="#section-list"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Объявления
          </a>
          <a
            href="#section-daily-schedule"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Распорядок дня
          </a>
          <a
            href="#section-battalion-events"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Мероприятия
          </a>
          <a
            href="#section-birthdays-photos"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Дни рождения и фото
          </a>
          <a
            href="#section-duty"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            График нарядов
          </a>
          <a
            href="#section-video"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Видеоплейлист
          </a>
          <a
            href="#section-ticker"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
          >
            Бегущая строка
          </a>
          <a
            href="#section-backup"
            className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0 text-[#C8A24A]"
          >
            Копии
          </a>
        </nav>

        {/* Zone 3: Mobile Backup quick access + Primary CTA */}
        <div className="shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchMobileTab('backup')}
            aria-label="Резервные копии и восстановление"
            className={`lg:hidden min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
              mobileTab === 'backup'
                ? 'bg-[#252A34] border-[#C8A24A] text-[#F6D373]'
                : 'bg-[#1A1E25] border-[#2E3440] text-[#CBD3DF]'
            }`}
          >
            <Database className="w-4 h-4 text-[#C8A24A] shrink-0" />
            <span>Копии</span>
          </button>
          <button
            type="button"
            onClick={onOpenTv}
            className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] active:scale-[0.97] text-[#111317] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 sm:gap-2 transition-all whitespace-nowrap shrink-0"
          >
            <Monitor className="w-4 h-4 shrink-0" />
            <span>Экран табло</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-7 min-w-0">
        {storageError && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-xl bg-[#2A1719] border border-[#D94848]/70 flex items-start gap-2.5 text-xs sm:text-sm text-[#FFD6D6]"
          >
            <AlertTriangle className="w-4 h-4 text-[#EF5350] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-[#FFE8E8]">
                Хранилище данных временно недоступно — изменения заблокированы (HTTP 503)
              </p>
              <p className="text-xs">{storageError}</p>
            </div>
          </div>
        )}

        {!storageError &&
          storageStatus?.isEphemeralStorage &&
          (storageStatus.isSharedPreview || storageStatus.isCloudRun) && (
            <div
              role="status"
              className="mb-4 p-3 rounded-xl bg-[#231B12] border border-[#C8A24A]/55 flex items-start gap-2.5 text-xs text-[#F2D99B]"
            >
              <AlertTriangle className="w-4 h-4 text-[#C8A24A] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[#F7E3AE]">
                  Временное хранилище (.data/board-state.json): при пересборке или повторном
                  деплое данные контейнера могут быть сброшены.
                </p>
                <p>
                  Для постоянного сохранения в Cloud Run подключите Firestore + Cloudflare R2 или
                  скачайте JSON-копию в разделе «Копии».
                </p>
              </div>
            </div>
          )}

        {!storageError &&
          storageStatus?.backend === 'firestore' &&
          typeof storageStatus.docSizeBytes === 'number' &&
          storageStatus.docSizeBytes > 750_000 && (
            <div
              role="status"
              className="mb-4 p-3 rounded-xl bg-[#231B12] border border-[#C8A24A]/65 flex items-start gap-2.5 text-xs text-[#F2D99B]"
            >
              <AlertTriangle className="w-4 h-4 text-[#C8A24A] shrink-0 mt-0.5" />
              <span>
                Занято {Math.round(storageStatus.docSizeBytes / 1024)} КБ из 1024 КБ лимита
                документа Firestore. Удалите лишние объявления, чтобы избежать ошибки сохранения.
              </span>
            </div>
          )}

        {/* Mobile Layout (Smartphone-optimized tab views) */}
        <div className="lg:hidden space-y-4">
          {mobileTab === 'compose' && (
            <>
              {composerSection}
              <div className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <p className="text-xs font-medium text-[#9CA6B4]">
                    Режим на экране ТВ
                  </p>
                  <span className="text-xs font-semibold text-[#C8A24A]">
                    {state.displayMode === 'video' ? 'Видео' : 'Объявления'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleModeChange('announcements')}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all ${
                      state.displayMode === 'announcements'
                        ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                        : 'bg-[#121418] border-[#2C323C] text-[#BCC5D1]'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4 shrink-0" />
                    <span>Объявления</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeChange('video')}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all ${
                      state.displayMode === 'video'
                        ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                        : 'bg-[#121418] border-[#2C323C] text-[#BCC5D1]'
                    }`}
                  >
                    <Film className="w-4 h-4 shrink-0" />
                    <span>Видеорежим</span>
                  </button>
                </div>
              </div>
            </>
          )}
          {mobileTab === 'list' && listSection}
          {mobileTab === 'schedule' && (
            <DailyScheduleSection
              state={state}
              onSaveDailySchedule={onSaveDailySchedule}
              onClearDailySchedule={onClearDailySchedule}
              onNotify={showToast}
            />
          )}
          {mobileTab === 'events' && (
            <BattalionEventsSection
              state={state}
              onAddBattalionEvent={onAddBattalionEvent}
              onUpdateBattalionEvent={onUpdateBattalionEvent}
              onDeleteBattalionEvent={onDeleteBattalionEvent}
              onNotify={showToast}
            />
          )}
          {mobileTab === 'birthdays' && (
            <BirthdaysAndPhotosSection
              state={state}
              onUpdatePersonnelBirthday={onUpdatePersonnelBirthday}
              onAddPhotos={onAddPhotos}
              onUpdatePhoto={onUpdatePhoto}
              onDeletePhoto={onDeletePhoto}
              onNotify={showToast}
            />
          )}
          {mobileTab === 'duty' && (
            <DutyRosterSection
              state={state}
              onAddPersonnel={onAddPersonnel}
              onUpdatePersonnel={onUpdatePersonnel}
              onDeletePersonnel={onDeletePersonnel}
              onSaveDutyGroup={onSaveDutyGroup}
              onDeleteDutyGroup={onDeleteDutyGroup}
              onNotify={showToast}
            />
          )}
          {mobileTab === 'video' && videoAndTickerSection}
          {mobileTab === 'backup' && (
            <BackupSection
              state={state}
              storageError={storageError}
              onStateRestored={onStateRestored}
              onNotify={showToast}
            />
          )}
        </div>

        {/* Desktop Layout (2-Column Command Workspace + Daily Schedule + Battalion Events + Birthdays/Gallery + Duty Roster + Backup Section) */}
        <div className="hidden lg:block space-y-6">
          <div className="grid grid-cols-12 gap-6 items-start">
            <div className="col-span-5 space-y-6 min-w-0">
              {composerSection}
              {videoAndTickerSection}
            </div>
            <div className="col-span-7 space-y-6 min-w-0">
              {listSection}
            </div>
          </div>

          <DailyScheduleSection
            state={state}
            onSaveDailySchedule={onSaveDailySchedule}
            onClearDailySchedule={onClearDailySchedule}
            onNotify={showToast}
          />

          <BattalionEventsSection
            state={state}
            onAddBattalionEvent={onAddBattalionEvent}
            onUpdateBattalionEvent={onUpdateBattalionEvent}
            onDeleteBattalionEvent={onDeleteBattalionEvent}
            onNotify={showToast}
          />

          <BirthdaysAndPhotosSection
            state={state}
            onUpdatePersonnelBirthday={onUpdatePersonnelBirthday}
            onAddPhotos={onAddPhotos}
            onUpdatePhoto={onUpdatePhoto}
            onDeletePhoto={onDeletePhoto}
            onNotify={showToast}
          />

          <DutyRosterSection
            state={state}
            onAddPersonnel={onAddPersonnel}
            onUpdatePersonnel={onUpdatePersonnel}
            onDeletePersonnel={onDeletePersonnel}
            onSaveDutyGroup={onSaveDutyGroup}
            onDeleteDutyGroup={onDeleteDutyGroup}
            onNotify={showToast}
          />

          <BackupSection
            state={state}
            storageError={storageError}
            onStateRestored={onStateRestored}
            onNotify={showToast}
          />
        </div>
      </main>

      {/* 2-Step Reset Confirmation Dialog */}
      {showResetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-[#181B20] border border-[#343B47] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#262C36]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#D94848]/15 border border-[#D94848]/45 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4 text-[#EF5350]" />
                </div>
                <div>
                  <h3
                    id="reset-confirm-title"
                    className="text-base font-bold text-[#F3F5F8]"
                  >
                    Подтверждение сброса к примеру
                  </h3>
                  <p className="text-xs text-[#8D97A5]">
                    Проверьте, какие данные будут очищены, а какие сохранятся
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setShowResetConfirm(false)}
                aria-label="Закрыть окно подтверждения"
                className="min-h-[34px] min-w-[34px] rounded-lg bg-[#14171C] text-[#9AA4B2] hover:text-[#F3F5F8] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#2A1719]/80 border border-[#D94848]/45 space-y-1.5">
                <p className="font-bold text-[#FFD5D5]">Будут сброшены к примеру:</p>
                <ul className="space-y-1 text-[#F4BDBD] list-disc pl-4">
                  <li>Объявления ({state.announcements.length} шт.)</li>
                  <li>Видеоплейлист ({state.videos.length} рол.)</li>
                  <li>Текст бегущей строки</li>
                  <li>Режим экрана (на «Объявления»)</li>
                </ul>
              </div>

              <div className="p-3 rounded-xl bg-[#16211A] border border-[#7C9070]/50 space-y-1.5">
                <p className="font-bold text-[#DDF0D8]">Будут сохранены:</p>
                <ul className="space-y-1 text-[#C0DBB9] list-disc pl-4">
                  <li>Личный состав ({state.personnel.length} чел.) и ДР</li>
                  <li>Фотогалерея ({state.photos.length} фото)</li>
                  <li>График нарядов ({state.dutySchedules.length} дн.)</li>
                  <li>Распорядок дня ({state.dailySchedules.length} дн.)</li>
                  <li>Мероприятия ({state.battalionEvents.length} шт.)</li>
                  <li>Новости инфоленты ({state.rssNews.length} шт.)</li>
                </ul>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#13161B] border border-[#262C36] text-xs text-[#AEB8C5] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#C8A24A] shrink-0 mt-0.5" />
              <span>
                Перед сбросом сервер автоматически создаст резервную копию{' '}
                <code>pre-reset</code>. Файлы фото и видео в R2 не удаляются.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#14171C] border border-[#2E343F] text-xs sm:text-sm font-medium text-[#CBD3DF]"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleConfirmResetDefaults()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#C63636] hover:bg-[#D94848] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{isResetting ? 'Сброс...' : 'Подтвердить сброс'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action Feedback Toast */}
      {toast && (
        <div
          role={toast.variant === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:w-auto sm:max-w-sm z-50 pointer-events-none"
        >
          <div
            className={`backdrop-blur-md rounded-xl px-4 py-3 shadow-xl flex items-center gap-2.5 text-sm font-medium ${
              toast.variant === 'error'
                ? 'bg-[#2A1719]/95 border border-[#D94848]/75 text-[#FFD8D8]'
                : 'bg-[#1C2129]/95 border border-[#C8A24A]/60 text-[#F3F5F8]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                toast.variant === 'error' ? 'bg-[#D94848]/25' : 'bg-[#C8A24A]/20'
              }`}
            >
              {toast.variant === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-[#EF5350]" />
              ) : (
                <Check className="w-4 h-4 text-[#C8A24A]" />
              )}
            </span>
            <span className="truncate">{toast.text}</span>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Навигация панели управления"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#15181E]/95 backdrop-blur-md border-t border-[#252A33] pb-safe"
      >
        <div className="grid grid-cols-7 h-16">
          <button
            type="button"
            onClick={() => switchMobileTab('compose')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'compose' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'compose' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <Send className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              Пост
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('list')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'list' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'list' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold tabular-nums leading-none truncate max-w-full">
              Список ({state.announcements.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('schedule')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'schedule' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'schedule' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <CalendarClock className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              День
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('events')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'events' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'events' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <CalendarRange className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              Мероприятия
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('birthdays')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'birthdays' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'birthdays' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <Cake className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              Фото/ДР
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('duty')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'duty' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'duty' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <Shield className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              Наряды
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchMobileTab('video')}
            className={`relative min-h-[48px] px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all min-w-0 ${
              mobileTab === 'video' ? 'text-[#C8A24A]' : 'text-[#8F98A6]'
            }`}
          >
            {mobileTab === 'video' && (
              <span className="absolute top-0 w-6 h-0.5 bg-[#C8A24A] rounded-full" />
            )}
            <Film className="w-4 h-4 shrink-0" />
            <span className="text-[8px] sm:text-[10px] font-semibold leading-none truncate max-w-full">
              Видео
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
