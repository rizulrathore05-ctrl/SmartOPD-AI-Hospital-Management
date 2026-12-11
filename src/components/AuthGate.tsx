import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, Building2, Download, MessageSquare } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export function AuthGate({ onOpenChat }: { onOpenChat: () => void }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete sign-in.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ArogyaFlow OPD
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              AI Triage
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Queue Rebalancing
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              ABHA Check-In
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Waiting Display
            </a>
          </nav>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Staff Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-12 lg:py-16 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div className="space-y-6">
              <p className="text-xs font-medium text-teal-800">
                Indian Hospital Outpatient Operations · NABH Wait-Time Standards · ABHA Ready
              </p>
              <h1 className="text-4xl lg:text-[2.75rem] font-bold tracking-tight text-slate-900 leading-[1.12] max-w-xl">
                Cut outpatient waiting times with AI clinical triage and live queue balancing
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                ArogyaFlow OPD helps hospital receptionists, triage nurses, and doctors manage high-volume Indian OPDs. Prioritize emergencies and senior citizens automatically, summarize Hindi and English symptoms for doctors before consult, and rebalance congested consultation rooms in one click.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <span>{loading ? 'Connecting to Hospital Workspace...' : 'Sign in with Google to Open OPD Desk'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-teal-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-4 h-4 text-teal-700" />
                  <span>Open OPD Chatbot</span>
                </button>
              </div>

              {error && (
                <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3 max-w-xl">
                  {error}
                </p>
              )}
            </div>

            <div
              id="capabilities"
              className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-3 gap-6"
            >
              <div>
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  38%
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Target wait reduction via live room load balancing
                </p>
              </div>
              <div>
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  EN / हिं
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Bilingual symptom triage &amp; waiting-hall board
                </p>
              </div>
              <div>
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  &lt; 5 min
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Fast-track routing for cardiac &amp; acute cases
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[360px] rounded-xl overflow-hidden border border-slate-200 bg-white relative">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/indian_hospital_opd_hall_1796978080940.jpg"
                  alt="Modern Indian multi-specialty hospital outpatient reception atrium with digital token board"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-slate-100 flex flex-col items-center justify-center p-8 text-center">
                  <Building2 className="w-10 h-10 text-teal-700 mb-3" />
                  <p className="text-sm font-semibold text-slate-800">ArogyaFlow OPD Command Center</p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent p-6 text-white">
                <p className="text-xs font-medium text-slate-200">
                  Real-Time Outpatient Coordination · Cloud Synced
                </p>
                <p className="text-sm font-semibold mt-1">
                  Live consultation rooms, smart ABHA token intake, and AI bottleneck rebalancing in one clinical console.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>ArogyaFlow OPD · Indian Hospital Outpatient Management</span>
          <a
            href="/api/screenshots/download-all"
            download="arogyaflow-opd-screenshots.zip"
            className="inline-flex items-center gap-1.5 font-medium text-teal-800 hover:text-teal-900 hover:underline whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Screenshots (.zip)
          </a>
        </div>
      </footer>
    </div>
  );
}
