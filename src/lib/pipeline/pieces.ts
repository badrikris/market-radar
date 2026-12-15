/**
 * The pieces a run can include. Run now lets an administrator pick any of them, so each piece can be tested alone.
 * Client-safe: no server imports. The code that runs each piece is in piece-runners.ts (server only).
 */
export const RUN_PIECES = [
  { id: "feed", label: "Market feed", description: "Collect sources, process new items, research, themes and the briefing. Company profiles are built from these signals." },
  { id: "value_chain", label: "STM value chain", description: "Key players and market size for each part of the value chain." },
  { id: "market_sizing", label: "Market sizing sources", description: "The sources behind each market size estimate." },
] as const;

export type RunPieceId = (typeof RUN_PIECES)[number]["id"];
export const RUN_PIECE_IDS = RUN_PIECES.map((p) => p.id) as [RunPieceId, ...RunPieceId[]];

export function isRunPiece(v: string): v is RunPieceId {
  return (RUN_PIECE_IDS as string[]).includes(v);
}

/** Parses a comma-separated list ("feed,value_chain"). Unknown names are an error; an empty list means none. */
export function parsePieces(raw: string): RunPieceId[] {
  const names = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const bad = names.filter((n) => !isRunPiece(n));
  if (bad.length) throw new Error(`Unknown run piece: ${bad.join(", ")}. Use one or more of ${RUN_PIECE_IDS.join(", ")}`);
  return RUN_PIECE_IDS.filter((id) => names.includes(id));
}

export const pieceLabel = (id: string) => RUN_PIECES.find((p) => p.id === id)?.label ?? id;
