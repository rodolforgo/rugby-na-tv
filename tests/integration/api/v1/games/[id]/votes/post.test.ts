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

describe("POST /api/v1/games/[id]/votes", () => {
  test("Registra upvote sem login e define cookie HTTP-only voter_id", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const body = await response.json();
    const setCookie = response.headers.get("Set-Cookie") ?? "";

    expect(response.status).toBe(200);
    expect(setCookie).toMatch(/voter_id=[0-9a-f-]{36}/i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(body.votes).toEqual(
      expect.arrayContaining([expect.objectContaining({ channelId: channel.id, upvoteCount: 1, downvoteCount: 0 })]),
    );
    expect(body.userVotes[channel.id]).toBe("upvote");
  });

  test("Registra downvote sem login e retorna contagens corretas", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "downvote" }),
    });

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.votes).toEqual(
      expect.arrayContaining([expect.objectContaining({ channelId: channel.id, upvoteCount: 0, downvoteCount: 1 })]),
    );
    expect(body.userVotes[channel.id]).toBe("downvote");
  });

  test("Soma votos independentes para visitantes distintos", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const secondResponse = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const body = await secondResponse.json();

    expect(secondResponse.status).toBe(200);
    expect(body.votes).toEqual(
      expect.arrayContaining([expect.objectContaining({ channelId: channel.id, upvoteCount: 2, downvoteCount: 0 })]),
    );
  });

  test("Toggle: segundo POST com mesmo voter_id e mesmo tipo remove o voto", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const firstResponse = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const voterCookie = extractVoterCookie(firstResponse);

    const secondResponse = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: voterCookie },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const body = await secondResponse.json();

    expect(secondResponse.status).toBe(200);
    expect(body.votes).toEqual([]);
    expect(body.userVotes[channel.id]).toBeUndefined();
  });

  test("Troca de tipo: upvote seguido de downvote com mesmo voter_id registra downvote", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const firstResponse = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const voterCookie = extractVoterCookie(firstResponse);

    const secondResponse = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: voterCookie },
      body: JSON.stringify({ channelId: channel.id, voteType: "downvote" }),
    });

    const body = await secondResponse.json();

    expect(secondResponse.status).toBe(200);
    expect(body.votes).toEqual(
      expect.arrayContaining([expect.objectContaining({ channelId: channel.id, upvoteCount: 0, downvoteCount: 1 })]),
    );
    expect(body.userVotes[channel.id]).toBe("downvote");
  });

  test("Ignora cookie voter_id malformado gerando novo cookie válido", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: "voter_id=valor-invalido" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    const body = await response.json();
    const setCookie = response.headers.get("Set-Cookie") ?? "";

    expect(response.status).toBe(200);
    expect(setCookie).toMatch(/voter_id=[0-9a-f-]{36}/i);
    expect(body.userVotes[channel.id]).toBe("upvote");
  });

  test("Retorna 400 com voteType inválido", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "invalid" }),
    });

    expect(response.status).toBe(400);
  });

  test("Retorna 400 com canal inexistente", async () => {
    const game = await createTestGame({ homeTeamName: "Team A", awayTeamName: "Team B", date: new Date() });

    const response = await fetch(`${BASE_URL}/${game.id}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: crypto.randomUUID(), voteType: "upvote" }),
    });

    expect(response.status).toBe(400);
  });

  test("Retorna 400 com jogo inexistente", async () => {
    const channel = await createTestChannel();

    const response = await fetch(`${BASE_URL}/${crypto.randomUUID()}/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channel.id, voteType: "upvote" }),
    });

    expect(response.status).toBe(400);
  });
});
