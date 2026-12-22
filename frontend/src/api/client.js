import axios from "axios";

const DEFAULT_TIMEOUT_MS = 45000;

const EXCLUDED_REFRESH_PATH_RE =
  /^\/auth\/(admin|employee)\/(login|refresh|logout|forgot-password|verify-otp|reset-password)(?:\?.*)?$/;

let authConfig = {
  getRole: () => null,
  onAuthFailure: () => {},
};

let refreshPromise = null;
let authFailureNotified = false;

export const configureApiAuth = ({ getRole, onAuthFailure } = {}) => {
  authConfig = {
    getRole: typeof getRole === "function" ? getRole : () => null,
    onAuthFailure:
      typeof onAuthFailure === "function" ? onAuthFailure : () => {},
  };
  authFailureNotified = false;
};

export const resetAuthInterceptorState = () => {
  refreshPromise = null;
  authFailureNotified = false;
};

const normalizeUrlPath = (url = "") => {
  if (!url) return "";
  if (url.startsWith("/api/")) {
    return url.slice(4);
  }
  return url.startsWith("/") ? url : `/${url}`;
};

const isRefreshExcluded = (url) =>
  EXCLUDED_REFRESH_PATH_RE.test(normalizeUrlPath(url));

const getRefreshRole = () => {
  const role = authConfig.getRole?.();
  return role === "admin" || role === "employee" ? role : "employee";
};

export const apiClient = axios.create({
  baseURL: "/api",
  withCredentials: true,
  timeout: DEFAULT_TIMEOUT_MS,
});

const performSingleFlightRefresh = () => {
  if (!refreshPromise) {
    const role = getRefreshRole();
    refreshPromise = apiClient
      .post(`/auth/${role}/refresh`)
      .then((res) => {
        authFailureNotified = false;
        return res;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const originalConfig = error?.config;

    if (
      status !== 401 ||
      !originalConfig ||
      originalConfig._retry ||
      isRefreshExcluded(originalConfig.url)
    ) {
      return Promise.reject(error);
    }

    originalConfig._retry = true;

    try {
      await performSingleFlightRefresh();
      return apiClient(originalConfig);
    } catch (refreshError) {
      if (!authFailureNotified) {
        authFailureNotified = true;
        authConfig.onAuthFailure?.(refreshError);
      }
      return Promise.reject(refreshError);
    }
  }
);

export default apiClient;
