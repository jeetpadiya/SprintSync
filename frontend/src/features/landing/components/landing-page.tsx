"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Command,
  FileText,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Inbox,
  Layers,
  Repeat,
  Sparkles,
  Terminal,
  Users,
  Zap,
} from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { HeroWorkspacePreview } from "@/features/landing/components/hero-workspace-preview";
import { scrollToLandingSection } from "@/lib/landing-scroll";

const FEATURE_CARDS = [
  {
    icon: Terminal,
    title: "Keyboard navigation & Cmd+K",
    description:
      "Jump across issues, views, docs, and status transitions using global shortcuts and the command palette with optimistic updates.",
  },
  {
    icon: Repeat,
    title: "Automated sprint cycles",
    description:
      "Run structured two-week cycles with live scope progress, automated backlog rollover, and clean active sprint tracking.",
  },
  {
    icon: Inbox,
    title: "Real-time Inbox & Socket.io sync",
    description:
      "Instant workspace broadcasts keep issue boards in sync while Inbox surfaces @mentions, assignments, and comment threads.",
  },
  {
    icon: FileText,
    title: "Tiptap docs & Saved Views",
    description:
      "Write collaborative specs in a structured editor and save custom multi-criteria issue filter views persisted to PostgreSQL.",
  },
  {
    icon: Users,
    title: "Multi-workspace",
    description:
      "Switch between organizations seamlessly with isolated teams, projects, cycles, and custom sidebar controls.",
  },
];

export function LandingPage() {
  useEffect(() => {
    const hash = window.location.hash.replace("#", "");
    if (!hash) return;

    const timer = window.setTimeout(() => {
      scrollToLandingSection(hash);
    }, 60);

    return () => window.clearTimeout(timer);
  }, []);

  const handleAnchorScroll = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) => {
    if (scrollToLandingSection(sectionId)) {
      e.preventDefault();
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <Navbar />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-[var(--border)] px-4 pb-16 pt-14 sm:pt-20">
          {/* Subtle top ambient highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(94,106,210,0.14),transparent_70%)]"
          />

          <div className="relative mx-auto flex max-w-5xl flex-col items-center text-center">
            {/* Version Tag */}
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-panel)] px-3 py-1 text-[12px] text-[var(--text-2)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
              <span>SprintSync 1.0</span>
              <span className="text-[var(--text-4)]">/</span>
              <span className="text-[var(--text-3)]">GitHub Sync + Gemini RAG</span>
            </div>

            {/* Headline */}
            <h1 className="max-w-3xl text-[30px] font-medium leading-[1.15] tracking-tight text-[var(--text)] sm:text-[44px]">
              Issue tracking built for modern engineering velocity
            </h1>

            {/* Subhead */}
            <p className="mt-4 max-w-2xl text-[14px] leading-relaxed text-[var(--text-3)] sm:text-[15px]">
              Combine keyboard-first issue tracking, automated GitHub pull request sync, a
              Gemini-powered hybrid RAG workspace agent, collaborative Tiptap docs, and real-time
              sprint cycles in one fast dark workspace.
            </p>

            {/* Primary / Secondary CTAs */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/register"
                className="flex h-9 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)]"
              >
                Get started
                <ArrowRight className="h-3.5 w-3.5 text-[var(--text)]" strokeWidth={1.5} />
              </Link>
              <Link
                href="/login"
                className="flex h-9 items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-4 text-[13px] font-normal text-[var(--text-2)] transition-colors duration-100 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
              >
                Log in
              </Link>
              <a
                href="#features"
                onClick={(e) => handleAnchorScroll(e, "features")}
                className="flex h-9 items-center gap-1.5 rounded-[var(--radius)] px-3 text-[13px] text-[var(--text-3)] transition-colors duration-100 ease-out hover:text-[var(--text)]"
              >
                Explore features
              </a>
            </div>

            {/* Capability Strip */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-3)]">
              <a
                href="#ai-agent"
                onClick={(e) => handleAnchorScroll(e, "ai-agent")}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--text-2)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.5} />
                Gemini Hybrid RAG Agent
              </a>
              <a
                href="#github"
                onClick={(e) => handleAnchorScroll(e, "github")}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--text-2)]"
              >
                <GitPullRequest className="h-3.5 w-3.5 text-[var(--success)]" strokeWidth={1.5} />
                GitHub App PR Automation
              </a>
              <a
                href="#features"
                onClick={(e) => handleAnchorScroll(e, "features")}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--text-2)]"
              >
                <Command className="h-3.5 w-3.5 text-[var(--text-2)]" strokeWidth={1.5} />
                Cmd+K Workflows
              </a>
            </div>

            <HeroWorkspacePreview />
          </div>
        </section>

        {/* Feature Spotlight 1: Gemini Hybrid RAG AI Agent */}
        <section
          id="ai-agent"
          className="scroll-mt-14 border-b border-[var(--border)] px-4 py-16 sm:py-20"
        >
          <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
                <Bot className="h-3.5 w-3.5" strokeWidth={1.5} />
                Workspace AI Agent
              </div>

              <h2 className="mt-4 text-[24px] font-medium leading-snug tracking-tight text-[var(--text)] sm:text-[28px]">
                Grounded answers and instant issue creation via Hybrid RAG
              </h2>

              <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-3)]">
                SprintSync continuously indexes your issues, comments, Tiptap documents, and
                projects into 768-dimensional PostgreSQL <code className="text-[var(--text-2)]">pgvector</code>{" "}
                embeddings. Ask the Gemini agent questions across your whole workspace or trigger
                structured actions without leaving context.
              </p>

              <ul className="mt-5 space-y-2.5 text-[13px] text-[var(--text-2)]">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Hybrid semantic vector search paired with live filter queries across issues,
                    cycles, and documents
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Tool-calling agent creates structured issues and projects with clickable
                    source citations
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Zero manual re-syncing — mutations automatically re-index embeddings in the
                    background
                  </span>
                </li>
              </ul>
            </div>

            {/* Agent Preview Mockup */}
            <div className="lg:col-span-7">
              <div className="rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 sm:p-5">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </div>
                    <span className="text-[12px] font-medium text-[var(--text)]">
                      SprintSync AI Agent
                    </span>
                  </div>
                  <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-3)]">
                    pgvector · 768-dim
                  </span>
                </div>

                <div className="mt-4 space-y-3.5">
                  {/* User Message */}
                  <div className="ml-auto max-w-md rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] px-3.5 py-2.5 text-[12.5px] text-[var(--text)]">
                    What blocked Cycle 14 webhook delivery, and open a High priority follow-up to
                    add audit logging for retry bursts?
                  </div>

                  {/* Tool Steps */}
                  <div className="flex flex-wrap gap-1.5">
                    {["vector_search", "search_issues", "search_documents", "create_issue"].map(
                      (tool) => (
                        <span
                          key={tool}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-3)]"
                        >
                          <Zap className="h-2.5 w-2.5 text-[var(--accent)]" />
                          {tool}
                        </span>
                      ),
                    )}
                  </div>

                  {/* Agent Response */}
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3.5 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                    <p>
                      Cycle 14 webhook delivery stalled on{" "}
                      <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent)]">
                        ENG-118
                      </span>{" "}
                      pending backoff queue tuning and the{" "}
                      <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent)]">
                        DOC-7
                      </span>{" "}
                      GitHub event replay architecture spec.
                    </p>
                    <div className="mt-3 flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-3 py-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          ENG-131
                        </span>
                        <span className="text-[12px] font-medium text-[var(--text)]">
                          Add audit logs for webhook retry bursts
                        </span>
                      </div>
                      <span className="rounded bg-[var(--warning)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                        High
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Spotlight 2: GitHub App & PR Automation */}
        <section
          id="github"
          className="scroll-mt-14 border-b border-[var(--border)] px-4 py-16 sm:py-20"
        >
          <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-10 lg:grid-cols-12">
            {/* GitHub Sync Visual Card */}
            <div className="order-2 lg:order-1 lg:col-span-7">
              <div className="rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 sm:p-5">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2">
                    <GitPullRequest className="h-4 w-4 text-[var(--success)]" />
                    <span className="font-mono text-[12px] text-[var(--text)]">
                      acme/sprintsync-core
                    </span>
                    <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-3)]">
                      PR #84
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--success)]">
                    <GitMerge className="h-3 w-3" />
                    Merged to main
                  </span>
                </div>

                {/* Branch & PR Details */}
                <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11.5px] text-[var(--text-2)]">
                      <GitBranch className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span>feat/eng-118-otp-rate-limiter</span>
                    </div>
                    <span className="text-[11px] text-[var(--text-3)]">
                      Linked automatically via ENG-118
                    </span>
                  </div>

                  {/* Lifecycle Transition Strip */}
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {[
                      { event: "Branch linked", state: "In Progress", done: true },
                      { event: "PR opened", state: "In Review", done: true },
                      { event: "PR merged", state: "Done", done: true },
                    ].map((step) => (
                      <div
                        key={step.event}
                        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-2.5"
                      >
                        <div className="text-[10.5px] text-[var(--text-4)]">{step.event}</div>
                        <div className="mt-1 flex items-center gap-1.5 text-[12px] font-medium text-[var(--text)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                          {step.state}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Review Queue Footer */}
                <div className="mt-3 flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] px-3.5 py-2.5 text-[12px]">
                  <span className="text-[var(--text-2)]">Unified Pull Request Reviews Queue</span>
                  <span className="font-mono text-[11px] text-[var(--text-3)]">
                    +420 -84 · 6 files
                  </span>
                </div>
              </div>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-5">
              <div className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--success)]">
                <GitPullRequest className="h-3.5 w-3.5" strokeWidth={1.5} />
                GitHub App Integration
              </div>

              <h2 className="mt-4 text-[24px] font-medium leading-snug tracking-tight text-[var(--text)] sm:text-[28px]">
                Automate issue states from branch to merge
              </h2>

              <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-3)]">
                Install the SprintSync GitHub App per workspace and map repositories directly to
                your teams. Mention an issue key like <code className="text-[var(--text-2)]">ENG-118</code>{" "}
                in a branch or pull request title and SprintSync handles the status transitions.
              </p>

              <ul className="mt-5 space-y-2.5 text-[13px] text-[var(--text-2)]">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Moves issues to <strong className="font-medium text-[var(--text)]">In Review</strong>{" "}
                    on PR open and <strong className="font-medium text-[var(--text)]">Done</strong> on
                    merge automatically
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Inspect linked pull requests, commits, and review status inside each issue or
                    the dedicated Reviews queue
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]"
                    strokeWidth={1.5}
                  />
                  <span>
                    Verified webhook signature handling keeps repository sync fast and secure
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Full Platform Capabilities Grid */}
        <section id="features" className="scroll-mt-14 border-b border-[var(--border)] px-4 py-16 sm:py-20">
          <div className="mx-auto max-w-5xl">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)]">
                <Layers className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.5} />
                Full Workspace Stack
              </div>
              <h2 className="mt-3 text-[24px] font-medium tracking-tight text-[var(--text)] sm:text-[28px]">
                Everything needed to plan, ship, and collaborate
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-3)]">
                Designed around low-latency interactions, clear engineering workflows, and
                persistent team customization.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-6">
              {FEATURE_CARDS.map((card, index) => {
                const Icon = card.icon;
                const spanClass = index < 3 ? "lg:col-span-2" : "lg:col-span-3";
                return (
                  <div
                    key={card.title}
                    className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-5 transition-colors duration-100 hover:border-[var(--border-strong)] ${spanClass}`}
                  >
                    <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)]">
                      <Icon className="h-4 w-4 text-[var(--text-2)]" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-[14px] font-medium text-[var(--text)]">{card.title}</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-3)]">
                      {card.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA Section */}
        <section className="px-4 py-16">
          <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-6 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 sm:flex-row sm:items-center sm:p-8">
            <div>
              <h2 className="text-[20px] font-medium tracking-tight text-[var(--text)] sm:text-[22px]">
                Set up your SprintSync workspace in under two minutes
              </h2>
              <p className="mt-1.5 text-[13px] text-[var(--text-3)]">
                Create your workspace, connect GitHub repositories, and query issues with the
                Gemini AI Agent right away.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Link
                href="/register"
                className="flex h-9 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)]"
              >
                Create workspace
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
              <Link
                href="/login"
                className="flex h-9 items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-4 text-[13px] text-[var(--text-2)] transition-colors duration-100 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
              >
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
