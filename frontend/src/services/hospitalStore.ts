/**
 * Shared hospital appointments, departments, and patient queue tracking store.
 *
 * Bridges live FastAPI endpoints (/api/queue/snapshot, /api/doctors/directory,
 * /api/patients) with localStorage persistence for client-side appointment
 * booking, department metadata, and queue pause/resume controls.
 */

export type DepartmentKey =
  | "Cardiology"
  | "Ophthalmology"
  | "Orthopedics"
  | "General Medicine"
  | "Pulmonology"
  | "Emergency Medicine"
  | "Dressing & Procedures"
  | "Vaccination & Preventive"
  | "Dentistry";

export interface DepartmentItem {
  id: string;
  name: string;
  illustration: "heart" | "eye" | "bone" | "stethoscope" | "lungs" | "tooth";
  description: string;
  avgConsultMinutes: number;
  status: "Active" | "Limited";
}

export interface AppointmentRecord {
  id: string;
  token: string;
  patientName: string;
  phone: string;
  email: string;
  date: string;
  time: string;
  department: string;
  doctorId: number;
  doctorName: string;
  appointmentType: "Consultation" | "Follow-up" | "Walk-in" | "Urgent";
  notes: string;
  status: "Waiting" | "Called" | "In Consultation" | "Completed" | "Cancelled";
  createdAt: string;
}

const APPOINTMENTS_KEY = "vita.health.appointments.v1";
const DEPARTMENTS_KEY = "vita.health.departments.v1";
const QUEUE_PAUSED_KEY = "vita.health.queuePaused.v1";

export const DEFAULT_DEPARTMENTS: DepartmentItem[] = [
  {
    id: "cardiology",
    name: "Cardiology",
    illustration: "heart",
    description: "Acute cardiac triage, ECG diagnostics, and cardiovascular specialist consults.",
    avgConsultMinutes: 12,
    status: "Active",
  },
  {
    id: "ophthalmology",
    name: "Ophthalmology",
    illustration: "eye",
    description: "Comprehensive vision diagnostics, ocular trauma, and outpatient eye care.",
    avgConsultMinutes: 10,
    status: "Active",
  },
  {
    id: "orthopedics",
    name: "Orthopedics",
    illustration: "bone",
    description: "Musculoskeletal assessment, fracture care, and joint rehabilitation.",
    avgConsultMinutes: 14,
    status: "Active",
  },
  {
    id: "general-medicine",
    name: "General Medicine",
    illustration: "stethoscope",
    description: "Primary internal medicine, acute febrile care, and preventive checkups.",
    avgConsultMinutes: 8,
    status: "Active",
  },
  {
    id: "pulmonology",
    name: "Pulmonology",
    illustration: "lungs",
    description: "Breathing assessments, lung function diagnostics, and respiratory care.",
    avgConsultMinutes: 12,
    status: "Active",
  },
  {
    id: "emergency-medicine",
    name: "Emergency Medicine",
    illustration: "stethoscope",
    description: "Immediate priority triage, stabilization, and urgent emergency treatment.",
    avgConsultMinutes: 15,
    status: "Active",
  },
  {
    id: "dressing-and-procedures",
    name: "Dressing & Procedures",
    illustration: "stethoscope",
    description: "Wound care, sterile dressings, laceration repair, and minor procedures.",
    avgConsultMinutes: 10,
    status: "Active",
  },
  {
    id: "vaccination-and-preventive",
    name: "Vaccination & Preventive",
    illustration: "stethoscope",
    description: "Immunizations, health screenings, and preventive wellness visits.",
    avgConsultMinutes: 8,
    status: "Active",
  },
  {
    id: "dentistry",
    name: "Dentistry",
    illustration: "tooth",
    description: "Oral health, acute dental pain, and maxillofacial emergency care.",
    avgConsultMinutes: 12,
    status: "Active",
  },
];

const SAMPLE_APPOINTMENTS: AppointmentRecord[] = [
  {
    id: "apt-1001",
    token: "C-024",
    patientName: "Alex Morgan",
    phone: "+1 555-0142",
    email: "alex.morgan@example.com",
    date: new Date().toISOString().slice(0, 10),
    time: "10:30 AM",
    department: "Cardiology",
    doctorId: 1,
    doctorName: "Dr. Elena Vance",
    appointmentType: "Consultation",
    notes: "Annual cardiovascular follow-up",
    status: "Waiting",
    createdAt: new Date().toISOString(),
  },
  {
    id: "apt-1002",
    token: "R-018",
    patientName: "Alex Morgan",
    phone: "+1 555-0142",
    email: "alex.morgan@example.com",
    date: "2026-11-12",
    time: "09:15 AM",
    department: "General Medicine",
    doctorId: 7,
    doctorName: "Dr. Clara Lindqvist",
    appointmentType: "Follow-up",
    notes: "Lab results review",
    status: "Completed",
    createdAt: "2026-11-12T09:00:00Z",
  },
  {
    id: "apt-1003",
    token: "O-009",
    patientName: "Alex Morgan",
    phone: "+1 555-0142",
    email: "alex.morgan@example.com",
    date: "2026-10-04",
    time: "02:00 PM",
    department: "Ophthalmology",
    doctorId: 4,
    doctorName: "Dr. Julian Reyes",
    appointmentType: "Consultation",
    notes: "Routine eye exam",
    status: "Completed",
    createdAt: "2026-10-04T13:45:00Z",
  },
];

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

export function loadAppointments(): AppointmentRecord[] {
  return safeRead<AppointmentRecord[]>(APPOINTMENTS_KEY, SAMPLE_APPOINTMENTS);
}

export function saveAppointment(record: AppointmentRecord): AppointmentRecord[] {
  const existing = loadAppointments();
  const next = [record, ...existing.filter((item) => item.id !== record.id)];
  safeWrite(APPOINTMENTS_KEY, next);
  return next;
}

export function generateTokenCode(department: string): string {
  const prefix = (department.trim()[0] || "V").toUpperCase();
  const seq = 10 + Math.floor(Math.random() * 89);
  return `${prefix}-0${seq}`;
}

export function loadDepartments(): DepartmentItem[] {
  const stored = safeRead<DepartmentItem[] | null>(DEPARTMENTS_KEY, null);
  if (!stored || stored.length === 0) return DEFAULT_DEPARTMENTS;
  // Merge in any newly added default hospital departments without clobbering user edits.
  const existingIds = new Set(stored.map((item) => item.id));
  const missing = DEFAULT_DEPARTMENTS.filter((item) => !existingIds.has(item.id));
  return missing.length > 0 ? [...stored, ...missing] : stored;
}

export function saveDepartments(items: DepartmentItem[]): DepartmentItem[] {
  safeWrite(DEPARTMENTS_KEY, items);
  return items;
}

export function isQueuePaused(): boolean {
  return safeRead<boolean>(QUEUE_PAUSED_KEY, false);
}

export function setQueuePaused(paused: boolean): boolean {
  safeWrite(QUEUE_PAUSED_KEY, paused);
  return paused;
}
