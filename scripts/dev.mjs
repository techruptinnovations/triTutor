import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// If a previous production build (`next build`) created .next/BUILD_ID, clear .next so `next dev` starts clean
const nextDir = path.resolve(".next");
if (fs.existsSync(path.join(nextDir, "BUILD_ID"))) {
  fs.rmSync(nextDir, { recursive: true, force: true });
}

const nextCli = path.resolve("node_modules/next/dist/bin/next");
const tsxCli = path.resolve("node_modules/tsx/dist/cli.mjs");

const nextProc = spawn(process.execPath, [nextCli, "dev", "-p", process.env.PORT || "3000"], {
  stdio: "inherit",
  env: process.env
});

const wsProc = spawn(process.execPath, [tsxCli, "watch", "ws-server.ts"], {
  stdio: "inherit",
  env: process.env
});

function shutdown(signal) {
  nextProc.kill(signal);
  wsProc.kill(signal);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
nextProc.on("exit", (code) => {
  wsProc.kill();
  process.exit(code ?? 0);
});
