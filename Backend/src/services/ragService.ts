import { GoogleGenAI } from "@google/genai";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/db.js";
import {
  documents,
  issueComments,
  issues,
  projects,
  teams,
  workspaceEmbeddings,
} from "../db/schema.js";
import { hasEnv, requireEnv } from "../utils/env.js";

const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIM = 768;

let cachedAiClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

export function hasGeminiApiKey(): boolean {
  return hasEnv("GEMINI_API_KEY");
}

export function getGeminiApiKey(): string {
  return requireEnv("GEMINI_API_KEY");
}

export function getGeminiClient(): GoogleGenAI | null {
  if (!hasEnv("GEMINI_API_KEY")) return null;
  const apiKey = requireEnv("GEMINI_API_KEY");

  if (!cachedAiClient || cachedKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({ apiKey });
    cachedKey = apiKey;
  }
  return cachedAiClient;
}

/**
 * Recursively extracts readable plain text from a Tiptap JSON tree.
 */
export function extractTiptapPlainText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const record = node as { text?: unknown; content?: unknown[] };
  const parts: string[] = [];

  if (typeof record.text === "string") {
    parts.push(record.text);
  }
  if (Array.isArray(record.content)) {
    for (const child of record.content) {
      const childText = extractTiptapPlainText(child);
      if (childText) parts.push(childText);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export async function embedText(
  text: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT"
): Promise<number[] | null> {
  const ai = getGeminiClient();
  const normalized = text.trim();
  if (!ai || !normalized) return null;

  try {
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: normalized.slice(0, 8000),
      config: {
        outputDimensionality: EMBEDDING_DIM,
        taskType,
      },
    });
    const values = res.embeddings?.[0]?.values;
    if (!values || values.length !== EMBEDDING_DIM) return null;
    return values;
  } catch (error) {
    console.error("Gemini embedText error:", error);
    return null;
  }
}

export type EmbeddingSourceType = "ISSUE" | "DOCUMENT" | "PROJECT" | "COMMENT";

export interface UpsertEmbeddingInput {
  workspaceId: string;
  sourceType: EmbeddingSourceType;
  sourceId: string;
  title: string;
  contentText: string;
  metadata?: Record<string, unknown>;
}

export async function upsertWorkspaceEmbedding(
  input: UpsertEmbeddingInput
): Promise<boolean> {
  const vectorValues = await embedText(
    `${input.title}\n${input.contentText}`,
    "RETRIEVAL_DOCUMENT"
  );
  if (!vectorValues) return false;

  try {
    await db
      .insert(workspaceEmbeddings)
      .values({
        workspaceId: input.workspaceId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        title: input.title.slice(0, 255),
        contentText: input.contentText.slice(0, 10000),
        metadata: input.metadata ?? null,
        embedding: vectorValues,
      })
      .onConflictDoUpdate({
        target: [
          workspaceEmbeddings.workspaceId,
          workspaceEmbeddings.sourceType,
          workspaceEmbeddings.sourceId,
        ],
        set: {
          title: input.title.slice(0, 255),
          contentText: input.contentText.slice(0, 10000),
          metadata: input.metadata ?? null,
          embedding: vectorValues,
          updatedAt: new Date(),
        },
      });
    return true;
  } catch (error) {
    console.error("upsertWorkspaceEmbedding error:", error);
    return false;
  }
}

export async function deleteWorkspaceEmbedding(
  workspaceId: string,
  sourceType: EmbeddingSourceType,
  sourceId: string
): Promise<void> {
  try {
    await db
      .delete(workspaceEmbeddings)
      .where(
        and(
          eq(workspaceEmbeddings.workspaceId, workspaceId),
          eq(workspaceEmbeddings.sourceType, sourceType),
          eq(workspaceEmbeddings.sourceId, sourceId)
        )
      );
  } catch (error) {
    console.error("deleteWorkspaceEmbedding error:", error);
  }
}

export async function indexIssueById(issueId: string): Promise<void> {
  const [row] = await db
    .select({
      id: issues.id,
      workspaceId: issues.workspaceId,
      identifier: issues.identifier,
      title: issues.title,
      description: issues.description,
      status: issues.status,
      priority: issues.priority,
      teamKey: teams.key,
    })
    .from(issues)
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .where(eq(issues.id, issueId))
    .limit(1);

  if (!row) return;

  await upsertWorkspaceEmbedding({
    workspaceId: row.workspaceId,
    sourceType: "ISSUE",
    sourceId: row.id,
    title: `${row.identifier} · ${row.title}`,
    contentText: `Issue ${row.identifier}: ${row.title}. Status: ${row.status}. Priority: ${row.priority}. Description: ${row.description || "None"}`,
    metadata: {
      identifier: row.identifier,
      status: row.status,
      priority: row.priority,
      teamKey: row.teamKey,
    },
  });
}

export async function indexDocumentById(documentId: string): Promise<void> {
  const [doc] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!doc) return;

  const plainText = extractTiptapPlainText(doc.content);
  await upsertWorkspaceEmbedding({
    workspaceId: doc.workspaceId,
    sourceType: "DOCUMENT",
    sourceId: doc.id,
    title: doc.title || "Untitled",
    contentText: plainText || doc.title || "Empty document",
    metadata: {
      icon: doc.icon ?? null,
    },
  });
}

export async function indexProjectById(projectId: string): Promise<void> {
  const [proj] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!proj) return;

  await upsertWorkspaceEmbedding({
    workspaceId: proj.workspaceId,
    sourceType: "PROJECT",
    sourceId: proj.id,
    title: proj.name,
    contentText: `Project ${proj.name} (${proj.status}). Summary: ${proj.summary || "None"}. Description: ${proj.description || "None"}`,
    metadata: {
      status: proj.status,
    },
  });
}

/**
 * Indexes all issues, documents, projects, and recent comments for a workspace.
 */
export async function reindexWorkspaceEmbeddings(
  workspaceId: string
): Promise<{ indexedCount: number }> {
  const [issueRows, docRows, projectRows, commentRows] = await Promise.all([
    db
      .select({
        id: issues.id,
        identifier: issues.identifier,
        title: issues.title,
        description: issues.description,
        status: issues.status,
        priority: issues.priority,
        teamKey: teams.key,
      })
      .from(issues)
      .innerJoin(teams, eq(teams.id, issues.teamId))
      .where(eq(issues.workspaceId, workspaceId)),
    db.select().from(documents).where(eq(documents.workspaceId, workspaceId)),
    db.select().from(projects).where(eq(projects.workspaceId, workspaceId)),
    db
      .select({
        id: issueComments.id,
        issueId: issueComments.issueId,
        body: issueComments.body,
        identifier: issues.identifier,
        teamKey: teams.key,
      })
      .from(issueComments)
      .innerJoin(issues, eq(issues.id, issueComments.issueId))
      .innerJoin(teams, eq(teams.id, issues.teamId))
      .where(eq(issues.workspaceId, workspaceId))
      .orderBy(desc(issueComments.createdAt))
      .limit(100),
  ]);

  const items: UpsertEmbeddingInput[] = [
    ...issueRows.map((row) => ({
      workspaceId,
      sourceType: "ISSUE" as const,
      sourceId: row.id,
      title: `${row.identifier} · ${row.title}`,
      contentText: `Issue ${row.identifier}: ${row.title}. Status: ${row.status}. Priority: ${row.priority}. Description: ${row.description || "None"}`,
      metadata: {
        identifier: row.identifier,
        status: row.status,
        priority: row.priority,
        teamKey: row.teamKey,
      },
    })),
    ...docRows.map((doc) => {
      const plain = extractTiptapPlainText(doc.content);
      return {
        workspaceId,
        sourceType: "DOCUMENT" as const,
        sourceId: doc.id,
        title: doc.title || "Untitled",
        contentText: plain || doc.title || "Empty document",
        metadata: { icon: doc.icon ?? null },
      };
    }),
    ...projectRows.map((proj) => ({
      workspaceId,
      sourceType: "PROJECT" as const,
      sourceId: proj.id,
      title: proj.name,
      contentText: `Project ${proj.name} (${proj.status}). Summary: ${proj.summary || "None"}. Description: ${proj.description || "None"}`,
      metadata: { status: proj.status },
    })),
    ...commentRows.map((cmt) => ({
      workspaceId,
      sourceType: "COMMENT" as const,
      sourceId: cmt.id,
      title: `Comment on ${cmt.identifier}`,
      contentText: cmt.body,
      metadata: {
        issueId: cmt.issueId,
        identifier: cmt.identifier,
        teamKey: cmt.teamKey,
      },
    })),
  ];

  // Prune stale embeddings whose source records no longer exist in the workspace
  const existingRows = await db
    .select({
      id: workspaceEmbeddings.id,
      sourceType: workspaceEmbeddings.sourceType,
      sourceId: workspaceEmbeddings.sourceId,
    })
    .from(workspaceEmbeddings)
    .where(eq(workspaceEmbeddings.workspaceId, workspaceId));

  const liveKeys = new Set(items.map((item) => `${item.sourceType}:${item.sourceId}`));
  const staleIds = existingRows
    .filter((r) => !liveKeys.has(`${r.sourceType}:${r.sourceId}`))
    .map((r) => r.id);

  if (staleIds.length > 0) {
    await db
      .delete(workspaceEmbeddings)
      .where(inArray(workspaceEmbeddings.id, staleIds));
  }

  // Upsert in bounded concurrent batches for speed without flooding Gemini rate limits
  const BATCH_SIZE = 5;
  let indexedCount = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map((item) => upsertWorkspaceEmbedding(item))
    );
    indexedCount += results.filter(Boolean).length;
  }

  return { indexedCount };
}

export interface RetrievedMatch {
  sourceType: string;
  sourceId: string;
  title: string;
  contentText: string;
  metadata: Record<string, unknown> | null;
  similarity: number;
}

export async function semanticSearchWorkspace(
  workspaceId: string,
  query: string,
  limit = 8
): Promise<RetrievedMatch[]> {
  const queryVec = await embedText(query, "RETRIEVAL_QUERY");
  if (!queryVec) return [];

  const vecLiteral = `[${queryVec.join(",")}]`;
  const similarityExpr = sql<number>`1 - (${workspaceEmbeddings.embedding} <=> ${vecLiteral}::vector)`;

  const rows = await db
    .select({
      sourceType: workspaceEmbeddings.sourceType,
      sourceId: workspaceEmbeddings.sourceId,
      title: workspaceEmbeddings.title,
      contentText: workspaceEmbeddings.contentText,
      metadata: workspaceEmbeddings.metadata,
      similarity: similarityExpr,
    })
    .from(workspaceEmbeddings)
    .where(eq(workspaceEmbeddings.workspaceId, workspaceId))
    .orderBy(sql`${workspaceEmbeddings.embedding} <=> ${vecLiteral}::vector`)
    .limit(limit);

  return rows.map((r) => ({
    sourceType: r.sourceType,
    sourceId: r.sourceId,
    title: r.title,
    contentText: r.contentText,
    metadata: (r.metadata as Record<string, unknown> | null) ?? null,
    similarity: Number(r.similarity ?? 0),
  }));
}
