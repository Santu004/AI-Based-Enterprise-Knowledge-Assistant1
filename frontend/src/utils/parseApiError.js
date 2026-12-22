const FIELD_ERROR_RE = /^([A-Za-z0-9_.]+):\s+(.+)$/;

/**
 * Parse backend error responses, including validate.middleware.js errors
 * formatted as "field: message; field2: message2".
 */
export const parseApiError = (error) => {
  const status = error?.response?.status ?? null;
  const requestId = error?.response?.headers?.["x-request-id"] ?? null;
  const rawMessage =
    (typeof error?.response?.data?.message === "string" &&
      error.response.data.message.trim()) ||
    (typeof error?.message === "string" && error.message.trim()) ||
    "Something went wrong";

  const fieldErrors = {};
  const bannerParts = [];

  for (const segment of rawMessage.split("; ")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;

    const match = FIELD_ERROR_RE.exec(trimmed);
    if (match) {
      const [, field, msg] = match;
      if (fieldErrors[field]) {
        fieldErrors[field] = `${fieldErrors[field]}; ${msg}`;
      } else {
        fieldErrors[field] = msg;
      }
    } else {
      bannerParts.push(trimmed);
    }
  }

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const message =
    bannerParts.length > 0
      ? bannerParts.join("; ")
      : hasFieldErrors
        ? "Please fix the highlighted fields."
        : rawMessage;

  return {
    message,
    fieldErrors,
    status,
    requestId,
  };
};
