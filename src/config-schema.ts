/**
 * Multiply channel configuration schema (JSON Schema)
 */
export const MultiplyConfigSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    enabled: {
      type: "boolean",
      description: "Enable the Multiply channel",
    },
    name: {
      type: "string",
      description: "Display name for this account",
    },
    webhookPath: {
      type: "string",
      description: "Webhook path for receiving messages (default: /multiply)",
    },
    webhookSecret: {
      type: "string",
      description: "Shared secret for webhook authentication",
    },
    socketServerUrl: {
      type: "string",
      description: "URL of the Multiply socket server",
    },
    agentId: {
      type: "string",
      description: "Agent ID registered in Multiply platform",
    },
    agentMapping: {
      type: "object",
      description: "Map Multiply agent IDs to OpenClaw agent IDs",
      additionalProperties: { type: "string" },
    },
    allowFrom: {
      type: "array",
      items: { type: "string" },
      description: "Allowed sender IDs (for DM policy)",
    },
    dmPolicy: {
      type: "string",
      enum: ["open", "allowlist", "disabled"],
      description: "DM policy for direct messages",
    },
    typingIndicator: {
      type: "boolean",
      description: "Send typing indicators while processing",
    },
    streamingEnabled: {
      type: "boolean",
      description: "Enable streaming responses (if supported)",
    },
    mediaMaxMb: {
      type: "number",
      description: "Maximum media size in MB",
    },
    textChunkLimit: {
      type: "number",
      description: "Maximum text chunk size for splitting messages",
    },
    accounts: {
      type: "object",
      description: "Multi-account configuration",
      additionalProperties: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          name: { type: "string" },
          webhookPath: { type: "string" },
          webhookSecret: { type: "string" },
          socketServerUrl: { type: "string" },
          agentId: { type: "string" },
          agentMapping: {
            type: "object",
            additionalProperties: { type: "string" },
          },
          allowFrom: {
            type: "array",
            items: { type: "string" },
          },
          dmPolicy: {
            type: "string",
            enum: ["open", "allowlist", "disabled"],
          },
          typingIndicator: { type: "boolean" },
          streamingEnabled: { type: "boolean" },
          mediaMaxMb: { type: "number" },
          textChunkLimit: { type: "number" },
        },
      },
    },
  },
} as const;
