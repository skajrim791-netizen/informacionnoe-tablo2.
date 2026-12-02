import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CalendarClock,
  Check,
  Copy,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  getAlmatyTimeSnapshot,
  isValidTimeHHMM,
  resolveDailyScheduleStatus,
  sortDailyScheduleItems,
} from '../data/dailyScheduleConfig';
import {
  formatDutyDateLongRu,
  formatDutyDateShort,
  getAlmatyDateKey,
} from '../data/dutyRosterConfig';
import { BoardState, DailyScheduleItem } from '../types/board';

interface DailyScheduleSectionProps {
  state: BoardState;
  onSaveDailySchedule: (
    date: string,
    items: DailyScheduleItem[]
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearDailySchedule: (date: string) => Promise<{ ok: boolean; error?: string }>;
  onNotify: (message: string) => void;
}

export function DailyScheduleSection({
  state,
  onSaveDailySchedule,
  onClearDailySchedule,
  onNotify,
}: DailyScheduleSectionProps) {
  const [almatyNow, setAlmatyNow] = useState(() => getAlmatyTimeSnapshot());
  const todayKey = almatyNow.dateKey;
  const tomorrowKey = useMemo(() => {
    const [y, m, d] = todayKey.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  }, [todayKey]);

  const [selectedDate, setSelectedDate] = useState<string>(() => getAlmatyDateKey(0));

  // Add item form
  const [newTime, setNewTime] = useState('09:00');
  const [newTitle, setNewTitle] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTime, setEditTime] = useState('');
  const [editTitle, setEditTitle] = useState('');

  // Copy from another date
  const [copySourceDate, setCopySourceDate] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getAlmatyTimeSnapshot();
      setAlmatyNow((prev) => {
        if (prev.dateKey !== next.dateKey) {
          setSelectedDate((sel) => (sel < next.dateKey ? next.dateKey : sel));
        }
        return prev.dateKey === next.dateKey && prev.totalMinutes === next.totalMinutes
          ? prev
          : next;
      });
    }, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentDaySchedule = useMemo(
    () => state.dailySchedules.find((s) => s.date === selectedDate),
    [state.dailySchedules, selectedDate]
  );

  const items = currentDaySchedule?.items ?? [];

  const otherSavedDates = useMemo(
    () =>
      state.dailySchedules
        .filter((s) => s.date !== selectedDate && s.items.length > 0)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [state.dailySchedules, selectedDate]
  );

  useEffect(() => {
    if (otherSavedDates.length > 0 && !otherSavedDates.some((d) => d.date === copySourceDate)) {
      setCopySourceDate(otherSavedDates[0].date);
    } else if (otherSavedDates.length === 0) {
      setCopySourceDate('');
    }
  }, [otherSavedDates, copySourceDate]);

  useEffect(() => {
    setEditingId(null);
    setConfirmClear(false);
    setFormError(null);
  }, [selectedDate]);

  const todayResolution = useMemo(() => {
    if (selectedDate !== todayKey) return null;
    return resolveDailyScheduleStatus(items, almatyNow.totalMinutes);
  }, [selectedDate, todayKey, items, almatyNow.totalMinutes]);

  const persistItems = async (nextItems: DailyScheduleItem[], successMsg: string) => {
    setIsSaving(true);
    setFormError(null);
    const res = await onSaveDailySchedule(selectedDate, nextItems);
    setIsSaving(false);
    if (!res.ok) {
      setFormError(res.error || 'Не удалось сохранить распорядок дня');
      return false;
    }
    onNotify(successMsg);
    return true;
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTime = newTime.trim();
    const cleanTitle = newTitle.trim();
    if (!isValidTimeHHMM(cleanTime)) {
      setFormError('Укажите время в формате ЧЧ:ММ');
      return;
    }
    if (!cleanTitle) {
      setFormError('Введите название мероприятия');
      return;
    }
    const created: DailyScheduleItem = {
      id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: cleanTime,
      title: cleanTitle.slice(0, 200),
    };
    const nextItems = [...items, created];
    const ok = await persistItems(nextItems, 'Мероприятие добавлено в распорядок дня');
    if (ok) {
      setNewTitle('');
    }
  };

  const handleMoveItem = async (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    const nextItems = [...items];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(targetIndex, 0, moved);
    await persistItems(nextItems, 'Порядок мероприятий обновлён');
  };

  const handleSortByTime = async () => {
    const sorted = sortDailyScheduleItems(items);
    await persistItems(sorted, 'Расписание отсортировано по времени');
  };

  const handleDeleteItem = async (id: string) => {
    const nextItems = items.filter((item) => item.id !== id);
    if (nextItems.length === 0) {
      setIsSaving(true);
      const res = await onClearDailySchedule(selectedDate);
      setIsSaving(false);
      if (!res.ok) {
        setFormError(res.error || 'Не удалось удалить мероприятие');
        return;
      }
      onNotify('Мероприятие удалено');
      return;
    }
    await persistItems(nextItems, 'Мероприятие удалено');
  };

  const startEdit = (item: DailyScheduleItem) => {
    setEditingId(item.id);
    setEditTime(item.time);
    setEditTitle(item.title);
    setFormError(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const cleanTime = editTime.trim();
    const cleanTitle = editTitle.trim();
    if (!isValidTimeHHMM(cleanTime)) {
      setFormError('Укажите корректное время в формате ЧЧ:ММ');
      return;
    }
    if (!cleanTitle) {
      setFormError('Введите название мероприятия');
      return;
    }
    const nextItems = items.map((item) =>
      item.id === editingId
        ? { ...item, time: cleanTime, title: cleanTitle.slice(0, 200) }
        : item
    );
    const ok = await persistItems(nextItems, 'Мероприятие обновлено');
    if (ok) {
      setEditingId(null);
    }
  };

  const handleCopyFromDate = async () => {
    if (!copySourceDate) return;
    const source = state.dailySchedules.find((s) => s.date === copySourceDate);
    if (!source || source.items.length === 0) return;
    const cloned: DailyScheduleItem[] = source.items.map((item, idx) => ({
      id: `ds-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      time: item.time,
      title: item.title,
    }));
    await persistItems(
      cloned,
      `Скопировано мероприятий (${cloned.length}) с ${formatDutyDateShort(copySourceDate)}`
    );
  };

  const handleClearDay = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setIsSaving(true);
    const res = await onClearDailySchedule(selectedDate);
    setIsSaving(false);
    setConfirmClear(false);
    if (!res.ok) {
      setFormError(res.error || 'Не удалось очистить расписание');
      return;
    }
    onNotify(`Распорядок дня на ${formatDutyDateShort(selectedDate)} очищен`);
  };

  return (
    <section
      id="section-daily-schedule"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#252A33]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4 text-[#C8A24A]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
              РАСПОРЯДОК ДНЯ
            </h2>
            <p className="text-xs text-[#8D97A5]">
              Время Астаны / Алматы ({almatyNow.clockHHMM}) · Автосмена текущего мероприятия на табло
            </p>
          </div>
        </div>

        <span className="text-xs font-mono tabular-nums text-[#C8A24A] whitespace-nowrap">
          Записей на дату: {items.length}
        </span>
      </div>

      {/* Date Picker & Quick Dates */}
      <div className="bg-[#13161B] border border-[#262C36] rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                selectedDate === todayKey
                  ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                  : 'bg-[#1A1E26] border-[#2C323E] text-[#BCC5D1] hover:text-[#F3F5F8]'
              }`}
            >
              Сегодня ({formatDutyDateShort(todayKey)})
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(tomorrowKey)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                selectedDate === tomorrowKey
                  ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                  : 'bg-[#1A1E26] border-[#2C323E] text-[#BCC5D1] hover:text-[#F3F5F8]'
              }`}
            >
              Завтра ({formatDutyDateShort(tomorrowKey)})
            </button>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] rounded-lg bg-[#1A1E26] border border-[#2C323E] text-xs text-[#D5DCE6]">
              <Calendar className="w-3.5 h-3.5 text-[#C8A24A]" />
              <input
                type="date"
                min={todayKey}
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value && e.target.value >= todayKey) {
                    setSelectedDate(e.target.value);
                  }
                }}
                aria-label="Выбрать дату распорядка дня"
                className="bg-transparent text-xs text-[#F3F5F8] focus:outline-none"
              />
            </label>
          </div>

          <span className="text-xs font-medium text-[#C8A24A]">
            {formatDutyDateLongRu(selectedDate)}
            {selectedDate === todayKey ? ' (сегодня на табло)' : ''}
          </span>
        </div>

        {/* Saved upcoming dates & copy helper */}
        {(state.dailySchedules.length > 0 || otherSavedDates.length > 0) && (
          <div className="pt-2 border-t border-[#222732] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#7E8796] mr-1">Заполнено:</span>
              {state.dailySchedules.map((day) => (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums border transition-colors ${
                    day.date === selectedDate
                      ? 'bg-[#C8A24A]/20 border-[#C8A24A]/60 text-[#F7D77E]'
                      : 'bg-[#181B22] border-[#2A303B] text-[#9AA4B2] hover:text-[#EEF1F4]'
                  }`}
                >
                  {formatDutyDateShort(day.date)} ({day.items.length})
                </button>
              ))}
            </div>

            {otherSavedDates.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  value={copySourceDate}
                  onChange={(e) => setCopySourceDate(e.target.value)}
                  aria-label="Выбрать дату для копирования распорядка"
                  className="px-2 py-1 rounded-lg bg-[#181B22] border border-[#2C323E] text-xs text-[#D5DCE6] focus:outline-none focus:border-[#C8A24A]"
                >
                  {otherSavedDates.map((d) => (
                    <option key={d.date} value={d.date}>
                      с {formatDutyDateShort(d.date)} ({d.items.length})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isSaving || !copySourceDate}
                  onClick={() => void handleCopyFromDate()}
                  className="px-2.5 py-1 rounded-lg bg-[#1F242D] border border-[#323946] hover:border-[#C8A24A]/60 text-xs font-medium text-[#D8E0EB] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Copy className="w-3 h-3 text-[#C8A24A]" />
                  <span>Скопировать</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add Event Form */}
      <form
        onSubmit={handleAddItem}
        className="bg-[#13161B] border border-[#262C36] rounded-xl p-3 sm:p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-[#95A0AE] mb-1">
              Время (ЧЧ:ММ)
            </label>
            <input
              type="time"
              required
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#181B20] border border-[#2C323C] text-sm font-mono text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
            />
          </div>

          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-[#95A0AE] mb-1">
              Название мероприятия
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Например: Подъём, Развод на занятия, Обед..."
              className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#181B20] border border-[#2C323C] text-sm text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-50 text-[#111317] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Добавить</span>
            </button>
          </div>
        </div>

        {formError && (
          <p className="text-xs text-red-400 font-medium">{formError}</p>
        )}
      </form>

      {/* Schedule Items List */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-semibold text-[#D6DCE5]">
            Мероприятия на {formatDutyDateShort(selectedDate)}
          </h3>

          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {items.length > 1 && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSortByTime()}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#13161B] border border-[#2C323E] hover:border-[#C8A24A]/60 text-xs font-medium text-[#CBD3DF] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#C8A24A]" />
                  <span>Сортировать по времени</span>
                </button>
              )}

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleClearDay()}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                  confirmClear
                    ? 'bg-red-500/20 border-red-500/60 text-red-200'
                    : 'bg-[#13161B] border-[#2C323E] text-[#A8B2C0] hover:text-red-300 hover:border-red-500/45'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmClear ? 'Подтвердить очистку' : 'Очистить день'}</span>
              </button>
              {confirmClear && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[34px] px-2 py-1 rounded-lg bg-[#13161B] border border-[#2C323E] text-xs text-[#9AA4B2]"
                >
                  Отмена
                </button>
              )}
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className="rounded-xl bg-[#13161B] border border-dashed border-[#2B313C] p-6 text-center">
            <p className="text-sm font-medium text-[#B7C0CE]">
              Распорядок дня на {formatDutyDateShort(selectedDate)} пока пуст
            </p>
            <p className="mt-1 text-xs text-[#7E8796]">
              Добавьте мероприятия выше или скопируйте с другой даты. На табло отобразится «РАСПОРЯДОК ДНЯ НЕ СОСТАВЛЕН».
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item, idx) => {
              const isCurrent = todayResolution?.currentItem?.id === item.id;
              const isNext = todayResolution?.nextItem?.id === item.id;

              if (editingId === item.id) {
                return (
                  <form
                    key={item.id}
                    onSubmit={handleSaveEdit}
                    className="p-3 rounded-xl bg-[#13161B] border border-[#C8A24A]/60 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                  >
                    <input
                      type="time"
                      required
                      value={editTime}
                      onChange={(e) => setEditTime(e.target.value)}
                      className="sm:col-span-3 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#181B20] border border-[#2C323C] text-sm font-mono text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                    />
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="sm:col-span-6 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#181B20] border border-[#2C323C] text-sm text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                    />
                    <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                      <button
                        type="submit"
                        disabled={isSaving}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#C8A24A] text-[#111317] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Сохранить</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Отменить редактирование"
                        className="min-h-[38px] min-w-[38px] rounded-lg bg-[#1A1E26] border border-[#2E3440] text-[#BCC5D1] flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div
                  key={item.id}
                  className={`p-2.5 sm:p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isCurrent
                      ? 'bg-[#C8A24A]/10 border-[#C8A24A]/60'
                      : 'bg-[#13161B] border-[#262C36]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono tabular-nums text-xs text-[#7E8796] w-5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono tabular-nums text-xs font-bold shrink-0 ${
                        isCurrent
                          ? 'bg-[#C8A24A] text-[#111317]'
                          : 'bg-[#1D222B] border border-[#2E3542] text-[#E2E7EE]'
                      }`}
                    >
                      {item.time}
                    </span>
                    <span className="text-sm font-medium text-[#F3F5F8] break-words min-w-0">
                      {item.title}
                    </span>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-md bg-[#C8A24A]/20 text-[#F7D77E] text-[10px] font-bold uppercase tracking-wider shrink-0">
                        Сейчас
                      </span>
                    )}
                    {isNext && (
                      <span className="px-2 py-0.5 rounded-md bg-[#1F2530] text-[#9EB0C5] text-[10px] font-semibold uppercase tracking-wider shrink-0">
                        Далее
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isSaving || idx === 0}
                      onClick={() => void handleMoveItem(idx, -1)}
                      aria-label={`Переместить вверх: ${item.title}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-[#F3F5F8] disabled:opacity-35 flex items-center justify-center transition-colors"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isSaving || idx === items.length - 1}
                      onClick={() => void handleMoveItem(idx, 1)}
                      aria-label={`Переместить вниз: ${item.title}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-[#F3F5F8] disabled:opacity-35 flex items-center justify-center transition-colors"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => startEdit(item)}
                      aria-label={`Редактировать: ${item.title}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-[#F7D77E] hover:border-[#C8A24A]/50 flex items-center justify-center transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleDeleteItem(item.id)}
                      aria-label={`Удалить: ${item.title}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1A1E25] border border-[#2C323E] text-[#B8C1CE] hover:text-red-300 hover:border-red-500/45 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
