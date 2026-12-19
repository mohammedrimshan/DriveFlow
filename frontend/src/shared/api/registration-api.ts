import { createApi } from "@reduxjs/toolkit/query/react";
import { axiosBaseQuery } from "./axios-base-query";
import { registrationCacheBoundary } from "./session/cache-boundary";
import { REGISTRATION_API_TAGS } from "@/shared/constants/api-tags";

export const registrationApi = createApi({
  reducerPath: "registrationApi",
  baseQuery: axiosBaseQuery(async () => (await import("./clients/registration-client")).registrationClient, registrationCacheBoundary, false),
  tagTypes: REGISTRATION_API_TAGS,
  keepUnusedDataFor: 0,
  refetchOnFocus: false,
  refetchOnReconnect: false,
  endpoints: () => ({}),
});
