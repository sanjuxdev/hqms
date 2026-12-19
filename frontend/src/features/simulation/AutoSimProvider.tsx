import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ApiError, api } from "../../api/client";
import type { AutoSimScenarioOption, AutoSimStepResult } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { useToast } from "../../design/primitives";
import { formatLiveRoomLabel } from "../live/hospitalFloors";

export type AutoSimStatus =
  | "Ready"
  | "Simulation running"
  | "Patients arriving"
  | "Assessing conditions"
  | "Allocating rooms"
  | "Simulation completed"
  | "Simulation stopped"
  | "Simulation failed";

export interface AutoSimLogItem {
  id: string;
  time: string;
  text: string;
  tone?: "default" | "emergency" | "success" | "warning";
}

export const DEFAULT_AUTO_SIM_SCENARIOS: AutoSimScenarioOption[] = [
  {
    id: "short",
    title: "Short",
    description:
      "15 patients across Routine, Urgent, Critical, and Emergency tiers with room inheritance.",
    total_patients: 15,
  },
  {
    id: "standard",
    title: "Standard",
    description:
      "35 patients with progressive arrivals, specialty routing, and multiple emergency room-inheritance cases.",
    total_patients: 35,
  },
  {
    id: "extended",
    title: "Extended",
    description:
      "60-patient high-volume clinic run testing room turnover, capacity limits, and consecutive emergencies.",
    total_patients: 60,
  },
];

export type AutoSimSpeed = 1 | 2 | 4;

export interface AutoSimActiveStep {
  patientId: string;
  symptom: string;
  condition: string;
  priority: string;
  triageLevel: number;
  phase: "arriving" | "assessing" | "allocating" | "allocated";
  ticketCode?: string;
  assignedRoom?: string | null;
  inheritedRoom?: boolean;
}

export interface AutoSimPatientLogItem {
  id: string;
  time: string;
  ticketCode: string;
  patientId: string;
  condition: "Emergency" | "Urgent" | "Regular";
  triageLevel: 1 | 2 | 3;
  symptom: string;
  roomLabel: string | null;
  status: string;
  floorScope: number | null;
}

export interface AutoSimContextValue {
  canControl: boolean;
  scenarios: AutoSimScenarioOption[];
  selectedScenario: string;
  setSelectedScenario: (scenarioId: string) => void;
  speed: AutoSimSpeed;
  setSpeed: (speed: AutoSimSpeed) => void;
  activeScenarioMeta: AutoSimScenarioOption;
  activeStep: AutoSimActiveStep | null;
  activeFloorScope: number | null;
  status: AutoSimStatus;
  running: boolean;
  resetting: boolean;
  totalScheduled: number;
  waitingOccupancy: { count: number; capacity: number };
  roomOccupancy: { occupied: number; total: number };
  results: AutoSimStepResult[];
  logs: AutoSimLogItem[];
  patientLogs: AutoSimPatientLogItem[];
  errorMessage: string | null;
  runSimulation: (scenarioOverride?: string, floorOverride?: number | null) => Promise<void>;
  stopSimulation: () => void;
  resetSimulation: () => Promise<void>;
}

const AutoSimContext = createContext<AutoSimContextValue | null>(null);

function nowClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Realistic pacing for the automated simulation loop, in milliseconds.
 * Exported so the Live control panel and tests reason about the same timings.
 */
export const AUTO_SIM_PACING = {
  /** Snappy pause after announcing a patient arrival. */
  arrivalMs: 1000,
  /** Brief pause after condition assessment. */
  assessmentMs: 1000,
  /** Pause after room allocation and cache invalidation. */
  settleMs: 1500,
  /** Random ±30% jitter so arrivals do not read as metronomic. */
  jitterRatio: 0.3,
} as const;

/** Return a jittered delay within ±jitterRatio of the base pacing value. */
export function jitteredDelay(baseMs: number): number {
  const spread = baseMs * AUTO_SIM_PACING.jitterRatio;
  return Math.round(baseMs - spread + Math.random() * spread * 2);
}

const AUTO_SIM_STORAGE_KEY = "hqms.autoSim.v1";

interface PersistedActiveRun {
  sessionId: string;
  scenarioId: string;
  floorScope: number | null;
  nextStepIndex: number;
  total: number;
}

interface PersistedSimState {
  patientLogs?: AutoSimPatientLogItem[];
  logs?: AutoSimLogItem[];
  speed?: AutoSimSpeed;
  selectedScenario?: string;
  activeFloorScope?: number | null;
  waitingOccupancy?: { count: number; capacity: number };
  roomOccupancy?: { occupied: number; total: number };
  activeRun?: PersistedActiveRun | null;
}

function readPersistedSimState(): PersistedSimState {
  try {
    const raw = window.sessionStorage.getItem(AUTO_SIM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedSimState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function AutoSimProvider({ children }: { children: ReactNode }) {
  const { has, user } = useAuth();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const canControl = has("simulation:use") && (!user || user.role === "ADMIN");
  const initialPersisted = useMemo(() => readPersistedSimState(), []);

  const [scenarios, setScenarios] = useState<AutoSimScenarioOption[]>(DEFAULT_AUTO_SIM_SCENARIOS);
  const [selectedScenario, setSelectedScenarioState] = useState<string>(
    initialPersisted.selectedScenario || "standard",
  );
  const [speed, setSpeed] = useState<AutoSimSpeed>(
    initialPersisted.speed === 1 || initialPersisted.speed === 2 || initialPersisted.speed === 4
      ? initialPersisted.speed
      : 2,
  );
  const [activeFloorScope, setActiveFloorScope] = useState<number | null>(
    typeof initialPersisted.activeFloorScope === "number" ? initialPersisted.activeFloorScope : null,
  );
  const [status, setStatus] = useState<AutoSimStatus>("Ready");
  const [running, setRunning] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [totalScheduled, setTotalScheduled] = useState(35);
  const [activeStep, setActiveStep] = useState<AutoSimActiveStep | null>(null);
  const [waitingOccupancy, setWaitingOccupancy] = useState<{ count: number; capacity: number }>(
    initialPersisted.waitingOccupancy ?? { count: 0, capacity: 36 },
  );
  const [roomOccupancy, setRoomOccupancy] = useState<{ occupied: number; total: number }>(
    initialPersisted.roomOccupancy ?? { occupied: 0, total: 0 },
  );
  const [results, setResults] = useState<AutoSimStepResult[]>([]);
  const [logs, setLogs] = useState<AutoSimLogItem[]>(
    Array.isArray(initialPersisted.logs) ? initialPersisted.logs.slice(0, 80) : [],
  );
  const [patientLogs, setPatientLogs] = useState<AutoSimPatientLogItem[]>(
    Array.isArray(initialPersisted.patientLogs) ? initialPersisted.patientLogs.slice(0, 80) : [],
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const activeRunRef = useRef<PersistedActiveRun | null>(initialPersisted.activeRun ?? null);
  const resumedRef = useRef(false);

  const persistState = useCallback(
    (overrides?: Partial<PersistedSimState>) => {
      try {
        const payload: PersistedSimState = {
          patientLogs: patientLogs.slice(0, 80),
          logs: logs.slice(0, 80),
          speed,
          selectedScenario,
          activeFloorScope,
          waitingOccupancy,
          roomOccupancy,
          activeRun: activeRunRef.current,
          ...overrides,
        };
        window.sessionStorage.setItem(AUTO_SIM_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota or private-browsing errors.
      }
    },
    [activeFloorScope, logs, patientLogs, roomOccupancy, selectedScenario, speed, waitingOccupancy],
  );

  useEffect(() => {
    persistState();
  }, [persistState]);

  const runTokenRef = useRef(0);
  const runningRef = useRef(false);
  const stoppedRef = useRef(false);
  const speedRef = useRef<AutoSimSpeed>(2);
  const pendingTimerRef = useRef<{ id: number; resolve: () => void } | null>(null);
  speedRef.current = speed;

  const cancelPendingWait = useCallback(() => {
    const pending = pendingTimerRef.current;
    if (!pending) return;
    window.clearTimeout(pending.id);
    pendingTimerRef.current = null;
    pending.resolve();
  }, []);

  const cancellableWait = useCallback((baseMs: number): Promise<void> => {
    const scaledMs = Math.max(120, Math.round(jitteredDelay(baseMs) / speedRef.current));
    return new Promise((resolve) => {
      const id = window.setTimeout(() => {
        pendingTimerRef.current = null;
        resolve();
      }, scaledMs);
      pendingTimerRef.current = { id, resolve };
    });
  }, []);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      runningRef.current = false;
      stoppedRef.current = true;
      cancelPendingWait();
    };
  }, [cancelPendingWait]);

  useEffect(() => {
    if (!canControl) return;
    let active = true;
    api
      .autoSimScenario(selectedScenario)
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.scenarios) && data.scenarios.length > 0) {
          setScenarios(data.scenarios);
        }
        if (!runningRef.current && typeof data.total_patients === "number") {
          setTotalScheduled(data.total_patients);
        }
      })
      .catch(() => {
        // Keep default scenario definitions when offline or unauthorized.
      });
    return () => {
      active = false;
    };
  }, [canControl, selectedScenario]);

  const setSelectedScenario = useCallback(
    (scenarioId: string) => {
      if (running) return;
      setSelectedScenarioState(scenarioId);
      const match = scenarios.find((item) => item.id === scenarioId);
      if (match) setTotalScheduled(match.total_patients);
    },
    [running, scenarios],
  );

  const appendLog = useCallback((text: string, tone: AutoSimLogItem["tone"] = "default") => {
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: nowClock(), text, tone },
      ...prev,
    ]);
  }, []);

  const invalidateAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["queue"] }),
      queryClient.invalidateQueries({ queryKey: ["doctors"] }),
      queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
      queryClient.invalidateQueries({ queryKey: ["stats"] }),
      queryClient.invalidateQueries({ queryKey: ["analytics"] }),
    ]);
  }, [queryClient]);

  const runSimulation = useCallback(
    async (
      scenarioOverride?: string,
      floorOverride?: number | null,
      resumeRun?: PersistedActiveRun,
    ) => {
      if (runningRef.current || resetting || !canControl) return;
      const scenarioId = resumeRun?.scenarioId ?? scenarioOverride ?? selectedScenario;
      const targetFloor = resumeRun
        ? resumeRun.floorScope
        : typeof floorOverride === "number"
          ? floorOverride
          : null;
      if (scenarioOverride || resumeRun?.scenarioId) {
        setSelectedScenarioState(scenarioId);
      }
      setActiveFloorScope(targetFloor);

      const token = ++runTokenRef.current;
      runningRef.current = true;
      stoppedRef.current = false;
      setRunning(true);
      setErrorMessage(null);
      if (!resumeRun) {
        setResults([]);
        setLogs([]);
        setPatientLogs([]);
      }
      setActiveStep(null);
      setStatus("Simulation running");
      appendLog(
        resumeRun
          ? `Resumed simulation after refresh from step ${resumeRun.nextStepIndex + 1}/${resumeRun.total} (${targetFloor ? `Floor ${targetFloor} only` : "All 5 floors"}).`
          : `Simulation started (${targetFloor ? `Floor ${targetFloor} only` : "All 5 floors"}, ${scenarioId}, ${speedRef.current}×).`,
        resumeRun ? "warning" : "default",
      );

      try {
        const scenarioData = await api.autoSimScenario(scenarioId);
        if (runTokenRef.current !== token || stoppedRef.current) return;
        if (Array.isArray(scenarioData.scenarios) && scenarioData.scenarios.length > 0) {
          setScenarios(scenarioData.scenarios);
        }
        const total = Math.min(scenarioData.total_patients, scenarioData.patients.length);
        setTotalScheduled(total);
        const sessionId = resumeRun?.sessionId ?? `auto-${Date.now().toString(36)}`;
        const startIndex = resumeRun ? Math.min(resumeRun.nextStepIndex, total) : 0;
        activeRunRef.current = {
          sessionId,
          scenarioId,
          floorScope: targetFloor,
          nextStepIndex: startIndex,
          total,
        };
        persistState({ activeRun: activeRunRef.current });

        for (let i = startIndex; i < total; i += 1) {
          if (runTokenRef.current !== token || stoppedRef.current) break;

          const spec = scenarioData.patients[i];
          if (!spec) break;
          setStatus("Patients arriving");
          setActiveStep({
            patientId: spec.patient_id,
            symptom: spec.symptom,
            condition: spec.condition,
            priority: spec.priority,
            triageLevel: spec.triage_level,
            phase: "arriving",
          });
          appendLog(`Patient ${spec.patient_id} arrived (${spec.symptom}).`);
          await cancellableWait(AUTO_SIM_PACING.arrivalMs);
          if (runTokenRef.current !== token || stoppedRef.current) break;

          setStatus("Assessing conditions");
          setActiveStep({
            patientId: spec.patient_id,
            symptom: spec.symptom,
            condition: spec.condition,
            priority: spec.priority,
            triageLevel: spec.triage_level,
            phase: "assessing",
          });
          appendLog(
            `Condition assessed: ${spec.condition} (Priority: ${spec.priority}).`,
            spec.triage_level === 1 ? "emergency" : "default",
          );
          await cancellableWait(AUTO_SIM_PACING.assessmentMs);
          if (runTokenRef.current !== token || stoppedRef.current) break;

          setStatus("Allocating rooms");
          setActiveStep({
            patientId: spec.patient_id,
            symptom: spec.symptom,
            condition: spec.condition,
            priority: spec.priority,
            triageLevel: spec.triage_level,
            phase: "allocating",
          });
          const stepResult = await api.autoSimStep(sessionId, i, scenarioId, targetFloor);
          if (runTokenRef.current !== token || stoppedRef.current) break;

          activeRunRef.current = {
            sessionId,
            scenarioId,
            floorScope: targetFloor,
            nextStepIndex: i + 1,
            total,
          };
          persistState({ activeRun: activeRunRef.current });

          setResults((prev) => [...prev, stepResult]);
          setWaitingOccupancy({
            count: stepResult.waiting_count,
            capacity: stepResult.waiting_capacity,
          });
          if (typeof stepResult.occupied_rooms === "number") {
            setRoomOccupancy({
              occupied: stepResult.occupied_rooms,
              total: stepResult.total_active_rooms ?? 0,
            });
          }
          const assignedLabel = formatLiveRoomLabel(
            stepResult.assigned_room,
            stepResult.assigned_room_title,
            stepResult.assigned_room_code,
          );
          const triageLvl = (stepResult.assessment.triage_level as 1 | 2 | 3) || 3;
          const conditionCategory: AutoSimPatientLogItem["condition"] =
            triageLvl === 1 ? "Emergency" : triageLvl === 2 ? "Urgent" : "Regular";
          setPatientLogs((prev) => [
            {
              id: `${Date.now()}-${stepResult.entry.id}`,
              time: nowClock(),
              ticketCode: stepResult.entry.ticket_code,
              patientId: spec.patient_id,
              condition: conditionCategory,
              triageLevel: triageLvl,
              symptom: spec.symptom,
              roomLabel: assignedLabel,
              status: stepResult.entry.status,
              floorScope: targetFloor,
            },
            ...prev,
          ]);
          const predecessorLabel = formatLiveRoomLabel(
            stepResult.predecessor_room,
            stepResult.predecessor_room_title,
            stepResult.predecessor_room_code,
          );

          // Log room lifecycle updates first so the log matches Live 3D door & room changes 1:1.
          if (Array.isArray(stepResult.lifecycle_updates)) {
            for (const update of stepResult.lifecycle_updates) {
              const roomText =
                formatLiveRoomLabel(update.room_name, update.room_title, update.room_code) ??
                "room";
              if (update.status === "COMPLETED") {
                appendLog(`${update.ticket_code} completed consultation in ${roomText}.`);
              } else if (update.status === "IN_SERVICE") {
                appendLog(`${update.ticket_code} entered ${roomText} (consultation started).`);
              } else if (update.status === "CALLED") {
                appendLog(`${update.ticket_code} called to ${roomText}.`, "success");
              }
            }
          }

          setActiveStep({
            patientId: spec.patient_id,
            symptom: spec.symptom,
            condition: spec.condition,
            priority: spec.priority,
            triageLevel: stepResult.assessment.triage_level,
            phase: "allocated",
            ticketCode: stepResult.entry.ticket_code,
            assignedRoom: assignedLabel,
            inheritedRoom: stepResult.inherited_room,
          });

          if (stepResult.assessment.triage_level === 1) {
            if (predecessorLabel) {
              appendLog(
                `Previous patient (${stepResult.predecessor_ticket}) room identified: ${predecessorLabel}.`,
                "warning",
              );
            }
            appendLog(
              assignedLabel
                ? `${spec.patient_id} (${stepResult.entry.ticket_code}) assigned to ${assignedLabel}${stepResult.inherited_room ? " using emergency inheritance" : ""}.`
                : `Emergency ${spec.patient_id} (${stepResult.entry.ticket_code}) queued (no active room available).`,
              "emergency",
            );
          } else {
            const reasonSuffix = stepResult.routing_reason ? ` — ${stepResult.routing_reason}` : "";
            appendLog(
              assignedLabel
                ? `Assigned ${stepResult.entry.ticket_code} (${spec.patient_id}) to ${assignedLabel}${reasonSuffix}.`
                : stepResult.entry.status === "CANCELLED"
                  ? `${stepResult.entry.ticket_code} (${spec.patient_id}) turned away — waiting area at capacity (${stepResult.waiting_capacity} seats).`
                  : `${stepResult.entry.ticket_code} (${spec.patient_id}) seated in waiting area (${stepResult.waiting_count}/${stepResult.waiting_capacity} seats)${reasonSuffix}.`,
              assignedLabel ? "success" : "warning",
            );
          }

          await invalidateAll();
          await cancellableWait(AUTO_SIM_PACING.settleMs);
        }

        if (runTokenRef.current === token && !stoppedRef.current) {
          activeRunRef.current = null;
          persistState({ activeRun: null });
          setStatus("Simulation completed");
          setActiveStep(null);
          appendLog("Simulation completed.", "success");
          push({
            tone: "success",
            title: "Automated simulation completed",
            message: `Processed ${total} patients (${scenarioData.title ?? scenarioId}) with live room allocation.`,
          });
        }
      } catch (failure) {
        if (runTokenRef.current !== token) return;
        let msg = failure instanceof ApiError ? failure.message : "Simulation failed.";
        if (failure instanceof ApiError && failure.status === 422 && targetFloor !== null) {
          msg =
            "Floor-scoped simulation needs the restarted backend server (uvicorn). Restart uvicorn and try again.";
        } else if (failure instanceof ApiError && failure.status >= 500) {
          msg = `${msg} (HTTP ${failure.status} — restart uvicorn if running an older server.)`;
        }
        activeRunRef.current = null;
        persistState({ activeRun: null });
        setStatus("Simulation failed");
        setActiveStep(null);
        setErrorMessage(msg);
        appendLog(`Simulation failed: ${msg}`, "emergency");
        push({ tone: "error", title: "Simulation failed", message: msg });
      } finally {
        if (runTokenRef.current === token) {
          runningRef.current = false;
          setRunning(false);
        }
      }
    },
    [
      appendLog,
      canControl,
      cancellableWait,
      invalidateAll,
      persistState,
      push,
      resetting,
      selectedScenario,
    ],
  );

  // Auto-resume an in-flight simulation seamlessly after a page refresh.
  useEffect(() => {
    if (resumedRef.current || !canControl) return;
    const saved = activeRunRef.current;
    if (!saved || saved.nextStepIndex >= saved.total) return;
    resumedRef.current = true;
    const timer = window.setTimeout(() => {
      void runSimulation(saved.scenarioId, saved.floorScope, saved);
    }, 120);
    return () => {
      window.clearTimeout(timer);
      resumedRef.current = false;
    };
  }, [canControl, runSimulation]);

  const stopSimulation = useCallback(() => {
    if (!runningRef.current && !running) return;
    stoppedRef.current = true;
    runningRef.current = false;
    runTokenRef.current += 1;
    activeRunRef.current = null;
    persistState({ activeRun: null });
    cancelPendingWait();
    setRunning(false);
    setActiveStep(null);
    setStatus("Simulation stopped");
    appendLog("Simulation stopped by operator.", "warning");
  }, [appendLog, cancelPendingWait, persistState, running]);

  const resetSimulation = useCallback(async () => {
    if (resetting || !canControl) return;
    stoppedRef.current = true;
    runningRef.current = false;
    runTokenRef.current += 1;
    activeRunRef.current = null;
    cancelPendingWait();
    setRunning(false);
    setResetting(true);
    setErrorMessage(null);
    setActiveStep(null);
    try {
      const { cleared } = await api.autoSimReset();
      await invalidateAll();
      setResults([]);
      setLogs([]);
      setPatientLogs([]);
      setActiveFloorScope(null);
      setWaitingOccupancy({ count: 0, capacity: 36 });
      setRoomOccupancy({ occupied: 0, total: 0 });
      try {
        window.sessionStorage.removeItem(AUTO_SIM_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
      setStatus("Ready");
      push({
        tone: "info",
        title: "Simulation reset",
        message:
          cleared > 0
            ? `Cleared ${cleared} simulation-generated queue entries.`
            : "Simulation state cleared; real patient records preserved.",
      });
    } catch (failure) {
      const msg = failure instanceof ApiError ? failure.message : "Could not reset simulation.";
      setErrorMessage(msg);
      push({ tone: "error", title: "Reset failed", message: msg });
    } finally {
      setResetting(false);
    }
  }, [canControl, cancelPendingWait, invalidateAll, push, resetting]);

  const activeScenarioMeta = useMemo(
    () => scenarios.find((item) => item.id === selectedScenario) ?? scenarios[0],
    [scenarios, selectedScenario],
  );

  const value = useMemo<AutoSimContextValue>(
    () => ({
      canControl,
      scenarios,
      selectedScenario,
      setSelectedScenario,
      speed,
      setSpeed,
      activeScenarioMeta,
      activeStep,
      activeFloorScope,
      status,
      running,
      resetting,
      totalScheduled,
      waitingOccupancy,
      roomOccupancy,
      results,
      logs,
      patientLogs,
      errorMessage,
      runSimulation,
      stopSimulation,
      resetSimulation,
    }),
    [
      activeFloorScope,
      activeScenarioMeta,
      activeStep,
      canControl,
      errorMessage,
      logs,
      patientLogs,
      resetSimulation,
      resetting,
      results,
      runSimulation,
      running,
      scenarios,
      selectedScenario,
      setSelectedScenario,
      speed,
      status,
      stopSimulation,
      totalScheduled,
      waitingOccupancy,
      roomOccupancy,
    ],
  );

  return <AutoSimContext.Provider value={value}>{children}</AutoSimContext.Provider>;
}

const FALLBACK_CONTEXT: AutoSimContextValue = {
  canControl: false,
  scenarios: DEFAULT_AUTO_SIM_SCENARIOS,
  selectedScenario: "standard",
  setSelectedScenario: () => {},
  speed: 2,
  setSpeed: () => {},
  activeScenarioMeta: DEFAULT_AUTO_SIM_SCENARIOS[1],
  activeStep: null,
  activeFloorScope: null,
  status: "Ready",
  running: false,
  resetting: false,
  totalScheduled: 35,
  waitingOccupancy: { count: 0, capacity: 36 },
  roomOccupancy: { occupied: 0, total: 0 },
  results: [],
  logs: [],
  patientLogs: [],
  errorMessage: null,
  runSimulation: async () => {},
  stopSimulation: () => {},
  resetSimulation: async () => {},
};

export function useAutoSim(): AutoSimContextValue {
  return useContext(AutoSimContext) ?? FALLBACK_CONTEXT;
}
