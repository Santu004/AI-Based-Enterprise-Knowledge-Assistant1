export const DOCUMENT_ERROR_MESSAGES = {
  NO_USABLE_CONTENT:
    "No readable text was found in this PDF (for example, a blank or image-only scanned file).",
  INGEST_FAILED:
    "Processing failed while indexing this document. Try deleting and re-uploading it.",
  INGEST_TIMEOUT:
    "Processing timed out while analyzing this PDF. Try re-uploading it.",
  PROCESSING_TIMEOUT:
    "Processing stalled and timed out. Please delete and re-upload this document.",
};

export const getDocumentErrorMessage = (errorCode) => {
  if (!errorCode) {
    return null;
  }
  const normalized = String(errorCode).trim();
  return (
    DOCUMENT_ERROR_MESSAGES[normalized] ||
    "Document processing failed. Please delete and re-upload."
  );
};
