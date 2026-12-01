import { pgTable, uuid, varchar, text, timestamp, boolean, integer, doublePrecision, jsonb, uniqueIndex, vector } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export interface UserPreferencesConfig {
  defaultIssueViewMode?: "list" | "board";
  notifications?: {
    assignments?: boolean;
    mentions?: boolean;
    statusChanges?: boolean;
    comments?: boolean;
  };
}

export interface WorkspaceSettingsConfig {
  issueDefaults?: {
    defaultStatus?: "BACKLOG" | "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "CANCELED";
    autoAssignCreator?: boolean;
  };
  projectDefaults?: {
    requireLead?: boolean;
    autoCalculateProgress?: boolean;
    weeklyHealthReminders?: boolean;
  };
  features?: {
    cycles?: boolean;
    triage?: boolean;
    subIssuesAndRelations?: boolean;
    documents?: boolean;
    reviews?: boolean;
    agent?: boolean;
  };
}

// 1. Users Table
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash"),
  googleId: varchar("google_id", { length: 255 }).unique(),
  authProvider: varchar("auth_provider", { length: 30 }).default("EMAIL").notNull(), // EMAIL | GOOGLE
  role: varchar("role", { length: 50 }).default("MEMBER").notNull(), // ADMIN, MEMBER, GUEST
  title: varchar("title", { length: 100 }), // Job title, e.g. "Software Engineer"
  avatarUrl: text("avatar_url"),
  preferences: jsonb("preferences")
    .$type<UserPreferencesConfig>()
    .default({})
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 2. Refresh Tokens Table (Dual-token rotation & reuse detection)
export const refreshTokens = pgTable("refresh_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(), // SHA-256 hash
  familyId: uuid("family_id").notNull(), // Tracks token family for reuse detection
  userAgent: text("user_agent"),
  revoked: boolean("revoked").default(false).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 3. Workspaces Table
export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  region: varchar("region", { length: 50 }).default("europe").notNull(), // europe, asia
  logoUrl: text("logo_url"),
  settings: jsonb("settings")
    .$type<WorkspaceSettingsConfig>()
    .default({})
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 4. Workspace Members Table
export const workspaceMembers = pgTable("workspace_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  role: varchar("role", { length: 50 }).default("ADMIN").notNull(), // ADMIN, MEMBER, GUEST
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
});

// 5. Workspace Invitations Table
export const workspaceInvitations = pgTable("workspace_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  role: varchar("role", { length: 50 }).default("MEMBER").notNull(),
  invitedBy: uuid("invited_by")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 6. Teams Table (e.g. Engineering -> key: "ENG")
export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  key: varchar("key", { length: 10 }).notNull(), // e.g. "ENG"
  issueCounter: integer("issue_counter").default(0).notNull(), // Atomically incremented for issue numbers
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 6b. Team Members Table (Membership & role per team)
export const teamMembers = pgTable(
  "team_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .references(() => teams.id, { onDelete: "cascade" })
      .notNull(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    role: varchar("role", { length: 50 }).default("MEMBER").notNull(), // LEAD, MEMBER
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("team_members_team_user_idx").on(table.teamId, table.userId)]
);

// 7. Projects Table (Cross-cutting initiatives & roadmaps)
export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
  name: varchar("name", { length: 255 }).notNull(),
  summary: varchar("summary", { length: 500 }),
  description: text("description"),
  status: varchar("status", { length: 50 }).default("PLANNED").notNull(), // PLANNED, IN_PROGRESS, PAUSED, COMPLETED, CANCELED
  leadId: uuid("lead_id").references(() => users.id, { onDelete: "set null" }),
  startDate: timestamp("start_date"),
  targetDate: timestamp("target_date"),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 7b. Cycles Table (2-week Sprint Engine + Historical Velocity Snapshots)
export const cycles = pgTable("cycles", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  teamId: uuid("team_id")
    .references(() => teams.id, { onDelete: "cascade" })
    .notNull(),
  number: integer("number").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  status: varchar("status", { length: 30 }).default("ACTIVE").notNull(), // UPCOMING, ACTIVE, COMPLETED
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at").notNull(),
  completedPoints: integer("completed_points").default(0).notNull(),
  totalPoints: integer("total_points").default(0).notNull(),
  completedIssuesCount: integer("completed_issues_count").default(0).notNull(),
  totalIssuesCount: integer("total_issues_count").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 8. Labels Table
export const labels = pgTable("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  name: varchar("name", { length: 50 }).notNull(),
  color: varchar("color", { length: 30 }).default("#8a8f98").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 8. Issues Table
export const issues = pgTable("issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  teamId: uuid("teamId")
    .references(() => teams.id, { onDelete: "cascade" })
    .notNull(),
  number: integer("number").notNull(), // e.g. 101
  identifier: varchar("identifier", { length: 50 }).notNull(), // e.g. "ENG-101"
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 50 }).default("TODO").notNull(), // BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELED
  priority: varchar("priority", { length: 50 }).default("NO_PRIORITY").notNull(), // NO_PRIORITY, LOW, MEDIUM, HIGH, URGENT
  estimate: integer("estimate"), // 1, 2, 3, 5, 8 (Fibonacci)
  sortOrder: doublePrecision("sort_order").default(0).notNull(),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  cycleId: uuid("cycle_id").references(() => cycles.id, { onDelete: "set null" }),
  parentId: uuid("parent_id"), // Parent issue if sub-issue
  dueDate: timestamp("due_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 9. Issue Labels Mapping Table
export const issueLabels = pgTable("issue_labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .references(() => issues.id, { onDelete: "cascade" })
    .notNull(),
  labelId: uuid("label_id")
    .references(() => labels.id, { onDelete: "cascade" })
    .notNull(),
});

// 10. Issue Relations Table (blocks, blocked_by, duplicate, related)
export const issueRelations = pgTable("issue_relations", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceIssueId: uuid("source_issue_id")
    .references(() => issues.id, { onDelete: "cascade" })
    .notNull(),
  targetIssueId: uuid("target_issue_id")
    .references(() => issues.id, { onDelete: "cascade" })
    .notNull(),
  type: varchar("type", { length: 30 }).notNull(), // BLOCKS, BLOCKED_BY, DUPLICATE, RELATED
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 11. Documents Table (Linear-style collaborative specs & notes with Tiptap JSON tree)
export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
  title: varchar("title", { length: 255 }).default("Untitled").notNull(),
  icon: varchar("icon", { length: 30 }),
  content: jsonb("content"), // Tiptap JSON document tree
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 12. Issue Comments Table (Discussion threads inside Issue Inspector)
export const issueComments = pgTable("issue_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .references(() => issues.id, { onDelete: "cascade" })
    .notNull(),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 13. Issue Activity Log Table (Field changes, assignments, relations)
export const issueActivities = pgTable("issue_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .references(() => issues.id, { onDelete: "cascade" })
    .notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  type: varchar("type", { length: 50 }).notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 14. GitHub App Workspace Connections
export const githubConnections = pgTable(
  "github_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .references(() => workspaces.id, { onDelete: "cascade" })
      .notNull(),
    installationId: varchar("installation_id", { length: 64 }).notNull(),
    accountLogin: varchar("account_login", { length: 255 }).notNull(),
    accountType: varchar("account_type", { length: 50 }).default("User").notNull(),
    connectedBy: uuid("connected_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("github_connections_workspace_idx").on(table.workspaceId)]
);

// 15. GitHub Repositories linked to a workspace connection
export const githubRepositories = pgTable(
  "github_repositories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .references(() => workspaces.id, { onDelete: "cascade" })
      .notNull(),
    connectionId: uuid("connection_id")
      .references(() => githubConnections.id, { onDelete: "cascade" })
      .notNull(),
    githubRepoId: varchar("github_repo_id", { length: 64 }).notNull(),
    fullName: varchar("full_name", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    isPrivate: boolean("is_private").default(false).notNull(),
    defaultBranch: varchar("default_branch", { length: 120 }).default("main").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    syncEnabled: boolean("sync_enabled").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("github_repos_workspace_repo_idx").on(
      table.workspaceId,
      table.githubRepoId
    ),
  ]
);

// 16. Issue <-> GitHub Pull Requests Links
export const issuePullRequests = pgTable(
  "issue_pull_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .references(() => workspaces.id, { onDelete: "cascade" })
      .notNull(),
    issueId: uuid("issue_id")
      .references(() => issues.id, { onDelete: "cascade" })
      .notNull(),
    repoFullName: varchar("repo_full_name", { length: 255 }).notNull(),
    prNumber: integer("pr_number").notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    url: text("url").notNull(),
    branchName: varchar("branch_name", { length: 255 }),
    state: varchar("state", { length: 30 }).default("OPEN").notNull(), // OPEN, DRAFT, MERGED, CLOSED
    authorLogin: varchar("author_login", { length: 255 }),
    authorAvatarUrl: text("author_avatar_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("issue_prs_issue_repo_num_idx").on(
      table.issueId,
      table.repoFullName,
      table.prNumber
    ),
  ]
);

// 17. Notifications Table (Inbox activity & mention feed per user)
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  recipientId: uuid("recipient_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  issueId: uuid("issue_id").references(() => issues.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  body: text("body"),
  metadata: jsonb("metadata"),
  isRead: boolean("is_read").default(false).notNull(),
  isArchived: boolean("is_archived").default(false).notNull(),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 18. Workspace RAG Vector Embeddings (pgvector 768-dim via gemini-embedding-001)
export const workspaceEmbeddings = pgTable(
  "workspace_embeddings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .references(() => workspaces.id, { onDelete: "cascade" })
      .notNull(),
    sourceType: varchar("source_type", { length: 30 }).notNull(), // ISSUE, DOCUMENT, PROJECT, COMMENT
    sourceId: uuid("source_id").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    contentText: text("content_text").notNull(),
    metadata: jsonb("metadata"),
    embedding: vector("embedding", { dimensions: 768 }).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workspace_embeddings_source_idx").on(
      table.workspaceId,
      table.sourceType,
      table.sourceId
    ),
  ]
);

// 19. Agent Chat Threads
export const agentChats = pgTable("agent_chats", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 20. Agent Chat Messages
export const agentMessages = pgTable("agent_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  chatId: uuid("chat_id")
    .references(() => agentChats.id, { onDelete: "cascade" })
    .notNull(),
  role: varchar("role", { length: 20 }).notNull(), // user, assistant
  content: text("content").notNull(),
  citations: jsonb("citations"),
  actions: jsonb("actions"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 21. Persistent Saved Views
export interface SavedViewFilterConfig {
  statuses?: string[];
  priorities?: string[];
  teamIds?: string[];
  assigneeIds?: string[];
  labelIds?: string[];
  projectIds?: string[];
  unassignedOnly?: boolean;
  searchQuery?: string;
  sortBy?: "updatedAt" | "createdAt" | "priority" | "status";
  sortOrder?: "asc" | "desc";
}

export const savedViews = pgTable("saved_views", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" })
    .notNull(),
  creatorId: uuid("creator_id").references(() => users.id, {
    onDelete: "set null",
  }),
  name: varchar("name", { length: 120 }).notNull(),
  description: text("description"),
  visibility: varchar("visibility", { length: 20 }).default("WORKSPACE").notNull(), // WORKSPACE | PERSONAL
  filters: jsonb("filters").$type<SavedViewFilterConfig>().default({}).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// 22. Email Login & Password Reset OTPs (Hashed 6-digit codes with cooldown & attempt tracking)
export const emailOtps = pgTable("email_otps", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull(),
  purpose: varchar("purpose", { length: 30 }).default("LOGIN_OTP").notNull(), // LOGIN_OTP | PASSWORD_RESET
  codeHash: varchar("code_hash", { length: 64 }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  consumed: boolean("consumed").default(false).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  workspaces: many(workspaceMembers),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, {
    fields: [refreshTokens.userId],
    references: [users.id],
  }),
}));

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
}));

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [workspaceMembers.workspaceId],
    references: [workspaces.id],
  }),
  user: one(users, {
    fields: [workspaceMembers.userId],
    references: [users.id],
  }),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [teams.workspaceId],
    references: [workspaces.id],
  }),
  members: many(teamMembers),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}));

// Inferred TypeScript Types
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type RefreshToken = typeof refreshTokens.$inferSelect;
export type NewRefreshToken = typeof refreshTokens.$inferInsert;
export type Workspace = typeof workspaces.$inferSelect;
export type NewWorkspace = typeof workspaces.$inferInsert;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
export type NewWorkspaceMember = typeof workspaceMembers.$inferInsert;
export type WorkspaceInvitation = typeof workspaceInvitations.$inferSelect;
export type NewWorkspaceInvitation = typeof workspaceInvitations.$inferInsert;
export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;
export type TeamMember = typeof teamMembers.$inferSelect;
export type NewTeamMember = typeof teamMembers.$inferInsert;
export type Label = typeof labels.$inferSelect;
export type NewLabel = typeof labels.$inferInsert;
export type Issue = typeof issues.$inferSelect;
export type NewIssue = typeof issues.$inferInsert;
export type IssueLabel = typeof issueLabels.$inferSelect;
export type NewIssueLabel = typeof issueLabels.$inferInsert;
export type IssueRelation = typeof issueRelations.$inferSelect;
export type NewIssueRelation = typeof issueRelations.$inferInsert;
export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type IssueComment = typeof issueComments.$inferSelect;
export type NewIssueComment = typeof issueComments.$inferInsert;
export type IssueActivity = typeof issueActivities.$inferSelect;
export type NewIssueActivity = typeof issueActivities.$inferInsert;
export type GithubConnection = typeof githubConnections.$inferSelect;
export type NewGithubConnection = typeof githubConnections.$inferInsert;
export type GithubRepository = typeof githubRepositories.$inferSelect;
export type NewGithubRepository = typeof githubRepositories.$inferInsert;
export type IssuePullRequest = typeof issuePullRequests.$inferSelect;
export type NewIssuePullRequest = typeof issuePullRequests.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type WorkspaceEmbedding = typeof workspaceEmbeddings.$inferSelect;
export type NewWorkspaceEmbedding = typeof workspaceEmbeddings.$inferInsert;
export type AgentChat = typeof agentChats.$inferSelect;
export type NewAgentChat = typeof agentChats.$inferInsert;
export type AgentMessage = typeof agentMessages.$inferSelect;
export type NewAgentMessage = typeof agentMessages.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type Cycle = typeof cycles.$inferSelect;
export type NewCycle = typeof cycles.$inferInsert;
export type SavedView = typeof savedViews.$inferSelect;
export type NewSavedView = typeof savedViews.$inferInsert;
export type EmailOtp = typeof emailOtps.$inferSelect;
export type NewEmailOtp = typeof emailOtps.$inferInsert;
