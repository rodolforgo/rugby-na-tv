import { relations } from "drizzle-orm";
import { gamesSchema } from "./games";
import { channelsSchema } from "./channels";
import { gameChannelsSchema } from "./gameChannels";
import { gameChannelVotesSchema } from "./gameChannelVotes";

export const gamesRelations = relations(gamesSchema, ({ many }) => ({
  gameChannels: many(gameChannelsSchema),
  channelVotes: many(gameChannelVotesSchema),
}));

export const channelsRelations = relations(channelsSchema, ({ many }) => ({
  gameChannels: many(gameChannelsSchema),
  channelVotes: many(gameChannelVotesSchema),
}));

export const gameChannelsRelations = relations(gameChannelsSchema, ({ one }) => ({
  game: one(gamesSchema, { fields: [gameChannelsSchema.gameId], references: [gamesSchema.id] }),
  channel: one(channelsSchema, { fields: [gameChannelsSchema.channelId], references: [channelsSchema.id] }),
}));

export const gameChannelVotesRelations = relations(gameChannelVotesSchema, ({ one }) => ({
  game: one(gamesSchema, { fields: [gameChannelVotesSchema.gameId], references: [gamesSchema.id] }),
  channel: one(channelsSchema, { fields: [gameChannelVotesSchema.channelId], references: [channelsSchema.id] }),
}));
