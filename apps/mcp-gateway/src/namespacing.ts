import type { BackendId } from "./types.js";

const SEPARATOR = ".";

export function namespacedToolName(backendId: BackendId, toolName: string): string {
  return `${backendId}${SEPARATOR}${toolName}`;
}

export function parseNamespacedToolName(
  fullName: string,
  allowedBackends: readonly BackendId[]
): { backendId: BackendId; toolName: string } {
  const index = fullName.indexOf(SEPARATOR);
  if (index <= 0) {
    throw new Error(`Tool name must be namespaced as <backend>.<tool>, got "${fullName}"`);
  }
  const backendId = fullName.slice(0, index) as BackendId;
  if (!allowedBackends.includes(backendId)) {
    throw new Error(`Backend "${backendId}" is not enabled on this gateway`);
  }
  const toolName = fullName.slice(index + SEPARATOR.length);
  if (!toolName) throw new Error(`Missing tool name after backend prefix in "${fullName}"`);
  return { backendId, toolName };
}

export function displayNameForBackend(backendId: BackendId): string {
  switch (backendId) {
    case "loop":
      return "Loop CRM";
    case "nt":
      return "Needful Things";
    default: {
      const exhaustive: never = backendId;
      return exhaustive;
    }
  }
}