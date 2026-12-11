/**
 * Deterministic taxonomy used for low-cost classification (stage 4 of the cost ladder)
 * and as the vocabulary the AI classifier must choose from. Admins can extend keywords and
 * themes through settings; these are the defaults.
 */

export const SIGNAL_CATEGORIES = {
  funding: { label: "Funding & investment", keywords: ["raises", "raised", "funding round", "series a", "series b", "series c", "seed round", "venture", "investment", "invests", "backed by"] },
  acquisition: { label: "M&A", keywords: ["acquires", "acquired", "acquisition", "merger", "merges", "to buy", "takeover", "divest"] },
  financial: { label: "Financial results", keywords: ["revenue", "earnings", "quarterly results", "annual results", "annual report", "profit", "operating margin", "guidance", "fiscal year", "h1 results", "trading update"] },
  pricing: { label: "Pricing & business models", keywords: ["pricing", "price increase", "apc", "article processing charge", "subscription model", "transformative agreement", "read and publish", "subscribe to open", "business model", "licensing deal", "licensing agreement"] },
  product: { label: "Product launch", keywords: ["launches", "launched", "introduces", "unveils", "new platform", "new tool", "release", "now available", "beta", "general availability", "rolls out"] },
  partnership: { label: "Partnership", keywords: ["partnership", "partners with", "collaboration with", "teams up", "alliance", "joins forces", "agreement with", "integration with"] },
  regulation: { label: "Regulation & policy", keywords: ["regulation", "policy", "mandate", "ai act", "legislation", "law", "compliance", "guidance", "directive", "executive order", "consultation", "white house", "ostp", "funder policy", "plan s"] },
  integrity: { label: "Research integrity", keywords: ["retraction", "paper mill", "misconduct", "fabricated", "image manipulation", "plagiarism", "integrity", "fake peer review", "tortured phrases", "hijacked journal"] },
  talent: { label: "Talent & organisation", keywords: ["hiring", "appoints", "appointed", "chief ai officer", "new ceo", "layoffs", "restructuring", "job posting", "new role", "head of ai"] },
  technology: { label: "Technology", keywords: ["model", "llm", "large language model", "agent", "machine learning", "open source", "benchmark", "api", "embedding", "retrieval", "transformer"] },
  customer_pain: { label: "Customer friction", keywords: ["manually", "takes too long", "cannot trust", "there is no way", "had to build our own", "we wish", "workaround", "bottleneck", "backlog", "burden", "frustrat"] },
  standards: { label: "Standards & infrastructure", keywords: ["standard", "jats", "orcid", "doi", "metadata", "persistent identifier", "niso", "crossref", "interoperability", "schema"] },
  research: { label: "Research & reports", keywords: ["study finds", "survey", "report", "paper", "preprint", "analysis of", "researchers found", "arxiv"] },
  community: { label: "Community discussion", keywords: [] },
} as const;

export type SignalCategory = keyof typeof SIGNAL_CATEGORIES;

export const VALUE_CHAIN_STAGES: Record<string, string[]> = {
  research_creation: ["research workflow", "lab notebook", "research creation", "writing assistant"],
  research_collaboration: ["collaboration", "co-author", "research network"],
  manuscript_preparation: ["manuscript preparation", "author tools", "writing", "latex", "overleaf", "language editing", "paperpal", "writefull"],
  manuscript_submission: ["submission", "submission system", "scholarone", "editorial manager", "ejournalpress"],
  editorial_screening: ["screening", "desk reject", "triage", "technical check", "editorial check"],
  research_integrity: ["integrity", "paper mill", "retraction", "misconduct", "image manipulation", "plagiarism"],
  peer_review: ["peer review", "reviewer", "referee", "review process"],
  editorial_decision: ["editorial decision", "editor-in-chief", "acceptance rate"],
  copyediting: ["copyedit", "copy-edit", "language editing", "proofread"],
  content_production: ["typesetting", "composition", "production", "xml", "jats", "proofing", "proofs"],
  publication: ["publish", "publication", "journal launch", "open access"],
  distribution: ["distribution", "platform", "hosting", "aggregator", "syndication"],
  research_discovery: ["discovery", "search engine", "semantic search", "research assistant", "ai search", "recommendation"],
  content_consumption: ["reading", "reader", "consumption", "accessibility", "audio"],
  impact_measurement: ["citation", "impact factor", "altmetric", "bibliometric", "research impact", "metrics"],
  post_publication: ["post-publication", "correction", "erratum", "post publication"],
  content_licensing: ["licensing", "license", "copyright", "ai training data", "content deal", "text and data mining"],
  research_data: ["research data", "dataset", "data repository", "fair data", "data management"],
  content_monetisation: ["monetis", "monetiz", "revenue", "subscription", "apc", "advertising"],
};

export const THEMES: Record<string, { name: string; keywords: string[] }> = {
  ai_research_discovery: { name: "AI-powered research discovery", keywords: ["ai search", "research assistant", "answer engine", "semantic search", "scopus ai", "consensus", "elicit", "perplexity", "discovery"] },
  ai_evaluation: { name: "AI evaluation and observability", keywords: ["evaluation", "evals", "benchmark", "hallucination", "observability", "accuracy", "red team"] },
  autonomous_workflows: { name: "Autonomous publishing workflows", keywords: ["agent", "agentic", "automation", "automated workflow", "autonomous"] },
  research_integrity: { name: "Research integrity", keywords: ["paper mill", "retraction", "integrity", "misconduct", "image manipulation", "fake"] },
  ai_content_licensing: { name: "Content licensing for AI", keywords: ["licensing", "training data", "ai deal", "content deal", "copyright", "text and data mining"] },
  machine_readable_content: { name: "Machine-readable content", keywords: ["xml", "jats", "structured content", "machine-readable", "metadata", "linked data"] },
  scientific_data: { name: "Scientific data management", keywords: ["research data", "dataset", "data repository", "fair", "data sharing"] },
  platform_consolidation: { name: "Publisher platform consolidation", keywords: ["acquires", "consolidation", "platform migration", "merger", "single platform"] },
  accessibility: { name: "Digital accessibility", keywords: ["accessibility", "wcag", "european accessibility act", "alt text", "epub accessibility"] },
  open_access_economics: { name: "Open access economics", keywords: ["open access", "apc", "transformative agreement", "diamond open access", "subscribe to open", "plan s"] },
  peer_review_innovation: { name: "Peer review innovation", keywords: ["peer review", "reviewer", "open review", "preprint review"] },
};

export const TECHNOLOGIES: Record<string, string[]> = {
  "Large language models": ["llm", "large language model", "gpt", "claude", "gemini", "llama", "generative ai", "genai"],
  "AI agents": ["agent", "agentic", "autonomous agent"],
  "Retrieval-augmented generation": ["rag", "retrieval-augmented", "retrieval augmented"],
  "Semantic search": ["semantic search", "vector search", "embedding"],
  "Document intelligence": ["document ai", "document intelligence", "ocr", "pdf extraction", "layout analysis"],
  "Image forensics": ["image manipulation", "image forensics", "image duplication"],
  "Knowledge graphs": ["knowledge graph", "linked data", "ontology"],
  "Speech and audio": ["text-to-speech", "audio", "speech"],
  "Machine translation": ["machine translation", "translation"],
  "Workflow automation": ["workflow automation", "rpa", "automation platform"],
};

/** Signals in these industries count as "adjacent" for the exploration mix. */
export const ADJACENT_KEYWORDS: Record<string, string[]> = {
  legal_tech: ["legal tech", "law firm", "contract review", "e-discovery"],
  health_tech: ["healthcare", "clinical", "medical records", "health tech"],
  fintech: ["fintech", "bank", "financial services"],
  edtech: ["edtech", "education technology", "learning platform", "students"],
  enterprise_ai: ["enterprise ai", "enterprise automation", "knowledge management", "document processing"],
  media_tech: ["newsroom", "media company", "news publisher", "broadcaster"],
  software_testing: ["software testing", "qa automation", "test automation"],
};

/** Phrases that indicate friction ("follow the friction" lens). */
export const FRICTION_PHRASES = [
  "we still manually", "still manually", "takes too long", "cannot trust", "can't trust", "there is no way to",
  "had to build our own", "we wish there was", "wish there was", "manual process", "time-consuming", "error-prone",
];

export const DISCOVERY_LENSES = ["money", "friction", "talent", "technology", "strategy", "regulation"] as const;
export type DiscoveryLens = (typeof DISCOVERY_LENSES)[number];

export const CATEGORY_TO_LENS: Partial<Record<SignalCategory, DiscoveryLens>> = {
  funding: "money", acquisition: "money", financial: "money", pricing: "money",
  customer_pain: "friction", talent: "talent", technology: "technology", product: "technology",
  partnership: "strategy", regulation: "regulation", standards: "regulation", integrity: "regulation",
};
