import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { ThemeToggle } from "../components/common/ThemeToggle.jsx";

export default function NotFoundPage() {
  const { isAuthenticated } = useAuth();
  const target = isAuthenticated ? "/chat" : "/login";
  const label = isAuthenticated ? "Go to Chat" : "Go to Sign In";

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <EmptyState
        icon={Compass}
        title="Page not found"
        description="The page you requested does not exist or may have been moved."
        action={
          <Link
            to={target}
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            {label}
          </Link>
        }
      />
    </main>
  );
}
