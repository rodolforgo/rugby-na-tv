import type {
  ApiGame,
  Broadcast,
  BroadcastCompareResult,
  GameData,
  GameWithChannels,
  GameWithVotes,
  RoninApiResponse,
} from "@/domain/games/games.types";
import type { CreateUserGameData } from "@/domain/games/games.schema";
import votes from "@/models/votes";
import users from "@/models/users";
import { translateTeamName, tokenMatch } from "@/domain/games/translations";
import { db } from "@/infra/database";
import { gamesSchema } from "@/infra/database/schema/games";
import { channelsSchema } from "@/infra/database/schema/channels";
import { gameChannelsSchema } from "@/infra/database/schema/gameChannels";
import { syncLogsSchema } from "@/infra/database/schema/syncLogs";
import { broadcastLogsSchema } from "@/infra/database/schema/broadcastLogs";
import { and, eq, gte, lt, desc } from "drizzle-orm";
import { ValidationError, UnauthorizedError } from "@/infra/errors";

const RUGBY_API_BASE_URL = "https://v1.rugby.api-sports.io";

async function fetchByDate(date: string): Promise<GameData[]> {
  const response = await fetch(`${RUGBY_API_BASE_URL}/games?date=${date}`, {
    headers: {
      "x-apisports-key": process.env.RUGBY_API_KEY as string,
    },
  });

  const data: { response: ApiGame[] } = await response.json();

  return data.response.map((game) => ({
    apiId: game.id,
    date: game.date,
    timestamp: game.timestamp,
    country: { name: game.country.name, flag: game.country.flag },
    league: { name: game.league.name, logo: game.league.logo },
    teams: {
      home: { name: game.teams.home.name, logo: game.teams.home.logo },
      away: { name: game.teams.away.name, logo: game.teams.away.logo },
    },
    scores: {
      home: game.scores.home,
      away: game.scores.away,
    },
  }));
}

async function createGame(data: GameData) {
  const [created] = await db
    .insert(gamesSchema)
    .values({
      apiId: data.apiId,
      date: new Date(data.date),
      timestamp: data.timestamp,
      countryName: data.country.name,
      countryFlag: data.country.flag,
      leagueName: data.league.name,
      leagueLogo: data.league.logo,
      homeTeamName: data.teams.home.name,
      homeTeamLogo: data.teams.home.logo,
      awayTeamName: data.teams.away.name,
      awayTeamLogo: data.teams.away.logo,
      scoresHome: data.scores.home,
      scoresAway: data.scores.away,
    })
    .onConflictDoUpdate({
      target: gamesSchema.apiId,
      set: {
        countryFlag: data.country.flag,
        leagueLogo: data.league.logo,
        homeTeamLogo: data.teams.home.logo,
        awayTeamLogo: data.teams.away.logo,
        scoresHome: data.scores.home,
        scoresAway: data.scores.away,
        updated_at: new Date(),
      },
    })
    .returning();
  return created;
}

async function saveGames(gamesList: GameData[]): Promise<void> {
  for (const game of gamesList) {
    await createGame(game);
  }
}

async function syncByDate(date: string) {
  const gamesList = await fetchByDate(date);
  await saveGames(gamesList);

  const [log] = await db.insert(syncLogsSchema).values({ syncedDate: date, gamesTotal: gamesList.length, status: "success" }).returning();

  return { date, gamesTotal: gamesList.length, syncedAt: log.created_at };
}

async function listForDisplay(): Promise<GameWithChannels[]> {
  const today = new Date();
  const brDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(today);
  const brMidnight = new Date(`${brDateStr}T03:00:00Z`);

  const start = new Date(brMidnight);
  start.setUTCDate(start.getUTCDate() - 1);

  const end = new Date(brMidnight);
  end.setUTCDate(end.getUTCDate() + 2);

  const rows = await db.query.gamesSchema.findMany({
    where: (g, { and, gte, lt }) => and(gte(g.date, start), lt(g.date, end)),
    orderBy: (g, { asc }) => [asc(g.date)],
    with: {
      gameChannels: {
        with: { channel: true },
      },
    },
  });

  return rows.map((game) => ({
    id: game.id,
    date: game.date,
    leagueName: game.leagueName,
    countryName: game.countryName,
    countryFlag: game.countryFlag ?? null,
    homeTeamName: game.homeTeamName,
    homeTeamLogo: game.homeTeamLogo ?? null,
    awayTeamName: game.awayTeamName,
    awayTeamLogo: game.awayTeamLogo ?? null,
    scoresHome: game.scoresHome,
    scoresAway: game.scoresAway,
    createdByUserId: game.createdByUserId ?? null,
    channels: game.gameChannels.map((gc) => ({
      id: gc.channel.id,
      name: gc.channel.name,
      logo: gc.channel.logo,
      url: gc.channel.url,
      voteable: gc.voteable,
    })),
  }));
}

async function findById(id: string) {
  return await db.query.gamesSchema.findFirst({
    where: (games, { eq }) => eq(games.id, id),
  });
}

async function getGameById(id: string) {
  const game = await findById(id);

  if (!game) {
    throw new ValidationError("Jogo não encontrado.", { action: "Verifique o id informado." });
  }

  return game;
}

async function findByApiId(apiId: number) {
  return await db.query.gamesSchema.findFirst({
    where: (games, { eq }) => eq(games.apiId, apiId),
  });
}

async function findGamesByDate(date: string) {
  const start = new Date(`${date}T03:00:00Z`);
  const end = new Date(`${date}T03:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);

  return await db
    .select()
    .from(gamesSchema)
    .where(and(gte(gamesSchema.date, start), lt(gamesSchema.date, end)));
}

async function getLastSync() {
  return await db.query.syncLogsSchema.findFirst({
    orderBy: [desc(syncLogsSchema.created_at)],
  });
}

async function fetchBroadcastsByDate(date: string): Promise<Broadcast[]> {
  const url = `https://api2.roninmedia.io/2/fixtures/grouped?token=${process.env.RONIN_API_TOKEN}&day=${date}&dayBreakHour=0&tz=America/Sao_Paulo&sportId=8`;
  const response = await fetch(url);
  const data: RoninApiResponse = await response.json();

  return (data?.[0]?.sports?.[0] ?? []).flatMap((day) =>
    day.sports.flatMap((sport) =>
      sport.leagues.flatMap((league) =>
        [...(league.oldFixtures ?? []), ...(league.fixtures ?? [])].map((f) => ({
          id: f.fixture_id,
          date: f.date,
          homeTeam: f.home_team ?? "",
          visitingTeam: f.visiting_team ?? "",
          league: f.league ?? "",
          channels: (f.channels ?? []).map((c) => ({ name: c.name })),
        })),
      ),
    ),
  );
}

async function findOrCreateChannel(name: string): Promise<string> {
  const existing = await db.query.channelsSchema.findFirst({
    where: (c, { eq }) => eq(c.name, name),
  });

  if (existing) return existing.id;

  const [created] = await db.insert(channelsSchema).values({ name }).returning();
  return created.id;
}

function normalize(s: string): string {
  return s.toLowerCase().trim();
}

function scoreMatch(broadcast: Broadcast, game: { homeTeamName: string; awayTeamName: string; leagueName: string; date: Date }): number {
  let score = 0;
  const partial = (a: string, b: string) => normalize(a).includes(normalize(b)) || normalize(b).includes(normalize(a));
  const teamMatch = (broadcastName: string, dbName: string) =>
    partial(broadcastName, dbName) || translateTeamName(broadcastName) === translateTeamName(dbName);

  if (teamMatch(broadcast.homeTeam, game.homeTeamName)) score++;
  if (teamMatch(broadcast.visitingTeam, game.awayTeamName)) score++;
  if (partial(broadcast.league, game.leagueName) || tokenMatch(broadcast.league, game.leagueName)) score++;

  const bDate = new Date(broadcast.date);
  const broadcastHour = bDate.getUTCHours().toString().padStart(2, "0");
  const broadcastMinute = bDate.getUTCMinutes().toString().padStart(2, "0");
  const dbHour = game.date.getUTCHours().toString().padStart(2, "0");
  const dbMinute = game.date.getUTCMinutes().toString().padStart(2, "0");
  if (`${broadcastHour}:${broadcastMinute}` === `${dbHour}:${dbMinute}`) score++;

  return score;
}

async function compareBroadcasts(date: string): Promise<BroadcastCompareResult> {
  const MATCH_SCORE_THRESHOLD = 3;
  const AMBIGUOUS_MATCH_SCORE = 2;

  type GameRow = typeof gamesSchema.$inferSelect;

  function broadcastHasTeams(broadcast: Broadcast): boolean {
    return broadcast.homeTeam !== "" && broadcast.visitingTeam !== "";
  }

  function findExactGame(broadcast: Broadcast, candidates: GameRow[]): GameRow | undefined {
    if (broadcastHasTeams(broadcast)) {
      return candidates.find(
        (g) =>
          normalize(broadcast.homeTeam) === normalize(g.homeTeamName) && normalize(broadcast.visitingTeam) === normalize(g.awayTeamName),
      );
    }

    return candidates.find(
      (g) => g.homeTeamName === "" && g.awayTeamName === "" && normalize(g.leagueName) === normalize(broadcast.league),
    );
  }

  function findBestFuzzyGame(broadcast: Broadcast, candidates: GameRow[]): { game: GameRow | undefined; score: number } {
    let bestScore = 0;
    let bestGame: GameRow | undefined;

    for (const candidate of candidates) {
      const score = scoreMatch(broadcast, candidate);
      if (score > bestScore) {
        bestScore = score;
        bestGame = candidate;
      }
    }

    return { game: bestGame, score: bestScore };
  }

  function broadcastDate(broadcast: Broadcast): Date | undefined {
    const parsed = new Date(broadcast.date);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }

  async function attachChannels(gameId: string, channels: Broadcast["channels"]): Promise<void> {
    for (const channel of channels) {
      const channelId = await findOrCreateChannel(channel.name);
      await db.insert(gameChannelsSchema).values({ gameId, channelId }).onConflictDoNothing();
    }
  }

  async function createGameFromBroadcast(broadcast: Broadcast): Promise<GameRow> {
    const parsed = broadcastDate(broadcast);
    const [created] = await db
      .insert(gamesSchema)
      .values({
        date: parsed ?? new Date(),
        timestamp: parsed ? Math.floor(parsed.getTime() / 1000) : 0,
        homeTeamName: broadcast.homeTeam,
        awayTeamName: broadcast.visitingTeam,
        leagueName: broadcast.league,
        countryName: "",
      })
      .returning();
    return created;
  }

  const [broadcasts, dbGames] = await Promise.all([fetchBroadcastsByDate(date), findGamesByDate(date)]);
  const dbGamesTotal = dbGames.length;

  const unmatched: BroadcastCompareResult["unmatched"] = [];
  let matched = 0;
  let created = 0;

  for (const broadcast of broadcasts) {
    let game = findExactGame(broadcast, dbGames);

    if (!game && broadcastHasTeams(broadcast)) {
      const fuzzy = findBestFuzzyGame(broadcast, dbGames);
      if (fuzzy.score >= MATCH_SCORE_THRESHOLD) {
        game = fuzzy.game;
      } else if (fuzzy.score === AMBIGUOUS_MATCH_SCORE) {
        unmatched.push({ homeTeam: broadcast.homeTeam, visitingTeam: broadcast.visitingTeam, league: broadcast.league });
        continue;
      }
    }

    if (game) {
      matched++;

      const roninDate = broadcastDate(broadcast);
      if (roninDate) {
        await db
          .update(gamesSchema)
          .set({ date: roninDate, timestamp: Math.floor(roninDate.getTime() / 1000) })
          .where(eq(gamesSchema.id, game.id));
      }

      await attachChannels(game.id, broadcast.channels);
    } else {
      const newGame = await createGameFromBroadcast(broadcast);
      dbGames.push(newGame);
      await attachChannels(newGame.id, broadcast.channels);
      created++;
    }
  }

  const result = { date, roninTotal: broadcasts.length, dbGamesTotal, matched, created, unmatched };

  await db.insert(broadcastLogsSchema).values({
    syncedDate: date,
    roninTotal: result.roninTotal,
    dbGamesTotal: result.dbGamesTotal,
    matched: result.matched,
    created: result.created,
    unmatched: result.unmatched,
  });

  return result;
}

async function createUserGame(userId: string, data: CreateUserGameData) {
  await users.getUserById(userId);

  const date = new Date(`${data.date}T${data.time}:00-03:00`);

  if (Number.isNaN(date.getTime())) {
    throw new ValidationError("Data ou hora inválida.", { action: "Use o formato YYYY-MM-DD para data e HH:MM para hora." });
  }

  const brDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const todayBRT = new Date(`${brDateStr}T00:00:00-03:00`);
  if (date < todayBRT) {
    throw new ValidationError("Não é possível adicionar jogos com data anterior à atual.", {
      action: "Informe uma data de hoje ou futura.",
    });
  }

  const [game] = await db
    .insert(gamesSchema)
    .values({
      date,
      timestamp: Math.floor(date.getTime() / 1000),
      homeTeamName: data.homeTeamName,
      awayTeamName: data.awayTeamName,
      leagueName: data.leagueName,
      countryName: "",
      createdByUserId: userId,
    })
    .returning();

  const channelId = await findOrCreateChannel(data.channelName);
  await db.insert(gameChannelsSchema).values({ gameId: game.id, channelId, voteable: false }).onConflictDoNothing();

  return game;
}

async function deleteUserGame(userId: string, gameId: string) {
  const game = await getGameById(gameId);

  if (!game.createdByUserId) {
    throw new UnauthorizedError("Não é possível deletar jogos sincronizados pela plataforma.");
  }

  const isCreator = game.createdByUserId === userId;
  const isAdmin = await users.hasFeature(userId, "delete:any_user_game");

  if (!isCreator && !isAdmin) {
    throw new UnauthorizedError("Você não tem permissão para deletar este jogo.");
  }

  await db.delete(gamesSchema).where(eq(gamesSchema.id, gameId));
}

async function listByUser(userId: string): Promise<GameWithChannels[]> {
  const rows = await db.query.gamesSchema.findMany({
    where: (g, { eq }) => eq(g.createdByUserId, userId),
    orderBy: (g, { desc }) => [desc(g.date)],
    with: { gameChannels: { with: { channel: true } } },
  });

  return rows.map((game) => ({
    id: game.id,
    date: game.date,
    leagueName: game.leagueName,
    countryName: game.countryName,
    countryFlag: game.countryFlag ?? null,
    homeTeamName: game.homeTeamName,
    homeTeamLogo: game.homeTeamLogo ?? null,
    awayTeamName: game.awayTeamName,
    awayTeamLogo: game.awayTeamLogo ?? null,
    scoresHome: game.scoresHome,
    scoresAway: game.scoresAway,
    createdByUserId: game.createdByUserId ?? null,
    channels: game.gameChannels.map((gc) => ({
      id: gc.channel.id,
      name: gc.channel.name,
      logo: gc.channel.logo,
      url: gc.channel.url,
      voteable: gc.voteable,
    })),
  }));
}

async function getLastBroadcastLog() {
  return await db.query.broadcastLogsSchema.findFirst({
    orderBy: [desc(broadcastLogsSchema.created_at)],
  });
}

async function listWithVotesForDisplay(voterId?: string): Promise<GameWithVotes[]> {
  const [gamesList, allChannels] = await Promise.all([listForDisplay(), db.query.channelsSchema.findMany()]);

  const gameIds = gamesList.map((g) => g.id);
  const [voteCounts, userVoteMap] = await Promise.all([
    votes.getForGames(gameIds),
    voterId ? votes.getVoterVotesForGames(voterId, gameIds) : Promise.resolve({} as Record<string, Record<string, "upvote" | "downvote">>),
  ]);

  return gamesList.map((game) => {
    const nonVoteableIds = new Set(game.channels.filter((c) => !c.voteable).map((c) => c.id));
    return {
      ...game,
      allChannels: allChannels
        .filter((channel) => !nonVoteableIds.has(channel.id))
        .map((channel) => ({
          ...channel,
          upvoteCount: voteCounts[game.id]?.[channel.id]?.upvoteCount ?? 0,
          downvoteCount: voteCounts[game.id]?.[channel.id]?.downvoteCount ?? 0,
          userVote: (userVoteMap[game.id]?.[channel.id] ?? null) as "upvote" | "downvote" | null,
          isCommunity: !game.channels.some((c) => c.id === channel.id),
        })),
    };
  });
}

const games = {
  listForDisplay,
  listWithVotesForDisplay,
  fetchByDate,
  saveGames,
  createGame,
  findById,
  getGameById,
  findByApiId,
  findGamesByDate,
  syncByDate,
  getLastSync,
  fetchBroadcastsByDate,
  compareBroadcasts,
  getLastBroadcastLog,
  createUserGame,
  deleteUserGame,
  listByUser,
};

export default games;
