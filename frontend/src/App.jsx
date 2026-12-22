import { Suspense, lazy } from "react";
import { Loader2 } from "lucide-react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "./components/common/ErrorBoundary.jsx";
import {
  PublicOnlyRoute,
  RequireAdmin,
  RequireAuth,
} from "./components/layout/ProtectedRoute.jsx";
import { AppShell } from "./components/layout/AppShell.jsx";
import LoginPage from "./pages/LoginPage.jsx";

const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage.jsx"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage.jsx"));
const ChatPage = lazy(() => import("./pages/ChatPage.jsx"));
const DocumentsPage = lazy(() => import("./pages/DocumentsPage.jsx"));
const EmployeesPage = lazy(() => import("./pages/EmployeesPage.jsx"));
const AccountPage = lazy(() => import("./pages/AccountPage.jsx"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage.jsx"));

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[50vh] flex-col items-center justify-center gap-2 bg-slate-50 px-4 text-slate-600 dark:bg-slate-950 dark:text-slate-300"
    >
      <Loader2
        className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400"
        aria-hidden="true"
      />
      <p className="text-sm font-medium">Loading...</p>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>

          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route path="/" element={<Navigate to="/chat" replace />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/chat/:chatId" element={<ChatPage />} />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/account" element={<AccountPage />} />

              <Route element={<RequireAdmin />}>
                <Route path="/admin/employees" element={<EmployeesPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
