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
  technology: { label: "Technology in publishing", keywords: ["llm", "large language model", "machine learning", "generative ai", "ai tool", "ai-assisted", "automation", "open source", "api", "embedding", "retrieval"] },
  customer_pain: { label: "Customer friction", keywords: ["manually", "takes too long", "cannot trust", "there is no way", "had to build our own", "we wish", "workaround", "bottleneck", "backlog", "burden", "frustrat"] },
  standards: { label: "Standards & infrastructure", keywords: ["standard", "jats", "orcid", "doi", "metadata", "persistent identifier", "niso", "crossref", "interoperability", "schema"] },
  open_science: { label: "Open science & access", keywords: ["open access", "open science", "preprint", "data sharing", "data availability", "zero embargo", "diamond open access", "green open access", "rights retention", "open peer review", "open data"] },
  research_assessment: { label: "Research assessment & metrics", keywords: ["research assessment", "impact factor", "journal metrics", "bibliometric", "citation index", "coara", "san francisco declaration", "university rankings", "research evaluation", "altmetric"] },
  product_management: { label: "Product management", keywords: ["product manager", "product management", "product discovery", "product strategy", "roadmap", "jobs to be done", "product-market fit", "product market fit", "user research", "customer interviews", "prioritisation", "prioritization", "okrs", "product-led", "product leader", "product team", "outcome over output", "opportunity solution tree"] },
  research: { label: "Research & reports", keywords: ["study finds", "survey", "report", "paper", "preprint", "analysis of", "researchers found", "arxiv"] },
  community: { label: "Community discussion", keywords: [] },
} as const;

export type SignalCategory = keyof typeof SIGNAL_CATEGORIES;

/**
 * The STM value chain, from funding to impact. Keywords are deliberately specific to scholarly
 * communication: a match marks an item as in scope, so generic words ("platform", "writing") are not used.
 */
export const VALUE_CHAIN_STAGES: Record<string, string[]> = {
  research_funding: ["research funder", "funder policy", "grant funding", "research grant", "national institutes of health", "ukri", "horizon europe", "wellcome", "gates foundation", "howard hughes"],
  research_creation: ["research workflow", "lab notebook", "electronic lab notebook", "research creation", "academic writing assistant"],
  research_collaboration: ["co-author", "research collaboration", "research network", "authorship"],
  manuscript_preparation: ["manuscript preparation", "author tools", "latex", "overleaf", "language editing", "paperpal", "writefull", "author services"],
  manuscript_submission: ["manuscript submission", "submission system", "scholarone", "editorial manager", "ejournalpress", "submitted manuscripts"],
  editorial_screening: ["desk reject", "manuscript screening", "technical check", "editorial check", "submission screening"],
  research_integrity: ["research integrity", "paper mill", "retraction", "research misconduct", "image manipulation", "plagiarism", "publication ethics"],
  peer_review: ["peer review", "peer reviewer", "referee report", "review process", "reviewer fatigue"],
  editorial_decision: ["editorial decision", "editor-in-chief", "acceptance rate", "handling editor"],
  copyediting: ["copyedit", "copy-edit", "proofread", "language polishing"],
  content_production: ["typesetting", "page composition", "journal production", "book production", "jats", "xml workflow", "author proof", "proofing"],
  publication: ["journal launch", "open access", "version of record", "article publication", "flipped journal"],
  distribution: ["publishing platform", "journal hosting", "content aggregator", "link resolver", "atypon", "silverchair", "highwire"],
  library_acquisition: ["academic library", "research library", "librarian", "library consortium", "consortia", "big deal", "transformative agreement", "read and publish", "subscribe to open"],
  research_discovery: ["research discovery", "scholarly search", "semantic search", "research assistant", "ai search", "google scholar", "literature search", "abstracting and indexing"],
  content_consumption: ["epub accessibility", "accessible publishing", "reading experience", "article page"],
  impact_measurement: ["citation", "impact factor", "altmetric", "bibliometric", "research impact", "journal metrics", "research assessment"],
  post_publication: ["post-publication", "correction notice", "erratum", "expression of concern", "post publication"],
  content_licensing: ["content licensing", "copyright", "ai training data", "content deal", "text and data mining", "rights and permissions", "licensing deal", "licensing agreement"],
  research_data: ["research data", "data repository", "fair data", "data management plan", "data availability", "datacite"],
  content_monetisation: ["apc", "article processing charge", "journal subscription", "publishing revenue", "society publishing", "reprints"],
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
  open_science_policy: { name: "Open science and funder policy", keywords: ["open science", "funder policy", "public access policy", "nih policy", "ostp", "zero embargo", "rights retention", "plan s", "data sharing policy"] },
  research_assessment_reform: { name: "Research assessment reform", keywords: ["research assessment", "coara", "san francisco declaration", "journal impact factor", "university rankings", "responsible metrics"] },
  preprints: { name: "Preprints and new publishing models", keywords: ["preprint", "publish-review-curate", "overlay journal", "biorxiv", "medrxiv", "arxiv", "research square"] },
  library_economics: { name: "Library budgets and consortia", keywords: ["library budget", "consortium", "consortia", "big deal", "transformative agreement", "read and publish", "subscribe to open", "cancellation"] },
  ai_in_editorial_workflows: { name: "AI in editorial and production workflows", keywords: ["ai-assisted", "ai tool", "ai screening", "ai disclosure", "generative ai policy", "ai-generated", "automated typesetting", "ai copyediting"] },
  pm_discovery_practice: { name: "Product discovery and validation", keywords: ["product discovery", "customer interviews", "user research", "assumption testing", "opportunity solution tree", "jobs to be done"] },
  pm_strategy_practice: { name: "Product strategy and prioritisation", keywords: ["product strategy", "roadmap", "prioritisation", "prioritization", "okrs", "product vision"] },
  pm_ai_products: { name: "Building AI products", keywords: ["ai product", "ai features", "llm product", "evals", "ai pm", "ai product manager"] },
  pm_b2b_growth: { name: "B2B product, pricing and growth", keywords: ["b2b saas", "pricing strategy", "product-led growth", "enterprise sales", "go-to-market"] },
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

/**
 * Horizontal adjacencies: other content, publishing and information markets whose moves often reach
 * STM publishing. Signals here count as "adjacent" for the exploration mix. General technology is
 * deliberately not listed: it only enters the feed when it touches scholarly communication.
 */
export const ADJACENT_KEYWORDS: Record<string, string[]> = {
  education_publishing: ["textbook", "courseware", "higher education publishing", "educational publisher", "edtech", "learning materials", "inclusive access"],
  book_and_trade_publishing: ["book publishing", "trade publishing", "publishers weekly", "audiobook", "ebook market", "frankfurt book fair", "london book fair"],
  professional_information: ["legal publishing", "legal information", "tax and accounting information", "professional information", "lexisnexis", "thomson reuters", "wolters kluwer health"],
  clinical_information: ["clinical decision support", "medical education", "drug information", "point of care", "clinical evidence", "medical communications"],
  patents_and_standards: ["patent information", "standards publishing", "technical standards", "standards body", "patent search"],
  news_and_media_publishing: ["news publisher", "newsroom", "media licensing", "news licensing", "ai licensing deal with publishers"],
  research_management: ["research office", "research information system", "current research information", "research management", "grant management"],
  information_services: ["information services", "data and analytics provider", "content intelligence", "knowledge management", "enterprise search"],
};

/**
 * Terms that place an item inside STM and scholarly communication. Specific on purpose: words like
 * "published" or "researchers" appear in any news story and are not enough on their own.
 */
export const STM_TERMS = [
  "scholarly", "scholarly publishing", "academic publishing", "scientific publishing", "stm publishing", "journal", "journals", "peer review",
  "peer-reviewed", "manuscript", "preprint", "open access", "citation", "librarian", "academic library", "university press", "retraction",
  "doi.org", "doi:", "learned society", "society publisher", "research integrity", "research article", "scientific article", "research paper",
  "editorial board", "scientific community", "research community", "open science", "funder", "orcid", "crossref", "jats", "monograph",
];

/** Terms that mark product management practice content. Two or more hits, or a product management source, classify an item as PM. */
export const PRODUCT_MANAGEMENT_TERMS = SIGNAL_CATEGORIES.product_management.keywords;

/** Short scope statement shared by the curator and the evaluator, so both judge relevance the same way. */
export const COVERAGE_SCOPE = `Coverage scope:
- Core: STM (scientific, technical and medical) and scholarly publishing, across the whole value chain: research funding and funder policy, research creation, manuscript preparation and submission, screening and research integrity, peer review, editorial decisions, copyediting, production and typesetting, publication and open access, platforms and distribution, libraries and consortia, discovery and indexing, metrics and research assessment, licensing (including AI training licences), research data, and publisher business models.
- Horizontal adjacencies (in scope, mark as adjacent industry): education and textbook publishing, book and trade publishing, professional and legal information, clinical information and medical communications, patents and standards, news publishers' content and AI licensing, research management systems and information services.
- Product management practice (in scope, category product_management): credible articles on product discovery, strategy, prioritisation, pricing, B2B product work and building AI products. These inform how {org}'s product managers work; score strategic relevance 2-3 unless they deal with publishing or research products directly.
- Technology: in scope only when it is applied to research, scholarly communication or publishing workflows, or comes from a watched organisation. General AI, developer, startup or consumer technology news with no such link is NOT relevant.`;

export const coverageScope = (org: string) => COVERAGE_SCOPE.replace("{org}", org);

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
  open_science: "regulation", research_assessment: "strategy", product_management: "strategy",
};
