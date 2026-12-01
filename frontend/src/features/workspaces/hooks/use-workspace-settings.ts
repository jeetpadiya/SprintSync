"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  UpdateWorkspaceSettingsInput,
  workspaceApi,
  WorkspaceSettings,
} from "@/features/workspaces/api/workspace-api";
import { useActiveWorkspace } from "@/store/useAuthStore";

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  issueDefaults: {
    defaultStatus: "BACKLOG",
    autoAssignCreator: false,
  },
  projectDefaults: {
    requireLead: true,
    autoCalculateProgress: true,
    weeklyHealthReminders: false,
  },
  features: {
    cycles: true,
    triage: false,
    subIssuesAndRelations: true,
    documents: true,
    reviews: true,
    agent: true,
  },
};

export const workspaceSettingsKeys = {
  all: ["workspace-settings"] as const,
  detail: (workspaceId?: string) =>
    [...workspaceSettingsKeys.all, workspaceId ?? "default"] as const,
};

export function useWorkspaceSettings(workspaceId?: string, enabled = true) {
  const { activeWorkspaceId } = useActiveWorkspace();
  const resolvedId = workspaceId ?? activeWorkspaceId;

  return useQuery({
    queryKey: workspaceSettingsKeys.detail(resolvedId),
    queryFn: async () => {
      const res = await workspaceApi.getSettings(resolvedId);
      return res.settings ?? DEFAULT_WORKSPACE_SETTINGS;
    },
    enabled,
  });
}

export function useUpdateWorkspaceSettings() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (input: UpdateWorkspaceSettingsInput) =>
      workspaceApi.updateSettings({
        ...input,
        workspaceId: input.workspaceId ?? activeWorkspaceId,
      }),
    onSuccess: (res, variables) => {
      const targetId = variables.workspaceId ?? activeWorkspaceId;
      queryClient.setQueryData(
        workspaceSettingsKeys.detail(targetId),
        res.settings
      );
      queryClient.invalidateQueries({ queryKey: workspaceSettingsKeys.all });
    },
    onError: (err) => {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to save workspace settings"
      );
    },
  });
}
