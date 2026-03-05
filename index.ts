import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";
import { multiplyPlugin } from "./src/channel.js";
import { setMultiplyRuntime } from "./src/runtime.js";
import { handleMultiplyWebhookRequest } from "./src/monitor.js";

const plugin = {
  id: "multiply",
  name: "Multiply",
  description: "OpenClaw channel connector for the Multiply agent platform",
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    setMultiplyRuntime(api.runtime);
    api.registerChannel({ plugin: multiplyPlugin });
    api.registerHttpHandler(handleMultiplyWebhookRequest);
  },
};

export default plugin;
