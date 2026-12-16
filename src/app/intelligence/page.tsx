import { redirect } from "next/navigation";

/** The Market Intelligence page was removed. Old links and bookmarks go to the Market Feed. */
export default function IntelligencePage() {
  redirect("/feed");
}
