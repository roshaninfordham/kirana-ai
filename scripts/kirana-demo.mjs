import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import process from "node:process";

const startPort = Number(process.env.PORT || 5173);
const startApiPort = Number(process.env.API_PORT || 8787);
const openBrowser = process.env.OPEN_BROWSER !== "0";
const openSimulator = process.env.OPEN_SIMULATOR !== "0";
const phoneMode = process.env.PHONE === "1";
const onlineMode = process.env.ONLINE === "1";
const staticMode = process.env.STATIC_SERVER === "1";
const tunnelProvider = process.env.TUNNEL_PROVIDER || "localhostrun";

function isPortFree(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

async function findFreePort(from, host) {
  for (let port = from; port < from + 80; port += 1) {
    if (await isPortFree(port, host)) {
      return port;
    }
  }
  throw new Error(`No free port found from ${from} to ${from + 79}`);
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.stdio ?? "pipe"
  });
}

function commandExists(command) {
  return run("bash", ["-lc", `command -v ${command} >/dev/null 2>&1`]).status === 0;
}

function localToolPath(name) {
  return process.platform === "win32" ? `.tools/${name}.exe` : `.tools/${name}`;
}

function nodeBinPath(name) {
  return process.platform === "win32" ? `node_modules/.bin/${name}.cmd` : `node_modules/.bin/${name}`;
}

function cloudflaredDownloadUrl() {
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  if (process.platform === "darwin") {
    return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-${arch}.tgz`;
  }
  if (process.platform === "linux") {
    return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}`;
  }
  if (process.platform === "win32") {
    return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe`;
  }
  throw new Error(`Unsupported platform for automatic cloudflared download: ${process.platform}`);
}

function ensureCloudflared() {
  if (commandExists("cloudflared")) {
    return "cloudflared";
  }

  const binary = localToolPath("cloudflared");
  if (existsSync(binary)) {
    return binary;
  }

  const url = cloudflaredDownloadUrl();
  console.log("");
  console.log("cloudflared was not found. Downloading a local copy for public demo tunnel...");

  const install =
    process.platform === "darwin"
      ? `mkdir -p .tools && curl -fsSL ${url} | tar -xz -C .tools && chmod +x .tools/cloudflared`
      : process.platform === "win32"
        ? `mkdir .tools 2>NUL || true && curl -fsSL -o ${binary} ${url}`
        : `mkdir -p .tools && curl -fsSL -o ${binary} ${url} && chmod +x ${binary}`;

  const result = run("bash", ["-lc", install], { stdio: "inherit" });
  if (result.status !== 0 || !existsSync(binary)) {
    throw new Error("Could not install cloudflared automatically. Install it manually and re-run make online.");
  }

  return binary;
}

function localtunnelCommand() {
  const localBinary = nodeBinPath("lt");
  if (existsSync(localBinary)) {
    return {
      command: localBinary,
      args: []
    };
  }

  return {
    command: "npx",
    args: ["--yes", "localtunnel"]
  };
}

function xcodeDeveloperDir() {
  const result = run("xcode-select", ["-p"]);
  return result.status === 0 ? result.stdout.trim() : "";
}

function hasSimctl() {
  return run("xcrun", ["simctl", "help"]).status === 0;
}

async function waitForHttp(url, timeoutMs = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Retry until Vite is ready.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForPublicHttp(url, provider, timeoutMs = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (provider === "cloudflare" && commandExists("curl")) {
      const result = run("curl", [
        "-fsS",
        "--max-time",
        "12",
        "--doh-url",
        "https://1.1.1.1/dns-query",
        "-o",
        "/dev/null",
        url
      ]);
      if (result.status === 0) return;
    } else {
      try {
        const response = await fetch(url);
        if (response.ok) return;
      } catch {
        // Retry until the public tunnel is reachable.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for public URL ${url}`);
}

async function fetchText(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function localtunnelPassword() {
  const text = await fetchText("https://loca.lt/mytunnelpassword");
  return text?.trim() || null;
}

function openUrl(url) {
  if (process.platform === "darwin") {
    run("open", [url], { stdio: "ignore" });
    return;
  }
  if (process.platform === "win32") {
    run("cmd", ["/c", "start", "", url], { stdio: "ignore" });
    return;
  }
  run("xdg-open", [url], { stdio: "ignore" });
}

function waitForTunnelUrl(tunnel, pattern, provider, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${provider} tunnel URL.`));
    }, timeoutMs);

    const inspect = (chunk) => {
      const text = chunk.toString();
      const match = text.match(pattern);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    };

    tunnel.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      inspect(chunk);
    });

    tunnel.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
      inspect(chunk);
    });

    tunnel.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Cloudflare Tunnel exited before URL was ready. Exit code: ${code ?? "unknown"}`));
    });
  });
}

function spawnTunnel(provider, localUrl, port) {
  if (provider === "localhostrun") {
    return {
      provider: "localhostrun",
      child: spawn(
        "ssh",
        [
          "-T",
          "-o",
          "StrictHostKeyChecking=no",
          "-o",
          "UserKnownHostsFile=/dev/null",
          "-o",
          "ServerAliveInterval=30",
          "-R",
          `80:localhost:${port}`,
          "nokey@localhost.run"
        ],
        {
          stdio: ["inherit", "pipe", "pipe"]
        }
      ),
      pattern: /https:\/\/[a-zA-Z0-9-]+\.lhr\.life/
    };
  }

  if (provider === "cloudflare") {
    const cloudflared = ensureCloudflared();
    return {
      provider: "cloudflare",
      child: spawn(cloudflared, ["tunnel", "--url", localUrl], {
        stdio: ["inherit", "pipe", "pipe"]
      }),
      pattern: /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/
    };
  }

  if (provider === "localtunnel") {
    const command = localtunnelCommand();
    return {
      provider: "localtunnel",
      child: spawn(command.command, [...command.args, "--port", String(port)], {
        stdio: ["inherit", "pipe", "pipe"]
      }),
      pattern: /https:\/\/[a-zA-Z0-9-]+\.loca\.lt/
    };
  }

  throw new Error(`Unknown tunnel provider: ${provider}`);
}

async function startOnlineTunnel(localUrl, port) {
  const providerOrders = {
    auto: ["localhostrun", "cloudflare", "localtunnel"],
    localhostrun: ["localhostrun", "cloudflare", "localtunnel"],
    cloudflare: ["cloudflare", "localhostrun", "localtunnel"],
    localtunnel: ["localtunnel", "localhostrun", "cloudflare"]
  };
  const providers = providerOrders[tunnelProvider] || [tunnelProvider, "localhostrun", "cloudflare", "localtunnel"];

  let lastError = null;
  for (const provider of providers) {
    let candidate = null;
    try {
      console.log("");
      console.log(`Starting ${provider} public tunnel...`);
      candidate = spawnTunnel(provider, localUrl, port);
      const url = await waitForTunnelUrl(candidate.child, candidate.pattern, provider);
      return {
        ...candidate,
        url
      };
    } catch (error) {
      candidate?.child.kill("SIGTERM");
      lastError = error;
      console.log(`${provider} tunnel did not become ready: ${error instanceof Error ? error.message : error}`);
    }
  }

  throw lastError ?? new Error("No public tunnel provider became ready.");
}

function lanIpv4Address() {
  const interfaces = os.networkInterfaces();
  const preferredNames = ["en0", "en1"];

  for (const name of preferredNames) {
    const address = interfaces[name]?.find((entry) => entry.family === "IPv4" && !entry.internal);
    if (address?.address) return address.address;
  }

  const addresses = Object.values(interfaces)
    .flat()
    .filter((entry) => entry?.family === "IPv4" && !entry.internal)
    .map((entry) => entry?.address)
    .filter(Boolean);

  return addresses[0] ?? "localhost";
}

function chooseIphoneSimulator() {
  const booted = run("xcrun", ["simctl", "list", "devices", "booted", "--json"]);
  if (booted.status === 0) {
    const devices = Object.values(JSON.parse(booted.stdout).devices ?? {}).flat();
    const iphone = devices.find((device) => device.name?.includes("iPhone") && device.state === "Booted");
    if (iphone) return iphone.udid;
  }

  const available = run("xcrun", ["simctl", "list", "devices", "available", "--json"]);
  if (available.status !== 0) return null;
  const devices = Object.values(JSON.parse(available.stdout).devices ?? {}).flat();
  const preferred = devices.find(
    (device) => device.name?.includes("iPhone") && device.isAvailable && device.state === "Shutdown"
  );
  return preferred?.udid ?? null;
}

function printSimulatorSetupHelp() {
  const developerDir = xcodeDeveloperDir();
  console.log("");
  console.log("iOS Simulator is not available from the current developer tools.");
  if (developerDir) {
    console.log(`Current developer directory: ${developerDir}`);
  }
  console.log("");
  console.log("Fix:");
  console.log("  1. Install full Xcode from the App Store.");
  console.log("  2. Open Xcode once and accept/install required components.");
  console.log("  3. Install an iOS Simulator runtime in Xcode > Settings > Platforms.");
  console.log("  4. Select full Xcode for command-line tools:");
  console.log("     sudo xcode-select -s /Applications/Xcode.app/Contents/Developer");
  console.log("  5. Re-run: make ios");
  console.log("");
}

async function openInSimulator(url) {
  if (process.platform !== "darwin") {
    console.log("iOS Simulator is only available on macOS. Use the browser URL below.");
    return;
  }

  if (!commandExists("xcrun") || !hasSimctl()) {
    printSimulatorSetupHelp();
    console.log("iOS Simulator not available on this machine. Use the browser URL below.");
    return;
  }

  const udid = chooseIphoneSimulator();
  if (!udid) {
    console.log("");
    console.log("No available iPhone simulator device was found.");
    console.log("Open Xcode > Settings > Platforms and install an iOS runtime, then run:");
    console.log("  xcrun simctl create Kirana-iPhone com.apple.CoreSimulator.SimDeviceType.iPhone-15 <runtime-id>");
    console.log("");
    console.log("Use the browser URL below for now.");
    return;
  }

  run("open", ["-a", "Simulator"], { stdio: "ignore" });
  run("xcrun", ["simctl", "boot", udid], { stdio: "ignore" });
  await new Promise((resolve) => setTimeout(resolve, 2200));
  const result = run("xcrun", ["simctl", "openurl", udid, url]);
  if (result.status === 0) {
    console.log("Opened Kirana AI in iOS Simulator.");
  } else {
    console.log("Could not open iOS Simulator automatically. Use the browser URL below.");
  }
}

const port = await findFreePort(startPort, staticMode ? "127.0.0.1" : "0.0.0.0");
const apiPort = staticMode ? port : await findFreePort(startApiPort, "127.0.0.1");
const localUrl = `http://localhost:${port}/`;
const simulatorUrl = `http://127.0.0.1:${port}/`;
const phoneUrl = `http://${lanIpv4Address()}:${port}/`;
const apiTarget = `http://127.0.0.1:${apiPort}`;
const agentRunUrl = "/api/agent/run";
const agentStreamUrl = "/api/agent/stream";
let tunnel = null;

console.log("");
console.log("Starting Kirana AI demo...");
console.log(`App port: ${port}`);
console.log(`API port: ${apiPort}`);
console.log(`URL:      ${localUrl}`);
if (staticMode) {
  console.log("Mode:     production static app + local API");
}
if (phoneMode) {
  console.log(`iPhone:   ${phoneUrl}`);
}
if (onlineMode) {
  console.log("Online:   starting tunnel after local app is ready");
}
console.log("");

const api = spawn(process.execPath, ["scripts/local-api.mjs"], {
  stdio: ["inherit", "pipe", "pipe"],
  env: {
    ...process.env,
    LOCAL_API_PORT: String(apiPort),
    LOCAL_API_HOST: process.env.LOCAL_API_HOST ?? "127.0.0.1",
    STATIC_DIR: staticMode ? process.env.STATIC_DIR ?? "dist" : process.env.STATIC_DIR ?? ""
  }
});

api.stdout.on("data", (chunk) => process.stdout.write(chunk));
api.stderr.on("data", (chunk) => process.stderr.write(chunk));

let vite = null;
if (!staticMode) {
  vite = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "--host", "0.0.0.0", "--port", String(port), "--strictPort"],
    {
      stdio: ["inherit", "pipe", "pipe"],
      env: {
        ...process.env,
        VITE_AGENT_MODE: process.env.VITE_AGENT_MODE ?? "real",
        VITE_AGENT_RUN_URL: process.env.VITE_AGENT_RUN_URL ?? agentRunUrl,
        VITE_AGENT_STREAM_URL: process.env.VITE_AGENT_STREAM_URL ?? agentStreamUrl,
        VITE_LOCAL_API_TARGET: process.env.VITE_LOCAL_API_TARGET ?? apiTarget
      }
    }
  );

  vite.stdout.on("data", (chunk) => process.stdout.write(chunk));
  vite.stderr.on("data", (chunk) => process.stderr.write(chunk));
}

process.on("SIGINT", () => {
  tunnel?.kill("SIGINT");
  api.kill("SIGINT");
  vite?.kill("SIGINT");
});

process.on("SIGTERM", () => {
  tunnel?.kill("SIGTERM");
  api.kill("SIGTERM");
  vite?.kill("SIGTERM");
});

vite?.on("exit", (code) => {
  tunnel?.kill("SIGTERM");
  api.kill("SIGTERM");
  process.exit(code ?? 0);
});

api.on("exit", (code) => {
  if (code && code !== 0) {
    tunnel?.kill("SIGTERM");
    vite?.kill("SIGTERM");
    process.exit(code);
  }
});

await waitForHttp(`http://127.0.0.1:${apiPort}/health`);
await waitForHttp(localUrl);

let onlineUrl = null;
let onlineProvider = null;
let tunnelPassword = null;

if (onlineMode) {
  const startedTunnel = await startOnlineTunnel(localUrl, port);
  tunnel = startedTunnel.child;
  onlineUrl = startedTunnel.url;
  onlineProvider = startedTunnel.provider;
  console.log(`Validating public ${startedTunnel.provider} URL...`);
  await waitForPublicHttp(onlineUrl, startedTunnel.provider, 45000);
  await waitForPublicHttp(new URL("/api/health", onlineUrl).toString(), startedTunnel.provider, 45000);
  if (startedTunnel.provider === "localtunnel") {
    tunnelPassword = await localtunnelPassword();
  }
}

if (openBrowser && !onlineMode) {
  openUrl(localUrl);
}

if (openSimulator) {
  await openInSimulator(simulatorUrl);
}

console.log("");
console.log("Kirana AI is ready for demo.");
console.log(`Open: ${localUrl}`);
if (onlineUrl) {
  console.log(`Online: ${onlineUrl}`);
  console.log("Online mode: open this HTTPS URL from your iPhone on any network.");
  if (onlineProvider === "localtunnel" && tunnelPassword) {
    console.log(`LocalTunnel password if prompted: ${tunnelPassword}`);
  }
  if (openBrowser) {
    openUrl(onlineUrl);
  }
}
if (phoneMode) {
  console.log(`Phone: ${phoneUrl}`);
  console.log("Phone mode: open the Phone URL in iPhone Safari while your Mac and iPhone are on the same Wi-Fi.");
}
console.log("Real mode: NVIDIA LLM + mandatory Firecrawl local API");
console.log("Try:  I want to make butter chicken tonight for four people.");
console.log("Then: Actually two friends are coming. Add one boneless chicken pack and one bone-in pack.");
console.log("");
console.log("Press Ctrl+C to stop.");
