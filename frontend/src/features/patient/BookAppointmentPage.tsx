import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Download, Search } from "lucide-react";

import { api } from "../../api/client";
import type { DoctorDirectoryRow } from "../../api/types";
import { MedicalIllustration } from "../../components/illustrations/MedicalIllustrations";
import {
  Badge,
  Button,
  Card,
  CardBody,
  Field,
  Select,
  TextInput,
} from "../../design/primitives";
import {
  generateTokenCode,
  loadDepartments,
  saveAppointment,
  type AppointmentRecord,
} from "../../services/hospitalStore";
import { SPECIALISTS, type SpecialistProfile } from "../public/doctorTitles";
import { SERVICES } from "../public/servicesCatalog";
import { SKETCHES } from "../public/sketches";
import { PublicShell } from "./PublicShell";

const TIME_SLOTS = [
  "09:00 AM",
  "09:30 AM",
  "10:30 AM",
  "11:15 AM",
  "01:30 PM",
  "02:45 PM",
  "04:00 PM",
];

/** Map each booking department to matching specialist titles in the 124-doctor roster. */
const DEPARTMENT_TITLE_MATCHERS: Record<string, string[]> = {
  cardiology: ["cardiologist", "cardiothoracic", "electrophysiologist", "vascular"],
  ophthalmology: ["ophthalmologist"],
  orthopedics: ["orthopedic", "physiatrist"],
  "general medicine": ["general physician", "family medicine", "hospitalist", "geriatrician"],
  pulmonology: ["pulmonologist", "sleep medicine"],
  "emergency medicine": ["emergency medicine", "intensivist", "anesthesiologist"],
  "dressing & procedures": ["general surgeon", "plastic & reconstructive", "colorectal"],
  "vaccination & preventive": ["family medicine", "allergist", "infectious disease", "pediatrician"],
  dentistry: ["oral & maxillofacial"],
};

function specialistPortrait(doc: SpecialistProfile): string {
  return doc.image?.replace("/images/doctors/", "/images/specialists/") ?? "";
}

function serviceImageFor(name: string): string | undefined {
  const lower = name.toLowerCase();
  return SERVICES.find(
    (s) => lower.includes(s.title.toLowerCase()) || s.title.toLowerCase().includes(lower),
  )?.image;
}

interface BookingDoctor {
  id: number;
  name: string;
  title: string;
  department: string;
  image: string;
  experienceYears: number;
  bio: string;
  isActive: boolean;
  isBusy: boolean;
}

const ROSTER_DOCTORS: BookingDoctor[] = SPECIALISTS.map((doc, idx) => ({
  id: idx + 1,
  name: doc.name,
  title: doc.title,
  department: doc.category,
  image: specialistPortrait(doc),
  experienceYears: doc.years,
  bio: doc.description,
  isActive: true,
  isBusy: false,
}));

function matchesDepartment(doc: BookingDoctor, department: string): boolean {
  const key = department.trim().toLowerCase();
  const titleLower = doc.title.toLowerCase();
  const deptLower = doc.department.toLowerCase();
  const keywords = DEPARTMENT_TITLE_MATCHERS[key];
  if (keywords && keywords.some((kw) => titleLower.includes(kw))) return true;
  return deptLower.includes(key) || titleLower.includes(key);
}

export function BookAppointmentPage() {
  const [searchParams] = useSearchParams();
  const initialType = searchParams.get("type") === "Walk-in" ? "Walk-in" : "Consultation";

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [departments] = useState(() => loadDepartments());
  const [liveStatusByName, setLiveStatusByName] = useState<
    Record<string, { isActive: boolean; isBusy: boolean; id: number }>
  >({});
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [department, setDepartment] = useState(departments[0]?.name ?? "Cardiology");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [showAllDoctors, setShowAllDoctors] = useState(false);
  const [selectedDoctor, setSelectedDoctor] = useState<BookingDoctor | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("10:30 AM");
  const [patientName, setPatientName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [appointmentType, setAppointmentType] =
    useState<AppointmentRecord["appointmentType"]>(initialType);
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState<AppointmentRecord | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingDoctors(true);
    api
      .doctorDirectory()
      .then((items: DoctorDirectoryRow[]) => {
        if (!active || !Array.isArray(items)) return;
        const map: Record<string, { isActive: boolean; isBusy: boolean; id: number }> = {};
        for (const item of items) {
          map[item.display_name.toLowerCase()] = {
            id: item.id,
            isActive: item.is_active,
            isBusy: item.is_busy,
          };
        }
        setLiveStatusByName(map);
      })
      .catch(() => {
        // Keep full roster available offline.
      })
      .finally(() => {
        if (active) setLoadingDoctors(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allDoctors = useMemo<BookingDoctor[]>(() => {
    return ROSTER_DOCTORS.map((doc) => {
      const live = liveStatusByName[doc.name.toLowerCase()];
      if (!live) return doc;
      return {
        ...doc,
        id: live.id,
        isActive: live.isActive,
        isBusy: live.isBusy,
      };
    });
  }, [liveStatusByName]);

  const departmentDoctors = useMemo(() => {
    const matched = allDoctors.filter((doc) => matchesDepartment(doc, department));
    return matched.length > 0 ? matched : allDoctors;
  }, [allDoctors, department]);

  const visibleDoctors = useMemo(() => {
    const base = showAllDoctors ? allDoctors : departmentDoctors;
    const query = doctorSearch.trim().toLowerCase();
    if (!query) return base;
    return base.filter(
      (doc) =>
        doc.name.toLowerCase().includes(query) ||
        doc.title.toLowerCase().includes(query) ||
        doc.department.toLowerCase().includes(query),
    );
  }, [allDoctors, departmentDoctors, doctorSearch, showAllDoctors]);

  useEffect(() => {
    if (visibleDoctors.length === 0) return;
    if (!selectedDoctor || !visibleDoctors.some((d) => d.id === selectedDoctor.id && d.name === selectedDoctor.name)) {
      setSelectedDoctor(visibleDoctors[0]);
    }
  }, [selectedDoctor, visibleDoctors]);

  const confirmBooking = (event: FormEvent) => {
    event.preventDefault();
    const doc = selectedDoctor ?? departmentDoctors[0] ?? allDoctors[0];
    const token = generateTokenCode(department);
    const record: AppointmentRecord = {
      id: `apt-${Date.now()}`,
      token,
      patientName: patientName.trim() || "Patient",
      phone: phone.trim(),
      email: email.trim(),
      date,
      time,
      department,
      doctorId: doc?.id ?? 1,
      doctorName: doc?.name ?? "Dr. Elena Vance",
      appointmentType,
      notes: notes.trim(),
      status: "Waiting",
      createdAt: new Date().toISOString(),
    };
    saveAppointment(record);
    setConfirmed(record);
    setStep(5);
  };

  return (
    <PublicShell>
      <div className="vita-patient-page vita-booking-page">
        <section
          className="vita-info-hero vita-info-hero--compact"
          aria-labelledby="book-appointment-title"
        >
          <div className="vita-info-copy">
            <p className="eyebrow">Step {String(step).padStart(2, "0")} of 05</p>
            <h1 id="book-appointment-title">Book Appointment</h1>
            <p>Choose your department, specialist, and preferred arrival window.</p>
            <div className="row wrap" style={{ gap: "var(--space-2)" }}>
              <Link className="btn btn-outline btn-sm" to="/patient/dashboard">
                <ArrowLeft size={14} aria-hidden="true" /> Patient Dashboard
              </Link>
              <Link className="btn btn-ghost btn-sm" to="/patient/track-queue">
                Track Queue
              </Link>
            </div>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.nadiPariksha} alt="" />
          </div>
        </section>

        <div
          className="vita-step-bar"
          role="progressbar"
          aria-valuenow={step}
          aria-valuemin={1}
          aria-valuemax={5}
        >
          {[
            "01 Department",
            "02 Specialist",
            "03 Date & Time",
            "04 Details",
            "05 Confirmation",
          ].map((label, idx) => (
            <button
              key={label}
              type="button"
              disabled={step === 5 || idx + 1 > step}
              onClick={() => {
                if (step !== 5 && idx + 1 < step) setStep((idx + 1) as 1 | 2 | 3 | 4);
              }}
              className={`vita-step-pill ${step === idx + 1 ? "is-active" : step > idx + 1 ? "is-done" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>

        {step === 1 ? (
          <section className="stack" style={{ gap: "var(--space-5)" }}>
            <div className="row-between wrap" style={{ gap: "var(--space-3)" }}>
              <h2 className="vita-serif" style={{ fontSize: "clamp(1.6rem, 2.5vw, 2.1rem)", margin: 0 }}>
                Step 01 — Choose Department
              </h2>
              <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                Selected: <strong style={{ color: "#18181b" }}>{department}</strong>
              </span>
            </div>
            <div className="vita-booking-dept-grid">
              {departments.map((dept) => {
                const img = serviceImageFor(dept.name);
                const selected = department === dept.name;
                return (
                  <button
                    key={dept.id}
                    type="button"
                    aria-pressed={selected}
                    className={`vita-booking-dept-card ${selected ? "is-selected" : ""}`}
                    onClick={() => {
                      setDepartment(dept.name);
                      setShowAllDoctors(false);
                      setDoctorSearch("");
                    }}
                  >
                    <div className="vita-booking-dept-media" aria-hidden="true">
                      {img ? (
                        <img src={img} alt="" className="vita-booking-dept-img" />
                      ) : (
                        <MedicalIllustration kind={dept.illustration} />
                      )}
                      {selected ? <Badge tone="accent">Selected</Badge> : null}
                    </div>
                    <h3>{dept.name}</h3>
                    <p>{dept.description}</p>
                    <span className="muted mono" style={{ fontSize: "var(--text-xs)", marginTop: "auto" }}>
                      Est. {dept.avgConsultMinutes} min / consult
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="vita-booking-aside-banner" aria-hidden="true">
              <img src={SKETCHES.botanicalGathering} alt="" />
              <div>
                <strong>Guided triage &amp; calm arrivals</strong>
                <span>
                  Every booking receives a privacy-safe token you can monitor live from any device.
                </span>
              </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button variant="primary" onClick={() => setStep(2)}>
                Continue to Specialist <ArrowRight size={15} />
              </Button>
            </div>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="stack" style={{ gap: "var(--space-5)" }}>
            <div className="row-between wrap" style={{ gap: "var(--space-3)" }}>
              <div className="stack" style={{ gap: 4 }}>
                <h2 className="vita-serif" style={{ fontSize: "clamp(1.6rem, 2.5vw, 2.1rem)", margin: 0 }}>
                  Step 02 — Select Doctor ({showAllDoctors ? "All departments" : department})
                </h2>
                <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                  {visibleDoctors.length} {visibleDoctors.length === 1 ? "specialist" : "specialists"} available
                  {selectedDoctor ? (
                    <>
                      {" "}· Selected: <strong style={{ color: "#18181b" }}>{selectedDoctor.name}</strong>
                    </>
                  ) : null}
                </span>
              </div>
              <div className="row wrap" style={{ gap: 10 }}>
                <div className="vita-directory-search" style={{ minWidth: 240 }}>
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="search"
                    value={doctorSearch}
                    onChange={(event) => setDoctorSearch(event.target.value)}
                    placeholder="Search doctor or specialty…"
                    aria-label="Search doctors"
                  />
                </div>
                <button
                  type="button"
                  className={`vita-filter-pill ${showAllDoctors ? "is-active" : ""}`}
                  onClick={() => setShowAllDoctors((prev) => !prev)}
                >
                  {showAllDoctors ? `Filter to ${department}` : "Show all specialists"}
                </button>
              </div>
            </div>

            {loadingDoctors ? (
              <p className="muted" role="status">
                Checking live room availability…
              </p>
            ) : null}

            {visibleDoctors.length === 0 ? (
              <p className="vita-home-directory-message" role="status">
                No doctors match “{doctorSearch}”. Try clearing your search or showing all specialists.
              </p>
            ) : (
              <div className="vita-booking-doctor-grid">
                {visibleDoctors.map((doc) => {
                  const selected =
                    selectedDoctor?.id === doc.id && selectedDoctor?.name === doc.name;
                  return (
                    <button
                      key={`${doc.id}-${doc.name}`}
                      type="button"
                      aria-pressed={selected}
                      className={`vita-booking-doctor-card ${selected ? "is-selected" : ""}`}
                      onClick={() => setSelectedDoctor(doc)}
                    >
                      <div className="vita-booking-doctor-photo">
                        <img src={doc.image} alt="" loading="lazy" />
                        <Badge
                          tone={
                            selected
                              ? "accent"
                              : !doc.isActive
                                ? "neutral"
                                : doc.isBusy
                                  ? "warning"
                                  : "success"
                          }
                        >
                          {selected
                            ? "Selected"
                            : !doc.isActive
                              ? "Off duty"
                              : doc.isBusy
                                ? "In consult"
                                : "Available"}
                        </Badge>
                      </div>
                      <div className="vita-booking-doctor-body">
                        <span className="vita-doctor-dept">{doc.department}</span>
                        <h3>{doc.name}</h3>
                        <p className="vita-doctor-role">{doc.title}</p>
                        <p className="vita-booking-doctor-bio">{doc.bio}</p>
                        <span className="muted mono" style={{ fontSize: "var(--text-xs)", marginTop: "auto" }}>
                          {doc.experienceYears} yrs experience
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="row-between wrap" style={{ gap: "var(--space-3)" }}>
              <Button variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft size={15} /> Back
              </Button>
              <Button variant="primary" disabled={!selectedDoctor} onClick={() => setStep(3)}>
                Continue to Date &amp; Time <ArrowRight size={15} />
              </Button>
            </div>
          </section>
        ) : null}

        {step === 3 ? (
          <Card>
            <CardBody className="stack" style={{ gap: "var(--space-5)" }}>
              <h2 className="vita-serif" style={{ fontSize: "clamp(1.6rem, 2.5vw, 2.1rem)", margin: 0 }}>
                Step 03 — Select Date and Time
              </h2>
              <div className="grid-2 vita-booking-grid-2">
                <Field label="Preferred date" htmlFor="book-date">
                  <TextInput
                    id="book-date"
                    type="date"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                </Field>
                <div className="stack" style={{ gap: "var(--space-2)" }}>
                  <span className="field-label">Available slots</span>
                  <div className="vita-filter-pills">
                    {TIME_SLOTS.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        aria-pressed={time === slot}
                        className={`vita-filter-pill ${time === slot ? "is-active" : ""}`}
                        onClick={() => setTime(slot)}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="vita-booking-aside-banner" aria-hidden="true">
                <img src={SKETCHES.herbalDecoction} alt="" />
                <div>
                  <strong>
                    {department} · {selectedDoctor?.name ?? "Assigned Specialist"}
                  </strong>
                  <span>
                    Selected slot: {date} at {time}
                  </span>
                </div>
              </div>
              <div className="row-between wrap" style={{ gap: "var(--space-3)" }}>
                <Button variant="outline" onClick={() => setStep(2)}>
                  <ArrowLeft size={15} /> Back
                </Button>
                <Button variant="primary" onClick={() => setStep(4)}>
                  Continue to Details <ArrowRight size={15} />
                </Button>
              </div>
            </CardBody>
          </Card>
        ) : null}

        {step === 4 ? (
          <Card>
            <CardBody>
              <form className="stack" style={{ gap: "var(--space-4)" }} onSubmit={confirmBooking}>
                <h2 className="vita-serif" style={{ fontSize: "clamp(1.6rem, 2.5vw, 2.1rem)", margin: 0 }}>
                  Step 04 — Patient Information
                </h2>
                <div className="grid-2 vita-booking-grid-2">
                  <Field label="Patient full name" htmlFor="book-name">
                    <TextInput
                      id="book-name"
                      required
                      value={patientName}
                      onChange={(event) => setPatientName(event.target.value)}
                      placeholder="Alex Morgan"
                    />
                  </Field>
                  <Field label="Phone number" htmlFor="book-phone">
                    <TextInput
                      id="book-phone"
                      required
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+1 555-0142"
                    />
                  </Field>
                  <Field label="Email" htmlFor="book-email">
                    <TextInput
                      id="book-email"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="alex@example.com"
                    />
                  </Field>
                  <Field label="Appointment type" htmlFor="book-type">
                    <Select
                      id="book-type"
                      value={appointmentType}
                      onChange={(event) =>
                        setAppointmentType(event.target.value as AppointmentRecord["appointmentType"])
                      }
                    >
                      <option value="Consultation">Consultation</option>
                      <option value="Follow-up">Follow-up</option>
                      <option value="Walk-in">Walk-in</option>
                      <option value="Urgent">Urgent</option>
                    </Select>
                  </Field>
                </div>
                <Field label="Optional notes" htmlFor="book-notes">
                  <TextInput
                    id="book-notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Symptoms or special assistance needed"
                  />
                </Field>
                <div className="row-between wrap" style={{ gap: "var(--space-3)" }}>
                  <Button type="button" variant="outline" onClick={() => setStep(3)}>
                    <ArrowLeft size={15} /> Back
                  </Button>
                  <Button type="submit" variant="primary">
                    Confirm &amp; Generate Token <ArrowRight size={15} />
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>
        ) : null}

        {step === 5 && confirmed ? (
          <Card className="vita-booking-confirm-card">
            <CardBody className="vita-booking-confirm-body">
              <div className="stack" style={{ gap: "var(--space-4)", alignItems: "flex-start" }}>
                <div className="row" style={{ gap: 10 }}>
                  <CheckCircle2 size={28} aria-hidden="true" style={{ color: "#0a6b3d" }} />
                  <span className="eyebrow">Your appointment is confirmed</span>
                </div>
                <div className="vita-token-giant" style={{ color: "#18181b" }}>
                  TOKEN: {confirmed.token}
                </div>
                <div className="stack" style={{ gap: 4 }}>
                  <strong style={{ fontSize: "var(--text-lg)" }}>{confirmed.doctorName}</strong>
                  <span>
                    {confirmed.department} · {confirmed.appointmentType}
                  </span>
                  <span className="mono">
                    {confirmed.date} · {confirmed.time}
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: "var(--text-sm)" }}>
                  Please arrive 10 minutes before your scheduled time.
                </p>
                <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                  <Link
                    className="btn btn-primary"
                    to={`/patient/track-queue?token=${encodeURIComponent(confirmed.token)}`}
                  >
                    View Queue Status
                  </Link>
                  <Button type="button" variant="outline" onClick={() => window.print()}>
                    <Download size={14} aria-hidden="true" /> Print Confirmation
                  </Button>
                  <Link className="btn btn-ghost" to="/patient/dashboard">
                    Return to Dashboard
                  </Link>
                </div>
              </div>
              <img
                src={SKETCHES.womanWithLotus}
                alt=""
                aria-hidden="true"
                className="vita-booking-confirm-sketch"
              />
            </CardBody>
          </Card>
        ) : null}
      </div>
    </PublicShell>
  );
}
