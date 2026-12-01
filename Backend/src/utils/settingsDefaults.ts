import {
  UserPreferencesConfig,
  WorkspaceSettingsConfig,
} from "../db/schema.js";

export interface NormalizedUserPreferences {
  defaultIssueViewMode: "list" | "board";
  notifications: {
    assignments: boolean;
    mentions: boolean;
    statusChanges: boolean;
    comments: boolean;
  };
}

export interface NormalizedWorkspaceSettings {
  issueDefaults: {
    defaultStatus:
      | "BACKLOG"
      | "TODO"
      | "IN_PROGRESS"
      | "IN_REVIEW"
      | "DONE"
      | "CANCELED";
    autoAssignCreator: boolean;
  };
  projectDefaults: {
    requireLead: boolean;
    autoCalculateProgress: boolean;
    weeklyHealthReminders: boolean;
  };
  features: {
    cycles: boolean;
    triage: boolean;
    subIssuesAndRelations: boolean;
    documents: boolean;
    reviews: boolean;
    agent: boolean;
  };
}

export function normalizeUserPreferences(
  raw?: UserPreferencesConfig | null
): NormalizedUserPreferences {
  return {
    defaultIssueViewMode:
      raw?.defaultIssueViewMode === "board" ? "board" : "list",
    notifications: {
      assignments: raw?.notifications?.assignments ?? true,
      mentions: raw?.notifications?.mentions ?? true,
      statusChanges: raw?.notifications?.statusChanges ?? true,
      comments: raw?.notifications?.comments ?? true,
    },
  };
}

export function normalizeWorkspaceSettings(
  raw?: WorkspaceSettingsConfig | null
): NormalizedWorkspaceSettings {
  return {
    issueDefaults: {
      defaultStatus: raw?.issueDefaults?.defaultStatus ?? "BACKLOG",
      autoAssignCreator: raw?.issueDefaults?.autoAssignCreator ?? false,
    },
    projectDefaults: {
      requireLead: raw?.projectDefaults?.requireLead ?? true,
      autoCalculateProgress:
        raw?.projectDefaults?.autoCalculateProgress ?? true,
      weeklyHealthReminders:
        raw?.projectDefaults?.weeklyHealthReminders ?? false,
    },
    features: {
      cycles: raw?.features?.cycles ?? true,
      triage: raw?.features?.triage ?? false,
      subIssuesAndRelations: raw?.features?.subIssuesAndRelations ?? true,
      documents: raw?.features?.documents ?? true,
      reviews: raw?.features?.reviews ?? true,
      agent: raw?.features?.agent ?? true,
    },
  };
}
