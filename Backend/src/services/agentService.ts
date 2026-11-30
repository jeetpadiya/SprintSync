import { Content, FunctionDeclaration, Part, Type } from "@google/genai";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db/db.js";
import {
  cycles,
  documents,
  issues,
  projects,
  teams,
  workspaceEmbeddings,
  workspaces,
} from "../db/schema.js";
import { WorkspaceRole } from "../utils/rbac.js";
import { recordIssueActivities } from "../controllers/commentController.js";
import { emitWorkspaceEvent } from "../socket.js";
import {
  extractTiptapPlainText,
  getGeminiClient,
  indexIssueById,
  indexProjectById,
  reindexWorkspaceEmbeddings,
  semanticSearchWorkspace,
} from "./ragService.js";

const CHAT_MODELS = [
  process.env.GEMINI_MODEL?.trim(),
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
].filter((m): m is string => Boolean(m));

export interface AgentCitation {
  sourceType: "ISSUE" | "DOCUMENT" | "PROJECT" | "COMMENT";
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
  sourceType: "ISSUE" | "DOCUMENT" | "PROJECT";
  sourceId: string;
}

export interface AgentChatInput {
  workspaceId: string;
  userId: string;
  workspaceRole: WorkspaceRole;
  message: string;
  history?: { role: "user" | "assistant"; content: string }[];
  attachments?: AgentContextAttachment[];
  sourceSocketId?: string;
}

export interface AgentChatOutput {
  reply: string;
  modelUsed: string;
  citations: AgentCitation[];
  actions: AgentActionPerformed[];
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_issues",
    description:
      "Search and filter live issues in the active SprintSync workspace by status, priority, team key, or keyword.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Optional title/identifier keyword to search.",
        },
        status: {
          type: Type.STRING,
          description:
            "Optional status filter: BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELED.",
        },
        priority: {
          type: Type.STRING,
          description:
            "Optional priority filter: NO_PRIORITY, LOW, MEDIUM, HIGH, URGENT.",
        },
        teamKey: {
          type: Type.STRING,
          description: "Optional uppercase team key such as ENG or DES.",
        },
      },
    },
  },
  {
    name: "get_projects",
    description: "List projects in the active workspace with statuses and summaries.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "get_cycles",
    description: "List sprint cycles in the active workspace with progress snapshots.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "search_documents",
    description: "Search workspace documents and read their content excerpts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Optional document title keyword.",
        },
      },
    },
  },
  {
    name: "create_issue",
    description:
      "Create a new issue in the active workspace when the user explicitly asks to create an issue or task.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "Short, actionable issue title.",
        },
        description: {
          type: Type.STRING,
          description: "Optional issue description / acceptance criteria.",
        },
        teamKey: {
          type: Type.STRING,
          description: "Target team key (e.g. ENG). Defaults to first team if omitted.",
        },
        status: {
          type: Type.STRING,
          description: "BACKLOG, TODO, IN_PROGRESS, or IN_REVIEW. Defaults to TODO.",
        },
        priority: {
          type: Type.STRING,
          description: "NO_PRIORITY, LOW, MEDIUM, HIGH, URGENT. Defaults to NO_PRIORITY.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "create_project",
    description:
      "Create a new project in the active workspace when the user explicitly asks to create or set up a project.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: "Project name.",
        },
        summary: {
          type: Type.STRING,
          description: "Short one-sentence project summary.",
        },
        description: {
          type: Type.STRING,
          description: "Optional detailed scope/milestones description.",
        },
        status: {
          type: Type.STRING,
          description: "PLANNED, IN_PROGRESS, or PAUSED. Defaults to PLANNED.",
        },
      },
      required: ["name"],
    },
  },
];

function buildCitationFromMatch(match: {
  sourceType: string;
  sourceId: string;
  title: string;
  metadata: Record<string, unknown> | null;
}): AgentCitation {
  const meta = match.metadata ?? {};
  if (match.sourceType === "ISSUE") {
    const teamKey = typeof meta.teamKey === "string" ? meta.teamKey : "ENG";
    return {
      sourceType: "ISSUE",
      sourceId: match.sourceId,
      title: match.title,
      subtitle: typeof meta.status === "string" ? meta.status : undefined,
      href: `/team/${teamKey}/issues?issue=${match.sourceId}`,
    };
  }
  if (match.sourceType === "COMMENT") {
    const teamKey = typeof meta.teamKey === "string" ? meta.teamKey : "ENG";
    const issueId =
      typeof meta.issueId === "string" ? meta.issueId : match.sourceId;
    return {
      sourceType: "COMMENT",
      sourceId: match.sourceId,
      title: match.title,
      href: `/team/${teamKey}/issues?issue=${issueId}`,
    };
  }
  if (match.sourceType === "PROJECT") {
    return {
      sourceType: "PROJECT",
      sourceId: match.sourceId,
      title: match.title,
      subtitle: typeof meta.status === "string" ? meta.status : undefined,
      href: `/projects/${match.sourceId}`,
    };
  }
  return {
    sourceType: "DOCUMENT",
    sourceId: match.sourceId,
    title: match.title,
    href: `/documents?doc=${match.sourceId}`,
  };
}

function addCitation(list: AgentCitation[], item: AgentCitation): void {
  if (!list.some((c) => c.sourceType === item.sourceType && c.sourceId === item.sourceId)) {
    list.push(item);
  }
}

async function resolveExplicitAttachments(
  workspaceId: string,
  attachments: AgentContextAttachment[]
): Promise<{ text: string; citations: AgentCitation[] }> {
  if (attachments.length === 0) return { text: "", citations: [] };

  const blocks: string[] = [];
  const citations: AgentCitation[] = [];

  for (const att of attachments.slice(0, 5)) {
    if (att.sourceType === "ISSUE") {
      const [row] = await db
        .select({
          id: issues.id,
          identifier: issues.identifier,
          title: issues.title,
          status: issues.status,
          priority: issues.priority,
          description: issues.description,
          teamKey: teams.key,
        })
        .from(issues)
        .innerJoin(teams, eq(teams.id, issues.teamId))
        .where(and(eq(issues.id, att.sourceId), eq(issues.workspaceId, workspaceId)))
        .limit(1);
      if (row) {
        blocks.push(
          `[Attached Issue ${row.identifier}] Title: ${row.title} | Status: ${row.status} | Priority: ${row.priority}\nDescription: ${row.description || "None"}`
        );
        addCitation(citations, {
          sourceType: "ISSUE",
          sourceId: row.id,
          title: `${row.identifier} · ${row.title}`,
          subtitle: row.status,
          href: `/team/${row.teamKey}/issues?issue=${row.id}`,
        });
      }
    } else if (att.sourceType === "DOCUMENT") {
      const [doc] = await db
        .select()
        .from(documents)
        .where(
          and(eq(documents.id, att.sourceId), eq(documents.workspaceId, workspaceId))
        )
        .limit(1);
      if (doc) {
        const plain = extractTiptapPlainText(doc.content);
        blocks.push(
          `[Attached Document "${doc.title}"]\n${plain.slice(0, 2000) || "Empty document"}`
        );
        addCitation(citations, {
          sourceType: "DOCUMENT",
          sourceId: doc.id,
          title: doc.title,
          href: `/documents?doc=${doc.id}`,
        });
      }
    } else if (att.sourceType === "PROJECT") {
      const [proj] = await db
        .select()
        .from(projects)
        .where(
          and(eq(projects.id, att.sourceId), eq(projects.workspaceId, workspaceId))
        )
        .limit(1);
      if (proj) {
        blocks.push(
          `[Attached Project "${proj.name}"] Status: ${proj.status} | Summary: ${proj.summary || "None"}\nDescription: ${proj.description || "None"}`
        );
        addCitation(citations, {
          sourceType: "PROJECT",
          sourceId: proj.id,
          title: proj.name,
          subtitle: proj.status,
          href: `/projects/${proj.id}`,
        });
      }
    }
  }

  return { text: blocks.join("\n\n"), citations };
}

async function generateWithFallback(
  contents: Content[],
  systemInstruction: string,
  includeTools = true
) {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured in Backend/.env");
  }

  let lastError: unknown = null;
  for (const model of CHAT_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          ...(includeTools
            ? { tools: [{ functionDeclarations: TOOL_DECLARATIONS }] }
            : {}),
          temperature: 0.3,
          abortSignal: AbortSignal.timeout(20_000),
        },
      });
      return { response, model };
    } catch (err: any) {
      lastError = err;
      const status = err?.status;
      const isTimeout =
        err?.name === "TimeoutError" || err?.name === "AbortError";
      // Retry on transient overload / rate-limit / unavailable / timeout errors
      if (status === 503 || status === 429 || status === 404 || isTimeout) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("All Gemini models are currently unavailable");
}

/**
 * Runs Hybrid RAG (pgvector semantic search + Gemini function calling) scoped to one workspace.
 */
export async function runAgentChat(
  input: AgentChatInput
): Promise<AgentChatOutput> {
  const { workspaceId, userId, workspaceRole, message, history = [], attachments = [] } = input;

  // Ensure workspace has an index on first chat if items exist
  const [embCountRow] = await db
    .select({ count: sql<number>`count(${workspaceEmbeddings.id})::int` })
    .from(workspaceEmbeddings)
    .where(eq(workspaceEmbeddings.workspaceId, workspaceId));

  if (Number(embCountRow?.count ?? 0) === 0) {
    await reindexWorkspaceEmbeddings(workspaceId).catch(() => ({ indexedCount: 0 }));
  }

  const [[wsRow], teamRows, ragMatches, attached] = await Promise.all([
    db
      .select({ name: workspaces.name, slug: workspaces.slug })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1),
    db
      .select({ id: teams.id, name: teams.name, key: teams.key })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId)),
    semanticSearchWorkspace(workspaceId, message, 6),
    resolveExplicitAttachments(workspaceId, attachments),
  ]);

  const citations: AgentCitation[] = [...attached.citations];
  const actions: AgentActionPerformed[] = [];

  for (const match of ragMatches) {
    if (match.similarity >= 0.35) {
      addCitation(citations, buildCitationFromMatch(match));
    }
  }

  const ragContextText =
    ragMatches.length > 0
      ? ragMatches
          .map(
            (m, i) =>
              `[${i + 1}] (${m.sourceType}, sim=${m.similarity.toFixed(2)}) ${m.title}\n${m.contentText.slice(0, 600)}`
          )
          .join("\n\n")
      : "No vector matches yet.";

  const systemInstruction = [
    `You are SprintSync Agent, the AI workspace assistant for "${wsRow?.name || "this workspace"}".`,
    `Caller workspace RBAC role: ${workspaceRole}. Teams in workspace: ${teamRows.map((t) => `${t.name} (${t.key})`).join(", ") || "None"}.`,
    `Use the retrieved RAG context AND the available tools to answer accurately and concisely.`,
    `Always cite exact issue identifiers (e.g., ENG-12), document titles, and project names when referencing workspace data. Never invent issues or metrics.`,
    `Only call create_issue or create_project when the user explicitly asks to create them.`,
    attached.text ? `\nExplicitly attached context:\n${attached.text}` : "",
    `\nSemantic RAG Context:\n${ragContextText}`,
  ]
    .filter(Boolean)
    .join("\n");

  const contents: Content[] = [
    ...history.slice(-8).map((h) => ({
      role: h.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [{ text: h.content }],
    })),
    {
      role: "user",
      parts: [{ text: message }],
    },
  ];

  let modelUsed = CHAT_MODELS[0] || "gemini-3.8-flash";

  for (let round = 0; round < 4; round += 1) {
    const result = await generateWithFallback(contents, systemInstruction);
    modelUsed = result.model;
    const { response } = result;

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      const replyText =
        response.text?.trim() ||
        "I checked your workspace, but did not receive a text response.";
      return {
        reply: replyText,
        modelUsed,
        citations: citations.slice(0, 8),
        actions,
      };
    }

    const modelParts = response.candidates?.[0]?.content?.parts ?? [];
    contents.push({
      role: "model",
      parts: modelParts,
    });

    const responseParts: Part[] = [];

    for (const call of functionCalls) {
      const fnName = call.name ?? "";
      const args = (call.args as Record<string, any>) ?? {};
      let toolResult: unknown = { error: "Unknown tool" };

      try {
        if (fnName === "search_issues") {
          const conditions = [eq(issues.workspaceId, workspaceId)];
          if (typeof args.status === "string" && args.status) {
            conditions.push(eq(issues.status, args.status.toUpperCase()));
          }
          if (typeof args.priority === "string" && args.priority) {
            conditions.push(eq(issues.priority, args.priority.toUpperCase()));
          }
          if (typeof args.teamKey === "string" && args.teamKey) {
            const matchedTeam = teamRows.find(
              (t) => t.key.toUpperCase() === args.teamKey.toUpperCase()
            );
            if (matchedTeam) conditions.push(eq(issues.teamId, matchedTeam.id));
          }
          if (typeof args.query === "string" && args.query.trim()) {
            const q = `%${args.query.trim()}%`;
            conditions.push(
              or(ilike(issues.title, q), ilike(issues.identifier, q))!
            );
          }

          const found = await db
            .select({
              id: issues.id,
              identifier: issues.identifier,
              title: issues.title,
              status: issues.status,
              priority: issues.priority,
              description: issues.description,
              teamKey: teams.key,
            })
            .from(issues)
            .innerJoin(teams, eq(teams.id, issues.teamId))
            .where(and(...conditions))
            .orderBy(desc(issues.updatedAt))
            .limit(15);

          for (const iss of found.slice(0, 5)) {
            addCitation(citations, {
              sourceType: "ISSUE",
              sourceId: iss.id,
              title: `${iss.identifier} · ${iss.title}`,
              subtitle: iss.status,
              href: `/team/${iss.teamKey}/issues?issue=${iss.id}`,
            });
          }
          toolResult = { count: found.length, issues: found };
        } else if (fnName === "get_projects") {
          const found = await db
            .select({
              id: projects.id,
              name: projects.name,
              status: projects.status,
              summary: projects.summary,
              targetDate: projects.targetDate,
            })
            .from(projects)
            .where(eq(projects.workspaceId, workspaceId))
            .orderBy(desc(projects.updatedAt))
            .limit(20);

          for (const p of found.slice(0, 4)) {
            addCitation(citations, {
              sourceType: "PROJECT",
              sourceId: p.id,
              title: p.name,
              subtitle: p.status,
              href: `/projects/${p.id}`,
            });
          }
          toolResult = { count: found.length, projects: found };
        } else if (fnName === "get_cycles") {
          const found = await db
            .select({
              id: cycles.id,
              number: cycles.number,
              name: cycles.name,
              status: cycles.status,
              startsAt: cycles.startsAt,
              endsAt: cycles.endsAt,
              totalIssuesCount: cycles.totalIssuesCount,
              completedIssuesCount: cycles.completedIssuesCount,
              totalPoints: cycles.totalPoints,
              completedPoints: cycles.completedPoints,
              teamKey: teams.key,
            })
            .from(cycles)
            .innerJoin(teams, eq(teams.id, cycles.teamId))
            .where(eq(cycles.workspaceId, workspaceId))
            .orderBy(desc(cycles.number))
            .limit(12);

          toolResult = { count: found.length, cycles: found };
        } else if (fnName === "search_documents") {
          const conditions = [eq(documents.workspaceId, workspaceId)];
          if (typeof args.query === "string" && args.query.trim()) {
            conditions.push(ilike(documents.title, `%${args.query.trim()}%`));
          }

          const found = await db
            .select()
            .from(documents)
            .where(and(...conditions))
            .orderBy(desc(documents.updatedAt))
            .limit(10);

          const formatted = found.map((d) => {
            addCitation(citations, {
              sourceType: "DOCUMENT",
              sourceId: d.id,
              title: d.title,
              href: `/documents?doc=${d.id}`,
            });
            return {
              id: d.id,
              title: d.title,
              excerpt: extractTiptapPlainText(d.content).slice(0, 800),
            };
          });
          toolResult = { count: formatted.length, documents: formatted };
        } else if (fnName === "create_issue") {
          if (workspaceRole === "GUEST") {
            toolResult = {
              error: "Forbidden: Guest users cannot create issues in this workspace.",
            };
          } else {
            const targetTeam =
              (typeof args.teamKey === "string" &&
                teamRows.find(
                  (t) => t.key.toUpperCase() === args.teamKey.toUpperCase()
                )) ||
              teamRows[0];

            if (!targetTeam) {
              toolResult = { error: "No team exists in this workspace yet." };
            } else {
              const title = String(args.title || "").trim().slice(0, 255);
              if (!title) {
                toolResult = { error: "Issue title cannot be empty." };
              } else {
                const allowedStatuses = [
                  "BACKLOG",
                  "TODO",
                  "IN_PROGRESS",
                  "IN_REVIEW",
                ];
                const allowedPriorities = [
                  "NO_PRIORITY",
                  "LOW",
                  "MEDIUM",
                  "HIGH",
                  "URGENT",
                ];
                const status = allowedStatuses.includes(
                  String(args.status || "").toUpperCase()
                )
                  ? String(args.status).toUpperCase()
                  : "TODO";
                const priority = allowedPriorities.includes(
                  String(args.priority || "").toUpperCase()
                )
                  ? String(args.priority).toUpperCase()
                  : "NO_PRIORITY";

                const [updatedTeam] = await db
                  .update(teams)
                  .set({
                    issueCounter: sql`${teams.issueCounter} + 1`,
                    updatedAt: new Date(),
                  })
                  .where(eq(teams.id, targetTeam.id))
                  .returning({
                    id: teams.id,
                    key: teams.key,
                    issueCounter: teams.issueCounter,
                  });

                const issueNumber = updatedTeam?.issueCounter ?? 1;
                const identifier = `${targetTeam.key}-${issueNumber}`;

                const [createdIssue] = await db
                  .insert(issues)
                  .values({
                    workspaceId,
                    teamId: targetTeam.id,
                    number: issueNumber,
                    identifier,
                    title,
                    description:
                      typeof args.description === "string"
                        ? args.description.trim()
                        : null,
                    status,
                    priority,
                    sortOrder: issueNumber * 1000,
                    creatorId: userId,
                  })
                  .returning();

                if (createdIssue) {
                  await recordIssueActivities([
                    {
                      issueId: createdIssue.id,
                      actorId: userId,
                      type: "CREATED",
                      metadata: { identifier, via: "AGENT" },
                    },
                  ]);

                  void indexIssueById(createdIssue.id).catch((err) => {
                    console.error("Agent background issue indexing error:", err);
                  });

                  emitWorkspaceEvent(workspaceId, "issue:created", {
                    workspaceId,
                    teamId: targetTeam.id,
                    issue: createdIssue,
                    actorId: userId,
                    sourceSocketId: input.sourceSocketId,
                  });

                  const href = `/team/${targetTeam.key}/issues?issue=${createdIssue.id}`;
                  actions.push({
                    type: "ISSUE_CREATED",
                    id: createdIssue.id,
                    title: `${identifier} · ${createdIssue.title}`,
                    subtitle: status,
                    href,
                  });
                  addCitation(citations, {
                    sourceType: "ISSUE",
                    sourceId: createdIssue.id,
                    title: `${identifier} · ${createdIssue.title}`,
                    subtitle: status,
                    href,
                  });

                  toolResult = {
                    created: true,
                    issue: {
                      id: createdIssue.id,
                      identifier,
                      title: createdIssue.title,
                      status,
                      priority,
                    },
                  };
                }
              }
            }
          }
        } else if (fnName === "create_project") {
          if (workspaceRole === "GUEST") {
            toolResult = {
              error:
                "Forbidden: Guest users cannot create projects in this workspace.",
            };
          } else {
            const name = String(args.name || "").trim().slice(0, 255);
            if (!name) {
              toolResult = { error: "Project name cannot be empty." };
            } else {
              const allowedStatuses = ["PLANNED", "IN_PROGRESS", "PAUSED"];
              const status = allowedStatuses.includes(
                String(args.status || "").toUpperCase()
              )
                ? String(args.status).toUpperCase()
                : "PLANNED";

              const [createdProj] = await db
                .insert(projects)
                .values({
                  workspaceId,
                  name,
                  summary:
                    typeof args.summary === "string"
                      ? args.summary.trim().slice(0, 500)
                      : null,
                  description:
                    typeof args.description === "string"
                      ? args.description.trim()
                      : null,
                  status,
                  creatorId: userId,
                })
                .returning();

              if (createdProj) {
                void indexProjectById(createdProj.id).catch((err) => {
                  console.error("Agent background project indexing error:", err);
                });

                const href = `/projects/${createdProj.id}`;
                actions.push({
                  type: "PROJECT_CREATED",
                  id: createdProj.id,
                  title: createdProj.name,
                  subtitle: status,
                  href,
                });
                addCitation(citations, {
                  sourceType: "PROJECT",
                  sourceId: createdProj.id,
                  title: createdProj.name,
                  subtitle: status,
                  href,
                });

                toolResult = {
                  created: true,
                  project: {
                    id: createdProj.id,
                    name: createdProj.name,
                    status,
                  },
                };
              }
            }
          }
        }
      } catch (toolError: any) {
        toolResult = {
          error: toolError?.message || "Failed to execute workspace tool",
        };
      }

      responseParts.push({
        functionResponse: {
          name: fnName,
          response: { output: toolResult },
        },
      });
    }

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  // Final no-tools synthesis pass if tool rounds hit the 4-turn limit
  const finalTurn = await generateWithFallback(contents, systemInstruction, false);
  modelUsed = finalTurn.model;

  return {
    reply:
      finalTurn.response.text?.trim() ||
      "I completed inspecting the workspace data. Let me know if you'd like me to refine or create anything specific.",
    modelUsed,
    citations: citations.slice(0, 8),
    actions,
  };
}
