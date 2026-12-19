import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/infra/database";
import { sessionSchema } from "@/infra/database/schema/sessions";
import { voterIdSchema } from "@/domain/games/games.schema";
import games from "@/models/games";
import users from "@/models/users";
import GamesSection from "./components/GamesSection";

export default async function Home() {
  const cookieStore = await cookies();
  const token = cookieStore.get("session_token")?.value;
  const parsedVoterId = voterIdSchema.safeParse(cookieStore.get("voter_id")?.value);
  const voterId = parsedVoterId.success ? parsedVoterId.data : undefined;

  let userId: string | undefined;

  if (token) {
    const session = await db.query.sessionSchema.findFirst({
      where: and(eq(sessionSchema.sessionToken, token), gt(sessionSchema.expires, new Date())),
    });
    userId = session?.userId;
  }

  const [allGames, canCreateGame, isAdmin] = await Promise.all([
    games.listWithVotesForDisplay(voterId),
    userId ? users.hasFeature(userId, "create:user_game") : Promise.resolve(false),
    userId ? users.hasFeature(userId, "delete:any_user_game") : Promise.resolve(false),
  ]);

  return <GamesSection games={allGames} isLoggedIn={!!userId} userId={userId} canCreateGame={canCreateGame} isAdmin={isAdmin} />;
}
