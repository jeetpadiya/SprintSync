"use client";

import { useState } from "react";
import {
  AtSign,
  CheckCircle2,
  FileText,
  Filter,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Inbox,
  Layers,
  Repeat,
  Search,
  Sparkles,
  UserCheck,
  Zap,
} from "lucide-react";
import { SprintSyncLogo } from "@/components/ui/sprintsync-logo";

type PreviewTabId =
  | "inbox"
  | "cycle"
  | "agent"
  | "reviews"
  | "views"
  | "docs";

type PreviewIssueStatus = "In Progress" | "In Review" | "Done" | "Backlog";

interface PreviewIssue {
  id: string;
  title: string;
  status: PreviewIssueStatus;
  pr: string | null;
  assignee: string;
}

const PREVIEW_TABS: Array<{
  id: PreviewTabId;
  label: string;
  breadcrumb: string;
  badge: string | null;
}> = [
  { id: "inbox", label: "Inbox", breadcrumb: "Inbox · Notifications", badge: "3" },
  { id: "cycle", label: "Active Cycle", breadcrumb: "Cycle 14 · Active", badge: "14" },
  { id: "agent", label: "AI Agent", breadcrumb: "Gemini RAG · pgvector", badge: "RAG" },
  { id: "reviews", label: "PR Reviews", breadcrumb: "Pull Request Queue", badge: "3" },
  { id: "views", label: "Saved Views", breadcrumb: "Saved Issue Views", badge: "3" },
  { id: "docs", label: "Docs", breadcrumb: "Collaborative Specs", badge: null },
];

const INITIAL_PREVIEW_ISSUES: PreviewIssue[] = [
  {
    id: "ENG-118",
    title: "Tune webhook backoff queue & replay delivery logs",
    status: "In Review",
    pr: "#84 Open",
    assignee: "AR",
  },
  {
    id: "ENG-119",
    title: "Index workspace docs into 768-dim pgvector embeddings",
    status: "Done",
    pr: "#81 Merged",
    assignee: "JK",
  },
  {
    id: "ENG-122",
    title: "Persist notification filter preferences across sessions",
    status: "In Progress",
    pr: "#87 Draft",
    assignee: "MS",
  },
  {
    id: "ENG-124",
    title: "Sync GitHub App installation webhook events per repo",
    status: "Backlog",
    pr: null,
    assignee: "TR",
  },
];

const STATUS_CYCLE: PreviewIssueStatus[] = [
  "Backlog",
  "In Progress",
  "In Review",
  "Done",
];

const STATUS_DOT_COLOR: Record<PreviewIssueStatus, string> = {
  Backlog: "var(--text-4)",
  "In Progress": "var(--accent)",
  "In Review": "var(--warning)",
  Done: "var(--success)",
};

const INITIAL_INBOX_ITEMS = [
  {
    id: "notif-1",
    type: "mention" as const,
    issueId: "ENG-118",
    summary: "@alex mentioned you: Verify backoff retry threshold before merge",
    age: "4m",
    unread: true,
  },
  {
    id: "notif-2",
    type: "pr" as const,
    issueId: "ENG-119",
    summary: "PR #81 merged to main — issue automatically moved to Done",
    age: "22m",
    unread: true,
  },
  {
    id: "notif-3",
    type: "assign" as const,
    issueId: "ENG-122",
    summary: "Maya assigned ENG-122 to you in Cycle 14",
    age: "1h",
    unread: false,
  },
];

const AGENT_PROMPTS = [
  {
    id: "blockers",
    label: "Cycle blockers",
    query: "Which Cycle 14 issues are currently blocked or awaiting PR merge?",
    tools: ["vector_search", "search_issues", "get_cycles"],
    answerPrefix: "ENG-118 is in review under ",
    citeIssue: "PR #84",
    answerSuffix: ", while ENG-122 has an active draft waiting on preference persistence tests.",
  },
  {
    id: "specs",
    label: "Summarize PR sync spec",
    query: "How does GitHub PR merge automation transition linked SprintSync issues?",
    tools: ["search_documents", "vector_search"],
    answerPrefix: "Per ",
    citeIssue: "DOC-7",
    answerSuffix: ", opening a PR shifts linked ENG-* issues to In Review; merging moves them to Done automatically.",
  },
];

const PR_REVIEWS = [
  {
    repo: "acme/sprintsync-core",
    pr: "#84",
    branch: "feat/eng-118-webhook-backoff",
    issue: "ENG-118",
    state: "Open",
    diff: "+420 -84",
  },
  {
    repo: "acme/sprintsync-core",
    pr: "#81",
    branch: "feat/eng-119-pgvector-docs",
    issue: "ENG-119",
    state: "Merged",
    diff: "+312 -45",
  },
  {
    repo: "acme/sprintsync-web",
    pr: "#87",
    branch: "fix/eng-122-notif-prefs",
    issue: "ENG-122",
    state: "Draft",
    diff: "+148 -29",
  },
];

const SAVED_VIEWS = [
  {
    name: "Urgent & In Review",
    filters: ["Cycle 14", "In Review", "Linked PR"],
    count: 5,
  },
  {
    name: "Synced GitHub Pull Requests",
    filters: ["Has PR", "Auto-close enabled"],
    count: 8,
  },
  {
    name: "Unassigned Backlog",
    filters: ["Backlog", "No Assignee"],
    count: 11,
  },
];

const DOC_SPECS = [
  {
    key: "DOC-7",
    title: "GitHub App Webhook Replay & Status Automation",
    updated: "Updated 12m ago",
    indexed: true,
  },
  {
    key: "DOC-9",
    title: "768-dim Gemini Embedding Pipeline with pgvector",
    updated: "Updated 2h ago",
    indexed: true,
  },
  {
    key: "DOC-12",
    title: "Cycle 14 Scope, Rollover Rules & Velocity Metrics",
    updated: "Updated 1d ago",
    indexed: true,
  },
];

export function HeroWorkspacePreview() {
  const [activeTab, setActiveTab] = useState<PreviewTabId>("cycle");
  const [statusFilter, setStatusFilter] = useState<"All" | PreviewIssueStatus>("All");
  const [issues, setIssues] = useState<PreviewIssue[]>(INITIAL_PREVIEW_ISSUES);
  const [inboxItems, setInboxItems] = useState(INITIAL_INBOX_ITEMS);
  const [agentPromptId, setAgentPromptId] = useState<string>(AGENT_PROMPTS[0].id);

  const currentTabMeta = PREVIEW_TABS.find((t) => t.id === activeTab) ?? PREVIEW_TABS[1];
  const unreadCount = inboxItems.filter((item) => item.unread).length;

  const filteredIssues =
    statusFilter === "All"
      ? issues
      : issues.filter((issue) => issue.status === statusFilter);

  const cycleIssueStatus = (issueId: string) => {
    setIssues((prev) =>
      prev.map((issue) => {
        if (issue.id !== issueId) return issue;
        const idx = STATUS_CYCLE.indexOf(issue.status);
        const nextStatus = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
        return { ...issue, status: nextStatus };
      }),
    );
  };

  const toggleInboxUnread = (id: string) => {
    setInboxItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, unread: !item.unread } : item)),
    );
  };

  const activeAgentPrompt =
    AGENT_PROMPTS.find((prompt) => prompt.id === agentPromptId) ?? AGENT_PROMPTS[0];

  return (
    <div className="mt-12 w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] text-left shadow-2xl">
      {/* Window Chrome */}
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elev)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <SprintSyncLogo className="h-4 w-4 shrink-0" />
          <span className="truncate text-[12px] font-medium text-[var(--text-2)]">
            Acme Engineering
          </span>
          <span className="text-[11px] text-[var(--text-4)]">/</span>
          <span className="truncate text-[12px] text-[var(--text-3)]">
            {currentTabMeta.breadcrumb}
          </span>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">
            <Search className="h-3 w-3" />
            Cmd+K
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--success)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
            Live sync
          </span>
        </div>
      </div>

      {/* Mobile Tab Switcher */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 md:hidden">
        {PREVIEW_TABS.map((item) => {
          const isActive = item.id === activeTab;
          const badge = item.id === "inbox" ? String(unreadCount) : item.badge;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius)] px-2.5 py-1 text-[11.5px] transition-colors ${
                isActive
                  ? "bg-[var(--bg-hover)] font-medium text-[var(--text)]"
                  : "text-[var(--text-3)] hover:text-[var(--text-2)]"
              }`}
            >
              <span>{item.label}</span>
              {badge ? (
                <span className="rounded bg-[var(--bg-elev)] px-1 py-0.2 text-[10px] text-[var(--text-3)]">
                  {badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Workspace Split Preview */}
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Interactive Sidebar Preview */}
        <div className="hidden border-r border-[var(--border)] bg-[var(--bg)] p-3 md:col-span-3 md:block">
          <div className="space-y-1 text-[12px]">
            {PREVIEW_TABS.map((item) => {
              const isActive = item.id === activeTab;
              const badge = item.id === "inbox" ? String(unreadCount) : item.badge;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-[var(--radius)] px-2.5 py-1.5 text-left transition-colors ${
                    isActive
                      ? "bg-[var(--bg-hover)] font-medium text-[var(--text)]"
                      : "text-[var(--text-3)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-2)]"
                  }`}
                >
                  <span>{item.label}</span>
                  {badge ? (
                    <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Preview Panel */}
        <div className="min-h-[212px] md:col-span-9">
          {activeTab === "cycle" && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg)]/40 px-4 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(["All", "In Progress", "In Review", "Done", "Backlog"] as const).map(
                    (status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(status)}
                        className={`cursor-pointer rounded px-2 py-0.5 text-[11px] transition-colors ${
                          statusFilter === status
                            ? "bg-[var(--bg-elev)] font-medium text-[var(--text)]"
                            : "text-[var(--text-3)] hover:text-[var(--text-2)]"
                        }`}
                      >
                        {status}
                      </button>
                    ),
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-4)]">
                  <Repeat className="h-3 w-3" />
                  Click status pill to transition
                </span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {filteredIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: STATUS_DOT_COLOR[issue.status] }}
                      />
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-4)]">
                        {issue.id}
                      </span>
                      <span className="truncate text-[13px] text-[var(--text)]">
                        {issue.title}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {issue.pr ? (
                        <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                          <GitPullRequest className="h-2.5 w-2.5 text-[var(--accent)]" />
                          {issue.pr}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => cycleIssueStatus(issue.id)}
                        title="Click to cycle status"
                        className="cursor-pointer rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elev)]"
                      >
                        {issue.status}
                      </button>
                      <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elev)] text-[10px] font-medium text-[var(--text-2)]">
                        {issue.assignee}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "inbox" && (
            <div className="divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between bg-[var(--bg)]/40 px-4 py-2 text-[11px] text-[var(--text-3)]">
                <span className="inline-flex items-center gap-1.5">
                  <Inbox className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {unreadCount} unread notifications
                </span>
                <span className="text-[var(--text-4)]">Click a row to toggle read</span>
              </div>
              {inboxItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleInboxUnread(item.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.type === "mention" ? (
                      <AtSign className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    ) : item.type === "pr" ? (
                      <GitMerge className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                    )}
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-4)]">
                      {item.issueId}
                    </span>
                    <span
                      className={`truncate text-[12.5px] ${
                        item.unread ? "font-medium text-[var(--text)]" : "text-[var(--text-3)]"
                      }`}
                    >
                      {item.summary}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] text-[var(--text-4)]">{item.age}</span>
                    {item.unread && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {activeTab === "agent" && (
            <div className="p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {AGENT_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    onClick={() => setAgentPromptId(prompt.id)}
                    className={`cursor-pointer rounded border px-2.5 py-1 text-[11.5px] transition-colors ${
                      agentPromptId === prompt.id
                        ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 font-medium text-[var(--text)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-3)] hover:text-[var(--text-2)]"
                    }`}
                  >
                    {prompt.label}
                  </button>
                ))}
              </div>

              <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2 text-[12px] text-[var(--text)]">
                {activeAgentPrompt.query}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {activeAgentPrompt.tools.map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-3)]"
                  >
                    <Zap className="h-2.5 w-2.5 text-[var(--accent)]" />
                    {tool}
                  </span>
                ))}
              </div>

              <div className="mt-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                <Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-[var(--accent)]" />
                {activeAgentPrompt.answerPrefix}
                <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent)]">
                  {activeAgentPrompt.citeIssue}
                </span>
                {activeAgentPrompt.answerSuffix}
              </div>
            </div>
          )}

          {activeTab === "reviews" && (
            <div className="divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between bg-[var(--bg)]/40 px-4 py-2 text-[11px] text-[var(--text-3)]">
                <span className="inline-flex items-center gap-1.5">
                  <GitPullRequest className="h-3.5 w-3.5 text-[var(--success)]" />
                  Connected GitHub repositories
                </span>
                <span className="text-[var(--text-4)]">Webhook auto-transition enabled</span>
              </div>
              {PR_REVIEWS.map((item) => (
                <div
                  key={item.pr}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11.5px] text-[var(--text)]">
                        {item.repo}
                      </span>
                      <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-3)]">
                        {item.pr}
                      </span>
                      <span className="rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--accent)]">
                        {item.issue}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-4)]">
                      <GitBranch className="h-3 w-3" />
                      <span className="truncate">{item.branch}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--text-3)]">{item.diff}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                        item.state === "Merged"
                          ? "bg-[var(--success)]/15 text-[var(--success)]"
                          : item.state === "Open"
                            ? "bg-[var(--accent)]/15 text-[var(--accent)]"
                            : "bg-[var(--bg-elev)] text-[var(--text-3)]"
                      }`}
                    >
                      {item.state}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === "views" && (
            <div className="divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between bg-[var(--bg)]/40 px-4 py-2 text-[11px] text-[var(--text-3)]">
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                  PostgreSQL-persisted filter views
                </span>
                <span className="text-[var(--text-4)]">Shared across workspace</span>
              </div>
              {SAVED_VIEWS.map((view) => (
                <div
                  key={view.name}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div>
                    <div className="text-[13px] font-medium text-[var(--text)]">{view.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {view.filters.map((filter) => (
                        <span
                          key={filter}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-3)]"
                        >
                          <Filter className="h-2.5 w-2.5" />
                          {filter}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="rounded border border-[var(--border)] bg-[var(--bg-elev)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                    {view.count} issues
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeTab === "docs" && (
            <div className="divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between bg-[var(--bg)]/40 px-4 py-2 text-[11px] text-[var(--text-3)]">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Tiptap Engineering Specs
                </span>
                <span className="text-[var(--text-4)]">Auto-indexed for RAG search</span>
              </div>
              {DOC_SPECS.map((doc) => (
                <div
                  key={doc.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-4)]">
                      {doc.key}
                    </span>
                    <span className="truncate text-[13px] text-[var(--text)]">{doc.title}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] text-[var(--text-4)]">{doc.updated}</span>
                    {doc.indexed && (
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--success)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--success)]">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        Indexed
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
