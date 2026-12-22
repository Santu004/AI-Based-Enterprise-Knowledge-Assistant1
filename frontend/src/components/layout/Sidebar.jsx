import { useState } from "react";
import {
  BookOpen,
  FileText,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { deleteChat } from "../../api/chats.api.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { useChats } from "../../context/ChatContext.jsx";
import { parseApiError } from "../../utils/parseApiError.js";
import { Badge } from "../common/Badge.jsx";
import { Button } from "../common/Button.jsx";
import { Modal } from "../common/Modal.jsx";
import { useToast } from "../common/Toast.jsx";
import { RenameChatModal } from "../chat/RenameChatModal.jsx";

function SidebarNavItem({ to, icon: Icon, label, onNavigate, end = false }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isActive
            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300"
            : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        }`
      }
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </NavLink>
  );
}

export function Sidebar({ isOpen = false, onClose }) {
  const { user, isAdmin, logout } = useAuth();
  const {
    chats,
    pagination,
    isLoading,
    isLoadingMore,
    error,
    refreshChats,
    loadMoreChats,
    upsertChat,
    removeChat,
  } = useChats();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [renameTarget, setRenameTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteTarget?._id || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteChat(deleteTarget._id);
      removeChat(deleteTarget._id);
      toast.success("Chat deleted.");
      if (location.pathname === `/chat/${deleteTarget._id}`) {
        navigate("/chat", { replace: true });
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = parseApiError(err);
      toast.error(parsed.message || "Failed to delete chat.");
    } finally {
      setIsDeleting(false);
    }
  };

  const navContent = (
    <div className="flex h-full w-full flex-col bg-white dark:bg-slate-900">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
        <Link
          to="/chat"
          onClick={onClose}
          className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white dark:bg-indigo-500">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            Knowledge Assistant
          </span>
        </Link>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="shrink-0 p-3">
        <Link
          to="/chat"
          onClick={onClose}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:bg-indigo-500 dark:hover:bg-indigo-600 dark:focus-visible:ring-offset-slate-900"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Chat
        </Link>
      </div>

      <nav aria-label="Primary navigation" className="shrink-0 space-y-1 px-3 pb-3">
        <SidebarNavItem
          to="/chat"
          icon={MessageSquare}
          label="Chat"
          onNavigate={onClose}
          end
        />
        <SidebarNavItem
          to="/documents"
          icon={FileText}
          label="Documents"
          onNavigate={onClose}
        />
        {isAdmin && (
          <SidebarNavItem
            to="/admin/employees"
            icon={Users}
            label="Employees"
            onNavigate={onClose}
          />
        )}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col border-t border-slate-200 px-3 pt-3 dark:border-slate-800">
        <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Recent Chats
        </p>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pb-3">
          {isLoading ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Loading chats...
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-center text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300">
              <p className="mb-2">{error}</p>
              <button
                type="button"
                onClick={() => refreshChats({ silent: false })}
                className="font-medium underline"
              >
                Retry
              </button>
            </div>
          ) : chats.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
              No chats yet. Start a new conversation above.
            </div>
          ) : (
            <>
              <ul className="space-y-0.5">
                {chats.map((item) => {
                  const isActive = location.pathname === `/chat/${item._id}`;
                  const title = item.title || "New Chat";

                  return (
                    <li
                      key={item._id}
                      className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${
                        isActive
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200"
                          : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      }`}
                    >
                      <Link
                        to={`/chat/${item._id}`}
                        onClick={onClose}
                        title={title}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        <MessageSquare
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive
                              ? "text-indigo-600 dark:text-indigo-400"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{title}</span>
                      </Link>

                      <div className="flex shrink-0 items-center opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setRenameTarget(item);
                          }}
                          aria-label={`Rename ${title}`}
                          title="Rename chat"
                          className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDeleteTarget(item);
                          }}
                          aria-label={`Delete ${title}`}
                          title="Delete chat"
                          className="rounded p-1 text-slate-400 hover:bg-red-100 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-slate-500 dark:hover:bg-red-950/70 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {pagination.hasMore && (
                <div className="pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={isLoadingMore}
                    onClick={loadMoreChats}
                    className="w-full text-xs"
                  >
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mb-2.5 flex items-start justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {user?.name || "User"}
            </p>
            {user?.email && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {user.email}
              </p>
            )}
          </div>
          <Badge variant={isAdmin ? "info" : "neutral"} className="shrink-0">
            {isAdmin ? "Admin" : "Employee"}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <NavLink
            to="/account"
            onClick={onClose}
            className={({ isActive }) =>
              `inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                isActive
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/80 dark:bg-indigo-950/70 dark:text-indigo-300"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              }`
            }
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            Account
          </NavLink>
          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            className="flex-1 text-xs"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Logout
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[260px] lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 dark:lg:border-slate-800">
        {navContent}
      </aside>

      {isOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] dark:bg-slate-950/75"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-[260px] max-w-[85vw] flex-col shadow-xl">
            {navContent}
          </aside>
        </div>
      )}

      <RenameChatModal
        chat={renameTarget}
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        onRenamed={(updatedChat) => {
          upsertChat(updatedChat);
          toast.success("Chat renamed.");
        }}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        title="Delete chat?"
        description="This permanently removes this conversation and its messages."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={isDeleting}
              onClick={() => setDeleteTarget(null)}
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
            {deleteTarget?.title || "this chat"}
          </span>
          ?
        </p>
      </Modal>
    </>
  );
}

export default Sidebar;
