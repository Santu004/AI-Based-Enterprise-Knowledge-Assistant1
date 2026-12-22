import { useState } from "react";
import {
  AlertTriangle,
  Clock,
  UserCheck,
  UserX,
} from "lucide-react";
import { formatDate } from "../../utils/format.js";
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
  return <Badge variant="neutral">—</Badge>;
}

const isInviteExpired = (employee, nowMs) => {
  if (!employee?.isFirstLogin || !employee?.tempPasswordExpiresAt) {
    return false;
  }
  const expiresMs = new Date(employee.tempPasswordExpiresAt).getTime();
  return Number.isFinite(expiresMs) && expiresMs < nowMs;
};

export function EmployeeTable({
  employees,
  onToggleStatus,
  updatingId = null,
}) {
  const [pendingDeactivate, setPendingDeactivate] = useState(null);
  const [nowMs] = useState(() => Date.now());

  const handleConfirmDeactivate = async () => {
    if (!pendingDeactivate) return;
    const target = pendingDeactivate;
    await onToggleStatus?.(target, false);
    setPendingDeactivate(null);
  };

  const renderOnboarding = (emp) => {
    if (!emp.isFirstLogin) {
      return (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Activated
        </span>
      );
    }

    const expired = isInviteExpired(emp, nowMs);
    return (
      <div className="flex flex-col items-start gap-1">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          Pending first login
        </span>
        {expired && (
          <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            Temp password expired
          </span>
        )}
      </div>
    );
  };

  const renderAction = (emp) => {
    const isUpdatingThis = updatingId === emp._id;
    if (emp.isActive) {
      return (
        <Button
          variant="ghost"
          size="sm"
          loading={isUpdatingThis}
          disabled={Boolean(updatingId)}
          onClick={() => setPendingDeactivate(emp)}
          className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
        >
          {!isUpdatingThis && <UserX className="h-3.5 w-3.5" aria-hidden="true" />}
          Deactivate
        </Button>
      );
    }

    return (
      <Button
        variant="secondary"
        size="sm"
        loading={isUpdatingThis}
        disabled={Boolean(updatingId)}
        onClick={() => onToggleStatus?.(emp, true)}
      >
        {!isUpdatingThis && <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />}
        Activate
      </Button>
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
                  Emp ID
                </th>
                <th scope="col" className="px-4 py-3">
                  Employee
                </th>
                <th scope="col" className="px-4 py-3">
                  Department
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Onboarding
                </th>
                <th scope="col" className="px-4 py-3">
                  Invite Email
                </th>
                <th scope="col" className="px-4 py-3">
                  Joined
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-800 dark:bg-slate-900">
              {employees.map((emp) => (
                <tr
                  key={emp._id}
                  className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {emp.empId}
                  </td>
                  <td className="max-w-xs px-4 py-3">
                    <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {emp.name}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {emp.email}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {emp.department || "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <Badge variant={emp.isActive ? "success" : "danger"}>
                      {emp.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {renderOnboarding(emp)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <EmailStatusBadge status={emp.credentialsEmailStatus} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                    {formatDate(emp.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {renderAction(emp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3 md:hidden">
        {employees.map((emp) => (
          <article
            key={emp._id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {emp.name}
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {emp.email}
                </p>
              </div>
              <Badge variant={emp.isActive ? "success" : "danger"}>
                {emp.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Emp ID</dt>
                <dd className="font-mono font-medium text-slate-700 dark:text-slate-200">
                  {emp.empId}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Department</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {emp.department || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Onboarding</dt>
                <dd className="mt-0.5">{renderOnboarding(emp)}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Invite Email</dt>
                <dd className="mt-0.5">
                  <EmailStatusBadge status={emp.credentialsEmailStatus} />
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Joined</dt>
                <dd className="font-medium text-slate-700 dark:text-slate-200">
                  {formatDate(emp.createdAt)}
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
              {renderAction(emp)}
            </div>
          </article>
        ))}
      </div>

      <Modal
        open={Boolean(pendingDeactivate)}
        onClose={() => {
          if (!updatingId) {
            setPendingDeactivate(null);
          }
        }}
        title="Deactivate employee?"
        description="Review the session security impact before continuing."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={Boolean(updatingId)}
              onClick={() => setPendingDeactivate(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={Boolean(
                pendingDeactivate && updatingId === pendingDeactivate._id
              )}
              onClick={handleConfirmDeactivate}
            >
              Deactivate Employee
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
          <p>
            Are you sure you want to deactivate{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {pendingDeactivate?.name}
            </span>{" "}
            ({pendingDeactivate?.email})?
          </p>
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <span>
              Deactivating immediately ends all active sessions for this
              employee. Reactivating later will not restore old sessions.
            </span>
          </div>
        </div>
      </Modal>
    </>
  );
}

export default EmployeeTable;
