import axios from "axios";
import { installRegistrationInterceptor } from "@/shared/api/interceptors/registration-interceptor";
import { apiClientConfig } from "@/shared/config/api-config";

export const registrationClient = axios.create(apiClientConfig);
const uninstall = installRegistrationInterceptor(registrationClient);

if (import.meta.hot) import.meta.hot.dispose(uninstall);
