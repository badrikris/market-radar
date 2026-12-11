"use client";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { ExploreOpportunityDialog } from "@/components/intelligence/explore-opportunity-dialog";
import { api, type ArchiveMode, type FeedCard } from "./client";
import type { CardContext, CardHandlers } from "./signal-card";
import { ThinkFurtherDialog } from "./think-further-dialog";

type SetItems = React.Dispatch<React.SetStateAction<FeedCard[]>>;
type OpenResult = { undoToken: string; archived: boolean; archiveMode: ArchiveMode };

/**
 * All card actions with optimistic updates, rollback on failure and Undo toasts.
 * In feed tabs consumed items leave the list; in Saved, Archive and Search they stay and update in place.
 */
export function useCardActions({ setItems, context, archiveMode: initialMode, onChanged }: {
  setItems: SetItems; context: CardContext; archiveMode: ArchiveMode; onChanged?: () => void;
}) {
  const [archiveMode, setArchiveMode] = useState<ArchiveMode>(initialMode);
  const modeRef = useRef(archiveMode);
  modeRef.current = archiveMode;
  const [thinkCard, setThinkCard] = useState<FeedCard | null>(null);
  const [exploreCard, setExploreCard] = useState<FeedCard | null>(null);
  const removesFromList = context === "feed" || context === "catch_up";

  const patch = useCallback((id: string, p: Partial<FeedCard>) => setItems((prev) => prev.map((c) => (c.id === id ? { ...c, ...p } : c))), [setItems]);

  /** Removes a card and returns a function that puts it back where it was. */
  const remove = useCallback((card: FeedCard) => {
    let idx = -1;
    setItems((prev) => {
      idx = prev.findIndex((c) => c.id === card.id);
      return idx < 0 ? prev : prev.filter((c) => c.id !== card.id);
    });
    return (restored: FeedCard = card) =>
      setItems((prev) => {
        if (prev.some((c) => c.id === restored.id) || idx < 0) return prev;
        const next = [...prev];
        next.splice(Math.min(idx, next.length), 0, restored);
        return next;
      });
  }, [setItems]);

  const undoToast = useCallback((message: string, token: string, reinsert: (() => void) | null, card: FeedCard) => {
    toast(message, {
      duration: 7000,
      action: {
        label: "Undo",
        onClick: async () => {
          try {
            await api("/api/signals/undo", { body: { token } });
            if (reinsert) reinsert();
            else patch(card.id, { readingStatus: card.readingStatus, archived: card.archived });
            onChanged?.();
          } catch (e) {
            toast.error((e as Error).message || "Could not undo");
          }
        },
      },
    });
  }, [patch, onChanged]);

  const archiveAfterConfirm = useCallback(async (card: FeedCard) => {
    const put = removesFromList ? remove(card) : null;
    if (!put) patch(card.id, { archived: true });
    try {
      const r = await api<{ undoToken: string }>(`/api/signals/${card.id}/archive`, { body: {} });
      undoToast("Moved to archive", r.undoToken, put, card);
      onChanged?.();
    } catch (e) {
      put?.();
      if (!put) patch(card.id, { archived: card.archived });
      toast.error((e as Error).message || "Could not archive");
    }
  }, [remove, patch, undoToast, removesFromList, onChanged]);

  const handlers: CardHandlers = {
    onOpen: async (card, url) => {
      const optimisticRemove = removesFromList && modeRef.current === "on_open";
      const put = optimisticRemove ? remove(card) : null;
      if (!put) patch(card.id, { readingStatus: card.readingStatus === "read" ? "read" : "opened" });
      try {
        const r = await api<OpenResult>(`/api/signals/${card.id}/open`, { body: { url } });
        setArchiveMode(r.archiveMode);
        const after = { ...card, readingStatus: card.readingStatus === "read" ? "read" : "opened" };
        if (r.archived) {
          if (put) undoToast("Moved to archive", r.undoToken, () => put(card), card);
          else patch(card.id, { archived: true });
        } else {
          put?.(after);
          if (r.archiveMode === "on_confirm") {
            toast("Finished reading?", { duration: 12000, description: card.headline, action: { label: "Archive", onClick: () => archiveAfterConfirm(after) } });
          }
        }
        onChanged?.();
      } catch (e) {
        put?.();
        if (!put) patch(card.id, { readingStatus: card.readingStatus });
        toast.error((e as Error).message || "Could not record that you opened this");
      }
    },

    onSave: async (card) => {
      const saved = !card.saved;
      patch(card.id, { saved });
      try {
        await api(`/api/signals/${card.id}/save`, { body: { saved } });
        toast.success(saved ? "Saved" : "Removed from saved");
        onChanged?.();
      } catch (e) {
        patch(card.id, { saved: card.saved });
        toast.error((e as Error).message || "Could not update saved items");
      }
    },

    onMarkRead: async (card) => {
      const put = removesFromList ? remove(card) : null;
      if (!put) patch(card.id, { readingStatus: "read", archived: true });
      try {
        const r = await api<{ undoToken: string }>(`/api/signals/${card.id}/read`, { body: {} });
        undoToast("Marked as read and archived", r.undoToken, put, card);
        onChanged?.();
      } catch (e) {
        put?.();
        if (!put) patch(card.id, { readingStatus: card.readingStatus, archived: card.archived });
        toast.error((e as Error).message || "Could not mark as read");
      }
    },

    onDismiss: async (card) => {
      const put = remove(card);
      try {
        const r = await api<{ undoToken: string }>(`/api/signals/${card.id}/dismiss`, { body: {} });
        undoToast("Hidden. You’ll see fewer signals like this.", r.undoToken, put, card);
        onChanged?.();
      } catch (e) {
        put();
        toast.error((e as Error).message || "Could not hide this signal");
      }
    },

    onFeedback: async (card, feedback) => {
      const prev = card.feedback;
      patch(card.id, { feedback });
      try {
        await api(`/api/signals/${card.id}/feedback`, { body: { feedback } });
        toast.success(feedback === "more" ? "You’ll see more like this" : "You’ll see less like this", { description: "Strategically important developments will still appear." });
      } catch (e) {
        patch(card.id, { feedback: prev });
        toast.error((e as Error).message || "Could not save feedback");
      }
    },

    onFollow: async (kind, value, label) => {
      try {
        await api("/api/me/follow", { body: { kind, value, on: true } });
        onChanged?.();
        toast.success(`Following ${label}`, {
          action: {
            label: "Undo",
            onClick: () => api("/api/me/follow", { body: { kind, value, on: false } }).then(() => onChanged?.(), () => toast.error("Could not unfollow")),
          },
        });
      } catch (e) {
        toast.error((e as Error).message || "Could not follow");
      }
    },

    onBlockSource: async (card) => {
      const source = card.sourceName;
      let removed: FeedCard[] = [];
      setItems((prev) => {
        removed = prev.filter((c) => c.sourceName === source);
        return context === "archive" || context === "saved" ? prev : prev.filter((c) => c.sourceName !== source);
      });
      try {
        await api("/api/me/block-source", { body: { source, on: true } });
        onChanged?.();
        toast(`${source} is blocked`, {
          description: "You can unblock sources in Settings.",
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                await api("/api/me/block-source", { body: { source, on: false } });
                if (context !== "archive" && context !== "saved") setItems((prev) => [...prev, ...removed.filter((r) => !prev.some((p) => p.id === r.id))]);
                onChanged?.();
              } catch {
                toast.error("Could not unblock the source");
              }
            },
          },
        });
      } catch (e) {
        if (context !== "archive" && context !== "saved") setItems((prev) => [...prev, ...removed]);
        toast.error((e as Error).message || "Could not block the source");
      }
    },

    onRestore: async (card) => {
      const put = remove(card);
      try {
        const r = await api<{ undoToken: string }>(`/api/signals/${card.id}/restore`, { body: {} });
        undoToast("Restored to your feed", r.undoToken, put, card);
        onChanged?.();
      } catch (e) {
        put();
        toast.error((e as Error).message || "Could not restore");
      }
    },

    onExpand: (card) => {
      api(`/api/signals/${card.id}/interaction`, { body: { type: "expand_intelligence" } }).catch(() => undefined);
    },
    onThinkFurther: (card) => setThinkCard(card),
    onExplore: (card) => {
      setExploreCard(card);
      api(`/api/signals/${card.id}/interaction`, { body: { type: "explore_opportunity" } }).catch(() => undefined);
    },
  };

  const dialogs = (
    <>
      <ThinkFurtherDialog card={thinkCard} open={!!thinkCard} onOpenChange={(v) => !v && setThinkCard(null)} />
      {exploreCard ? <ExploreOpportunityDialog signalId={exploreCard.id} open={!!exploreCard} onOpenChange={(v) => !v && setExploreCard(null)} /> : null}
    </>
  );

  return { handlers, dialogs, archiveMode, archiveAfterConfirm };
}
