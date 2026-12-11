import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

const VALID_DEPARTMENTS = [
  'General Medicine',
  'Cardiology',
  'Pediatrics',
  'Orthopedics',
  'Gynecology',
  'ENT',
] as const;

const PRIMARY_CHAT_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_CHAT_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractStatusCode(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.status === 'number') return rec.status;
    if (typeof rec.code === 'number') return rec.code;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('"code":503') || msg.includes('503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('"code":400') || msg.includes('API_KEY_INVALID') || msg.includes('GEMINI_API_KEY')) return 400;
  if (msg.includes('"code":404') || msg.includes('NOT_FOUND')) return 404;
  return null;
}

function isRetryableError(err: unknown): boolean {
  const code = extractStatusCode(err);
  if (code === 503 || code === 429 || code === 502 || code === 504) return true;
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('high demand') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('rate limit') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getModelThinkingConfig(model: string): { thinkingConfig?: { thinkingLevel: ThinkingLevel } } {
  if (model === 'gemini-4-hydrogen') {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

async function callGeminiWithRetry<T>(
  operation: (model: string) => Promise<T>,
  models: string[] = [PRIMARY_CHAT_MODEL, FALLBACK_CHAT_MODEL]
): Promise<T> {
  let lastError: unknown;

  for (const model of models) {
    const maxAttempts = model === models[0] ? 3 : 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await operation(model);
      } catch (err) {
        lastError = err;
        const status = extractStatusCode(err);
        console.warn(
          `[Gemini] Attempt ${attempt + 1}/${maxAttempts} on ${model} failed (status=${status ?? 'unknown'})`
        );

        if (!isRetryableError(err)) {
          throw err;
        }

        if (attempt < maxAttempts - 1) {
          const baseDelay = 450 * Math.pow(2, attempt);
          const jitter = Math.floor(Math.random() * 300);
          await sleep(Math.min(3500, baseDelay + jitter));
        }
      }
    }
  }

  throw lastError;
}

function handleAiError(res: express.Response, err: unknown) {
  const code = extractStatusCode(err);
  console.error(`[Gemini API Error] status=${code ?? 500}`);

  if (code === 503) {
    return res.status(503).json({
      error:
        'The OPD AI assistant is temporarily experiencing high demand. Please wait a few seconds and try again.',
    });
  }
  if (code === 429) {
    return res.status(429).json({
      error:
        'The AI service has reached a temporary rate limit. Please wait a moment and try your request again.',
    });
  }
  if (code === 400 || code === 403) {
    return res.status(code).json({
      error:
        'The AI service could not be authenticated. Please check the server Gemini API key in Settings > Secrets.',
    });
  }
  if (code === 404) {
    return res.status(502).json({
      error: 'The configured AI model is currently unavailable. Please try again shortly.',
    });
  }
  return res.status(500).json({
    error: 'The OPD AI service encountered a temporary error. Please try again in a moment.',
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const ALLOWED_SCREENSHOTS = new Set([
  'homepage.png',
  'ai-triage.png',
  'queue-management.png',
  'abha-checkin.png',
  'waiting-display.png',
  'chatbot.png',
  'dashboard.png',
]);

app.get('/api/screenshots/download-all', (_req, res) => {
  const zipPath = path.resolve(__dirname, 'screenshots', 'arogyaflow-opd-screenshots.zip');
  if (!fs.existsSync(zipPath)) {
    return res.status(404).json({ error: 'Screenshots archive not found.' });
  }
  res.download(zipPath, 'arogyaflow-opd-screenshots.zip');
});

app.get('/api/screenshots/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!ALLOWED_SCREENSHOTS.has(filename)) {
    return res.status(404).json({ error: 'Screenshot not found.' });
  }
  const filePath = path.resolve(__dirname, 'screenshots', filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Screenshot not found.' });
  }
  res.download(filePath, filename);
});

app.post('/api/ai/triage', async (req, res) => {
  try {
    const {
      symptoms,
      age,
      gender,
      language,
      isSeniorOrMaternal,
      availableRooms,
    } = req.body as {
      symptoms?: string;
      age?: number;
      gender?: string;
      language?: string;
      isSeniorOrMaternal?: boolean;
      availableRooms?: Array<{
        id: string;
        roomNumber: string;
        department: string;
        doctorName: string;
        status: string;
        waitingCount: number;
        estWaitMins: number;
      }>;
    };

    if (!symptoms || typeof symptoms !== 'string' || symptoms.trim().length < 2) {
      return res.status(400).json({ error: 'Please enter patient symptoms before running AI triage.' });
    }

    const ai = getGeminiClient();
    const roomsContext = Array.isArray(availableRooms)
      ? availableRooms
          .map(
            (r) =>
              `- Room ID: ${r.id} | Room ${r.roomNumber} | Dept: ${r.department} | Doctor: ${r.doctorName} | Status: ${r.status} | Waiting: ${r.waitingCount} | EstWait: ${r.estWaitMins}m`
          )
          .join('\n')
      : 'No rooms provided';

    const prompt = `Patient Intake Record (Indian Hospital OPD):
- Age: ${age ?? 'Unknown'} years
- Gender: ${gender ?? 'Unknown'}
- Input Language: ${language ?? 'English'}
- Senior Citizen (65+) / Expectant Mother Flag: ${isSeniorOrMaternal ? 'Yes' : 'No'}
- Chief Complaint / Symptoms: "${symptoms.trim().slice(0, 500)}"

Active OPD Consultation Rooms:
${roomsContext}

Instructions:
1. Understand English, Hindi, or Hinglish complaints accurately.
2. Assign the most clinically appropriate department from strictly: ${VALID_DEPARTMENTS.join(', ')}.
3. Assign priority:
   - "emergency": acute chest pain, breathlessness/dyspnea, stroke signs, severe pediatric distress, uncontrolled bleeding, SpO2 danger.
   - "urgent": high persistent fever (>102F), acute trauma/fracture, obstetric complications, severe dehydration, acute ear/throat obstruction.
   - "priority": senior citizens (65+), expectant mothers, infants, chronic uncontrolled hypertension/diabetes flare.
   - "standard": routine follow-up, mild viral cold, prescription refill, minor musculoskeletal ache.
4. Estimate realistic consultation minutes (between 6 and 25) to refine waiting-room ETAs.
5. Write a crisp clinical English pre-consultation brief (under 240 chars) for the doctor to save consultation time.
6. Suggest 2 to 4 pre-consultation nursing vitals/checks (e.g., "BP & Pulse", "SpO2 Check", "12-Lead ECG", "Random Blood Sugar").
7. Pick the best suggestedRoomId from the Active OPD Consultation Rooms list matching the recommended department with the lowest estimated wait (avoid rooms on "break" if another room in that department is open; if none in that department exist, pick the lowest-wait available General Medicine room or first room).
8. Provide a short polite guidance line in bilingual English/Hindi for the patient.`;

    const response = await callGeminiWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an expert clinical triage decision-support system for Indian multi-specialty hospital OPDs. Provide conservative, safety-first outpatient routing and concise clinical intake briefs. Output strictly valid JSON matching the schema.',
          ...getModelThinkingConfig(model),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedDepartment: {
                type: Type.STRING,
                description: 'One of General Medicine, Cardiology, Pediatrics, Orthopedics, Gynecology, ENT',
              },
              priority: {
                type: Type.STRING,
                description: 'One of emergency, urgent, priority, standard',
              },
              estimatedConsultMins: {
                type: Type.INTEGER,
                description: 'Estimated doctor consultation duration in minutes between 6 and 25',
              },
              clinicalRationale: {
                type: Type.STRING,
                description: 'Short 1-sentence reason for triage priority and department',
              },
              doctorBrief: {
                type: Type.STRING,
                description: 'Concise English pre-consultation brief for the physician (max 240 chars)',
              },
              vitalsChecklist: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 4 quick pre-consult nursing checks',
              },
              suggestedRoomId: {
                type: Type.STRING,
                description: 'Exact Room ID from the provided active rooms list',
              },
              patientGuidanceHindi: {
                type: Type.STRING,
                description: 'Short bilingual English/Hindi patient guidance message',
              },
            },
            required: [
              'recommendedDepartment',
              'priority',
              'estimatedConsultMins',
              'clinicalRationale',
              'doctorBrief',
              'vitalsChecklist',
              'suggestedRoomId',
              'patientGuidanceHindi',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err);
  }
});

app.post('/api/ai/optimize-queue', async (req, res) => {
  try {
    const { rooms, waitingTokens } = req.body as {
      rooms?: Array<{
        id: string;
        roomNumber: string;
        department: string;
        doctorName: string;
        status: string;
        avgConsultMins: number;
        waitingCount: number;
        estWaitMins: number;
      }>;
      waitingTokens?: Array<{
        id: string;
        tokenNumber: string;
        patientName: string;
        department: string;
        roomId: string;
        roomNumber: string;
        priority: string;
        estimatedWaitMins: number;
        estimatedConsultMins: number;
        isSeniorOrMaternal: boolean;
        symptoms: string;
      }>;
    };

    if (!Array.isArray(rooms) || rooms.length === 0) {
      return res.status(400).json({ error: 'Add at least one OPD consultation room to analyze queue wait times.' });
    }

    const ai = getGeminiClient();

    const prompt = `Live Indian Hospital OPD Floor State:

Consultation Rooms:
${JSON.stringify(rooms, null, 2)}

Waiting Queue Tokens:
${JSON.stringify(waitingTokens ?? [], null, 2)}

Instructions:
Analyze waiting time bottlenecks across OPD rooms and generate concrete queue rebalancing moves that reduce patient waiting times right now.
Rules:
1. Only suggest moving patients who are currently in the waitingTokens list.
2. Target rooms MUST be from the provided rooms list and MUST NOT have status "break".
3. Prefer moving patients to another room in the SAME department with a significantly lower estimated wait, OR moving general/fever/screening cases from an overloaded specialty or paused room ("break") to an available General Medicine room with low wait.
4. Prioritize reducing wait times for emergency, urgent, and senior/maternal patients first, and any patient waiting over 25 minutes.
5. Never suggest a room ID that does not exist in the provided rooms list. If the floor is already well-balanced, return an empty suggestions array and state that clearly in overallAssessment.`;

    const response = await callGeminiWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an Indian hospital OPD operations optimization engine specializing in patient wait-time reduction and NABH queue flow efficiency. Output strictly valid JSON.',
          ...getModelThinkingConfig(model),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallAssessment: {
                type: Type.STRING,
                description: 'Concise 2-sentence operational diagnosis of current OPD wait-time bottlenecks',
              },
              projectedWaitReductionMins: {
                type: Type.INTEGER,
                description: 'Estimated average wait minutes saved across rebalanced patients',
              },
              bottleneckRoom: {
                type: Type.STRING,
                description: 'Most congested room number and department, or None if balanced',
              },
              suggestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tokenId: { type: Type.STRING },
                    tokenNumber: { type: Type.STRING },
                    patientName: { type: Type.STRING },
                    fromRoomNumber: { type: Type.STRING },
                    toRoomId: { type: Type.STRING },
                    toRoomNumber: { type: Type.STRING },
                    toDoctorName: { type: Type.STRING },
                    toDepartment: { type: Type.STRING },
                    estimatedMinutesSaved: { type: Type.INTEGER },
                    reason: { type: Type.STRING },
                  },
                  required: [
                    'tokenId',
                    'tokenNumber',
                    'patientName',
                    'fromRoomNumber',
                    'toRoomId',
                    'toRoomNumber',
                    'toDoctorName',
                    'toDepartment',
                    'estimatedMinutesSaved',
                    'reason',
                  ],
                },
              },
            },
            required: ['overallAssessment', 'projectedWaitReductionMins', 'bottleneckRoom', 'suggestions'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err);
  }
});

app.post('/api/ai/shift-brief', async (req, res) => {
  try {
    const { hospitalName, shiftLabel, metrics } = req.body as {
      hospitalName?: string;
      shiftLabel?: string;
      metrics?: Record<string, unknown>;
    };

    const ai = getGeminiClient();

    const prompt = `Hospital: ${hospitalName || 'Multi-Specialty OPD'}
Shift: ${shiftLabel || 'Morning OPD Shift'}
Live Shift Metrics:
${JSON.stringify(metrics ?? {}, null, 2)}

Generate an executive OPD Shift Operations Brief for the Medical Superintendent focusing on patient waiting time reduction, ABHA fast-track uptake, senior/emergency compliance, and staffing recommendations for the next OPD block. Keep the summary concise (under 1400 chars) and recommendations actionable (3 to 5 bullet points, each under 140 chars).`;

    const response = await callGeminiWithRetry((model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a healthcare operations advisor for Indian tertiary hospitals accredited under NABH standards. Produce crisp, metric-grounded OPD shift briefs without fluff.',
          ...getModelThinkingConfig(model),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Executive shift summary grounded in the provided wait-time metrics',
              },
              bottleneckAlert: {
                type: Type.STRING,
                description: 'Single-sentence key bottleneck warning or nominal status',
              },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 to 5 concise operational recommendations for the next shift',
              },
            },
            required: ['summary', 'bottleneckAlert', 'recommendations'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    handleAiError(res, err);
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { messages, hospitalContext } = req.body as {
      messages?: Array<{ role: 'user' | 'model'; text: string }>;
      hospitalContext?: {
        hospitalName?: string;
        city?: string;
        shiftLabel?: string;
        kpiSummary?: {
          totalTokens: number;
          waitingCount: number;
          inConsultCount: number;
          completedCount: number;
          medianWaitMins: number;
          urgentOrEmergencyCount: number;
          abhaAdoptionPercent: number;
        };
        rooms?: Array<{
          roomNumber: string;
          department: string;
          doctorName: string;
          status: string;
          waitingCount: number;
          estWaitMins: number;
          currentTokenNumber: string;
        }>;
        waitingTokens?: Array<{
          tokenNumber: string;
          patientName: string;
          department: string;
          roomNumber: string;
          priority: string;
          estWaitMins: number;
          status: string;
        }>;
      };
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Please send a message to start the conversation.' });
    }

    const latest = messages[messages.length - 1];
    if (!latest || latest.role !== 'user' || !latest.text?.trim()) {
      return res.status(400).json({ error: 'The latest message must be non-empty user text.' });
    }

    const ai = getGeminiClient();

    const roomsList =
      Array.isArray(hospitalContext?.rooms) && hospitalContext.rooms.length > 0
        ? hospitalContext.rooms
            .map(
              (r) =>
                `- ${r.roomNumber} (${r.department}, ${r.doctorName}): status=${r.status}, serving=${r.currentTokenNumber || 'none'}, waiting=${r.waitingCount}, estWait=${r.estWaitMins}m`
            )
            .join('\n')
        : 'No OPD rooms currently configured.';

    const tokensList =
      Array.isArray(hospitalContext?.waitingTokens) && hospitalContext.waitingTokens.length > 0
        ? hospitalContext.waitingTokens
            .slice(0, 30)
            .map(
              (t) =>
                `- ${t.tokenNumber} (${t.patientName}): ${t.department}, ${t.roomNumber}, priority=${t.priority}, status=${t.status}, estWait=${t.estWaitMins}m`
            )
            .join('\n')
        : 'No active patients in queue.';

    const kpiLine = hospitalContext?.kpiSummary
      ? `Total Tokens: ${hospitalContext.kpiSummary.totalTokens}, Waiting: ${hospitalContext.kpiSummary.waitingCount}, In Consult: ${hospitalContext.kpiSummary.inConsultCount}, Completed: ${hospitalContext.kpiSummary.completedCount}, Median Est. Wait: ${hospitalContext.kpiSummary.medianWaitMins} min, Emergency/Urgent: ${hospitalContext.kpiSummary.urgentOrEmergencyCount}, ABHA Scan & Share: ${hospitalContext.kpiSummary.abhaAdoptionPercent}%`
      : 'No live shift metrics loaded yet.';

    const systemInstruction = `You are the ArogyaFlow OPD Assistant for an Indian multi-specialty hospital outpatient department.
Hospital: ${hospitalContext?.hospitalName || 'Multi-Specialty Hospital OPD'} (${hospitalContext?.city || 'India'})
Shift: ${hospitalContext?.shiftLabel || 'Morning OPD Shift'}

Live OPD Operational KPIs:
${kpiLine}

Live OPD Consultation Rooms:
${roomsList}

Live Active Patient Queue:
${tokensList}

CRITICAL MEDICAL SAFETY RULE (HIGHEST PRIORITY):
- If a patient or user mentions chest pain, tightness/heaviness in the chest, severe breathlessness/difficulty breathing, sudden weakness/slurred speech/stroke symptoms, unconsciousness/fainting, uncontrolled bleeding, seizures, or severe pediatric distress (in English, Hindi, or Hinglish), you MUST IMMEDIATELY advise seeking urgent Emergency / Casualty medical assessment right now (or calling India emergency services 108 / 112). Explicitly state NOT to wait in a routine OPD registration queue or wait for chatbot processing.

Guidelines:
- Help hospital staff (receptionists, triage nurses, coordinators, doctors) and patients with OPD registration, ABHA Scan & Share workflows, live wait times, token lookups, room load balancing, operational KPIs, priority policies (emergencies, senior citizens 65+, expectant mothers), and bilingual English/Hindi/Hinglish announcements.
- Reply in the user's language (English, Hindi, or Hinglish) unless they ask for a translation.
- Keep answers concise, clear, and practical.
- Ground every token, room, KPI, and wait-time answer strictly in the Live OPD data above; never invent token numbers, room loads, or dataset counts not present above. If the live workspace has no records loaded yet, explain that clearly and suggest loading or adding OPD shift data.`;

    // Sanitize prior history so roles alternate cleanly without orphaned user turns
    const rawPrior = messages.slice(0, -1).slice(-14);
    const sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const m of rawPrior) {
      if ((m.role !== 'user' && m.role !== 'model') || !m.text?.trim()) continue;
      if (sanitizedHistory.length === 0 && m.role !== 'user') continue;
      if (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1].role === m.role) {
        continue;
      }
      sanitizedHistory.push({
        role: m.role,
        parts: [{ text: String(m.text).slice(0, 1500) }],
      });
    }
    if (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1].role === 'user') {
      sanitizedHistory.pop();
    }

    const userText = latest.text.trim().slice(0, 1500);

    const response = await callGeminiWithRetry(async (model) => {
      const chat = ai.chats.create({
        model,
        history: sanitizedHistory,
        config: {
          systemInstruction,
          ...getModelThinkingConfig(model),
        },
      });
      return chat.sendMessage({ message: userText });
    });

    res.json({ reply: (response.text ?? '').trim() });
  } catch (err) {
    handleAiError(res, err);
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ArogyaFlow OPD server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
