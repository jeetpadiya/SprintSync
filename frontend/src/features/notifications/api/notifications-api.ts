import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import { AppNotification } from "@/types/issue.types";

export type NotificationFilter = "all" | "unread" | "archived";

export interface NotificationsResponse {
  success: boolean;
  unreadCount: number;
  notifications: AppNotification[];
}

export const notificationsApi = {
  getAll: (
    filter: NotificationFilter = "all",
    workspaceId?: string
  ): Promise<NotificationsResponse> => {
    const params = new URLSearchParams({ filter });
    if (workspaceId) params.set("workspaceId", workspaceId);
    return apiClient<NotificationsResponse>(
      `${ENDPOINTS.NOTIFICATIONS}?${params.toString()}`,
      { method: "GET" }
    );
  },

  update: (
    id: string,
    data: { isRead?: boolean; isArchived?: boolean }
  ): Promise<{ success: boolean }> => {
    return apiClient<{ success: boolean }>(`${ENDPOINTS.NOTIFICATIONS}/${id}`, {
      method: "PATCH",
      data,
    });
  },

  markAllRead: (workspaceId?: string): Promise<{ success: boolean }> => {
    return apiClient<{ success: boolean }>(
      `${ENDPOINTS.NOTIFICATIONS}/read-all`,
      {
        method: "PATCH",
        data: workspaceId ? { workspaceId } : {},
      }
    );
  },

  archiveAll: (workspaceId?: string): Promise<{ success: boolean }> => {
    return apiClient<{ success: boolean }>(
      `${ENDPOINTS.NOTIFICATIONS}/archive-all`,
      {
        method: "PATCH",
        data: workspaceId ? { workspaceId } : {},
      }
    );
  },

  remove: (id: string): Promise<{ success: boolean }> => {
    return apiClient<{ success: boolean }>(`${ENDPOINTS.NOTIFICATIONS}/${id}`, {
      method: "DELETE",
    });
  },
};
