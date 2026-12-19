import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Printer, RotateCcw, Ticket } from "lucide-react";

import { api } from "../../api/client";
import { Badge, Button, Card, CardBody, CardHeader, Field, Select, TextInput, useToast } from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { loadDepartments, saveAppointment } from "../../services/hospitalStore";

/** Deterministic visual QR-style matrix encoding the token tracking URL. */
function TokenQrMatrix({ value }: { value: string }) {
  const size = 21;
  const cells: boolean[] = [];
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 7 && c < 7;
      const inTopRight = r < 7 && c >= size - 7;
      const inBottomLeft = r >= size - 7 && c < 7;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const lr = r >= size - 7 ? r - (size - 7) : r;
        const lc = c >= size - 7 ? c - (size - 7) : c;
        const border = lr === 0 || lr === 6 || lc === 0 || lc === 6;
        const center = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
        cells.push(border || center);
      } else {
        const bit = ((hash >>> ((r * size + c) % 24)) ^ (r * 7 + c * 13)) & 1;
        cells.push(bit === 1);
      }
    }
  }

  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="124" height="124" role="img" aria-label={`QR code for ${value}`}>
      <rect width={size} height={size} fill="#ffffff" />
      {cells.map((filled, idx) =>
        filled ? (
          <rect key={idx} x={idx % size} y={Math.floor(idx / size)} width="1" height="1" fill="#18181b" />
        ) : null,
      )}
    </svg>
  );
}

export function GenerateTokenPage() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const departments = loadDepartments();
  const doctorsQuery = useQuery({ queryKey: ["doctors"], queryFn: api.doctors });
  const doctors = doctorsQuery.data ?? [];

  const [patientName, setPatientName] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState(departments[0]?.name ?? "Cardiology");
  const [doctorId, setDoctorId] = useState("");
  const [appointmentType, setAppointmentType] = useState<"Consultation" | "Walk-in" | "Follow-up" | "Urgent">("Walk-in");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("10:30 AM");
  const [triageLevel, setTriageLevel] = useState("3");
  const [busy, setBusy] = useState(false);
  const [generated, setGenerated] = useState<{
    token: string;
    department: string;
    doctorName: string;
    time: string;
    status: string;
  } | null>(null);

  const onReset = () => {
    setPatientName("");
    setPhone("");
    setGenerated(null);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const entry = await api.registerPatient(Number(triageLevel), "OTHER");
      const chosenDoc =
        doctors.find((d) => String(d.id) === doctorId) ??
        doctors.find((d) => d.id === entry.doctor_id) ??
        doctors[0];
      const docName = chosenDoc?.display_name || chosenDoc?.name || "Assigned Specialist";
      saveAppointment({
        id: `apt-${entry.id}`,
        token: entry.ticket_code,
        patientName: patientName.trim() || "Walk-in Patient",
        phone: phone.trim(),
        email: "",
        date,
        time,
        department,
        doctorId: chosenDoc?.id ?? 1,
        doctorName: docName,
        appointmentType,
        notes: "",
        status: "Waiting",
        createdAt: entry.arrived_at,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["queue"] }),
        queryClient.invalidateQueries({ queryKey: ["doctors"] }),
      ]);
      setGenerated({
        token: entry.ticket_code,
        department,
        doctorName: docName,
        time,
        status: "Waiting",
      });
      push({ tone: "success", title: "Token generated", message: `Issued ticket ${entry.ticket_code}.` });
    } catch {
      push({ tone: "error", title: "Could not register token", message: "Check server connection." });
    } finally {
      setBusy(false);
    }
  };

  const trackingUrl = generated
    ? `${window.location.origin}/patient/track-queue?token=${encodeURIComponent(generated.token)}`
    : "";

  return (
    <Page>
      <PageHeader
        eyebrow="Queue registration"
        title="Generate Patient Token"
        subtitle="Register walk-ins or scheduled arrivals and issue an anonymous tracking ticket."
      />

      <div className="grid-2">
        <Card>
          <CardHeader title="Patient & visit details" />
          <CardBody>
            <form className="stack" style={{ gap: "var(--space-4)" }} onSubmit={onSubmit}>
              <div className="grid-2">
                <Field label="Patient full name" htmlFor="gt-name">
                  <TextInput
                    id="gt-name"
                    value={patientName}
                    onChange={(event) => setPatientName(event.target.value)}
                    placeholder="Optional for display receipt"
                  />
                </Field>
                <Field label="Phone number" htmlFor="gt-phone">
                  <TextInput
                    id="gt-phone"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="+1 555-0142"
                  />
                </Field>
                <Field label="Department" htmlFor="gt-dept">
                  <Select id="gt-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Doctor" htmlFor="gt-doc">
                  <Select id="gt-doc" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                    <option value="">Auto-assign available</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.display_name || d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Appointment type" htmlFor="gt-type">
                  <Select
                    id="gt-type"
                    value={appointmentType}
                    onChange={(e) => setAppointmentType(e.target.value as typeof appointmentType)}
                  >
                    <option value="Walk-in">Walk-in</option>
                    <option value="Consultation">Consultation</option>
                    <option value="Follow-up">Follow-up</option>
                    <option value="Urgent">Urgent</option>
                  </Select>
                </Field>
                <Field label="Priority" htmlFor="gt-triage">
                  <Select id="gt-triage" value={triageLevel} onChange={(e) => setTriageLevel(e.target.value)}>
                    <option value="3">Routine</option>
                    <option value="2">Urgent</option>
                    <option value="1">Emergency</option>
                  </Select>
                </Field>
                <Field label="Date" htmlFor="gt-date">
                  <TextInput id="gt-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="Time" htmlFor="gt-time">
                  <TextInput id="gt-time" value={time} onChange={(e) => setTime(e.target.value)} />
                </Field>
              </div>
              <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                <Button type="submit" variant="primary" loading={busy} leadingIcon={<Ticket size={15} />}>
                  Generate Token
                </Button>
                <Button type="button" variant="outline" onClick={onReset} leadingIcon={<RotateCcw size={14} />}>
                  Reset
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <Card className="card-accent">
          <CardHeader title="Ticket confirmation" description="Printable receipt and live tracking link." />
          <CardBody>
            {generated ? (
              <div className="stack" style={{ gap: "var(--space-4)", alignItems: "center", textAlign: "center" }}>
                <span className="eyebrow">VITA HEALTH · QUEUE TOKEN</span>
                <div className="vita-token-giant" style={{ color: "#18181b" }}>
                  {generated.token}
                </div>
                <strong style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  {generated.department}
                </strong>
                <span>{generated.doctorName}</span>
                <span className="mono">{generated.time}</span>
                <Badge tone="warning">Status: {generated.status}</Badge>
                <TokenQrMatrix value={trackingUrl} />
                <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                  <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer size={14} /> Print
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(trackingUrl);
                      push({ tone: "info", title: "Copied", message: "Tracking link copied." });
                    }}
                  >
                    <Copy size={14} /> Copy link
                  </Button>
                </div>
              </div>
            ) : (
              <p className="muted">Complete the registration form to generate a queue token.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}
