import { CLOUDINARY_CLOUD_NAME } from "@/shared/config/cloudinary-config";
import type { CloudinaryImageAsset } from "@/shared/types/media-types";

const maxResponsiveWidth = 2560;
const responsiveWidths = [480, 768, 1024, 1440, 1920, maxResponsiveWidth];

export function buildCloudinaryImageUrl(asset: CloudinaryImageAsset, width: number) {
  const segments = asset.publicId.split("/");
  if (!CLOUDINARY_CLOUD_NAME || !Number.isSafeInteger(asset.version) || asset.version < 1 ||
      !Number.isSafeInteger(asset.width) || asset.width < 1 ||
      !Number.isSafeInteger(width) || width < 1 ||
      segments.some((segment) => !segment || segment === "." || segment === "..")) {
    return undefined;
  }

  const publicId = segments.map(encodeURIComponent).join("/");
  const transformations = `f_auto,q_auto:good,c_limit,w_${Math.min(width, asset.width)}`;
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/${transformations}/v${asset.version}/${publicId}`;
}

export function buildCloudinarySrcSet(asset: CloudinaryImageAsset) {
  const widths = responsiveWidths.filter((width) => width <= asset.width);
  if (asset.width < maxResponsiveWidth && !widths.includes(asset.width)) {
    widths.push(asset.width);
  }

  return widths.flatMap((width) => {
    const url = buildCloudinaryImageUrl(asset, width);
    return url ? [`${url} ${width}w`] : [];
  }).join(", ");
}
