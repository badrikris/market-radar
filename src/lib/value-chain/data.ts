/**
 * Curated STM value chain data. Every figure and player here comes from a named source:
 * the TNQ Adjacency Matrix (internal working file, shared by the product team on 15 Dec 2026)
 * or a public page checked on the accessed date. Nothing is invented: where no credible size
 * was found the segment stays "Not sized" and says so.
 *
 * Codes follow the matrix: C = core, U = upstream, D = downstream (the STM value chain);
 * L = adjacent publishing segment, R = new industry (adjacencies). "+" marks cells added
 * to cover moves made by peers.
 */

export type SegmentKind = "value_chain" | "adjacency";
export type Direction = "core" | "upstream" | "downstream" | "adjacent_publishing" | "new_industry";
export type EstimateMethod = "report_est" | "our_est" | "top_down" | "bottom_up" | "academic" | "filing" | "press";
export type SourceType = "market_report" | "annual_report" | "academic_study" | "press" | "company_filing" | "internal_estimate" | "industry_body" | "company_website";
export type Confidence = "low" | "medium" | "high";
/** What a figure measures. Only services_spend is comparable with TNQ's revenue pool. */
export type Measure = "services_spend" | "end_market" | "company_revenue" | "imputed_cost" | "broader_market";

/** Bump when curated data changes, so syncValueChain updates existing databases. */
export const VALUE_CHAIN_DATA_VERSION = 3;

export interface SegmentSeed {
  code: string;
  name: string;
  kind: SegmentKind;
  direction: Direction;
  steps: number;
  description: string;
  tnqBase: string;
  fit: 1 | 2 | 3;
  priority: number;
  foothold: boolean;
  notes: string;
  /** The size cell as written in the matrix. */
  sizeLabel: string;
}

export interface SourceSeed {
  key: string;
  title: string;
  publisher: string;
  url: string | null;
  publishedOn: string | null;
  accessedOn: string;
  type: SourceType;
  quoted: string;
  usage: string;
  /** Shown instead of a published date when the source gives only a month or a "last updated" date. */
  dateNote?: string;
}

export interface EstimateSeed {
  key: string;
  segment: string;
  low: number | null;
  high: number | null;
  year: number | null;
  scope: string;
  method: EstimateMethod;
  confidence: Confidence;
  headline: boolean;
  note: string;
  geography: string;
  measure: Measure;
  sources: SourceSeed[];
}

export interface PlayerSeed {
  segment: string;
  name: string;
  /** Organisation name in the watchlist, when it differs from the player name. */
  org?: string;
  role: string;
  sourceUrl: string | null;
  sourceTitle: string;
}

export interface PeerMoveSeed {
  company: string;
  step: number;
  period: string;
  move: string;
  codes: string[];
  how: string;
  marker: string;
}

const ACCESSED = "2026-12-15";
const B = 1_000_000_000;
const M = 1_000_000;

export const MATRIX_SOURCE_TITLE = "TNQ Adjacency Matrix (internal working file)";

const matrix = (key: string, quoted: string, usage: string): SourceSeed => ({
  key,
  title: MATRIX_SOURCE_TITLE,
  publisher: "TNQ Tech (internal)",
  url: null,
  publishedOn: null,
  accessedOn: ACCESSED,
  type: "internal_estimate",
  quoted,
  usage,
});

export const SEGMENTS: SegmentSeed[] = [
  // Upstream, towards authors (shown top to bottom: furthest first)
  { code: "U4", name: "Author services (editing, writing tools)", kind: "value_chain", direction: "upstream", steps: 4, description: "Language editing, translation and writing tools sold to researchers before submission.", tnqBase: "Language Central, Copy Edit Central", fit: 2, priority: 2, foothold: false, notes: "New; MPS entered via AJE (2024)", sizeLabel: "~$0.6B (est.)" },
  { code: "U3", name: "Peer review workflow management", kind: "value_chain", direction: "upstream", steps: 3, description: "Submission and peer review systems that run the editorial office.", tnqBase: "Editorial Central", fit: 2, priority: 4, foothold: false, notes: "New; competes with submission systems", sizeLabel: "Same bucket as U1" },
  { code: "U2", name: "Research integrity screening", kind: "value_chain", direction: "upstream", steps: 2, description: "Image, text and paper mill screening of manuscripts.", tnqBase: "Image screening, Integrity Central", fit: 3, priority: 9, foothold: true, notes: "Foothold", sizeLabel: "Same bucket as U1" },
  { code: "U1", name: "Submission checks and editorial decision support", kind: "value_chain", direction: "upstream", steps: 1, description: "Technical checks at submission and tools that help editors decide.", tnqBase: "Editorial Central, Integrity Central", fit: 3, priority: 12, foothold: true, notes: "Foothold", sizeLabel: "Part of ~$0.25B peer review tech (est.)" },
  // Core
  { code: "C0", name: "Journal production (core)", kind: "value_chain", direction: "core", steps: 0, description: "Copy editing, XML, pagination, graphics and project management for journal articles.", tnqBase: "Copy editing, XML, pagination; Proof Central, Page Central, Copy Edit Central, Publisher Central", fit: 3, priority: 15, foothold: true, notes: "Crowded, priced per page", sizeLabel: "~$1.0B (est.)" },
  // Downstream, towards readers and AI
  { code: "D1", name: "Accessibility and compliance", kind: "value_chain", direction: "downstream", steps: 1, description: "Accessible EPUB, HTML and PDF, alt text and conformance checks (for example under the European Accessibility Act).", tnqBase: "Accessibility service", fit: 3, priority: 12, foothold: true, notes: "Foothold", sizeLabel: "Not sized" },
  { code: "D2", name: "Repository deposit, metadata and enrichment", kind: "value_chain", direction: "downstream", steps: 2, description: "Deposits to PubMed Central and repositories, metadata registration, taxonomies and semantic enrichment.", tnqBase: "PubMed Central submissions, XML", fit: 3, priority: 9, foothold: true, notes: "Foothold; Straive entered via Scope (2018)", sizeLabel: "Not sized" },
  { code: "D3", name: "Publishing analytics and insights", kind: "value_chain", direction: "downstream", steps: 3, description: "Analytics for publishers and research offices: citations, usage, portfolio and editorial performance.", tnqBase: "Publisher Central, Proof Central", fit: 2, priority: 4, foothold: true, notes: "Foothold", sizeLabel: "Not sized" },
  { code: "D4", name: "Rights, licensing and AI licensing", kind: "value_chain", direction: "downstream", steps: 4, description: "Permissions, rights management and licensing content to AI developers.", tnqBase: "Rights and permissions, XML", fit: 2, priority: 2, foothold: true, notes: "Foothold", sizeLabel: "~$2.3-3.0B AI data licensing (report est.)" },
  { code: "D5+", name: "Hosting and content platforms", kind: "value_chain", direction: "downstream", steps: 4, description: "Platforms that host and deliver journal content to readers.", tnqBase: "None today", fit: 1, priority: 1, foothold: false, notes: "Added; MPS entered via HighWire (2020)", sizeLabel: "~$0.4B (est.)" },
  // Adjacent publishing segments
  { code: "L1", name: "Scholarly books (scale up)", kind: "adjacency", direction: "adjacent_publishing", steps: 1, description: "Production services for scholarly monographs and reference works.", tnqBase: "Production services; books in ~3,000 titles a year", fit: 3, priority: 12, foothold: true, notes: "Foothold; Lumina's core", sizeLabel: "Not sized" },
  { code: "L2", name: "Education and textbook publishing (incl. ed-tech)", kind: "adjacency", direction: "adjacent_publishing", steps: 2, description: "Content, illustration and accessibility for education publishers and ed-tech.", tnqBase: "Illustration, animation, accessibility", fit: 2, priority: 6, foothold: false, notes: "New; MPS (2013-15) and Straive (2020) both entered", sizeLabel: "Not sized" },
  { code: "L3", name: "Trade, professional and magazine publishing", kind: "adjacency", direction: "adjacent_publishing", steps: 3, description: "Production services for trade, professional and magazine publishers.", tnqBase: "Production services", fit: 1, priority: 2, foothold: false, notes: "New; price-driven", sizeLabel: "Not sized" },
  // New industries
  { code: "R1", name: "Healthcare and medical education", kind: "adjacency", direction: "new_industry", steps: 1, description: "Medical education content such as CME summaries.", tnqBase: "CME summaries", fit: 3, priority: 12, foothold: true, notes: "Foothold; MPS entered via Unbound Medicine (2026)", sizeLabel: "Not sized" },
  { code: "R2", name: "Pharma and life sciences documents", kind: "adjacency", direction: "new_industry", steps: 2, description: "Structured medical XML, image screening and editing for pharma documents.", tnqBase: "Medical XML, image screening, editing", fit: 2, priority: 6, foothold: false, notes: "New", sizeLabel: "Not sized" },
  { code: "R3", name: "Corporate, legal and government documents", kind: "adjacency", direction: "new_industry", steps: 3, description: "Accessibility and conversion for corporate, legal and public sector documents.", tnqBase: "Accessibility, conversion", fit: 1, priority: 2, foothold: false, notes: "New; Straive did legal work pre-2006", sizeLabel: "Not sized" },
  { code: "R4+", name: "Corporate learning (enterprise e-learning)", kind: "adjacency", direction: "new_industry", steps: 3, description: "Enterprise e-learning content.", tnqBase: "Illustration, animation, content", fit: 1, priority: 2, foothold: false, notes: "Added; MPS entered via Tata Interactive Systems (2018)", sizeLabel: "Not sized" },
  { code: "R5+", name: "Enterprise data, analytics, AI and outsourcing (banking etc.)", kind: "adjacency", direction: "new_industry", steps: 4, description: "Document structuring, data and AI services for enterprises such as banks.", tnqBase: "Document structuring; Datamatics group channel", fit: 2, priority: 2, foothold: false, notes: "Added; Straive's main move (2023-25); sits with Datamatics", sizeLabel: "Not sized (very large)" },
];

const AAP_2024 = (key: string, quoted: string, usage: string): SourceSeed => ({
  key,
  title: "AAP StatShot Annual Report: publishing revenues totalled $32.5 billion for calendar year 2024",
  publisher: "Association of American Publishers (AAP)",
  url: "https://publishers.org/news/aap-statshot-annual-report-publishing-revenues-totaled-32-5-billion-for-calendar-year-2024/",
  publishedOn: "2025-08-26",
  accessedOn: ACCESSED,
  type: "industry_body",
  quoted,
  usage,
});

const PEER_REVIEW_BUCKET = (segment: string, headline: boolean): EstimateSeed => ({
  key: `${segment.toLowerCase()}-tnq-peer-review-tech`,
  segment,
  low: 0.25 * B,
  high: 0.25 * B,
  year: null,
  scope: "Peer review technology, one bucket shared by U1, U2 and U3 (do not add the three together)",
  method: "our_est",
  confidence: "low",
  headline,
  note: "TNQ working estimate from the market sizing exercise. The matrix does not split it by segment or state a year.",
  geography: "Global",
  measure: "services_spend",
  sources: [matrix(`${segment.toLowerCase()}-src-matrix`, segment === "U1" ? "Part of ~$0.25B peer review tech (est.)" : "Same bucket", "Headline size for this segment; shared with the other peer review segments.")],
});

export const ESTIMATES: EstimateSeed[] = [
  {
    key: "c0-tnq-journal-production",
    segment: "C0",
    low: 1.0 * B,
    high: 1.0 * B,
    year: null,
    scope: "Outsourced journal production services (copy editing, XML, pagination)",
    method: "our_est",
    confidence: "low",
    headline: true,
    note: "TNQ working estimate from the market sizing exercise; the year and method are not stated in the matrix.",
    geography: "Global",
    measure: "services_spend",
    sources: [matrix("c0-src-matrix", "~$1.0B (est.)", "Headline size for the core.")],
  },
  {
    key: "c0-360i-publication-support",
    segment: "C0",
    low: 2.11 * B,
    high: 2.11 * B,
    year: 2025,
    scope: "Publication support services, all formats (books, journals, magazines, reports; design, editorial, printing, marketing)",
    method: "report_est",
    confidence: "low",
    headline: false,
    note: "Much wider scope than journal production; shown for context only. Market report estimate, low reliability; figure from the public summary.",
    geography: "Global",
    measure: "broader_market",
    sources: [{ key: "c0-src-360i", title: "Publication Support Services Market by Type (360iResearch)", publisher: "Research and Markets / 360iResearch", url: "https://www.researchandmarkets.com/reports/6013664/publication-support-services-market-type", publishedOn: null, dateNote: "published Jan 2026", accessedOn: ACCESSED, type: "market_report", quoted: "Valued at USD 2.11 billion in 2025, projected to reach USD 2.36 billion in 2026 and USD 4.89 billion by 2032 (CAGR 12.71%)", usage: "Context: upper bound for a much broader services market." }],
  },
  {
    key: "c0-simba-st-publishing",
    segment: "C0",
    low: 13.5 * B,
    high: 13.5 * B,
    year: 2024,
    scope: "Global scientific and technical publishing revenue (the publishers TNQ sells to, not the services market)",
    method: "report_est",
    confidence: "low",
    headline: false,
    note: "Customer revenue pool, not a services market. Shown to put the services estimate in proportion.",
    geography: "Global",
    measure: "end_market",
    sources: [{ key: "c0-src-simba", title: "Global Scientific & Technical Publishing, 6th Edition", publisher: "Simba Information (Freedonia Group)", url: "https://www.marketresearch.com/Simba-Information-Reports-v3481/Global-Scientific-Technical-Publishing-Edition-43998933", publishedOn: "2026-02-23", accessedOn: ACCESSED, type: "market_report", quoted: "Generated $13.5 billion in revenue in 2024, up 2.8% on 2023; forecast $15.3 billion by 2029 (CAGR 2.2%)", usage: "Context: size of the customer base's revenue." }],
  },
  PEER_REVIEW_BUCKET("U1", true),
  PEER_REVIEW_BUCKET("U2", true),
  {
    key: "u2-leblanc-peer-review-cost",
    segment: "U2",
    low: 6 * B,
    high: 6 * B,
    year: 2020,
    scope: "Global cost of reviewers' time spent on peer review (unpaid labour, not vendor spend)",
    method: "academic",
    confidence: "medium",
    headline: false,
    note: "Imputed value of reviewer time, not a market: nobody spends this on tools. The paper builds on the 2021 Aczel et al. study of 2020 data. The same paper's own survey gives US$1.1-1.7 billion a year. Never add it to market totals.",
    geography: "Global",
    measure: "imputed_cost",
    sources: [{ key: "u2-src-leblanc", title: "Scientific sinkhole: estimating the cost of peer review based on survey data with snowball sampling", publisher: "Research Integrity and Peer Review (LeBlanc et al.)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10122980", publishedOn: "2023-04-24", accessedOn: ACCESSED, type: "academic_study", quoted: "The global cost of peer-review was estimated at US$6 billion in 2020", usage: "Context: size of the problem, cited in the matrix as '~$6B hidden peer review cost'." }],
  },
  {
    key: "u2-leblanc-peer-review-cost-survey",
    segment: "U2",
    low: 1.1 * B,
    high: 1.7 * B,
    year: null,
    scope: "Yearly cost of reviewers' time from the same paper's survey data (unpaid labour, not vendor spend)",
    method: "academic",
    confidence: "medium",
    headline: false,
    note: "Conservative alternative to the $6B figure. Imputed value of time, not a market.",
    geography: "Global",
    measure: "imputed_cost",
    sources: [{ key: "u2-src-leblanc-survey", title: "Scientific sinkhole: estimating the cost of peer review based on survey data with snowball sampling", publisher: "Research Integrity and Peer Review (LeBlanc et al.)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10122980", publishedOn: "2023-04-24", accessedOn: ACCESSED, type: "academic_study", quoted: "US$1.1-1.7 billion for the scientific community per year", usage: "Context: conservative estimate of the problem's size." }],
  },
  PEER_REVIEW_BUCKET("U3", true),
  {
    key: "u4-tnq-author-services",
    segment: "U4",
    low: 0.6 * B,
    high: 0.6 * B,
    year: null,
    scope: "Author services: language editing and writing tools sold to researchers",
    method: "our_est",
    confidence: "low",
    headline: true,
    note: "TNQ working estimate from the market sizing exercise; the year is not stated.",
    geography: "Global",
    measure: "services_spend",
    sources: [matrix("u4-src-matrix", "~$0.6B (est.)", "Headline size for author services.")],
  },
  {
    key: "d4-straits-academic-ai-licensing",
    segment: "D4",
    low: 462.32 * M,
    high: 462.32 * M,
    year: 2025,
    scope: "AI datasets and licensing for academic research and publishing, global (STM-specific)",
    method: "report_est",
    confidence: "low",
    headline: true,
    note: "The only global STM-specific figure found. Market report estimate, low reliability; the reported AI revenue of Wiley and Taylor & Francis below are hard anchors.",
    geography: "Global",
    measure: "end_market",
    sources: [{ key: "d4-src-straits", title: "AI Datasets and Licensing for Academic Research and Publishing Market", publisher: "Straits Research", url: "https://straitsresearch.com/report/ai-datasets-and-licensing-for-academic-research-and-publishing-market", publishedOn: null, dateNote: "last updated 24 Aug 2026", accessedOn: ACCESSED, type: "market_report", quoted: "Valued at USD 462.32 million in 2025; USD 581.14 million in 2026; USD 3,622.10 million by 2034 (CAGR 25.7%)", usage: "Headline size for STM AI licensing." }],
  },
  {
    key: "d4-wiley-ai-revenue",
    segment: "D4",
    low: 49 * M,
    high: 49 * M,
    year: 2026,
    scope: "One publisher's reported AI revenue (Wiley, fiscal 2026), mostly AI licensing",
    method: "filing",
    confidence: "high",
    headline: false,
    note: "A reported result, not a market size. Useful as an anchor for how much a large STM publisher earns from AI deals.",
    geography: "Global",
    measure: "company_revenue",
    sources: [{ key: "d4-src-wiley", title: "Wiley fourth quarter and fiscal 2026 results", publisher: "John Wiley & Sons", url: "https://newsroom.wiley.com/press-releases/press-release-details/2026/Research-and-AI-Momentum-Record-Margins-and-Cash-Flow-Growth-Highlight-Wileys-Fourth-Quarter-and-Fiscal-2026-Results/default.aspx", publishedOn: "2026-06-16", accessedOn: ACCESSED, type: "company_filing", quoted: "Delivered $49 million of AI revenue (+23%) with recurring revenue rapidly scaling", usage: "Anchor: hard data point for STM AI licensing." }],
  },
  {
    key: "d4-tandf-ai-revenue",
    segment: "D4",
    low: 75 * M,
    high: 75 * M,
    year: 2024,
    scope: "One publisher group's expected AI partnership revenue (Informa / Taylor & Francis, 2024)",
    method: "press",
    confidence: "medium",
    headline: false,
    note: "Company expectation reported by the trade press, not a company filing and not a market size. The source gives £58m ($75m) and shows no publication date.",
    geography: "Global",
    measure: "company_revenue",
    sources: [{ key: "d4-src-tandf", title: "Taylor & Francis set to make $58m from AI in 2024 as it reveals second partnership", publisher: "The Bookseller", url: "https://thebookseller.com/news/taylor-francis-set-to-make-58m-from-ai-in-2024-as-it-reveals-second-partnership", publishedOn: null, accessedOn: ACCESSED, type: "press", quoted: "Informa expects to earn £58m ($75m) from Artificial Intelligence (AI) partnerships in 2024", usage: "Anchor: second hard data point for STM AI licensing." }],
  },
  {
    key: "d4-factmr-ai-licensing",
    segment: "D4",
    low: 2.3 * B,
    high: 3.0 * B,
    year: 2025,
    scope: "General AI training data licensing and royalty brokerage, all content types (news, images, forums), not STM",
    method: "report_est",
    confidence: "low",
    headline: false,
    note: "The figure the matrix cites. Correctly quoted, but it sizes all AI data licensing, so it overstates the STM opportunity. Low is 2025, high is 2026. Market report estimate, low reliability.",
    geography: "Global",
    measure: "broader_market",
    sources: [
      { key: "d4-src-factmr", title: "AI Training Data Licensing & Royalty Brokerage Services Market", publisher: "Fact.MR", url: "https://www.factmr.com/report/ai-training-data-licensing-and-royalty-brokerage-services-market", publishedOn: "2026-06-19", accessedOn: ACCESSED, type: "market_report", quoted: "USD 2.3 billion (2025), USD 3.0 billion (2026), forecast USD 45.0 billion by 2036 (CAGR 31.1%)", usage: "Context: general AI licensing; replaced as headline by the STM-specific figure." },
      matrix("d4-src-matrix", "~$2.3-3.0B AI data licensing (report est.)", "Shows where the matrix figure came from."),
    ],
  },
  {
    key: "d5-tnq-hosting",
    segment: "D5+",
    low: 0.4 * B,
    high: 0.4 * B,
    year: null,
    scope: "Hosting and content delivery platforms for scholarly publishers",
    method: "our_est",
    confidence: "low",
    headline: true,
    note: "TNQ working estimate from the market sizing exercise; the year is not stated.",
    geography: "Global",
    measure: "services_spend",
    sources: [matrix("d5-src-matrix", "~$0.4B (est.)", "Headline size for hosting platforms.")],
  },
  // Adjacencies. None of these were sized in the matrix; the figures below size the end market or the
  // nearest third-party market, so read the scope line before comparing them with the value chain.
  {
    key: "l1-aap-university-presses",
    segment: "L1",
    low: 350 * M,
    high: 350 * M,
    year: 2024,
    scope: "US university press revenue (publisher revenue, not services spend; US only)",
    method: "report_est",
    confidence: "medium",
    headline: true,
    note: "Industry body figure for the US only. Commercial scholarly book publishers sit in other AAP categories, so this understates the segment. Services spend is a fraction of publisher revenue. No global scholarly book figure was found on a public page.",
    geography: "US",
    measure: "end_market",
    sources: [AAP_2024("l1-src-aap", "University Presses increased 3.1% to $350 million (2024)", "End-market size for scholarly books.")],
  },
  {
    key: "l2-aap-education",
    segment: "L2",
    low: 4.3 * B,
    high: 9.6 * B,
    year: 2024,
    scope: "US publisher revenue: higher education course materials (low) to higher education plus PreK-12 instructional materials (high). Not services spend; US only",
    method: "report_est",
    confidence: "medium",
    headline: true,
    note: "End market for education publishers in the US. Excludes ed-tech platforms outside AAP reporting.",
    geography: "US",
    measure: "end_market",
    sources: [AAP_2024("l2-src-aap", "Higher Education Course Materials: $4.3 billion; PreK-12 Instructional Materials: $5.3 billion (2024)", "Low = higher education; high = higher education plus PreK-12.")],
  },
  {
    key: "l3-aap-trade",
    segment: "L3",
    low: 21.2 * B,
    high: 21.2 * B,
    year: 2024,
    scope: "US trade (consumer) book publisher revenue. Excludes magazines; not services spend; US only",
    method: "report_est",
    confidence: "medium",
    headline: true,
    note: "Large end market but production services are price-driven, as the matrix notes. Magazine publishing is not included.",
    geography: "US",
    measure: "end_market",
    sources: [AAP_2024("l3-src-aap", "Trade (consumer books): $21.2 billion (2024)", "Headline end market for trade publishing.")],
  },
  {
    key: "r1-accme-income",
    segment: "R1",
    low: 3.7 * B,
    high: 3.7 * B,
    year: 2024,
    scope: "Total income reported by ACCME-accredited continuing medical education providers (US)",
    method: "report_est",
    confidence: "high",
    headline: true,
    note: "Reported by the US accreditor, so it is a measured figure, not a forecast. US accredited CME only.",
    geography: "US",
    measure: "end_market",
    sources: [{ key: "r1-src-accme", title: "ACCME Releases 2024 Data Report: Evolving Impact in a Shifting Landscape", publisher: "Accreditation Council for Continuing Medical Education (ACCME)", url: "https://accme.org/news/accme-releases-2024-data-report-evolving-impact-in-a-shifting-landscape/", publishedOn: "2025-06-30", accessedOn: ACCESSED, type: "industry_body", quoted: "Total reported income reached $3.7 billion, a record high; commercial support declined 5%", usage: "Headline size for medical education." }],
  },
  {
    key: "r2-gvr-medical-writing",
    segment: "R2",
    low: 5.1 * B,
    high: 5.1 * B,
    year: 2025,
    scope: "Global medical writing market (regulatory, clinical and scientific writing for pharma and biotech)",
    method: "report_est",
    confidence: "low",
    headline: true,
    note: "Covers writing services; document structuring and XML for pharma are a part of it, not all of it. Paywalled report, figure from the public summary.",
    geography: "Global",
    measure: "services_spend",
    sources: [{ key: "r2-src-gvr", title: "Medical Writing Market Size, Share and Trends Report", publisher: "Grand View Research", url: "https://www.grandviewresearch.com/industry-analysis/medical-writing-market", publishedOn: null, accessedOn: ACCESSED, type: "market_report", quoted: "USD 5.1 billion in 2025; USD 5.6 billion in 2026; USD 11.1 billion by 2033 (CAGR 10.2%)", usage: "Headline size for pharma documents." }],
  },
  {
    key: "r3-gvr-lpo",
    segment: "R3",
    low: 13.67 * B,
    high: 13.67 * B,
    year: 2022,
    scope: "Global legal process outsourcing (legal documents only; corporate and government documents not sized)",
    method: "report_est",
    confidence: "low",
    headline: true,
    note: "Covers only the legal part of this adjacency and is from 2022. The report's 31.4% yearly growth forecast looks aggressive; treat as a rough guide.",
    geography: "Global",
    measure: "services_spend",
    sources: [{ key: "r3-src-gvr", title: "Legal Process Outsourcing Market Size Report", publisher: "Grand View Research", url: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", publishedOn: null, accessedOn: ACCESSED, type: "market_report", quoted: "USD 13.67 billion in 2022; forecast USD 117.89 billion by 2030 (CAGR 31.4%)", usage: "Headline size for the legal part of this adjacency." }],
  },
  {
    key: "r4-gvr-corporate-elearning",
    segment: "R4+",
    low: 104.3 * B,
    high: 104.3 * B,
    year: 2024,
    scope: "Global corporate e-learning, including platforms and software (content development is a part of it)",
    method: "report_est",
    confidence: "low",
    headline: true,
    note: "Includes learning platforms such as SAP, Oracle and Docebo, so it overstates the content services TNQ could sell. No public figure for content development alone was found.",
    geography: "Global",
    measure: "broader_market",
    sources: [{ key: "r4-src-gvr", title: "Corporate E-learning Market Size Report", publisher: "Grand View Research", url: "https://www.grandviewresearch.com/industry-analysis/corporate-e-learning-market-report", publishedOn: null, accessedOn: ACCESSED, type: "market_report", quoted: "USD 104.3 billion in 2024; forecast USD 335.0 billion by 2030 (CAGR 21.7%)", usage: "Upper bound for corporate learning." }],
  },
  {
    key: "r5-gvr-kpo",
    segment: "R5+",
    low: 102.2 * B,
    high: 102.2 * B,
    year: 2025,
    scope: "Global knowledge process outsourcing (research, analytics, data and document services across industries)",
    method: "report_est",
    confidence: "low",
    headline: true,
    note: "Matches the matrix label 'very large'. Banking and data work sits with the Datamatics group rather than Lumina.",
    geography: "Global",
    measure: "broader_market",
    sources: [{ key: "r5-src-gvr", title: "Knowledge Process Outsourcing Market Size Report", publisher: "Grand View Research", url: "https://www.grandviewresearch.com/industry-analysis/knowledge-process-outsourcing-kpo-market", publishedOn: null, accessedOn: ACCESSED, type: "market_report", quoted: "USD 102.2 billion in 2025; USD 116.8 billion in 2026; forecast USD 275.4 billion by 2033 (CAGR 13.0%)", usage: "Headline size for enterprise data and analytics outsourcing." }],
  },
];

/** Segments with no credible figure yet, and what was checked. Shown on the page so the gap is visible. */
export const SIZING_GAPS: Record<string, string> = {
  D1: "Not sized. No public estimate of accessibility spend by scholarly publishers was found; general digital accessibility reports cover all industries.",
  D2: "Not sized. No public estimate of metadata, deposit and enrichment services for publishers was found.",
  D3: "Not sized. Research analytics products (Dimensions, SciVal, InCites) sit inside larger company results and are not reported separately.",
};

const SK = "https://scholarlykitchen.sspnet.org/2024/10/28/silverchair-buys-scholarone-from-clarivate/";

export const PLAYERS: PlayerSeed[] = [
  // C0 Journal production
  { segment: "C0", name: "Straive", role: "Content services and journal production at scale (formerly SPi Global)", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  { segment: "C0", name: "MPS Limited", role: "Typesetting and content services; research segment 60% of FY26 revenue", sourceUrl: "https://www.mpslimited.com", sourceTitle: "MPS Limited website" },
  { segment: "C0", name: "Lumina Datamatics", role: "Journal and book production; owns TNQ (100% by July 2026)", sourceUrl: "https://luminad.com", sourceTitle: "Lumina Datamatics website" },
  { segment: "C0", name: "Aptara", role: "Content production and digital publishing services", sourceUrl: "https://www.aptaracorp.com", sourceTitle: "Aptara website" },
  { segment: "C0", name: "Integra", role: "Journal production and editorial services", sourceUrl: "https://www.integranxt.com", sourceTitle: "Integra website" },
  { segment: "C0", name: "Newgen KnowledgeWorks", role: "Journal and book production services", sourceUrl: "https://www.newgenkw.com", sourceTitle: "Newgen KnowledgeWorks website" },
  { segment: "C0", name: "KGL", role: "Journal production, editorial and accessibility services", sourceUrl: "https://www.kwglobal.com", sourceTitle: "KGL website" },
  { segment: "C0", name: "Cenveo Publisher Services", role: "Full-service journal production (Taylor & Francis contract announced in 2018; source is dated)", sourceUrl: "https://prnewswire.com/news-releases/taylor--francis-group-awards-full-service-production-for-global-journal-content-to-cenveo-300624971.html", sourceTitle: "Taylor & Francis awards journal production to Cenveo" },
  { segment: "C0", name: "Westchester Publishing Services", role: "Production services for scholarly publishers", sourceUrl: "https://www.westchesterpublishingservices.com/about-us/markets-we-serve/", sourceTitle: "Westchester: markets we serve" },
  { segment: "C0", name: "Kriyadocs", role: "Production workflow platform and services (Exeter Premedia Services)", sourceUrl: "https://www.kriyadocs.com", sourceTitle: "Kriyadocs website" },
  // U1 Submission checks and decision support
  { segment: "U1", name: "ScholarOne (Silverchair)", org: "Silverchair", role: "Submission system with built-in checks; bought from Clarivate by Silverchair in 2024", sourceUrl: SK, sourceTitle: "Scholarly Kitchen: Silverchair buys ScholarOne from Clarivate" },
  { segment: "U1", name: "Editorial Manager (Aries Systems, Elsevier)", org: "Elsevier", role: "Submission system used by many societies and publishers", sourceUrl: "https://www.ariessys.com", sourceTitle: "Aries Systems website" },
  { segment: "U1", name: "Paperpal Preflight (Cactus)", org: "Cactus Communications", role: "Automated manuscript checks at submission", sourceUrl: "https://cactusglobal.com", sourceTitle: "Cactus Communications website" },
  { segment: "U1", name: "Morressier", role: "Integrity and workflow tools for publishers", sourceUrl: "https://www.morressier.com", sourceTitle: "Morressier website" },
  // U2 Research integrity screening
  { segment: "U2", name: "STM Integrity Hub", role: "Shared screening platform run by the STM association (paper mill and duplicate submission checks)", sourceUrl: "https://stm-assoc.org/stm-integrity-hub/", sourceTitle: "STM Integrity Hub" },
  { segment: "U2", name: "Proofig", role: "AI image integrity checks", sourceUrl: "https://blog.mdpi.com/2025/09/10/proofig-ai/", sourceTitle: "MDPI blog: Proofig AI" },
  { segment: "U2", name: "Imagetwin", role: "Image duplication and manipulation detection", sourceUrl: "https://timeshighereducation.com/news/new-tools-help-detect-fraudulent-images-scientific-papers", sourceTitle: "Times Higher Education: new tools help detect fraudulent images" },
  { segment: "U2", name: "Clear Skies (Elsevier)", org: "Elsevier", role: "Paper mill and misconduct detection (Papermill Alarm, Oversight). Acquired by Elsevier on 13 Nov 2026; Oversight to be integrated into Check Integrity; existing customers still served", sourceUrl: "https://www.elsevier.com/about/press-releases/elsevier-enhances-research-integrity-capabilities-with-clear-skies-acquisition", sourceTitle: "Elsevier: Clear Skies acquisition (13 Nov 2026)" },
  { segment: "U2", name: "Crossref Similarity Check", org: "Crossref", role: "Text similarity checks (powered by Turnitin iThenticate) for Crossref members", sourceUrl: "https://www.crossref.org", sourceTitle: "Crossref website" },
  // U3 Peer review workflow
  { segment: "U3", name: "ScholarOne (Silverchair)", org: "Silverchair", role: "Peer review workflow system", sourceUrl: SK, sourceTitle: "Scholarly Kitchen: Silverchair buys ScholarOne from Clarivate" },
  { segment: "U3", name: "Editorial Manager (Aries Systems, Elsevier)", org: "Elsevier", role: "Peer review workflow system", sourceUrl: "https://www.ariessys.com", sourceTitle: "Aries Systems website" },
  { segment: "U3", name: "eJournalPress (Wiley)", org: "Wiley", role: "Peer review workflow system owned by Wiley", sourceUrl: "https://www.ejournalpress.com", sourceTitle: "eJournalPress website" },
  { segment: "U3", name: "Open Journal Systems (PKP)", org: "Public Knowledge Project", role: "Open source journal and review management", sourceUrl: "https://pkp.sfu.ca", sourceTitle: "Public Knowledge Project website" },
  { segment: "U3", name: "Scholastica", role: "Peer review and publishing software for smaller journals", sourceUrl: "https://scholasticahq.com", sourceTitle: "Scholastica website" },
  // U4 Author services
  { segment: "U4", name: "Editage and Paperpal (Cactus)", org: "Cactus Communications", role: "Language editing, translation and AI writing assistant", sourceUrl: "https://ease.org.uk/editorial-services/editage-english-language-editing-translation-author-education-and-journal-support-services/", sourceTitle: "EASE: Editage editorial services" },
  { segment: "U4", name: "AJE (MPS)", org: "MPS Limited", role: "Author editing services, now \"AJE Powered by MPS\". The TNQ matrix records MPS bought it from Springer Nature in 2024 for $8.4M", sourceUrl: "https://www.aje.com/publishers/", sourceTitle: "AJE for publishers" },
  { segment: "U4", name: "Enago (Crimson Interactive)", role: "Language editing and publication support", sourceUrl: "https://www.enago.com/publishers/about-us", sourceTitle: "Enago: who we are" },
  { segment: "U4", name: "Charlesworth Author Services", role: "Language editing and publication support for researchers", sourceUrl: "https://www.cwauthors.com/about-us", sourceTitle: "Charlesworth Author Services: about" },
  { segment: "U4", name: "Edanz", role: "Editing and publication support", sourceUrl: "https://www.researchandmarkets.com/reports/6013664/publication-support-services-market-type", sourceTitle: "360iResearch: publication support services key companies" },
  { segment: "U4", name: "Writefull (Digital Science)", org: "Writefull", role: "AI language feedback for academic writing", sourceUrl: "https://www.writefull.com", sourceTitle: "Writefull website" },
  // D1 Accessibility
  { segment: "D1", name: "KGL", role: "Accessibility remediation and guidance for publishers", sourceUrl: "https://www.kwglobal.com/wp-content/uploads/2024/09/Accessibility-for-Publishers-Updated-Edition.pdf", sourceTitle: "KGL: Accessibility for Publishers" },
  { segment: "D1", name: "Benetech", role: "Global Certified Accessible certification for publishers' accessible EPUB", sourceUrl: "https://benetech.org/work-area/content-services/", sourceTitle: "Benetech: Global Certified Accessible" },
  { segment: "D1", name: "HighWire (MPS)", org: "HighWire Press", role: "Accessibility compliance on hosted platforms", sourceUrl: "https://www.highwirepress.com/blog/accessibility-compliance-publishing-strategic-advantage/", sourceTitle: "HighWire: Accessibility compliance for publishers" },
  { segment: "D1", name: "Straive", role: "Accessibility conversion as part of content services", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  // D2 Repository deposit, metadata and enrichment
  { segment: "D2", name: "Crossref", role: "DOI and metadata registration for scholarly content", sourceUrl: "https://www.crossref.org", sourceTitle: "Crossref website" },
  { segment: "D2", name: "PubMed Central (NLM)", role: "US National Library of Medicine full-text archive; deposit target for TNQ's PMC submissions", sourceUrl: "https://pmc.ncbi.nlm.nih.gov", sourceTitle: "PubMed Central" },
  { segment: "D2", name: "DataCite", role: "DOIs and metadata for datasets and other research outputs", sourceUrl: "https://datacite.org", sourceTitle: "DataCite website" },
  { segment: "D2", name: "ORCID", role: "Researcher identifiers linked to publication metadata", sourceUrl: "https://orcid.org", sourceTitle: "ORCID website" },
  { segment: "D2", name: "Straive", role: "Enrichment, taxonomies and metadata; entered via Scope e-Knowledge Center (2018)", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  // D3 Publishing analytics
  { segment: "D3", name: "Digital Science (Dimensions, Altmetric)", org: "Digital Science", role: "Research database and attention analytics", sourceUrl: "https://www.dimensions.ai/products", sourceTitle: "Dimensions products" },
  { segment: "D3", name: "Clarivate (Web of Science, InCites, JCR)", org: "Clarivate", role: "Citation index, research analytics and journal metrics", sourceUrl: "https://clarivate.com/products/scientific-and-academic-research/research-analytics-evaluation-and-management-solutions/", sourceTitle: "Clarivate research analytics" },
  { segment: "D3", name: "Elsevier (Scopus, SciVal)", org: "Elsevier", role: "Citation database and research analytics", sourceUrl: "https://www.elsevier.com/products/scival/research-analytics", sourceTitle: "Elsevier SciVal research analytics" },
  { segment: "D3", name: "Scholarly iQ", role: "Usage statistics and analytics for publishers", sourceUrl: "https://scholarlyiq.com/about/", sourceTitle: "Scholarly iQ: about" },
  { segment: "D3", name: "ATC", role: "Usage and predictive analytics for publishers", sourceUrl: "https://www.atc.gr/usage-predictive-analytics-for-publishers/", sourceTitle: "ATC: usage analytics for publishers" },
  { segment: "D3", name: "OpenAlex", role: "Open index of scholarly works used for analytics", sourceUrl: "https://openalex.org", sourceTitle: "OpenAlex website" },
  // D4 Rights, licensing and AI licensing
  { segment: "D4", name: "Copyright Clearance Center", role: "RightsLink permissions and an AI Systems Training License", sourceUrl: "https://www.copyright.com/wp-content/uploads/2026/03/AISTL-Overview-Sheet.pdf", sourceTitle: "CCC: AI Systems Training License overview" },
  { segment: "D4", name: "Wiley", role: "STM publisher licensing content to AI developers; $49M AI revenue in fiscal 2026", sourceUrl: "https://newsroom.wiley.com/press-releases/press-release-details/2026/Research-and-AI-Momentum-Record-Margins-and-Cash-Flow-Growth-Highlight-Wileys-Fourth-Quarter-and-Fiscal-2026-Results/default.aspx", sourceTitle: "Wiley fiscal 2026 results" },
  { segment: "D4", name: "Taylor & Francis", role: "STM publisher licensing content to AI developers; expected $75M from AI partnerships in 2024", sourceUrl: "https://thebookseller.com/news/taylor-francis-set-to-make-58m-from-ai-in-2024-as-it-reveals-second-partnership", sourceTitle: "The Bookseller: Taylor & Francis AI revenue" },
  { segment: "D4", name: "Human Native AI", role: "General AI licensing: AI training data licensing marketplace", sourceUrl: "https://www.factmr.com/report/ai-training-data-licensing-and-royalty-brokerage-services-market", sourceTitle: "Fact.MR: key players in general AI training data licensing" },
  { segment: "D4", name: "ProRata.ai", role: "General AI licensing: Attribution and revenue sharing for content used by AI", sourceUrl: "https://www.factmr.com/report/ai-training-data-licensing-and-royalty-brokerage-services-market", sourceTitle: "Fact.MR: key players in general AI training data licensing" },
  { segment: "D4", name: "TollBit", role: "General AI licensing: Paid access for AI crawlers and agents", sourceUrl: "https://www.factmr.com/report/ai-training-data-licensing-and-royalty-brokerage-services-market", sourceTitle: "Fact.MR: key players in general AI training data licensing" },
  // D5+ Hosting platforms
  { segment: "D5+", name: "Atypon (Wiley)", org: "Wiley", role: "Literatum hosting platform; owned by Wiley since 2016", sourceUrl: "https://atypon.com/about-us/atypon-ownership", sourceTitle: "Atypon: ownership" },
  { segment: "D5+", name: "Silverchair", role: "Hosting platform; added ScholarOne in 2024", sourceUrl: SK, sourceTitle: "Scholarly Kitchen: Silverchair buys ScholarOne from Clarivate" },
  { segment: "D5+", name: "HighWire (MPS)", org: "HighWire Press", role: "Hosting platform; acquired by MPS in 2020", sourceUrl: "https://www.mpslimited.com/press/mps-completes-acquisition-of-highwire-press-to-accelerate-platform-business/", sourceTitle: "MPS completes acquisition of HighWire Press" },
  { segment: "D5+", name: "Ingenta", role: "Ingenta Edify and Ingenta Connect content platforms", sourceUrl: "https://www.ingenta.com/products/content-management/ingenta-edify/", sourceTitle: "Ingenta Edify" },
  { segment: "D5+", name: "Scholastica", role: "Hosting for smaller and open access journals", sourceUrl: "https://scholasticahq.com", sourceTitle: "Scholastica website" },
  // Adjacencies
  { segment: "L1", name: "Lumina Datamatics", role: "Books and digital publishing services; Lumina's core business", sourceUrl: "https://luminad.com", sourceTitle: "Lumina Datamatics website" },
  { segment: "L1", name: "Straive", role: "Book production; returned to publishing core 2013-17", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  { segment: "L1", name: "Newgen KnowledgeWorks", role: "Book production services", sourceUrl: "https://www.newgenkw.com", sourceTitle: "Newgen KnowledgeWorks website" },
  { segment: "L1", name: "Integra", role: "Book production and editorial services", sourceUrl: "https://www.integranxt.com", sourceTitle: "Integra website" },
  { segment: "L1", name: "KGL", role: "Book production and accessibility services", sourceUrl: "https://www.kwglobal.com", sourceTitle: "KGL website" },
  { segment: "L2", name: "MPS Limited", role: "Education services, 27% of FY26 revenue; entered via Element LLC, EPS and TSI Evolve (2013-15)", sourceUrl: "https://www.mpslimited.com", sourceTitle: "MPS Limited website" },
  { segment: "L2", name: "Straive", role: "Education technology; bought LearningMate (2020)", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  { segment: "L2", name: "Aptara", role: "Education content and digital learning services", sourceUrl: "https://www.aptaracorp.com", sourceTitle: "Aptara website" },
  { segment: "L2", name: "Lumina Datamatics", role: "Education publishing services", sourceUrl: "https://luminad.com", sourceTitle: "Lumina Datamatics website" },
  { segment: "L3", name: "Aptara", role: "Content production for trade and professional publishers", sourceUrl: "https://www.aptaracorp.com", sourceTitle: "Aptara website" },
  { segment: "L3", name: "Straive", role: "Content production across publishing segments", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  { segment: "L3", name: "Newgen KnowledgeWorks", role: "Production services for trade and professional publishers", sourceUrl: "https://www.newgenkw.com", sourceTitle: "Newgen KnowledgeWorks website" },
  { segment: "R1", name: "MPS Limited (Unbound Medicine)", org: "MPS Limited", role: "Healthcare knowledge and learning; bought Unbound Medicine (announced 12 Feb 2026; $16.5M per the TNQ matrix)", sourceUrl: "https://www.mpslimited.com/press/mps-acquires-unbound-medicine-expands-into-healthcare-knowledge-management/", sourceTitle: "MPS acquires Unbound Medicine" },
  { segment: "R1", name: "Medscape Education (WebMD)", role: "Accredited continuing medical education provider", sourceUrl: "https://help.medscape.com/hc/en-us/articles/360010468592-About-Medscape-Education", sourceTitle: "About Medscape Education" },
  { segment: "R1", name: "Wolters Kluwer", role: "Clinical and medical education content (Ovid, Lippincott)", sourceUrl: "https://www.wolterskluwer.com", sourceTitle: "Wolters Kluwer website" },
  { segment: "R2", name: "IQVIA", role: "Regulatory and clinical writing for pharma", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/medical-writing-market", sourceTitle: "Grand View Research: medical writing key companies" },
  { segment: "R2", name: "Parexel", role: "Regulatory and medical writing", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/medical-writing-market", sourceTitle: "Grand View Research: medical writing key companies" },
  { segment: "R2", name: "Freyr", role: "Regulatory affairs and medical writing services", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/medical-writing-market", sourceTitle: "Grand View Research: medical writing key companies" },
  { segment: "R2", name: "Certara", role: "Regulatory writing (Synchrogenix)", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/medical-writing-market", sourceTitle: "Grand View Research: medical writing key companies" },
  { segment: "R2", name: "Cactus Communications", role: "Medical communications and writing", sourceUrl: "https://businesswire.com/news/home/20250804964013/en/Medical-Writing-Market-Trends-Forecast-Report-2025-2033-Featuring-Parexel-Trilogy-Writing-Consulting-Freyr-Cactus-Communications-Labcorp-IQVIA-Omics-International-Synchrogenix---ResearchAndMarkets.com", sourceTitle: "Research and Markets: medical writing market report" },
  { segment: "R3", name: "UnitedLex", role: "Legal process outsourcing", sourceUrl: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", sourceTitle: "Grand View Research: LPO key companies" },
  { segment: "R3", name: "Integreon", role: "Legal and document services", sourceUrl: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", sourceTitle: "Grand View Research: LPO key companies" },
  { segment: "R3", name: "QuisLex", role: "Legal process outsourcing", sourceUrl: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", sourceTitle: "Grand View Research: LPO key companies" },
  { segment: "R3", name: "Infosys", role: "Legal process outsourcing", sourceUrl: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", sourceTitle: "Grand View Research: LPO key companies" },
  { segment: "R3", name: "Evalueserve", role: "Legal and IP research services", sourceUrl: "https://grandviewresearch.com/industry-analysis/legal-process-outsourcing-lpo-market", sourceTitle: "Grand View Research: LPO key companies" },
  { segment: "R4+", name: "MPS Limited", role: "Corporate learning, 13% of FY26 revenue; bought Tata Interactive Systems (2018), EI Design and Liberate Group", sourceUrl: "https://www.mpslimited.com", sourceTitle: "MPS Limited website" },
  { segment: "R4+", name: "Skillsoft", role: "Corporate learning content", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/corporate-e-learning-market-report", sourceTitle: "Grand View Research: corporate e-learning key companies" },
  { segment: "R4+", name: "Allen Communication Learning Services", role: "Custom learning design and content", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/corporate-e-learning-market-report", sourceTitle: "Grand View Research: corporate e-learning key companies" },
  { segment: "R4+", name: "Designing Digitally", role: "Custom e-learning development", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/corporate-e-learning-market-report", sourceTitle: "Grand View Research: corporate e-learning key companies" },
  { segment: "R5+", name: "Straive", role: "Data, analytics and AI; bought Gramener and SG Analytics (2023-25)", sourceUrl: "https://www.straive.com", sourceTitle: "Straive website" },
  { segment: "R5+", name: "Genpact", role: "Knowledge process outsourcing and analytics", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/knowledge-process-outsourcing-kpo-market", sourceTitle: "Grand View Research: KPO key companies" },
  { segment: "R5+", name: "EXL", role: "Data and analytics outsourcing", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/knowledge-process-outsourcing-kpo-market", sourceTitle: "Grand View Research: KPO key companies" },
  { segment: "R5+", name: "Accenture", role: "Knowledge process outsourcing", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/knowledge-process-outsourcing-kpo-market", sourceTitle: "Grand View Research: KPO key companies" },
  { segment: "R5+", name: "Mphasis", role: "Knowledge process outsourcing", sourceUrl: "https://www.grandviewresearch.com/industry-analysis/knowledge-process-outsourcing-kpo-market", sourceTitle: "Grand View Research: KPO key companies" },
];

/** Peer Paths sheet of the TNQ Adjacency Matrix. Revenue markers are as the matrix states them. */
export const PEER_MOVES: PeerMoveSeed[] = [
  { company: "MPS", step: 0, period: "1970", move: "Typesetting and content services", codes: ["C0"], how: "Started as a Macmillan subsidiary", marker: "Inside Research: Rs 463.5 cr (60% of FY26)" },
  { company: "MPS", step: 1, period: "2013-15", move: "US education publishing services", codes: ["L2"], how: "Bought Element LLC, EPS, TSI Evolve", marker: "Education: Rs 208.9 cr (27% of FY26)" },
  { company: "MPS", step: 2, period: "2018", move: "Corporate learning", codes: ["R4+"], how: "Bought Tata Interactive Systems for Rs 80 cr ($12.3M)", marker: "Corporate Learning: Rs 96.0 cr (13% of FY26)" },
  { company: "MPS", step: 3, period: "2020", move: "Hosting platforms", codes: ["D5+"], how: "Bought HighWire for ~$7.1M", marker: "Inside Research; not split out" },
  { company: "MPS", step: 4, period: "2022-23", move: "More corporate learning", codes: ["R4+"], how: "EI Design (Rs 40 cr), Liberate Group", marker: "Inside Corporate Learning" },
  { company: "MPS", step: 5, period: "2024", move: "Author services", codes: ["U4"], how: "Bought AJE from Springer Nature for $8.4M", marker: "~Rs 122 cr (TNQ calculation), shrinking" },
  { company: "MPS", step: 6, period: "2026", move: "Healthcare learning", codes: ["R1"], how: "Unbound Medicine, $16.5M", marker: "Rs 11.78 cr in first 49 days; inside Education" },
  { company: "Straive", step: 0, period: "1980", move: "Content and data processing", codes: ["C0"], how: "Founded as Satec Philippines; low-cost delivery", marker: "Not disclosed" },
  { company: "Straive", step: 1, period: "1990s-2006", move: "Legal, healthcare, financial services outsourcing", codes: ["R3", "R1", "R5+"], how: "Organic; 6,500 staff by 2006", marker: "Sold for $135.34M (2006)" },
  { company: "Straive", step: 2, period: "2006-07", move: "More healthcare outsourcing", codes: ["R1"], how: "Bought CyMed and Springfield ($44M)", marker: "Not disclosed" },
  { company: "Straive", step: 3, period: "2013-17", move: "Retreat to publishing core", codes: ["C0", "L1", "L2"], how: "CVC exited non-publishing lines", marker: "Valued >$300M (2013), $330M (2017)" },
  { company: "Straive", step: 4, period: "2018", move: "Enrichment, taxonomies, metadata", codes: ["D2"], how: "Bought Scope e-Knowledge Center (Chennai)", marker: "Not disclosed; 1,100+ staff, 100+ clients" },
  { company: "Straive", step: 5, period: "2020", move: "Education technology", codes: ["L2"], how: "Bought LearningMate", marker: "Not disclosed" },
  { company: "Straive", step: 7, period: "2023-25", move: "Data, analytics and AI", codes: ["R5+"], how: "Bought Gramener, then SG Analytics", marker: "Not disclosed; ~18,000 staff" },
  { company: "Lumina", step: 0, period: "2014", move: "Books and digital publishing services", codes: ["L1"], how: "Set up within Datamatics group", marker: "Rs 406 cr (FY24)" },
  { company: "Lumina", step: 2, period: "Dec 2024", move: "Diacritech merged in", codes: ["C0", "L1"], how: "Merger into Lumina", marker: "Not split out" },
  { company: "Lumina", step: 3, period: "Dec 2024", move: "Journals plus integrity and editorial products", codes: ["C0", "U1", "U2", "D1"], how: "Bought TNQ: 80%, then 100% by July 2026", marker: "TNQ FY26: Rs 338.09 cr revenue" },
];

export const PEER_MOVES_SOURCE = "TNQ Adjacency Matrix, Peer Paths sheet (from MPS FY26 annual report and results, Datamatics FY26 annual report, deal disclosures and press reports)";

export const PLAYER_SELECTION_RULE =
  "Key players are curated by the product team from the TNQ Adjacency Matrix and public sources: the largest or most cited providers for each piece, current owners shown in brackets. Each links to the page that supports its role. Checked 15 Dec 2026.";

/** Default reliability by source type: paid market report summaries and internal estimates are low. */
export const RELIABILITY_BY_TYPE: Record<SourceType, Confidence> = {
  market_report: "low",
  internal_estimate: "low",
  press: "medium",
  company_website: "medium",
  academic_study: "high",
  industry_body: "high",
  annual_report: "high",
  company_filing: "high",
};
