import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, RotateCcw } from "lucide-react";
import * as authApi from "../api/auth.api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { parseApiError } from "../utils/parseApiError.js";
import { validateEmail, validatePassword } from "../utils/validation.js";
import { AuthLayout, RoleToggle } from "../components/common/AuthLayout.jsx";
import { Button } from "../components/common/Button.jsx";
import { PasswordInput } from "../components/common/PasswordInput.jsx";

const OTP_COOLDOWN_SECONDS = 60;
const STEPS = [
  { id: 1, label: "Email" },
  { id: 2, label: "Verify OTP" },
  { id: 3, label: "New Password" },
];

export default function ForgotPasswordPage() {
  const { clearAuth } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialState = location.state || {};

  const [step, setStep] = useState(1);
  const [role, setRole] = useState(
    initialState.role === "admin" ? "admin" : "employee"
  );
  const [email, setEmail] = useState(initialState.email || "");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [cooldown, setCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [infoBanner, setInfoBanner] = useState("");
  const [errorBanner, setErrorBanner] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);
  const [errorRequestId, setErrorRequestId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [otpLockedOut, setOtpLockedOut] = useState(false);
  const [tokenExpired, setTokenExpired] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const interval = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [cooldown]);

  const resetMessages = () => {
    setErrorBanner("");
    setErrorStatus(null);
    setErrorRequestId(null);
    setFieldErrors({});
  };

  const restartFlow = () => {
    setStep(1);
    setOtp("");
    setResetToken("");
    setNewPassword("");
    setConfirmPassword("");
    setInfoBanner("");
    setOtpLockedOut(false);
    setTokenExpired(false);
    resetMessages();
  };

  const handleRequestOtp = async (event) => {
    event?.preventDefault();
    resetMessages();
    setInfoBanner("");
    setOtpLockedOut(false);

    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      setFieldErrors({ email: emailCheck.message });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    setEmail(normalizedEmail);
    setIsSubmitting(true);
    try {
      await authApi.forgotPassword(role, { email: normalizedEmail });
      setStep(2);
      setInfoBanner(
        "If an account exists for that email, a verification code has been sent."
      );
      setCooldown(OTP_COOLDOWN_SECONDS);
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

  const handleResendOtp = async () => {
    if (cooldown > 0) return;
    resetMessages();
    setOtpLockedOut(false);
    setOtp("");
    setIsResending(true);
    try {
      await authApi.forgotPassword(role, { email: email.trim().toLowerCase() });
      setInfoBanner(
        "If an account exists for that email, a new verification code has been sent."
      );
      setCooldown(OTP_COOLDOWN_SECONDS);
    } catch (error) {
      const parsed = parseApiError(error);
      setErrorBanner(parsed.message);
      setErrorStatus(parsed.status);
      setErrorRequestId(parsed.requestId);
    } finally {
      setIsResending(false);
    }
  };

  const handleVerifyOtp = async (event) => {
    event.preventDefault();
    resetMessages();

    const trimmedOtp = otp.trim();
    if (!trimmedOtp || trimmedOtp.length > 20) {
      setFieldErrors({ otp: "Enter the verification code from your email" });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.verifyOtp(role, {
        email: email.trim().toLowerCase(),
        otp: trimmedOtp,
      });
      setResetToken(res.resetToken || "");
      setInfoBanner("");
      setOtpLockedOut(false);
      setTokenExpired(false);
      setStep(3);
    } catch (error) {
      const parsed = parseApiError(error);
      setErrorStatus(parsed.status);
      setErrorRequestId(parsed.requestId);
      if (parsed.status === 429) {
        setOtpLockedOut(true);
        setErrorBanner(parsed.message);
      } else if (parsed.status === 400 && !Object.keys(parsed.fieldErrors).length) {
        setFieldErrors({ otp: parsed.message });
      } else {
        setFieldErrors(parsed.fieldErrors);
        setErrorBanner(parsed.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetNewPassword = async (event) => {
    event.preventDefault();
    resetMessages();

    const nextFieldErrors = {};
    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      nextFieldErrors.newPassword = passwordCheck.message;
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
        resetToken,
        newPassword,
      });

      setResetToken("");
      clearAuth();
      navigate("/login", {
        replace: true,
        state: {
          email: normalizedEmail,
          role,
          successMessage:
            "Password reset successfully. Please sign in with your new password.",
        },
      });
    } catch (error) {
      const parsed = parseApiError(error);
      setFieldErrors(parsed.fieldErrors);
      setErrorBanner(parsed.message);
      setErrorStatus(parsed.status);
      setErrorRequestId(parsed.requestId);
      if (parsed.status === 401) {
        setResetToken("");
        setTokenExpired(true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Verify your email with a one-time code to set a new password"
      footer={
        <Link
          to="/login"
          state={{ email: email.trim().toLowerCase(), role }}
          className="rounded font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          Back to Sign In
        </Link>
      }
    >
      <ol
        aria-label="Password reset steps"
        className="mb-5 grid grid-cols-3 gap-2 text-xs font-medium"
      >
        {STEPS.map((item) => {
          const isCurrent = item.id === step;
          const isDone = item.id < step;
          return (
            <li
              key={item.id}
              className={`rounded-md px-2 py-1.5 text-center ${
                isCurrent
                  ? "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70"
                  : isDone
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              {item.id}. {item.label}
            </li>
          );
        })}
      </ol>

      {infoBanner && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>{infoBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="mb-4 space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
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
          {(otpLockedOut || tokenExpired) && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={restartFlow}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Request a new OTP
            </Button>
          )}
        </div>
      )}

      {step === 1 && (
        <form onSubmit={handleRequestOtp} noValidate className="space-y-4">
          <RoleToggle value={role} onChange={setRole} disabled={isSubmitting} />
          <div>
            <label
              htmlFor="forgot-email"
              className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Work email<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="forgot-email"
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

          <Button type="submit" loading={isSubmitting} className="w-full">
            Send verification code
          </Button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
            <span className="truncate">
              <strong className="font-medium text-slate-800 dark:text-slate-100">{email}</strong> ({role})
            </span>
            <button
              type="button"
              onClick={restartFlow}
              className="shrink-0 rounded font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              Change
            </button>
          </div>

          <div>
            <label
              htmlFor="forgot-otp"
              className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              One-time code (OTP)<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input
              id="forgot-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value);
                if (fieldErrors.otp) {
                  setFieldErrors((prev) => ({ ...prev, otp: undefined }));
                }
              }}
              placeholder="Enter 6-digit code"
              disabled={isSubmitting || otpLockedOut}
              aria-invalid={Boolean(fieldErrors.otp)}
              className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
                fieldErrors.otp
                  ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
                  : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
              } disabled:bg-slate-100 dark:disabled:bg-slate-900`}
            />
            {fieldErrors.otp && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.otp}</p>
            )}
          </div>

          <Button
            type="submit"
            loading={isSubmitting}
            disabled={otpLockedOut}
            className="w-full"
          >
            Verify code
          </Button>

          <Button
            variant="secondary"
            size="sm"
            loading={isResending}
            disabled={cooldown > 0 || isSubmitting}
            onClick={handleResendOtp}
            className="w-full"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
          </Button>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={handleSetNewPassword} noValidate className="space-y-4">
          <PasswordInput
            id="forgot-new-password"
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
            disabled={isSubmitting || tokenExpired}
          />

          <PasswordInput
            id="forgot-confirm-password"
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
            disabled={isSubmitting || tokenExpired}
          />

          <Button
            type="submit"
            loading={isSubmitting}
            disabled={tokenExpired}
            className="w-full"
          >
            Reset password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
