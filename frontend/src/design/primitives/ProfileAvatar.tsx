import { cn } from "../../lib/cn";

const FALLBACK_AVATARS = [
  "/avatars/staff-admin.svg",
  "/avatars/staff-reception.svg",
  "/avatars/staff-viewer.svg",
];

export function defaultAvatarFor(name: string, role?: string): string {
  if (role === "ADMIN") return "/avatars/staff-admin.svg";
  if (role === "RECEPTIONIST") return "/avatars/staff-reception.svg";
  if (role === "VIEWER") return "/avatars/staff-viewer.svg";
  const hash = Array.from(name).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return FALLBACK_AVATARS[hash % FALLBACK_AVATARS.length];
}

export function ProfileAvatar({
  src,
  name,
  role,
  size = 40,
  className,
}: {
  src?: string | null;
  name: string;
  role?: string;
  size?: number;
  className?: string;
}) {
  const url = src || defaultAvatarFor(name, role);
  return (
    <img
      src={url}
      alt={name}
      width={size}
      height={size}
      className={cn("profile-avatar", className)}
      style={{ width: size, height: size }}
    />
  );
}
