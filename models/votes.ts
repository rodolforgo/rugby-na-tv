import { db } from "@/infra/database";
import { gameChannelVotesSchema } from "@/infra/database/schema/gameChannelVotes";
import { gamesSchema } from "@/infra/database/schema/games";
import { channelsSchema } from "@/infra/database/schema/channels";
import { ValidationError } from "@/infra/errors";
import { and, eq, inArray, sql } from "drizzle-orm";

async function cast(voterId: string, gameId: string, channelId: string, voteType: "upvote" | "downvote"): Promise<void> {
  const game = await db.query.gamesSchema.findFirst({ where: eq(gamesSchema.id, gameId) });
  if (!game) {
    throw new ValidationError("Jogo não encontrado.", { action: "Verifique o id informado." });
  }

  const channel = await db.query.channelsSchema.findFirst({ where: eq(channelsSchema.id, channelId) });
  if (!channel) {
    throw new ValidationError("Canal não encontrado.", { action: "Verifique o id informado." });
  }

  const existing = await db.query.gameChannelVotesSchema.findFirst({
    where: and(
      eq(gameChannelVotesSchema.voterId, voterId),
      eq(gameChannelVotesSchema.gameId, gameId),
      eq(gameChannelVotesSchema.channelId, channelId),
    ),
  });

  if (existing) {
    await db.delete(gameChannelVotesSchema).where(eq(gameChannelVotesSchema.id, existing.id));
    if (existing.voteType !== voteType) {
      await db.insert(gameChannelVotesSchema).values({ voterId, gameId, channelId, voteType });
    }
    return;
  }

  await db.insert(gameChannelVotesSchema).values({ voterId, gameId, channelId, voteType });
}

async function remove(voterId: string, gameId: string, channelId: string): Promise<void> {
  await db
    .delete(gameChannelVotesSchema)
    .where(
      and(
        eq(gameChannelVotesSchema.voterId, voterId),
        eq(gameChannelVotesSchema.gameId, gameId),
        eq(gameChannelVotesSchema.channelId, channelId),
      ),
    );
}

async function getForGame(gameId: string): Promise<Array<{ channelId: string; upvoteCount: number; downvoteCount: number }>> {
  const rows = await db
    .select({
      channelId: gameChannelVotesSchema.channelId,
      upvoteCount: sql<number>`count(case when ${gameChannelVotesSchema.voteType} = 'upvote' then 1 end)::int`,
      downvoteCount: sql<number>`count(case when ${gameChannelVotesSchema.voteType} = 'downvote' then 1 end)::int`,
    })
    .from(gameChannelVotesSchema)
    .where(eq(gameChannelVotesSchema.gameId, gameId))
    .groupBy(gameChannelVotesSchema.channelId);

  return rows;
}

async function getVoterVotesForGame(voterId: string, gameId: string): Promise<Record<string, "upvote" | "downvote">> {
  const rows = await db.query.gameChannelVotesSchema.findMany({
    where: and(eq(gameChannelVotesSchema.voterId, voterId), eq(gameChannelVotesSchema.gameId, gameId)),
  });

  return Object.fromEntries(rows.map((r) => [r.channelId, r.voteType as "upvote" | "downvote"]));
}

async function getForGames(gameIds: string[]): Promise<Record<string, Record<string, { upvoteCount: number; downvoteCount: number }>>> {
  if (gameIds.length === 0) return {};

  const rows = await db
    .select({
      gameId: gameChannelVotesSchema.gameId,
      channelId: gameChannelVotesSchema.channelId,
      upvoteCount: sql<number>`count(case when ${gameChannelVotesSchema.voteType} = 'upvote' then 1 end)::int`,
      downvoteCount: sql<number>`count(case when ${gameChannelVotesSchema.voteType} = 'downvote' then 1 end)::int`,
    })
    .from(gameChannelVotesSchema)
    .where(inArray(gameChannelVotesSchema.gameId, gameIds))
    .groupBy(gameChannelVotesSchema.gameId, gameChannelVotesSchema.channelId);

  const result: Record<string, Record<string, { upvoteCount: number; downvoteCount: number }>> = {};
  for (const row of rows) {
    if (!result[row.gameId]) result[row.gameId] = {};
    result[row.gameId][row.channelId] = { upvoteCount: row.upvoteCount, downvoteCount: row.downvoteCount };
  }
  return result;
}

async function getVoterVotesForGames(voterId: string, gameIds: string[]): Promise<Record<string, Record<string, "upvote" | "downvote">>> {
  if (gameIds.length === 0) return {};

  const rows = await db.query.gameChannelVotesSchema.findMany({
    where: and(eq(gameChannelVotesSchema.voterId, voterId), inArray(gameChannelVotesSchema.gameId, gameIds)),
  });

  const result: Record<string, Record<string, "upvote" | "downvote">> = {};
  for (const row of rows) {
    if (!result[row.gameId]) result[row.gameId] = {};
    result[row.gameId][row.channelId] = row.voteType as "upvote" | "downvote";
  }
  return result;
}

const votes = { cast, remove, getForGame, getVoterVotesForGame, getForGames, getVoterVotesForGames };

export default votes;
