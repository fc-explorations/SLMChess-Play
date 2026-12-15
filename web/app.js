"use strict";

// Use the same knight for the browser tab and the game header.
const favicon = document.createElement("link");
favicon.rel = "icon";
const brandArtwork = document.querySelector(".brand-mark").src;
document.head.append(favicon);

const el = id => document.getElementById(id);
const board = el("board");
const modeSelect = el("mode");
const whiteSelect = el("white-tier");
const blackSelect = el("black-tier");
const promotion = el("promotion");
const settings = el("settings");
const settingsButton = el("open-settings");
const setupToggle = el("setup-toggle");
const variety = el("move-variety");
const varietyKey = "slmchess-move-variety";
const evaluationToggle = el("evaluation-toggle");
const evaluationBar = el("position-evaluation");
const evaluationScore = el("evaluation-score");
const evaluationCache = new Map();
const evaluationKey = "slmchess-evaluation";
let evaluationPending = false;
let evaluationWanted = null;
let evaluationTimer = null;
let evaluationError = null;
let lastEvaluation = null;
try { evaluationToggle.checked = localStorage.getItem(evaluationKey) === "on"; } catch {}
evaluationToggle.addEventListener("change", () => {
  try { localStorage.setItem(evaluationKey, evaluationToggle.checked ? "on" : "off"); } catch {}
  evaluationError = null;
  renderEvaluation();
});
const lookahead = el("tactical-lookahead");
const lookaheadKey = "slmchess-tactical-lookahead";
try { lookahead.checked = localStorage.getItem(lookaheadKey) !== "off"; } catch {}
lookahead.addEventListener("change", () => {
  try { localStorage.setItem(lookaheadKey, lookahead.checked ? "on" : "off"); } catch {}
});
try {
  const saved = Number(localStorage.getItem(varietyKey));
  if (Number.isInteger(saved) && saved >= Number(variety.min) && saved <= Number(variety.max)) {
    variety.value = String(saved);
  }
} catch {}
function showVariety() {
  el("variety-value").value = variety.value;
  const progress = (Number(variety.value) - Number(variety.min)) / (Number(variety.max) - Number(variety.min));
  variety.style.setProperty("--variety-progress", String(progress));
}
showVariety();
variety.addEventListener("input", () => {
  showVariety();
  try { localStorage.setItem(varietyKey, variety.value); } catch {}
});
setupToggle.addEventListener("click", () => {
  setupToggle.setAttribute("aria-expanded", String(setupToggle.getAttribute("aria-expanded") !== "true"));
});
const themeToggle = el("theme-toggle");
function applyTheme(theme) {
  favicon.href = brandArtwork + (theme === "dark" ? "#dark" : "");
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "light" ? "#f6f7f3" : "#171a17";
  themeToggle.checked = theme === "dark";
}
applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
settingsButton.addEventListener("click", () => settings.showModal());
settings.addEventListener("close", () => settingsButton.focus());
// Older browsers retarget backdrop events to the dialog without light-dismiss support.
if (!("closedBy" in settings)) {
  const onBackdrop = event => {
    const rect = settings.getBoundingClientRect();
    return event.target === settings && (event.clientX < rect.left || event.clientX >= rect.right ||
      event.clientY < rect.top || event.clientY >= rect.bottom);
  };
  let startedOutside = false;
  settings.addEventListener("pointerdown", event => { startedOutside = onBackdrop(event); });
  settings.addEventListener("pointercancel", () => { startedOutside = false; });
  settings.addEventListener("click", event => {
    if (settings.open && startedOutside && onBackdrop(event)) settings.close();
    startedOutside = false;
  });
  settings.addEventListener("close", () => { startedOutside = false; });
}

themeToggle.addEventListener("change", () => {
  const theme = themeToggle.checked ? "dark" : "light";
  applyTheme(theme);
  try { localStorage.setItem("slmchess-theme", theme); } catch {}
});

const paletteChoices = [...settings.querySelectorAll('input[name="board-palette"]')];
function applyPalette(value) {
  const selected = paletteChoices.find(choice => choice.value === value) || paletteChoices.find(choice => choice.defaultChecked);
  document.documentElement.dataset.boardPalette = selected.value;
  selected.checked = true;
}
let storedPalette = null;
try { storedPalette = localStorage.getItem("slmchess-board-palette"); } catch {}
applyPalette(storedPalette);
settings.addEventListener("change", event => {
  if (!paletteChoices.includes(event.target)) return;
  applyPalette(event.target.value);
  try { localStorage.setItem("slmchess-board-palette", event.target.value); } catch {}
});

const tiers = ["weak", "medium", "strong"];
const tierName = tier => ({weak:"Easy", medium:"Medium", strong:"Strong"})[tier] || modelList.find(model => model.tier === tier)?.label || "computer";
const titleCase = value => value.charAt(0).toUpperCase() + value.slice(1);
const pieceNames = {K:"king", Q:"queen", R:"rook", B:"bishop", N:"knight", P:"pawn"};
const opposite = side => side === "white" ? "black" : "white";
const isWhite = code => code === code.toUpperCase();

const artwork = {classic: "chessnut", modern: "silhouette", graphic: "graphic", merida: "merida"};
const availablePieceSets = new Set(Object.keys(artwork));
let pieceSet = "classic";
try {
  const saved = localStorage.getItem("slmchess-piece-set");
  if (saved === "letters") pieceSet = "graphic";
  else if (availablePieceSets.has(saved)) pieceSet = saved;
} catch {}
const pieceSetOptions = [...settings.querySelectorAll('input[name="pieces"]')];

function pieceNode(code, style = pieceSet) {
  const glyph = document.createElement("span");
  const key = code.toUpperCase();
  const side = isWhite(code) ? "white" : "black";
  glyph.className = "piece " + side + " piece-" + style;
  glyph.setAttribute("aria-hidden", "true");
  const image = document.createElement("img");
  image.className = "piece-art";
  image.alt = "";
  image.draggable = false;
  image.src = "/pieces/" + artwork[style] + "/" + (side === "white" ? "w" : "b") + key + ".svg";
  glyph.append(image);
  return glyph;
}

function applyPieceSet(style) {
  if (!availablePieceSets.has(style)) return;
  pieceSet = style;
  for (const option of pieceSetOptions) option.checked = option.value === style;
}
applyPieceSet(pieceSet);
for (const preview of settings.querySelectorAll("[data-piece-preview]")) {
  const style = preview.dataset.piecePreview;
  preview.append(pieceNode("N", style), pieceNode("p", style));
}
settings.addEventListener("change", event => {
  if (!pieceSetOptions.includes(event.target)) return;
  applyPieceSet(event.target.value);
  try { localStorage.setItem("slmchess-piece-set", pieceSet); } catch {}
  renderBoard();
});


let modelList = [];
let position = null;
let game = null;
let orientation = "white";
let selectedSquare = null;
let keyboardSquare = "e2";
let running = false;
let busy = false;
let loadingModels = false;
let timer = null;
let errorText = "";
let promotionMoves = [];
let snapshots = [];
let reviewPly = null;
let reviewTimer = null;
let boardMotion = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches && boardMotion) finishMotion(boardMotion);
});

const displayedPosition = () => reviewPly === null ? position : snapshots[reviewPly];
function stopReplay() {
  if (reviewTimer !== null) clearTimeout(reviewTimer);
  reviewTimer = null;
}
function showPly(ply) {
  if (busy || !position || !snapshots[ply]) return;
  const from = displayedPosition();
  pause();
  selectedSquare = null;
  reviewPly = ply;
  animateMove(from, displayedPosition());
  render();
  const active = el("history-body").querySelector('[aria-current="step"]');
  const list = el("history-scroll");
  if (active) {
    const row = active.getBoundingClientRect(), area = list.getBoundingClientRect();
    const visibleTop = area.top + el("history").tHead.offsetHeight;
    if (row.top < visibleTop) list.scrollTop -= visibleTop - row.top;
    if (row.bottom > area.bottom) list.scrollTop += row.bottom - area.bottom;
  } else if (ply === 0) list.scrollTop = 0;
}
function goLive() {
  if (busy) return;
  stopReplay();
  reviewPly = null;
  selectedSquare = null;
  errorText = "";
  render();
  schedule();
}
function replayTick() {
  if (reviewPly === null || reviewPly >= position.moves.length) {
    stopReplay();
    renderReplay();
    return;
  }
  reviewTimer = setTimeout(() => {
    showPly(reviewPly + 1);
    replayTick();
  }, 520);
}
function renderReplay() {
  const latest = position?.moves.length || 0;
  const playing = reviewTimer !== null;
  el("replay-bar").hidden = !latest;
  el("replay-first").disabled = busy || reviewPly === 0;
  el("replay-back").disabled = busy || (reviewPly ?? latest) === 0;
  const next = el("replay-next");
  next.disabled = busy || reviewPly === null;
  next.title = reviewPly === latest ? "Return to live game" : "Next move";
  next.setAttribute("aria-label", next.title);
  el("replay-play").disabled = busy;
  el("replay-play").querySelector("use").setAttribute("href", playing ? "#pause-icon" : "#play-icon");
  el("replay-play").title = playing ? "Pause replay" : "Replay";
  el("replay-play").setAttribute("aria-label", el("replay-play").title);
}


async function request(endpoint, data) {
  const response = await fetch("/api/" + endpoint, data === undefined ? {} : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The local server didn't return game data.");
  }
  if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "The server could not complete that action.");
  return result;
}

const opponentIcons = {
  weak:"#pawn-icon", medium:"#bishop-icon", strong:"#queen-icon",
  "stockfish-easy":"#stockfish-easy-icon",
  "stockfish-medium":"#stockfish-medium-icon",
  "stockfish-strong":"#stockfish-strong-icon",
};

function opponentOptionIcon(tier) {
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  icon.setAttribute("class", "opponent-option-icon" + (tier.startsWith("stockfish-") ? " engine-option-icon" : ""));
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", opponentIcons[tier]);
  icon.append(use);
  return icon;
}

function opponentOption(tier, family, difficulty, band, enabled, fallback = "") {
  const fullLabel = [family, difficulty, band ? `Elo ${band[0]} – ${band[1]}` : "", fallback].filter(Boolean).join(" ");
  const option = new Option(fullLabel, tier);
  option.disabled = !enabled;
  const familyLabel = document.createElement("span");
  familyLabel.className = "opponent-family" + (family === "SLM" ? " opponent-family-slm" : "");
  familyLabel.textContent = family;
  const skill = document.createElement("span");
  skill.className = "model-name";
  skill.textContent = difficulty + (fallback ? " " + fallback : "");
  option.replaceChildren(opponentOptionIcon(tier), familyLabel, " ", skill);
  option.className = "opponent-row";
  if (band) {
    const range = document.createElement("span");
    range.className = "model-elo";
    range.title = "Training-player Elo range, not a measured model rating";
    for (const [part, value] of [["label", "Elo"], ["min", band[0]], ["dash", "–"], ["max", band[1]]]) {
      const entry = document.createElement("span");
      entry.className = "model-elo-" + part;
      entry.textContent = value;
      range.append(entry, " ");
    }
    option.append(" ", range);
  }
  return option;
}

function modelsForSettings(select, preferred) {
  const previous = select.value || preferred;
  const byTier = new Map(modelList.map(model => [model.tier, model]));
  for (const option of select.querySelectorAll("option, hr")) option.remove();
  for (const tier of tiers) {
    const model = byTier.get(tier);
    const band = model?.available && Array.isArray(model.band) && model.band.length === 2 ? model.band : null;
    const difficulty = {weak:"Easy", medium:"Medium", strong:"Strong"}[tier];
    select.add(opponentOption(tier, "SLM", difficulty, band, !!model?.available, model?.available ? "" : "(not trained)"));
  }
  const engineOptions = modelList.filter(model => model.tier.startsWith("stockfish-"));
  if (engineOptions.length) {
    select.append(document.createElement("hr"));
    if (engineOptions.some(model => model.available)) {
      for (const model of engineOptions) {
        const difficulty = model.label.slice("Stockfish ".length);
        select.add(opponentOption(model.tier, "Stockfish", difficulty, null, !!model.available));
      }
    } else {
      const option = new Option("Stockfish (not installed)", "");
      option.disabled = true;
      select.add(option);
    }
  }
  if (byTier.get(previous)?.available) select.value = previous;
  else select.value = modelList.find(model => model.available)?.tier || "";
}
function renderTierIcons() {
  for (const select of [whiteSelect, blackSelect]) {
    const icon = select.closest(".field").querySelector(".tier-icon");
    icon.hidden = !opponentIcons[select.value];
    icon.classList.toggle("engine-tier-icon", select.value.startsWith("stockfish-"));
    icon.querySelector("use").setAttribute("href", opponentIcons[select.value] || "");
  }
}
function renderSettings() {
  renderTierIcons();
  el("new-game").disabled = busy || loadingModels;
  const mode = modeSelect.value;
  el("white-field").hidden = mode === "human-white";
  el("black-field").hidden = mode === "human-black";
  el("white-field").querySelector("span").textContent = mode === "computer" ? "White" : "Computer";
  el("black-label").textContent = mode === "computer" ? "Black" : "Computer";
  el("model-hint").textContent = !loadingModels && !modelList.some(model => model.available)
    ? "No trained models" : "";
}
async function refreshModels() {
  loadingModels = true;
  renderSettings();
  try {
    modelList = (await request("models")).models;
    modelsForSettings(whiteSelect, "medium");
    modelsForSettings(blackSelect, "medium");
    errorText = "";
  } catch (error) {
    errorText = error.message;
  } finally {
    loadingModels = false;
    renderSettings();
    render();
  }
}
function available(tier) {
  return !!modelList.find(model => model.tier === tier && model.available);
}
function humanSide() {
  return game?.mode === "human-white" ? "white" : game?.mode === "human-black" ? "black" : null;
}
function tierToPlay(from = position) {
  return game?.[from?.turn];
}
function humanTurn() {
  return reviewPly === null && !!position && !position.result && position.turn === humanSide();
}
function canPlayModel(from = position) {
  return !!from && !from.result && from.turn !== humanSide() && available(tierToPlay(from));
}
function canPlayBoard() {
  const shown = displayedPosition();
  if (positionDraft || busy || !shown || shown.result) return false;
  return reviewPly !== null ? shown.turn === orientation : humanTurn();
}
function legalFrom(square) {
  return displayedPosition()?.legal?.filter(move => move.slice(0,2) === square) || [];
}
function buttonForSquare(square) {
  return board.querySelector('[data-square="' + square + '"]');
}
function finishMotion(motion) {
  if (boardMotion !== motion) return;
  boardMotion = null;
  motion.layer.remove();
  for (const square of board.querySelectorAll(".piece-arriving")) square.classList.remove("piece-arriving");
  for (const animation of motion.animations) animation.cancel();
}

function boardCoordinates(square) {
  const white = orientation === "white";
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return white ? [file, 7 - rank] : [7 - file, rank];
}

function animateMove(before, after, duration = 210) {
  if (boardMotion) finishMotion(boardMotion);
  if (reducedMotion.matches || !before || !after?.last_move ||
      after.moves.length !== before.moves.length + 1 ||
      typeof Element.prototype.animate !== "function") return;

  const start = after.last_move.slice(0, 2), end = after.last_move.slice(2, 4);
  const piece = before.pieces[start];
  if (!piece || !after.pieces[end]) return;
  const layer = document.createElement("div");
  layer.className = "move-layer";
  layer.setAttribute("aria-hidden", "true");
  const arriving = new Set();
  const travelling = [];
  function addPiece(code, from, to) {
    const [x, y] = boardCoordinates(from);
    const tile = document.createElement("div");
    tile.className = to ? "move-tile moving" : "move-tile captured";
    tile.style.left = (x * 12.5) + "%";
    tile.style.top = (y * 12.5) + "%";
    tile.append(pieceNode(code));
    layer.append(tile);
    if (to) {
      const [endX, endY] = boardCoordinates(to);
      travelling.push({tile, transform: `translate(${(endX - x) * 100}%, ${(endY - y) * 100}%)`});
      arriving.add(to);
    }
  }

  // A captured man remains below the travelling piece until landing.
  // For en passant, the captured pawn is on the mover's old rank.
  let captured = end;
  if (piece.toLowerCase() === "p" && start[0] !== end[0] && !before.pieces[end]) {
    captured = end[0] + start[1];
  }
  if (before.pieces[captured] && isWhite(before.pieces[captured]) !== isWhite(piece)) {
    addPiece(before.pieces[captured], captured);
  }
  addPiece(piece, start, end);
  if (piece.toLowerCase() === "k" && Math.abs(start.charCodeAt(0) - end.charCodeAt(0)) === 2) {
    const kingSide = end[0] === "g";
    const rookFrom = (kingSide ? "h" : "a") + start[1];
    const rookTo = (kingSide ? "f" : "d") + start[1];
    if (before.pieces[rookFrom] && after.pieces[rookTo]) addPiece(before.pieces[rookFrom], rookFrom, rookTo);
  }

  boardMotion = {after, orientation, pieceSet, layer, arriving, travelling, duration, animations:[]};
}

function startMotion(motion) {
  if (motion.animations.length) return;
  motion.animations = motion.travelling.map(({tile, transform}) => tile.animate(
    [{transform:"translate(0, 0)"}, {transform}],
    {duration:motion.duration, easing:"cubic-bezier(.25,.7,.3,1)", fill:"forwards"}
  ));
  Promise.allSettled(motion.animations.map(animation => animation.finished)).then(() => finishMotion(motion));
}

function renderMaterial(position) {
  for (const [id, side] of [["top-material", opposite(orientation)], ["bottom-material", orientation]]) {
    const row = el(id);
    const entry = position?.material?.[side];
    row.dataset.side = side;
    if (!entry) {
      row.removeAttribute("aria-label");
      row.replaceChildren();
      continue;
    }
    const lead = entry.points - position.material[opposite(side)].points;
    const label = titleCase(side);
    const captures = entry.captured.map(code => pieceNames[code.toUpperCase()]);
    row.setAttribute("aria-label", label + " captured: " + (captures.join(", ") || "none") +
      ". " + entry.points + " material points" + (lead > 0 ? ", ahead by " + lead : "") + ".");
    const score = document.createElement("span");
    score.className = "material-score";
    score.textContent = entry.points + " pts";
    score.title = label + " material remaining";
    const icons = entry.captured.map(code => pieceNode(code));
    if (lead > 0) {
      const advantage = document.createElement("span");
      advantage.className = "material-lead";
      advantage.textContent = "+" + lead;
      advantage.title = label + " material advantage";
      row.replaceChildren(...icons, score, advantage);
    } else row.replaceChildren(...icons, score);
  }
}

function setEvaluationLabel(label) {
  if (evaluationScore.textContent === label) return;
  const number = label.match(/^([+−]?\d+)\.(\d+)$/);
  if (!number) {
    evaluationScore.textContent = label;
    return;
  }
  const whole = document.createElement("span");
  whole.className = "evaluation-whole";
  whole.textContent = number[1];
  const fraction = document.createElement("span");
  fraction.className = "evaluation-fraction";
  fraction.textContent = number[2];
  evaluationScore.replaceChildren(whole, ".", fraction);
}

function renderEvaluation() {
  const shown = displayedPosition();
  const engineAvailable = modelList.some(model => model.tier.startsWith("stockfish-") && model.available);
  evaluationToggle.disabled = !engineAvailable;
  el("evaluation-hint").textContent = engineAvailable
    ? "Positive favors White; negative favors Black."
    : "Install local Stockfish to evaluate positions.";
  evaluationBar.hidden = !engineAvailable || !evaluationToggle.checked || !shown || !!positionDraft;
  if (evaluationBar.hidden) {
    evaluationWanted = null;
    clearTimeout(evaluationTimer);
    evaluationTimer = null;
    return;
  }
  const side = humanSide() || "white";
  evaluationBar.dataset.player = side;
  evaluationBar.dataset.origin = side === orientation ? "bottom" : "top";
  // Only the fill follows the player; the engine score is already White-relative.
  const playerSign = side === "white" ? 1 : -1;
  const key = JSON.stringify([shown.initial_fen, shown.moves]);
  const exact = shown.result ? {result:shown.result} : evaluationCache.get(key);
  const canReuse = !exact && reviewPly === null && lastEvaluation?.fen === shown.initial_fen
    && lastEvaluation.moves.length < shown.moves.length
    && lastEvaluation.moves.every((move, i) => move === shown.moves[i]);
  const value = exact || (canReuse ? lastEvaluation.value : null);
  evaluationBar.classList.toggle("evaluation-updating", !!canReuse);
  let label = evaluationError === key ? "–" : "…";
  let share = 50;
  if (value?.result) {
    const balance = value.result === "1-0" ? playerSign : value.result === "0-1" ? -playerSign : 0;
    label = balance > 0 ? "Win" : balance < 0 ? "Loss" : "Draw";
    share = 50 + balance * 50;
  } else if (Number.isInteger(value?.mate)) {
    const mate = value.mate;
    label = (mate < 0 ? "−" : "") + "M" + Math.abs(mate);
    share = playerSign * mate < 0 ? 2 : 98;
  } else if (Number.isFinite(value?.cp)) {
    const pawns = Math.sign(value.cp) * Math.round(Math.abs(value.cp) / 10) / 10;
    label = (pawns > 0 ? "+" : pawns < 0 ? "−" : "") + Math.abs(pawns).toFixed(1);
    share = 50 + 48 * Math.tanh(playerSign * value.cp / 400);
  }
  evaluationBar.style.setProperty("--evaluation-share", share + "%");
  setEvaluationLabel(label);
  const hint = label === "…" ? "Evaluating" : label === "–" ? "Evaluation unavailable" : label;
  evaluationBar.title = (value?.result ? "Game result for " + titleCase(side) : "Stockfish evaluation (White’s perspective)") + ": " + hint
    + (canReuse ? " (last evaluated position)" : "");
  evaluationBar.setAttribute("aria-label", evaluationBar.title);
  if (exact || evaluationError === key) {
    evaluationWanted = null;
    clearTimeout(evaluationTimer);
    evaluationTimer = null;
  } else {
    evaluationWanted = {key, moves:shown.moves, fen:shown.initial_fen};
    // Sample the latest position without postponing forever during fast play.
    if (!evaluationPending && evaluationTimer === null) evaluationTimer = setTimeout(fetchEvaluation, 40);
  }
}
async function fetchEvaluation() {
  evaluationTimer = null;
  if (evaluationPending || !evaluationWanted) return;
  const target = evaluationWanted;
  evaluationPending = true;
  try {
    const value = await request("evaluation", {moves:target.moves, fen:target.fen});
    lastEvaluation = {...target, value};
    evaluationCache.set(target.key, value);
    if (evaluationCache.size > 256) evaluationCache.delete(evaluationCache.keys().next().value);
  } catch {
    evaluationError = target.key;
  } finally {
    evaluationPending = false;
    renderEvaluation();
  }
}

function renderBoard() {
  renderEvaluation();
  const position = positionDraft ? {pieces: positionDraft.pieces, turn: positionDraft.turn === "w" ? "white" : "black"} : displayedPosition();
  renderMaterial(position);
  if (boardMotion && (boardMotion.after !== position || boardMotion.orientation !== orientation ||
      boardMotion.pieceSet !== pieceSet)) finishMotion(boardMotion);
  const motion = boardMotion;
  for (const [id, side] of [["top-seat", opposite(orientation)], ["bottom-seat", orientation]]) {
    const seat = el(id);
    seat.hidden = !position;
    if (!position) continue;
    seat.dataset.turn = String(!position.result && position.turn === side);
    const dot = document.createElement("span");
    dot.className = "seat-dot " + side;
    dot.setAttribute("aria-hidden","true");
    const player = side === humanSide() ? "You" : game?.[side] ? tierName(game[side]) + (game[side].startsWith("stockfish-") ? "" : " model") : "No model";
    const label = document.createElement("span");
    label.className = "seat-label";
    label.textContent = titleCase(side) + " · " + player;
    seat.title = label.textContent;
    seat.setAttribute("aria-label", label.textContent);
    seat.replaceChildren(dot, label);
  }
  if (!position) return;
  const focusSquare = document.activeElement?.dataset.square;
  const files = (orientation === "white" ? "abcdefgh" : "hgfedcba").split("");
  const ranks = (orientation === "white" ? "87654321" : "12345678").split("");
  const fragment = document.createDocumentFragment();
  const last = position.last_move;
  const targets = new Set(canPlayBoard() ? legalFrom(selectedSquare).map(move => move.slice(2,4)) : []);
  for (const [row, rank] of ranks.entries()) for (const [col, file] of files.entries()) {
    const square = file + rank;
    const code = position.pieces[square];
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.square = square;
    button.className = "square" + ((row + col) % 2 ? " dark" : "");
    const target = targets.has(square);
    button.classList.toggle("occupied", !!code);
    if (motion?.arriving.has(square)) button.classList.add("piece-arriving");
    button.classList.toggle("selected", !positionDraft && square === selectedSquare);
    button.classList.toggle("target", target);
    button.classList.toggle("last", !!last && (last.slice(0,2) === square || last.slice(2,4) === square));
    button.classList.toggle("checked", position.check === true && code === (position.turn === "white" ? "K" : "k"));
    button.classList.toggle("can-move", canPlayBoard() && (target || legalFrom(square).length > 0));
    let description = code ? (isWhite(code) ? "white " : "black ") + pieceNames[code.toUpperCase()] : "empty";
    if (target) description += ", legal destination";
    if (square === selectedSquare) description += ", selected";
    button.setAttribute("aria-label", square + ", " + description);
    button.tabIndex = square === keyboardSquare ? 0 : -1;
    if (code) button.append(pieceNode(code));
    if (row === 7 || col === 0) {
      for (const [show, type, char] of [[row === 7,"file",file], [col === 0,"rank",rank]]) if (show) {
        const coord = document.createElement("span");
        coord.className = "coord " + type;
        coord.textContent = char;
        coord.setAttribute("aria-hidden", "true");
        button.append(coord);
      }
    }
    fragment.append(button);
  }
  if (motion) fragment.append(motion.layer);
  board.replaceChildren(fragment);
  if (motion) startMotion(motion);
  if (focusSquare) buttonForSquare(focusSquare)?.focus({preventScroll:true});
}
function moveNumber(index) {
  const fields = (position?.initial_fen || standardFen).split(" ");
  const ply = index + (fields[1] === "b" ? 1 : 0);
  return {number: Number(fields[5]) + Math.floor(ply / 2), black: ply % 2 === 1};
}
function renderHistory() {
  const history = position?.san || [];
  const body = el("history-body");
  const list = el("history-scroll");
  const scroll = list.scrollTop;
  const focus = document.activeElement?.dataset.ply;
  const fragment = document.createDocumentFragment();
  const firstIsBlack = moveNumber(0).black;
  for (let i = firstIsBlack ? -1 : 0; i < history.length; i += 2) {
    const row = document.createElement("tr");
    const number = document.createElement("td");
    number.textContent = moveNumber(i).number;
    row.append(number);
    for (let offset = 0; offset < 2; offset++) {
      const cell = document.createElement("td");
      const index = i + offset;
      if (history[index]) {
        const move = document.createElement("button");
        move.type = "button";
        move.className = "history-move";
        move.dataset.ply = String(index + 1);
        move.textContent = history[index];
        move.setAttribute("aria-label", moveNumber(index).number + (offset ? "… " : ". ") + history[index]);
        if (reviewPly === index + 1) move.setAttribute("aria-current", "step");
        cell.append(move);
      }
      row.append(cell);
    }
    fragment.append(row);
  }
  body.replaceChildren(fragment);
  el("history").hidden = !history.length;
  el("history-empty").hidden = !!history.length;
  el("move-count").textContent = history.length;
  el("copy").disabled = !history.length;
  list.scrollTop = reviewPly === null ? list.scrollHeight : scroll;
  if (focus) body.querySelector('[data-ply="' + focus + '"]')?.focus({preventScroll:true});
  renderReplay();
}
function render() {
  if (positionDraft) { renderBoard(); return; }
  const status = el("game-status");
  const note = el("game-note");
  const end = position?.result;
  const computerMatch = game?.mode === "computer";
  const watchingSelected = modeSelect.value === "computer";
  if (reviewPly !== null) {
    const onBoard = displayedPosition();
    const move = moveNumber(reviewPly - 1);
    status.textContent = reviewPly ? "Review · " + move.number + (move.black ? "… " : ". ") + onBoard.san.at(-1) : "Review · Start";
  }
  else if (end) status.textContent = end === "1/2-1/2" ? "Draw" : (end === "1-0" ? "White wins" : "Black wins");
  else if (position) status.textContent = titleCase(position.turn) + " to move" + (position.check ? " · check" : "");
  else status.textContent = busy ? "Loading board…" : "Board unavailable";

  status.title = status.textContent;
  let message = "";
  if (reviewPly !== null) {
    const onBoard = displayedPosition();
    const turn = titleCase(onBoard.turn);
    const action = onBoard.turn !== orientation ? (computerMatch ? " · Flip to move as " + turn + ", or press Auto-play." :
      " · Swap sides to move as " + turn + ".") :
      computerMatch ? " · Make a move or press Auto-play." :
      reviewPly < position.moves.length ? " · Play a different move to replace the rest." : "";
    message = onBoard.result ? (onBoard.termination || onBoard.result) :
      turn + " to move" + (onBoard.check ? " · check" : "") + action;
  }
  else if (end && position.termination) message = titleCase(position.termination.replace(/_/g," ").toLowerCase()) + ".";
  else if (busy && !humanTurn() && tierToPlay()) message = tierName(tierToPlay()) + " is thinking…";
  else if (position && !humanTurn() && !available(tierToPlay())) message = "No model selected. Choose one and start a new game.";
  else if (position && computerMatch && !running) message = "Paused";
  const specialist = el("board-specialist");
  const phase = position?.model_phase;
  const showSpecialist = !errorText && !message && (phase === "opening" || phase === "endgame");
  specialist.hidden = !showSpecialist;
  specialist.textContent = showSpecialist ? titleCase(phase) + " specialist" : "";
  note.textContent = errorText || message;
  note.title = note.textContent;
  note.classList.toggle("error", !!errorText);

  el("new-game").disabled = busy || loadingModels;
  const flip = el("flip");
  const flipLabel = humanSide() ? "Swap sides" : "Flip board";
  flip.title = flipLabel;
  flip.setAttribute("aria-label", flipLabel);
  flip.disabled = busy || !position;
  el("playback").hidden = !computerMatch && !watchingSelected;
  const playable = canPlayModel(displayedPosition());
  el("toggle-play").querySelector("use").setAttribute("href", running ? "#pause-icon" : "#play-icon");
  el("toggle-play").querySelector("span").textContent = running ? "Pause" : "Auto-play";
  const selectedModelsReady = available(whiteSelect.value) && available(blackSelect.value);
  const from = displayedPosition();
  const canStart = watchingSelected ? selectedModelsReady && !!from && !from.result : playable;
  el("toggle-play").disabled = !running && (!canStart || busy || loadingModels);
  el("step").disabled = !computerMatch || running || !playable || busy;
  renderBoard();
  renderHistory();
}
function pause() {
  running = false;
  if (timer !== null) clearTimeout(timer);
  timer = null;
}
function schedule() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (positionDraft || busy || reviewPly !== null || !canPlayModel() ||
      (game.mode === "computer" && !running) || errorText) return;
  const delay = game.mode === "computer" ? Number(el("speed").value) : 180;
  timer = setTimeout(() => {
    timer = null;
    playModel();
  }, Math.max(delay, boardMotion ? boardMotion.duration + 20 : 0));
}
function acceptPosition(result, before = displayedPosition()) {
  const duration = game?.mode === "computer" && Number(el("speed").value) <= 100 ? 95 : 210;
  animateMove(before, result, duration);
  position = result;
  snapshots[result.moves.length] = result;
  selectedSquare = null;
  if (position.result) pause();
}
function closeSetup() {
  if (setupToggle.getAttribute("aria-expanded") === "true") {
    setupToggle.setAttribute("aria-expanded", "false");
    setupToggle.focus({preventScroll:true});
  }
}
async function newGame() {
  if (busy) return;
  closeSetup();
  pause();
  stopReplay();
  reviewPly = null;
  if (boardMotion) finishMotion(boardMotion);
  snapshots = [];
  busy = true;
  errorText = "";
  const mode = modeSelect.value;
  game = {mode, white:mode === "human-white" ? null : whiteSelect.value, black:mode === "human-black" ? null : blackSelect.value};
  selectedSquare = null;
  keyboardSquare = mode === "human-black" ? "e7" : "e2";
  orientation = mode === "human-black" ? "black" : "white";
  position = null;
  board.replaceChildren();
  render();
  try {
    acceptPosition(await request("state",{moves:[]}));
  } catch (error) {
    errorText = error.message;
  } finally {
    busy = false;
    render();
    schedule();
  }
}
function commitMove(result, from, fork = null) {
  // Keep the original line until the server has accepted the new move.
  if (fork !== null) {
    snapshots.length = fork + 1;
    reviewPly = null;
  }
  acceptPosition(result, from);
}

async function playModel({fromReview = false} = {}) {
  const fork = fromReview && game?.mode === "computer" ? reviewPly : null;
  if (reviewPly !== null && fork === null) return;
  const from = fork === null ? position : snapshots[fork];
  if (busy || !canPlayModel(from)) return;
  stopReplay();
  busy = true;
  errorText = "";
  render();
  try {
    const previousMoves = from.moves;
    const result = await request("play", {
      moves: previousMoves,
      fen: from.initial_fen,
      tier: tierToPlay(from),
      top_k: Number(variety.value),
      lookahead: lookahead.checked,
    });
    if (!Array.isArray(result.moves) || result.moves.length !== previousMoves.length + 1
       || !previousMoves.every((move,i) => result.moves[i] === move)
       || !from.legal.includes(result.moves.at(-1))) {
      throw new Error("The server didn't return exactly one legal move. Auto-play stopped.");
    }
    commitMove(result, from, fork);
  } catch (error) {
    pause();
    errorText = error.message;
  } finally {
    busy = false;
    render();
    schedule();
  }
}
async function playHuman(move) {
  const from = displayedPosition();
  if (!canPlayBoard() || !from.legal.includes(move)) return;
  const fork = reviewPly;
  stopReplay();
  const resumeModels = fork !== null && game.mode === "computer";
  if (fork !== null && !resumeModels && move === position.moves[fork]) {
    showPly(fork + 1);
    return;
  }
  const moves = [...from.moves, move];
  busy = true;
  errorText = "";
  render();
  try {
    const result = await request("state",{moves, fen: from.initial_fen});
    if (!Array.isArray(result.moves) || result.moves.length !== moves.length ||
        !moves.every((uci, i) => result.moves[i] === uci)) {
      throw new Error("The server didn't return the requested move. The original line was kept.");
    }
    if (resumeModels) running = true;
    commitMove(result, from, fork);
  } catch (error) {
    errorText = error.message;
  } finally {
    busy = false;
    render();
    schedule();
  }
}
function choosePromotion(moves) {
  promotionMoves = moves;
  const options = el("promotion-options");
  options.replaceChildren();
  for (const piece of ["q","r","b","n"]) {
    const move = moves.find(candidate => candidate[4] === piece);
    if (!move) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary";
    button.value = move;
    button.dataset.promotion = move;
    button.append(pieceNode(displayedPosition().turn === "white" ? piece.toUpperCase() : piece));
    button.setAttribute("aria-label", titleCase(pieceNames[piece.toUpperCase()]));
    options.append(button);
  }
  promotion.returnValue = "";
  promotion.showModal();
}
function chooseSquare(square) {
  if (positionDraft) { editSquare(square); return; }
  if (!canPlayBoard()) return;
  if (reviewTimer !== null) {
    stopReplay();
    renderReplay();
  }
  keyboardSquare = square;
  let moves = legalFrom(selectedSquare).filter(move => move.slice(2,4) === square);
  if (moves.length > 1) choosePromotion(moves);
  else if (moves.length === 1) playHuman(moves[0]);
  else {
    selectedSquare = square === selectedSquare || !legalFrom(square).length ? null : square;
    renderBoard();
  }
}
board.addEventListener("click", event => {
  const square = event.target.closest("button[data-square]")?.dataset.square;
  if (square) chooseSquare(square);
});
board.addEventListener("focusin", event => {
  const next = event.target.dataset.square;
  if (!next || next === keyboardSquare) return;
  const previous = buttonForSquare(keyboardSquare);
  if (previous) previous.tabIndex = -1;
  keyboardSquare = next;
  event.target.tabIndex = 0;
});
board.addEventListener("keydown", event => {
  const square = event.target.dataset.square;
  if (!square) return;
  const deltas = {ArrowUp:[0,1], ArrowDown:[0,-1], ArrowLeft:[-1,0], ArrowRight:[1,0]};
  const delta = deltas[event.key];
  if (!delta) return;
  event.preventDefault();
  const orient = orientation === "white" ? 1 : -1;
  const column = square.charCodeAt(0) + delta[0]*orient;
  const rank = Number(square[1]) + delta[1]*orient;
  if (column >= 97 && column <= 104 && rank >= 1 && rank <= 8) buttonForSquare(String.fromCharCode(column) + rank)?.focus();
});
el("promotion-options").addEventListener("click",event => {
  const move = event.target.closest("button[data-promotion]")?.dataset.promotion;
  if (move) promotion.close(move);
});
promotion.addEventListener("close",() => {
  const move = promotion.returnValue;
  if (promotionMoves.includes(move)) playHuman(move);
  promotionMoves = [];
});
el("history-body").addEventListener("click", event => {
  const button = event.target.closest("button[data-ply]");
  if (button) { stopReplay(); showPly(Number(button.dataset.ply)); }
});
el("replay-first").addEventListener("click", () => { stopReplay(); showPly(0); });
el("replay-back").addEventListener("click", () => {
  stopReplay();
  showPly(Math.max(0, (reviewPly ?? position.moves.length) - 1));
});
el("replay-next").addEventListener("click", () => {
  stopReplay();
  if (reviewPly === null) return;
  if (reviewPly >= position.moves.length) goLive();
  else showPly(reviewPly + 1);
});
el("replay-play").addEventListener("click", () => {
  if (busy) return;
  if (reviewTimer !== null) { stopReplay(); renderReplay(); return; }
  if (reviewPly === null || reviewPly >= position.moves.length) showPly(0);
  replayTick();
  renderReplay();
});
el("new-game").addEventListener("click",newGame);
modeSelect.addEventListener("change", () => { renderSettings(); render(); });
for (const select of [whiteSelect, blackSelect]) select.addEventListener("change", () => { renderTierIcons(); render(); });
el("flip").addEventListener("click", () => {
  if (positionDraft) { orientation = opposite(orientation); renderBoard(); return; }
  if (busy || !position) return;
  const previousHuman = humanSide();
  orientation = opposite(orientation);
  selectedSquare = null;
  if (reviewPly !== null) stopReplay();
  if (previousHuman) {
    const model = game[opposite(previousHuman)];
    const opponent = opposite(orientation);
    game = {mode:"human-" + orientation, white:null, black:null, [opponent]:model};
    modeSelect.value = game.mode;
    (opponent === "white" ? whiteSelect : blackSelect).value = model ?? "";
    errorText = "";
    renderSettings();
  }
  render();
  if (previousHuman) schedule();
});
el("toggle-play").addEventListener("click", () => {
  if (running) {
    pause();
    render();
    return;
  }
  const from = displayedPosition();
  if (busy || loadingModels || !from || from.result) return;
  if (modeSelect.value === "computer") {
    const white = whiteSelect.value, black = blackSelect.value;
    if (!available(white) || !available(black)) return;
    game = {mode:"computer", white, black};
  } else if (game?.mode !== "computer" || !canPlayModel(from)) return;
  pause();
  stopReplay();
  selectedSquare = null;
  errorText = "";
  running = true;
  // The same action takes over a live game or branches from the board in review.
  // playModel only replaces the recorded continuation after a legal server reply.
  playModel({fromReview:true});
});
el("step").addEventListener("click",() => { if (!running) playModel({fromReview:true}); });
el("speed").addEventListener("change",schedule);
el("copy").addEventListener("click",async () => {
  const san = position?.san || [];
  if (!san.length) return;
  const turns = san.map((move, index) => {
    const {number, black} = moveNumber(index);
    return black ? (index === 0 ? number + "... " + move : move) : number + ". " + move;
  });
  const setup = position.initial_fen ? '\n[SetUp "1"]\n[FEN "' + position.initial_fen + '"]' : "";
  const pgn = '[Event "SLMChess"]\n[Result "' + (position.result || "*") + '"]' + setup + "\n\n" + turns.join(" ") + " " + (position.result || "*");
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard is unavailable");
    await navigator.clipboard.writeText(pgn);
    el("game-note").textContent = "PGN copied.";
  } catch {
    el("game-note").textContent = "Clipboard access is unavailable. You can select the moves in the table.";
  }
});
const standardFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const castleInputs = [...document.querySelectorAll("[data-castling]")];
let positionDraft = null;
let draftTimer = null;
let draftRevision = 0;

function fenFields(fen) {
  const [placement, turn, rights, ep, halfmove, fullmove] = fen.split(" ");
  const pieces = {};
  placement.split("/").forEach((row, i) => {
    let file = 0;
    for (const item of row) {
      if (/[1-8]/.test(item)) file += Number(item);
      else pieces["abcdefgh"[file++] + (8 - i)] = item;
    }
  });
  return {pieces, turn, rights, ep, halfmove, fullmove};
}
function draftFen() {
  const rows = [];
  for (let rank = 8; rank > 0; rank--) {
    let empty = 0, row = "";
    for (const file of "abcdefgh") {
      const piece = positionDraft.pieces[file + rank];
      if (!piece) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += piece;
    }
    rows.push(row + (empty || ""));
  }
  const d = positionDraft;
  return [rows.join("/"), d.turn, d.rights || "-", d.ep || "-", d.halfmove, d.fullmove].join(" ");
}
function setDraftStatus(message, error = false) {
  const note = el("position-error");
  note.textContent = message;
  note.classList.toggle("error", error);
}
function validateDraft() {
  clearTimeout(draftTimer);
  const revision = ++draftRevision;
  const fen = draftFen();
  positionDraft.validated = null;
  el("position-play").disabled = true;
  setDraftStatus("Checking position…");
  draftTimer = setTimeout(async () => {
    try {
      const result = await request("state", {moves: [], fen});
      if (!result.fen) throw new Error("Restart the server to enable custom positions.");
      if (!positionDraft || revision !== draftRevision) return;
      positionDraft.validated = result;
      el("position-play").disabled = false;
      setDraftStatus(result.result ? "This position is already finished." : "Position is ready.");
    } catch (error) {
      if (positionDraft && revision === draftRevision) setDraftStatus(error.message, true);
    }
  }, 150);
}
function updateDraft() {
  el("position-turn").value = positionDraft.turn;
  el("position-ep").value = positionDraft.ep === "-" ? "" : positionDraft.ep;
  for (const input of castleInputs) input.checked = positionDraft.rights.includes(input.dataset.castling);
  el("position-fen").value = draftFen();
  renderBoard();
  validateDraft();
}
function showPositionPalette() {
  const palette = el("position-palette");
  palette.replaceChildren();
  for (const code of [..."KQRBNPkqrbnp", ""]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet";
    button.dataset.piece = code;
    button.setAttribute("aria-pressed", String(code === positionDraft.tool));
    const label = code ? (isWhite(code) ? "White " : "Black ") + pieceNames[code.toUpperCase()] : "Eraser";
    button.title = label;
    button.setAttribute("aria-label", label);
    if (code) button.append(pieceNode(code));
    else {
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      const use = document.createElementNS(icon.namespaceURI, "use");
      use.setAttribute("href", "#eraser-icon");
      icon.append(use);
      button.append(icon, label);
    }
    palette.append(button);
  }
}
function openPositionEditor() {
  if (busy || !displayedPosition() || positionDraft) return;
  if (boardMotion) finishMotion(boardMotion);
  positionDraft = {...fenFields(displayedPosition().fen || standardFen), tool: "", orientation, resume: running};
  pause();
  stopReplay();
  closeSetup();
  document.querySelector(".controls").inert = true;
  el("move-panel").hidden = true;
  el("position-editor").hidden = false;
  el("game-status").textContent = "Editing position";
  el("board-specialist").hidden = true;
  el("game-note").textContent = "";
  showPositionPalette();
  updateDraft();
  el("position-palette").querySelector('[data-piece=""]').focus({preventScroll:true});
}
function closePositionEditor(apply = false) {
  if (!positionDraft || (apply && !positionDraft.validated)) return;
  const d = positionDraft;
  clearTimeout(draftTimer);
  draftRevision++;
  positionDraft = null;
  document.querySelector(".controls").inert = false;
  el("move-panel").hidden = false;
  el("position-editor").hidden = true;
  if (apply) {
    reviewPly = null;
    snapshots = [];
    const mode = modeSelect.value;
    game = {mode, white: mode === "human-white" ? null : whiteSelect.value, black: mode === "human-black" ? null : blackSelect.value};
    orientation = mode === "human-black" ? "black" : "white";
    position = null;
    acceptPosition(d.validated, null);
    keyboardSquare = orientation === "white" ? "e2" : "e7";
    errorText = "";
  } else {
    orientation = d.orientation;
    running = d.resume;
  }
  render();
  (apply ? buttonForSquare(keyboardSquare) : el("edit-position"))?.focus({preventScroll:true});
  schedule();
}
function editSquare(square) {
  if (positionDraft.tool) positionDraft.pieces[square] = positionDraft.tool;
  else delete positionDraft.pieces[square];
  const rights = {K:["e1","K","h1","R"], Q:["e1","K","a1","R"], k:["e8","k","h8","r"], q:["e8","k","a8","r"]};
  positionDraft.rights = [..."KQkq"].filter(key => {
    const [king, k, rook, r] = rights[key];
    return positionDraft.rights.includes(key) && positionDraft.pieces[king] === k && positionDraft.pieces[rook] === r;
  }).join("");
  positionDraft.ep = "-";
  positionDraft.halfmove = "0";
  updateDraft();
}
el("edit-position").addEventListener("click", openPositionEditor);
el("position-cancel").addEventListener("click", () => closePositionEditor());
el("position-play").addEventListener("click", () => closePositionEditor(true));
el("position-palette").addEventListener("click", event => {
  const button = event.target.closest("[data-piece]");
  if (!button) return;
  positionDraft.tool = button.dataset.piece;
  for (const item of button.parentElement.children) item.setAttribute("aria-pressed", String(item === button));
});
el("position-reset").addEventListener("click", () => { Object.assign(positionDraft, fenFields(standardFen)); updateDraft(); });
el("position-clear").addEventListener("click", () => { Object.assign(positionDraft, fenFields("8/8/8/8/8/8/8/8 w - - 0 1")); updateDraft(); });
el("position-turn").addEventListener("change", event => {
  positionDraft.turn = event.target.value;
  positionDraft.ep = "-";
  updateDraft();
});
for (const input of castleInputs) input.addEventListener("change", () => {
  positionDraft.rights = castleInputs.filter(item => item.checked).map(item => item.dataset.castling).join("");
  updateDraft();
});
el("position-ep").addEventListener("change", event => { positionDraft.ep = event.target.value.trim() || "-"; updateDraft(); });
el("position-load").addEventListener("click", async () => {
  const revision = ++draftRevision;
  clearTimeout(draftTimer);
  el("position-play").disabled = true;
  setDraftStatus("Checking FEN…");
  try {
    const result = await request("state", {moves: [], fen: el("position-fen").value.trim()});
    if (!result.fen) throw new Error("Restart the server to enable custom positions.");
    if (positionDraft && revision === draftRevision) { Object.assign(positionDraft, fenFields(result.fen)); updateDraft(); }
  } catch (error) {
    if (positionDraft && revision === draftRevision) {
      setDraftStatus(error.message, true);
      el("position-play").disabled = !positionDraft.validated;
    }
  }
});
el("position-fen").addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); el("position-load").click(); }
});
el("position-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(draftFen());
    if (positionDraft) setDraftStatus("FEN copied.");
  } catch {
    el("position-fen").select();
    setDraftStatus("FEN selected. Copy it with your keyboard.");
  }
});
document.addEventListener("keydown", event => {
  if (positionDraft && event.key === "Escape") { event.preventDefault(); closePositionEditor(); }
});

(async function init() {
  await refreshModels();
  await newGame();
})();
