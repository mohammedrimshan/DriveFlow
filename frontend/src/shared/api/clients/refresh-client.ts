import axios from "axios";
import { apiClientConfig } from "@/shared/config/api-config";
import { API_ENDPOINTS } from "@/shared/constants/api-endpoints";

const refreshClient = axios.create(apiClientConfig);

export function sendAuthRefresh() {
  return refreshClient.request(API_ENDPOINTS.auth.refresh);
}
