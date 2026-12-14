/* THE WHIP ― Twelve Sessions (internal: coalition)
   Game logic core — Method B (own calculation, user decision 2026-12-14).
   No dependency on the common core socialCore.js.
   Pure logic: usable from the browser (window.WhipCore) and from the
   Node simulation harness (module.exports). Stats are 0-100 integers. */
(function (global) {
"use strict";

var SAVE_KEY = "coalition_save_v1";
var MAX_SESSIONS = 12;
var PASS_LINE = 51;
var TOTAL_SEATS = 100;

/* ---- tuning constants (adjusted via tests/simulate.js measurements) ---- */
var TUNING = {
  alignBase: { ruling: 0.92, coalition: 0.78, outside: 0.62, opposition: 0.30 },
  riskWeight: 0.55,          // yesRatio -= avgRebellionRisk * riskWeight
  billSupportWeight: 0.008,  // yesRatio += (baseSupport - 50) * this
  cabinetWeight: 0.003,      // yesRatio += (cabinetSupport - 50) * this
  noise: 0.05,               // +/- rng noise on yesRatio per faction
  sessionWrathDrift: 1       // every actor's wrath rises at session start
};

var FACTIONS = [
  { id: "fac_civic",    name: "中道改革派",   seats: 30, alignment: "ruling" },
  { id: "fac_industry", name: "産業成長会",   seats: 24, alignment: "coalition" },
  { id: "fac_welfare",  name: "生活連帯党",   seats: 22, alignment: "outside" },
  { id: "fac_shield",   name: "安全保障同盟", seats: 24, alignment: "opposition" }
];

/* Initial stats exactly as listed in the design doc (2026-12-14), section 1.
   Array order is the portrait-sheet order (4 cols x 3 rows, row-major). */
var ACTORS = [
  { id: "saeki",    name: "佐伯 誠一",   role: "領袖",       factionId: "fac_civic",    stats: { wrath: 20, fear: 40, respect: 65, loyalty: 75, ambition: 45 } },
  { id: "kiryu",    name: "桐生 茜",     role: "政調副会長", factionId: "fac_civic",    stats: { wrath: 25, fear: 35, respect: 60, loyalty: 70, ambition: 60 } },
  { id: "kadowaki", name: "門脇 透",     role: "若手幹事",   factionId: "fac_civic",    stats: { wrath: 30, fear: 50, respect: 50, loyalty: 55, ambition: 75 } },
  { id: "kuroda",   name: "黒田 隆司",   role: "領袖",       factionId: "fac_industry", stats: { wrath: 35, fear: 30, respect: 55, loyalty: 55, ambition: 70 } },
  { id: "mizuno",   name: "水野 紗季",   role: "税制担当",   factionId: "fac_industry", stats: { wrath: 30, fear: 45, respect: 60, loyalty: 60, ambition: 50 } },
  { id: "tanabe",   name: "田辺 健",     role: "地方選出",   factionId: "fac_industry", stats: { wrath: 45, fear: 55, respect: 45, loyalty: 50, ambition: 40 } },
  { id: "hasegawa", name: "長谷川 律子", role: "領袖",       factionId: "fac_welfare",  stats: { wrath: 40, fear: 35, respect: 60, loyalty: 45, ambition: 55 } },
  { id: "omori",    name: "大森 悠人",   role: "労働部会",   factionId: "fac_welfare",  stats: { wrath: 55, fear: 40, respect: 45, loyalty: 40, ambition: 60 } },
  { id: "shiraishi",name: "白石 萌",     role: "自治体連携", factionId: "fac_welfare",  stats: { wrath: 25, fear: 45, respect: 65, loyalty: 50, ambition: 35 } },
  { id: "kamiya",   name: "神谷 剛",     role: "党首",       factionId: "fac_shield",   stats: { wrath: 60, fear: 25, respect: 50, loyalty: 30, ambition: 80 } },
  { id: "fujisaki", name: "藤崎 玲奈",   role: "外交委員",   factionId: "fac_shield",   stats: { wrath: 45, fear: 30, respect: 60, loyalty: 35, ambition: 65 } },
  { id: "ando",     name: "安藤 博",     role: "国対委員",   factionId: "fac_shield",   stats: { wrath: 55, fear: 40, respect: 45, loyalty: 35, ambition: 55 } }
];

/* Bills: 16 = 4 categories x 4. b01-b08 are from the delivered prototype;
   b09-b16 were authored implementation-side in the same schema (the design
   doc gives no bill list; user-confirmed 2026-12-14 — see
   IMPLEMENTATION_NOTES.md). deltaByFaction is in percentage points applied
   to that faction's yes ratio; rebelWeight scales rebellion risk. */
var BILLS = [
  { id: "b01", category: "budget",       title: "補正予算案",               isKeyBill: true,  baseSupport: 54, rebelWeight: 1.0, deltaByFaction: { fac_civic: 4,  fac_industry: 2,  fac_welfare: -2, fac_shield: -4 } },
  { id: "b02", category: "deregulation", title: "特区規制緩和法案",         isKeyBill: false, baseSupport: 50, rebelWeight: 1.1, deltaByFaction: { fac_civic: 2,  fac_industry: 6,  fac_welfare: -5, fac_shield: -2 } },
  { id: "b03", category: "welfare",      title: "子育て・介護給付拡充案",   isKeyBill: true,  baseSupport: 53, rebelWeight: 1.0, deltaByFaction: { fac_civic: 3,  fac_industry: -3, fac_welfare: 7,  fac_shield: -3 } },
  { id: "b04", category: "security",     title: "防衛装備調達特措法",       isKeyBill: true,  baseSupport: 48, rebelWeight: 1.2, deltaByFaction: { fac_civic: 1,  fac_industry: 3,  fac_welfare: -6, fac_shield: 8 } },
  { id: "b05", category: "budget",       title: "地方交付税算定見直し",     isKeyBill: false, baseSupport: 52, rebelWeight: 0.9, deltaByFaction: { fac_civic: 3,  fac_industry: 4,  fac_welfare: 2,  fac_shield: -3 } },
  { id: "b06", category: "deregulation", title: "デジタル許認可一括法",     isKeyBill: false, baseSupport: 55, rebelWeight: 0.9, deltaByFaction: { fac_civic: 5,  fac_industry: 5,  fac_welfare: 1,  fac_shield: -1 } },
  { id: "b07", category: "welfare",      title: "地域医療連携推進法",       isKeyBill: false, baseSupport: 54, rebelWeight: 0.9, deltaByFaction: { fac_civic: 4,  fac_industry: 0,  fac_welfare: 6,  fac_shield: 0 } },
  { id: "b08", category: "security",     title: "サイバー防護連携法案",     isKeyBill: true,  baseSupport: 51, rebelWeight: 1.0, deltaByFaction: { fac_civic: 4,  fac_industry: 3,  fac_welfare: -1, fac_shield: 5 } },
  { id: "b09", category: "budget",       title: "本予算案",                 isKeyBill: true,  baseSupport: 53, rebelWeight: 1.1, deltaByFaction: { fac_civic: 4,  fac_industry: 1,  fac_welfare: 0,  fac_shield: -5 } },
  { id: "b10", category: "budget",       title: "国債発行特例法案",         isKeyBill: false, baseSupport: 49, rebelWeight: 1.1, deltaByFaction: { fac_civic: 1,  fac_industry: 3,  fac_welfare: -2, fac_shield: -4 } },
  { id: "b11", category: "deregulation", title: "労働市場改革法案",         isKeyBill: false, baseSupport: 47, rebelWeight: 1.2, deltaByFaction: { fac_civic: 0,  fac_industry: 6,  fac_welfare: -7, fac_shield: -1 } },
  { id: "b12", category: "deregulation", title: "農業参入自由化法案",       isKeyBill: false, baseSupport: 50, rebelWeight: 1.0, deltaByFaction: { fac_civic: 2,  fac_industry: 2,  fac_welfare: -2, fac_shield: -2 } },
  { id: "b13", category: "welfare",      title: "年金給付適正化法案",       isKeyBill: true,  baseSupport: 50, rebelWeight: 1.2, deltaByFaction: { fac_civic: 2,  fac_industry: -2, fac_welfare: 3,  fac_shield: -3 } },
  { id: "b14", category: "welfare",      title: "医療費負担見直し法案",     isKeyBill: false, baseSupport: 48, rebelWeight: 1.1, deltaByFaction: { fac_civic: 1,  fac_industry: -1, fac_welfare: -4, fac_shield: -2 } },
  { id: "b15", category: "security",     title: "情報機関設置法案",         isKeyBill: false, baseSupport: 49, rebelWeight: 1.2, deltaByFaction: { fac_civic: 0,  fac_industry: 1,  fac_welfare: -5, fac_shield: 6 } },
  { id: "b16", category: "security",     title: "領海警備強化法案",         isKeyBill: false, baseSupport: 52, rebelWeight: 1.0, deltaByFaction: { fac_civic: 3,  fac_industry: 2,  fac_welfare: -2, fac_shield: 6 } }
];

var CATEGORIES = {
  budget: "予算", deregulation: "規制緩和", welfare: "福祉", security: "安全保障"
};

var ACTIONS = {
  post_offer:    { name: "ポスト配分",   needsTarget: true,  desc: "対象会派の忠誠が上がり、野心が収まります" },
  rider_clause:  { name: "付帯決議",     needsTarget: true,  desc: "対象会派の反発が下がりますが、他会派の反発が少し上がります" },
  district_grant:{ name: "地元利益誘導", needsTarget: true,  desc: "財政余力を消費し、対象会派の忠誠が上がり警戒が和らぎます", cost: 18 },
  open_debate:   { name: "公開討論",     needsTarget: false, desc: "全会派の信頼が上がり、内閣支持率が動きます" }
};

function clampStat(v) { return Math.max(0, Math.min(100, Math.round(v))); }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

/* Seeded RNG (mulberry32) for reproducible simulation and shuffling. */
function createRng(seed) {
  var a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeRebellionRisk(actor, rebelWeight) {
  var s = actor.stats;
  var raw = 0.25
    + (s.ambition / 100) * 0.28
    + (s.wrath / 100) * 0.25
    - (s.loyalty / 100) * 0.22
    - (s.respect / 100) * 0.12
    + (s.fear / 100) * 0.04;
  raw = 0.25 + (raw - 0.25) * (rebelWeight || 1);
  return Math.max(0.05, Math.min(0.9, raw));
}

function factionOf(state, factionId) {
  return FACTIONS.find(function (f) { return f.id === factionId; });
}
function membersOf(state, factionId) {
  return state.actors.filter(function (a) { return a.factionId === factionId; });
}
function avgRisk(state, factionId, rebelWeight) {
  var m = membersOf(state, factionId);
  var sum = m.reduce(function (acc, a) { return acc + computeRebellionRisk(a, rebelWeight); }, 0);
  return sum / Math.max(1, m.length);
}
function billById(id) { return BILLS.find(function (b) { return b.id === id; }); }

/* Expected yes-ratio for one faction (no noise). bill may be null for a
   no-confidence vote (confidence vote: delta/rebel weight do not apply). */
function expectedYesRatio(state, faction, bill) {
  var risk = avgRisk(state, faction.id, bill ? bill.rebelWeight : 1);
  var r = TUNING.alignBase[faction.alignment]
    - risk * TUNING.riskWeight
    + (state.cabinetSupport - 50) * TUNING.cabinetWeight;
  if (bill) {
    r += (bill.baseSupport - 50) * TUNING.billSupportWeight;
    r += ((bill.deltaByFaction && bill.deltaByFaction[faction.id]) || 0) / 100;
  }
  return clamp01(r);
}
function expectedYesSeats(state, bill) {
  var out = {};
  var total = 0;
  for (var i = 0; i < FACTIONS.length; i++) {
    var f = FACTIONS[i];
    var seats = Math.round(f.seats * expectedYesRatio(state, f, bill));
    out[f.id] = seats; total += seats;
  }
  out.total = total;
  return out;
}

function createGame(rng) {
  rng = rng || Math.random;
  var ids = BILLS.map(function (b) { return b.id; });
  for (var i = ids.length - 1; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1));
    var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
  }
  return {
    version: 1,
    session: 0,               // sessions completed
    phase: "lobby",            // lobby | result | ended
    status: "running",         // running | victory | defeat
    endReason: null,
    actors: deepClone(ACTORS),
    cabinetSupport: 52,
    fiscalRoom: 100,
    failedKeyBills: 0,
    debateCount: 0,
    passedBills: [],
    billQueue: ids.slice(0, MAX_SESSIONS),
    currentBillId: null,
    currentIsNoConfidence: false,
    actedThisSession: false,
    lastVote: null,
    log: []
  };
}

/* Begin the next session: drift, then either a no-confidence motion
   (implementation-side rule, user-confirmed 2026-12-14:
   cabinetSupport <= 30 at session start)
   or the next bill from the queue. */
function startSession(state) {
  if (state.status !== "running") return state;
  state.session += 1;
  state.actedThisSession = false;
  state.lastVote = null;
  for (var i = 0; i < state.actors.length; i++) {
    var a = state.actors[i];
    a.stats.wrath = clampStat(a.stats.wrath + TUNING.sessionWrathDrift);
  }
  if (state.cabinetSupport <= 30) {
    state.currentIsNoConfidence = true;
    state.currentBillId = null;
    state.log.push("第" + state.session + "会期：内閣支持率の低下を受け、野党が内閣不信任案を提出しました。");
  } else {
    state.currentIsNoConfidence = false;
    state.currentBillId = state.billQueue[state.session - 1];
    var bill = billById(state.currentBillId);
    state.log.push("第" + state.session + "会期：法案「" + bill.title + "」（" + CATEGORIES[bill.category] + (bill.isKeyBill ? "・重要法案" : "") + "）を上程しました。");
  }
  state.phase = "lobby";
  return state;
}

function applyFactionDelta(state, factionId, delta) {
  for (var i = 0; i < state.actors.length; i++) {
    var a = state.actors[i];
    if (a.factionId !== factionId) continue;
    for (var k in delta) a.stats[k] = clampStat(a.stats[k] + delta[k]);
  }
}

function applyAction(state, actionId, targetFactionId) {
  if (state.status !== "running" || state.phase !== "lobby" || state.actedThisSession) return false;
  var act = ACTIONS[actionId];
  if (!act) return false;
  if (act.needsTarget && !factionOf(state, targetFactionId)) return false;
  if (actionId === "district_grant" && state.fiscalRoom < ACTIONS.district_grant.cost) return false;

  if (actionId === "post_offer") {
    applyFactionDelta(state, targetFactionId, { loyalty: 10, ambition: -10 });
    state.log.push("根回し［ポスト配分］：" + factionOf(state, targetFactionId).name + " の忠誠 +10／野心 -10");
  } else if (actionId === "rider_clause") {
    applyFactionDelta(state, targetFactionId, { wrath: -14 });
    for (var i = 0; i < FACTIONS.length; i++) {
      if (FACTIONS[i].id !== targetFactionId) applyFactionDelta(state, FACTIONS[i].id, { wrath: 2 });
    }
    state.log.push("根回し［付帯決議］：" + factionOf(state, targetFactionId).name + " の反発 -14（他会派 +2）");
  } else if (actionId === "district_grant") {
    state.fiscalRoom -= ACTIONS.district_grant.cost;
    applyFactionDelta(state, targetFactionId, { loyalty: 8, fear: -5 });
    state.log.push("根回し［地元利益誘導］：" + factionOf(state, targetFactionId).name + " の忠誠 +8／警戒 -5（財政余力 " + state.fiscalRoom + "）");
  } else if (actionId === "open_debate") {
    /* Diminishing returns: from the 4th debate on, the public tires of it. */
    var fresh = (state.debateCount || 0) < 3;
    var respectGain = fresh ? 2 : 1;
    var supportGain = fresh ? 2 : 0;
    for (var j = 0; j < state.actors.length; j++) {
      state.actors[j].stats.respect = clampStat(state.actors[j].stats.respect + respectGain);
    }
    applyFactionDelta(state, "fac_shield", { wrath: 2 });
    state.cabinetSupport = clampStat(state.cabinetSupport + supportGain);
    state.debateCount = (state.debateCount || 0) + 1;
    state.log.push("根回し［公開討論］：全会派の信頼 +" + respectGain + "／野党の反発 +2／内閣支持率 +" + supportGain + "（" + state.cabinetSupport + "）");
  }
  state.actedThisSession = true;
  return true;
}

/* Resolve the vote for the current session. rng is injected. */
function resolveVote(state, rng) {
  if (state.status !== "running" || state.phase !== "lobby") return null;
  rng = rng || Math.random;
  var bill = state.currentIsNoConfidence ? null : billById(state.currentBillId);
  var perFaction = {};
  var total = 0;
  for (var i = 0; i < FACTIONS.length; i++) {
    var f = FACTIONS[i];
    var ratio = clamp01(expectedYesRatio(state, f, bill) + (rng() - 0.5) * 2 * TUNING.noise);
    var seats = Math.round(f.seats * ratio);
    perFaction[f.id] = seats; total += seats;
  }
  var passed = total >= PASS_LINE;
  var vote = { total: total, perFaction: perFaction, passed: passed, noConfidence: state.currentIsNoConfidence, billId: state.currentBillId };
  state.lastVote = vote;

  if (state.currentIsNoConfidence) {
    if (passed) {
      state.cabinetSupport = clampStat(state.cabinetSupport + 5);
      state.log.push("不信任案は賛成（内閣支持）" + total + "議席で否決されました。政権は持ちこたえました。");
    } else {
      state.status = "defeat";
      state.endReason = "NO_CONFIDENCE_PASSED";
      state.log.push("内閣不信任案が可決されました（内閣支持 " + total + "議席）。内閣は総辞職します。");
    }
  } else if (passed) {
    state.passedBills.push(bill.id);
    state.cabinetSupport = clampStat(state.cabinetSupport + 3);
    if (bill.category === "budget") state.fiscalRoom = Math.min(100, state.fiscalRoom + 8);
    state.log.push("採決：賛成 " + total + " 議席で法案「" + bill.title + "」は可決しました。");
  } else {
    state.cabinetSupport = clampStat(state.cabinetSupport - 5);
    if (bill.isKeyBill) state.failedKeyBills += 1;
    state.log.push("採決：賛成 " + total + " 議席で法案「" + bill.title + "」は否決されました。" + (bill.isKeyBill ? "（重要法案の否決 " + state.failedKeyBills + " 回目）" : ""));
    if (state.failedKeyBills >= 2) {
      state.status = "defeat";
      state.endReason = "KEY_BILL_REJECTED_TWICE";
      state.log.push("重要法案の否決が2回に達し、政権は維持できなくなりました。");
    }
  }

  if (state.status === "running" && state.session >= MAX_SESSIONS) {
    state.status = "victory";
    state.endReason = "FULL_TERM_COMPLETED";
    state.log.push("全12会期を乗り切り、政権を維持しました。");
  }
  state.phase = state.status === "running" ? "result" : "ended";
  return vote;
}

function serialize(state) { return JSON.stringify(state); }
function deserialize(json) {
  var s = typeof json === "string" ? JSON.parse(json) : json;
  if (!s || s.version !== 1 || !Array.isArray(s.actors) || s.actors.length !== 12) return null;
  return s;
}

var api = {
  SAVE_KEY: SAVE_KEY, MAX_SESSIONS: MAX_SESSIONS, PASS_LINE: PASS_LINE, TOTAL_SEATS: TOTAL_SEATS,
  TUNING: TUNING, FACTIONS: FACTIONS, ACTORS: ACTORS, BILLS: BILLS, CATEGORIES: CATEGORIES, ACTIONS: ACTIONS,
  createRng: createRng, computeRebellionRisk: computeRebellionRisk, avgRisk: avgRisk,
  expectedYesRatio: expectedYesRatio, expectedYesSeats: expectedYesSeats,
  createGame: createGame, startSession: startSession, applyAction: applyAction, resolveVote: resolveVote,
  serialize: serialize, deserialize: deserialize, billById: billById
};
if (typeof module !== "undefined" && module.exports) module.exports = api;
global.WhipCore = api;
})(typeof window !== "undefined" ? window : globalThis);
