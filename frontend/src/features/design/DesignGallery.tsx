import { useState } from "react";
import { Inbox, Plus, Trash2 } from "lucide-react";

import { MedicalIllustration, type IllustrationKind } from "../../components/illustrations/MedicalIllustrations";
import { PublicShell } from "../patient/PublicShell";
import { SKETCHES, SKETCH_GALLERY } from "../public/sketches";

import {
  Badge,
  Banner,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  Select,
  Skeleton,
  StatCard,
  StatusBadge,
  Switch,
  Tabs,
  TextInput,
  TriageBadge,
  useToast,
  type Column,
} from "../../design/primitives";

interface DemoRow {
  id: number;
  ticket: string;
  level: 1 | 2 | 3;
  status: "WAITING" | "CALLED" | "IN_SERVICE";
}

const DEMO_ROWS: DemoRow[] = [
  { id: 1, ticket: "E-001", level: 1, status: "WAITING" },
  { id: 2, ticket: "U-014", level: 2, status: "CALLED" },
  { id: 3, ticket: "R-103", level: 3, status: "IN_SERVICE" },
];

const ANATOMY_STUDIES: Array<{ kind: IllustrationKind; label: string }> = [
  { kind: "figure", label: "Human figure" },
  { kind: "heart", label: "Heart" },
  { kind: "brain", label: "Brain" },
  { kind: "lungs", label: "Lungs" },
  { kind: "kidney", label: "Kidneys" },
  { kind: "digestive", label: "Digestive system" },
  { kind: "eye", label: "Eye" },
  { kind: "tooth", label: "Tooth" },
  { kind: "bone", label: "Bone" },
  { kind: "stethoscope", label: "Stethoscope" },
];

export function DesignGallery() {
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [switchOn, setSwitchOn] = useState(true);
  const [tab, setTab] = useState("one");
  const { push } = useToast();

  const columns: Column<DemoRow>[] = [
    { key: "ticket", header: "Ticket", render: (row) => <span className="mono">{row.ticket}</span> },
    { key: "priority", header: "Priority", render: (row) => <TriageBadge level={row.level} /> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status} /> },
  ];

  return (
    <PublicShell>
      <div className="gallery" data-theme="admin" style={{ padding: 0 }}>
        <section className="vita-info-hero vita-info-hero--compact" aria-labelledby="gallery-title">
          <div className="vita-info-copy">
            <p className="eyebrow">Editorial design system</p>
            <h1 id="gallery-title">HQMS component gallery</h1>
            <p>
              Every primitive on the welcome page design system: serif display type, ink and paper
              tokens, peach/yellow/mint washes, charcoal bands, and Indian historical line art.
            </p>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.vaidyaProfileBust} alt="" />
          </div>
        </section>

        <Card>
          <CardHeader
            title="Indian historical human sketches"
            description="Bundled locally from doc-images/indian_historical_human_sketches across every page."
          />
          <CardBody
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
              gap: "20px",
            }}
          >
            {SKETCH_GALLERY.map((item) => (
              <figure
                key={item.src}
                className="gallery-anatomy"
                style={{ width: "100%", textAlign: "center" }}
              >
                <img
                  src={item.src}
                  alt={item.label}
                  loading="lazy"
                  style={{
                    width: "100%",
                    height: 220,
                    objectFit: "contain",
                    mixBlendMode: "multiply",
                  }}
                />
                <figcaption style={{ fontSize: "0.8rem" }}>{item.label}</figcaption>
              </figure>
            ))}
          </CardBody>
        </Card>

      <Card>
        <CardHeader
          title="Anatomical & clinical studies"
          description="Original monochrome line drawings bundled locally; no external image requests."
        />
        <CardBody className="row wrap">
          {ANATOMY_STUDIES.map((study) => (
            <figure key={study.kind} className="gallery-anatomy">
              <MedicalIllustration kind={study.kind} className="gallery-anatomy-svg" />
              <figcaption>{study.label}</figcaption>
            </figure>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Buttons" description="Variants, sizes, loading and disabled states." />
        <CardBody className="row wrap">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="primary" loading>
            Loading
          </Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
          <Button variant="primary" size="lg">
            Large
          </Button>
          <Button variant="outline" size="sm" leadingIcon={<Plus size={14} />}>
            Small
          </Button>
          <Button variant="ghost" iconOnly aria-label="Delete">
            <Trash2 size={16} />
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Badges & status" description="Triage always carries a letter and a label." />
        <CardBody className="row wrap">
          <Badge>Neutral</Badge>
          <Badge tone="accent">Accent</Badge>
          <Badge tone="success">Success</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="danger">Danger</Badge>
          <TriageBadge level={1} />
          <TriageBadge level={2} />
          <TriageBadge level={3} />
          <StatusBadge status="WAITING" />
          <StatusBadge status="CALLED" />
          <StatusBadge status="IN_SERVICE" />
          <StatusBadge status="COMPLETED" />
          <StatusBadge status="NO_SHOW" />
          <StatusBadge status="CANCELLED" />
        </CardBody>
      </Card>

      <section className="kpi-grid">
        <StatCard label="Waiting" value="12" hint="in priority order" />
        <StatCard label="In service" value="3" hint="3 doctors on duty" />
        <StatCard label="Mean wait" value="14m" hint="today" />
        <StatCard label="No-show rate" value="6.0%" hint="today" />
      </section>

      <div className="grid-2">
        <Card>
          <CardHeader title="Form controls" />
          <CardBody className="stack">
            <Field label="Email or username" htmlFor="gallery-name" hint="Helper text sits under the field.">
              <TextInput id="gallery-name" placeholder="you@hospital.example" />
            </Field>
            <Field label="Priority" htmlFor="gallery-select">
              <Select id="gallery-select" defaultValue="2">
                <option value="1">Emergency</option>
                <option value="2">Urgent</option>
                <option value="3">Routine</option>
              </Select>
            </Field>
            <Field label="With error" htmlFor="gallery-error" error="This field is required.">
              <TextInput id="gallery-error" invalid aria-describedby="gallery-error-msg" />
            </Field>
            <Switch checked={switchOn} onChange={setSwitchOn} label="Chime on new call" />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Feedback" />
          <CardBody className="stack">
            <Banner tone="info">Informational message.</Banner>
            <Banner tone="success">Saved successfully.</Banner>
            <Banner tone="warning">The oldest ticket has waited 48m.</Banner>
            <Banner tone="error">Could not reach the server.</Banner>
            <div className="row">
              <Skeleton width={140} height={16} />
              <Skeleton width={90} height={16} />
            </div>
            <div className="row wrap">
              <Button size="sm" onClick={() => push({ tone: "success", title: "Saved", message: "Settings updated." })}>
                Success toast
              </Button>
              <Button size="sm" onClick={() => push({ tone: "error", title: "Failed", message: "Doctor is busy." })}>
                Error toast
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Data table" />
        <CardBody className="stack">
          <DataTable columns={columns} rows={DEMO_ROWS} rowKey={(row) => row.id} caption="Demo queue" />
          <div className="grid-2">
            <EmptyState icon={<Inbox size={22} />} title="Nothing here yet" description="Empty state with guidance." />
            <ErrorState title="Could not load" description="Error state with retry." onRetry={() => push({ tone: "info", title: "Retry" })} />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Overlays" />
        <CardBody className="stack">
          <Tabs
            tabs={[
              { id: "one", label: "First" },
              { id: "two", label: "Second" },
            ]}
            value={tab}
            onChange={setTab}
            label="Demo tabs"
          />
          <div className="row wrap">
            <Button onClick={() => setModalOpen(true)}>Open modal</Button>
            <Button variant="danger" onClick={() => setConfirmOpen(true)}>
              Open confirm
            </Button>
          </div>
        </CardBody>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add doctor"
        description="Enter the name shown on the display."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              Save
            </Button>
          </>
        }
      >
        <Field label="Doctor name" htmlFor="gallery-doctor">
          <TextInput id="gallery-doctor" placeholder="Dr. Room 4" />
        </Field>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => setConfirmOpen(false)}
        title="Cancel this ticket?"
        description="The patient leaves the queue and cannot be restored."
        confirmLabel="Cancel ticket"
      />
      </div>
    </PublicShell>
  );
}
