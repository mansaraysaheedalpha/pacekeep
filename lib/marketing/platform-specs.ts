// Editorial presets. These describe the deliverable requested by a brief.
export const PLATFORM_SPECS = {
  facebook: {
    "Square image": { size: "1080 × 1080 px", length: "Still image", ratio: "1:1" },
    "Vertical video": { size: "1080 × 1920 px", length: "15–60 seconds", ratio: "9:16" },
  },
  instagram: {
    "Portrait image": { size: "1080 × 1350 px", length: "Still image", ratio: "4:5" },
    "Vertical video": { size: "1080 × 1920 px", length: "15–60 seconds", ratio: "9:16" },
  },
  linkedin: {
    "Landscape image": { size: "1200 × 627 px", length: "Still image", ratio: "1.91:1" },
    "Square video": { size: "1080 × 1080 px", length: "15–60 seconds", ratio: "1:1" },
  },
  youtube: {
    "Landscape video": { size: "1920 × 1080 px", length: "2–5 minutes", ratio: "16:9" },
    "Vertical video": { size: "1080 × 1920 px", length: "15–60 seconds", ratio: "9:16" },
  },
  tiktok: {
    "Vertical video": { size: "1080 × 1920 px", length: "15–60 seconds", ratio: "9:16" },
  },
} as const;

export function briefSpec(platform: string, format: string): { size: string; length: string; ratio: string } | undefined {
  if (!Object.hasOwn(PLATFORM_SPECS, platform)) return undefined;
  const formats: Record<string, { size: string; length: string; ratio: string }> = PLATFORM_SPECS[platform as keyof typeof PLATFORM_SPECS];
  return Object.hasOwn(formats, format) ? formats[format] : undefined;
}
