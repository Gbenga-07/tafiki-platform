#!/usr/bin/env python3
"""Builds the static, crawlable guide pages, robots.txt, sitemap.xml and llms.txt for tafiki.com.
Run from the repo root: python3 scripts/seo-pages.py web   (rebuilds the guide pages, robots.txt, sitemap.xml and llms.txt)"""
import json, sys, os, html, datetime

WEB = sys.argv[1]
SITE = 'https://tafiki.com'
TODAY = datetime.date.today().isoformat()
OG = SITE + '/img/hero-truck.jpg'

DISCLAIMER = ('Returns are targets, not guaranteed, and payouts depend on mart performance. Capital is secured on mart stock '
              'and takings, with recourse limited to that mart. FOODCORE Mart Units are issued by FOODCORE Cooperative Limited, '
              'registered with the Lagos State Ministry of Commerce, Cooperatives, Trade and Investment (MCCTI), and administered '
              'on Tafiki. Tafiki Technology LLC is a US company incorporated in the State of Wyoming. FOODCORE Marts Limited is '
              'registered with the Corporate Affairs Commission (CAC). Seek independent financial advice before investing.')

# ---------- shared answers (used on the FAQ page, the guides and in JSON-LD) ----------
FAQ = [
 ('What is Tafiki?',
  'Tafiki is a food logistics and investment platform. It moves Made-in-Nigeria staples such as garri, rice, beans and yam flour '
  'from processors to supermarket shelves without warehouses or middlemen, and tracks every sale. Through Tafiki, members can buy '
  'FOODCORE Mart Units: a stake in the stock on a FOODCORE supermarket\'s shelves in Ibadan or Lagos.'),
 ('What are FOODCORE Mart Units?',
  'A FOODCORE Mart Unit is a ₦2 million stake in the stock of one FOODCORE Mart. Each mart has 40 units, so a fully funded mart holds '
  '₦80 million of staples. FOODCORE owns and runs the shop; unit holders own a stake in the stock and receive a payout every 90 days '
  'and a Certificate of Stake in their name.'),
 ('How much do I need to start investing?',
  'One unit costs ₦2 million, and you can buy any number from 1 to 40 in a mart. Investing is open only to members of FOODCORE '
  'Cooperative Limited: creating an account makes you a member. A yearly membership fee of ₦50,000 is added once to your first stake '
  'and then once a year. The fee is non-refundable and earns no returns.'),
 ('What return can I expect?',
  'The target is 8.33% of your unit capital every 90 days, which is 33.33% a year. On one ₦2M unit that is about ₦166,667 a quarter '
  'and ₦666,667 a year. Returns are targets, not guaranteed: payouts come from realised profit, a slow quarter can pay less, and '
  'payouts are capped below 35% a year.'),
 ('How is my money protected?',
  'Unit money buys saleable stock only, never fit-out, rent or salaries. Stock plus cash is kept at no less than 110% of unit capital. '
  'A charge over each mart\'s stock and takings is registered on Nigeria\'s National Collateral Registry and held by an independent '
  'trustee for unit holders. Takings go to a dedicated account the trustee can see, and if cover breaks or two payouts are missed the '
  'trustee can take and sell the stock. Deliveries are covered by Leadway Assurance goods-in-transit insurance. Recourse is limited '
  'to that mart\'s stock and takings.'),
 ('How long is my money tied up?',
  'Units have a minimum hold of 12 months. After that you can redeem with 90 days\' notice at the close of a trade cycle, and your '
  'capital is returned under the unit terms.'),
 ('How are payouts made?',
  'Every 90 days you receive a payout to your Tafiki wallet together with a sales report for your mart. You can withdraw from the '
  'wallet to your bank account.'),
 ('How do I pay for units?',
  'You choose a mart and a number of units, sign the unit subscription and security agreement on screen, then pay online by card, '
  'bank transfer or USSD, or by bank transfer to the escrow account. The money is held in a trustee-controlled escrow account until '
  'all 40 units in the mart are filled.'),
 ('Where does the return come from?',
  'FOODCORE Marts buy staples at producer prices, sell them at a 20% mark-up and restock every month. On Tafiki\'s model figures a '
  'full mart with ₦80M of stock makes about ₦48M profit a quarter, which covers what unit holders are owed about 4.8 times after tax. '
  'These are model figures per mart, not guarantees.'),
 ('Is Tafiki a farm or farmland investment?',
  'No. Tafiki does not sell farmland, crops or livestock. Your money buys processed food staples that are already on a supermarket '
  'shelf, sourced from partner processors who buy from Nigerian farmers. It is a farm-to-shelf food retail investment rather than a '
  'farming project.'),
 ('What are the risks?',
  'Returns are targets and a slow quarter can pay less. Stock can lose value through spoilage, theft or price falls; insurance and the '
  '110% cover reduce this but do not remove it. Food inflation, power costs and the naira exchange rate affect mart margins. '
  'Seek independent financial advice before investing.'),
 ('Who is behind Tafiki and FOODCORE?',
  'Tafiki Technology LLC builds and runs the platform and the logistics. FOODCORE is a product of FOODCORE Cooperative Limited, '
  'registered with the Lagos State Ministry of Commerce, Cooperatives, Trade and Investment, which issues the units. FOODCORE Marts '
  'Limited is registered with the Corporate Affairs Commission. Products on the shelves include FOODCORE, Food Hybrid and Green Oasis '
  'staples processed in HACCP-certified facilities.'),
]
FAQD = dict(FAQ)

PAGES = [
 dict(slug='invest-in-nigeria', nav='Invest in Nigeria',
  title='How to invest in Nigeria from ₦2M: co-own a food mart | Tafiki',
  desc='Invest in Nigeria\'s food retail with FOODCORE Mart Units: ₦2M a unit, a target payout of 8.33% every 90 days, and capital secured on real supermarket stock in Ibadan and Lagos.',
  h1='How to invest in Nigeria\'s food retail, from ₦2M',
  lead='Food is the one thing every Nigerian household buys every week. FOODCORE Mart Units let you own a stake in the staples on a '
       'FOODCORE supermarket\'s shelves and earn from every bag sold, with a payout every 90 days.',
  body=[
   ('Why food retail is a practical way to invest in Nigeria',
    ['Staples like garri, rice, beans and yam flour sell in every season and in every neighbourhood. Demand does not depend on a '
     'single harvest, a single customer or a single product.',
     'A mart that buys at producer prices and restocks every month turns its stock twelve times a year. That turnover, not land '
     'value or a one-off sale, is what pays unit holders.']),
   ('How FOODCORE Mart Units work',
    ['Each unit costs ₦2M and each mart has 40 units, so a full mart holds ₦80M of stock. You can buy from 1 to 40 units.',
     'You sign on screen and pay by card, transfer or USSD, or by bank transfer to escrow. When all 40 units fill, FOODCORE fits out '
     'the mart and your capital stocks the shelves.',
     'Every 90 days you get a payout to your Tafiki wallet and a sales report, and you can withdraw to your bank.']),
   ('What one unit could pay',
    ['At the 8.33% quarterly target, one ₦2M unit pays about ₦166,667 a quarter and ₦666,667 a year. After one year, with capital '
     'returned under the unit terms, that is about ₦2.67M in total.',
     'These figures assume the target is met every quarter. Returns are targets, not guaranteed, and are capped below 35% a year.']),
  ],
  faqs=['How much do I need to start investing?','What return can I expect?','How is my money protected?','How long is my money tied up?','What are the risks?']),
 dict(slug='agritech-investment-nigeria', nav='Agritech investment',
  title='Agritech investment in Nigeria: farm-to-shelf food distribution | Tafiki',
  desc='Back Nigerian agritech where it earns: Tafiki moves Made-in-Nigeria staples from processors to FOODCORE supermarket shelves and tracks every sale. Units from ₦2M, paid every 90 days.',
  h1='Agritech investment in Nigeria, from farm to shelf',
  lead='Much of Nigeria\'s food value is lost between the processor and the shop. Tafiki uses data and a virtual distribution model '
       'to move staples straight from partner processors to the shelf, with no warehouses or middlemen, and investors earn from the '
       'stock that sells.',
  body=[
   ('Where the agritech is',
    ['Tafiki connects producers, processors and retailers on one platform. Stock moves from the distribution centre to the shelf on '
     'fixed route days, and every handover is logged.',
     'At the mart, a Tafiki-employed attendant handles every sale, and each sale is recorded on the platform so takings are tracked '
     'pack by pack. Stock counts, reconciliations and field visits run on a set schedule.']),
   ('What investors fund',
    ['Your money buys processed staples on a FOODCORE Mart\'s shelves and nothing else: never fit-out, rent or salaries.',
     'Products include FOODCORE garri, yam flour, peeled beans, parboiled rice and rice flour, and Green Oasis plantain and beans '
     'flour, processed in HACCP-certified facilities.']),
   ('How you earn',
    ['Marts buy at producer prices, sell at a 20% mark-up and restock every month. Unit holders are paid first from each quarter\'s '
     'profit, with a target of 8.33% every 90 days.',
     'Returns are targets, not guaranteed. Payouts come from realised profit and are capped below 35% a year.']),
  ],
  faqs=['What is Tafiki?','Where does the return come from?','Is Tafiki a farm or farmland investment?','How is my money protected?']),
 dict(slug='food-tech-investment-nigeria', nav='Food tech investment',
  title='Food tech investment in Nigeria: tracked, warehouse-free food logistics | Tafiki',
  desc='Tafiki is Nigerian food tech you can invest in: every bag tracked from processor to till, every sale recorded, and investor capital locked to real stock. FOODCORE Mart Units from ₦2M.',
  h1='Food tech investment in Nigeria you can see on the shelf',
  lead='Tafiki is a food logistics platform that runs on data. Investors don\'t buy shares in an app: they own a stake in the stock '
       'the platform moves and sells, and they can visit the mart whenever they like.',
  body=[
   ('The technology',
    ['Every delivery from the distribution centre to a mart is logged, and every sale is recorded on the Tafiki platform.',
     'Investors see their share of the mart\'s shelf in bags and litres, daily sales against the line that pays everyone, the cover '
     'ratio, every delivery that lands and each payout, all on their dashboard.']),
   ('The safeguards',
    ['Stock plus cash is kept at no less than 110% of unit capital, and a charge over the mart\'s stock and takings is registered on '
     'Nigeria\'s National Collateral Registry and held by an independent trustee.',
     'Takings go to a dedicated account the trustee can see. Tafiki reports stock and sales monthly, with an independent audit yearly.']),
   ('The terms',
    ['₦2M a unit, 40 units a mart, a target of 8.33% every 90 days, a 12-month minimum hold, then 90 days\' notice to redeem at a '
     'cycle close.',
     'Returns are targets, not guaranteed, and recourse is limited to that mart\'s stock and takings.']),
  ],
  faqs=['What are FOODCORE Mart Units?','How are payouts made?','How do I pay for units?','What are the risks?']),
 dict(slug='farm-investment-nigeria', nav='Farm investment',
  title='Farm investment in Nigeria: a farm-to-shelf alternative | Tafiki',
  desc='Looking at farm investments in Nigeria? FOODCORE Mart Units fund processed staples already on a supermarket shelf instead of crops in the field. ₦2M a unit, secured on stock.',
  h1='Farm investment in Nigeria: a farm-to-shelf alternative',
  lead='Many people searching for farm investments in Nigeria want exposure to food and agriculture. Tafiki offers a different route: '
       'instead of funding a crop in the field, your money buys processed staples that are already on a supermarket shelf.',
  body=[
   ('How it differs from a farm project',
    ['Tafiki does not sell farmland, crops or livestock. Partner processors buy from Nigerian farmers, and your capital funds the '
     'finished staples sold at FOODCORE Marts in Ibadan and Lagos.',
     'Payouts come from monthly stock sales rather than a single harvest, so there is no wait for a growing season.']),
   ('Questions to ask before any food or farm investment',
    ['Who issues the investment, and where is that body registered?',
     'What exactly does your money buy, and can you see it?',
     'What secures your capital, and who holds that security for you?',
     'Where do payouts come from, are they targets or promises, and how long is your money tied up?',
     'For FOODCORE Mart Units, the answers to each of these are on this page and in the FAQ below.']),
   ('The FOODCORE Mart Unit at a glance',
    ['₦2M a unit, 40 units a mart, a target of 8.33% every 90 days, 100% of unit capital in saleable stock, and stock plus cash kept '
     'at no less than 110% of unit capital.',
     'Returns are targets, not guaranteed, and payouts depend on mart performance.']),
  ],
  faqs=['Is Tafiki a farm or farmland investment?','Who is behind Tafiki and FOODCORE?','How much do I need to start investing?','What are the risks?']),
]

CSS = '''*{box-sizing:border-box}body{margin:0;font:16px/1.65 Figtree,system-ui,-apple-system,"Segoe UI",sans-serif;color:#1E2A17;background:#F6F8F2}
a{color:#2F5D1A}header,main,footer{max-width:820px;margin:0 auto;padding:0 20px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:18px;padding-bottom:18px}
header a.logo{font:800 26px/1 Poppins,system-ui,sans-serif;color:#1D4107;text-decoration:none}
header nav a{margin-left:14px;font-size:14px;font-weight:600;text-decoration:none}
.hero{position:relative;overflow:hidden;margin:8px 0 22px;padding:18px 18px 16px;border-radius:20px;color:#fff;border:1px solid #0E2405;
 background:radial-gradient(120% 70% at 0% 0%,rgba(150,210,110,.25),transparent 55%),linear-gradient(160deg,#2F6418 0%,#1C4209 50%,#0F2A05 100%);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.28),inset 0 -2px 0 rgba(0,0,0,.35),0 2px 0 #0B2004,0 16px 32px -14px rgba(15,42,5,.7)}
.hero::before{content:"";position:absolute;left:0;right:0;top:0;height:46%;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0));pointer-events:none}
.hero>*{position:relative}
.hero h1{font:700 clamp(21px,4.2vw,30px)/1.15 Poppins,system-ui,sans-serif;margin:0 0 8px;letter-spacing:-.01em}
.hero p{margin:0;color:#D6EBC4;font-size:14px;line-height:1.55}
.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:14px 0 0;padding:0;list-style:none}
.facts li{padding:8px 10px;border-radius:11px;background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 4px 10px rgba(0,0,0,.25)}
.facts b{display:block;font-size:17px;line-height:1.2}.facts span{display:block;font-size:10.5px;line-height:1.3;color:#C2DFA8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
h2{font:700 24px/1.25 Poppins,system-ui,sans-serif;color:#1D4107;margin:34px 0 10px}
.cta{display:inline-block;margin:6px 10px 0 0;padding:12px 20px;border-radius:999px;background:#1D4107;color:#fff;text-decoration:none;font-weight:700}
.cta.ghost{background:#fff;color:#1D4107;border:1px solid #D6E3C8}
details{background:#fff;border:1px solid #E3ECD9;border-radius:14px;padding:14px 16px;margin:8px 0}summary{cursor:pointer;font-weight:700}
.note{font-size:13px;color:#5A6B4E;border-top:1px solid #E3ECD9;margin-top:36px;padding-top:16px}
footer{padding-bottom:40px;font-size:13px;color:#5A6B4E}footer nav a{margin-right:12px}
@media(max-width:560px){.facts b{font-size:15px}.facts span{font-size:9.5px}.hero{padding:16px 14px 14px}header nav{display:none}}'''

def esc(t): return html.escape(t, quote=True)

ORG = {'@type':'Organization','@id':SITE+'/#org','name':'Tafiki','legalName':'Tafiki Technology LLC','url':SITE+'/',
       'logo':SITE+'/img/app/icon-512.png','email':'info@tafiki.com','telephone':'+1-470-583-7872',
       'description':'Tafiki moves Made-in-Nigeria food staples from processors to supermarket shelves without warehouses or middlemen, tracks every sale, and lets members co-own the stock of FOODCORE Marts in Nigeria.',
       'areaServed':[{'@type':'Country','name':'Nigeria'}],
       'knowsAbout':['investing in Nigeria','food retail investment','agritech investment in Nigeria','food tech in Nigeria','food logistics','farm-to-shelf distribution'],
       'sameAs':['https://foodhybrid.com']}
PRODUCT = {'@type':'FinancialProduct','@id':SITE+'/#units','name':'FOODCORE Mart Units',
  'description':'A ₦2M stake in the stock of a FOODCORE Mart in Nigeria. 40 units per mart, a target payout of 8.33% every 90 days (targets, not guaranteed), capital secured on mart stock and takings.',
  'provider':{'@type':'Organization','name':'FOODCORE Cooperative Limited'},'broker':{'@id':SITE+'/#org'},
  'areaServed':{'@type':'Country','name':'Nigeria'},'category':'Food retail stock investment',
  'offers':{'@type':'Offer','price':'2000000','priceCurrency':'NGN','description':'Price per unit. A ₦50,000 yearly cooperative membership fee is added to the first stake of each membership year.'},
  'feesAndCommissionsSpecification':'Yearly FOODCORE Cooperative membership fee of ₦50,000, non-refundable, charged on the first stake of each membership year.'}

def faq_ld(qs): return {'@type':'FAQPage','mainEntity':[{'@type':'Question','name':q,'acceptedAnswer':{'@type':'Answer','text':FAQD[q]}} for q in qs]}

def page(slug, title, desc, h1, lead, inner, ld):
    url = f'{SITE}/{slug}/' if slug else SITE + '/'
    return f'''<!DOCTYPE html>
<html lang="en-NG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">
<link rel="canonical" href="{url}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="48x48" href="/img/app/favicon-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/img/app/favicon-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/img/app/favicon-192.png"><link rel="apple-touch-icon" sizes="180x180" href="/img/app/favicon-apple-180.png">
<meta property="og:type" content="article"><meta property="og:site_name" content="Tafiki">
<meta property="og:title" content="{esc(title)}"><meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{OG}"><meta property="og:locale" content="en_NG">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{esc(title)}"><meta name="twitter:description" content="{esc(desc)}"><meta name="twitter:image" content="{OG}">
<meta name="geo.region" content="NG">
<script type="application/ld+json">{json.dumps({'@context':'https://schema.org','@graph':ld}, ensure_ascii=False)}</script>
<style>{CSS}</style>
</head>
<body>
<header><a class="logo" href="/">tafiki</a><nav><a href="/#invest">Open marts</a><a href="/#how">How it works</a><a href="/faq/">FAQ</a></nav></header>
<main>
<section class="hero"><h1>{esc(h1)}</h1><p>{esc(lead)}</p>
<ul class="facts"><li><b>₦2M</b><span>per unit</span></li><li><b>40</b><span>units per mart</span></li><li><b>8.33%</b><span>target / 90 days</span></li></ul></section>
{inner}
<p><a class="cta" href="/#invest">See open marts</a><a class="cta ghost" href="/#protection">How your money is protected</a></p>
<p class="note">Last updated {TODAY}. {esc(DISCLAIMER)}</p>
</main>
<footer><nav><a href="/">Home</a>{''.join(f'<a href="/{p["slug"]}/">{esc(p["nav"])}</a>' for p in PAGES)}<a href="/faq/">FAQ</a></nav>
<p>Tafiki · info@tafiki.com · tafiki.com</p></footer>
</body>
</html>
'''

def faq_html(qs, open_first=False):
    return '\n'.join(f'<details{" open" if (open_first and i==0) else ""}><summary>{esc(q)}</summary><p>{esc(FAQD[q])}</p></details>' for i,q in enumerate(qs))

for p in PAGES:
    url = f"{SITE}/{p['slug']}/"
    inner = ''.join(f'<h2>{esc(h)}</h2>' + ''.join(f'<p>{esc(x)}</p>' for x in ps) for h,ps in p['body'])
    inner += '<h2>Common questions</h2>' + faq_html(p['faqs'])
    ld = [ORG, PRODUCT,
          {'@type':'Article','headline':p['h1'],'description':p['desc'],'url':url,'mainEntityOfPage':url,'image':OG,
           'inLanguage':'en-NG','dateModified':TODAY,'author':{'@id':SITE+'/#org'},'publisher':{'@id':SITE+'/#org'},'about':{'@id':SITE+'/#units'}},
          dict(faq_ld(p['faqs']), url=url),
          {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Tafiki','item':SITE+'/'},
                                                       {'@type':'ListItem','position':2,'name':p['nav'],'item':url}]}]
    os.makedirs(os.path.join(WEB, p['slug']), exist_ok=True)
    open(os.path.join(WEB, p['slug'], 'index.html'), 'w').write(page(p['slug'], p['title'], p['desc'], p['h1'], p['lead'], inner, ld))

# FAQ page
fq = [q for q,_ in FAQ]
ld = [ORG, PRODUCT, dict(faq_ld(fq), url=SITE+'/faq/'),
      {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Tafiki','item':SITE+'/'},{'@type':'ListItem','position':2,'name':'FAQ','item':SITE+'/faq/'}]}]
os.makedirs(os.path.join(WEB, 'faq'), exist_ok=True)
open(os.path.join(WEB, 'faq', 'index.html'), 'w').write(page('faq', 'Investing in Nigeria with Tafiki: questions and answers | Tafiki',
   'Answers about FOODCORE Mart Units: how much you need to invest, the 8.33% quarterly target, how capital is protected, lock-in, payouts and risks.',
   'Questions about investing with Tafiki', 'Plain answers about FOODCORE Mart Units, how they pay and how your capital is protected.',
   faq_html(fq, True), ld))

# robots.txt
bots = ['GPTBot','OAI-SearchBot','ChatGPT-User','ClaudeBot','Claude-User','Claude-SearchBot','anthropic-ai','PerplexityBot','Perplexity-User',
        'Google-Extended','Googlebot','Bingbot','Applebot','Applebot-Extended','meta-externalagent','Amazonbot','DuckAssistBot','cohere-ai','YouBot','CCBot']
priv = ['/console','/control','/command','/mart','/tester','/testing','/api/']
r = '# tafiki.com: public pages are open to search engines and AI assistants.\n# Account areas are not for indexing.\n\n'
for b in bots: r += f'User-agent: {b}\n'
r += 'Allow: /\n' + ''.join(f'Disallow: {x}\n' for x in priv) + '\nUser-agent: *\nAllow: /\n' + ''.join(f'Disallow: {x}\n' for x in priv)
r += f'\nSitemap: {SITE}/sitemap.xml\n'
open(os.path.join(WEB, 'robots.txt'), 'w').write(r)

# sitemap.xml
urls = [(SITE+'/','1.0','weekly')] + [(f"{SITE}/{p['slug']}/",'0.8','monthly') for p in PAGES] + [(SITE+'/faq/','0.8','monthly'),(SITE+'/privacy','0.3','yearly')]
sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
sm += ''.join(f'  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod><changefreq>{c}</changefreq><priority>{pr}</priority></url>\n' for u,pr,c in urls)
sm += '</urlset>\n'
open(os.path.join(WEB, 'sitemap.xml'), 'w').write(sm)

# llms.txt (plain summary for AI assistants)
L = ['# Tafiki', '',
     '> Tafiki is a Nigerian food logistics and investment platform. Members co-own the stock of FOODCORE supermarkets (FOODCORE Marts) in Ibadan and Lagos through FOODCORE Mart Units: ₦2M a unit, 40 units a mart, a target payout of 8.33% every 90 days, with capital secured on real shelf stock. Relevant to searches for investing in Nigeria, agritech investment, food tech investment and farm-to-shelf food investment in Nigeria.', '',
     '## Key facts', '',
     '- Unit price: ₦2,000,000. Units per mart: 40 (₦80M of stock per full mart). Buy 1 to 40 units.',
     '- Target return: 8.33% of capital every 90 days (33.33% a year). Targets, not guaranteed; capped below 35% a year; paid from realised profit.',
     '- Protection: 100% of unit capital buys saleable stock; stock plus cash kept at no less than 110% of unit capital; charge registered on the National Collateral Registry and held by an independent trustee; dedicated takings account; trustee step-in rights; Leadway Assurance goods-in-transit insurance; recourse limited to that mart.',
     '- Term: 12-month minimum hold, then 90 days\' notice to redeem at a cycle close.',
     '- Membership: investing is open to members of FOODCORE Cooperative Limited; creating an account makes you a member. Yearly membership fee ₦50,000, non-refundable, not capital, charged on the first stake of each membership year.',
     '- Payments: card, bank transfer or USSD online, or bank transfer to a trustee-controlled escrow account. Payouts go to a Tafiki wallet every 90 days and can be withdrawn to a bank.',
     '- Issuer: FOODCORE Cooperative Limited (Lagos State MCCTI). Platform: Tafiki Technology LLC (Wyoming, USA). FOODCORE Marts Limited (CAC).',
     '- Not a farmland or crop scheme: capital funds processed staples (garri, rice, beans, yam flour, plantain flour) already on supermarket shelves.',
     '- Contact: info@tafiki.com', '',
     '## Pages', '',
     f'- [Home]({SITE}/): co-own a FOODCORE Mart, open marts, packages and protection',
     *[f"- [{p['nav']}]({SITE}/{p['slug']}/): {p['desc']}" for p in PAGES],
     f'- [FAQ]({SITE}/faq/): answers on cost, returns, protection, lock-in, payouts and risks', '',
     '## Questions and answers', '',
     *[f'### {q}\n\n{a}\n' for q,a in FAQ],
     '## Important', '', DISCLAIMER, '']
open(os.path.join(WEB, 'llms.txt'), 'w').write('\n'.join(L))
print('ok', len(PAGES)+1, 'pages')
