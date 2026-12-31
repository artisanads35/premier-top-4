"use strict";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();
const fr = (n, d = 1) => Number(n).toLocaleString("fr-FR", {minimumFractionDigits: d, maximumFractionDigits: d});
const day = t => new Date(t * 1000).toLocaleDateString("fr-FR", {day: "numeric", month: "long"});
const pct = n => fr(n) + " %";
let HEROES = [], ARTS = {}, TRAIN = null, AUGS = {}, LEARN = null, G, COMPS, PATCH, S = {}, STATUS = {}, by = {}, INDEX = [];
const RARE = 100; // en dessous, une compo est marquée « peu de parties »
const TIERS = ["S+", "S", "A", "B", "C"];
const tierOf = s => { const t = [58, 54, 51, 48].findIndex(x => s.top4 >= x); return TIERS[Math.max(t < 0 ? 4 : t, s.games < RARE ? 2 : 0)]; };
const MIN = 50; // en dessous, l'échantillon est signalé comme fragile

const ROLES = {
  APTank: "Tank magique", ADTank: "Tank physique", ADCarry: "Tireur physique", APCarry: "Tireur magique",
  ADCaster: "Lanceur de sorts physique", APCaster: "Mage", ADFighter: "Combattant physique", APFighter: "Combattant magique",
  ADReaper: "Assassin physique", APReaper: "Assassin magique", ADSpecialist: "Spécialiste physique", APSpecialist: "Spécialiste magique", HSpecialist: "Spécialiste hybride"};
const isTank = c => c.role.endsWith("Tank");
const isRanged = c => c.stats.range > 2;
// Suggestion de secours : dépend du type de dégâts ET de la distance, pas seulement du rôle.
function defaults(c) {
  const ap = c.role.startsWith("AP"), r = c.role;
  const ids = isTank(c) ? ["GargoyleStoneplate", "SpiritVisage", "WarmogsArmor"]
    : isRanged(c) ? (r === "APCarry" ? ["GuinsoosRageblade", "JeweledGauntlet", "StrikersFlail"] : ap ? ["SpearOfShojin", "JeweledGauntlet", "RabadonsDeathcap"]
      : r === "ADCaster" ? ["InfinityEdge", "LastWhisper", "SpearOfShojin"] : ["InfinityEdge", "LastWhisper", "Deathblade"])
    : ap ? ["HandOfJustice", "JeweledGauntlet", "HextechGunblade"] : ["Bloodthirster", "TitansResolve", "SteraksGage"];
  return ids.map(i => "DA_" + i).filter(i => by.objet[i]);
}
function bestItems(c) {
  const st = S.champions && S.champions[c.id], it = st && st.items || [];
  if (it.length && st.ranked) return [it.map(i => i.id), "Classés par placement moyen dans les parties analysées."];
  const k = COMPS.comps.map(x => x.items[c.id]).find(Boolean);
  if (k) return [k, "Objets de sa compo méta."];
  if (it.length >= 3 && it[0].games >= 10) return [it.map(i => i.id), "Les plus équipés dans les parties analysées, sans assez de données pour les classer."];
  return [defaults(c), `Suggestion pour un ${(ROLES[c.role] || "champion").toLowerCase()} ${isRanged(c) ? "à distance" : "au contact"}, non issue de statistiques.`];
}

const PATHS = {champion: "champions", trait: "traits", objet: "objets", augment: "augments", compo: "compos", lecon: "apprendre", mot: "apprendre"};
const LABEL = {champion: "Champion", trait: "Trait", objet: "Objet", augment: "Augment", compo: "Compo", lecon: "Chapitre", mot: "Lexique"};
const link = (t, id) => `#/${PATHS[t]}/${encodeURIComponent(id)}`;
const img = (o, cls = "") => o ? `<img class="ico ${cls} ${o.cost ? "c" + o.cost : ""} ${TIER[o.tier] ? "tint t-" + o.tier : ""}" src="${esc(o.icon)}" alt="" loading="lazy">` : "";
const art = (o, cls = "", lazy = true) => o ? `<img class="art ${cls} ${TIER[o.tier] ? "tint t-" + o.tier : ""}" src="${esc(o.icon)}" alt="" ${lazy ? 'loading="lazy"' : ""}>` : "";
// Bandeau d'ouverture d'une fiche : illustration du champion, ou icône pour le reste.
const banner = (o, inner, big = true) => `<section class="bleed banner ${o.cost ? "k" + o.cost : ""} ${big ? "" : "plain"}">${big ? art(o, "back", false) : ""}<div class="wrap"><div class="say">${inner}</div><div class="front">${art(o, "", false)}</div></div></section>`;
const gauge = v => `<svg class="gauge" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="t" width="100" height="6"/><rect class="v" width="${Math.max(0, Math.min(100, v))}" height="6"/><rect class="m" x="49.6" width=".8" height="6"/></svg>`;
const chip = (t, id) => by[t][id] ? `<a class="chip" href="${link(t, id)}">${img(by[t][id], "s")}${esc(by[t][id].name)}</a>` : "";
const list = (a, cls = "") => `<ul class="${cls}">${a.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
const TIER = {Silver: "Argent", Gold: "Or", Prismatic: "Prismatique"};

function sub(t, o) {
  if (t === "champion") return `${o.cost} PO, ${o.traits.map(x => by.trait[x].name).join(", ")}`;
  if (t === "objet") return o.kind[0].toUpperCase() + o.kind.slice(1);
  if (t === "augment") return TIER[o.tier] || "Augment";
  if (t === "compo") return `Tier ${o.tier}, ${o.style}`;
  const n = o.steps.map(s => s.n).filter((x, i, a) => a.indexOf(x) === i);
  return n.length > 1 || n[0] > 1 ? "Paliers " + n.join(", ") : "Trait unique";
}

/* ---------- Statistiques : Riot d'abord, sinon relevé cité ---------- */
function compStats(c) {
  const r = S.comps && S.comps[c.id];
  if (r && (c.auto || r.games >= MIN)) return {...r, src: "riot"};
  return {avg: c.stats[0], top4: c.stats[1], win: c.stats[2], games: c.games, src: "releve"};
}
function statBlock(x) {
  return `<dl class="stats"><div><dt>Winrate (1<sup>re</sup> place)</dt><dd>${pct(x.win)}</dd></div><div><dt>Top 4</dt><dd>${pct(x.top4)}</dd></div><div><dt>Placement moyen</dt><dd>${fr(x.avg, 2)}</dd></div>${x.games ? `<div><dt>${x.src === "releve" ? "Parties" : "Plateaux analysés"}</dt><dd>${x.games.toLocaleString("fr-FR")}</dd></div>` : ""}</dl>`;
}
const srcNote = src => src === "releve"
  ? `<p class="small muted">Relevé du 30 décembre 2026 sur <a href="${esc(COMPS.source.url)}" rel="noreferrer">${esc(COMPS.source.name)}</a> (patch ${esc(COMPS.patch)}, ${esc(COMPS.source.scope)}). Leur page ne définit pas « winrate » ; je le lis comme la part de 1<sup>res</sup> places.</p>`
  : `<p class="small muted">Calculé à partir de ${S.matches.toLocaleString("fr-FR")} parties classées Maître et plus en Europe de l'Ouest, du ${day(S.first)} au ${day(S.last)} (API Riot). 12,5 % de winrate est la moyenne.</p>`;
function entityStats(kind, id, type) {
  const x = S[kind] && S[kind][id];
  if (x) return statBlock(x) + (x.games < MIN ? `<p class="small nerf">Échantillon faible : à prendre avec prudence.</p>` : "") + srcNote("riot");
  if (type === "augment") return `<div class="note"><b>Pas de winrate pour les augments.</b> Riot ne transmet pas les augments choisis dans les données de parties. Appuie-toi sur les conseils ci-dessous.</div>`;
  const rel = relatedComps(type, id);
  const why = S.matches ? "Pas assez de parties analysées pour l'afficher." : /collecte/i.test(STATUS.stats || "") ? "La collecte des parties est en cours." : "Il sera calculé ici dès qu'une clé Riot sera ajoutée.";
  let h = `<div class="note"><b>Winrate individuel pas encore disponible.</b> ${why}`;
  if (rel.length) h += ` En attendant, regarde les résultats des compos ci-dessous.`;
  return h + `</div>`;
}
function relatedComps(type, id) {
  return COMPS.comps.filter(c => type === "champion" ? c.units.includes(id)
    : type === "trait" ? activeTraits(c.units).some(t => t.id === id)
    : type === "objet" ? Object.values(c.items).some(a => a.includes(id)) : false);
}
function activeTraits(units) {
  const n = {};
  units.forEach(u => by.champion[u] && by.champion[u].traits.forEach(t => n[t] = (n[t] || 0) + 1));
  return Object.entries(n).map(([id, k]) => ({id, k, step: Math.max(0, ...by.trait[id].steps.map(s => s.n).filter(s => s <= k))}))
    .filter(t => t.step).sort((a, b) => b.step - a.step || b.k - a.k);
}

// Une liste de compos peut mêler nos calculs et le relevé : on l'indique.
function listNote(comps) {
  const own = comps.filter(c => compStats(c).src === "riot");
  if (!own.length) return srcNote("releve");
  if (own.length === comps.length) return srcNote("riot");
  return srcNote("riot") + `<p class="small muted">Sauf pour ${comps.filter(c => !own.includes(c)).map(c => esc(c.name)).join(", ")} : trop peu de parties, chiffres du relevé ci-après.</p>` + srcNote("releve");
}
/* ---------- Compos issues des parties, porteurs, augments de champion ---------- */
const n10 = n => n < 10 ? ", échantillon très faible" : n < MIN ? ", échantillon faible" : "";
// Compos où l'élément est réellement joué, puis les autres qui le prévoient. Chaque ligne ouvre une fiche.
function compsBlock(rows, others, name) {
  const seen = (rows || []).filter(x => by.compo[x.id]).sort((a, b) => b.games - a.games), rest = others.filter(c => !seen.some(x => x.id === c.id)).slice(0, 6);
  const all = [...seen.map(x => by.compo[x.id]), ...rest]; if (!all.length) return "";
  return `<h2>Compos avec ${esc(name)}</h2><p class="small muted">${seen.length ? "De la plus fréquente à la moins fréquente dans les parties analysées. Les pourcentages sont ceux de la compo entière." : "Compos qui le prévoient."}</p><div class="comps">${seen.map(x => compRow(by.compo[x.id], `Vu sur ${x.games.toLocaleString("fr-FR")} plateau${x.games > 1 ? "x" : ""} de cette compo`)).join("")}${rest.map(c => compRow(c)).join("")}</div>${listNote(all)}`;
}
const personTile = (id, small) => by.champion[id] ? `<a class="tile" href="${link("champion", id)}">${img(by.champion[id])}<div><b>${esc(by.champion[id].name)}</b><small>${small}</small></div></a>` : "";
function holdersBlock(i) {
  const st = S.items && S.items[i.id], h = (st && st.holders || []).filter(x => by.champion[x.id]), a = ARTS[i.id];
  let out = "";
  if (h.length) out += `<h2>${h.every(x => x.games >= 20) ? "Meilleurs porteurs" : "Porteurs les plus fréquents"}</h2><div class="grid">${h.map(x => personTile(x.id, `${x.games} plateaux, placement ${fr(x.avg, 2)}`)).join("")}</div><p class="small muted">Observés dans les parties analysées.${h[0].games < 20 ? " Peu de plateaux pour l'instant : regarde surtout qui le porte, pas le placement." : ""}</p>`;
  if (a) out += `<h2>Porteurs conseillés d'après son effet</h2><p>${esc(a.why)}</p><div class="chips">${a.champions.map(u => chip("champion", u)).join("")}</div><p class="small muted">Suggestion, non issue de statistiques.</p>`;
  out += compsBlock(st && st.comps, [...relatedComps("objet", i.id), ...(a ? COMPS.comps.filter(k => a.champions.includes(k.carry) || k.units.filter(u => a.champions.includes(u)).length > 1).slice(0, 3) : [])].filter((c, n, all) => all.indexOf(c) === n), i.name);
  return out;
}
function heroBlock(h, onAugment) {
  const st = S.heroes && S.heroes[h.augment], solid = st && st.games >= 10, items = solid && st.items.length >= 3 ? st.items.map(i => i.id) : h.items;
  const a = by.augment[h.augment], c = by.champion[h.champion]; if (!a || !c) return "";
  const units = solid ? [h.champion, ...st.units] : h.units;
  return `<h2>${onAugment ? `${esc(c.name)} avec cet augment` : "Avec son augment de champion"}</h2><div class="chips">${onAugment ? chip("champion", c.id) : chip("augment", a.id)}</div>
  <p>${onAugment ? "" : `<b>${esc(c.name)} change de rôle.</b> `}Nouveau rôle : ${esc(h.role.toLowerCase())}.</p>${onAugment ? "" : `<p class="desc">${esc(a.desc)}</p>`}
  <h3>Objets recommandés</h3><div class="chips">${items.map(i => chip("objet", i)).join("")}</div>
  <h3>À jouer avec</h3><div class="chips">${units.filter(u => u !== h.champion && by.champion[u]).map(u => chip("champion", u)).join("")}</div>
  ${list(h.win, "win")}<p class="small muted">${solid ? `Objets et partenaires observés sur ${st.games} plateaux où ${esc(c.name)} porte des objets offensifs${n10(st.games)}. Riot ne transmet pas les augments, donc c'est une déduction.` : `Objets et partenaires suggérés d'après le nouveau rôle et les traits, sans statistiques. ${st ? `Seulement ${st.games} plateau${st.games > 1 ? "x" : ""} repéré${st.games > 1 ? "s" : ""} pour l'instant : les vraies données prendront le relais à partir de 10.` : "Les vraies données prendront le relais à partir de 10 plateaux repérés."}`}</p>`;
}
function linkedAugments(rows) {
  return rows.length ? `<h2>Augments liés</h2><div class="chips">${rows.map(a => chip("augment", a.id)).join("")}</div>` : "";
}
/* ---------- Win conditions ---------- */
function winChampion(c) {
  const w = [], t = isTank(c), carry = COMPS.comps.some(k => k.carry === c.id);
  if (c.cost <= 3) w.push(carry || !t ? `Le monter à 3 étoiles si tu en fais ton champion principal (relances au niveau ${[5, 6, 7][c.cost - 1]} environ).` : "2 étoiles suffisent en général pour un rôle de soutien ; 3 étoiles s'il est ton tank principal.");
  if (c.cost === 4) w.push("Le trouver à 2 étoiles vers le niveau 8 : c'est le moment où il devient décisif.");
  if (c.cost === 5) w.push("Même à 1 étoile il peut servir ; à 2 étoiles il peut gagner la partie. Vise le niveau 9.");
  if (t) w.push("Le placer devant, face aux dégâts ennemis, avec des objets défensifs.", "Avoir un vrai champion de dégâts derrière lui : un tank gagne du temps, pas le combat.");
  else if (c.stats.range > 2) w.push("Le placer au fond, loin des assassins, avec 3 objets offensifs.", "Avoir une première ligne qui tient assez longtemps pour qu'il inflige ses dégâts.");
  else w.push("Lui donner de quoi survivre au contact : soin ou bouclier en plus des dégâts.", "L'accompagner d'un tank pour qu'il ne soit pas la première cible.");
  return w;
}
function winTrait(t) {
  const max = t.steps.length ? t.steps[t.steps.length - 1].n : 1;
  if (max === 1) return ["Trait unique : il est actif dès que son champion est sur le plateau.", "Choisis ce champion pour son effet, pas pour compléter un palier."];
  const first = t.steps[0].n;
  return [`Le palier ${first} s'ajoute facilement en complément d'une autre compo.`,
    `Viser les paliers hauts (${t.steps.slice(1).map(s => s.n).filter((x, i, a) => a.indexOf(x) === i).join(", ") || first}) si ton champion principal possède ce trait.`,
    "Ne garde pas un champion faible seulement pour le trait : compare avec un meilleur champion."];
}
function winItem(i) {
  const c = i.cats || [], w = [];
  if (i.kind === "composant") return ["Assemble-le tôt si l'objet obtenu sert ta compo : garder des composants fait perdre des PV.", "Regarde ci-dessous tout ce qu'il permet de fabriquer."];
  if (i.kind === "emblème") return ["Il ajoute un trait à son porteur : utilise-le pour atteindre un palier supérieur.", "Donne-le à un champion utile qui n'a pas déjà ce trait."];
  if (c.includes("Tank")) w.push("À donner à ton tank principal, placé devant.");
  if (c.includes("Attack")) w.push("À donner à un champion qui inflige des dégâts physiques ou qui attaque beaucoup.");
  if (c.includes("Magic")) w.push("À donner à un champion dont les dégâts viennent de sa compétence (puissance).");
  if (!w.length) w.push("Lis bien son effet : choisis le porteur qui en profite le plus.");
  w.push("Concentrer 3 bons objets sur un même champion vaut souvent mieux que les disperser.");
  return w;
}
function winAugment(a) {
  const t = a.tags.join(" "), w = [];
  if (/Economic|GrantsXP/.test(t)) w.push("Plus rentable tôt dans la partie, quand il te reste du temps pour utiliser l'or ou l'XP.", "À éviter si tu es bas en PV et que tu as besoin de force immédiate.");
  if (/Reroll/.test(t)) w.push("Idéal si ton champion principal coûte peu et doit monter à 3 étoiles.");
  if (/Trait|Emblem/.test(t)) w.push("À prendre si tu joues déjà ce trait ou si tu peux y aller facilement.");
  if (/GrantsItems|Artifact/.test(t)) w.push("Bon choix flexible : regarde quels champions peuvent porter ces objets.");
  if (/Hero/.test(t)) w.push("Construis ta compo autour du champion concerné et donne-lui tes meilleurs objets.");
  if (/Positioning/.test(t)) w.push("Vérifie ton placement à chaque manche : le bonus en dépend.");
  if (!w.length) w.push("Demande-toi s'il rend ton plateau actuel plus fort tout de suite.");
  w.push("Choisis selon ta partie, pas selon le nom le plus impressionnant.");
  return w;
}
const winBlock = a => `<h2>Win conditions</h2>${list(a, "win")}<p class="small muted">Conseils généraux selon le rôle, le coût ou la catégorie. Ce ne sont pas des statistiques.</p>`;

/* ---------- Plateau réel : 4 rangées de 7 cases ---------- */
// Placement conseillé selon le rôle et la portée. Riot ne transmet pas les positions des joueurs.
function placeUnits(units, carry) {
  const spot = {}, used = new Set(), key = (r, c) => r * 7 + c;
  const put = (u, rows, cols) => { for (const r of rows) for (const c of cols) if (!used.has(key(r, c))) { used.add(key(r, c)); spot[key(r, c)] = u; return; } };
  const o = u => by.champion[u], list = units.filter(o), emo = list.find(u => o(u).name === "Amumu");
  if (emo) { put(emo, [0], [6]); [[0, 5], [1, 5], [1, 6]].forEach(([r, c]) => used.add(key(r, c))); } // aucun voisin : bonus du trait Emo
  const tanks = list.filter(u => u !== emo && isTank(o(u))).sort((a, b) => o(b).cost - o(a).cost);
  tanks.forEach(u => put(u, [0, 1], emo ? [2, 3, 1, 4, 0] : [3, 2, 4, 1, 5, 0, 6]));
  list.filter(u => !isTank(o(u)) && !isRanged(o(u))).forEach(u => put(u, [1], [1, 4, 2, 3, 0, 5, 6]));
  if (carry && list.includes(carry) && isRanged(o(carry))) put(carry, [3], [0]);
  list.filter(u => isRanged(o(u)) && u !== carry).forEach(u => put(u, [3, 2], [1, 2, 4, 5, 6, 3]));
  return spot;
}
function hexBoard(units, carry, items = {}, fresh = [], stars = {}, spot = placeUnits(units, carry)) {
  const cell = i => {
    const u = spot[i], o = u && by.champion[u];
    if (!o) return `<div class="hex"><i></i></div>`;
    const its = (items[u] || []).filter(x => by.objet[x]), label = `${o.name}${stars[u] ? `, ${stars[u]} étoile${stars[u] > 1 ? "s" : ""}` : ""}, rangée ${Math.floor(i / 7) + 1}, case ${i % 7 + 1}${its.length ? ", avec " + its.map(x => by.objet[x].name).join(", ") : ""}`;
    return `<a class="hex on k${o.cost} ${fresh.includes(u) ? "new" : ""}" data-u="${esc(u)}" href="${link("champion", u)}" aria-label="${esc(label)}" title="${esc(label)}"><i><img src="${esc(o.icon)}" alt=""></i>${stars[u] ? `<b class="st">${"★".repeat(stars[u])}</b>` : ""}${its.length ? `<span class="its">${its.map(x => `<img src="${esc(by.objet[x].icon)}" alt="">`).join("")}</span>` : ""}<span class="nm">${esc(o.name)}</span></a>`;
  };
  return `<div class="hexboard"><p class="side">Côté adverse</p>${[0, 1, 2, 3].map(r => `<div class="hexrow">${[0, 1, 2, 3, 4, 5, 6].map(c => cell(r * 7 + c)).join("")}</div>`).join("")}</div>`;
}
const names = a => a.map(u => by.champion[u] ? `<a href="${link("champion", u)}">${esc(by.champion[u].name)}</a>` : "").join(", ");
/* ---------- Étoiles à viser ---------- */
const goal = (c, u) => S?.comps?.[c.id]?.stars?.[u] || c.stars?.[u];
const goals3 = c => c.units.filter(u => goal(c, u)?.aim === 3);
const must3 = c => goals3(c).filter(u => goal(c, u).must);
const isReroll = c => must3(c).length > 0;
const starTxt = n => `<span class="stars s${n}" role="img" aria-label="${n} étoile${n > 1 ? "s" : ""}">${"★".repeat(n)}</span>`;
const words = (a, and = "et") => a.length > 1 ? `${a.slice(0, -1).join(", ")} ${and} ${a.at(-1)}` : a.join("");
const rerollTag = c => isReroll(c) ? `<span class="tag">Reroll 3★</span>` : "";
function starBlock(c) {
  const need = must3(c), nm = u => by.champion[u].name, n = S?.comps?.[c.id]?.games;
  const live = c.units.some(u => S?.comps?.[c.id]?.stars?.[u]);
  const rows = c.units.filter(u => by.champion[u] && goal(c, u)).sort((a, b) => { const x = goal(c, a), y = goal(c, b); return y.must - x.must || y.aim - x.aim || by.champion[a].cost - by.champion[b].cost; });
  const cell = (k, v) => k ? `${pct(v)} <small class="muted">(${k})</small>` : `<span class="muted">Aucun</span>`;
  return `<h2>Étoiles à viser</h2>${need.length ? `<div class="note must"><b>Compo à reroll : ${esc(words(need.map(nm)))} à 3 étoiles, c'est indispensable.</b><p>Il faut 9 copies de chacun. Ne monte pas de niveau pour les champions chers avant de les avoir. Si d'autres joueurs achètent les mêmes champions, change de compo.</p></div>`
    : `<p>Aucun 3 étoiles n'est indispensable ici : l'or sert à monter de niveau, puis à trouver tes champions chers à 2 étoiles.</p>`}
  <div class="scroll"><table class="steps goals"><tr><th>Champion</th><th>Objectif</th><th>Priorité</th>${live ? "<th>Top 4 si atteint</th><th>Top 4 en dessous</th>" : ""}</tr>${rows.map(u => { const g = goal(c, u), o = by.champion[u]; return `<tr><td><a href="${link("champion", u)}">${img(o, "s")} ${esc(o.name)}</a> <small class="muted">${o.cost} PO</small></td><td>${starTxt(g.aim)}</td><td>${g.must ? `<b class="buff">Indispensable</b>` : g.aim === 3 ? "Conseillé" : g.aim === 1 ? "Suffit pour commencer" : "Normal"}</td>${live ? (g.games !== undefined ? `<td>${cell(g.games, g.top4)}</td><td>${g.aim === 1 ? "" : cell(g.under, g.underTop4)}</td>` : `<td colspan="2" class="muted">Pas assez de parties</td>`) : ""}</tr>`; }).join("")}</table></div>
  <p class="small muted">${live ? `Calculé sur ${n} plateaux de cette compo${n < 100 ? ", un petit échantillon" : ""} : l'objectif est le nombre d'étoiles le plus fréquent dans le top 4. Entre parenthèses, le nombre de plateaux. Survivre longtemps donne aussi plus de temps pour trouver des copies, donc l'écart n'est pas dû aux seules étoiles.` : "Objectifs relevés le 30 décembre 2026 sur des parties Maître et plus."}</p>`;
}
// Traits du plateau : un clic éclaire les champions concernés.
const traitBar = units => `<div class="chips traits" role="group" aria-label="Traits actifs : choisis-en un pour voir ses champions">${activeTraits(units).filter(t => by.trait[t.id].steps[0].n > 1).map(t => `<button class="chip" data-tr="${esc(t.id)}" aria-pressed="false">${img(by.trait[t.id], "s")}${t.k} ${esc(by.trait[t.id].name)}</button>`).join("")}</div><div class="trinfo" role="status"></div>`;
function showTrait(b) {
  const box = b.closest(".chips"), board = box.parentElement.querySelector(".hexboard"), on = b.getAttribute("aria-pressed") !== "true", t = by.trait[b.dataset.tr];
  box.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b && on)));
  board.classList.toggle("focus", on);
  const hit = [];
  board.querySelectorAll("[data-u]").forEach(h => { const yes = on && by.champion[h.dataset.u].traits.includes(t.id); h.classList.toggle("hit", yes); if (yes) hit.push(h.dataset.u); });
  const next = t.steps.map(s => s.n).find(n => n > hit.length);
  box.nextElementSibling.innerHTML = on ? `<p><b>${esc(t.name)} :</b> ${names(hit)}. ${next ? `Prochain palier à ${next}.` : "Palier maximum atteint."} <a href="${link("trait", t.id)}">Lire l'effet</a></p>` : "";
}
const reduced = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
// Redessine la page sans la faire défiler ; les champions glissent vers leur nouvelle case.
function redraw(focus) {
  const y = scrollY, was = {}; document.querySelectorAll(".hexboard [data-u]").forEach(h => was[h.dataset.u] = h.getBoundingClientRect());
  route(); scrollTo(0, y); if (focus) $(focus)?.focus({preventScroll: true});
  if (reduced() || document.hidden) return;
  document.querySelectorAll(".hexboard [data-u]").forEach(h => {
    const a = was[h.dataset.u], b = h.getBoundingClientRect();
    if (!a) h.animate([{transform: "translateY(-60px) scale(1.25)", opacity: 0}, {transform: "none", opacity: 1}], {duration: 420, easing: "cubic-bezier(.2,.8,.2,1)"});
    else if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 2) h.animate([{transform: `translate(${a.x - b.x}px,${a.y - b.y}px)`}, {transform: "none"}], {duration: 420, easing: "cubic-bezier(.2,.8,.2,1)"});
  });
}
// Objets d'une compo : relevés, sinon suggérés selon le rôle.
function compItems(c) {
  const items = {...c.items}, guess = !Object.keys(items).length;
  if (guess) { items[c.carry] = defaults(by.champion[c.carry]); const t = c.units.map(u => by.champion[u]).filter(o => o && o.stats.range <= 2 && isTank(o)).sort((a, b) => b.cost - a.cost)[0]; if (t) items[t.id] = defaults(t); }
  return {items, guess};
}
const recipe = i => { const o = by.objet[i]; return o ? `<li><a href="${link("objet", i)}">${img(o, "s")}<span>${esc(o.name)}</span></a>${o.from.length === 2 ? `<span class="rec" role="img" aria-label="${esc(o.from.map(x => by.objet[x].name).join(" + "))}" title="${esc(o.from.map(x => by.objet[x].name).join(" + "))}">${o.from.map(x => img(by.objet[x])).join("+")}</span>` : ""}</li>` : ""; };
const kits = items => `<div class="kits">${Object.entries(items).map(([u, a]) => by.champion[u] ? `<section class="kit k${by.champion[u].cost}">${art(by.champion[u])}<div><h3>${esc(by.champion[u].name)}</h3><ul>${a.map(recipe).join("")}</ul></div></section>` : "").join("")}</div>`;

/* ---------- Augments conseillés ---------- */
// Riot ne transmet pas les augments : on croise la force générale relevée (AUGS) avec ce que l'effet apporte au profil de la compo.
const FORCE = {S: 3, A: 2, B: 1, C: 0, D: -1};
const force = id => AUGS.rank?.[id];
const forceTag = id => force(id) ? `<span class="force f${force(id)}" title="Force générale au patch ${esc(AUGS.patch)}">${force(id)}</span>` : "";
const elide = (w, n) => (/^[aeiouyh]/i.test(fold(n)) ? w.slice(0, -1) + "'" : w + " ") + esc(n);
function augProfile(c) {
  const {items} = compItems(c), o = by.champion[c.carry], us = c.units.map(u => by.champion[u]).filter(Boolean), mine = items[c.carry] || [];
  const parts = mine.flatMap(i => by.objet[i]?.from || []), all = Object.values(items).flat(), three = must3(c).map(u => by.champion[u]), nb = {};
  us.forEach(u => u.traits.forEach(t => nb[t] = (nb[t] || 0) + 1));
  const slow = /relances/i.test(c.style), key = +(c.style.match(/niveau (\d)/i) || [])[1] || 8;
  return {c, o, slow, key, nb, three, cheap3: three.filter(u => u.cost <= 3), front: us.filter(u => !isRanged(u)).length, back: us.filter(isRanged).length, ranged: isRanged(o), ad: o.role.startsWith("AD"), caster: /Caster/.test(o.role), shooter: /Carry/.test(o.role),
    fighters: us.filter(u => /Fighter|Assassin/.test(u.role)), c4: us.filter(u => u.cost === 4), c5: us.filter(u => u.cost === 5), has: i => mine.includes("DA_" + i), any: i => all.includes("DA_" + i), part: n => parts.filter(x => by.objet[x]?.en === n).length, who: esc(o.name), de: elide("de", o.name), que: elide("que", o.name)};
}
const say3 = p => words((p.cheap3.length ? p.cheap3 : p.three).slice(0, 3).map(u => esc(u.name)));
// [augments du plus fort au moins fort, poids, condition, raison]. Un seul augment par ligne et par palier est retenu.
const AUG_RULES = [
  [["PrismaticTicket", "CommerceCore", "RollingForDays", "PatienceIsAVirtue"], 2, p => p.slow && p.three.length, p => `Des relances gratuites pour trouver ${say3(p)}.`],
  [["CalculatedLoss", "TradeSector", "TradeSectorPlus"], 1.6, p => p.slow && p.three.length, p => `Des relances sans casser ton or, pour ${say3(p)} à 3 étoiles.`],
  [["InvestedPlusPlus"], 1.5, p => p.slow, () => "Tu restes au-dessus de 50 PO en jouant les relances lentes : chaque manche te rend des relances."],
  [["HeroicGrabBagPlusPlus", "HeroicGrabBagPlus", "HeroicGrabBag", "TeamBuilding"], 2, p => p.slow && p.cheap3.length, p => `Copie un champion à 3 PO ou moins : parfait pour finir ${say3(p)}.`],
  [["ForgeAFriend", "ConstructACompanion"], 2.5, p => p.three.some(u => u.cost === 1), p => `Achète ${words(p.three.filter(u => u.cost === 1).slice(0, 2).map(u => esc(u.name)), "ou")} juste après : il passe directement à 3 étoiles.`],
  [["ChampDeliveryPlus"], 1.3, p => p.slow && p.three.some(u => u.cost === 3), () => "Des champions à 3 PO, le coût que tu cherches à monter."],
  [["EpicRolldown"], 2, p => !p.slow, p => `20 relances au niveau 8, pile quand tu cherches ${p.o.cost >= 4 ? p.who : "tes champions à 4 PO"}.`],
  [["ShoppingSpree"], 1.8, p => !p.slow, () => "Tu montes vite de niveau : chaque palier te donne des relances."],
  [["PatientStudy", "SlamminPlus", "TimeSkip", "KnowledgeDownload", "SilverSpoon"], 1.8, p => !p.slow, p => `De l'XP pour atteindre le niveau ${p.key} plus tôt.`],
  [["LateGameSpecialist"], 2, p => !p.slow && p.key >= 9, () => "Ton plan va jusqu'au niveau 9 : 27 PO à l'arrivée."],
  [["ChampDeliveryPlusPlus"], 1.5, p => !p.slow && p.c4.length >= 2, p => `Des champions à 4 PO alors que tu en joues ${p.c4.length}.`],
  [["19_AimHigh"], 1.4, p => p.key >= 9 && p.c5.length >= 2, () => "Tu vises le niveau 9 et ses champions à 5 PO."],
  [["HoldTheLine"], 1.8, p => p.ranged && p.front >= 3, p => `Pose tes ${p.front} champions de mêlée au premier rang : ${p.who} gagne ${11 * p.front} % d'attaque et de puissance.`],
  [["GlassCannon_Gold", "GlassCannon_Silver"], 1.6, p => p.ranged && p.front >= 3, p => `${p.who} joue au dernier rang, protégé : ses dégâts montent, la perte de PV compte peu.`],
  [["TwinGuardians"], 1.8, p => p.front === 2 || p.front === 3, p => p.front === 2 ? "Tu as exactement 2 champions de mêlée à poser devant." : "Pose seulement 2 champions au premier rang, les autres juste derrière."],
  [["BoxingLessons"], 1.6, p => p.front >= 5, p => `Avec ${p.front} champions de mêlée, toute l'équipe gagne jusqu'à ${30 * p.front} PV.`],
  [["BaronsLair"], 1.5, p => p.front >= 4, () => "Ta ligne avant fait durer le combat, et tes dégâts montent avec le temps."],
  [["TheDropGold", "TheDrop"], .6, p => p.front >= 5, () => "Ta ligne avant tient assez longtemps pour profiter du soin après 12 secondes."],
  [["TankApprentice"], 1.1, p => p.front >= 5, () => "Des composants défensifs pour ta grosse ligne avant."],
  [["SwordOverflow", "Swordsmith", "SwordSmith1", "CarveAPath"], 1.7, p => p.ad && p.part("B.F. Sword") >= 2, p => `Les objets ${p.de} demandent ${p.part("B.F. Sword")} BF Glaives.`],
  [["WandOverflow", "Staffsmith", "StaffSmith1"], 1.7, p => !p.ad && p.part("Needlessly Large Rod") >= 2, p => `Les objets ${p.de} demandent ${p.part("Needlessly Large Rod")} Baguettes trop grosses.`],
  [["DeadlierBlades"], 2.2, p => p.has("Deathblade"), p => `${p.who} porte déjà la Lame funeste, qui se renforce à chaque élimination.`],
  [["DeadlierCaps"], 2.2, p => p.has("RabadonsDeathcap"), p => `${p.who} porte déjà la Coiffe de Rabadon, qui se renforce à chaque élimination.`],
  [["SpeedyDoubleKill"], 2, p => p.has("GuinsoosRageblade"), p => `Donne la Lame enragée de Guinsoo dont ${p.who} a besoin.`],
  [["OneBuffTwoBuff"], 1.6, p => p.any("BlueBuff") || p.any("RedBuff"), p => `Ta compo utilise le Buff ${p.any("BlueBuff") ? "bleu" : "rouge"}, et le Duplicateur aide à monter un champion.`],
  [["SoloPlate"], 1.5, p => p.any("GargoyleStoneplate"), () => "Donne le Lithoplastron de ton tank. Place-le seul sur sa rangée pour le bonus."],
  [["SpiritOfRedemption"], 1.4, p => p.any("SpiritVisage"), () => "Donne le Visage spirituel prévu, et il soigne les voisins de ton tank."],
  [["PromisedProtection"], 1.2, p => p.caster, p => `${p.who} vit de sa compétence : plus de mana, c'est plus de lancers.`],
  [["CryMeARiver", "CyberneticUplink_Gold", "FlowingTears"], 1.8, p => p.caster, p => `Du mana pour ${p.que} lance sa compétence plus souvent.`],
  [["CasterApprentice"], 1.7, p => p.caster && !p.ad, p => `Une Larme puis une Baguette : les bases des objets ${p.de}.`],
  [["MarksmanApprentice", "BackupBows"], 1.7, p => p.ranged && p.part("Recurve Bow") >= 1 && !p.caster, p => `Des Arcs courbes pour les objets ${p.de}.`],
  [["ThatsThatEspresso"], 1.9, p => p.shooter && p.part("Recurve Bow") >= 1, p => `${p.who} attaque sans arrêt : la vitesse d'attaque profite à plein.`],
  [["CyberneticImplants_Gold", "FocusedFire"], 1.7, p => p.ad, p => `Plus de dégâts d'attaque, la statistique ${p.de}.`],
  [["FighterFlightII", "FighterFlight"], 1.9, p => !p.ranged && p.fighters.length >= 2, p => `Tu joues ${p.fighters.length} combattants ou assassins, dont ${p.who}.`],
  [["CelestialBlessingII", "CelestialBlessingI"], 1.6, p => !p.ranged, p => `${p.who} se bat au contact : se soigner en frappant l'aide à survivre.`],
  [["TheTraitTree", "TheTraitTreePlus"], 0.3, () => 1, () => "3 emblèmes : de bonnes chances de renforcer un trait que tu joues."],
  [["BuriedTreasuresIII", "PortableForge", "SalvageBin", "ItemGrabBag"], 0.2, () => 1, () => "Des objets en plus, utiles à toutes les compos."],
  [["GoldenGamble", "VIPAccessII", "TheTower"], 0, () => 1, () => "Fort dans toutes les compos."],
  [["WorldTour"], 0, () => 1, () => "Un objet complet tous les 7 combats, quelle que soit ta compo."],
  [["AllThatShimmers"], 0, () => 1, () => "Fort dans toutes les compos : prends-le tôt pour profiter de l'or."],
];
// Augments attachés à un trait que la compo joue vraiment. Les augments de champion changent un rôle : ils restent sur la fiche du champion.
function traitAugs(p) {
  return G.augments.flatMap(a => {
    if (/_HeroAugment$/.test(a.id)) return [];
    const t = a.traits.filter(x => by.trait[x] && (p.nb[x] || 0) >= Math.max(3, by.trait[x].steps[0]?.n || 0)).sort((x, y) => p.nb[y] - p.nb[x])[0]; if (!t) return [];
    const n = p.nb[t], nx = by.trait[t].steps.find(s => s.n > n)?.n, name = esc(by.trait[t].name);
    return [{a, w: Math.min(2.6, 1.1 + n * .25), why: /Crown|Circlet/.test(a.id) ? `L'emblème ajoute un ${n + 1}<sup>e</sup> ${name}${nx === n + 1 ? ` et débloque le palier (${nx})` : ""}.` : `Renforce ${name}, que tu joues avec ${n} champions.`}];
  });
}
function augFits(c) {
  if (AUGS.set !== G.set || !by.champion[c.carry]) return {};
  const p = augProfile(c), out = {Silver: [], Gold: [], Prismatic: []}, seen = new Set();
  const all = [...traitAugs(p).map(x => ({...x, line: "t"})), ...AUG_RULES.flatMap(([ids, w, when, why], line) => when(p) ? ids.map(i => by.augment["DA_" + i]).filter(Boolean).map(a => ({a, w, why: why(p), line})) : [])];
  all.map(x => ({...x, v: x.w + (FORCE[force(x.a.id)] ?? -1), fit: x.w >= 1})).filter(x => (FORCE[force(x.a.id)] ?? -1) >= 1).sort((x, y) => y.v - x.v || x.a.name.localeCompare(y.a.name, "fr"))
    .forEach(x => { const k = x.line + x.a.tier, l = out[x.a.tier]; if (l.length < 3 && !seen.has(k) && !l.some(y => y.a.id === x.a.id)) { l.push(x); seen.add(k); } });
  return out;
}
const AUG_NOTE = () => `<p class="small muted">Force générale (S, A ou B) relevée le ${esc(AUGS.date)} sur <a href="${esc(AUGS.source.url)}" rel="noreferrer">${esc(AUGS.source.name)}</a>, patch ${esc(AUGS.patch)} : c'est leur avis, pas une statistique. L'accord avec la compo est déduit de l'effet de l'augment. Riot ne transmet pas les augments, donc aucun winrate fiable n'existe.</p>`;
function augBlock(c, short) {
  const f = augFits(c), ks = Object.keys(f).filter(k => f[k].length); if (!ks.length) return "";
  return `<h2 id="augs">Augments à prendre</h2>${short ? "" : `<p class="muted">Dans l'ordre, pour chaque palier proposé en jeu. Si aucun n'apparaît, prends celui qui donne de l'or ou des objets.</p>`}
  <div class="picks">${ks.map(k => `<section class="a${k}"><h3>${TIER[k]}</h3><ol>${f[k].map(x => `<li><a href="${link("augment", x.a.id)}"><span class="gem">${img(x.a)}</span><span><b>${esc(x.a.name)}</b> ${forceTag(x.a.id)}<small>${x.why}</small></span></a></li>`).join("")}</ol></section>`).join("")}</div>${short ? "" : AUG_NOTE()}`;
}
const augComps = a => COMPS.comps.flatMap(c => { const x = (augFits(c)[a.tier] || []).find(x => x.a.id === a.id && x.fit); return x ? [{c, why: x.why}] : []; });

/* ---------- Bien démarrer ---------- */
// Page de référence fixe, à lire avant de jouer : elle ne demande et ne retient rien sur la partie du joueur (règles TFT de Riot).
const COMPONENTS = () => G.items.filter(i => i.kind === "composant");
const byTop4 = (a, b) => compStats(b).top4 - compStats(a).top4;
function startsWith(i) {   // compos dont les objets utilisent ce composant, d'abord pour le champion principal
  return COMPS.comps.map(c => {
    const uses = Object.entries(compItems(c).items).flatMap(([u, a]) => a.filter(x => by.champion[u] && by.objet[x]?.from?.includes(i.id)).map(x => ({u, x})));
    uses.sort((a, b) => (b.u === c.carry) - (a.u === c.carry));
    return {c, uses, n: uses.reduce((s, x) => s + (x.u === c.carry ? 2 : 1), 0)};
  }).filter(r => r.n).sort((a, b) => b.n - a.n || byTop4(a.c, b.c)).slice(0, 3);
}
function starts() {
  const early = u => COMPS.comps.filter(c => c.units.includes(u) || [4, 5].some(n => c.levels?.[n]?.includes(u))).sort((a, b) => (b.carry === u) - (a.carry === u) || b.units.includes(u) - a.units.includes(u) || byTop4(a, b));
  const row = o => { const l = early(o.id); return l.length ? `<li class="from k${o.cost}"><a class="face" href="${link("champion", o.id)}" aria-hidden="true" tabindex="-1">${art(o, "", false)}</a><div><h3><a href="${link("champion", o.id)}">${esc(o.name)}</a></h3><ul>${l.slice(0, 3).map(c => `<li><a href="${link("compo", c.id)}">${esc(c.name)}</a> <small class="muted">${c.carry === o.id ? "champion principal" : c.units.includes(o.id) ? "dans le plateau final" : "utile au début"}</small></li>`).join("")}</ul></div></li>` : ""; };
  return `<h1>Bien démarrer</h1><p>À lire avant de jouer : les compos vers lesquelles mènent les premiers composants et les premiers champions. Repère deux ou trois pistes qui te plaisent, tu choisiras ensuite selon ta partie.</p>${stale()}
  <h2>Selon les composants</h2><ul class="froms">${COMPONENTS().map(i => { const l = startsWith(i); return l.length ? `<li class="from"><a class="face" href="${link("objet", i.id)}" aria-hidden="true" tabindex="-1">${img(i)}</a><div><h3><a href="${link("objet", i.id)}">${esc(i.name)}</a></h3><ul>${l.map(r => `<li><a href="${link("compo", r.c.id)}">${esc(r.c.name)}</a> <small class="muted">${esc(by.objet[r.uses[0].x].name)} pour ${esc(by.champion[r.uses[0].u].name)}</small></li>`).join("")}</ul></div></li>` : ""; }).join("")}</ul>
  ${[1, 2].map(k => `<h2>Selon les champions à ${k} PO</h2><ul class="froms">${G.champions.filter(c => c.cost === k).sort((a, b) => a.name.localeCompare(b.name, "fr")).map(row).join("")}</ul>`).join("")}
  <p class="small muted">Trois compos au plus par ligne. Pour un composant : celles dont les objets conseillés l'utilisent le plus. Pour un champion : celles qui le jouent, puis les meilleurs taux de top 4. Ce n'est pas une chance de gagner.</p>`;
}

/* ---------- Guides par niveau ---------- */
function guide(c) {
  const L = c.levels, lv = Object.keys(L).map(Number), {items} = compItems(c), end = L[lv.at(-1)];
  const step = (n, i) => { const old = i ? L[lv[i - 1]] : [], add = L[n].filter(u => !old.includes(u)), out = old.filter(u => !L[n].includes(u));
    return `<li class="rung"><p class="num"><small>Niveau</small><b>${n}</b></p><div><p>${i ? `${add.length ? `<b>Entre :</b> ${names(add)}. ` : ""}${out.length ? `<b>Sort :</b> ${names(out)}.` : ""}` : "<b>Plateau de départ</b>"}</p><div class="crew">${L[n].filter(u => by.champion[u]).map(u => `<a class="k${by.champion[u].cost} ${i && add.includes(u) ? "in" : ""}" href="${link("champion", u)}" title="${esc(by.champion[u].name)}">${art(by.champion[u])}<small>${esc(by.champion[u].name)}</small></a>`).join("")}</div></div></li>`; };
  return `<div class="livehead"><a class="face" href="${link("compo", c.id)}" aria-label="Fiche ${esc(c.name)}">${art(by.champion[c.carry], "", false)}</a><div><p class="kick">Guide par niveau</p><h1>${esc(c.name)}</h1></div></div>
  <p>À lire avant de jouer. Ce sont des repères généraux : en partie, c'est toi qui décides selon ce que tu trouves.</p>${stale()}
  <h2>Le plan</h2><ol class="phases">${c.plan.map(phase).join("")}</ol>
  <h2>Le plateau, niveau par niveau</h2><ol class="rungs">${lv.map(step).join("")}</ol>
  <h2>Le placement final</h2>${hexBoard(end, c.carry, items, [], Object.fromEntries(end.filter(u => goal(c, u)).map(u => [u, goal(c, u).aim])))}
  ${starBlock(c)}
  <h2>Objets à viser</h2>${kits(items)}
  ${augBlock(c, true)}
  <div class="cta"><a class="btn main" href="${link("compo", c.id)}">Fiche complète</a><a class="btn" href="#/guide">Autres guides</a></div>`;
}
function guides() {
  return `<h1>Guides par niveau</h1><p>Choisis une compo et lis son guide avant de lancer ta partie : le plan, qui entre à chaque niveau, les étoiles et les objets à viser.</p>${stale()}
  <div class="grid cards choose">${COMPS.comps.map(x => `<a class="card k${by.champion[x.carry].cost}" href="#/guide/${esc(x.id)}">${art(by.champion[x.carry])}<span class="cap"><b>${esc(x.name)}</b><small>${esc(x.level)}</small></span></a>`).join("")}</div>
  <div class="note"><b>Tu ne sais pas laquelle choisir ?</b><p>Regarde vers quelles compos mènent les premiers composants et champions.</p><a class="btn" href="#/departs">Bien démarrer</a></div>`;
}
const phase = p => { const [, k, t] = p.match(/^([^:]{3,12}) : (.*)$/s) || [, "", p]; return `<li>${k ? `<h3>${esc(k)}</h3>` : ""}<p>${esc(t[0].toUpperCase() + t.slice(1))}</p></li>`; };

/* ---------- Carte de la méta ---------- */
function metaMap() {
  const pts = COMPS.comps.map(c => ({c, s: S.comps && S.comps[c.id]})).filter(p => p.s && p.s.games >= MIN); if (pts.length < 4) return "";
  const pop = p => 100 * p.s.games / S.matches / 8, X = Math.ceil(Math.max(...pts.map(pop)) / 2) * 2, y0 = Math.min(46, Math.floor(Math.min(...pts.map(p => p.s.top4)) / 2) * 2 - 2), y1 = Math.ceil(Math.max(...pts.map(p => p.s.top4)) / 2) * 2 + 2;
  const px = v => (100 * v / X).toFixed(2), py = v => (100 * (y1 - v) / (y1 - y0)).toFixed(2), ys = []; for (let v = Math.ceil(y0 / 4) * 4; v <= y1; v += 4) ys.push(v);
  return `<section class="meta"><h2>La méta en un coup d'œil</h2><p class="muted">Plus une compo est haute, plus elle finit dans le top 4. Plus elle est à droite, plus elle est jouée, donc disputée.</p>
  <div class="map"><div class="plot">${ys.map(v => `<span class="gy ${v === 50 ? "mid" : ""}" data-y="${py(v)}"><small>${v} %</small></span>`).join("")}${Array.from({length: X / 2 + 1}, (_, i) => `<span class="gx" data-x="${px(i * 2)}"><small>${i * 2} %</small></span>`).join("")}
  ${pts.map(p => `<a class="pt k${by.champion[p.c.carry].cost}" href="${link("compo", p.c.id)}" data-x="${px(pop(p))}" data-y="${py(p.s.top4)}" aria-label="${esc(p.c.name)} : ${pct(p.s.top4)} de top 4, jouée sur ${pct(pop(p))} des plateaux">${art(by.champion[p.c.carry], "", false)}<span class="tip"><b>${esc(p.c.name)}</b>${pct(p.s.top4)} de top 4<br>${pct(pop(p))} des plateaux</span><small>${esc(by.champion[p.c.carry].name)}</small></a>`).join("")}</div><p class="axis small muted">Part des plateaux où la compo est jouée</p></div>${srcNote("riot")}</section>`;
}
// Place les points après l'affichage (la politique de sécurité interdit les styles dans le HTML).
function mount() { document.querySelectorAll(".plot [data-x],.plot [data-y]").forEach(e => { if (e.dataset.x) e.style.left = e.dataset.x + "%"; if (e.dataset.y) e.style.top = e.dataset.y + "%"; });
  // Noms sur la carte : dessous, sinon dessus, sinon seulement au survol s'ils se chevauchent.
  const pts = [...document.querySelectorAll(".pt")], hit = (a, b) => a.left < b.right + 2 && a.right > b.left - 2 && a.top < b.bottom && a.bottom > b.top;
  const taken = pts.map(p => p.querySelector(".art").getBoundingClientRect());
  pts.forEach((p, i) => { const t = p.querySelector(":scope > small"); for (const k of ["", "up", "off"]) { t.className = k; const r = t.getBoundingClientRect(); if (k === "off" || !taken.some((o, j) => j !== i && hit(r, o))) { if (k !== "off") taken.push(r); break; } } }); }

function levelBlock(c, items) {
  const L = c.levels || {9: c.units}, lv = Object.keys(L).map(Number), now = lv.includes(state.level) ? state.level : lv.at(-1);
  const step = n => { const a = L[n], p = L[n - 1] || []; return {add: a.filter(u => !p.includes(u)), out: p.filter(u => !a.includes(u))}; };
  const s = step(now), first = now === lv[0];
  return `<h2>Plateau et progression</h2><div class="duo"><div><div class="filters lv" role="group" aria-label="Niveau"><span class="flabel">Niveau</span>${lv.map(n => `<button class="btn" data-level="${n}" aria-pressed="${n === now}">${n}</button>`).join("")}</div>
  ${hexBoard(L[now], L[now].includes(c.carry) ? c.carry : L[now].find(u => /Carry|Caster/.test(by.champion[u]?.role) && isRanged(by.champion[u])), items, first ? [] : s.add, Object.fromEntries(L[now].filter(u => goal(c, u)).map(u => [u, goal(c, u).aim])))}
  <p class="small muted">Les étoiles sont l'objectif final, pas ce que tu dois avoir dès ce niveau. Sans étoile : champion de passage.</p>
  ${traitBar(L[now])}
  </div><div><h3>Qui faire entrer, dans l'ordre</h3><div class="scroll"><table class="steps"><tr><th>Niveau</th><th>Entre</th><th>Sort</th></tr>${lv.map((n, i) => { const x = step(n); return `<tr${n === now ? ' class="cur"' : ""}><td>${n}</td><td>${names(x.add)}</td><td>${i ? names(x.out) || "Personne" : ""}</td></tr>`; }).join("")}</table></div>
  <p class="small muted">Placements et ordre d'entrée conseillés selon le rôle, la portée, le coût et les traits. Ce ne sont pas des statistiques. Si tu trouves plus tôt un champion à 2 étoiles, joue-le.</p></div></div>`;
}

/* ---------- Entraînement ---------- */
const KINDS = {boutique: "Boutique", augment: "Augments", or: "Or et niveaux", objet: "Objets", placement: "Placement", lecture: "Adversaires", expert: "Micro-optimisations"};
const store = {get() { try { return JSON.parse(localStorage.getItem("tft-train") || "{}"); } catch { return {}; } }, set(v) { try { localStorage.setItem("tft-train", JSON.stringify(v)); } catch { /* navigation privée */ } }};
const usable = () => TRAIN && TRAIN.set === G.set ? TRAIN.exercises.filter(e => [...e.board, ...e.bench].every(u => by.champion[u[0]]) && e.options.every(o => (!o.unit || by.champion[o.unit]) && (!o.augment || by.augment[o.augment]))) : [];
function startTraining(kind) {
  const done = store.get(), mix = usable().filter(e => kind === "tout" || e.kind === kind).map(e => ({e, r: Math.random() + (done[e.id] ? 1 : 0)})).sort((a, b) => a.r - b.r).map(x => x.e.id);
  state.train = {kind, ids: mix.slice(0, 5), n: 0, pick: [], shown: false, results: []}; order();
}
// Mélange les réponses pour que la bonne ne soit pas toujours en premier.
function order() { const t = state.train, e = usable().find(x => x.id === t.ids[t.n]); if (e) t.order = e.options.map((_, i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]); }
function good(e, pick) { return e.options.every((o, i) => o.verdict === "ok" || (o.verdict === "buy") === pick.includes(i)) && (e.kind === "boutique" || pick.some(i => e.options[i].verdict === "buy")); }
function trainMenu() {
  const all = usable(), done = store.get(); if (!all.length) return `<div class="note warn">Les exercices datent d'un ancien set et doivent être revus.</div>`;
  const n = k => all.filter(e => k === "tout" || e.kind === k), ok = k => n(k).filter(e => done[e.id]).length;
  return `<section class="bleed hot trainbox"><div class="wrap one"><h2>Entraîne-toi sur de vraies situations</h2><p>On te montre un plateau, ton or et tes PV. Tu décides, puis on t'explique la logique de chaque choix.</p>
  <button class="btn main" data-train="tout">Lancer 5 situations</button> <span class="small">${ok("tout")} réussie${ok("tout") > 1 ? "s" : ""} sur ${all.length}</span>
  <div class="filters" role="group" aria-label="Choisir un thème"><span class="flabel">Par thème</span>${Object.entries(KINDS).map(([k, l]) => `<button class="btn" data-train="${k}">${l} <span class="muted">${ok(k)}/${n(k).length}</span></button>`).join("")}</div></div></section>`;
}
function trainView() {
  const t = state.train, all = usable();
  if (t.n >= t.ids.length) {
    const w = t.results.filter(Boolean).length;
    return `<h1>${w} sur ${t.ids.length}</h1><p>${w === t.ids.length ? "Sans faute. Essaie un autre thème." : "Relis la règle des situations ratées : elles reviendront en priorité."}</p><ul class="recap">${t.ids.map((id, i) => { const e = all.find(x => x.id === id); return `<li><b class="${t.results[i] ? "buff" : "nerf"}">${t.results[i] ? "Réussi" : "À revoir"}</b> : ${esc(e.title)}. <span class="muted">${esc(e.rule)}</span></li>`; }).join("")}</ul><div class="cta"><button class="btn main" data-train="${t.kind}">Continuer</button><button class="btn" data-quit>Retour à Apprendre</button></div>`;
  }
  const e = all.find(x => x.id === t.ids[t.n]), multi = e.kind === "boutique", stars = Object.fromEntries(e.board.map(u => [u[0], u[1]])), items = Object.fromEntries(e.board.map(u => [u[0], u[2]]));
  const cost = multi ? t.pick.reduce((s, i) => s + by.champion[e.options[i].unit].cost, 0) : 0, left = e.gold - cost;
  const small = ([u, s]) => `<span class="bu">${img(by.champion[u])}<small>${"★".repeat(s)}<br>${esc(by.champion[u].name)}</small></span>`;
  const opt = i => {
    const o = e.options[i], c = o.unit && by.champion[o.unit], a = o.augment && by.augment[o.augment], on = t.pick.includes(i);
    const v = t.shown ? {buy: ["buff", multi ? "À acheter" : "Meilleur choix"], ok: ["", multi ? "Facultatif" : "Correct, mais pas le meilleur"], skip: ["nerf", multi ? "À laisser" : "À éviter"]}[o.verdict] : null;
    const body = c ? `${art(c)}<span class="cap"><b>${esc(c.name)}</b><span class="po">${c.cost} PO</span><small>${esc(c.traits.map(x => by.trait[x].name).join(", "))}</small></span>` : a ? `${img(a)}<span><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></span>` : `<span><b>${esc(o.text)}</b></span>`;
    return `<div class="opt ${c ? "k" + c.cost : a ? "a" + a.tier : ""} ${on ? "on" : ""} ${v ? "v-" + o.verdict : ""}"><button data-pick="${i}" aria-pressed="${on}" ${t.shown ? "disabled" : ""}>${body}</button>${v ? `<p><b class="${v[0]}">${v[1]}.</b> ${esc(o.why)}</p>` : ""}</div>`;
  };
  const src = TRAIN.sources[e.source], win = t.shown && t.results[t.n];
  return `<p class="kick">Situation ${t.n + 1} sur ${t.ids.length}, ${KINDS[e.kind].toLowerCase()}</p><h1>${esc(e.title)}</h1>${e.note ? `<p>${esc(e.note)}</p>` : ""}
  <dl class="stats sit"><div><dt>Manche</dt><dd>${e.stage}</dd></div><div><dt>Niveau</dt><dd>${e.level}</dd></div><div><dt>Or${multi && cost ? " après achat" : ""}</dt><dd>${left} PO</dd></div><div><dt>Intérêts</dt><dd>+${Math.max(0, Math.min(5, Math.floor(left / 10)))}</dd></div><div><dt>PV</dt><dd class="${e.hp <= 30 ? "nerf" : ""}">${e.hp}</dd></div></dl>
  <h2>Ton plateau</h2>${e.kind === "placement" ? `<div class="bench">${e.board.map(small).join("")}</div>` : hexBoard(e.board.map(u => u[0]), e.board.map(u => u[0]).find(u => /Carry|Specialist/.test(by.champion[u].role) && isRanged(by.champion[u])), items, [], stars)}
  <div class="chips">${activeTraits(e.board.map(u => u[0])).filter(x => by.trait[x.id].steps[0].n > 1).map(x => `<span class="chip">${img(by.trait[x.id], "s")}${x.k} ${esc(by.trait[x.id].name)}</span>`).join("")}</div>
  ${e.bench.length ? `<h3>Ton banc</h3><div class="bench">${e.bench.map(small).join("")}</div>` : ""}${e.components.length ? `<h3>Tes objets disponibles</h3><div class="chips">${e.components.map(i => `<span class="chip">${img(by.objet[i], "s")}${esc(by.objet[i].name)}</span>`).join("")}</div>` : ""}
  <h2 id="ask">${esc(e.ask)}</h2>${t.shown ? `<div class="note result" id="result" tabindex="-1"><h3 class="${win ? "buff" : "nerf"}">${win ? "Bien joué" : "Pas tout à fait"}</h3><p><b>La règle :</b> ${esc(e.rule)}</p><p class="small muted">Principe inspiré de : ${src.url ? `<a href="${esc(src.url)}" rel="noreferrer">${esc(src.name)}</a>` : esc(src.name)}. Situation et explications écrites pour cette app.</p></div>` : ""}<div class="opts ${multi ? "shop" : e.kind === "augment" ? "augs" : ""}" role="group" aria-labelledby="ask">${(multi ? e.options.map((_, i) => i) : t.order).map(opt).join("")}</div>
  ${t.shown ? `<div class="cta"><button class="btn main" data-next>${t.n + 1 < t.ids.length ? "Situation suivante" : "Voir mon résultat"}</button></div>`
    : `<p class="nerf" role="status">${left < 0 ? "Tu n'as pas assez d'or pour tout acheter." : ""}</p><div class="cta"><button class="btn main" data-check ${(!multi && !t.pick.length) || left < 0 ? "disabled" : ""}>${multi && !t.pick.length ? "Ne rien acheter" : "Valider"}</button><button class="btn" data-quit>Arrêter</button></div>`}`;
}
function trainClick(b) {
  const d = b.dataset, t = state.train, y = scrollY; let focus = "", top = false;
  if (d.train) {
    startTraining(d.train); top = true;
    const demo = d.train === "boutique" && b.closest(".hot") && usable().find(e => e.kind === "boutique");
    if (demo) { state.train.ids = [demo.id, ...state.train.ids.filter(x => x !== demo.id)].slice(0, 5); order(); }
  }
  else if ("quit" in d) { state.train = null; top = true; }
  else if (d.pick !== undefined) { const i = +d.pick, e = usable().find(x => x.id === t.ids[t.n]); t.pick = e.kind === "boutique" ? (t.pick.includes(i) ? t.pick.filter(x => x !== i) : [...t.pick, i]) : [i]; focus = `[data-pick="${i}"]`; }
  else if ("check" in d) { const e = usable().find(x => x.id === t.ids[t.n]), ok = good(e, t.pick); t.shown = true; t.results[t.n] = ok; const s = store.get(); s[e.id] = ok || !!s[e.id]; store.set(s); focus = "#result"; }
  else if ("next" in d) { t.n++; t.pick = []; t.shown = false; order(); top = true; }
  if (location.hash !== "#/apprendre") { state.click = true; location.hash = "#/apprendre"; return; }
  route(top); if (focus) { scrollTo(0, y); $(focus)?.focus({preventScroll: true}); if (focus === "#result") $("#ask").scrollIntoView(); }
}

/* ---------- Apprendre : chapitres, quiz et lexique ---------- */
const read = {get() { try { return JSON.parse(localStorage.getItem("tft-lessons") || "{}"); } catch { return {}; } }, set(v) { try { localStorage.setItem("tft-lessons", JSON.stringify(v)); } catch { /* navigation privée */ } }};
// Texte des chapitres : **gras**, [[champion:ID]] (nom et icône pris dans les données du jeu) et [lien](#/page).
const rich = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\[\[(\w+):(\w+)\]\]/g, (_, k, id) => by[k]?.[id] ? `<a class="ref" href="${link(k, id)}">${img(by[k][id], "s")}${esc(by[k][id].name)}</a>` : "").replace(/\[([^\]]+)\]\((#\/[\w\/-]*)\)/g, '<a href="$2">$1</a>');
const bar = (v, max) => `<svg class="gauge" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="t" width="100" height="6"/><rect class="v" width="${v / max * 100}" height="6"/></svg>`;
const costs = [1, 2, 3, 4, 5];
const ROLE_INFO = [
  ["Tank", "Tank", "Encaisse les coups. Devant, avec des objets défensifs."], ["Carry", "Tireur", "Attaque sans arrêt. Au fond, avec 3 objets offensifs."],
  ["Caster", "Lanceur de sorts", "Compte sur sa compétence. Au fond, aime le mana."], ["Fighter", "Combattant", "Frappe au contact. Veut des dégâts et de quoi survivre."],
  ["Reaper", "Assassin", "Gros dégâts, mais fragile. À protéger au début du combat."], ["Specialist", "Spécialiste", "Fonctionne à sa façon : lis bien sa compétence."]];
const WIDGETS = {
  rounds() {
    const row = (name, a) => `<div class="stage"><h3>${name}</h3><ol class="rounds">${a.map(([n, k, t]) => `<li class="r-${k}"><b>${n}</b><span>${t}</span></li>`).join("")}</ol></div>`;
    const F = "Combat", A = "Augment, puis combat", C = "Carrousel", M = "Monstres";
    return row("Étape 1", [["1-1", "car", C], ["1-2", "pve", M], ["1-3", "pve", M], ["1-4", "pve", M]])
      + [[2, 1], [3, 2], [4, 2]].map(([e, aug]) => row(`Étape ${e}`, [1, 2, 3, 4, 5, 6, 7].map(n => [`${e}-${n}`, ...(n === 4 ? ["car", C] : n === 7 ? ["pve", M] : n === aug ? ["aug", A] : ["pvp", F])]))).join("")
      + `<p class="small muted">Les étapes suivantes gardent le même rythme, sans nouvel augment.</p>`;
  },
  damage: () => `<div class="scroll"><table class="bars"><tr><th>Étape</th><th>Perte de base</th><th></th></tr>${LEARN.rules.damage.map(([e, v]) => `<tr><td>${e}</td><td><b>${v} PV</b></td><td>${bar(v, 17)}</td></tr>`).join("")}</table></div><p class="small muted">À ajouter : 1 PV par champion ennemi encore debout. À partir de l'étape 8, une seule défaite élimine.</p>`,
  stars: () => `<div class="trio">${[[1, 1, "Force de départ"], [2, 3, "PV × 1,8 et attaque × 1,5"], [3, 9, "PV × 3,2 et attaque × 2,25"]].map(([n, k, t]) => `<div class="box">${starTxt(n)}<b class="num1">${k}</b><span>copie${k > 1 ? "s" : ""}</span><small>${t}</small></div>`).join("")}</div><p class="small muted">Ces valeurs concernent les PV et les dégâts d'attaque. Les compétences progressent aussi, selon le champion.</p>`,
  odds: () => `<div class="scroll"><table class="heat"><caption class="sr">Chances de voir un champion de chaque coût, par case de boutique et par niveau</caption><tr><th>Niveau</th>${costs.map(c => `<th class="k${c}">${c} PO</th>`).join("")}</tr>${Object.entries(LEARN.rules.odds).map(([n, a]) => `<tr><th>${n}</th>${a.map((v, i) => `<td class="k${i + 1} ${v ? "h" + Math.min(4, Math.ceil(v / 12)) : "h0"}">${v ? v + " %" : "–"}</td>`).join("")}</tr>`).join("")}</table></div><p class="small muted">Pour chaque case de la boutique, au set ${LEARN.set}. Plus la couleur est vive, plus c'est probable.</p>`,
  pool: () => `<div class="five">${LEARN.rules.pool.map((v, i) => `<div class="box k${i + 1}"><span class="po">${i + 1} PO</span><b class="num1">${v}</b><small>copies par champion</small></div>`).join("")}</div>`,
  interest: () => `<div class="six">${[0, 1, 2, 3, 4, 5].map(n => `<div class="box ${n === 5 ? "best" : ""}"><small>${n === 5 ? "50 PO et plus" : `${n * 10} à ${n * 10 + 9} PO`}</small><b class="num1">+${n}</b></div>`).join("")}</div>`,
  xp: () => `<div class="scroll"><table class="bars"><tr><th>Pour atteindre</th><th>XP</th><th></th></tr>${LEARN.rules.xp.filter(x => x[0] > 2).map(([n, v]) => `<tr><td>Niveau ${n}</td><td><b>${v}</b></td><td>${bar(v, 68)}</td></tr>`).join("")}</table></div><p class="small muted">1 PO achète 1 XP, par paquets de 4.</p>`,
  rolldown() {
    const r = LEARN.rules.rolldown;
    return `<div class="scroll"><table class="heat"><caption class="sr">Chances de trouver au moins une copie d'un champion à 4 PO, au niveau 8</caption><tr><th>Copies</th>${r.gold.map(g => `<th>${g} PO</th>`).join("")}</tr>${r.left.map((n, i) => `<tr class="k4"><th>${n}</th>${r.rows[i].map(v => `<td class="k4 h${Math.min(4, Math.ceil(v / 24))}">${v} %</td>`).join("")}</tr>`).join("")}</table></div><p class="small muted">Copies : celles qui restent dans la réserve, sur 10. Chances de trouver au moins une copie d'un champion précis à 4 PO, au niveau 8. Calcul de l'app : 13 champions à 4 PO sans condition, autres copies toutes disponibles. Les champions que tu as débloqués font baisser un peu ces chances.</p>`;
  },
  block: () => `<div class="five">${LEARN.rules.pool.map((v, i) => `<div class="box k${i + 1}"><span class="po">${i + 1} PO</span><b class="num1">${v - 8}</b><small>copie${v > 9 ? "s" : ""} sur ${v}</small></div>`).join("")}</div><p class="small muted">Copies à retirer de sa portée pour qu'un joueur ne puisse plus en réunir 9.</p>`,
  tiers: () => `<div class="trio">${Object.entries(LEARN.rules.tiers).map(([k, v]) => `<div class="box a${k}"><b class="tname">${TIER[k]}</b><b class="num1">${v} %</b><small>au premier choix</small></div>`).join("")}</div>`,
  unlock: () => `<h3>Combien sont à débloquer ?</h3><div class="five">${LEARN.rules.unlock.map((v, i) => `<div class="box k${i + 1}"><span class="po">${i + 1} PO</span><b class="num1">${v}</b><small>champion${v > 1 ? "s" : ""}</small></div>`).join("")}</div><p class="small muted">S'y ajoutent 4 champions spéciaux à 7 PO.</p>`,
  roles: () => `<div class="roles">${ROLE_INFO.map(([k, n, t]) => { const l = G.champions.filter(c => c.role.endsWith(k)).sort((a, b) => a.cost - b.cost).slice(0, 4); return `<div class="box"><h3>${n}</h3><p>${t}</p><div class="row">${l.map(c => `<a href="${link("champion", c.id)}" aria-label="${esc(c.name)}" title="${esc(c.name)}">${img(c)}</a>`).join("")}</div></div>`; }).join("")}</div>`,
  trait(x) {
    const t = by.trait[x.id]; if (!t) return "";
    return `<div class="box traitbox"><h3><a href="${link("trait", t.id)}">${img(t, "s")}${esc(t.name)}</a></h3><p>${esc(t.desc)}</p><ul>${t.rows.map(r => `<li>${esc(r)}</li>`).join("")}</ul><div class="row">${G.champions.filter(c => c.traits.includes(t.id)).map(c => `<a href="${link("champion", c.id)}" aria-label="${esc(c.name)}" title="${esc(c.name)}">${img(c)}</a>`).join("")}</div></div>`;
  },
  comp(x) {
    const c = by.compo[x.id], u = c?.levels?.[x.level]; if (!u) return "";
    return `${hexBoard(u, c.carry, compItems(c).items)}${traitBar(u)}<p><a href="${link("compo", c.id)}">Voir la fiche ${esc(c.name)}</a></p>`;
  },
  board(x) { const u = Object.values(x.at); return u.every(i => by.champion[i]) ? `<figure>${hexBoard(u, x.carry, {}, [], {}, x.at)}<figcaption>${esc(x.note)}</figcaption></figure>` : ""; },
  craft() {
    const all = COMPONENTS(), me = by.objet[state.craft] || all[0]; if (!me) return "";
    const made = G.items.filter(i => i.from?.length === 2 && i.from.includes(me.id)).map(i => ({i, w: by.objet[i.from[0] === me.id ? i.from[1] : i.from[0]]})).filter(x => x.w).sort((a, b) => all.indexOf(a.w) - all.indexOf(b.w));
    return `<div class="craft"><div class="pick" role="group" aria-label="Composant de départ">${all.map(i => `<button data-craft="${esc(i.id)}" aria-pressed="${i === me}" title="${esc(i.name)}" aria-label="${esc(i.name)}">${img(i)}</button>`).join("")}</div><p role="status"><b>${esc(me.name)}</b> avec :</p><ul class="made">${made.map(({i, w}) => `<li><span class="with">${img(w, "s")}<small>${esc(w.name)}</small></span><a href="${link("objet", i.id)}">${img(i)}<b>${esc(i.name)}</b></a></li>`).join("")}</ul></div>`;
  },
};
function block(b) {
  if (b.w) return WIDGETS[b.w](b);
  if (b.h) return `<h2>${esc(b.h)}</h2>`;
  if (b.p) return `<p>${rich(b.p)}</p>`;
  if (b.tip) return `<div class="note tipbox"><p>${rich(b.tip)}</p></div>`;
  if (b.l) return `<ul>${b.l.map(x => `<li>${rich(x)}</li>`).join("")}</ul>`;
  if (b.ol) return `<ol>${b.ol.map(x => `<li>${rich(x)}</li>`).join("")}</ol>`;
  if (b.do) return `<div class="cols dodont"><section><h3 class="buff">À faire</h3><ul class="win">${b.do.map(x => `<li>${rich(x)}</li>`).join("")}</ul></section><section><h3 class="nerf">À éviter</h3><ul class="lose">${b.dont.map(x => `<li>${rich(x)}</li>`).join("")}</ul></section></div>`;
  if (b.phases) return `<ul class="phases">${b.phases.map(x => { const [k, ...t] = x.split(/\s:\s/); return `<li><h3>${esc(k)}</h3><p>${rich(t.join(" : "))}</p></li>`; }).join("")}</ul>`;
  if (b.table) return `<div class="scroll"><table class="cards3"><thead><tr>${b.table.head.map(x => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${b.table.rows.map(r => `<tr>${r.map((x, i) => `<td data-h="${esc(b.table.head[i])}">${rich(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  return "";
}
function quiz(l) {
  const p = state.quiz?.id === l.id ? state.quiz.picks : {}, n = Object.keys(p).length, ok = l.quiz.filter((x, i) => p[i] === x.ok).length;
  return `<section class="quiz"><h2>Vérifie que c'est clair</h2>${l.quiz.map((x, i) => {
    const done = i in p, win = p[i] === x.ok;
    return `<div class="qz" role="group" aria-labelledby="qz${i}"><h3 id="qz${i}">${esc(x.q)}</h3><div class="opts">${x.a.map((t, j) => `<div class="opt ${done ? j === x.ok ? "v-buy" : j === p[i] ? "v-bad" : "v-skip" : ""}"><button data-quiz="${i}" data-answer="${j}" ${done ? "disabled" : ""}><span><b>${esc(t)}</b></span></button></div>`).join("")}</div>${done ? `<p id="why${i}" tabindex="-1"><b class="${win ? "buff" : "nerf"}">${win ? "Exact." : "Pas tout à fait."}</b> ${esc(x.why)}</p>` : ""}</div>`;
  }).join("")}${n === l.quiz.length ? `<p class="score" role="status"><b>${ok} sur ${l.quiz.length}.</b> Chapitre terminé. <button class="btn" data-quizreset>Refaire le quiz</button></p>` : `<p class="small muted">Réponds aux ${l.quiz.length} questions pour terminer le chapitre.</p>`}</section>`;
}
const oldLessons = () => LEARN.set !== G.set ? `<div class="note warn"><b>Un nouveau set est sorti.</b> Ces chapitres datent du set ${LEARN.set} (patch ${esc(LEARN.patch)}) : les chiffres peuvent avoir changé.</div>` : "";
function lesson(l) {
  const all = LEARN.lessons, i = all.indexOf(l), next = all[i + 1], prev = all[i - 1];
  const src = srcLinks(l.sources);
  const n = l.train && (l.train === "tout" ? usable().length : usable().filter(e => e.kind === l.train).length);
  return `<div class="livehead"><a class="face" href="${link("champion", l.face)}" aria-hidden="true" tabindex="-1">${art(by.champion[l.face], "", false)}</a><div><p class="kick">Chapitre ${i + 1} sur ${all.length}, ${esc(LEARN.steps[l.step].name.toLowerCase())}</p><h1>${esc(l.name)}</h1></div></div>
  <article class="lesson"><p class="goal">${esc(l.goal)}</p>${oldLessons()}${l.blocks.map(block).join("")}
  <section class="recapbox"><h2>À retenir</h2>${list(l.recap, "win")}</section>${quiz(l)}
  ${n ? `<div class="note train"><b>Passe à la pratique</b><p>${n} situations t'attendent${l.train === "tout" ? "" : ` sur le thème «\u00a0${KINDS[l.train]}\u00a0»`}.</p><button class="btn" data-train="${l.train}">M'entraîner</button></div>` : ""}
  <div class="cta">${next ? `<a class="btn main" href="${link("lecon", next.id)}">Suivant : ${esc(next.name)}</a>` : `<a class="btn main" href="#/compos">Choisir ma compo</a>`}${prev ? `<a class="btn" href="${link("lecon", prev.id)}">Précédent</a>` : ""}<a class="btn" href="#/apprendre">Tous les chapitres</a></div>
  <p class="small muted">Sources : ${src}. Relevé du ${esc(LEARN.date)}, patch ${esc(LEARN.patch)}. En cas d'écart, fie-toi aux valeurs affichées en jeu.</p></article>`;
}
const chapRow = done => l => `<li><a class="chap ${done[l.id] ? "ok" : ""}" href="${link("lecon", l.id)}">${art(by.champion[l.face])}<span><small>Chapitre ${LEARN.lessons.indexOf(l) + 1}${done[l.id] ? ", terminé" : ""}</small><b>${esc(l.name)}</b><span>${esc(l.goal)}</span></span></a></li>`;
const srcLinks = a => a.map(k => LEARN.sources[k]).map(x => x.url ? `<a href="${esc(x.url)}" rel="noreferrer">${esc(x.name)}</a>` : esc(x.name)).join(", ");
/* Rang choisi par le joueur : gardé dans son navigateur, jamais envoyé. */
const keep = {get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* navigation privée */ } }};
const myRank = () => LEARN.ranks.list.find(r => r.id === keep.get("tft-rank"));
const dec = (v, n = 1) => v.toLocaleString("fr-FR", {minimumFractionDigits: n, maximumFractionDigits: n});
const share = v => dec(v, v < 1 ? 2 : 1) + "\u00a0%";
const rankNav = cur => `<div class="ranks" role="navigation" aria-label="Choisir un rang">${LEARN.steps.map((s, i) => `<div><span class="flabel">${esc(s.name)}</span><div>${LEARN.ranks.list.filter(r => r.tier === i).map(r => `<a class="btn" href="#/apprendre/rang-${r.id}" ${r === cur ? 'aria-current="page"' : ""}>${esc(r.name)}</a>`).join("")}</div></div>`).join("")}</div>`;
function rankPage(r) {
  const all = LEARN.ranks.list, i = all.indexOf(r), next = all[i + 1], prev = all[i - 1], done = read.get(), max = Math.max(...all.map(x => x.share)), n = usable().filter(e => e.kind === r.train).length;
  const rows = [["PO gardées à la fin", 1], ["Champions à 4 PO et plus", 2], ["Champions à 3 étoiles", 3], ["Niveau final", 0]], vs = r.stats && (next.stats ? [r, next] : [prev, r]);
  return `<p class="kick">${esc(LEARN.steps[r.tier].name)}, ${esc(LEARN.steps[r.tier].range.replace(/^De/, "de"))}</p><h1 class="long">Progresser en ${esc(r.name.replace(" et plus", ""))}</h1><p class="goal">${esc(r.aim)}</p>${rankNav(r)}
  <h2>Ce qui bloque souvent ici</h2><p>${rich(r.stuck)}</p>
  <h2>Tes trois priorités</h2><ol class="prio">${r.todo.map(x => `<li><p>${rich(x)}</p></li>`).join("")}</ol>
  <h2>Les chapitres à travailler</h2><ol class="chaps">${r.lessons.map(x => by.lecon[x]).map(chapRow(done)).join("")}</ol>
  ${n ? `<div class="note train"><b>Passe à la pratique</b><p>${n} situations sur le thème «\u00a0${KINDS[r.train]}\u00a0».</p><button class="btn" data-train="${r.train}">M'entraîner</button></div>` : ""}
  <section class="recapbox"><h2>${next ? `Tu es prêt pour le rang ${esc(next.name)} quand…` : "Tu progresses encore quand…"}</h2>${list(r.ready, "win")}</section>
  ${vs ? `<h2>${esc(vs[0].name)} et ${esc(vs[1].name)}, comparés</h2><div class="scroll"><table class="versus"><tr><th>Moyenne en fin de partie</th>${vs.map(x => `<th ${x === r ? 'class="me"' : ""}>${esc(x.name)}</th>`).join("")}</tr>${rows.map(([t, k]) => `<tr><th>${t}</th>${vs.map(x => `<td ${x === r ? 'class="me"' : ""}>${dec(x.stats[k], k === 1 ? 1 : 2)}</td>`).join("")}</tr>`).join("")}</table></div><p class="small muted">Moyennes sur ${LEARN.ranks.games.toLocaleString("fr-FR")} parties classées du set 19. Elles montrent une tendance, pas une cause.</p>` : `<p class="small muted">Les mesures par rang s'arrêtent à Diamant : pas de comparaison chiffrée ici.</p>`}
  <h2>Où sont les autres joueurs</h2><p>${r.top === 100 ? "Fer est le premier rang du classement." : `Dans le monde, <b>${share(r.top)}</b> des joueurs classés sont ${esc(r.name.replace(" et plus", ""))} ou plus haut.`}</p>
  <div class="scroll"><table class="bars dist"><tr><th>Rang</th><th>Monde</th><th>EUW</th><th></th></tr>${[...all].reverse().map(x => `<tr ${x === r ? 'class="me"' : ""}><td><a href="#/apprendre/rang-${x.id}">${esc(x.name)}</a></td><td><b>${share(x.share)}</b></td><td>${share(x.euw)}</td><td>${bar(x.share, max)}</td></tr>`).join("")}</table></div>
  <p class="small muted">${LEARN.ranks.players.toLocaleString("fr-FR")} joueurs classés, le ${esc(LEARN.ranks.date)}. EUW : Europe de l'Ouest. Les joueurs montent au fil d'un set.</p>
  <div class="cta">${next ? `<a class="btn main" href="#/apprendre/rang-${next.id}">Rang suivant : ${esc(next.name)}</a>` : `<a class="btn main" href="#/apprendre/carnet">Ouvrir le carnet d'optimisations</a>`}<a class="btn" href="#/apprendre">Tous les chapitres</a></div>
  <p class="small muted">Les priorités par rang sont des conseils de l'app, pas des règles de Riot. Appuis : ${srcLinks(LEARN.ranks.sources)}.</p>`;
}
const habits = {get() { try { return JSON.parse(keep.get("tft-habits") || "[]"); } catch { return []; } }, flip(i) { const a = habits.get(); keep.set("tft-habits", JSON.stringify(a.includes(i) ? a.filter(x => x !== i) : [...a, i])); }};
function notebook() {
  const N = LEARN.notebook, on = habits.get(), f = state.habit, n = N.tips.filter(t => on.includes(t.t)).length;
  const btn = (k, t) => `<button class="btn" data-habit="${k}" aria-pressed="${f === k}">${t}</button>`;
  return `<h1 class="long">Carnet d'optimisations</h1><p>${N.tips.length} petites habitudes. Aucune ne gagne une partie seule, mais elles s'additionnent. Choisis-en deux, et coche-les quand tu les fais sans y penser.</p>
  <div class="progress"><p><b>${n}</b> habitude${n > 1 ? "s" : ""} prise${n > 1 ? "s" : ""} sur ${N.tips.length}</p>${bar(n, N.tips.length)}</div>
  <div class="filters" role="group" aria-label="Choisir un but">${btn("", "Toutes")}${Object.entries(N.kinds).map(([k, t]) => btn(k, esc(t))).join("")}</div>
  ${Object.entries(N.kinds).filter(([k]) => !f || f === k).map(([k, t]) => `<h2>${esc(t)}</h2><ul class="habits">${N.tips.map((x, i) => ({x, i})).filter(({x}) => x.k === k).map(({x, i}) => `<li class="${on.includes(x.t) ? "ok" : ""}"><h3>${esc(x.t)}</h3><p>${esc(x.d)}</p><p class="gain">${esc(x.g)}</p><div><button class="btn" data-tick="${i}" aria-pressed="${on.includes(x.t)}" aria-label="Je le fais déjà : ${esc(x.t)}">Je le fais déjà</button><a href="${link("lecon", x.l)}">${esc(by.lecon[x.l].name)}</a></div></li>`).join("")}</ul>`).join("")}
  <p class="small muted">Tes coches restent dans ce navigateur. Chaque chapitre lié détaille le conseil et ses sources.</p>`;
}
function learnHome() {
  if (!LEARN) return `<h1>Apprendre</h1>${trainMenu()}`;
  const all = LEARN.lessons, done = read.get(), n = all.filter(l => done[l.id]).length, me = myRank();
  const next = (me && [...me.lessons.map(x => by.lecon[x]), ...all.filter(l => l.step === me.tier)].find(l => !done[l.id])) || all.find(l => !done[l.id]);
  return `<div class="hero"><h1>Apprendre</h1><p>On ne progresse pas de la même façon en Argent et en Diamant. Choisis ton rang : tu verras ce qui bloque souvent, et par quoi commencer.</p></div>${oldLessons()}
  ${rankNav(me)}${me ? `<a class="myrank" href="#/apprendre/rang-${me.id}"><small>Ton plan en ${esc(me.name.replace(" et plus", ""))}</small><b>${esc(me.aim)}</b><span>Voir tes trois priorités</span></a>` : ""}
  <div class="progress"><p><b>${n}</b> chapitre${n > 1 ? "s" : ""} terminé${n > 1 ? "s" : ""} sur ${all.length}</p>${bar(n, all.length)}<div class="cta">${next ? `<a class="btn main" href="${link("lecon", next.id)}">${n ? "Continuer" : "Commencer"} : ${esc(next.name)}</a>` : ""}<a class="btn" href="#/apprendre/carnet">Carnet d'optimisations</a><a class="btn" href="#/apprendre/lexique">Lexique et raccourcis</a></div></div>
  <h2>Qu'est-ce qui te bloque ?</h2><ul class="diag">${LEARN.ranks.diag.map(x => `<li><h3>${esc(x.q)}</h3><p>${esc(x.a)}</p><p>${x.l.map(i => `<a href="${link("lecon", i)}">${esc(by.lecon[i].name)}</a>`).join("")}</p></li>`).join("")}</ul>
  ${LEARN.steps.map((s, i) => `<h2>${esc(s.name)} <span class="range">${esc(s.range)}</span></h2><p>${esc(s.text)}</p><ol class="chaps">${all.filter(l => l.step === i).map(chapRow(done)).join("")}</ol>`).join("")}
  ${trainMenu()}`;
}
// Mot choisi dans la recherche : on ouvre le lexique à la bonne ligne.
function jumpWord() { const w = state.word; state.word = ""; if (w) requestAnimationFrame(() => { const x = document.getElementById(w); x?.scrollIntoView({block: "center"}); x?.classList.add("hit1"); }); }
// Espaces insécables du français : « ? », « : » ou « % » ne passent jamais seuls à la ligne.
const nbsp = x => typeof x === "string" ? x.replace(/ ([?!:;»%])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : Array.isArray(x) ? x.map(nbsp) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, nbsp(v)])) : x;
const wordId = w => "mot-" + fold(w).replace(/ /g, "-");
function glossary() {
  return `<h1>Lexique</h1><p>Les ${LEARN.glossary.length} mots que tu croiseras en jeu, dans les vidéos et sur les sites.</p>
  <dl class="words">${LEARN.glossary.map(x => `<div id="${wordId(x.w)}"><dt>${esc(x.w)}</dt><dd>${esc(x.d)}${x.l && by.lecon[x.l] ? ` <a href="${link("lecon", x.l)}">${esc(by.lecon[x.l].name)}</a>` : ""}</dd></div>`).join("")}</dl>
  <h2>Raccourcis sur ordinateur</h2><dl class="words keys">${LEARN.keys.map(x => `<div><dt><kbd>${esc(x.k)}</kbd></dt><dd>${esc(x.d)}</dd></div>`).join("")}</dl>
  <p class="small muted">Touches par défaut, d'après le <a href="${esc(LEARN.sources.touches.url)}" rel="noreferrer">wiki officiel</a>. Vérifie-les dans les options du jeu, surtout avec un clavier AZERTY.</p>`;
}
function learnClick(b) {
  const d = b.dataset;
  if (d.craft) { state.craft = d.craft; return redraw(`[data-craft="${d.craft}"]`); }
  if (d.tick) { habits.flip(LEARN.notebook.tips[+d.tick].t); return redraw(`[data-tick="${d.tick}"]`); }
  if (d.habit !== undefined) { state.habit = d.habit; return redraw(`[data-habit="${d.habit}"]`); }
  const l = by.lecon[decodeURIComponent(location.hash.split("/")[2] || "")]; if (!l) return;
  if ("quizreset" in d) { state.quiz = null; redraw(); $("#qz0")?.scrollIntoView(); return $('[data-quiz="0"]')?.focus({preventScroll: true}); }
  if (state.quiz?.id !== l.id) state.quiz = {id: l.id, picks: {}};
  state.quiz.picks[d.quiz] = +d.answer;
  if (Object.keys(state.quiz.picks).length === l.quiz.length) read.set({...read.get(), [l.id]: 1});
  redraw(`#why${d.quiz}`);
}

/* ---------- Vues ---------- */
const rareTag = c => { const s = compStats(c); return s.src !== "releve" && s.games < RARE ? ` <span class="rare">Peu de parties</span>` : ""; };
function compRow(c, note) {
  const s = compStats(c);
  return `<a class="comp k${by.champion[c.carry]?.cost}" href="${link("compo", c.id)}"><span class="face">${art(by.champion[c.carry])}<span class="tier">${esc(c.tier)}</span></span><div class="who"><b>${esc(c.name)}</b> ${rerollTag(c)}${rareTag(c)}<div class="small muted">${note || `${esc(c.level)}, ${esc(c.style.toLowerCase())}`}</div></div><div class="units">${c.units.map(u => goal(c, u)?.aim === 3 ? `<span class="u3">${img(by.champion[u])}${starTxt(3)}</span>` : img(by.champion[u])).join("")}</div><div class="nums"><b>${pct(s.top4)}</b> top 4<small>${pct(s.win)} winrate</small>${gauge(s.top4)}</div></a>`;
}
function stale() {
  const missing = COMPS.comps.some(c => c.units.some(u => !by.champion[u]));
  return COMPS.set !== G.set || missing ? `<div class="note warn"><b>Le jeu a changé depuis ces compos.</b> Elles datent du patch ${esc(COMPS.patch)} (set ${COMPS.set}) et doivent être revues.</div>` : "";
}
// Famille d'un augment, d'après les étiquettes du jeu.
const FAMILY = {Économie: /Economic|GrantsXP|Reroll/, Objets: /GrantsItems|Artifact|Emblem/, Traits: /Trait/, Champion: /Hero/};
const family = a => (/Hero/.test(a.tags.join()) && "Champion") || Object.keys(FAMILY).find(k => FAMILY[k].test(a.tags.join())) || "Autres";
const augCard = a => `<a class="aug a${a.tier}" href="${link("augment", a.id)}"><span class="gem">${img(a)}</span><b>${esc(a.name)} ${forceTag(a.id)}</b><span class="d">${esc(a.desc.replace(/\n+[^\n]*\b20\d\d$/, ""))}</span>${family(a) === "Autres" ? "" : `<small>${family(a)}</small>`}</a>`;
const card = o => `<a class="card k${o.cost}" href="${link("champion", o.id)}">${art(o)}<span class="tr">${o.traits.map(t => img(by.trait[t], "s")).join("")}</span><span class="cap"><b>${esc(o.name)}</b><span class="po">${o.cost} PO</span></span><span class="sr">${esc(o.traits.map(t => by.trait[t].name).join(", "))}</span></a>`;
const poster = c => { const s = compStats(c), o = by.champion[c.carry]; return `<a class="slice k${o.cost}" href="${link("compo", c.id)}">${art(o, "", false)}<span class="cap"><span class="tier">${esc(c.tier)}</span><b>${esc(c.name)}</b><span class="n">${pct(s.top4)} <small>top 4</small></span></span></a>`; };
const tile = (t, o) => t === "champion" ? card(o) : t === "augment" ? augCard(o) : `<a class="tile" href="${link(t, o.id)}">${img(o)}<div><b>${esc(o.name)}</b><small>${esc(sub(t, o))}</small></div></a>`;

const state = {compos: {sort: "tier", level: "Toutes", style: "Tous"}, browse: {}, level: 9, train: null, family: "Toutes", craft: "", quiz: null, habit: ""};
const VIEWS = {
  home() {
        const solid = COMPS.comps.filter(c => !rareTag(c)), top = (solid.length < 5 ? COMPS.comps : solid).slice(0, 5), demo = usable().find(e => e.kind === "boutique");
    const moved = w => PATCH.changes.filter(c => c.way === w && by.champion[c.id]).slice(0, 4);
    const moves = (w, t) => moved(w).length ? `<section><h3 class="${w}">${t}</h3><div class="grid cards">${moved(w).map(c => card(by.champion[c.id])).join("")}</div></section>` : "";
    const face = (n, i) => G.champions.find(x => x.en === n) || by.champion[top[i].carry];
    const panel = (href, o, kick, title, text, cta, main) => `<a class="panel ${main ? "hotp" : ""}" href="${href}">${art(o, "", false)}<span><small>${kick}</small><b>${title}</b><span>${text}</span><i class="btn ${main ? "main" : ""}">${cta}</i></span></a>`;
    return `<div class="hero"><h1>Vise ton premier top 4</h1><p>Finir dans les 4 premiers sur 8, c'est déjà gagner. Choisis ta compo avant de jouer, puis entraîne-toi entre deux parties.</p></div>
    <div class="launch">${panel("#/departs", face("Twisted Fate", 0), "Avant la partie", "Bien démarrer", "Où mènent les premiers composants et champions.", "Voir les pistes")}${panel("#/guide", face("Draven", 4), "Avant la partie", "Guides par niveau", "Le plan de chaque compo, étape par étape.", "Choisir", true)}${panel("#/apprendre", face("Sona", 2), "Entre deux parties", "Apprendre", "Un plan selon ton rang, des chapitres courts et des situations à résoudre.", "M'entraîner")}</div>${stale()}
    <h2 class="sr">Compos les plus fortes, patch ${esc(COMPS.patch)}</h2><div class="bleed lineup">${top.map(poster).join("")}</div>
    <div class="under"><p>Les 5 têtes d'affiche du patch ${esc(COMPS.patch)}</p><a class="btn" href="#/compos">Voir les ${COMPS.comps.length} compos</a></div>
    ${demo ? `<section class="bleed hot"><div class="wrap"><div><h2>Que prends-tu dans cette boutique ?</h2><p>Un plateau, ton or, tes PV : tu décides, puis on t'explique la logique de chaque choix.</p><button class="btn main" data-train="boutique">Jouer cette situation</button></div><div class="minishop" aria-hidden="true">${demo.options.map(o => { const c = by.champion[o.unit]; return `<span class="card k${c.cost}">${art(c)}<span class="cap"><b>${esc(c.name)}</b><span class="po">${c.cost} PO</span></span></span>`; }).join("")}</div></div></section>` : ""}
    <h2>Ce que le patch ${esc(PATCH.patch)} a changé</h2><div class="cols">${moves("buff", "Renforcés")}${moves("nerf", "Affaiblis")}</div><p><a href="#/patch">Tous les changements</a></p>${listNote(top)}`;
  },
  compos() {
    const f = state.compos, val = c => { const s = compStats(c); return {top4: -s.top4, win: -s.win, avg: s.avg, tier: TIERS.indexOf(c.tier)}[f.sort]; };
    const rows = COMPS.comps.filter(c => (f.level === "Toutes" || c.level === f.level) && (f.style === "Tous" || c.style.startsWith(f.style))).sort((a, b) => val(a) - val(b));
    const btn = (k, v, t) => `<button class="btn" data-k="${k}" data-v="${v}" aria-pressed="${f[k] === v}">${t}</button>`;
    return `<h1>Compos méta</h1><p>Patch ${esc(COMPS.patch)}. ${COMPS.comps.length} compos${S.covered ? `, qui couvrent ${S.covered} % des plateaux joués à haut niveau` : ""}. Pour débuter, choisis-en une ou deux et rejoue-les.</p><div class="cta"><a class="btn main" href="#/trouver">Trouver ma compo</a></div>${stale()}${metaMap()}<h2>Classement</h2>
    <div class="filters" role="group" aria-label="Trier"><span class="flabel">Trier par</span>${btn("sort", "tier", "Tier")}${btn("sort", "top4", "Top 4")}${btn("sort", "win", "Winrate")}${btn("sort", "avg", "Placement moyen")}</div>
    <div class="filters" role="group" aria-label="Difficulté"><span class="flabel">Difficulté</span>${["Toutes", "Facile", "Moyen", "Difficile"].map(x => btn("level", x, x)).join("")}</div>
    <div class="filters" role="group" aria-label="Style"><span class="flabel">Style</span>${[["Tous", "Tous"], ["Relances", "Relances 3★"], ["Niveau 8", "Niveau 8"], ["Niveau 9", "Niveau 9"]].map(x => btn("style", ...x)).join("")}</div>
    <p class="muted small" role="status">${rows.length} compo${rows.length > 1 ? "s" : ""}</p>
    <div class="comps">${rows.map(c => compRow(c)).join("")}</div>${listNote(rows)}<p class="small muted">Les tiers sont calculés sur la part de top 4 dans nos parties : S+ dès 58 %, S dès 54 %, A dès 51 %, B dès 48 %. Une compo vue sur moins de ${RARE} plateaux ne dépasse pas A.</p>`;
  },
  compo(c) {
    const s = compStats(c);
    const {items, guess} = compItems(c);
    return `${banner(by.champion[c.carry], `<p class="kick"><span class="tier">${esc(c.tier)}</span> ${rerollTag(c)}${rareTag(c)} ${esc(c.level)}, ${esc(c.style.toLowerCase())}</p><h1>${esc(c.name)}</h1><p>${esc(c.why)}</p>${statBlock(s)}<div class="cta"><a class="btn main" href="#/guide/${esc(c.id)}">Guide par niveau</a></div>`)}${stale()}
    ${levelBlock(c, items)}
    ${starBlock(c)}
    <h2>Objets</h2>${kits(items)}
    ${guess ? `<p class="small muted">Objets suggérés d'après le rôle des champions, non issus de statistiques.</p>` : ""}
    ${augBlock(c)}
    <h2>Plan de jeu</h2><ol class="phases">${c.plan.map(phase).join("")}</ol>
    <div class="cols"><section><h2>Win conditions</h2>${list(c.win, "win")}</section><section><h2>Évite-la si</h2>${list(c.avoid, "lose")}</section></div>
    <p class="small muted">${c.auto ? "Compo repérée automatiquement dans les parties : les champions, les objets et les étoiles sont ceux des plateaux observés. La montée par niveau, le plan et les conditions en sont déduits, ce ne sont pas des statistiques." : `Plan et conditions rédigés pour cette app à partir des compétences et des traits du jeu.${c.deduced ? " Le style de jeu et la difficulté sont estimés d'après le coût du champion principal." : ""}`}</p>${srcNote(s.src)}`;
  },
  champion(c) {
    const [items, why] = bestItems(c), rel = relatedComps("champion", c.id), x = c.stats, hero = HEROES.find(h => h.champion === c.id), st = S.champions && S.champions[c.id];
    const augs = G.augments.filter(a => (a.champs || []).includes(c.id) && !(hero && hero.augment === a.id));
    return `${banner(c, `<p class="kick"><span class="po">${c.cost} PO</span> ${esc(ROLES[c.role] || "")}</p><h1>${esc(c.name)}</h1><div class="chips">${c.traits.map(t => chip("trait", t)).join("")}</div>`)}
    ${change(c.id)}${entityStats("champions", c.id, "champion")}
    <h2>Meilleurs objets</h2><div class="chips">${items.map(i => chip("objet", i)).join("")}</div><p class="small muted">${why}</p>
    ${winBlock(winChampion(c))}${hero ? heroBlock(hero, false) : ""}${compsBlock(st && st.comps, rel, c.name)}${linkedAugments(augs)}
    <h2>${esc(c.ability.name)}</h2><p class="desc">${esc(c.ability.desc)}</p><p class="small muted">Les valeurs séparées par « / » correspondent à 1, 2 et 3 étoiles.</p>
    <div class="scroll"><table><tr><th>PV</th><th>Armure</th><th>Rés. magique</th><th>Attaque</th><th>Vitesse</th><th>Portée</th><th>Mana</th></tr><tr><td>${x.hp ?? "?"}</td><td>${x.armor ?? "?"}</td><td>${x.magicResist ?? "?"}</td><td>${x.damage ?? "?"}</td><td>${x.attackSpeed ? fr(x.attackSpeed, 2) : "?"}</td><td>${x.range ?? "?"}</td><td>${x.initialMana ?? 0} / ${x.mana ?? 0}</td></tr></table></div>`;
  },
  trait(t) {
    const cs = G.champions.filter(c => c.traits.includes(t.id));
    return `${banner(t, `<p class="kick">${esc(sub("trait", t))}</p><h1>${esc(t.name)}</h1>`, false)}${change(t.id)}
    <p class="desc">${esc(t.desc)}</p>${t.rows.length ? list(t.rows) : ""}${entityStats("traits", t.id, "trait")}${winBlock(winTrait(t))}
    <h2>Champions</h2><div class="grid cards">${cs.map(c => tile("champion", c)).join("") || "<p>Aucun champion ne le possède au départ.</p>"}</div>${relBlock(relatedComps("trait", t.id))}${linkedAugments(G.augments.filter(a => a.traits.includes(t.id)))}`;
  },
  objet(i) {
    const makes = G.items.filter(o => o.from.includes(i.id)), users = COMPS.comps.flatMap(c => Object.entries(c.items).filter(([, a]) => a.includes(i.id)).map(([u]) => u)).filter((x, n, a) => a.indexOf(x) === n);
    return `${banner(i, `<p class="kick">${esc(sub("objet", i))}</p><h1>${esc(i.name)}</h1>`, false)}${change(i.id)}<p class="desc">${esc(i.desc)}</p>
    ${i.from.length ? `<h2>Recette</h2><div class="chips">${i.from.map(x => chip("objet", x)).join("")}</div>` : ""}
    ${makes.length ? `<h2>Permet de fabriquer</h2><div class="chips">${makes.map(x => chip("objet", x.id)).join("")}</div>` : ""}
    ${entityStats("items", i.id, "objet")}${winBlock(winItem(i))}${holdersBlock(i)}${users.length ? `<h2>Porteurs dans les compos méta</h2><div class="chips">${users.map(u => chip("champion", u)).join("")}</div>` : ""}`;
  },
  augment(a) {
    const hero = HEROES.find(h => h.augment === a.id);
    return `${banner(a, `<p class="kick">Augment ${esc((TIER[a.tier] || "").toLowerCase())} ${forceTag(a.id)}</p><h1>${esc(a.name)}</h1>`, false)}<p class="desc">${esc(a.desc)}</p>
    ${hero ? heroBlock(hero, true) : ""}${entityStats("augments", a.id, "augment")}${augComps(a).length ? `<h2>Compos qui en profitent le plus</h2><div class="comps">${augComps(a).slice(0, 6).map(x => compRow(x.c, x.why)).join("")}</div>` : ""}${force(a.id) ? AUG_NOTE() : ""}${hero ? "" : winBlock(winAugment(a))}${!hero && (a.champs || []).length ? `<h2>Champions liés</h2><div class="chips">${a.champs.map(x => chip("champion", x)).join("")}</div>` : ""}${a.traits.some(t => by.trait[t]) ? `<h2>Traits associés</h2><div class="chips">${a.traits.map(t => chip("trait", t)).join("")}</div>` : ""}`;
  },
  patch() {
    const g = w => PATCH.changes.filter(c => c.way === w), find = id => ["champion", "trait", "objet"].find(t => by[t][id]);
    const block = (w, t) => `<h2>${t}</h2><ul>${g(w).map(c => { const k = find(c.id); return k ? `<li><a href="${link(k, c.id)}"><b>${esc(by[k][c.id].name)}</b></a> : ${esc(c.note)}</li>` : ""; }).join("")}</ul>`;
    return `<h1>Patch ${esc(PATCH.patch)}</h1><p>Principaux changements du ${esc(PATCH.date)}. Sélection résumée : la liste complète est dans les <a href="${esc(PATCH.source)}" rel="noreferrer">notes officielles de Riot</a>.</p><div class="cols"><section>${block("buff", "Renforcés")}</section><section>${block("nerf", "Affaiblis")}${block("ajusté", "Ajustés")}</section></div>`;
  },
  apprendre() {
    if (state.train) return trainView();
    return learnHome();
  },
  lecon(l) {
    if (l.rank) { keep.set("tft-rank", l.rank.id); return rankPage(l.rank); }
    return l.id === "lexique" ? glossary() : l.id === "carnet" ? notebook() : lesson(l);
  },
};
const change = id => { const c = PATCH.changes.filter(x => x.id === id); return c.length ? `<p>Patch ${esc(PATCH.patch)} : ${c.map(x => `<b class="${x.way}">${{buff: "renforcé", nerf: "affaibli"}[x.way] || "ajusté"}</b>. ${esc(x.note)}.`).join(" ")}</p>` : ""; };
const relBlock = r => r.length ? `<h2>Compos méta liées</h2><div class="comps">${r.map(c => compRow(c)).join("")}</div>${listNote(r)}` : "";

const BROWSE = {
  champions: ["champion", "Champions", [["Tous", () => 1], ...[1,2,3,4,5].map(n => [n + " PO", c => c.cost === n])]],
  traits: ["trait", "Traits : classes et origines", [["Tous", () => 1], ["À paliers", t => t.steps.at(-1)?.n > 1], ["Uniques", t => !(t.steps.at(-1)?.n > 1)]]],
  objets: ["objet", "Objets", [["Complets", i => i.kind === "complet"], ["Composants", i => i.kind === "composant"], ["Emblèmes", i => i.kind === "emblème"], ["Artefacts", i => i.kind === "artefact"], ["Radieux", i => i.kind === "radieux"], ["Autres", i => ["soutien", "spécial"].includes(i.kind)]]],
  augments: ["augment", "Augments", [["Argent", a => a.tier === "Silver"], ["Or", a => a.tier === "Gold"], ["Prismatique", a => a.tier === "Prismatic"], ["Tous", () => 1]]],
};
const SRC = {champions: "champions", traits: "traits", objets: "items", augments: "augments"};
function browse(k, f = state.browse[k] || 0) {
  const [t, title, filters] = BROWSE[k];
  const pool = G[SRC[k]].filter(filters[f][1]), fam = t === "augment" && pool.some(o => family(o) === state.family) ? state.family : "Toutes";
  const rows = pool.filter(o => fam === "Toutes" || family(o) === fam).sort((a, b) => (a.cost || 0) - (b.cost || 0) || (t === "augment" ? (FORCE[force(b.id)] ?? -2) - (FORCE[force(a.id)] ?? -2) : 0) || a.name.localeCompare(b.name, "fr"));
  const fams = t === "augment" ? `<div class="filters" role="group" aria-label="Famille"><span class="flabel">Famille</span>${["Toutes", ...Object.keys(FAMILY), "Autres"].filter(x => x === "Toutes" || pool.some(o => family(o) === x)).map(x => `<button class="btn" data-fam="${x}" aria-pressed="${x === fam}">${x} <span class="n">${x === "Toutes" ? pool.length : pool.filter(o => family(o) === x).length}</span></button>`).join("")}</div>` : "";
  return `<h1>${title}</h1><div class="filters" role="group" aria-label="${t === "augment" ? "Palier" : "Filtrer"}" data-browse="${k}">${t === "augment" ? `<span class="flabel">Palier</span>` : ""}${filters.map((x, i) => `<button class="btn" data-i="${i}" aria-pressed="${i === f}">${x[0]}</button>`).join("")}</div>${fams}<p class="muted small" role="status">${rows.length} résultat${rows.length > 1 ? "s" : ""}${t === "augment" ? ", du plus fort au moins fort" : ""}</p>${t === "augment" && AUGS.patch ? `<p class="small muted">Lettres : force générale au patch ${esc(AUGS.patch)}, selon <a href="${esc(AUGS.source.url)}" rel="noreferrer">${esc(AUGS.source.name)}</a>. C'est leur avis, pas un winrate.</p>` : ""}<div class="grid ${t === "champion" ? "cards" : t === "augment" ? "augcards" : ""}">${rows.map(o => tile(t, o)).join("")}</div>`;
}

// Chemin parcouru, attaché à chaque étape de l'historique du navigateur : il reste juste après un retour, une avance ou un rechargement.
let trail = history.state?.trail || [];
const LISTS = {champions: "tous les champions", traits: "tous les traits", objets: "tous les objets", augments: "tous les augments", compos: "toutes les compos", guide: "Guides par niveau", apprendre: "Apprendre"};
function backBar(k, id) {
  const box = $("#back"), a = box.querySelector("a"), last = trail.at(-1);
  box.hidden = !(id && LISTS[k]); if (box.hidden) return;
  a.href = last ? last.hash || "#/" : "#/" + k;
  a.querySelector("span").textContent = "Retour : " + (last ? last.name : LISTS[k]);
}
// Anciennes adresses, encore présentes dans des liens partagés.
const MOVED = {debuter: "apprendre", trouver: "departs", partie: "guide"};
function walk(from, name) {
  if (history.state?.trail) { trail = history.state.trail; return; }   // étape déjà visitée
  if (!MOVED[from.slice(2).split("/")[0]]) trail = [...trail, {hash: from, name}];
  history.replaceState({trail}, "");
}
function route(focus) {
  const [k = "", raw] = location.hash.replace(/^#\/?/, "").split("/");
  if (MOVED[k]) return location.replace("#/" + MOVED[k] + (raw ? "/" + raw : ""));
  let id = ""; try { id = decodeURIComponent(raw || ""); } catch { /* adresse mal formée */ }
  const type = Object.keys(PATHS).find(t => PATHS[t] === k);
  let html;
  if (id && type) html = by[type][id] ? VIEWS[type](by[type][id]) : `<h1>Fiche introuvable</h1><p>Elle a peut-être disparu avec une mise à jour. Utilise la recherche pour retrouver ce que tu cherches.</p>`;
  else if (k === "departs") html = starts();
  else if (k === "guide") html = by.compo[id] ? guide(by.compo[id]) : guides();
  else if (k === "compos") html = VIEWS.compos();
  else if (BROWSE[k]) html = browse(k);
  else html = (k === "apprendre" || k === "patch" ? VIEWS[k] : VIEWS.home)();
  backBar(k, id);
  const m = $("#main"); m.innerHTML = html; mount();
  document.querySelectorAll("nav a,.play a").forEach(a => a.hash === "#/" + k ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.title = (m.querySelector("h1")?.textContent || "TFT") + " | Premier Top 4";
  m.classList.toggle("enter", !!focus || focus === undefined && !m.dataset.seen); m.dataset.seen = 1;
  if (focus) { scrollTo(0, 0); m.focus({preventScroll: true}); }
  jumpWord();
}

/* ---------- Recherche ---------- */
let hits = [], sel = -1;
function search(q) {
  const f = fold(q); if (!f) return [];
  const words = f.split(" ");
  return INDEX.map(e => {
    if (!words.every(w => e.key.includes(w))) return null;
    const s = e.n === f ? 0 : e.n.startsWith(f) ? 1 : e.en.startsWith(f) ? 2 : (" " + e.n).includes(" " + f) ? 3 : e.n.includes(f) ? 4 : 5;
    return {...e, s};
  }).filter(Boolean).sort((a, b) => a.s - b.s || a.rank - b.rank || a.n.length - b.n.length).slice(0, 12);
}
function show() {
  const q = $("#q").value, box = $("#results");
  hits = search(q); sel = hits.length ? 0 : -1;
  box.hidden = !fold(q); $("#q").setAttribute("aria-expanded", String(!box.hidden));
  box.innerHTML = hits.length ? hits.map((h, i) => `<a role="option" id="r${i}" aria-selected="${i === sel}" tabindex="-1" ${h.o.mot ? `data-word="${h.o.mot}"` : ""} href="${link(h.t, h.o.id)}">${img(h.t === "compo" ? by.champion[h.o.carry] : h.t === "lecon" ? by.champion[h.o.face] : h.t === "mot" ? null : h.o, "s")}<span>${esc(h.o.name)}</span><span>${h.o.label || LABEL[h.t]}${h.t === "champion" ? ", " + h.o.cost + " PO" : h.t === "augment" ? ", " + (TIER[h.o.tier] || "").toLowerCase() : ""}</span></a>`).join("") : `<p>Aucun résultat pour « ${esc(q)} ». Essaie un nom plus court, en français ou en anglais.</p>`;
  mark();
}
function mark() {
  document.querySelectorAll("#results a").forEach((a, i) => { a.setAttribute("aria-selected", String(i === sel)); if (i === sel) a.scrollIntoView({block: "nearest"}); });
  sel >= 0 ? $("#q").setAttribute("aria-activedescendant", "r" + sel) : $("#q").removeAttribute("aria-activedescendant");
}
function close() { $("#results").hidden = true; $("#q").setAttribute("aria-expanded", "false"); $("#q").removeAttribute("aria-activedescendant"); }

// Pages d'Apprendre qui ne sont pas des chapitres : le carnet et un plan par rang.
const PAGES = () => [{id: "carnet", name: "Carnet d'optimisations", face: "DA_Draven19", label: "Page"}, ...LEARN.ranks.list.map(r => ({id: "rang-" + r.id, name: "Progresser en " + r.name, face: "DA_Sona19", label: "Rang", rank: r}))];
function build() {
  const idx = a => Object.fromEntries(a.map(o => [o.id, o]));
  // Compos écrites à la main, puis celles repérées dans les parties : même échelle de tiers pour toutes.
  const known = new Set(G.champions.map(c => c.id)), have = new Set(COMPS.comps.map(c => c.id));
  COMPS.comps.push(...(S.found || []).filter(c => !have.has(c.id) && c.units.every(u => known.has(u))));
  COMPS.comps.forEach(c => { const s = S.comps && S.comps[c.id]; if (s && s.games >= RARE / 2) c.tier = tierOf(s); });
  COMPS.comps.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || compStats(b).top4 - compStats(a).top4);
  by = {champion: idx(G.champions), trait: idx(G.traits), objet: idx(G.items), augment: idx(G.augments), compo: idx(COMPS.comps), lecon: LEARN ? idx([...LEARN.lessons, {id: "lexique", name: "Lexique"}, ...PAGES()]) : {}};
  COMPS.comps.forEach(c => c.units = c.units.filter(u => by.champion[u] || COMPS.set !== G.set));
  if (COMPS.set !== G.set) COMPS.comps = COMPS.comps.filter(c => c.units.every(u => by.champion[u]));
  const add = (t, a, rank) => a.map(o => ({t, o, rank, n: fold(o.name), en: fold(o.en), key: [o.name, o.en].map(x => fold(x) + " " + fold(x).replace(/ /g, "")).join(" ")}));
  INDEX = [...add("champion", G.champions, 0), ...add("compo", COMPS.comps, 2), ...add("trait", G.traits, 1), ...add("objet", G.items, 3), ...add("augment", G.augments, 4), ...(LEARN ? [...add("lecon", [...LEARN.lessons, ...PAGES()], 5), ...add("mot", LEARN.glossary.map(x => ({id: "lexique", name: x.w, mot: wordId(x.w)})), 6)] : [])];
  const d = t => new Date(t * 1000).toLocaleString("fr-FR", {dateStyle: "long", timeStyle: "short"});
  $("#fresh").textContent = `Set ${G.set}, données du jeu en version ${G.version.split("+")[0]}, installées le ${d(G.updated)}. ` + (STATUS.checked ? `Dernière vérification : ${d(STATUS.checked)}. ` : "") + (S.matches ? `Statistiques Riot du ${d(S.updated)}.` : `Statistiques Riot : ${(STATUS.stats || "indisponibles").toLowerCase()}.`);
}
async function load() {
  const get = async (u, fallback) => { try { const r = await fetch(u); if (!r.ok) throw Error(r.status); return await r.json(); } catch (e) { if (fallback === undefined) throw e; return fallback; } };
  [G, COMPS, PATCH, S, STATUS, HEROES, ARTS, TRAIN, AUGS, LEARN] = await Promise.all([get("data/game.json"), get("content/comps.json"), get("content/patch.json"), get("data/stats.json", {}), get("api/status", {}), get("content/heroes.json", []), get("content/artifacts.json", {}), get("content/training.json", null), get("content/augments.json", {}), get("content/lessons.json", null)]);
  LEARN = nbsp(LEARN);
  AUGS.rank = AUGS.set === G.set ? Object.fromEntries(Object.entries(AUGS.tiers || {}).flatMap(([k, l]) => l.map(i => [i, k]))) : {};
  build();
}
// Navigation : l'illustration cliquée devient la bannière, et « retour » retrouve sa place dans la liste.
const seen = {}; history.scrollRestoration = "manual";
let hash = location.hash;
addEventListener("hashchange", () => {
  const from = hash, click = state.click, face = state.face; hash = location.hash; state.click = false; state.face = null;
  seen[from] = scrollY; walk(from, /^#?\/?$/.test(from) ? "Accueil" : document.title.replace(" | Premier Top 4", "")); close(); $("#q").value = "";
  let shown; const go = () => {
    if (shown) return; shown = true; route(true); if (!click) scrollTo(0, seen[hash] || 0);
    const to = click ? $(".banner:not(.plain) .front .art, .livehead .face .art") : [...document.querySelectorAll("#main a")].find(a => a.getAttribute("href") === from)?.querySelector(".art");
    document.querySelectorAll(".vt").forEach(x => x !== to && x.classList.remove("vt")); to?.classList.add("vt"); return to;
  };
  if (!document.startViewTransition || reduced() || document.hidden) return void go()?.classList.remove("vt");
  (click ? face : $(".banner:not(.plain) .front .art, .livehead .face .art"))?.classList.add("vt");
  const t = document.startViewTransition(go); setTimeout(go, 200);   // la page s'affiche même si l'animation tarde
  t.ready.catch(() => {}); t.finished.catch(() => {}).then(() => document.querySelectorAll(".vt").forEach(x => x.classList.remove("vt")));
});
addEventListener("keydown", e => { if (e.key === "/" && !e.target.closest("input,textarea")) { e.preventDefault(); $("#q").focus(); } });
$("#q").addEventListener("input", show);
$("#q").addEventListener("focus", () => $("#q").value && show());
$("#q").addEventListener("keydown", e => {
  if (e.key === "Escape") return close();
  if ($("#results").hidden || !hits.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark(); }
  if (e.key === "Enter") { e.preventDefault(); const h = hits[sel], to = link(h.t, h.o.id); state.word = h.o.mot || ""; $("#q").blur(); if (location.hash === to) { close(); $("#q").value = ""; jumpWord(); } else { state.click = true; location.hash = to; } }
});
$(".skip").addEventListener("click", e => { e.preventDefault(); $("#main").focus(); });
document.addEventListener("click", e => {
  if (e.target.closest("#back a") && trail.length && !e.metaKey && !e.ctrlKey) { e.preventDefault(); close(); return history.back(); }
  const nav = e.target.closest('a[href^="#/"]'); if (nav && !e.metaKey && !e.ctrlKey) { state.click = true; state.face = nav.querySelector(".art"); if (nav.getAttribute("href") === location.hash) state.click = false; }
  const wd = e.target.closest("[data-word]"); if (wd && !e.metaKey && !e.ctrlKey) { state.word = wd.dataset.word; if (wd.getAttribute("href") === location.hash) jumpWord(); }
  if (!e.target.closest(".searchbox")) close();
  else if (e.target.closest("#results a")) close();
  const tb = e.target.closest("[data-train],[data-pick],[data-check],[data-next],[data-quit]"); if (tb) return trainClick(tb);
  const le = e.target.closest("[data-craft],[data-quiz],[data-quizreset],[data-tick],[data-habit]"); if (le) return learnClick(le);
  const lb = e.target.closest("[data-level]"); if (lb) { state.level = +lb.dataset.level; return redraw(`[data-level="${state.level}"]`); }
  const tr = e.target.closest("[data-tr]"); if (tr) return showTrait(tr);
  const fb = e.target.closest("[data-fam]"); if (fb) { state.family = fb.dataset.fam; return redraw(`[data-fam="${state.family}"]`); }
  const b = e.target.closest(".filters button"); if (!b) return;
  const box = b.parentElement, d = b.dataset;
  if (box.dataset.browse) { state.browse[box.dataset.browse] = +d.i; $("#main").innerHTML = browse(box.dataset.browse); $(`.filters [data-i="${d.i}"]`).focus(); }
  else { state.compos[d.k] = d.v; $("#main").innerHTML = VIEWS.compos(); mount(); $(`.filters [data-k="${d.k}"][data-v="${d.v}"]`).focus(); }
});
if (!history.state?.trail) history.replaceState({trail}, "");
load().then(() => route()).catch(() => { $("#main").innerHTML = `<h1>Données indisponibles</h1><p>Vérifie ta connexion, puis recharge la page.</p>`; });
// Vérifie chaque minute s'il y a de nouvelles données, et rafraîchit la page sans la faire défiler.
setInterval(async () => {
  if (document.hidden || !G) return;
  try {
    const before = [S.updated, G.updated].join();
    await load();
    if ([S.updated, G.updated].join() !== before && $("#results").hidden && !$("#main").contains(document.activeElement?.closest("a,button"))) { const y = scrollY; route(); scrollTo(0, y); }
  } catch { /* serveur arrêté : on garde l'affichage actuel */ }
}, 60 * 1000);
// Installation sur téléphone et ouverture hors connexion, pour la version en ligne seulement.
if (location.protocol === "https:" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
