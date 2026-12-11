import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  computeDynamicTokenWait,
  PRIORITY_LABEL,
  PRIORITY_TEXT_CLASS,
  sortQueueTokens,
  STATUS_LABEL,
  STATUS_TEXT_CLASS,
  type RoomLoadMetrics,
} from '../lib/opdLogic';
import { reassignTokenRoom, updateRoomState, updateTokenStatus } from '../lib/opdService';
import {
  DEPARTMENTS,
  type AiQueueOptimization,
  type AiRebalanceSuggestion,
  type Department,
  type OpdRoom,
  type OpdToken,
} from '../types/opd';

interface Props {
  rooms: OpdRoom[];
  tokens: OpdToken[];
  roomLoads: RoomLoadMetrics[];
  onGoToCheckIn: () => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

export function QueueOverview({
  rooms,
  tokens,
  roomLoads,
  onGoToCheckIn,
  onSeedSample,
  seeding,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<'active' | 'waiting' | 'in_consult' | 'completed' | 'all'>('active');
  const [deptFilter, setDeptFilter] = useState<'all' | Department>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyTokenId, setBusyTokenId] = useState<string | null>(null);
  const [reassigningTokenId, setReassigningTokenId] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [optimization, setOptimization] = useState<AiQueueOptimization | null>(null);
  const [applyingMoveId, setApplyingMoveId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const sortedTokens = useMemo(() => sortQueueTokens(tokens), [tokens]);

  const waitingTokens = useMemo(
    () => sortedTokens.filter((t) => t.status === 'waiting'),
    [sortedTokens]
  );
  const inConsultTokens = useMemo(
    () => sortedTokens.filter((t) => t.status === 'in_consult' || t.status === 'called'),
    [sortedTokens]
  );
  const completedTokens = useMemo(
    () => sortedTokens.filter((t) => t.status === 'completed'),
    [sortedTokens]
  );

  const urgentCount = useMemo(
    () =>
      waitingTokens.filter(
        (t) => t.priority === 'emergency' || t.priority === 'urgent'
      ).length,
    [waitingTokens]
  );

  const medianWaitMins = useMemo(() => {
    const waits = waitingTokens
      .map((t) => computeDynamicTokenWait(t, roomLoads))
      .sort((a, b) => a - b);
    if (waits.length === 0) return 0;
    const mid = Math.floor(waits.length / 2);
    return waits.length % 2 === 0 ? Math.round((waits[mid - 1] + waits[mid]) / 2) : waits[mid];
  }, [waitingTokens, roomLoads]);

  const activeRoomsCount = useMemo(
    () => rooms.filter((r) => r.status !== 'break').length,
    [rooms]
  );

  const filteredTokens = useMemo(() => {
    return sortedTokens.filter((t) => {
      if (statusFilter === 'active' && (t.status === 'completed' || t.status === 'cancelled')) {
        return false;
      }
      if (statusFilter === 'waiting' && t.status !== 'waiting') return false;
      if (statusFilter === 'in_consult' && t.status !== 'in_consult' && t.status !== 'called') {
        return false;
      }
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (deptFilter !== 'all' && t.department !== deptFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.tokenNumber.toLowerCase().includes(q) ||
          t.patientName.toLowerCase().includes(q) ||
          t.doctorName.toLowerCase().includes(q) ||
          t.roomNumber.toLowerCase().includes(q) ||
          t.symptoms.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sortedTokens, statusFilter, deptFilter, searchQuery]);

  const handleRunOptimizer = async () => {
    setAiLoading(true);
    setAiError(null);
    setActionMessage(null);
    try {
      const payload = {
        rooms: roomLoads.map((rl) => ({
          id: rl.room.id,
          roomNumber: rl.room.roomNumber,
          department: rl.room.department,
          doctorName: rl.room.doctorName,
          status: rl.room.status,
          avgConsultMins: rl.room.avgConsultMins,
          waitingCount: rl.waitingCount,
          estWaitMins: rl.estWaitMins,
        })),
        waitingTokens: waitingTokens.map((t) => ({
          id: t.id,
          tokenNumber: t.tokenNumber,
          patientName: t.patientName,
          department: t.department,
          roomId: t.roomId,
          roomNumber: t.roomNumber,
          priority: t.priority,
          estimatedWaitMins: computeDynamicTokenWait(t, roomLoads),
          estimatedConsultMins: t.estimatedConsultMins,
          isSeniorOrMaternal: t.isSeniorOrMaternal,
          symptoms: t.symptoms,
        })),
      };

      const res = await fetch('/api/ai/optimize-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to run AI queue optimizer.');
      }
      setOptimization(data as AiQueueOptimization);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to analyze queue.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplySuggestion = async (suggestion: AiRebalanceSuggestion) => {
    const targetRoom = rooms.find((r) => r.id === suggestion.toRoomId);
    const targetLoad = roomLoads.find((rl) => rl.room.id === suggestion.toRoomId);
    if (!targetRoom) {
      setAiError('Suggested room is no longer active.');
      return;
    }
    setApplyingMoveId(suggestion.tokenId);
    setAiError(null);
    try {
      const nextEst = targetLoad ? targetLoad.estWaitMins : 5;
      await reassignTokenRoom(
        suggestion.tokenId,
        targetRoom,
        nextEst,
        `AI rebalanced from ${suggestion.fromRoomNumber} to ${targetRoom.roomNumber} (~${suggestion.estimatedMinutesSaved}m saved)`
      );
      setActionMessage(
        `Moved ${suggestion.tokenNumber} (${suggestion.patientName}) to ${targetRoom.roomNumber} (${targetRoom.doctorName}).`
      );
      setOptimization((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.filter((s) => s.tokenId !== suggestion.tokenId),
            }
          : null
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to apply rebalance.');
    } finally {
      setApplyingMoveId(null);
    }
  };

  const handleManualReassign = async (token: OpdToken, targetRoomId: string) => {
    const targetRoom = rooms.find((r) => r.id === targetRoomId);
    if (!targetRoom || targetRoom.id === token.roomId) {
      setReassigningTokenId(null);
      return;
    }
    const targetLoad = roomLoads.find((rl) => rl.room.id === targetRoomId);
    setBusyTokenId(token.id);
    try {
      await reassignTokenRoom(
        token.id,
        targetRoom,
        targetLoad ? targetLoad.estWaitMins : 10,
        `Reassigned from ${token.roomNumber} to ${targetRoom.roomNumber}`
      );
      setActionMessage(`Reassigned ${token.tokenNumber} to ${targetRoom.roomNumber}.`);
    } finally {
      setBusyTokenId(null);
      setReassigningTokenId(null);
    }
  };

  const handleStartConsult = async (token: OpdToken) => {
    setBusyTokenId(token.id);
    try {
      const waitMins = computeDynamicTokenWait(token, roomLoads);
      await updateTokenStatus(token, 'in_consult', Math.max(1, waitMins));
      const room = rooms.find((r) => r.id === token.roomId);
      if (room) {
        await updateRoomState(room.id, 'in_consult', token.tokenNumber, room.avgConsultMins);
      }
      setActionMessage(`${token.tokenNumber} is now in consultation at ${token.roomNumber}.`);
    } finally {
      setBusyTokenId(null);
    }
  };

  const handleCompleteConsult = async (token: OpdToken) => {
    setBusyTokenId(token.id);
    try {
      await updateTokenStatus(token, 'completed', token.actualWaitMins || token.estimatedWaitMins);
      const room = rooms.find((r) => r.id === token.roomId);
      if (room && room.currentTokenNumber === token.tokenNumber) {
        await updateRoomState(room.id, 'available', '', room.avgConsultMins);
      }
      setActionMessage(`Completed consultation for ${token.tokenNumber}.`);
    } finally {
      setBusyTokenId(null);
    }
  };

  const handleCancelToken = async (token: OpdToken) => {
    setBusyTokenId(token.id);
    try {
      await updateTokenStatus(token, 'cancelled', 0);
      const room = rooms.find((r) => r.id === token.roomId);
      if (room && room.currentTokenNumber === token.tokenNumber) {
        await updateRoomState(room.id, 'available', '', room.avgConsultMins);
      }
    } finally {
      setBusyTokenId(null);
    }
  };

  if (rooms.length === 0 && tokens.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto mt-8">
        <h2 className="text-xl font-semibold text-slate-900">
          Your hospital OPD floor is ready for shift setup
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto leading-relaxed">
          Load a realistic Indian multi-specialty morning OPD shift (4 consultation rooms across General Medicine, Cardiology, and Pediatrics with 6 live triaged patients) or add your own rooms and check-ins.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onSeedSample}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${seeding ? 'animate-spin' : ''}`} />
            {seeding ? 'Loading Sample OPD Shift...' : 'Load Sample Indian OPD Shift'}
          </button>
          <button
            type="button"
            onClick={onGoToCheckIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Manual Check-In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Column Flat KPI Summary Bar */}
      <section className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Active Waiting Queue</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
              {waitingTokens.length}
            </span>
            <span className="text-xs text-slate-500">
              waiting · {inConsultTokens.length} in consult
            </span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Median Est. Wait Time</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-mono tabular-nums text-2xl font-semibold ${
                medianWaitMins > 25 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {medianWaitMins} min
            </span>
            <span className="text-xs text-slate-500">NABH target &le; 20 min</span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Emergency &amp; Urgent Fast-Track</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-mono tabular-nums text-2xl font-semibold ${
                urgentCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {urgentCount}
            </span>
            <span className="text-xs text-slate-500">prioritized ahead of FIFO</span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">OPD Rooms Active</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
              {activeRoomsCount} / {rooms.length}
            </span>
            <span className="text-xs text-slate-500">{completedTokens.length} completed today</span>
          </div>
        </div>
      </section>

      {/* AI Queue Rebalancer & Wait-Time Advisor */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Wait-Time Optimizer &amp; Load Rebalancer
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Detect congested consultation rooms and shift waiting tokens to open physicians to cut queue delays.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunOptimizer}
            disabled={aiLoading || rooms.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {aiLoading ? 'Analyzing OPD Floor...' : 'Optimize Queue with AI'}
          </button>
        </div>

        {aiError && (
          <div className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {aiError}
          </div>
        )}

        {actionMessage && (
          <div className="mt-4 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
            {actionMessage}
          </div>
        )}

        {optimization && (
          <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm text-slate-800 leading-relaxed max-w-3xl">
                {optimization.overallAssessment}
              </p>
              <div className="flex items-center gap-5 shrink-0 text-xs text-slate-600">
                <div>
                  <span className="text-slate-500">Bottleneck: </span>
                  <span className="font-semibold text-slate-900">{optimization.bottleneckRoom}</span>
                </div>
                <div>
                  <span className="text-slate-500">Projected Savings: </span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700">
                    -{optimization.projectedWaitReductionMins} min avg
                  </span>
                </div>
              </div>
            </div>

            {optimization.suggestions.length === 0 ? (
              <p className="text-sm text-slate-600">
                All active consultation rooms are currently balanced with no immediate transfers required.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {optimization.suggestions.map((s) => (
                  <div
                    key={`${s.tokenId}-${s.toRoomId}`}
                    className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {s.tokenNumber}
                        </span>
                        <span className="font-medium text-slate-800">{s.patientName}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">
                          {s.fromRoomNumber} &rarr; <strong className="text-teal-800">{s.toRoomNumber}</strong> ({s.toDoctorName})
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                          Saves ~{s.estimatedMinutesSaved} min
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">{s.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApplySuggestion(s)}
                      disabled={applyingMoveId === s.tokenId}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      {applyingMoveId === s.tokenId ? 'Moving...' : 'Apply Rebalance'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Live OPD Queue Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['active', 'Active Queue'],
                  ['waiting', 'Waiting'],
                  ['in_consult', 'In Consult'],
                  ['completed', 'Completed'],
                  ['all', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value as 'all' | Department)}
              className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="all">All Departments</option>
              {DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search token, patient, doctor..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4 whitespace-nowrap">Token</th>
                <th className="py-3 px-4">Patient &amp; Clinical Brief</th>
                <th className="py-3 px-4 whitespace-nowrap">Room &amp; Doctor</th>
                <th className="py-3 px-4 whitespace-nowrap">Priority</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Est. Wait</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredTokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No OPD tokens match the current filter.
                  </td>
                </tr>
              ) : (
                filteredTokens.map((token) => {
                  const estWait = computeDynamicTokenWait(token, roomLoads);
                  const isTerminal = token.status === 'completed' || token.status === 'cancelled';

                  return (
                    <tr
                      key={token.id}
                      className="hover:bg-slate-50/80 transition-colors align-top"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-semibold text-slate-900">
                          {token.tokenNumber}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {token.registrationType === 'abha_scan'
                            ? 'ABHA Scan'
                            : token.registrationType === 'online_slot'
                            ? 'Online Slot'
                            : 'Walk-in'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 min-w-[260px] max-w-md">
                        <div className="flex items-center gap-2 text-slate-900 font-medium">
                          <span>{token.patientName}</span>
                          <span className="text-xs font-normal text-slate-500 tabular-nums">
                            {token.age}y · {token.gender}
                            {token.abhaLast4 ? ` · ABHA ••${token.abhaLast4}` : ''}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                          {token.aiSummary || token.symptoms}
                        </p>
                        {token.rebalanceNote && (
                          <p className="text-xs text-teal-800 mt-1">{token.rebalanceNote}</p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{token.roomNumber}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {token.department} · {token.doctorName}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className={`text-xs ${PRIORITY_TEXT_CLASS[token.priority]}`}>
                          {PRIORITY_LABEL[token.priority]}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          ~{token.estimatedConsultMins}m consult
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            token.status === 'waiting' && estWait > 25
                              ? 'text-amber-700'
                              : token.status === 'waiting'
                              ? 'text-slate-900'
                              : 'text-slate-500'
                          }`}
                        >
                          {token.status === 'waiting'
                            ? `${estWait} min`
                            : token.status === 'completed'
                            ? `${token.actualWaitMins} min`
                            : 'Now'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`text-xs ${STATUS_TEXT_CLASS[token.status]}`}>
                          {STATUS_LABEL[token.status]}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {isTerminal ? (
                          <span className="text-xs text-slate-400">Closed</span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {token.status === 'waiting' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyTokenId === token.id}
                                  onClick={() => handleStartConsult(token)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap"
                                >
                                  <Play className="w-3 h-3" />
                                  Call In
                                </button>
                                {reassigningTokenId === token.id ? (
                                  <select
                                    aria-label="Select new consultation room"
                                    defaultValue={token.roomId}
                                    onChange={(e) => handleManualReassign(token, e.target.value)}
                                    onBlur={() => setReassigningTokenId(null)}
                                    className="h-7 px-2 text-xs border border-teal-500 rounded-md bg-white text-slate-800"
                                  >
                                    {rooms.map((r) => (
                                      <option key={r.id} value={r.id}>
                                        {r.roomNumber} ({r.department})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyTokenId === token.id}
                                    onClick={() => setReassigningTokenId(token.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    Move
                                  </button>
                                )}
                              </>
                            )}
                            {(token.status === 'in_consult' || token.status === 'called') && (
                              <button
                                type="button"
                                disabled={busyTokenId === token.id}
                                onClick={() => handleCompleteConsult(token)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Complete
                              </button>
                            )}
                            <button
                              type="button"
                              title="Mark No-Show"
                              disabled={busyTokenId === token.id}
                              onClick={() => handleCancelToken(token)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
