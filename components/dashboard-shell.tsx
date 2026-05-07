"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BrainCircuit,
  Database,
  LogOut,
  MessageSquareText,
  Orbit,
  Sparkles,
  UploadCloud
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";

import { ChatInterface } from "@/components/chat-interface";
import { DocumentsPanel } from "@/components/documents-panel";
import { FileUploader } from "@/components/file-uploader";
import { LoadingScreen } from "@/components/loading-screen";
import { apiFetch } from "@/lib/api";
import {
  clearLocalSession,
  getLocalToken,
  getLocalUser,
  type LocalUser
} from "@/lib/local-auth";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured
} from "@/lib/supabase/client";
import type { DocumentSummary } from "@/lib/types";

export function DashboardShell() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [localUser, setLocalUser] = useState<LocalUser | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      let isMounted = true;

      async function loadLocal() {
        const token = getLocalToken();
        const user = getLocalUser();

        if (!token || !user) {
          setIsLoading(false);
          window.location.replace("/login");
          return;
        }

        try {
          const meResponse = await apiFetch("/api/auth/me", token);
          if (!meResponse.ok) {
            clearLocalSession();
            setIsLoading(false);
            window.location.replace("/login");
            return;
          }

          const response = await apiFetch("/api/documents", token);
          const result = (await response.json()) as {
            documents?: DocumentSummary[];
            error?: string;
            detail?: string;
          };

          if (!response.ok) {
            throw new Error(result.error || result.detail || "Unable to load documents.");
          }

          if (!isMounted) {
            return;
          }

          setLocalToken(token);
          setLocalUser(user);
          setDocuments(result.documents ?? []);
        } catch (nextError) {
          if (isMounted) {
            setError(nextError instanceof Error ? nextError.message : "Unable to load dashboard.");
          }
        } finally {
          if (isMounted) {
            setIsLoading(false);
          }
        }
      }

      loadLocal();

      return () => {
        isMounted = false;
      };
    }

    let isMounted = true;
    const supabase = getSupabaseBrowserClient();

    async function loadDocuments(accessToken: string) {
      const response = await apiFetch("/api/documents", accessToken);
      const result = (await response.json()) as {
        documents?: DocumentSummary[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(result.error || "Unable to load documents.");
      }

      if (isMounted) {
        setDocuments(result.documents ?? []);
      }
    }

    async function bootstrap() {
      try {
        const { data } = await supabase.auth.getSession();

        if (!data.session) {
          router.replace("/login");
          return;
        }

        if (!isMounted) {
          return;
        }

        setSession(data.session);
        await loadDocuments(data.session.access_token);
      } catch (nextError) {
        if (isMounted) {
          setError(nextError instanceof Error ? nextError.message : "Unable to load dashboard.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    bootstrap();

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!nextSession) {
        router.replace("/login");
        return;
      }

      setSession(nextSession);

      try {
        await loadDocuments(nextSession.access_token);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : "Unable to refresh documents.");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  async function refreshDocuments() {
    const accessToken = isSupabaseConfigured() ? session?.access_token : localToken;
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      const response = await apiFetch("/api/documents", accessToken);
      const result = (await response.json()) as {
        documents?: DocumentSummary[];
        error?: string;
        detail?: string;
      };

      if (!response.ok) {
        throw new Error(result.error || result.detail || "Unable to load documents.");
      }

      setDocuments(result.documents ?? []);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Unable to refresh documents.");
    }
  }

  async function signOut() {
    if (!isSupabaseConfigured()) {
      if (localToken) {
        await apiFetch("/api/auth/signout", localToken, { method: "POST" });
      }
      clearLocalSession();
      router.replace("/login");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (isLoading) {
    return <LoadingScreen />;
  }

  if (!session && !localToken) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="panel w-full max-w-lg p-6">
          <p className="text-lg font-semibold text-white">Dashboard unavailable</p>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            {error || "Sign in to access the dashboard."}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-4 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="panel-float grid-noise relative overflow-hidden px-6 py-6 lg:px-7 lg:py-7">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-300/40 to-transparent" />
          <div className="absolute -right-16 top-0 h-40 w-40 rounded-full bg-sky-400/10 blur-3xl" />
          <div className="absolute left-1/3 top-10 h-24 w-24 rounded-full bg-indigo-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="chip">
              <Orbit className="h-3.5 w-3.5 text-sky-300" />
              Local-first RAG cockpit
            </div>
            <h1 className="mt-4 max-w-3xl text-balance text-3xl font-semibold text-white sm:text-4xl">
              Query your Markdown library like it’s a living conversation.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-400 sm:text-[15px]">
              FastAPI runs ingestion, embeddings, retrieval, and streaming. The interface stays sharp, dark, and fast while your docs turn into a searchable knowledge surface.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="chip">
                <BrainCircuit className="h-3.5 w-3.5 text-cyan-300" />
                Retrieval-aware answers
              </span>
              <span className="chip">
                <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
                Streaming responses
              </span>
              <span className="chip">
                <Database className="h-3.5 w-3.5 text-emerald-300" />
                Local mode ready
              </span>
            </div>
          </div>

          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="stat-card min-w-[138px]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Database className="h-4 w-4 text-sky-300" />
                  <span className="text-sm">Docs</span>
                </div>
                <p className="mt-3 text-2xl font-semibold text-white">{documents.length}</p>
                <p className="mt-1 text-xs text-zinc-500">Indexed files</p>
              </div>
              <div className="stat-card min-w-[138px]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <UploadCloud className="h-4 w-4 text-cyan-300" />
                  <span className="text-sm">Chunks</span>
                </div>
                <p className="mt-3 text-2xl font-semibold text-white">
                  {documents.reduce((sum, item) => sum + item.totalChunks, 0)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Searchable units</p>
              </div>
              <div className="stat-card min-w-[138px]">
                <div className="flex items-center gap-2 text-zinc-300">
                  <MessageSquareText className="h-4 w-4 text-emerald-300" />
                  <span className="text-sm">Mode</span>
                </div>
                <p className="mt-3 text-2xl font-semibold text-white">Live</p>
                <p className="mt-1 text-xs text-zinc-500">Streaming chat</p>
              </div>
            </div>

            <button
              type="button"
              onClick={signOut}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4 text-sm font-medium text-zinc-200 transition hover:bg-white/5"
            >
              <LogOut className="h-4 w-4" />
              {session?.user.email ?? localUser?.email}
            </button>
          </div>
          </div>
        </header>

        <section className="grid gap-3 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="panel-soft px-5 py-4">
            <p className="eyebrow">Flow</p>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Drop Markdown. Generate embeddings. Retrieve the closest chunks. Answer with grounded context and follow-up memory.
            </p>
          </div>
          <div className="panel-soft px-5 py-4">
            <p className="eyebrow">Engine</p>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              {isSupabaseConfigured()
                ? "Supabase-backed retrieval with FastAPI orchestration."
                : "SQLite-backed local mode with FastAPI handling auth, docs, and chat."}
            </p>
          </div>
        </section>

        {error ? (
          <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
            {error}
          </div>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-6">
            {isSupabaseConfigured() && session ? (
              <FileUploader accessToken={session.access_token} onUploaded={refreshDocuments} />
            ) : null}
            {!isSupabaseConfigured() && localToken ? (
              <FileUploader accessToken={localToken} onUploaded={refreshDocuments} />
            ) : null}
            {isSupabaseConfigured() && session ? (
              <DocumentsPanel
                accessToken={session.access_token}
                documents={documents}
                onDeleted={refreshDocuments}
              />
            ) : null}
            {!isSupabaseConfigured() && localToken ? (
              <DocumentsPanel
                accessToken={localToken}
                documents={documents}
                onDeleted={refreshDocuments}
              />
            ) : null}
          </div>

          {isSupabaseConfigured() && session ? (
            <ChatInterface
              accessToken={session.access_token}
              documentCount={documents.length}
            />
          ) : null}
          {!isSupabaseConfigured() && localToken ? (
            <ChatInterface
              accessToken={localToken}
              documentCount={documents.length}
            />
          ) : null}
        </div>
      </div>
    </main>
  );
}
