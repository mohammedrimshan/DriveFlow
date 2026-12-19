import { baseApi } from "@/shared/api/base-api";
import { API_ENDPOINTS } from "@/shared/constants/api-endpoints";
import { API_ERROR_MESSAGES } from "@/shared/constants/messages";
import { authUserSchema, type AuthUser } from "../schemas/auth-user-schema";

export const currentUserApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    currentUser: build.query<AuthUser, { expectedId: string } | void>({
      serializeQueryArgs: ({ endpointName }) => endpointName,
      async queryFn(arg, _api, _options, baseQuery) {
        const result = await baseQuery({ ...API_ENDPOINTS.auth.me, authReplay: "protected-read" });
        if (result.error) return { error: result.error };
        const user = authUserSchema.safeParse(result.data.data);
        if (result.data.statusCode !== 200 || !user.success) {
          return { error: { kind: "unexpected", message: API_ERROR_MESSAGES.malformedResponse } };
        }
        if (user.data.accountStatus !== "ACTIVE") {
          return { error: { kind: "http", statusCode: 403, errorCode: "ACCOUNT_BLOCKED", message: API_ERROR_MESSAGES.http } };
        }
        if (arg && user.data.id !== arg.expectedId) {
          return { error: { kind: "session-changed", message: API_ERROR_MESSAGES.sessionChanged } };
        }
        return { data: user.data };
      },
      providesTags: ["CurrentUser"],
    }),
  }),
});
