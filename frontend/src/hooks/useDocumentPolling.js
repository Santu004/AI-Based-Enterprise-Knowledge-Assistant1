import { useEffect, useRef } from "react";

export function useDocumentPolling({
  hasProcessing,
  onPoll,
  intervalMs = 5000,
}) {
  const onPollRef = useRef(onPoll);

  useEffect(() => {
    onPollRef.current = onPoll;
  }, [onPoll]);

  useEffect(() => {
    if (!hasProcessing) {
      return undefined;
    }

    let intervalId = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          onPollRef.current?.();
        }
      }, intervalMs);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        onPollRef.current?.();
        startPolling();
      }
    };

    if (!document.hidden) {
      startPolling();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [hasProcessing, intervalMs]);
}

export default useDocumentPolling;
