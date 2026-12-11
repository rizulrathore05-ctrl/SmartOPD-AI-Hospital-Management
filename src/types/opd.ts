import type { Timestamp } from 'firebase/firestore';

export const DEPARTMENTS = [
  'General Medicine',
  'Cardiology',
  'Pediatrics',
  'Orthopedics',
  'Gynecology',
  'ENT',
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export type PriorityLevel = 'emergency' | 'urgent' | 'priority' | 'standard';

export type TokenStatus = 'waiting' | 'called' | 'in_consult' | 'completed' | 'cancelled';

export type RoomStatus = 'available' | 'in_consult' | 'break';

export type RegistrationType = 'walk_in' | 'abha_scan' | 'online_slot';

export type IntakeLanguage = 'English' | 'Hindi' | 'Hinglish';

export interface HospitalProfile {
  ownerId: string;
  displayName: string;
  hospitalName: string;
  city: string;
  shiftLabel: string;
  seededDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OpdRoom {
  id: string;
  ownerId: string;
  roomNumber: string;
  floor: string;
  department: Department;
  doctorName: string;
  qualification: string;
  status: RoomStatus;
  avgConsultMins: number;
  currentTokenNumber: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OpdToken {
  id: string;
  ownerId: string;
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
  status: TokenStatus;
  estimatedConsultMins: number;
  estimatedWaitMins: number;
  actualWaitMins: number;
  aiSummary: string;
  aiVitalsChecklist: string[];
  rebalanceNote: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ShiftReport {
  id: string;
  ownerId: string;
  hospitalName: string;
  shiftLabel: string;
  summary: string;
  bottleneckAlert: string;
  recommendations: string[];
  avgWaitMins: number;
  totalPatients: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AiTriageResult {
  recommendedDepartment: Department;
  priority: PriorityLevel;
  estimatedConsultMins: number;
  clinicalRationale: string;
  doctorBrief: string;
  vitalsChecklist: string[];
  suggestedRoomId: string;
  patientGuidanceHindi: string;
}

export interface AiRebalanceSuggestion {
  tokenId: string;
  tokenNumber: string;
  patientName: string;
  fromRoomNumber: string;
  toRoomId: string;
  toRoomNumber: string;
  toDoctorName: string;
  toDepartment: Department;
  estimatedMinutesSaved: number;
  reason: string;
}

export interface AiQueueOptimization {
  overallAssessment: string;
  projectedWaitReductionMins: number;
  bottleneckRoom: string;
  suggestions: AiRebalanceSuggestion[];
}

export type ActiveView = 'queue' | 'checkin' | 'rooms' | 'display' | 'analytics';
