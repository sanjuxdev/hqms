import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";

import { api } from "../../api/client";
import { MedicalIllustration } from "../../components/illustrations/MedicalIllustrations";
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Modal,
  Select,
  TextInput,
  useToast,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import {
  DEFAULT_DEPARTMENTS,
  loadDepartments,
  saveDepartments,
  type DepartmentItem,
} from "../../services/hospitalStore";
import { SERVICES } from "../public/servicesCatalog";
import { findFloorForDepartment, HOSPITAL_FLOORS, TOTAL_HOSPITAL_ROOMS } from "../live/hospitalFloors";

function serviceImageFor(name: string): string | undefined {
  const lower = name.toLowerCase();
  return SERVICES.find(
    (item) => lower.includes(item.title.toLowerCase()) || item.title.toLowerCase().includes(lower),
  )?.image;
}

const DEFAULT_IDS = new Set(DEFAULT_DEPARTMENTS.map((item) => item.id));

export function DepartmentsPage() {
  const { push } = useToast();
  const doctorsQuery = useQuery({ queryKey: ["doctors"], queryFn: api.doctors });
  const queueQuery = useQuery({ queryKey: ["queue"], queryFn: api.queue });

  const [departments, setDepartments] = useState<DepartmentItem[]>(() => loadDepartments());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentItem | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DepartmentItem | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avgMinutes, setAvgMinutes] = useState("10");
  const [illustration, setIllustration] = useState<DepartmentItem["illustration"]>("heart");
  const [status, setStatus] = useState<DepartmentItem["status"]>("Active");

  const doctors = doctorsQuery.data ?? [];
  const waiting = queueQuery.data ?? [];

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setAvgMinutes("10");
    setIllustration("stethoscope");
    setStatus("Active");
    setModalOpen(true);
  };

  const openEdit = (dept: DepartmentItem) => {
    setEditing(dept);
    setName(dept.name);
    setDescription(dept.description);
    setAvgMinutes(String(dept.avgConsultMinutes));
    setIllustration(dept.illustration);
    setStatus(dept.status);
    setModalOpen(true);
  };

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const nextItem: DepartmentItem = {
      id: editing?.id ?? `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`,
      name: name.trim(),
      description: description.trim() || "Specialist clinical department.",
      avgConsultMinutes: Math.max(5, Number(avgMinutes) || 10),
      illustration,
      status,
    };
    const updated = editing
      ? departments.map((item) => (item.id === editing.id ? nextItem : item))
      : [...departments, nextItem];
    setDepartments(saveDepartments(updated));
    setModalOpen(false);
    push({
      tone: "success",
      title: editing ? "Department updated" : "Department added",
      message: nextItem.name,
    });
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const updated = departments.filter((item) => item.id !== pendingDelete.id);
    setDepartments(saveDepartments(updated));
    push({ tone: "info", title: "Department removed", message: pendingDelete.name });
    setPendingDelete(null);
  };

  const activeCount = departments.filter((d) => d.status === "Active").length;

  return (
    <Page>
      <PageHeader
        eyebrow="Administration"
        title="Departments"
        subtitle={`${departments.length} clinical units · ${activeCount} active · ${HOSPITAL_FLOORS.length} floors · ${TOTAL_HOSPITAL_ROOMS} suites · ${waiting.length} waiting`}
        actions={
          <div className="row" style={{ gap: "var(--space-2)" }}>
            <Link className="btn btn-secondary" to="/live">
              View in Live 3D <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Button variant="primary" onClick={openCreate} leadingIcon={<Plus size={15} />}>
              Add Department
            </Button>
          </div>
        }
      />

      <div className="admin-dept-grid">
        {departments.map((dept) => {
          const matchedDocs = doctors.filter((d) =>
            (d.department || "").toLowerCase().includes(dept.name.toLowerCase()),
          );
          const busyDocs = matchedDocs.filter((d) => d.current_entry).length;
          const img = serviceImageFor(dept.name);
          const isCustom = !DEFAULT_IDS.has(dept.id);
          const floorSpec = findFloorForDepartment(dept.name);

          return (
            <article key={dept.id} className="admin-dept-card">
              <div className="admin-dept-media">
                {img ? (
                  <img src={img} alt="" aria-hidden="true" className="admin-dept-img" />
                ) : (
                  <MedicalIllustration kind={dept.illustration} />
                )}
                <Badge tone={dept.status === "Active" ? "success" : "warning"}>{dept.status}</Badge>
              </div>
              <h3>{dept.name}</h3>
              <p className="admin-dept-desc">{dept.description}</p>
              <dl className="detail-list" style={{ marginTop: "auto" }}>
                <dt>Location</dt>
                <dd className="mono">{floorSpec.shortLabel}</dd>
                <dt>Assigned rooms</dt>
                <dd className="mono">{matchedDocs.length}</dd>
                <dt>In consultation</dt>
                <dd className="mono">{busyDocs}</dd>
                <dt>Avg consult</dt>
                <dd className="mono">{dept.avgConsultMinutes} min</dd>
              </dl>
              <div className="admin-dept-actions">
                <div className="row" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(dept)}
                    leadingIcon={<Pencil size={13} />}
                  >
                    Edit
                  </Button>
                  {isCustom ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      aria-label={`Delete ${dept.name}`}
                      onClick={() => setPendingDelete(dept)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
                <Link className="vita-link-muted" to="/admin/queue">
                  View Queue <ArrowRight size={12} style={{ verticalAlign: "middle" }} />
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Department" : "Add Department"}
      >
        <form className="stack" style={{ gap: "var(--space-3)" }} onSubmit={onSave}>
          <Field label="Department name" htmlFor="dept-name">
            <TextInput
              id="dept-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Description" htmlFor="dept-desc">
            <TextInput
              id="dept-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <div className="grid-2">
            <Field label="Average consultation (min)" htmlFor="dept-min">
              <TextInput
                id="dept-min"
                type="number"
                min={5}
                max={90}
                value={avgMinutes}
                onChange={(e) => setAvgMinutes(e.target.value)}
              />
            </Field>
            <Field label="Status" htmlFor="dept-status">
              <Select
                id="dept-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as DepartmentItem["status"])}
              >
                <option value="Active">Active</option>
                <option value="Limited">Limited</option>
              </Select>
            </Field>
          </div>
          <Field label="Medical illustration" htmlFor="dept-icon">
            <Select
              id="dept-icon"
              value={illustration}
              onChange={(e) => setIllustration(e.target.value as DepartmentItem["illustration"])}
            >
              <option value="heart">Cardiology (Heart)</option>
              <option value="eye">Ophthalmology (Eye)</option>
              <option value="bone">Orthopedics (Bone)</option>
              <option value="stethoscope">General / Clinical</option>
              <option value="lungs">Pulmonology (Lungs)</option>
              <option value="tooth">Dentistry (Tooth)</option>
            </Select>
          </Field>
          <div className="row" style={{ justifyContent: "flex-end", gap: "var(--space-2)" }}>
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Department
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        title={`Remove ${pendingDelete?.name ?? "department"}?`}
        description="Custom department metadata will be removed from this browser."
        confirmLabel="Remove"
      />
    </Page>
  );
}
