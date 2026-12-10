import type { CorsOptions } from "cors";

import { env } from "./env.config.js";

export const CORS_CONFIG: CorsOptions = {
    origin: new URL(env.CLIENT_URL).origin,

    credentials: true,

    methods: [
        "GET",
        "HEAD",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],

    allowedHeaders: [
        "Content-Type",
        "Authorization",
    ],

    exposedHeaders: [
        "RateLimit",
        "RateLimit-Policy",
        "Retry-After",
    ],

    maxAge: 600,

    optionsSuccessStatus: 204,
};