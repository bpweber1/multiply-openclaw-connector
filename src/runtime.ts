import type { OpenClawPluginRuntimeApi } from "openclaw/plugin-sdk";

let runtime: OpenClawPluginRuntimeApi | null = null;

export function setMultiplyRuntime(api: OpenClawPluginRuntimeApi): void {
  runtime = api;
}

export function getMultiplyRuntime(): OpenClawPluginRuntimeApi {
  if (!runtime) {
    throw new Error("Multiply runtime not initialized");
  }
  return runtime;
}
