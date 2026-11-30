import { Response } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import {
  agentChats,
  agentMessages,
  workspaceEmbeddings,
} from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import {
  WORKSPACE_WRITE_ROLES,
  resolveWorkspaceAccess,
  uuidSchema,
} from "../utils/rbac.js";
import { getSourceSocketId } from "../socket.js";
import {
  getGeminiApiKey,
  reindexWorkspaceEmbeddings,
} from "../services/ragService.js";
import { runAgentChat } from "../services/agentService.js";

const agentChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Prompt cannot be empty")
    .max(4000, "Prompt must not exceed 4000 characters"),
  chatId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
  attachments: z
    .array(
      z.object({
        sourceType: z.enum(["ISSUE", "DOCUMENT", "PROJECT"]),
        sourceId: z.string().uuid(),
      })
    )
    .max(5)
    .optional(),
});

/**
 * GET /api/agent/status
 * Returns Gemini configuration status, indexed RAG count, and user's recent chats.
 */
export const getAgentStatus = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;

    const configured = Boolean(getGeminiApiKey());
    if (!access.workspaceId) {
      return res.status(200).json({
        success: true,
        configured,
        indexedCount: 0,
        chats: [],
      });
    }

    const [countRows, chats] = await Promise.all([
      db
        .select({ count: sql<number>`count(${workspaceEmbeddings.id})::int` })
        .from(workspaceEmbeddings)
        .where(eq(workspaceEmbeddings.workspaceId, access.workspaceId)),
      db
        .select({
          id: agentChats.id,
          title: agentChats.title,
          createdAt: agentChats.createdAt,
          updatedAt: agentChats.updatedAt,
        })
        .from(agentChats)
        .where(
          and(
            eq(agentChats.workspaceId, access.workspaceId),
            eq(agentChats.userId, req.user.id)
          )
        )
        .orderBy(desc(agentChats.updatedAt))
        .limit(20),
    ]);

    return res.status(200).json({
      success: true,
      configured,
      indexedCount: Number(countRows[0]?.count ?? 0),
      chats,
    });
  } catch (error) {
    console.error("Get agent status error:", error);
    return res.status(500).json({
      error: "Failed to load Agent status",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/agent/chats/:chatId
 * Retrieves persisted messages for a single chat thread owned by the user.
 */
export const getAgentChat = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const chatId = String(req.params.chatId);
    if (!uuidSchema.safeParse(chatId).success) {
      return res.status(400).json({ error: "Invalid chat ID", code: "INVALID_ID" });
    }

    const [chat] = await db
      .select()
      .from(agentChats)
      .where(and(eq(agentChats.id, chatId), eq(agentChats.userId, req.user.id)))
      .limit(1);

    if (!chat) {
      return res.status(404).json({
        error: "Chat not found",
        code: "CHAT_NOT_FOUND",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      chat.workspaceId,
      res
    );
    if (!access) return;

    const messages = await db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.chatId, chat.id))
      .orderBy(asc(agentMessages.createdAt));

    return res.status(200).json({
      success: true,
      chat,
      messages,
    });
  } catch (error) {
    console.error("Get agent chat error:", error);
    return res.status(500).json({
      error: "Failed to load chat history",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/agent/chat
 * Runs Hybrid RAG + Gemini tool calling, persisting the conversation thread.
 */
export const sendAgentMessage = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    if (!getGeminiApiKey()) {
      return res.status(503).json({
        error: "GEMINI_API_KEY is not configured in Backend/.env",
        code: "GEMINI_NOT_CONFIGURED",
      });
    }

    const parseResult = agentChatSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { message, chatId, workspaceId: reqWorkspaceId, attachments } =
      parseResult.data;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      reqWorkspaceId,
      res
    );
    if (!access || !access.workspaceId || !access.role) return;

    let activeChatId = chatId;
    let history: { role: "user" | "assistant"; content: string }[] = [];

    if (activeChatId) {
      const [existingChat] = await db
        .select()
        .from(agentChats)
        .where(
          and(
            eq(agentChats.id, activeChatId),
            eq(agentChats.workspaceId, access.workspaceId),
            eq(agentChats.userId, req.user.id)
          )
        )
        .limit(1);

      if (!existingChat) {
        return res.status(404).json({
          error: "Chat not found",
          code: "CHAT_NOT_FOUND",
        });
      }

      const prevMsgs = await db
        .select({ role: agentMessages.role, content: agentMessages.content })
        .from(agentMessages)
        .where(eq(agentMessages.chatId, existingChat.id))
        .orderBy(asc(agentMessages.createdAt));

      history = prevMsgs.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      }));
    }

    // Run Agent BEFORE writing to DB so failed model calls never leave orphaned user-only chats
    const agentResult = await runAgentChat({
      workspaceId: access.workspaceId,
      userId: req.user.id,
      workspaceRole: access.role,
      message,
      history,
      attachments,
      sourceSocketId: getSourceSocketId(req),
    });

    if (!activeChatId) {
      const title =
        message.length > 60 ? `${message.slice(0, 57)}...` : message;
      const [createdChat] = await db
        .insert(agentChats)
        .values({
          workspaceId: access.workspaceId,
          userId: req.user.id,
          title,
        })
        .returning();

      if (!createdChat) {
        return res.status(500).json({
          error: "Failed to initialize chat thread",
          code: "INTERNAL_ERROR",
        });
      }
      activeChatId = createdChat.id;
    }

    const [savedUserMsg] = await db
      .insert(agentMessages)
      .values({
        chatId: activeChatId,
        role: "user",
        content: message,
      })
      .returning();

    const [savedAssistantMsg] = await db
      .insert(agentMessages)
      .values({
        chatId: activeChatId,
        role: "assistant",
        content: agentResult.reply,
        citations: agentResult.citations,
        actions: agentResult.actions,
      })
      .returning();

    await db
      .update(agentChats)
      .set({ updatedAt: new Date() })
      .where(eq(agentChats.id, activeChatId));

    return res.status(200).json({
      success: true,
      chatId: activeChatId,
      modelUsed: agentResult.modelUsed,
      userMessage: savedUserMsg,
      assistantMessage: savedAssistantMsg,
    });
  } catch (error) {
    console.error("Agent chat error:", error);
    return res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "Internal server error while running Agent",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/agent/reindex
 * Rebuilds pgvector RAG embeddings for the active workspace (ADMIN or MEMBER).
 */
export const reindexWorkspace = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    if (!getGeminiApiKey()) {
      return res.status(503).json({
        error: "GEMINI_API_KEY is not configured in Backend/.env",
        code: "GEMINI_NOT_CONFIGURED",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof req.body?.workspaceId === "string"
        ? req.body.workspaceId
        : undefined,
      res,
      { allowedRoles: WORKSPACE_WRITE_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const result = await reindexWorkspaceEmbeddings(access.workspaceId);

    return res.status(200).json({
      success: true,
      indexedCount: result.indexedCount,
    });
  } catch (error) {
    console.error("Reindex workspace error:", error);
    return res.status(500).json({
      error: "Failed to reindex workspace for Agent RAG",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/agent/chats/:chatId
 * Deletes a persisted Agent chat thread owned by the requesting user.
 */
export const deleteAgentChat = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const chatId = String(req.params.chatId);
    if (!uuidSchema.safeParse(chatId).success) {
      return res.status(400).json({ error: "Invalid chat ID", code: "INVALID_ID" });
    }

    const [existingChat] = await db
      .select({ id: agentChats.id, workspaceId: agentChats.workspaceId })
      .from(agentChats)
      .where(and(eq(agentChats.id, chatId), eq(agentChats.userId, req.user.id)))
      .limit(1);

    if (!existingChat) {
      return res.status(404).json({
        error: "Chat not found",
        code: "CHAT_NOT_FOUND",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      existingChat.workspaceId,
      res
    );
    if (!access) return;

    await db
      .delete(agentChats)
      .where(and(eq(agentChats.id, chatId), eq(agentChats.userId, req.user.id)));

    return res.status(200).json({
      success: true,
      message: "Chat deleted",
    });
  } catch (error) {
    console.error("Delete agent chat error:", error);
    return res.status(500).json({
      error: "Failed to delete chat",
      code: "INTERNAL_ERROR",
    });
  }
};
