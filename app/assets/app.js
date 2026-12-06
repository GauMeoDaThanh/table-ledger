"use strict";

const screen = document.querySelector("#screen");
const dialog = document.querySelector("#dialog");
const toast = document.querySelector("#toast");
const sessionPicker = document.querySelector("#session-picker");
const android = window.TableLedgerAndroid;
const storageKey = "table-ledger-v1";
const historyLimit = 5;
const money = value => new Intl.NumberFormat("vi-VN").format(value) + " ₫";
const signedMoney = value => (value > 0 ? "+" : value < 0 ? "−" : "") + money(Math.abs(value));
const thousands = value => value / 1000;
const chipValues = [1000, 2000, 5000];
const settlementLabels = {
  host: "Settle net wins and losses with the host",
  prepaid: "Prepay buy-ins to the host",
  direct: "Settle directly between players"
};
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

function newGame(settings = {}) {
  return {
    date: new Date().toISOString(),
    buyIn: settings.buyIn ?? 20000,
    chips: settings.chips ?? chipValues,
    settlementMode: settings.settlementMode ?? (settings.upfront ? "prepaid" : "host"),
    players: []
  };
}

function settlementMode(current) {
  return current.settlementMode ?? (current.upfront ? "prepaid" : "direct");
}

function load() {
  const saved = android ? android.load() : localStorage.getItem(storageKey);
  return saved ? JSON.parse(saved) : { active: 0, games: [newGame()] };
}

function keepRecentGames() {
  const overflow = data.games.length - historyLimit;
  if (overflow <= 0) return;
  data.games.splice(0, overflow);
  data.active = data.active < overflow ? data.games.length - 1 : data.active - overflow;
}

function commit(change) {
  const before = JSON.stringify(data);
  change();
  try {
    const serialized = JSON.stringify(data);
    if (android) {
      if (!android.save(serialized)) throw Error("Save failed");
    } else {
      localStorage.setItem(storageKey, serialized);
    }
    return true;
  } catch {
    data = JSON.parse(before);
    notify("Couldn’t save. Try again.");
    return false;
  }
}

let data = load();
let tab = "play";
let toastTimer;
const rebuyDrafts = new WeakMap();
const game = () => data.games[data.active];
const dateLabel = game => new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit"
}).format(new Date(game.date));

function notify(message) {
  toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 2200);
}

function button(action, label, classes = "") {
  return `<button type="button" class="${classes}" data-action="${action}">${label}</button>`;
}

function stat(label, value) {
  return `<div class="stat"><div class="muted">${label}</div><strong>${value}</strong></div>`;
}

function empty(message) {
  return `<p class="card empty">${message}</p>`;
}

function buyInScreen(current, totals) {
  const cards = current.players.map((player, index) => {
    const rebuys = player.entries.length - 1;
    const name = escapeHTML(player.name);
    return `<article class="card">
      <div class="player">
        <div><span class="name">${name}</span>
          <div class="meta"><strong>${money(Ledger.buyIn(player))}</strong> · ${rebuys} ${rebuys === 1 ? "rebuy" : "rebuys"}</div></div>
        <button data-action="edit-${index}" aria-label="Edit buy-ins for ${escapeHTML(player.name)}">Edit</button>
      </div>
      <div class="rebuy-row">
        <form class="rebuy-form" data-player="${index}">
          <div class="rebuy-amount">
            <input name="amount" inputmode="decimal" autocomplete="off"
              aria-label="Rebuy amount for ${name}, in thousand đồng"
              placeholder="${thousands(current.buyIn)}" value="${escapeHTML(rebuyDrafts.get(player) ?? "")}">
            <span aria-hidden="true">k₫</span>
          </div>
          <button type="submit" class="primary rebuy-add" aria-label="Add rebuy for ${name}">+</button>
        </form>
        ${rebuys ? `<button data-action="undo-${index}" aria-label="Undo last rebuy of ${money(player.entries[rebuys])} for ${name}">↶ Undo</button>` : ""}
      </div>
    </article>`;
  }).join("");
  return `<section class="summary">
      ${stat("Total buy-ins", money(totals.inPlay))}
      ${stat("Players", current.players.length)}
    </section>
    <h1>Buy-ins</h1>
    <p class="muted">Amounts are in thousands. Leave the field blank for a ${money(current.buyIn)} rebuy.</p>
    <div class="stack">${button("add", "+ Add player", "primary full")}
      ${cards || empty("Add your first player to start the game.")}
      ${button("settings", "Game settings")}</div>`;
}

function countScreen(current, totals) {
  const checked = current.players.length - totals.remaining;
  const cards = current.players.map((player, index) => `<article class="card player">
    <div><span class="name">${escapeHTML(player.name)}</span><div class="meta">
      ${player.final === null ? "Awaiting count" : money(player.final)}</div></div>
    ${button("count-" + index, player.final === null ? "Count chips" : "Edit count", "chip-action")}
  </article>`).join("");
  return `<section class="summary">${stat("Counted", money(totals.counted))}
      ${stat("Expected", money(totals.inPlay))}</section>
    <h1>Final chips</h1>
    <p class="muted">${checked} of ${current.players.length} counted. Enter 0 for a player who busted.</p>
    <div class="stack">${cards || empty("Add players in Buy-ins first.")}
      ${current.players.length ? button("settle", "Review settlement", "primary") : ""}</div>`;
}

function settleScreen(current, totals) {
  const mode = settlementMode(current);
  let content;
  if (!current.players.length) {
    content = empty("Add players in Buy-ins first.");
  } else if (totals.remaining) {
    content = `<p class="card warning">${totals.remaining} ${totals.remaining === 1 ? "player still needs" : "players still need"} a final chip count.</p>
      ${button("go-count", "Go to chip counts", "primary")}`;
  } else if (totals.difference) {
    const direction = totals.difference > 0 ? "Extra chips" : "Missing chips";
    content = `<div class="card warning"><h2>${direction} · ${money(Math.abs(totals.difference))}</h2>
      <p>Recheck final counts and buy-ins before settling.</p></div>
      ${button("go-count", "Recheck chip counts", "primary")}`;
  } else {
    const { transfers, collect, pay } = settlement(current);
    const rows = transfers.map(({ from, to, amount }) => `<div class="card line">
        <div><strong>${escapeHTML(from)}</strong> pays <strong>${escapeHTML(to)}</strong></div>
        <strong class="good">${money(amount)}</strong></div>`).join("");
    const balances = current.players.map(player => {
      const net = Ledger.net(player);
      return `<div class="card line"><div>${escapeHTML(player.name)}</div><strong>${signedMoney(net)}</strong></div>`;
    }).join("");
    const summary = mode === "direct" ? "" : `<div class="summary">
      ${mode === "prepaid" ? "" : stat("Host collects", money(collect))}
      ${stat("Host pays out", money(pay))}
    </div>`;
    content = `<p class="good">Balanced · ${transfers.length} ${transfers.length === 1 ? "payment" : "payments"}</p>
      ${summary}
      ${rows || empty("No payments needed.")}
      ${transfers.length ? button("copy", "Copy payment list", "primary") : ""}
      <h2>Player results</h2>${balances}`;
  }
  return `<section class="summary">${stat("Total buy-ins", money(totals.inPlay))}
      ${stat("Final chip value", money(totals.counted))}</section>
    <h1>Settle up</h1>
    <p class="muted">${settlementLabels[mode]}</p>
    <div class="stack">${content}${button("settings", "Game settings")}</div>`;
}

function settlement(current) {
  const mode = settlementMode(current);
  return mode === "direct"
    ? { transfers: Ledger.transfers(current.players) }
    : Ledger.hostSettlement(current.players, current.hostPlayer, mode === "prepaid");
}

function render() {
  const current = game();
  const totals = Ledger.totals(current.players);
  const options = data.games.map((item, index) =>
    new Option(item.name ? item.name + " · " + dateLabel(item) : dateLabel(item), index)
  ).reverse();
  sessionPicker.replaceChildren(...options);
  sessionPicker.value = String(data.active);
  screen.innerHTML = ({
    play: buyInScreen, count: countScreen, settle: settleScreen, history: historyScreen
  })[tab](current, totals);
  document.querySelectorAll("[data-tab]").forEach(element => {
    if (element.dataset.tab === tab) element.setAttribute("aria-current", "step");
    else element.removeAttribute("aria-current");
  });
}

function openDialog(title, contents, submitLabel, onSubmit, onAction, onInput) {
  dialog.innerHTML = `<form novalidate><h2 id="dialog-title">${title}</h2>
    ${contents}<p class="error" role="alert" hidden></p><div class="actions">
      ${button("close", submitLabel ? "Cancel" : "Close", "grow")}
      ${submitLabel ? `<button class="primary grow" type="submit">${submitLabel}</button>` : ""}
    </div></form>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  const form = dialog.querySelector("form");
  const error = dialog.querySelector(".error");
  function showError(message) {
    error.textContent = message || "";
    error.hidden = !message;
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (onSubmit) showError(onSubmit(form));
  };
  form.onclick = event => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "close") dialog.close();
    else if (action && onAction) {
      showError("");
      onAction(action, form);
    }
  };
  form.oninput = () => { showError(""); if (onInput) onInput(form); };
  if (!dialog.open) dialog.showModal();
  return form;
}

function saved(change) {
  if (commit(change)) {
    dialog.close();
    render();
  }
}

function addPlayer() {
  openDialog("Add player", `<label>Player name<input name="player" maxlength="40" required autocomplete="off"></label>
      <p class="muted">Records their first buy-in of ${money(game().buyIn)}.</p>`,
    "Add player", form => {
      const name = form.elements.player.value.trim();
      if (!name) return "Enter a player name.";
      if (game().players.some(player => player.name.toLowerCase() === name.toLowerCase())) {
        return "That name is already in this game.";
      }
      saved(() => game().players.push({ name, entries: [game().buyIn], final: null }));
    });
}

function editPlayer(index) {
  const player = game().players[index];
  const entries = player.entries.map((amount, position) => `<label>
    ${position ? "Rebuy " + position : "First buy-in"} (k₫)
    <input name="entry" inputmode="decimal" value="${thousands(amount)}">
  </label>`).join("");
  openDialog("Edit " + escapeHTML(player.name),
    `<div class="fields" id="buy-in-entries">${entries}</div>
     <p class="muted">Set a rebuy to 0 to remove it, or add a custom amount below.</p>
     ${button("custom", "+ Custom rebuy")}
     ${button("remove", "Remove player", "danger")}`, "Save buy-ins", form => {
      const amounts = [...form.querySelectorAll('[name="entry"]')].map(input => Ledger.fromThousands(input.value));
      if (!amounts[0] || amounts.includes(null)) return "Enter amounts in thousands, such as 20 for 20,000₫. The first buy-in must be above 0.";
      saved(() => { player.entries = amounts.filter(amount => amount > 0); });
    }, (action, form) => {
      if (action === "custom") {
        const fields = form.querySelector("#buy-in-entries");
        fields.insertAdjacentHTML("beforeend",
          '<label>Custom rebuy (k₫)<input name="entry" inputmode="decimal" value="0"></label>');
        const input = fields.lastElementChild.querySelector("input");
        input.focus();
        input.select();
      }
      if (action === "remove") {
        openDialog("Remove " + escapeHTML(player.name) + "?",
          "<p>This deletes their buy-ins and chip count from this game.</p>",
          "Remove player", () => saved(() => {
            const current = game();
            if (current.hostPlayer === player.name) current.hostPlayer = null;
            current.players.splice(index, 1);
          }));
      }
    });
}

function countChips(index, mode) {
  const current = game();
  const player = current.players[index];
  const title = "Count " + escapeHTML(player.name) + "’s chips";
  if (mode === "total") {
    openDialog(title,
      `<label>Final chip value (k₫)<input name="amount" inputmode="decimal" value="${player.final === null ? "" : thousands(player.final)}" placeholder="0"></label>
        ${button("pieces", "Count by denomination")}
        ${button("scan", "Scan photo (beta)")}`,
      "Save count", form => {
        const amount = Ledger.fromThousands(form.elements.amount.value);
        if (amount === null) return "Enter the value in thousands, or 0 if they busted.";
        saved(() => { player.final = amount; player.pieces = null; delete player.scanCount; });
      }, action => {
        if (action === "pieces") countChips(index, "pieces");
        if (action === "scan") openChipScan(index);
      });
    return;
  }

  const denominations = player.pieces?.values ?? current.chips;
  const fields = denominations.map((value, position) => `
    <div class="chip-line"><label for="chip-${position}">${money(value)}</label>
      <input name="pieces" id="chip-${position}" inputmode="numeric"
        enterkeyhint="${position === denominations.length - 1 ? "done" : "next"}" ${position === 0 ? "autofocus" : ""}
        value="${player.pieces?.counts[position] || ""}" placeholder="0" autocomplete="off"
        aria-label="Number of chips worth ${money(value)} each">
      <button type="button" class="chip-action" data-action="ten-${position}"
        aria-label="Add 10 chips worth ${money(value)} each">+10</button>
      <button type="button" data-action="reset-${position}"
        aria-label="Reset count for ${money(value)} chips">Reset</button>
    </div>`).join("");

  function calculate(form) {
    const counts = [...form.querySelectorAll('[name="pieces"]')]
      .map(input => Ledger.integer(input.value.trim() || "0", 99999));
    const total = counts.reduce((sum, count, position) => sum + count * denominations[position], 0);
    return { counts, total, valid: !counts.includes(null) && total <= Ledger.maxAmount };
  }

  function update(form) {
    const { valid, total } = calculate(form);
    form.querySelector("output").textContent = valid ? money(total) : "Invalid count";
  }

  const form = openDialog(title, `<div class="chip-tools">
      <p>Total <output class="good">0 ₫</output></p>${button("clear-count", "Reset all")}
      </div><p class="muted">Enter each quantity or tap +10 for a stack of ten. Enter moves to the next amount.</p>
      <div class="fields chip-fields">${fields}</div>
      ${button("scan", "Scan photo (beta)")}${button("direct", "Enter total value instead")}`,
    "Save count", form => {
      const { counts, total, valid } = calculate(form);
      if (!valid) return "Check the chip quantities.";
      saved(() => {
        player.final = total;
        player.pieces = { values: denominations, counts };
        delete player.scanCount;
      });
    }, (action, form) => {
      if (action === "direct") {
        countChips(index, "total");
        return;
      }
      if (action === "scan") {
        openChipScan(index);
        return;
      }
      if (action === "clear-count") {
        for (const input of inputs) input.value = "";
      } else {
        const [operation, field] = action.split("-");
        const input = inputs[Number(field)];
        if (operation === "reset") {
          input.value = "";
        } else {
          const amount = Ledger.integer(input.value.trim() || "0", 99999);
          if (amount !== null && amount <= 99989) input.value = amount + 10;
        }
      }
      update(form);
    }, update);
  const inputs = [...form.querySelectorAll('[name="pieces"]')];
  inputs.forEach((input, position) => {
    input.addEventListener("focus", () => input.select());
    input.addEventListener("keydown", event => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      const next = inputs[position + 1] ?? form.querySelector('button[type="submit"]');
      next.focus();
    });
  });
  if (inputs.includes(document.activeElement)) document.activeElement.select();
  update(form);
}

function settings() {
  const current = game();
  const mode = settlementMode(current);
  const methods = Object.entries(settlementLabels).map(([value, label]) =>
    `<option value="${value}" ${value === mode ? "selected" : ""}>${label}</option>`).join("");
  const players = current.players.map((player, index) =>
    `<option value="${index}" ${player.name === current.hostPlayer ? "selected" : ""}>${escapeHTML(player.name)}</option>`).join("");
  openDialog("Game settings", `
    <label>Game name<input name="gameName" value="${escapeHTML(current.name ?? "")}"
      maxlength="60" placeholder="Optional" autocomplete="off"></label>
    <label>Default buy-in and rebuy (k₫)<input name="buyin" value="${thousands(current.buyIn)}" inputmode="decimal"></label>
    <label>Chip values (k₫), separated by commas
      <input name="chips" value="${current.chips.map(thousands).join(", ")}" autocomplete="off">
    </label>
    <label>Payment method<select name="settlement">${methods}</select></label>
    <label>Host player<select name="host"><option value="-1">Host is not playing</option>${players}</select></label>`,
    "Save settings", form => {
      const defaultBuyIn = Ledger.fromThousands(form.elements.buyin.value);
      const chips = form.elements.chips.value.split(",").map(value => Ledger.fromThousands(value));
      if (!defaultBuyIn) return "Enter a buy-in above 0.";
      if (chips.includes(null) || chips.includes(0) || chips.length > 10 ||
          new Set(chips).size !== chips.length) {
        return "Enter 1–10 different positive chip values in thousands, such as 1, 2, 5.";
      }
      saved(() => {
        current.name = form.elements.gameName.value.trim();
        current.buyIn = defaultBuyIn;
        current.chips = chips.sort((a, b) => a - b);
        current.settlementMode = form.elements.settlement.value;
        current.hostPlayer = current.players[Number(form.elements.host.value)]?.name ?? null;
      });
    });
}

function gameStatus(item, totals) {
  if (!item.players.length) return { label: "No players", tone: "muted" };
  if (totals.remaining === item.players.length) return { label: "In progress", tone: "muted" };
  if (totals.remaining) return { label: "Counting chips", tone: "muted" };
  if (totals.difference) return { label: "Needs recount", tone: "warning" };
  return { label: "Balanced", tone: "good" };
}

function resultAmount(amount) {
  const tone = amount > 0 ? "good" : amount < 0 ? "warning" : "";
  return `<span class="${tone}">${signedMoney(amount)}</span>`;
}

function performanceSummary(summaries) {
  const results = summaries.map(entry => entry.hostNet).filter(net => net !== null);
  const help = "To track a game, select yourself under Game settings → Host player. Results appear once the chip counts balance.";
  if (!results.length) {
    return `<div class="card"><p class="muted">${help}</p></div>`;
  }
  const net = results.reduce((sum, amount) => sum + amount, 0);
  const wins = results.filter(amount => amount > 0).length;
  const losses = results.filter(amount => amount < 0).length;
  return `<div class="summary history-summary">
    ${stat("Net result", resultAmount(net))}
    ${stat("Games won", wins)}
    ${stat("Games lost", losses)}
    ${stat("Break-even games", results.length - wins - losses)}
  </div>
  <p class="muted">${results.length} of ${summaries.length} saved games counted.</p>
  ${summaries.some(({ item, host }) => item.players.length && !host) ? `<p class="muted">${help}</p>` : ""}`;
}

function historyScreen() {
  const summaries = data.games.map(item => {
    const totals = Ledger.totals(item.players);
    const rebuys = item.players.reduce((sum, player) => sum + player.entries.length - 1, 0);
    const status = gameStatus(item, totals);
    const host = item.players.find(player => player.name === item.hostPlayer);
    const hostNet = host && !totals.remaining && !totals.difference ? Ledger.net(host) : null;
    return { item, totals, rebuys, status, host, hostNet };
  });
  const savedBuyIns = summaries.reduce((sum, entry) => sum + entry.totals.inPlay, 0);
  const savedRebuys = summaries.reduce((sum, entry) => sum + entry.rebuys, 0);
  const balanced = summaries.filter(({ status }) => status.label === "Balanced").length;
  const maxBuyIns = Math.max(1, ...summaries.map(entry => entry.totals.inPlay));
  const rows = summaries.slice().reverse().map(({ item, totals, rebuys, status, host, hostNet }) => {
    const { label, tone } = status;
    const name = escapeHTML(item.name || "Poker game");
    const result = hostNet === null
      ? (host ? "Pending chip counts" : "Host player not selected")
      : resultAmount(hostNet);
    return `<article class="card history-card">
      <div class="history-heading">
        <div><h2>${name}</h2><time class="muted" datetime="${escapeHTML(item.date)}">${dateLabel(item)}</time></div>
        <span class="history-status ${tone}">${label}</span>
      </div>
      <p class="history-details"><span>${item.players.length} ${item.players.length === 1 ? "player" : "players"}</span>
        <span>${rebuys} ${rebuys === 1 ? "rebuy" : "rebuys"}</span>
        <strong>${money(totals.inPlay)} in buy-ins</strong></p>
      <meter aria-hidden="true" min="0" max="${maxBuyIns}" value="${totals.inPlay}"></meter>
      ${item.players.length ? `<p class="history-result"><span>Your result</span><strong>${result}</strong></p>` : ""}
    </article>`;
  }).join("");
  return `<h1>Game history</h1>
    <section class="stack" aria-labelledby="performance-heading">
      <h2 id="performance-heading">Your performance</h2>
      ${performanceSummary(summaries)}
    </section>
    <section class="stack" aria-labelledby="overview-heading">
      <h2 id="overview-heading">Table overview</h2>
      <div class="summary history-summary">
        ${stat("Games saved", data.games.length + " / " + historyLimit)}
        ${stat("Total buy-ins", money(savedBuyIns))}
        ${stat("Balanced games", balanced)}
        ${stat("Total rebuys", savedRebuys)}
      </div>
    </section>
    <div class="stack">
      <h2>Recent games</h2>
      ${rows}
    </div>`;
}

async function copyPayments() {
  const lines = settlement(game()).transfers.map(({ from, to, amount }) => from + " pays " + to + " " + money(amount));
  try {
    const list = lines.join("\n");
    if (android) android.copy(list);
    else await navigator.clipboard.writeText(list);
    notify("Payment list copied");
  } catch {
    notify("Couldn’t copy the payment list.");
  }
}

function showTab(next) {
  tab = next;
  render();
  window.scrollTo(0, 0);
}

function handleBack() {
  if (dialog.open) {
    dialog.close();
    return true;
  }
  if (tab === "play") return false;
  showTab("play");
  return true;
}

sessionPicker.addEventListener("change", () => {
  const index = Number(sessionPicker.value);
  if (commit(() => { data.active = index; })) showTab(tab === "history" ? "play" : tab);
  else sessionPicker.value = String(data.active);
});

screen.addEventListener("input", event => {
  const form = event.target.closest(".rebuy-form");
  if (form) rebuyDrafts.set(game().players[Number(form.dataset.player)], event.target.value);
});

screen.addEventListener("submit", event => {
  const form = event.target;
  if (!form.matches(".rebuy-form")) return;
  event.preventDefault();
  const input = form.elements.amount;
  const current = game();
  const player = current.players[Number(form.dataset.player)];
  const entered = input.value.trim();
  const amount = entered ? Ledger.fromThousands(entered) : current.buyIn;
  if (!amount) {
    input.focus();
    notify("Enter a positive amount in thousands, or leave it blank.");
    return;
  }
  if (commit(() => player.entries.push(amount))) {
    rebuyDrafts.delete(player);
    render();
    notify(player.name + " · Added " + money(amount));
  }
});

document.body.addEventListener("click", event => {
  const control = event.target.closest("button");
  if (!control || dialog.contains(control)) return;
  if (control.dataset.tab) {
    showTab(control.dataset.tab);
    return;
  }
  if (!control.dataset.action) return;
  const [action, which] = control.dataset.action.split("-", 2);
  const index = Number(which);
  switch (action) {
    case "add": addPlayer(); break;
    case "edit": editPlayer(index); break;
    case "count": {
      const player = game().players[index];
      if (player.scanCount && player.scanCount.type === game().scanProfile?.type) {
        openChipScan(index);
        break;
      }
      countChips(index, player.final !== null && !player.pieces ? "total" : "pieces");
      break;
    }
    case "undo": {
      const player = game().players[index];
      if (player.entries.length <= 1) break;
      const amount = player.entries[player.entries.length - 1];
      if (commit(() => player.entries.pop())) {
        render();
        notify(player.name + " · Undid " + money(amount));
      }
      break;
    }
    case "settings": settings(); break;
    case "settle": showTab("settle"); break;
    case "go": showTab("count"); break;
    case "new": {
      const full = data.games.length >= historyLimit;
      const next = newGame(game());
      if (commit(() => {
        data.active = data.games.push(next) - 1;
        keepRecentGames();
      })) {
        showTab("play");
        if (full) notify("New game started. Oldest game removed.");
      }
      break;
    }
    case "copy": copyPayments(); break;
  }
});

if (data.games.length > historyLimit) commit(keepRecentGames);
render();
