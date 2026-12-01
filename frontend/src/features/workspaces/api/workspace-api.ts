import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import { IssueStatus, WorkspaceMember, WorkspaceRole } from "@/types/issue.types";

export interface WorkspaceSettings {
  issueDefaults: {
    defaultStatus: IssueStatus;
    autoAssignCreator: boolean;
  };
  projectDefaults: {
    requireLead: boolean;
    autoCalculateProgress: boolean;
    weeklyHealthReminders: boolean;
  };
  features: {
    cycles: boolean;
    triage: boolean;
    subIssuesAndRelations: boolean;
    documents: boolean;
    reviews: boolean;
    agent: boolean;
  };
}

export interface UpdateWorkspaceSettingsInput {
  workspaceId?: string;
  issueDefaults?: Partial<WorkspaceSettings["issueDefaults"]>;
  projectDefaults?: Partial<WorkspaceSettings["projectDefaults"]>;
  features?: Partial<WorkspaceSettings["features"]>;
}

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

  getSettings: (
    workspaceId?: string
  ): Promise<{ success: boolean; settings: WorkspaceSettings }> => {
    const url = workspaceId
      ? `${ENDPOINTS.WORKSPACES.SETTINGS}?workspaceId=${workspaceId}`
      : ENDPOINTS.WORKSPACES.SETTINGS;
    return apiClient<{ success: boolean; settings: WorkspaceSettings }>(url, {
      method: "GET",
    });
  },

  updateSettings: (
    input: UpdateWorkspaceSettingsInput
  ): Promise<{ success: boolean; settings: WorkspaceSettings }> => {
    return apiClient<{ success: boolean; settings: WorkspaceSettings }>(
      ENDPOINTS.WORKSPACES.SETTINGS,
      {
        method: "PATCH",
        data: input,
      }
    );
  },
};
