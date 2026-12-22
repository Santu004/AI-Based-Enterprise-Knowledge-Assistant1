export const PASSWORD_MIN_CODE_POINTS = 12;
export const PASSWORD_MAX_UTF8_BYTES = 72;
export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 100;
export const EMP_ID_MAX_LENGTH = 64;
export const DEPARTMENT_MAX_LENGTH = 100;
export const MAX_PDF_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_EXCEL_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const utf8Encoder = new TextEncoder();

export const getCodePointLength = (value) =>
  Array.from(typeof value === "string" ? value : "").length;

export const getUtf8ByteLength = (value) =>
  utf8Encoder.encode(typeof value === "string" ? value : "").length;

export const validatePassword = (password) => {
  const str = typeof password === "string" ? password : "";
  const codePointCount = getCodePointLength(str);
  const byteLength = getUtf8ByteLength(str);

  if (typeof password !== "string" || str.length === 0) {
    return {
      valid: false,
      message: "New password is required",
      codePointCount,
      byteLength,
    };
  }

  if (codePointCount < PASSWORD_MIN_CODE_POINTS) {
    return {
      valid: false,
      message: `New password must be at least ${PASSWORD_MIN_CODE_POINTS} characters long`,
      codePointCount,
      byteLength,
    };
  }

  if (byteLength > PASSWORD_MAX_UTF8_BYTES) {
    return {
      valid: false,
      message: `New password must be at most ${PASSWORD_MAX_UTF8_BYTES} bytes long`,
      codePointCount,
      byteLength,
    };
  }

  return {
    valid: true,
    codePointCount,
    byteLength,
  };
};

export const validateName = (name) => {
  if (typeof name !== "string") {
    return { valid: false, message: "Name is required" };
  }
  const trimmed = name.trim();
  if (trimmed.length < NAME_MIN_LENGTH) {
    return {
      valid: false,
      message: `Name must be at least ${NAME_MIN_LENGTH} characters`,
    };
  }
  if (trimmed.length > NAME_MAX_LENGTH) {
    return {
      valid: false,
      message: `Name must be at most ${NAME_MAX_LENGTH} characters`,
    };
  }
  return { valid: true };
};

export const validateEmail = (email) => {
  if (typeof email !== "string" || !email.trim()) {
    return { valid: false, message: "Email is required" };
  }
  const normalized = email.trim().toLowerCase();
  if (!EMAIL_RE.test(normalized)) {
    return { valid: false, message: "Invalid email address" };
  }
  return { valid: true };
};

export const validateEmpId = (empId) => {
  if (typeof empId === "number") {
    return Number.isFinite(empId)
      ? { valid: true }
      : { valid: false, message: "Employee ID must be a valid number" };
  }
  if (typeof empId !== "string" || !empId.trim()) {
    return { valid: false, message: "Employee ID is required" };
  }
  if (empId.trim().length > EMP_ID_MAX_LENGTH) {
    return {
      valid: false,
      message: `Employee ID must be at most ${EMP_ID_MAX_LENGTH} characters`,
    };
  }
  return { valid: true };
};

export const validateDepartment = (department) => {
  if (department === undefined || department === null || department === "") {
    return { valid: true };
  }
  if (typeof department !== "string") {
    return { valid: false, message: "Department must be a string" };
  }
  if (department.trim().length > DEPARTMENT_MAX_LENGTH) {
    return {
      valid: false,
      message: `Department must be at most ${DEPARTMENT_MAX_LENGTH} characters`,
    };
  }
  return { valid: true };
};

export const validatePdfFile = (file) => {
  if (!file) {
    return { valid: false, message: "PDF file is required" };
  }
  const lowerName = String(file.name || "").toLowerCase();
  if (!lowerName.endsWith(".pdf")) {
    return { valid: false, message: "Only .pdf files are allowed" };
  }
  if (file.type && file.type !== "application/pdf") {
    return { valid: false, message: "Only application/pdf files are allowed" };
  }
  if (file.size <= 0) {
    return { valid: false, message: "PDF file is empty" };
  }
  if (file.size > MAX_PDF_UPLOAD_BYTES) {
    return { valid: false, message: "PDF file must be 20 MB or smaller" };
  }
  return { valid: true };
};

export const validateExcelFile = (file) => {
  if (!file) {
    return { valid: false, message: "Excel (.xlsx) file is required" };
  }
  const lowerName = String(file.name || "").toLowerCase();
  if (lowerName.endsWith(".xls")) {
    return {
      valid: false,
      message: "Legacy .xls files are not supported. Please upload a .xlsx file",
    };
  }
  if (!lowerName.endsWith(".xlsx")) {
    return { valid: false, message: "Only .xlsx files are allowed" };
  }
  if (file.size <= 0) {
    return { valid: false, message: "Excel file is empty" };
  }
  if (file.size > MAX_EXCEL_UPLOAD_BYTES) {
    return { valid: false, message: "Excel file must be 2 MiB or smaller" };
  }
  return { valid: true };
};
