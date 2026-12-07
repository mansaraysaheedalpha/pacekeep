const IMAGE_BYTES = 25_000_000;
const PDF_BYTES = 50_000_000;
const VIDEO_BYTES = 500_000_000;

export const ASSET_TYPES = {
  "image/jpeg": { extensions: [".jpg", ".jpeg"], limit: IMAGE_BYTES },
  "image/png": { extensions: [".png"], limit: IMAGE_BYTES },
  "image/webp": { extensions: [".webp"], limit: IMAGE_BYTES },
  "image/gif": { extensions: [".gif"], limit: IMAGE_BYTES },
  "application/pdf": { extensions: [".pdf"], limit: PDF_BYTES },
  "video/mp4": { extensions: [".mp4"], limit: VIDEO_BYTES },
  "video/quicktime": { extensions: [".mov"], limit: VIDEO_BYTES },
  "video/webm": { extensions: [".webm"], limit: VIDEO_BYTES },
};

export type AssetType = keyof typeof ASSET_TYPES;
export const ASSET_ACCEPT = Object.values(ASSET_TYPES).flatMap(({ extensions }) => extensions).join(",");
export const ASSET_UPLOAD_HELP = `JPEG, PNG, WebP and GIF up to ${IMAGE_BYTES / 1_000_000} MB. PDF up to ${PDF_BYTES / 1_000_000} MB. MP4, MOV and WebM up to ${VIDEO_BYTES / 1_000_000} MB.`;
export const UPLOAD_URL_SECONDS = 600;
export const UPLOAD_COMPLETION_SECONDS = 3600;
export const DOWNLOAD_URL_SECONDS = 300;
export const ASSET_PROBE_BYTES = 4096;

export function isAssetType(type: string): type is AssetType {
  return Object.hasOwn(ASSET_TYPES, type);
}
