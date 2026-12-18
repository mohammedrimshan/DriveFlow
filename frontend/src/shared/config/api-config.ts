import axios, { type AxiosAdapter, type CreateAxiosDefaults } from "axios";
import { ApiConfigurationError } from "@/shared/api/errors/api-error";

function readApiBaseUrl(value: unknown, production: boolean): string | undefined {
  if (typeof value !== "string") return undefined;

  const input = value.trim();
  const authority = /^https?:\/\/([^/]+)/i.exec(input)?.[1];
  if (!authority || authority.includes("@") || /[\s\\?#]|%(?![\da-f]{2})/i.test(input)) {
    return undefined;
  }

  try {
    const url = new URL(input);
    if (production && url.protocol !== "https:") return undefined;
    return url.href.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

const baseURL = readApiBaseUrl(import.meta.env.VITE_API_BASE_URL, import.meta.env.PROD);

const apiAdapter: AxiosAdapter = async (config) => {
  if (!baseURL) {
    throw new ApiConfigurationError("API requests require a valid VITE_API_BASE_URL.");
  }

  const path = config.url;
  if (config.baseURL !== baseURL || !path || /^(?:\/\/|[a-z][a-z\d+.-]*:)|[\p{Cc}\s\\#]/iu.test(path)) {
    throw new ApiConfigurationError("API requests must use a relative endpoint on the configured API.");
  }

  const destination = new URL(path.replace(/^\//, ""), `${baseURL}/`);
  const base = new URL(`${baseURL}/`);
  if (destination.origin !== base.origin ||
      !destination.pathname.startsWith(base.pathname) ||
      /%(?:2f|5c|25)/i.test(destination.pathname)) {
    throw new ApiConfigurationError("The request destination is outside the configured API.");
  }

  // Preserve the internal config identity used by the response interceptor.
  config.fetchOptions = { ...config.fetchOptions, redirect: "error" };
  return axios.getAdapter("fetch", config)(config);
};

export const apiClientConfig: CreateAxiosDefaults = {
  ...(baseURL && { baseURL }),
  allowAbsoluteUrls: false,
  withCredentials: true,
  timeout: 15_000,
  headers: { Accept: "application/json" },
  adapter: apiAdapter,
};
