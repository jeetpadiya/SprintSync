"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CreateSavedViewInput,
  UpdateSavedViewInput,
  viewsApi,
} from "@/features/views/api/views-api";
import { useActiveWorkspace } from "@/store/useAuthStore";

export const viewKeys = {
  all: ["views"] as const,
  list: (workspaceId?: string) =>
    [...viewKeys.all, "list", workspaceId ?? "default"] as const,
};

export function useSavedViews(enabled = true) {
  const { activeWorkspaceId } = useActiveWorkspace();

  return useQuery({
    queryKey: viewKeys.list(activeWorkspaceId),
    queryFn: async () => {
      const res = await viewsApi.getViews(activeWorkspaceId);
      return res.views ?? [];
    },
    enabled,
  });
}

export function useCreateSavedView() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (input: CreateSavedViewInput) =>
      viewsApi.createView({
        ...input,
        workspaceId: input.workspaceId ?? activeWorkspaceId,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: viewKeys.all });
      toast.success("Saved view created");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to save view"
      );
    },
  });
}

export function useUpdateSavedView() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateSavedViewInput }) =>
      viewsApi.updateView(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: viewKeys.all });
      toast.success("View updated");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to update view"
      );
    },
  });
}

export function useDeleteSavedView() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => viewsApi.deleteView(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: viewKeys.all });
      toast.success("Saved view deleted");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete view"
      );
    },
  });
}
