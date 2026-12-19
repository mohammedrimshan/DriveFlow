export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ApiRequest {
  url: `/${string}`;
  method?: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  data?: JsonValue;
  params?: Record<string, string | number | boolean | null | readonly (string | number | boolean)[]>;
  headers?: { Accept?: string; "Content-Type"?: string; "If-Match"?: string };
  authReplay?: "protected-read" | "disabled";
  timeout?: number;
}

export interface ApiQueryResult {
  statusCode: number;
  message: string | null;
  data: JsonValue;
}
