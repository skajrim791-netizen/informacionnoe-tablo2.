import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeBirthMonthDay } from '../data/birthdayConfig';
import { pruneExpiredDailySchedules } from '../data/dailyScheduleConfig';
import { getAlmatyDateKey, pruneExpiredDutySchedules } from '../data/dutyRosterConfig';
import { MAX_DISMISSED_RSS_IDS } from '../data/rssConfig';
import { INITIAL_BOARD_STATE, detectVideoKind } from '../data/sampleData';
import {
  Announcement,
  BoardPhoto,
  BoardState,
  DailyScheduleItem,
  DisplayMode,
  DutyGroupKey,
  DutySlotAssignment,
  PersonnelMember,
  PhotoCategory,
  Priority,
  VideoItem,
} from '../types/board';
import {
  LOCAL_STORAGE_KEY,
  hasPendingSync,
  loadFromIndexedDb,
  loadLocalStorageSync,
  persistBrowserState,
  sanitizeBoardState,
  setPendingSync,
} from '../utils/storage';

const CHANNEL_NAME = 'info_board_sync_v1';

function getInitialBootState(): BoardState {
  const fromLocal = loadLocalStorageSync();
  if (fromLocal) return fromLocal;
  return {
    ...INITIAL_BOARD_STATE,
    updatedAt: 0,
    isUserModified: false,
  };
}

export function useBoardStore() {
  const [state, setState] = useState<BoardState>(getInitialBootState);
  const [storageError, setStorageError] = useState<string | null>(null);
  const stateRef = useRef<BoardState>(state);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightCountRef = useRef<number>(0);
  const hydrateInFlightRef = useRef<boolean>(false);
  const lastConfirmedServerStateRef = useRef<BoardState | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const applyBrowserAndReactState = useCallback((next: BoardState) => {
    stateRef.current = next;
    setState(next);
    persistBrowserState(next);
  }, []);

  // Load durable IndexedDB state on mount (recovers user edits if localStorage was cleared)
  useEffect(() => {
    let cancelled = false;
    void loadFromIndexedDb().then((idbState) => {
      if (cancelled || !idbState) return;
      const current = stateRef.current;
      const idbTime = idbState.updatedAt ?? 0;
      const curTime = current.updatedAt ?? 0;
      if (idbState.isUserModified && (!current.isUserModified || idbTime > curTime)) {
        applyBrowserAndReactState(idbState);
        if (!current.isUserModified && curTime === 0) {
          setPendingSync(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [applyBrowserAndReactState]);

  const reconcileWithServer = useCallback(
    async (incomingRaw: Partial<BoardState>) => {
      if (inFlightCountRef.current > 0 || hydrateInFlightRef.current) {
        return;
      }

      const incoming = sanitizeBoardState(incomingRaw);
      const local = stateRef.current;
      const incomingUpdatedAt = incoming.updatedAt ?? 0;
      const localUpdatedAt = local.updatedAt ?? 0;
      const pendingSync = hasPendingSync();

      // Only hydrate a truly empty, never-saved server instance (updatedAt === 0 && !isUserModified)
      // when this browser holds local edits. Never allow a stuck pendingSync flag to overwrite newer server data.
      if (
        !incoming.isUserModified &&
        incomingUpdatedAt === 0 &&
        local.isUserModified &&
        localUpdatedAt > 0
      ) {
        hydrateInFlightRef.current = true;
        try {
          const body = JSON.stringify(local);
          const res = await fetch('/api/board/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: body.length < 48000,
          });
          if (res.ok) {
            const hydrated = sanitizeBoardState((await res.json()) as Partial<BoardState>);
            lastConfirmedServerStateRef.current = hydrated;
            setStorageError(null);
            setPendingSync(false);
            if (inFlightCountRef.current === 0) {
              applyBrowserAndReactState(hydrated);
            }
            return;
          }
          if (res.status === 409) {
            const conflictPayload = (await res.json().catch(() => ({}))) as {
              state?: Partial<BoardState>;
            };
            setPendingSync(false);
            if (conflictPayload.state && inFlightCountRef.current === 0) {
              const serverState = sanitizeBoardState(conflictPayload.state);
              lastConfirmedServerStateRef.current = serverState;
              applyBrowserAndReactState(serverState);
            }
            return;
          }
          if (res.status === 503) {
            const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
            setStorageError(errPayload.error || 'Хранилище данных временно недоступно');
            return;
          }
        } catch {
          // Keep local user state intact if server is unreachable
          return;
        } finally {
          hydrateInFlightRef.current = false;
        }
      }

      if (pendingSync && local.isUserModified && incomingUpdatedAt < localUpdatedAt && incomingUpdatedAt === 0) {
        return;
      }

      // Skip redundant state updates when incoming matches the exact committed local snapshot
      if (
        incomingUpdatedAt > 0 &&
        incomingUpdatedAt === localUpdatedAt &&
        incoming.isUserModified === local.isUserModified
      ) {
        if (!lastConfirmedServerStateRef.current) {
          lastConfirmedServerStateRef.current = incoming;
        }
        if (pendingSync) {
          setPendingSync(false);
        }
        return;
      }

      // Accept authoritative server state
      if (incoming.isUserModified || incomingUpdatedAt > 0 || !local.isUserModified) {
        lastConfirmedServerStateRef.current = incoming;
        if (pendingSync) {
          setPendingSync(false);
        }
        setStorageError(null);
        applyBrowserAndReactState(incoming);
      }
    },
    [applyBrowserAndReactState]
  );

  // Real-time Server-Sent Events subscription with immediate initial HTTP fetch & reconnect recovery
  useEffect(() => {
    let isDisposed = false;
    let eventSource: EventSource | null = null;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const clearTimers = () => {
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const fetchLatest = async () => {
      try {
        const res = await fetch('/api/board', { cache: 'no-store' });
        if (res.ok && !isDisposed) {
          setStorageError(null);
          const data = (await res.json()) as Partial<BoardState>;
          await reconcileWithServer(data);
        } else if (res.status === 503 && !isDisposed) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          setStorageError(payload.error || 'Хранилище данных временно недоступно');
        }
      } catch {
        // Fallback silently to IndexedDB / localStorage when API is unavailable
      }
    };

    const handleServerEvent = (event: MessageEvent<string>) => {
      if (isDisposed) return;
      try {
        const data = JSON.parse(event.data) as Partial<BoardState>;
        setStorageError(null);
        void reconcileWithServer(data);
      } catch {
        // ignore malformed SSE event
      }
    };

    const handleStorageErrorEvent = (event: MessageEvent<string>) => {
      if (isDisposed) return;
      try {
        const payload = JSON.parse(event.data) as { error?: string };
        setStorageError(payload.error || 'Хранилище данных временно недоступно');
      } catch {
        setStorageError('Хранилище данных временно недоступно');
      }
    };

    const connectSse = () => {
      if (isDisposed) return;
      eventSource?.close();

      if (typeof EventSource === 'undefined') {
        void fetchLatest();
        if (!pollTimer) {
          pollTimer = window.setInterval(fetchLatest, 3000);
        }
        return;
      }

      const es = new EventSource('/api/board/stream');
      eventSource = es;
      es.addEventListener('init', handleServerEvent as EventListener);
      es.addEventListener('update', handleServerEvent as EventListener);
      es.addEventListener('storage_error', handleStorageErrorEvent as EventListener);

      es.onopen = () => {
        clearTimers();
        if (hasPendingSync()) {
          void fetchLatest();
        }
      };

      es.onerror = () => {
        if (isDisposed) return;
        if (!pollTimer) {
          pollTimer = window.setInterval(fetchLatest, 5000);
        }
        // If browser gave up and moved EventSource to CLOSED, manually recreate it
        if (es.readyState === EventSource.CLOSED && !reconnectTimer) {
          es.close();
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connectSse();
          }, 2500);
        }
      };
    };

    const handleOnline = () => {
      if (!isDisposed) {
        void fetchLatest();
      }
    };

    void fetchLatest();
    connectSse();
    window.addEventListener('online', handleOnline);

    return () => {
      isDisposed = true;
      window.removeEventListener('online', handleOnline);
      clearTimers();
      eventSource?.close();
    };
  }, [reconcileWithServer]);

  // Same-device multi-tab sync fallback via BroadcastChannel + storage event
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channelRef.current = channel;
      channel.onmessage = (event) => {
        if (event.data && typeof event.data === 'object') {
          const next = sanitizeBoardState(event.data as Partial<BoardState>);
          applyBrowserAndReactState(next);
        }
      };
      return () => {
        channel.close();
        channelRef.current = null;
      };
    }
    return undefined;
  }, [applyBrowserAndReactState]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_STORAGE_KEY && e.newValue) {
        try {
          const next = sanitizeBoardState(JSON.parse(e.newValue) as Partial<BoardState>);
          stateRef.current = next;
          setState(next);
        } catch {
          // ignore malformed external storage payload
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const updateLocalState = useCallback(
    (updater: (prev: BoardState) => BoardState, markModified = true): BoardState => {
      const prevSnapshot = stateRef.current;
      const updated = updater(prevSnapshot);
      const next: BoardState = {
        ...updated,
        updatedAt: Date.now(),
        isUserModified: markModified ? true : Boolean(updated.isUserModified),
      };
      stateRef.current = next;
      setState(next);
      persistBrowserState(next);
      try {
        channelRef.current?.postMessage(next);
      } catch {
        // ignore broadcast errors
      }
      return prevSnapshot;
    },
    []
  );

  const postMutation = useCallback(
    (
      endpoint: string,
      method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      payload?: unknown,
      markPending = true,
      rollbackState?: BoardState
    ): Promise<{ ok: boolean; error?: string }> => {
      const preMutationFallback =
        rollbackState ?? lastConfirmedServerStateRef.current ?? stateRef.current;
      if (markPending) {
        setPendingSync(true);
      } else {
        setPendingSync(false);
      }
      inFlightCountRef.current += 1;

      const body = payload !== undefined ? JSON.stringify(payload) : undefined;
      const run = mutationQueueRef.current.then(
        async (): Promise<{ ok: boolean; error?: string }> => {
          try {
            const res = await fetch(endpoint, {
              method,
              headers: body ? { 'Content-Type': 'application/json' } : undefined,
              body,
              keepalive: !body || body.length < 48000,
            });
            if (res.ok) {
              const data = sanitizeBoardState((await res.json()) as Partial<BoardState>);
              lastConfirmedServerStateRef.current = data;
              inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
              if (inFlightCountRef.current === 0) {
                setStorageError(null);
                setPendingSync(false);
                applyBrowserAndReactState(data);
              }
              return { ok: true };
            }

            const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
            const errorMessage =
              typeof errPayload.error === 'string' && errPayload.error.trim().length > 0
                ? errPayload.error.trim()
                : `Ошибка сервера (HTTP ${res.status})`;

            console.error(
              `[BoardStore] Mutation ${method} ${endpoint} failed with HTTP ${res.status}: ${errorMessage}`
            );
            inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
            if (res.status === 503) {
              setStorageError(errorMessage);
            }

            if (inFlightCountRef.current === 0) {
              setPendingSync(false);
              let rollbackTarget: BoardState | null =
                lastConfirmedServerStateRef.current ?? preMutationFallback ?? null;

              if (res.status !== 503) {
                try {
                  const latestRes = await fetch('/api/board', { cache: 'no-store' });
                  if (latestRes.ok) {
                    const latest = sanitizeBoardState(
                      (await latestRes.json()) as Partial<BoardState>
                    );
                    lastConfirmedServerStateRef.current = latest;
                    rollbackTarget = latest;
                  }
                } catch {
                  // Keep fallback rollbackTarget
                }
              }

              if (rollbackTarget) {
                applyBrowserAndReactState(rollbackTarget);
                try {
                  channelRef.current?.postMessage(rollbackTarget);
                } catch {
                  // ignore broadcast errors
                }
              }
            }
            return { ok: false, error: errorMessage };
          } catch (err) {
            console.error(`[BoardStore] Network error during ${method} ${endpoint}:`, err);
            inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
            if (inFlightCountRef.current === 0) {
              setPendingSync(false);
              const rollbackTarget =
                lastConfirmedServerStateRef.current ?? preMutationFallback ?? null;
              if (rollbackTarget) {
                applyBrowserAndReactState(rollbackTarget);
                try {
                  channelRef.current?.postMessage(rollbackTarget);
                } catch {
                  // ignore broadcast errors
                }
              }
            }
            return { ok: false, error: 'Сервер временно недоступен' };
          }
        }
      );

      mutationQueueRef.current = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    [applyBrowserAndReactState]
  );

  const addAnnouncement = useCallback(
    async (
      message: string,
      priority: Priority,
      title?: string,
      department?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanMessage = message.trim();
      if (!cleanMessage) {
        return { ok: false, error: 'Введите текст объявления' };
      }
      const newItem: Announcement = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title?.trim() || undefined,
        message: cleanMessage,
        priority,
        department: department?.trim() || 'Оперативный дежурный',
        createdAt: new Date().toISOString(),
      };
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        announcements: prev.announcements.some((a) => a.id === newItem.id)
          ? prev.announcements
          : [newItem, ...prev.announcements],
      }));
      return postMutation('/api/board/announcements', 'POST', newItem, true, prevSnapshot);
    },
    [updateLocalState, postMutation]
  );

  const updateAnnouncement = useCallback(
    async (
      id: string,
      message: string,
      priority: Priority,
      title?: string,
      department?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanMessage = message.trim();
      if (!cleanMessage) {
        return { ok: false, error: 'Введите текст объявления' };
      }
      const cleanTitle = title?.trim() || undefined;
      const cleanDept = department?.trim() || 'Оперативный дежурный';
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        announcements: prev.announcements.map((item) =>
          item.id === id
            ? {
                ...item,
                title: cleanTitle,
                message: cleanMessage,
                priority,
                department: cleanDept,
              }
            : item
        ),
      }));
      return postMutation(
        `/api/board/announcements/${encodeURIComponent(id)}`,
        'PATCH',
        {
          title: cleanTitle || '',
          message: cleanMessage,
          priority,
          department: cleanDept,
        },
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const deleteAnnouncement = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        announcements: prev.announcements.filter((item) => item.id !== id),
      }));
      return postMutation(
        `/api/board/announcements/${encodeURIComponent(id)}`,
        'DELETE',
        undefined,
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const setDisplayMode = useCallback(
    async (displayMode: DisplayMode): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        displayMode,
      }));
      return postMutation('/api/board/mode', 'POST', { displayMode }, true, prevSnapshot);
    },
    [updateLocalState, postMutation]
  );

  const addVideo = useCallback(
    async (
      url: string,
      title?: string,
      meta?: { storageKey?: string; sizeBytes?: number; mimeType?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanUrl = url.trim();
      if (!cleanUrl) {
        return { ok: false, error: 'Укажите URL видео' };
      }
      const kind = detectVideoKind(cleanUrl);
      const fallbackTitle =
        kind === 'youtube'
          ? 'Видеоролик YouTube'
          : `Видеофайл (${cleanUrl.split('/').pop()?.split('?')[0] || 'поток'})`;

      const newVideo: VideoItem = {
        id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title?.trim() || fallbackTitle,
        url: cleanUrl,
        kind,
        durationSec: kind === 'youtube' ? 120 : undefined,
        addedAt: new Date().toISOString(),
        ...(meta?.storageKey ? { storageKey: meta.storageKey } : {}),
        ...(meta?.sizeBytes ? { sizeBytes: meta.sizeBytes } : {}),
        ...(meta?.mimeType ? { mimeType: meta.mimeType } : {}),
      };

      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        videos: prev.videos.some((v) => v.id === newVideo.id)
          ? prev.videos
          : [...prev.videos, newVideo],
      }));
      return postMutation(
        '/api/board/videos',
        'POST',
        {
          id: newVideo.id,
          url: newVideo.url,
          title: newVideo.title,
          ...(newVideo.storageKey ? { storageKey: newVideo.storageKey } : {}),
          ...(newVideo.sizeBytes ? { sizeBytes: newVideo.sizeBytes } : {}),
          ...(newVideo.mimeType ? { mimeType: newVideo.mimeType } : {}),
        },
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const deleteVideo = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => {
        const filtered = prev.videos.filter((v) => v.id !== id);
        const safeIndex =
          filtered.length === 0
            ? 0
            : Math.min(prev.activeVideoIndex, filtered.length - 1);
        return {
          ...prev,
          videos: filtered,
          activeVideoIndex: safeIndex,
        };
      });
      return postMutation(
        `/api/board/videos/${encodeURIComponent(id)}`,
        'DELETE',
        undefined,
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const setActiveVideoIndex = useCallback(
    async (index: number): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => {
        if (prev.videos.length === 0) return { ...prev, activeVideoIndex: 0 };
        const wrapped = ((index % prev.videos.length) + prev.videos.length) % prev.videos.length;
        return {
          ...prev,
          activeVideoIndex: wrapped,
        };
      });
      return postMutation('/api/board/videos/select', 'POST', { index }, true, prevSnapshot);
    },
    [updateLocalState, postMutation]
  );

  const nextVideo = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const prevSnapshot = updateLocalState((prev) => {
      if (prev.videos.length === 0) return prev;
      return {
        ...prev,
        activeVideoIndex: (prev.activeVideoIndex + 1) % prev.videos.length,
      };
    });
    return postMutation(
      '/api/board/videos/select',
      'POST',
      { direction: 'next' },
      true,
      prevSnapshot
    );
  }, [updateLocalState, postMutation]);

  const prevVideo = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const prevSnapshot = updateLocalState((prev) => {
      if (prev.videos.length === 0) return prev;
      return {
        ...prev,
        activeVideoIndex:
          (prev.activeVideoIndex - 1 + prev.videos.length) % prev.videos.length,
      };
    });
    return postMutation(
      '/api/board/videos/select',
      'POST',
      { direction: 'prev' },
      true,
      prevSnapshot
    );
  }, [updateLocalState, postMutation]);

  const setTickerText = useCallback(
    async (tickerText: string): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        tickerText,
      }));
      return postMutation('/api/board/ticker', 'POST', { tickerText }, true, prevSnapshot);
    },
    [updateLocalState, postMutation]
  );

  const resetToDefaults = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    return postMutation('/api/board/reset', 'POST', undefined, false);
  }, [postMutation]);

  const applyRestoredState = useCallback(
    (restored: Partial<BoardState>) => {
      const next = sanitizeBoardState(restored);
      lastConfirmedServerStateRef.current = next;
      setStorageError(null);
      setPendingSync(false);
      applyBrowserAndReactState(next);
    },
    [applyBrowserAndReactState]
  );

  const addPersonnel = useCallback(
    async (input: {
      rank: string;
      lastName: string;
      firstName: string;
      middleName: string;
      birthMonthDay?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const rank = input.rank.trim();
      const lastName = input.lastName.trim();
      const firstName = input.firstName.trim();
      const middleName = input.middleName.trim();
      if (!rank || !lastName || !firstName) {
        return { ok: false, error: 'Укажите воинское звание, фамилию и имя' };
      }
      const birthMonthDay = normalizeBirthMonthDay(input.birthMonthDay);
      const newMember: PersonnelMember = {
        id: `pers-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rank,
        lastName,
        firstName,
        middleName,
        ...(birthMonthDay ? { birthMonthDay } : {}),
        createdAt: new Date().toISOString(),
      };
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        personnel: [...prev.personnel, newMember],
      }));
      return postMutation('/api/board/personnel', 'POST', newMember, true, prevSnapshot);
    },
    [updateLocalState, postMutation]
  );

  const updatePersonnel = useCallback(
    async (
      id: string,
      input: {
        rank: string;
        lastName: string;
        firstName: string;
        middleName: string;
        birthMonthDay?: string;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const rank = input.rank.trim();
      const lastName = input.lastName.trim();
      const firstName = input.firstName.trim();
      const middleName = input.middleName.trim();
      if (!rank || !lastName || !firstName) {
        return { ok: false, error: 'Укажите воинское звание, фамилию и имя' };
      }
      const hasBirth = Object.prototype.hasOwnProperty.call(input, 'birthMonthDay');
      const birthMonthDay = normalizeBirthMonthDay(input.birthMonthDay);
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        personnel: prev.personnel.map((item) => {
          if (item.id !== id) return item;
          const nextBirth = hasBirth ? birthMonthDay : item.birthMonthDay;
          return {
            id: item.id,
            rank,
            lastName,
            firstName,
            middleName,
            ...(nextBirth ? { birthMonthDay: nextBirth } : {}),
            createdAt: item.createdAt,
          };
        }),
      }));
      return postMutation(
        `/api/board/personnel/${encodeURIComponent(id)}`,
        'PATCH',
        {
          rank,
          lastName,
          firstName,
          middleName,
          ...(hasBirth ? { birthMonthDay: birthMonthDay || '' } : {}),
        },
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const updatePersonnelBirthday = useCallback(
    async (id: string, birthMonthDay: string | null): Promise<{ ok: boolean; error?: string }> => {
      const normalized = normalizeBirthMonthDay(birthMonthDay ?? '');
      const prevSnapshot = updateLocalState((prev) => ({
        ...prev,
        personnel: prev.personnel.map((item) => {
          if (item.id !== id) return item;
          const { birthMonthDay: _removed, ...rest } = item;
          return normalized ? { ...rest, birthMonthDay: normalized } : rest;
        }),
      }));
      return postMutation(
        `/api/board/personnel/${encodeURIComponent(id)}/birthday`,
        'PATCH',
        {
          birthMonthDay: normalized ?? '',
        },
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const deletePersonnel = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/personnel/${encodeURIComponent(id)}`, 'DELETE');
    },
    [postMutation]
  );

  const saveDutyGroup = useCallback(
    async (
      date: string,
      groupKey: DutyGroupKey,
      assignments: DutySlotAssignment[]
    ): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(
        `/api/board/duty-schedules/${encodeURIComponent(date)}/${encodeURIComponent(groupKey)}`,
        'PUT',
        { assignments }
      );
    },
    [postMutation]
  );

  const deleteDutyGroup = useCallback(
    async (date: string, groupKey: DutyGroupKey): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(
        `/api/board/duty-schedules/${encodeURIComponent(date)}/${encodeURIComponent(groupKey)}`,
        'DELETE'
      );
    },
    [postMutation]
  );

  const dismissRssNews = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const prevSnapshot = updateLocalState((prev) => {
        const target = prev.rssNews.find((n) => n.id === id);
        if (!target) return prev;
        return {
          ...prev,
          rssNews: prev.rssNews.filter((n) => n.id !== id),
          dismissedRssIds: Array.from(
            new Set([
              ...prev.dismissedRssIds,
              target.id,
              target.externalId,
              target.sourceUrl,
            ])
          ).slice(-MAX_DISMISSED_RSS_IDS),
        };
      });
      return postMutation(
        `/api/board/rss/${encodeURIComponent(id)}`,
        'DELETE',
        undefined,
        true,
        prevSnapshot
      );
    },
    [updateLocalState, postMutation]
  );

  const refreshRssNews = useCallback(async (): Promise<{
    ok: boolean;
    addedCount?: number;
    warning?: string;
    error?: string;
  }> => {
    try {
      const res = await fetch('/api/board/rss/refresh', { method: 'POST' });
      const payload = (await res.json().catch(() => ({}))) as {
        addedCount?: number;
        warning?: string;
        error?: string;
        state?: Partial<BoardState>;
      };
      if (payload.state) {
        const next = sanitizeBoardState(payload.state);
        if (res.ok) {
          lastConfirmedServerStateRef.current = next;
        }
        applyBrowserAndReactState(next);
      }
      if (!res.ok) {
        return {
          ok: false,
          error: payload.error || 'Не удалось обновить новостные ленты',
        };
      }
      return {
        ok: true,
        addedCount: payload.addedCount ?? 0,
        ...(payload.warning ? { warning: payload.warning } : {}),
      };
    } catch {
      return { ok: false, error: 'Сервер временно недоступен' };
    }
  }, [applyBrowserAndReactState]);

  const saveDailySchedule = useCallback(
    async (
      date: string,
      items: DailyScheduleItem[]
    ): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/daily-schedules/${encodeURIComponent(date)}`, 'PUT', {
        items,
      });
    },
    [postMutation]
  );

  const clearDailySchedule = useCallback(
    async (date: string): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/daily-schedules/${encodeURIComponent(date)}`, 'DELETE');
    },
    [postMutation]
  );

  const addPhotos = useCallback(
    async (
      items: Array<{
        category: PhotoCategory;
        personnelId?: string;
        caption?: string;
        url: string;
        storageKey?: string;
        mimeType?: string;
        sizeBytes?: number;
      }>
    ): Promise<{ ok: boolean; error?: string }> => {
      const prepared: BoardPhoto[] = items.map((item, idx) => ({
        id: `photo-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        category: item.category,
        ...(item.category === 'personnel' && item.personnelId
          ? { personnelId: item.personnelId }
          : {}),
        ...(item.caption?.trim() ? { caption: item.caption.trim().slice(0, 160) } : {}),
        url: item.url.trim(),
        ...(item.storageKey ? { storageKey: item.storageKey } : {}),
        ...(item.mimeType ? { mimeType: item.mimeType } : {}),
        ...(item.sizeBytes ? { sizeBytes: item.sizeBytes } : {}),
        uploadedAt: new Date().toISOString(),
      }));
      return postMutation('/api/board/photos', 'POST', { items: prepared });
    },
    [postMutation]
  );

  const updatePhoto = useCallback(
    async (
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
    ): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/photos/${encodeURIComponent(id)}`, 'PATCH', patch);
    },
    [postMutation]
  );

  const deletePhoto = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/photos/${encodeURIComponent(id)}`, 'DELETE');
    },
    [postMutation]
  );

  const addBattalionEvent = useCallback(
    async (input: {
      title: string;
      startDate: string;
      endDate: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      return postMutation('/api/board/battalion-events', 'POST', {
        title: input.title.trim(),
        startDate: input.startDate.trim(),
        endDate: input.endDate.trim(),
      });
    },
    [postMutation]
  );

  const updateBattalionEvent = useCallback(
    async (
      id: string,
      input: {
        title: string;
        startDate: string;
        endDate: string;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/battalion-events/${encodeURIComponent(id)}`, 'PATCH', {
        title: input.title.trim(),
        startDate: input.startDate.trim(),
        endDate: input.endDate.trim(),
      });
    },
    [postMutation]
  );

  const deleteBattalionEvent = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      return postMutation(`/api/board/battalion-events/${encodeURIComponent(id)}`, 'DELETE');
    },
    [postMutation]
  );

  return {
    state,
    storageError,
    applyRestoredState,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    setDisplayMode,
    addVideo,
    deleteVideo,
    setActiveVideoIndex,
    nextVideo,
    prevVideo,
    setTickerText,
    resetToDefaults,
    addPersonnel,
    updatePersonnel,
    updatePersonnelBirthday,
    deletePersonnel,
    saveDutyGroup,
    deleteDutyGroup,
    saveDailySchedule,
    clearDailySchedule,
    addPhotos,
    updatePhoto,
    deletePhoto,
    addBattalionEvent,
    updateBattalionEvent,
    deleteBattalionEvent,
    dismissRssNews,
    refreshRssNews,
  };
}
