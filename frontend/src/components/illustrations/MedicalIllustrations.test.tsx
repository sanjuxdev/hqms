import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MedicalIllustration, type IllustrationKind } from "./MedicalIllustrations";

const KINDS: IllustrationKind[] = [
  "heart",
  "eye",
  "bone",
  "stethoscope",
  "lungs",
  "tooth",
  "brain",
  "kidney",
  "digestive",
  "figure",
];

describe("MedicalIllustration", () => {
  it.each(KINDS)("renders a decorative local SVG for %s", (kind) => {
    const { container } = render(<MedicalIllustration kind={kind} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 84 84");
    expect(svg?.querySelectorAll("path").length).toBeGreaterThan(0);
  });

  it("uses currentColor strokes so line art inherits ink tokens", () => {
    const { container } = render(
      <MedicalIllustration kind="figure" className="custom-svg" />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("class")).toBe("custom-svg");
    expect(svg?.querySelector("path")?.getAttribute("stroke")).toBe("currentColor");
  });
});
