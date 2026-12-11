import { DEPARTMENTS, type Department, type OpdRoom, type OpdToken, type PriorityLevel } from '../types/opd';

export const PRIORITY_RANK: Record<PriorityLevel, number> = {
  emergency: 0,
  urgent: 1,
  priority: 2,
  standard: 3,
};

export const PRIORITY_LABEL: Record<PriorityLevel, string> = {
  emergency: 'Emergency',
  urgent: 'Urgent',
  priority: 'Senior / Priority',
  standard: 'Standard',
};

export const PRIORITY_TEXT_CLASS: Record<PriorityLevel, string> = {
  emergency: 'text-red-700 font-semibold',
  urgent: 'text-amber-700 font-semibold',
  priority: 'text-teal-800 font-semibold',
  standard: 'text-slate-600 font-medium',
};

export const STATUS_LABEL: Record<OpdToken['status'], string> = {
  waiting: 'Waiting',
  called: 'Called',
  in_consult: 'In Consult',
  completed: 'Completed',
  cancelled: 'No-Show',
};

export const STATUS_TEXT_CLASS: Record<OpdToken['status'], string> = {
  waiting: 'text-slate-700 font-medium',
  called: 'text-amber-700 font-semibold',
  in_consult: 'text-teal-700 font-semibold',
  completed: 'text-emerald-700 font-medium',
  cancelled: 'text-slate-400 font-medium',
};

export const DEPT_PREFIX: Record<Department, string> = {
  'General Medicine': 'GM',
  Cardiology: 'CD',
  Pediatrics: 'PD',
  Orthopedics: 'OR',
  Gynecology: 'GY',
  ENT: 'EN',
};

export function sortQueueTokens(tokens: OpdToken[]): OpdToken[] {
  return [...tokens].sort((a, b) => {
    const statusOrder = (s: OpdToken['status']) =>
      s === 'in_consult' ? 0 : s === 'called' ? 1 : s === 'waiting' ? 2 : 3;
    const sDiff = statusOrder(a.status) - statusOrder(b.status);
    if (sDiff !== 0) return sDiff;

    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;

    const aTime = a.createdAt?.toMillis?.() ?? 0;
    const bTime = b.createdAt?.toMillis?.() ?? 0;
    return aTime - bTime;
  });
}

export interface RoomLoadMetrics {
  room: OpdRoom;
  waitingTokens: OpdToken[];
  activeToken: OpdToken | null;
  waitingCount: number;
  estWaitMins: number;
}

export function computeRoomLoads(rooms: OpdRoom[], tokens: OpdToken[]): RoomLoadMetrics[] {
  return rooms.map((room) => {
    const roomTokens = sortQueueTokens(tokens.filter((t) => t.roomId === room.id));
    const activeToken =
      roomTokens.find((t) => t.status === 'in_consult' || t.status === 'called') ?? null;
    const waitingTokens = roomTokens.filter((t) => t.status === 'waiting');

    const activeRemaining = activeToken ? Math.max(4, Math.round(activeToken.estimatedConsultMins * 0.5)) : 0;
    const waitingSum = waitingTokens.reduce((sum, t) => sum + t.estimatedConsultMins, 0);
    const breakPenalty = room.status === 'break' ? 15 : 0;
    const estWaitMins = Math.min(360, activeRemaining + waitingSum + breakPenalty);

    return {
      room,
      waitingTokens,
      activeToken,
      waitingCount: waitingTokens.length,
      estWaitMins,
    };
  });
}

export function computeDynamicTokenWait(
  token: OpdToken,
  roomLoads: RoomLoadMetrics[]
): number {
  if (token.status === 'completed' || token.status === 'cancelled') {
    return token.actualWaitMins;
  }
  if (token.status === 'in_consult' || token.status === 'called') {
    return 0;
  }
  const load = roomLoads.find((r) => r.room.id === token.roomId);
  if (!load) return token.estimatedWaitMins;

  const idx = load.waitingTokens.findIndex((t) => t.id === token.id);
  if (idx < 0) return token.estimatedWaitMins;

  const activeRemaining = load.activeToken
    ? Math.max(4, Math.round(load.activeToken.estimatedConsultMins * 0.5))
    : 0;
  const aheadMins = load.waitingTokens
    .slice(0, idx)
    .reduce((sum, t) => sum + t.estimatedConsultMins, 0);
  const breakPenalty = load.room.status === 'break' ? 15 : 0;

  return Math.min(360, activeRemaining + aheadMins + breakPenalty);
}

export function sanitizeDepartment(dept: string): Department {
  return (DEPARTMENTS as readonly string[]).includes(dept)
    ? (dept as Department)
    : 'General Medicine';
}

export function sanitizeString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function generateNextTokenNumber(dept: Department, existingTokens: OpdToken[]): string {
  const prefix = DEPT_PREFIX[dept] || 'OP';
  const sameDeptCount = existingTokens.filter((t) => t.department === dept).length;
  const nextNum = 101 + sameDeptCount + Math.floor(Math.random() * 3);
  return `${prefix}-${nextNum}`;
}

export function createSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
