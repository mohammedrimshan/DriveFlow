const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();

export const CLOUDINARY_CLOUD_NAME =
  cloudName && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cloudName) ? cloudName : undefined;
