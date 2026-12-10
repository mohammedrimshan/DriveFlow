import "dotenv/config";

import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(5000),

  API_PREFIX: z
    .string()
    .regex(/^\/[a-zA-Z0-9/_-]+$/)
    .default("/api/v1"),

  MONGODB_URI: z
    .string()
    .trim()
    .min(1, "MongoDB URI is required")
    .refine(
      (value) =>
        value.startsWith("mongodb://") ||
        value.startsWith("mongodb+srv://"),
      "Invalid MongoDB connection URI",
    ),

  CLIENT_URL: z
    .url()
    .refine(
      (value) =>
        value.startsWith("http://") ||
        value.startsWith("https://"),
      "Client URL must use HTTP or HTTPS",
    ),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("Invalid environment configuration:");

  for (const issue of result.error.issues) {
    console.error(
      `${issue.path.join(".")}: ${issue.message}`,
    );
  }

  process.exit(1);
}

export const env = Object.freeze(result.data);

export type EnvConfig = z.infer<typeof envSchema>;