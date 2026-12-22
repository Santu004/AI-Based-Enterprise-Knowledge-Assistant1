import { useRef, useState } from "react";
import { AlertCircle, FileUp, Loader2, Upload, X } from "lucide-react";
import { uploadDocument } from "../../api/documents.api.js";
import { getDocumentErrorMessage } from "../../utils/errors.js";
import { formatBytes } from "../../utils/format.js";
import { parseApiError } from "../../utils/parseApiError.js";
import {
  MAX_PDF_UPLOAD_BYTES,
  validatePdfFile,
} from "../../utils/validation.js";
import { Button } from "../common/Button.jsx";
import { useToast } from "../common/Toast.jsx";

export function DocumentUploadZone({ onUploaded }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingFileName, setUploadingFileName] = useState("");
  const [error, setError] = useState(null);

  const resetFileInput = () => {
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const handleFile = async (file) => {
    if (isUploading) return;

    const validation = validatePdfFile(file);
    if (!validation.valid) {
      setError({ message: validation.message, status: null, requestId: null });
      resetFileInput();
      return;
    }

    setError(null);
    setIsUploading(true);
    setUploadProgress(0);
    setUploadingFileName(file.name);

    try {
      const { status, data } = await uploadDocument(file, {
        onUploadProgress: (progressEvent) => {
          if (progressEvent?.total) {
            const pct = Math.min(
              100,
              Math.round((progressEvent.loaded * 100) / progressEvent.total)
            );
            setUploadProgress(pct);
          }
        },
      });

      setUploadProgress(100);

      if (status === 202) {
        toast.success("Document uploaded and queued for processing.");
      } else if (status === 201) {
        toast.success("Document uploaded and processed successfully.");
      } else {
        toast.success("Document uploaded successfully.");
      }

      onUploaded?.(data?.document || null);
    } catch (err) {
      const parsed = parseApiError(err);
      const errorCode = err?.response?.data?.code || err?.response?.data?.error;
      let message = parsed.message;

      if (parsed.status === 422) {
        if (
          errorCode === "NO_USABLE_CONTENT" ||
          parsed.message === "NO_USABLE_CONTENT"
        ) {
          message = getDocumentErrorMessage("NO_USABLE_CONTENT");
        } else if (!message) {
          message = getDocumentErrorMessage("NO_USABLE_CONTENT");
        }
      } else if (parsed.status === 429) {
        message =
          message || "Too many upload requests. Please wait a moment and try again.";
      } else if (parsed.status === 502 || parsed.status === 504) {
        message =
          message || "Upload service is temporarily unavailable. Please try again.";
      } else if (!message) {
        message = "Failed to upload document. Please try again.";
      }

      setError({
        message,
        status: parsed.status,
        requestId: parsed.requestId,
      });
    } finally {
      setIsUploading(false);
      setUploadingFileName("");
      setUploadProgress(0);
      resetFileInput();
    }
  };

  const handleInputChange = (event) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      setError({
        message: "Please upload one PDF file at a time.",
        status: null,
        requestId: null,
      });
      resetFileInput();
      return;
    }
    handleFile(files[0]);
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;

    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      setError({
        message: "Please upload one PDF file at a time.",
        status: null,
        requestId: null,
      });
      return;
    }
    handleFile(files[0]);
  };

  const openFilePicker = () => {
    if (!isUploading) {
      inputRef.current?.click();
    }
  };

  return (
    <section aria-label="Upload PDF document" className="space-y-3">
      <div
        role="button"
        tabIndex={isUploading ? -1 : 0}
        aria-disabled={isUploading}
        onClick={openFilePicker}
        onKeyDown={(event) => {
          if (isUploading) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFilePicker();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 ${
          isUploading
            ? "cursor-wait border-indigo-200 bg-indigo-50/40 dark:border-indigo-800/70 dark:bg-indigo-950/30"
            : isDragging
              ? "cursor-copy border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/50"
              : "cursor-pointer border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50/80 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-indigo-500 dark:hover:bg-slate-800/60"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          disabled={isUploading}
          onChange={handleInputChange}
          className="sr-only"
          aria-label="Choose a PDF file to upload"
        />

        {isUploading ? (
          <div className="w-full max-w-md space-y-3">
            <div className="flex items-center justify-center gap-2 text-sm font-medium text-indigo-700 dark:text-indigo-300">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span className="truncate">Uploading {uploadingFileName}</span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadProgress}
              aria-label="PDF upload progress"
              className="h-2 w-full overflow-hidden rounded-full bg-indigo-100 dark:bg-indigo-950"
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-150 dark:bg-indigo-400"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {uploadProgress}% uploaded — please keep this page open until the
              upload completes.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
              <FileUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Drag and drop a PDF here, or click to browse
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              PDF only (application/pdf) · Maximum{" "}
              {formatBytes(MAX_PDF_UPLOAD_BYTES)}
            </p>
            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  openFilePicker();
                }}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Select PDF
              </Button>
            </div>
          </>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="break-words">{error.message}</p>
              {error.status >= 500 && error.requestId && (
                <p className="font-mono text-xs text-red-700/80 dark:text-red-300/80">
                  Request ID: {error.requestId}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss upload error"
            className="shrink-0 rounded p-0.5 text-red-600/70 hover:bg-red-100 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:bg-red-900/50 dark:hover:text-red-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}

export default DocumentUploadZone;
