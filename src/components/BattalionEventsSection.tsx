import { FormEvent, useEffect, useMemo, useState } from 'react';
import { CalendarRange, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  MAX_BATTALION_EVENT_TITLE_LENGTH,
  formatBattalionDateRange,
  getActiveBattalionEvents,
  getBattalionEventStatus,
  sortBattalionEventsForAdmin,
} from '../data/battalionEventsConfig';
import { getAlmatyDateKey } from '../data/dutyRosterConfig';
import { BattalionEvent, BoardState } from '../types/board';

interface BattalionEventsSectionProps {
  state: BoardState;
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
  onNotify: (message: string) => void;
}

export function BattalionEventsSection({
  state,
  onAddBattalionEvent,
  onUpdateBattalionEvent,
  onDeleteBattalionEvent,
  onNotify,
}: BattalionEventsSectionProps) {
  const [todayKey, setTodayKey] = useState<string>(() => getAlmatyDateKey(0));

  // Add form state
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState<string>(() => getAlmatyDateKey(0));
  const [endDate, setEndDate] = useState<string>(() => getAlmatyDateKey(0));
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = getAlmatyDateKey(0);
      setTodayKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeEvents = useMemo(
    () => getActiveBattalionEvents(state.battalionEvents, todayKey),
    [state.battalionEvents, todayKey]
  );

  const sortedEvents = useMemo(
    () => sortBattalionEventsForAdmin(state.battalionEvents, todayKey),
    [state.battalionEvents, todayKey]
  );

  const handleStartDateChange = (value: string) => {
    setStartDate(value);
    if (value && (!endDate || endDate < value)) {
      setEndDate(value);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Введите название мероприятия');
      return;
    }
    if (!startDate || !endDate) {
      setFormError('Укажите дату начала и дату окончания');
      return;
    }
    if (endDate < startDate) {
      setFormError('Дата окончания не может быть раньше даты начала');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    const res = await onAddBattalionEvent({
      title: cleanTitle,
      startDate,
      endDate,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setFormError(res.error || 'Не удалось добавить мероприятие');
      return;
    }

    setTitle('');
    onNotify('Мероприятие добавлено');
  };

  const beginEdit = (event: BattalionEvent) => {
    setEditingId(event.id);
    setEditTitle(event.title);
    setEditStartDate(event.startDate);
    setEditEndDate(event.endDate);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditStartDate('');
    setEditEndDate('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: FormEvent, id: string) => {
    e.preventDefault();
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setEditError('Введите название мероприятия');
      return;
    }
    if (!editStartDate || !editEndDate) {
      setEditError('Укажите дату начала и дату окончания');
      return;
    }
    if (editEndDate < editStartDate) {
      setEditError('Дата окончания не может быть раньше даты начала');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    const res = await onUpdateBattalionEvent(id, {
      title: cleanTitle,
      startDate: editStartDate,
      endDate: editEndDate,
    });
    setIsSavingEdit(false);

    if (!res.ok) {
      setEditError(res.error || 'Не удалось обновить мероприятие');
      return;
    }

    cancelEdit();
    onNotify('Мероприятие обновлено');
  };

  const handleDelete = async (event: BattalionEvent) => {
    setDeletingId(event.id);
    const res = await onDeleteBattalionEvent(event.id);
    setDeletingId(null);
    if (!res.ok) {
      onNotify(res.error || 'Не удалось удалить мероприятие');
      return;
    }
    if (editingId === event.id) {
      cancelEdit();
    }
    onNotify('Мероприятие удалено');
  };

  return (
    <section
      id="section-battalion-events"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-3.5 mb-4 border-b border-[#252A33]">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0 mt-0.5">
            <CalendarRange className="w-4 h-4 text-[#C8A24A]" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
              МЕРОПРИЯТИЯ («СЕЙЧАС В БАТАЛЬОНЕ»)
            </h2>
            <p className="text-xs text-[#8D97A5] mt-0.5">
              Периоды подготовки и основные мероприятия. Показ на табло включается автоматически по датам (Asia/Almaty).
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#14171C] border border-[#282E38] text-xs shrink-0 self-start sm:self-auto">
          <span className="text-[#8D97A5]">Сейчас на табло:</span>
          <span className="font-semibold text-[#C8A24A] tabular-nums">
            {activeEvents.length > 0 ? `${activeEvents.length} актив.` : 'скрыто'}
          </span>
        </div>
      </div>

      {/* Add Battalion Event Form */}
      <form
        onSubmit={handleCreate}
        className="bg-[#14171C] border border-[#262B34] rounded-xl p-3.5 sm:p-4 mb-5 space-y-3"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6 min-w-0">
            <label
              htmlFor="battalion-event-title"
              className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
            >
              Название мероприятия
            </label>
            <input
              id="battalion-event-title"
              type="text"
              maxLength={MAX_BATTALION_EVENT_TITLE_LENGTH}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Базовая общевойсковая подготовка"
              className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#111317] border border-[#2C323C] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:col-span-4 min-w-0">
            <div className="min-w-0">
              <label
                htmlFor="battalion-event-start"
                className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
              >
                Дата начала
              </label>
              <input
                id="battalion-event-start"
                type="date"
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-[#111317] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="battalion-event-end"
                className="block text-xs font-medium text-[#A9B3C1] mb-1.5"
              >
                Дата окончания
              </label>
              <input
                id="battalion-event-end"
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-[#111317] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={isSubmitting || !title.trim()}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none text-[#111317] text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Добавить</span>
            </button>
          </div>
        </div>

        {formError && (
          <p role="alert" className="text-xs text-red-400 font-medium">
            {formError}
          </p>
        )}
      </form>

      {/* List of Battalion Events */}
      {sortedEvents.length === 0 ? (
        <div className="py-8 px-4 text-center bg-[#14171C] border border-[#252A33] rounded-xl">
          <p className="text-sm font-medium text-[#CBD2DC]">
            Мероприятия пока не добавлены
          </p>
          <p className="text-xs text-[#7F8896] mt-1">
            Когда активных мероприятий на текущую дату нет, центральный блок в шапке табло скрывается автоматически.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {sortedEvents.map((event) => {
            const status = getBattalionEventStatus(event, todayKey);
            const isEditing = editingId === event.id;
            const periodLabel = formatBattalionDateRange(event.startDate, event.endDate);

            if (isEditing) {
              return (
                <form
                  key={event.id}
                  onSubmit={(e) => handleSaveEdit(e, event.id)}
                  className="bg-[#1C2028] border border-[#C8A24A]/70 rounded-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2C323D]">
                    <span className="text-xs font-semibold text-[#C8A24A]">
                      Редактирование мероприятия
                    </span>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      aria-label="Отменить редактирование"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#9AA4B2] hover:text-[#EEF1F4] hover:bg-[#272C36]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                    <div className="lg:col-span-6">
                      <input
                        type="text"
                        maxLength={MAX_BATTALION_EVENT_TITLE_LENGTH}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        aria-label="Название мероприятия"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <input
                        type="date"
                        value={editStartDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditStartDate(val);
                          if (val && editEndDate < val) setEditEndDate(val);
                        }}
                        aria-label="Дата начала"
                        className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <input
                        type="date"
                        value={editEndDate}
                        min={editStartDate || undefined}
                        onChange={(e) => setEditEndDate(e.target.value)}
                        aria-label="Дата окончания"
                        className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-[#121418] border border-[#2C323C] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                      />
                    </div>
                  </div>

                  {editError && (
                    <p role="alert" className="text-xs text-red-400 font-medium">
                      {editError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#14171C] border border-[#2D333E] text-xs font-medium text-[#BCC5D1] hover:text-[#F3F5F8]"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingEdit}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#C8A24A] hover:bg-[#D5B25E] text-[#111317] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Сохранить</span>
                    </button>
                  </div>
                </form>
              );
            }

            const statusBadge =
              status === 'active'
                ? {
                    label: 'Идёт сейчас',
                    cls: 'bg-[#C8A24A]/18 border-[#C8A24A]/50 text-[#E5C675]',
                    cardCls: 'bg-[#171B22] border-[#C8A24A]/45',
                  }
                : status === 'upcoming'
                  ? {
                      label: 'Запланировано',
                      cls: 'bg-[#202734] border-[#39455B] text-[#B7C7E2]',
                      cardCls: 'bg-[#14171C] border-[#262B34]',
                    }
                  : {
                      label: 'Завершено',
                      cls: 'bg-[#1A1D23] border-[#2B303A] text-[#7E8794]',
                      cardCls: 'bg-[#13161B] border-[#22262E] opacity-75',
                    };

            return (
              <div
                key={event.id}
                className={`rounded-xl border px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${statusBadge.cardCls}`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${statusBadge.cls}`}
                    >
                      {statusBadge.label}
                    </span>
                    <span className="text-xs font-medium text-[#C8A24A]">
                      {periodLabel}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#7D8796]">
                      ({event.startDate} — {event.endDate})
                    </span>
                  </div>
                  <p className="text-sm sm:text-base font-semibold text-[#F3F5F8] break-words">
                    {event.title}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => beginEdit(event)}
                    aria-label={`Редактировать мероприятие ${event.title}`}
                    className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg bg-[#1A1E25] border border-[#2D333E] text-[#BCC5D1] hover:text-[#F3F5F8] hover:border-[#C8A24A]/50 inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Изменить</span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === event.id}
                    onClick={() => void handleDelete(event)}
                    aria-label={`Удалить мероприятие ${event.title}`}
                    className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg bg-[#1A1E25] border border-[#2D333E] text-[#D48C8C] hover:text-red-300 hover:border-red-500/45 inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Удалить</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
