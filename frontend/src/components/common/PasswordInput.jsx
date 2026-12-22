import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import {
  PASSWORD_MAX_UTF8_BYTES,
  PASSWORD_MIN_CODE_POINTS,
  getCodePointLength,
  getUtf8ByteLength,
} from "../../utils/validation.js";

export function PasswordInput({
  id,
  label,
  value = "",
  onChange,
  error,
  showPolicyMeter = false,
  autoComplete = "current-password",
  placeholder,
  required = false,
  disabled = false,
  className = "",
  ...rest
}) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const [visible, setVisible] = useState(false);

  const codePoints = getCodePointLength(value);
  const bytes = getUtf8ByteLength(value);
  const charsOk = codePoints >= PASSWORD_MIN_CODE_POINTS;
  const bytesOk = bytes <= PASSWORD_MAX_UTF8_BYTES;

  return (
    <div className={className}>
      {label && (
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          id={inputId}
          type={visible ? "text" : "password"}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className={`w-full rounded-lg border bg-white px-3 py-2 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
            error
              ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
              : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
          } disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-slate-900 dark:disabled:text-slate-500`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex items-center rounded-r-lg px-3 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-inset dark:text-slate-500 dark:hover:text-slate-300"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {showPolicyMeter && (
        <p
          className={`mt-1.5 text-xs ${
            !value
              ? "text-slate-500 dark:text-slate-400"
              : charsOk && bytesOk
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-amber-700 dark:text-amber-400"
          }`}
        >
          {codePoints} / {PASSWORD_MIN_CODE_POINTS}+ chars · {bytes} /{" "}
          {PASSWORD_MAX_UTF8_BYTES} bytes
        </p>
      )}

      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

export default PasswordInput;
