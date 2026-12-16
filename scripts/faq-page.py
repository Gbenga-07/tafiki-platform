# The /faq/ page: every question in scripts/faq-content.json, with search, "which are you?" filters, topic tabs and deep links.
# Loaded by scripts/seo-pages.py (which provides esc, page parts, ORG, PRODUCT, SITE, TODAY, DISCLAIMER, PAGES, OG).
# Without JavaScript the page is still the full list of questions and answers, so search engines and assistants read all of it.

FAQ_FULL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'faq-content.json'), encoding='utf-8'))
FAQ_COUNT = sum(len(s['qs']) for s in FAQ_FULL)

# who each topic is for (topic numbers)
FAQ_ROLES = [
    ('member', 'Becoming a member', 'Units, payouts, protection and your rights', [1, 3, 4, 5, 6, 7, 8, 10, 11]),
    ('shop', 'Shopping at a mart', 'What the marts sell, quality and returns', [1, 2, 11]),
    ('bulk', 'Buying in bulk', 'Bulk orders, discounts and supplying us', [2, 11]),
    ('cme', 'Marketing Executive', 'Referrals, CMEs and what members can expect', [9, 8, 3, 11]),
]
FAQ_POPULAR = ['1.4', '6.1', '7.1', '6.2', '4.1', '3.2', '8.4', '2.1']
FAQ_LEGAL = None  # the Legal and licences tab lists every question in topic 10, in order
FAQ_SHORT = {1: 'Start here', 2: 'Shopping', 3: 'Joining', 4: 'Why membership', 5: 'Mart Units', 6: 'Returns', 7: 'Protection',
             8: 'Buying units', 9: 'Referrals and CMEs', 10: 'Legality', 11: 'Account and support'}
FAQ_CALC_ON = '6.1'


def faq_plain(x):
    t = x['a']
    if x.get('list'):
        t += ' ' + ' '.join(x['list']['items'])
    if x.get('after'):
        t += ' ' + x['after']
    if x.get('table'):
        t += ' ' + ' '.join(f"{r[0]}: {r[1]}" + ('' if r[1].rstrip().endswith('.') else '.') for r in x['table']['rows'])
    return t

def faq_qid(i): return 'q-' + i.replace('.', '-')

FAQ_CSS = '''
body,input,button{font-family:Outfit,system-ui,-apple-system,"Segoe UI",sans-serif}

header a.logo,.fq-hero h1,.fq-sec h2,.fq-ask h2,.fq-none b,.fq-roles button b,.fq-calc .o b,.fq-sec .num{font-family:Outfit,system-ui,sans-serif}
.fq-hero h1{font-weight:800;letter-spacing:-.025em}.fq-sec h2{letter-spacing:-.015em}
main p,main li{font-size:16px}.fq .ans p{font-size:16.5px;line-height:1.6}.fq summary{font-weight:600;font-size:16.5px}
.fq-hero{position:relative;overflow:hidden;margin:8px 0 18px;padding:26px 20px 22px;border-radius:24px;color:#fff;border:1px solid #0E2405;
 background:radial-gradient(90% 70% at 100% 0%,rgba(255,170,80,.20),transparent 60%),radial-gradient(120% 70% at 0% 0%,rgba(150,210,110,.25),transparent 55%),linear-gradient(160deg,#2F6418 0%,#1C4209 50%,#0F2A05 100%);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 16px 32px -14px rgba(15,42,5,.7)}
.fq-hero h1{font:700 clamp(26px,6vw,40px)/1.08 Outfit,system-ui,sans-serif;margin:0 0 8px;letter-spacing:-.02em}
.fq-hero p{margin:0 0 16px;color:#D6EBC4;font-size:15px;line-height:1.5;max-width:56ch}
.fq-search{position:relative}
.fq-search input{width:100%;font:500 16px/1.2 Outfit,system-ui,sans-serif;color:#1E2A17;background:#fff;border:0;border-radius:16px;padding:16px 46px 16px 48px;box-shadow:0 10px 24px -12px rgba(0,0,0,.6);outline:0}
.fq-search input:focus{box-shadow:0 0 0 3px #F2A65A,0 10px 24px -12px rgba(0,0,0,.6)}
.fq-search svg{position:absolute;left:16px;top:50%;transform:translateY(-50%);width:20px;height:20px;color:#5A6B4E;pointer-events:none}
.fq-search button{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:34px;height:34px;border:0;border-radius:50%;background:#EEF3E8;color:#1D4107;font-size:15px;cursor:pointer;display:none}
.fq-search.has button{display:block}
.fq-count{margin:10px 2px 0;font-size:13px;color:#C2DFA8;min-height:18px}
.fq-try{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.fq-try button{font:600 12.5px/1 Outfit,system-ui,sans-serif;color:#EAF6DD;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:8px 12px;cursor:pointer}
.fq-try button:hover{background:rgba(255,255,255,.22)}
.fq-h{font:700 13px/1.2 Outfit,system-ui,sans-serif;color:#5A6B4E;margin:22px 2px 8px}
.fq-roles{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.fq-roles button{text-align:left;font:inherit;color:#1E2A17;background:#fff;border:1.5px solid #E3ECD9;border-radius:16px;padding:12px 14px;cursor:pointer;transition:border-color .15s,background .15s,transform .15s}
.fq-roles button b{display:block;font:700 15px/1.25 Outfit,system-ui,sans-serif;color:#1D4107}
.fq-roles button span{display:block;font-size:12.5px;line-height:1.35;color:#5A6B4E;margin-top:3px}
.fq-roles button:hover{border-color:#9FD873}
.fq-roles button[aria-pressed="true"]{background:#1D4107;border-color:#1D4107;transform:translateY(-1px)}
.fq-roles button[aria-pressed="true"] b{color:#fff}.fq-roles button[aria-pressed="true"] span{color:#C9E7B0}
.fq-pop{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.fq-pop a{display:flex;align-items:flex-start;gap:8px;text-decoration:none;color:#1E2A17;background:linear-gradient(180deg,#fff,#F1F7EA);border:1px solid #DDE9D0;border-radius:14px;padding:11px 12px;font:600 13.5px/1.35 Outfit,system-ui,sans-serif}
.fq-pop a i{font-style:normal;flex:none;font:700 11px/1 Outfit,system-ui,sans-serif;color:#B65A12;background:#FDEBD6;border-radius:999px;padding:4px 7px;margin-top:1px}
.fq-pop a:hover{border-color:#9FD873}
.fq-tabs{position:sticky;top:0;z-index:5;margin:22px -20px 0;padding:10px 20px;background:rgba(246,248,242,.94);backdrop-filter:blur(8px);border-bottom:1px solid #E3ECD9;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}
.fq-tabs::-webkit-scrollbar{display:none}
.fq-tabs a{flex:none;text-decoration:none;font:600 13px/1 Outfit,system-ui,sans-serif;color:#2F5D1A;background:#fff;border:1px solid #DDE9D0;border-radius:999px;padding:9px 12px;white-space:nowrap}
.fq-tabs a small{font-size:11px;color:#7A8A6E;margin-left:4px}
.fq-tabs a.on{background:#1D4107;border-color:#1D4107;color:#fff}.fq-tabs a.on small{color:#C9E7B0}
.fq-sec{scroll-margin-top:84px;margin-top:30px}
.fq-sec header{display:flex;align-items:flex-start;gap:12px;padding:0;max-width:none}
.fq-sec .num{flex:none;width:42px;height:42px;border-radius:13px;display:grid;place-items:center;font:700 17px/1 Outfit,system-ui,sans-serif;color:#fff;background:linear-gradient(160deg,#3B7A1E,#1D4107);box-shadow:0 6px 12px -6px rgba(15,42,5,.7)}
.fq-sec h2{font:700 21px/1.2 Outfit,system-ui,sans-serif;color:#1D4107;margin:0}
.fq-sec .in{margin:4px 0 0;font-size:14px;line-height:1.5;color:#5A6B4E}
.fq-sec .bar{display:flex;align-items:center;justify-content:space-between;margin:10px 2px 4px;font-size:12.5px;color:#7A8A6E}
.fq-sec .bar button{font:600 12.5px/1 Outfit,system-ui,sans-serif;color:#2F5D1A;background:none;border:0;padding:6px 0;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.fq details{background:#fff;border:1px solid #E3ECD9;border-radius:16px;padding:0;margin:8px 0;scroll-margin-top:84px;transition:border-color .15s,box-shadow .15s}
.fq details[open]{border-color:#9FD873;box-shadow:0 10px 22px -16px rgba(15,42,5,.55)}
.fq summary{list-style:none;display:flex;align-items:flex-start;gap:10px;padding:14px 14px;cursor:pointer;font:700 15.5px/1.4 Outfit,system-ui,sans-serif;color:#1E2A17}
.fq summary::-webkit-details-marker{display:none}
.fq summary i{font-style:normal;flex:none;min-width:38px;text-align:center;font:700 11.5px/1 Outfit,system-ui,sans-serif;color:#2F5D1A;background:#EEF5E6;border-radius:999px;padding:5px 7px;margin-top:2px}
.fq summary span{flex:1}
.fq summary::after{content:"";flex:none;width:9px;height:9px;margin:6px 4px 0 0;border-right:2px solid #2F5D1A;border-bottom:2px solid #2F5D1A;transform:rotate(45deg);transition:transform .2s}
.fq details[open] summary::after{transform:rotate(-135deg);margin-top:10px}
.fq details[open] summary i{background:#1D4107;color:#fff}
.fq .ans{padding:0 14px 12px 62px}
.fq .ans p{margin:0 0 10px;font-size:15.5px;line-height:1.6}
.fq .ans .tw{margin:4px 0 12px}
.fq .fl{margin:0 0 12px;padding-left:22px;font-size:16px;line-height:1.55}.fq .fl li{margin:0 0 6px;padding-left:2px}.fq ul.fl li::marker{color:#4C9425}.fq ol.fl li::marker{color:#D2691B;font-weight:700}
.fq .ans td:first-child{font-weight:700;color:#1D4107;width:36%}
.fq .tools{display:flex;gap:14px;align-items:center}
.fq .tools button,.fq .tools a{font:600 12.5px/1 Outfit,system-ui,sans-serif;color:#5A6B4E;background:none;border:0;padding:4px 0;cursor:pointer;text-decoration:none}
.fq .tools button:hover,.fq .tools a:hover{color:#1D4107}
.fq mark{background:#FFE7A8;color:inherit;border-radius:3px;padding:0 1px}
.fq-calc{margin:2px 0 12px;padding:14px;border-radius:14px;background:#F1F8E9;border:1px solid #D5E8C2}
.fq-calc label{display:flex;flex-wrap:wrap;gap:2px 12px;justify-content:space-between;font:700 14px/1.2 Outfit,system-ui,sans-serif;color:#1D4107}
.fq-calc input{width:100%;margin:10px 0 8px;accent-color:#E07B1A}
.fq-calc .o{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fq-calc .o div{background:#fff;border-radius:11px;padding:9px 10px;border:1px solid #DDE9D0}
.fq-calc .o b{display:block;font:700 17px/1.2 Outfit,system-ui,sans-serif;color:#1D4107}
.fq-calc .o span{font-size:11.5px;color:#5A6B4E}
.fq-calc small{display:block;margin-top:8px;font-size:12px;line-height:1.45;color:#5A6B4E}
.fq-none{display:none;text-align:center;background:#fff;border:1px dashed #C9D8BA;border-radius:18px;padding:26px 18px;margin-top:22px}
.fq-none b{display:block;font:700 18px/1.3 Outfit,system-ui,sans-serif;color:#1D4107;margin-bottom:6px}
.fq-ask{margin-top:34px;padding:22px 18px;border-radius:22px;background:linear-gradient(160deg,#FFF6E8,#FDEBD6);border:1px solid #F3D3AC}
.fq-ask h2{margin:0 0 4px;font:700 21px/1.2 Outfit,system-ui,sans-serif;color:#7A3D0B}
.fq-ask p{margin:0 0 12px;font-size:14.5px;color:#6B4A2A}
.fq-ask .cta{margin-top:6px}
.fq-top{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:6;width:44px;height:44px;border-radius:50%;border:0;background:#1D4107;color:#fff;font-size:18px;cursor:pointer;box-shadow:0 10px 20px -8px rgba(15,42,5,.7);opacity:0;pointer-events:none;transition:opacity .2s}
.fq-top.on{opacity:1;pointer-events:auto}
.fq-toast{position:fixed;left:50%;bottom:calc(70px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1E2A17;color:#fff;font:600 13px/1 Outfit,system-ui,sans-serif;padding:10px 14px;border-radius:999px;z-index:7;opacity:0;transition:opacity .2s;pointer-events:none}
.fq-toast.on{opacity:1}
.fq [hidden]{display:none!important}
.fq :focus-visible,.fq-roles button:focus-visible,.fq-tabs a:focus-visible,.fq-try button:focus-visible{outline:3px solid #F2A65A;outline-offset:2px}
/* ---------- 3D, glossy cards ---------- */
.fq details{position:relative;overflow:hidden;border:1px solid #D9E6CB;border-radius:18px;
 background:linear-gradient(180deg,#FFFFFF 0%,#FBFDF8 55%,#F1F7E9 100%);
 box-shadow:inset 0 1px 0 #fff,inset 0 -2px 0 rgba(29,65,7,.06),0 2px 0 #D3E2C2,0 10px 18px -12px rgba(15,42,5,.45);
 transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}
.fq details::before{content:"";position:absolute;left:0;right:0;top:0;height:46px;border-radius:18px 18px 0 0;background:linear-gradient(180deg,rgba(255,255,255,.95),rgba(255,255,255,0));pointer-events:none}
.fq details::after{content:"";position:absolute;top:0;bottom:0;left:-70%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.75),transparent);transform:skewX(-18deg);pointer-events:none;opacity:0}
.fq details:hover{transform:translateY(-2px);border-color:#B9D99A;box-shadow:inset 0 1px 0 #fff,0 3px 0 #C6DBB0,0 16px 26px -14px rgba(15,42,5,.5)}
.fq details:hover::after{opacity:1;animation:fq-shine .9s ease-out 1}
.fq details[open]{transform:none;border-color:#7FBF4E;background:linear-gradient(180deg,#FFFFFF 0%,#F7FCF1 100%);
 box-shadow:inset 0 1px 0 #fff,0 3px 0 #9BC977,0 22px 34px -18px rgba(15,42,5,.6)}
.fq details[open] summary{background:linear-gradient(180deg,#F3FAEA,#E7F3DA);border-bottom:1px solid #D7E9C4;border-radius:17px 17px 0 0}
.fq summary{position:relative;z-index:1}
.fq summary i{color:#fff;background:linear-gradient(160deg,#4C9425,#1D4107);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 2px 0 #123004,0 4px 8px -3px rgba(15,42,5,.6);padding:6px 8px}
.fq details[open] summary i{background:linear-gradient(160deg,#F7A24B,#D2691B);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 0 #9A4A0E,0 4px 8px -3px rgba(150,70,10,.55)}
.fq summary::after{width:26px;height:26px;margin:0;border:0;border-radius:50%;transform:none;flex:none;
 background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 10l5 5 5-5' fill='none' stroke='%232F5D1A' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat;
 box-shadow:inset 0 1px 0 #fff,0 1px 0 #CFE0BC,0 3px 6px -2px rgba(15,42,5,.35);transition:transform .25s ease}
.fq details[open] summary::after{transform:rotate(180deg);margin:0}
.fq .ans{position:relative;z-index:1;padding-top:12px}
.fq .tools button{display:inline-flex;align-items:center;gap:6px;color:#2F5D1A;background:linear-gradient(180deg,#fff,#EEF6E5);border:1px solid #D3E4C1;border-radius:999px;padding:8px 12px;box-shadow:inset 0 1px 0 #fff,0 2px 0 #D3E2C2}
.fq .tools button:active{transform:translateY(1px);box-shadow:inset 0 1px 0 #fff,0 1px 0 #D3E2C2}
@keyframes fq-shine{from{left:-70%}to{left:130%}}
/* who-are-you cards */
.fq-roles button{position:relative;overflow:hidden;border:1px solid #D9E6CB;border-radius:20px;padding:14px 14px 13px;
 background:linear-gradient(180deg,#FFFFFF 0%,#F8FBF3 55%,#EDF5E3 100%);
 box-shadow:inset 0 1px 0 #fff,inset 0 -3px 0 rgba(29,65,7,.05),0 3px 0 #D3E2C2,0 12px 20px -14px rgba(15,42,5,.5)}
.fq-roles button::before{content:"";position:absolute;inset:0 0 55% 0;background:linear-gradient(180deg,rgba(255,255,255,.9),rgba(255,255,255,0));pointer-events:none}
.fq-roles button::after{content:"";position:absolute;top:0;bottom:0;left:-70%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-18deg);pointer-events:none}
.fq-roles button:hover{transform:translateY(-2px);border-color:#B9D99A}
.fq-roles button:hover::after{animation:fq-shine .9s ease-out 1}
.fq-roles button>*{position:relative}
.fq-roles button[aria-pressed="true"]{transform:translateY(1px);border-color:#0E2A05;
 background:radial-gradient(120% 80% at 0% 0%,rgba(150,210,110,.35),transparent 60%),linear-gradient(160deg,#3B7A1E 0%,#1D4107 55%,#102D05 100%);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.3),inset 0 -2px 0 rgba(0,0,0,.3),0 1px 0 #0B2004,0 8px 16px -10px rgba(15,42,5,.8)}
.fq-roles button[aria-pressed="true"]::before{background:linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,0))}
/* popular questions */
.fq-pop a{position:relative;overflow:hidden;border:1px solid #D9E6CB;border-radius:16px;padding:12px 12px;
 background:linear-gradient(180deg,#FFFFFF 0%,#F6FAF0 100%);
 box-shadow:inset 0 1px 0 #fff,0 2px 0 #D3E2C2,0 10px 16px -12px rgba(15,42,5,.45);transition:transform .18s ease,border-color .18s ease}
.fq-pop a::after{content:"";position:absolute;top:0;bottom:0;left:-70%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.55),transparent);transform:skewX(-18deg);pointer-events:none}
.fq-pop a:hover{transform:translateY(-2px);border-color:#B9D99A}
.fq-pop a:hover::after{animation:fq-shine .9s ease-out 1}
.fq-pop a:active{transform:translateY(1px)}
.fq-pop a i{color:#fff;background:linear-gradient(160deg,#F7A24B,#D2691B);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 0 #9A4A0E}
.fq-lh{display:flex;align-items:center;gap:8px}.fq-lh::before{content:"";flex:none;width:22px;height:22px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231D4107' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z'/%3E%3Cpath d='M8.5 12l2.4 2.4 4.6-4.8'/%3E%3C/svg%3E") center/contain no-repeat}
.fq-legal a{background:linear-gradient(180deg,#FFFFFF 0%,#EEF6E6 100%)}
.fq-legal a i{background:linear-gradient(160deg,#4C9425,#1D4107);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 2px 0 #123004}
/* topic number tiles, tabs, slider panel, ask box */
.fq-sec .num{border-radius:14px;background:radial-gradient(90% 60% at 30% 10%,rgba(255,255,255,.35),transparent 60%),linear-gradient(160deg,#4C9425,#1D4107);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.4),inset 0 -2px 0 rgba(0,0,0,.25),0 3px 0 #123004,0 10px 16px -8px rgba(15,42,5,.7)}
.fq-tabs a{background:linear-gradient(180deg,#fff,#F0F6E8);box-shadow:inset 0 1px 0 #fff,0 2px 0 #D3E2C2}
.fq-tabs a.on{background:linear-gradient(160deg,#3B7A1E,#1D4107);box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 2px 0 #0B2004}
.fq-calc{background:linear-gradient(180deg,#F5FBEE,#E6F2D8);border-color:#CFE4B9;box-shadow:inset 0 1px 0 #fff,0 2px 0 #D3E2C2}
.fq-calc .o div{background:linear-gradient(180deg,#fff,#F7FBF2);box-shadow:inset 0 1px 0 #fff,0 2px 0 #D9E7CA}
.fq-ask{box-shadow:inset 0 1px 0 #fff,0 3px 0 #EFC696,0 16px 26px -16px rgba(150,70,10,.45)}
.fq .ans tr{box-shadow:inset 0 1px 0 #fff,0 1px 0 #DCE8CF}
@media (prefers-reduced-motion:reduce){.fq details,.fq-roles button,.fq-pop a{transform:none!important;transition:none}.fq details::after,.fq-roles button::after,.fq-pop a::after{display:none}}

/* one box, three tabs: Which are you? / Asked first / Legal and licences */
.fq-hub{margin:22px 0 0;padding:8px 8px 14px;border-radius:24px;border:1px solid #D9E6CB;background:linear-gradient(180deg,#FFFFFF,#F3F8EC);
 box-shadow:inset 0 1px 0 #fff,0 3px 0 #D3E2C2,0 16px 28px -18px rgba(15,42,5,.5)}
.fq-hub-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;border-radius:18px;background:#E8F1DE;box-shadow:inset 0 2px 4px rgba(15,42,5,.12)}
.fq-hub-tabs button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-height:62px;padding:8px 4px;border:0;border-radius:14px;background:none;cursor:pointer;
 font:700 13px/1.2 Outfit,system-ui,sans-serif;color:#3F6B28;text-align:center;transition:background .18s,color .18s,box-shadow .18s}
.fq-hub-tabs svg{width:20px;height:20px}
.fq-hub-tabs button[aria-selected="true"]{color:#fff;background:radial-gradient(120% 80% at 0% 0%,rgba(150,210,110,.35),transparent 60%),linear-gradient(160deg,#3B7A1E,#1D4107 60%,#102D05);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 2px 0 #0B2004,0 8px 14px -8px rgba(15,42,5,.8)}
.fq-hub-tabs button:focus-visible{outline:3px solid #F2A65A;outline-offset:2px}
.fq-hub-p{padding:14px 6px 0}
.fq-hub-l{margin:0 4px 10px!important;font:600 14px/1.4 Outfit,system-ui,sans-serif!important;color:#5A6B4E}
.fq-hub .fq-pop{grid-template-columns:1fr}
@media (min-width:700px){.fq-hub-tabs button{flex-direction:row;font-size:14.5px;min-height:50px}.fq-hub .fq-pop{grid-template-columns:repeat(2,1fr)}.fq-hub{padding:10px 10px 18px}}

/* ---------- tidy layout ---------- */
header a.logo img{height:30px!important}
.fq-sec{margin-top:34px}
.fq-sh{display:flex;align-items:center;gap:12px;text-align:left}
.fq-sh .tx{flex:1;min-width:0}
.fq-sec .num{width:40px;height:40px;font-size:16px;border-radius:12px}
.fq-sec h2{font-size:20px;line-height:1.2;margin:0}
.fq-sec .in{margin:3px 0 0;font-size:14px;line-height:1.45}
.fq-sec .bar{margin:12px 2px 6px;padding-top:10px;border-top:1px solid #E3ECD9}
.fq details{margin:7px 0;border-radius:16px;box-shadow:inset 0 1px 0 #fff,0 2px 0 #DCE8CF,0 6px 14px -12px rgba(15,42,5,.45)}
.fq details:hover{box-shadow:inset 0 1px 0 #fff,0 2px 0 #C6DBB0,0 10px 18px -12px rgba(15,42,5,.5)}
.fq details[open]{box-shadow:inset 0 1px 0 #fff,0 2px 0 #9BC977,0 14px 24px -16px rgba(15,42,5,.55)}
.fq details::before{height:34px}
.fq summary{align-items:center;gap:12px;padding:13px 12px 13px 14px;font-size:16px;font-weight:600;line-height:1.35}
.fq summary i{min-width:42px;margin:0;padding:5px 0;text-align:center;font-size:11.5px}
.fq summary::after{width:28px;height:28px;align-self:center}
.fq details[open] summary::after{margin:0}
.fq .ans{padding:12px 16px 14px 72px}
.fq .ans p{font-size:15.5px;line-height:1.6}
.fq-tabs{margin-top:26px}
@media (max-width:420px){.fq .ans{padding:12px 14px 14px}.fq summary{font-size:15.5px}}

/* ---------- sleek, darker, glowing 3D question cards ---------- */
.fq details{margin:8px 0;border-radius:15px;border:1px solid rgba(110,170,70,.45);
 background:linear-gradient(165deg,#F1F8E8 0%,#E2EFD3 55%,#D3E6BE 100%);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.95),inset 0 -2px 0 rgba(29,65,7,.08),0 0 0 1px rgba(255,255,255,.35),0 2px 0 #B5D296,0 10px 22px -12px rgba(46,110,20,.55),0 0 18px -6px rgba(127,191,78,.45)}
.fq details::before{height:30px;background:linear-gradient(180deg,rgba(255,255,255,.75),rgba(255,255,255,0))}
.fq details:hover{transform:translateY(-1px);border-color:rgba(110,170,70,.7);box-shadow:inset 0 1px 0 #fff,0 2px 0 #A6C985,0 14px 26px -12px rgba(46,110,20,.6),0 0 24px -4px rgba(127,191,78,.6)}
.fq details[open]{border-color:#6FB043;background:linear-gradient(180deg,#F6FBF0,#EEF6E5);
 box-shadow:inset 0 1px 0 #fff,0 2px 0 #8DBF66,0 16px 30px -14px rgba(46,110,20,.6),0 0 0 3px rgba(127,191,78,.18),0 0 28px -4px rgba(127,191,78,.55)}
.fq details[open] summary{background:linear-gradient(180deg,#DCEDCB,#CFE5B8);border-bottom:1px solid #BCD8A0;border-radius:14px 14px 0 0}
.fq summary{padding:11px 10px 11px 12px;font-size:15.5px;color:#16300A;gap:11px}
.fq summary i{min-width:40px;font-size:11.5px;padding:5px 0;background:linear-gradient(160deg,#3F8A1F,#17400A);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 2px 0 #0D2805,0 0 10px -2px rgba(76,148,37,.55)}
.fq summary::after{width:26px;height:26px;background-color:#FBFEF7;box-shadow:inset 0 1px 0 #fff,0 1px 0 #B5D296,0 2px 6px -2px rgba(15,42,5,.35)}
.fq .ans{padding:12px 16px 14px 63px}
@media (max-width:420px){.fq .ans{padding:12px 14px 14px}.fq summary{font-size:15px}}
@media (prefers-reduced-motion:reduce){.fq details:hover{transform:none}}

.fq-cw{display:inline-flex;align-items:center;gap:8px;margin:0 10px 10px 0;vertical-align:middle}
.fq-cw .cta{margin:0;white-space:nowrap;font-size:15px;padding:13px 18px}
@media (max-width:380px){.fq-cw .cta{font-size:14px;padding:12px 14px}}
.fq-wa{flex:none;display:grid;place-items:center;width:46px;height:46px;border-radius:50%;color:#fff;background:linear-gradient(160deg,#3BD16F,#1E9E4F);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 2px 0 #157A3B,0 8px 14px -8px rgba(21,122,59,.8)}
.fq-wa svg{width:24px;height:24px}
.fq-ask-n{margin:4px 0 0!important;font-size:13px!important;color:#6B4A2A}
.fq-pop a i{flex:none;min-width:48px;box-sizing:border-box;text-align:center}
@media (min-width:700px){.fq-roles{grid-template-columns:repeat(4,1fr)}.fq-hero{padding:34px 30px 28px}}
@media (max-width:420px){.fq .ans{padding-left:14px}.fq-pop{grid-template-columns:1fr}}
@media (max-width:600px){.fq .ans .tw{border:0;background:none;overflow:visible}.fq .ans table,.fq .ans tbody,.fq .ans tr,.fq .ans td{display:block;width:auto!important}
 .fq .ans thead{display:none}.fq .ans tr{background:#F6F9F1;border:1px solid #E3ECD9;border-radius:12px;padding:10px 12px;margin:0 0 8px}
 .fq .ans td{border:0!important;padding:0!important;font-size:14.5px;line-height:1.5}.fq .ans td:first-child{font-size:12.5px;letter-spacing:.01em;margin-bottom:3px}}
@media (prefers-reduced-motion:reduce){.fq details,.fq summary::after,.fq-roles button,.fq-top,.fq-toast{transition:none}html{scroll-behavior:auto}}
@media print{.fq-search,.fq-try,.fq-roles,.fq-pop,.fq-tabs,.fq-top,.fq-h,.fq .tools,.fq-sec .bar button,.fq-calc{display:none!important}.fq details{break-inside:avoid}}
'''

FAQ_JS = r'''
(function(){
 var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
 var box=$('#fq-q'),wrap=$('.fq-search'),count=$('#fq-count'),none=$('#fq-none'),secs=$$('.fq-sec'),items=$$('.fq details'),tabs=$$('.fq-tabs a'),roles=$$('.fq-roles button');
 var TOTAL=items.length,role='',timer;
 items.forEach(function(d){d._q=$('summary span',d);d._qt=d._q.textContent;d._ps=$$('.ans p,.ans td,.ans th',d).map(function(n){return [n,n.innerHTML,n.textContent];});
  d._text=(d._qt+' '+d._ps.map(function(p){return p[2];}).join(' ')).toLowerCase();});
 function escRe(s){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
 function escH(s){return s.replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
 function mark(text,words){var out=escH(text);if(!words.length)return out;
  return out.replace(new RegExp('('+words.map(function(w){return escRe(escH(w));}).join('|')+')','gi'),'<mark>$1</mark>');}
 function apply(){var q=box.value.trim().toLowerCase(),words=q.split(/\s+/).filter(function(w){return w.length>1;}),shown=0,allowed=null;
  wrap.classList.toggle('has',!!box.value);
  if(role&&!words.length){allowed=(($('.fq-roles button[data-r="'+role+'"]')||{}).dataset||{}).t;allowed=allowed?allowed.split(','):null;}
  secs.forEach(function(s){var n=0;
   if(allowed&&allowed.indexOf(s.dataset.n)<0){s.hidden=true;return;}
   $$('details',s).forEach(function(d){var ok=!words.length||words.every(function(w){return d._text.indexOf(w)>=0;});d.hidden=!ok;
    if(ok){n++;shown++;}
    d._q.innerHTML=mark(d._qt,ok?words:[]);
    d._ps.forEach(function(p){if(p[0].children.length&&!words.length){p[0].innerHTML=p[1];}else if(!p[0].querySelector('a,strong')){p[0].innerHTML=mark(p[2],ok?words:[]);}});});
   s.hidden=!n;$('.bar span',s).textContent=words.length?(n+' of '+s.dataset.c+' match'):(s.dataset.c+' questions');});
  tabs.forEach(function(a){var s=document.getElementById(a.getAttribute('href').slice(1));a.hidden=!s||s.hidden;});
  if(words.length){count.textContent=shown?(shown+(shown===1?' answer':' answers')+' for “'+box.value.trim()+'”'):'';
   if(shown&&shown<=6)items.forEach(function(d){if(!d.hidden)d.open=true;});}
  else count.textContent=allowed?(shown+' answers for you. Search looks through all '+TOTAL+'.'):(TOTAL+' answers in '+secs.length+' topics. Press / to search.');
  none.style.display=shown?'none':'block';if(!shown)$('#fq-none-q').textContent=box.value.trim();}
 box.addEventListener('input',function(){clearTimeout(timer);timer=setTimeout(apply,90);});
 $('.fq-search button').addEventListener('click',function(){box.value='';apply();box.focus();});
 $$('.fq-try button').forEach(function(b){b.addEventListener('click',function(){box.value=b.textContent;apply();$('.fq').scrollIntoView({behavior:'smooth',block:'start'});});});
 roles.forEach(function(b){b.addEventListener('click',function(){role=(role===b.dataset.r)?'':b.dataset.r;roles.forEach(function(x){x.setAttribute('aria-pressed',x.dataset.r===role?'true':'false');});
  box.value='';apply();try{localStorage.setItem('tfk-faq-role',role);}catch(e){}});});
 document.addEventListener('keydown',function(e){if(e.key==='/'&&document.activeElement!==box&&!/input|textarea/i.test(document.activeElement.tagName)){e.preventDefault();box.focus();}
  if(e.key==='Escape'&&document.activeElement===box){box.value='';apply();}});
 /* the three tabs at the top */
 var hts=$$('.fq-hub-tabs [role=tab]');function hub(t,focus){hts.forEach(function(b){var on=b===t;b.setAttribute('aria-selected',on?'true':'false');b.tabIndex=on?0:-1;document.getElementById(b.getAttribute('aria-controls')).hidden=!on;});if(focus)t.focus();}
 hts.forEach(function(b,i){b.addEventListener('click',function(){hub(b);});b.addEventListener('keydown',function(e){var n=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(n){e.preventDefault();hub(hts[(i+n+hts.length)%hts.length],true);}});});
 /* open all / close all in a topic */
 $$('.fq-sec .bar button').forEach(function(b){b.addEventListener('click',function(){var ds=$$('details',b.closest('.fq-sec')).filter(function(d){return !d.hidden;}),open=ds.some(function(d){return !d.open;});
  ds.forEach(function(d){d.open=open;});b.textContent=open?'Close all':'Open all';});});
 /* copy a link to one answer */
 var toast=$('#fq-toast'),tt;function say(m){toast.textContent=m;toast.classList.add('on');clearTimeout(tt);tt=setTimeout(function(){toast.classList.remove('on');},1800);}
 $$('.fq .tools button').forEach(function(b){b.addEventListener('click',function(){var u=location.origin+location.pathname+'#'+b.closest('details').id;
  if(navigator.share&&/Android|iPhone|iPad/i.test(navigator.userAgent)){navigator.share({title:b.closest('details')._qt,url:u}).catch(function(){});return;}
  (navigator.clipboard?navigator.clipboard.writeText(u):Promise.reject()).then(function(){say('Link copied');},function(){prompt('Copy this link',u);});});});
 /* a link to one answer (or a popular question) opens it */
 function go(id,smooth){var d=document.getElementById(id);if(!d)return;if(d.tagName==='DETAILS'){if(d.hidden||d.closest('.fq-sec').hidden){box.value='';role='';roles.forEach(function(x){x.setAttribute('aria-pressed','false');});apply();}
   d.open=true;}d.scrollIntoView({behavior:smooth?'smooth':'auto',block:'start'});}
 $$('.fq-pop a').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var id=a.getAttribute('href').slice(1);history.replaceState(null,'','#'+id);go(id,true);});});
 window.addEventListener('hashchange',function(){go(location.hash.slice(1),true);});
 /* the topic you are reading is lit in the bar */
 if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){tabs.forEach(function(a){var on=a.getAttribute('href')==='#'+e.target.id;a.classList.toggle('on',on);
   if(on&&a.parentNode.scrollTo)a.parentNode.scrollTo({left:a.offsetLeft-60,behavior:'smooth'});});}});},{rootMargin:'-20% 0px -70% 0px'});secs.forEach(function(s){io.observe(s);});}
 var top=$('#fq-top');window.addEventListener('scroll',function(){top.classList.toggle('on',window.scrollY>900);},{passive:true});top.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});
 /* units slider: the stated target, worked out for a number of units */
 var r=$('#fq-u');if(r){var f=function(n){return '₦'+Math.round(n).toLocaleString('en-NG');},up=function(){var u=+r.value;$('#fq-un').textContent=u+(u===1?' unit':' units')+' · '+f(u*1e6);
   $('#fq-uq').textContent=f(u*1e6*0.0833);$('#fq-uy').textContent=f(u*1e6*0.3333);};r.addEventListener('input',up);up();}
 try{var saved=localStorage.getItem('tfk-faq-role');if(saved&&!location.hash){var sb=$('.fq-roles button[data-r="'+saved+'"]');if(sb){role=saved;sb.setAttribute('aria-pressed','true');}}}catch(e){}
 apply();if(location.hash)setTimeout(function(){go(location.hash.slice(1),false);},60);
})();
'''

FAQ_CALC = ('<div class="fq-calc"><label for="fq-u"><span>Try it with your number of units</span><span id="fq-un">1 unit</span></label>'
            '<input id="fq-u" type="range" min="1" max="50" value="1" aria-describedby="fq-un-note">'
            '<div class="o"><div><b id="fq-uq">₦83,300</b><span>projected every 90 days</span></div><div><b id="fq-uy">₦333,300</b><span>projected a year</span></div></div>'
            '<small id="fq-un-note">The 8.33% projection worked out for you. A projection, not a promise: payouts come from realised profit, a slow quarter may pay less, and terms and conditions apply. The ₦50,000 yearly membership fee is separate.</small></div>')

def faq_item(x):
    body = f'<p>{esc(x["a"])}</p>' if x['a'] else ''
    if x.get('list'):
        tg = x['list']['type']
        body += f'<{tg} class="fl">' + ''.join(f'<li>{esc(i)}</li>' for i in x['list']['items']) + f'</{tg}>'
    if x.get('table'):
        t = x['table']
        body += ('<div class="tw"><table><thead><tr>' + ''.join(f'<th>{esc(h)}</th>' for h in t['head']) + '</tr></thead><tbody>' +
                 ''.join('<tr>' + ''.join(f'<td>{esc(c)}</td>' for c in r) + '</tr>' for r in t['rows']) + '</tbody></table></div>')
    if x.get('after'): body += f'<p>{esc(x["after"])}</p>'
    if x['id'] == FAQ_CALC_ON: body += FAQ_CALC
    return (f'<details id="{faq_qid(x["id"])}"><summary><i>{x["id"]}</i><span>{esc(x["q"])}</span></summary>'
            f'<div class="ans">{body}<div class="tools"><button type="button">Share this answer</button></div></div></details>')

def faq_page_html():
    url = SITE + '/faq/'
    title = 'FOODCORE and Tafiki: frequently asked questions | Tafiki'
    desc = (f'{FAQ_COUNT} plain answers for shoppers, bulk buyers and members: FOODCORE Mart Units, cooperative membership, payouts, protection, '
            'risks, registration, payments, legality and how to verify FOODCORE yourself.')
    byid = {x['id']: x for s in FAQ_FULL for x in s['qs']}
    ld = [ORG, PRODUCT,
          {'@type': 'FAQPage', 'url': url, 'mainEntity': [{'@type': 'Question', 'name': x['q'], 'acceptedAnswer': {'@type': 'Answer', 'text': faq_plain(x)}} for s in FAQ_FULL for x in s['qs']]},
          {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Tafiki', 'item': SITE + '/'}, {'@type': 'ListItem', 'position': 2, 'name': 'FAQ', 'item': url}]}]
    roles = ''.join(f'<button type="button" data-r="{k}" data-t="{",".join(str(n) for n in ts)}" aria-pressed="false"><b>{esc(t)}</b><span>{esc(d)}</span></button>' for k, t, d, ts in FAQ_ROLES)
    legal_ids = FAQ_LEGAL or [x['id'] for sec in FAQ_FULL if sec['n'] == 10 for x in sec['qs']]
    legal = ''.join(f'<a href="#{faq_qid(i)}"><i>{i}</i>{esc(byid[i]["q"])}</a>' for i in legal_ids)
    pop = ''.join(f'<a href="#{faq_qid(i)}"><i>{i}</i>{esc(byid[i]["q"])}</a>' for i in FAQ_POPULAR)
    tabs = ''.join(f'<a href="#t{s["n"]}">{esc(FAQ_SHORT[s["n"]])}<small>{len(s["qs"])}</small></a>' for s in FAQ_FULL)
    secs = ''.join(
        f'<section class="fq-sec" id="t{s["n"]}" data-n="{s["n"]}" data-c="{len(s["qs"])}"><div class="fq-sh"><div class="num">{s["n"]}</div><div class="tx"><h2>{esc(s["title"])}</h2><p class="in">{esc(s["intro"])}</p></div></div>'
        f'<div class="bar"><span>{len(s["qs"])} questions</span><button type="button">Open all</button></div>' + ''.join(faq_item(x) for x in s['qs']) + '</section>' for s in FAQ_FULL)
    return f'''<!DOCTYPE html>
<html lang="en-NG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">
<link rel="canonical" href="{url}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="48x48" href="/img/app/favicon-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/img/app/favicon-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/img/app/favicon-192.png"><link rel="apple-touch-icon" href="/img/app/favicon-apple-180.png">
<meta property="og:type" content="article"><meta property="og:site_name" content="Tafiki">
<meta property="og:title" content="{esc(title)}"><meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{OG}"><meta property="og:locale" content="en_NG">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{esc(title)}"><meta name="twitter:description" content="{esc(desc)}"><meta name="twitter:image" content="{OG}">
<meta name="geo.region" content="NG">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">{json.dumps({'@context': 'https://schema.org', '@graph': ld}, ensure_ascii=False)}</script>
<style>{CSS}{FAQ_CSS}</style>
</head>
<body>
<header><a class="logo" href="/" aria-label="Tafiki home"><img src="/img/tafiki-logo.png" alt="Tafiki" width="140" height="40"></a><nav><a href="/#invest">Open marts</a><a href="/#how">How it works</a><a href="/faq/">FAQ</a></nav></header>
<main>
<section class="fq-hero"><h1>Ask FOODCORE anything</h1>
<p>The complete guide for shoppers, buyers and members. Type a word, pick who you are, or jump to a topic.</p>
<div class="fq-search" role="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
<input id="fq-q" type="search" inputmode="search" autocomplete="off" placeholder="Search {FAQ_COUNT} answers" aria-label="Search the questions"><button type="button" aria-label="Clear the search">✕</button></div>
<p class="fq-count" id="fq-count" aria-live="polite">{FAQ_COUNT} answers in {len(FAQ_FULL)} topics.</p>
<div class="fq-try" aria-label="Searches to try"><button type="button">payout</button><button type="button">membership fee</button><button type="button">escrow</button><button type="button">NIN</button><button type="button">trustee</button><button type="button">bulk</button><button type="button">referral</button></div>
</section>
<section class="fq-hub" aria-label="Find your answer">
<div class="fq-hub-tabs" role="tablist" aria-label="Find your answer"><button type="button" role="tab" id="hub-t1" aria-controls="hub-p1" aria-selected="true"><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' aria-hidden='true'><circle cx='12' cy='8' r='4'/><path d='M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'/></svg><span>Which are you?</span></button><button type="button" role="tab" id="hub-t2" aria-controls="hub-p2" aria-selected="false" tabindex="-1"><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' aria-hidden='true'><path d='M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z'/></svg><span>Asked first</span></button><button type="button" role="tab" id="hub-t3" aria-controls="hub-p3" aria-selected="false" tabindex="-1"><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z'/><path d='M8.5 12l2.4 2.4 4.6-4.8'/></svg><span>Legal and licences</span></button></div>
<div class="fq-hub-p" role="tabpanel" id="hub-p1" aria-labelledby="hub-t1"><p class="fq-hub-l" id="fq-roles-h">Pick one to see the answers that matter to you.</p><div class="fq-roles" role="group" aria-labelledby="fq-roles-h">{roles}</div></div>
<div class="fq-hub-p" role="tabpanel" id="hub-p2" aria-labelledby="hub-t2" hidden><p class="fq-hub-l">The questions people ask first.</p><div class="fq-pop">{pop}</div></div>
<div class="fq-hub-p" role="tabpanel" id="hub-p3" aria-labelledby="hub-t3" hidden><p class="fq-hub-l">Registration, regulators and how to check us yourself.</p><div class="fq-pop fq-legal">{legal}</div></div>
</section>
<nav class="fq-tabs" aria-label="Topics">{tabs}</nav>
<div class="fq">
{secs}
<div class="fq-none" id="fq-none"><b>No answer matches “<span id="fq-none-q"></span>”</b><p>Try a shorter word, or ask us directly and we will answer you.</p>
<p><span class="fq-cw"><a class="cta" href="tel:+2348147745595">Call/WhatsApp +234 814 774 5595</a><a class="fq-wa" href="https://wa.me/2348147745595" aria-label="WhatsApp +234 814 774 5595"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg></a></span><a class="cta ghost" href="/?chat=1">Chat with Ewaife, our AI assistant</a></p></div>
</div>
<section class="fq-ask"><h2>Still have a question?</h2><p>Tell us whether it is about shopping, bulk orders, membership or units, and a person will answer you.</p>
<span class="fq-cw"><a class="cta" href="tel:+2348147745595">Call/WhatsApp +234 814 774 5595</a><a class="fq-wa" href="https://wa.me/2348147745595" aria-label="WhatsApp +234 814 774 5595"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg></a></span><span class="fq-cw"><a class="cta ghost" href="tel:+2348157771019">Call/WhatsApp +234 815 777 1019</a><a class="fq-wa" href="https://wa.me/2348157771019" aria-label="WhatsApp +234 815 777 1019"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg></a></span><a class="cta ghost" href="/?chat=1">Chat with Ewaife, our AI assistant</a><p class="fq-ask-n">Ewaife answers members straight away. If you are not signed in, you will be asked to sign in first.</p></section>
<p><a class="cta" href="/#invest">See open marts</a><a class="cta ghost" href="/#protection">How your money is protected</a></p>
<p class="note">Last updated {TODAY}. The bye-laws of FOODCORE Cooperative Limited, the Terms and Conditions and your unit agreement govern your membership and units. If this page and those documents differ, those documents apply. This page is not legal, tax or financial advice. {esc(DISCLAIMER)}</p>
</main>
<footer><nav><a href="/">Home</a>{''.join(f'<a href="/{p["slug"]}/">{esc(p["nav"])}</a>' for p in PAGES)}<a href="/faq/">FAQ</a></nav>
<p>Tafiki · info@tafiki.com · tafiki.com</p></footer>
<button type="button" class="fq-top" id="fq-top" aria-label="Back to the top">↑</button><div class="fq-toast" id="fq-toast" role="status"></div>
<script>{FAQ_JS}</script>
</body>
</html>
'''
