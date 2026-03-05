import type { ResolvedMultiplyAccount } from "./types.js";
import type { MultiplyOutboundMessage } from "./types.js";

/**
 * Send a message back to the Multiply platform via callback URL
 */
export async function sendMultiplyCallback(params: {
  callbackUrl: string;
  callbackSecret?: string;
  message: MultiplyOutboundMessage;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const { callbackUrl, callbackSecret, message } = params;

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (callbackSecret) {
      headers["X-Agent-Secret"] = callbackSecret;
    }

    const response = await fetch(callbackUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return {
        ok: false,
        error: `Multiply callback failed: ${response.status} ${text}`,
      };
    }

    const data = await response.json().catch(() => ({}));
    return {
      ok: true,
      messageId: data.messageId ?? data.message_id,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Multiply callback error: ${String(err)}`,
    };
  }
}

/**
 * Send a typing indicator to Multiply
 */
export async function sendMultiplyTyping(params: {
  account: ResolvedMultiplyAccount;
  threadId: string;
  agentId: string;
  isTyping: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { account, threadId, agentId, isTyping } = params;
  const serverUrl = account.socketServerUrl;

  if (!serverUrl) {
    return { ok: false, error: "No socket server URL configured" };
  }

  try {
    const response = await fetch(`${serverUrl}/api/agents/typing`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Agent-Secret": account.webhookSecret ?? "",
      },
      body: JSON.stringify({
        thread_id: threadId,
        agent_id: agentId,
        is_typing: isTyping,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: `Typing indicator failed: ${response.status}` };
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Typing indicator error: ${String(err)}` };
  }
}

/**
 * Report agent status to Multiply
 */
export async function sendMultiplyStatus(params: {
  account: ResolvedMultiplyAccount;
  agentId: string;
  status: "online" | "offline" | "busy";
}): Promise<{ ok: boolean; error?: string }> {
  const { account, agentId, status } = params;
  const serverUrl = account.socketServerUrl;

  if (!serverUrl) {
    return { ok: false, error: "No socket server URL configured" };
  }

  try {
    const response = await fetch(`${serverUrl}/api/agents/status`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Agent-Secret": account.webhookSecret ?? "",
      },
      body: JSON.stringify({
        agent_id: agentId,
        status,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: `Status update failed: ${response.status}` };
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Status update error: ${String(err)}` };
  }
}
