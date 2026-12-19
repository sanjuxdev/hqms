import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RefreshCw, Search, UserPlus } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { DoctorRow } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardBody,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  ProfileAvatar,
  Skeleton,
  StatusBadge,
  Switch,
  TextInput,
  TriageBadge,
  useToast,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatClock } from "../../lib/format";
import { SPECIALISTS } from "../public/doctorTitles";
import {
  findRoomCodeForDoctor,
  HOSPITAL_FLOORS,
  HOSPITAL_SUITE_DB_NAMES,
  TOTAL_HOSPITAL_ROOMS,
} from "../live/hospitalFloors";

interface RoomDoctorMeta {
  doctorName: string;
  department: string;
  designation: string;
  bio: string;
  portrait: string;
}

const ROOM_DOCTOR_META: Record<string, RoomDoctorMeta> = {
  "opd room a": {
    doctorName: "Dr. Elena Vance",
    department: "Cardiology",
    designation: "Chief Cardiologist",
    bio: "Leads acute cardiac triage, chest-pain stabilization, and inpatient consults.",
    portrait: "/images/specialists/cardiologist-1.jpg",
  },
  "opd room b": {
    doctorName: "Dr. Priya Nair",
    department: "Pulmonology",
    designation: "Consultant Pulmonologist",
    bio: "Specializes in acute respiratory distress, COPD care, and airway management.",
    portrait: "/images/specialists/pulmonologist-1.jpg",
  },
  "opd room c": {
    doctorName: "Dr. Julian Reyes",
    department: "Ophthalmology",
    designation: "Ophthalmology Specialist",
    bio: "Provides urgent ocular trauma evaluation and comprehensive vision diagnostics.",
    portrait: "/images/specialists/ophthalmologist-1.jpg",
  },
  "triage bay": {
    doctorName: "Dr. Arjun Mehta",
    department: "Triage & Assessment",
    designation: "Acute Triage Physician",
    bio: "Handles initial vitals, acuity screening, and rapid priority routing.",
    portrait: "/images/specialists/family-medicine-specialist-1.jpg",
  },
  "emergency bay": {
    doctorName: "Dr. Marcus Thorne",
    department: "Emergency Medicine",
    designation: "Senior Emergency Physician",
    bio: "Directs rapid emergency intake, trauma resuscitation, and priority escalation.",
    portrait: "/images/specialists/emergency-medicine-specialist-1.jpg",
  },
  "fast track": {
    doctorName: "Dr. Clara Lindqvist",
    department: "General Medicine",
    designation: "Fast Track Physician",
    bio: "Manages low-acuity outpatient consultations and rapid same-day care.",
    portrait: "/images/specialists/general-physician-internist-1.jpg",
  },
  "dressing room": {
    doctorName: "Dr. Sophia Chen",
    department: "Dressing & Procedures",
    designation: "Wound Care & Dressing Lead",
    bio: "Manages surgical dressings, laceration repair, and minor outpatient procedures.",
    portrait: "/images/specialists/general-surgeon-1.jpg",
  },
  "dental clinic": {
    doctorName: "Dr. Amara Boateng",
    department: "Dentistry",
    designation: "Dental & Oral Surgeon",
    bio: "Treats acute dental pain, oral infections, and maxillofacial emergencies.",
    portrait: "/images/specialists/oral-maxillofacial-surgeon-1.jpg",
  },
  "vaccination desk": {
    doctorName: "Dr. David Okafor",
    department: "Vaccination & Preventive",
    designation: "Preventive & Immunization Lead",
    bio: "Oversees adult and pediatric vaccination clinics and routine wellness screening.",
    portrait: "/images/specialists/allergist-immunologist-1.jpg",
  },
};

const DESIGNATION_PORTRAIT_FALLBACKS: Array<[string, string]> = [
  ["cardio", "/images/specialists/cardiologist-1.jpg"],
  ["pulmon", "/images/specialists/pulmonologist-1.jpg"],
  ["ophthal", "/images/specialists/ophthalmologist-1.jpg"],
  ["emergency", "/images/specialists/emergency-medicine-specialist-1.jpg"],
  ["triage", "/images/specialists/family-medicine-specialist-1.jpg"],
  ["wound", "/images/specialists/general-surgeon-1.jpg"],
  ["dressing", "/images/specialists/general-surgeon-1.jpg"],
  ["immuniz", "/images/specialists/allergist-immunologist-1.jpg"],
  ["preventive", "/images/specialists/allergist-immunologist-1.jpg"],
  ["dental", "/images/specialists/oral-maxillofacial-surgeon-1.jpg"],
  ["internal", "/images/specialists/general-physician-internist-1.jpg"],
  ["fast track", "/images/specialists/general-physician-internist-1.jpg"],
];

const UPPER_FIRST_NAMES = [
  "Amara", "Noah", "Lina", "Owen", "Maya", "Theo", "Nadia", "Felix",
  "Iris", "Rohan", "Sofia", "Ethan", "Zara", "Leo", "Ananya", "Lucas",
  "Hannah", "Vikram", "Chloe", "Aarav", "Mei", "Samuel", "Nora", "Kabir",
];
const UPPER_LAST_NAMES = [
  "Boateng", "Hart", "Ibrahim", "Novak", "Park", "Silva", "Kowalski", "Rossi",
  "Bennett", "Kaur", "Moreau", "Fischer", "Patel", "Kim", "Haddad", "Sato",
  "Desai", "Mendez", "Alvarez", "Bhat", "Sharma", "Clark", "Verma", "Rao",
];

function resolveCardMeta(doctor: DoctorRow) {
  const rawLower = doctor.name.trim().toLowerCase();
  const roomMatch = Object.entries(ROOM_DOCTOR_META).find(([key]) => rawLower.includes(key))?.[1];
  const suiteIdx = HOSPITAL_SUITE_DB_NAMES.findIndex(
    (item) => item.floor >= 2 && rawLower.includes(item.code.toLowerCase()),
  );
  const suiteMeta = suiteIdx >= 0 ? HOSPITAL_SUITE_DB_NAMES[suiteIdx] : undefined;

  const fallbackName = suiteMeta
    ? `Dr. ${UPPER_FIRST_NAMES[suiteIdx % UPPER_FIRST_NAMES.length]} ${UPPER_LAST_NAMES[(suiteIdx * 5 + suiteMeta.floor) % UPPER_LAST_NAMES.length]}`
    : undefined;
  const rawDisplay = doctor.display_name || "";
  const isRawSuiteName = rawDisplay.trim().toLowerCase().startsWith("rm ");

  const displayName =
    roomMatch?.doctorName ||
    (!isRawSuiteName && rawDisplay ? rawDisplay : undefined) ||
    fallbackName ||
    doctor.name;
  const department =
    roomMatch?.department ||
    suiteMeta?.title ||
    (doctor.department && doctor.department !== "Outpatient Clinic"
      ? doctor.department
      : "Outpatient Clinic");
  const designation =
    roomMatch?.designation ||
    (suiteMeta ? `Consultant ${suiteMeta.title}` : doctor.designation) ||
    roomUnitDetail(doctor.name);
  const bio =
    roomMatch?.bio ||
    (suiteMeta
      ? `Leads ${suiteMeta.title} consultations and inpatient care in ${suiteMeta.code} on Floor ${suiteMeta.floor}.`
      : doctor.bio) ||
    roomUnitDetail(doctor.name);

  let portrait = roomMatch?.portrait;
  if (!portrait) {
    const spec = SPECIALISTS.find((item) => item.name.toLowerCase() === displayName.toLowerCase());
    if (spec?.image) {
      portrait = spec.image.replace("/images/doctors/", "/images/specialists/");
    }
  }
  if (!portrait) {
    const haystack = `${designation} ${department}`.toLowerCase();
    portrait = DESIGNATION_PORTRAIT_FALLBACKS.find(([kw]) => haystack.includes(kw))?.[1];
  }
  if (!portrait && suiteMeta) {
    const titleLower = suiteMeta.title.toLowerCase();
    const specByTitle = SPECIALISTS.find(
      (item) =>
        item.title.toLowerCase().includes(titleLower) ||
        titleLower.includes(item.title.toLowerCase().split(" ")[0]),
    );
    if (specByTitle?.image) {
      portrait = specByTitle.image.replace("/images/doctors/", "/images/specialists/");
    }
  }
  if (!portrait) {
    portrait = doctor.avatar_url || undefined;
  }

  return {
    displayName,
    designation,
    department,
    bio,
    portrait,
    roomAlias: rawLower !== displayName.trim().toLowerCase() ? doctor.name : null,
  };
}

function roomUnitDetail(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("emergency")) return "Acute stabilization & trauma bay";
  if (lower.includes("triage")) return "Initial vitals & acuity screening";
  if (lower.includes("fast")) return "Low-acuity rapid consultation";
  if (lower.includes("dressing")) return "Wound care & minor procedures";
  if (lower.includes("vaccin")) return "Immunization & preventive desk";
  if (lower.includes("opd")) return "General outpatient consultation";
  return "Outpatient clinical room";
}

function messageOf(failure: unknown, fallback: string): string {
  return failure instanceof ApiError ? failure.message : fallback;
}

export function DoctorsPage() {
  const { has } = useAuth();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<DoctorRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [search, setSearch] = useState("");
  const [floorFilter, setFloorFilter] = useState<"all" | 1 | 2 | 3 | 4 | 5>("all");
  const [departmentFilter, setDepartmentFilter] = useState("All");

  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
    refetchInterval: 5000,
  });

  const doctorsByFloor = useMemo(() => {
    const list = doctorsQuery.data ?? [];
    if (floorFilter === "all") return list;
    return list.filter((doc) => {
      const code = findRoomCodeForDoctor({ name: doc.name, department: doc.department });
      return code?.endsWith(`F${floorFilter}`) ?? false;
    });
  }, [doctorsQuery.data, floorFilter]);

  const departments = useMemo(() => {
    const unique = Array.from(
      new Set(doctorsByFloor.map((doc) => resolveCardMeta(doc).department)),
    );
    return ["All", ...unique.slice(0, 12)];
  }, [doctorsByFloor]);

  const filteredDoctors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctorsByFloor.filter((doc) => {
      const meta = resolveCardMeta(doc);
      if (departmentFilter !== "All" && meta.department !== departmentFilter) return false;
      if (!q) return true;
      return (
        meta.displayName.toLowerCase().includes(q) ||
        meta.designation.toLowerCase().includes(q) ||
        meta.department.toLowerCase().includes(q) ||
        doc.name.toLowerCase().includes(q)
      );
    });
  }, [doctorsByFloor, departmentFilter, search]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["doctors"] });

  const floorCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const doc of doctorsQuery.data ?? []) {
      const code = findRoomCodeForDoctor({ name: doc.name, department: doc.department });
      const match = code?.match(/F([1-5])$/);
      if (match) counts[Number(match[1])] += 1;
    }
    return counts;
  }, [doctorsQuery.data]);

  const syncSuitesMutation = useMutation({
    mutationFn: async () => {
      try {
        return await api.syncHospitalSuites();
      } catch (failure) {
        // Fallback when running server hasn't restarted yet (405/404 on /sync-suites):
        // create missing suites individually via the existing POST /api/doctors endpoint.
        if (failure instanceof ApiError && (failure.status === 404 || failure.status === 405)) {
          const existing = doctorsQuery.data ?? [];
          const existingLower = new Set(existing.map((d) => d.name.trim().toLowerCase()));
          let added = 0;
          for (const suite of HOSPITAL_SUITE_DB_NAMES) {
            const nameNorm = suite.dbName.trim().toLowerCase();
            const codeNorm = suite.code.toLowerCase();
            const already =
              existingLower.has(nameNorm) ||
              Array.from(existingLower).some((n) => n.includes(codeNorm)) ||
              (suite.code === "RM 109" &&
                Array.from(existingLower).some((n) => n.includes("dental") || n.includes("dentistry")));
            if (already) continue;
            await api.createDoctor(suite.dbName);
            existingLower.add(nameNorm);
            added += 1;
          }
          return { added, total: existing.length + added };
        }
        throw failure;
      }
    },
    onSuccess: async ({ added, total }) => {
      await invalidate();
      push({
        tone: "success",
        title: "Hospital suites synced",
        message:
          added > 0
            ? `Added ${added} missing suites — ${total} total doctors/rooms active across all 5 floors.`
            : `All ${total} hospital suites are already synced.`,
      });
    },
    onError: (failure) =>
      push({
        tone: "error",
        title: "Sync failed",
        message: messageOf(failure, "Could not sync suites."),
      }),
  });

  const createMutation = useMutation({
    mutationFn: (name: string) => api.createDoctor(name),
    onSuccess: async (doctor) => {
      await invalidate();
      setCreateOpen(false);
      setNewName("");
      push({
        tone: "success",
        title: `Room #${doctor.id} added`,
        message: `${doctor.name} can now receive patients.`,
      });
    },
    onError: (failure) => setFormError(messageOf(failure, "Could not add the doctor.")),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      doctorId,
      payload,
    }: {
      doctorId: number;
      payload: { name?: string; is_active?: boolean };
    }) => api.updateDoctor(doctorId, payload),
    onSuccess: async (doctor) => {
      await invalidate();
      setEditing(null);
      setConfirmDeactivate(false);
      push({
        tone: "success",
        title: "Doctor updated",
        message: `${doctor.name} is ${doctor.is_active ? "on duty" : "off duty"}.`,
      });
    },
    onError: (failure) => setFormError(messageOf(failure, "Could not update the doctor.")),
  });

  const openEdit = (doctor: DoctorRow) => {
    setFormError(null);
    setConfirmDeactivate(false);
    setEditName(doctor.name);
    setEditActive(doctor.is_active);
    setEditing(doctor);
  };

  const submitCreate = () => {
    setFormError(null);
    const name = newName.trim();
    if (!name) {
      setFormError("Doctor or room name is required.");
      return;
    }
    createMutation.mutate(name);
  };

  const submitEdit = () => {
    if (!editing) return;
    setFormError(null);
    const name = editName.trim();
    if (!name) {
      setFormError("Doctor or room name is required.");
      return;
    }
    if (editing.is_active && !editActive && editing.current_entry && !confirmDeactivate) {
      setConfirmDeactivate(true);
      return;
    }
    updateMutation.mutate({
      doctorId: editing.id,
      payload: { name, is_active: editActive },
    });
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Operations"
        title="Doctors & rooms"
        subtitle={`${(doctorsQuery.data ?? []).length} rooms/doctors configured across ${HOSPITAL_FLOORS.length} floors (${TOTAL_HOSPITAL_ROOMS} hospital suites).`}
        actions={
          has("doctors:manage") ? (
            <div className="row" style={{ gap: "var(--space-2)" }}>
              {(doctorsQuery.data ?? []).length < TOTAL_HOSPITAL_ROOMS ? (
                <Button
                  variant="secondary"
                  disabled={syncSuitesMutation.isPending}
                  onClick={() => syncSuitesMutation.mutate()}
                >
                  <RefreshCw size={15} aria-hidden="true" />{" "}
                  {syncSuitesMutation.isPending
                    ? "Syncing…"
                    : `Sync ${TOTAL_HOSPITAL_ROOMS} suites`}
                </Button>
              ) : null}
              <Button
                variant="primary"
                onClick={() => {
                  setFormError(null);
                  setNewName("");
                  setCreateOpen(true);
                }}
              >
                <UserPlus size={16} aria-hidden="true" /> Add doctor
              </Button>
            </div>
          ) : null
        }
      />

      {doctorsQuery.isLoading ? (
        <div className="grid-3">
          {[0, 1, 2].map((card) => (
            <Card key={card}>
              <CardBody className="stack">
                <Skeleton width={120} height={18} />
                <Skeleton width={80} height={14} />
              </CardBody>
            </Card>
          ))}
        </div>
      ) : doctorsQuery.isError ? (
        <ErrorState
          title="Doctors could not be loaded"
          onRetry={() => void doctorsQuery.refetch()}
        />
      ) : (doctorsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No doctors yet"
          description="Add a doctor or room to begin calling patients."
        />
      ) : (
        <>
          <div className="clinic-floor-bar" role="region" aria-label="Filter doctors by floor">
            <div className="clinic-floor-tabs" role="group" aria-label="Hospital floor">
              <button
                type="button"
                className="clinic-floor-tab"
                aria-pressed={floorFilter === "all"}
                onClick={() => {
                  setFloorFilter("all");
                  setDepartmentFilter("All");
                }}
              >
                All Floors ({(doctorsQuery.data ?? []).length})
              </button>
              {HOSPITAL_FLOORS.map((floorSpec) => (
                <button
                  key={floorSpec.id}
                  type="button"
                  className="clinic-floor-tab"
                  aria-pressed={floorFilter === floorSpec.id}
                  onClick={() => {
                    setFloorFilter(floorSpec.id);
                    setDepartmentFilter("All");
                  }}
                >
                  <span
                    className="clinic-floor-dot"
                    style={{
                      backgroundColor: `#${floorSpec.accentColor.toString(16).padStart(6, "0")}`,
                    }}
                    aria-hidden="true"
                  />
                  {floorSpec.shortLabel} ({floorCounts[floorSpec.id] ?? 0})
                </button>
              ))}
            </div>
            <div className="vita-directory-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search specialist, room or department…"
                aria-label="Search doctors"
              />
            </div>
          </div>

          <div className="row wrap" style={{ justifyContent: "space-between", gap: "var(--space-3)" }}>
            <div className="vita-filter-pills" role="group" aria-label="Filter doctors by department">
              {departments.map((dept) => (
                <button
                  key={dept}
                  type="button"
                  className={`vita-filter-pill ${departmentFilter === dept ? "is-active" : ""}`}
                  onClick={() => setDepartmentFilter(dept)}
                >
                  {dept}
                </button>
              ))}
            </div>
          </div>

          {filteredDoctors.length === 0 ? (
            <EmptyState
              title={
                floorFilter === "all"
                  ? "No matching doctors found"
                  : `No doctors assigned to Floor ${floorFilter} yet`
              }
              description={
                (doctorsQuery.data ?? []).length < TOTAL_HOSPITAL_ROOMS
                  ? `Only ${(doctorsQuery.data ?? []).length} of ${TOTAL_HOSPITAL_ROOMS} hospital suites exist right now. Sync all 62 suites to staff every floor immediately.`
                  : "Try clearing the search or department filter."
              }
              action={
                has("doctors:manage") && (doctorsQuery.data ?? []).length < TOTAL_HOSPITAL_ROOMS ? (
                  <Button
                    variant="primary"
                    disabled={syncSuitesMutation.isPending}
                    onClick={() => syncSuitesMutation.mutate()}
                  >
                    <RefreshCw size={15} aria-hidden="true" />{" "}
                    {syncSuitesMutation.isPending
                      ? "Syncing suites…"
                      : `Sync ${TOTAL_HOSPITAL_ROOMS} suites`}
                  </Button>
                ) : undefined
              }
            />
          ) : (
          <div className="admin-doctor-grid">
            {filteredDoctors.map((doctor) => {
              const { displayName, designation, department, bio, portrait, roomAlias } =
                resolveCardMeta(doctor);
              const roomLocation = findRoomCodeForDoctor({ name: doctor.name, department });
              return (
                <Card key={doctor.id} accent={Boolean(doctor.current_entry)}>
                  <CardBody className="admin-doctor-card">
                    <div className="admin-doctor-top">
                      <ProfileAvatar
                        src={portrait}
                        name={displayName}
                        role="DOCTOR"
                        size={68}
                      />
                      {doctor.is_active ? (
                        <Badge tone="success">On duty</Badge>
                      ) : (
                        <Badge>Off duty</Badge>
                      )}
                    </div>
                    <div className="admin-doctor-heading">
                      <span className="admin-doctor-dept">{department}</span>
                      <h3 className="admin-doctor-name">{displayName}</h3>
                      <p className="admin-doctor-title">{designation}</p>
                    </div>
                    <p className="admin-doctor-bio">{bio}</p>
                    {doctor.current_entry ? (
                      <div className="admin-doctor-ticket">
                        <div className="row-between">
                          <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                            Current ticket
                          </span>
                          <span className="row" style={{ gap: "var(--space-2)" }}>
                            <span className="mono" style={{ fontWeight: 700 }}>
                              {doctor.current_entry.ticket_code}
                            </span>
                            <TriageBadge level={doctor.current_entry.triage_level} />
                          </span>
                        </div>
                        <div className="row-between">
                          <StatusBadge status={doctor.current_entry.status} />
                          <span className="faint mono" style={{ fontSize: "var(--text-xs)" }}>
                            {doctor.current_entry.started_at
                              ? `Started ${formatClock(doctor.current_entry.started_at)}`
                              : doctor.current_entry.called_at
                                ? `Called ${formatClock(doctor.current_entry.called_at)}`
                                : ""}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="muted" style={{ fontSize: "var(--text-xs)", margin: 0 }}>
                        Idle and ready to call the next patient.
                      </p>
                    )}
                    <div className="admin-doctor-foot">
                      <div className="admin-doctor-room">
                        <span className="faint mono">
                          {roomLocation ?? `Room #${doctor.id}`}
                          {doctor.experience_years ? ` · ${doctor.experience_years} yrs exp` : ""}
                        </span>
                        {roomAlias ? <span className="admin-doctor-alias">{roomAlias}</span> : null}
                      </div>
                      {has("doctors:manage") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEdit(doctor)}
                          leadingIcon={<Pencil size={14} />}
                        >
                          Manage
                        </Button>
                      ) : null}
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
          )}
        </>
      )}

      <Modal
        open={createOpen}
        onClose={() => (createMutation.isPending ? undefined : setCreateOpen(false))}
        title="Add doctor"
        description="Creates a room that can hold one active patient at a time."
        footer={
          <>
            <Button
              variant="ghost"
              disabled={createMutation.isPending}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={createMutation.isPending}
              onClick={submitCreate}
            >
              Add doctor
            </Button>
          </>
        }
      >
        <div className="stack">
          {formError ? <Banner tone="error">{formError}</Banner> : null}
          <Field label="Doctor or room name" htmlFor="doctor-create-name" hint="Synthetic staff names only.">
            <TextInput
              id="doctor-create-name"
              value={newName}
              maxLength={50}
              autoFocus
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitCreate();
              }}
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={editing !== null}
        onClose={() => (updateMutation.isPending ? undefined : setEditing(null))}
        title={editing ? `Manage ${editing.name}` : "Manage doctor"}
        description="Rename the room or toggle duty state. Off duty is blocked while a patient is held."
        footer={
          <>
            <Button
              variant="ghost"
              disabled={updateMutation.isPending}
              onClick={() => setEditing(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={updateMutation.isPending}
              onClick={submitEdit}
            >
              {confirmDeactivate ? "Mark off duty anyway" : "Save changes"}
            </Button>
          </>
        }
      >
        <div className="stack">
          {formError ? <Banner tone="error">{formError}</Banner> : null}
          {confirmDeactivate ? (
            <Banner tone="warning">
              {editing?.name} still holds ticket{" "}
              {editing?.current_entry?.ticket_code ?? "in service"}. The server may refuse to
              put the room off duty until the visit is finished.
            </Banner>
          ) : null}
          <Field label="Doctor or room name" htmlFor="doctor-edit-name">
            <TextInput
              id="doctor-edit-name"
              value={editName}
              maxLength={50}
              autoFocus
              onChange={(event) => setEditName(event.target.value)}
            />
          </Field>
          <Switch
            id="doctor-edit-active"
            checked={editActive}
            onChange={(checked) => {
              setEditActive(checked);
              setConfirmDeactivate(false);
            }}
            label="On duty (available for call-next)"
          />
        </div>
      </Modal>
    </Page>
  );
}
