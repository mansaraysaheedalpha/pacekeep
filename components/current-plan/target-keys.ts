// Query-key helpers so different surfaces of the app stay in sync via TanStack
// Query. Centralising the keys avoids stringly-typed bugs.
export const targetKeys = {
  planTargets: (planId: string) => ["targets", "plan", planId] as const,
  target: (id: string) => ["targets", "id", id] as const,
};
