import { Boxes, Play, RotateCcw, Square } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge, Button, Card, CardBody, CardHeader, Select } from "../../design/primitives";
import { useAutoSim, type AutoSimSpeed } from "../simulation/AutoSimProvider";

const SPEED_OPTIONS: AutoSimSpeed[] = [1, 2, 4];

export function AutomatedSimulationCard() {
  const {
    scenarios,
    selectedScenario,
    setSelectedScenario,
    speed,
    setSpeed,
    activeScenarioMeta,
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

  const arrivedCount = results.length;
  const assessedCount = results.filter((r) => r.assessment.assessment_status === "Completed").length;
  const assignedCount = results.filter((r) => r.assigned_room !== null).length;
  const waitingCount = results.filter(
    (r) => r.assigned_room === null && r.entry.status === "WAITING",
  ).length;
  const turnedAwayCount = results.filter((r) => r.entry.status === "CANCELLED").length;
  const emergencyCount = results.filter((r) => r.assessment.triage_level === 1).length;
  const criticalCount = results.filter(
    (r) => r.assessment.condition.toLowerCase() === "critical",
  ).length;
  const remainingCount = Math.max(0, totalScheduled - arrivedCount);

  const statusTone =
    status === "Simulation completed"
      ? "success"
      : status === "Simulation failed"
        ? "danger"
        : running
          ? "accent"
          : "neutral";

  return (
    <Card className="card-accent">
      <CardHeader
        title="Automated patient simulation"
        description="Generates synthetic arrivals, assesses conditions, and allocates rooms in real time with emergency room inheritance."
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
      <CardBody className="stack">
        <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
          <div style={{ minWidth: 220 }}>
            <Select
              aria-label="Simulation scenario"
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
            disabled={running || resetting}
            onClick={() => void runSimulation()}
          >
            <Play size={15} aria-hidden="true" />
            {running ? "Simulation running…" : "Run Automated Simulation"}
          </Button>
          <Button
            variant="secondary"
            disabled={!running}
            onClick={stopSimulation}
          >
            <Square size={14} aria-hidden="true" /> Stop Simulation
          </Button>
          <Button
            variant="ghost"
            disabled={resetting}
            onClick={() => void resetSimulation()}
          >
            <RotateCcw size={14} aria-hidden="true" /> Reset Simulation
          </Button>
          <span className="grow" />
          <Link className="btn btn-secondary btn-sm" to="/live">
            <Boxes size={14} aria-hidden="true" /> Watch in Live 3D
          </Link>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: "var(--text-xs)" }}>
          <strong>{activeScenarioMeta.title}:</strong> {activeScenarioMeta.description}
        </p>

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
            <span className="mono">
              {activeStep.phase === "allocated" && activeStep.assignedRoom
                ? `${activeStep.ticketCode} → ${activeStep.assignedRoom}`
                : activeStep.phase}
            </span>
          </div>
        ) : null}

        {errorMessage ? (
          <p className="field-error" role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div
          className="row wrap"
          style={{
            gap: "var(--space-4)",
            padding: "var(--space-3)",
            borderRadius: "var(--radius-md)",
            background: "var(--surface-2)",
            fontSize: "var(--text-xs)",
          }}
        >
          <span>
            Scheduled: <strong className="mono">{totalScheduled}</strong>
          </span>
          <span>
            Arrived: <strong className="mono">{arrivedCount}</strong>
          </span>
          <span>
            Assessed: <strong className="mono">{assessedCount}</strong>
          </span>
          <span>
            Assigned: <strong className="mono">{assignedCount}</strong>
          </span>
          <span>
            Waiting area:{" "}
            <strong className="mono">
              {waitingOccupancy.count}/{waitingOccupancy.capacity}
            </strong>
          </span>
          {turnedAwayCount > 0 ? (
            <span>
              Turned away: <strong className="mono">{turnedAwayCount}</strong>
            </span>
          ) : null}
          <span>
            Emergencies: <strong className="mono">{emergencyCount}</strong>
          </span>
          <span>
            Critical: <strong className="mono">{criticalCount}</strong>
          </span>
          <span>
            Occupied rooms:{" "}
            <strong className="mono">
              {roomOccupancy.total > 0
                ? `${roomOccupancy.occupied}/${roomOccupancy.total}`
                : roomOccupancy.occupied}
            </strong>
          </span>
          <span>
            Remaining: <strong className="mono">{remainingCount}</strong>
          </span>
        </div>

        {status === "Simulation completed" && results.length > 0 ? (
          <div
            style={{
              padding: "var(--space-3)",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border)",
              fontSize: "var(--text-sm)",
            }}
          >
            <strong>Simulation summary:</strong> {arrivedCount} patients processed — {assignedCount}{" "}
            assigned to rooms, {waitingCount} waiting
            {turnedAwayCount > 0 ? `, ${turnedAwayCount} turned away` : ""}, {emergencyCount}{" "}
            emergency cases (
            {results.filter((r) => r.inherited_room).length} inherited previous patient&apos;s room).
          </div>
        ) : null}

        {logs.length > 0 ? (
          <div
            aria-label="Live simulation activity"
            style={{
              maxHeight: 220,
              overflowY: "auto",
              padding: "var(--space-3)",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border)",
              background: "var(--surface-1)",
              fontFamily: "var(--font-mono)",
              fontSize: "var(--text-xs)",
              display: "grid",
              gap: "var(--space-1)",
            }}
          >
            {logs.map((item) => (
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
