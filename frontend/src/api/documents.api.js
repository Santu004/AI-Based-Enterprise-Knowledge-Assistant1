import apiClient from "./client.js";

export const PDF_UPLOAD_TIMEOUT_MS = 180000;

export const listDocuments = async (params = {}) => {
  const { data } = await apiClient.get("/documents", { params });
  return data;
};

export const getDocument = async (id) => {
  const { data } = await apiClient.get(`/documents/${encodeURIComponent(id)}`);
  return data;
};

export const uploadDocument = async (file, { onUploadProgress } = {}) => {
  const formData = new FormData();
  formData.append("file", file);

  const response = await apiClient.post("/documents", formData, {
    timeout: PDF_UPLOAD_TIMEOUT_MS,
    onUploadProgress,
  });
  return {
    status: response.status,
    data: response.data,
  };
};

export const deleteDocument = async (id) => {
  const { data } = await apiClient.delete(
    `/documents/${encodeURIComponent(id)}`
  );
  return data;
};

export const getDocumentDownloadUrl = (documentId, page = null) => {
  if (!documentId) {
    return "";
  }
  const base = `/api/documents/${encodeURIComponent(documentId)}/download`;
  if (typeof page === "number" && Number.isInteger(page) && page >= 1) {
    return `${base}#page=${page}`;
  }
  return base;
};
