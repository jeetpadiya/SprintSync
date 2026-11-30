export type IssueStatus =
  | "BACKLOG"
  | "TODO"
  | "IN_PROGRESS"
  | "IN_REVIEW"
  | "DONE"
  | "CANCELED";

export type IssuePriority =
  | "NO_PRIORITY"
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "URGENT";

export type IssueRelationType =
  | "BLOCKS"
  | "BLOCKED_BY"
  | "DUPLICATE"
  | "RELATED";

export interface IssueReference {
  id: string;
  identifier: string;
  title: string;
  status: IssueStatus;
  priority: IssuePriority;
}

export interface IssueRelation {
  id: string;
  type: IssueRelationType;
  issue: IssueReference;
}

export type WorkspaceRole = "ADMIN" | "MEMBER" | "GUEST";

export interface Team {
  id: string;
  workspaceId: string;
  name: string;
  key: string;
  issueCounter: number;
  memberCount?: number;
  currentUserRole?: TeamMemberRole | null;
  createdAt?: string;
  updatedAt?: string;
}

export type TeamMemberRole = "LEAD" | "MEMBER";

export interface TeamMember {
  id: string;
  userId: string;
  teamId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: TeamMemberRole;
  joinedAt: string;
}

export interface Label {
  id: string;
  workspaceId?: string;
  name: string;
  color: string;
}

export interface IssueAssignee {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

export interface WorkspaceMember {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
}

export interface Issue {
  id: string;
  number: number;
  identifier: string; // e.g. "ENG-101"
  title: string;
  description?: string | null;
  status: IssueStatus;
  priority: IssuePriority;
  estimate?: number | null;
  sortOrder: number;
  teamId: string;
  team?: {
    id: string;
    name?: string;
    key: string;
  };
  assigneeId?: string | null;
  assignee?: IssueAssignee | null;
  creatorId?: string | null;
  labels?: Label[];
  projectId?: string | null;
  cycleId?: string | null;
  parentId?: string | null;
  parent?: IssueReference | null;
  subIssues?: IssueReference[];
  relations?: IssueRelation[];
  pullRequests?: IssuePullRequest[];
  dueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateIssueInput {
  teamId: string;
  workspaceId?: string;
  title: string;
  description?: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  estimate?: number | null;
  assigneeId?: string | null;
  projectId?: string | null;
  cycleId?: string | null;
  parentId?: string | null;
  dueDate?: string | null;
  labelIds?: string[];
}

export interface UpdateIssueInput {
  title?: string;
  description?: string | null;
  status?: IssueStatus;
  priority?: IssuePriority;
  estimate?: number | null;
  sortOrder?: number;
  assigneeId?: string | null;
  projectId?: string | null;
  cycleId?: string | null;
  parentId?: string | null;
  dueDate?: string | null;
  labelIds?: string[];
}

export interface IssueComment {
  id: string;
  issueId: string;
  body: string;
  authorId?: string | null;
  author: IssueAssignee | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueActivity {
  id: string;
  issueId: string;
  type: string;
  metadata: Record<string, unknown> | null;
  actorId?: string | null;
  actor: IssueAssignee | null;
  createdAt: string;
}

export type PullRequestState = "OPEN" | "DRAFT" | "MERGED" | "CLOSED";

export interface IssuePullRequest {
  id: string;
  repoFullName: string;
  prNumber: number;
  title: string;
  url: string;
  branchName?: string | null;
  state: PullRequestState;
  authorLogin?: string | null;
  authorAvatarUrl?: string | null;
  updatedAt: string;
}

export interface GithubConnection {
  id: string;
  workspaceId: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  createdAt: string;
  updatedAt: string;
}

export interface GithubRepository {
  id: string;
  workspaceId: string;
  githubRepoId: string;
  fullName: string;
  name: string;
  isPrivate: boolean;
  defaultBranch: string;
  teamId?: string | null;
  syncEnabled: boolean;
}

export interface WorkspacePullRequest extends IssuePullRequest {
  issueId: string;
  issueIdentifier: string;
  issueTitle: string;
  issueStatus: IssueStatus;
}

export type NotificationType =
  | "ISSUE_ASSIGNED"
  | "ISSUE_STATUS_CHANGED"
  | "ISSUE_COMMENT"
  | "ISSUE_MENTIONED"
  | "PR_LINKED"
  | "PR_MERGED";

export interface AppNotification {
  id: string;
  workspaceId: string;
  recipientId: string;
  actorId?: string | null;
  issueId?: string | null;
  type: NotificationType | string;
  title: string;
  body?: string | null;
  metadata: Record<string, unknown> | null;
  isRead: boolean;
  isArchived: boolean;
  readAt?: string | null;
  createdAt: string;
  actor: IssueAssignee | null;
  issue: IssueReference | null;
}
