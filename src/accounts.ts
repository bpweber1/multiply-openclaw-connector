import type { OpenClawConfig } from "openclaw/plugin-sdk";
import { DEFAULT_ACCOUNT_ID, normalizeAccountId } from "openclaw/plugin-sdk/account-id";
import type { MultiplyAccountConfig, ResolvedMultiplyAccount } from "./types.js";

export type { ResolvedMultiplyAccount } from "./types.js";
export { DEFAULT_ACCOUNT_ID, normalizeAccountId };

/**
 * List all configured Multiply account IDs
 */
export function listMultiplyAccountIds(cfg: OpenClawConfig): string[] {
  const multiplyConfig = cfg.channels?.multiply as Record<string, unknown> | undefined;
  if (!multiplyConfig) {
    return [];
  }

  const accounts = multiplyConfig.accounts as Record<string, unknown> | undefined;
  const hasBaseConfig =
    multiplyConfig.webhookSecret ||
    multiplyConfig.socketServerUrl ||
    multiplyConfig.agentId ||
    multiplyConfig.enabled !== undefined;

  const accountIds = accounts ? Object.keys(accounts) : [];

  if (hasBaseConfig && !accountIds.includes(DEFAULT_ACCOUNT_ID)) {
    return [DEFAULT_ACCOUNT_ID, ...accountIds];
  }

  return accountIds.length > 0 ? accountIds : hasBaseConfig ? [DEFAULT_ACCOUNT_ID] : [];
}

/**
 * Resolve the default Multiply account ID
 */
export function resolveDefaultMultiplyAccountId(cfg: OpenClawConfig): string {
  const ids = listMultiplyAccountIds(cfg);
  return ids[0] ?? DEFAULT_ACCOUNT_ID;
}

/**
 * Resolve a Multiply account configuration
 */
export function resolveMultiplyAccount(params: {
  cfg: OpenClawConfig;
  accountId?: string;
}): ResolvedMultiplyAccount {
  const { cfg, accountId } = params;
  const resolvedAccountId = accountId ?? DEFAULT_ACCOUNT_ID;
  const multiplyConfig = cfg.channels?.multiply as Record<string, unknown> | undefined;

  if (!multiplyConfig) {
    return {
      accountId: resolvedAccountId,
      enabled: false,
      config: {},
    };
  }

  const accounts = multiplyConfig.accounts as Record<string, MultiplyAccountConfig> | undefined;
  const accountConfig = accounts?.[resolvedAccountId];

  // Merge base config with account-specific config
  const baseConfig: MultiplyAccountConfig = {
    enabled: multiplyConfig.enabled as boolean | undefined,
    name: multiplyConfig.name as string | undefined,
    webhookPath: multiplyConfig.webhookPath as string | undefined,
    webhookSecret: multiplyConfig.webhookSecret as string | undefined,
    socketServerUrl: multiplyConfig.socketServerUrl as string | undefined,
    agentId: multiplyConfig.agentId as string | undefined,
    agentMapping: multiplyConfig.agentMapping as Record<string, string> | undefined,
    allowFrom: multiplyConfig.allowFrom as string[] | undefined,
    dmPolicy: multiplyConfig.dmPolicy as "open" | "allowlist" | "disabled" | undefined,
    typingIndicator: multiplyConfig.typingIndicator as boolean | undefined,
    streamingEnabled: multiplyConfig.streamingEnabled as boolean | undefined,
    mediaMaxMb: multiplyConfig.mediaMaxMb as number | undefined,
    textChunkLimit: multiplyConfig.textChunkLimit as number | undefined,
  };

  const mergedConfig: MultiplyAccountConfig = {
    ...baseConfig,
    ...accountConfig,
  };

  // Resolve webhook secret from env if not in config
  let webhookSecret = mergedConfig.webhookSecret;
  let webhookSecretSource: "config" | "env" = "config";
  if (!webhookSecret && resolvedAccountId === DEFAULT_ACCOUNT_ID) {
    webhookSecret = process.env.MULTIPLY_WEBHOOK_SECRET;
    if (webhookSecret) {
      webhookSecretSource = "env";
    }
  }

  return {
    accountId: resolvedAccountId,
    name: mergedConfig.name,
    enabled: mergedConfig.enabled ?? true,
    config: mergedConfig,
    webhookSecret,
    webhookSecretSource,
    socketServerUrl: mergedConfig.socketServerUrl || process.env.MULTIPLY_SOCKET_SERVER_URL,
    agentId: mergedConfig.agentId || process.env.MULTIPLY_AGENT_ID,
  };
}

/**
 * Check if an account is properly configured
 */
export function isMultiplyAccountConfigured(account: ResolvedMultiplyAccount): boolean {
  return Boolean(account.webhookSecret && account.socketServerUrl);
}
