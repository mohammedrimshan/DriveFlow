import { z } from "zod";
import { ErrorMessage } from "../../shared/constants/enums/index.js";

const configuration = z.strictObject({ cloudName: z.string().regex(/^[a-zA-Z0-9_-]+$/), apiKey: z.string().min(1), apiSecret: z.string().min(1) });
export type PrivateCloudinaryConfig = z.infer<typeof configuration>;
export function parsePrivateCloudinaryConfig(settings: NodeJS.ProcessEnv): PrivateCloudinaryConfig {
  const result = configuration.safeParse({ cloudName: settings.CLOUDINARY_CLOUD_NAME, apiKey: settings.CLOUDINARY_API_KEY, apiSecret: settings.CLOUDINARY_API_SECRET });
  if (!result.success) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  return result.data;
}
