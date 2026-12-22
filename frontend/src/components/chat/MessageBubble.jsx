import { Children, cloneElement, isValidElement, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, Bot, Loader2, RefreshCw, User } from "lucide-react";
import { formatCitationLabel } from "../../utils/format.js";
import { Button } from "../common/Button.jsx";
import { SourceCards } from "./SourceCards.jsx";

const CITATION_TOKEN_RE = /(\[\d+\])/g;

const normalizePage = (page) =>
  typeof page === "number" && Number.isInteger(page) && page >= 1 ? page : null;

const transformTextWithCitations = (text, sources, onSelectSource, keyPrefix) => {
  if (!Array.isArray(sources) || sources.length === 0) {
    return text;
  }

  const parts = text.split(CITATION_TOKEN_RE);
  if (parts.length === 1) {
    return text;
  }

  return parts.map((part, idx) => {
    const match = /^\[(\d+)\]$/.exec(part);
    if (!match) {
      return part;
    }

    const citationNumber = Number.parseInt(match[1], 10);
    if (
      !Number.isInteger(citationNumber) ||
      citationNumber < 1 ||
      citationNumber > sources.length
    ) {
      return part;
    }

    const source = sources[citationNumber - 1];
    if (!source?.document_id) {
      return part;
    }

    const page = normalizePage(source.page);
    const label = formatCitationLabel(source);

    return (
      <button
        key={`${keyPrefix}-cite-${idx}`}
        type="button"
        title={`Open ${label}`}
        aria-label={`Open source ${citationNumber}: ${label}`}
        onClick={() =>
          onSelectSource?.({
            documentId: source.document_id,
            filename: source.filename || "Document",
            page,
          })
        }
        className="mx-0.5 inline-flex align-baseline items-center rounded bg-indigo-100 px-1 py-0 text-[11px] font-semibold leading-5 text-indigo-700 transition-colors hover:bg-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:bg-indigo-900/70 dark:text-indigo-200 dark:hover:bg-indigo-800"
      >
        [{citationNumber}]
      </button>
    );
  });
};

function InlineCode({ className, children }) {
  return (
    <code
      className={`rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800 dark:bg-slate-800 dark:text-slate-200 ${
        className || ""
      }`}
    >
      {children}
    </code>
  );
}

function PreBlock({ children }) {
  return (
    <pre className="my-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-3 text-xs text-slate-100 dark:border-slate-700 dark:bg-slate-950 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
      {children}
    </pre>
  );
}

const renderWithCitations = (children, sources, onSelectSource, keyPrefix = "c") =>
  Children.map(children, (child, idx) => {
    if (typeof child === "string") {
      return transformTextWithCitations(
        child,
        sources,
        onSelectSource,
        `${keyPrefix}-${idx}`
      );
    }

    if (isValidElement(child)) {
      if (
        child.type === "code" ||
        child.type === "pre" ||
        child.type === InlineCode ||
        child.type === PreBlock
      ) {
        return child;
      }
      if (child.props?.children) {
        return cloneElement(child, {
          children: renderWithCitations(
            child.props.children,
            sources,
            onSelectSource,
            `${keyPrefix}-${idx}`
          ),
        });
      }
    }

    return child;
  });

export function ThinkingBubble() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-3"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
        <Bot className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        <Loader2
          className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400"
          aria-hidden="true"
        />
        <span>Searching knowledge base...</span>
      </div>
    </div>
  );
}

export function MessageBubble({
  message,
  isSending = false,
  onSelectSource,
  onRetry,
  retryPrompt = "",
}) {
  const isUser = message?.role === "user";
  const isFailed = !isUser && message?.status === "failed";
  const rawSources = message?.sources;
  const sources = useMemo(
    () => (Array.isArray(rawSources) ? rawSources : []),
    [rawSources]
  );

  const markdownComponents = useMemo(
    () => ({
      h1: ({ children }) => (
        <h1 className="mt-4 mb-2 text-base font-bold text-slate-900 first:mt-0 dark:text-slate-100">
          {renderWithCitations(children, sources, onSelectSource, "h1")}
        </h1>
      ),
      h2: ({ children }) => (
        <h2 className="mt-3 mb-2 text-sm font-bold text-slate-900 first:mt-0 dark:text-slate-100">
          {renderWithCitations(children, sources, onSelectSource, "h2")}
        </h2>
      ),
      h3: ({ children }) => (
        <h3 className="mt-3 mb-1.5 text-sm font-semibold text-slate-900 first:mt-0 dark:text-slate-100">
          {renderWithCitations(children, sources, onSelectSource, "h3")}
        </h3>
      ),
      p: ({ children }) => (
        <p className="mb-2.5 last:mb-0 leading-relaxed text-slate-800 dark:text-slate-200">
          {renderWithCitations(children, sources, onSelectSource, "p")}
        </p>
      ),
      ul: ({ children }) => (
        <ul className="mb-2.5 list-disc space-y-1 pl-5 text-slate-800 last:mb-0 dark:text-slate-200">
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol className="mb-2.5 list-decimal space-y-1 pl-5 text-slate-800 last:mb-0 dark:text-slate-200">
          {children}
        </ol>
      ),
      li: ({ children }) => (
        <li className="leading-relaxed">
          {renderWithCitations(children, sources, onSelectSource, "li")}
        </li>
      ),
      blockquote: ({ children }) => (
        <blockquote className="my-2.5 border-l-3 border-indigo-400 bg-slate-50 px-3 py-2 text-slate-700 italic dark:border-indigo-500 dark:bg-slate-800/70 dark:text-slate-300">
          {renderWithCitations(children, sources, onSelectSource, "bq")}
        </blockquote>
      ),
      a: ({ href, children }) => (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded font-medium text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:decoration-indigo-600 dark:hover:text-indigo-300"
        >
          {children}
        </a>
      ),
      table: ({ children }) => (
        <div className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm dark:divide-slate-700">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }) => (
        <thead className="bg-slate-100 text-left text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {children}
        </thead>
      ),
      tbody: ({ children }) => (
        <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-700/80 dark:bg-slate-900">
          {children}
        </tbody>
      ),
      tr: ({ children }) => (
        <tr className="even:bg-slate-50/70 dark:even:bg-slate-800/40">{children}</tr>
      ),
      th: ({ children }) => (
        <th className="px-3 py-2 font-semibold whitespace-nowrap">
          {renderWithCitations(children, sources, onSelectSource, "th")}
        </th>
      ),
      td: ({ children }) => (
        <td className="px-3 py-2 align-top text-slate-700 dark:text-slate-200">
          {renderWithCitations(children, sources, onSelectSource, "td")}
        </td>
      ),
      pre: PreBlock,
      code: InlineCode,
      hr: () => (
        <hr className="my-3 border-slate-200 dark:border-slate-700" />
      ),
    }),
    [sources, onSelectSource]
  );

  if (isUser) {
    return (
      <div className="flex items-start justify-end gap-3">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs sm:max-w-[75%] dark:bg-indigo-500">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <User className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (isFailed) {
    return (
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="max-w-[90%] space-y-2.5 rounded-2xl rounded-tl-sm border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-xs sm:max-w-[80%] dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-100">
          <p className="leading-relaxed break-words">
            {message.content ||
              "I couldn't generate a response for that question. Please try again."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={isSending || !retryPrompt}
              onClick={() => onRetry?.(retryPrompt)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
        <Bot className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 max-w-[90%] flex-1 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm shadow-xs sm:max-w-[82%] dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0 break-words">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={markdownComponents}
          >
            {message.content || ""}
          </ReactMarkdown>
        </div>
        <SourceCards sources={sources} onSelectSource={onSelectSource} />
      </div>
    </div>
  );
}

export default MessageBubble;
