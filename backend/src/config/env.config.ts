import { config } from "dotenv";
import { z } from "zod";

export const coursePackagesEnabledSchema = z.enum(["true", "false"]).transform((value) => value === "true").default(false);

if (process.env.NODE_ENV !== "test") {
  config();
}


const envSchema = z
  .object({
    // Application Configuration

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

    STUDENT_SELF_REGISTRATION_ENABLED: z.stringbool({
      truthy: ["true"],
      falsy: ["false"],
    }).default(false),

    COURSE_PACKAGES_ENABLED: coursePackagesEnabledSchema,
    STUDENT_MOBILE_REGISTRATION_ENABLED: coursePackagesEnabledSchema,
    ADMISSION_PAYMENTS_ENABLED: coursePackagesEnabledSchema,

    // Database Configuration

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

    // Client Configuration

    CLIENT_URL: z.url().refine(
      (value) =>
        value.startsWith("http://") ||
        value.startsWith("https://"),
      "Client URL must use HTTP or HTTPS",
    ),

    // JWT Configuration

    JWT_ACCESS_SECRET: z
      .string()
      .regex(
        /^[a-fA-F0-9]{128}$/,
        "Access secret must be a 128-character hexadecimal string",
      ),

    JWT_REFRESH_SECRET: z
      .string()
      .regex(
        /^[a-fA-F0-9]{128}$/,
        "Refresh secret must be a 128-character hexadecimal string",
      ),

    JWT_ACCESS_EXPIRES_IN_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(900),

    JWT_REFRESH_EXPIRES_IN_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(604800),

    JWT_ISSUER: z
      .string()
      .trim()
      .min(1)
      .default("driveflow-api"),

    JWT_AUDIENCE: z
      .string()
      .trim()
      .min(1)
      .default("driveflow-client"),

    // Password Configuration

    BCRYPT_SALT_ROUNDS: z.coerce
      .number()
      .int()
      .min(10)
      .max(14)
      .default(12),

    // Super Admin Seeder Configuration

    SUPER_ADMIN_EMAIL: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(
        z.email({
          error: "Invalid Super Admin email address",
        }),
      )
      .optional(),

    SUPER_ADMIN_PASSWORD: z
      .string()
      .min(
        16,
        "Super Admin password must contain at least 16 characters",
      )
      .refine(
        (password) => Buffer.byteLength(password, "utf8") <= 72,
        {
          message: "Super Admin password must not exceed 72 bytes",
        },
      )
      .optional(),
  })

  // Ensure access and refresh secrets are different

  .refine(
    (data) => data.JWT_ACCESS_SECRET !== data.JWT_REFRESH_SECRET,
    {
      message: "Access and refresh token secrets must be different",
      path: ["JWT_REFRESH_SECRET"],
    },
  )

  // Ensure refresh token expiry is greater than access token expiry

  .refine(
    (data) =>
      data.JWT_REFRESH_EXPIRES_IN_SECONDS >
      data.JWT_ACCESS_EXPIRES_IN_SECONDS,
    {
      message:
        "Refresh token expiry must be greater than access token expiry",
      path: ["JWT_REFRESH_EXPIRES_IN_SECONDS"],
    },
  );

// Validate environment variables

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("Invalid environment configuration:");

  for (const issue of result.error.issues) {
    console.error(`${issue.path.join(".")}: ${issue.message}`);
  }

  process.exit(1);
}

// Export validated and immutable environment configuration

export const env = Object.freeze(result.data);

export type EnvConfig = z.infer<typeof envSchema>;
