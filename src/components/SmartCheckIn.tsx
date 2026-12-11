import { useMemo, useState } from 'react';
import { Check, Sparkles, UserPlus } from 'lucide-react';
import {
  generateNextTokenNumber,
  PRIORITY_LABEL,
  PRIORITY_TEXT_CLASS,
  sanitizeDepartment,
  type RoomLoadMetrics,
} from '../lib/opdLogic';
import { createOpdToken } from '../lib/opdService';
import {
  DEPARTMENTS,
  type AiTriageResult,
  type Department,
  type IntakeLanguage,
  type OpdRoom,
  type OpdToken,
  type PriorityLevel,
  type RegistrationType,
} from '../types/opd';

interface Props {
  uid: string;
  rooms: OpdRoom[];
  tokens: OpdToken[];
  roomLoads: RoomLoadMetrics[];
  onTokenCreated: () => void;
  onGoToRooms: () => void;
}

const SAMPLE_CASES = [
  {
    label: 'Hinglish Cardiac Alert',
    patientName: 'Maheshwari Prasad Tiwari',
    age: 62,
    gender: 'Male' as const,
    abhaLast4: '5519',
    registrationType: 'walk_in' as RegistrationType,
    language: 'Hinglish' as IntakeLanguage,
    isSeniorOrMaternal: false,
    symptoms:
      'Seene mein tez jalan aur dard ho raha hai, saans lene mein takleef aur thanda pasina aa raha hai.',
  },
  {
    label: 'Senior Citizen Fever (Hindi)',
    patientName: 'Shanti Devi Aggarwal',
    age: 72,
    gender: 'Female' as const,
    abhaLast4: '8420',
    registrationType: 'abha_scan' as RegistrationType,
    language: 'Hindi' as IntakeLanguage,
    isSeniorOrMaternal: true,
    symptoms:
      'Char din se tez bukhar aur badan mein dard hai, sugar 240 aayi hai subah.',
  },
  {
    label: 'Pediatric Ear & Fever',
    patientName: 'Ananya Deshpande',
    age: 6,
    gender: 'Female' as const,
    abhaLast4: '3104',
    registrationType: 'online_slot' as RegistrationType,
    language: 'English' as IntakeLanguage,
    isSeniorOrMaternal: false,
    symptoms:
      'High fever 102.5F since last night, crying with right ear pain and poor appetite.',
  },
  {
    label: 'Routine Ortho Knee Review',
    patientName: 'Rajinder Kumar Bhatia',
    age: 54,
    gender: 'Male' as const,
    abhaLast4: '6092',
    registrationType: 'abha_scan' as RegistrationType,
    language: 'English' as IntakeLanguage,
    isSeniorOrMaternal: false,
    symptoms:
      'Mild stiffness in both knees while climbing stairs for 3 weeks; brought X-ray report.',
  },
];

export function SmartCheckIn({
  uid,
  rooms,
  tokens,
  roomLoads,
  onTokenCreated,
  onGoToRooms,
}: Props) {
  const [patientName, setPatientName] = useState('');
  const [age, setAge] = useState<number>(38);
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [abhaLast4, setAbhaLast4] = useState('');
  const [registrationType, setRegistrationType] = useState<RegistrationType>('abha_scan');
  const [language, setLanguage] = useState<IntakeLanguage>('English');
  const [isSeniorOrMaternal, setIsSeniorOrMaternal] = useState(false);
  const [symptoms, setSymptoms] = useState('');

  const [department, setDepartment] = useState<Department>('General Medicine');
  const [priority, setPriority] = useState<PriorityLevel>('standard');
  const [selectedRoomId, setSelectedRoomId] = useState<string>(rooms[0]?.id ?? '');
  const [estimatedConsultMins, setEstimatedConsultMins] = useState<number>(10);

  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<AiTriageResult | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const effectiveRoomId = useMemo(() => {
    if (rooms.some((r) => r.id === selectedRoomId)) return selectedRoomId;
    const deptMatch = roomLoads
      .filter((rl) => rl.room.department === department && rl.room.status !== 'break')
      .sort((a, b) => a.estWaitMins - b.estWaitMins)[0];
    return deptMatch?.room.id ?? rooms[0]?.id ?? '';
  }, [rooms, selectedRoomId, roomLoads, department]);

  const selectedRoomLoad = useMemo(
    () => roomLoads.find((rl) => rl.room.id === effectiveRoomId) ?? null,
    [roomLoads, effectiveRoomId]
  );

  const applySampleCase = (sample: (typeof SAMPLE_CASES)[number]) => {
    setPatientName(sample.patientName);
    setAge(sample.age);
    setGender(sample.gender);
    setAbhaLast4(sample.abhaLast4);
    setRegistrationType(sample.registrationType);
    setLanguage(sample.language);
    setIsSeniorOrMaternal(sample.isSeniorOrMaternal);
    setSymptoms(sample.symptoms);
    setTriageResult(null);
    setTriageError(null);
    setSuccessBanner(null);
  };

  const handleAiTriage = async () => {
    if (symptoms.trim().length < 2) {
      setTriageError('Enter patient symptoms before running AI clinical triage.');
      return;
    }
    setTriageLoading(true);
    setTriageError(null);
    try {
      const res = await fetch('/api/ai/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symptoms,
          age,
          gender,
          language,
          isSeniorOrMaternal: isSeniorOrMaternal || age >= 65,
          availableRooms: roomLoads.map((rl) => ({
            id: rl.room.id,
            roomNumber: rl.room.roomNumber,
            department: rl.room.department,
            doctorName: rl.room.doctorName,
            status: rl.room.status,
            waitingCount: rl.waitingCount,
            estWaitMins: rl.estWaitMins,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI triage failed.');
      }
      const result = data as AiTriageResult;
      const validDept = sanitizeDepartment(result.recommendedDepartment);
      setTriageResult({ ...result, recommendedDepartment: validDept });
      setDepartment(validDept);
      setPriority(result.priority);
      setEstimatedConsultMins(Math.max(5, Math.min(30, result.estimatedConsultMins || 10)));

      if (rooms.some((r) => r.id === result.suggestedRoomId)) {
        setSelectedRoomId(result.suggestedRoomId);
      } else {
        const bestInDept = roomLoads
          .filter((rl) => rl.room.department === validDept && rl.room.status !== 'break')
          .sort((a, b) => a.estWaitMins - b.estWaitMins)[0];
        if (bestInDept) setSelectedRoomId(bestInDept.room.id);
      }
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Unable to reach AI triage service.');
    } finally {
      setTriageLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientName.trim() || !symptoms.trim() || !selectedRoomLoad) {
      setTriageError('Please enter patient name, symptoms, and select an active OPD room.');
      return;
    }

    setSubmitting(true);
    setTriageError(null);
    try {
      const tokenNumber = generateNextTokenNumber(department, tokens);
      const estWait =
        priority === 'emergency'
          ? 2
          : priority === 'urgent'
          ? Math.min(10, selectedRoomLoad.estWaitMins)
          : selectedRoomLoad.estWaitMins;

      await createOpdToken(uid, {
        tokenNumber,
        patientName: patientName.trim(),
        age,
        gender,
        abhaLast4: abhaLast4.replace(/[^0-9]/g, '').slice(0, 4),
        registrationType,
        language,
        symptoms: symptoms.trim(),
        department: selectedRoomLoad.room.department,
        roomId: selectedRoomLoad.room.id,
        roomNumber: selectedRoomLoad.room.roomNumber,
        doctorName: selectedRoomLoad.room.doctorName,
        priority,
        isSeniorOrMaternal: isSeniorOrMaternal || age >= 65,
        estimatedConsultMins,
        estimatedWaitMins: estWait,
        aiSummary: triageResult?.doctorBrief || symptoms.trim().slice(0, 220),
        aiVitalsChecklist: triageResult?.vitalsChecklist || ['BP & Pulse', 'Temperature'],
      });

      setSuccessBanner(
        `Issued Token ${tokenNumber} for ${patientName.trim()} → ${selectedRoomLoad.room.roomNumber} (${selectedRoomLoad.room.doctorName}), est. wait ${estWait} min.`
      );
      setPatientName('');
      setAbhaLast4('');
      setSymptoms('');
      setTriageResult(null);
      onTokenCreated();
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Failed to issue OPD token.');
    } finally {
      setSubmitting(false);
    }
  };

  if (rooms.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-xl mx-auto mt-6">
        <h2 className="text-lg font-semibold text-slate-900">Add a consultation room first</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Every OPD token must be assigned to an active doctor consultation room so waiting times can be calculated accurately.
        </p>
        <button
          type="button"
          onClick={onGoToRooms}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
        >
          Go to Doctor Rooms
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 7 cols: Smart Patient Registration & Symptom Intake */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              OPD Patient Check-In &amp; Multilingual Triage
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter symptoms in English, Hindi, or Hinglish to generate priority routing and a doctor pre-consult brief.
            </p>
          </div>
        </div>

        {/* Quick Clinical Sample Loaders */}
        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-500">Quick-fill sample Indian OPD cases</span>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_CASES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => applySampleCase(sample)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Patient Full Name
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="e.g. Rajeshwari Devi"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Age (yrs)</label>
            <input
              type="number"
              required
              min={0}
              max={120}
              value={age}
              onChange={(e) => {
                const nextAge = Number(e.target.value);
                setAge(nextAge);
                if (nextAge >= 65) setIsSeniorOrMaternal(true);
              }}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as 'Male' | 'Female' | 'Other')}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Registration Channel
            </label>
            <select
              value={registrationType}
              onChange={(e) => setRegistrationType(e.target.value as RegistrationType)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="abha_scan">ABHA Scan &amp; Share</option>
              <option value="walk_in">Walk-in Counter</option>
              <option value="online_slot">ORS / Online Slot</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ABHA ID (Last 4 digits)
            </label>
            <input
              type="text"
              maxLength={4}
              value={abhaLast4}
              onChange={(e) => setAbhaLast4(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Optional e.g. 4821"
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Intake Language
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as IntakeLanguage)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi (हिन्दी)</option>
              <option value="Hinglish">Hinglish</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-slate-700">
              Chief Complaint &amp; Symptoms
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={isSeniorOrMaternal || age >= 65}
                onChange={(e) => setIsSeniorOrMaternal(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Varishth Nagrik (65+) / Expectant Mother Priority
            </label>
          </div>
          <textarea
            required
            rows={3}
            maxLength={500}
            value={symptoms}
            onChange={(e) => setSymptoms(e.target.value)}
            placeholder="Describe patient symptoms in English, Hindi, or Hinglish..."
            className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400 tabular-nums">{symptoms.length}/500 chars</span>
            <button
              type="button"
              onClick={handleAiTriage}
              disabled={triageLoading || symptoms.trim().length < 2}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {triageLoading ? 'Running Clinical Triage...' : 'Analyze & Route with Gemini AI'}
            </button>
          </div>
        </div>

        {/* Routing Assignment Fields */}
        <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Triage Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="emergency">Emergency (Immediate)</option>
              <option value="urgent">Urgent (Fast-Track)</option>
              <option value="priority">Senior / Maternal Priority</option>
              <option value="standard">Standard Queue</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Assigned Consultation Room
            </label>
            <select
              value={effectiveRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              {roomLoads.map((rl) => (
                <option key={rl.room.id} value={rl.room.id}>
                  {rl.room.roomNumber} · {rl.room.department} ({rl.estWaitMins}m wait)
                </option>
              ))}
            </select>
          </div>
        </div>

        {triageError && (
          <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {triageError}
          </div>
        )}

        {successBanner && (
          <div className="flex items-center gap-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successBanner}</span>
          </div>
        )}

        <div className="pt-2 flex items-center justify-between gap-4">
          <div className="text-xs text-slate-500">
            Est. room wait:{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {selectedRoomLoad ? `${selectedRoomLoad.estWaitMins} min` : '--'}
            </span>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {submitting ? 'Issuing Token...' : 'Issue OPD Token & Add to Queue'}
          </button>
        </div>
      </form>

      {/* Right 5 cols: AI Triage Decision Support & Pre-Consultation Brief */}
      <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            AI Clinical Triage &amp; Pre-Consult Brief
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Reduces doctor intake time by 4–6 minutes per patient with standardized pre-visit briefs and nursing vitals checklists.
          </p>
        </div>

        {!triageResult ? (
          <div className="py-8 border-t border-slate-200 text-sm text-slate-500 space-y-3">
            <p>
              Enter symptoms on the left and select <strong>Analyze &amp; Route with Gemini AI</strong> to evaluate urgency, choose the lowest-wait doctor room, and prepare a pre-consultation brief.
            </p>
            <div className="pt-2 space-y-2 text-xs text-slate-600">
              <p>· Translates Hindi &amp; Hinglish complaints into crisp English clinical notes</p>
              <p>· Flags chest pain, dyspnea, and pediatric red flags for immediate fast-track</p>
              <p>· Predicts consultation duration to keep waiting hall ETAs accurate</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-4 border-t border-slate-200">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Recommended Specialty</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {triageResult.recommendedDepartment}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Triage Priority</p>
                <p className={`mt-0.5 ${PRIORITY_TEXT_CLASS[triageResult.priority]}`}>
                  {PRIORITY_LABEL[triageResult.priority]}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Predicted Consult Time</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {triageResult.estimatedConsultMins} min
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Lowest-Wait Room</p>
                <p className="font-semibold text-teal-800 mt-0.5">
                  {selectedRoomLoad?.room.roomNumber ?? 'Assigned'}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500">Triage Rationale</p>
              <p className="text-sm text-slate-800 mt-1 leading-relaxed">
                {triageResult.clinicalRationale}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500">
                Doctor Pre-Consultation Brief (English)
              </p>
              <p className="text-sm text-slate-900 mt-1 leading-relaxed">
                {triageResult.doctorBrief}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500">
                Recommended Pre-Consult Vitals (Nursing Desk)
              </p>
              <ul className="mt-1.5 space-y-1 text-sm text-slate-700">
                {triageResult.vitalsChecklist.map((vital) => (
                  <li key={vital} className="flex items-center gap-2">
                    <span className="text-teal-700">·</span>
                    <span>{vital}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500">
                Patient Waiting Guidance (Bilingual)
              </p>
              <p className="text-sm text-slate-700 mt-1 leading-relaxed">
                {triageResult.patientGuidanceHindi}
              </p>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
