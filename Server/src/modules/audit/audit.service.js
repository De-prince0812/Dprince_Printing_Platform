import AuditLog from "./models/auditLog.model.js";

// Last line of defence: if a caller accidentally passes a secret
// inside "changes", it is replaced before anything is saved.
const SECRET_KEY_PATTERN = /password|token|secret|cookie|authorization/i;

const scrubSecrets = (value) => {
  if (Array.isArray(value)) return value.map(scrubSecrets);

  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [
        key,
        SECRET_KEY_PATTERN.test(key) ? "[REDACTED]" : scrubSecrets(val),
      ])
    );
  }

  return value;
};

/**
 * Records one audit entry.
 *
 * actor:  req.user for something a logged-in person did,
 *         or null when the system did it (for example a setup script).
 * session: optional MongoDB session, for use inside a transaction later.
 */
export const recordAudit = async ({
  actor = null,
  businessId,
  action,
  targetType,
  targetId,
  changes = null,
  reason,
  session,
}) => {
  const entry = {
    businessId: businessId || actor?.businessId,
    actorType: actor ? "user" : "system",
    actorId: actor ? actor.id : undefined,
    actorRoles: actor ? actor.roles : [],
    action,
    targetType,
    targetId,
    changes: scrubSecrets(changes),
    reason,
  };

  // create() takes an array when we pass options such as a session.
  const [saved] = await AuditLog.create([entry], session ? { session } : {});
  return saved;
};