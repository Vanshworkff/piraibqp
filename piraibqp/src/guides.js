// Topic lists written out by hand from subject guides whose PDF text cannot be read (the guide's fonts map letters
// to the wrong characters, so the parser in syllabus.js finds no headings). The text under each subtopic is the
// guide's own content list; the classifier uses it as vocabulary, just like text read from a guide.
// A subject here is never looked up on the site: this list is used as its syllabus.

const BUSINESS_MANAGEMENT = {
  guide: "Business management guide (first assessment 2024)",
  year: 2024,
  themes: [
    {
      key: "Unit 1",
      name: "Introduction to business management",
      subs: [
        ["1.1", "What is a business?", "The nature of business. Primary, secondary, tertiary and quaternary sectors. Entrepreneurship, entrepreneur, enterprise, inputs outputs, goods and services, sector shift. Challenges and opportunities for starting up a business, business plan, start-up costs, finance, marketing, location."],
        ["1.2", "Types of business entities", "Distinction between the private and the public sectors. Sole traders, partnerships, privately held companies, publicly held companies, limited liability, unlimited liability, shareholders, shares. For-profit social enterprises: private sector companies, public sector companies, cooperatives. Non-profit social enterprise: non-governmental organizations (NGOs), charities."],
        ["1.3", "Business objectives", "Vision statement and mission statement. Common business objectives including growth, profit, protecting shareholder value and ethical objectives. Strategic and tactical objectives, operational objectives. Corporate social responsibility (CSR), ethics, ethical behaviour."],
        ["1.4", "Stakeholders", "Internal and external stakeholders: employees, managers, shareholders, customers, suppliers, government, local community, pressure groups, competitors. Conflict between stakeholders, stakeholder interests, stakeholder mapping."],
        ["1.5", "Growth and evolution", "Internal and external economies and diseconomies of scale, average cost, size. The difference between internal and external growth, organic growth. Reasons for businesses to grow. Reasons for businesses to stay small. External growth methods: mergers and acquisitions (M&As), takeovers, joint ventures, strategic alliances, strategic alliance, alliance partner, franchising, franchise, franchisor, franchisee, integration horizontal vertical conglomerate."],
        ["1.6", "Multinational companies (MNCs)", "The impact of multinational companies (MNCs) on the host countries: foreign direct investment, employment, technology transfer, local businesses, globalization, tax, culture."],
      ],
    },
    {
      key: "Unit 2",
      name: "Human resource management",
      subs: [
        ["2.1", "Introduction to human resource management", "Role of human resource management, workforce planning. Internal and external factors that influence human resource planning: demographic change, change in labour mobility, immigration, flexi-time, gig economy, part-time, teleworking. Reasons for resistance to change in the workplace. Human resource strategies for reducing the impact of change and resistance to change."],
        ["2.2", "Organizational structure", "Delegation, span of control, levels of the hierarchy, chain of command, bureaucracy, centralization, decentralization, delayering, matrix structure. Organization charts: flat or horizontal, tall or vertical, by product, by function or by region. Appropriateness of different organizational structures given a change in external factors. Changes in organizational structures: project-based organization, Charles Handy's Shamrock Organization, core workers, contractual fringe, flexible workforce."],
        ["2.3", "Leadership and management", "Scientific and intuitive thinking and management. Management and leadership, managers, leaders, functions of management. Leadership styles: autocratic, paternalistic, democratic, laissez-faire, situational."],
        ["2.4", "Motivation and demotivation", "Motivation theories: Taylor, Maslow hierarchy of needs, Herzberg motivation-hygiene theory, McClelland's acquired needs theory, Deci and Ryan's self-determination theory, equity and expectancy theory, Adams, Vroom. Labour turnover. Appraisal: formative, summative, 360-degree feedback, self-appraisal. Methods of recruitment, internal and external recruitment, job description, person specification, interview, selection. Financial rewards: salary, wages (time and piece rates), commission, performance-related pay (PRP), profit-related pay, employee share ownership schemes, fringe payments. Non-financial rewards: job enrichment, job rotation, job enlargement, empowerment, purpose, opportunity to make a difference, teamwork. Training: induction, on the job, off the job."],
        ["2.5", "Organizational (corporate) culture", "Organizational culture, corporate culture, values, norms, beliefs. Types of organizational culture: Charles Handy's Gods of management, power, role, task, person culture. Cultural clashes when organizations change, grow and merge, and when leadership styles change."],
        ["2.6", "Communication", "Formal and informal methods of communication for an organization in a given situation, written, oral, digital, email, meetings, intranet. Barriers to communication, noise, jargon, language, culture."],
        ["2.7", "Industrial/employee relations", "Sources of conflict in the workplace, trade unions, employer associations. Approaches to conflict by employees: collective bargaining, work-to-rule, strike action, go-slow, overtime ban. By employers: collective bargaining, threats of redundancies, changes of contract, closure, lockouts. Approaches to conflict resolution: conciliation and arbitration, employee participation and industrial democracy, no-strike agreement, single-union agreement."],
      ],
    },
    {
      key: "Unit 3",
      name: "Finance and accounts",
      subs: [
        ["3.1", "Introduction to finance", "Role of finance for businesses: capital expenditure, revenue expenditure."],
        ["3.2", "Sources of finance", "Internal sources of finance: personal funds (for sole traders), retained profit, sale of assets. External sources of finance: share capital, loan capital, overdrafts, trade credit, crowdfunding, leasing, microfinance providers, business angels, venture capital, bank loan, interest, collateral. Appropriateness of short- or long-term sources of finance for a given situation."],
        ["3.3", "Costs and revenues", "Types of cost: fixed, variable, direct, indirect, overhead, semi-variable, total cost, average cost. Total revenue and revenue streams, price times quantity, sales revenue."],
        ["3.4", "Final accounts", "The purpose of accounts to different stakeholders. Final accounts: profit and loss account (statement of profit or loss), income statement, sales revenue, cost of sales, gross profit, expenses, profit before interest and tax, net profit, retained profit, balance sheet (statement of financial position), non-current assets, current assets, inventory, debtors, cash, current liabilities, creditors, non-current liabilities, equity, share capital. Intangible assets: goodwill, patents, copyright, trademarks, brand. Depreciation: straight line method, units of production method, residual value, useful life, net book value. Appropriateness of each depreciation method."],
        ["3.5", "Profitability and liquidity ratio analysis", "Profitability ratios: gross profit margin, profit margin, net profit margin, return on capital employed (ROCE), capital employed. Possible strategies to improve these ratios. Liquidity ratios: current ratio, acid test (quick) ratio, current assets, current liabilities, inventories. Possible strategies to improve these ratios."],
        ["3.6", "Efficiency ratio analysis", "Efficiency ratios: stock turnover, inventory turnover, debtor days, creditor days, gearing ratio, loan capital, capital employed. Possible strategies to improve these ratios. Insolvency versus bankruptcy."],
        ["3.7", "Cash flow", "The difference between profit and cash flow. Working capital, working capital cycle. Liquidity position. Cash flow forecasts: cash inflows, cash outflows, net cash flow, opening balance, closing balance. The relationship between investment, profit and cash flow. Strategies for dealing with cash flow problems: reducing cash outflows, improving cash inflows, additional finance, overdraft."],
        ["3.8", "Investment appraisal", "Investment opportunities using payback period, average rate of return (ARR), net present value (NPV), discount factor, discounted cash flow, net return, initial investment."],
        ["3.9", "Budgets", "The difference between cost and profit centres. The roles of cost and profit centres. Constructing a budget. Variances, favourable variance, adverse variance, budgeted and actual figures. The importance of budgets and variances in decision-making."],
      ],
    },
    {
      key: "Unit 4",
      name: "Marketing",
      subs: [
        ["4.1", "Introduction to marketing", "Market orientation versus product orientation, market-orientated, product-orientated, market-oriented, product-oriented business. Market share, market size. Market growth. The importance of market share and market leadership."],
        ["4.2", "Marketing planning", "The role of marketing planning, marketing objectives, marketing plan. Segmentation, targeting (target market) and positioning (position maps, perception map). The difference between niche market and mass market. The importance of having a unique selling point/proposition (USP). How organizations can differentiate themselves and their products from competitors."],
        ["4.3", "Sales forecasting", "The benefits and limitations of sales forecasting, moving average, trend, seasonal variation, extrapolation."],
        ["4.4", "Market research", "Why and how organizations carry out market research. Primary market research: surveys, questionnaires, interviews, focus groups, observations. Secondary market research: market analyses, academic journals, government publications, media articles, online content. The difference between qualitative and quantitative research. Methods of sampling: quota, random, convenience, sample size, sampling error, bias."],
        ["4.5", "The seven Ps of the marketing mix", "Product: product life cycle, product portfolio, extension strategies, introduction growth maturity decline, Boston Consulting Group matrix. Branding: awareness, development, loyalty, value, importance of branding. Price: pricing methods, cost-plus (mark-up) pricing, penetration pricing, loss leader, predatory pricing, premium pricing, dynamic pricing, competitive pricing, contribution pricing, price elasticity of demand. Promotion: above the line promotion, below the line promotion, through the line promotion, social media marketing, advertising. Place: distribution channels, intermediaries, wholesalers, retailers. People: employee-customer relationships in marketing a service, cultural variation. Processes: delivery processes in marketing a service. Physical evidence: tangible physical evidence in marketing a service. Appropriate marketing mixes for particular products or businesses."],
        ["4.6", "International marketing", "The opportunities and threats posed by entering and operating internationally, international markets, exporting, cultural differences, language, legal, exchange rates, globalization."],
      ],
    },
    {
      key: "Unit 5",
      name: "Operations management",
      subs: [
        ["5.1", "Introduction to operations management", "The role of operations management, production, operations, efficiency, sustainability, goods and services."],
        ["5.2", "Operations methods", "Operations methods: job production, batch production, mass production, flow production, mass customization."],
        ["5.3", "Lean production and quality management", "Features of lean production: less waste, greater efficiency. Methods of lean production: continuous improvement (kaizen), just-in-time (JIT). Cradle to cradle design and manufacturing. Quality control and quality assurance. Methods of managing quality: quality circle, benchmarking, total quality management (TQM). The impact of lean production and TQM on an organization. National and international quality standards, ISO."],
        ["5.4", "Location", "The reasons for a specific location of production: costs, labour, infrastructure, market, government incentives. Ways of reorganizing production nationally and internationally: outsourcing, subcontracting, offshoring, insourcing, reshoring."],
        ["5.5", "Break-even analysis", "Total contribution versus contribution per unit. Break-even chart, break-even quantity, break-even point, profit or loss, margin of safety, target profit output, target profit, target price. The effects of changes in price or cost on the break-even quantity, profit and margin of safety, graphical and quantitative methods. Limitations of break-even as a decision-making tool."],
        ["5.6", "Production planning", "The local and global supply chain process. The difference between just-in-time (JIT) and just-in-case (JIC). Stock control charts: lead time, buffer stock, reorder level, reorder quantity. Capacity utilization rate. Defect rate. Labour productivity, capital productivity, productivity rate, operating leverage. Cost to buy (CTB), cost to make (CTM), make or buy decision."],
        ["5.7", "Crisis management and contingency planning", "The difference between crisis management and contingency planning. Factors that affect effective crisis management: transparency, communication, speed, control. The impact of contingency planning in terms of cost, time, risks, safety."],
        ["5.8", "Research and development", "The importance of research and development (R&D) for a business. Developing goods and services that address customers' unmet needs. Intellectual property protection: copyrights, patents, trademarks. Innovation: incremental and disruptive."],
        ["5.9", "Management information systems", "Data analytics, database, cybersecurity and cybercrime. Critical infrastructures: artificial neural networks, data centres, cloud computing. Virtual reality. The internet of things. Artificial intelligence. Big data. Customer loyalty programmes. The use of data to manage and monitor employees, digital Taylorism. Data mining to inform decision-making. Benefits, risks and ethical implications of management information systems and technological innovation."],
      ],
    },
  ],
  // HL only, as marked in the guide's syllabus outline
  hl: ["2.5", "2.7", "3.6", "3.9", "4.3", "4.6", "5.3", "5.6", "5.7", "5.8", "5.9"],
};

const BUILT_IN = { "business management": BUSINESS_MANAGEMENT };

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

/** The written-out guide for a subject, as {guide, year, themes: [{key, name, subs: [{code, name, hl, text}]}]}, or null. */
export function builtInGuide(subjectName) {
  const g = BUILT_IN[norm(subjectName)];
  if (!g) return null;
  const hl = new Set(g.hl);
  return {
    guide: g.guide,
    year: g.year,
    themes: g.themes.map((t) => ({ key: t.key, name: t.name, subs: t.subs.map(([code, name, text]) => ({ code, name, hl: hl.has(code), text })) })),
  };
}
