import { Badge } from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { AutomatedSimulationCard } from "../dashboard/AutomatedSimulationCard";
import { useAutoSim } from "./AutoSimProvider";

export function AutomatedSimulationPage() {
  const { status, running } = useAutoSim();

  return (
    <Page>
      <PageHeader
        eyebrow="Operations"
        title="Automated Simulation"
        subtitle="Progressive synthetic patient arrivals, condition assessment, and automatic room allocation."
        actions={<Badge tone={running ? "accent" : "neutral"}>{status}</Badge>}
      />
      <AutomatedSimulationCard />
    </Page>
  );
}
