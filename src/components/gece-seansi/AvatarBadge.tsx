"use client";

import { useId } from "react";
import { AVATAR_OPTIONS, type AvatarId } from "@/types/bizcebu";

export interface AvatarBadgeProps {
  avatarId?: AvatarId | null;
  fallbackInitial?: string;
  tone?: "primary" | "secondary";
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const emblems = {
  hilal: <><path d="M15 19A8.5 8.5 0 0 1 8 3.8a8.1 8.1 0 0 0 9 13.8Z" fill="currentColor"/><path d="m17 3 .9 2.5 2.6.9-2.6.9L17 10l-.9-2.7-2.6-.9 2.6-.9Z"/></>,
  yildiz: <><path d="m12 2 2.3 7.7L21 12l-6.7 2.3L12 22l-2.3-7.7L3 12l6.7-2.3Z"/><path d="m12 7 1.4 5-1.4 5-1.4-5Z" fill="currentColor"/></>,
  kedi: <><path d="M5 12 4.8 4.5 10 8q2-.7 4 0l5.2-3.5L19 12c2 11-16 11-14 0Z"/><path d="m8 12 1.5.5m5 0L16 12m-5 3 1 1 1-1"/></>,
  tilki: <><path d="m3 4 7 4h4l7-4-2 10-7 7-7-7Z"/><path d="m4 7 8 11 8-11M6 13l6 5 6-5"/></>,
  plak: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M5.8 12A6.2 6.2 0 0 1 12 5.8M18.2 12a6.2 6.2 0 0 1-6.2 6.2"/></>,
  fincan: <><path d="M4 10h12v3a6 6 0 0 1-12 0Zm12 1h1.5a2.5 2.5 0 0 1 0 5H16M3 21h16M10 7c-3-2 2-3 0-5"/></>,
  gozluk: <><circle cx="6.5" cy="14" r="4"/><circle cx="17.5" cy="14" r="4"/><path d="M10.5 13q1.5-2 3 0M3 12l2-6h2m14 6-2-6h-2"/></>,
  cicek: <><path d="M12 4q9 8 0 15-9-7 0-15Z"/><path d="M8.7 10Q6 8 3 8q0 10 9 11 9-1 9-11-3 0-5.7 2"/></>,
} satisfies Record<AvatarId, React.ReactNode>;

const sizes = { xs: "size-6", sm: "size-7", md: "size-[34px]", lg: "size-12" };

export function AvatarBadge({ avatarId, fallbackInitial = "?", tone = "primary", size = "md", className = "" }: AvatarBadgeProps) {
  const colors = tone === "primary" ? "bg-[#e4c7c6] text-[#3a1c28]" : "bg-[#835265] text-[#faeee9]";
  return (
    <span className={`inline-grid shrink-0 place-items-center rounded-full border border-[#321621] font-bold ${sizes[size]} ${colors} ${className}`}>
      {avatarId ? (
        <svg viewBox="0 0 24 24" className="size-3/4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {emblems[avatarId]}
        </svg>
      ) : fallbackInitial.trim().charAt(0).toLocaleUpperCase("tr-TR") || "?"}
    </span>
  );
}

export interface AvatarPickerProps {
  value: AvatarId | null;
  onChange: (value: AvatarId | null) => void;
  fallbackInitial?: string;
  label?: string;
}

export function AvatarPicker({ value, onChange, fallbackInitial = "A", label = "Avatarın" }: AvatarPickerProps) {
  const name = useId();
  return (
    <fieldset className="gs-field" role="radiogroup" aria-label={label}>
      <legend>{label} <span className="gs-optional">İsteğe bağlı</span></legend>
      <div className="gs-avatars">
        {[{ id: null, label: "Baş harf" }, ...AVATAR_OPTIONS].map(option => (
          <label key={option.id ?? "initial"} title={option.label}>
            <input type="radio" name={name} value={option.id ?? ""} aria-label={option.label}
              checked={value === option.id} aria-checked={value === option.id} onChange={() => onChange(option.id)} />
            <AvatarBadge avatarId={option.id} fallbackInitial={fallbackInitial} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
