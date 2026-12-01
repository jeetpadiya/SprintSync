import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import {
  AuthResponse,
  LoginInput,
  RegisterInput,
  User,
  UserPreferences,
} from "@/types/auth.types";

/**
 * Domain-specific Auth API methods
 */
export const authApi = {
  register: (input: RegisterInput): Promise<AuthResponse> => {
    return apiClient<AuthResponse>(ENDPOINTS.AUTH.REGISTER, {
      method: "POST",
      data: input,
    });
  },

  login: (input: LoginInput): Promise<AuthResponse> => {
    return apiClient<AuthResponse>(ENDPOINTS.AUTH.LOGIN, {
      method: "POST",
      data: input,
    });
  },

  requestOtp: (
    email: string,
    turnstileToken?: string
  ): Promise<{
    success: boolean;
    message: string;
    cooldownSeconds: number;
    expiresInMinutes: number;
  }> => {
    return apiClient(ENDPOINTS.AUTH.OTP_REQUEST, {
      method: "POST",
      data: { email, ...(turnstileToken ? { turnstileToken } : {}) },
    });
  },

  verifyOtp: (input: { email: string; code: string }): Promise<AuthResponse> => {
    return apiClient<AuthResponse>(ENDPOINTS.AUTH.OTP_VERIFY, {
      method: "POST",
      data: input,
    });
  },

  forgotPassword: (
    email: string,
    turnstileToken?: string
  ): Promise<{
    success: boolean;
    message: string;
    cooldownSeconds: number;
    expiresInMinutes: number;
  }> => {
    return apiClient(ENDPOINTS.AUTH.FORGOT_PASSWORD, {
      method: "POST",
      data: { email, ...(turnstileToken ? { turnstileToken } : {}) },
    });
  },

  resetPassword: (input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(
      ENDPOINTS.AUTH.RESET_PASSWORD,
      {
        method: "POST",
        data: input,
      }
    );
  },

  logout: (): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(ENDPOINTS.AUTH.LOGOUT, {
      method: "POST",
    });
  },

  logoutAll: (): Promise<{ success: boolean; message: string }> => {
    return apiClient<{ success: boolean; message: string }>(
      `${ENDPOINTS.AUTH.LOGOUT}-all`,
      {
        method: "POST",
      }
    );
  },

  getMe: (): Promise<{ success: boolean; user: User }> => {
    return apiClient<{ success: boolean; user: User }>(ENDPOINTS.AUTH.ME, {
      method: "GET",
    });
  },

  disconnectGoogle: (): Promise<AuthResponse> => {
    return apiClient<AuthResponse>(ENDPOINTS.AUTH.DISCONNECT_GOOGLE, {
      method: "DELETE",
    });
  },

  updatePreferences: (input: {
    defaultIssueViewMode?: UserPreferences["defaultIssueViewMode"];
    notifications?: Partial<UserPreferences["notifications"]>;
  }): Promise<AuthResponse> => {
    return apiClient<AuthResponse>(ENDPOINTS.AUTH.PREFERENCES, {
      method: "PATCH",
      data: input,
    });
  },
};
