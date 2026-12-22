/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Menu } from "lucide-react";
import { Outlet, useLocation, useOutletContext } from "react-router-dom";
import { ChatProvider } from "../../context/ChatContext.jsx";
import { ThemeToggle } from "../common/ThemeToggle.jsx";
import { Sidebar } from "./Sidebar.jsx";
import { PdfViewerDrawer } from "../documents/PdfViewerDrawer.jsx";

const getSectionTitle = (pathname) => {
  if (pathname === "/chat" || pathname.startsWith("/chat/")) {
    return "Chat";
  }
  if (pathname.startsWith("/documents")) {
    return "Knowledge Base";
  }
  if (pathname.startsWith("/admin/employees")) {
    return "Employees";
  }
  if (pathname.startsWith("/account")) {
    return "Account";
  }
  return "Enterprise Knowledge Assistant";
};

const normalizePageNumber = (page) => {
  if (typeof page === "number" && Number.isInteger(page) && page >= 1) {
    return page;
  }
  return null;
};

export function AppShell() {
  const location = useLocation();
  const [drawerOpenPath, setDrawerOpenPath] = useState(null);
  const [activePdf, setActivePdf] = useState(null);

  const isMobileNavOpen = drawerOpenPath === location.pathname;
  const sectionTitle = getSectionTitle(location.pathname);

  const closeMobileNav = useCallback(() => {
    setDrawerOpenPath(null);
  }, []);

  const toggleMobileNav = useCallback(() => {
    setDrawerOpenPath((prev) =>
      prev === location.pathname ? null : location.pathname
    );
  }, [location.pathname]);

  const openPdf = useCallback(({ documentId, filename, page = null }) => {
    if (!documentId) return;
    setActivePdf({
      documentId,
      filename: filename || "Document",
      page: normalizePageNumber(page),
    });
  }, []);

  const closePdf = useCallback(() => {
    setActivePdf(null);
  }, []);

  useEffect(() => {
    if (!isMobileNavOpen || activePdf) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setDrawerOpenPath(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileNavOpen, activePdf]);

  const outletContext = useMemo(
    () => ({
      openPdf,
      closePdf,
      activePdf,
    }),
    [openPdf, closePdf, activePdf]
  );

  return (
    <ChatProvider>
      <div className="flex min-h-screen overflow-x-clip bg-slate-50 dark:bg-slate-950">
        <Sidebar isOpen={isMobileNavOpen} onClose={closeMobileNav} />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95 lg:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={toggleMobileNav}
                aria-label="Open navigation menu"
                aria-expanded={isMobileNavOpen}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>

              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {sectionTitle}
              </span>
            </div>

            <ThemeToggle />
          </header>

          <main className="min-w-0 flex-1">
            <Outlet context={outletContext} />
          </main>
        </div>

        <PdfViewerDrawer activePdf={activePdf} onClose={closePdf} />
      </div>
    </ChatProvider>
  );
}

export const usePdfViewer = () => {
  const ctx = useOutletContext();
  return (
    ctx || {
      openPdf: () => {},
      closePdf: () => {},
      activePdf: null,
    }
  );
};

export default AppShell;
