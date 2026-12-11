import { useState } from 'react';
import {
  CheckCircle2,
  Coffee,
  Play,
  Plus,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeDynamicTokenWait,
  PRIORITY_LABEL,
  PRIORITY_TEXT_CLASS,
  type RoomLoadMetrics,
} from '../lib/opdLogic';
import {
  createOpdRoom,
  deleteOpdRoom,
  updateRoomState,
  updateTokenStatus,
} from '../lib/opdService';
import { DEPARTMENTS, type Department, type OpdRoom } from '../types/opd';

interface Props {
  uid: string;
  rooms: OpdRoom[];
  roomLoads: RoomLoadMetrics[];
}

export function DoctorRoomsConsole({ uid, rooms, roomLoads }: Props) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('First Floor · Block B');
  const [department, setDepartment] = useState<Department>('Orthopedics');
  const [doctorName, setDoctorName] = useState('');
  const [qualification, setQualification] = useState('MBBS, MS');
  const [avgConsultMins, setAvgConsultMins] = useState(12);
  const [savingRoom, setSavingRoom] = useState(false);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomNumber.trim() || !doctorName.trim()) return;
    setSavingRoom(true);
    setFeedback(null);
    try {
      await createOpdRoom(uid, {
        roomNumber: roomNumber.trim(),
        floor: floor.trim(),
        department,
        doctorName: doctorName.trim(),
        qualification: qualification.trim(),
        avgConsultMins,
      });
      setRoomNumber('');
      setDoctorName('');
      setShowAddForm(false);
      setFeedback(`Added consultation room ${roomNumber.trim()} (${department}).`);
    } finally {
      setSavingRoom(false);
    }
  };

  const handleCallNext = async (rl: RoomLoadMetrics) => {
    const nextToken = rl.waitingTokens[0];
    if (!nextToken) return;
    setBusyRoomId(rl.room.id);
    setFeedback(null);
    try {
      // Complete any currently active token in this room first
      if (rl.activeToken) {
        await updateTokenStatus(
          rl.activeToken,
          'completed',
          rl.activeToken.actualWaitMins || rl.activeToken.estimatedWaitMins
        );
      }
      const waitMins = computeDynamicTokenWait(nextToken, roomLoads);
      await updateTokenStatus(nextToken, 'in_consult', Math.max(1, waitMins));
      await updateRoomState(
        rl.room.id,
        'in_consult',
        nextToken.tokenNumber,
        rl.room.avgConsultMins
      );
      setFeedback(`Called ${nextToken.tokenNumber} (${nextToken.patientName}) into ${rl.room.roomNumber}.`);
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleCompleteActive = async (rl: RoomLoadMetrics) => {
    if (!rl.activeToken) return;
    setBusyRoomId(rl.room.id);
    setFeedback(null);
    try {
      await updateTokenStatus(
        rl.activeToken,
        'completed',
        rl.activeToken.actualWaitMins || rl.activeToken.estimatedWaitMins
      );
      await updateRoomState(rl.room.id, 'available', '', rl.room.avgConsultMins);
      setFeedback(`Completed consultation for ${rl.activeToken.tokenNumber} in ${rl.room.roomNumber}.`);
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleToggleBreak = async (rl: RoomLoadMetrics) => {
    setBusyRoomId(rl.room.id);
    setFeedback(null);
    try {
      const nextStatus =
        rl.room.status === 'break'
          ? rl.activeToken
            ? 'in_consult'
            : 'available'
          : 'break';
      await updateRoomState(
        rl.room.id,
        nextStatus,
        rl.activeToken ? rl.activeToken.tokenNumber : '',
        rl.room.avgConsultMins
      );
      setFeedback(
        nextStatus === 'break'
          ? `${rl.room.roomNumber} paused for short break — consider rebalancing waiting patients.`
          : `${rl.room.roomNumber} resumed consultations.`
      );
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleDeleteRoom = async (rl: RoomLoadMetrics) => {
    if (rl.waitingCount > 0 || rl.activeToken) {
      setFeedback('Move or complete all active patients before removing a consultation room.');
      return;
    }
    setBusyRoomId(rl.room.id);
    try {
      await deleteOpdRoom(rl.room.id);
      setFeedback(`Removed ${rl.room.roomNumber}.`);
    } finally {
      setBusyRoomId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Shift Director Header Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
            {!portraitFailed ? (
              <img
                src="/src/assets/images/indian_doctor_portrait_1796978079386.jpg"
                alt="Lead OPD Physician on duty"
                referrerPolicy="no-referrer"
                onError={() => setPortraitFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-teal-700">
                <Stethoscope className="w-5 h-5" />
              </div>
            )}
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              OPD Consultation Rooms &amp; Physician Consoles
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {rooms.length} consultation chambers configured · Advance queues, inspect AI pre-consult briefs, or pause rooms during ward rounds.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showAddForm ? 'Close Form' : 'Add OPD Room'}
        </button>
      </section>

      {feedback && (
        <div className="text-sm text-teal-900 bg-teal-50 border border-teal-200 rounded-lg px-4 py-2.5">
          {feedback}
        </div>
      )}

      {/* Inline Add Room Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddRoom}
          className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Room No.</label>
            <input
              type="text"
              required
              maxLength={20}
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              placeholder="OPD-302"
              className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value as Department)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Doctor Name</label>
            <input
              type="text"
              required
              maxLength={100}
              value={doctorName}
              onChange={(e) => setDoctorName(e.target.value)}
              placeholder="Dr. Arvind Nair"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Avg Consult (min)</label>
            <input
              type="number"
              min={3}
              max={60}
              value={avgConsultMins}
              onChange={(e) => setAvgConsultMins(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={savingRoom}
              className="w-full h-10 px-4 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {savingRoom ? 'Saving...' : 'Save Room'}
            </button>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Wing / Floor</label>
            <input
              type="text"
              maxLength={40}
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              placeholder="Second Floor · Ortho Wing"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Qualification</label>
            <input
              type="text"
              maxLength={80}
              value={qualification}
              onChange={(e) => setQualification(e.target.value)}
              placeholder="MBBS, MS (Orthopedics)"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
        </form>
      )}

      {/* Room Cards Grid */}
      {roomLoads.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No OPD rooms configured yet. Click <strong>Add OPD Room</strong> above to open your first consultation chamber.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {roomLoads.map((rl) => {
            const { room, activeToken, waitingTokens, estWaitMins } = rl;
            const statusText =
              room.status === 'break'
                ? 'On Short Break'
                : activeToken
                ? 'In Consultation'
                : 'Open & Ready';
            const statusColor =
              room.status === 'break'
                ? 'text-amber-700'
                : activeToken
                ? 'text-teal-700'
                : 'text-emerald-700';

            return (
              <article
                key={room.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-900">
                          {room.roomNumber}
                        </span>
                        <span>·</span>
                        <span>{room.department}</span>
                        <span>·</span>
                        <span>{room.floor}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-1">
                        {room.doctorName}
                      </h3>
                      <p className="text-xs text-slate-500">{room.qualification}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-xs font-semibold ${statusColor}`}>{statusText}</div>
                      <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                        {waitingTokens.length} waiting · ~{estWaitMins}m wait
                      </div>
                    </div>
                  </div>

                  {/* Active Patient in Room */}
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-2">
                      Current Patient in Chamber
                    </p>
                    {activeToken ? (
                      <div className="space-y-2.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono tabular-nums text-sm font-semibold text-teal-800">
                              {activeToken.tokenNumber}
                            </span>
                            <span className="text-sm font-semibold text-slate-900">
                              {activeToken.patientName}
                            </span>
                            <span className="text-xs text-slate-500 tabular-nums">
                              {activeToken.age}y · {activeToken.gender}
                            </span>
                          </div>
                          <span className={`text-xs ${PRIORITY_TEXT_CLASS[activeToken.priority]}`}>
                            {PRIORITY_LABEL[activeToken.priority]}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {activeToken.aiSummary || activeToken.symptoms}
                        </p>
                        {activeToken.aiVitalsChecklist.length > 0 && (
                          <p className="text-xs text-slate-500">
                            <strong className="font-medium text-slate-700">Pre-consult vitals:</strong>{' '}
                            {activeToken.aiVitalsChecklist.join(' · ')}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">
                        Chamber is currently free. Call the next prioritized patient from the queue below.
                      </p>
                    )}
                  </div>

                  {/* Next Up Preview */}
                  {waitingTokens.length > 0 && (
                    <div className="pt-3 border-t border-slate-200">
                      <p className="text-xs font-medium text-slate-500 mb-1.5">
                        Next in Queue ({waitingTokens.length})
                      </p>
                      <div className="space-y-1.5">
                        {waitingTokens.slice(0, 3).map((wt) => (
                          <div
                            key={wt.id}
                            className="flex items-center justify-between text-xs gap-2"
                          >
                            <div className="truncate">
                              <span className="font-mono tabular-nums font-semibold text-slate-800">
                                {wt.tokenNumber}
                              </span>{' '}
                              <span className="text-slate-700">{wt.patientName}</span>
                              <span className="text-slate-400"> · </span>
                              <span className={PRIORITY_TEXT_CLASS[wt.priority]}>
                                {PRIORITY_LABEL[wt.priority]}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-500 shrink-0">
                              ~{wt.estimatedConsultMins}m consult
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Room Actions */}
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {waitingTokens.length > 0 && room.status !== 'break' && (
                      <button
                        type="button"
                        disabled={busyRoomId === room.id}
                        onClick={() => handleCallNext(rl)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Call Next ({waitingTokens[0].tokenNumber})
                      </button>
                    )}
                    {activeToken && (
                      <button
                        type="button"
                        disabled={busyRoomId === room.id}
                        onClick={() => handleCompleteActive(rl)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Complete Current
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyRoomId === room.id}
                      onClick={() => handleToggleBreak(rl)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Coffee className="w-3.5 h-3.5" />
                      {room.status === 'break' ? 'Resume OPD' : 'Short Break'}
                    </button>
                    <button
                      type="button"
                      title="Delete empty room"
                      disabled={busyRoomId === room.id}
                      onClick={() => handleDeleteRoom(rl)}
                      className="p-2 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
