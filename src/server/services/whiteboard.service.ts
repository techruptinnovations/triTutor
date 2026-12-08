import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import {
  PersistedVisualEvent,
  VISUAL_EVENT_SCHEMA_VERSION,
  VisualEventInput,
  VisualEventSchema
} from "@/shared/visualContract";

export const BOARD_EVENTS_REDIS_CHANNEL = "framewise:board_events";

export interface BoardBlockSnapshot {
  blockId: string;
  eventType: string;
  payload: Record<string, unknown>;
  highlighted?: boolean;
}

export interface WhiteboardSnapshot {
  blocks: BoardBlockSnapshot[];
  highlightedTarget: string | null;
}

type BoardBroadcastListener = (sessionId: string, events: PersistedVisualEvent[]) => void;

const globalListeners = globalThis as unknown as {
  framewiseBoardListeners?: Set<BoardBroadcastListener>;
};

export function registerBoardBroadcastListener(listener: BoardBroadcastListener): () => void {
  if (!globalListeners.framewiseBoardListeners) {
    globalListeners.framewiseBoardListeners = new Set();
  }
  globalListeners.framewiseBoardListeners.add(listener);
  return () => {
    globalListeners.framewiseBoardListeners?.delete(listener);
  };
}

export const whiteboardService = {
  async appendEvents(sessionId: string, rawEvents: unknown[]): Promise<PersistedVisualEvent[]> {
    const validated: VisualEventInput[] = rawEvents.map((evt) => VisualEventSchema.parse(evt));
    if (validated.length === 0) return [];

    const persisted = await prisma.$transaction(async (tx) => {
      const stateRow = await tx.whiteboardState.upsert({
        where: { sessionId },
        update: {},
        create: {
          sessionId,
          lastSequenceNumber: 0,
          snapshot: { blocks: [], highlightedTarget: null }
        }
      });

      const snapshot = (stateRow.snapshot as unknown as WhiteboardSnapshot) || {
        blocks: [],
        highlightedTarget: null
      };
      let seq = stateRow.lastSequenceNumber;
      const inserted: PersistedVisualEvent[] = [];

      for (const evt of validated) {
        seq += 1;
        if (evt.type === "clear_board") {
          snapshot.blocks = [];
          snapshot.highlightedTarget = null;
        } else if (evt.type === "remove_block") {
          snapshot.blocks = snapshot.blocks.filter((b) => b.blockId !== evt.payload.blockId);
        } else if (evt.type === "highlight") {
          snapshot.highlightedTarget = evt.payload.target;
          snapshot.blocks = snapshot.blocks.map((b) => ({
            ...b,
            highlighted:
              b.blockId === evt.payload.target ||
              JSON.stringify(b.payload).toLowerCase().includes(evt.payload.target.toLowerCase())
          }));
        } else {
          const blockId =
            (evt.payload as { blockId?: string }).blockId || `blk-${seq}`;
          const existingIdx = snapshot.blocks.findIndex((b) => b.blockId === blockId);
          const block: BoardBlockSnapshot = {
            blockId,
            eventType: evt.type,
            payload: { ...evt.payload, blockId } as Record<string, unknown>
          };
          if (existingIdx >= 0) {
            snapshot.blocks[existingIdx] = block;
          } else {
            snapshot.blocks.push(block);
          }
        }

        const row = await tx.whiteboardEvent.create({
          data: {
            sessionId,
            sequenceNumber: seq,
            schemaVersion: VISUAL_EVENT_SCHEMA_VERSION,
            eventType: evt.type,
            payload: evt.payload as Prisma.InputJsonValue
          }
        });

        inserted.push({
          id: row.id,
          sessionId: row.sessionId,
          sequenceNumber: row.sequenceNumber,
          schemaVersion: row.schemaVersion,
          eventType: row.eventType as PersistedVisualEvent["eventType"],
          payload: row.payload as PersistedVisualEvent["payload"],
          createdAt: row.createdAt.toISOString()
        });
      }

      await tx.whiteboardState.update({
        where: { sessionId },
        data: {
          lastSequenceNumber: seq,
          snapshot: snapshot as unknown as Prisma.InputJsonValue
        }
      });

      return inserted;
    });

    globalListeners.framewiseBoardListeners?.forEach((fn) => fn(sessionId, persisted));
    getRedis()
      .publish(BOARD_EVENTS_REDIS_CHANNEL, JSON.stringify({ sessionId, events: persisted }))
      .catch(() => undefined);
    return persisted;
  },

  async getBoardState(sessionId: string) {
    const state = await prisma.whiteboardState.findUnique({ where: { sessionId } });
    return (
      state ?? {
        sessionId,
        lastSequenceNumber: 0,
        snapshot: { blocks: [], highlightedTarget: null }
      }
    );
  },

  async getBoardEvents(sessionId: string, afterSequence = 0): Promise<PersistedVisualEvent[]> {
    const rows = await prisma.whiteboardEvent.findMany({
      where: { sessionId, sequenceNumber: { gt: afterSequence } },
      orderBy: { sequenceNumber: "asc" }
    });
    return rows.map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      sequenceNumber: r.sequenceNumber,
      schemaVersion: r.schemaVersion,
      eventType: r.eventType as PersistedVisualEvent["eventType"],
      payload: r.payload as PersistedVisualEvent["payload"],
      createdAt: r.createdAt.toISOString()
    }));
  }
};
