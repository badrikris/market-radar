import type { Db } from "@/lib/db/types";

type OrgSeed = [name: string, type: string, importance: number, aliases?: string[], website?: string];

/** Initial organisation watchlist (section 8) plus competitors, technology providers and startups. Admins can edit all of it. */
export const ORGANISATIONS: OrgSeed[] = [
  ["Elsevier", "publisher", 5, ["ScienceDirect", "Scopus", "Scopus AI", "Aries Systems", "Editorial Manager"], "https://www.elsevier.com"],
  ["RELX", "publisher", 4, [], "https://www.relx.com"],
  ["Wiley", "publisher", 5, ["John Wiley", "Atypon", "Hindawi", "eJournalPress"], "https://www.wiley.com"],
  ["Springer Nature", "publisher", 5, ["Springer", "Nature Portfolio", "BMC", "Nature Research"], "https://group.springernature.com"],
  ["Sage", "publisher", 4, ["SAGE Publishing", "Sage Publications"], "https://www.sagepub.com"],
  ["American Chemical Society", "society", 4, ["ACS Publications"], "https://www.acs.org"],
  ["Royal Society of Chemistry", "society", 4, ["RSC Publishing"], "https://www.rsc.org"],
  ["Taylor & Francis", "publisher", 5, ["Taylor and Francis", "Informa", "Routledge", "F1000"], "https://taylorandfrancis.com"],
  ["Frontiers", "publisher", 4, ["Frontiers Media"], "https://www.frontiersin.org"],
  ["MDPI", "publisher", 4, [], "https://www.mdpi.com"],
  ["Emerald Publishing", "publisher", 3, ["Emerald Group"], "https://www.emeraldgrouppublishing.com"],
  ["AIP Publishing", "publisher", 3, ["American Institute of Physics"], "https://publishing.aip.org"],
  ["IEEE", "society", 4, ["IEEE Xplore"], "https://www.ieee.org"],
  ["Oxford University Press", "publisher", 4, ["OUP"], "https://global.oup.com"],
  ["Cambridge University Press", "publisher", 4, ["Cambridge University Press & Assessment", "CUP"], "https://www.cambridge.org"],
  ["Wolters Kluwer", "publisher", 4, ["Ovid", "Lippincott"], "https://www.wolterskluwer.com"],
  ["De Gruyter Brill", "publisher", 3, ["De Gruyter", "Brill"], "https://www.degruyterbrill.com"],
  ["PLOS", "publisher", 3, ["Public Library of Science"], "https://plos.org"],
  ["Cell Press", "publisher", 3, [], "https://www.cell.com"],
  ["Clarivate", "infrastructure", 5, ["Web of Science", "ScholarOne", "ProQuest", "Journal Citation Reports"], "https://clarivate.com"],
  ["Digital Science", "infrastructure", 4, ["Dimensions", "Altmetric", "Overleaf", "Figshare", "ReadCube"], "https://www.digital-science.com"],
  ["ResearchGate", "infrastructure", 3, [], "https://www.researchgate.net"],
  ["OpenAlex", "infrastructure", 3, ["OurResearch"], "https://openalex.org"],
  ["Crossref", "infrastructure", 4, [], "https://www.crossref.org"],
  // Competitors and service providers
  ["Straive", "competitor", 5, ["SPi Global"], "https://www.straive.com"],
  ["Aptara", "competitor", 4, [], "https://www.aptaracorp.com"],
  ["Integra", "competitor", 4, ["Integra Software Services"], "https://www.integranxt.com"],
  ["Lumina Datamatics", "competitor", 3, [], "https://luminad.com"],
  ["MPS Limited", "competitor", 4, ["MPS Ltd"], "https://www.mpslimited.com"],
  ["Newgen KnowledgeWorks", "competitor", 4, ["Newgen Software"], "https://www.newgenkw.com"],
  ["KGL", "competitor", 3, ["Knowledgeworks Global"], "https://www.kwglobal.com"],
  ["Kriyadocs", "competitor", 3, ["Exeter Premedia"], "https://www.kriyadocs.com"],
  ["Cactus Communications", "competitor", 4, ["Editage", "Paperpal", "R Discovery"], "https://cactusglobal.com"],
  // Technology providers and platforms
  ["Silverchair", "technology_provider", 4, [], "https://www.silverchair.com"],
  ["Typefi", "technology_provider", 3, [], "https://www.typefi.com"],
  ["Morressier", "technology_provider", 3, [], "https://www.morressier.com"],
  ["Copyright Clearance Center", "infrastructure", 3, ["CCC"], "https://www.copyright.com"],
  ["Research Square", "technology_provider", 3, ["Research Square Company", "AJE"], "https://www.researchsquare.com"],
  ["ChronosHub", "technology_provider", 2, [], "https://www.chronoshub.io"],
  ["Writefull", "startup", 3, [], "https://www.writefull.com"],
  ["Scite", "startup", 3, ["scite.ai"], "https://scite.ai"],
  ["Elicit", "startup", 3, [], "https://elicit.com"],
  ["Consensus", "startup", 3, ["Consensus AI"], "https://consensus.app"],
  ["Clear Skies", "startup", 3, ["Papermill Alarm"], "https://clear-skies.co.uk"],
  ["STM Integrity Hub", "infrastructure", 3, [], "https://www.stm-assoc.org"],
  ["Semantic Scholar", "infrastructure", 3, ["Allen Institute for AI", "Ai2"], "https://www.semanticscholar.org"],
  // AI platform providers (adjacent; potential partners and substitutes)
  ["OpenAI", "technology_provider", 3, ["ChatGPT"], "https://openai.com"],
  ["Anthropic", "technology_provider", 3, ["Claude"], "https://www.anthropic.com"],
  ["Google", "technology_provider", 3, ["Google Scholar", "Gemini", "DeepMind"], "https://www.google.com"],
  ["Microsoft", "technology_provider", 2, ["Copilot"], "https://www.microsoft.com"],
  ["Perplexity", "technology_provider", 3, [], "https://www.perplexity.ai"],
];

type SourceSeed = [name: string, url: string, homepage: string, category: string, reliability: string];

/**
 * Initial RSS sources (section 10). Feed URLs change; failures are tracked per source and shown in the
 * admin drawer, and one failing source never fails a run.
 */
export const SOURCES: SourceSeed[] = [
  ["The Scholarly Kitchen", "https://scholarlykitchen.sspnet.org/feed/", "https://scholarlykitchen.sspnet.org", "publishing", "high"],
  ["Retraction Watch", "https://retractionwatch.com/feed/", "https://retractionwatch.com", "publishing", "high"],
  ["Crossref Blog", "https://www.crossref.org/blog/index.xml", "https://www.crossref.org/blog/", "publishing", "high"],
  ["STM Association", "https://www.stm-assoc.org/feed/", "https://www.stm-assoc.org", "publishing", "high"],
  ["OASPA", "https://oaspa.org/feed/", "https://oaspa.org", "publishing", "high"],
  ["Charleston Hub", "https://www.charleston-hub.com/feed/", "https://www.charleston-hub.com", "publishing", "medium"],
  ["Ithaka S+R", "https://sr.ithaka.org/feed/", "https://sr.ithaka.org", "research", "high"],
  ["Digital Science Blog", "https://www.digital-science.com/feed/", "https://www.digital-science.com", "primary", "medium"],
  ["The Official PLOS Blog", "https://theplosblog.plos.org/feed/", "https://theplosblog.plos.org", "primary", "medium"],
  ["Science — News", "https://www.science.org/rss/news_current.xml", "https://www.science.org/news", "publishing", "high"],
  ["arXiv cs.DL (Digital Libraries)", "https://rss.arxiv.org/rss/cs.DL", "https://arxiv.org/list/cs.DL/recent", "research", "medium"],
  ["Hugging Face Blog", "https://huggingface.co/blog/feed.xml", "https://huggingface.co/blog", "technology", "medium"],
  ["GitHub Blog", "https://github.blog/feed/", "https://github.blog", "technology", "medium"],
  ["OpenAI News", "https://openai.com/news/rss.xml", "https://openai.com/news", "technology", "medium"],
  ["TechCrunch — AI", "https://techcrunch.com/category/artificial-intelligence/feed/", "https://techcrunch.com", "technology", "medium"],
  ["Product Hunt", "https://www.producthunt.com/feed", "https://www.producthunt.com", "startup", "low"],
  ["Hacker News — publishing", "https://hnrss.org/newest?q=scholarly+OR+%22peer+review%22+OR+%22academic+publishing%22&points=10", "https://news.ycombinator.com", "community", "community"],
  ["Academia Stack Exchange", "https://academia.stackexchange.com/feeds", "https://academia.stackexchange.com", "community", "community"],
  ["Reddit r/academia", "https://www.reddit.com/r/academia/.rss", "https://www.reddit.com/r/academia", "community", "community"],
];

export const DEFAULT_KEYWORDS = [
  "paper mill", "AI peer review", "research integrity", "AI training data licensing", "JATS XML", "automated typesetting",
  "manuscript screening", "AI-generated content detection", "accessibility compliance", "European Accessibility Act",
];

export const DEFAULT_TECHNOLOGIES = ["Large language models", "AI agents", "Retrieval-augmented generation", "Document intelligence", "AI evaluation", "Image forensics", "Knowledge graphs"];

const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Idempotent: inserts defaults that are missing, never overwrites admin edits. */
export async function seedDefaults(db: Db) {
  for (const [name, type, importance, aliases = [], website] of ORGANISATIONS) {
    await db.query(
      "insert into organisations(name, slug, org_type, strategic_importance, aliases, website, on_watchlist) values ($1,$2,$3,$4,$5,$6,true) on conflict (name) do nothing",
      [name, slugify(name), type, importance, aliases, website ?? null],
    );
  }
  for (const [name, url, homepage, category, reliability] of SOURCES) {
    await db.query("insert into sources(name, kind, url, homepage, category, reliability) values ($1,'rss',$2,$3,$4,$5) on conflict (url) do nothing", [name, url, homepage, category, reliability]);
  }
  for (const k of DEFAULT_KEYWORDS) await db.query("insert into watchlists(kind, value) values ('keyword', $1) on conflict do nothing", [k]);
  for (const t of DEFAULT_TECHNOLOGIES) await db.query("insert into watchlists(kind, value) values ('technology', $1) on conflict do nothing", [t]);
}
