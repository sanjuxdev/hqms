import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut, Pencil, Search, UserPlus, Users } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { UserRow } from "../../api/types";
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
  Pagination,
  ProfileAvatar,
  Select,
  Skeleton,
  Switch,
  TextInput,
  useToast,
  type Column,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { ROLE_LABEL, type Role } from "../../lib/permissions";
import { formatDateTime } from "../../lib/format";

const PAGE_SIZE = 25;
const ROLES: Role[] = ["ADMIN", "RECEPTIONIST", "DOCTOR", "VIEWER"];

function messageOf(failure: unknown, fallback: string): string {
  return failure instanceof ApiError ? failure.message : fallback;
}

interface CreateForm {
  username: string;
  email: string;
  role: Role;
  doctor_id: string;
  password: string;
}

const EMPTY_CREATE: CreateForm = {
  username: "",
  email: "",
  role: "RECEPTIONIST",
  doctor_id: "",
  password: "",
};

export function UsersPage() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateForm>(EMPTY_CREATE);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [editRole, setEditRole] = useState<Role>("VIEWER");
  const [editEmail, setEditEmail] = useState("");
  const [editDoctorId, setEditDoctorId] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [pendingForceLogout, setPendingForceLogout] = useState<UserRow | null>(null);
  const [pendingReset, setPendingReset] = useState<UserRow | null>(null);
  const [busy, setBusy] = useState(false);

  const offset = (page - 1) * PAGE_SIZE;
  const query = useMemo(() => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (roleFilter) params.set("role", roleFilter);
    if (activeFilter) params.set("is_active", activeFilter);
    if (search.trim()) params.set("search", search.trim());
    return `?${params.toString()}`;
  }, [offset, roleFilter, activeFilter, search]);

  const usersQuery = useQuery({
    queryKey: ["users", query],
    queryFn: () => api.users(query),
  });
  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
  });

  const refreshUsers = () =>
    queryClient.invalidateQueries({ queryKey: ["users"] });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const submitCreate = () =>
    run(async () => {
      setFormError(null);
      if (createForm.username.trim().length < 3) {
        setFormError("Username must be at least 3 characters.");
        return;
      }
      if (createForm.password && createForm.password.length < 8) {
        setFormError("Password must be at least 8 characters, or leave it blank for a one-time password.");
        return;
      }
      try {
        const result = await api.createUser({
          username: createForm.username.trim(),
          email: createForm.email.trim() || null,
          role: createForm.role,
          doctor_id:
            createForm.role === "DOCTOR" && createForm.doctor_id
              ? Number(createForm.doctor_id)
              : null,
          password: createForm.password || undefined,
        });
        await refreshUsers();
        setCreateOpen(false);
        setCreateForm(EMPTY_CREATE);
        if (result.temp_password) {
          setTempPassword(result.temp_password);
        } else {
          push({
            tone: "success",
            title: "User created",
            message: `${createForm.username.trim()} can sign in with the chosen password.`,
          });
        }
      } catch (failure) {
        setFormError(messageOf(failure, "Could not create the user."));
      }
    });

  const openEdit = (user: UserRow) => {
    setFormError(null);
    setEditRole(user.role);
    setEditEmail(user.email ?? "");
    setEditDoctorId(user.doctor_id ? String(user.doctor_id) : "");
    setEditActive(user.is_active);
    setEditing(user);
  };

  const submitEdit = () =>
    run(async () => {
      if (!editing) return;
      setFormError(null);
      try {
        const saved = await api.updateUser(editing.id, {
          role: editRole,
          email: editEmail.trim() || null,
          doctor_id:
            editRole === "DOCTOR" && editDoctorId ? Number(editDoctorId) : null,
          is_active: editActive,
        });
        await refreshUsers();
        setEditing(null);
        push({
          tone: "success",
          title: "User updated",
          message: `${saved.username} is now ${ROLE_LABEL[saved.role]}.`,
        });
      } catch (failure) {
        setFormError(messageOf(failure, "Could not update the user."));
      }
    });

  const submitReset = (user: UserRow) =>
    run(async () => {
      try {
        const result = await api.resetUserPassword(user.id);
        setPendingReset(null);
        setTempPassword(result.temp_password);
        await refreshUsers();
      } catch (failure) {
        setPendingReset(null);
        push({
          tone: "error",
          title: "Reset failed",
          message: messageOf(failure, "Could not reset the password."),
        });
      }
    });

  const submitForceLogout = (user: UserRow) =>
    run(async () => {
      try {
        await api.forceLogoutUser(user.id);
        setPendingForceLogout(null);
        await refreshUsers();
        push({
          tone: "success",
          title: "Sessions revoked",
          message: `${user.username} was signed out everywhere.`,
        });
      } catch (failure) {
        setPendingForceLogout(null);
        push({
          tone: "error",
          title: "Force logout failed",
          message: messageOf(failure, "Could not revoke the sessions."),
        });
      }
    });

  const doctors = doctorsQuery.data ?? [];
  const doctorName = (id: number | null) =>
    id === null ? "—" : doctors.find((doctor) => doctor.id === id)?.name ?? `#${id}`;

  const columns: Column<UserRow>[] = [
    {
      key: "username",
      header: "User",
      render: (row) => (
        <span className="row" style={{ gap: "var(--space-3)", alignItems: "center" }}>
          <ProfileAvatar src={row.avatar_url} name={row.username} role={row.role} size={34} />
          <span className="stack" style={{ gap: 0 }}>
            <strong>{row.username}</strong>
            <span className="faint" style={{ fontSize: "var(--text-xs)" }}>
              {row.email ?? "no email"}
            </span>
          </span>
        </span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (row) => <Badge tone="accent">{ROLE_LABEL[row.role]}</Badge>,
    },
    {
      key: "doctor",
      header: "Linked room",
      render: (row) => (row.doctor_id ? doctorName(row.doctor_id) : "—"),
    },
    {
      key: "status",
      header: "Status",
      render: (row) =>
        row.is_active ? <Badge tone="success">Active</Badge> : <Badge>Disabled</Badge>,
    },
    {
      key: "sessions",
      header: "Sessions",
      render: (row) => row.active_sessions,
      numeric: true,
    },
    {
      key: "last",
      header: "Last sign-in",
      render: (row) => (
        <span className="mono" style={{ fontSize: "var(--text-xs)" }}>
          {row.last_login_at ? formatDateTime(row.last_login_at) : "Never"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="row" style={{ gap: "var(--space-1)" }}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openEdit(row)}
            aria-label={`Edit ${row.username}`}
          >
            <Pencil size={14} aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPendingReset(row)}
            aria-label={`Reset password for ${row.username}`}
          >
            <KeyRound size={14} aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={row.active_sessions === 0}
            onClick={() => setPendingForceLogout(row)}
            aria-label={`Force logout ${row.username}`}
          >
            <LogOut size={14} aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        eyebrow="Administration"
        title="Users & roles"
        subtitle="Staff accounts, role assignment, and session control."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setFormError(null);
              setCreateForm(EMPTY_CREATE);
              setCreateOpen(true);
            }}
          >
            <UserPlus size={16} aria-hidden="true" /> Create user
          </Button>
        }
      />

      <Card>
        <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
          <div className="input-wrap" style={{ maxWidth: 260, flex: "1 1 200px" }}>
            <span className="input-affix" style={{ right: "auto", left: 4, pointerEvents: "none" }}>
              <Search size={15} aria-hidden="true" />
            </span>
            <TextInput
              aria-label="Search users"
              placeholder="Search username or email"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              style={{ paddingLeft: 36 }}
            />
          </div>
          <Select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value);
              setPage(1);
            }}
            style={{ maxWidth: 190 }}
          >
            <option value="">All roles</option>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by status"
            value={activeFilter}
            onChange={(event) => {
              setActiveFilter(event.target.value);
              setPage(1);
            }}
            style={{ maxWidth: 170 }}
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Disabled</option>
          </Select>
        </CardBody>

        {usersQuery.isLoading ? (
          <CardBody className="stack">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} height={44} />
            ))}
          </CardBody>
        ) : usersQuery.isError ? (
          <ErrorState
            title="Staff accounts could not be loaded"
            onRetry={() => void usersQuery.refetch()}
          />
        ) : (usersQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            icon={<Users size={22} />}
            title="No staff accounts match these filters"
            description="Create an account or clear the filters."
          />
        ) : (
          <div style={{ padding: "var(--space-4)" }}>
            <DataTable
              caption="Staff accounts"
              columns={columns}
              rows={usersQuery.data?.items ?? []}
              rowKey={(row) => row.id}
            />
            <Pagination
              page={page}
              pageCount={Math.ceil((usersQuery.data?.total ?? 0) / PAGE_SIZE)}
              total={usersQuery.data?.total ?? 0}
              onPageChange={setPage}
            />
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Role model"
          description="Enforced in FastAPI dependencies on every request, not only in this UI."
          action={<Badge tone="accent">4 roles</Badge>}
        />
        <CardBody className="grid-2">
          <div className="stack" style={{ gap: "var(--space-2)" }}>
            <strong>Administrator</strong>
            <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
              Full access: queue overrides, doctors, users, settings, analytics, audit.
            </p>
          </div>
          <div className="stack" style={{ gap: "var(--space-2)" }}>
            <strong>Receptionist</strong>
            <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
              Register and cancel patients, manage the live queue. No settings or user access.
            </p>
          </div>
          <div className="stack" style={{ gap: "var(--space-2)" }}>
            <strong>Doctor</strong>
            <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
              Own console only: call next, start, complete, no-show.
            </p>
          </div>
          <div className="stack" style={{ gap: "var(--space-2)" }}>
            <strong>Viewer</strong>
            <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
              Read-only analytics and audit access. No mutations.
            </p>
          </div>
        </CardBody>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => (busy ? undefined : setCreateOpen(false))}
        title="Create staff account"
        description="Synthetic staff only. Leave the password blank to receive a one-time password."
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void submitCreate()}>
              Create user
            </Button>
          </>
        }
      >
        <div className="stack">
          {formError ? <Banner tone="error">{formError}</Banner> : null}
          <Field label="Username" htmlFor="user-create-username">
            <TextInput
              id="user-create-username"
              value={createForm.username}
              autoComplete="off"
              onChange={(event) =>
                setCreateForm({ ...createForm, username: event.target.value })
              }
            />
          </Field>
          <Field label="Email (optional)" htmlFor="user-create-email">
            <TextInput
              id="user-create-email"
              type="email"
              value={createForm.email}
              autoComplete="off"
              onChange={(event) =>
                setCreateForm({ ...createForm, email: event.target.value })
              }
            />
          </Field>
          <Field label="Role" htmlFor="user-create-role">
            <Select
              id="user-create-role"
              value={createForm.role}
              onChange={(event) =>
                setCreateForm({ ...createForm, role: event.target.value as Role })
              }
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABEL[role]}
                </option>
              ))}
            </Select>
          </Field>
          {createForm.role === "DOCTOR" ? (
            <Field
              label="Linked doctor / room"
              htmlFor="user-create-doctor"
              hint="Required for a doctor to call next in their own room."
            >
              <Select
                id="user-create-doctor"
                value={createForm.doctor_id}
                onChange={(event) =>
                  setCreateForm({ ...createForm, doctor_id: event.target.value })
                }
              >
                <option value="">Choose a doctor</option>
                {doctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name} (#{doctor.id})
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field
            label="Initial password (optional)"
            htmlFor="user-create-password"
            hint="At least 8 characters. Blank generates a one-time password shown once."
          >
            <TextInput
              id="user-create-password"
              type="password"
              autoComplete="new-password"
              value={createForm.password}
              onChange={(event) =>
                setCreateForm({ ...createForm, password: event.target.value })
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={editing !== null}
        onClose={() => (busy ? undefined : setEditing(null))}
        title={editing ? `Edit ${editing.username}` : "Edit user"}
        description="Role and account changes are audited. The last active admin cannot be removed."
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void submitEdit()}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="stack">
          {formError ? <Banner tone="error">{formError}</Banner> : null}
          <Field label="Email (optional)" htmlFor="user-edit-email">
            <TextInput
              id="user-edit-email"
              type="email"
              value={editEmail}
              autoComplete="off"
              onChange={(event) => setEditEmail(event.target.value)}
            />
          </Field>
          <Field label="Role" htmlFor="user-edit-role">
            <Select
              id="user-edit-role"
              value={editRole}
              onChange={(event) => setEditRole(event.target.value as Role)}
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABEL[role]}
                </option>
              ))}
            </Select>
          </Field>
          {editRole === "DOCTOR" ? (
            <Field label="Linked doctor / room" htmlFor="user-edit-doctor">
              <Select
                id="user-edit-doctor"
                value={editDoctorId}
                onChange={(event) => setEditDoctorId(event.target.value)}
              >
                <option value="">Choose a doctor</option>
                {doctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name} (#{doctor.id})
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Switch
            id="user-edit-active"
            checked={editActive}
            onChange={setEditActive}
            label="Account active (can sign in and use sessions)"
          />
        </div>
      </Modal>

      <Modal
        open={tempPassword !== null}
        onClose={() => setTempPassword(null)}
        title="One-time password"
        description="This password is shown only once. Share it securely and ask the user to change it after signing in."
        footer={
          <Button variant="primary" onClick={() => setTempPassword(null)}>
            Done
          </Button>
        }
      >
        <div className="stack">
          <Banner tone="warning">
            It is not stored in plaintext and cannot be shown again. Any previous sessions for
            this account were revoked.
          </Banner>
          <pre
            className="mono"
            style={{
              padding: "var(--space-3)",
              borderRadius: "var(--radius-md)",
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              fontSize: "var(--text-md)",
              userSelect: "all",
              overflowX: "auto",
            }}
          >
            {tempPassword}
          </pre>
        </div>
      </Modal>

      <ConfirmDialog
        open={pendingReset !== null}
        title={`Reset password for ${pendingReset?.username ?? ""}?`}
        description="A new one-time password is generated and every active session is signed out."
        confirmLabel="Reset password"
        busy={busy}
        onClose={() => setPendingReset(null)}
        onConfirm={() => {
          if (pendingReset) void submitReset(pendingReset);
        }}
      />

      <ConfirmDialog
        open={pendingForceLogout !== null}
        title={`Sign ${pendingForceLogout?.username ?? "this user"} out everywhere?`}
        description="Every live session for this account is revoked immediately."
        confirmLabel="Revoke sessions"
        busy={busy}
        onClose={() => setPendingForceLogout(null)}
        onConfirm={() => {
          if (pendingForceLogout) void submitForceLogout(pendingForceLogout);
        }}
      />
    </Page>
  );
}
