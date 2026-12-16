import type { RunContext } from "./context";
import { RUN_PIECE_IDS, type RunPieceId } from "./pieces";
import { runValueChainPiece } from "@/lib/value-chain/seed";
import { runLinkCheckPiece } from "./link-check";

/**
 * Code for each run piece other than the market feed (which is built into runner.ts).
 * To make a piece runnable, add its function here. The runner calls it inside ctx.step, after the feed
 * (or on its own when the feed is not selected), records failures without stopping other pieces, and
 * shares the run's AI budget (ctx.ai) and deadline (ctx.timeLeft()).
 */
export type PieceRunner = (ctx: RunContext) => Promise<unknown>;

export const PIECE_RUNNERS: Partial<Record<Exclude<RunPieceId, "feed">, PieceRunner>> = {
  // Both are deterministic and use no AI or paid search.
  value_chain: (ctx) => runValueChainPiece(ctx.db),
  market_sizing: runLinkCheckPiece,
};

/** The pieces that can run now: the feed, plus every piece with a runner. */
export function availablePieces(runners: Partial<Record<string, PieceRunner>> = PIECE_RUNNERS): RunPieceId[] {
  return RUN_PIECE_IDS.filter((id) => id === "feed" || !!runners[id]);
}
