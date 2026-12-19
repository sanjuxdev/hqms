/**
 * Multi-floor hospital wing definitions derived from TITLE_GROUPS and SPECIALISTS.
 * Every room displays its clinical room/department title (never doctor names) on 3D signs.
 */

import type { DoctorRow } from "../../api/types";
import { SPECIALISTS, TITLE_GROUPS } from "../public/doctorTitles";

export type FloorSelection = "all" | 1 | 2 | 3 | 4 | 5;

export interface HospitalRoomSpec {
  code: string;
  title: string;
  x: number;
  z: number;
  facing: "south" | "west" | "east" | "north";
  isEmergency?: boolean;
  /** Number of specialists in our 124-doctor roster serving this room/title. */
  specialistCount: number;
  /** Live queue slot index (Floor 1 only). */
  liveIndex?: number;
}

export interface HospitalFloorSpec {
  id: 1 | 2 | 3 | 4 | 5;
  shortLabel: string;
  name: string;
  subtitle: string;
  accentColor: number;
  rooms: HospitalRoomSpec[];
  specialistCount: number;
  seatingCapacity: number;
}

export const FLOOR_1_SEATING_CAPACITY = 36;
export const UPPER_FLOOR_SEATING_CAPACITY = 48;

function countForTitle(title: string): number {
  return SPECIALISTS.filter((doc) => doc.title === title).length;
}

function shortenTitle(title: string): string {
  return title
    .replace(/\s*\([^)]*\)/g, "")
    .replace("General Physician / Internist", "Internal Medicine")
    .replace("Allergist / Immunologist", "Allergy & Immunology")
    .replace("Obstetrician & Gynecologist", "OB / Gynecology")
    .replace("Physical Medicine & Rehabilitation", "Rehabilitation")
    .replace("Plastic & Reconstructive", "Plastic Surgery")
    .replace("Oral & Maxillofacial", "Dental & Maxillofacial")
    .replace(/\s+Specialist\b/g, "")
    .replace(/\bSurgeon\b/g, "Surgery")
    .replace(/\s+/g, " ")
    .trim();
}

/** Arrange up to 16 rooms cleanly around the perimeter wings of an expanded 42×30 hospital floor. */
function layoutUpperFloorRooms(
  floorNumber: number,
  titles: string[],
): HospitalRoomSpec[] {
  const northCount = Math.min(6, Math.ceil(titles.length * 0.4));
  const eastCount = Math.min(5, Math.ceil((titles.length - northCount) / 2));
  const westCount = titles.length - northCount - eastCount;

  const rooms: HospitalRoomSpec[] = [];
  let idx = 0;

  // North Wing (facing south toward corridor) — generous 23.0m span clear of the NW Lift Lobby
  const northSpan = 23.0;
  const northStep = northCount > 1 ? northSpan / (northCount - 1) : 0;
  const northStart = northCount > 1 ? -11.5 : 0;
  for (let i = 0; i < northCount && idx < titles.length; i += 1) {
    const raw = titles[idx++];
    rooms.push({
      code: `RM ${floorNumber}${String(idx).padStart(2, "0")}`,
      title: shortenTitle(raw),
      x: northStart + i * northStep,
      z: -11.6,
      facing: "south",
      isEmergency: raw.toLowerCase().includes("emergency"),
      specialistCount: countForTitle(raw),
    });
  }

  // East Wing (facing west toward corridor) — 16.0m span gives roomy gaps for 5 suites
  const sideStart = -6.0;
  const sideSpan = 16.0;
  const eastStep = eastCount > 1 ? sideSpan / (eastCount - 1) : 0;
  for (let i = 0; i < eastCount && idx < titles.length; i += 1) {
    const raw = titles[idx++];
    rooms.push({
      code: `RM ${floorNumber}${String(idx).padStart(2, "0")}`,
      title: shortenTitle(raw),
      x: 16.4,
      z: sideStart + i * eastStep,
      facing: "west",
      isEmergency: raw.toLowerCase().includes("emergency"),
      specialistCount: countForTitle(raw),
    });
  }

  // West Wing (facing east toward corridor)
  const westStep = westCount > 1 ? sideSpan / (westCount - 1) : 0;
  for (let i = 0; i < westCount && idx < titles.length; i += 1) {
    const raw = titles[idx++];
    rooms.push({
      code: `RM ${floorNumber}${String(idx).padStart(2, "0")}`,
      title: shortenTitle(raw),
      x: -13.6,
      z: sideStart + i * westStep,
      facing: "east",
      isEmergency: raw.toLowerCase().includes("emergency"),
      specialistCount: countForTitle(raw),
    });
  }

  return rooms;
}

const FLOOR_1_ROOMS: HospitalRoomSpec[] = [
  { code: "RM 101", title: "Cardiology", x: -10.4, z: -11.6, facing: "south", specialistCount: 7, liveIndex: 0 },
  { code: "RM 102", title: "Pulmonology", x: -5.2, z: -11.6, facing: "south", specialistCount: 4, liveIndex: 1 },
  { code: "RM 103", title: "Ophthalmology", x: 0.0, z: -11.6, facing: "south", specialistCount: 2, liveIndex: 2 },
  { code: "RM 104", title: "Triage & Assessment", x: 5.2, z: -11.6, facing: "south", specialistCount: 3, liveIndex: 3 },
  { code: "RM 105", title: "Emergency Medicine", x: 10.4, z: -11.6, facing: "south", isEmergency: true, specialistCount: 6, liveIndex: 4 },
  { code: "RM 106", title: "General Medicine", x: 16.4, z: -5.6, facing: "west", specialistCount: 10, liveIndex: 5 },
  { code: "RM 107", title: "Dressing & Procedures", x: 16.4, z: -0.6, facing: "west", specialistCount: 4, liveIndex: 6 },
  { code: "RM 108", title: "Vaccination & Preventive", x: 16.4, z: 4.4, facing: "west", specialistCount: 5, liveIndex: 7 },
  { code: "RM 109", title: "Dentistry", x: 16.4, z: 9.4, facing: "west", specialistCount: 2, liveIndex: 8 },
];

const MEDICAL_TITLES = TITLE_GROUPS[2].titles;
const SURGICAL_TITLES = TITLE_GROUPS[3].titles;
const WOMENS_DIAG_TITLES = [...TITLE_GROUPS[4].titles, ...TITLE_GROUPS[5].titles];
const PRIMARY_REHAB_TITLES = [
  ...TITLE_GROUPS[0].titles,
  ...TITLE_GROUPS[1].titles,
  ...TITLE_GROUPS[6].titles,
];

const FLOOR_2_ROOMS = layoutUpperFloorRooms(2, MEDICAL_TITLES);
const FLOOR_3_ROOMS = layoutUpperFloorRooms(3, SURGICAL_TITLES);
const FLOOR_4_ROOMS = layoutUpperFloorRooms(4, WOMENS_DIAG_TITLES);
const FLOOR_5_ROOMS = layoutUpperFloorRooms(5, PRIMARY_REHAB_TITLES);

function sumSpecialists(rooms: HospitalRoomSpec[]): number {
  return rooms.reduce((total, room) => total + room.specialistCount, 0);
}

export const HOSPITAL_FLOORS: HospitalFloorSpec[] = [
  {
    id: 1,
    shortLabel: "F1 · Ground",
    name: "Floor 1 — Ground OPD & Emergency",
    subtitle: "Live queue wing · Reception, check-in kiosk, 36-seat waiting hall & 9 active rooms",
    accentColor: 0xd9826c,
    rooms: FLOOR_1_ROOMS,
    specialistCount: sumSpecialists(FLOOR_1_ROOMS),
    seatingCapacity: FLOOR_1_SEATING_CAPACITY,
  },
  {
    id: 2,
    shortLabel: "F2 · Medical",
    name: "Floor 2 — Medical Specialties",
    subtitle: "16 internal & subspecialty consultation suites · 48-seat waiting lounge",
    accentColor: 0x45a37e,
    rooms: FLOOR_2_ROOMS,
    specialistCount: sumSpecialists(FLOOR_2_ROOMS),
    seatingCapacity: UPPER_FLOOR_SEATING_CAPACITY,
  },
  {
    id: 3,
    shortLabel: "F3 · Surgical",
    name: "Floor 3 — Surgical Wing",
    subtitle: "14 operating & surgical consultation suites · 48-seat waiting lounge",
    accentColor: 0x6780d9,
    rooms: FLOOR_3_ROOMS,
    specialistCount: sumSpecialists(FLOOR_3_ROOMS),
    seatingCapacity: UPPER_FLOOR_SEATING_CAPACITY,
  },
  {
    id: 4,
    shortLabel: "F4 · Women & Labs",
    name: "Floor 4 — Women's, Children's & Diagnostics",
    subtitle: "11 family health, imaging, pathology & genetics suites · 48-seat waiting lounge",
    accentColor: 0xd4a437,
    rooms: FLOOR_4_ROOMS,
    specialistCount: sumSpecialists(FLOOR_4_ROOMS),
    seatingCapacity: UPPER_FLOOR_SEATING_CAPACITY,
  },
  {
    id: 5,
    shortLabel: "F5 · Care & Rehab",
    name: "Floor 5 — Primary, Critical Care & Rehab",
    subtitle: "12 primary care, ICU, mental health & rehabilitation suites · 48-seat waiting lounge",
    accentColor: 0x8d6ec4,
    rooms: FLOOR_5_ROOMS,
    specialistCount: sumSpecialists(FLOOR_5_ROOMS),
    seatingCapacity: UPPER_FLOOR_SEATING_CAPACITY,
  },
];

export const TOTAL_HOSPITAL_ROOMS = HOSPITAL_FLOORS.reduce(
  (sum, floor) => sum + floor.rooms.length,
  0,
);

export const TOTAL_HOSPITAL_SEATS = HOSPITAL_FLOORS.reduce(
  (sum, floor) => sum + floor.seatingCapacity,
  0,
);

export const TOTAL_ROSTER_SPECIALISTS = SPECIALISTS.length;

/** Canonical DB room names matching backend app/services/doctor_directory.py HOSPITAL_SUITE_SPECS. */
export const HOSPITAL_SUITE_DB_NAMES: Array<{ code: string; floor: number; dbName: string; title: string }> = [
  { code: "RM 101", floor: 1, dbName: "OPD Room A", title: "Cardiology" },
  { code: "RM 102", floor: 1, dbName: "OPD Room B", title: "Pulmonology" },
  { code: "RM 103", floor: 1, dbName: "OPD Room C", title: "Ophthalmology" },
  { code: "RM 104", floor: 1, dbName: "Triage Bay", title: "Triage & Assessment" },
  { code: "RM 105", floor: 1, dbName: "Emergency Bay", title: "Emergency Medicine" },
  { code: "RM 106", floor: 1, dbName: "Fast Track", title: "General Medicine" },
  { code: "RM 107", floor: 1, dbName: "Dressing Room", title: "Dressing & Procedures" },
  { code: "RM 108", floor: 1, dbName: "Vaccination Desk", title: "Vaccination & Preventive" },
  { code: "RM 109", floor: 1, dbName: "Dental Clinic", title: "Dentistry" },
  ...HOSPITAL_FLOORS.slice(1).flatMap((floorSpec) =>
    floorSpec.rooms.map((room) => ({
      code: room.code,
      floor: floorSpec.id,
      dbName: `${room.code} · ${room.title}`.slice(0, 50),
      title: room.title,
    })),
  ),
];

export const ROOM_FLOOR_MAP_HINTS: Array<[string, string]> = [
  ["opd room a", "Cardiology"],
  ["opd room b", "Pulmonology"],
  ["opd room c", "Ophthalmology"],
  ["triage bay", "Triage & Assessment"],
  ["emergency bay", "Emergency Medicine"],
  ["fast track", "General Medicine"],
  ["dressing room", "Dressing & Procedures"],
  ["vaccination desk", "Vaccination & Preventive"],
  ["dental", "Dentistry"],
];

export function resolveLiveRoomTitle(rawName: string | undefined, fallbackTitle: string): string {
  if (!rawName) return fallbackTitle;
  const lower = rawName.trim().toLowerCase();
  const hint = ROOM_FLOOR_MAP_HINTS.find(([key]) => lower.includes(key));
  return hint ? hint[1] : fallbackTitle;
}

/**
 * Format a canonical room label matching Live 3D plaques (e.g. "RM 101 · Cardiology").
 * Prefers backend-provided code/title when available, otherwise resolves via Floor 1 slots.
 */
export function formatLiveRoomLabel(
  rawRoomName: string | null | undefined,
  roomTitle?: string | null,
  roomCode?: string | null,
): string | null {
  if (!rawRoomName && !roomTitle && !roomCode) return null;
  if (roomCode && roomTitle) return `${roomCode} · ${roomTitle}`;

  const lower = (rawRoomName ?? "").trim().toLowerCase();
  const hintTitle = ROOM_FLOOR_MAP_HINTS.find(([key]) => lower.includes(key))?.[1];
  const resolvedTitle = roomTitle || hintTitle || rawRoomName || "Clinic Room";
  const floor1Match = HOSPITAL_FLOORS[0].rooms.find(
    (room) => room.title.toLowerCase() === resolvedTitle.toLowerCase(),
  );
  const code = roomCode || floor1Match?.code;
  return code ? `${code} · ${resolvedTitle}` : resolvedTitle;
}

/**
 * Align backend doctor rows with their exact Floor 1 architectural room slots
 * (so Emergency Bay always sits in RM 105 with the red cross, OPD Room C in RM 103, etc.).
 */
export function mapDoctorsToFloor1Slots(doctors: DoctorRow[]): Array<DoctorRow | undefined> {
  return mapDoctorsToFloorSlots(doctors, HOSPITAL_FLOORS[0]);
}

/**
 * Align backend doctor rows with any floor's room slots by room code ("RM 201")
 * or department/alias keyword ("OPD Room A", "Dental Clinic", etc.).
 */
export function mapDoctorsToFloorSlots(
  doctors: DoctorRow[],
  floorSpec: HospitalFloorSpec,
): Array<DoctorRow | undefined> {
  const rooms = floorSpec.rooms;
  const assigned: Array<DoctorRow | undefined> = Array(rooms.length).fill(undefined);
  const leftovers: DoctorRow[] = [];

  for (const doctor of doctors) {
    const lower = doctor.name.trim().toLowerCase();
    const deptLower = (doctor.department ?? "").trim().toLowerCase();

    // 1. Exact room-code match (e.g. "RM 201 · Cardiologist", "RM 109").
    const codeIdx = rooms.findIndex(
      (room, idx) => !assigned[idx] && lower.includes(room.code.toLowerCase()),
    );
    if (codeIdx !== -1) {
      assigned[codeIdx] = doctor;
      continue;
    }

    // 2. Floor 1 alias/specialty hint match.
    const hintTitle =
      floorSpec.id === 1
        ? ROOM_FLOOR_MAP_HINTS.find(([key]) => lower.includes(key))?.[1]
        : undefined;
    const targetTitle = (hintTitle ?? deptLower).toLowerCase();

    const titleIdx = targetTitle
      ? rooms.findIndex(
          (room, idx) => !assigned[idx] && room.title.toLowerCase() === targetTitle,
        )
      : -1;
    if (titleIdx !== -1) {
      assigned[titleIdx] = doctor;
      continue;
    }

    // Only keep leftovers for Floor 1 when dealing with generic test rows ("Doctor 1", "Doctor 2").
    if (floorSpec.id === 1 && (lower.startsWith("doctor ") || lower.startsWith("room "))) {
      leftovers.push(doctor);
    }
  }

  for (const doctor of leftovers) {
    const freeIdx = assigned.findIndex((slot) => slot === undefined);
    if (freeIdx === -1) break;
    assigned[freeIdx] = doctor;
  }

  return assigned;
}

/** Look up the corresponding hospital room code (e.g. RM 101 · F1) for a doctor/room row. */
export function findRoomCodeForDoctor(doctor: Pick<DoctorRow, "name" | "department">): string | null {
  const lower = doctor.name.trim().toLowerCase();
  for (const floor of HOSPITAL_FLOORS) {
    const byCode = floor.rooms.find((room) => lower.includes(room.code.toLowerCase()));
    if (byCode) return `${byCode.code} · F${floor.id}`;
  }

  const hintTitle = ROOM_FLOOR_MAP_HINTS.find(([key]) => lower.includes(key))?.[1];
  const deptLower = (hintTitle ?? doctor.department ?? "").trim().toLowerCase();
  if (!deptLower) return null;

  for (const floor of HOSPITAL_FLOORS) {
    const match = floor.rooms.find(
      (room) =>
        room.title.toLowerCase() === deptLower ||
        room.title.toLowerCase().includes(deptLower) ||
        deptLower.includes(room.title.toLowerCase()),
    );
    if (match) return `${match.code} · F${floor.id}`;
  }
  return null;
}

/** Find which hospital floor houses a given department name. */
export function findFloorForDepartment(departmentName: string): HospitalFloorSpec {
  const lower = departmentName.trim().toLowerCase();
  for (const floor of HOSPITAL_FLOORS) {
    if (
      floor.rooms.some(
        (room) =>
          room.title.toLowerCase().includes(lower) || lower.includes(room.title.toLowerCase()),
      )
    ) {
      return floor;
    }
  }
  return HOSPITAL_FLOORS[0];
}
