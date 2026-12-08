import "dotenv/config";
import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  try {
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS idx_knowledge_record_fts
      ON "KnowledgeRecord" USING GIN (
        to_tsvector(
          'english',
          coalesce(title, '') || ' ' || coalesce(explanation, '') || ' ' || coalesce(content, '')
        )
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS idx_knowledge_embedding_cosine
      ON "KnowledgeEmbedding" USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50);
    `);
    console.log("Verified FTS GIN and pgvector cosine indexes.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Failed to create retrieval indexes:", err);
  process.exit(1);
});
