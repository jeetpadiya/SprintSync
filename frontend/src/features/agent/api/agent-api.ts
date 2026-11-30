import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";

export type AgentSourceType = "ISSUE" | "DOCUMENT" | "PROJECT" | "COMMENT";
export type AgentAttachableType = "ISSUE" | "DOCUMENT" | "PROJECT";

export interface AgentCitation {
  sourceType: AgentSourceType;
  sourceId: string;
  title: string;
  subtitle?: string;
  href: string;
}

export interface AgentActionPerformed {
  type: "ISSUE_CREATED" | "PROJECT_CREATED";
  id: string;
  title: string;
  subtitle?: string;
  href: string;
}

export interface AgentContextAttachment {
  sourceType: AgentAttachableType;
  sourceId: string;
}

export interface AgentChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMessageItem {
  id: string;
  chatId: string;
  role: "user" | "assistant";
  content: string;
  citations?: AgentCitation[] | null;
  actions?: AgentActionPerformed[] | null;
  createdAt: string;
}

export interface AgentStatusResponse {
  success: boolean;
  configured: boolean;
  indexedCount: number;
  chats: AgentChatSummary[];
}

export interface AgentChatHistoryResponse {
  success: boolean;
  chat: AgentChatSummary & { workspaceId: string; userId: string };
  messages: AgentMessageItem[];
}

export interface SendAgentMessageInput {
  message: string;
  chatId?: string;
  workspaceId?: string;
  attachments?: AgentContextAttachment[];
}

export interface SendAgentMessageResponse {
  success: boolean;
  chatId: string;
  modelUsed: string;
  userMessage: AgentMessageItem;
  assistantMessage: AgentMessageItem;
}

export const agentApi = {
  getStatus: (workspaceId?: string): Promise<AgentStatusResponse> => {
    const query = workspaceId
      ? `?workspaceId=${encodeURIComponent(workspaceId)}`
      : "";
    return apiClient<AgentStatusResponse>(`${ENDPOINTS.AGENT}/status${query}`, {
      method: "GET",
    });
  },

  getChat: (chatId: string): Promise<AgentChatHistoryResponse> => {
    return apiClient<AgentChatHistoryResponse>(
      `${ENDPOINTS.AGENT}/chats/${encodeURIComponent(chatId)}`,
      {
        method: "GET",
      }
    );
  },

  sendMessage: (
    data: SendAgentMessageInput
  ): Promise<SendAgentMessageResponse> => {
    return apiClient<SendAgentMessageResponse>(`${ENDPOINTS.AGENT}/chat`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  reindexWorkspace: (
    workspaceId?: string
  ): Promise<{ success: boolean; indexedCount: number }> => {
    return apiClient<{ success: boolean; indexedCount: number }>(
      `${ENDPOINTS.AGENT}/reindex`,
      {
        method: "POST",
        body: JSON.stringify(workspaceId ? { workspaceId } : {}),
      }
    );
  },

  deleteChat: (
    chatId: string
  ): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(
      `${ENDPOINTS.AGENT}/chats/${encodeURIComponent(chatId)}`,
      {
        method: "DELETE",
      }
    );
  },
};
