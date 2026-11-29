import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import { WorkspaceMember, WorkspaceRole } from "@/types/issue.types";

export interface CreateWorkspaceInput {
  name: string;
  slug: string;
  region: "europe" | "asia";
}

export interface WorkspaceResponse {
  success: boolean;
  message: string;
  workspace: {
    id: string;
    name: string;
    slug: string;
    region: string;
    createdAt: string;
  };
}

export const workspaceApi = {
  create: (input: CreateWorkspaceInput): Promise<WorkspaceResponse> => {
    return apiClient<WorkspaceResponse>(ENDPOINTS.WORKSPACES.CREATE, {
      method: "POST",
      data: input,
    });
  },

  getMembers: (
    workspaceId?: string
  ): Promise<{ success: boolean; members: WorkspaceMember[] }> => {
    const url = workspaceId
      ? `${ENDPOINTS.WORKSPACES.MEMBERS}?workspaceId=${workspaceId}`
      : ENDPOINTS.WORKSPACES.MEMBERS;
    return apiClient<{ success: boolean; members: WorkspaceMember[] }>(url, {
      method: "GET",
    });
  },

  updateMemberRole: (
    userId: string,
    role: WorkspaceRole,
    workspaceId?: string
  ): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(
      `${ENDPOINTS.WORKSPACES.MEMBERS}/${userId}`,
      {
        method: "PATCH",
        data: { role, ...(workspaceId ? { workspaceId } : {}) },
      }
    );
  },

  removeMember: (
    userId: string,
    workspaceId?: string
  ): Promise<{ success: boolean; message: string }> => {
    const url = workspaceId
      ? `${ENDPOINTS.WORKSPACES.MEMBERS}/${userId}?workspaceId=${workspaceId}`
      : `${ENDPOINTS.WORKSPACES.MEMBERS}/${userId}`;
    return apiClient<{ success: boolean; message: string }>(url, {
      method: "DELETE",
    });
  },
};
