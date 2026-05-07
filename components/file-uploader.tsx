"use client";

import { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { FileText, Loader2, Sparkles, UploadCloud } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";

type UploadResult = {
  success: boolean;
  files: Array<{
    fileId: string;
    fileName: string;
    chunks: number;
  }>;
  error?: string;
};

export function FileUploader({
  accessToken,
  onUploaded
}: {
  accessToken: string;
  onUploaded: () => Promise<void> | void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [feedback, setFeedback] = useState<string>("Drop Markdown files to build your retrieval index.");

  const totalSize = useMemo(
    () => files.reduce((sum, file) => sum + file.size, 0),
    [files]
  );

  function handleFiles(nextFiles: FileList | File[]) {
    const normalized = Array.from(nextFiles).filter((file) => file.name.toLowerCase().endsWith(".md"));
    setFiles(normalized);
    setFeedback(
      normalized.length
        ? `${normalized.length} file${normalized.length > 1 ? "s" : ""} ready for ingestion.`
        : "Only Markdown (.md) files are supported."
    );
  }

  async function uploadFiles() {
    if (!files.length) {
      return;
    }

    setIsUploading(true);
    setFeedback("Chunking and embedding your files...");

    try {
      const formData = new FormData();
      files.forEach((file) => formData.append("files", file));

      const response = await apiFetch("/api/documents", accessToken, {
        method: "POST",
        body: formData
      });

      const result = (await response.json()) as UploadResult & { detail?: string };

      if (!response.ok) {
        throw new Error(result.error || result.detail || "Upload failed.");
      }

      const chunkCount = result.files.reduce((sum, file) => sum + file.chunks, 0);
      setFeedback(`Indexed ${result.files.length} file${result.files.length > 1 ? "s" : ""} into ${chunkCount} searchable chunks.`);
      setFiles([]);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      await onUploaded();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <section className="panel-float relative overflow-hidden p-5">
      <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/40 to-transparent" />
      <div className="absolute -left-10 top-10 h-24 w-24 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="eyebrow">Ingestion</p>
          <h2 className="mt-2 text-xl font-semibold text-white">Upload Markdown files</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-400">
            Turn notes, RFCs, and docs into a live retrieval layer in one drop.
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
          <UploadCloud className="h-5 w-5 text-sky-300" />
        </div>
      </div>

      <motion.button
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.995 }}
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          handleFiles(event.dataTransfer.files);
        }}
        className={cn(
          "mt-5 flex min-h-[220px] w-full flex-col items-center justify-center rounded-[28px] border border-dashed px-6 text-center transition",
          isDragging
            ? "border-sky-400/70 bg-sky-400/10 shadow-[0_0_0_1px_rgba(56,189,248,0.12),0_0_80px_rgba(56,189,248,0.08)]"
            : "border-white/10 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.06),transparent_34%),rgba(10,10,12,0.92)] hover:border-white/20 hover:bg-white/[0.03]"
        )}
      >
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <FileText className="h-6 w-6 text-zinc-100" />
        </div>
        <h3 className="mt-5 text-lg font-medium text-white">Drag, drop, and embed</h3>
        <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-400">
          Upload multiple `.md` files. Each file is chunked, embedded with `text-embedding-3-small`, and stored in pgvector.
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
          {feedback}
        </div>
      </motion.button>

      <input
        ref={inputRef}
        type="file"
        accept=".md,text/markdown"
        multiple
        hidden
        onChange={(event) => handleFiles(event.target.files ?? [])}
      />

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={uploadFiles}
          disabled={!files.length || isUploading}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
          {isUploading ? "Indexing..." : "Start ingestion"}
        </button>
        <p className="text-sm text-zinc-500">
          {files.length ? `${files.length} files selected • ${Math.round(totalSize / 1024)} KB` : "No files selected yet"}
        </p>
      </div>

      {files.length ? (
        <div className="mt-5 space-y-2">
          {files.map((file) => (
            <div
              key={`${file.name}-${file.lastModified}`}
              className="panel-soft flex items-center justify-between px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-zinc-100">{file.name}</p>
                <p className="text-zinc-500">{Math.max(1, Math.round(file.size / 1024))} KB</p>
              </div>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-zinc-400">
                Markdown
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
