import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Building2,
  Hand,
  Layers,
  PhoneCall,
  Play,
  RotateCcw,
  ScanEye,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import type { DoctorRow } from "../../api/types";
import { ApiError, api } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  Modal,
  Select,
  Skeleton,
  StatCard,
  StatusBadge,
  TriageBadge,
  useToast,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatMinutes, minutesSince } from "../../lib/format";
import { useAutoSim, type AutoSimSpeed } from "../simulation/AutoSimProvider";
import {
  ClinicScene,
  type CameraPreset,
  type ClinicSceneHandle,
  type ExteriorMode,
  type InteractionMode,
} from "./ClinicScene";
import {
  type FloorSelection,
  HOSPITAL_FLOORS,
  type HospitalFloorSpec,
  TOTAL_HOSPITAL_ROOMS,
  TOTAL_HOSPITAL_SEATS,
  TOTAL_ROSTER_SPECIALISTS,
  formatLiveRoomLabel,
  mapDoctorsToFloor1Slots,
  mapDoctorsToFloorSlots,
  resolveLiveRoomTitle,
} from "./hospitalFloors";

const LEGEND = [
  { level: 1, label: "Emergency" },
  { level: 2, label: "Urgent" },
  { level: 3, label: "Routine" },
] as const;

interface FloorConditionSummary {
  statusLabel: string;
  tone: "success" | "warning" | "danger" | "accent";
  seatsUsed: number;
  seatsTotal: number;
  roomsBusy: number;
  roomsTotal: number;
  summary: string;
  barColor: string;
}

function computeFloorCondition(
  spec: HospitalFloorSpec,
  options: {
    waitingCount: number;
    servingCount: number;
    activeDoctorsCount: number;
    emergencyCount: number;
    allDoctors: DoctorRow[];
  },
): FloorConditionSummary {
  if (spec.id === 1) {
    const roomsTotal = Math.max(options.activeDoctorsCount, spec.rooms.length);
    const waitRatio = options.waitingCount / spec.seatingCapacity;
    const roomRatio = roomsTotal > 0 ? options.servingCount / roomsTotal : 0;
    if (options.emergencyCount > 0 || roomRatio >= 0.9 || waitRatio >= 0.9) {
      return {
        statusLabel: options.emergencyCount > 0 ? "Critical · Emergency" : "High Load",
        tone: "danger",
        seatsUsed: options.waitingCount,
        seatsTotal: spec.seatingCapacity,
        roomsBusy: options.servingCount,
        roomsTotal,
        summary: options.emergencyCount
          ? `${options.emergencyCount} emergency ${options.emergencyCount === 1 ? "patient" : "patients"} waiting for triage`
          : "Ground OPD nearing full capacity",
        barColor: "#ef4444",
      };
    }
    if (waitRatio >= 0.55 || roomRatio >= 0.55) {
      return {
        statusLabel: "Busy",
        tone: "warning",
        seatsUsed: options.waitingCount,
        seatsTotal: spec.seatingCapacity,
        roomsBusy: options.servingCount,
        roomsTotal,
        summary: "Steady patient flow across OPD wings",
        barColor: "#f59e0b",
      };
    }
    return {
      statusLabel: "Normal",
      tone: "success",
      seatsUsed: options.waitingCount,
      seatsTotal: spec.seatingCapacity,
      roomsBusy: options.servingCount,
      roomsTotal,
      summary: "Waiting seats and rooms comfortably available",
      barColor: "#16a34a",
    };
  }

  // Floors 2–5: compute REAL live doctor/suite occupancy from mapped DB rows.
  const floorDocs = mapDoctorsToFloorSlots(options.allDoctors, spec).filter(
    (doc): doc is DoctorRow => Boolean(doc),
  );
  const activeOnFloor = floorDocs.filter((doc) => doc.is_active).length;
  const busyOnFloor = floorDocs.filter((doc) => Boolean(doc.current_entry)).length;
  const floorEmergencies = floorDocs.filter(
    (doc) => doc.current_entry?.triage_level === 1,
  ).length;
  const roomsTotal = spec.rooms.length;
  const ratio = roomsTotal > 0 ? busyOnFloor / roomsTotal : 0;

  if (floorEmergencies > 0) {
    return {
      statusLabel: "Critical · Emergency",
      tone: "danger",
      seatsUsed: 0,
      seatsTotal: spec.seatingCapacity,
      roomsBusy: busyOnFloor,
      roomsTotal,
      summary: `${floorEmergencies} emergency active · ${activeOnFloor}/${roomsTotal} suites staffed`,
      barColor: "#ef4444",
    };
  }
  if (ratio >= 0.55) {
    return {
      statusLabel: "Busy",
      tone: "warning",
      seatsUsed: 0,
      seatsTotal: spec.seatingCapacity,
      roomsBusy: busyOnFloor,
      roomsTotal,
      summary: `${busyOnFloor} of ${roomsTotal} suites in consultation · ${activeOnFloor} doctors on duty`,
      barColor: "#f59e0b",
    };
  }
  if (activeOnFloor === 0) {
    return {
      statusLabel: "Standby · Sync Needed",
      tone: "accent",
      seatsUsed: 0,
      seatsTotal: spec.seatingCapacity,
      roomsBusy: 0,
      roomsTotal,
      summary: `Click "Sync 62 suites" in Admin → Doctors to assign clinicians to Floor ${spec.id}`,
      barColor: `#${spec.accentColor.toString(16).padStart(6, "0")}`,
    };
  }
  return {
    statusLabel: busyOnFloor > 0 ? "Active" : "Normal · Ready",
    tone: "success",
    seatsUsed: 0,
    seatsTotal: spec.seatingCapacity,
    roomsBusy: busyOnFloor,
    roomsTotal,
    summary: `${activeOnFloor}/${roomsTotal} suites staffed · ${busyOnFloor} currently in consultation`,
    barColor: busyOnFloor > 0 ? `#${spec.accentColor.toString(16).padStart(6, "0")}` : "#16a34a",
  };
}

export function LivePage() {
  const { has } = useAuth();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const {
    canControl: canControlSim,
    running: simRunning,
    resetting: simResetting,
    speed: simSpeed,
    setSpeed: setSimSpeed,
    activeFloorScope,
    results: simResults,
    totalScheduled: simTotal,
    patientLogs,
    runSimulation,
    stopSimulation,
    resetSimulation,
  } = useAutoSim();
  const [simLogOpen, setSimLogOpen] = useState(false);
  const simWrapRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>("overview");
  const [activeFloor, setActiveFloor] = useState<FloorSelection>("all");
  const [hoveredFloor, setHoveredFloor] = useState<1 | 2 | 3 | 4 | 5 | null>(null);
  const [exteriorMode, setExteriorMode] = useState<ExteriorMode>("building");
  const [interactionMode, setInteractionMode] = useState<InteractionMode>("orbit");
  const [wheelZoom, setWheelZoom] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(25);
  const [fallback, setFallback] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [selectedDoctorId, setSelectedDoctorId] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const sceneRef = useRef<ClinicSceneHandle | null>(null);

  const queueQuery = useQuery({ queryKey: ["queue"], queryFn: api.queue, refetchInterval: 5000 });
  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
    refetchInterval: 5000,
  });

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    setReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!simLogOpen) return;
    const onOutside = (event: MouseEvent) => {
      if (simWrapRef.current && !simWrapRef.current.contains(event.target as Node)) {
        setSimLogOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [simLogOpen]);

  const onFallback = useCallback(() => setFallback(true), []);
  const onModelsLoaded = useCallback(() => setModelsLoaded(true), []);

  const waiting = useMemo(() => queueQuery.data ?? [], [queueQuery.data]);
  const doctors = useMemo(() => doctorsQuery.data ?? [], [doctorsQuery.data]);
  const mappedFloor1Doctors = useMemo(() => mapDoctorsToFloor1Slots(doctors), [doctors]);
  const activeDoctors = doctors.filter((doctor) => doctor.is_active);
  const freeActiveDoctors = activeDoctors.filter((doctor) => !doctor.current_entry);
  const selectedPatient = useMemo(
    () => (selectedPatientId !== null ? waiting.find((entry) => entry.id === selectedPatientId) ?? null : null),
    [selectedPatientId, waiting],
  );
  const selectedPatientRank = useMemo(
    () => (selectedPatient ? waiting.findIndex((entry) => entry.id === selectedPatient.id) + 1 : 0),
    [selectedPatient, waiting],
  );
  const canCall = has("queue:call");
  const canRegister = has("queue:register");

  const invalidateLive = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["queue"] }),
      queryClient.invalidateQueries({ queryKey: ["doctors"] }),
      queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
    ]);
  };

  const handleSelectPatient = useCallback((entry: { id: number }) => {
    setSelectedPatientId(entry.id);
    setSelectedDoctorId("");
  }, []);

  const handleOverridePriority = async (level: 1 | 2 | 3) => {
    if (!selectedPatient) return;
    setActionBusy(true);
    try {
      await api.overridePriority(selectedPatient.id, level);
      await invalidateLive();
      push({
        tone: "success",
        title: `${selectedPatient.ticket_code} priority updated`,
        message: `Moved to ${level === 1 ? "Emergency" : level === 2 ? "Urgent" : "Routine"}.`,
      });
    } catch (failure) {
      push({
        tone: "error",
        title: "Could not update priority",
        message: failure instanceof ApiError ? failure.message : "Action failed.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleCallNextToRoom = async () => {
    const targetId = Number(selectedDoctorId || freeActiveDoctors[0]?.id);
    if (!Number.isFinite(targetId) || targetId <= 0) return;
    setActionBusy(true);
    try {
      const called = await api.callNext(targetId);
      const doc = doctors.find((d) => d.id === targetId);
      const roomLabel = formatLiveRoomLabel(doc?.name, doc?.department) ?? doc?.name ?? `Room #${targetId}`;
      await invalidateLive();
      setSelectedPatientId(null);
      push({
        tone: "success",
        title: `${called.ticket_code} called to ${roomLabel}`,
        message: "Live 3D room door is opening.",
      });
    } catch (failure) {
      push({
        tone: "error",
        title: "Could not call patient",
        message: failure instanceof ApiError ? failure.message : "Action failed.",
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelTicket = async () => {
    if (!selectedPatient) return;
    setActionBusy(true);
    try {
      await api.cancelEntry(selectedPatient.id);
      await invalidateLive();
      setSelectedPatientId(null);
      push({
        tone: "info",
        title: `${selectedPatient.ticket_code} cancelled`,
        message: "Removed from the waiting queue.",
      });
    } catch (failure) {
      push({
        tone: "error",
        title: "Could not cancel ticket",
        message: failure instanceof ApiError ? failure.message : "Action failed.",
      });
    } finally {
      setActionBusy(false);
    }
  };
  const serving = doctors.filter((doctor) => doctor.current_entry);
  const oldest = useMemo(
    () =>
      waiting.reduce<number | null>((current, entry) => {
        const minutes = minutesSince(entry.arrived_at);
        if (minutes === null) return current;
        return current === null ? minutes : Math.max(current, minutes);
      }, null),
    [waiting],
  );
  const emergencyCount = waiting.filter((entry) => entry.triage_level === 1).length;
  // Hydrate the Simulation Log with any live/persisted patients still active in the backend
  // (e.g., an Emergency patient paused mid-run across a page refresh).
  const displayPatientLogs = useMemo(() => {
    const seenTickets = new Set(patientLogs.map((item) => item.ticketCode));
    const liveExtras: typeof patientLogs = [];
    for (const doctor of doctors) {
      const entry = doctor.current_entry;
      if (!entry || seenTickets.has(entry.ticket_code)) continue;
      if (!entry.is_simulation && entry.triage_level !== 1) continue;
      seenTickets.add(entry.ticket_code);
      const triageLvl = (entry.triage_level as 1 | 2 | 3) || 3;
      liveExtras.push({
        id: `live-doc-${entry.id}`,
        time: new Date(entry.called_at || entry.arrived_at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        ticketCode: entry.ticket_code,
        patientId: entry.ticket_code,
        condition: triageLvl === 1 ? "Emergency" : triageLvl === 2 ? "Urgent" : "Regular",
        triageLevel: triageLvl,
        symptom: entry.status === "IN_SERVICE" ? "In consultation room" : "Called to room",
        roomLabel: formatLiveRoomLabel(doctor.name, doctor.department) ?? doctor.name,
        status: entry.status,
        floorScope: null,
      });
    }
    for (const entry of waiting) {
      if (seenTickets.has(entry.ticket_code)) continue;
      if (!entry.is_simulation && entry.triage_level !== 1) continue;
      seenTickets.add(entry.ticket_code);
      const triageLvl = (entry.triage_level as 1 | 2 | 3) || 3;
      liveExtras.push({
        id: `live-wait-${entry.id}`,
        time: new Date(entry.arrived_at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        ticketCode: entry.ticket_code,
        patientId: entry.ticket_code,
        condition: triageLvl === 1 ? "Emergency" : triageLvl === 2 ? "Urgent" : "Regular",
        triageLevel: triageLvl,
        symptom: "Waiting for next available room",
        roomLabel: "Waiting hall",
        status: entry.status,
        floorScope: null,
      });
    }
    return [...patientLogs, ...liveExtras];
  }, [doctors, patientLogs, waiting]);
  const loading = queueQuery.isLoading || doctorsQuery.isLoading;
  const failed = queueQuery.isError && doctorsQuery.isError;
  const currentFloorSpec =
    activeFloor === "all"
      ? null
      : HOSPITAL_FLOORS.find((item) => item.id === activeFloor) ?? HOSPITAL_FLOORS[0];
  const floorAccentHex = currentFloorSpec
    ? `#${currentFloorSpec.accentColor.toString(16).padStart(6, "0")}`
    : "#18181b";
  const hoveredFloorSpec =
    hoveredFloor !== null
      ? HOSPITAL_FLOORS.find((item) => item.id === hoveredFloor) ?? null
      : null;
  const currentCondition = currentFloorSpec
    ? computeFloorCondition(currentFloorSpec, {
        waitingCount: waiting.length,
        servingCount: serving.length,
        activeDoctorsCount: activeDoctors.length,
        emergencyCount,
        allDoctors: doctors,
      })
    : null;
  const hoveredCondition = hoveredFloorSpec
    ? computeFloorCondition(hoveredFloorSpec, {
        waitingCount: waiting.length,
        servingCount: serving.length,
        activeDoctorsCount: activeDoctors.length,
        emergencyCount,
        allDoctors: doctors,
      })
    : null;

  return (
    <Page>
      <PageHeader
        eyebrow="Operations"
        title="Live 3D"
        subtitle="The isometric clinic view of the live queue. Ticket codes only, never patient identifiers."
        actions={<Badge tone="accent">Live</Badge>}
      />

      {failed ? (
        <ErrorState
          title="The live clinic view could not connect"
          description="The queue API did not respond. Retry when the server is back."
          onRetry={() => {
            void queueQuery.refetch();
            void doctorsQuery.refetch();
          }}
        />
      ) : (
        <>
          <section className="kpi-grid" aria-label="Live clinic counters">
            <StatCard
              label="Waiting"
              value={loading ? "—" : waiting.length}
              hint={`${waiting.length}/36 seats · ${emergencyCount ? `${emergencyCount} emergency` : "no emergencies"}`}
              icon={<ScanEye size={16} />}
            />
            <StatCard
              label="In rooms"
              value={loading ? "—" : serving.length}
              hint={`${TOTAL_HOSPITAL_ROOMS} suites · ${HOSPITAL_FLOORS.length} floors`}
              icon={<Boxes size={16} />}
            />
            <StatCard
              label="Longest wait"
              value={formatMinutes(oldest)}
              hint="oldest waiting ticket"
              icon={<ScanEye size={16} />}
            />
          </section>

          <Card className="card-accent">
            <CardHeader
              title={
                <span className="row" style={{ gap: "var(--space-2)", alignItems: "center" }}>
                  {activeFloor === "all"
                    ? exteriorMode === "building"
                      ? "Vita HealthCare Building (5 floors)"
                      : "Hospital tower cutaway (5 floors)"
                    : currentFloorSpec?.name ?? "Clinic floor"}
                  {simRunning ? (
                    <Badge tone="accent">
                      Simulating {activeFloorScope ? `Floor ${activeFloorScope}` : "All Floors"} (
                      {simResults.length}/{simTotal})
                    </Badge>
                  ) : null}
                </span>
              }
              description={
                activeFloor === "all"
                  ? exteriorMode === "building"
                    ? `Full 5-floor hospital building set in a virtual earth world with sky, boulevard, parking lot, courtyard fountain, ambulance bay, helipad, ${TOTAL_HOSPITAL_ROOMS} suites, and ${TOTAL_ROSTER_SPECIALISTS} specialists.`
                    : `Stacked interior cutaway of all 5 hospital floors (${TOTAL_HOSPITAL_ROOMS} suites, ${TOTAL_ROSTER_SPECIALISTS} specialists) linked by the glass elevator core.`
                  : currentFloorSpec?.subtitle ??
                    "Interactive 3D clinic map showing waiting seats, triage colors, and consultation rooms."
              }
              action={
                <div className="segmented" role="group" aria-label="Camera preset">
                  {(["overview", "waiting", "doctors"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={preset === value}
                      onClick={() => setPreset(value)}
                    >
                      {value === "overview" ? "Overview" : value === "waiting" ? "Waiting" : "Rooms"}
                    </button>
                  ))}
                </div>
              }
            />
            <CardBody className="stack">
              {fallback ? (
                <div className="stack">
                  <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
                    WebGL is unavailable on this device, so the live queue is shown as a plain
                    priority list.
                  </p>
                  {waiting.length === 0 ? (
                    <EmptyState title="No one is waiting" description="The 2D queue preview is empty." />
                  ) : (
                    <ul className="list">
                      {waiting.slice(0, 12).map((entry) => (
                        <li className="list-row" key={entry.id}>
                          <span className="mono" style={{ fontWeight: 700, minWidth: 64 }}>
                            {entry.ticket_code}
                          </span>
                          <TriageBadge level={entry.triage_level} />
                          <span className="list-main">
                            <span className="list-meta">
                              Waited {formatMinutes(minutesSince(entry.arrived_at))}
                            </span>
                          </span>
                          <StatusBadge status={entry.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="stack" style={{ gap: "var(--space-3)" }}>
                  <div className="clinic-floor-bar" role="region" aria-label="Hospital floor selector">
                    <div className="clinic-floor-tabs" role="group" aria-label="Choose hospital floor">
                      <button
                        type="button"
                        className="clinic-floor-tab"
                        aria-pressed={activeFloor === "all"}
                        onClick={() => {
                          setActiveFloor("all");
                          setPreset("overview");
                        }}
                      >
                        <Layers size={13} aria-hidden="true" />
                        All Floors
                      </button>
                      {HOSPITAL_FLOORS.map((floorSpec) => (
                        <button
                          key={floorSpec.id}
                          type="button"
                          className="clinic-floor-tab"
                          aria-pressed={activeFloor === floorSpec.id}
                          onClick={() => {
                            setActiveFloor(floorSpec.id);
                            setPreset("overview");
                          }}
                        >
                          <span
                            className="clinic-floor-dot"
                            style={{
                              backgroundColor: `#${floorSpec.accentColor.toString(16).padStart(6, "0")}`,
                            }}
                            aria-hidden="true"
                          />
                          {floorSpec.shortLabel}
                        </button>
                      ))}
                      {activeFloor === "all" ? (
                        <div
                          className="segmented"
                          role="group"
                          aria-label="Hospital exterior view"
                          style={{ marginLeft: 6 }}
                        >
                          <button
                            type="button"
                            className="btn btn-sm"
                            aria-pressed={exteriorMode === "building"}
                            onClick={() => setExteriorMode("building")}
                          >
                            Building
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            aria-pressed={exteriorMode === "cutaway"}
                            onClick={() => setExteriorMode("cutaway")}
                          >
                            Cutaway
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div className="clinic-floor-meta">
                      <strong>
                        <Building2
                          size={12}
                          aria-hidden="true"
                          style={{ display: "inline", marginRight: 5, verticalAlign: "-1px" }}
                        />
                        {activeFloor === "all"
                          ? `${HOSPITAL_FLOORS.length} floors · ${TOTAL_HOSPITAL_ROOMS} suites · ${TOTAL_HOSPITAL_SEATS} seats · ${TOTAL_ROSTER_SPECIALISTS} specialists`
                          : `${currentFloorSpec?.rooms.length ?? 0} suites · ${currentFloorSpec?.seatingCapacity ?? 0} seats · ${currentFloorSpec?.specialistCount ?? 0} specialists`}
                      </strong>
                      <span className="muted">
                        {activeFloor === "all"
                          ? exteriorMode === "building"
                            ? "Click any floor on the 3D building to zoom in & inspect its condition"
                            : "Click any floor in the cutaway to zoom in & read its room plaques"
                          : activeFloor === 1
                            ? "Live queue & animated room doors"
                            : "48-seat waiting lounge, suite plaques & central nurse station"}
                      </span>
                    </div>
                  </div>
                  <div className="clinic-stage">
                    <ClinicScene
                      ref={sceneRef}
                      waiting={waiting}
                      doctors={doctors}
                      preset={preset}
                      floor={activeFloor}
                      exteriorMode={exteriorMode}
                      interactionMode={interactionMode}
                      wheelZoom={wheelZoom}
                      reducedMotion={reducedMotion}
                      onFallback={onFallback}
                      onZoomChange={setZoomPercent}
                      onModelsLoaded={onModelsLoaded}
                      onSelectFloor={(floorId) => {
                        setActiveFloor(floorId);
                        setHoveredFloor(null);
                        setPreset("overview");
                      }}
                      onHoverFloor={setHoveredFloor}
                      onSelectPatient={handleSelectPatient}
                    />
                    {activeFloor === "all" && hoveredFloorSpec && hoveredCondition ? (
                      <div className="clinic-hover-hud" role="status" aria-live="polite">
                        <div className="clinic-hover-hud-head">
                          <span className="row" style={{ gap: 6, alignItems: "center" }}>
                            <span
                              className="clinic-floor-dot"
                              style={{
                                backgroundColor: `#${hoveredFloorSpec.accentColor.toString(16).padStart(6, "0")}`,
                              }}
                              aria-hidden="true"
                            />
                            <strong>{hoveredFloorSpec.shortLabel}</strong>
                          </span>
                          <Badge tone={hoveredCondition.tone}>
                            {hoveredCondition.statusLabel}
                          </Badge>
                        </div>
                        <span className="muted">
                          {hoveredFloorSpec.rooms.length} suites · {hoveredFloorSpec.seatingCapacity} seats ·{" "}
                          {hoveredFloorSpec.specialistCount} specialists
                        </span>
                        <span className="clinic-hover-hud-cta">Click floor to zoom in →</span>
                      </div>
                    ) : null}
                    <div className="clinic-legend" aria-label="Triage legend">
                      {LEGEND.map((item) => (
                        <span key={item.level} className="row" style={{ gap: "var(--space-2)" }}>
                          <span
                            className={`legend-dot legend-dot--${item.level}`}
                            aria-hidden="true"
                          />
                          {item.label}
                        </span>
                      ))}
                    </div>
                    {!modelsLoaded ? (
                      <div className="clinic-loading-pill" role="status">
                        Loading 3D avatars…
                      </div>
                    ) : null}
                    <div className="clinic-zoom-controls" role="group" aria-label="Camera controls">
                      <button
                        type="button"
                        className={`btn btn-sm ${wheelZoom ? "btn-primary" : "btn-secondary"}`}
                        aria-label={wheelZoom ? "Scroll zooms 3D (click for page scroll)" : "Scroll moves page (click for 3D scroll zoom)"}
                        aria-pressed={wheelZoom}
                        title={
                          wheelZoom
                            ? "Scroll wheel zooms 3D — click to let wheel scroll the page"
                            : "Scroll wheel moves page freely — hold Ctrl/⌘ + scroll to zoom 3D, or click to lock wheel zoom"
                        }
                        onClick={() => setWheelZoom((value) => !value)}
                      >
                        {wheelZoom ? "3D Zoom" : "Page Scroll"}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${interactionMode === "pan" ? "btn-primary" : "btn-secondary"}`}
                        aria-label="Move hand (pan)"
                        aria-pressed={interactionMode === "pan"}
                        title={interactionMode === "pan" ? "Move hand active (click to orbit)" : "Move hand (drag to pan)"}
                        onClick={() =>
                          setInteractionMode((mode) => (mode === "pan" ? "orbit" : "pan"))
                        }
                      >
                        <Hand size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label="Zoom in"
                        title="Zoom in"
                        onClick={() => sceneRef.current?.zoomIn()}
                      >
                        <ZoomIn size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label="Zoom out"
                        title="Zoom out"
                        onClick={() => sceneRef.current?.zoomOut()}
                      >
                        <ZoomOut size={15} aria-hidden="true" />
                      </button>
                      <input
                        type="range"
                        className="clinic-zoom-slider"
                        min={0}
                        max={100}
                        step={1}
                        value={zoomPercent}
                        aria-label="Zoom level"
                        aria-valuetext={`${zoomPercent}%`}
                        title={`Zoom level ${zoomPercent}%`}
                        onChange={(event) =>
                          sceneRef.current?.setZoom(Number(event.target.value))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label="Reset camera view"
                        title="Reset view"
                        onClick={() => {
                          setPreset("overview");
                          sceneRef.current?.resetView();
                        }}
                      >
                        <RotateCcw size={15} aria-hidden="true" />
                      </button>
                    </div>
                    {canControlSim ? (
                      <div className="sim-stage-hud sim-push-wrap" ref={simWrapRef}>
                        <button
                          type="button"
                          className={`sim-push-btn${simRunning ? " is-running" : ""}`}
                          aria-pressed={simRunning}
                          title={
                            simRunning
                              ? "Left-click to stop · Right-click for patient arrival log"
                              : activeFloor === "all"
                                ? "Left-click to simulate all 5 floors · Right-click for patient arrival log"
                                : `Left-click to simulate Floor ${activeFloor} only · Right-click for patient arrival log`
                          }
                          onClick={() => {
                            if (simRunning) {
                              stopSimulation();
                            } else {
                              void runSimulation(
                                undefined,
                                activeFloor === "all" ? null : activeFloor,
                              );
                            }
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            setSimLogOpen((open) => !open);
                          }}
                        >
                          <span className="sim-push-dot" aria-hidden="true" />
                          {simRunning ? (
                            <>
                              <Square size={12} aria-hidden="true" />
                              Stop Simulation ({simResults.length}/{simTotal})
                            </>
                          ) : (
                            <>
                              <Play size={12} aria-hidden="true" />
                              {activeFloor === "all"
                                ? "Auto Simulation · All Floors"
                                : `Auto Simulation · Floor ${activeFloor}`}
                            </>
                          )}
                        </button>

                        {simLogOpen ? (
                          <div
                            className="sim-log-popover"
                            role="dialog"
                            aria-label="Simulation patient log"
                          >
                            <div className="sim-log-popover-head">
                              <div>
                                <strong style={{ fontSize: "var(--text-sm)" }}>
                                  Simulation Log
                                </strong>
                                <span
                                  className="muted"
                                  style={{ display: "block", fontSize: 11 }}
                                >
                                  {displayPatientLogs.length} arrivals ·{" "}
                                  <Link
                                    to="/simulation"
                                    style={{ color: "#18181b", fontWeight: 600 }}
                                    onClick={() => setSimLogOpen(false)}
                                  >
                                    Full history →
                                  </Link>
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label="Close simulation log"
                                onClick={() => setSimLogOpen(false)}
                              >
                                <X size={14} aria-hidden="true" />
                              </button>
                            </div>

                            <div
                              className="row"
                              style={{
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <div
                                className="segmented sim-speed-group"
                                role="group"
                                aria-label="Simulation speed"
                              >
                                {([1, 2, 4] as AutoSimSpeed[]).map((spd) => (
                                  <button
                                    key={spd}
                                    type="button"
                                    className="btn btn-sm"
                                    aria-pressed={simSpeed === spd}
                                    onClick={() => setSimSpeed(spd)}
                                  >
                                    {spd}×
                                  </button>
                                ))}
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={simResetting}
                                onClick={() => void resetSimulation()}
                              >
                                <RotateCcw size={12} aria-hidden="true" /> Reset
                              </Button>
                            </div>

                            <div className="sim-log-popover-list">
                              {displayPatientLogs.length === 0 ? (
                                <p
                                  className="muted"
                                  style={{
                                    fontSize: "var(--text-xs)",
                                    margin: "12px 0",
                                    textAlign: "center",
                                  }}
                                >
                                  No simulated patients yet. Left-click the Auto Simulation button to
                                  start.
                                </p>
                              ) : (
                                displayPatientLogs.map((item) => (
                                  <div className="sim-log-item" key={item.id}>
                                    <div className="sim-log-item-top">
                                      <span className="row" style={{ gap: 6, alignItems: "center" }}>
                                        <span className="mono" style={{ fontWeight: 700 }}>
                                          {item.ticketCode}
                                        </span>
                                        <Badge
                                          tone={
                                            item.triageLevel === 1
                                              ? "danger"
                                              : item.triageLevel === 2
                                                ? "warning"
                                                : "success"
                                          }
                                        >
                                          {item.condition}
                                        </Badge>
                                      </span>
                                      <span className="mono faint">{item.time}</span>
                                    </div>
                                    <span className="muted">
                                      {item.roomLabel ?? "Waiting hall"} · {item.symptom}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {currentFloorSpec && currentCondition ? (
                    <section
                      className="clinic-condition-card"
                      style={{ borderTopColor: floorAccentHex }}
                      aria-label={`${currentFloorSpec.shortLabel} condition`}
                    >
                      <div className="clinic-condition-head">
                        <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
                          <span
                            className="clinic-floor-dot"
                            style={{ backgroundColor: floorAccentHex }}
                            aria-hidden="true"
                          />
                          <strong>{currentFloorSpec.name} — Condition</strong>
                          <Badge tone={currentCondition.tone}>{currentCondition.statusLabel}</Badge>
                          <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                            {currentCondition.summary}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setActiveFloor("all");
                            setExteriorMode("building");
                            setPreset("overview");
                          }}
                        >
                          <ArrowLeft size={13} aria-hidden="true" /> Back to Building
                        </button>
                      </div>
                      <div className="clinic-condition-grid">
                        <div className="clinic-condition-metric">
                          <span className="clinic-condition-label">Waiting Lounge</span>
                          <span className="clinic-condition-value mono">
                            {currentFloorSpec.id === 1
                              ? `${currentCondition.seatsUsed} / ${currentCondition.seatsTotal} occupied`
                              : `${currentCondition.seatsTotal} seats ready`}
                          </span>
                          <div className="clinic-condition-bar">
                            <div
                              className="clinic-condition-fill"
                              style={{
                                width: `${
                                  currentFloorSpec.id === 1
                                    ? Math.min(
                                        100,
                                        Math.round(
                                          (currentCondition.seatsUsed /
                                            Math.max(1, currentCondition.seatsTotal)) *
                                            100,
                                        ),
                                      )
                                    : 100
                                }%`,
                                backgroundColor:
                                  currentFloorSpec.id === 1 ? currentCondition.barColor : floorAccentHex,
                              }}
                            />
                          </div>
                        </div>
                        <div className="clinic-condition-metric">
                          <span className="clinic-condition-label">Suites</span>
                          <span className="clinic-condition-value mono">
                            {`${currentCondition.roomsBusy} / ${currentCondition.roomsTotal} busy`}
                          </span>
                          <div className="clinic-condition-bar">
                            <div
                              className="clinic-condition-fill"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    (currentCondition.roomsBusy /
                                      Math.max(1, currentCondition.roomsTotal)) *
                                      100,
                                  ),
                                )}%`,
                                backgroundColor: currentCondition.barColor,
                              }}
                            />
                          </div>
                        </div>
                        <div className="clinic-condition-metric">
                          <span className="clinic-condition-label">Specialists</span>
                          <span className="clinic-condition-value mono">
                            {currentFloorSpec.specialistCount} assigned
                          </span>
                        </div>
                        <div className="clinic-condition-metric">
                          <span className="clinic-condition-label">
                            {currentFloorSpec.id === 1 ? "Emergencies" : "Nurse Station"}
                          </span>
                          <span className="clinic-condition-value mono">
                            {currentFloorSpec.id === 1
                              ? emergencyCount > 0
                                ? `${emergencyCount} waiting`
                                : "None"
                              : "Staffed & Open"}
                          </span>
                        </div>
                      </div>
                    </section>
                  ) : null}
                  <div className="clinic-room-strip" aria-label="Room status">
                    {activeFloor === 1 || activeFloor === "all" ? (
                      loading ? (
                        <Skeleton width={180} height={34} />
                      ) : doctors.length === 0 ? (
                        HOSPITAL_FLOORS[0].rooms.map((slot) => (
                          <div className="clinic-room-chip" key={slot.code}>
                            <span className="mono muted">{slot.code}</span>
                            <span className="list-title">{slot.title}</span>
                            <Badge>Ready</Badge>
                          </div>
                        ))
                      ) : (
                        HOSPITAL_FLOORS[0].rooms.map((slot, index) => {
                          const doctor = mappedFloor1Doctors[index];
                          const roomTitle = resolveLiveRoomTitle(
                            doctor?.name,
                            doctor?.department || slot.title,
                          );
                          return (
                            <div className="clinic-room-chip" key={slot.code}>
                              <span className="mono muted">{slot.code}</span>
                              <span className="list-title">{roomTitle}</span>
                              {doctor?.current_entry ? (
                                <span className="row" style={{ gap: "var(--space-2)" }}>
                                  <span className="mono" style={{ fontWeight: 700 }}>
                                    {doctor.current_entry.ticket_code}
                                  </span>
                                  <StatusBadge status={doctor.current_entry.status} />
                                </span>
                              ) : doctor ? (
                                <Badge>{doctor.is_active ? "Idle" : "Off duty"}</Badge>
                              ) : (
                                <Badge>Ready</Badge>
                              )}
                            </div>
                          );
                        })
                      )
                    ) : (
                      (() => {
                        const floorMapped = currentFloorSpec
                          ? mapDoctorsToFloorSlots(doctors, currentFloorSpec)
                          : [];
                        return (currentFloorSpec?.rooms ?? []).map((slot, idx) => {
                          const doc = floorMapped[idx];
                          return (
                            <div className="clinic-room-chip" key={slot.code}>
                              <span
                                className="clinic-floor-dot"
                                style={{ backgroundColor: floorAccentHex }}
                                aria-hidden="true"
                              />
                              <span className="mono muted">{slot.code}</span>
                              <span className="list-title">{slot.title}</span>
                              {doc?.current_entry ? (
                                <span className="row" style={{ gap: "var(--space-2)" }}>
                                  <span className="mono" style={{ fontWeight: 700 }}>
                                    {doc.current_entry.ticket_code}
                                  </span>
                                  <StatusBadge status={doc.current_entry.status} />
                                </span>
                              ) : doc ? (
                                <Badge tone={doc.is_active ? "success" : "neutral"}>
                                  {doc.is_active ? "Idle" : "Off duty"}
                                </Badge>
                              ) : (
                                <Badge>
                                  {slot.specialistCount}{" "}
                                  {slot.specialistCount === 1 ? "spec" : "specs"}
                                </Badge>
                              )}
                            </div>
                          );
                        });
                      })()
                    )}
                  </div>
                </div>
              )}
              {loading ? (
                <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                  {[0, 1, 2].map((item) => (
                    <Skeleton key={item} width={110} height={32} />
                  ))}
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Waiting preview"
              description="Server-ranked ticket codes in priority order. Click any ticket ID above a patient's head in 3D or below to open actions."
              action={
                <Link className="btn btn-ghost btn-sm" to="/queue">
                  Open queue
                </Link>
              }
            />
            <CardBody>
              {waiting.length === 0 ? (
                <EmptyState
                  title="The waiting room is empty"
                  description="Arrivals from the kiosk or reception appear here."
                />
              ) : (
                <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                  {waiting.slice(0, 12).map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="badge badge-accent mono"
                      style={{ cursor: "pointer", border: "1px solid transparent" }}
                      title={`Inspect & assign ${entry.ticket_code}`}
                      onClick={() => handleSelectPatient(entry)}
                    >
                      {entry.ticket_code}
                    </button>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          <Modal
            open={selectedPatient !== null}
            onClose={() => setSelectedPatientId(null)}
            title={selectedPatient ? `Patient ${selectedPatient.ticket_code}` : "Patient"}
            description="Quick triage, room calling, and direct queue link right from Live 3D."
          >
            {selectedPatient ? (
              <div className="stack" style={{ gap: "var(--space-4)" }}>
                <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: "var(--text-lg)" }}>
                    {selectedPatient.ticket_code}
                  </span>
                  <TriageBadge level={selectedPatient.triage_level} />
                  <StatusBadge status={selectedPatient.status} />
                  <Badge>
                    #{selectedPatientRank} in queue · waited{" "}
                    {formatMinutes(minutesSince(selectedPatient.arrived_at))}
                  </Badge>
                </div>

                {canRegister || canCall ? (
                  <div className="stack" style={{ gap: "var(--space-2)" }}>
                    <span className="clinic-condition-label">Adjust priority</span>
                    <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                      {([
                        [1, "Emergency"],
                        [2, "Urgent"],
                        [3, "Routine"],
                      ] as const).map(([lvl, label]) => (
                        <Button
                          key={lvl}
                          size="sm"
                          variant={selectedPatient.triage_level === lvl ? "primary" : "secondary"}
                          disabled={actionBusy || selectedPatient.triage_level === lvl}
                          onClick={() => void handleOverridePriority(lvl)}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {canCall ? (
                  <div className="stack" style={{ gap: "var(--space-2)" }}>
                    <span className="clinic-condition-label">Call next patient into a room</span>
                    {freeActiveDoctors.length === 0 ? (
                      <p className="muted" style={{ fontSize: "var(--text-xs)", margin: 0 }}>
                        All active rooms are currently occupied.
                      </p>
                    ) : (
                      <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
                        <div style={{ flex: 1, minWidth: 220 }}>
                          <Select
                            aria-label="Choose room to call patient into"
                            value={selectedDoctorId || String(freeActiveDoctors[0]?.id ?? "")}
                            disabled={actionBusy}
                            onChange={(event) => setSelectedDoctorId(event.target.value)}
                          >
                            {freeActiveDoctors.map((doc) => (
                              <option key={doc.id} value={String(doc.id)}>
                                {formatLiveRoomLabel(doc.name, doc.department) ?? doc.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() => void handleCallNextToRoom()}
                        >
                          <PhoneCall size={14} aria-hidden="true" /> Call to room
                        </Button>
                      </div>
                    )}
                    {selectedPatientRank > 1 ? (
                      <p className="muted" style={{ fontSize: "var(--text-xs)", margin: 0 }}>
                        Note: strict triage FIFO calls ticket #1 first. Promote this patient to{" "}
                        <strong>Emergency</strong> above to call immediately.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div
                  className="row wrap"
                  style={{
                    justifyContent: "space-between",
                    gap: "var(--space-2)",
                    paddingTop: "var(--space-2)",
                    borderTop: "1px solid #e7e0d4",
                  }}
                >
                  <div className="row" style={{ gap: "var(--space-2)" }}>
                    <Link
                      className="btn btn-secondary btn-sm"
                      to={`/queue?ticket=${encodeURIComponent(selectedPatient.ticket_code)}`}
                    >
                      Open in Live Queue <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                    {canRegister ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => void handleCancelTicket()}
                      >
                        Cancel ticket
                      </Button>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedPatientId(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            ) : null}
          </Modal>
        </>
      )}
    </Page>
  );
}
