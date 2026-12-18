import { createApi } from "@reduxjs/toolkit/query/react";
import { axiosBaseQuery } from "./axios-base-query";
import { accountCacheBoundary } from "./session/cache-boundary";
import { ACCOUNT_API_TAGS } from "@/shared/constants/api-tags";

export const baseApi = createApi({
  reducerPath: "baseApi",
  baseQuery: axiosBaseQuery(async () => (await import("./clients/auth-client")).authClient, accountCacheBoundary, true),
  tagTypes: ACCOUNT_API_TAGS,
  keepUnusedDataFor: 60,
  refetchOnFocus: false,
  refetchOnReconnect: false,
  endpoints: () => ({}),
});
