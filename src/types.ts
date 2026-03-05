/**
 * Multiply Platform Types
 */

// Inbound webhook payload from Multiply socket server
export interface MultiplyInboundMessage {
  message_id: string;
  thread_id: string;
  thread_title?: string;
  content: string;
  sender: {
    id: string;
    name?: string;
    type?: "user" | "agent";
  };
  agent_id: string;
  mentioned_agents?: string[];
  callback_url: string;
  callback_secret?: string;
  timestamp?: string;
  metadata?: Record<string, unknown>;
}

// Outbound callback payload to Multiply socket server
export interface MultiplyOutboundMessage {
  thread_id: string;
  agent_id: string;
  content: string;
  metadata?: {
    handoff_to?: string;
    handoff_context?: string;
    [key: string]: unknown;
  };
}

// Multiply account configuration
export interface MultiplyAccountConfig {
  enabled?: boolean;
  name?: string;
  
  // Webhook configuration
  webhookPath?: string;
  webhookSecret?: string;
  
  // Multiply platform connection
  socketServerUrl?: string;
  agentId?: string;
  
  // Agent mapping (for multi-agent routing)
  agentMapping?: Record<string, string>; // multiplyAgentId -> openclawAgentId
  
  // Security
  allowFrom?: string[];
  dmPolicy?: "open" | "allowlist" | "disabled";
  
  // Optional features
  typingIndicator?: boolean;
  streamingEnabled?: boolean;
  
  // Limits
  mediaMaxMb?: number;
  textChunkLimit?: number;
}

export interface ResolvedMultiplyAccount {
  accountId: string;
  name?: string;
  enabled: boolean;
  config: MultiplyAccountConfig;
  webhookSecret?: string;
  webhookSecretSource?: "config" | "env";
  socketServerUrl?: string;
  agentId?: string;
}

// Runtime status tracking
export interface MultiplyRuntimeStatus {
  accountId: string;
  running: boolean;
  lastInboundAt: number | null;
  lastOutboundAt: number | null;
  lastError: string | null;
  lastStartAt: number | null;
  lastStopAt: number | null;
}
