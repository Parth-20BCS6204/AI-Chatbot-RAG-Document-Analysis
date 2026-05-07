"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, Loader2, Sparkles } from "lucide-react";

import { apiFetch } from "@/lib/api";
import {
  clearLocalSession,
  getLocalToken,
  saveLocalSession,
  type LocalUser
} from "@/lib/local-auth";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured
} from "@/lib/supabase/client";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      if (getLocalToken()) {
        window.location.replace("/dashboard");
      }
      return;
    }

    let isMounted = true;
    const supabase = getSupabaseBrowserClient();

    supabase.auth.getSession().then(({ data }) => {
      if (isMounted && data.session) {
        router.replace("/dashboard");
      }
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.replace("/dashboard");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  async function handleAuth(mode: "signin" | "signup") {
    setIsPending(true);
    setMessage("");

    try {
      if (!isSupabaseConfigured()) {
        clearLocalSession();

        const endpoint = mode === "signin" ? "/api/auth/signin" : "/api/auth/signup";
        const response = await apiFetch(endpoint, null, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ email, password })
        });

        const result = (await response.json()) as {
          token?: string;
          user?: LocalUser;
          error?: string;
          detail?: string;
        };

        if (!response.ok || !result.token || !result.user) {
          throw new Error(result.error || result.detail || "Authentication failed.");
        }

        saveLocalSession(result.token, result.user);
        window.location.replace("/dashboard");
        return;
      }

      const supabase = getSupabaseBrowserClient();
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          throw error;
        }
        router.replace("/dashboard");
        return;
      }

      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        throw error;
      }

      if (data.session) {
        router.replace("/dashboard");
        return;
      }

      setMessage("Account created. Check your inbox if email confirmation is enabled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-12">
      <div className="absolute inset-0 bg-hero-glow opacity-70" />

      <section className="panel relative z-10 grid w-full max-w-5xl overflow-hidden lg:grid-cols-[1.1fr_0.9fr]">
        <div className="border-b border-white/10 p-8 lg:border-b-0 lg:border-r lg:p-12">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/20 bg-sky-400/10 px-3 py-1 text-xs text-sky-200">
            <Sparkles className="h-3.5 w-3.5" />
            FastAPI-powered retrieval
          </div>
          <h1 className="mt-8 max-w-xl text-4xl font-semibold text-white sm:text-5xl">
            A sharp RAG workspace with a real Python backend.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-zinc-300">
            The frontend stays sleek and fast in Next.js, while FastAPI handles
            markdown ingestion, embeddings, retrieval, and streaming answers.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            <div className="panel-soft p-4">
              <p className="eyebrow">Backend</p>
              <p className="mt-3 text-sm text-zinc-300">
                FastAPI endpoints for upload, vector search, and streaming chat.
              </p>
            </div>
            <div className="panel-soft p-4">
              <p className="eyebrow">Frontend</p>
              <p className="mt-3 text-sm text-zinc-300">
                Next.js 14 UI with responsive dark-mode panels and motion.
              </p>
            </div>
          </div>
        </div>

        <div className="p-8 lg:p-12">
          <div className="mb-8 flex items-center gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <KeyRound className="h-5 w-5 text-zinc-100" />
            </div>
            <div>
              <p className="text-lg font-semibold text-white">Sign in</p>
              <p className="text-sm text-zinc-400">
                {isSupabaseConfigured()
                  ? "Supabase email/password auth from the client."
                  : "Local FastAPI auth with SQLite-backed sessions."}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm text-zinc-400">Email</span>
              <input
                className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none ring-0 transition placeholder:text-zinc-600 focus:border-sky-400/40"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="team@company.com"
                required
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm text-zinc-400">Password</span>
              <input
                className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none ring-0 transition placeholder:text-zinc-600 focus:border-sky-400/40"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={6}
                placeholder="Minimum 6 characters"
                required
              />
            </label>

            {message ? (
              <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                {message}
              </div>
            ) : null}

            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleAuth("signin")}
                disabled={isPending}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Sign in
              </button>
              <button
                type="button"
                onClick={() => handleAuth("signup")}
                disabled={isPending}
                className="inline-flex h-11 items-center justify-center rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-medium text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Create account
              </button>
            </div>
          </div>

          <div className="mt-8 flex items-center gap-2 text-sm text-zinc-500">
            <ArrowRight className="h-4 w-4" />
            {isSupabaseConfigured()
              ? "Your Supabase access token is sent to FastAPI as a bearer token."
              : "Your local FastAPI session token is stored in the browser and sent as a bearer token."}
          </div>
        </div>
      </section>
    </main>
  );
}
