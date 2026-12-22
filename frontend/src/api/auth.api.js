import apiClient from "./client.js";

const assertRole = (role) => {
  if (role !== "admin" && role !== "employee") {
    throw new Error(`Invalid auth role: ${String(role)}`);
  }
  return role;
};

export const getMe = async () => {
  const { data } = await apiClient.get("/auth/me");
  return data;
};

export const login = async (role, payload) => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(`/auth/${safeRole}/login`, payload);
  return data;
};

export const logout = async (role) => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(`/auth/${safeRole}/logout`);
  return data;
};

export const refresh = async (role = "employee") => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(`/auth/${safeRole}/refresh`);
  return data;
};

export const forgotPassword = async (role, payload) => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(
    `/auth/${safeRole}/forgot-password`,
    payload
  );
  return data;
};

export const verifyOtp = async (role, payload) => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(`/auth/${safeRole}/verify-otp`, payload);
  return data;
};

export const resetPassword = async (role, payload) => {
  const safeRole = assertRole(role);
  const { data } = await apiClient.post(
    `/auth/${safeRole}/reset-password`,
    payload
  );
  return data;
};

// Authenticated in-app co-admin creation only (owner bootstrap stays CLI/Postman)
export const createAdmin = async (payload) => {
  const { data } = await apiClient.post("/auth/admin/create", payload);
  return data;
};
