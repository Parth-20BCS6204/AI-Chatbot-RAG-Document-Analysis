"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowUp, CornerDownLeft, Loader2, Radar, Sparkles } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { apiFetch } from "@/lib/api";
import type { ChatMessage, ChatSource } from "@/lib/types";
import { decodeBase64Url } from "@/lib/utils";

const starterPrompts = [
  "Summarize the main themes across my uploaded docs.",
  "What implementation details are repeated most often?",
  "Extract action items and unresolved decisions."
];

export function ChatInterface({
  accessToken,
  documentCount
}: {
  accessToken: string;
  documentCount: number;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      content:
        "Upload a few Markdown files, then ask a question. I’ll retrieve the most relevant chunks before answering."
    }
  ]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [sources, setSources] = useState<ChatSource[]>([]);
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sources]);

  const canSend = useMemo(
    () => Boolean(input.trim()) && !isStreaming && documentCount > 0,
    [documentCount, input, isStreaming]
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSend) {
      return;
    }

    const nextUserMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: input.trim()
    };

    const assistantId = crypto.randomUUID();
    const nextMessages: ChatMessage[] = [
      ...messages,
      nextUserMessage,
      { id: assistantId, role: "assistant", content: "" }
    ];

    setMessages(nextMessages);
    setInput("");
    setIsStreaming(true);
    setSources([]);

    try {
      const response = await apiFetch("/api/chat", accessToken, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: nextMessages.filter((message) => message.content.trim())
        })
      });

      if (!response.ok || !response.body) {
        const error = (await response.json()) as { error?: string; detail?: string };
        throw new Error(error.error || error.detail || "Chat request failed.");
      }

      const sourceHeader = response.headers.get("X-RAG-Sources");
      if (sourceHeader) {
        setSources(JSON.parse(decodeBase64Url(sourceHeader)) as ChatSource[]);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let streamedText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        streamedText += decoder.decode(value, { stream: true });
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId ? { ...message, content: streamedText } : message
          )
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong.";
      setMessages((current) =>
        current.map((entry) =>
          entry.id === assistantId
            ? { ...entry, content: `I ran into an issue: ${message}` }
            : entry
        )
      );
    } finally {
      setIsStreaming(false);
    }
  }

  return (
    <section className="panel-float relative flex min-h-[78vh] flex-col overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-300/40 to-transparent" />
      <div className="absolute right-0 top-10 h-40 w-40 rounded-full bg-sky-400/10 blur-3xl" />
      <div className="border-b border-white/10 px-6 py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
            <Sparkles className="h-5 w-5 text-sky-300" />
          </div>
          <div>
            <p className="eyebrow">Chat</p>
            <h2 className="mt-1 text-xl font-semibold text-white">Grounded conversation</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Retrieval first, then response. Follow-ups stay in context.
            </p>
          </div>
          </div>
          <div className="chip self-start sm:self-auto">
            <Radar className="h-3.5 w-3.5 text-emerald-300" />
            {documentCount ? `${documentCount} docs online` : "Waiting for docs"}
          </div>
        </div>
      </div>

      <div className="scrollbar-subtle flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-4">
          {messages.map((message) => (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className={
                message.role === "user"
                  ? "ml-auto w-full max-w-2xl rounded-[28px] border border-sky-400/20 bg-gradient-to-br from-sky-400/16 to-sky-500/8 px-5 py-4 shadow-[0_0_0_1px_rgba(56,189,248,0.06)]"
                  : "mr-auto w-full max-w-3xl rounded-[28px] border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.03] px-5 py-4"
              }
            >
              <div className="mb-3 text-xs uppercase tracking-[0.28em] text-zinc-500">
                {message.role === "user" ? "You" : "Assistant"}
              </div>
              <div className="prose-chat">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {message.content || (isStreaming ? "Thinking..." : "")}
                </ReactMarkdown>
              </div>
            </motion.div>
          ))}

          {sources.length ? (
            <div className="panel-soft mx-auto w-full max-w-3xl px-4 py-4">
              <p className="text-xs uppercase tracking-[0.28em] text-zinc-500">Retrieved sources</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {sources.map((source) => (
                  <span
                    key={source.id}
                    className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-300"
                  >
                    {source.fileName} • {source.similarity.toFixed(2)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div ref={scrollAnchorRef} />
        </div>
      </div>

      <div className="border-t border-white/10 bg-gradient-to-t from-black/25 to-transparent px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-4xl">
          <div className="mb-4 flex flex-wrap gap-2">
            {starterPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => setInput(prompt)}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10"
              >
                {prompt}
              </button>
            ))}
          </div>

          {!documentCount ? (
            <div className="mb-4 rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
              Upload at least one Markdown file to enable retrieval-augmented chat.
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="relative">
            <div className="absolute left-5 top-4 z-10 flex items-center gap-2 text-[11px] uppercase tracking-[0.24em] text-zinc-500">
              <CornerDownLeft className="h-3.5 w-3.5" />
              Shift+Enter for newline
            </div>
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={
                documentCount
                  ? "Ask a grounded question about your documents..."
                  : "Upload docs to begin chatting..."
              }
              rows={1}
              className="min-h-[96px] w-full resize-none rounded-[28px] border border-white/10 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.05),transparent_32%),rgba(9,9,11,0.96)] px-5 pb-5 pt-10 pr-16 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-sky-400/40"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              disabled={!canSend}
              className="absolute bottom-4 right-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-zinc-500"
            >
              {isStreaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
