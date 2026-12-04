import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { takeSignInStarted } from "@/lib/post-auth";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Seatline — event seats, held fairly" },
      {
        name: "description",
        content:
          "Pick an event, choose your seats, hold them for two minutes, and confirm. Every event gives out exactly the seats it has.",
      },
      { property: "og:title", content: "Seatline — event seats, held fairly" },
      {
        property: "og:description",
        content:
          "Pick an event, choose your seats, hold them for two minutes, and confirm. Every event gives out exactly the seats it has.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const STEPS = [
  {
    title: "Hold",
    text: "Choose an event and pick your seats. They are yours for two minutes, with the clock in view.",
  },
  {
    title: "Confirm",
    text: "Confirm before the clock runs out. Pressing twice or retrying never books twice.",
  },
  {
    title: "Release",
    text: "Cancel, or let the clock run out, and the seats go straight back for the next person.",
  },
];

function Index() {
  const navigate = useNavigate();

  // A social sign-in or email confirmation link returns here; continue to the events.
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session && takeSignInStarted()) {
        navigate({ to: "/events", replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <span className="font-display text-xl font-bold tracking-tight">Seatline</span>
        <Button asChild variant="outline">
          <Link to="/auth">Sign in</Link>
        </Button>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-24 pt-12 sm:pt-20">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Concerts · shows · workshops
        </p>
        <h1 className="mt-4 max-w-3xl text-5xl font-extrabold leading-[1.02] sm:text-7xl">
          Every seat given out <span className="bg-signal px-2 text-signal-foreground">once</span>.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          Seatline keeps the count honest when an event gets rushed. Hold your seats, confirm them,
          and watch what is left update as others book.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/events">Browse events</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/auth">Create an account</Link>
          </Button>
        </div>

        <ol className="mt-20 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="bg-card p-6">
              <p className="font-mono text-xs font-semibold text-muted-foreground">0{index + 1}</p>
              <h2 className="mt-3 text-2xl font-bold">{step.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
