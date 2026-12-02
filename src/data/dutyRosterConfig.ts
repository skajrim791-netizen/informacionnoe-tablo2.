import type {
  DutyDaySchedule,
  DutyGroupKey,
  DutySlotAssignment,
  PersonnelMember,
} from '../types/board.ts';

export const ALMATY_TIMEZONE = 'Asia/Almaty';
export const DUTY_TIMEZONE_OFFSET_MS = 6 * 60 * 60 * 1000; // UTC+06:00
export const DUTY_SWITCHOVER_HOUR = 8;
export const DUTY_SWITCHOVER_MINUTE = 30;
export const DUTY_SWITCHOVER_OFFSET_MS =
  (DUTY_SWITCHOVER_HOUR * 60 + DUTY_SWITCHOVER_MINUTE) * 60 * 1000; // 08:30:00
const DUTY_DAY_MS = 24 * 60 * 60 * 1000;

export const MILITARY_RANKS: readonly string[] = [
  'рядовой',
  'ефрейтор',
  'младший сержант',
  'сержант',
  'старший сержант',
  'старшина',
  'прапорщик',
  'старший прапорщик',
  'лейтенант',
  'старший лейтенант',
  'капитан',
  'майор',
  'подполковник',
  'полковник',
  'служащий',
];

export interface DutyRoleDefinition {
  roleId: string;
  title: string;
  singularTitle: string;
  count: number;
  floor?: 1 | 2 | 3 | 4;
}

export interface DutySlotDefinition {
  slotId: string;
  roleId: string;
  groupKey: DutyGroupKey;
  label: string;
  shortLabel: string;
  floor?: 1 | 2 | 3 | 4;
  slotNumber?: number;
}

export interface DutyGroupDefinition {
  key: DutyGroupKey;
  title: string;
  shortTitle: string;
  roles: DutyRoleDefinition[];
  slots: DutySlotDefinition[];
}

function buildSlots(
  groupKey: DutyGroupKey,
  roles: DutyRoleDefinition[]
): DutySlotDefinition[] {
  const slots: DutySlotDefinition[] = [];
  for (const role of roles) {
    for (let i = 1; i <= role.count; i += 1) {
      const numbered = role.count > 1;
      slots.push({
        slotId: `${role.roleId}_${i}`,
        roleId: role.roleId,
        groupKey,
        label: numbered ? `${role.singularTitle} №${i}` : role.singularTitle,
        shortLabel: numbered ? `${role.singularTitle} №${i}` : role.singularTitle,
        ...(role.floor ? { floor: role.floor } : {}),
        ...(numbered ? { slotNumber: i } : {}),
      });
    }
  }
  return slots;
}

const PART_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'part_duty',
    title: 'Дежурный по части',
    singularTitle: 'Дежурный по части',
    count: 1,
  },
  {
    roleId: 'part_assistant',
    title: 'Помощник дежурного по части',
    singularTitle: 'Помощник дежурного по части',
    count: 1,
  },
];

const PARK_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'park_duty',
    title: 'Дежурный по парку',
    singularTitle: 'Дежурный по парку',
    count: 1,
  },
  {
    roleId: 'park_orderly',
    title: 'Дневальные по парку',
    singularTitle: 'Дневальный по парку',
    count: 2,
  },
];

const KPP_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'kpp_duty',
    title: 'Дежурный по КПП',
    singularTitle: 'Дежурный по КПП',
    count: 1,
  },
  {
    roleId: 'kpp_orderly',
    title: 'Дневальные по КПП',
    singularTitle: 'Дневальный по КПП',
    count: 3,
  },
];

const HQ_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'hq_duty',
    title: 'Дежурный по штабу',
    singularTitle: 'Дежурный по штабу',
    count: 1,
  },
  {
    roleId: 'hq_messenger',
    title: 'Посыльный по штабу',
    singularTitle: 'Посыльный по штабу',
    count: 1,
  },
];

const FLOORS_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'floor1_duty',
    title: 'Дежурный 1-го этажа',
    singularTitle: 'Дежурный 1-го этажа',
    count: 1,
    floor: 1,
  },
  {
    roleId: 'floor1_orderly',
    title: 'Дневальные 1-го этажа',
    singularTitle: 'Дневальный 1-го этажа',
    count: 2,
    floor: 1,
  },
  {
    roleId: 'floor2_duty',
    title: 'Дежурный 2-го этажа',
    singularTitle: 'Дежурный 2-го этажа',
    count: 1,
    floor: 2,
  },
  {
    roleId: 'floor2_orderly',
    title: 'Дневальные 2-го этажа',
    singularTitle: 'Дневальный 2-го этажа',
    count: 2,
    floor: 2,
  },
  {
    roleId: 'floor3_duty',
    title: 'Дежурный 3-го этажа',
    singularTitle: 'Дежурный 3-го этажа',
    count: 1,
    floor: 3,
  },
  {
    roleId: 'floor3_orderly',
    title: 'Дневальные 3-го этажа',
    singularTitle: 'Дневальный 3-го этажа',
    count: 2,
    floor: 3,
  },
  {
    roleId: 'floor4_duty',
    title: 'Дежурный 4-го этажа',
    singularTitle: 'Дежурный 4-го этажа',
    count: 1,
    floor: 4,
  },
  {
    roleId: 'floor4_orderly',
    title: 'Дневальные 4-го этажа',
    singularTitle: 'Дневальный 4-го этажа',
    count: 2,
    floor: 4,
  },
];

const PATROL_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'patrol_duty',
    title: 'Дежурный патруля',
    singularTitle: 'Дежурный патруля',
    count: 1,
  },
  {
    roleId: 'patrol_assistant',
    title: 'Помощники дежурного патруля',
    singularTitle: 'Помощник дежурного патруля',
    count: 2,
  },
];

const GUARD_ROLES: DutyRoleDefinition[] = [
  {
    roleId: 'guard_chief',
    title: 'Начальник караула',
    singularTitle: 'Начальник караула',
    count: 1,
  },
  {
    roleId: 'guard_corporal',
    title: 'Разводящий',
    singularTitle: 'Разводящий',
    count: 1,
  },
  {
    roleId: 'guard_assistant',
    title: 'Помощник начальника караула',
    singularTitle: 'Помощник начальника караула',
    count: 1,
  },
  {
    roleId: 'guard_sentry',
    title: 'Часовые',
    singularTitle: 'Часовой',
    count: 6,
  },
];

export const DUTY_GROUPS: readonly DutyGroupDefinition[] = [
  {
    key: 'part',
    title: 'НАРЯД ПО ЧАСТИ',
    shortTitle: 'ПО ЧАСТИ',
    roles: PART_ROLES,
    slots: buildSlots('part', PART_ROLES),
  },
  {
    key: 'park',
    title: 'НАРЯД ПО ПАРКУ',
    shortTitle: 'ПО ПАРКУ',
    roles: PARK_ROLES,
    slots: buildSlots('park', PARK_ROLES),
  },
  {
    key: 'kpp',
    title: 'НАРЯД ПО КПП',
    shortTitle: 'ПО КПП',
    roles: KPP_ROLES,
    slots: buildSlots('kpp', KPP_ROLES),
  },
  {
    key: 'hq',
    title: 'НАРЯД ПО ШТАБУ',
    shortTitle: 'ПО ШТАБУ',
    roles: HQ_ROLES,
    slots: buildSlots('hq', HQ_ROLES),
  },
  {
    key: 'floors',
    title: 'НАРЯДЫ ПО ЭТАЖАМ',
    shortTitle: 'ПО ЭТАЖАМ',
    roles: FLOORS_ROLES,
    slots: buildSlots('floors', FLOORS_ROLES),
  },
  {
    key: 'patrol',
    title: 'НАРЯД ПАТРУЛЯ',
    shortTitle: 'ПАТРУЛЬ',
    roles: PATROL_ROLES,
    slots: buildSlots('patrol', PATROL_ROLES),
  },
  {
    key: 'guard',
    title: 'КАРАУЛ',
    shortTitle: 'КАРАУЛ',
    roles: GUARD_ROLES,
    slots: buildSlots('guard', GUARD_ROLES),
  },
];

export const DUTY_GROUP_MAP: Record<DutyGroupKey, DutyGroupDefinition> = {
  part: DUTY_GROUPS[0],
  park: DUTY_GROUPS[1],
  kpp: DUTY_GROUPS[2],
  hq: DUTY_GROUPS[3],
  floors: DUTY_GROUPS[4],
  patrol: DUTY_GROUPS[5],
  guard: DUTY_GROUPS[6],
};

// 22 вида должностей, 35 назначаемых мест
export const DUTY_ROLE_COUNT = DUTY_GROUPS.reduce((sum, g) => sum + g.roles.length, 0);
export const DUTY_SLOT_COUNT = DUTY_GROUPS.reduce((sum, g) => sum + g.slots.length, 0);

export function isValidDutyGroupKey(value: unknown): value is DutyGroupKey {
  return (
    value === 'part' ||
    value === 'park' ||
    value === 'kpp' ||
    value === 'hq' ||
    value === 'floors' ||
    value === 'patrol' ||
    value === 'guard'
  );
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function getAlmatyDateKey(offsetDays = 0, baseDate: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: ALMATY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const baseKey = formatter.format(baseDate);
  if (offsetDays === 0) {
    return baseKey;
  }
  const [yStr, mStr, dStr] = baseKey.split('-');
  const shifted = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + offsetDays));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getActiveDutyDateKey(offsetDays = 0, baseDate: Date = new Date()): string {
  const shifted = new Date(
    baseDate.getTime() +
      DUTY_TIMEZONE_OFFSET_MS -
      DUTY_SWITCHOVER_OFFSET_MS +
      offsetDays * DUTY_DAY_MS
  );
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMsUntilNextDutySwitch(baseDate: Date = new Date()): number {
  const shiftedMs =
    baseDate.getTime() + DUTY_TIMEZONE_OFFSET_MS - DUTY_SWITCHOVER_OFFSET_MS;
  const elapsedInShiftMs = ((shiftedMs % DUTY_DAY_MS) + DUTY_DAY_MS) % DUTY_DAY_MS;
  return DUTY_DAY_MS - elapsedInShiftMs;
}

export function formatDutyDateShort(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}.${m}.${y}`;
}

const RU_MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

export function formatDutyDateLongRu(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  const monthIdx = Number(m) - 1;
  return `${Number(d)} ${RU_MONTHS_GENITIVE[monthIdx] ?? m} ${y} г.`;
}

function getInitial(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return '';
  return `${trimmed.charAt(0).toUpperCase()}.`;
}

export function formatPersonnelDisplay(
  member: Pick<PersonnelMember, 'rank' | 'lastName' | 'firstName' | 'middleName'>
): string {
  const rank = member.rank.trim();
  const lastName = member.lastName.trim();
  const firstInitial = getInitial(member.firstName);
  const middleInitial = getInitial(member.middleName);
  const initials = [firstInitial, middleInitial].filter(Boolean).join(' ');
  return [rank, lastName, initials].filter(Boolean).join(' ');
}

export function formatPersonnelFullName(
  member: Pick<PersonnelMember, 'rank' | 'lastName' | 'firstName' | 'middleName'>
): string {
  return [
    member.rank.trim(),
    member.lastName.trim(),
    member.firstName.trim(),
    member.middleName.trim(),
  ]
    .filter(Boolean)
    .join(' ');
}

export function pruneExpiredDutySchedules(
  schedules: DutyDaySchedule[],
  activeDutyDateKey: string = getActiveDutyDateKey(0)
): DutyDaySchedule[] {
  return schedules
    .filter((schedule) => isValidDateKey(schedule.date) && schedule.date >= activeDutyDateKey)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function isGroupComplete(
  groupKey: DutyGroupKey,
  assignments: DutySlotAssignment[] | undefined,
  personnelIds?: Set<string>
): boolean {
  const group = DUTY_GROUP_MAP[groupKey];
  if (!group || !Array.isArray(assignments)) return false;

  const bySlot = new Map<string, string>();
  for (const item of assignments) {
    if (item && typeof item.slotId === 'string' && typeof item.personnelId === 'string') {
      const pid = item.personnelId.trim();
      if (pid) {
        bySlot.set(item.slotId, pid);
      }
    }
  }

  for (const slot of group.slots) {
    const pid = bySlot.get(slot.slotId);
    if (!pid) return false;
    if (personnelIds && !personnelIds.has(pid)) return false;
  }
  return true;
}

export interface DutyValidationResult {
  ok: boolean;
  error?: string;
  normalizedAssignments: DutySlotAssignment[];
  missingSlotIds: string[];
  conflictPersonnelIds: string[];
}

export function validateDutyGroupAssignments(params: {
  date: string;
  groupKey: DutyGroupKey;
  assignments: DutySlotAssignment[];
  personnel: PersonnelMember[];
  existingSchedules: DutyDaySchedule[];
}): DutyValidationResult {
  const { date, groupKey, assignments, personnel, existingSchedules } = params;
  const group = DUTY_GROUP_MAP[groupKey];
  if (!group) {
    return {
      ok: false,
      error: 'Неизвестный тип наряда.',
      normalizedAssignments: [],
      missingSlotIds: [],
      conflictPersonnelIds: [],
    };
  }

  if (!isValidDateKey(date)) {
    return {
      ok: false,
      error: 'Некорректная дата наряда.',
      normalizedAssignments: [],
      missingSlotIds: [],
      conflictPersonnelIds: [],
    };
  }

  const personnelMap = new Map(personnel.map((p) => [p.id, p]));
  const slotValues = new Map<string, string>();
  for (const entry of assignments) {
    if (entry && typeof entry.slotId === 'string' && typeof entry.personnelId === 'string') {
      const pid = entry.personnelId.trim();
      if (pid) {
        slotValues.set(entry.slotId, pid);
      }
    }
  }

  const missingSlotIds: string[] = [];
  const normalizedAssignments: DutySlotAssignment[] = [];

  for (const slot of group.slots) {
    const pid = slotValues.get(slot.slotId) ?? '';
    if (!pid || !personnelMap.has(pid)) {
      missingSlotIds.push(slot.slotId);
    } else {
      normalizedAssignments.push({
        slotId: slot.slotId,
        personnelId: pid,
      });
    }
  }

  if (missingSlotIds.length > 0) {
    return {
      ok: false,
      error: `Нельзя сохранить неполный наряд: не заполнены места (${missingSlotIds.length}).`,
      normalizedAssignments,
      missingSlotIds,
      conflictPersonnelIds: [],
    };
  }

  const conflictPersonnelIds = new Set<string>();
  const seenInCurrentGroup = new Set<string>();
  for (const item of normalizedAssignments) {
    if (seenInCurrentGroup.has(item.personnelId)) {
      conflictPersonnelIds.add(item.personnelId);
    }
    seenInCurrentGroup.add(item.personnelId);
  }

  if (conflictPersonnelIds.size > 0) {
    const firstConflict = personnelMap.get(Array.from(conflictPersonnelIds)[0]);
    const label = firstConflict ? formatPersonnelDisplay(firstConflict) : 'военнослужащий';
    return {
      ok: false,
      error: `Повторное назначение в группе: ${label} выбран на несколько мест.`,
      normalizedAssignments,
      missingSlotIds: [],
      conflictPersonnelIds: Array.from(conflictPersonnelIds),
    };
  }

  const daySchedule = existingSchedules.find((s) => s.date === date);
  if (daySchedule) {
    for (const [otherGroupKey, otherAssignments] of Object.entries(daySchedule.groups)) {
      if (otherGroupKey === groupKey || !Array.isArray(otherAssignments)) continue;
      for (const other of otherAssignments) {
        if (seenInCurrentGroup.has(other.personnelId)) {
          conflictPersonnelIds.add(other.personnelId);
        }
      }
    }
  }

  if (conflictPersonnelIds.size > 0) {
    const firstConflict = personnelMap.get(Array.from(conflictPersonnelIds)[0]);
    const label = firstConflict ? formatPersonnelDisplay(firstConflict) : 'военнослужащий';
    return {
      ok: false,
      error: `Повторное назначение на ${formatDutyDateShort(date)}: ${label} уже назначен в другой наряд на эту дату.`,
      normalizedAssignments,
      missingSlotIds: [],
      conflictPersonnelIds: Array.from(conflictPersonnelIds),
    };
  }

  return {
    ok: true,
    normalizedAssignments,
    missingSlotIds: [],
    conflictPersonnelIds: [],
  };
}

export function getAssignedPersonnelMapForDate(
  schedules: DutyDaySchedule[],
  date: string,
  excludeGroupKey?: DutyGroupKey
): Map<string, { groupKey: DutyGroupKey; groupTitle: string; slotLabel: string }> {
  const result = new Map<
    string,
    { groupKey: DutyGroupKey; groupTitle: string; slotLabel: string }
  >();
  const daySchedule = schedules.find((s) => s.date === date);
  if (!daySchedule) return result;

  for (const group of DUTY_GROUPS) {
    if (excludeGroupKey && group.key === excludeGroupKey) continue;
    const list = daySchedule.groups[group.key];
    if (!Array.isArray(list)) continue;
    const slotMap = new Map(group.slots.map((s) => [s.slotId, s]));
    for (const item of list) {
      const slot = slotMap.get(item.slotId);
      if (item.personnelId && slot) {
        result.set(item.personnelId, {
          groupKey: group.key,
          groupTitle: group.shortTitle,
          slotLabel: slot.label,
        });
      }
    }
  }
  return result;
}
