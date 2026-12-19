import { combineReducers } from "@reduxjs/toolkit";
import { baseApi } from "@/shared/api/base-api";
import { registrationApi } from "@/shared/api/registration-api";

export const rootReducer = combineReducers({
  [baseApi.reducerPath]: baseApi.reducer,
  [registrationApi.reducerPath]: registrationApi.reducer,
});

export type RootState = ReturnType<typeof rootReducer>;
