export type UserDeleteImpact = {
  tasks: number;
  docs: number;
  workLogs: number;
  weeklyReports: number;
  ledDepartments: number;
};

export function hasUserDeleteImpact(impact: UserDeleteImpact): boolean {
  return (
    impact.tasks > 0 ||
    impact.docs > 0 ||
    impact.workLogs > 0 ||
    impact.weeklyReports > 0 ||
    impact.ledDepartments > 0
  );
}

export function matchesDeleteConfirmation(input: string, username: string): boolean {
  const expected = username.trim().replace(/^@/, "").toLowerCase();
  if (!expected) return false;
  const actual = input.trim().replace(/^@/, "").toLowerCase();
  return actual === expected;
}
