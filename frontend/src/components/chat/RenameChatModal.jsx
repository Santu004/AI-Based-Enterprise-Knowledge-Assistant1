import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { renameChat } from "../../api/chats.api.js";
import { parseApiError } from "../../utils/parseApiError.js";
import { Button } from "../common/Button.jsx";
import { Modal } from "../common/Modal.jsx";

const MAX_TITLE_LENGTH = 120;

function RenameChatForm({ chat, onClose, onRenamed }) {
  const [title, setTitle] = useState(chat?.title || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [errorBanner, setErrorBanner] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFieldError("");
    setErrorBanner("");

    const trimmed = title.trim();
    if (!trimmed) {
      setFieldError("Chat title is required.");
      return;
    }
    if (trimmed.length > MAX_TITLE_LENGTH) {
      setFieldError(`Chat title must be at most ${MAX_TITLE_LENGTH} characters.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await renameChat(chat._id, { title: trimmed });
      onRenamed?.(response?.chat || { ...chat, title: trimmed });
      onClose?.();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors?.title) {
        setFieldError(parsed.fieldErrors.title);
      } else {
        setErrorBanner(parsed.message || "Failed to rename chat.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form id="rename-chat-form" onSubmit={handleSubmit} noValidate className="space-y-4">
      {errorBanner && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <span>{errorBanner}</span>
        </div>
      )}

      <div>
        <label
          htmlFor="rename-chat-title"
          className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          Chat title
        </label>
        <input
          id="rename-chat-title"
          type="text"
          value={title}
          maxLength={MAX_TITLE_LENGTH}
          onChange={(e) => {
            setTitle(e.target.value);
            if (fieldError) setFieldError("");
          }}
          placeholder="Enter a concise title"
          disabled={isSubmitting}
          autoFocus
          aria-invalid={Boolean(fieldError)}
          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${
            fieldError
              ? "border-red-400 focus:border-red-500 focus:ring-red-200 dark:border-red-500 dark:focus:ring-red-900/50"
              : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-200 dark:border-slate-700 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
          } disabled:bg-slate-100 dark:disabled:bg-slate-900`}
        />
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          {fieldError ? (
            <span className="text-red-600 dark:text-red-400">{fieldError}</span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">
              1–{MAX_TITLE_LENGTH} characters
            </span>
          )}
          <span className="text-slate-400 dark:text-slate-500">
            {title.trim().length}/{MAX_TITLE_LENGTH}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={isSubmitting}>
          Save Title
        </Button>
      </div>
    </form>
  );
}

export function RenameChatModal({ chat, open, onClose, onRenamed }) {
  return (
    <Modal
      open={Boolean(open && chat)}
      onClose={onClose}
      title="Rename chat"
      description="Give this conversation a clear title for easy lookup later."
      maxWidthClass="max-w-md"
    >
      {open && chat && (
        <RenameChatForm
          key={chat._id}
          chat={chat}
          onClose={onClose}
          onRenamed={onRenamed}
        />
      )}
    </Modal>
  );
}

export default RenameChatModal;
