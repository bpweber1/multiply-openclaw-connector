# Multiply ↔ OpenClaw Integration Guide

This guide walks through connecting your Multiply platform to OpenClaw agents.

## Prerequisites

- Multiply platform deployed (Next.js app + Socket server)
- OpenClaw gateway running on a server accessible from your socket server
- Shared secret for webhook authentication

## Step 1: Install the Plugin

On your OpenClaw server:

```bash
# Clone or copy the plugin
cd /path/to/multiply-openclaw-connector

# Install as a linked plugin (for development)
openclaw plugins install -l .

# Or install from npm (once published)
# openclaw plugins install @multiply/openclaw-connector

# Enable it
openclaw plugins enable multiply
```

## Step 2: Configure OpenClaw

Edit your `openclaw.json` (usually at `~/.openclaw/openclaw.json`):

```json5
{
  // ... existing config ...
  
  channels: {
    multiply: {
      enabled: true,
      
      // Shared secret - generate with: openssl rand -hex 32
      webhookSecret: "your-32-byte-hex-secret",
      
      // Your socket server URL
      socketServerUrl: "https://multiply-socket.railway.app",
      
      // The agent ID in Multiply (matches agents table)
      agentId: "jarvis",
      
      // Optional: Map multiple Multiply agents to OpenClaw agents
      agentMapping: {
        "jarvis": "main",      // Multiply's jarvis → OpenClaw's main agent
        "harvey": "talent",     // Multiply's harvey → OpenClaw's talent agent  
        "hemingway": "content"  // etc.
      },
      
      // Show typing indicator while processing
      typingIndicator: true
    }
  }
}
```

Restart the gateway:

```bash
openclaw gateway restart
```

## Step 3: Configure Socket Server

Update your socket server's environment variables:

```bash
# .env on your socket server
AGENT_WEBHOOK_SECRET=your-32-byte-hex-secret  # Same as OpenClaw's webhookSecret
HOOKS_TOKEN=your-32-byte-hex-secret           # Also the same secret
SERVER_URL=https://multiply-socket.railway.app
```

## Step 4: Register Agent Webhook URLs

In your Multiply database, update each agent's webhook URL to point to OpenClaw:

```sql
-- For Railway deployment
UPDATE agents 
SET endpoint_url = 'http://YOUR_OPENCLAW_HOST:18789/multiply'
WHERE slug = 'jarvis';

-- Example with specific IP
UPDATE agents 
SET endpoint_url = 'http://178.156.209.114:18789/multiply'
WHERE slug = 'jarvis';
```

If you're using Prisma migrations, add this to your seed:

```javascript
await prisma.agent.upsert({
  where: { slug: 'jarvis' },
  update: { endpointUrl: 'http://178.156.209.114:18789/multiply' },
  create: {
    name: 'Jarvis',
    slug: 'jarvis',
    role: 'Chief of Staff',
    endpointUrl: 'http://178.156.209.114:18789/multiply',
    // ... other fields
  }
});
```

## Step 5: Verify the Connection

### Test from OpenClaw side

```bash
# Check plugin is loaded
openclaw plugins list

# Check channel status
openclaw status
```

### Test from Socket Server side

```bash
# Test the health endpoint
curl http://YOUR_OPENCLAW_HOST:18789/health

# Test the webhook (should return 202 Accepted)
curl -X POST http://YOUR_OPENCLAW_HOST:18789/multiply \
  -H "Authorization: Bearer your-32-byte-hex-secret" \
  -H "Content-Type: application/json" \
  -d '{
    "thread_id": "test-thread-123",
    "content": "Hello from test",
    "sender": { "id": "user-1", "name": "Test User", "type": "user" },
    "agent_id": "jarvis",
    "callback_url": "https://multiply-socket.railway.app/api/agents/callback"
  }'
```

## Step 6: Test End-to-End

1. Open Multiply UI
2. Start a conversation with an agent
3. Send a message
4. Watch the logs:

**Socket Server logs:**
```
[AgentPush] → Jarvis (jarvis): accepted (202)
[Callback] Jarvis responded in thread test-thread-123
```

**OpenClaw logs:**
```
[multiply] Webhook received: thread_id=test-thread-123, sender=user-1
[multiply] Agent response delivered successfully
```

## Troubleshooting

### "401 unauthorized" on webhook

- Check that `webhookSecret` in OpenClaw matches `AGENT_WEBHOOK_SECRET` in socket server
- Check that the socket server sends `Authorization: Bearer <token>` header

### Messages not reaching OpenClaw

- Verify `endpoint_url` in the agents table is correct
- Check network connectivity: can socket server reach OpenClaw host?
- Check firewall: is port 18789 open?

### Responses not appearing in Multiply

- Check callback URL is correct
- Verify socket server's `/api/agents/callback` is working
- Check OpenClaw logs for callback errors

### Agent replies are delayed

- OpenClaw processes messages asynchronously
- Check model latency and token limits
- Consider enabling streaming (future feature)

## Network Topology

### Simple (same network)

```
[Vercel]                [Railway]              [OpenClaw Server]
Next.js App  ←—WS—→  Socket Server  ←—HTTP—→  Gateway:18789
                           ↑                        ↑
                     Railway Postgres        Agent Workspaces
```

### With Tailscale (secure tunnel)

```
[Vercel]          [Railway]                [Tailscale Network]
Next.js  ←—WS—→  Socket Server  ←—HTTP—→  OpenClaw (100.x.x.x:18789)
```

## Multi-Agent Setup

For multiple agents on different OpenClaw instances:

```json5
// openclaw.json on Server A (Jarvis)
{
  channels: {
    multiply: {
      agentId: "jarvis",
      socketServerUrl: "https://multiply-socket.railway.app"
    }
  }
}

// openclaw.json on Server B (Harvey)
{
  channels: {
    multiply: {
      agentId: "harvey",
      socketServerUrl: "https://multiply-socket.railway.app"
    }
  }
}
```

Then in your Multiply database:

```sql
UPDATE agents SET endpoint_url = 'http://server-a:18789/multiply' WHERE slug = 'jarvis';
UPDATE agents SET endpoint_url = 'http://server-b:18789/multiply' WHERE slug = 'harvey';
```

## Security Checklist

- [ ] Use HTTPS for socket server
- [ ] Use strong random secret (32+ bytes)
- [ ] Restrict OpenClaw port access via firewall
- [ ] Consider Tailscale for private networking
- [ ] Don't commit secrets to git
- [ ] Use environment variables for all secrets
