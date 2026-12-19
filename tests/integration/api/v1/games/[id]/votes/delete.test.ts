import { cleanDb, runMigrations, waitWebServer, createTestGame, createTestChannel } from "@/tests/helpers";

const BASE_URL = "http://localhost:3000/api/v1/games";

function extractVoterCookie(response: Response): string {
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  const match = setCookie.match(/voter_id=([^;]+)/);
  return match ? `voter_id=${match[1]}` : "";
}

beforeAll(async () => {
  await waitWebServer();
  await cleanDb();
  await runMigrations();
});

describe("DELETE /api/v1/games/[id]/votes", () => {
  test("Retorna 200 sem erro quando chamado sem cookie voter_id", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes?channelId=${channel.id}`, {
      method: "DELETE",
    });

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.userVotes).toEqual({});
  });

  test("Remove voto existente do voter_id e preserva votos de outros visitantes", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const firstPost = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });
    const firstVoterCookie = extractVoterCookie(firstPost);

    await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const response = await fetch(`${BASE_URL}/${game.id}/votes?channelId=${channel.id}`, {
      method: "DELETE",
      headers: { Cookie: firstVoterCookie },
    });

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.votes).toEqual([expect.objectContaining({ channelId: channel.id, upvoteCount: 1, downvoteCount: 0 })]);
    expect(body.userVotes[channel.id]).toBeUndefined();
  });

  test("Retorna 200 mesmo sem voto prévio para o voter_id", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes?channelId=${channel.id}`, {
      method: "DELETE",
      headers: { Cookie: `voter_id=${crypto.randomUUID()}` },
    });

    expect(response.status).toBe(200);
  });
});
