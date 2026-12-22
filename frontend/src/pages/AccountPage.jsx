import { useNavigate } from "react-router-dom";
import { Building2, KeyRound, LogOut, Mail, User } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { Badge } from "../components/common/Badge.jsx";
import { Button } from "../components/common/Button.jsx";

export default function AccountPage() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6 lg:px-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Account</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your profile and session security
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <User className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {user?.name}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">{user?.email}</p>
            </div>
          </div>
          <Badge variant={isAdmin ? "info" : "neutral"}>
            {isAdmin ? "Admin" : "Employee"}
          </Badge>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Email
            </dt>
            <dd className="mt-1 text-slate-900 dark:text-slate-100">{user?.email}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              Company ID
            </dt>
            <dd className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-300">
              {user?.companyId}
            </dd>
          </div>
          {user?.empId && (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Employee ID
              </dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{user.empId}</dd>
            </div>
          )}
          {user?.department && (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Department
              </dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{user.department}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Security</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Changing your password immediately signs out all active sessions on
          every device.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() =>
              navigate("/reset-password", {
                state: {
                  email: user?.email,
                  role: user?.role,
                  mode: "change-password",
                },
              })
            }
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Change Password
          </Button>
          <Button variant="danger" onClick={logout}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </Button>
        </div>
      </section>
    </div>
  );
}
