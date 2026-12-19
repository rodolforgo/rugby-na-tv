import { pgTable, uuid, varchar, timestamp, unique } from "drizzle-orm/pg-core";
import { gamesSchema } from "./games";
import { channelsSchema } from "./channels";

export const gameChannelVotesSchema = pgTable(
  "game_channel_votes",
  {
    id: uuid().defaultRandom().primaryKey(),
    voterId: uuid().notNull(),
    gameId: uuid()
      .notNull()
      .references(() => gamesSchema.id, { onDelete: "cascade" }),
    channelId: uuid()
      .notNull()
      .references(() => channelsSchema.id, { onDelete: "cascade" }),
    voteType: varchar({ length: 10 }).notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [unique().on(t.voterId, t.gameId, t.channelId)],
);
