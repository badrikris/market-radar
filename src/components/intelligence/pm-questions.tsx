"use client";
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/fields";
import { postJson, SectionHeader } from "./bits";

function Question({ q, index, initial }: { q: string; index: number; initial: string }) {
  const [open, setOpen] = useState(!!initial);
  const [answer, setAnswer] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await postJson("/api/intelligence/notes", { kind: "hypothesis", content: answer, question: q });
      setSaved(answer);
      toast.success("Answer saved to your notes");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="py-4 first:pt-0">
      <p className="font-medium leading-snug"><span className="mr-2 tabular-nums text-muted">{index + 1}.</span>{q}</p>
      {open ? (
        <div className="mt-2 space-y-2">
          <Textarea aria-label={`Your answer to question ${index + 1}`} placeholder="Your own judgement first. What do you believe, and what would change your mind?" value={answer} onChange={(e) => setAnswer(e.target.value)} className="min-h-16" />
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={save} disabled={busy || !answer.trim() || answer === saved}>{busy ? <Loader2 className="animate-spin" /> : null}Save answer</Button>
            {saved && answer === saved ? <span className="flex items-center gap-1 text-xs text-muted"><Check className="size-3.5" /> Saved privately</span> : null}
          </div>
        </div>
      ) : (
        <Button size="sm" variant="link" className="mt-1 h-auto" onClick={() => setOpen(true)}>Record my answer</Button>
      )}
    </li>
  );
}

export function PmQuestions({ questions, answers }: { questions: string[]; answers: Record<string, string> }) {
  return (
    <section aria-labelledby="pmq-title">
      <SectionHeader id="pmq-title" title="Questions for product managers" kicker="Think it through yourself" />
      {questions.length === 0 ? (
        <p className="text-sm text-muted">No questions in this briefing.</p>
      ) : (
        <ol className="divide-y divide-border">{questions.map((q, i) => <Question key={q} q={q} index={i} initial={answers[q] ?? ""} />)}</ol>
      )}
    </section>
  );
}
