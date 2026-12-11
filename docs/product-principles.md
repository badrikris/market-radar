# Product principles

Market Radar helps product managers find and test opportunities. It does not try to replace their judgement. This document explains which product-management practices shaped the design and where each one appears in the application.

The sources are from Lenny Rachitsky's newsletter and podcast archive. The statements below are paraphrases, not quotations.

## Sources

| Source | Date | Idea used |
| --- | --- | --- |
| Teresa Torres, podcast episode on continuous discovery and the opportunity solution tree | 2022-06-30 | Frame opportunities as customer needs and pain points, not as solutions. Test assumptions continuously with small, fast experiments, every week, rather than with large projects. |
| Bob Moesta, podcast episode on Jobs to be Done | 2023-08-24 | Customers "hire" a product to make progress in a specific situation. Understand the struggle and the progress the customer wants, not only the product category. |
| Paul Adams (Intercom), podcast episode | 2023-10-26 | Keep frameworks simple and centred on the customer problem. A clear problem statement is worth more than an elaborate process. |
| Christian Idiodi (SVPG), podcast episode | 2023-12-21 | Product work must address four risks: value (will customers buy or use it), usability (can they use it), feasibility (can we build it), viability (does it work for the business). |
| Nikita Bier, podcast episode | 2024-08-25 | Inside a large company, a proposal needs concrete market signals to be credible. Vague trends do not persuade decision-makers. |
| Rob Snyder, "An 86-minute guide to finding PMF" | 2026-10-25 | Anchor pricing on what customers already spend on existing alternatives, including people, services and workarounds, rather than on an abstract value estimate. |

## How the principles map to features

### 1. Opportunities are customer problems (Torres, Moesta, Adams)

- Each opportunity record has `customer_problem` and `job_to_be_done` fields. The Opportunity Explorer prompt asks for the problem in the customer's terms first; product ideas come later and are optional.
- `existing_alternatives` records how customers solve the problem today.
- The opportunity card leads with the problem statement, not the solution name.
- The layout stays simple: problem, who has it, evidence, why now, assumptions, next test. There are no extra scoring frameworks in the main view (Adams).

### 2. Assumptions tagged by product risk (Idiodi)

- Every assumption has a `risk` field: `value`, `usability`, `feasibility` or `viability`, plus importance and current evidence.
- The Intelligence page shows an **assumption map** grouped by risk, so a product manager can see which risk is least tested.
- `right_to_win` separates confirmed strengths from assumed strengths.

### 3. Validation plans with small, fast tests (Torres)

- Each opportunity has a `validation_plan`: the riskiest assumptions first, each with a small experiment (customer interview, prototype test, pricing conversation, data check), a success signal and a time box.
- Status moves `new → exploring → validating → validated / deferred / rejected`. Decisions are logged in `opportunity_decisions` with the rationale.
- Only a person can set status `validated` or evidence level 4.

### 4. Concrete evidence, linked to the source (Bier)

- **Evidence levels:** 1 Hypothesis, 2 Emerging signal, 3 Supported insight, 4 Validated opportunity. Level 3 requires at least two independent credible sources; the grounding check caps AI output automatically. Syndicated copies of one press release count as one source.
- Every signal links to its original source. Insights and opportunities list their supporting signals. Users can add their own evidence (customer feedback, documents, notes, links).
- An opportunity score is withheld when less than 50 % of the scoring weight has known values. Unknown dimensions are not imputed. This avoids confident numbers built on missing data.
- `evidence_of_demand` records the type of each demand signal (for example a customer request, a competitor launch, a regulatory change), so a product manager can cite specific evidence when making a case.

### 5. Pricing anchored on existing spend (Snyder)

- `commercial_potential` stores the estimate together with its assumptions and calculation. The Opportunity Explorer is asked to reason from what customers spend today on existing alternatives (vendor contracts, staff time, workarounds), and to label every figure as an assumption until validated.
- `commercial_models` lists candidate revenue models; the choice remains a human decision.

### 6. The Critic challenges every conclusion

- After the Analyst and the Opportunity Explorer, the Critic agent looks for weak evidence, alternative explanations, contradicting signals and generic statements. Its output is stored with the insight or opportunity (`challenge`, `critic`) and shown next to it.
- The Critic can lower evidence levels and confidence, never raise them.
- Generic filler ("the market is evolving rapidly") fails the "So what?" check and is flagged.

### 7. Independent judgement before AI interpretation

- On a signal card the facts come first. **Think further** offers questions for the product manager (who is affected, what would need to be true, what is the counter-argument). **Reveal AI interpretation** is a separate, explicit step.
- AI text is always labelled "AI interpretation" and stored separately from the factual summary.
- Users can save their own interpretation and hypotheses as annotations.

### 8. Information value over engagement

- The feed removes redundant coverage at event level. Reading one article about an event marks the event consumed; other coverage is hidden until a material update.
- Recency decay depends on content type: breaking news fades in days; regulatory and research items stay relevant for months.
- The ranking is explainable. Each card states one reason it is shown.
- There are no streaks, infinite autoplay or engagement scores. "Catch me up" summarises what changed since the last visit, then stops.

### 9. Exploration to avoid filter bubbles

- A configured mix: 60 % interest, 20 % strategic, 15 % adjacent industries, 5 % serendipity. Users change the exploration level in Settings.
- Strategically important signals stay eligible even after negative feedback on related topics.
- Diversity re-ranking (maximal marginal relevance) prevents several cards in a row about the same organisation, source or theme.
- Behavioural preferences decay (half-life 45 days), so the feed does not lock onto old interests.

### 10. Explicit configuration-required states

- When an AI provider or search API is not configured, the application says so and names the missing setting. It does not show placeholder or sample intelligence.
- Without AI, the feed still shows real signals with deterministic classification, and the briefing is marked "AI not configured".

## Design rules that follow

1. Show facts, the source and the date before any interpretation.
2. State uncertainty. Use evidence levels and confidence; do not round weak evidence up.
3. Frame each opportunity as a customer problem with a job to be done.
4. Tag each assumption with one product risk and test the riskiest one first.
5. Prefer small experiments that finish in days or weeks.
6. Let the product manager think first.
7. Rank for information value and keep a share for exploration.
8. Never invent data. When something is missing, say what is missing.
