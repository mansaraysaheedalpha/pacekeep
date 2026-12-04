// Company letterhead for quotes. Used by the printable quote and as the
// live preview on Settings → Quote branding.

export type LetterheadData = {
  name: string; // workspace name, used when no legal name is set
  logo?: string | null;
  legalName?: string | null;
  tagline?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  regNo?: string | null;
  color?: string | null;
};

export const DEFAULT_BRAND_COLOR = "#2E7D45";

export function brandColor(c?: string | null): string {
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : DEFAULT_BRAND_COLOR;
}

export function Letterhead({ b, right }: { b: LetterheadData; right?: React.ReactNode }) {
  const color = brandColor(b.color);
  const contact = [b.email, b.phone].filter(Boolean).join("  |  ");
  return (
    <header className="flex flex-col gap-4 border-b-[3px] pb-4 sm:flex-row sm:items-start sm:justify-between print:flex-row print:items-start print:justify-between" style={{ borderColor: color }}>
      <div className="flex min-w-0 items-start gap-3">
        {b.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.logo} alt="" className="h-14 w-auto max-w-[120px] shrink-0 object-contain" />
        ) : null}
        <div className="min-w-0">
          <p className="text-lg font-bold uppercase leading-tight tracking-wide text-gray-900">
            {b.legalName || b.name}
          </p>
          {b.tagline ? <p className="text-xs italic" style={{ color }}>{b.tagline}</p> : null}
          <div className="mt-1 space-y-0.5 text-xs text-[#5A6577]">
            {b.address ? <p className="whitespace-pre-line">{b.address}</p> : null}
            {contact ? <p>{contact}</p> : null}
            {b.website ? <p>{b.website}</p> : null}
          </div>
        </div>
      </div>
      {right ? <div className="shrink-0 sm:text-right print:text-right">{right}</div> : null}
    </header>
  );
}

export function LetterheadFooter({ b, footer }: { b: LetterheadData; footer?: string | null }) {
  const line = [b.legalName || b.name, b.regNo ? `Reg. No. ${b.regNo}` : null, b.address?.split("\n").pop()]
    .filter(Boolean)
    .join("  |  ");
  return (
    <footer className="mt-10 border-t border-[#CBD5E1] pt-3 text-center text-[11px] text-[#5A6577]">
      {footer ? <p className="mb-2 whitespace-pre-line text-left text-xs text-gray-700">{footer}</p> : null}
      <p>{line}</p>
    </footer>
  );
}
