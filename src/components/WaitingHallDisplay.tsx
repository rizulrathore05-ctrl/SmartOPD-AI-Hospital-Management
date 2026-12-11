import { useMemo, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import {
  computeDynamicTokenWait,
  PRIORITY_LABEL,
  sortQueueTokens,
  type RoomLoadMetrics,
} from '../lib/opdLogic';
import type { HospitalProfile, OpdToken } from '../types/opd';

interface Props {
  profile: HospitalProfile | null;
  roomLoads: RoomLoadMetrics[];
  tokens: OpdToken[];
}

export function WaitingHallDisplay({ profile, roomLoads, tokens }: Props) {
  const [bilingual, setBilingual] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const upcomingTokens = useMemo(
    () => sortQueueTokens(tokens).filter((t) => t.status === 'waiting').slice(0, 10),
    [tokens]
  );

  const boardClass = expanded
    ? 'fixed inset-0 z-50 bg-slate-950 text-white p-8 overflow-y-auto flex flex-col gap-6'
    : 'bg-slate-950 text-white rounded-xl border border-slate-800 p-6 lg:p-8 flex flex-col gap-6';

  return (
    <div className={boardClass}>
      {/* Display Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <p className="text-xs font-medium text-teal-400">
            {profile?.hospitalName || 'Multi-Specialty Hospital OPD'} · {profile?.shiftLabel || 'Morning OPD Shift'}
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-white mt-1">
            {bilingual ? 'OPD Token Status · ओपीडी टोकन सूचना पट्ट' : 'OPD Waiting Hall Token Board'}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setBilingual(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                bilingual ? 'bg-teal-700 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              EN + हिन्दी
            </button>
            <button
              type="button"
              onClick={() => setBilingual(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !bilingual ? 'bg-teal-700 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              English Only
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {expanded ? 'Exit TV View' : 'TV Fullscreen'}
          </button>
        </div>
      </div>

      {/* Main Split: Now Serving + Up Next */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 flex-1">
        {/* Now Serving by Consultation Room */}
        <div className="lg:col-span-7 space-y-4">
          <h3 className="text-sm font-semibold text-slate-300">
            {bilingual ? 'Now Serving · अभी परामर्श में' : 'Now Serving by Room'}
          </h3>

          {roomLoads.length === 0 ? (
            <p className="text-sm text-slate-400">No consultation rooms active yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {roomLoads.map((rl) => (
                <div
                  key={rl.room.id}
                  className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono font-semibold text-teal-400">
                      {rl.room.roomNumber}
                    </span>
                    <span>{rl.room.department}</span>
                  </div>

                  <div>
                    <p className="font-mono tabular-nums text-4xl font-bold tracking-tight text-white">
                      {rl.activeToken ? rl.activeToken.tokenNumber : rl.room.status === 'break' ? 'PAUSED' : 'READY'}
                    </p>
                    <p className="text-sm text-slate-300 mt-1.5 truncate">
                      {rl.activeToken
                        ? rl.activeToken.patientName
                        : rl.room.status === 'break'
                        ? bilingual
                          ? 'Doctor on brief break · डॉक्टर संक्षिप्त विश्राम पर'
                          : 'Doctor on brief break'
                        : bilingual
                        ? 'Next patient will be called shortly'
                        : 'Calling next token shortly'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                    <span className="truncate">{rl.room.doctorName}</span>
                    <span className="font-mono tabular-nums shrink-0 text-slate-300">
                      {rl.waitingCount} waiting · ~{rl.estWaitMins}m
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Up Next Queue */}
        <div className="lg:col-span-5 flex flex-col">
          <h3 className="text-sm font-semibold text-slate-300 mb-4">
            {bilingual ? 'Up Next · अगला क्रम (अनुमानित समय)' : 'Up Next & Estimated Wait'}
          </h3>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex-1">
            {upcomingTokens.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No patients currently waiting in queue.
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {upcomingTokens.map((token) => {
                  const estWait = computeDynamicTokenWait(token, roomLoads);
                  return (
                    <div
                      key={token.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono tabular-nums text-base font-bold text-white">
                            {token.tokenNumber}
                          </span>
                          <span className="text-sm text-slate-200 truncate">
                            {token.patientName}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {token.roomNumber} · {token.department}
                          {token.priority !== 'standard'
                            ? ` · ${PRIORITY_LABEL[token.priority]}`
                            : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono tabular-nums text-base font-semibold ${
                            token.priority === 'emergency'
                              ? 'text-red-400'
                              : estWait <= 15
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {estWait <= 3 ? 'Next' : `~${estWait} min`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Patient Guidance Footer */}
      <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
        <span>
          {bilingual
            ? 'Senior Citizens (65+), expectant mothers, and acute emergencies receive automatic priority · वरिष्ठ नागरिकों व गर्भवती महिलाओं को प्राथमिकता दी जाती है।'
            : 'Senior Citizens (65+), expectant mothers, and acute emergencies receive automatic priority routing.'}
        </span>
        <span className="font-mono tabular-nums text-slate-300 shrink-0">
          ABHA Scan &amp; Share Desk: Counter 1
        </span>
      </div>
    </div>
  );
}
