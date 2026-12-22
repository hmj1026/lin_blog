import { IdentityImage } from "./identity-image";

type LogoProps = {
  brandLogo?: string | null;
  compact?: boolean;
  siteName?: string;
  tagline?: string;
};

export function Logo({ compact, siteName, tagline, brandLogo }: LogoProps) {
  const displayName = siteName?.trim();
  const displayTagline = tagline?.trim();

  return (
    <div className="flex items-center gap-2 text-base font-semibold text-primary dark:text-amber-100">
      <IdentityImage src={brandLogo} alt={displayName ? `${displayName}的品牌標誌` : "品牌標誌"} />
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-lg">{displayName}</div>
          {displayTagline && <div className="text-xs text-stone-600 dark:text-amber-100/80">{displayTagline}</div>}
        </div>
      )}
    </div>
  );
}

