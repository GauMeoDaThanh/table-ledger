const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("app/assets/index.html", "utf8");
const scripts = ["ledger.js", "chip-scan.js", "app.js", "scan-screen.js"]
  .map(path => fs.readFileSync("app/assets/" + path, "utf8"));
let storage = "";
let clipboard = "";

function launch() {
  const dom = new JSDOM(html, { url: "https://table-ledger.test", runScripts: "outside-only" });
  const { window } = dom;
  window.scrollTo = () => {};
  window.TableLedgerAndroid = {
    load: () => storage,
    save: value => { storage = value; return true; },
    copy: text => { clipboard = text; }
  };
  const dialog = window.document.querySelector("dialog");
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  for (const script of scripts) new vm.Script(script).runInContext(dom.getInternalVMContext());
  return window;
}

let window = launch();
const find = selector => {
  const element = window.document.querySelector(selector);
  assert(element, selector);
  return element;
};
const click = selector => find(selector).click();
const action = name => click('[data-action="' + name + '"]');
const tab = name => click('[data-tab="' + name + '"]');
const selectGame = index => {
  const picker = find("#session-picker");
  picker.value = String(index);
  picker.dispatchEvent(new window.Event("change", { bubbles: true }));
};
const activeSession = () => find("#session-picker").selectedOptions[0].textContent;
const field = (name, value) => { find('dialog [name="' + name + '"]').value = value; };
const submit = () => find("dialog button[type=submit]").click();
const screen = () => find("#screen").textContent;
const amounts = () => JSON.parse(storage).games[0].players.map(p => p.entries);
const rebuy = (index, value) => {
  const selector = '.rebuy-form[data-player="' + index + '"]';
  if (value !== undefined) find(selector + " input").value = value;
  click(selector + " button");
};
const directCount = (index, value) => {
  action("count-" + index);
  if (window.document.querySelector("dialog [data-action=direct]")) action("direct");
  field("amount", value);
  submit();
};

for (const name of ["A", "B", "C", "D"]) {
  action("add");
  field("player", name);
  submit();
}
rebuy(0);
rebuy(2, "20");
rebuy(2);
assert.deepEqual(amounts(), [[20000, 20000], [20000], [20000, 20000, 20000], [20000]]);
rebuy(0, "15");
assert.deepEqual(amounts()[0], [20000, 20000, 15000]);
assert.equal(find('.rebuy-form[data-player="0"] input').value, "");
window.close();
window = launch();
action("undo-0");
assert.deepEqual(amounts()[0], [20000, 20000]);
rebuy(1, "0");
assert.deepEqual(amounts()[1], [20000]);
assert.match(find("#toast").textContent, /positive amount/);
assert.equal(window.document.querySelector("[data-action=undo-1]"), null);
rebuy(1, "bad");
assert.deepEqual(amounts()[1], [20000]);
rebuy(1, "10,5");
assert.deepEqual(amounts()[1], [20000, 10500]);
action("undo-1");
assert.deepEqual(amounts()[1], [20000]);

tab("settle");
assert.match(screen(), /4 players still need/);
action("go-count");
action("count-0");
const chipInput = position => find("#chip-" + position);
const typeChips = (position, value) => {
  const input = chipInput(position);
  input.value = value;
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
};
const pressEnter = input => {
  const enter = new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  input.dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, true);
};
typeChips(0, "15");
typeChips(1, "24");
typeChips(2, "66");
chipInput(0).focus();
pressEnter(chipInput(0));
assert.equal(window.document.activeElement, chipInput(1));
assert.equal(chipInput(1).selectionStart, 0);
assert.equal(chipInput(1).selectionEnd, 2);
chipInput(1).setRangeText("3", chipInput(1).selectionStart, chipInput(1).selectionEnd);
assert.equal(chipInput(1).value, "3");
pressEnter(chipInput(1));
assert.equal(window.document.activeElement, chipInput(2));
assert.equal(chipInput(2).selectionEnd, 2);
pressEnter(chipInput(2));
assert.equal(window.document.activeElement, find("dialog button[type=submit]"));
assert.equal(JSON.parse(storage).games[0].players[0].final, null);
action("reset-2");
assert.equal(chipInput(2).value, "");
assert.equal(chipInput(1).value, "3");
assert.match(find("dialog output").textContent, /21\.000/);
action("clear-count");
assert.equal(chipInput(0).value, "");
assert.equal(chipInput(1).value, "");
assert.equal(find("dialog output").textContent, "0 ₫");
for (let index = 0; index < 6; index++) action("ten-0");
find("#chip-2").value = "1";
find("#chip-2").dispatchEvent(new window.Event("input", { bubbles: true }));
assert.match(find("dialog output").textContent, /65\.000/);
submit();
directCount(1, 35);
directCount(2, 25);
directCount(3, 10);
tab("settle");
assert.match(screen(), /Missing chips · 5\.000/);
assert.doesNotMatch(screen(), /Copy payment list/);
action("go-count");
directCount(3, 20);
tab("settle");
assert.match(screen(), /Extra chips · 5\.000/);
action("go-count");
directCount(3, 15);
tab("settle");
assert.match(screen(), /Balanced · 4 payments/);
assert.match(screen(), /Host collects40\.000/);
assert.match(screen(), /Host pays out40\.000/);
action("copy");
assert.equal(clipboard, [
  "C pays Host (cashier) 35.000 ₫",
  "D pays Host (cashier) 5.000 ₫",
  "Host (cashier) pays A 25.000 ₫",
  "Host (cashier) pays B 15.000 ₫"
].join("\n"));
action("settings");
field("host", "0");
field("gameName", "Friday <poker>");
submit();
assert.match(screen(), /Balanced · 3 payments/);
assert.match(screen(), /Host collects40\.000/);
assert.match(screen(), /Host pays out15\.000/);
action("copy");
assert.equal(clipboard, "C pays A (host) 35.000 ₫\nD pays A (host) 5.000 ₫\nA (host) pays B 15.000 ₫");
action("settings");
field("settlement", "direct");
submit();
action("copy");
assert.equal(clipboard, "C pays A 25.000 ₫\nC pays B 10.000 ₫\nD pays B 5.000 ₫");

window.close();
window = launch();
assert.match(screen(), /140\.000/);
tab("count");
action("count-0");
assert.equal(find("#chip-0").value, "60");
action("clear-count");
assert.equal(find("dialog output").textContent, "0 ₫");
action("close");
action("count-0");
assert.equal(find("#chip-0").value, "60");
action("close");

tab("play");
action("edit-0");
action("custom");
const entries = find("dialog form").querySelectorAll('[name="entry"]');
entries[1].value = "0";
entries[2].value = "15";
submit();
assert.deepEqual(amounts()[0], [20000, 15000]);
tab("settle");
assert.match(screen(), /Extra chips · 5\.000/);
tab("play");
action("edit-0");
find("dialog form").querySelectorAll('[name="entry"]')[1].value = "20";
submit();
action("settings");
field("settlement", "prepaid");
field("host", "-1");
submit();
tab("settle");
assert.match(screen(), /Balanced · 4 payments/);
action("copy");
assert.match(clipboard, /^Host \(cashier\) pays A 65\.000 ₫/);
action("settings");
field("host", "0");
submit();
assert.match(screen(), /Balanced · 3 payments/);
assert.match(screen(), /Host pays out75\.000/);
action("copy");
assert.doesNotMatch(clipboard, /pays A /);

tab("history");
assert.match(screen(), /Game history/);
assert.match(screen(), /Games saved1 \/ 5/);
assert.match(screen(), /140\.000 ₫ in buy-ins/);
assert.match(screen(), /Balanced/);
assert.equal(find(".history-card h2").textContent, "Friday <poker>");
assert.equal(find(".history-card meter").value, 140000);
assert.match(screen(), /Total rebuys3/);
assert.match(screen(), /Your performance/);
assert.match(screen(), /Net result\+25\.000 ₫/);
assert.match(screen(), /Games won1/);
assert.match(find(".history-result").textContent, /Your result\+25\.000 ₫/);
assert.equal(find("#screen").querySelector("button, select"), null);
assert.equal(find("header [data-action=new]").textContent, "+ New game");
action("new");
assert.match(screen(), /Add your first player/);
tab("history");
assert.match(screen(), /Games saved2 \/ 5/);
assert.match(screen(), /1 of 2 saved games counted/);
assert.match(find(".history-card").textContent, /No players/);
selectGame(0);
assert.match(screen(), /140\.000/);
assert.match(activeSession(), /Friday <poker>/);
tab("count");
selectGame(1);
assert.match(screen(), /Final chips/);
assert.match(screen(), /0 of 0 counted/);
selectGame(0);
assert.match(screen(), /4 of 4 counted/);
window.close();
const legacy = JSON.parse(storage);
delete legacy.games[0].settlementMode;
delete legacy.games[0].hostPlayer;
legacy.games[0].upfront = false;
storage = JSON.stringify(legacy);
window = launch();
tab("settle");
assert.match(screen(), /Balanced · 3 payments/);
action("copy");
assert.match(clipboard, /^C pays A 25\.000 ₫/);
tab("history");
assert.match(screen(), /Game settings → Host player/);
assert.match(find(".history-result").textContent, /Host player not selected/);
assert.doesNotMatch(screen(), /Net result/);
tab("settle");
action("settings");
field("host", "0");
submit();
tab("history");
assert.match(screen(), /Net result\+25\.000 ₫/);
window.close();
legacy.games[0].upfront = true;
legacy.games[0].chips = [500, 1000, 2000, 5000];
storage = JSON.stringify(legacy);
window = launch();
tab("settle");
assert.match(screen(), /Host pays out140\.000/);
action("settings");
assert.equal(find("dialog [name=chips]").value, "0.5, 1, 2, 5");
field("buyin", "25");
submit();
assert.deepEqual(JSON.parse(storage).games[0].chips, [500, 1000, 2000, 5000]);
tab("play");
rebuy(1);
assert.deepEqual(amounts()[1], [20000, 25000]);
action("undo-1");
assert.deepEqual(amounts()[1], [20000]);
window.close();

const longHistory = {
  active: 0,
  games: Array.from({ length: 7 }, (_, index) => ({
    ...structuredClone(legacy.games[0]),
    date: new Date(2026, 10, index + 1).toISOString(),
    name: "Night " + (index + 1),
    hostPlayer: "A"
  }))
};
longHistory.games[3].players[0].final = 10000;
longHistory.games[3].players[1].final = 90000;
longHistory.games[4].players[0].final = null;
longHistory.games[5].players[0].final += 5000;
longHistory.games[6].players[0].final = 40000;
longHistory.games[6].players[1].final = 60000;
storage = JSON.stringify(longHistory);
window = launch();
assert.equal(JSON.parse(storage).active, 4);
tab("history");
assert.match(screen(), /Games saved5 \/ 5/);
const cards = () => [...window.document.querySelectorAll(".history-card")];
assert.deepEqual(cards().map(card => card.querySelector("h2").textContent),
  ["Night 7", "Night 6", "Night 5", "Night 4", "Night 3"]);
assert.match(activeSession(), /Night 7/);
assert.match(cards()[1].textContent, /Needs recount/);
assert.match(cards()[2].textContent, /Counting chips/);
assert.match(screen(), /Net result−5\.000 ₫/);
assert.match(screen(), /Games lost1/);
assert.match(screen(), /Break-even games1/);
assert.match(screen(), /3 of 5 saved games counted/);
assert.match(cards()[0].querySelector(".history-result").textContent, /Your result0 ₫/);
assert.match(cards()[1].querySelector(".history-result").textContent, /Pending chip counts/);
assert.match(cards()[2].querySelector(".history-result").textContent, /Pending chip counts/);
assert.match(cards()[3].querySelector(".history-result").textContent, /Your result−30\.000 ₫/);
selectGame(0);
assert.match(activeSession(), /Night 3/);
tab("settle");
action("new");
assert.match(screen(), /Add your first player/);
assert.match(find("#toast").textContent, /Oldest game removed/);
assert.deepEqual(JSON.parse(storage).games.map(item => item.name ?? null),
  ["Night 4", "Night 5", "Night 6", "Night 7", null]);
window.close();
window = launch();
tab("history");
assert.equal(cards().length, 5);
assert.match(cards()[0].textContent, /No players/);
assert.match(screen(), /Net result−30\.000 ₫/);
window.close();
longHistory.active = 3;
storage = JSON.stringify(longHistory);
window = launch();
assert.equal(JSON.parse(storage).active, 1);
assert.match(activeSession(), /Night 4/);
window.close();
console.log("Passed: Enter navigation and selection, chip resets and cancel, chip reconciliation, host performance, session switching, and five-game retention.");

storage = "";
window = launch();
action("add");
field("player", "Scanner");
submit();
tab("count");
action("count-0");
action("scan");
const values = (color, amount) => {
  find('[data-color="' + color + '"]').value = amount;
};
values("green", "2");
values("red", "5");
submit();
assert.match(find("#dialog-title").textContent, /Scan Scanner/);
values("green", "2");
values("red", "4");
values("blue", "2");
submit();
assert.match(find("dialog .error").textContent, /Set a value/);
action("scan-settings");
values("blue", "1");
submit();
assert.equal(find('[data-color="red"]').value, "4");
submit();
let savedScan = JSON.parse(storage).games[0].players[0];
assert.equal(savedScan.final, 26000);
assert.equal(savedScan.scanCount.counts.blue, 2);
action("count-0");
action("scan-settings");
values("red", "7");
submit();
action("close");
assert.equal(JSON.parse(storage).games[0].players[0].final, 34000);
action("count-0");
action("manual");
action("direct");
field("amount", "20");
submit();
savedScan = JSON.parse(storage).games[0].players[0];
assert.equal(savedScan.final, 20000);
assert.equal(savedScan.scanCount, undefined);
window.close();

const detector = vm.runInNewContext(scripts[1] + "\nChipScan");
function testLayers(type, thickness, layers) {
  const colors = {
    green: [48, 170, 114], red: [228, 64, 32], blue: [14, 87, 209],
    yellow: [235, 213, 30], purple: [128, 51, 168], white: [234, 231, 224]
  };
  const width = 100;
  const height = layers.length * thickness;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const [r, g, b] = colors[layers[Math.floor(y / thickness)]];
    for (let x = 0; x < width; x++) {
      if (type === "B" && x % 51 > 34) continue;
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  assert.deepEqual(Array.from(detector.estimate({ width, height, data }, type)), layers);
}
testLayers("A", 6, ["yellow", "yellow", "blue", "red", "green"]);
testLayers("B", 8, ["yellow", "white", "green", "purple", "blue"]);
console.log("Passed: session chip mapping, scan review and corrections, recalculation, and synthetic stack color detection.");
