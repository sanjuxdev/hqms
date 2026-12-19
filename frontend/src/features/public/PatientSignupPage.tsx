import { useState, type FormEvent } from "react";

import { Button, Field, Select } from "../../design/primitives";
import { PublicShell } from "../patient/PublicShell";
import { SKETCHES } from "./sketches";
import "./PublicInfoPages.css";

const DEPARTMENTS = [
  "Cardiology Services",
  "Ophthalmology",
  "Pulmonology",
  "Dentistry",
];

export function PatientSignupPage() {
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [visitType, setVisitType] = useState("Walk-in");
  const [confirmed, setConfirmed] = useState("");

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setConfirmed(`Your demo ticket ${department[0]}-${104 + department.length} is ready. No personal details were stored.`);
  };

  return (
    <div className="vita-home vita-info-page">
      <PublicShell>
        <section className="vita-info-hero" aria-labelledby="signup-page-title">
          <div className="vita-info-copy">
            <p className="vita-home-eyebrow">New patient access</p>
            <h1 id="signup-page-title">Create your account</h1>
            <p>
              Start with an anonymous visit ticket. We never ask for names, phone numbers or IDs —
              only a department and how you plan to visit.
            </p>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.womanWithLotus} alt="" />
          </div>
        </section>

        <section className="vita-info-form-wrap" aria-label="Patient account form">
          <form className="vita-info-form" onSubmit={onSubmit}>
            <Field label="Preferred department" htmlFor="signup-department">
              <Select
                id="signup-department"
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
              >
                {DEPARTMENTS.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </Select>
            </Field>
            <Field label="Visit type" htmlFor="signup-visit-type">
              <Select
                id="signup-visit-type"
                value={visitType}
                onChange={(event) => setVisitType(event.target.value)}
              >
                <option>Walk-in</option>
                <option>Scheduled visit</option>
                <option>Follow-up</option>
              </Select>
            </Field>
            <Button type="submit" variant="primary" block>
              Create account
            </Button>
            {confirmed ? (
              <p className="vita-info-confirmation" role="status">
                {confirmed}
              </p>
            ) : null}
          </form>
        </section>

        <div className="vita-booking-aside-banner" aria-hidden="true">
          <img src={SKETCHES.familyWellness} alt="" />
          <div>
            <strong>Anonymous, calm, and ready for every visit</strong>
            <span>No personal identifiers are stored when issuing a demo queue ticket.</span>
          </div>
        </div>
      </PublicShell>
    </div>
  );
}
