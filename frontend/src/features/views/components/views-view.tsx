"use client";

import { useEffect, useMemo, useState } from "react";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { IssueInspector } from "@/features/issues/components/issue-inspector";
import {
  useIssues,
  useLabels,
  useTeams,
  useWorkspaceMembers,
} from "@/features/issues/hooks/use-issues";
import { useProjects } from "@/features/projects/hooks/use-projects";
import {
  SavedViewFilters,
  SavedViewItem,
  SavedViewSortBy,
  SavedViewSortOrder,
  SavedViewVisibility,
} from "@/features/views/api/views-api";
import {
  useCreateSavedView,
  useDeleteSavedView,
  useSavedViews,
  useUpdateSavedView,
} from "@/features/views/hooks/use-views";
import { useActiveWorkspace, useAuthStore } from "@/store/useAuthStore";
import { Issue, IssuePriority, IssueStatus } from "@/types/issue.types";
import {
  IssueStatusIcon,
  STATUS_LABELS,
} from "@/components/ui/issue-status-icon";
import {
  IssuePriorityIcon,
  PRIORITY_LABELS,
} from "@/components/ui/issue-priority-icon";
import {
  ArrowLeft,
  Copy,
  Globe,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCircle2,
  X,
} from "lucide-react";

interface ViewEntry {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  visibility: SavedViewVisibility;
  creatorId?: string | null;
  creatorName?: string | null;
  filters: SavedViewFilters;
}

const DEFAULT_VIEWS: ViewEntry[] = [
  {
    id: "all-issues",
    name: "All issues",
    description: "Every issue across your active workspace",
    isDefault: true,
    visibility: "WORKSPACE",
    filters: { sortBy: "updatedAt", sortOrder: "desc" },
  },
  {
    id: "active-work",
    name: "Active issues",
    description: "Issues currently In Progress or In Review",
    isDefault: true,
    visibility: "WORKSPACE",
    filters: {
      statuses: ["IN_PROGRESS", "IN_REVIEW"],
      sortBy: "priority",
      sortOrder: "desc",
    },
  },
  {
    id: "high-priority",
    name: "Urgent & High priority",
    description: "Critical work requiring immediate attention",
    isDefault: true,
    visibility: "WORKSPACE",
    filters: {
      priorities: ["URGENT", "HIGH"],
      sortBy: "priority",
      sortOrder: "desc",
    },
  },
  {
    id: "backlog",
    name: "Backlog",
    description: "Unscheduled ideas and upcoming tasks",
    isDefault: true,
    visibility: "WORKSPACE",
    filters: { statuses: ["BACKLOG"], sortBy: "updatedAt", sortOrder: "desc" },
  },
  {
    id: "unassigned",
    name: "Unassigned",
    description: "Issues waiting for an owner",
    isDefault: true,
    visibility: "WORKSPACE",
    filters: { unassignedOnly: true, sortBy: "updatedAt", sortOrder: "desc" },
  },
];

const STATUS_OPTIONS: IssueStatus[] = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELED",
];

const PRIORITY_OPTIONS: IssuePriority[] = [
  "URGENT",
  "HIGH",
  "MEDIUM",
  "LOW",
  "NO_PRIORITY",
];

const PRIORITY_RANK: Record<IssuePriority, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  NO_PRIORITY: 0,
};

const STATUS_RANK: Record<IssueStatus, number> = {
  IN_PROGRESS: 5,
  IN_REVIEW: 4,
  TODO: 3,
  BACKLOG: 2,
  DONE: 1,
  CANCELED: 0,
};

function matchesView(issue: Issue, filters: SavedViewFilters): boolean {
  if (filters.statuses && filters.statuses.length > 0) {
    if (!filters.statuses.includes(issue.status)) return false;
  }
  if (filters.priorities && filters.priorities.length > 0) {
    if (!filters.priorities.includes(issue.priority)) return false;
  }
  if (filters.teamIds && filters.teamIds.length > 0) {
    if (!filters.teamIds.includes(issue.teamId)) return false;
  }
  if (filters.unassignedOnly) {
    if (issue.assigneeId) return false;
  } else if (filters.assigneeIds && filters.assigneeIds.length > 0) {
    if (!issue.assigneeId || !filters.assigneeIds.includes(issue.assigneeId)) {
      return false;
    }
  }
  if (filters.projectIds && filters.projectIds.length > 0) {
    if (!issue.projectId || !filters.projectIds.includes(issue.projectId)) {
      return false;
    }
  }
  if (filters.labelIds && filters.labelIds.length > 0) {
    const issueLabelIds = new Set((issue.labels ?? []).map((l) => l.id));
    if (!filters.labelIds.some((lid) => issueLabelIds.has(lid))) {
      return false;
    }
  }
  if (filters.searchQuery && filters.searchQuery.trim()) {
    const q = filters.searchQuery.trim().toLowerCase();
    const matchesText =
      issue.identifier.toLowerCase().includes(q) ||
      issue.title.toLowerCase().includes(q) ||
      (issue.description ?? "").toLowerCase().includes(q);
    if (!matchesText) return false;
  }
  return true;
}

function sortViewIssues(list: Issue[], filters: SavedViewFilters): Issue[] {
  const sortBy = filters.sortBy ?? "updatedAt";
  const sortOrder = filters.sortOrder ?? "desc";
  const dir = sortOrder === "asc" ? 1 : -1;

  return [...list].sort((a, b) => {
    if (sortBy === "priority") {
      const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (diff !== 0) return diff * dir;
    } else if (sortBy === "status") {
      const diff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (diff !== 0) return diff * dir;
    } else if (sortBy === "createdAt") {
      const diff =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (diff !== 0) return diff * dir;
    }
    return (
      (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir
    );
  });
}

function summarizeFilters(filters: SavedViewFilters): string {
  const parts: string[] = [];
  if (filters.statuses && filters.statuses.length > 0) {
    parts.push(filters.statuses.map((s) => STATUS_LABELS[s]).join(", "));
  }
  if (filters.priorities && filters.priorities.length > 0) {
    parts.push(filters.priorities.map((p) => PRIORITY_LABELS[p]).join(", "));
  }
  if (filters.unassignedOnly) parts.push("Unassigned");
  if (filters.teamIds && filters.teamIds.length > 0) {
    parts.push(`${filters.teamIds.length} team(s)`);
  }
  if (filters.assigneeIds && filters.assigneeIds.length > 0) {
    parts.push(`${filters.assigneeIds.length} assignee(s)`);
  }
  if (filters.labelIds && filters.labelIds.length > 0) {
    parts.push(`${filters.labelIds.length} label(s)`);
  }
  if (filters.projectIds && filters.projectIds.length > 0) {
    parts.push(`${filters.projectIds.length} project(s)`);
  }
  if (filters.searchQuery) parts.push(`"${filters.searchQuery}"`);
  return parts.join(" · ") || "All workspace issues";
}

function mapSavedToEntry(item: SavedViewItem): ViewEntry {
  return {
    id: item.id,
    name: item.name,
    description: item.description?.trim() || summarizeFilters(item.filters),
    isDefault: false,
    visibility: item.visibility,
    creatorId: item.creatorId,
    creatorName: item.creator?.name ?? null,
    filters: item.filters ?? {},
  };
}

function toggleArrayValue<T>(list: T[] | undefined, item: T): T[] {
  const current = list ?? [];
  return current.includes(item)
    ? current.filter((x) => x !== item)
    : [...current, item];
}

export function ViewsView() {
  const { user, isAuthenticated } = useAuthStore();
  const { activeWorkspace, activeWorkspaceId } = useActiveWorkspace();
  const isGuest = activeWorkspace?.role === "GUEST";
  const isAdmin = activeWorkspace?.role === "ADMIN";

  const { data: issues = [] } = useIssues(undefined, isAuthenticated);
  const { data: savedViewRows = [], isLoading: isViewsLoading } =
    useSavedViews(isAuthenticated);
  const { data: teams = [] } = useTeams(undefined, isAuthenticated);
  const { data: members = [] } = useWorkspaceMembers(
    undefined,
    isAuthenticated
  );
  const { data: labels = [] } = useLabels(undefined, isAuthenticated);
  const { data: projects = [] } = useProjects(undefined, isAuthenticated);

  const createViewMutation = useCreateSavedView();
  const updateViewMutation = useUpdateSavedView();
  const deleteViewMutation = useDeleteSavedView();

  const [activeTab, setActiveTab] = useState<"all" | "workspace" | "mine">(
    "all"
  );
  const [search, setSearch] = useState("");
  const [openedViewId, setOpenedViewId] = useState<string | null>(null);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);

  // Modal state for Create / Edit / Duplicate
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [draftVisibility, setDraftVisibility] =
    useState<SavedViewVisibility>("WORKSPACE");
  const [draftFilters, setDraftFilters] = useState<SavedViewFilters>({
    sortBy: "updatedAt",
    sortOrder: "desc",
  });

  // Load ?view=<id> on initial render
  useEffect(() => {
    const viewParam = new URLSearchParams(window.location.search).get("view");
    if (viewParam) {
      setOpenedViewId(viewParam);
    }
  }, []);

  // Reset active view selection when switching global workspace
  useEffect(() => {
    setOpenedViewId(null);
    setSelectedIssueId(null);
    setIsModalOpen(false);
  }, [activeWorkspaceId]);

  const customViews = useMemo(
    () => savedViewRows.map(mapSavedToEntry),
    [savedViewRows]
  );

  const allViews = useMemo(
    () => [...customViews, ...DEFAULT_VIEWS],
    [customViews]
  );

  const visibleViews = useMemo(() => {
    let base = allViews;
    if (activeTab === "workspace") {
      base = customViews.filter((v) => v.visibility === "WORKSPACE");
    } else if (activeTab === "mine") {
      base = customViews.filter((v) => v.creatorId === user?.id);
    }

    if (!search.trim()) return base;
    const q = search.trim().toLowerCase();
    return base.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [activeTab, allViews, customViews, search, user?.id]);

  const openedView = allViews.find((v) => v.id === openedViewId) ?? null;

  const viewIssues = useMemo(() => {
    if (!openedView) return [];
    const filtered = issues.filter((issue) =>
      matchesView(issue, openedView.filters)
    );
    return sortViewIssues(filtered, openedView.filters);
  }, [issues, openedView]);

  const canModifyView = (view: ViewEntry): boolean => {
    if (view.isDefault || isGuest) return false;
    if (view.creatorId === user?.id) return true;
    return view.visibility === "WORKSPACE" && isAdmin;
  };

  const syncViewUrl = (viewId: string | null) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (viewId) {
      url.searchParams.set("view", viewId);
    } else {
      url.searchParams.delete("view");
    }
    window.history.replaceState(null, "", url.pathname + url.search);
  };

  const openView = (viewId: string) => {
    setOpenedViewId(viewId);
    setSelectedIssueId(null);
    syncViewUrl(viewId);
  };

  const closeOpenedView = () => {
    setOpenedViewId(null);
    setSelectedIssueId(null);
    syncViewUrl(null);
  };

  const openCreateModal = (seedFrom?: ViewEntry) => {
    setEditingViewId(null);
    setDraftName(seedFrom ? `${seedFrom.name} (Copy)` : "");
    setDraftDesc(seedFrom && !seedFrom.isDefault ? seedFrom.description : "");
    setDraftVisibility("WORKSPACE");
    setDraftFilters(
      seedFrom
        ? { ...seedFrom.filters }
        : { sortBy: "updatedAt", sortOrder: "desc" }
    );
    setIsModalOpen(true);
  };

  const openEditModal = (view: ViewEntry) => {
    setEditingViewId(view.id);
    setDraftName(view.name);
    setDraftDesc(view.description === summarizeFilters(view.filters) ? "" : view.description);
    setDraftVisibility(view.visibility);
    setDraftFilters({
      sortBy: "updatedAt",
      sortOrder: "desc",
      ...view.filters,
    });
    setIsModalOpen(true);
  };

  const handleSaveView = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draftName.trim();
    if (!trimmedName) return;

    if (editingViewId) {
      const res = await updateViewMutation.mutateAsync({
        id: editingViewId,
        data: {
          name: trimmedName,
          description: draftDesc.trim() || null,
          visibility: draftVisibility,
          filters: draftFilters,
        },
      });
      setIsModalOpen(false);
      openView(res.view.id);
    } else {
      const res = await createViewMutation.mutateAsync({
        name: trimmedName,
        description: draftDesc.trim() || null,
        visibility: draftVisibility,
        filters: draftFilters,
      });
      setIsModalOpen(false);
      openView(res.view.id);
    }
  };

  const handleDeleteView = (view: ViewEntry) => {
    deleteViewMutation.mutate(view.id, {
      onSuccess: () => {
        if (openedViewId === view.id) {
          closeOpenedView();
        }
      },
    });
  };

  const isMutating =
    createViewMutation.isPending || updateViewMutation.isPending;

  return (
    <WorkspaceShell>
      {/* Top Header Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {openedView ? (
            <button
              type="button"
              onClick={closeOpenedView}
              className="flex items-center gap-1.5 text-[13px] text-[var(--text-3)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Views</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <Layers
                className="h-3.5 w-3.5 text-[var(--text-3)]"
                strokeWidth={1.5}
              />
              <span className="text-[13px] font-medium tracking-tight text-[var(--text)]">
                Views
              </span>
            </div>
          )}

          {openedView && (
            <>
              <span className="text-[12px] text-[var(--text-4)]">&rsaquo;</span>
              <span className="text-[13px] font-medium text-[var(--text)] truncate">
                {openedView.name}
              </span>
              {!openedView.isDefault && (
                <span className="hidden sm:inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-3)]">
                  {openedView.visibility === "PERSONAL" ? (
                    <Lock className="h-2.5 w-2.5" />
                  ) : (
                    <Globe className="h-2.5 w-2.5" />
                  )}
                  <span>
                    {openedView.visibility === "PERSONAL"
                      ? "Personal"
                      : "Workspace"}
                  </span>
                </span>
              )}
              <span className="rounded bg-[var(--bg-elev)] border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--text-4)]">
                {viewIssues.length}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {openedView && !isGuest && (
            <>
              {canModifyView(openedView) && (
                <button
                  type="button"
                  onClick={() => openEditModal(openedView)}
                  className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 text-[12px] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <Pencil className="h-3 w-3" strokeWidth={1.6} />
                  <span>Edit filters</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openCreateModal(openedView)}
                title="Save a copy of this view"
                className="hidden sm:flex h-7 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 text-[12px] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <Copy className="h-3 w-3" strokeWidth={1.6} />
                <span>Duplicate</span>
              </button>
            </>
          )}

          {!isGuest && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-2.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>New view</span>
            </button>
          )}
        </div>
      </header>

      {/* Create / Edit Saved View Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/65 px-4 py-14"
          onClick={() => setIsModalOpen(false)}
        >
          <form
            onSubmit={handleSaveView}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium text-[var(--text)]">
                {editingViewId ? "Edit saved view" : "Create saved view"}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Name
                  </label>
                  <input
                    type="text"
                    autoFocus
                    required
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g., Urgent ENG Bugs"
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Visibility
                  </label>
                  <select
                    value={draftVisibility}
                    onChange={(e) =>
                      setDraftVisibility(e.target.value as SavedViewVisibility)
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="WORKSPACE">Shared (Workspace)</option>
                    <option value="PERSONAL">Personal (Only me)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[12px] text-[var(--text-3)] mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  placeholder="Optional summary..."
                  className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              {/* Multi-select Statuses */}
              <div>
                <label className="block text-[12px] text-[var(--text-3)] mb-1.5">
                  Statuses
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_OPTIONS.map((st) => {
                    const active = draftFilters.statuses?.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setDraftFilters((prev) => ({
                            ...prev,
                            statuses: toggleArrayValue(prev.statuses, st),
                          }))
                        }
                        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]"
                            : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-3)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <IssueStatusIcon status={st} className="h-3 w-3" />
                        <span>{STATUS_LABELS[st]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Priorities */}
              <div>
                <label className="block text-[12px] text-[var(--text-3)] mb-1.5">
                  Priorities
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRIORITY_OPTIONS.map((pr) => {
                    const active = draftFilters.priorities?.includes(pr);
                    return (
                      <button
                        key={pr}
                        type="button"
                        onClick={() =>
                          setDraftFilters((prev) => ({
                            ...prev,
                            priorities: toggleArrayValue(prev.priorities, pr),
                          }))
                        }
                        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]"
                            : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-3)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <IssuePriorityIcon priority={pr} className="h-3 w-3" />
                        <span>{PRIORITY_LABELS[pr]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Teams, Assignees, Projects, Labels */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Team
                  </label>
                  <select
                    value={draftFilters.teamIds?.[0] ?? ""}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        teamIds: e.target.value ? [e.target.value] : undefined,
                      }))
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">Any team</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.key} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Assignee
                  </label>
                  <select
                    value={
                      draftFilters.unassignedOnly
                        ? "__UNASSIGNED__"
                        : draftFilters.assigneeIds?.[0] ?? ""
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__UNASSIGNED__") {
                        setDraftFilters((prev) => ({
                          ...prev,
                          unassignedOnly: true,
                          assigneeIds: undefined,
                        }));
                      } else {
                        setDraftFilters((prev) => ({
                          ...prev,
                          unassignedOnly: false,
                          assigneeIds: val ? [val] : undefined,
                        }));
                      }
                    }}
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">Anyone</option>
                    <option value="__UNASSIGNED__">Unassigned only</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Project
                  </label>
                  <select
                    value={draftFilters.projectIds?.[0] ?? ""}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        projectIds: e.target.value
                          ? [e.target.value]
                          : undefined,
                      }))
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">Any project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Label
                  </label>
                  <select
                    value={draftFilters.labelIds?.[0] ?? ""}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        labelIds: e.target.value ? [e.target.value] : undefined,
                      }))
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">Any label</option>
                    {labels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Keyword match
                  </label>
                  <input
                    type="text"
                    value={draftFilters.searchQuery ?? ""}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        searchQuery: e.target.value,
                      }))
                    }
                    placeholder="Title / ID..."
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Sort by
                  </label>
                  <select
                    value={draftFilters.sortBy ?? "updatedAt"}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        sortBy: e.target.value as SavedViewSortBy,
                      }))
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="updatedAt">Recently updated</option>
                    <option value="createdAt">Created date</option>
                    <option value="priority">Priority</option>
                    <option value="status">Status</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] text-[var(--text-3)] mb-1">
                    Order
                  </label>
                  <select
                    value={draftFilters.sortOrder ?? "desc"}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        sortOrder: e.target.value as SavedViewSortOrder,
                      }))
                    }
                    className="h-8 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="desc">Descending</option>
                    <option value="asc">Ascending</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="h-7 px-3 text-[12px] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!draftName.trim() || isMutating}
                className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-45 cursor-pointer"
              >
                {isMutating && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{editingViewId ? "Save changes" : "Create view"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Body */}
      {!openedView ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Sub-header Tabs & Search */}
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All views" },
                  { id: "workspace", label: "Workspace" },
                  { id: "mine", label: "Your views" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-6 rounded-full border px-2.5 text-[12px] transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? "border-[var(--border-strong)] bg-[rgba(255,255,255,0.08)] font-medium text-[var(--text)]"
                      : "border-[var(--border)] text-[var(--text-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-2)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex h-7 w-56 items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] px-2">
              <Search
                className="h-3.5 w-3.5 text-[var(--text-4)] shrink-0"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter views..."
                className="w-full bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none"
              />
            </div>
          </div>

          {/* Views List */}
          <div className="flex-1 overflow-y-auto">
            {isViewsLoading && customViews.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-[12px] text-[var(--text-4)] gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading saved views...</span>
              </div>
            ) : visibleViews.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center select-none">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-3)]">
                  <Layers className="h-5 w-5" strokeWidth={1.5} />
                </div>
                <p className="text-[13px] font-medium text-[var(--text)]">
                  No saved views here yet
                </p>
                <p className="mt-1 max-w-xs text-[12px] text-[var(--text-3)]">
                  Save filtered issue lists as reusable personal or shared
                  workspace views.
                </p>
                {!isGuest && (
                  <button
                    type="button"
                    onClick={() => openCreateModal()}
                    className="mt-4 flex h-8 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create view</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {visibleViews.map((view) => {
                  const count = issues.filter((i) =>
                    matchesView(i, view.filters)
                  ).length;
                  const editable = canModifyView(view);

                  return (
                    <div
                      key={view.id}
                      onClick={() => openView(view.id)}
                      className="group flex h-12 items-center justify-between px-4 hover:bg-[rgba(255,255,255,0.03)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-3)]">
                          <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-[var(--text)] truncate">
                              {view.name}
                            </span>
                            {!view.isDefault && (
                              <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.2 text-[10px] text-[var(--text-4)]">
                                {view.visibility === "PERSONAL" ? (
                                  <Lock className="h-2.5 w-2.5" />
                                ) : (
                                  <Globe className="h-2.5 w-2.5" />
                                )}
                                <span>
                                  {view.visibility === "PERSONAL"
                                    ? "Personal"
                                    : "Workspace"}
                                </span>
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-4)] truncate">
                            {view.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[12px] text-[var(--text-4)] mr-1">
                          {count} {count === 1 ? "issue" : "issues"}
                        </span>
                        {editable && (
                          <>
                            <button
                              type="button"
                              title="Edit view"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditModal(view);
                              }}
                              className="opacity-0 group-hover:opacity-100 flex h-6 w-6 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] transition-all cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" strokeWidth={1.6} />
                            </button>
                            <button
                              type="button"
                              title="Delete view"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteView(view);
                              }}
                              className="opacity-0 group-hover:opacity-100 flex h-6 w-6 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] transition-all cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Opened View Issue List + Inspector */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--bg-panel)]/50 px-4 text-[11px] text-[var(--text-4)]">
            <span className="truncate">{summarizeFilters(openedView.filters)}</span>
            {openedView.creatorName && (
              <span className="shrink-0 pl-3">
                Created by {openedView.creatorName}
              </span>
            )}
          </div>

          <div className="flex flex-1 overflow-hidden">
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border)]">
              {viewIssues.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center px-4">
                  <p className="text-[13px] text-[var(--text-3)]">
                    No issues match &ldquo;{openedView.name}&rdquo;
                  </p>
                </div>
              ) : (
                viewIssues.map((issue) => (
                  <div
                    key={issue.id}
                    onClick={() => setSelectedIssueId(issue.id)}
                    className={`flex h-10 items-center gap-3 px-4 transition-colors cursor-pointer ${
                      selectedIssueId === issue.id
                        ? "bg-[rgba(255,255,255,0.06)]"
                        : "hover:bg-[rgba(255,255,255,0.025)]"
                    }`}
                  >
                    <IssuePriorityIcon
                      priority={issue.priority}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="w-16 shrink-0 text-[12px] font-medium text-[var(--text-4)]">
                      {issue.identifier}
                    </span>
                    <IssueStatusIcon
                      status={issue.status}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="flex-1 truncate text-[13px] font-medium text-[var(--text)]">
                      {issue.title}
                    </span>
                    {issue.labels && issue.labels.length > 0 && (
                      <div className="hidden md:flex items-center gap-1 shrink-0">
                        {issue.labels.slice(0, 2).map((lbl) => (
                          <span
                            key={lbl.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: lbl.color }}
                            />
                            <span>{lbl.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="shrink-0">
                      {issue.assignee ? (
                        <span
                          title={issue.assignee.name}
                          className="flex h-5 w-5 items-center justify-center rounded-full bg-[#f59e0b] text-[10px] font-medium text-[#08090a]"
                        >
                          {issue.assignee.name.charAt(0).toUpperCase()}
                        </span>
                      ) : (
                        <UserCircle2
                          className="h-4 w-4 text-[var(--text-4)]"
                          strokeWidth={1.5}
                        />
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {selectedIssueId && (
              <IssueInspector
                issueId={selectedIssueId}
                onSelectIssue={(id) => setSelectedIssueId(id)}
                onClose={() => setSelectedIssueId(null)}
                onDeleted={() => setSelectedIssueId(null)}
              />
            )}
          </div>
        </div>
      )}
    </WorkspaceShell>
  );
}
