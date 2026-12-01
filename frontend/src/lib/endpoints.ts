
const rawApiBaseUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
if (!rawApiBaseUrl) {
  throw new Error(
    'FATAL: Required environment variable "NEXT_PUBLIC_API_URL" is missing or empty.'
  );
}

export const API_BASE_URL = rawApiBaseUrl.replace(/\/+$/, "");

export const ENDPOINTS = {
  AUTH: {
    REGISTER: `${API_BASE_URL}/auth/register`,
    LOGIN: `${API_BASE_URL}/auth/login`,
    GOOGLE: `${API_BASE_URL}/auth/google`,
    OTP_REQUEST: `${API_BASE_URL}/auth/otp/request`,
    OTP_VERIFY: `${API_BASE_URL}/auth/otp/verify`,
    FORGOT_PASSWORD: `${API_BASE_URL}/auth/forgot-password`,
    RESET_PASSWORD: `${API_BASE_URL}/auth/reset-password`,
    DISCONNECT_GOOGLE: `${API_BASE_URL}/auth/connections/google`,
    PREFERENCES: `${API_BASE_URL}/auth/preferences`,
    LOGOUT: `${API_BASE_URL}/auth/logout`,
    REFRESH: `${API_BASE_URL}/auth/refresh`,
    ME: `${API_BASE_URL}/auth/me`,
    PROFILE: `${API_BASE_URL}/auth/profile`,
  },
  WORKSPACES: {
    CREATE: `${API_BASE_URL}/workspaces`,
    MEMBERS: `${API_BASE_URL}/workspaces/members`,
    INVITE: `${API_BASE_URL}/workspaces/invite`,
    SETTINGS: `${API_BASE_URL}/workspaces/settings`,
  },
  TEAMS: `${API_BASE_URL}/teams`,
  ISSUES: `${API_BASE_URL}/issues`,
  LABELS: `${API_BASE_URL}/labels`,
  DOCUMENTS: `${API_BASE_URL}/documents`,
  PROJECTS: `${API_BASE_URL}/projects`,
  CYCLES: `${API_BASE_URL}/cycles`,
  NOTIFICATIONS: `${API_BASE_URL}/notifications`,
  INTEGRATIONS: {
    GITHUB: {
      CONNECT: `${API_BASE_URL}/integrations/github/connect`,
      STATUS: `${API_BASE_URL}/integrations/github/status`,
      REPOS: `${API_BASE_URL}/integrations/github/repos`,
      SYNC: `${API_BASE_URL}/integrations/github/sync`,
      DISCONNECT: `${API_BASE_URL}/integrations/github`,
    },
  },
  AGENT: `${API_BASE_URL}/agent`,
  VIEWS: `${API_BASE_URL}/views`,
  HEALTH: `${API_BASE_URL}/health`,
  USERS: `${API_BASE_URL}/users`,
} as const;
