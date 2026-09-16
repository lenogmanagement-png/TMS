import { Archive } from "lucide-react";

export default function ArchivePage() {
  return (
    <div className="space-y-8 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-400">
          <Archive size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Archive</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Archived items and records
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-12 flex flex-col items-center justify-center text-center gap-3">
        <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-full">
          <Archive size={32} className="text-slate-300" />
        </div>
        <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-300">Nothing archived yet</h2>
        <p className="text-sm text-slate-400 max-w-xs">
          Archived items will appear here.
        </p>
      </div>
    </div>
  );
}
