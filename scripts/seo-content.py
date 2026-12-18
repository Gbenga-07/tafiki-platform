# Content for the public guide pages and the FAQ (tafiki.com/invest-in-nigeria/ and friends).
# Loaded by scripts/seo-pages.py. Every figure about FOODCORE Mart Units must match the website and the unit terms;
# every market figure must carry a source in SOURCES. Blocks: plain string = paragraph, ('ul', [...]), ('ol', [...]),
# ('table', [head...], [[row...], ...]), ('note', 'text'), ('facts', [(value, label), ...]).

SOURCES = {
  'nbs-spend': ('National Bureau of Statistics: Consumption Expenditure Pattern in Nigeria 2019', 'https://www.nigerianstat.gov.ng/elibrary/read/1094'),
  'states': ('The Sun: Nigerians spent about N22.8 trillion on food in 2019 (NBS state breakdown)', 'https://sunnewsonline.com/?p=531816'),
  'cpi': ('THISDAY via AllAfrica: Inflation falls to 14.06% (NBS CPI, October 2026)', 'https://allafrica.com/stories/202611180364.html'),
  'pop': ('Statistics Times: Nigeria demographics, UN World Population Prospects 2024', 'https://www.statisticstimes.com/m/demographics/country/nigeria-demographics.php'),
  'phl-fao': ('Tribune: Nigeria loses 50 percent of agricultural produce after harvest, says FAO', 'https://tribuneonlineng.com/nigeria-loses-50-percent-of-agricultural-produce-after-harvest-says-fao'),
  'phl-wb': ('THISDAY via AllAfrica: Tackling food waste and loss (World Bank estimate, 2025 losses)', 'https://allafrica.com/stories/202609300231.html'),
  'retail': ('Oxford Business Group: retail options in Nigeria (BCG data on small-scale retailers)', 'https://oxfordbusinessgroup.com/reports/nigeria/2024-report/retail/room-for-choice-traditional-brick-and-mortar-stores-and-vast-online-offerings-leave-consumers-with-a-wealth-of-retail-options-analysis/'),
  'retail-2019': ('Oxford Business Group: underlying fundamentals drive growth in the retail market (Nielsen data)', 'https://oxfordbusinessgroup.com/reports/nigeria/2019-report/economy/long-term-potential-underlying-fundamentals-drive-growth-in-the-retail-market'),
  'sec-ponzi': ('SEC Nigeria: investment scam notices', 'https://sec.gov.ng/category/investment-scam'),
  'sec-online': ('AllAfrica: SEC warns against unregistered online investment schemes (May 2026)', 'https://allafrica.com/stories/202605180114.html'),
}

PKG_TABLE = ('table', ['Package', 'Units', 'You put in', 'Projected each quarter', 'Projected a year', 'Back after 1 year'], [
  ['Starter', '1', '₦1,000,000', '₦83,333', '₦333,333', '₦1,333,333'],
  ['Builder', '5', '₦5,000,000', '₦416,667', '₦1,666,667', '₦6,666,667'],
  ['Partner', '10', '₦10,000,000', '₦833,333', '₦3,333,333', '₦13,333,333'],
  ['Anchor', '25', '₦25,000,000', '₦2,083,333', '₦8,333,333', '₦33,333,333'],
  ['Mart Owner', '50', '₦50,000,000', '₦4,166,667', '₦16,666,667', '₦66,666,667'],
])
PKG_NOTE = ('note', 'Figures assume the 8.33% quarterly projection is met in every quarter. Returns are projections, not guaranteed, and are capped below 35% a year. "Back after 1 year" adds your capital, returned under the unit terms, to four payouts. The yearly ₦50,000 membership fee is not included and is never counted as capital.')

PROTECTION = ('ul', [
  '**100% stock.** Unit money buys saleable stock only. It never pays for fit-out, rent or salaries; FOODCORE funds those itself.',
  '**110% cover.** Stock plus cash in each mart is kept at no less than 110% of the unit capital in it.',
  '**Registered charge.** A charge over each mart\'s stock and takings is registered on Nigeria\'s National Collateral Registry and held by an independent trustee for unit holders.',
  '**Takings you can follow.** Sales go to a dedicated account the trustee can see, and Tafiki reports stock and sales monthly, with an independent audit every year.',
  '**Step-in rights.** If cover falls below 110% or two payouts are missed, the trustee can take control of the stock and sell it for unit holders.',
  '**Insured deliveries.** Stock moving to the mart is covered by Leadway Assurance goods-in-transit insurance.',
  '**Escrow until the mart opens.** Your payment sits in a trustee-controlled escrow account until all 50 units in the mart are filled.',
])

RISKS = ('ul', [
  '**Returns are projections.** A slow quarter can pay less than 8.33%, and payouts only come from realised profit.',
  '**Stock risk.** Stock can lose value through spoilage, theft or falling prices. Insurance and the 110% cover reduce this but do not remove it.',
  '**Economic risk.** Food inflation, power and transport costs and the naira exchange rate all affect mart margins.',
  '**Liquidity.** Units have a 12-month minimum hold, then 90 days\' notice to redeem at a cycle close. Do not invest money you may need at short notice.',
  '**Limited recourse.** Your claim is on that mart\'s stock and takings, not on Tafiki or FOODCORE\'s other assets.',
])

FAQ_GROUPS = [
 ('Getting started', [
  ('What is Tafiki?',
   'Tafiki is a food logistics and investment platform. It moves Made-in-Nigeria staples such as garri, rice, beans and yam flour from processors to supermarket shelves without warehouses or middlemen, and records every sale. Through Tafiki, members buy FOODCORE Mart Units: a stake in the stock on a FOODCORE supermarket\'s shelves in Ibadan or Lagos.'),
  ('What are FOODCORE Mart Units?',
   'A FOODCORE Mart Unit is a ₦1 million stake in the stock of one FOODCORE Mart. Each mart has 50 units, so a fully funded mart holds ₦50 million of staples. FOODCORE owns and runs the shop; unit holders own a stake in the stock, receive a payout every 90 days and get a Certificate of Stake in their name.'),
  ('How much do I need to start investing?',
   'One unit costs ₦1 million, and you can buy any number from 1 to 50 in a mart. Investing is open to members of FOODCORE Cooperative Limited: creating an account makes you a member. A yearly membership fee of ₦50,000 is added once to your first stake and then once a year. The fee is non-refundable and earns no returns.'),
  ('How do I start?',
   'Create a Tafiki account and confirm your email, then verify your identity with your NIN or BVN. Choose a mart and a number of units, sign the unit subscription and security agreement on screen, and pay. Your units are confirmed and your Certificate of Stake is issued once your payment is matched and your identity is verified.'),
  ('Who can invest?',
   'Any adult who becomes a member of FOODCORE Cooperative Limited by creating a Tafiki account, verifies their identity and has a bank account to receive withdrawals. Speak to an independent adviser first if you are unsure whether this suits you.'),
 ]),
 ('Returns and payouts', [
  ('What return can I expect?',
   'The projection is 8.33% of your unit capital every 90 days, which is 33.33% a year. On one ₦1M unit that is about ₦83,333 a quarter and ₦333,333 a year. Returns are projections, not guaranteed: payouts come from realised profit, a slow quarter can pay less, and payouts are capped below 35% a year.'),
  ('Where does the return come from?',
   'FOODCORE Marts buy staples at producer prices, sell them at a 15% mark-up and restock every month. On Tafiki\'s model figures a full mart with ₦50M of stock makes about ₦22.5M profit a quarter, which covers what unit holders are owed about 3.6 times after tax. Unit holders are paid first from each quarter\'s profit. These are model figures per mart, not guarantees.'),
  ('How are payouts made?',
   'Every 90 days you receive a payout to your Tafiki wallet together with a sales report for your mart. You can withdraw from the wallet to your bank account.'),
  ('When does my first payout arrive?',
   'Your mart starts trading once all 50 units are filled and FOODCORE has fitted it out and stocked it. The first payout comes at the end of the first 90-day trade cycle after that.'),
  ('How long is my money tied up?',
   'Units have a minimum hold of 12 months. After that you can redeem with 90 days\' notice at the close of a trade cycle, and your capital is returned under the unit terms.'),
 ]),
 ('Protection and risks', [
  ('How is my money protected?',
   'Unit money buys saleable stock only, never fit-out, rent or salaries. Stock plus cash is kept at no less than 110% of unit capital. A charge over each mart\'s stock and takings is registered on Nigeria\'s National Collateral Registry and held by an independent trustee for unit holders. Takings go to a dedicated account the trustee can see, and if cover breaks or two payouts are missed the trustee can take and sell the stock. Deliveries are covered by Leadway Assurance goods-in-transit insurance. Recourse is limited to that mart\'s stock and takings.'),
  ('What happens to my money before the mart opens?',
   'It is held in a trustee-controlled escrow account until all 50 units in the mart are filled. Only then does it buy stock for that mart.'),
  ('What are the risks?',
   'Returns are projections and a slow quarter can pay less. Stock can lose value through spoilage, theft or price falls; insurance and the 110% cover reduce this but do not remove it. Food inflation, power costs and the naira exchange rate affect mart margins. Your money is tied up for at least 12 months. Seek independent financial advice before investing.'),
  ('Can I visit the mart I invest in?',
   'Yes. Each mart is a real FOODCORE supermarket with an address in Ibadan or Lagos, and your dashboard shows your share of its shelf, its daily sales, the cover ratio and every delivery.'),
 ]),
 ('Payments, fees and referrals', [
  ('How do I pay for units?',
   'You choose a mart and a number of units, sign the unit subscription and security agreement on screen, then pay online by card, bank transfer or USSD, or by bank transfer to the escrow account. The money is held in a trustee-controlled escrow account until all 50 units in the mart are filled.'),
  ('What fees are there?',
   'The yearly FOODCORE Cooperative membership fee is ₦50,000, added to your first stake of each membership year. It is non-refundable, earns no returns and is never counted as unit capital.'),
  ('How does the referral bonus work?',
   'Every member has a personal link, tafiki.com/surname.initial. When someone joins through it, the member earns 1.5% of the unit capital in that person\'s first paid purchase (never the membership fee). Half goes into their wallet ready to withdraw as soon as the payment is confirmed; the other half unlocks when that purchase gets its first 90-day payout.'),
 ]),
 ('About Tafiki and FOODCORE', [
  ('Is Tafiki a farm or farmland investment?',
   'No. Tafiki does not sell farmland, crops or livestock. Your money buys processed food staples that are already on a supermarket shelf, sourced from partner processors who buy from Nigerian farmers. It is a farm-to-shelf food retail investment rather than a farming project.'),
  ('Who is behind Tafiki and FOODCORE?',
   'Tafiki builds and runs the platform and the logistics. FOODCORE is a product of FOODCORE Cooperative Limited, registered with and licensed by the Lagos State Ministry of Commerce, Cooperatives, Trade and Investment, which issues the units. FOODCORE Marts Limited is registered with the Corporate Affairs Commission. Products on the shelves include FOODCORE, Food Hybrid and Green Oasis staples processed in HACCP-certified facilities.'),
  ('Where are the FOODCORE Marts?',
   'FOODCORE Marts are in Ibadan and Lagos, at busy market junctions, bus terminals and neighbourhood centres. The marts open for investment are listed on tafiki.com.'),
 ]),
]
FAQ = [qa for _, qs in FAQ_GROUPS for qa in qs]

PAGES = [
 dict(slug='invest-in-nigeria', nav='Invest in Nigeria',
  title='How to invest in Nigeria from ₦1M: co-own a food mart | Tafiki',
  desc='A complete guide to investing in Nigeria\'s food retail: why food spending is so steady, how FOODCORE Mart Units work, packages from ₦1M, step-by-step investing, protection, fees and risks.',
  h1='How to invest in Nigeria\'s food retail, from ₦1M',
  lead='Food is the biggest part of what Nigerian households spend. FOODCORE Mart Units let you own a stake in the staples on a FOODCORE supermarket\'s shelves, earn from every bag sold, and receive a payout every 90 days.',
  sections=[
   ('Why food retail is a practical way to invest in Nigeria', [
    ('facts', [('56.65%', 'of household spending goes on food¹'), ('~242M', 'people in Nigeria in 2026²'), ('#1 and #2', 'Lagos and Oyo: top states for consumer spending³')]),
    'Nigerian households spend more on food than on anything else. In the National Bureau of Statistics\' last full survey of consumer spending, food took 56.65% of all household expenditure¹. Rice, garri, beans and yam flour are bought every week, in every season and in every neighbourhood, so demand does not depend on one harvest, one customer or one product.',
    'The market is large and still growing. The UN projects Nigeria\'s population at about 242 million in 2026, rising by around 2% a year². In the same survey, Lagos had the largest share of national consumer spending and Oyo State, home to Ibadan, the second largest³: the two cities where FOODCORE Marts operate.',
    'Prices are also less volatile than they were. Average food inflation over the 12 months to October 2026 was 15.98%, down from 26.47% a year earlier⁴. A mart that buys at producer prices and restocks every month can pass price changes through quickly, because its stock turns over about twelve times a year.',
   ]),
   ('How FOODCORE Mart Units work', [
    'A FOODCORE Mart is a neighbourhood supermarket selling Made-in-Nigeria staples. Each mart is funded by 50 units of ₦1 million, so a full mart holds ₦50 million of stock. FOODCORE owns and runs the shop; unit holders own a stake in the stock on its shelves.',
    ('ul', [
     '**You own a stake in real stock.** Your capital buys staples on a named mart\'s shelves, not shares in an app.',
     '**You are paid from what sells.** Marts buy at producer prices, sell at a 15% mark-up and restock monthly. Unit holders are paid first from each quarter\'s profit.',
     '**You can see it.** Your dashboard shows your share of the shelf in bags and litres, daily sales, the cover ratio, deliveries and payouts, and you can visit the mart.',
     '**You hold a certificate.** Each confirmed purchase comes with a Certificate of Stake in your name, with your payment reference.',
    ]),
   ]),
   ('Packages and what they could pay', [
    'You can buy any number of units from 1 to 50. These are the five standard packages:',
    PKG_TABLE, PKG_NOTE,
   ]),
   ('How to invest, step by step', [
    ('ol', [
     '**Create your Tafiki account** and confirm your email. Your account makes you a member of FOODCORE Cooperative Limited.',
     '**Verify your identity** with your NIN or BVN. Your units are confirmed once you are verified.',
     '**Choose a mart and your units** from the marts open for investment on tafiki.com.',
     '**Sign on screen.** Read and sign the unit subscription and security agreement.',
     '**Pay** by card, bank transfer or USSD online, or by bank transfer to the escrow account. Your first payment each membership year includes the ₦50,000 membership fee.',
     '**Receive your receipt and Certificate of Stake** by email once your payment is matched.',
     '**The mart opens** when all 50 units are filled. FOODCORE fits it out and your capital stocks the shelves.',
     '**Get paid every 90 days** into your Tafiki wallet, with a sales report. Withdraw to your bank whenever you like.',
    ]),
   ]),
   ('How your money is protected', [PROTECTION]),
   ('Fees, lock-in and getting your money back', [
    ('ul', [
     '**Membership fee:** ₦50,000 a year, added to your first stake of each membership year. Non-refundable, earns no returns and is never counted as capital.',
     '**Minimum hold:** 12 months.',
     '**Redeeming:** after 12 months, give 90 days\' notice and your capital is returned at the close of a trade cycle, under the unit terms.',
    ]),
   ]),
   ('Risks to weigh first', [RISKS]),
   ('Is it right for you?', [
    'FOODCORE Mart Units may suit you if you want income from a real, visible business in Nigeria, can leave the money for at least a year, and are comfortable with returns that are projections rather than promises.',
    'They are not suitable for money you may need at short notice, for anyone who needs a guaranteed return, or as your only investment. Spread your savings and seek independent financial advice.',
   ]),
  ],
  faqs=['How much do I need to start investing?', 'What return can I expect?', 'When does my first payout arrive?', 'How is my money protected?', 'How long is my money tied up?', 'What fees are there?', 'What are the risks?'],
  sources=['nbs-spend', 'pop', 'states', 'cpi']),

 dict(slug='agritech-investment-nigeria', nav='Agritech investment',
  title='Agritech investment in Nigeria: farm-to-shelf food distribution | Tafiki',
  desc='How Tafiki applies technology to Nigeria\'s food supply chain, where losses and middlemen eat into value, and how investors earn from the stock it moves through FOODCORE Mart Units from ₦1M.',
  h1='Agritech investment in Nigeria, from farm to shelf',
  lead='A large share of Nigeria\'s food value is lost between the farm and the shop. Tafiki uses data and a warehouse-free distribution model to move staples straight from processors to FOODCORE shelves, and investors earn from the stock that sells.',
  sections=[
   ('The problem agritech has to solve', [
    ('facts', [('~50%', 'of produce lost along the supply chain (FAO)¹'), ('~40%', 'of food lost or wasted (World Bank)²'), ('97%', 'of retail transactions through small traders³')]),
    'Nigeria grows a great deal of food, but much of it never reaches a plate. An FAO food systems specialist estimates that around half of Nigeria\'s agricultural produce is lost along the supply chain¹, and the World Bank puts losses and waste at about 40% of total food production². Poor storage, long journeys and too many hand-offs are the main causes.',
    'The shelf end of the chain is just as fragmented. Around 600,000 small-scale retailers, mainly grocers, handle about 97% of retail transactions in Nigeria³, and most restock by closing their stalls and travelling to central markets. Every extra trip and middleman adds cost and spoilage.',
   ]),
   ('How Tafiki\'s model works', [
    ('ol', [
     '**Processors.** Partner processors buy from Nigerian farmers and turn crops into shelf-stable staples: garri, yam flour, peeled beans, parboiled rice, rice flour, and plantain and beans flour, in HACCP-certified facilities.',
     '**Distribution centre.** Stock moves from the distribution centre to marts on fixed route days, with no warehouses or middlemen in between. Every handover is logged.',
     '**FOODCORE Mart.** A Tafiki-employed attendant handles every sale, and each sale is recorded on the platform, so takings are tracked pack by pack.',
     '**Controls.** Stock counts, reconciliations and field visits run on a set schedule, and Tafiki reports stock and sales monthly, with an independent audit every year.',
    ]),
    'Fewer hand-offs means less spoilage and lower cost, which is where the margin comes from: marts buy at producer prices, sell at a 15% mark-up and restock every month.',
   ]),
   ('Where the technology is', [
    ('ul', [
     '**Tracked stock.** Every delivery and every sale is recorded, so stock on shelf, sold and in transit is known at all times.',
     '**Live cover ratio.** The platform keeps stock plus cash at no less than 110% of unit capital and flags any mart that falls below it.',
     '**Investor dashboard.** Unit holders see their share of the shelf in bags and litres, daily sales against the line that pays everyone, deliveries and payouts.',
     '**Digital payments and records.** Payments, certificates, payouts and withdrawals all run through the platform, with a full transaction history.',
    ]),
   ]),
   ('How investors take part', [
    'You do not buy shares in an agritech start-up. You buy FOODCORE Mart Units: a stake in the stock on a specific mart\'s shelves, paid from what that mart sells.',
    PKG_TABLE, PKG_NOTE,
   ]),
   ('How this compares with other agritech investments', [
    ('table', ['', 'Start-up equity', 'Crop or farm sponsorship', 'FOODCORE Mart Units'], [
     ['What you own', 'Shares in a company', 'A share of a crop or farm project', 'A stake in stock on a supermarket shelf'],
     ['How you are paid', 'Usually only on a sale or listing', 'Usually after harvest', 'Every 90 days from sales'],
     ['What you can check', 'Company reports', 'Farm visits, if allowed', 'Daily sales, stock and payouts on your dashboard'],
     ['Security', 'Usually none', 'Varies by scheme', 'Registered charge over stock and takings, 110% cover'],
     ['Typical lock-in', 'Many years', 'One season or more', '12 months, then 90 days\' notice'],
    ]),
    ('note', 'This is a general comparison. Individual schemes differ, so read the terms of any investment before you commit.'),
   ]),
   ('Protection and risks', [PROTECTION, RISKS]),
  ],
  faqs=['What is Tafiki?', 'Where does the return come from?', 'Is Tafiki a farm or farmland investment?', 'How is my money protected?', 'What are the risks?'],
  sources=['phl-fao', 'phl-wb', 'retail']),

 dict(slug='food-tech-investment-nigeria', nav='Food tech investment',
  title='Food tech investment in Nigeria: tracked, warehouse-free food logistics | Tafiki',
  desc='Tafiki is Nigerian food tech you can see on the shelf: every bag tracked from processor to till, every sale recorded, and investor capital tied to real stock. How it works, what you see, the terms and the risks.',
  h1='Food tech investment in Nigeria you can see on the shelf',
  lead='Tafiki is a food logistics platform that runs on data. Investors don\'t buy shares in an app: they own a stake in the stock the platform moves and sells, and they can follow it daily and visit the mart.',
  sections=[
   ('What food tech means at Tafiki', [
    'Most Nigerians still buy food through open markets and small shops: in one Nielsen survey, 76% of consumers shopped at open markets about 10 times a month¹. That trade is largely cash-based and unrecorded, which makes it hard to plan stock, prevent loss or show investors what is happening.',
    'Tafiki puts records on every step. It connects processors, the distribution centre and FOODCORE Marts on one platform, so stock, sales, payments and payouts are all tracked in one place.',
   ]),
   ('What the platform records', [
    ('ul', [
     '**Deliveries:** every delivery from the distribution centre to a mart, with each handover logged.',
     '**Sales:** a Tafiki-employed attendant handles every sale at the mart, and each sale is recorded pack by pack.',
     '**Stock:** counts, reconciliations and field visits on a set schedule, so stock on shelf always reconciles with deliveries and sales.',
     '**Cover:** stock plus cash checked against the 110% minimum for each mart.',
     '**Money:** payments, Certificates of Stake, payouts, withdrawals and referral bonuses, each with a reference.',
    ]),
   ]),
   ('What you see as an investor', [
    ('ul', [
     '**Your share of the shelf** in bags and litres.',
     '**Daily sales** against the line that pays every unit holder.',
     '**The cover ratio** for your mart.',
     '**Every delivery** that lands.',
     '**Each payout**, with a sales report every 90 days, and your full wallet history.',
    ]),
    'You can also download your statements and certificates, and visit the mart in person.',
   ]),
   ('The safeguards behind the technology', [PROTECTION]),
   ('The terms', [
    ('ul', [
     '**Unit price:** ₦1,000,000. Buy 1 to 50 units in a mart.',
     '**Projected payout:** 8.33% of capital every 90 days (33.33% a year). Projections, not guaranteed; capped below 35% a year.',
     '**Minimum hold:** 12 months, then 90 days\' notice to redeem at a cycle close.',
     '**Membership:** ₦50,000 a year, non-refundable, never counted as capital.',
     '**Recourse:** limited to that mart\'s stock and takings.',
    ]),
    PKG_TABLE, PKG_NOTE,
   ]),
   ('Risks', [RISKS]),
  ],
  faqs=['What are FOODCORE Mart Units?', 'How are payouts made?', 'Can I visit the mart I invest in?', 'How do I pay for units?', 'What are the risks?'],
  sources=['retail-2019']),

 dict(slug='farm-investment-nigeria', nav='Farm investment',
  title='Farm investment in Nigeria: a farm-to-shelf alternative | Tafiki',
  desc='Thinking about a farm investment in Nigeria? How farm schemes and FOODCORE Mart Units differ, the questions to ask before any food or farm investment, and the warning signs regulators highlight.',
  h1='Farm investment in Nigeria: a farm-to-shelf alternative',
  lead='Many people searching for farm investments in Nigeria want a share in food and agriculture. FOODCORE Mart Units offer a different route: instead of funding a crop in the field, your money buys processed staples already on a supermarket shelf.',
  sections=[
   ('How a FOODCORE Mart Unit differs from a farm investment', [
    'Tafiki does not sell farmland, crops or livestock. Partner processors buy from Nigerian farmers, and your capital funds the finished staples sold at FOODCORE Marts in Ibadan and Lagos. Payouts come from monthly stock sales rather than a single harvest, so there is no wait for a growing season and no weather risk on a single crop.',
    ('table', ['', 'Typical farm scheme', 'FOODCORE Mart Unit'], [
     ['What your money buys', 'Inputs, land or animals for a season', 'Finished staples on a named mart\'s shelves'],
     ['When income comes', 'After harvest or sale of livestock', 'Every 90 days from sales'],
     ['Main risks', 'Weather, pests, disease, harvest prices', 'Mart sales, stock loss, food prices'],
     ['What you can check', 'Farm visits, if allowed', 'Daily sales, stock and payouts on your dashboard; visit the mart'],
     ['Security', 'Varies by scheme', 'Registered charge over stock and takings, 110% cover'],
    ]),
    ('note', 'Farm schemes vary widely. This table describes common arrangements, not any particular scheme.'),
   ]),
   ('Questions to ask before any food or farm investment', [
    ('ol', [
     '**Who issues it, and where are they registered?** Ask for registration details and check them with the relevant regulator.',
     '**What exactly does my money buy, and can I see it?** You should be able to see the asset, not just a promise.',
     '**What secures my capital, and who holds that security for me?** A registered charge held by an independent trustee is stronger than a promise.',
     '**Where do payouts come from?** They should come from the business\'s own profit, not from new investors\' money.',
     '**Are returns projections or promises?** Be wary of anything presented as guaranteed and risk-free.',
     '**How long is my money tied up, and how do I get it back?** Get the exit terms in writing.',
    ]),
    'For FOODCORE Mart Units, the answers are on this page and in the FAQ.',
   ]),
   ('Warning signs regulators highlight', [
    'Nigeria\'s Securities and Exchange Commission regularly warns the public about schemes that pay returns from other investors\' money, have no real business behind them, or are promoted aggressively on social media¹ ². Some of the schemes it and other agencies have flagged presented themselves as farm or agro investments.',
    ('ul', [
     'Returns that are promised as guaranteed, very high and risk-free.',
     'No visible asset or business you can check.',
     'Returns that depend on bringing in new investors.',
     'Pressure to pay quickly, or to pay into personal accounts.',
     'Withdrawals that are delayed or blocked.',
    ]),
    'Check any scheme with the SEC\'s public notices before you invest¹.',
   ]),
   ('The FOODCORE Mart Unit at a glance', [
    PKG_TABLE, PKG_NOTE, PROTECTION,
   ]),
   ('Risks', [RISKS]),
  ],
  faqs=['Is Tafiki a farm or farmland investment?', 'Who is behind Tafiki and FOODCORE?', 'Where are the FOODCORE Marts?', 'How much do I need to start investing?', 'What are the risks?'],
  sources=['sec-ponzi', 'sec-online']),
]
