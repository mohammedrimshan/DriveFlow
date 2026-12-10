import { env } from "./env.config.js";

export const CSRF_CONFIG = {
    ALLOWED_ORIGINS: [
        new URL(env.CLIENT_URL).origin,
    ],

    SAFE_METHODS: [
        "GET",
        "HEAD",
        "OPTIONS",
    ],
} as const;