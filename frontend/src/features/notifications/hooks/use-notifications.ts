"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  NotificationFilter,
  notificationsApi,
} from "@/features/notifications/api/notifications-api";
import { useActiveWorkspace } from "@/store/useAuthStore";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (filter: NotificationFilter, workspaceId?: string) =>
    [...notificationKeys.all, filter, workspaceId ?? "default"] as const,
};

export function useNotifications(
  filter: NotificationFilter = "all",
  workspaceId?: string,
  enabled = true
) {
  const { activeWorkspaceId } = useActiveWorkspace();
  const resolvedWorkspaceId = workspaceId ?? activeWorkspaceId;

  return useQuery({
    queryKey: notificationKeys.list(filter, resolvedWorkspaceId),
    queryFn: () => notificationsApi.getAll(filter, resolvedWorkspaceId),
    enabled,
  });
}

export function useUpdateNotification() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: { isRead?: boolean; isArchived?: boolean };
    }) => notificationsApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
    onError: () => {
      toast.error("Failed to update notification");
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (workspaceId?: string) =>
      notificationsApi.markAllRead(workspaceId ?? activeWorkspaceId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      toast.success("All notifications marked as read");
    },
    onError: () => {
      toast.error("Failed to mark notifications as read");
    },
  });
}

export function useArchiveAllNotifications() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (workspaceId?: string) =>
      notificationsApi.archiveAll(workspaceId ?? activeWorkspaceId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      toast.success("Inbox cleared");
    },
    onError: () => {
      toast.error("Failed to archive notifications");
    },
  });
}

export function useDeleteNotification() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => notificationsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
    onError: () => {
      toast.error("Failed to delete notification");
    },
  });
}
