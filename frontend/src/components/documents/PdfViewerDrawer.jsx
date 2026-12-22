import { useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { getDocument, getDocumentDownloadUrl } from "../../api/documents.api.js";
import { parseApiError } from "../../utils/parseApiError.js";
import { Badge } from "../common/Badge.jsx";
import { Button } from "../common/Button.jsx";
import { useToast } from "../common/Toast.jsx";

const getFriendlyPdfError = (error) => {
  const parsed = parseApiError(error);
  if (parsed.status === 401) {
    return "Your session expired. Please sign in again.";
  }
  if (parsed.status === 403) {
    return "You do not have permission to view this document.";
  }
  if (parsed.status === 404) {
    return "This document is unavailable or no longer exists.";
  }
  if (parsed.status === 502 || parsed.status === 504) {
    return "Unable to load this PDF right now. Please try again shortly.";
  }
  return parsed.message || "Unable to load this PDF.";
};

export function PdfViewerDrawer({ activePdf, onClose }) {
  const toast = useToast();
  const [checkState, setCheckState] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  const documentId = activePdf?.documentId || null;
  const page =
    typeof activePdf?.page === "number" &&
    Number.isInteger(activePdf.page) &&
    activePdf.page >= 1
      ? activePdf.page
      : null;

  const url = documentId ? getDocumentDownloadUrl(documentId, page) : "";
  const requestKey = documentId ? `${documentId}:${retryCount}` : "";

  useEffect(() => {
    if (!activePdf) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activePdf, onClose]);

  useEffect(() => {
    if (!documentId) return undefined;

    let active = true;

    getDocument(documentId)
      .then((response) => {
        if (!active) return;
        setCheckState({
          key: requestKey,
          status: "ready",
          filename: response?.document?.filename || null,
          errorMessage: null,
        });
      })
      .catch((error) => {
        if (!active) return;
        const message = getFriendlyPdfError(error);
        setCheckState({
          key: requestKey,
          status: "error",
          filename: null,
          errorMessage: message,
        });
        toast.error(message);
      });

    return () => {
      active = false;
    };
  }, [documentId, requestKey, toast]);

  if (!activePdf) {
    return null;
  }

  const isChecking = checkState?.key !== requestKey;
  const isError = !isChecking && checkState?.status === "error";
  const displayFilename =
    activePdf.filename || checkState?.filename || "Document";

  const handleRetry = () => {
    setCheckState(null);
    setRetryCount((prev) => prev + 1);
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`PDF preview: ${displayFilename}`}
      className="fixed inset-0 z-50 flex flex-col bg-white shadow-2xl dark:bg-slate-900 lg:left-auto lg:w-[520px] lg:max-w-[50vw] lg:border-l lg:border-slate-200 dark:lg:border-slate-800 xl:w-[560px]"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <FileText
            className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
            aria-hidden="true"
          />
          <h2
            title={displayFilename}
            className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            {displayFilename}
          </h2>
          {page != null && (
            <Badge variant="info" className="shrink-0">
              Page {page}
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {url && !isError && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Open in new tab</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF viewer"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isChecking && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-1 flex-col items-center justify-center gap-2 bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300"
        >
          <Loader2
            className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400"
            aria-hidden="true"
          />
          <p className="text-sm font-medium">Loading PDF preview...</p>
        </div>
      )}

      {isError && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-400">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="max-w-sm space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Could not open PDF
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">{checkState.errorMessage}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleRetry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}

      {!isChecking && !isError && url && (
        <>
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
            <span>
              If the preview does not render inline in your browser, use the new
              tab link.
            </span>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded font-medium text-indigo-600 hover:text-indigo-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              Open PDF
            </a>
          </div>
          <div className="min-h-0 flex-1 bg-slate-100 dark:bg-slate-950">
            <iframe
              key={url}
              src={url}
              title={displayFilename}
              className="h-full w-full border-0 bg-white"
            />
          </div>
        </>
      )}
    </div>
  );
}

export default PdfViewerDrawer;
