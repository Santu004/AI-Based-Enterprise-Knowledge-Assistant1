import { useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { importEmployees } from "../../api/employees.api.js";
import { formatBytes } from "../../utils/format.js";
import { parseApiError } from "../../utils/parseApiError.js";
import {
  MAX_EXCEL_UPLOAD_BYTES,
  validateExcelFile,
} from "../../utils/validation.js";
import { Badge } from "../common/Badge.jsx";
import { Button } from "../common/Button.jsx";
import { Modal } from "../common/Modal.jsx";

function EmailStatusBadge({ status }) {
  if (status === "sent") {
    return <Badge variant="success">Sent</Badge>;
  }
  if (status === "pending") {
    return <Badge variant="warning">Pending</Badge>;
  }
  if (status === "failed") {
    return <Badge variant="danger">Failed</Badge>;
  }
  return <Badge variant="neutral">{status || "—"}</Badge>;
}

function ImportEmployeesBody({ onClose, onImported, onImportDisabled }) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState(null);
  const [partialWarning, setPartialWarning] = useState("");
  const [summary, setSummary] = useState(null);

  const resetFileInput = () => {
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const selectFile = (file) => {
    setError(null);
    setPartialWarning("");
    const check = validateExcelFile(file);
    if (!check.valid) {
      setSelectedFile(null);
      setError({ message: check.message, status: null, requestId: null });
      resetFileInput();
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async () => {
    if (!selectedFile || isUploading) return;
    setError(null);
    setPartialWarning("");
    setIsUploading(true);

    try {
      const response = await importEmployees(selectedFile);
      const result = response?.result || {};
      setSummary({
        total: result.total ?? 0,
        created: result.created ?? 0,
        failed: result.failed ?? 0,
        emailFailed: result.emailFailed ?? 0,
        createdEmployees: Array.isArray(result.createdEmployees)
          ? result.createdEmployees
          : [],
        failedEmployees: Array.isArray(result.failedEmployees)
          ? result.failedEmployees
          : [],
      });
      setSelectedFile(null);
      resetFileInput();
      onImported?.();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.status === 404) {
        onImportDisabled?.();
        return;
      }

      if (parsed.status === 503) {
        setPartialWarning(
          parsed.message ||
            "Import stopped due to a database outage. Some employees may have already been created."
        );
        onImported?.();
        return;
      }

      setError({
        message: parsed.message || "Failed to import employees.",
        status: parsed.status,
        requestId: parsed.requestId,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const resetForAnother = () => {
    setSummary(null);
    setSelectedFile(null);
    setError(null);
    setPartialWarning("");
    resetFileInput();
  };

  if (summary) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70">
            <p className="text-xs text-slate-500 dark:text-slate-400">Total</p>
            <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
              {summary.total}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800/70 dark:bg-emerald-950/50">
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              Created
            </p>
            <p className="mt-1 text-xl font-semibold text-emerald-800 dark:text-emerald-200">
              {summary.created}
            </p>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-800/70 dark:bg-red-950/50">
            <p className="text-xs text-red-700 dark:text-red-300">Failed</p>
            <p className="mt-1 text-xl font-semibold text-red-800 dark:text-red-200">
              {summary.failed}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/70 dark:bg-amber-950/50">
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Email Failed
            </p>
            <p className="mt-1 text-xl font-semibold text-amber-900 dark:text-amber-200">
              {summary.emailFailed}
            </p>
          </div>
        </div>

        {summary.failedEmployees.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
              Failed rows ({summary.failedEmployees.length})
            </h3>
            <div className="max-h-48 overflow-auto rounded-lg border border-red-200 dark:border-red-900/70">
              <table className="min-w-full divide-y divide-red-200 text-xs dark:divide-red-900/70">
                <thead className="bg-red-50 text-left font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Row #
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Emp ID
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Email
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Reason
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-red-100 bg-white dark:divide-red-900/40 dark:bg-slate-900">
                  {summary.failedEmployees.map((row, idx) => (
                    <tr key={`${row.row}-${idx}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                        {row.row}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700 dark:text-slate-200">
                        {row.empId || "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                        {row.email || "—"}
                      </td>
                      <td className="px-3 py-2 text-red-700 dark:text-red-300">
                        {row.reason || "Invalid row"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {summary.createdEmployees.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Created rows ({summary.createdEmployees.length})
            </h3>
            <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="min-w-full divide-y divide-slate-200 text-xs dark:divide-slate-700">
                <thead className="bg-slate-50 text-left font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Row #
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Emp ID
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Name
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Email
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Email Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
                  {summary.createdEmployees.map((row, idx) => (
                    <tr key={`${row.employeeId || row.row}-${idx}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                        {row.row}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700 dark:text-slate-200">
                        {row.empId || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-900 dark:text-slate-100">
                        {row.name || "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                        {row.email || "—"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-col items-start gap-1">
                          <EmailStatusBadge status={row.emailStatus} />
                          {row.emailReason && (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              {row.emailReason}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={resetForAnother}>
            Import Another File
          </Button>
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <strong>.xlsx only</strong> — legacy <code>.xls</code> files are not
            supported.
          </li>
          <li>
            Maximum file size: <strong>{formatBytes(MAX_EXCEL_UPLOAD_BYTES)}</strong>{" "}
            · Maximum <strong>1,000 data rows</strong>.
          </li>
          <li>
            Expected column headers: <code>empId</code>,{" "}
            <code>department</code> (optional), <code>name</code>,{" "}
            <code>email</code>.
          </li>
        </ul>
      </div>

      {partialWarning && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium">Partial import occurred</p>
            <p className="text-xs break-words">{partialWarning}</p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="break-words">{error.message}</p>
            {error.status >= 500 && error.requestId && (
              <p className="mt-1 font-mono text-xs text-red-600 dark:text-red-300">
                Request ID: {error.requestId}
              </p>
            )}
          </div>
        </div>
      )}

      <div
        role="button"
        tabIndex={isUploading ? -1 : 0}
        aria-disabled={isUploading}
        onClick={() => {
          if (!isUploading) inputRef.current?.click();
        }}
        onKeyDown={(event) => {
          if (isUploading) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!isUploading) setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsDragging(false);
          if (isUploading) return;
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return;
          if (files.length > 1) {
            setError({
              message: "Please upload one .xlsx file at a time.",
              status: null,
              requestId: null,
            });
            return;
          }
          selectFile(files[0]);
        }}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isDragging
            ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/50"
            : "border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50/80 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-indigo-500 dark:hover:bg-slate-800/50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={isUploading}
          onChange={(event) => {
            const files = event.target.files;
            if (!files || files.length === 0) return;
            if (files.length > 1) {
              setSelectedFile(null);
              setError({
                message: "Please upload one .xlsx file at a time.",
                status: null,
                requestId: null,
              });
              resetFileInput();
              return;
            }
            selectFile(files[0]);
          }}
          className="sr-only"
          aria-label="Choose an Excel (.xlsx) file to import"
        />

        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
          {isUploading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
          )}
        </div>

        {selectedFile ? (
          <>
            <p className="max-w-full truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {selectedFile.name}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {formatBytes(selectedFile.size)} · Click to choose a different file
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Drag and drop an .xlsx file here, or click to browse
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              .xlsx only (legacy .xls is rejected)
            </p>
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={isUploading}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          loading={isUploading}
          disabled={!selectedFile || isUploading}
          onClick={handleUpload}
        >
          {!isUploading && <Upload className="h-4 w-4" aria-hidden="true" />}
          Import Employees
        </Button>
      </div>
    </div>
  );
}

export function ImportEmployeesModal({
  open,
  onClose,
  onImported,
  onImportDisabled,
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk import employees (.xlsx)"
      description="Upload a spreadsheet to invite multiple employees at once."
      maxWidthClass="max-w-2xl"
    >
      {open && (
        <ImportEmployeesBody
          onClose={onClose}
          onImported={onImported}
          onImportDisabled={onImportDisabled}
        />
      )}
    </Modal>
  );
}

export default ImportEmployeesModal;
