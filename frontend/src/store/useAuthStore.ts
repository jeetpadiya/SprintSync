import { create } from "zustand";
import { User } from "@/types/auth.types";
import { useUIStore } from "@/store/useUIStore";

const ACTIVE_WORKSPACE_STORAGE_KEY = "sprintsync_active_workspace_id";

function readStoredWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredWorkspaceId(workspaceId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (workspaceId) {
      window.localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, workspaceId);
    } else {
      window.localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface AuthState {
  user: User | null;
  activeWorkspaceId: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  setActiveWorkspaceId: (workspaceId: string | null) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  activeWorkspaceId: null,
  isAuthenticated: false,
  isLoading: true,
  setUser: (user) => {
    const workspaces = user?.workspaces ?? [];
    const currentId = get().activeWorkspaceId ?? readStoredWorkspaceId();
    const matched =
      currentId && workspaces.some((w) => w.id === currentId)
        ? currentId
        : (workspaces[0]?.id ?? null);

    writeStoredWorkspaceId(matched);
    if (user?.preferences?.defaultIssueViewMode) {
      useUIStore
        .getState()
        .setIssueViewMode(user.preferences.defaultIssueViewMode);
    }
    set({
      user,
      activeWorkspaceId: matched,
      isAuthenticated: !!user,
      isLoading: false,
    });
  },
  setActiveWorkspaceId: (workspaceId) => {
    writeStoredWorkspaceId(workspaceId);
    set({ activeWorkspaceId: workspaceId });
  },
  clearAuth: () => {
    writeStoredWorkspaceId(null);
    set({
      user: null,
      activeWorkspaceId: null,
      isAuthenticated: false,
      isLoading: false,
    });
  },
}));

/**
 * Resolves the globally active workspace (persisted across tabs/refreshes) with fallback to the first workspace.
 */
export function useActiveWorkspace() {
  const user = useAuthStore((s) => s.user);
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const setActiveWorkspaceId = useAuthStore((s) => s.setActiveWorkspaceId);

  const workspaces = user?.workspaces ?? [];
  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  return {
    workspaces,
    activeWorkspace,
    activeWorkspaceId: activeWorkspace?.id,
    setActiveWorkspaceId,
  };
}
