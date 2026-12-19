import { useState } from "react";
import type { ComponentPropsWithoutRef } from "react";
import type { CloudinaryImageAsset } from "@/shared/types/media-types";
import { buildCloudinaryImageUrl, buildCloudinarySrcSet } from "@/shared/utils/cloudinary-url";

interface CloudinaryImageProps extends Pick<ComponentPropsWithoutRef<"img">,
  "className" | "style" | "loading" | "fetchPriority" | "width" | "height"> {
  asset: CloudinaryImageAsset;
  alt: string;
  sizes: string;
  fallbackSrc?: string;
}

export function CloudinaryImage({ asset, ...props }: CloudinaryImageProps) {
  const src = buildCloudinaryImageUrl(asset, 1024);
  return <ImageDelivery key={JSON.stringify([src, asset.width, props.fallbackSrc])}
    asset={asset} src={src} {...props} />;
}

function ImageDelivery({
  asset, src, sizes, fallbackSrc, width = asset.width, height = asset.height, ...props
}: CloudinaryImageProps & { src: string | undefined }) {
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  if (src && !remoteFailed) {
    return <img {...props} width={width} height={height} sizes={sizes}
      srcSet={buildCloudinarySrcSet(asset)} src={src} onError={() => setRemoteFailed(true)} />;
  }

  if (fallbackSrc && !fallbackFailed) {
    return <img {...props} width={width} height={height} src={fallbackSrc}
      onError={() => setFallbackFailed(true)} />;
  }

  return <span className={props.className} style={{ display: "block", ...props.style, aspectRatio: `${width} / ${height}` }}
    role={props.alt ? "img" : undefined} aria-label={props.alt || undefined} aria-hidden={!props.alt} />;
}
