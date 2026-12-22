import { FileText } from "lucide-react";

const normalizePage = (page) =>
  typeof page === "number" && Number.isInteger(page) && page >= 1 ? page : null;

export function SourceCards({ sources, onSelectSource }) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return null;
  }

  const seen = new Set();
  const deduped = [];

  sources.forEach((source, idx) => {
    if (!source?.document_id) return;
    const page = normalizePage(source.page);
    const key = `${source.document_id}:${page ?? "null"}`;
    if (seen.has(key)) return;
    seen.add(key);
    deduped.push({
      key,
      index: idx + 1,
      documentId: source.document_id,
      filename: source.filename || "Document",
      page,
    });
  });

  if (deduped.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-700/80">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Sources
      </p>
      <div className="flex flex-wrap gap-2">
        {deduped.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() =>
              onSelectSource?.({
                documentId: item.documentId,
                filename: item.filename,
                page: item.page,
              })
            }
            className="group inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-200"
          >
            <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-indigo-100 px-1 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-900/70 dark:text-indigo-300">
              {item.index}
            </span>
            <FileText
              className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-indigo-600 dark:text-slate-500 dark:group-hover:text-indigo-300"
              aria-hidden="true"
            />
            <span className="max-w-[200px] truncate font-medium">
              {item.filename}
            </span>
            {item.page != null && (
              <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                Page {item.page}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export default SourceCards;
