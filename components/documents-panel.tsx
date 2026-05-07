"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { FileStack, FileText, Loader2, Trash2 } from "lucide-react";

import { apiFetch } from "@/lib/api";
import type { DocumentSummary } from "@/lib/types";
import { formatDate } from "@/lib/utils";

export function DocumentsPanel({
  accessToken,
  documents,
  onDeleted
}: {
  accessToken: string;
  documents: DocumentSummary[];
  onDeleted: () => Promise<void> | void;
}) {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(fileId: string) {
    setDeletingId(fileId);

    try {
      const response = await apiFetch(`/api/documents/${fileId}`, accessToken, {
        method: "DELETE"
      });

      if (!response.ok) {
        const error = (await response.json()) as { error?: string; detail?: string };
        throw new Error(error.error || error.detail || "Delete failed.");
      }

      await onDeleted();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Delete failed.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="panel-float p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="eyebrow">Library</p>
          <h2 className="mt-2 text-xl font-semibold text-white">Uploaded documents</h2>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Your indexed knowledge base, grouped by file and ready for retrieval.
          </p>
        </div>
        <span className="chip">
          <FileStack className="h-3.5 w-3.5 text-sky-300" />
          {documents.length} files
        </span>
      </div>

      <div className="mt-5 space-y-3">
        {documents.length ? (
          documents.map((document, index) => (
            <motion.div
              key={document.fileId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.04 }}
              className="panel-soft flex items-start gap-3 px-4 py-4 transition hover:border-white/15 hover:bg-white/[0.04]"
            >
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <FileText className="h-4 w-4 text-zinc-100" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-white">{document.fileName}</p>
                <p className="mt-1 text-sm text-zinc-400">
                  {document.totalChunks} chunks • {formatDate(document.uploadedAt)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">{Math.max(1, Math.round(document.fileSize / 1024))} KB</p>
              </div>

              <button
                type="button"
                onClick={() => handleDelete(document.fileId)}
                disabled={deletingId === document.fileId}
                className="rounded-2xl border border-white/10 bg-black/20 p-2 text-zinc-400 transition hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-200 disabled:opacity-60"
                aria-label={`Delete ${document.fileName}`}
              >
                {deletingId === document.fileId ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </button>
            </motion.div>
          ))
        ) : (
          <div className="panel-soft px-4 py-6 text-sm leading-6 text-zinc-400">
            No documents indexed yet. Upload Markdown files to populate your vector store.
          </div>
        )}
      </div>
    </section>
  );
}
