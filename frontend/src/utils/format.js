export { getDocumentDownloadUrl } from "../api/documents.api.js";

export const formatBytes = (bytes) => {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num < 0) return "0 B";
  if (num < 1024) return `${num} B`;
  const units = ["KB", "MB", "GB"];
  let value = num / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
};

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

export const formatDateTime = (value) => {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
};

export const formatDate = (value) => {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateFormatter.format(date);
};

export const formatCitationLabel = (source) => {
  if (!source) return "";
  const filename = source.filename || "Document";
  if (
    typeof source.page === "number" &&
    Number.isInteger(source.page) &&
    source.page >= 1
  ) {
    return `${filename} · Page ${source.page}`;
  }
  return filename;
};
