import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldPlus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  isEmployeeImportFlagEnabled,
  listEmployees,
  updateEmployeeStatus,
} from "../api/employees.api.js";
import { useDebounce } from "../hooks/useDebounce.js";
import { parseApiError } from "../utils/parseApiError.js";
import { EmployeeTable } from "../components/employees/EmployeeTable.jsx";
import { CreateEmployeeModal } from "../components/employees/CreateEmployeeModal.jsx";
import { CreateAdminModal } from "../components/employees/CreateAdminModal.jsx";
import { ImportEmployeesModal } from "../components/employees/ImportEmployeesModal.jsx";
import { Badge } from "../components/common/Badge.jsx";
import { Button } from "../components/common/Button.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { useToast } from "../components/common/Toast.jsx";

const PAGE_LIMIT = 20;
const STATUS_OPTIONS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
];

function EmployeesSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading employees"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4 p-4">
            <div className="h-4 w-16 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-44 max-w-full animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
              <div className="h-3 w-52 max-w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="h-6 w-16 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
            <div className="hidden h-8 w-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

const buildQueryParams = ({ page, search, status }) => {
  const params = { page, limit: PAGE_LIMIT };
  const trimmed = search.trim();
  if (trimmed) {
    params.search = trimmed;
  }
  if (status === "active" || status === "inactive") {
    params.status = status;
  }
  return params;
};

export default function EmployeesPage() {
  const toast = useToast();
  const [importEnabled, setImportEnabled] = useState(() =>
    isEmployeeImportFlagEnabled()
  );

  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebounce(searchInput, 300);
  const [statusFilter, setStatusFilter] = useState("all");
  const [pageByQuery, setPageByQuery] = useState({});

  const queryKey = `${debouncedSearch.trim()}|${statusFilter}`;
  const currentPage = pageByQuery[queryKey] || 1;

  const [employees, setEmployees] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  const [createEmployeeOpen, setCreateEmployeeOpen] = useState(false);
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadEmployees = useCallback(
    async ({ page, search, status, silent = false }) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      if (!silent) {
        setIsRefreshing(true);
      }

      try {
        const data = await listEmployees(
          buildQueryParams({ page, search, status })
        );
        if (!mountedRef.current || requestSeqRef.current !== seq) return;

        const nextRows = Array.isArray(data?.employees) ? data.employees : [];
        setEmployees(nextRows);
        setPagination({
          page: data?.pagination?.page ?? page,
          limit: data?.pagination?.limit ?? PAGE_LIMIT,
          total: data?.pagination?.total ?? nextRows.length,
          totalPages: Math.max(1, data?.pagination?.totalPages ?? 1),
        });
        setError(null);
      } catch (err) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const parsed = parseApiError(err);
        setError({
          message: parsed.message || "Failed to load employees.",
          status: parsed.status,
          requestId: parsed.requestId,
        });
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

    listEmployees(
      buildQueryParams({
        page: currentPage,
        search: debouncedSearch,
        status: statusFilter,
      })
    )
      .then((data) => {
        if (!active || requestSeqRef.current !== seq) return;
        const nextRows = Array.isArray(data?.employees) ? data.employees : [];
        setEmployees(nextRows);
        setPagination({
          page: data?.pagination?.page ?? currentPage,
          limit: data?.pagination?.limit ?? PAGE_LIMIT,
          total: data?.pagination?.total ?? nextRows.length,
          totalPages: Math.max(1, data?.pagination?.totalPages ?? 1),
        });
        setError(null);
      })
      .catch((err) => {
        if (!active || requestSeqRef.current !== seq) return;
        const parsed = parseApiError(err);
        setError({
          message: parsed.message || "Failed to load employees.",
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
  }, [currentPage, debouncedSearch, statusFilter]);

  const refreshCurrentView = useCallback(() => {
    loadEmployees({
      page: currentPage,
      search: debouncedSearch,
      status: statusFilter,
      silent: false,
    });
  }, [loadEmployees, currentPage, debouncedSearch, statusFilter]);

  const handlePageChange = (nextPage) => {
    if (
      nextPage < 1 ||
      nextPage > pagination.totalPages ||
      nextPage === currentPage
    ) {
      return;
    }
    setIsLoading(true);
    setPageByQuery((prev) => ({ ...prev, [queryKey]: nextPage }));
  };

  const handleToggleStatus = async (employee, nextIsActive) => {
    if (!employee?._id || updatingId) return;
    setUpdatingId(employee._id);
    try {
      const res = await updateEmployeeStatus(employee._id, nextIsActive);
      toast.success(
        nextIsActive
          ? `${employee.name} has been activated.`
          : `${employee.name} has been deactivated and signed out of all sessions.`
      );

      if (statusFilter !== "all") {
        refreshCurrentView();
      } else {
        const updated = res?.employee;
        setEmployees((prev) =>
          prev.map((row) =>
            row._id === employee._id
              ? { ...row, ...(updated || {}), isActive: nextIsActive }
              : row
          )
        );
      }
    } catch (err) {
      const parsed = parseApiError(err);
      toast.error(parsed.message || "Failed to update employee status.");
    } finally {
      if (mountedRef.current) {
        setUpdatingId(null);
      }
    }
  };

  const handleImportDisabled = useCallback(() => {
    setImportEnabled(false);
    setImportOpen(false);
    toast.info("Bulk import is currently disabled on the server.");
  }, [toast]);

  const hasFilters = Boolean(debouncedSearch.trim()) || statusFilter !== "all";
  const totalLabel =
    pagination.total === 1 ? "1 employee" : `${pagination.total} employees`;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Employees
            </h1>
            <Badge variant="neutral">{totalLabel}</Badge>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage employee accounts, onboarding invitations, access status, and
            co-admins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {importEnabled && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Import Excel (.xlsx)
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCreateAdminOpen(true)}
          >
            <ShieldPlus className="h-4 w-4" aria-hidden="true" />
            Add Co-Admin
          </Button>
          <Button size="sm" onClick={() => setCreateEmployeeOpen(true)}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Add Employee
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email, or emp ID..."
            aria-label="Search employees"
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-slate-300"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by employee status"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    active
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <Button
            variant="secondary"
            size="sm"
            disabled={isLoading || isRefreshing}
            onClick={refreshCurrentView}
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </div>
      </div>

      {isLoading ? (
        <EmployeesSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center dark:border-red-800/80 dark:bg-red-950/50"
        >
          <AlertCircle
            className="h-8 w-8 text-red-600 dark:text-red-400"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900 dark:text-red-200">
              Could not load employees
            </h2>
            <p className="text-sm text-red-700 dark:text-red-300">
              {error.message}
            </p>
            {error.status >= 500 && error.requestId && (
              <p className="font-mono text-xs text-red-700/80 dark:text-red-300/80">
                Request ID: {error.requestId}
              </p>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setIsLoading(true);
              setError(null);
              refreshCurrentView();
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : employees.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            hasFilters
              ? "No employees match your filter"
              : "No employees yet"
          }
          description={
            hasFilters
              ? "Try adjusting your search query or status filter."
              : "Add your first employee to send them a 7-day temporary password invitation."
          }
          action={
            hasFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setStatusFilter("all");
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button size="sm" onClick={() => setCreateEmployeeOpen(true)}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Add Employee
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <EmployeeTable
            employees={employees}
            onToggleStatus={handleToggleStatus}
            updatingId={updatingId}
          />

          {pagination.totalPages > 1 && (
            <nav
              aria-label="Employees pagination"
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
                Page{" "}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {pagination.page}
                </span>{" "}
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

      <CreateEmployeeModal
        open={createEmployeeOpen}
        onClose={() => setCreateEmployeeOpen(false)}
        onCreated={refreshCurrentView}
      />

      <CreateAdminModal
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
      />

      {importEnabled && (
        <ImportEmployeesModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={refreshCurrentView}
          onImportDisabled={handleImportDisabled}
        />
      )}
    </div>
  );
}
