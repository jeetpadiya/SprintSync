"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { projectsApi } from "../api/projects-api";
import { CreateProjectInput, UpdateProjectInput } from "@/types/project.types";
import { issueKeys } from "@/features/issues/hooks/use-issues";
import { useActiveWorkspace } from "@/store/useAuthStore";

export const projectKeys = {
  all: ["projects"] as const,
  lists: (workspaceId?: string) =>
    [...projectKeys.all, "list", workspaceId ?? "default"] as const,
  detail: (id: string) => [...projectKeys.all, "detail", id] as const,
};

export function useProjects(workspaceId?: string, enabled = true) {
  const { activeWorkspaceId } = useActiveWorkspace();
  const resolvedWorkspaceId = workspaceId ?? activeWorkspaceId;

  return useQuery({
    queryKey: projectKeys.lists(resolvedWorkspaceId),
    queryFn: async () => {
      const res = await projectsApi.getProjects(resolvedWorkspaceId);
      return res.projects ?? [];
    },
    enabled,
  });
}

export function useProject(id: string | null, enabled = true) {
  return useQuery({
    queryKey: projectKeys.detail(id ?? ""),
    queryFn: async () => {
      const res = await projectsApi.getProjectById(id!);
      return res.project;
    },
    enabled: Boolean(id) && enabled,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      projectsApi.createProject({
        ...input,
        workspaceId: input.workspaceId ?? activeWorkspaceId,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.all });
      toast.success("Project created");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to create project"
      );
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateProjectInput }) =>
      projectsApi.updateProject(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.all });
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to update project"
      );
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => projectsApi.deleteProject(id),
    onSuccess: (_res, id) => {
      queryClient.removeQueries({ queryKey: projectKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: projectKeys.all });
      queryClient.invalidateQueries({ queryKey: issueKeys.all });
      toast.success("Project deleted");
    },
    onError: () => {
      toast.error("Failed to delete project");
    },
  });
}
