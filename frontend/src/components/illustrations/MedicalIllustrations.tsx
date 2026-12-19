/** Monochromatic vintage anatomical & clinical line-art SVG illustrations. */

export type IllustrationKind =
  | "heart"
  | "eye"
  | "bone"
  | "stethoscope"
  | "lungs"
  | "tooth"
  | "brain"
  | "kidney"
  | "digestive"
  | "figure";

export function MedicalIllustration({
  kind,
  className = "vita-service-svg",
}: {
  kind: IllustrationKind;
  className?: string;
}) {
  if (kind === "heart") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M38 24c-4-8-15-9-19-1-4 8 2 20 23 39 21-19 27-31 23-39-4-8-15-7-19 1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M36 22V11m7 12l5-10m-16 12l-6-8" stroke="currentColor" strokeWidth="1.4" />
        <path d="M27 37c4 2 9 2 13 0m4 9c5-1 9-4 11-8" stroke="currentColor" strokeWidth="1.1" />
        <path d="M30 46l8 5m6-13l6 4" stroke="currentColor" strokeWidth="0.9" opacity="0.65" />
      </svg>
    );
  }
  if (kind === "eye") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M12 42c10-13 21-18 30-18s20 5 30 18c-10 13-21 18-30 18S22 55 12 42Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="42" cy="42" r="12" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="42" cy="42" r="4.5" fill="currentColor" />
        <path d="M26 27l-3-5m19-3v-5m16 13l3-5" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  }
  if (kind === "bone") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M25 22a6 6 0 1 1 8-8l29 29a6 6 0 1 1 8 8 6 6 0 1 1-8 8L33 30a6 6 0 1 1-8-8Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M34 31l19 19" stroke="currentColor" strokeWidth="1" opacity="0.5" />
      </svg>
    );
  }
  if (kind === "lungs") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path d="M42 15v26m0-13l-11 9m11-9l11 9" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M36 30c-13 2-21 14-21 29 0 6 4 10 10 10 7 0 11-5 11-15V30Zm12 0c13 2 21 14 21 29 0 6-4 10-10 10-7 0-11-5-11-15V30Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
    );
  }
  if (kind === "tooth") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M27 21c-6 0-11 6-11 15 0 9 5 15 7 25 2 8 6 9 8 2l4-14c1-4 5-4 7 0l4 14c2 7 6 6 8-2 2-10 7-16 7-25 0-9-5-15-11-15-5 0-8 3-11 3s-7-3-12-3Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M29 31c4 3 10 3 14 0" stroke="currentColor" strokeWidth="1.2" fill="none" />
      </svg>
    );
  }
  if (kind === "brain") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M42 18c-8-6-20-3-21 8-8 3-11 12-8 19-2 8 4 17 14 17 5 5 15 5 15-4V18Zm0 0c8-6 20-3 21 8 8 3 11 12 8 19 2 8-4 17-14 17-5 5-15 5-15-4V18Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M42 18v40M27 26c4 2 6 5 6 9m-11 2c5 0 8 3 9 8m-9 5c4 0 7 3 8 7m24-26c-4 2-6 5-6 9m11 2c-5 0-8 3-9 8m9 5c-4 0-7 3-8 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path d="M42 58v11m-5 0h10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "kidney") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M28 20c9-2 15 5 15 14 0 4-2 7-4 10 3 3 6 6 7 12 2 10-4 17-13 15-10-2-17-13-17-26s4-23 12-25Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M56 20c-9-2-15 5-15 14 0 4 2 7 4 10-3 3-6 6-7 12-2 10 4 17 13 15 10-2 17-13 17-26s-4-23-12-25Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M33 34c4 2 6 5 6 10s-2 8-6 10m18-20c-4 2-6 5-6 10s2 8 6 10M42 26v32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path d="M42 58v13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "digestive") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <path
          d="M40 12v12c0 7 3 10 3 15 0 5-4 8-9 8s-10-4-10-10c0-4 3-8 8-8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M43 39c8 0 15 5 15 13 0 9-8 16-19 16-10 0-17-5-17-11 0-5 4-8 9-8h12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M33 11c-5 4-8 9-8 15m27 4c5 4 8 9 8 15M27 52c5 2 10 2 15 0m-13 6c5 2 10 2 15 0m-11 6c4 1 8 1 11 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.75"
        />
      </svg>
    );
  }
  if (kind === "figure") {
    return (
      <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
        <circle cx="42" cy="13" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M42 20v26m0-19c-6 1-11 4-14 9m14-9c6 1 11 4 14 9M42 46l-7 26m7-26l7 26M35 72h6m2 0h6M37 31h10M38 46h8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M58 20h8M59 30h7M60 40h6M59 50h7M58 60h8M14 20h7M15 30h6M16 40h5M15 50h6M14 60h7"
          stroke="currentColor"
          strokeWidth="0.9"
          opacity="0.55"
        />
        <path
          d="M42 20v52M33 46h18"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeDasharray="2 3"
          opacity="0.45"
        />
        <path
          d="M24 52c4 2 8 2 12 0m24 0c-4 2-8 2-12 0m-14 8c3 1 7 1 10 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.7"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 84 84" className={className} aria-hidden="true">
      <path
        d="M24 18v20a18 18 0 0 0 36 0V18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M42 56v8a8 8 0 0 0 16 0v-6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="58" cy="54" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M21 18h6m30 0h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
