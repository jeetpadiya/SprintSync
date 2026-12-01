export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export interface UserPreferences {
  defaultIssueViewMode: "list" | "board";
  notifications: {
    assignments: boolean;
    mentions: boolean;
    statusChanges: boolean;
    comments: boolean;
  };
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  title?: string | null;
  avatarUrl?: string | null;
  hasPassword?: boolean;
  googleConnected?: boolean;
  authProvider?: string;
  preferences?: UserPreferences;
  workspaces?: WorkspaceSummary[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  turnstileToken?: string;
}

export interface LoginInput {
  email: string;
  password: string;
  turnstileToken?: string;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  user: User;
}

export interface ApiErrorResponse {
  error?: string;
  message?: string;
  code?: string;
  details?: Record<string, string[]>;
}
