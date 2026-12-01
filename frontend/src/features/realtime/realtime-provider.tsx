"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ENDPOINTS } from "@/lib/endpoints";
import { disconnectSocket, getOrCreateSocket, getSocket } from "@/lib/socket";
import { issueKeys } from "@/features/issues/hooks/use-issues";
import { notificationKeys } from "@/features/notifications/hooks/use-notifications";
import { useAuthStore } from "@/store/useAuthStore";
import { IssueViewer, usePresenceStore } from "@/store/usePresenceStore";

interface IssueSyncPayload {
  workspaceId: string;
  teamId?: string;
  issueId?: string;
  targetIssueId?: string;
  actorId?: string;
  sourceSocketId?: string;
}

interface IssuePresencePayload {
  issueId: string;
  viewers: IssueViewer[];
}

interface TeamChangedPayload {
  workspaceId: string;
  teamId?: string;
  sourceSocketId?: string;
}

const EMPTY_VIEWERS: IssueViewer[] = [];

/**
 * Connects authenticated clients to the Socket.io server and syncs
 * TanStack Query caches + live issue presence in real time.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();
  const setConnected = usePresenceStore((s) => s.setConnected);
  const setIssueViewers = usePresenceStore((s) => s.setIssueViewers);
  const clearPresence = usePresenceStore((s) => s.clearPresence);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      disconnectSocket();
      clearPresence();
      return;
    }

    const socket = getOrCreateSocket();
    let refreshedOnce = false;

    const handleConnect = () => {
      refreshedOnce = false;
      setConnected(true);
    };

    const handleDisconnect = () => {
      setConnected(false);
    };

    const handleConnectError = async (err: Error) => {
      setConnected(false);
      if (err.message === "TOKEN_EXPIRED" && !refreshedOnce) {
        refreshedOnce = true;
        try {
          const res = await fetch(ENDPOINTS.AUTH.REFRESH, {
            method: "POST",
            credentials: "include",
          });
          if (res.ok && useAuthStore.getState().isAuthenticated) {
            socket.connect();
          }
        } catch {
          // Wait for normal reconnect or auth flow
        }
      }
    };

    const handleIssueEvent = (payload: IssueSyncPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: issueKeys.all });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["cycles"] });
      if (payload?.issueId) {
        queryClient.invalidateQueries({
          queryKey: issueKeys.timeline(payload.issueId),
        });
      }
      if (payload?.targetIssueId) {
        queryClient.invalidateQueries({
          queryKey: issueKeys.timeline(payload.targetIssueId),
        });
      }
    };

    const handleCommentEvent = (payload: IssueSyncPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      if (payload?.issueId) {
        queryClient.invalidateQueries({
          queryKey: issueKeys.timeline(payload.issueId),
        });
      }
    };

    const handleTeamChanged = (payload: TeamChangedPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["teams"] });
      queryClient.invalidateQueries({ queryKey: ["team-members"] });
    };

    const handleGithubChanged = (payload: TeamChangedPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["github-status"] });
      queryClient.invalidateQueries({ queryKey: issueKeys.all });
    };

    const handleNotificationEvent = () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    };

    const handleViewChanged = (payload: TeamChangedPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["views"] });
    };

    const handleWorkspaceSettingsChanged = (payload: TeamChangedPayload) => {
      if (payload?.sourceSocketId && payload.sourceSocketId === socket.id) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["workspace-settings"] });
    };

    const handleIssuePresence = (payload: IssuePresencePayload) => {
      if (!payload?.issueId) return;
      setIssueViewers(payload.issueId, payload.viewers ?? []);
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.on("issue:created", handleIssueEvent);
    socket.on("issue:updated", handleIssueEvent);
    socket.on("issue:deleted", handleIssueEvent);
    socket.on("issue:relation_changed", handleIssueEvent);
    socket.on("issue:comment_changed", handleCommentEvent);
    socket.on("team:changed", handleTeamChanged);
    socket.on("github:changed", handleGithubChanged);
    socket.on("notification:created", handleNotificationEvent);
    socket.on("notification:updated", handleNotificationEvent);
    socket.on("view:changed", handleViewChanged);
    socket.on("workspace:settings_changed", handleWorkspaceSettingsChanged);
    socket.on("issue:presence", handleIssuePresence);

    if (!socket.connected) {
      socket.connect();
    } else {
      setConnected(true);
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);
      socket.off("issue:created", handleIssueEvent);
      socket.off("issue:updated", handleIssueEvent);
      socket.off("issue:deleted", handleIssueEvent);
      socket.off("issue:relation_changed", handleIssueEvent);
      socket.off("issue:comment_changed", handleCommentEvent);
      socket.off("team:changed", handleTeamChanged);
      socket.off("github:changed", handleGithubChanged);
      socket.off("notification:created", handleNotificationEvent);
      socket.off("notification:updated", handleNotificationEvent);
      socket.off("view:changed", handleViewChanged);
      socket.off("workspace:settings_changed", handleWorkspaceSettingsChanged);
      socket.off("issue:presence", handleIssuePresence);
    };
  }, [
    isAuthenticated,
    user?.id,
    queryClient,
    setConnected,
    setIssueViewers,
    clearPresence,
  ]);

  return <>{children}</>;
}

/**
 * Joins an issue's Socket.io presence room while viewed and returns live viewers.
 */
export function useIssuePresence(issueId: string | null | undefined) {
  const isConnected = usePresenceStore((s) => s.isConnected);
  const viewers = usePresenceStore((s) =>
    issueId ? (s.viewersByIssueId[issueId] ?? EMPTY_VIEWERS) : EMPTY_VIEWERS
  );

  useEffect(() => {
    if (!issueId || !isConnected) return;
    const socket = getSocket();
    if (!socket || !socket.connected) return;

    socket.emit("issue:join", issueId);

    return () => {
      socket.emit("issue:leave", issueId);
    };
  }, [issueId, isConnected]);

  return { viewers, isConnected };
}
