import { create } from "zustand";

export interface IssueViewer {
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

interface PresenceState {
  isConnected: boolean;
  viewersByIssueId: Record<string, IssueViewer[]>;
  setConnected: (connected: boolean) => void;
  setIssueViewers: (issueId: string, viewers: IssueViewer[]) => void;
  clearPresence: () => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  isConnected: false,
  viewersByIssueId: {},
  setConnected: (isConnected) => set({ isConnected }),
  setIssueViewers: (issueId, viewers) =>
    set((state) => ({
      viewersByIssueId: {
        ...state.viewersByIssueId,
        [issueId]: viewers,
      },
    })),
  clearPresence: () =>
    set({
      isConnected: false,
      viewersByIssueId: {},
    }),
}));
