import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Activity,
  BarChart3,
  Building2,
  ClipboardList,
  Download,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  RefreshCw,
  Stethoscope,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { computeRoomLoads } from './lib/opdLogic';
import {
  ensureHospitalProfile,
  seedSampleOpdShift,
  updateHospitalProfile,
} from './lib/opdService';
import type {
  ActiveView,
  HospitalProfile,
  OpdRoom,
  OpdToken,
  ShiftReport,
} from './types/opd';
import { AuthGate } from './components/AuthGate';
import { QueueOverview } from './components/QueueOverview';
import { SmartCheckIn } from './components/SmartCheckIn';
import { DoctorRoomsConsole } from './components/DoctorRoomsConsole';
import { WaitingHallDisplay } from './components/WaitingHallDisplay';
import { WaitTimeAnalytics } from './components/WaitTimeAnalytics';
import { OpdChatbot } from './components/OpdChatbot';

const NAV_ITEMS: Array<{ id: ActiveView; label: string; breadcrumb: string; icon: typeof Activity }> = [
  { id: 'queue', label: 'Live Queue', breadcrumb: 'Live Queue & Wait Optimizer', icon: ClipboardList },
  { id: 'checkin', label: 'AI Check-In', breadcrumb: 'Smart Triage & Registration', icon: UserPlus },
  { id: 'rooms', label: 'Doctor Rooms', breadcrumb: 'Consultation Chambers', icon: Stethoscope },
  { id: 'display', label: 'Waiting Board', breadcrumb: 'Bilingual Waiting Hall TV', icon: Monitor },
  { id: 'analytics', label: 'Wait Analytics', breadcrumb: 'Wait-Time Metrics & Briefs', icon: BarChart3 },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [profile, setProfile] = useState<HospitalProfile | null>(null);
  const [rooms, setRooms] = useState<OpdRoom[]>([]);
  const [tokens, setTokens] = useState<OpdToken[]>([]);
  const [reports, setReports] = useState<ShiftReport[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [activeView, setActiveView] = useState<ActiveView>('queue');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [editingHospital, setEditingHospital] = useState(false);
  const [hospitalForm, setHospitalForm] = useState({
    hospitalName: '',
    city: '',
    shiftLabel: '',
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !uid) {
      setProfile(null);
      setRooms([]);
      setTokens([]);
      setReports([]);
      setDataLoading(false);
      return;
    }

    let cancelled = false;
    setDataLoading(true);

    ensureHospitalProfile(uid, user?.displayName || 'OPD Coordinator')
      .then((prof) => {
        if (!cancelled) {
          setProfile(prof);
          setHospitalForm({
            hospitalName: prof.hospitalName,
            city: prof.city,
            shiftLabel: prof.shiftLabel,
          });
        }
      })
      .catch((err) => {
        console.error('Failed to ensure hospital profile:', err);
      });

    const roomsQuery = query(
      collection(db, 'opdRooms'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const unsubRooms = onSnapshot(
      roomsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<OpdRoom, 'id'>) }))
          .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber));
        setRooms(list);
        setDataLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'opdRooms')
    );

    const tokensQuery = query(
      collection(db, 'opdTokens'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const unsubTokens = onSnapshot(
      tokensQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<OpdToken, 'id'>),
        }));
        setTokens(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'opdTokens')
    );

    const reportsQuery = query(
      collection(db, 'shiftReports'),
      where('ownerId', '==', uid),
      limit(15)
    );
    const unsubReports = onSnapshot(
      reportsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ShiftReport, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setReports(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'shiftReports')
    );

    return () => {
      cancelled = true;
      unsubRooms();
      unsubTokens();
      unsubReports();
    };
  }, [authReady, uid, user?.displayName]);

  const roomLoads = useMemo(() => computeRoomLoads(rooms, tokens), [rooms, tokens]);

  const handleSeedSample = async () => {
    if (!uid || seeding) return;
    setSeeding(true);
    try {
      await seedSampleOpdShift(uid);
      setProfile((prev) => (prev ? { ...prev, seededDemo: true } : prev));
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveHospitalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !profile) return;
    await updateHospitalProfile(uid, {
      displayName: profile.displayName,
      hospitalName: hospitalForm.hospitalName,
      city: hospitalForm.city,
      shiftLabel: hospitalForm.shiftLabel,
    });
    setProfile({
      ...profile,
      hospitalName: hospitalForm.hospitalName,
      city: hospitalForm.city,
      shiftLabel: hospitalForm.shiftLabel,
    });
    setEditingHospital(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading ArogyaFlow OPD...</p>
      </div>
    );
  }

  if (!user || !uid) {
    return (
      <>
        <AuthGate onOpenChat={() => setChatOpen(true)} />
        <OpdChatbot
          open={chatOpen}
          onOpenChange={setChatOpen}
          profile={null}
          roomLoads={[]}
          tokens={[]}
        />
      </>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeView) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            ArogyaFlow OPD
          </span>
        </div>

        <div className="px-4 py-4 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setEditingHospital((v) => !v)}
            className="w-full text-left p-2.5 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 truncate">
              <Building2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="truncate">{profile?.hospitalName || 'Hospital OPD'}</span>
            </div>
            <p className="text-xs text-slate-500 mt-1 truncate">
              {profile?.city || 'New Delhi'} · {profile?.shiftLabel || 'Morning OPD'}
            </p>
          </button>

          {editingHospital && (
            <form onSubmit={handleSaveHospitalSettings} className="mt-2 p-2.5 bg-slate-50 rounded-lg space-y-2 border border-slate-200">
              <input
                type="text"
                required
                maxLength={140}
                value={hospitalForm.hospitalName}
                onChange={(e) =>
                  setHospitalForm((f) => ({ ...f, hospitalName: e.target.value }))
                }
                placeholder="Hospital Name"
                className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                maxLength={80}
                value={hospitalForm.city}
                onChange={(e) => setHospitalForm((f) => ({ ...f, city: e.target.value }))}
                placeholder="City"
                className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                maxLength={60}
                value={hospitalForm.shiftLabel}
                onChange={(e) =>
                  setHospitalForm((f) => ({ ...f, shiftLabel: e.target.value }))
                }
                placeholder="Shift Label"
                className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
              />
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingHospital(false)}
                  className="text-xs text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Save
                </button>
              </div>
            </form>
          )}
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <div className="pt-3 mt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-teal-800 hover:bg-teal-50 transition-colors whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 shrink-0 text-teal-700" />
              <span>OPD Chatbot</span>
            </button>
            <a
              href="/api/screenshots/download-all"
              download="arogyaflow-opd-screenshots.zip"
              className="mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0 text-slate-400" />
              <span>Download Screenshots (.zip)</span>
            </a>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {user.displayName || 'OPD Coordinator'}
            </p>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            title="Sign Out"
            onClick={() => signOut(auth)}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-xs bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900">
                ArogyaFlow OPD
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-teal-50 text-teal-900' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <div className="pt-3 mt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setChatOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-teal-800"
                >
                  <MessageSquare className="w-4 h-4 shrink-0 text-teal-700" />
                  <span>OPD Chatbot</span>
                </button>
                <a
                  href="/api/screenshots/download-all"
                  download="arogyaflow-opd-screenshots.zip"
                  className="mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600"
                >
                  <Download className="w-4 h-4 shrink-0 text-slate-400" />
                  <span>Download Screenshots (.zip)</span>
                </a>
              </div>
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left, 1-2 Actions on Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">OPD Operations</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{currentNav.breadcrumb}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {rooms.length === 0 && !dataLoading && (
              <button
                type="button"
                onClick={handleSeedSample}
                disabled={seeding}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                {seeding ? 'Loading Shift...' : 'Load Sample Shift'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView('checkin')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              New Patient Check-In
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {dataLoading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {activeView === 'queue' && (
                <QueueOverview
                  rooms={rooms}
                  tokens={tokens}
                  roomLoads={roomLoads}
                  onGoToCheckIn={() => setActiveView('checkin')}
                  onSeedSample={handleSeedSample}
                  seeding={seeding}
                />
              )}
              {activeView === 'checkin' && (
                <SmartCheckIn
                  uid={uid}
                  rooms={rooms}
                  tokens={tokens}
                  roomLoads={roomLoads}
                  onTokenCreated={() => setActiveView('queue')}
                  onGoToRooms={() => setActiveView('rooms')}
                />
              )}
              {activeView === 'rooms' && (
                <DoctorRoomsConsole uid={uid} rooms={rooms} roomLoads={roomLoads} />
              )}
              {activeView === 'display' && (
                <WaitingHallDisplay
                  profile={profile}
                  roomLoads={roomLoads}
                  tokens={tokens}
                />
              )}
              {activeView === 'analytics' && (
                <WaitTimeAnalytics
                  uid={uid}
                  profile={profile}
                  rooms={rooms}
                  tokens={tokens}
                  roomLoads={roomLoads}
                  reports={reports}
                />
              )}
            </>
          )}
        </main>
      </div>

      <OpdChatbot
        open={chatOpen}
        onOpenChange={setChatOpen}
        profile={profile}
        roomLoads={roomLoads}
        tokens={tokens}
      />
    </div>
  );
}
