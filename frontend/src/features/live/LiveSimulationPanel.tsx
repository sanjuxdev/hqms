import { Play, RotateCcw, Square } from "lucide-react";

import { Badge, Button, Card, CardBody, CardHeader, Select } from "../../design/primitives";
import { useAutoSim, type AutoSimSpeed } from "../simulation/AutoSimProvider";

const SPEED_OPTIONS: AutoSimSpeed[] = [1, 2, 4];

/**
 * Compact auto-simulation console for the Live 3D page. Reuses the global
 * AutoSimProvider state so the queue, room lights, and statistics update as
 * synthetic patients arrive. Hidden for roles without `queue:register`.
 */
export function LiveSimulationPanel({
  liveWaitingCount = 0,
  liveOccupiedRooms = 0,
  liveTotalRooms = 0,
}: {
  liveWaitingCount?: number;
  liveOccupiedRooms?: number;
  liveTotalRooms?: number;
}) {
  const {
    canControl,
    scenarios,
    selectedScenario,
    setSelectedScenario,
    speed,
    setSpeed,
    activeStep,
    status,
    running,
    resetting,
    totalScheduled,
    waitingOccupancy,
    roomOccupancy,
    results,
    logs,
    errorMessage,
    runSimulation,
    stopSimulation,
    resetSimulation,
  } = useAutoSim();

  if (!canControl) return null;

  const arrivedCount = results.length;
  const emergencyCount = results.filter((r) => r.assessment.triage_level === 1).length;
  const progressPercent =
    totalScheduled > 0 ? Math.min(100, Math.round((arrivedCount / totalScheduled) * 100)) : 0;

  // Before the first simulation step completes, reflect real server occupancy.
  const shownWaiting = arrivedCount > 0 || running ? waitingOccupancy.count : liveWaitingCount;
  const shownOccupied = arrivedCount > 0 || running ? roomOccupancy.occupied : liveOccupiedRooms;
  const shownTotalRooms =
    (arrivedCount > 0 || running ? roomOccupancy.total : liveTotalRooms) || liveTotalRooms;

  const statusTone =
    status === "Simulation completed"
      ? "success"
      : status === "Simulation failed"
        ? "danger"
        : running
          ? "accent"
          : "neutral";

  const phaseLabel =
    activeStep?.phase === "arriving"
      ? "Arriving"
      : activeStep?.phase === "assessing"
        ? "Assessing"
        : activeStep?.phase === "allocating"
          ? "Allocating room"
          : activeStep?.phase === "allocated"
            ? activeStep.assignedRoom
              ? `${activeStep.ticketCode} → ${activeStep.assignedRoom}${activeStep.inheritedRoom ? " (inherited)" : ""}`
              : `${activeStep.ticketCode} seated`
            : null;

  return (
    <Card>
      <CardHeader
        title="Auto simulation"
        description="Streams synthetic patients onto the live clinic floor. Simulated tickets stay flagged for statistics."
        action={
          <div className="row" style={{ gap: "var(--space-2)", alignItems: "center" }}>
            <div className="segmented sim-speed-group" role="group" aria-label="Simulation speed">
              {SPEED_OPTIONS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={speed === value}
                  onClick={() => setSpeed(value)}
                >
                  {value}×
                </button>
              ))}
            </div>
            <Badge tone={statusTone}>{status}</Badge>
          </div>
        }
      />
      <CardBody className="stack" style={{ gap: "var(--space-3)" }}>
        <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
          <div style={{ minWidth: 196 }}>
            <Select
              aria-label="Live simulation scenario"
              value={selectedScenario}
              disabled={running || resetting}
              onChange={(event) => setSelectedScenario(event.target.value)}
            >
              {scenarios.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} ({item.total_patients} patients)
                </option>
              ))}
            </Select>
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={running || resetting}
            onClick={() => void runSimulation()}
          >
            <Play size={14} aria-hidden="true" />
            {running ? "Running…" : "Run simulation"}
          </Button>
          <Button variant="secondary" size="sm" disabled={!running} onClick={stopSimulation}>
            <Square size={13} aria-hidden="true" /> Stop
          </Button>
          <Button variant="ghost" size="sm" disabled={resetting} onClick={() => void resetSimulation()}>
            <RotateCcw size={13} aria-hidden="true" /> Reset
          </Button>
          <span className="grow" />
          <div
            className="row wrap"
            style={{ gap: "var(--space-4)", fontSize: "var(--text-xs)" }}
          >
            <span>
              Arrived <strong className="mono">{arrivedCount}/{totalScheduled}</strong>
            </span>
            <span>
              Waiting <strong className="mono">{shownWaiting}/{waitingOccupancy.capacity}</strong>
            </span>
            <span>
              Rooms{" "}
              <strong className="mono">
                {shownTotalRooms > 0 ? `${shownOccupied}/${shownTotalRooms}` : shownOccupied}
              </strong>
            </span>
            <span>
              Emergencies <strong className="mono">{emergencyCount}</strong>
            </span>
          </div>
        </div>

        <div aria-label="Simulation progress" className="stack" style={{ gap: 6 }}>
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Simulation arrival progress"
            style={{
              height: 6,
              borderRadius: 999,
              background: "var(--surface-2)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${progressPercent}%`,
                height: "100%",
                background: activeStep?.triageLevel === 1 ? "#ef4444" : "#18181b",
                transition: "width 240ms ease, background-color 200ms ease",
              }}
            />
          </div>
          {activeStep ? (
            <div
              className={`sim-active-step${activeStep.triageLevel === 1 ? " is-emergency" : ""}`}
              role="status"
              aria-live="polite"
            >
              <span className="mono" style={{ fontWeight: 700 }}>
                {activeStep.patientId}
              </span>
              <Badge tone={activeStep.triageLevel === 1 ? "danger" : activeStep.triageLevel === 2 ? "warning" : "success"}>
                {activeStep.priority}
              </Badge>
              <span>{activeStep.symptom}</span>
              <span className="grow" />
              <span className="mono">{phaseLabel}</span>
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <p className="field-error" role="alert">
            {errorMessage}
          </p>
        ) : null}

        {logs.length > 0 ? (
          <div
            aria-label="Live simulation activity"
            style={{
              maxHeight: 88,
              overflowY: "auto",
              padding: "var(--space-2) var(--space-3)",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border)",
              background: "var(--surface-1)",
              fontFamily: "var(--font-mono)",
              fontSize: "0.7rem",
              display: "grid",
              gap: 3,
            }}
          >
            {logs.slice(0, 20).map((item) => (
              <div
                key={item.id}
                style={{
                  color:
                    item.tone === "emergency"
                      ? "var(--danger)"
                      : item.tone === "success"
                        ? "var(--success)"
                        : item.tone === "warning"
                          ? "var(--warning)"
                          : "var(--ink-2)",
                }}
              >
                <span className="muted">{item.time}</span> — {item.text}
              </div>
            ))}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}