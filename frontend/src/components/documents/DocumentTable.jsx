import { useState } from "react";
import { AlertCircle, Eye, FileText, Loader2, Trash2 } from "lucide-react";
import { getDocumentErrorMessage } from "../../utils/errors.js";
import { formatBytes, formatDate } from "../../utils/format.js";
import { Badge } from "../common/Badge.jsx";
import { Button } from "../common/Button.jsx";
import { Modal } from "../common/Modal.jsx";

function DocumentStatusBadge({ status }) {
  if (status === "completed") {
    return <Badge variant="success">Completed</Badge>;
  }
  if (status === "failed") {
    return <Badge variant="danger">Failed</Badge>;
  }
  return (
    <Badge variant="warning">
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      Processing
    </Badge>
  );
}

const getUploaderLabel = (uploadedBy) => {
  if (!uploadedBy) return "—";
  if (typeof uploadedBy === "object") {
    return uploadedBy.name || uploadedBy.email || "Admin";
  }
  return "Admin";
};

const getCountDisplay = (doc, value) => {
  if (doc.status === "processing") return "—";
  return typeof value === "number" ? value : 0;
};

export function DocumentTable({
  documents,
  isAdmin,
  onViewPdf,
  onDeleteConfirmed,
  deletingId = null,
}) {
  const [pendingDelete, setPendingDelete] = useState(null);

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    await onDeleteConfirmed?.(target);
    setPendingDelete(null);
  };

  const renderActions = (doc) => {
    const canView = isAdmin || doc.status === "completed";
    const isProcessing = doc.status === "processing";
    const isDeletingThis = deletingId === doc._id;

    return (
      <div className="flex items-center justify-end gap-1.5">
        {canView && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onViewPdf?.({
                documentId: doc._id,
                filename: doc.filename,
                page: null,
              })
            }
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            View PDF
          </Button>
        )}

        {isAdmin && (
          <Button
            variant="ghost"
            size="sm"
            disabled={isProcessing || isDeletingThis}
            loading={isDeletingThis}
            title={
              isProcessing
                ? "Cannot delete while document is processing"
                : `Delete ${doc.filename}`
            }
            aria-label={
              isProcessing
                ? `Cannot delete ${doc.filename} while document is processing`
                : `Delete ${doc.filename}`
            }
            onClick={() => setPendingDelete(doc)}
            className="text-red-600 hover:bg-red-50 hover:text-red-700 disabled:text-slate-400 disabled:hover:bg-transparent dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300 dark:disabled:text-slate-600"
          >
            {!isDeletingThis && <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
            Delete
          </Button>
        )}
      </div>
    );
  };

  const renderAdminError = (doc) => {
    if (!isAdmin || doc.status !== "failed" || !doc.error) {
      return null;
    }
    return (
      <p className="mt-1 flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{getDocumentErrorMessage(doc.error)}</span>
      </p>
    );
  };

  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 md:block">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Document
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Size
                </th>
                <th scope="col" className="px-4 py-3">
                  Pages
                </th>
                <th scope="col" className="px-4 py-3">
                  Chunks
                </th>
                <th scope="col" className="px-4 py-3">
                  Uploaded By
                </th>
                <th scope="col" className="px-4 py-3">
                  Uploaded
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-800 dark:bg-slate-900">
              {documents.map((doc) => (
                <tr key={doc._id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="max-w-xs px-4 py-3">
                    <div className="flex items-start gap-2">
                      <FileText
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p
                          title={doc.filename}
                          className="truncate font-medium text-slate-900 dark:text-slate-100"
                        >
                          {doc.filename}
                        </p>
                        {renderAdminError(doc)}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <DocumentStatusBadge status={doc.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {formatBytes(doc.size)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {getCountDisplay(doc, doc.pages)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {getCountDisplay(doc, doc.chunks)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {getUploaderLabel(doc.uploadedBy)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {formatDate(doc.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {renderActions(doc)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3 md:hidden">
        {documents.map((doc) => (
          <article
            key={doc._id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <FileText
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                    {doc.filename}
                  </p>
                  {renderAdminError(doc)}
                </div>
              </div>
              <DocumentStatusBadge status={doc.status} />
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Size</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {formatBytes(doc.size)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Uploaded</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {formatDate(doc.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Pages</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {getCountDisplay(doc, doc.pages)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Chunks</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {getCountDisplay(doc, doc.chunks)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Uploaded By</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {getUploaderLabel(doc.uploadedBy)}
                </dd>
              </div>
            </dl>

            <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              {renderActions(doc)}
            </div>
          </article>
        ))}
      </div>

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => {
          if (!deletingId) {
            setPendingDelete(null);
          }
        }}
        title="Delete document?"
        description="This action permanently removes the file and its indexed knowledge."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={Boolean(deletingId)}
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={Boolean(
                pendingDelete && deletingId === pendingDelete._id
              )}
              onClick={handleConfirmDelete}
            >
              Delete Document
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Are you sure you want to delete{" "}
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {pendingDelete?.filename}
          </span>
          ? Its indexed knowledge chunks will also be permanently removed and
          will no longer appear in chat answers.
        </p>
      </Modal>
    </>
  );
}

export default DocumentTable;
