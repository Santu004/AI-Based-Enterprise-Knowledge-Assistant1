import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, KeyRound } from "lucide-react";
import * as authApi from "../api/auth.api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { parseApiError } from "../utils/parseApiError.js";
import { validateEmail, validatePassword } from "../utils/validation.js";
import { AuthLayout, RoleToggle } from "../components/common/AuthLayout.jsx";
import { Button } from "../components/common/Button.jsx";
import { PasswordInput } from "../components/common/PasswordInput.jsx";

export default function ResetPasswordPage() {
  const { user, isAuthenticated, clearAuth } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const initialState = location.state || {};
  const mode =
    initialState.mode || (isAuthenticated ? "change-password" : "first-login");
  const isFirstLoginMode = mode === "first-login";

  const [role, setRole] = useState(
    initialState.role === "admin" || initialState.role === "employee"
      ? initialState.role
      : user?.role || "employee"
  );
  const [email, setEmail] = useState(initialState.email || user?.email || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);
  const [errorRequestId, setErrorRequestId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const roleLocked =
    isAuthenticated || Boolean(initialState.role && isFirstLoginMode);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorBanner("");
    setErrorStatus(null);
    setErrorRequestId(null);
    setFieldErrors({});

    const nextFieldErrors = {};
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      nextFieldErrors.email = emailCheck.message;
    }
    if (!currentPassword) {
      nextFieldErrors.currentPassword = isFirstLoginMode
        ? "Temporary password is required"
        : "Current password is required";
    }
    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      nextFieldErrors.newPassword = passwordCheck.message;
    } else if (newPassword === currentPassword) {
      nextFieldErrors.newPassword =
        "New password must be different from current password";
    }
    if (confirmPassword !== newPassword) {
      nextFieldErrors.confirmPassword = "Passwords do not match";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      await authApi.resetPassword(role, {
        email: normalizedEmail,
        currentPassword,
        newPassword,
      });

      clearAuth();
      navigate("/login", {
        replace: true,
        state: {
          email: normalizedEmail,
          role,
          successMessage:
            "Password updated successfully. All active sessions have been signed out — please sign in with your new password.",
        },
      });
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
      title={isFirstLoginMode ? "Set your new password" : "Change password"}
      subtitle={
        isFirstLoginMode
          ? "You must replace your temporary password before continuing."
          : "Updating your password signs out all active sessions."
      }
      footer={
        isAuthenticated ? (
          <Link to="/account" className="rounded font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300">
            Back to Account
          </Link>
        ) : (
          <Link
            to="/login"
            state={{ email: normalizedEmail, role }}
            className="rounded font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            Back to Sign In
          </Link>
        )
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {!roleLocked && (
          <RoleToggle value={role} onChange={setRole} disabled={isSubmitting} />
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
            htmlFor="reset-email"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Work email<span className="ml-0.5 text-red-500">*</span>
          </label>
          <input
            id="reset-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
            disabled={isSubmitting || isAuthenticated}
            aria-invalid={Boolean(fieldErrors.email)}
            className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
              fieldErrors.email
                ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
                : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
            } disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-slate-900 dark:disabled:text-slate-500`}
          />
          {fieldErrors.email && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.email}</p>
          )}
        </div>

        <PasswordInput
          id="reset-current-password"
          label={isFirstLoginMode ? "Temporary password" : "Current password"}
          value={currentPassword}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            if (fieldErrors.currentPassword) {
              setFieldErrors((prev) => ({ ...prev, currentPassword: undefined }));
            }
          }}
          error={fieldErrors.currentPassword}
          autoComplete="current-password"
          placeholder={
            isFirstLoginMode
              ? "Enter temporary password from email"
              : "Enter current password"
          }
          showPolicyMeter={false}
          required
          disabled={isSubmitting}
        />

        <PasswordInput
          id="reset-new-password"
          label="New password"
          value={newPassword}
          onChange={(e) => {
            setNewPassword(e.target.value);
            if (fieldErrors.newPassword) {
              setFieldErrors((prev) => ({ ...prev, newPassword: undefined }));
            }
          }}
          error={fieldErrors.newPassword}
          autoComplete="new-password"
          placeholder="At least 12 characters"
          showPolicyMeter
          required
          disabled={isSubmitting}
        />

        <PasswordInput
          id="reset-confirm-password"
          label="Confirm new password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            if (fieldErrors.confirmPassword) {
              setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
            }
          }}
          error={fieldErrors.confirmPassword}
          autoComplete="new-password"
          placeholder="Re-enter new password"
          showPolicyMeter={false}
          required
          disabled={isSubmitting}
        />

        <Button type="submit" loading={isSubmitting} className="w-full">
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
