import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { methodNotAllowedResponse } from "@/infra/errors";
import controller from "@/infra/controller";
import validator from "@/models/validator";
import votes from "@/models/votes";
import { castVoteSchema, voterIdSchema } from "@/domain/games/games.schema";

type RouteContext = { params: Promise<{ id: string }> };

const VOTER_COOKIE_NAME = "voter_id";
const VOTER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const POST = controller.errorHandler(async (req, context) => {
  const { id: gameId } = await (context as RouteContext).params;
  const body = await req.json();
  const { channelId, voteType } = validator.validateBody(castVoteSchema, body);

  const cookieStore = await cookies();
  const existingCookie = cookieStore.get(VOTER_COOKIE_NAME)?.value;
  const parsedVoterId = voterIdSchema.safeParse(existingCookie);
  const voterId = parsedVoterId.success ? parsedVoterId.data : crypto.randomUUID();

  await votes.cast(voterId, gameId, channelId, voteType);

  if (!parsedVoterId.success) {
    cookieStore.set(VOTER_COOKIE_NAME, voterId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: VOTER_COOKIE_MAX_AGE,
    });
  }

  const [voteCounts, userVotes] = await Promise.all([votes.getForGame(gameId), votes.getVoterVotesForGame(voterId, gameId)]);

  return NextResponse.json({ votes: voteCounts, userVotes });
});

export const DELETE = controller.errorHandler(async (req, context) => {
  const { id: gameId } = await (context as RouteContext).params;
  const channelId = new URL(req.url).searchParams.get("channelId") ?? "";

  const cookieStore = await cookies();
  const parsedVoterId = voterIdSchema.safeParse(cookieStore.get(VOTER_COOKIE_NAME)?.value);

  if (!parsedVoterId.success) {
    const voteCounts = await votes.getForGame(gameId);
    return NextResponse.json({ votes: voteCounts, userVotes: {} });
  }

  const voterId = parsedVoterId.data;

  if (voterIdSchema.safeParse(channelId).success) {
    await votes.remove(voterId, gameId, channelId);
  }

  const [voteCounts, userVotes] = await Promise.all([votes.getForGame(gameId), votes.getVoterVotesForGame(voterId, gameId)]);

  return NextResponse.json({ votes: voteCounts, userVotes });
});

export const GET = methodNotAllowedResponse;
export const PUT = methodNotAllowedResponse;
export const PATCH = methodNotAllowedResponse;
