import type { IncomingMessage, ServerResponse } from "node:http";
import type { OpenClawConfig } from "openclaw/plugin-sdk";
import {
  readJsonBodyWithLimit,
  registerWebhookTarget,
  rejectNonPostWebhookRequest,
  resolveWebhookPath,
  resolveWebhookTargets,
  requestBodyErrorToText,
  createReplyPrefixOptions,
} from "openclaw/plugin-sdk";
import type { ResolvedMultiplyAccount, MultiplyInboundMessage } from "./types.js";
import { sendMultiplyCallback, sendMultiplyTyping } from "./api.js";
import { getMultiplyRuntime } from "./runtime.js";

export type MultiplyRuntimeEnv = {
  log?: (message: string) => void;
  error?: (message: string) => void;
};

export type MultiplyMonitorOptions = {
  account: ResolvedMultiplyAccount;
  config: OpenClawConfig;
  runtime: MultiplyRuntimeEnv;
  abortSignal: AbortSignal;
  webhookPath?: string;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
};

type WebhookTarget = {
  account: ResolvedMultiplyAccount;
  config: OpenClawConfig;
  runtime: MultiplyRuntimeEnv;
  core: ReturnType<typeof getMultiplyRuntime>;
  path: string;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
};

const webhookTargets = new Map<string, WebhookTarget[]>();

function logVerbose(
  core: ReturnType<typeof getMultiplyRuntime>,
  runtime: MultiplyRuntimeEnv,
  message: string
) {
  if (core.logging.shouldLogVerbose()) {
    runtime.log?.(`[multiply] ${message}`);
  }
}

export function registerMultiplyWebhookTarget(target: WebhookTarget): () => void {
  return registerWebhookTarget(webhookTargets, target).unregister;
}

/**
 * Verify webhook request authentication
 */
function verifyWebhookAuth(
  req: IncomingMessage,
  account: ResolvedMultiplyAccount
): boolean {
  const secret = account.webhookSecret;
  if (!secret) {
    // No secret configured = open (development mode)
    return true;
  }

  // Check Authorization header
  const authHeader = String(req.headers.authorization ?? "");
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7);
    if (token === secret) {
      return true;
    }
  }

  // Check X-Agent-Secret header (Multiply convention)
  const agentSecret = String(req.headers["x-agent-secret"] ?? "");
  if (agentSecret === secret) {
    return true;
  }

  return false;
}

/**
 * Handle incoming webhook requests from Multiply socket server
 */
export async function handleMultiplyWebhookRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const resolved = resolveWebhookTargets(req, webhookTargets);
  if (!resolved) {
    return false;
  }
  const { targets } = resolved;

  if (rejectNonPostWebhookRequest(req, res)) {
    return true;
  }

  // Find matching target by auth
  let matchedTarget: WebhookTarget | null = null;
  for (const target of targets) {
    if (verifyWebhookAuth(req, target.account)) {
      matchedTarget = target;
      break;
    }
  }

  if (!matchedTarget) {
    res.statusCode = 401;
    res.end("unauthorized");
    return true;
  }

  // Parse request body
  const body = await readJsonBodyWithLimit(req, {
    maxBytes: 1024 * 1024,
    timeoutMs: 30_000,
    emptyObjectOnEmpty: false,
  });

  if (!body.ok) {
    res.statusCode =
      body.code === "PAYLOAD_TOO_LARGE"
        ? 413
        : body.code === "REQUEST_BODY_TIMEOUT"
          ? 408
          : 400;
    res.end(
      body.code === "REQUEST_BODY_TIMEOUT"
        ? requestBodyErrorToText("REQUEST_BODY_TIMEOUT")
        : body.error
    );
    return true;
  }

  const raw = body.value as MultiplyInboundMessage;
  if (!raw || typeof raw !== "object") {
    res.statusCode = 400;
    res.end("invalid payload");
    return true;
  }

  // Validate required fields
  if (!raw.thread_id || !raw.content || !raw.callback_url) {
    res.statusCode = 400;
    res.end("missing required fields: thread_id, content, callback_url");
    return true;
  }

  matchedTarget.statusSink?.({ lastInboundAt: Date.now() });

  // Process message asynchronously
  processMultiplyMessage(raw, matchedTarget).catch((err) => {
    matchedTarget?.runtime.error?.(
      `[${matchedTarget.account.accountId}] Multiply webhook failed: ${String(err)}`
    );
  });

  // Respond immediately (async processing)
  res.statusCode = 202;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ accepted: true }));
  return true;
}

/**
 * Process an incoming Multiply message
 */
async function processMultiplyMessage(
  message: MultiplyInboundMessage,
  target: WebhookTarget
): Promise<void> {
  const { account, config, runtime, core, statusSink } = target;
  const {
    thread_id,
    content,
    sender,
    callback_url,
    callback_secret,
    agent_id,
    message_id,
  } = message;

  const senderId = sender?.id ?? "unknown";
  const senderName = sender?.name ?? "User";
  const isUserMessage = sender?.type !== "agent";

  // Skip agent messages (avoid loops)
  if (!isUserMessage) {
    logVerbose(core, runtime, `skip agent message from ${senderId}`);
    return;
  }

  // Resolve which OpenClaw agent should handle this
  const agentMapping = account.config.agentMapping ?? {};
  const openclawAgentId = agentMapping[agent_id] ?? "main";

  // Resolve agent route
  const route = core.channel.routing.resolveAgentRoute({
    cfg: config,
    channel: "multiply",
    accountId: account.accountId,
    peer: {
      kind: "channel", // Multiply threads are like channels
      id: thread_id,
    },
  });

  // Override agent ID if mapping exists
  const effectiveAgentId = openclawAgentId !== "main" ? openclawAgentId : route.agentId;

  // Send typing indicator
  if (account.config.typingIndicator !== false) {
    sendMultiplyTyping({
      account,
      threadId: thread_id,
      agentId: agent_id,
      isTyping: true,
    }).catch((err) => {
      logVerbose(core, runtime, `typing indicator failed: ${String(err)}`);
    });
  }

  // Build inbound context
  const fromLabel = senderName || `user:${senderId}`;
  const storePath = core.channel.session.resolveStorePath(config.session?.store, {
    agentId: effectiveAgentId,
  });
  const envelopeOptions = core.channel.reply.resolveEnvelopeFormatOptions(config);
  const previousTimestamp = core.channel.session.readSessionUpdatedAt({
    storePath,
    sessionKey: route.sessionKey,
  });

  const body = core.channel.reply.formatAgentEnvelope({
    channel: "Multiply",
    from: fromLabel,
    timestamp: message.timestamp ? Date.parse(message.timestamp) : undefined,
    previousTimestamp,
    envelope: envelopeOptions,
    body: content,
  });

  const ctxPayload = core.channel.reply.finalizeInboundContext({
    Body: body,
    BodyForAgent: content,
    RawBody: content,
    CommandBody: content,
    From: `multiply:${senderId}`,
    To: `multiply:${thread_id}`,
    SessionKey: route.sessionKey,
    AccountId: route.accountId,
    ChatType: "channel",
    ConversationLabel: message.thread_title ?? `thread:${thread_id}`,
    SenderName: senderName,
    SenderId: senderId,
    Provider: "multiply",
    Surface: "multiply",
    MessageSid: message_id,
    MessageSidFull: message_id,
    OriginatingChannel: "multiply",
    OriginatingTo: `multiply:${thread_id}`,
  });

  // Record session metadata
  void core.channel.session
    .recordSessionMetaFromInbound({
      storePath,
      sessionKey: ctxPayload.SessionKey ?? route.sessionKey,
      ctx: ctxPayload,
    })
    .catch((err) => {
      runtime.error?.(`multiply: failed updating session meta: ${String(err)}`);
    });

  // Create reply prefix options
  const { onModelSelected, ...prefixOptions } = createReplyPrefixOptions({
    cfg: config,
    agentId: effectiveAgentId,
    channel: "multiply",
    accountId: route.accountId,
  });

  // Dispatch reply with buffered dispatcher
  await core.channel.reply.dispatchReplyWithBufferedBlockDispatcher({
    ctx: ctxPayload,
    cfg: config,
    dispatcherOptions: {
      ...prefixOptions,
      deliver: async (payload) => {
        await deliverMultiplyReply({
          payload,
          account,
          threadId: thread_id,
          agentId: agent_id,
          callbackUrl: callback_url,
          callbackSecret: callback_secret ?? account.webhookSecret,
          runtime,
          core,
          statusSink,
        });
      },
      onError: (err, info) => {
        runtime.error?.(
          `[${account.accountId}] Multiply ${info.kind} reply failed: ${String(err)}`
        );
      },
    },
    replyOptions: {
      onModelSelected,
    },
  });

  // Clear typing indicator
  if (account.config.typingIndicator !== false) {
    sendMultiplyTyping({
      account,
      threadId: thread_id,
      agentId: agent_id,
      isTyping: false,
    }).catch(() => {});
  }
}

/**
 * Deliver a reply back to Multiply
 */
async function deliverMultiplyReply(params: {
  payload: { text?: string; mediaUrls?: string[]; mediaUrl?: string };
  account: ResolvedMultiplyAccount;
  threadId: string;
  agentId: string;
  callbackUrl: string;
  callbackSecret?: string;
  runtime: MultiplyRuntimeEnv;
  core: ReturnType<typeof getMultiplyRuntime>;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
}): Promise<void> {
  const {
    payload,
    account,
    threadId,
    agentId,
    callbackUrl,
    callbackSecret,
    runtime,
    statusSink,
  } = params;

  const content = payload.text ?? "";
  if (!content.trim()) {
    return;
  }

  // Chunk long messages if needed
  const chunkLimit = account.config.textChunkLimit ?? 4000;
  const chunks =
    content.length > chunkLimit
      ? splitTextIntoChunks(content, chunkLimit)
      : [content];

  for (const chunk of chunks) {
    const result = await sendMultiplyCallback({
      callbackUrl,
      callbackSecret,
      message: {
        thread_id: threadId,
        agent_id: agentId,
        content: chunk,
      },
    });

    if (result.ok) {
      statusSink?.({ lastOutboundAt: Date.now() });
    } else {
      runtime.error?.(`Multiply callback failed: ${result.error}`);
    }
  }
}

/**
 * Split text into chunks respecting word boundaries
 */
function splitTextIntoChunks(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= limit) {
      chunks.push(remaining);
      break;
    }

    // Find a good break point
    let breakPoint = limit;
    const lastNewline = remaining.lastIndexOf("\n", limit);
    const lastSpace = remaining.lastIndexOf(" ", limit);

    if (lastNewline > limit * 0.7) {
      breakPoint = lastNewline + 1;
    } else if (lastSpace > limit * 0.7) {
      breakPoint = lastSpace + 1;
    }

    chunks.push(remaining.slice(0, breakPoint).trimEnd());
    remaining = remaining.slice(breakPoint).trimStart();
  }

  return chunks;
}

/**
 * Start monitoring for Multiply webhooks
 */
export function monitorMultiplyProvider(options: MultiplyMonitorOptions): () => void {
  const core = getMultiplyRuntime();
  const webhookPath = resolveWebhookPath({
    webhookPath: options.account.config.webhookPath,
    defaultPath: "/multiply",
  });

  if (!webhookPath) {
    options.runtime.error?.(`[${options.account.accountId}] invalid webhook path`);
    return () => {};
  }

  const unregister = registerMultiplyWebhookTarget({
    account: options.account,
    config: options.config,
    runtime: options.runtime,
    core,
    path: webhookPath,
    statusSink: options.statusSink,
  });

  options.runtime.log?.(`[${options.account.accountId}] Multiply webhook registered at ${webhookPath}`);

  return unregister;
}
