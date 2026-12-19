"use client";

import { useState, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GameWithVotes } from "@/domain/games/games.types";

type Props = {
  game: GameWithVotes;
  onVote: (channelId: string, voteType: "upvote" | "downvote") => void;
  onVoteSettled: () => void;
};

export function useGameVoting({ game, onVote, onVoteSettled }: Props) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedChannelId, setSelectedChannelId] = useState(game.allChannels[0]?.id ?? "");
  const [isPending, startTransition] = useTransition();

  function vote(channelId: string, voteType: "upvote" | "downvote") {
    onVote(channelId, voteType);

    startTransition(async () => {
      await fetch(`/api/v1/games/${game.id}/votes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId, voteType }),
      });
      onVoteSettled();
      router.refresh();
    });
  }

  function openModal() {
    setSelectedChannelId(game.allChannels[0]?.id ?? "");
    dialogRef.current?.showModal();
  }

  function handleConfirm() {
    if (!selectedChannelId) return;

    startTransition(async () => {
      await fetch(`/api/v1/games/${game.id}/votes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: selectedChannelId, voteType: "upvote" }),
      });

      dialogRef.current?.close();
      onVote(selectedChannelId, "upvote");
      onVoteSettled();
      router.refresh();
    });
  }

  return { vote, openModal, handleConfirm, isPending, dialogRef, selectedChannelId, setSelectedChannelId };
}
