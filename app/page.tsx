"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { LoadingScreen } from "@/components/loading-screen";
import { getLocalToken } from "@/lib/local-auth";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured
} from "@/lib/supabase/client";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      window.location.replace(getLocalToken() ? "/dashboard" : "/login");
      return;
    }

    let isMounted = true;
    const supabase = getSupabaseBrowserClient();

    supabase.auth.getSession().then(({ data }) => {
      if (!isMounted) {
        return;
      }

      router.replace(data.session ? "/dashboard" : "/login");
    });

    return () => {
      isMounted = false;
    };
  }, [router]);

  return <LoadingScreen title="Routing you" description="Checking your session in the browser." />;
}
