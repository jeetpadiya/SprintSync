import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import { IssuePriority, IssueStatus } from "@/types/issue.types";

export type SavedViewVisibility = "WORKSPACE" | "PERSONAL";

export type SavedViewSortBy = "updatedAt" | "createdAt" | "priority" | "status";
export type SavedViewSortOrder = "asc" | "desc";

export interface SavedViewFilters {
  statuses?: IssueStatus[];
  priorities?: IssuePriority[];
  teamIds?: string[];
  assigneeIds?: string[];
  labelIds?: string[];
  projectIds?: string[];
  unassignedOnly?: boolean;
  searchQuery?: string;
  sortBy?: SavedViewSortBy;
  sortOrder?: SavedViewSortOrder;
}

export interface SavedViewCreator {
  id: string;
  name: string;
  email: string;
}

export interface SavedViewItem {
  id: string;
  workspaceId: string;
  creatorId?: string | null;
  name: string;
  description?: string | null;
  visibility: SavedViewVisibility;
  filters: SavedViewFilters;
  creator?: SavedViewCreator | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSavedViewInput {
  workspaceId?: string;
  name: string;
  description?: string | null;
  visibility?: SavedViewVisibility;
  filters: SavedViewFilters;
}

export interface UpdateSavedViewInput {
  name?: string;
  description?: string | null;
  visibility?: SavedViewVisibility;
  filters?: SavedViewFilters;
}

export const viewsApi = {
  getViews: (
    workspaceId?: string
  ): Promise<{ success: boolean; views: SavedViewItem[] }> => {
    const query = workspaceId
      ? `?workspaceId=${encodeURIComponent(workspaceId)}`
      : "";
    return apiClient<{ success: boolean; views: SavedViewItem[] }>(
      `${ENDPOINTS.VIEWS}${query}`,
      { method: "GET" }
    );
  },

  createView: (
    data: CreateSavedViewInput
  ): Promise<{ success: boolean; view: SavedViewItem }> => {
    return apiClient<{ success: boolean; view: SavedViewItem }>(
      ENDPOINTS.VIEWS,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    );
  },

  updateView: (
    id: string,
    data: UpdateSavedViewInput
  ): Promise<{ success: boolean; view: SavedViewItem }> => {
    return apiClient<{ success: boolean; view: SavedViewItem }>(
      `${ENDPOINTS.VIEWS}/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    );
  },

  deleteView: (id: string): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(
      `${ENDPOINTS.VIEWS}/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  },
};
