"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import {
  AgentAttachableType,
  AgentMessageItem,
} from "@/features/agent/api/agent-api";
import {
  useAgentChat,
  useAgentStatus,
  useDeleteAgentChat,
  useReindexAgentWorkspace,
  useSendAgentMessage,
} from "@/features/agent/hooks/use-agent";
import { useDocuments } from "@/features/documents/hooks/use-documents";
import { useGithubStatus } from "@/features/integrations/hooks/use-github";
import { useIssues } from "@/features/issues/hooks/use-issues";
import { useProjects } from "@/features/projects/hooks/use-projects";
import { useActiveWorkspace } from "@/store/useAuthStore";
import {
  ArrowUp,
  ArrowUpRight,
  Box,
  CheckCircle2,
  ChevronDown,
  Database,
  FileText,
  FolderKanban,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface ExamplePrompt {
  id: string;
  title: string;
  description: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

interface AttachedContextItem {
  sourceType: AgentAttachableType;
  sourceId: string;
  label: string;
  subtitle?: string;
}

const EXAMPLE_PROMPTS: ExamplePrompt[] = [
  {
    id: "project",
    title: "Create a new project",
    description: "Turn an idea into a tracked workspace project",
    prompt: "Create a new project for our Q1 mobile offline sync milestone",
    icon: Box,
  },
  {
    id: "research",
    title: "Research the backlog",
    description: "Semantic RAG search across issues, comments & docs",
    prompt: "Research all open authentication and session issues in the backlog",
    icon: Search,
  },
  {
    id: "sprint",
    title: "Summarize workspace",
    description: "Review active cycles, priorities, and key blockers",
    prompt:
      "Summarize our open high-priority issues, active projects, and current cycle progress",
    icon: Layers,
  },
];

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  if (Number.isNaN(diffMs) || diffMs < 60_000) return "just now";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function renderMessageText(content: string) {
  return content.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={lineIdx} className={lineIdx > 0 ? "mt-1.5" : undefined}>
        {line.trim() === "" ? (
          <span>&nbsp;</span>
        ) : (
          parts.map((part, partIdx) => {
            if (part.startsWith("**") && part.endsWith("**")) {
              return (
                <strong key={partIdx} className="font-semibold text-[var(--text)]">
                  {part.slice(2, -2)}
                </strong>
              );
            }
            if (part.startsWith("`") && part.endsWith("`")) {
              return (
                <code
                  key={partIdx}
                  className="rounded bg-[rgba(255,255,255,0.06)] px-1 py-0.5 font-mono text-[11.5px] text-[var(--text)]"
                >
                  {part.slice(1, -1)}
                </code>
              );
            }
            return <span key={partIdx}>{part}</span>;
          })
        )}
      </p>
    );
  });
}

export function AgentView() {
  const { activeWorkspace, activeWorkspaceId } = useActiveWorkspace();
  const isGuest = activeWorkspace?.role === "GUEST";

  const [prompt, setPrompt] = useState("");
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [showExamples, setShowExamples] = useState(true);
  const [isChatMenuOpen, setIsChatMenuOpen] = useState(false);
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [contextFilter, setContextFilter] = useState("");
  const [attachments, setAttachments] = useState<AttachedContextItem[]>([]);

  const chatMenuRef = useRef<HTMLDivElement>(null);
  const contextPickerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { data: statusData } = useAgentStatus();
  const { data: activeChatData, isLoading: isLoadingChat } =
    useAgentChat(activeChatId);
  const sendMutation = useSendAgentMessage();
  const reindexMutation = useReindexAgentWorkspace();
  const deleteChatMutation = useDeleteAgentChat();

  const { data: githubStatus } = useGithubStatus();
  const { data: issues = [] } = useIssues(undefined, isContextOpen);
  const { data: documents = [] } = useDocuments(undefined, isContextOpen);
  const { data: projects = [] } = useProjects(undefined, isContextOpen);

  // Reset active thread cleanly when switching global workspace
  useEffect(() => {
    setActiveChatId(null);
    setPendingUserText(null);
    setAttachments([]);
    setIsChatMenuOpen(false);
    setIsContextOpen(false);
  }, [activeWorkspaceId]);

  // Close popovers on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        chatMenuRef.current &&
        !chatMenuRef.current.contains(event.target as Node)
      ) {
        setIsChatMenuOpen(false);
      }
      if (
        contextPickerRef.current &&
        !contextPickerRef.current.contains(event.target as Node)
      ) {
        setIsContextOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const messages: AgentMessageItem[] = activeChatData?.messages ?? [];
  const recentChats = statusData?.chats ?? [];
  const indexedCount = statusData?.indexedCount ?? 0;
  const isGeminiConfigured = statusData?.configured ?? true;

  // Scroll to bottom when messages update or while thinking
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingUserText, sendMutation.isPending]);

  const contextCandidates = useMemo(() => {
    const q = contextFilter.trim().toLowerCase();
    const issueItems: AttachedContextItem[] = issues
      .filter(
        (i) =>
          !q ||
          i.identifier.toLowerCase().includes(q) ||
          i.title.toLowerCase().includes(q)
      )
      .slice(0, 8)
      .map((i) => ({
        sourceType: "ISSUE",
        sourceId: i.id,
        label: i.identifier,
        subtitle: i.title,
      }));

    const docItems: AttachedContextItem[] = documents
      .filter((d) => !q || d.title.toLowerCase().includes(q))
      .slice(0, 6)
      .map((d) => ({
        sourceType: "DOCUMENT",
        sourceId: d.id,
        label: d.title,
        subtitle: "Document",
      }));

    const projectItems: AttachedContextItem[] = projects
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((p) => ({
        sourceType: "PROJECT",
        sourceId: p.id,
        label: p.name,
        subtitle: p.status,
      }));

    return { issueItems, docItems, projectItems };
  }, [issues, documents, projects, contextFilter]);

  const toggleAttachment = (item: AttachedContextItem) => {
    setAttachments((prev) => {
      const exists = prev.some(
        (a) =>
          a.sourceType === item.sourceType && a.sourceId === item.sourceId
      );
      if (exists) {
        return prev.filter(
          (a) =>
            !(a.sourceType === item.sourceType && a.sourceId === item.sourceId)
        );
      }
      if (prev.length >= 5) return prev;
      return [...prev, item];
    });
  };

  const handleSend = async (overrideText?: string) => {
    const value = (overrideText ?? prompt).trim();
    if (!value || sendMutation.isPending) return;

    const currentAttachments = attachments.map((a) => ({
      sourceType: a.sourceType,
      sourceId: a.sourceId,
    }));

    setPendingUserText(value);
    setIsContextOpen(false);

    try {
      const res = await sendMutation.mutateAsync({
        message: value,
        chatId: activeChatId ?? undefined,
        attachments:
          currentAttachments.length > 0 ? currentAttachments : undefined,
      });
      setActiveChatId(res.chatId);
      if (!overrideText) setPrompt("");
      setAttachments([]);
    } finally {
      setPendingUserText(null);
    }
  };

  const resetChat = () => {
    setActiveChatId(null);
    setPendingUserText(null);
    setPrompt("");
    setAttachments([]);
    setIsChatMenuOpen(false);
  };

  const handleDeleteChat = (
    e: React.MouseEvent,
    chatIdToDelete: string
  ) => {
    e.stopPropagation();
    deleteChatMutation.mutate(chatIdToDelete, {
      onSuccess: () => {
        if (activeChatId === chatIdToDelete) {
          resetChat();
        }
      },
    });
  };

  const isConversationActive =
    Boolean(activeChatId) ||
    messages.length > 0 ||
    Boolean(pendingUserText);

  const activeChatTitle =
    activeChatData?.chat?.title ??
    recentChats.find((c) => c.id === activeChatId)?.title ??
    "New chat";

  const githubRepoCount = githubStatus?.repositories?.length ?? 0;
  const hasGithubConnection = Boolean(githubStatus?.connection);

  return (
    <WorkspaceShell>
      {/* Top Header Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <div className="relative" ref={chatMenuRef}>
          <button
            type="button"
            onClick={() => setIsChatMenuOpen((v) => !v)}
            className="flex h-7 max-w-[260px] items-center gap-1.5 rounded-[var(--radius)] px-2 text-[13px] font-medium tracking-tight text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <span className="truncate">
              {activeChatId ? activeChatTitle : "New chat"}
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-4)]"
              strokeWidth={1.5}
            />
          </button>

          {isChatMenuOpen && (
            <div className="absolute left-0 top-full mt-1 z-40 w-64 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-1 shadow-xl">
              <button
                type="button"
                onClick={resetChat}
                className="flex h-7 w-full items-center gap-2 rounded px-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3 text-[var(--text-3)]" />
                <span>New chat</span>
              </button>
              <div className="my-1 border-t border-[var(--border)]" />
              <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-4)]">
                Recent
              </div>
              {recentChats.length === 0 ? (
                <div className="px-2 py-2 text-[11px] text-[var(--text-4)]">
                  No recent conversations yet
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {recentChats.map((chat) => (
                    <div
                      key={chat.id}
                      onClick={() => {
                        setActiveChatId(chat.id);
                        setIsChatMenuOpen(false);
                      }}
                      className={`group flex h-7 w-full items-center justify-between gap-2 rounded px-2 text-[12px] cursor-pointer transition-colors ${
                        activeChatId === chat.id
                          ? "bg-[var(--bg-elev)] text-[var(--text)]"
                          : "text-[var(--text-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                      }`}
                    >
                      <span className="truncate">{chat.title}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-[10.5px] text-[var(--text-4)]">
                          {formatRelativeTime(chat.updatedAt)}
                        </span>
                        <button
                          type="button"
                          title="Delete chat"
                          onClick={(e) => handleDeleteChat(e, chat.id)}
                          className="hidden group-hover:flex h-4 w-4 items-center justify-center rounded text-[var(--text-4)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isGeminiConfigured ? (
            <span className="flex h-6 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 text-[11px] text-amber-300">
              GEMINI_API_KEY missing
            </span>
          ) : (
            <span
              title="Items indexed in pgvector for Hybrid RAG"
              className="hidden sm:flex h-6 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 text-[11px] text-[var(--text-3)]"
            >
              <Database className="h-3 w-3 text-[var(--accent)]" />
              <span>{indexedCount} indexed</span>
            </span>
          )}

          {!isGuest && isGeminiConfigured && (
            <button
              type="button"
              disabled={reindexMutation.isPending}
              onClick={() => reindexMutation.mutate()}
              title="Rebuild pgvector RAG embeddings for this workspace"
              className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 text-[11.5px] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${
                  reindexMutation.isPending ? "animate-spin" : ""
                }`}
                strokeWidth={1.6}
              />
              <span>
                {reindexMutation.isPending ? "Indexing..." : "Reindex"}
              </span>
            </button>
          )}

          {isConversationActive && (
            <button
              type="button"
              onClick={resetChat}
              className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] px-2 text-[12px] text-[var(--text-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>New chat</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Centered Canvas */}
      <div
        className={`relative flex flex-1 flex-col items-center overflow-y-auto bg-[var(--bg)] px-4 ${
          isConversationActive ? "justify-between py-6" : "justify-center py-10"
        }`}
      >
        {/* Faint Circular Watermark Emblem */}
        {!isConversationActive && (
          <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 opacity-[0.035] select-none">
            <svg className="h-72 w-72" viewBox="0 0 200 200" fill="none">
              <circle
                cx="100"
                cy="100"
                r="88"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M28 118 L82 172 M22 92 L108 178 M32 66 L134 168"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
              />
            </svg>
          </div>
        )}

        {/* Active Conversation Messages */}
        {isConversationActive && (
          <div className="relative z-10 w-full max-w-[640px] flex-1 space-y-3.5 pb-6">
            {isLoadingChat && messages.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-[12px] text-[var(--text-4)] gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading conversation...</span>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    msg.role === "user"
                      ? "ml-12 border-[var(--border-strong)] bg-[var(--bg-elev)] text-[var(--text)]"
                      : "mr-4 border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-2)]"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-3)]">
                      <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                      <span>SprintSync Agent</span>
                    </div>
                  )}

                  <div>{renderMessageText(msg.content)}</div>

                  {/* Tool Actions Performed */}
                  {msg.actions && msg.actions.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-2.5">
                      {msg.actions.map((action) => (
                        <Link
                          key={`${action.type}-${action.id}`}
                          href={action.href}
                          className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{action.title}</span>
                          {action.subtitle && (
                            <span className="text-emerald-300/75">
                              · {action.subtitle}
                            </span>
                          )}
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* RAG Citations */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10.5px] uppercase tracking-wider text-[var(--text-4)] mr-1">
                        Sources
                      </span>
                      {msg.citations.map((c) => (
                        <Link
                          key={`${c.sourceType}-${c.sourceId}`}
                          href={c.href}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)] transition-colors"
                        >
                          <span className="text-[9.5px] font-semibold uppercase text-[var(--accent)]">
                            {c.sourceType}
                          </span>
                          <span className="max-w-[180px] truncate">
                            {c.title}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}

            {/* Optimistic Pending Turn */}
            {pendingUserText && (
              <>
                <div className="ml-12 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elev)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text)]">
                  <p>{pendingUserText}</p>
                </div>
                <div className="mr-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-panel)] px-3.5 py-2.5 text-[12.5px] text-[var(--text-3)]">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-3)]">
                    <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                    <span>SprintSync Agent</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                    <span>
                      Searching workspace embeddings &amp; running tools...
                    </span>
                  </div>
                </div>
              </>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}

        <div
          className={`relative z-20 w-full ${
            isConversationActive ? "max-w-[640px]" : "max-w-[540px]"
          } space-y-5`}
        >
          {/* Prompt Composer Card */}
          <div className="relative rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3.5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] focus-within:border-[var(--accent)]/60 transition-colors">
            {/* Attached Context Chips */}
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((item) => (
                  <span
                    key={`${item.sourceType}-${item.sourceId}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elev)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                  >
                    <span className="text-[9.5px] font-semibold uppercase text-[var(--accent)]">
                      {item.sourceType}
                    </span>
                    <span className="max-w-[140px] truncate">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => toggleAttachment(item)}
                      className="text-[var(--text-4)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <textarea
              rows={2}
              value={prompt}
              disabled={sendMutation.isPending}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isGeminiConfigured
                  ? "Ask SprintSync anything about your backlog, docs, cycles, or projects..."
                  : "Add GEMINI_API_KEY in Backend/.env to enable Gemini RAG Agent..."
              }
              className="w-full resize-none bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none leading-relaxed disabled:opacity-60"
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-4)]">
                {activeWorkspace ? activeWorkspace.name : "Workspace"} · Hybrid
                RAG
              </span>

              <div className="flex items-center gap-2" ref={contextPickerRef}>
                <div className="relative">
                  <button
                    type="button"
                    title="Attach issue, document, or project context (max 5)"
                    onClick={() => setIsContextOpen((v) => !v)}
                    className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      isContextOpen || attachments.length > 0
                        ? "bg-[var(--bg-elev)] text-[var(--text)]"
                        : "text-[var(--text-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>

                  {isContextOpen && (
                    <div className="absolute right-0 bottom-full mb-2 z-50 w-80 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-2xl">
                      <div className="mb-2 flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1">
                        <Search className="h-3.5 w-3.5 text-[var(--text-4)]" />
                        <input
                          type="text"
                          value={contextFilter}
                          onChange={(e) => setContextFilter(e.target.value)}
                          placeholder="Filter issues, docs, projects..."
                          className="w-full bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none"
                        />
                      </div>

                      <div className="max-h-60 overflow-y-auto space-y-2 text-[12px]">
                        {contextCandidates.issueItems.length > 0 && (
                          <div>
                            <div className="px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-4)]">
                              Issues
                            </div>
                            {contextCandidates.issueItems.map((item) => {
                              const selected = attachments.some(
                                (a) =>
                                  a.sourceType === item.sourceType &&
                                  a.sourceId === item.sourceId
                              );
                              return (
                                <button
                                  key={item.sourceId}
                                  type="button"
                                  onClick={() => toggleAttachment(item)}
                                  className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left cursor-pointer ${
                                    selected
                                      ? "bg-[var(--accent)]/15 text-[var(--text)]"
                                      : "text-[var(--text-2)] hover:bg-[var(--bg-hover)]"
                                  }`}
                                >
                                  <span className="shrink-0 font-mono text-[10.5px] text-[var(--accent)]">
                                    {item.label}
                                  </span>
                                  <span className="truncate text-[11.5px]">
                                    {item.subtitle}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {contextCandidates.docItems.length > 0 && (
                          <div>
                            <div className="px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-4)]">
                              Documents
                            </div>
                            {contextCandidates.docItems.map((item) => {
                              const selected = attachments.some(
                                (a) =>
                                  a.sourceType === item.sourceType &&
                                  a.sourceId === item.sourceId
                              );
                              return (
                                <button
                                  key={item.sourceId}
                                  type="button"
                                  onClick={() => toggleAttachment(item)}
                                  className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left cursor-pointer ${
                                    selected
                                      ? "bg-[var(--accent)]/15 text-[var(--text)]"
                                      : "text-[var(--text-2)] hover:bg-[var(--bg-hover)]"
                                  }`}
                                >
                                  <FileText className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
                                  <span className="truncate text-[11.5px]">
                                    {item.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {contextCandidates.projectItems.length > 0 && (
                          <div>
                            <div className="px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-4)]">
                              Projects
                            </div>
                            {contextCandidates.projectItems.map((item) => {
                              const selected = attachments.some(
                                (a) =>
                                  a.sourceType === item.sourceType &&
                                  a.sourceId === item.sourceId
                              );
                              return (
                                <button
                                  key={item.sourceId}
                                  type="button"
                                  onClick={() => toggleAttachment(item)}
                                  className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left cursor-pointer ${
                                    selected
                                      ? "bg-[var(--accent)]/15 text-[var(--text)]"
                                      : "text-[var(--text-2)] hover:bg-[var(--bg-hover)]"
                                  }`}
                                >
                                  <FolderKanban className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
                                  <span className="truncate text-[11.5px]">
                                    {item.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {contextCandidates.issueItems.length === 0 &&
                          contextCandidates.docItems.length === 0 &&
                          contextCandidates.projectItems.length === 0 && (
                            <div className="px-2 py-3 text-center text-[11px] text-[var(--text-4)]">
                              No matching workspace items
                            </div>
                          )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  title="Send message"
                  disabled={!prompt.trim() || sendMutation.isPending}
                  onClick={() => void handleSend()}
                  className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    prompt.trim()
                      ? "bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                      : "bg-[var(--accent)]/75 text-white/90 hover:bg-[var(--accent)]"
                  }`}
                >
                  {sendMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Empty-state Controls (GitHub status + Examples + Recent Chats) */}
          {!isConversationActive && (
            <>
              <div className="flex justify-center">
                <Link
                  href={
                    hasGithubConnection
                      ? "/reviews"
                      : "/settings?tab=integrations"
                  }
                  className="flex h-7 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-panel)] px-3 text-[12px] font-medium text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <svg
                    className="h-3.5 w-3.5 fill-current"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      clipRule="evenodd"
                      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                    />
                  </svg>
                  <span>
                    {hasGithubConnection
                      ? `GitHub connected · ${githubRepoCount} repo${githubRepoCount === 1 ? "" : "s"}`
                      : "Connect Git provider"}
                  </span>
                </Link>
              </div>

              {showExamples && (
                <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[12px] text-[var(--text-4)]">
                      Get started with some examples
                    </span>
                    <button
                      type="button"
                      title="Dismiss examples"
                      onClick={() => setShowExamples(false)}
                      className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-2)] transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {EXAMPLE_PROMPTS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setPrompt(item.prompt)}
                          className="flex flex-col items-start rounded-[8px] border border-[var(--border)] bg-[var(--bg-panel)] p-3.5 text-left hover:border-[var(--border-strong)] hover:bg-[rgba(255,255,255,0.03)] transition-colors cursor-pointer"
                        >
                          <Icon
                            className="mb-4 h-4 w-4 text-[var(--text-3)]"
                            strokeWidth={1.5}
                          />
                          <span className="text-[12px] font-medium text-[var(--text)]">
                            {item.title}
                          </span>
                          <span className="mt-1 text-[11px] leading-relaxed text-[var(--text-4)]">
                            {item.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Recent Persisted Chats */}
              {recentChats.length > 0 && (
                <div className="space-y-1.5">
                  {recentChats.slice(0, 3).map((chat) => (
                    <button
                      key={chat.id}
                      type="button"
                      onClick={() => setActiveChatId(chat.id)}
                      className="flex h-10 w-full items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--bg-panel)] px-3.5 text-[12px] hover:border-[var(--border-strong)] hover:bg-[rgba(255,255,255,0.03)] transition-colors cursor-pointer"
                    >
                      <span className="truncate text-[var(--text-2)]">
                        {chat.title}
                      </span>
                      <span className="shrink-0 pl-3 text-[11px] text-[var(--text-4)]">
                        {formatRelativeTime(chat.updatedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </WorkspaceShell>
  );
}
