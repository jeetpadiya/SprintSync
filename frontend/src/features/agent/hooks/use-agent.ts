"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  agentApi,
  SendAgentMessageInput,
} from "@/features/agent/api/agent-api";
import { issueKeys } from "@/features/issues/hooks/use-issues";
import { projectKeys } from "@/features/projects/hooks/use-projects";
import { useActiveWorkspace } from "@/store/useAuthStore";

export const agentKeys = {
  all: ["agent"] as const,
  status: (workspaceId?: string) =>
    [...agentKeys.all, "status", workspaceId ?? "default"] as const,
  chat: (chatId: string | null) =>
    [...agentKeys.all, "chat", chatId ?? "new"] as const,
};

export function useAgentStatus(enabled = true) {
  const { activeWorkspaceId } = useActiveWorkspace();

  return useQuery({
    queryKey: agentKeys.status(activeWorkspaceId),
    queryFn: () => agentApi.getStatus(activeWorkspaceId),
    enabled,
  });
}

export function useAgentChat(chatId: string | null, enabled = true) {
  return useQuery({
    queryKey: agentKeys.chat(chatId),
    queryFn: () => agentApi.getChat(chatId!),
    enabled: Boolean(chatId) && enabled,
  });
}

export function useSendAgentMessage() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (input: SendAgentMessageInput) =>
      agentApi.sendMessage({
        ...input,
        workspaceId: input.workspaceId ?? activeWorkspaceId,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({
        queryKey: agentKeys.status(activeWorkspaceId),
      });
      queryClient.invalidateQueries({
        queryKey: agentKeys.chat(res.chatId),
      });

      const actions = res.assistantMessage?.actions ?? [];
      if (actions.some((a) => a.type === "ISSUE_CREATED")) {
        queryClient.invalidateQueries({ queryKey: issueKeys.all });
      }
      if (actions.some((a) => a.type === "PROJECT_CREATED")) {
        queryClient.invalidateQueries({ queryKey: projectKeys.all });
      }
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to get response from Agent"
      );
    },
  });
}

export function useReindexAgentWorkspace() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: () => agentApi.reindexWorkspace(activeWorkspaceId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({
        queryKey: agentKeys.status(activeWorkspaceId),
      });
      toast.success(
        `Indexed ${res.indexedCount} workspace item${res.indexedCount === 1 ? "" : "s"} for RAG`
      );
    },
    onError: (err) => {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to reindex workspace items"
      );
    },
  });
}

export function useDeleteAgentChat() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useActiveWorkspace();

  return useMutation({
    mutationFn: (chatId: string) => agentApi.deleteChat(chatId),
    onSuccess: (_, chatId) => {
      queryClient.invalidateQueries({
        queryKey: agentKeys.status(activeWorkspaceId),
      });
      queryClient.removeQueries({
        queryKey: agentKeys.chat(chatId),
      });
      toast.success("Chat deleted");
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete chat"
      );
    },
  });
}
