"use client";
import { useEffect, useState } from "react";
import { Eye, Lightbulb, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/fields";
import { api, DEFAULT_THINK_FURTHER, type FeedCard } from "./client";

/**
 * Independent PM judgement first: the user writes their own interpretation, and the AI
 * interpretation is only revealed on an explicit click.
 */
export function ThinkFurtherDialog({ card, open, onOpenChange }: { card: FeedCard | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && card) {
      setText("");
      setRevealed(false);
      api(`/api/signals/${card.id}/interaction`, { body: { type: "think_further" } }).catch(() => undefined);
    }
  }, [open, card]);

  if (!card) return null;
  const questions = card.thinkFurther?.length ? card.thinkFurther : DEFAULT_THINK_FURTHER;
  const hasAi = !!(card.whyItMatters || card.whatChanged || card.implications);

  async function save() {
    if (!text.trim() || !card) return;
    setSaving(true);
    try {
      await api(`/api/signals/${card.id}/annotations`, { body: { content: text.trim(), kind: "interpretation" } });
      toast.success("Your interpretation was saved");
      setText("");
    } catch (e) {
      toast.error((e as Error).message || "Could not save your interpretation");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Think further" description={card.headline} className="max-w-xl">
        <div className="space-y-4 text-sm">
          <section>
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Lightbulb className="size-3.5" /> Questions to consider</h4>
            <ol className="list-decimal space-y-1.5 pl-5 text-fg/90">
              {questions.map((q) => <li key={q}>{q}</li>)}
            </ol>
          </section>
          <section className="space-y-1.5">
            <Label htmlFor={`interp-${card.id}`}>Your interpretation</Label>
            <Textarea id={`interp-${card.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} rows={4} placeholder="What do you think this means for customers and for TNQ Tech?" />
            <div className="flex justify-end">
              <Button size="sm" onClick={save} disabled={!text.trim() || saving}>{saving ? <Loader2 className="animate-spin" /> : null} Save my interpretation</Button>
            </div>
          </section>
          <section className="border-t border-border pt-3">
            {!revealed ? (
              <Button size="sm" variant="outline" onClick={() => setRevealed(true)} disabled={!hasAi}>
                <Eye /> {hasAi ? "Reveal AI interpretation" : "AI interpretation unavailable"}
              </Button>
            ) : (
              <div className="space-y-2 border-l-2 border-brand/40 pl-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-brand-700 dark:text-brand"><Sparkles className="size-3" /> {card.interpretationSource === "ai" ? "AI interpretation" : "Interpretation (rule-based)"}</p>
                {card.whatChanged ? <p><span className="font-medium">What changed: </span>{card.whatChanged}</p> : null}
                {card.whyItMatters ? <p><span className="font-medium">Why it matters: </span>{card.whyItMatters}</p> : null}
                {card.implications ? <p><span className="font-medium">Potential implications: </span>{card.implications}</p> : null}
                <p className="text-xs text-muted">Compare it with your own view. Where do you disagree, and why?</p>
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
