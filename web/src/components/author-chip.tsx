import { IdentityImage } from "./identity-image";

type AuthorChipAuthor = {
  name: string;
  avatar?: string | null;
  title?: string | null;
  initials?: string | null;
  tone?: "amber" | "teal" | "blue" | "rose" | null;
};

const toneMap: Record<NonNullable<AuthorChipAuthor["tone"]>, string> = {
  amber: "bg-orange-100 text-orange-900",
  teal: "bg-teal-100 text-teal-900",
  blue: "bg-sky-100 text-sky-900",
  rose: "bg-rose-100 text-rose-900",
};

function getInitials(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  return (Array.from(trimmed).slice(0, 2).join("") || "?").toUpperCase();
}

export function AuthorChip({ author }: { author: AuthorChipAuthor }) {
  if (!author.name.trim()) return null;
  const tone = author.tone ?? "amber";
  const initials = author.initials ?? getInitials(author.name);
  return (
    <div className="flex items-center gap-3 text-sm text-primary dark:text-amber-100">
      <IdentityImage src={author.avatar} alt={`${author.name}的頭像`}>
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-full font-semibold ${toneMap[tone]}`}
          aria-hidden
        >
          {initials}
        </span>
      </IdentityImage>
      <div className="leading-tight">
        <div className="font-semibold">{author.name}</div>
        {author.title && <div className="text-xs text-stone-600 dark:text-amber-100/80">{author.title}</div>}
      </div>
    </div>
  );
}
