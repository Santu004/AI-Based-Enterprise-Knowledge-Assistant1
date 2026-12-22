import apiClient from "./client.js";

const EXCEL_IMPORT_TIMEOUT_MS = 120000;

export const isEmployeeImportFlagEnabled = () =>
  import.meta.env.VITE_ENABLE_EMPLOYEE_IMPORT === "true";

export const listEmployees = async (params = {}) => {
  const { data } = await apiClient.get("/employees", { params });
  return data;
};

export const createEmployee = async (payload) => {
  const { data } = await apiClient.post("/employees", payload);
  return data;
};

export const updateEmployeeStatus = async (id, isActive) => {
  const { data } = await apiClient.patch(
    `/employees/${encodeURIComponent(id)}/status`,
    { isActive }
  );
  return data;
};

export const importEmployees = async (file) => {
  const formData = new FormData();
  formData.append("file", file);

  const { data } = await apiClient.post("/employees/import", formData, {
    timeout: EXCEL_IMPORT_TIMEOUT_MS,
  });
  return data;
};
