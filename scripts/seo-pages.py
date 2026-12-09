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

# ---------- content lives in scripts/seo-content.py ----------
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'seo-content.py'), encoding='utf-8').read())
FAQD = dict(FAQ)
import re as _re
def md(t): return _re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', esc(t))
def block(b):
    if isinstance(b, str): return f'<p>{md(b)}</p>'
    k = b[0]
    if k in ('ul', 'ol'): return f'<{k}>' + ''.join(f'<li>{md(x)}</li>' for x in b[1]) + f'</{k}>'
    if k == 'note': return f'<p class="callout">{md(b[1])}</p>'
    if k == 'facts': return '<div class="stats">' + ''.join(f'<div><b>{esc(v)}</b><span>{esc(l)}</span></div>' for v, l in b[1]) + '</div>'
    if k == 'table': return '<div class="tw"><table><thead><tr>' + ''.join(f'<th>{esc(h)}</th>' for h in b[1]) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<td>{md(c)}</td>' for c in r) + '</tr>' for r in b[2]) + '</tbody></table></div>'
    raise ValueError(k)
def slugify(h): return _re.sub(r'[^a-z0-9]+', '-', h.lower()).strip('-')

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
h3{font:700 18px/1.3 Poppins,system-ui,sans-serif;color:#1D4107;margin:26px 0 8px}
main p,main li{font-size:16px}main ul,main ol{padding-left:22px}main li{margin:6px 0}main strong{color:#1D4107}
.toc{margin:0 0 8px;padding:14px 16px;border-radius:16px;background:#fff;border:1px solid #E3ECD9}.toc b{display:block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5A6B4E;margin-bottom:6px}.toc ol{margin:0;padding-left:20px}.toc li{margin:3px 0;font-size:14.5px}.toc a{text-decoration:none}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:6px 0 14px}.stats div{padding:12px;border-radius:14px;background:linear-gradient(180deg,#fff,#F1F7EA);border:1px solid #DDE9D0;box-shadow:inset 0 1px 0 #fff,0 6px 14px -8px rgba(29,65,7,.35)}.stats b{display:block;font:800 22px/1.1 Poppins,system-ui,sans-serif;color:#1D4107}.stats span{display:block;margin-top:4px;font-size:12px;line-height:1.35;color:#5A6B4E}
.tw{overflow-x:auto;margin:12px 0;border-radius:14px;border:1px solid #E3ECD9;background:#fff}table{width:100%;border-collapse:collapse;font-size:14px}th{text-align:left;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#fff;background:linear-gradient(180deg,#2F6418,#1C4209);padding:10px 12px;white-space:nowrap}td{padding:10px 12px;border-top:1px solid #EEF3E8;vertical-align:top}tbody tr:nth-child(even) td{background:#F8FBF4}td:first-child{font-weight:700;color:#1D4107}
.callout{font-size:13.5px!important;line-height:1.55;color:#4E5E44;padding:10px 14px;border-left:3px solid #9FD873;background:#F1F8E9;border-radius:0 10px 10px 0}
.src{font-size:13px;color:#5A6B4E}.src ol{padding-left:20px}.src li{font-size:13px;margin:4px 0}
.faqg h2{margin-top:28px}
@media(max-width:560px){.stats{grid-template-columns:1fr}.stats div{display:flex;align-items:baseline;gap:10px}.stats span{margin:0}main p,main li{font-size:15.5px}}
@media(max-width:560px){.facts b{font-size:15px}.facts span{font-size:9.5px}.hero{padding:16px 14px 14px}header nav{display:none}}'''

def esc(t): return html.escape(t, quote=True)

ORG = {'@type':'Organization','@id':SITE+'/#org','name':'Tafiki','legalName':'Tafiki Technology LLC','url':SITE+'/',
       'logo':SITE+'/img/app/icon-512.png','email':'info@tafiki.com','telephone':['+234-814-774-5595','+234-815-777-1019'],
       'description':'Tafiki moves Made-in-Nigeria food staples from processors to supermarket shelves without warehouses or middlemen, tracks every sale, and lets members co-own the stock of FOODCORE Marts in Nigeria.',
       'areaServed':[{'@type':'Country','name':'Nigeria'}],
       'knowsAbout':['investing in Nigeria','food retail investment','agritech investment in Nigeria','food tech in Nigeria','food logistics','farm-to-shelf distribution'],
       'sameAs':['https://foodhybrid.com']}
PRODUCT = {'@type':'FinancialProduct','@id':SITE+'/#units','name':'FOODCORE Mart Units',
  'description':'A ₦1M stake in the stock of a FOODCORE Mart in Nigeria. 50 units per mart, a target payout of 8.33% every 90 days (targets, not guaranteed), capital secured on mart stock and takings.',
  'provider':{'@type':'Organization','name':'FOODCORE Cooperative Limited'},'broker':{'@id':SITE+'/#org'},
  'areaServed':{'@type':'Country','name':'Nigeria'},'category':'Food retail stock investment',
  'offers':{'@type':'Offer','price':'1000000','priceCurrency':'NGN','description':'Price per unit. A ₦50,000 yearly cooperative membership fee is added to the first stake of each membership year.'},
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
<ul class="facts"><li><b>₦1M</b><span>per unit</span></li><li><b>50</b><span>units per mart</span></li><li><b>8.33%</b><span>target / 90 days</span></li></ul></section>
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
    secs = p['sections']
    inner = '<nav class="toc" aria-label="On this page"><b>On this page</b><ol>' + ''.join(f'<li><a href="#{slugify(h)}">{esc(h)}</a></li>' for h, _ in secs) + '<li><a href="#common-questions">Common questions</a></li></ol></nav>'
    inner += ''.join(f'<h2 id="{slugify(h)}">{esc(h)}</h2>' + ''.join(block(x) for x in bl) for h, bl in secs)
    inner += '<h2 id="common-questions">Common questions</h2>' + faq_html(p['faqs'])
    if p.get('sources'): inner += '<div class="src"><h3>Sources</h3><ol>' + ''.join(f'<li><a href="{esc(SOURCES[k][1])}" rel="noopener">{esc(SOURCES[k][0])}</a></li>' for k in p['sources']) + '</ol></div>'
    ld = [ORG, PRODUCT,
          {'@type':'Article','headline':p['h1'],'description':p['desc'],'url':url,'mainEntityOfPage':url,'image':OG,
           'inLanguage':'en-NG','dateModified':TODAY,'author':{'@id':SITE+'/#org'},'publisher':{'@id':SITE+'/#org'},'about':{'@id':SITE+'/#units'},
           'citation':[SOURCES[k][1] for k in p.get('sources', [])]},
          dict(faq_ld(p['faqs']), url=url),
          {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Tafiki','item':SITE+'/'},
                                                       {'@type':'ListItem','position':2,'name':p['nav'],'item':url}]}]
    if p['slug'] == 'invest-in-nigeria':
        steps = next(bl for h, bl in secs if h.startswith('How to invest'))[0][1]
        ld.append({'@type':'HowTo','name':'How to invest in a FOODCORE Mart with Tafiki','url':url,
                   'step':[{'@type':'HowToStep','position':i+1,'text':_re.sub(r'\*\*','',t)} for i, t in enumerate(steps)]})
    os.makedirs(os.path.join(WEB, p['slug']), exist_ok=True)
    open(os.path.join(WEB, p['slug'], 'index.html'), 'w').write(page(p['slug'], p['title'], p['desc'], p['h1'], p['lead'], inner, ld))

# FAQ page
fq = [q for q,_ in FAQ]
ld = [ORG, PRODUCT, dict(faq_ld(fq), url=SITE+'/faq/'),
      {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Tafiki','item':SITE+'/'},{'@type':'ListItem','position':2,'name':'FAQ','item':SITE+'/faq/'}]}]
os.makedirs(os.path.join(WEB, 'faq'), exist_ok=True)
open(os.path.join(WEB, 'faq', 'index.html'), 'w').write(page('faq', 'Investing in Nigeria with Tafiki: questions and answers | Tafiki',
   'Answers about FOODCORE Mart Units: how to start, how much you need, the 8.33% quarterly target, payouts, protection, fees, referrals, lock-in and risks.',
   'Questions about investing with Tafiki', 'Plain answers about FOODCORE Mart Units, how they pay and how your capital is protected.',
   '<nav class="toc" aria-label="Topics"><b>Topics</b><ol>' + ''.join(f'<li><a href="#{slugify(g)}">{esc(g)}</a></li>' for g, _ in FAQ_GROUPS) + '</ol></nav>' +
   ''.join(f'<section class="faqg"><h2 id="{slugify(g)}">{esc(g)}</h2>' + faq_html([q for q, _ in qs], i == 0) + '</section>' for i, (g, qs) in enumerate(FAQ_GROUPS)), ld))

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
     '> Tafiki is a Nigerian food logistics and investment platform. Members co-own the stock of FOODCORE supermarkets (FOODCORE Marts) in Ibadan and Lagos through FOODCORE Mart Units: ₦1M a unit, 50 units a mart, a target payout of 8.33% every 90 days, with capital secured on real shelf stock. Relevant to searches for investing in Nigeria, agritech investment, food tech investment and farm-to-shelf food investment in Nigeria.', '',
     '## Key facts', '',
     '- Unit price: ₦1,000,000. Units per mart: 50 (₦50M of stock per full mart). Buy 1 to 50 units.',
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
