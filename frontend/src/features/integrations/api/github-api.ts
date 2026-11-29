import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import {
  GithubConnection,
  GithubRepository,
  WorkspacePullRequest,
} from "@/types/issue.types";

export interface GithubStatusResponse {
  success: boolean;
  configured: boolean;
  appSlug: string | null;
  connection: GithubConnection | null;
  repositories: GithubRepository[];
  pullRequests: WorkspacePullRequest[];
}

export const githubApi = {
  getStatus: (workspaceId?: string): Promise<GithubStatusResponse> => {
    const url = workspaceId
      ? `${ENDPOINTS.INTEGRATIONS.GITHUB.STATUS}?workspaceId=${workspaceId}`
      : ENDPOINTS.INTEGRATIONS.GITHUB.STATUS;
    return apiClient<GithubStatusResponse>(url, { method: "GET" });
  },

  getConnectUrl: (params?: {
    workspaceId?: string;
    returnTo?: string;
  }): Promise<{ success: boolean; installUrl: string }> => {
    const search = new URLSearchParams();
    if (params?.workspaceId) search.set("workspaceId", params.workspaceId);
    if (params?.returnTo) search.set("returnTo", params.returnTo);
    const qs = search.toString();
    const url = qs
      ? `${ENDPOINTS.INTEGRATIONS.GITHUB.CONNECT}?${qs}`
      : ENDPOINTS.INTEGRATIONS.GITHUB.CONNECT;
    return apiClient<{ success: boolean; installUrl: string }>(url, {
      method: "GET",
    });
  },

  updateRepo: (
    repoId: string,
    data: { syncEnabled?: boolean; teamId?: string | null }
  ): Promise<{ success: boolean; repository: GithubRepository }> => {
    return apiClient<{ success: boolean; repository: GithubRepository }>(
      `${ENDPOINTS.INTEGRATIONS.GITHUB.REPOS}/${repoId}`,
      {
        method: "PATCH",
        data,
      }
    );
  },

  syncNow: (
    workspaceId?: string
  ): Promise<{ success: boolean; syncedRepos: number; linkedPrs: number }> => {
    return apiClient<{
      success: boolean;
      syncedRepos: number;
      linkedPrs: number;
    }>(ENDPOINTS.INTEGRATIONS.GITHUB.SYNC, {
      method: "POST",
      data: workspaceId ? { workspaceId } : {},
    });
  },

  disconnect: (workspaceId?: string): Promise<{ success: boolean }> => {
    const url = workspaceId
      ? `${ENDPOINTS.INTEGRATIONS.GITHUB.DISCONNECT}?workspaceId=${workspaceId}`
      : ENDPOINTS.INTEGRATIONS.GITHUB.DISCONNECT;
    return apiClient<{ success: boolean }>(url, { method: "DELETE" });
  },
};
