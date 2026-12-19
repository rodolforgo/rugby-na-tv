ALTER TABLE "user_game_channel_votes" RENAME TO "game_channel_votes";--> statement-breakpoint
ALTER TABLE "game_channel_votes" RENAME COLUMN "userId" TO "voterId";--> statement-breakpoint
ALTER TABLE "game_channel_votes" DROP CONSTRAINT "user_game_channel_votes_userId_gameId_channelId_unique";--> statement-breakpoint
ALTER TABLE "game_channel_votes" DROP CONSTRAINT "user_game_channel_votes_userId_users_id_fk";
--> statement-breakpoint
ALTER TABLE "game_channel_votes" DROP CONSTRAINT "user_game_channel_votes_gameId_games_id_fk";
--> statement-breakpoint
ALTER TABLE "game_channel_votes" DROP CONSTRAINT "user_game_channel_votes_channelId_channels_id_fk";
--> statement-breakpoint
ALTER TABLE "game_channel_votes" ADD CONSTRAINT "game_channel_votes_gameId_games_id_fk" FOREIGN KEY ("gameId") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_channel_votes" ADD CONSTRAINT "game_channel_votes_channelId_channels_id_fk" FOREIGN KEY ("channelId") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_channel_votes" ADD CONSTRAINT "game_channel_votes_voterId_gameId_channelId_unique" UNIQUE("voterId","gameId","channelId");--> statement-breakpoint
DELETE FROM "features" WHERE "name" = 'vote:games';