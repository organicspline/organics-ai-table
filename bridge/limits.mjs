// Switches from the settings. They only take away: what rules.mjs locks stays locked.
export const KINDS = ["read", "write", "run", "install", "git", "push", "deploy"];

// result: from classify(), approvals: from the config. A command needs all its kinds.
// kinds in the result: the ones that are switched off, "unknown" for one nobody knows. desk.mjs names them.
// Without a kind, or with one nobody knows, it only passes while every switch is on.
export function narrow(result, approvals) {
  const off = (kind) => !KINDS.includes(kind) || approvals?.[kind] !== true;
  if (!result.ok || !KINDS.some(off)) return result;
  const uses = Array.isArray(result.uses) && result.uses.length ? result.uses : [undefined];
  const missing = uses.filter(off);
  if (!missing.length) return result;
  return { ...result, ok: false, off: true, why: "limits.off_kinds", kinds: missing.map((kind) => (KINDS.includes(kind) ? kind : "unknown")) };
}
