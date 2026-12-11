import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, MessageSquare, RotateCcw, Send, X } from 'lucide-react';
import { computeDynamicTokenWait, sortQueueTokens, type RoomLoadMetrics } from '../lib/opdLogic';
import type { HospitalProfile, OpdToken } from '../types/opd';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: HospitalProfile | null;
  roomLoads: RoomLoadMetrics[];
  tokens: OpdToken[];
}

const LIVE_QUICK_PROMPTS = [
  'Which OPD room has the shortest wait time right now?',
  'Summarize our current OPD operational KPIs and median wait time.',
  'Draft a polite Hindi announcement for patients waiting in OPD-101.',
  'Explain our senior citizen and ABHA priority check-in flow.',
];

const GENERAL_QUICK_PROMPTS = [
  'Which OPD department should I visit for chest tightness and breathlessness?',
  'How does ABHA Scan & Share reduce OPD registration wait times?',
  'Meri 70 saal ki maa ko teen din se bukhar hai, kis OPD mein jaayein?',
  'How do Indian hospitals prioritize senior citizens and expectant mothers?',
];

const EMERGENCY_PATTERN =
  /\b(chest pain|chest tightness|heart attack|severe breathless|shortness of breath|can'?t breathe|difficulty breathing|stroke|slurred speech|unconscious|fainted|seizure|heavy bleeding|severe bleeding)\b|chhati mein dard|seene mein dard|saans lene mein takleef|saans phool|behosh/i;

function formatUserFriendlyError(rawMessage: string, status?: number): string {
  const lower = rawMessage.toLowerCase();
  if (
    status === 503 ||
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('unavailable')
  ) {
    return 'The OPD Chatbot is temporarily experiencing high demand. Your conversation is preserved — please try again in a few seconds.';
  }
  if (status === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return 'Too many requests were sent in a short time. Please wait a moment and retry.';
  }
  if (rawMessage.trim().startsWith('{') || rawMessage.includes('"error":')) {
    return 'The OPD AI service is temporarily unavailable. Please try again in a moment.';
  }
  return rawMessage || 'Unable to reach the OPD Chatbot right now. Please try again.';
}

export function OpdChatbot({ open, onOpenChange, profile, roomLoads, tokens }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);
  const [emergencyNotice, setEmergencyNotice] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);

  const activeTokens = useMemo(
    () =>
      sortQueueTokens(tokens).filter(
        (t) => t.status === 'waiting' || t.status === 'in_consult' || t.status === 'called'
      ),
    [tokens]
  );

  const kpiSummary = useMemo(() => {
    const waiting = activeTokens.filter((t) => t.status === 'waiting');
    const inConsult = activeTokens.filter(
      (t) => t.status === 'in_consult' || t.status === 'called'
    );
    const completed = tokens.filter((t) => t.status === 'completed');
    const waits = waiting
      .map((t) => computeDynamicTokenWait(t, roomLoads))
      .sort((a, b) => a - b);
    const mid = Math.floor(waits.length / 2);
    const medianWaitMins =
      waits.length === 0
        ? 0
        : waits.length % 2 === 0
        ? Math.round((waits[mid - 1] + waits[mid]) / 2)
        : waits[mid];
    const urgentOrEmergencyCount = waiting.filter(
      (t) => t.priority === 'emergency' || t.priority === 'urgent'
    ).length;
    const abhaCount = tokens.filter((t) => t.registrationType === 'abha_scan').length;

    return {
      totalTokens: tokens.length,
      waitingCount: waiting.length,
      inConsultCount: inConsult.length,
      completedCount: completed.length,
      medianWaitMins,
      urgentOrEmergencyCount,
      abhaAdoptionPercent: tokens.length > 0 ? Math.round((abhaCount / tokens.length) * 100) : 0,
    };
  }, [activeTokens, tokens, roomLoads]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, error, emergencyNotice]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || inFlightRef.current || sending) return;

    inFlightRef.current = true;
    setSending(true);
    setError(null);
    setFailedPrompt(null);

    if (EMERGENCY_PATTERN.test(trimmed)) {
      setEmergencyNotice(true);
    }

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextHistory = [...priorMessages, userMsg];
    setMessages(nextHistory);
    setInput('');

    try {
      const hospitalContext = {
        hospitalName: profile?.hospitalName || 'Multi-Specialty Hospital OPD',
        city: profile?.city || 'New Delhi',
        shiftLabel: profile?.shiftLabel || 'Morning OPD Shift',
        kpiSummary,
        rooms: roomLoads.map((rl) => ({
          roomNumber: rl.room.roomNumber,
          department: rl.room.department,
          doctorName: rl.room.doctorName,
          status: rl.room.status,
          waitingCount: rl.waitingCount,
          estWaitMins: rl.estWaitMins,
          currentTokenNumber: rl.activeToken?.tokenNumber || '',
        })),
        waitingTokens: activeTokens.map((t) => ({
          tokenNumber: t.tokenNumber,
          patientName: t.patientName,
          department: t.department,
          roomNumber: t.roomNumber,
          priority: t.priority,
          status: t.status,
          estWaitMins: computeDynamicTokenWait(t, roomLoads),
        })),
      };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          hospitalContext,
        }),
      });

      const rawBody = await res.text();
      let data: { reply?: string; error?: string } = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = {};
      }

      if (!res.ok) {
        throw new Error(formatUserFriendlyError(data.error || '', res.status));
      }

      const botMsg: ChatMessage = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: data.reply || 'No response returned.',
      };
      setMessages([...nextHistory, botMsg]);
    } catch (err) {
      // Preserve all prior confirmed turns without leaving an orphaned user message
      setMessages(priorMessages);
      setFailedPrompt(trimmed);
      setInput(trimmed);
      const rawMsg = err instanceof Error ? err.message : '';
      setError(formatUserFriendlyError(rawMsg));
    } finally {
      inFlightRef.current = false;
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <>
      {/* Compact Bottom-Right Launcher */}
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open OPD Assistant Chatbot"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg shadow-sm border border-teal-800/30 transition-colors whitespace-nowrap"
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span>OPD Chatbot</span>
        </button>
      )}

      {/* Slide-Over Clinical Chatbot Drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/25"
            onClick={() => onOpenChange(false)}
          />
          <aside
            role="dialog"
            aria-label="OPD Assistant Chatbot"
            className="relative z-10 w-full sm:w-[420px] max-w-full h-full bg-white border-l border-slate-200 flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  OPD Chatbot
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                  {roomLoads.length > 0
                    ? `${roomLoads.length} rooms · ${kpiSummary.waitingCount} waiting · EN / हिन्दी`
                    : 'Indian Hospital OPD Helpdesk · EN / हिन्दी'}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    title="Clear conversation"
                    disabled={sending}
                    onClick={() => {
                      setMessages([]);
                      setError(null);
                      setFailedPrompt(null);
                      setEmergencyNotice(false);
                    }}
                    className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors disabled:opacity-40"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close OPD Assistant"
                  onClick={() => onOpenChange(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Immediate Emergency Safety Notice (0ms client-side guard) */}
            {emergencyNotice && (
              <div className="px-4 py-3 bg-red-50 border-b border-red-200 flex items-start gap-2.5 text-xs text-red-900">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-red-800">
                    Emergency Medical Alert — Do Not Wait in Routine OPD Queue
                  </p>
                  <p className="leading-relaxed">
                    For chest pain, severe breathlessness, stroke signs, or collapse, proceed immediately to the Hospital Emergency / Casualty Room or dial <strong>108 / 112</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* Messages Thread */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/60">
              {messages.length === 0 ? (
                <div className="space-y-5">
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                    <p className="text-sm font-semibold text-slate-900">
                      Ask about live queues, rooms, or patient guidance
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Connected to your live OPD consultation rooms and active queue. Ask in English, Hindi, or Hinglish for token wait estimates, operational KPIs, or waiting-hall announcements.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-500">Suggested questions</p>
                    <div className="space-y-2">
                      {(roomLoads.length > 0 ? LIVE_QUICK_PROMPTS : GENERAL_QUICK_PROMPTS).map(
                        (prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            disabled={sending}
                            onClick={() => void sendMessage(prompt)}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors disabled:opacity-50"
                          >
                            {prompt}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-slate-800 border border-slate-200'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}

              {sending && (
                <div className="flex justify-start">
                  <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">
                    Checking live OPD status...
                  </div>
                </div>
              )}

              {error && (
                <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3.5 py-3 space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  {failedPrompt && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(failedPrompt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-900 bg-white hover:bg-red-100 border border-red-300 rounded-md transition-colors disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry Message
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSubmit}
              className="p-4 bg-white border-t border-slate-200 flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                disabled={sending}
                onChange={(e) => setInput(e.target.value)}
                maxLength={1000}
                placeholder="Ask in English, Hindi, or Hinglish..."
                className="flex-1 h-10 px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-teal-600 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="h-10 px-3.5 inline-flex items-center justify-center text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
