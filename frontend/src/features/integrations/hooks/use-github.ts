"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { githubApi } from "@/features/integrations/api/github-api";
import { issueKeys } from "@/features/issues/hooks/use-issues";

export function useGithubStatus(workspaceId?: string, enabled = true) {
  return useQuery({
    queryKey: ["github-status", workspaceId ?? "default"],
    queryFn: () => githubApi.getStatus(workspaceId),
    enabled,
  });
}

export function useConnectGithub() {
  return useMutation({
    mutationFn: (params?: { workspaceId?: string; returnTo?: string }) =>
      githubApi.getConnectUrl(params),
    onSuccess: (res) => {
      if (res.installUrl && typeof window !== "undefined") {
        window.location.href = res.installUrl;
      }
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to connect GitHub App"
      );
    },
  });
}

export function useUpdateGithubRepo() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      repoId,
      data,
    }: {
      repoId: string;
      data: { syncEnabled?: boolean; teamId?: string | null };
    }) => githubApi.updateRepo(repoId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["github-status"] });
      toast.success("Repository settings updated");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to update repository"
      );
    },
  });
}

export function useSyncGithub() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (workspaceId?: string) => githubApi.syncNow(workspaceId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["github-status"] });
      queryClient.invalidateQueries({ queryKey: issueKeys.all });
      toast.success(
        `Synced ${res.syncedRepos} repo${res.syncedRepos === 1 ? "" : "s"} · ${res.linkedPrs} PR link${res.linkedPrs === 1 ? "" : "s"}`
      );
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to sync GitHub PRs"
      );
    },
  });
}

export function useDisconnectGithub() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (workspaceId?: string) => githubApi.disconnect(workspaceId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["github-status"] });
      toast.success("GitHub disconnected");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to disconnect GitHub"
      );
    },
  });
}
