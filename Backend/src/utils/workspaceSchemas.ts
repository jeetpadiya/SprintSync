import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(100, "Workspace name must not exceed 100 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "URL slug must be at least 2 characters")
    .max(50, "URL slug must not exceed 50 characters")
    .regex(/^[a-z0-9-]+$/, "URL slug can only contain lowercase letters, numbers, and hyphens"),
  region: z.enum(["europe", "asia"], {
    message: "Region must be either europe or asia",
  }),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const workspaceRoleEnum = z.enum(["ADMIN", "MEMBER", "GUEST"]);

export const inviteTeammatesSchema = z.object({
  emails: z
    .array(z.string().trim().email("Invalid email address"))
    .min(1, "At least one email is required"),
  workspaceId: z.string().uuid().optional(),
  role: workspaceRoleEnum.default("MEMBER"),
});

export const updateWorkspaceMemberRoleSchema = z.object({
  role: workspaceRoleEnum,
  workspaceId: z.string().uuid().optional(),
});

export type InviteTeammatesInput = z.infer<typeof inviteTeammatesSchema>;
export type UpdateWorkspaceMemberRoleInput = z.infer<
  typeof updateWorkspaceMemberRoleSchema
>;

export const updateWorkspaceSettingsSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  issueDefaults: z
    .object({
      defaultStatus: z
        .enum(["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "CANCELED"])
        .optional(),
      autoAssignCreator: z.boolean().optional(),
    })
    .optional(),
  projectDefaults: z
    .object({
      requireLead: z.boolean().optional(),
      autoCalculateProgress: z.boolean().optional(),
      weeklyHealthReminders: z.boolean().optional(),
    })
    .optional(),
  features: z
    .object({
      cycles: z.boolean().optional(),
      triage: z.boolean().optional(),
      subIssuesAndRelations: z.boolean().optional(),
      documents: z.boolean().optional(),
      reviews: z.boolean().optional(),
      agent: z.boolean().optional(),
    })
    .optional(),
});

export type UpdateWorkspaceSettingsInput = z.infer<
  typeof updateWorkspaceSettingsSchema
>;
