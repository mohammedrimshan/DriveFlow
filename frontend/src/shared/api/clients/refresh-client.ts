import axios from "axios";
import { apiClientConfig } from "@/shared/config/api-config";
import { API_ENDPOINTS } from "@/shared/constants/api-endpoints";

const refreshClient = axios.create(apiClientConfig);

export function sendAuthRefresh() {
  return refreshClient.request(API_ENDPOINTS.auth.refresh);
}

// Called only by the serialized account transition services.
export function sendAuthLogin(data: { email?: string; phone?: string; password: string }) {
  return refreshClient.request<unknown>({ ...API_ENDPOINTS.auth.login, data });
}

export function sendAuthLogout() {
  return refreshClient.request<unknown>(API_ENDPOINTS.auth.logout);
}
