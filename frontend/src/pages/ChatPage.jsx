import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  FileText,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  createChat,
  deleteChat,
  getChat,
  sendMessage,
} from "../api/chats.api.js";
import { listDocuments } from "../api/documents.api.js";
import { useChats } from "../context/ChatContext.jsx";
import { usePdfViewer } from "../components/layout/AppShell.jsx";
import { ChatComposer } from "../components/chat/ChatComposer.jsx";
import { MessageList } from "../components/chat/MessageList.jsx";
import { RenameChatModal } from "../components/chat/RenameChatModal.jsx";
import { Button } from "../components/common/Button.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { useToast } from "../components/common/Toast.jsx";
import { parseApiError } from "../utils/parseApiError.js";

const STARTER_PROMPTS = [
  "Summarize our key company policies and procedures.",
  "What does our policy say about leave and time off?",
  "List the important rules and numbers in a comparison table.",
  "Which documents cover onboarding or compliance steps?",
];

const MESSAGE_PAGE_LIMIT = 20;
const NEW_CHAT_KEY = "__new__";

export default function ChatPage() {
  const { chatId } = useParams();
  const routeKey = chatId || NEW_CHAT_KEY;
  const navigate = useNavigate();
  const toast = useToast();
  const { openPdf } = usePdfViewer();
  const { upsertChat, removeChat, refreshChats } = useChats();

  const [documents, setDocuments] = useState([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);

  const [chat, setChat] = useState(null);
  const [messagesByChat, setMessagesByChat] = useState({});
  const [paginationByChat, setPaginationByChat] = useState({});
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false);
  const [chatError, setChatError] = useState(null);

  const [draftsByKey, setDraftsByKey] = useState({});
  const [docScopeByKey, setDocScopeByKey] = useState({});
  const [sendingChatId, setSendingChatId] = useState(null);
  const [composerErrorByKey, setComposerErrorByKey] = useState({});

  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const skipNextLoadRef = useRef(null);
  const mountedRef = useRef(true);
  const activeChatIdRef = useRef(chatId || null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeChatIdRef.current = chatId || null;
  }, [chatId]);

  useEffect(() => {
    let active = true;
    listDocuments({ limit: 100 })
      .then((data) => {
        if (!active) return;
        const docs = Array.isArray(data?.documents) ? data.documents : [];
        setDocuments(docs.filter((d) => d.status === "completed"));
      })
      .catch(() => {
        if (!active) return;
        setDocuments([]);
      })
      .finally(() => {
        if (active) setIsLoadingDocs(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!chatId) {
      return undefined;
    }

    if (skipNextLoadRef.current === chatId) {
      skipNextLoadRef.current = null;
      return undefined;
    }

    let active = true;

    getChat(chatId, { limit: MESSAGE_PAGE_LIMIT })
      .then((data) => {
        if (!active) return;
        const loadedChat = data?.chat || null;
        setChat(loadedChat);
        setMessagesByChat((prev) => ({
          ...prev,
          [chatId]: Array.isArray(data?.messages) ? data.messages : [],
        }));
        setPaginationByChat((prev) => ({
          ...prev,
          [chatId]: {
            hasMore: Boolean(data?.pagination?.hasMore),
            nextCursor: data?.pagination?.nextCursor ?? null,
          },
        }));
        setDocScopeByKey((prev) =>
          Object.prototype.hasOwnProperty.call(prev, chatId)
            ? prev
            : { ...prev, [chatId]: loadedChat?.documentId || null }
        );
        setChatError(null);
      })
      .catch((err) => {
        if (!active) return;
        const parsed = parseApiError(err);
        setChatError({
          chatId,
          status: parsed.status,
          message:
            parsed.status === 404
              ? "This chat does not exist or you do not have access to it."
              : parsed.message || "Failed to load chat.",
        });
      });

    return () => {
      active = false;
    };
  }, [chatId]);

  const activeChat = chat && chat._id === chatId ? chat : null;
  const activeMessages = useMemo(
    () => (chatId ? messagesByChat[chatId] || [] : []),
    [chatId, messagesByChat]
  );
  const activePagination = chatId
    ? paginationByChat[chatId] || { hasMore: false, nextCursor: null }
    : { hasMore: false, nextCursor: null };
  const activeChatError =
    chatId && chatError?.chatId === chatId ? chatError : null;
  const isLoadingChat = Boolean(chatId && !activeChat && !activeChatError);

  const draft = draftsByKey[routeKey] || "";
  const selectedDocId = Object.prototype.hasOwnProperty.call(
    docScopeByKey,
    routeKey
  )
    ? docScopeByKey[routeKey]
    : activeChat?.documentId || null;
  const composerError = composerErrorByKey[routeKey] || null;
  const isSending =
    Boolean(sendingChatId) &&
    (sendingChatId === NEW_CHAT_KEY
      ? !chatId
      : sendingChatId === chatId);

  const setDraft = useCallback(
    (nextValue) => {
      setDraftsByKey((prev) => ({ ...prev, [routeKey]: nextValue }));
    },
    [routeKey]
  );

  const setSelectedDocId = useCallback(
    (nextDocId) => {
      setDocScopeByKey((prev) => ({ ...prev, [routeKey]: nextDocId || null }));
    },
    [routeKey]
  );

  const setComposerError = useCallback(
    (nextError) => {
      setComposerErrorByKey((prev) => ({ ...prev, [routeKey]: nextError }));
    },
    [routeKey]
  );

  const activePinnedDocId = activeChat?.documentId || null;
  const pinnedDoc = useMemo(() => {
    if (!activePinnedDocId) return null;
    return documents.find((d) => d._id === activePinnedDocId) || null;
  }, [activePinnedDocId, documents]);

  const handleLoadEarlier = useCallback(async () => {
    if (!chatId || !activePagination.hasMore || !activePagination.nextCursor) {
      return;
    }

    setIsLoadingEarlier(true);
    try {
      const data = await getChat(chatId, {
        limit: MESSAGE_PAGE_LIMIT,
        before: activePagination.nextCursor,
      });
      if (!mountedRef.current || activeChatIdRef.current !== chatId) return;
      const older = Array.isArray(data?.messages) ? data.messages : [];
      setMessagesByChat((prev) => {
        const current = prev[chatId] || [];
        const existingIds = new Set(current.map((m) => m._id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m._id));
        return {
          ...prev,
          [chatId]: [...uniqueOlder, ...current],
        };
      });
      setPaginationByChat((prev) => ({
        ...prev,
        [chatId]: {
          hasMore: Boolean(data?.pagination?.hasMore),
          nextCursor: data?.pagination?.nextCursor ?? null,
        },
      }));
    } catch (err) {
      const parsed = parseApiError(err);
      toast.error(parsed.message || "Failed to load earlier messages.");
      throw err;
    } finally {
      if (mountedRef.current) {
        setIsLoadingEarlier(false);
      }
    }
  }, [chatId, activePagination.hasMore, activePagination.nextCursor, toast]);

  const handleSendError = useCallback(
    (err, errorKey) => {
      const parsed = parseApiError(err);
      let msg;
      if (parsed.status === 409) {
        msg =
          "A reply is already being generated. Your message has been kept below.";
        toast.warning(
          parsed.message || "A reply is already being generated for this chat."
        );
      } else if (parsed.status === 429) {
        msg =
          parsed.message ||
          "Rate limit reached (30 messages per minute). Please wait briefly and resend.";
        toast.warning(msg);
      } else if (parsed.status === 503) {
        msg =
          parsed.message ||
          "Chat service is temporarily unavailable. Your draft has been kept.";
        toast.error(msg);
      } else if (parsed.status === 404) {
        msg =
          parsed.message ||
          "The selected chat or document is no longer available.";
        toast.error(msg);
      } else {
        msg = parsed.message || "Failed to send message.";
      }

      setComposerErrorByKey((prev) => ({ ...prev, [errorKey]: msg }));
    },
    [toast]
  );

  const sendToChat = useCallback(
    async (targetChatId, content, docId, { clearDraftOnSuccess = false } = {}) => {
      const payload = { content };
      if (docId) {
        payload.documentId = docId;
      }

      const res = await sendMessage(targetChatId, payload);
      if (!mountedRef.current) return;

      const userMsg = res?.userMessage;
      const assistantMsg = res?.assistantMessage;

      setMessagesByChat((prev) => {
        const next = [...(prev[targetChatId] || [])];
        if (userMsg && !next.some((m) => m._id === userMsg._id)) {
          next.push(userMsg);
        }
        if (assistantMsg && !next.some((m) => m._id === assistantMsg._id)) {
          next.push(assistantMsg);
        }
        return {
          ...prev,
          [targetChatId]: next,
        };
      });

      if (clearDraftOnSuccess) {
        setDraftsByKey((prev) => ({ ...prev, [targetChatId]: "" }));
      }
      setComposerErrorByKey((prev) => ({ ...prev, [targetChatId]: null }));

      if (assistantMsg?.status === "failed") {
        toast.warning("Response generation failed. You can retry directly below.");
      }

      try {
        const meta = await getChat(targetChatId, { limit: 1 });
        if (mountedRef.current && meta?.chat) {
          if (activeChatIdRef.current === targetChatId) {
            setChat(meta.chat);
          }
          upsertChat(meta.chat);
        }
      } catch {
        refreshChats({ silent: true });
      }
    },
    [toast, upsertChat, refreshChats]
  );

  const handleSubmitMessage = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sendingChatId) return;

    setComposerError(null);

    if (!chatId) {
      setSendingChatId(NEW_CHAT_KEY);
      let createdChatId = null;

      try {
        const createPayload = selectedDocId ? { documentId: selectedDocId } : {};
        const created = await createChat(createPayload);
        const newChat = created?.chat;
        if (!newChat?._id) {
          throw new Error("Could not create chat.");
        }

        createdChatId = newChat._id;
        upsertChat(newChat);
        setChat(newChat);
        setMessagesByChat((prev) => ({ ...prev, [createdChatId]: [] }));
        setPaginationByChat((prev) => ({
          ...prev,
          [createdChatId]: { hasMore: false, nextCursor: null },
        }));
        setDraftsByKey((prev) => ({
          ...prev,
          [NEW_CHAT_KEY]: "",
          [createdChatId]: draft,
        }));
        setDocScopeByKey((prev) => ({
          ...prev,
          [NEW_CHAT_KEY]: null,
          [createdChatId]: selectedDocId || null,
        }));
        setChatError(null);
        setSendingChatId(createdChatId);

        skipNextLoadRef.current = createdChatId;
        activeChatIdRef.current = createdChatId;
        navigate(`/chat/${createdChatId}`, { replace: true });

        await sendToChat(createdChatId, trimmed, selectedDocId, {
          clearDraftOnSuccess: true,
        });
      } catch (err) {
        handleSendError(err, createdChatId || NEW_CHAT_KEY);
      } finally {
        if (mountedRef.current) {
          setSendingChatId(null);
        }
      }
      return;
    }

    setSendingChatId(chatId);
    try {
      await sendToChat(chatId, trimmed, selectedDocId, {
        clearDraftOnSuccess: true,
      });
    } catch (err) {
      handleSendError(err, chatId);
    } finally {
      if (mountedRef.current) {
        setSendingChatId(null);
      }
    }
  };

  const handleRetry = async (promptContent) => {
    if (!chatId || !promptContent?.trim() || sendingChatId) return;
    setComposerError(null);
    setSendingChatId(chatId);

    try {
      await sendToChat(chatId, promptContent.trim(), selectedDocId, {
        clearDraftOnSuccess: false,
      });
    } catch (err) {
      handleSendError(err, chatId);
    } finally {
      if (mountedRef.current) {
        setSendingChatId(null);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeChat?._id || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteChat(activeChat._id);
      removeChat(activeChat._id);
      toast.success("Chat deleted.");
      setDeleteOpen(false);
      navigate("/chat", { replace: true });
    } catch (err) {
      const parsed = parseApiError(err);
      toast.error(parsed.message || "Failed to delete chat.");
    } finally {
      if (mountedRef.current) {
        setIsDeleting(false);
      }
    }
  };

  if (!chatId) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] flex-col">
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8">
          <div className="w-full max-w-2xl text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <Sparkles className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Ask your company knowledge base
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500 dark:text-slate-400">
              Get grounded answers with clickable PDF citations. Scope your chat
              to a single document or search across every completed file.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setDraft(prompt)}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-200"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>

        <ChatComposer
          value={draft}
          onChange={setDraft}
          onSubmit={handleSubmitMessage}
          isSending={isSending}
          documents={documents}
          isLoadingDocs={isLoadingDocs}
          selectedDocId={selectedDocId}
          onSelectDocId={setSelectedDocId}
          isNewChat
          errorNotice={composerError}
          onDismissError={() => setComposerError(null)}
        />
      </div>
    );
  }

  if (isLoadingChat) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-[calc(100vh-3.5rem)] flex-col items-center justify-center gap-2 text-slate-600 dark:text-slate-300"
      >
        <Loader2
          className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400"
          aria-hidden="true"
        />
        <p className="text-sm font-medium">Loading conversation...</p>
      </div>
    );
  }

  if (activeChatError) {
    return (
      <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-xl items-center justify-center px-4">
        <EmptyState
          icon={AlertCircle}
          title={
            activeChatError.status === 404
              ? "Chat not found"
              : "Could not load chat"
          }
          description={activeChatError.message}
          action={
            <Button onClick={() => navigate("/chat", { replace: true })}>
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
              Start a new chat
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/90 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1
            title={activeChat?.title || "New Chat"}
            className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            {activeChat?.title || "New Chat"}
          </h1>

          {activeChat?.documentId && (
            <button
              type="button"
              onClick={() =>
                openPdf({
                  documentId: activeChat.documentId,
                  filename: pinnedDoc?.filename || "Pinned PDF",
                  page: null,
                })
              }
              className="inline-flex max-w-[160px] shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:max-w-[220px] dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/80"
            >
              <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {pinnedDoc?.filename || "Pinned PDF"}
              </span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRenameOpen(true)}
            aria-label="Rename chat"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Rename</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteOpen(true)}
            aria-label="Delete chat"
            className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Delete</span>
          </Button>
        </div>
      </div>

      <MessageList
        messages={activeMessages}
        hasMore={activePagination.hasMore}
        isLoadingMore={isLoadingEarlier}
        isSending={isSending}
        onLoadEarlier={handleLoadEarlier}
        onSelectSource={openPdf}
        onRetry={handleRetry}
      />

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSubmit={handleSubmitMessage}
        isSending={isSending}
        documents={documents}
        isLoadingDocs={isLoadingDocs}
        selectedDocId={selectedDocId}
        onSelectDocId={setSelectedDocId}
        pinnedDocId={activeChat?.documentId || null}
        pinnedDocName={pinnedDoc?.filename || null}
        errorNotice={composerError}
        onDismissError={() => setComposerError(null)}
      />

      <RenameChatModal
        chat={activeChat}
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        onRenamed={(updatedChat) => {
          setChat(updatedChat);
          upsertChat(updatedChat);
          toast.success("Chat renamed.");
        }}
      />

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!isDeleting) setDeleteOpen(false);
        }}
        title="Delete chat?"
        description="This permanently removes this conversation and its messages."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={isDeleting}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={isDeleting}
              onClick={handleConfirmDelete}
            >
              Delete Chat
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Are you sure you want to delete{" "}
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {activeChat?.title || "this chat"}
          </span>
          ?
        </p>
      </Modal>
    </div>
  );
}
