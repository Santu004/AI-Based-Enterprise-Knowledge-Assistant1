import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { createEmployee } from "../../api/employees.api.js";
import { parseApiError } from "../../utils/parseApiError.js";
import {
  validateDepartment,
  validateEmail,
  validateEmpId,
  validateName,
} from "../../utils/validation.js";
import { Button } from "../common/Button.jsx";
import { Modal } from "../common/Modal.jsx";
import { useToast } from "../common/Toast.jsx";

function CreateEmployeeForm({ onClose, onCreated }) {
  const toast = useToast();
  const [empId, setEmpId] = useState("");
  const [department, setDepartment] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorBanner, setErrorBanner] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);
  const [errorRequestId, setErrorRequestId] = useState(null);

  const clearFieldError = (field) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFieldErrors({});
    setErrorBanner("");
    setErrorStatus(null);
    setErrorRequestId(null);

    const nextErrors = {};
    const empIdCheck = validateEmpId(empId);
    if (!empIdCheck.valid) nextErrors.empId = empIdCheck.message;

    const deptCheck = validateDepartment(department);
    if (!deptCheck.valid) nextErrors.department = deptCheck.message;

    const nameCheck = validateName(name);
    if (!nameCheck.valid) nextErrors.name = nameCheck.message;

    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) nextErrors.email = emailCheck.message;

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const payload = {
      empId: empId.trim(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
    };
    if (department.trim()) {
      payload.department = department.trim();
    }

    setIsSubmitting(true);
    try {
      await createEmployee(payload);
      toast.success(
        `Employee ${payload.name} created and emailed temporary credentials.`
      );
      onCreated?.();
      onClose?.();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.status === 502) {
        toast.warning(
          "Employee account was created, but the invitation email failed to send."
        );
        onCreated?.();
        onClose?.();
        return;
      }

      setFieldErrors(parsed.fieldErrors);
      setErrorBanner(parsed.message || "Failed to create employee.");
      setErrorStatus(parsed.status);
      setErrorRequestId(parsed.requestId);
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass = (hasError) =>
    `w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
      hasError
        ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
        : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
    } disabled:bg-slate-100 dark:disabled:bg-slate-900`;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200">
        A temporary password (valid for 7 days) is automatically generated and
        emailed to the employee.
      </p>

      {errorBanner && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="break-words">{errorBanner}</p>
            {errorStatus >= 500 && errorRequestId && (
              <p className="mt-1 font-mono text-xs text-red-600 dark:text-red-300">
                Request ID: {errorRequestId}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="create-emp-id"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Employee ID<span className="ml-0.5 text-red-500">*</span>
          </label>
          <input
            id="create-emp-id"
            type="text"
            value={empId}
            maxLength={64}
            onChange={(e) => {
              setEmpId(e.target.value);
              clearFieldError("empId");
            }}
            placeholder="EMP-101"
            disabled={isSubmitting}
            autoFocus
            aria-invalid={Boolean(fieldErrors.empId)}
            className={inputClass(Boolean(fieldErrors.empId))}
          />
          {fieldErrors.empId && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {fieldErrors.empId}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="create-emp-department"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Department{" "}
            <span className="font-normal text-slate-400 dark:text-slate-500">
              (optional)
            </span>
          </label>
          <input
            id="create-emp-department"
            type="text"
            value={department}
            maxLength={100}
            onChange={(e) => {
              setDepartment(e.target.value);
              clearFieldError("department");
            }}
            placeholder="Engineering"
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.department)}
            className={inputClass(Boolean(fieldErrors.department))}
          />
          {fieldErrors.department && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {fieldErrors.department}
            </p>
          )}
        </div>
      </div>

      <div>
        <label
          htmlFor="create-emp-name"
          className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          Full name<span className="ml-0.5 text-red-500">*</span>
        </label>
        <input
          id="create-emp-name"
          type="text"
          value={name}
          maxLength={100}
          onChange={(e) => {
            setName(e.target.value);
            clearFieldError("name");
          }}
          placeholder="Jane Doe"
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.name)}
          className={inputClass(Boolean(fieldErrors.name))}
        />
        {fieldErrors.name && (
          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
            {fieldErrors.name}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor="create-emp-email"
          className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          Work email<span className="ml-0.5 text-red-500">*</span>
        </label>
        <input
          id="create-emp-email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearFieldError("email");
          }}
          placeholder="jane@company.com"
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.email)}
          className={inputClass(Boolean(fieldErrors.email))}
        />
        {fieldErrors.email && (
          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={isSubmitting}>
          Create Employee
        </Button>
      </div>
    </form>
  );
}

export function CreateEmployeeModal({ open, onClose, onCreated }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add employee"
      description="Create a new employee account inside your company."
    >
      {open && <CreateEmployeeForm onClose={onClose} onCreated={onCreated} />}
    </Modal>
  );
}

export default CreateEmployeeModal;
