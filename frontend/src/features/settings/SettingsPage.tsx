import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, ShieldCheck } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { Settings } from "../../api/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Field,
  Skeleton,
  Switch,
  TextInput,
  useToast,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";

const EMPTY: Settings = {
  clinic_name: "",
  display_message: "",
  display_chime: false,
  grace_minutes: 10,
  aging_minutes: 60,
};

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [form, setForm] = useState<Settings>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: api.settings });

  useEffect(() => {
    if (settingsQuery.data) setForm(settingsQuery.data);
  }, [settingsQuery.data]);

  const mutation = useMutation({
    mutationFn: (payload: Settings) => api.updateSettings(payload),
    onSuccess: (saved) => {
      queryClient.setQueryData(["settings"], saved);
      setForm(saved);
      push({
        tone: "success",
        title: "Settings saved",
        message: "The change was appended to the audit log.",
      });
    },
    onError: (failure) => {
      setError(
        failure instanceof ApiError ? failure.message : "Could not save the settings.",
      );
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!form.clinic_name.trim()) {
      setError("Clinic name cannot be empty.");
      return;
    }
    if (form.grace_minutes < 1 || form.grace_minutes > 120) {
      setError("Grace period must be between 1 and 120 minutes.");
      return;
    }
    if (form.aging_minutes < 5 || form.aging_minutes > 480) {
      setError("Aging interval must be between 5 and 480 minutes.");
      return;
    }
    mutation.mutate({
      ...form,
      clinic_name: form.clinic_name.trim(),
      display_message: form.display_message.trim(),
    });
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        subtitle="Queue rules, display preferences, and clinic details. Every change is audited."
        actions={<Badge tone="warning">Admin only</Badge>}
      />

      {settingsQuery.isLoading ? (
        <Card>
          <CardBody className="stack">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} height={52} />
            ))}
          </CardBody>
        </Card>
      ) : settingsQuery.isError ? (
        <ErrorState
          title="Settings could not be loaded"
          description="Only administrators can read or change runtime settings."
          onRetry={() => void settingsQuery.refetch()}
        />
      ) : (
        <form className="stack" onSubmit={onSubmit} noValidate>
          {error ? <Banner tone="error">{error}</Banner> : null}

          <div className="grid-2">
            <Card>
              <CardHeader
                title="Queue rules"
                description="Applied by the domain layer on every call."
              />
              <CardBody className="stack">
                <Field
                  label="No-show grace period"
                  htmlFor="grace-minutes"
                  hint="Called patients who do not start within this window expire to NO_SHOW. 1–120 minutes."
                >
                  <TextInput
                    id="grace-minutes"
                    type="number"
                    min={1}
                    max={120}
                    required
                    value={form.grace_minutes}
                    onChange={(event) =>
                      setForm({ ...form, grace_minutes: Number(event.target.value) })
                    }
                  />
                </Field>
                <Field
                  label="Aging interval"
                  htmlFor="aging-minutes"
                  hint="Long-waiting Routine patients are promoted one triage level per interval. 5–480 minutes."
                >
                  <TextInput
                    id="aging-minutes"
                    type="number"
                    min={5}
                    max={480}
                    required
                    value={form.aging_minutes}
                    onChange={(event) =>
                      setForm({ ...form, aging_minutes: Number(event.target.value) })
                    }
                  />
                </Field>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Waiting-room display"
                description="Public screen preferences. Ticket codes only, never identifiers."
              />
              <CardBody className="stack">
                <Field label="Clinic name" htmlFor="clinic-name">
                  <TextInput
                    id="clinic-name"
                    required
                    maxLength={80}
                    value={form.clinic_name}
                    onChange={(event) => setForm({ ...form, clinic_name: event.target.value })}
                  />
                </Field>
                <Field
                  label="Display message"
                  htmlFor="display-message"
                  hint="Shown between calls on the waiting-room screen."
                >
                  <TextInput
                    id="display-message"
                    maxLength={160}
                    value={form.display_message}
                    onChange={(event) =>
                      setForm({ ...form, display_message: event.target.value })
                    }
                  />
                </Field>
                <Switch
                  id="display-chime"
                  checked={form.display_chime}
                  onChange={(checked) => setForm({ ...form, display_chime: checked })}
                  label="Chime on new call (after sound is enabled on the display)"
                />
              </CardBody>
            </Card>
          </div>

          <div className="row wrap" style={{ gap: "var(--space-2)" }}>
            <Button
              type="submit"
              variant="primary"
              loading={mutation.isPending}
              leadingIcon={<Save size={16} />}
            >
              Save settings
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() => setForm(settingsQuery.data ?? EMPTY)}
            >
              Reset
            </Button>
          </div>

          <Card>
            <CardHeader
              title="Privacy & safety"
              description="Hard rules that are never configurable."
              action={<ShieldCheck size={18} aria-hidden="true" />}
            />
            <CardBody className="stack">
              <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
                The schema stores no patient names, phone numbers, or national IDs. The public
                display and kiosk show ticket codes only. Queue events are append-only.
              </p>
            </CardBody>
          </Card>
        </form>
      )}
    </Page>
  );
}
