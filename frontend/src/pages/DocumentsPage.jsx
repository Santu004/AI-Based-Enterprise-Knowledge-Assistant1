import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { deleteDocument, listDocuments } from "../api/documents.api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { usePdfViewer } from "../components/layout/AppShell.jsx";
import { DocumentTable } from "../components/documents/DocumentTable.jsx";
import { DocumentUploadZone } from "../components/documents/DocumentUploadZone.jsx";
import { Badge } from "../components/common/Badge.jsx";
import { Button } from "../components/common/Button.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { useToast } from "../components/common/Toast.jsx";
import { useDocumentPolling } from "../hooks/useDocumentPolling.js";
import { parseApiError } from "../utils/parseApiError.js";

const PAGE_LIMIT = 20;

function DocumentsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading documents"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4 p-4">
            <div className="flex-1 space-y-2">
              <div className="h-4 w-56 max-w-full animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
              <div className="h-3 w-32 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="h-6 w-20 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
            <div className="hidden h-8 w-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DocumentsPage() {
  const { isAdmin } = useAuth();
  const { openPdf } = usePdfViewer();
  const toast = useToast();

  const [documents, setDocuments] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDocuments = useCallback(
    async ({ targetPage, silent = false }) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;

      try {
        const data = await listDocuments({
          page: targetPage,
          limit: PAGE_LIMIT,
        });
        if (!mountedRef.current || requestSeqRef.current !== seq) return;

        const nextDocs = Array.isArray(data?.documents) ? data.documents : [];
        const nextPagination = {
          page: data?.pagination?.page ?? targetPage,
          limit: data?.pagination?.limit ?? PAGE_LIMIT,
          total: data?.pagination?.total ?? nextDocs.length,
          totalPages: Math.max(1, data?.pagination?.totalPages ?? 1),
        };

        setDocuments(nextDocs);
        setPagination(nextPagination);
        setError(null);
      } catch (err) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        if (!silent) {
          const parsed = parseApiError(err);
          setError({
            message: parsed.message || "Failed to load documents.",
            status: parsed.status,
            requestId: parsed.requestId,
          });
        }
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    listDocuments({ page, limit: PAGE_LIMIT })
      .then((data) => {
        if (!active || requestSeqRef.current !== seq) return;
        const nextDocs = Array.isArray(data?.documents) ? data.documents : [];
        setDocuments(nextDocs);
        setPagination({
          page: data?.pagination?.page ?? page,
          limit: data?.pagination?.limit ?? PAGE_LIMIT,
          total: data?.pagination?.total ?? nextDocs.length,
          totalPages: Math.max(1, data?.pagination?.totalPages ?? 1),
        });
        setError(null);
      })
      .catch((err) => {
        if (!active || requestSeqRef.current !== seq) return;
        const parsed = parseApiError(err);
        setError({
          message: parsed.message || "Failed to load documents.",
          status: parsed.status,
          requestId: parsed.requestId,
        });
      })
      .finally(() => {
        if (active && requestSeqRef.current === seq) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [page]);

  const hasProcessing = documents.some((doc) => doc.status === "processing");

  const handlePoll = useCallback(() => {
    loadDocuments({ targetPage: page, silent: true });
  }, [loadDocuments, page]);

  useDocumentPolling({
    hasProcessing,
    onPoll: handlePoll,
    intervalMs: 5000,
  });

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    loadDocuments({ targetPage: page, silent: false });
  };

  const handleRetry = () => {
    setIsLoading(true);
    setError(null);
    loadDocuments({ targetPage: page, silent: false });
  };

  const handleUploaded = () => {
    if (page === 1) {
      setIsRefreshing(true);
      loadDocuments({ targetPage: 1, silent: false });
    } else {
      setIsLoading(true);
      setPage(1);
    }
  };

  const handlePageChange = (nextPage) => {
    if (nextPage < 1 || nextPage > pagination.totalPages || nextPage === page) {
      return;
    }
    setIsLoading(true);
    setPage(nextPage);
  };

  const handleDeleteConfirmed = async (doc) => {
    setDeletingId(doc._id);
    try {
      await deleteDocument(doc._id);
      toast.success(`Deleted "${doc.filename}".`);

      if (documents.length === 1 && page > 1) {
        setIsLoading(true);
        setPage(page - 1);
      } else {
        setIsRefreshing(true);
        await loadDocuments({ targetPage: page, silent: false });
      }
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.status === 409) {
        toast.warning("Document is still processing and cannot be deleted yet.");
        setIsRefreshing(true);
        await loadDocuments({ targetPage: page, silent: true });
      } else if (parsed.status === 404) {
        toast.info("This document was already removed.");
        setIsRefreshing(true);
        await loadDocuments({ targetPage: page, silent: true });
      } else if (parsed.status === 502) {
        toast.error(
          parsed.message ||
            "Failed to delete document from storage. Please try again."
        );
      } else {
        toast.error(parsed.message || "Failed to delete document.");
      }
    } finally {
      if (mountedRef.current) {
        setDeletingId(null);
      }
    }
  };

  const totalLabel =
    pagination.total === 1 ? "1 document" : `${pagination.total} documents`;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Knowledge Base
            </h1>
            <Badge variant="neutral">{totalLabel}</Badge>
            {hasProcessing && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"
              >
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Auto-updating...
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isAdmin
              ? "Upload, monitor indexing status, preview, and manage your company PDF documents."
              : "Browse and preview completed company documents available for chat queries."}
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          disabled={isLoading || isRefreshing}
          onClick={handleManualRefresh}
        >
          <RefreshCw
            className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {isAdmin && <DocumentUploadZone onUploaded={handleUploaded} />}

      {isLoading ? (
        <DocumentsSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center dark:border-red-800/80 dark:bg-red-950/50"
        >
          <AlertCircle className="h-8 w-8 text-red-600 dark:text-red-400" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900 dark:text-red-200">
              Could not load documents
            </h2>
            <p className="text-sm text-red-700 dark:text-red-300">{error.message}</p>
            {error.status >= 500 && error.requestId && (
              <p className="font-mono text-xs text-red-700/80 dark:text-red-300/80">
                Request ID: {error.requestId}
              </p>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={handleRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={
            isAdmin
              ? "No documents uploaded yet"
              : "No documents available yet"
          }
          description={
            isAdmin
              ? "Upload a PDF document above to index it into your company's knowledge base."
              : "Once your administrator uploads and processes company documents, they will appear here."
          }
        />
      ) : (
        <div className="space-y-4">
          <DocumentTable
            documents={documents}
            isAdmin={isAdmin}
            onViewPdf={openPdf}
            onDeleteConfirmed={handleDeleteConfirmed}
            deletingId={deletingId}
          />

          {pagination.totalPages > 1 && (
            <nav
              aria-label="Documents pagination"
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={pagination.page <= 1 || isRefreshing}
                onClick={() => handlePageChange(pagination.page - 1)}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </Button>

              <span className="text-slate-600 dark:text-slate-400">
                Page <span className="font-medium text-slate-900 dark:text-slate-100">{pagination.page}</span>{" "}
                of{" "}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {pagination.totalPages}
                </span>
              </span>

              <Button
                variant="secondary"
                size="sm"
                disabled={
                  pagination.page >= pagination.totalPages || isRefreshing
                }
                onClick={() => handlePageChange(pagination.page + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
