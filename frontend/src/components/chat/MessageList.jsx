import { useLayoutEffect, useRef } from "react";
import { ChevronUp, Loader2 } from "lucide-react";
import { Button } from "../common/Button.jsx";
import { MessageBubble, ThinkingBubble } from "./MessageBubble.jsx";

export function MessageList({
  messages,
  hasMore = false,
  isLoadingMore = false,
  isSending = false,
  onLoadEarlier,
  onSelectSource,
  onRetry,
}) {
  const scrollContainerRef = useRef(null);
  const bottomRef = useRef(null);
  const prependSnapshotRef = useRef(null);
  const prevLastMessageIdRef = useRef(null);
  const prevSendingRef = useRef(false);

  const handleLoadEarlierClick = async () => {
    const el = scrollContainerRef.current;
    if (el) {
      prependSnapshotRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    }
    try {
      await onLoadEarlier?.();
    } catch {
      prependSnapshotRef.current = null;
    }
  };

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    if (prependSnapshotRef.current && !isLoadingMore) {
      const { scrollHeight, scrollTop } = prependSnapshotRef.current;
      const heightDiff = el.scrollHeight - scrollHeight;
      if (heightDiff > 0) {
        el.scrollTop = scrollTop + heightDiff;
      }
      prependSnapshotRef.current = null;
      return;
    }

    const lastId =
      messages.length > 0 ? messages[messages.length - 1]._id : null;
    const tailChanged = lastId !== prevLastMessageIdRef.current;
    const sendingStarted = isSending && !prevSendingRef.current;

    prevLastMessageIdRef.current = lastId;
    prevSendingRef.current = isSending;

    if (tailChanged || sendingStarted) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isLoadingMore, isSending]);

  const pairedMessages = [];
  let prevUserContent = "";
  for (const msg of messages) {
    if (msg.role === "user") {
      prevUserContent = msg.content || "";
      pairedMessages.push({ msg, retryPrompt: "" });
    } else {
      pairedMessages.push({ msg, retryPrompt: prevUserContent });
    }
  }

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 overflow-y-auto px-4 py-5 lg:px-6"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        {hasMore && (
          <div className="flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              loading={isLoadingMore}
              disabled={isLoadingMore}
              onClick={handleLoadEarlierClick}
            >
              {!isLoadingMore && <ChevronUp className="h-4 w-4" aria-hidden="true" />}
              Load earlier messages
            </Button>
          </div>
        )}

        {isLoadingMore && messages.length === 0 && (
          <div className="flex justify-center py-6 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          </div>
        )}

        {pairedMessages.map(({ msg, retryPrompt }) => (
          <MessageBubble
            key={msg._id}
            message={msg}
            isSending={isSending}
            onSelectSource={onSelectSource}
            onRetry={onRetry}
            retryPrompt={retryPrompt}
          />
        ))}

        {isSending && <ThinkingBubble />}

        <div ref={bottomRef} className="h-px shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}

export default MessageList;
