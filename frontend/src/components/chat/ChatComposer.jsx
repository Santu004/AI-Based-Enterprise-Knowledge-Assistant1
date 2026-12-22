import { useEffect, useRef } from "react";
import { AlertCircle, FileText, RotateCcw, Send, X } from "lucide-react";
import { Button } from "../common/Button.jsx";

export const MAX_CHAT_MESSAGE_LENGTH = 4000;

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  isSending = false,
  documents = [],
  isLoadingDocs = false,
  selectedDocId = null,
  onSelectDocId,
  pinnedDocId = null,
  pinnedDocName = null,
  disabled = false,
  errorNotice = null,
  onDismissError,
  isNewChat = false,
}) {
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 180);
    el.style.height = `${nextHeight}px`;
  }, [value]);

  const completedDocs = documents.filter((doc) => doc.status === "completed");
  const trimmedLength = value.trim().length;
  const isOverLimit = trimmedLength > MAX_CHAT_MESSAGE_LENGTH;
  const isDisabled = disabled || isSending;
  const canSend = !isDisabled && trimmedLength >= 1 && !isOverLimit;

  const isOverridingPin =
    Boolean(pinnedDocId) && (selectedDocId || null) !== pinnedDocId;

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSend) {
        onSubmit?.();
      }
    }
  };

  const handleFormSubmit = (event) => {
    event.preventDefault();
    if (canSend) {
      onSubmit?.();
    }
  };

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 lg:px-6">
      <form
        onSubmit={handleFormSubmit}
        className="mx-auto max-w-3xl space-y-2.5"
      >
        {errorNotice && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-200"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <span className="break-words">{errorNotice}</span>
            </div>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                aria-label="Dismiss error"
                className="shrink-0 rounded p-0.5 text-red-600/70 hover:bg-red-100 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:bg-red-900/50"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <FileText
              className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <label htmlFor="chat-doc-scope" className="sr-only">
              {isNewChat ? "Pin a document for this chat" : "Scope next message to a document"}
            </label>
            <select
              id="chat-doc-scope"
              value={selectedDocId || ""}
              disabled={isDisabled || isLoadingDocs}
              onChange={(e) => onSelectDocId?.(e.target.value || null)}
              className="w-full max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:opacity-60 sm:w-auto sm:max-w-[260px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400 dark:focus:ring-indigo-900/50"
            >
              <option value="">All company documents</option>
              {completedDocs.map((doc) => (
                <option key={doc._id} value={doc._id}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>

          {isNewChat && selectedDocId && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              Pinned to chat
            </span>
          )}

          {!isNewChat && pinnedDocId && !isOverridingPin && (
            <span className="truncate rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              Pinned: {pinnedDocName || "Selected PDF"}
            </span>
          )}

          {!isNewChat && isOverridingPin && (
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70">
                Override for next message
              </span>
              <button
                type="button"
                onClick={() => onSelectDocId?.(pinnedDocId)}
                className="inline-flex items-center gap-1 rounded text-[11px] font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            </div>
          )}
        </div>

        <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-white p-2 shadow-xs focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-200 dark:border-slate-700 dark:bg-slate-800 dark:focus-within:border-indigo-400 dark:focus-within:ring-indigo-900/50">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isDisabled}
            placeholder={
              isSending
                ? "Waiting for response..."
                : "Ask a question about your company documents..."
            }
            aria-label="Message"
            className="max-h-[180px] min-h-[40px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-500"
          />

          <Button
            type="submit"
            size="sm"
            loading={isSending}
            disabled={!canSend}
            aria-label="Send message"
            className="shrink-0"
          >
            {!isSending && <Send className="h-4 w-4" aria-hidden="true" />}
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Press Enter to send · Shift+Enter for a new line</span>
          <span
            className={
              isOverLimit
                ? "font-medium text-red-600 dark:text-red-400"
                : trimmedLength > 3600
                  ? "font-medium text-amber-700 dark:text-amber-400"
                  : ""
            }
          >
            {trimmedLength} / {MAX_CHAT_MESSAGE_LENGTH}
          </span>
        </div>
      </form>
    </div>
  );
}

export default ChatComposer;
