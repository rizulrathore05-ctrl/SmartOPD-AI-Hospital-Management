import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createSafeDocId, sanitizeDepartment, sanitizeString } from './opdLogic';
import type {
  Department,
  HospitalProfile,
  IntakeLanguage,
  OpdRoom,
  OpdToken,
  PriorityLevel,
  RegistrationType,
  RoomStatus,
  TokenStatus,
} from '../types/opd';

export async function ensureHospitalProfile(
  uid: string,
  displayName: string
): Promise<HospitalProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as HospitalProfile;
    }
    const cleanName = sanitizeString(displayName || 'OPD Coordinator', 100) || 'OPD Coordinator';
    const profilePayload = {
      ownerId: uid,
      displayName: cleanName,
      hospitalName: 'Safdarjung Multi-Specialty Hospital',
      city: 'New Delhi',
      shiftLabel: 'Morning OPD (08:30 – 13:30)',
      seededDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profilePayload);
    return {
      ownerId: uid,
      displayName: cleanName,
      hospitalName: profilePayload.hospitalName,
      city: profilePayload.city,
      shiftLabel: profilePayload.shiftLabel,
      seededDemo: false,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateHospitalProfile(
  uid: string,
  updates: {
    displayName: string;
    hospitalName: string;
    city: string;
    shiftLabel: string;
  }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: sanitizeString(updates.displayName, 100) || 'OPD Coordinator',
      hospitalName: sanitizeString(updates.hospitalName, 140) || 'Hospital OPD',
      city: sanitizeString(updates.city, 80) || 'New Delhi',
      shiftLabel: sanitizeString(updates.shiftLabel, 60) || 'Morning OPD',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createOpdRoom(
  uid: string,
  input: {
    roomNumber: string;
    floor: string;
    department: Department;
    doctorName: string;
    qualification: string;
    avgConsultMins: number;
  }
): Promise<string> {
  const roomId = createSafeDocId('room');
  const path = `opdRooms/${roomId}`;
  const cleanRoomNum = sanitizeString(input.roomNumber, 20).replace(/[^A-Za-z0-9\- ]/g, '') || '101';
  const mins = Math.max(3, Math.min(60, Math.round(Number(input.avgConsultMins) || 10)));
  try {
    await setDoc(doc(db, 'opdRooms', roomId), {
      ownerId: uid,
      roomNumber: cleanRoomNum,
      floor: sanitizeString(input.floor, 40) || 'Ground Floor',
      department: sanitizeDepartment(input.department),
      doctorName: sanitizeString(input.doctorName, 100),
      qualification: sanitizeString(input.qualification, 80) || 'MBBS, MD',
      status: 'available' as RoomStatus,
      avgConsultMins: mins,
      currentTokenNumber: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return roomId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRoomState(
  roomId: string,
  status: RoomStatus,
  currentTokenNumber: string,
  avgConsultMins: number
): Promise<void> {
  const path = `opdRooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'opdRooms', roomId), {
      status,
      currentTokenNumber: sanitizeString(currentTokenNumber, 20),
      avgConsultMins: Math.max(3, Math.min(60, Math.round(avgConsultMins))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteOpdRoom(roomId: string): Promise<void> {
  const path = `opdRooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'opdRooms', roomId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface CreateTokenInput {
  tokenNumber: string;
  patientName: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  abhaLast4: string;
  registrationType: RegistrationType;
  language: IntakeLanguage;
  symptoms: string;
  department: Department;
  roomId: string;
  roomNumber: string;
  doctorName: string;
  priority: PriorityLevel;
  isSeniorOrMaternal: boolean;
  estimatedConsultMins: number;
  estimatedWaitMins: number;
  aiSummary: string;
  aiVitalsChecklist: string[];
}

export async function createOpdToken(uid: string, input: CreateTokenInput): Promise<string> {
  const tokenId = createSafeDocId('tok');
  const path = `opdTokens/${tokenId}`;
  const cleanTokenNumber =
    sanitizeString(input.tokenNumber.toUpperCase(), 20).replace(/[^A-Z0-9-]/g, '') || 'OP-101';
  const cleanAbha = sanitizeString(input.abhaLast4, 8).replace(/[^0-9-]/g, '');
  const cleanChecklist = (input.aiVitalsChecklist || [])
    .map((item) => sanitizeString(String(item), 160))
    .filter(Boolean)
    .slice(0, 6);

  try {
    await setDoc(doc(db, 'opdTokens', tokenId), {
      ownerId: uid,
      tokenNumber: cleanTokenNumber,
      patientName: sanitizeString(input.patientName, 100),
      age: Math.max(0, Math.min(120, Math.round(Number(input.age) || 30))),
      gender: input.gender,
      abhaLast4: cleanAbha,
      registrationType: input.registrationType,
      language: input.language,
      symptoms: sanitizeString(input.symptoms, 500),
      department: sanitizeDepartment(input.department),
      roomId: input.roomId,
      roomNumber: sanitizeString(input.roomNumber, 20),
      doctorName: sanitizeString(input.doctorName, 100),
      priority: input.priority,
      isSeniorOrMaternal: Boolean(input.isSeniorOrMaternal),
      status: 'waiting' as TokenStatus,
      estimatedConsultMins: Math.max(3, Math.min(60, Math.round(input.estimatedConsultMins || 10))),
      estimatedWaitMins: Math.max(0, Math.min(360, Math.round(input.estimatedWaitMins || 0))),
      actualWaitMins: 0,
      aiSummary: sanitizeString(input.aiSummary, 400),
      aiVitalsChecklist: cleanChecklist,
      rebalanceNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return tokenId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTokenStatus(
  token: OpdToken,
  nextStatus: TokenStatus,
  actualWaitMins?: number
): Promise<void> {
  const path = `opdTokens/${token.id}`;
  const computedWait =
    actualWaitMins !== undefined
      ? Math.max(0, Math.min(360, Math.round(actualWaitMins)))
      : token.createdAt?.toMillis
      ? Math.max(1, Math.min(360, Math.round((Date.now() - token.createdAt.toMillis()) / 60000)))
      : token.actualWaitMins || token.estimatedWaitMins;

  try {
    await updateDoc(doc(db, 'opdTokens', token.id), {
      status: nextStatus,
      actualWaitMins: nextStatus === 'waiting' ? 0 : computedWait,
      estimatedWaitMins: nextStatus === 'waiting' ? token.estimatedWaitMins : 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reassignTokenRoom(
  tokenId: string,
  targetRoom: OpdRoom,
  newEstWaitMins: number,
  rebalanceNote: string
): Promise<void> {
  const path = `opdTokens/${tokenId}`;
  try {
    await updateDoc(doc(db, 'opdTokens', tokenId), {
      roomId: targetRoom.id,
      roomNumber: targetRoom.roomNumber,
      doctorName: targetRoom.doctorName,
      department: targetRoom.department,
      estimatedWaitMins: Math.max(0, Math.min(360, Math.round(newEstWaitMins))),
      rebalanceNote: sanitizeString(rebalanceNote, 240),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveShiftReport(
  uid: string,
  payload: {
    hospitalName: string;
    shiftLabel: string;
    summary: string;
    bottleneckAlert: string;
    recommendations: string[];
    avgWaitMins: number;
    totalPatients: number;
  }
): Promise<string> {
  const reportId = createSafeDocId('rep');
  const path = `shiftReports/${reportId}`;
  const cleanRecs = payload.recommendations
    .map((r) => sanitizeString(String(r), 160))
    .filter(Boolean)
    .slice(0, 6);
  try {
    await setDoc(doc(db, 'shiftReports', reportId), {
      ownerId: uid,
      hospitalName: sanitizeString(payload.hospitalName, 140),
      shiftLabel: sanitizeString(payload.shiftLabel, 60),
      summary: sanitizeString(payload.summary, 2000),
      bottleneckAlert: sanitizeString(payload.bottleneckAlert, 500),
      recommendations: cleanRecs,
      avgWaitMins: Math.max(0, Math.min(360, Math.round(payload.avgWaitMins))),
      totalPatients: Math.max(0, Math.min(5000, Math.round(payload.totalPatients))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function seedSampleOpdShift(uid: string): Promise<void> {
  // Explicitly bounded to 10 documents (4 OPD rooms + 6 patient tokens)
  const room1Id = await createOpdRoom(uid, {
    roomNumber: 'OPD-101',
    floor: 'Ground Floor · Block A',
    department: 'General Medicine',
    doctorName: 'Dr. Rajeshwar Kulkarni',
    qualification: 'MBBS, MD (Internal Medicine)',
    avgConsultMins: 12,
  });

  const room2Id = await createOpdRoom(uid, {
    roomNumber: 'OPD-102',
    floor: 'Ground Floor · Block A',
    department: 'General Medicine',
    doctorName: 'Dr. Ananya Deshmukh',
    qualification: 'MBBS, DNB (Family Medicine)',
    avgConsultMins: 9,
  });

  const room3Id = await createOpdRoom(uid, {
    roomNumber: 'OPD-201',
    floor: 'First Floor · Cardiac Wing',
    department: 'Cardiology',
    doctorName: 'Dr. Vikramjit Singh',
    qualification: 'MD, DM (Cardiology)',
    avgConsultMins: 15,
  });

  const room4Id = await createOpdRoom(uid, {
    roomNumber: 'OPD-204',
    floor: 'First Floor · Maternal & Child',
    department: 'Pediatrics',
    doctorName: 'Dr. Meera Subramanian',
    qualification: 'MBBS, MD (Pediatrics)',
    avgConsultMins: 10,
  });

  // Token 1: Currently in consultation in Room 101
  const tok1Id = await createOpdToken(uid, {
    tokenNumber: 'GM-101',
    patientName: 'Suresh Chandra Verma',
    age: 68,
    gender: 'Male',
    abhaLast4: '4821',
    registrationType: 'abha_scan',
    language: 'Hindi',
    symptoms: 'Uncontrolled blood pressure (164/96) with morning dizziness for 2 days.',
    department: 'General Medicine',
    roomId: room1Id,
    roomNumber: 'OPD-101',
    doctorName: 'Dr. Rajeshwar Kulkarni',
    priority: 'priority',
    isSeniorOrMaternal: true,
    estimatedConsultMins: 14,
    estimatedWaitMins: 12,
    aiSummary: '68M senior citizen with symptomatic hypertension (164/96) and orthostatic dizziness; review antihypertensive adherence.',
    aiVitalsChecklist: ['Seated & Standing BP', 'SpO2 & Pulse', 'Random Blood Sugar'],
  });

  // Token 2: Waiting in overloaded Room 101 (great candidate for AI rebalance to Room 102!)
  await createOpdToken(uid, {
    tokenNumber: 'GM-102',
    patientName: 'Kavita Devi Sharma',
    age: 71,
    gender: 'Female',
    abhaLast4: '9034',
    registrationType: 'walk_in',
    language: 'Hindi',
    symptoms: 'Teen din se bukhar aur khansi, kamzori lag rahi hai.',
    department: 'General Medicine',
    roomId: room1Id,
    roomNumber: 'OPD-101',
    doctorName: 'Dr. Rajeshwar Kulkarni',
    priority: 'priority',
    isSeniorOrMaternal: true,
    estimatedConsultMins: 12,
    estimatedWaitMins: 26,
    aiSummary: '71F presenting with 3-day febrile illness, cough, and generalized weakness; rule out LRTI / viral fever.',
    aiVitalsChecklist: ['Axillary Temp', 'SpO2 Check', 'Chest Auscultation Prep'],
  });

  // Token 3: Waiting in overloaded Room 101
  await createOpdToken(uid, {
    tokenNumber: 'GM-103',
    patientName: 'Rohan Malhotra',
    age: 34,
    gender: 'Male',
    abhaLast4: '1156',
    registrationType: 'online_slot',
    language: 'English',
    symptoms: 'Routine quarterly Type-2 diabetes HbA1c review and prescription renewal.',
    department: 'General Medicine',
    roomId: room1Id,
    roomNumber: 'OPD-101',
    doctorName: 'Dr. Rajeshwar Kulkarni',
    priority: 'standard',
    isSeniorOrMaternal: false,
    estimatedConsultMins: 8,
    estimatedWaitMins: 38,
    aiSummary: '34M routine T2DM follow-up with HbA1c lab report ready for medication refill.',
    aiVitalsChecklist: ['Fasting/PP Sugar Log', 'Weight & BMI', 'BP Check'],
  });

  // Token 4: Waiting in overloaded Room 101
  await createOpdToken(uid, {
    tokenNumber: 'GM-104',
    patientName: 'Priya Nair',
    age: 29,
    gender: 'Female',
    abhaLast4: '7742',
    registrationType: 'abha_scan',
    language: 'Hinglish',
    symptoms: 'Persistent acidity, upper abdominal discomfort after meals since 5 days.',
    department: 'General Medicine',
    roomId: room1Id,
    roomNumber: 'OPD-101',
    doctorName: 'Dr. Rajeshwar Kulkarni',
    priority: 'standard',
    isSeniorOrMaternal: false,
    estimatedConsultMins: 9,
    estimatedWaitMins: 46,
    aiSummary: '29F postprandial epigastric burning x5 days consistent with acid peptic symptoms; no red flags.',
    aiVitalsChecklist: ['BP & Pulse', 'Abdominal Pain Score'],
  });

  // Token 5: Cardiology Emergency fast-track
  await createOpdToken(uid, {
    tokenNumber: 'CD-201',
    patientName: 'Harbhajan Singh Gill',
    age: 59,
    gender: 'Male',
    abhaLast4: '6309',
    registrationType: 'walk_in',
    language: 'Hinglish',
    symptoms: 'Subah se chhati mein bharipan aur bayein haath mein dard, pasina aa raha hai.',
    department: 'Cardiology',
    roomId: room3Id,
    roomNumber: 'OPD-201',
    doctorName: 'Dr. Vikramjit Singh',
    priority: 'emergency',
    isSeniorOrMaternal: false,
    estimatedConsultMins: 18,
    estimatedWaitMins: 4,
    aiSummary: '59M acute chest heaviness radiating to left arm with diaphoresis since morning — immediate ACS triage.',
    aiVitalsChecklist: ['STAT 12-Lead ECG', 'SpO2 & Continuous Pulse', 'BP Both Arms', 'Troponin Prep'],
  });

  // Token 6: Pediatrics Urgent
  await createOpdToken(uid, {
    tokenNumber: 'PD-301',
    patientName: 'Aarav Joshi',
    age: 5,
    gender: 'Male',
    abhaLast4: '2290',
    registrationType: 'walk_in',
    language: 'Hindi',
    symptoms: '103°F high fever since last night, refusing fluids and ear pain.',
    department: 'Pediatrics',
    roomId: room4Id,
    roomNumber: 'OPD-204',
    doctorName: 'Dr. Meera Subramanian',
    priority: 'urgent',
    isSeniorOrMaternal: false,
    estimatedConsultMins: 11,
    estimatedWaitMins: 8,
    aiSummary: '5M high-grade fever (103F) with otalgia and reduced oral intake; assess hydration and otitis media.',
    aiVitalsChecklist: ['Pediatric Weight', 'Temp & Heart Rate', 'Hydration Check'],
  });

  // Transition Token 1 into active consultation and mark Room 101 in_consult
  await updateDoc(doc(db, 'opdTokens', tok1Id), {
    status: 'in_consult',
    actualWaitMins: 11,
    estimatedWaitMins: 0,
    updatedAt: serverTimestamp(),
  });

  await updateRoomState(room1Id, 'in_consult', 'GM-101', 12);

  // Also ensure Room 102 is explicitly open & ready
  await updateRoomState(room2Id, 'available', '', 9);

  await updateDoc(doc(db, 'users', uid), {
    seededDemo: true,
    updatedAt: serverTimestamp(),
  });
}
