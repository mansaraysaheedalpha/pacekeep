// Contract limits, safe to import from client components (no Node imports).
export const LANDING_LIMITS = {
  slug: 80, title: 70, description: 160, headline: 120, intro: 600,
  sectionHeading: 120, sectionBody: 2000, sections: 8, ctaLabel: 40, ctaHref: 200,
} as const;
export const DEFAULT_CTA_HREF = "/contact";
export const DEFAULT_CTA_LABEL = "Contact us";
export const PUBLIC_SITE_ORIGIN = "https://www.tabempa.com";
