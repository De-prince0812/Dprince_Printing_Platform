const STAFF_ROLES = ["secretary", "designer", "operator", "rider"];

// Where each kind of user lands after signing in.
export function homeFor(roles: string[] = []): string {
  if (roles.includes("admin")) return "/admin";
  if (roles.some((role) => STAFF_ROLES.includes(role))) return "/staff";
  return "/dashboard";
}
