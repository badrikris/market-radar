import type { Db } from "@/lib/db/types";
import { seedValueChain } from "@/lib/value-chain/seed";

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
  // More STM publishers and societies
  ["IOP Publishing", "society", 3, ["Institute of Physics Publishing"], "https://ioppublishing.org"],
  ["BMJ Group", "publisher", 3, ["BMJ"], "https://www.bmj.com"],
  ["JAMA Network", "society", 3, ["American Medical Association"], "https://jamanetwork.com"],
  ["NEJM Group", "society", 3, ["New England Journal of Medicine", "NEJM"], "https://www.nejmgroup.org"],
  ["Thieme", "publisher", 3, ["Thieme Group"], "https://www.thieme.com"],
  ["Karger", "publisher", 2, ["Karger Publishers"], "https://www.karger.com"],
  ["eLife", "publisher", 3, [], "https://elifesciences.org"],
  ["AAAS", "society", 3, ["Science journals", "American Association for the Advancement of Science"], "https://www.aaas.org"],
  // Infrastructure, libraries, standards and funders
  ["ORCID", "infrastructure", 3, [], "https://orcid.org"],
  ["DataCite", "infrastructure", 2, [], "https://datacite.org"],
  ["COPE", "infrastructure", 3, ["Committee on Publication Ethics"], "https://publicationethics.org"],
  ["NISO", "infrastructure", 2, ["National Information Standards Organization"], "https://www.niso.org"],
  ["EBSCO", "infrastructure", 3, ["EBSCO Information Services"], "https://www.ebsco.com"],
  ["OCLC", "infrastructure", 2, [], "https://www.oclc.org"],
  ["Jisc", "infrastructure", 3, [], "https://www.jisc.ac.uk"],
  ["cOAlition S", "regulator", 3, ["Plan S"], "https://www.coalition-s.org"],
  ["National Institutes of Health", "regulator", 3, ["NIH"], "https://www.nih.gov"],
  ["HighWire Press", "technology_provider", 2, ["HighWire"], "https://www.highwirepress.com"],
  ["Scholastica", "technology_provider", 2, [], "https://scholasticahq.com"],
  ["Public Knowledge Project", "infrastructure", 2, ["PKP", "Open Journal Systems"], "https://pkp.sfu.ca"],
  ["Prophy", "startup", 2, [], "https://www.prophy.ai"],
];

/**
 * Organisations that earlier defaults watched but that sit outside the STM focus (general AI
 * platforms). The coverage profile takes them off the watchlist; their records and links stay.
 */
export const RETIRED_ORGANISATIONS = ["OpenAI", "Anthropic", "Google", "Microsoft", "Perplexity"];

type SourceSeed = [name: string, url: string, homepage: string, category: string, reliability: string];

/**
 * Initial RSS sources (section 10). Feed URLs change; failures are tracked per source and shown in the
 * admin drawer, and one failing source never fails a run.
 */
export const SOURCES: SourceSeed[] = [
  // STM and scholarly publishing (core)
  ["The Scholarly Kitchen", "https://scholarlykitchen.sspnet.org/feed/", "https://scholarlykitchen.sspnet.org", "publishing", "high"],
  ["Retraction Watch", "https://retractionwatch.com/feed/", "https://retractionwatch.com", "publishing", "high"],
  ["Crossref Blog", "https://www.crossref.org/blog/index.xml", "https://www.crossref.org/blog/", "publishing", "high"],
  ["STM Association", "https://www.stm-assoc.org/feed/", "https://www.stm-assoc.org", "publishing", "high"],
  ["OASPA", "https://oaspa.org/feed/", "https://oaspa.org", "publishing", "high"],
  ["Charleston Hub", "https://www.charleston-hub.com/feed/", "https://www.charleston-hub.com", "publishing", "medium"],
  ["Research Information", "https://www.researchinformation.info/rss.xml", "https://www.researchinformation.info", "publishing", "medium"],
  ["Learned Publishing (journal)", "https://onlinelibrary.wiley.com/feed/17414857/most-recent", "https://onlinelibrary.wiley.com/journal/17414857", "research", "high"],
  ["Science — News", "https://www.science.org/rss/news_current.xml", "https://www.science.org/news", "publishing", "high"],
  ["Digital Science Blog", "https://www.digital-science.com/feed/", "https://www.digital-science.com", "primary", "medium"],
  ["The Official PLOS Blog", "https://theplosblog.plos.org/feed/", "https://theplosblog.plos.org", "primary", "medium"],
  ["ORCID Blog", "https://info.orcid.org/feed/", "https://info.orcid.org", "primary", "medium"],
  // Policy, open science and research assessment
  ["cOAlition S", "https://www.coalition-s.org/feed/", "https://www.coalition-s.org", "regulatory", "high"],
  ["SPARC", "https://sparcopen.org/feed/", "https://sparcopen.org", "regulatory", "medium"],
  ["Ithaka S+R", "https://sr.ithaka.org/feed/", "https://sr.ithaka.org", "research", "high"],
  ["LSE Impact Blog", "https://blogs.lse.ac.uk/impactofsocialsciences/feed/", "https://blogs.lse.ac.uk/impactofsocialsciences/", "research", "medium"],
  ["arXiv cs.DL (Digital Libraries)", "https://rss.arxiv.org/rss/cs.DL", "https://arxiv.org/list/cs.DL/recent", "research", "medium"],
  // Horizontal adjacencies: wider publishing and information markets
  ["Publishing Perspectives", "https://publishingperspectives.com/feed/", "https://publishingperspectives.com", "adjacent", "medium"],
  // Community (scholarly topics only)
  ["Hacker News — publishing", "https://hnrss.org/newest?q=scholarly+OR+%22peer+review%22+OR+%22academic+publishing%22&points=10", "https://news.ycombinator.com", "community", "community"],
  ["Academia Stack Exchange", "https://academia.stackexchange.com/feeds", "https://academia.stackexchange.com", "community", "community"],
  ["Reddit r/academia", "https://www.reddit.com/r/academia/.rss", "https://www.reddit.com/r/academia", "community", "community"],
  // Product management practice
  ["Lenny's Newsletter", "https://www.lennysnewsletter.com/feed", "https://www.lennysnewsletter.com", "product_management", "medium"],
  ["Mind the Product", "https://www.mindtheproduct.com/feed/", "https://www.mindtheproduct.com", "product_management", "medium"],
  ["SVPG", "https://www.svpg.com/feed/", "https://www.svpg.com/articles/", "product_management", "medium"],
  ["Product Talk", "https://www.producttalk.org/feed/", "https://www.producttalk.org", "product_management", "medium"],
  ["Roman Pichler", "https://www.romanpichler.com/feed/", "https://www.romanpichler.com/blog/", "product_management", "medium"],
  ["The Beautiful Mess (John Cutler)", "https://cutlefish.substack.com/feed", "https://cutlefish.substack.com", "product_management", "medium"],
];

/**
 * Feeds that earlier defaults included but that are general technology news. The coverage profile
 * pauses them (active = false) instead of deleting them, so past articles and signals keep their source.
 */
export const RETIRED_SOURCE_URLS = [
  "https://huggingface.co/blog/feed.xml",
  "https://github.blog/feed/",
  "https://openai.com/news/rss.xml",
  "https://techcrunch.com/category/artificial-intelligence/feed/",
  "https://www.producthunt.com/feed",
];

export const DEFAULT_KEYWORDS = [
  "paper mill", "AI peer review", "research integrity", "AI training data licensing", "JATS XML", "automated typesetting",
  "manuscript screening", "AI-generated content detection", "accessibility compliance", "European Accessibility Act",
  "transformative agreement", "article processing charge", "preprint", "open science", "data availability statement",
  "reviewer fatigue", "research assessment", "public access policy", "AI disclosure policy", "metadata quality",
  "publish-review-curate", "society publishing", "scholarly infrastructure",
];

/** Technologies watched only as they apply to publishing and research workflows. */
export const DEFAULT_TECHNOLOGIES = ["Large language models", "AI agents", "Retrieval-augmented generation", "Document intelligence", "Image forensics", "Knowledge graphs"];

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
  await seedValueChain(db);
}
