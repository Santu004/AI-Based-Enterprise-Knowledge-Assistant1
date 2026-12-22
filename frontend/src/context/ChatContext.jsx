/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { listChats } from "../api/chats.api.js";
import { parseApiError } from "../utils/parseApiError.js";

const ChatContext = createContext(null);
const CHAT_PAGE_LIMIT = 20;

const sortChatsNewestFirst = (items) =>
  [...items].sort((a, b) => {
    const timeA = new Date(a?.updatedAt || a?.createdAt || 0).getTime();
    const timeB = new Date(b?.updatedAt || b?.createdAt || 0).getTime();
    return timeB - timeA;
  });

const mergeUniqueChats = (existing, incoming) => {
  const byId = new Map();
  for (const chat of existing) {
    if (chat?._id) byId.set(chat._id, chat);
  }
  for (const chat of incoming) {
    if (chat?._id) byId.set(chat._id, chat);
  }
  return sortChatsNewestFirst(Array.from(byId.values()));
};

export function ChatProvider({ children }) {
  const [chats, setChats] = useState([]);
  const [pagination, setPagination] = useState({
    limit: CHAT_PAGE_LIMIT,
    hasMore: false,
    nextCursor: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshChats = useCallback(async ({ silent = true } = {}) => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!silent) {
      setIsLoading(true);
    }

    try {
      const data = await listChats({ limit: CHAT_PAGE_LIMIT });
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      const incoming = Array.isArray(data?.chats) ? data.chats : [];
      setChats((prev) =>
        silent && prev.length > CHAT_PAGE_LIMIT
          ? mergeUniqueChats(prev, incoming)
          : sortChatsNewestFirst(incoming)
      );
      setPagination({
        limit: data?.pagination?.limit ?? CHAT_PAGE_LIMIT,
        hasMore: Boolean(data?.pagination?.hasMore),
        nextCursor: data?.pagination?.nextCursor ?? null,
      });
      setError(null);
    } catch (err) {
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      if (!silent) {
        const parsed = parseApiError(err);
        setError(parsed.message || "Failed to load chats.");
      }
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    listChats({ limit: CHAT_PAGE_LIMIT })
      .then((data) => {
        if (!active || requestSeqRef.current !== seq) return;
        const incoming = Array.isArray(data?.chats) ? data.chats : [];
        setChats(sortChatsNewestFirst(incoming));
        setPagination({
          limit: data?.pagination?.limit ?? CHAT_PAGE_LIMIT,
          hasMore: Boolean(data?.pagination?.hasMore),
          nextCursor: data?.pagination?.nextCursor ?? null,
        });
        setError(null);
      })
      .catch((err) => {
        if (!active || requestSeqRef.current !== seq) return;
        const parsed = parseApiError(err);
        setError(parsed.message || "Failed to load chats.");
      })
      .finally(() => {
        if (active && requestSeqRef.current === seq) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const loadMoreChats = useCallback(async () => {
    if (!pagination.hasMore || !pagination.nextCursor || isLoadingMore) {
      return;
    }

    setIsLoadingMore(true);
    try {
      const data = await listChats({
        limit: CHAT_PAGE_LIMIT,
        before: pagination.nextCursor,
      });
      if (!mountedRef.current) return;
      const incoming = Array.isArray(data?.chats) ? data.chats : [];
      setChats((prev) => mergeUniqueChats(prev, incoming));
      setPagination({
        limit: data?.pagination?.limit ?? CHAT_PAGE_LIMIT,
        hasMore: Boolean(data?.pagination?.hasMore),
        nextCursor: data?.pagination?.nextCursor ?? null,
      });
    } catch {
      // Keep existing chats visible on pagination errors
    } finally {
      if (mountedRef.current) {
        setIsLoadingMore(false);
      }
    }
  }, [pagination.hasMore, pagination.nextCursor, isLoadingMore]);

  const upsertChat = useCallback((chat) => {
    if (!chat?._id) return;
    setChats((prev) => {
      const existing = prev.find((item) => item._id === chat._id);
      const merged = existing ? { ...existing, ...chat } : chat;
      const others = prev.filter((item) => item._id !== chat._id);
      return sortChatsNewestFirst([merged, ...others]);
    });
  }, []);

  const removeChat = useCallback((chatId) => {
    if (!chatId) return;
    setChats((prev) => prev.filter((item) => item._id !== chatId));
  }, []);

  const value = useMemo(
    () => ({
      chats,
      pagination,
      isLoading,
      isLoadingMore,
      error,
      refreshChats,
      loadMoreChats,
      upsertChat,
      removeChat,
    }),
    [
      chats,
      pagination,
      isLoading,
      isLoadingMore,
      error,
      refreshChats,
      loadMoreChats,
      upsertChat,
      removeChat,
    ]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export const useChats = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error("useChats must be used within a ChatProvider");
  }
  return ctx;
};
