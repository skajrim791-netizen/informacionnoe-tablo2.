import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cake,
  Calendar,
  Check,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  BIRTHDAY_MONTHS,
  buildBirthMonthDay,
  formatBirthMonthDayRu,
  parseBirthMonthDay,
} from '../data/birthdayConfig';
import {
  DUTY_GROUPS,
  DUTY_GROUP_MAP,
  DUTY_ROLE_COUNT,
  DUTY_SLOT_COUNT,
  MILITARY_RANKS,
  formatDutyDateLongRu,
  formatDutyDateShort,
  formatPersonnelDisplay,
  formatPersonnelFullName,
  getActiveDutyDateKey,
  getAssignedPersonnelMapForDate,
  getMsUntilNextDutySwitch,
  isGroupComplete,
} from '../data/dutyRosterConfig';
import { BoardState, DutyGroupKey, DutySlotAssignment, PersonnelMember } from '../types/board';

interface DutyRosterSectionProps {
  state: BoardState;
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
  onNotify: (message: string) => void;
}

type DutySubTab = 'schedule' | 'personnel';

const CUSTOM_RANK_VALUE = '__custom__';

export function DutyRosterSection({
  state,
  onAddPersonnel,
  onUpdatePersonnel,
  onDeletePersonnel,
  onSaveDutyGroup,
  onDeleteDutyGroup,
  onNotify,
}: DutyRosterSectionProps) {
  const [subTab, setSubTab] = useState<DutySubTab>('schedule');
  const [activeDutyDateKey, setActiveDutyDateKey] = useState<string>(() => getActiveDutyDateKey(0));
  const nextDutyDateKey = useMemo(() => {
    const [y, m, d] = activeDutyDateKey.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  }, [activeDutyDateKey]);

  // Default date for creating a new duty schedule is the upcoming 08:30 UTC+6 duty shift
  const [selectedDate, setSelectedDate] = useState<string>(() => getActiveDutyDateKey(1));
  const [activeGroupKey, setActiveGroupKey] = useState<DutyGroupKey>('part');
  const [draftSlots, setDraftSlots] = useState<Record<string, string>>({});
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [isSavingGroup, setIsSavingGroup] = useState(false);

  // Personnel add form state
  const [rankChoice, setRankChoice] = useState<string>(MILITARY_RANKS[0]);
  const [customRank, setCustomRank] = useState('');
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [birthMonth, setBirthMonth] = useState<number | ''>('');
  const [birthDay, setBirthDay] = useState<number | ''>('');
  const [personnelSearch, setPersonnelSearch] = useState('');
  const [personnelError, setPersonnelError] = useState<string | null>(null);
  const [isSubmittingPersonnel, setIsSubmittingPersonnel] = useState(false);

  // Personnel inline edit state
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editRankChoice, setEditRankChoice] = useState<string>(MILITARY_RANKS[0]);
  const [editCustomRank, setEditCustomRank] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editFirstName, setEditFirstName] = useState('');
  const [editMiddleName, setEditMiddleName] = useState('');
  const [editBirthMonth, setEditBirthMonth] = useState<number | ''>('');
  const [editBirthDay, setEditBirthDay] = useState<number | ''>('');

  // Keep activeDutyDateKey aligned with daily 08:30:00 UTC+06:00 switchover
  useEffect(() => {
    let switchTimeoutId: number | null = null;

    const syncDutyDates = () => {
      const latestActive = getActiveDutyDateKey(0);
      const latestNext = getActiveDutyDateKey(1);
      setActiveDutyDateKey((prev) => (prev === latestActive ? prev : latestActive));
      setSelectedDate((prev) => (prev < latestActive ? latestNext : prev));
    };

    const scheduleNextSwitch = () => {
      if (switchTimeoutId !== null) {
        window.clearTimeout(switchTimeoutId);
      }
      const delayMs = Math.max(50, getMsUntilNextDutySwitch() + 25);
      switchTimeoutId = window.setTimeout(() => {
        syncDutyDates();
        scheduleNextSwitch();
      }, delayMs);
    };

    syncDutyDates();
    scheduleNextSwitch();

    const timer = window.setInterval(syncDutyDates, 15_000);
    const handleWakeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncDutyDates();
      scheduleNextSwitch();
    };

    window.addEventListener('focus', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);

    return () => {
      if (switchTimeoutId !== null) {
        window.clearTimeout(switchTimeoutId);
      }
      window.clearInterval(timer);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
    };
  }, []);

  const sortedPersonnel = useMemo(() => {
    return [...state.personnel].sort((a, b) => {
      const ln = a.lastName.localeCompare(b.lastName, 'ru');
      if (ln !== 0) return ln;
      return a.firstName.localeCompare(b.firstName, 'ru');
    });
  }, [state.personnel]);

  const personnelById = useMemo(
    () => new Map(state.personnel.map((p) => [p.id, p])),
    [state.personnel]
  );

  const personnelIdSet = useMemo(
    () => new Set(state.personnel.map((p) => p.id)),
    [state.personnel]
  );

  const selectedDaySchedule = useMemo(
    () => state.dutySchedules.find((s) => s.date === selectedDate),
    [state.dutySchedules, selectedDate]
  );

  const activeGroup = DUTY_GROUP_MAP[activeGroupKey];

  // Hydrate draftSlots when date, activeGroupKey, or saved schedule changes
  useEffect(() => {
    const savedList = selectedDaySchedule?.groups[activeGroupKey] ?? [];
    const nextDraft: Record<string, string> = {};
    for (const slot of activeGroup.slots) {
      const matched = savedList.find((item) => item.slotId === slot.slotId);
      nextDraft[slot.slotId] =
        matched && personnelIdSet.has(matched.personnelId) ? matched.personnelId : '';
    }
    setDraftSlots(nextDraft);
    setScheduleError(null);
  }, [selectedDate, activeGroupKey, selectedDaySchedule, activeGroup.slots, personnelIdSet]);

  // Personnel already assigned in OTHER groups on selectedDate
  const assignedInOtherGroups = useMemo(
    () => getAssignedPersonnelMapForDate(state.dutySchedules, selectedDate, activeGroupKey),
    [state.dutySchedules, selectedDate, activeGroupKey]
  );

  // Personnel selected inside the CURRENT draft (slotId -> personnelId)
  const selectedInCurrentDraft = useMemo(() => {
    const map = new Map<string, string>(); // personnelId -> slotId
    for (const [slotId, pid] of Object.entries(draftSlots)) {
      if (pid) {
        map.set(pid, slotId);
      }
    }
    return map;
  }, [draftSlots]);

  const filledInActiveDraft = useMemo(
    () => activeGroup.slots.filter((slot) => Boolean(draftSlots[slot.slotId])).length,
    [activeGroup.slots, draftSlots]
  );
  const missingInActiveDraft = activeGroup.slots.length - filledInActiveDraft;
  const isSavedActiveGroup = isGroupComplete(
    activeGroupKey,
    selectedDaySchedule?.groups[activeGroupKey],
    personnelIdSet
  );

  // Overview stats for selectedDate across all 35 places
  const dateStats = useMemo(() => {
    let filledSlots = 0;
    let completedGroups = 0;
    for (const group of DUTY_GROUPS) {
      const savedList = selectedDaySchedule?.groups[group.key];
      if (isGroupComplete(group.key, savedList, personnelIdSet)) {
        filledSlots += group.slots.length;
        completedGroups += 1;
      }
    }
    return { filledSlots, completedGroups };
  }, [selectedDaySchedule, personnelIdSet]);

  const handleSlotChange = (slotId: string, personnelId: string) => {
    setScheduleError(null);
    setDraftSlots((prev) => ({
      ...prev,
      [slotId]: personnelId,
    }));
  };

  const handleSaveGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (missingInActiveDraft > 0 || isSavingGroup) {
      setScheduleError(
        `Нельзя сохранить неполный наряд: не заполнено мест — ${missingInActiveDraft}.`
      );
      return;
    }

    setScheduleError(null);
    setIsSavingGroup(true);
    const assignments: DutySlotAssignment[] = activeGroup.slots.map((slot) => ({
      slotId: slot.slotId,
      personnelId: draftSlots[slot.slotId] || '',
    }));

    const result = await onSaveDutyGroup(selectedDate, activeGroupKey, assignments);
    setIsSavingGroup(false);

    if (!result.ok) {
      setScheduleError(result.error || 'Не удалось сохранить наряд');
      return;
    }

    onNotify(`${activeGroup.title} на ${formatDutyDateShort(selectedDate)} сохранён`);
  };

  const handleDeleteGroup = async () => {
    if (isSavingGroup) return;
    setScheduleError(null);
    setIsSavingGroup(true);
    const result = await onDeleteDutyGroup(selectedDate, activeGroupKey);
    setIsSavingGroup(false);
    if (!result.ok) {
      setScheduleError(result.error || 'Не удалось снять наряд');
      return;
    }
    onNotify(`${activeGroup.title} на ${formatDutyDateShort(selectedDate)} снят`);
  };

  const resolvedRank = rankChoice === CUSTOM_RANK_VALUE ? customRank.trim() : rankChoice;
  const previewMemberText = formatPersonnelDisplay({
    rank: resolvedRank || 'звание',
    lastName: lastName.trim() || 'Фамилия',
    firstName: firstName.trim() || 'Имя',
    middleName: middleName.trim(),
  });

  const maxDaysAdd =
    typeof birthMonth === 'number' ? BIRTHDAY_MONTHS[birthMonth - 1]?.maxDays ?? 31 : 31;
  const maxDaysEdit =
    typeof editBirthMonth === 'number'
      ? BIRTHDAY_MONTHS[editBirthMonth - 1]?.maxDays ?? 31
      : 31;

  useEffect(() => {
    if (typeof birthDay === 'number' && birthDay > maxDaysAdd) {
      setBirthDay(maxDaysAdd);
    }
  }, [birthDay, maxDaysAdd]);

  useEffect(() => {
    if (typeof editBirthDay === 'number' && editBirthDay > maxDaysEdit) {
      setEditBirthDay(maxDaysEdit);
    }
  }, [editBirthDay, maxDaysEdit]);

  const handleAddPersonnelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingPersonnel) return;
    setPersonnelError(null);
    if (!resolvedRank || !lastName.trim() || !firstName.trim()) {
      setPersonnelError('Заполните воинское звание, фамилию и имя.');
      return;
    }
    if ((birthMonth === '' && birthDay !== '') || (birthMonth !== '' && birthDay === '')) {
      setPersonnelError('Укажите и месяц, и день рождения (или оставьте оба поля пустыми).');
      return;
    }
    const birthMonthDay = buildBirthMonthDay(birthMonth, birthDay);
    if (birthMonth !== '' && !birthMonthDay) {
      setPersonnelError('Некорректная дата рождения.');
      return;
    }

    setIsSubmittingPersonnel(true);
    const res = await onAddPersonnel({
      rank: resolvedRank,
      lastName,
      firstName,
      middleName,
      ...(birthMonthDay ? { birthMonthDay } : {}),
    });
    setIsSubmittingPersonnel(false);
    if (!res.ok) {
      setPersonnelError(res.error || 'Не удалось добавить военнослужащего');
      return;
    }
    setLastName('');
    setFirstName('');
    setMiddleName('');
    setBirthMonth('');
    setBirthDay('');
    if (rankChoice === CUSTOM_RANK_VALUE) {
      setCustomRank('');
    }
    onNotify('Военнослужащий добавлен в справочник');
  };

  const startEditPersonnel = (member: PersonnelMember) => {
    setPersonnelError(null);
    setEditingMemberId(member.id);
    if (MILITARY_RANKS.includes(member.rank)) {
      setEditRankChoice(member.rank);
      setEditCustomRank('');
    } else {
      setEditRankChoice(CUSTOM_RANK_VALUE);
      setEditCustomRank(member.rank);
    }
    setEditLastName(member.lastName);
    setEditFirstName(member.firstName);
    setEditMiddleName(member.middleName);
    const parsed = parseBirthMonthDay(member.birthMonthDay);
    setEditBirthMonth(parsed ? parsed.month : '');
    setEditBirthDay(parsed ? parsed.day : '');
  };

  const cancelEditPersonnel = () => {
    setEditingMemberId(null);
    setEditCustomRank('');
    setEditLastName('');
    setEditFirstName('');
    setEditMiddleName('');
    setEditBirthMonth('');
    setEditBirthDay('');
  };

  const handleSaveEditPersonnel = async (e: FormEvent, id: string) => {
    e.preventDefault();
    const finalRank =
      editRankChoice === CUSTOM_RANK_VALUE ? editCustomRank.trim() : editRankChoice;
    if (!finalRank || !editLastName.trim() || !editFirstName.trim()) {
      setPersonnelError('Укажите воинское звание, фамилию и имя.');
      return;
    }
    if (
      (editBirthMonth === '' && editBirthDay !== '') ||
      (editBirthMonth !== '' && editBirthDay === '')
    ) {
      setPersonnelError('Укажите и месяц, и день рождения (или очистите оба поля).');
      return;
    }
    const birthMonthDay = buildBirthMonthDay(editBirthMonth, editBirthDay);
    if (editBirthMonth !== '' && !birthMonthDay) {
      setPersonnelError('Некорректная дата рождения.');
      return;
    }

    const res = await onUpdatePersonnel(id, {
      rank: finalRank,
      lastName: editLastName,
      firstName: editFirstName,
      middleName: editMiddleName,
      birthMonthDay: birthMonthDay || '',
    });
    if (!res.ok) {
      setPersonnelError(res.error || 'Не удалось обновить данные');
      return;
    }
    setEditingMemberId(null);
    onNotify('Данные военнослужащего обновлены');
  };

  const handleRemovePersonnel = async (member: PersonnelMember) => {
    setPersonnelError(null);
    const res = await onDeletePersonnel(member.id);
    if (!res.ok) {
      setPersonnelError(res.error || 'Не удалось удалить военнослужащего');
      return;
    }
    if (editingMemberId === member.id) {
      cancelEditPersonnel();
    }
    onNotify(`Удалён из справочника: ${formatPersonnelDisplay(member)}`);
  };

  const filteredPersonnel = useMemo(() => {
    const q = personnelSearch.trim().toLowerCase();
    if (!q) return sortedPersonnel;
    return sortedPersonnel.filter((p) => {
      const full = formatPersonnelFullName(p).toLowerCase();
      return full.includes(q);
    });
  }, [sortedPersonnel, personnelSearch]);

  const renderSlotControl = (slotId: string, label: string) => {
    const selectedPid = draftSlots[slotId] || '';
    const isMissing = !selectedPid;
    return (
      <div
        key={slotId}
        className={`p-3 rounded-xl border transition-colors ${
          isMissing
            ? 'bg-[#1D1914] border-amber-500/45'
            : 'bg-[#13161B] border-[#2B313C]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor={`slot-${slotId}`}
            className="text-xs font-semibold text-[#E8EDF4] leading-snug"
          >
            {label}
          </label>
          {isMissing ? (
            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 whitespace-nowrap shrink-0">
              Не назначено
            </span>
          ) : (
            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-[#7C9070]/15 border border-[#7C9070]/40 text-[#B4CCA6] whitespace-nowrap shrink-0">
              Выбрано
            </span>
          )}
        </div>

        <select
          id={`slot-${slotId}`}
          value={selectedPid}
          onChange={(e) => handleSlotChange(slotId, e.target.value)}
          disabled={sortedPersonnel.length === 0 || isSavingGroup}
          className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A] disabled:opacity-50"
        >
          <option value="">
            {sortedPersonnel.length === 0
              ? 'Сначала добавьте военнослужащих в справочник'
              : '— Выберите военнослужащего —'}
          </option>
          {sortedPersonnel.map((person) => {
            const busyOtherGroup = assignedInOtherGroups.get(person.id);
            const busySameGroupSlot = selectedInCurrentDraft.get(person.id);
            const isBusyElsewhereInDraft =
              Boolean(busySameGroupSlot) && busySameGroupSlot !== slotId;
            const isDisabled = Boolean(busyOtherGroup) || isBusyElsewhereInDraft;
            const display = formatPersonnelDisplay(person);
            const suffix = busyOtherGroup
              ? ` (в наряде: ${busyOtherGroup.groupTitle})`
              : isBusyElsewhereInDraft
                ? ' (уже выбран в этом наряде)'
                : '';

            return (
              <option key={person.id} value={person.id} disabled={isDisabled}>
                {display}
                {suffix}
              </option>
            );
          })}
        </select>
      </div>
    );
  };

  return (
    <section
      id="section-duty"
      className="bg-[#181B20] border border-[#2A2F38] rounded-xl p-4 sm:p-5 min-w-0"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-4 border-b border-[#252A33]">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#C8A24A] shrink-0" />
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
              ГРАФИК НАРЯДОВ
            </h2>
          </div>
          <p className="text-xs text-[#8D97A5] mt-0.5 tabular-nums">
            {DUTY_ROLE_COUNT} вида должностей · {DUTY_SLOT_COUNT} назначаемых мест · В базе:{' '}
            {state.personnel.length} чел.
          </p>
        </div>

        {/* Sub-tab Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#121418] border border-[#262B33] rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('schedule')}
            className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
              subTab === 'schedule'
                ? 'bg-[#C8A24A] text-[#111317]'
                : 'text-[#9BA5B4] hover:text-[#F3F5F8]'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>Назначение наряда</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('personnel')}
            className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
              subTab === 'personnel'
                ? 'bg-[#C8A24A] text-[#111317]'
                : 'text-[#9BA5B4] hover:text-[#F3F5F8]'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Справочник ({state.personnel.length})</span>
          </button>
        </div>
      </div>

      {subTab === 'schedule' ? (
        <div className="space-y-4">
          {/* Date Selection (aligned with daily 08:30 UTC+6 duty switchover) */}
          <div className="p-3.5 rounded-xl bg-[#13161B] border border-[#262C36] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <p className="text-xs font-semibold text-[#D6DCE5]">
                  Дата заступления в наряд
                </p>
                <p className="text-xs text-[#8D97A5] mt-0.5">
                  Смена суточного наряда в 08:30 (UTC+6). По умолчанию — следующий наряд ({formatDutyDateLongRu(nextDutyDateKey)})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDate(nextDutyDateKey)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedDate === nextDutyDateKey
                      ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                      : 'bg-[#181C23] border-[#2E3440] text-[#CBD3DF] hover:bg-[#222731]'
                  }`}
                >
                  Следующий ({formatDutyDateShort(nextDutyDateKey)})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(activeDutyDateKey)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedDate === activeDutyDateKey
                      ? 'bg-[#C8A24A] border-[#C8A24A] text-[#111317]'
                      : 'bg-[#181C23] border-[#2E3440] text-[#CBD3DF] hover:bg-[#222731]'
                  }`}
                >
                  Текущий ({formatDutyDateShort(activeDutyDateKey)})
                </button>
                <input
                  type="date"
                  min={activeDutyDateKey}
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value && e.target.value >= activeDutyDateKey) {
                      setSelectedDate(e.target.value);
                    }
                  }}
                  aria-label="Выбрать дату наряда"
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-mono bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                />
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#222730] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#A8B2C0]">
                Выбранная дата:{' '}
                <strong className="text-[#F3F5F8]">
                  {formatDutyDateLongRu(selectedDate)}
                </strong>
                {selectedDate === activeDutyDateKey
                  ? ' (сейчас на табло)'
                  : selectedDate === nextDutyDateKey
                    ? ' (следующий наряд с 08:30)'
                    : ''}
              </span>
              <span className="font-mono tabular-nums text-[#C8A24A] font-semibold">
                Утверждено мест: {dateStats.filledSlots} / {DUTY_SLOT_COUNT} · Нарядов:{' '}
                {dateStats.completedGroups} / {DUTY_GROUPS.length}
              </span>
            </div>
          </div>

          {state.personnel.length === 0 && (
            <div className="p-3.5 rounded-xl bg-[#221C13] border border-[#C8A24A]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[#F0DAA0]">
                Справочник военнослужащих пуст. Добавьте личный состав, чтобы назначать в наряд.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('personnel')}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#C8A24A] text-[#111317] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                <span>Открыть справочник</span>
              </button>
            </div>
          )}

          {/* 7 Duty Group Selector Pills */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {DUTY_GROUPS.map((group) => {
              const isSelected = group.key === activeGroupKey;
              const isComplete = isGroupComplete(
                group.key,
                selectedDaySchedule?.groups[group.key],
                personnelIdSet
              );
              const savedCount = isComplete ? group.slots.length : 0;

              return (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => setActiveGroupKey(group.key)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'bg-[#21252E] border-[#C8A24A]'
                      : 'bg-[#13161B] border-[#282D37] hover:bg-[#1B1F27]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-bold tracking-wide truncate ${
                        isSelected ? 'text-[#F7F9FB]' : 'text-[#D6DCE5]'
                      }`}
                    >
                      {group.title}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[10px] font-bold shrink-0 ${
                        isComplete
                          ? 'bg-[#7C9070]/20 border border-[#7C9070]/50 text-[#B9D4A9]'
                          : 'bg-[#222731] border border-[#343C4A] text-[#9BA5B4]'
                      }`}
                    >
                      {savedCount}/{group.slots.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8D97A5] mt-1">
                    {isComplete
                      ? 'Наряд укомплектован'
                      : `Свободно мест: ${group.slots.length}`}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Active Group Assignment Form */}
          <form
            onSubmit={handleSaveGroup}
            className="p-4 rounded-xl bg-[#13161B] border border-[#2B313C] space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#242A34]">
              <div>
                <h3 className="font-display text-base sm:text-lg font-semibold tracking-wide text-[#F4F6F9]">
                  {activeGroup.title}
                </h3>
                <p className="text-xs text-[#949FAE] mt-0.5 tabular-nums">
                  Должностей: {activeGroup.roles.length} · Назначаемых мест:{' '}
                  {activeGroup.slots.length} · Заполнено: {filledInActiveDraft} из{' '}
                  {activeGroup.slots.length}
                </p>
              </div>
              {isSavedActiveGroup && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#7C9070]/15 border border-[#7C9070]/45 text-xs font-semibold text-[#B9D4A9] self-start sm:self-auto">
                  <Check className="w-3.5 h-3.5" />
                  <span>Сохранено на {formatDutyDateShort(selectedDate)}</span>
                </span>
              )}
            </div>

            {/* Render all numbered slots for the active group */}
            {activeGroup.key === 'floors' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {([1, 2, 3, 4] as const).map((floorNum) => {
                  const floorSlots = activeGroup.slots.filter((s) => s.floor === floorNum);
                  return (
                    <div
                      key={floorNum}
                      className="p-3 rounded-xl bg-[#171B22] border border-[#282F3B] space-y-2.5"
                    >
                      <div className="flex items-center justify-between pb-1.5 border-b border-[#232934]">
                        <span className="text-xs font-bold tracking-wider text-[#C8A24A] uppercase">
                          {floorNum}-й этаж
                        </span>
                        <span className="font-mono text-[11px] text-[#8E98A6]">
                          3 места
                        </span>
                      </div>
                      <div className="space-y-2">
                        {floorSlots.map((slot) => renderSlotControl(slot.slotId, slot.label))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeGroup.slots.map((slot) => renderSlotControl(slot.slotId, slot.label))}
              </div>
            )}

            {/* Incomplete warning */}
            {missingInActiveDraft > 0 && (
              <div className="px-3.5 py-2.5 rounded-xl bg-[#241C13] border border-amber-500/45 flex items-center gap-2.5 text-xs sm:text-sm text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Незаполненных должностей: <strong>{missingInActiveDraft}</strong>. Для
                  сохранения наряда назначьте военнослужащих на все места.
                </span>
              </div>
            )}

            {scheduleError && (
              <p
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-[#2A1719] border border-[#D94848]/50 text-xs sm:text-sm text-[#FFC9C9]"
              >
                {scheduleError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              {isSavedActiveGroup && (
                <button
                  type="button"
                  onClick={() => void handleDeleteGroup()}
                  disabled={isSavingGroup}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#1A1D24] border border-[#323946] hover:border-red-500/50 hover:text-red-300 text-xs sm:text-sm font-medium text-[#B8C1CE] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Снять наряд</span>
                </button>
              )}

              <button
                type="submit"
                disabled={missingInActiveDraft > 0 || isSavingGroup}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 disabled:pointer-events-none text-[#111317] text-sm font-bold inline-flex items-center justify-center gap-2 transition-all"
              >
                <Check className="w-4 h-4" />
                <span>
                  {isSavingGroup
                    ? 'Сохранение...'
                    : `Сохранить ${activeGroup.title.toLowerCase()}`}
                </span>
              </button>
            </div>
          </form>

          {/* Compact Read-Only Summary of All 35 Places for Selected Date */}
          <div className="p-3.5 rounded-xl bg-[#13161B] border border-[#262C36] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold tracking-wider uppercase text-[#C8A24A]">
                Сводка на {formatDutyDateShort(selectedDate)} (все 35 мест)
              </h4>
              <span className="font-mono tabular-nums text-xs text-[#95A0AE]">
                {dateStats.filledSlots} / {DUTY_SLOT_COUNT}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {DUTY_GROUPS.map((group) => {
                const savedList = selectedDaySchedule?.groups[group.key] ?? [];
                const complete = isGroupComplete(group.key, savedList, personnelIdSet);
                return (
                  <div
                    key={group.key}
                    className="p-2.5 rounded-lg bg-[#171B22] border border-[#252B36]"
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#222833]">
                      <span className="text-xs font-semibold text-[#E8EDF4]">
                        {group.title}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold ${
                          complete ? 'text-[#A8C996]' : 'text-amber-300'
                        }`}
                      >
                        {complete ? 'Утверждён' : 'Не заполнен'}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {group.slots.map((slot) => {
                        const match = savedList.find((x) => x.slotId === slot.slotId);
                        const person = match ? personnelById.get(match.personnelId) : undefined;
                        return (
                          <div
                            key={slot.slotId}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="text-[#8E98A6] truncate">{slot.label}</span>
                            <span
                              className={`font-medium shrink-0 ${
                                person ? 'text-[#ECEFF4]' : 'text-amber-300/80'
                              }`}
                            >
                              {person ? formatPersonnelDisplay(person) : '— не назначено —'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Sub-tab 2: Permanent Personnel Directory */
        <div className="space-y-4">
          <form
            onSubmit={handleAddPersonnelSubmit}
            className="p-4 rounded-xl bg-[#13161B] border border-[#2B313C] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F3F5F8]">
                Добавить военнослужащего в справочник
              </h3>
              <span className="text-xs text-[#8D97A5]">Сохраняется постоянно</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label
                  htmlFor="pers-rank"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Воинское звание
                </label>
                <select
                  id="pers-rank"
                  value={rankChoice}
                  onChange={(e) => setRankChoice(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                >
                  {MILITARY_RANKS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value={CUSTOM_RANK_VALUE}>Другое звание...</option>
                </select>
                {rankChoice === CUSTOM_RANK_VALUE && (
                  <input
                    type="text"
                    required
                    value={customRank}
                    onChange={(e) => setCustomRank(e.target.value)}
                    placeholder="Введите звание"
                    className="mt-2 w-full min-h-[42px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                  />
                )}
              </div>

              <div>
                <label
                  htmlFor="pers-lastname"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Фамилия
                </label>
                <input
                  id="pers-lastname"
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Иванов"
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                />
              </div>

              <div>
                <label
                  htmlFor="pers-firstname"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Имя
                </label>
                <input
                  id="pers-firstname"
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Алексей"
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                />
              </div>

              <div>
                <label
                  htmlFor="pers-middlename"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Отчество
                </label>
                <input
                  id="pers-middlename"
                  type="text"
                  value={middleName}
                  onChange={(e) => setMiddleName(e.target.value)}
                  placeholder="Сергеевич"
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label
                  htmlFor="pers-birth-month"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  Месяц рождения (необязательно)
                </label>
                <select
                  id="pers-birth-month"
                  value={birthMonth}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBirthMonth(v ? Number(v) : '');
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                >
                  <option value="">— Не указан —</option>
                  {BIRTHDAY_MONTHS.map((m) => (
                    <option key={m.month} value={m.month}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="pers-birth-day"
                  className="block text-xs font-medium text-[#A9B3C1] mb-1"
                >
                  День рождения
                </label>
                <select
                  id="pers-birth-day"
                  value={birthDay}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBirthDay(v ? Number(v) : '');
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#101216] border border-[#2F3643] rounded-lg text-[#F3F5F8] focus:outline-none focus:border-[#C8A24A]"
                >
                  <option value="">— День —</option>
                  {Array.from({ length: maxDaysAdd }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[#9AA4B2]">
                Отображение на табло:{' '}
                <span className="font-semibold text-[#C8A24A]">{previewMemberText}</span>
              </p>
              <button
                type="submit"
                disabled={isSubmittingPersonnel || !resolvedRank || !lastName.trim() || !firstName.trim()}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#C8A24A] hover:bg-[#D5B25E] disabled:opacity-45 disabled:pointer-events-none text-[#111317] text-sm font-bold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Добавить в справочник</span>
              </button>
            </div>
          </form>

          {personnelError && (
            <p
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-[#2A1719] border border-[#D94848]/50 text-xs sm:text-sm text-[#FFC9C9]"
            >
              {personnelError}
            </p>
          )}

          {/* Personnel Search & List */}
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#7E8796] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={personnelSearch}
                onChange={(e) => setPersonnelSearch(e.target.value)}
                placeholder="Поиск по фамилии или званию..."
                aria-label="Поиск военнослужащего"
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[#13161B] border border-[#2A303B] rounded-xl text-[#F3F5F8] placeholder:text-[#636C7A] focus:outline-none focus:border-[#C8A24A]"
              />
            </div>

            {filteredPersonnel.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-[#13161B] border border-[#252B35]">
                <p className="text-sm font-medium text-[#CBD2DC]">
                  {state.personnel.length === 0
                    ? 'Справочник военнослужащих пока пуст'
                    : 'По запросу военнослужащие не найдены'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredPersonnel.map((member) => {
                  const isEditing = editingMemberId === member.id;
                  if (isEditing) {
                    return (
                      <form
                        key={member.id}
                        onSubmit={(e) => void handleSaveEditPersonnel(e, member.id)}
                        className="p-3.5 rounded-xl bg-[#1B2028] border border-[#C8A24A]/70 space-y-2.5 md:col-span-2"
                      >
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#2C3340]">
                          <span className="text-xs font-semibold text-[#C8A24A]">
                            Редактирование военнослужащего
                          </span>
                          <button
                            type="button"
                            onClick={cancelEditPersonnel}
                            aria-label="Отменить редактирование"
                            className="p-1.5 rounded-lg text-[#9AA4B2] hover:text-[#F3F5F8]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                          <div>
                            <select
                              value={editRankChoice}
                              onChange={(e) => setEditRankChoice(e.target.value)}
                              aria-label="Звание"
                              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                            >
                              {MILITARY_RANKS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                              <option value={CUSTOM_RANK_VALUE}>Другое звание...</option>
                            </select>
                            {editRankChoice === CUSTOM_RANK_VALUE && (
                              <input
                                type="text"
                                required
                                value={editCustomRank}
                                onChange={(e) => setEditCustomRank(e.target.value)}
                                placeholder="Введите звание"
                                className="mt-1.5 w-full min-h-[40px] px-3 py-1.5 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                              />
                            )}
                          </div>
                          <input
                            type="text"
                            required
                            value={editLastName}
                            onChange={(e) => setEditLastName(e.target.value)}
                            placeholder="Фамилия"
                            aria-label="Фамилия"
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                          />
                          <input
                            type="text"
                            required
                            value={editFirstName}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            placeholder="Имя"
                            aria-label="Имя"
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                          />
                          <input
                            type="text"
                            value={editMiddleName}
                            onChange={(e) => setEditMiddleName(e.target.value)}
                            placeholder="Отчество"
                            aria-label="Отчество"
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                          />
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <select
                            value={editBirthMonth}
                            onChange={(e) => {
                              const v = e.target.value;
                              setEditBirthMonth(v ? Number(v) : '');
                            }}
                            aria-label="Месяц рождения"
                            className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                          >
                            <option value="">— Месяц рождения —</option>
                            {BIRTHDAY_MONTHS.map((m) => (
                              <option key={m.month} value={m.month}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={editBirthDay}
                            onChange={(e) => {
                              const v = e.target.value;
                              setEditBirthDay(v ? Number(v) : '');
                            }}
                            aria-label="День рождения"
                            className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-[#111419] border border-[#2F3643] rounded-lg text-[#F3F5F8]"
                          >
                            <option value="">— День —</option>
                            {Array.from({ length: maxDaysEdit }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelEditPersonnel}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#13161B] border border-[#2E3440] text-xs font-medium text-[#B8C1CE]"
                          >
                            Отмена
                          </button>
                          <button
                            type="submit"
                            className="min-h-[40px] px-4 py-1.5 rounded-lg bg-[#C8A24A] text-[#111317] text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Сохранить</span>
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={member.id}
                      className="p-3 rounded-xl bg-[#13161B] border border-[#282E38] flex items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F2F5F9] truncate">
                          {formatPersonnelDisplay(member)}
                        </p>
                        <p className="text-xs text-[#8D97A5] truncate mt-0.5">
                          {formatPersonnelFullName(member)}
                        </p>
                        {member.birthMonthDay && (
                          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C8A24A] mt-0.5">
                            <Cake className="w-3 h-3 shrink-0" />
                            <span>День рождения: {formatBirthMonthDayRu(member.birthMonthDay)}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditPersonnel(member)}
                          aria-label={`Редактировать: ${formatPersonnelDisplay(member)}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#191D24] border border-[#2C323E] text-[#B8C2D0] hover:text-[#F3F5F8] hover:border-[#C8A24A]/60 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemovePersonnel(member)}
                          aria-label={`Удалить: ${formatPersonnelDisplay(member)}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#191D24] border border-[#2C323E] text-[#9AA4B2] hover:text-red-300 hover:border-red-500/50 hover:bg-red-500/10 transition-colors"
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
        </div>
      )}
    </section>
  );
}
