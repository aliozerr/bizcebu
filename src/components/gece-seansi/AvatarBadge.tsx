"use client";

import { useId } from "react";
import { AVATAR_OPTIONS, type AvatarId, type LegacyAvatarId, type AnyAvatarId } from "@/types/bizcebu";

import { ScrollRail } from "./ScrollRail";

export interface AvatarBadgeProps {
  avatarId?: AnyAvatarId | null;
  fallbackInitial?: string;
  tone?: "primary" | "secondary";
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const legacy = { hilal: "baykus", yildiz: "tekboynuz", plak: "robot", fincan: "ayi", gozluk: "tilki", cicek: "tavsan" } satisfies Record<LegacyAvatarId, AvatarId>;

export function normalizeAvatar(id?: AnyAvatarId | null): AvatarId | null {
  if (!id) return null;
  return id in legacy ? legacy[id as LegacyAvatarId] : id as AvatarId;
}

// Each silhouette includes the character's ears, fins or crown.
const portraits: Record<AvatarId, [light: string, shadow: string, silhouette: string, markings: React.ReactNode]> = {
  kedi: ["#ffe2a5","#b76c44","M10 36 11 9 25 19 Q32 16 40 19 L54 9 53 36 Q53 55 32 56 Q10 55 10 36Z", <path d="m15 16 1 10 6-6m26-4-1 10-6-6" fill="#da9294"/>],
  kopek: ["#f4d2a1","#ac7452","M10 28 Q6 12 20 14 Q32 8 45 15 Q60 12 56 34 Q53 44 48 40 Q44 58 30 55 Q17 55 15 40 Q7 45 10 28Z", <path d="M16 15Q4 16 9 38Q15 48 20 17M44 16Q58 10 56 33Q52 48 47 35Z" fill="#875b48"/>],
  tilki: ["#ffc477","#ae503d","M8 10 26 18 Q32 15 39 18 L56 10 52 32 56 37 32 56 8 37 12 32Z", <path d="M10 35Q22 34 32 46Q42 34 54 35L32 54Z" fill="#ffe7c5"/>],
  panda: ["#fffae8","#bcb2a6","M12 23C2 9 20 2 25 16Q32 13 39 16C45 2 61 11 52 24C66 62 0 65 12 23Z", <g fill="#514754"><circle cx="16" cy="15" r="7"/><circle cx="48" cy="15" r="7"/><ellipse cx="23" cy="32" rx="7" ry="8"/><ellipse cx="41" cy="32" rx="7" ry="8"/></g>],
  baykus: ["#edcaaa","#916c73","M10 10 24 18 Q32 15 40 18 L54 10 52 37 Q51 53 32 56 Q13 53 12 37Z", <g><path d="M12 24Q22 18 32 29Q42 18 52 24Q50 43 32 40Q14 43 12 24" fill="#f9dfb6"/><path d="m28 38 4 7 4-7" fill="#d99955"/></g>],
  robot: ["#cef1ec","#7796aa","M10 24Q10 17 18 17H46Q54 17 54 25V43Q54 51 46 52H18Q10 52 10 43Z", <g><path d="M32 17V9" fill="none" stroke="#bcd7d1" strokeWidth="3"/><circle cx="32" cy="8" r="3" fill="#ffc288"/><rect x="14" y="24" width="36" height="16" rx="8" fill="#507480"/></g>],
  uzayli: ["#d5ebb2","#74a98f","M9 27C9 4 55 4 55 27C54 40 39 56 32 57C25 56 10 41 9 27Z", <path d="M16 26Q25 24 29 35Q19 38 16 26M48 26Q39 24 35 35Q45 38 48 26" fill="#586075"/>],
  hayalet: ["#fff7ed","#b8adc9","M12 32C12 5 51 4 52 32Q52 42 56 51Q51 57 45 50Q39 58 33 51Q25 60 20 51Q12 58 8 52Q12 42 12 32Z", <ellipse cx="32" cy="44" rx="3" ry="4" fill="#89748a"/>],
  aslan: ["#ffc56f","#b06342","M8 23 14 20 15 13 23 14 29 8 35 12 43 10 47 17 54 18 54 26 59 32 55 39 55 46 47 48 42 55 34 54 28 59 22 53 14 52 13 44 7 39 10 32Z", <ellipse cx="32" cy="33" rx="17" ry="18" fill="#f5c783"/>],
  ejderha: ["#aee8c5","#569594","M9 27 9 17 17 21 19 9 26 18Q32 15 38 18L46 8 47 21 56 16 53 32Q57 53 33 56Q9 53 9 27Z", <path d="m17 20 2-12 7 11m12 0 8-12 1 13" fill="#f4dca4"/>],
  ayi: ["#e4bc97","#926655","M12 23C2 9 19 2 25 16Q32 13 39 16C45 2 62 9 52 24Q61 55 33 56Q4 55 12 23Z", <g fill="#bb8674"><circle cx="17" cy="15" r="4"/><circle cx="47" cy="15" r="4"/></g>],
  koala: ["#d9dce0","#8e91a1","M12 34C-2 32 2 9 19 15Q31 9 44 15C63 8 67 34 51 35Q53 53 32 55Q11 54 12 34Z", <g><path d="M8 27Q4 16 16 19M48 19Q59 15 57 27" fill="none" stroke="#d8b1b9" strokeWidth="5" strokeLinecap="round"/><ellipse cx="32" cy="37" rx="5" ry="7" fill="#5b5360"/></g>],
  tavsan: ["#ffe3e3","#bc91a5","M16 26C4 -2 19 -5 27 20L36 20C44 -6 59 -2 48 26Q61 54 32 56Q4 54 16 26Z", <path d="m16 9 6 13m25-13-5 13" fill="none" stroke="#dca5b5" strokeWidth="4" strokeLinecap="round"/>],
  ahtapot: ["#fcb6bb","#bb708f","M13 32C10 4 54 4 51 32Q50 41 57 43Q63 53 51 51L45 46Q50 61 38 54L33 47Q34 63 24 55L22 47Q13 60 10 50L15 42Q1 49 7 39Z", <path d="m15 47 2-2m24 7-2-3m13-2-2-2" fill="none" stroke="#ffcbcf" strokeWidth="3" strokeLinecap="round"/>],
  kopekbaligi: ["#bddce7","#648aa5","M10 34Q14 20 25 18L30 4Q39 10 39 18Q51 21 54 32L59 41 51 39Q43 55 32 54Q19 54 13 39L5 43Z", <path d="M15 38Q32 46 50 37Q43 54 32 53Q22 53 15 38" fill="#e8ece9"/>],
  tekboynuz: ["#fff0eb","#c4a1ba","M13 30 13 13 24 20 30 16 36 3 38 18 49 11 48 28Q58 49 36 56Q12 58 13 30Z", <g><path d="M20 23Q23 9 38 16Q33 20 28 20L24 27" fill="#d99fc0"/><path d="m30 19 6-16 2 16" fill="#e7c182"/></g>],
  dinozor: ["#c2dd99","#769863","M10 35Q9 25 16 22L15 15 23 17 26 10 32 15 39 10 42 17 50 15 49 24Q57 34 52 45Q47 56 30 55Q9 54 10 35Z", <path d="M15 42Q14 33 25 36Q32 38 39 36Q50 33 50 43Q48 52 32 52Q18 52 15 42" fill="#bad18d"/>],
  kurukafa: ["#fff1d2","#bcab9d","M11 30C9 6 54 5 53 30Q55 42 44 44L43 53Q33 58 21 53L20 44Q10 42 11 30Z", <g fill="#726472"><circle cx="23" cy="32" r="7"/><circle cx="41" cy="32" r="7"/><path d="m32 38-3 5h6Zm-6 11h2v5h-2zm7 0h2v5h-2z"/></g>],
};

const sizes = { xs: "size-6 text-[11px]", sm: "size-7 text-xs", md: "size-9 text-sm", lg: "size-12 text-lg" };
export function AvatarBadge({ avatarId, fallbackInitial = "?", size = "md", tone = "primary", className = "" }: AvatarBadgeProps) {
  const uid = useId().replace(/:/g, "");
  const id = normalizeAvatar(avatarId);
  const portrait = id && portraits[id];
  const muzzle = id && ["kedi","kopek","tilki","panda","ayi","aslan","tavsan","tekboynuz"].includes(id);
  return <span className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-full border border-white/20 font-bold ${sizes[size]} ${tone === "primary" ? "bg-[#e4c7c6] text-[#3a1c28]" : "bg-[#835265] text-[#faeee9]"} ${className}`}>
    {portrait ? <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <defs><radialGradient id={uid+"face"} cx="36%" cy="28%" r="77%"><stop stopColor={portrait[0]}/><stop offset=".57" stopColor={portrait[0]}/><stop offset="1" stopColor={portrait[1]}/></radialGradient>
        <radialGradient id={uid+"glow"}><stop stopColor={portrait[0]}/><stop offset="1" stopColor="#947e86"/></radialGradient></defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${uid}glow)`}/><ellipse cx="32" cy="53" rx="18" ry="4" fill="#493643" opacity=".18"/>
      <path d={portrait[2]} fill={`url(#${uid}face)`}/>{portrait[3]}
      {[23,41].map(x => <g key={x}><ellipse cx={x} cy="32" rx="3.3" ry="4.1" fill="#392f39"/><circle cx={x-.9} cy="30.5" r="1.3" fill="white"/>
        <ellipse cx={x < 32 ? 17 : 47} cy="39" rx="3.7" ry="2" fill="#df8590" opacity=".38"/></g>)}
      {muzzle && <g><ellipse cx="32" cy="43" rx="9" ry="6.5" fill="#ffead3" opacity=".82"/><path d="M28 39Q32 37 36 39Q35 42 32 43Q29 42 28 39" fill="#694b50"/></g>}
      {id !== "kurukafa" && id !== "hayalet" && <path d="M28 45Q32 49 36 45" fill="none" stroke="#674951" strokeWidth="1.6" strokeLinecap="round"/>}
    </svg> : Array.from(fallbackInitial.trim())[0]?.toLocaleUpperCase("tr-TR") || "?"}
  </span>;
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
      <ScrollRail className="gs-avatars" label={label} selectedKey={value ?? "__initial"}>
        {[{ id: null, label: "Baş harf" }, ...AVATAR_OPTIONS].map(option => (
          <label className="snap-start shrink-0" data-selected={value === option.id ? "true" : undefined} key={option.id ?? "initial"} title={option.label}>
            <input type="radio" name={name} value={option.id ?? ""} aria-label={option.label}
              checked={value === option.id} aria-checked={value === option.id} onChange={() => onChange(option.id)} />
            <AvatarBadge avatarId={option.id} fallbackInitial={fallbackInitial} />
          </label>
        ))}
      </ScrollRail>
    </fieldset>
  );
}
