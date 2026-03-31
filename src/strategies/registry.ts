import type { SiteStrategy } from "./types.js";
import { esmafeStrategy } from "./esmafe.js";

const strategies: Record<string, SiteStrategy> = {
  esmafe: esmafeStrategy,
};

export function getStrategy(id: string): SiteStrategy {
  const s = strategies[id];
  if (!s) {
    const available = Object.keys(strategies).join(", ");
    throw new Error(`Unknown strategy "${id}". Available: ${available}`);
  }
  return s;
}

export function listStrategies(): string[] {
  return Object.keys(strategies);
}
