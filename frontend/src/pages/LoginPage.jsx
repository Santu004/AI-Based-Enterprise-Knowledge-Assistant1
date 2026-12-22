import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, KeyRound } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { parseApiError } from "../utils/parseApiError.js";
import { validateEmail } from "../utils/validation.js";
import { AuthLayout, RoleToggle } from "../components/common/AuthLayout.jsx";
import { Button } from "../components/common/Button.jsx";
import { PasswordInput } from "../components/common/PasswordInput.jsx";

export default function LoginPage() {
  const { login, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const initialState = location.state || {};
  const [role, setRole] = useState(
    initialState.role === "admin" ? "admin" : "employee"
  );
  const [email, setEmail] = useState(initialState.email || "");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);
  const [errorRequestId, setErrorRequestId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [hideRouteSuccess, setHideRouteSuccess] = useState(false);

  const successMessage = hideRouteSuccess
    ? ""
    : initialState.successMessage || "";

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorBanner("");
    setErrorStatus(null);
    setErrorRequestId(null);
    setFieldErrors({});
    setHideRouteSuccess(true);
    clearSessionNotice();

    const nextFieldErrors = {};
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      nextFieldErrors.email = emailCheck.message;
    }
    if (!password) {
      nextFieldErrors.password = "Password is required";
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      const result = await login(role, {
        email: normalizedEmail,
        password,
      });

      if (result?.requiresPasswordReset) {
        navigate("/reset-password", {
          replace: true,
          state: {
            email: normalizedEmail,
            role: result.role || role,
            mode: "first-login",
          },
        });
        return;
      }

      const destination = location.state?.from?.pathname || "/chat";
      navigate(destination, { replace: true });
    } catch (error) {
      const parsed = parseApiError(error);
      setFieldErrors(parsed.fieldErrors);
      setErrorBanner(parsed.message);
      setErrorStatus(parsed.status);
      setErrorRequestId(parsed.requestId);
    } finally {
      setIsSubmitting(false);
    }
  };

  const normalizedEmail = email.trim().toLowerCase();

  return (
    <AuthLayout
      title="Enterprise Knowledge Assistant"
      subtitle="Sign in to access your company's knowledge base"
      footer={
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Need an account? Contact your company administrator.
        </p>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <RoleToggle
          value={role}
          onChange={(nextRole) => {
            setRole(nextRole);
            setErrorBanner("");
            setErrorStatus(null);
            setFieldErrors({});
          }}
          disabled={isSubmitting}
        />

        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        {!successMessage && sessionNotice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
              <div className="flex-1">
                <p>{errorBanner}</p>
                {errorStatus >= 500 && errorRequestId && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-300">
                    Request ID: {errorRequestId}
                  </p>
                )}
              </div>
            </div>
            {errorStatus === 403 && (
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() =>
                  navigate("/forgot-password", {
                    state: { email: normalizedEmail, role },
                  })
                }
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                Reset via Forgot Password
              </Button>
            )}
          </div>
        )}

        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Work email<span className="ml-0.5 text-red-500">*</span>
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
            placeholder="you@company.com"
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.email)}
            className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
              fieldErrors.email
                ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
                : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
            } disabled:bg-slate-100 dark:disabled:bg-slate-900`}
          />
          {fieldErrors.email && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.email}</p>
          )}
        </div>

        <PasswordInput
          id="login-password"
          label="Password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) {
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
            }
          }}
          error={fieldErrors.password}
          autoComplete="current-password"
          placeholder="Enter your password"
          showPolicyMeter={false}
          required
          disabled={isSubmitting}
        />

        <div className="flex items-center justify-end">
          <Link
            to="/forgot-password"
            state={{ email: normalizedEmail, role }}
            className="rounded text-sm font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" loading={isSubmitting} className="w-full">
          Sign in as {role === "admin" ? "Admin" : "Employee"}
        </Button>
      </form>
    </AuthLayout>
  );
}
