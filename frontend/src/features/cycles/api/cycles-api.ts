import { apiClient } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import {
  CloseCycleResponse,
  CreateCycleInput,
  Cycle,
} from "@/types/cycle.types";

export const cyclesApi = {
  getCycles: (
    teamId?: string,
    workspaceId?: string
  ): Promise<{ success: boolean; cycles: Cycle[] }> => {
    const params = new URLSearchParams();
    if (teamId) params.set("teamId", teamId);
    if (workspaceId) params.set("workspaceId", workspaceId);
    const qs = params.toString();
    const url = qs ? `${ENDPOINTS.CYCLES}?${qs}` : ENDPOINTS.CYCLES;
    return apiClient<{ success: boolean; cycles: Cycle[] }>(url, {
      method: "GET",
    });
  },

  createCycle: (
    data: CreateCycleInput
  ): Promise<{ success: boolean; cycle: Cycle }> => {
    return apiClient<{ success: boolean; cycle: Cycle }>(ENDPOINTS.CYCLES, {
      method: "POST",
      data,
    });
  },

  closeCycle: (
    id: string,
    rolloverTarget: "NEXT_CYCLE" | "BACKLOG" = "NEXT_CYCLE"
  ): Promise<CloseCycleResponse> => {
    return apiClient<CloseCycleResponse>(`${ENDPOINTS.CYCLES}/${id}/close`, {
      method: "POST",
      data: { rolloverTarget },
    });
  },
};
