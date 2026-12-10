import { useQuery } from "@tanstack/react-query";
import { getPublicStats } from "./mongo-data.functions";

export const publicStatsQuery = {
  queryKey: ["public-stats"],
  queryFn: () => getPublicStats(),
  staleTime: 60_000,
};

export function usePublicStats() {
  return useQuery(publicStatsQuery);
}
