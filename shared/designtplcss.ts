// CSS của các mẫu điền sẵn (slide, poster, tài liệu), artkit.ts ghép vào bộ CSS của khung sản phẩm. Để
// riêng khỏi mã dựng mẫu: trang chủ chỉ cần mã dựng, còn CSS này chỉ tải khi mở một sản phẩm.
import { POSTER_SIZES } from "./designtemplates";
import { u } from "./tplkit";

export const SLIDE_TPL_CSS = `.sx-tpl-list{margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:${u(10)}}
.sx-tpl-lead{font-size:${u(26)};line-height:1.4;max-width:${u(900)}}
.sx-tpl-cover{justify-content:flex-end;position:relative;isolation:isolate}.sx-tpl-cover .sx-display{max-width:${u(1040)}}
.sx-tpl-cover-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.16;z-index:-1}
.sx-tpl-foot{display:flex;flex-wrap:wrap;gap:${u(32)};font-size:${u(16)};line-height:1.4;color:var(--sx-muted);border-top:${u(1)} solid var(--sx-line);padding-top:${u(16)}}
.sx-tpl-fact{align-items:center;justify-content:center;text-align:center;gap:${u(20)}}
.sx-tpl-fact-num{font-size:${u(168)};line-height:1.1;letter-spacing:-.035em}.sx-tpl-src{position:absolute;bottom:${u(40)};left:0;right:0}.sx-tpl-fact{position:relative}
.sx-tpl-quote{justify-content:center;padding-inline:${u(128)};gap:${u(32)}}
.sx-tpl-qmark{font-family:var(--sx-head);font-size:${u(160)};line-height:.7;height:${u(72)};color:var(--sx-vivid);font-weight:800}
.sx-tpl-qtext{margin:0;font-family:var(--sx-head);font-size:${u(44)};font-weight:600;line-height:var(--sx-lh,1.25);letter-spacing:-.015em;text-wrap:balance}
.sx-tpl-section{background:var(--sx-ink);color:var(--sx-bg);justify-content:center;gap:${u(20)}}
.sx-tpl-section .sx-kicker{color:color-mix(in oklab,var(--sx-bg) 78%,var(--sx-ink))}
.sx-tpl-secnum{margin:0;font-family:var(--sx-mono);font-size:${u(20)};font-weight:600;letter-spacing:.1em;color:color-mix(in oklab,var(--sx-bg) 70%,var(--sx-ink))}
.sx-tpl-cols-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:${u(64)};min-height:0}
.sx-tpl-col{min-height:0;overflow:hidden}.sx-tpl-col+.sx-tpl-col{border-left:${u(1)} solid var(--sx-line);padding-left:${u(64)};margin-left:${u(-32)}}
.sx-tpl-imgr{padding:0;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:0}
.sx-tpl-imgr-text{padding:${u(56)} ${u(48)} ${u(56)} ${u(64)};display:flex;flex-direction:column;justify-content:center;gap:${u(24)};min-height:0;overflow:hidden}
.sx-tpl-imgr-fig{margin:0;position:relative;min-height:0;overflow:hidden;background-color:var(--sx-raised)}
.sx-tpl-imgr-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.sx-tpl-imgr-fig figcaption{position:absolute;left:${u(24)};bottom:${u(20)};right:${u(24)};padding:${u(6)} ${u(10)};background:var(--sx-surface);width:fit-content;border-radius:${u("var(--sx-ri)")}}
.sx-tpl-depth{padding:0;position:relative;isolation:isolate;justify-content:flex-end;background-color:#0B0B10;color:#F8FAFC}
.sx-tpl-depth-plain{background-image:radial-gradient(at 20% 20%,color-mix(in oklab,var(--sx-vivid) 45%,transparent) 0,transparent 55%),radial-gradient(at 80% 75%,color-mix(in oklab,var(--sx-vivid2) 35%,transparent) 0,transparent 55%)}
.sx-tpl-depth-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(.55) saturate(1.05);z-index:1}
.sx-tpl-depth-giant{position:absolute;left:0;right:0;top:50%;transform:translateY(-62%);margin:0;text-align:center;white-space:nowrap;font-family:var(--sx-head);font-weight:800;font-size:${u(176)};line-height:1.15;letter-spacing:-.03em;text-transform:uppercase;color:#F8FAFC;z-index:2}
.sx-tpl-depth-veil{position:absolute;left:0;right:0;bottom:0;height:46%;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.62));z-index:3}
.sx-tpl-depth-cut{position:absolute;left:50%;bottom:0;transform:translateX(-50%);height:90%;width:auto;max-width:72%;object-fit:contain;z-index:4;filter:drop-shadow(0 ${u(25)} ${u(35)} rgba(0,0,0,.65))}
.sx-tpl-depth-copy{position:relative;z-index:5;padding:0 ${u(64)} ${u(56)};max-width:${u(820)}}
.sx-tpl-depth.has-cut{justify-content:flex-start}.sx-tpl-depth.has-cut .sx-tpl-depth-copy{padding:${u(56)} ${u(64)} 0;max-width:${u(560)}}.sx-tpl-depth.has-cut .sx-tpl-depth-veil{top:0;bottom:auto;height:40%;background:linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,0))}
.sx-tpl-depth .sx-eyebrow{color:#F8FAFC;opacity:.86}.sx-tpl-depth-sub{margin:0;font-size:${u(26)};line-height:1.4;color:#E2E8F0;text-wrap:pretty}
.sx-tpl-herocard{background:var(--sx-surface);background:color-mix(in oklab,var(--sx-vivid) 9%,var(--sx-surface));justify-content:space-between;gap:${u(12)}}
.sx-tpl-hero-num{font-size:${u(112)};line-height:1.1}.sx-tpl-side{justify-content:center;gap:${u(10)}}
${Object.entries(POSTER_SIZES).filter(([k]) => k !== "poster").map(([k, [w, h]]) => `.sx-poster[data-sx-size=${k}]{--sx-u:min(calc(100vw/${w}),calc(100vh/${h}));width:min(100%,${u(w)});aspect-ratio:${w}/${h}}`).join("")}
.sx-tpl-poster{justify-content:space-between;padding:${u(64)};isolation:isolate;color:var(--sx-ink)}
.sx-tpl-poster-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.32;z-index:-2}
.sx-tpl-poster-grid{position:absolute;inset:0;z-index:-1;background-image:linear-gradient(color-mix(in oklab,var(--sx-ink) 7%,transparent) ${u(1)},transparent ${u(1)}),linear-gradient(90deg,color-mix(in oklab,var(--sx-ink) 7%,transparent) ${u(1)},transparent ${u(1)});background-size:${u(56)} ${u(56)};-webkit-mask-image:radial-gradient(ellipse at 60% 35%,#000 20%,transparent 72%);mask-image:radial-gradient(ellipse at 60% 35%,#000 20%,transparent 72%)}
.sx-tpl-poster-top{display:flex;align-items:center;justify-content:space-between;gap:${u(24)}}
.sx-tpl-tag{padding:${u(8)} ${u(18)};border-radius:999px;font-size:${u(18)};font-weight:700;letter-spacing:.08em;text-transform:uppercase;line-height:1.3;color:var(--sx-accent);background:var(--sx-raised);background:color-mix(in oklab,var(--sx-vivid) 15%,transparent);border:${u(1)} solid color-mix(in oklab,var(--sx-vivid) 40%,transparent)}
.sx-tpl-poster-by{font-size:${u(20)};color:var(--sx-muted)}
.sx-tpl-poster-main{display:flex;justify-content:space-between;align-items:flex-end;gap:${u(40)}}
.sx-tpl-poster-title{margin:0;max-width:${u(700)};font-family:var(--sx-head);font-size:${u(60)};font-weight:800;line-height:var(--sx-lh,1.15);letter-spacing:-.03em;text-wrap:balance}
.sx-tpl-poster-kpi{display:flex;flex-direction:column;gap:${u(4)};flex:none;padding:${u(28)} ${u(36)};border-radius:${u(24)};background:color-mix(in oklab,var(--sx-surface) 70%,transparent);border:${u(1)} solid var(--sx-line)}
.sx-tpl-poster-v{font-family:var(--sx-head);font-size:${u(56)};font-weight:800;line-height:1.1;letter-spacing:-.04em;color:var(--sx-accent)}.sx-tpl-poster-v.sx-up{color:var(--sx-pos)}
.sx-tpl-poster-l{font-size:${u(18)};color:var(--sx-muted)}
.sx-poster:not([data-sx-size=og]) .sx-tpl-poster-main{flex-direction:column;align-items:flex-start;gap:${u(48)}}.sx-poster:not([data-sx-size=og]) .sx-tpl-poster-title{font-size:${u(88)};max-width:none}
.sx-poster:not([data-sx-size=og]) .sx-tpl-tag{font-size:${u(24)}}.sx-poster:not([data-sx-size=og]) .sx-tpl-poster-by{font-size:${u(26)}}.sx-poster:not([data-sx-size=og]) .sx-tpl-poster-v{font-size:${u(96)}}.sx-poster:not([data-sx-size=og]) .sx-tpl-poster-l{font-size:${u(26)}}
.sx-poster[data-sx-size=story] .sx-tpl-poster-title{font-size:${u(104)}}
.sx-tpl-insight{justify-content:center;gap:${u(12)}}
.sx-tpl-side-num{margin:0;font-family:var(--sx-head);font-size:${u(44)};font-weight:800;line-height:1.15;letter-spacing:-.02em}`;

export const DOC_TPL_CSS = `.sx-doc{display:flex;flex-direction:column;gap:${u(32)};padding:${u(24)} 0}
.sx-doc .sx-page{background-color:var(--sx-surface);box-shadow:0 1px 3px rgba(15,23,42,.08);border-radius:${u("var(--sx-ri)")}}
.sx-doc-cover{min-height:${u(1000)};justify-content:flex-end;position:relative;overflow:hidden;padding:${u(72)} ${u(64)}!important;gap:${u(20)}!important}
.sx-doc-band{position:absolute;left:0;right:0;top:0;height:${u(12)};background:var(--sx-vivid)}
.sx-doc-title{max-width:${u(640)}}.sx-doc-sub{font-size:${u(21)};max-width:${u(600)}}
.sx-doc-meta{display:flex;flex-wrap:wrap;gap:${u(24)};padding-top:${u(16)};border-top:${u(1)} solid var(--sx-line);font-size:${u(14)};color:var(--sx-muted)}
.sx-doc-body{gap:${u(28)}!important}.sx-doc-toc ol{margin:${u(12)} 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:${u(8)}}
.sx-doc-toc a{color:inherit;text-decoration:none;display:flex;gap:${u(8)};padding-bottom:${u(6)};border-bottom:${u(1)} dotted var(--sx-line)}
.sx-doc-sec{display:flex;flex-direction:column;gap:${u(14)}}.sx-doc-h{display:flex;gap:${u(12)};align-items:baseline;font-size:${u(25)}}
.sx-doc-n{color:var(--sx-accent);font-family:var(--sx-mono);font-size:${u(16)};font-weight:600}
.sx-doc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(${u(150)},1fr));gap:${u(12)}}.sx-doc-kpis .sx-card{padding:${u(14)} ${u(16)};gap:${u(2)}}
.sx-doc-kpi{margin:0;font-family:var(--sx-head);font-size:${u(28)};font-weight:800;line-height:1.2;letter-spacing:-.02em}
.sx-doc-fig{margin:0;display:flex;flex-direction:column;gap:${u(8)}}
.sx-doc-pull{margin:${u(8)} 0;padding:${u(8)} 0 ${u(8)} ${u(24)};border-left:${u(3)} solid var(--sx-vivid);font-family:var(--sx-head);font-size:${u(24)};line-height:var(--sx-lh,1.3);font-style:italic;text-wrap:balance}
.sx-doc-src ol{margin:0;padding-left:1.4em}
.sx-doc-proposal .sx-doc-cover{min-height:${u(1060)}}.sx-doc-proposal .sx-doc-title{font-size:${u(64)};max-width:${u(620)}}
.sx-doc-chapter{display:flex;flex-direction:column;gap:${u(14)};padding-top:${u(8)}}.sx-doc-chapter+.sx-doc-chapter{border-top:${u(1)} solid var(--sx-line);padding-top:${u(28)}}
.sx-doc-chno{margin:0;font-family:var(--sx-head);font-size:${u(56)};font-weight:700;line-height:1;color:var(--sx-accent)}
.sx-doc-close{padding:${u(24)};background:var(--sx-raised);border-radius:${u("var(--sx-ri)")};display:flex;flex-direction:column;gap:${u(8)}}
.sx-doc-paper .sx-page{gap:${u(20)}}.sx-doc-paper-head{text-align:center;display:flex;flex-direction:column;gap:${u(14)}}.sx-doc-paper-head .sx-title{font-size:${u(25)}}
.sx-doc-authors{display:flex;flex-wrap:wrap;justify-content:center;gap:${u(12)} ${u(32)};margin:0;font-size:${u(14)};line-height:1.4}
.sx-doc-cols{columns:2;column-gap:${u(24)};font-size:${u(13.5)};line-height:1.5;text-align:justify;hyphens:auto}.sx-doc-cols .sx-text{font-size:${u(13.5)};margin:0 0 ${u(8)}}
.sx-doc-cols .sx-doc-fig,.sx-doc-cols .sx-callout,.sx-doc-cols .sx-doc-kpis{break-inside:avoid;margin:${u(8)} 0}.sx-doc-cols .sx-tpl-list{gap:${u(4)};margin:0 0 ${u(8)}}
.sx-doc-abs{margin:0 0 ${u(10)};font-size:${u(13)};font-weight:500}.sx-doc-ph{margin:${u(14)} 0 ${u(6)};text-align:center;font-family:var(--sx-body);font-size:${u(13)};font-weight:600;letter-spacing:.06em;text-transform:uppercase;break-after:avoid}
.sx-doc-psh{margin:${u(8)} 0 ${u(4)};font-size:${u(13.5)};font-weight:500;break-after:avoid}.sx-doc-refs{margin:0;padding-left:1.6em;font-size:${u(12)};line-height:1.45}
.sx-doc-inv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:${u(24)}}.sx-doc-invoice .sx-display{font-size:${u(48)}}
.sx-doc-inv-info{margin:0;display:grid;gap:${u(4)};text-align:right;font-size:${u(14)}}.sx-doc-inv-info div{display:flex;gap:${u(8)};justify-content:flex-end}.sx-doc-inv-info dt{color:var(--sx-muted)}.sx-doc-inv-info dd{margin:0;font-weight:600}
.sx-doc-parties{display:grid;grid-template-columns:1fr 1fr;gap:${u(24)}}.sx-doc-party{font-style:normal;display:flex;flex-direction:column;gap:${u(2)};font-size:${u(14)};line-height:1.5}.sx-doc-party+.sx-doc-party{text-align:right}
.sx-doc-items td{vertical-align:top}.sx-doc-inv-foot{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,${u(300)});gap:${u(32)};align-items:start}
.sx-doc-pay{display:flex;flex-direction:column;gap:${u(4)}}.sx-doc-pay .sx-small span{color:var(--sx-muted)}.sx-doc-notes{margin-top:${u(12)}}
.sx-doc-sum td{border-bottom:0;padding:${u(4)} 0}.sx-doc-grand td{font-size:${u(18)};padding-top:${u(10)};color:var(--sx-accent)}
.sx-doc-thanks{margin:0;font-family:var(--sx-head);font-size:${u(21)};font-style:italic;color:var(--sx-accent)}
@media (max-width:640px){.sx-doc-cols{columns:1}.sx-doc-parties,.sx-doc-inv-foot{grid-template-columns:1fr}.sx-doc-party+.sx-doc-party{text-align:left}.sx-doc-inv-head{flex-direction:column}.sx-doc-inv-info{text-align:left}.sx-doc-inv-info div{justify-content:flex-start}.sx-doc-cover{min-height:${u(560)}}}
@page sx-cover{size:A4;margin:0}
@media print{.sx-doc{padding:0;gap:0}.sx-doc .sx-page{box-shadow:none;border-radius:0;background-color:transparent}.sx-doc .sx-doc-cover{page:sx-cover;min-height:100vh;break-after:page;padding:28mm 22mm!important}.sx-doc-proposal .sx-doc-cover{min-height:100vh}.sx-doc .sx-doc-toc{break-after:page}.sx-doc .sx-doc-cols{font-size:9.5pt}.sx-doc .sx-doc-cols .sx-text{font-size:9.5pt}}`;
