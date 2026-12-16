"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { postJson } from "@/components/intelligence/bits";

/** Follow or unfollow an organisation; following boosts its signals in your feed. */
export function FollowButton({ name, initial }: { name: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant={on ? "subtle" : "default"}
      disabled={busy}
      aria-pressed={on}
      onClick={async () => {
        setBusy(true);
        try {
          await postJson("/api/me/follow", { kind: "organisation", value: name, on: !on });
          setOn(!on);
          toast.success(on ? `Unfollowed ${name}` : `Following ${name}`);
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {on ? "Following" : "Follow"}
    </Button>
  );
}
