/**
 * Caches ProviderGateways per provider id so roles can mix cloud + local
 * without rebuilding on every turn. The default provider always uses the
 * hot-swappable primary gateway; other providers get dedicated instances
 * built from the same AppSettings credentials.
 */

import type { AppSettings } from "../agent/theme.js";
import type { ModelRole } from "../models/types.js";
import {
  defaultProviderId,
  resolveProviderForRole,
  type MainModelPick
} from "../models/role-provider-policy.js";
import { createGateway } from "./provider-factory.js";
import type { ProviderGateway } from "./provider-types.js";

export class RoleGatewayRegistry {
  private readonly cache = new Map<string, ProviderGateway>();

  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly getDefaultGateway: () => ProviderGateway
  ) {}

  /**
   * Gateway for the effective provider of this role. `mainPick` is the
   * session's composer pick; without it `main` runs the settings provider.
   */
  gatewayForRole(
    role: ModelRole,
    mainPick?: Pick<MainModelPick, "provider"> | null
  ): ProviderGateway {
    return this.gatewayForProvider(resolveProviderForRole(this.getSettings(), role, mainPick));
  }

  /** Gateway for an explicit provider id (model listing without flipping default). */
  gatewayForProvider(provider: string): ProviderGateway {
    const settings = this.getSettings();
    const defaultProvider = defaultProviderId(settings);
    const id = provider.trim() || defaultProvider;
    if (id === defaultProvider) {
      return this.getDefaultGateway();
    }
    let gateway = this.cache.get(id);
    if (!gateway) {
      gateway = createGateway({ ...settings, provider: id });
      this.cache.set(id, gateway);
    }
    return gateway;
  }

  /** Drop cached secondary gateways (credentials / URLs changed). */
  invalidate(): void {
    this.cache.clear();
  }
}

/**
 * A stable gateway handle that forwards every member — optional ones such as
 * `getProbeHeaders` included — to whatever `resolve` returns at call time.
 * Holders capture it once; a provider hot-swap or a session's provider pick
 * moves the target without re-wiring them.
 */
export function forwardingGateway(resolve: () => ProviderGateway): ProviderGateway {
  return new Proxy({} as ProviderGateway, {
    get(_target, key) {
      const gateway = resolve();
      const value = Reflect.get(gateway, key, gateway) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(gateway)
        : value;
    },
    has(_target, key) {
      return Reflect.has(resolve(), key);
    }
  });
}
