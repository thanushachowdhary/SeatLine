
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { rememberSignInStarted } from "@/lib/post-auth";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Seatline" },
      {
        name: "description",
        content: "Sign in or create a Seatline account to book event seats.",
      },
      { property: "og:title", content: "Sign in — Seatline" },
      {
        property: "og:description",
        content: "Sign in or create a Seatline account to book event seats.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "sign-in" | "sign-up";

function GoogleLogo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-[18px]!"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmSentTo, setConfirmSentTo] = useState<string | null>(null);

  // Already signed in: go straight to the events.
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) {
        navigate({ to: "/events", replace: true });
      }
    });

    return () => {
      active = false;
    };
  }, [navigate]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);

    try {
      if (mode === "sign-in") {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) {
          toast.error(error.message);
          return;
        }

        navigate({ to: "/events" });
        return;
      }

      rememberSignInStarted();

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { display_name: name.trim() },
        },
      });

      if (error) {
        toast.error(error.message);
        return;
      }

      if (data.session) {
        navigate({ to: "/events" });
      } else {
        setConfirmSentTo(email);
      }
    } finally {
      setBusy(false);
    }
  }

  // Google authentication using Supabase OAuth.
  async function handleProvider() {
    rememberSignInStarted();

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/events`,
      },
    });

    if (error) {
      toast.error(error.message);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="mx-auto w-full max-w-5xl px-6 py-6">
        <Link
          to="/"
          className="font-display text-xl font-bold tracking-tight"
        >
          Seatline
        </Link>
      </header>

      <main className="flex flex-1 items-start justify-center px-6 pb-16 pt-6 sm:pt-14">
        <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6 shadow-sm">
          {confirmSentTo ? (
            <div>
              <h1 className="text-2xl font-bold">Check your email</h1>

              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                We sent a confirmation link to{" "}
                <strong>{confirmSentTo}</strong>. Open it to finish
                creating your account, then you'll be signed in.
              </p>

              <Button
                variant="outline"
                className="mt-6 w-full"
                onClick={() => {
                  setConfirmSentTo(null);
                  setMode("sign-in");
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold">
                {mode === "sign-in"
                  ? "Sign in"
                  : "Create your account"}
              </h1>

              <p className="mt-1 text-sm text-muted-foreground">
                {mode === "sign-in"
                  ? "Welcome back. Your seats are waiting."
                  : "It takes a minute, then you can hold seats."}
              </p>

              <form
                onSubmit={handleSubmit}
                className="mt-6 space-y-4"
              >
                {mode === "sign-up" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="name">Your name</Label>

                    <Input
                      id="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      maxLength={80}
                      required
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>

                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>

                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={
                      mode === "sign-in"
                        ? "current-password"
                        : "new-password"
                    }
                    minLength={8}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  className="h-10 w-full"
                  disabled={busy}
                >
                  {mode === "sign-in"
                    ? "Sign in"
                    : "Create account"}
                </Button>
              </form>

              <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>

              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleProvider}
                  className="h-10 w-full gap-2.5 border-[#747775] bg-[#FFFFFF] px-3 text-[#1F1F1F] hover:bg-[#F2F2F2] hover:text-[#1F1F1F]"
                >
                  <GoogleLogo />
                  Continue with Google
                </Button>
              </div>

              <p className="mt-6 text-center text-sm text-muted-foreground">
                {mode === "sign-in"
                  ? "New here?"
                  : "Already have an account?"}{" "}

                <button
                  type="button"
                  className="font-medium text-foreground underline underline-offset-4"
                  onClick={() =>
                    setMode(
                      mode === "sign-in" ? "sign-up" : "sign-in"
                    )
                  }
                >
                  {mode === "sign-in"
                    ? "Create an account"
                    : "Sign in"}
                </button>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
