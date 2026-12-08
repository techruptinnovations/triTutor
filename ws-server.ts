import http from "http";
import { parse } from "url";
import IORedis from "ioredis";
import { WebSocket, WebSocketServer } from "ws";
import { prisma } from "./src/lib/db";
import { env } from "./src/lib/env";
import { logger } from "./src/lib/logger";
import { AuthPrincipal, verifySessionToken } from "./src/server/auth";
import { aiOrchestratorService } from "./src/server/services/aiOrchestrator.service";
import { voiceService } from "./src/server/services/voice.service";
import {
  BOARD_EVENTS_REDIS_CHANNEL,
  registerBoardBroadcastListener,
  whiteboardService
} from "./src/server/services/whiteboard.service";

const wsPort = Number(process.env.WS_PORT || 3001);

interface WsClientMsg {
  type: "join" | "reconnect" | "interrupt" | "turn" | "audio_turn";
  sessionId?: string;
  voiceSessionId?: string;
  lastSeenSequence?: number;
  text?: string;
  audioBase64?: string;
  mimeType?: string;
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: true, service: "framewise-ws" }));
});

const wss = new WebSocketServer({ server, path: "/ws/classroom" });
const sessionClients = new Map<string, Set<WebSocket>>();

const broadcastToSession = (sessionId: string, events: unknown[]) => {
  const peers = sessionClients.get(sessionId);
  if (!peers || peers.size === 0) return;
  const msg = JSON.stringify({ type: "board.events", sessionId, events });
  peers.forEach((sock) => {
    if (sock.readyState === WebSocket.OPEN) sock.send(msg);
  });
};

registerBoardBroadcastListener((sessionId, events) => {
  broadcastToSession(sessionId, events);
});

// Subscribe to Redis Pub/Sub so Next.js HTTP route turns also push live to WS clients
const sub = new IORedis(env.redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
  retryStrategy: (times) => (times <= 3 ? times * 500 : null)
});
sub.on("error", () => {
  // Handled cleanly via initial connect catch; prevents unhandled ioredis spam when Redis is offline
});
sub
  .connect()
  .then(() => sub.subscribe(BOARD_EVENTS_REDIS_CHANNEL))
  .catch((err) => {
    logger.warn("ws.redis_pubsub_unavailable", {
      error: err instanceof Error ? err.message : String(err)
    });
  });

sub.on("message", (_channel, raw) => {
  try {
    const parsed = JSON.parse(raw) as { sessionId?: string; events?: unknown[] };
    if (parsed.sessionId && Array.isArray(parsed.events)) {
      broadcastToSession(parsed.sessionId, parsed.events);
    }
  } catch {
    // Ignore malformed pubsub frames
  }
});

wss.on("connection", async (ws, req) => {
  const parsedUrl = parse(req.url || "", true);
  const token = String(parsedUrl.query.token || "");
  let principal: AuthPrincipal | null = null;
  try {
    const claims = await verifySessionToken(token);
    const user = await prisma.user.findUnique({ where: { id: claims.userId } });
    if (!user) throw new Error("User missing");
    principal = {
      ...claims,
      firstName: user.firstName,
      lastName: user.lastName
    };
  } catch {
    ws.send(JSON.stringify({ type: "error", message: "Unauthorized WebSocket connection." }));
    ws.close(4001, "Unauthorized");
    return;
  }

  let joinedSessionId: string | null = null;
  let activeAbort: AbortController | null = null;

  const send = (obj: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  };

  send({ type: "connected", userId: principal.userId });

  ws.on("message", async (raw) => {
    let msg: WsClientMsg;
    try {
      msg = JSON.parse(raw.toString()) as WsClientMsg;
    } catch {
      send({ type: "error", message: "Invalid JSON payload." });
      return;
    }

    try {
      if (msg.type === "interrupt") {
        activeAbort?.abort();
        activeAbort = null;
        send({ type: "tutor.interrupted", sessionId: joinedSessionId });
        return;
      }

      if (!msg.sessionId) {
        send({ type: "error", message: "sessionId is required." });
        return;
      }

      if (msg.type === "join" || msg.type === "reconnect") {
        const detail = await aiOrchestratorService.getSessionDetail(principal!, msg.sessionId);
        joinedSessionId = detail.id;
        if (!sessionClients.has(detail.id)) sessionClients.set(detail.id, new Set());
        sessionClients.get(detail.id)!.add(ws);

        const missedEvents = await whiteboardService.getBoardEvents(
          detail.id,
          msg.lastSeenSequence ?? 0
        );
        send({
          type: msg.type === "reconnect" ? "session.reconnected" : "session.joined",
          sessionId: detail.id,
          state: detail.state,
          boardState: detail.whiteboardState,
          events: missedEvents
        });
        return;
      }

      if (msg.type === "turn" && msg.text) {
        activeAbort?.abort();
        activeAbort = new AbortController();
        const signal = activeAbort.signal;
        send({ type: "tutor.processing" });

        const result = await aiOrchestratorService.handleStudentTurn(principal!, msg.sessionId, {
          text: msg.text,
          inputMode: "text"
        });
        if (!signal.aborted) {
          send({ type: "tutor.message", ...result });
        }
        return;
      }

      if (msg.type === "audio_turn" && msg.voiceSessionId && msg.audioBase64) {
        activeAbort?.abort();
        activeAbort = new AbortController();
        const signal = activeAbort.signal;
        send({ type: "tutor.processing" });

        const result = await voiceService.processAudioTurnFallback(
          principal!,
          msg.voiceSessionId,
          { audioBase64: msg.audioBase64, mimeType: msg.mimeType }
        );
        if (!signal.aborted) {
          send({ type: "tutor.speaking", ...result });
        }
      }
    } catch (err) {
      send({
        type: "error",
        message: err instanceof Error ? err.message : "Classroom operation error."
      });
    }
  });

  ws.on("close", () => {
    activeAbort?.abort();
    if (joinedSessionId) {
      sessionClients.get(joinedSessionId)?.delete(ws);
    }
  });
});

server.listen(wsPort, () => {
  logger.info("framewise.ws_listening", { url: `ws://localhost:${wsPort}/ws/classroom` });
});
