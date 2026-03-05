import {
  applyAccountNameToChannelSection,
  buildChannelConfigSchema,
  deleteAccountFromConfigSection,
  migrateBaseNameToDefaultAccount,
  setAccountEnabledInConfigSection,
  type ChannelPlugin,
} from "openclaw/plugin-sdk";
import { MultiplyConfigSchema } from "./config-schema.js";
import {
  listMultiplyAccountIds,
  resolveDefaultMultiplyAccountId,
  resolveMultiplyAccount,
  isMultiplyAccountConfigured,
  DEFAULT_ACCOUNT_ID,
  normalizeAccountId,
  type ResolvedMultiplyAccount,
} from "./accounts.js";
import { monitorMultiplyProvider } from "./monitor.js";
import { sendMultiplyCallback, sendMultiplyStatus } from "./api.js";
import { getMultiplyRuntime } from "./runtime.js";

const meta = {
  id: "multiply",
  label: "Multiply",
  selectionLabel: "Multiply Platform",
  detailLabel: "Multiply Agent Platform",
  docsPath: "/channels/multiply",
  docsLabel: "multiply",
  blurb: "Connect OpenClaw agents to the Multiply multi-agent platform",
  systemImage: "person.3.fill",
  order: 80,
} as const;

export const multiplyPlugin: ChannelPlugin<ResolvedMultiplyAccount> = {
  id: "multiply",
  meta: {
    ...meta,
  },
  capabilities: {
    chatTypes: ["channel", "thread"],
    threads: true,
    media: false, // Not yet implemented
    reactions: false,
  },
  streaming: {
    blockStreamingCoalesceDefaults: { minChars: 1500, idleMs: 1000 },
  },
  reload: { configPrefixes: ["channels.multiply"] },
  configSchema: buildChannelConfigSchema(MultiplyConfigSchema),
  config: {
    listAccountIds: (cfg) => listMultiplyAccountIds(cfg),
    resolveAccount: (cfg, accountId) => resolveMultiplyAccount({ cfg, accountId }),
    defaultAccountId: (cfg) => resolveDefaultMultiplyAccountId(cfg),
    setAccountEnabled: ({ cfg, accountId, enabled }) =>
      setAccountEnabledInConfigSection({
        cfg,
        sectionKey: "multiply",
        accountId,
        enabled,
        allowTopLevel: true,
      }),
    deleteAccount: ({ cfg, accountId }) =>
      deleteAccountFromConfigSection({
        cfg,
        sectionKey: "multiply",
        accountId,
        clearBaseFields: ["webhookSecret", "socketServerUrl", "agentId", "name"],
      }),
    isConfigured: (account) => isMultiplyAccountConfigured(account),
    describeAccount: (account) => ({
      accountId: account.accountId,
      name: account.name,
      enabled: account.enabled,
      configured: isMultiplyAccountConfigured(account),
      webhookSecretSource: account.webhookSecretSource,
      socketServerUrl: account.socketServerUrl,
      agentId: account.agentId,
    }),
  },
  messaging: {
    normalizeTarget: (target) => {
      const trimmed = target?.trim();
      if (!trimmed) {
        return "";
      }
      // Accept formats: thread_id, multiply:thread_id, thread:id
      return trimmed
        .replace(/^multiply:/i, "")
        .replace(/^thread:/i, "");
    },
    targetResolver: {
      looksLikeId: (target) => {
        const normalized = target?.trim() ?? "";
        // UUIDs or simple IDs
        return /^[a-f0-9-]{8,}$/i.test(normalized) || /^[a-zA-Z0-9_-]+$/.test(normalized);
      },
      hint: "<threadId|multiply:threadId>",
    },
  },
  outbound: {
    deliveryMode: "direct",
    chunker: null,
    textChunkLimit: 4000,
    resolveTarget: ({ to }) => {
      const trimmed = to?.trim();
      if (!trimmed) {
        return {
          ok: false,
          error: new Error("Delivering to Multiply requires --to <threadId>"),
        };
      }
      return { ok: true, to: trimmed.replace(/^multiply:/i, "").replace(/^thread:/i, "") };
    },
    sendText: async ({ to, text, accountId }) => {
      const core = getMultiplyRuntime();
      const cfg = core.config.getConfig();
      const account = resolveMultiplyAccount({ cfg, accountId });

      if (!account.socketServerUrl) {
        return { ok: false, error: "No socket server URL configured", channel: "multiply" };
      }

      // For outbound messages, we need to use the callback endpoint
      const callbackUrl = `${account.socketServerUrl}/api/agents/callback`;

      const result = await sendMultiplyCallback({
        callbackUrl,
        callbackSecret: account.webhookSecret,
        message: {
          thread_id: to,
          agent_id: account.agentId ?? "openclaw",
          content: text,
        },
      });

      return { channel: "multiply", ...result };
    },
  },
  status: {
    defaultRuntime: {
      accountId: DEFAULT_ACCOUNT_ID,
      running: false,
      lastStartAt: null,
      lastStopAt: null,
      lastError: null,
    },
    buildChannelSummary: ({ snapshot }) => ({
      configured: snapshot.configured ?? false,
      webhookSecretSource: snapshot.webhookSecretSource ?? "none",
      running: snapshot.running ?? false,
      lastStartAt: snapshot.lastStartAt ?? null,
      lastStopAt: snapshot.lastStopAt ?? null,
      lastError: snapshot.lastError ?? null,
      socketServerUrl: snapshot.socketServerUrl ?? null,
      agentId: snapshot.agentId ?? null,
    }),
    probeAccount: async ({ account, timeoutMs }) => {
      // Probe by checking if socket server is reachable
      if (!account.socketServerUrl) {
        return { ok: false, error: "No socket server URL configured" };
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs ?? 5000);

        const response = await fetch(`${account.socketServerUrl}/health`, {
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (response.ok) {
          return { ok: true };
        }
        return { ok: false, error: `Health check failed: ${response.status}` };
      } catch (err) {
        return { ok: false, error: `Connection failed: ${String(err)}` };
      }
    },
    buildAccountSnapshot: ({ account, runtime, probe }) => ({
      accountId: account.accountId,
      name: account.name,
      enabled: account.enabled,
      configured: isMultiplyAccountConfigured(account),
      webhookSecretSource: account.webhookSecretSource,
      socketServerUrl: account.socketServerUrl,
      agentId: account.agentId,
      running: runtime?.running ?? false,
      lastStartAt: runtime?.lastStartAt ?? null,
      lastStopAt: runtime?.lastStopAt ?? null,
      lastError: runtime?.lastError ?? null,
      probe,
      lastInboundAt: runtime?.lastInboundAt ?? null,
      lastOutboundAt: runtime?.lastOutboundAt ?? null,
    }),
  },
  setup: {
    resolveAccountId: ({ accountId }) => normalizeAccountId(accountId),
    applyAccountName: ({ cfg, accountId, name }) =>
      applyAccountNameToChannelSection({
        cfg,
        channelKey: "multiply",
        accountId,
        name,
      }),
    validateInput: ({ accountId, input }) => {
      if (input.useEnv && accountId !== DEFAULT_ACCOUNT_ID) {
        return "Multiply env vars can only be used for the default account.";
      }
      const webhookSecret = input.webhookSecret;
      const socketServerUrl = input.socketServerUrl;
      if (!input.useEnv && (!webhookSecret || !socketServerUrl)) {
        return "Multiply requires --webhook-secret and --socket-server-url (or --use-env).";
      }
      return null;
    },
    applyAccountConfig: ({ cfg, accountId, input }) => {
      const namedConfig = applyAccountNameToChannelSection({
        cfg,
        channelKey: "multiply",
        accountId,
        name: input.name,
      });
      const next =
        accountId !== DEFAULT_ACCOUNT_ID
          ? migrateBaseNameToDefaultAccount({
              cfg: namedConfig,
              channelKey: "multiply",
            })
          : namedConfig;

      const configUpdate = input.useEnv
        ? {}
        : {
            ...(input.webhookSecret ? { webhookSecret: input.webhookSecret } : {}),
            ...(input.socketServerUrl ? { socketServerUrl: input.socketServerUrl } : {}),
            ...(input.agentId ? { agentId: input.agentId } : {}),
          };

      if (accountId === DEFAULT_ACCOUNT_ID) {
        return {
          ...next,
          channels: {
            ...next.channels,
            multiply: {
              ...next.channels?.multiply,
              enabled: true,
              ...configUpdate,
            },
          },
        };
      }
      return {
        ...next,
        channels: {
          ...next.channels,
          multiply: {
            ...next.channels?.multiply,
            enabled: true,
            accounts: {
              ...next.channels?.multiply?.accounts,
              [accountId]: {
                ...next.channels?.multiply?.accounts?.[accountId],
                enabled: true,
                ...configUpdate,
              },
            },
          },
        },
      };
    },
  },
  gateway: {
    startAccount: async (ctx) => {
      const account = ctx.account;

      ctx.setStatus({
        accountId: account.accountId,
        socketServerUrl: account.socketServerUrl,
        agentId: account.agentId,
        webhookSecretSource: account.webhookSecretSource,
      });

      ctx.log?.info(`[${account.accountId}] starting Multiply channel`);

      // Report online status to Multiply
      if (account.socketServerUrl && account.agentId) {
        sendMultiplyStatus({
          account,
          agentId: account.agentId,
          status: "online",
        }).catch((err) => {
          ctx.log?.warn?.(`[${account.accountId}] Failed to report online status: ${String(err)}`);
        });
      }

      return monitorMultiplyProvider({
        account,
        config: ctx.cfg,
        runtime: {
          log: (msg) => ctx.log?.info(msg),
          error: (msg) => ctx.log?.error?.(msg),
        },
        abortSignal: ctx.abortSignal,
        statusSink: (patch) => ctx.setStatus({ accountId: ctx.accountId, ...patch }),
      });
    },
  },
};
