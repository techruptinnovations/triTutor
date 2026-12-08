import { spawn } from "node:child_process";
import path from "node:path";

const nextCli = path.resolve("node_modules/next/dist/bin/next");
const wsEntry = path.resolve("dist/ws-server.js");

const nextProc = spawn(process.execPath, [nextCli, "start", "-p", process.env.PORT || "3000"], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production" }
});

const wsProc = spawn(process.execPath, [wsEntry], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production" }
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
