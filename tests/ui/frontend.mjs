/* Loads the real index.html + app.js in jsdom and drives it against the
   running demo server, so the rendering path is genuinely exercised. */
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { WebSocket as RealWebSocket } from "ws";

// BUSPIRATE_UI_BASE lets `make ui-test` run its demo on a port of its own, so
// the suite can run while a real dashboard holds the default one.
const BASE = process.env.BUSPIRATE_UI_BASE || "http://127.0.0.1:8765";
const ROOT = new URL("../../buspirate/web/static/", import.meta.url).pathname;
const html = fs.readFileSync(`${ROOT}/index.html`, "utf8");
const js = fs.readFileSync(`${ROOT}/app.js`, "utf8");

// This suite disconnects, connects to the first port offered, and presses
// every button — against a real board that is a stranger driving the
// hardware. Before sending a single command, insist the server is a demo:
// a `--demo` server reports `simulated` even while disconnected, a real one
// does not.
const probe = await (await fetch(`${BASE}/api/state`)).json();
if (!probe.status.simulated) {
  console.error(
    `refusing to run: ${BASE} is a real dashboard, not a --demo one, and this ` +
      "suite would drive its hardware. Start a demo server (make ui-test does) " +
      "or point BUSPIRATE_UI_BASE at one."
  );
  process.exit(2);
}

// The server keeps the device connected across page loads, which is what we
// want in real use — so start from a known state.
await fetch(`${BASE}/api/run`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ panel: "connection", action: "disconnect", params: {} }),
});

const dom = new JSDOM(html, { url: BASE, runScripts: "outside-only", pretendToBeVisual: true });
const { window } = dom;
window.fetch = (path, options) => fetch(path.startsWith("http") ? path : BASE + path, options);
window.WebSocket = RealWebSocket;  // a real socket, so the live log is genuinely tested
window.confirm = () => true;  // jsdom has no confirm(); accept every confirming action
window.localStorage.clear();

const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  <- " + detail}`);
  if (!ok) failures.push(name);
};
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

window.eval(js);
await settle();

// The USB LED is a pulse, not a state, so watch for it rather than sampling.
let usbFlashes = 0;
new window.MutationObserver((records) => {
  for (const r of records) {
    if (r.target.dataset?.led === "USB" && r.target.classList.contains("led--flash")) usbFlashes++;
  }
}).observe(window.document.body, {
  subtree: true, attributes: true, attributeFilter: ["class"],
});

const $ = (id) => window.document.getElementById(id);

// --- before connecting
check("welcome screen is shown", !$("welcome").hidden);
check("panel is hidden", $("panel").hidden);
check("status reads not connected", $("status-text").textContent === "Not connected");
const options = [...$("port-select").options].map((o) => o.textContent);
check("port picker offers the simulated device", options.some((o) => o.includes("simulated-v3")), options.join("|"));
check("welcome offers a simulated board", !!$("connect-simulated"));
check("nav lists every panel plus the guide and About", $("nav").children.length === 11, `${$("nav").children.length}`);
check("no HiZ button until a board is connected", $("nav").querySelector(".nav__hiz-btn") === null);

// --- connect
$("connect").click();
await settle(600);
check("welcome hidden after connecting", $("welcome").hidden);
check("a Bus Pirate's menu has no group headings", $("nav").querySelector(".nav__heading") === null);
check("panel visible after connecting", !$("panel").hidden);
check("status shows the device", /SIMULATED Bus Pirate v3/.test($("status-text").textContent), $("status-text").textContent);
check("the top bar holds no buttons or pickers, only status",
  window.document.querySelector(".topbar").querySelectorAll("button, select").length === 0,
  [...window.document.querySelector(".topbar").querySelectorAll("button, select")].map((n) => n.id || n.textContent).join("|"));

// --- USB indicator
check("USB indicator names the port", /USB: simulated-v3/.test($("usb").textContent), $("usb").textContent);

// --- the indicator LEDs, inferred from what we have asked the board to do
const leds = () => [...$("leds").children]
  .map((n) => `${n.dataset.led}:${n.classList.contains("led--on") ? "on" : "off"}`)
  .join(" ");
check("LED strip names all four LEDs",
  $("leds") && [...$("leds").children].map((n) => n.dataset.led).join(",") === "PWR,USB,MODE,VREG",
  $("leds") ? leds() : "no #leds element");
check("PWR and MODE light up once connected", /PWR:on/.test(leds()) && /MODE:on/.test(leds()), leds());
check("VREG stays dark until the supplies are switched on", /VREG:off/.test(leds()), leds());
check("USB is not steadily lit — it only flashes on traffic", /USB:off/.test(leds()), leds());

// --- the variant switch: the Connection panel's "Follow the board"
// action, the one place it lives.
const showBoard = async (variant, back = "I2C") => {
  [...$("nav").children].find((b) => b.textContent === "Connection").click();
  await settle(200);
  const form = $("panel").querySelector('[data-action="set_variant"]');
  form.querySelector('[name="variant"]').value = variant;
  form.querySelector("button").click();
  await settle(700);
  [...$("nav").children].find((b) => b.textContent === back).click();
  await settle(300);
};
{
  [...$("nav").children].find((b) => b.textContent === "Connection").click();
  await settle(200);
  const picker = $("panel").querySelector('[data-action="set_variant"] [name="variant"]');
  check("the Connection panel offers every board",
    picker && [...picker.options].map((o) => o.value).join(",") === "auto,v3,v4,bitpirate,bp6",
    picker ? [...picker.options].map((o) => o.value).join(",") : "no picker");
  check("with the board names from buspirate.boards",
    picker && [...picker.options].some((o) => /ESP32 Bit Pirate/.test(o.textContent)),
    picker ? [...picker.options].map((o) => o.textContent).join("|") : "no picker");
}
check("no mismatch warning while following detection", $("variant-warning").hidden);

// --- I2C panel
const navButtons = [...$("nav").children];
navButtons.find((b) => b.textContent === "I2C").click();
await settle(200);
const panelText = $("panel").textContent;
check("I2C panel renders its blurb", panelText.includes("Two wires, many devices"));
check("wiring block names SDA", panelText.includes("SDA"));
check("cable caveat is shown", panelText.includes("SparkFun"));
check("wiring rows are bands in the wire's colour", ($("panel").querySelector(".wiring td.band")?.getAttribute("style") || "").includes("background"));

// --- hook-up diagram: the board photo with this panel's pins ringed
const boardSvg = $("panel").querySelector(".card-img--board");
check("the board photo is drawn", boardSvg !== null);
check("board photo is the bundled one",
  boardSvg && boardSvg.querySelector("image").getAttribute("href") === "/static/img/board-v3.png");
const rings = boardSvg ? [...boardSvg.querySelectorAll("circle")] : [];
check("all ten header pins are marked", rings.length === 10, `${rings.length}`);
const callouts = boardSvg ? [...boardSvg.querySelectorAll(".boardlabel")].map((t) => t.textContent) : [];
check("I2C callouts name the target pins",
  callouts.includes("MOSI → SDA") && callouts.includes("CLK → SCL"), callouts.join(" | "));
check("only the pins this panel uses are called out",
  callouts.length === $("panel").querySelectorAll(".wiring tr").length,
  `${callouts.length} callouts vs ${$("panel").querySelectorAll(".wiring tr").length} wires`);
check("callouts sit outside the photo",
  boardSvg && boardSvg.getAttribute("viewBox").startsWith("-"),
  boardSvg && boardSvg.getAttribute("viewBox"));
const ledMarks = boardSvg ? [...boardSvg.querySelectorAll("rect.led")] : [];
check("all four LEDs are drawn on the board photo", ledMarks.length === 4, `${ledMarks.length}`);
check("the LEDs sit along the top edge of the photo",
  ledMarks.every((r) => Number(r.getAttribute("y")) < 120), ledMarks.map((r) => r.getAttribute("y")).join(","));
check("the board photo says the LED states are inferred",
  $("panel").textContent.includes("no command that reads the LEDs back"));

await showBoard("v4");
check("switching to v4 redraws the diagram with the v4 board",
  $("panel").querySelector(".card-img--board image").getAttribute("href") === "/static/img/board-v4.jpg",
  $("panel").querySelector(".card-img--board image").getAttribute("href"));
check("the v4 header shows twelve pins",
  $("panel").querySelectorAll(".card-img--board circle").length === 12,
  `${$("panel").querySelectorAll(".card-img--board circle").length}`);
// Regression check: the caption used to read the DETECTED variant rather
// than the effective one, so it kept saying "Bus Pirate v3" under a v4
// photo whenever an override was active.
const v4Captions = [...$("panel").querySelectorAll(".caption")].map((p) => p.textContent).join(" | ");
check("the caption under the v4 photo names the v4 board, not v3",
  v4Captions.includes("Bus Pirate v4.0") && !v4Captions.includes("Bus Pirate v3.6"),
  v4Captions);
check("overriding onto the wrong board warns", !$("variant-warning").hidden);
await showBoard("v3");
check("an override that agrees with the hardware does not warn",
  $("variant-warning").hidden, `warning text: ${$("variant-warning").textContent}`);
await showBoard("auto");
check("returning to auto clears the warning", $("variant-warning").hidden);

const cards = $("panel").querySelectorAll(".card-img:not(.card-img--board)");
check("both reference cards are drawn", cards.length === 2, `${cards.length}`);
const images = [...cards].map((c) => c.querySelector("image").getAttribute("href"));
check("cards use the bundled artwork", images.join(",") === "/static/img/refcard.png,/static/img/seeed-cable.png", images.join(","));
const marks = cards[0].querySelectorAll("rect");
check("the I2C column is marked on the card", marks.length >= 3, `${marks.length}`);
check("the credit is shown", $("panel").textContent.includes("Dangerous Prototypes"));
// CLK is purple: the firmware's own pin table calls it PU, and a real
// cable's CLK lead is purple — the pink once sampled from the cable card
// image was the scan, not the wire.
check("cable colours are the corrected ones",
  ($("panel").querySelector(".wiring td.band")?.getAttribute("style") || "").includes("#9b59d6"),
  $("panel").querySelector(".wiring td.band")?.getAttribute("style"));

const scan = $("panel").querySelector('[data-action="scan"]');
check("scan form has three inputs", scan.querySelectorAll("input,select").length === 3);
check("power and pull-ups start unticked",
  !scan.querySelector('[name="power"]').checked && !scan.querySelector('[name="pullups"]').checked);
scan.querySelector('[name="power"]').checked = true;
scan.querySelector("button").click();
await settle(800);
const scanText = scan.querySelector(".result").textContent;
check("scan found 0x50 and 0x68", scanText.includes("0x50") && scanText.includes("0x68"), scanText.slice(0, 80));
check("scan names the EEPROM", scanText.includes("24Cxx EEPROM"));
check("the MODE LED is still lit in a bus mode", /MODE:on/.test(leds()), leds());
check("the VREG LED follows the supplies the scan switched on", /VREG:on/.test(leds()), leds());
check("the USB LED flashed while the scan was talking to the board",
  usbFlashes > 0, `${usbFlashes} flashes seen`);
const boardLitCount = () =>
  [...$("panel").querySelectorAll(".card-img--board rect.led")]
    .filter((r) => r.classList.contains("led--on")).length;
check("the LEDs on the board photo keep up with the status strip",
  boardLitCount() === 3, `${boardLitCount()} of 3 lit on the photo`);

// --- Read the sensors: one click, raw bytes beside their translation
const sensorsForm = $("panel").querySelector('[data-action="read_sensors"]');
check("there is a one-click Read the sensors button", !!sensorsForm);
sensorsForm.querySelector("button").click();
await settle(800);
const sensorsTable = sensorsForm.querySelector(".result table");
check("Read the sensors lists raw bytes and what they mean",
  !!sensorsTable && sensorsTable.textContent.includes("Raw bytes") && sensorsTable.textContent.includes("What it means"),
  sensorsForm.querySelector(".result").textContent.slice(0, 120));
check("chips it does not know are called not recognised, not guessed at",
  sensorsTable && sensorsTable.textContent.includes("not recognised"));

// --- LCD: type a message, see the hex (with meanings), then send it
const lcdTranslate = $("panel").querySelector('[data-action="lcd_translate"]');
const lcdSend = $("panel").querySelector('[data-action="lcd_send"]');
check("the LCD message box is a multi-line text area",
  lcdTranslate && lcdTranslate.querySelector('textarea[name="message"]') !== null);
lcdTranslate.querySelector("button").click();
await settle(600);
const lcdScript = lcdSend.querySelector('textarea[name="script"]').value;
check("Translate fills Send to an LCD with hex and what each step means",
  lcdScript.includes("3c 38") && lcdScript.includes("# wake-up 1 of 3") && lcdScript.includes("# 'H'"),
  lcdScript.slice(0, 80));
lcdSend.querySelector('[name="address"]').value = "0x50";  // the simulator has no LCD
lcdSend.querySelector("button").click();
await settle(1500);
check("Send writes the edited script", /Sent \d+ bytes to 0x50/.test(lcdSend.querySelector(".result").textContent),
  lcdSend.querySelector(".result").textContent.slice(0, 80));

// --- hex rendering
const reg = $("panel").querySelector('[data-action="read_register"]');
reg.querySelector("button").click();
await settle(600);
const hex = reg.querySelector(".hexdump");
check("register read renders a hexdump", !!hex, reg.querySelector(".result").textContent.slice(0, 80));
check("hexdump has an offset column", hex && hex.textContent.startsWith("000000"), hex && hex.textContent.slice(0, 20));
reg.querySelector('[name="show"]').value = "dec";
reg.querySelector("button").click();
await settle(600);
const decTable = reg.querySelector(".result table");
check("Show as decimal renders a table", !!decTable && decTable.textContent.includes("Decimal"),
  reg.querySelector(".result").textContent.slice(0, 80));
reg.querySelector('[name="show"]').value = "hex";

// --- an error must be a sentence, not a traceback
const write = $("panel").querySelector('[data-action="write"]');
write.querySelector('[name="address"]').value = "0x11";
write.querySelector("button").click();
await settle(600);
const writeMsg = write.querySelector(".result").textContent;
check("a NACK renders as a plain sentence", writeMsg.includes("did not acknowledge"), writeMsg.slice(0, 80));
check("no traceback leaks to the UI", !writeMsg.includes("Traceback"));

// --- traffic log
check("traffic log received frames", $("log-lines").children.length > 0, `${$("log-lines").children.length}`);
check("log counts frames", /frames/.test($("log-count").textContent), $("log-count").textContent);

// --- SPI panel + table/kv rendering
navButtons.find((b) => b.textContent === "SPI").click();
await settle(200);
const jedec = $("panel").querySelector('[data-action="jedec_id"]');
jedec.querySelector("button").click();
await settle(600);
check("SPI identify renders a key/value table", jedec.querySelector("table.data") !== null);
check("SPI identify shows the raw id", jedec.querySelector(".result").textContent.includes("a5 a5 a5"));

// --- pins panel renders pin tiles
navButtons.find((b) => b.textContent === "Pins & power").click();
await settle(200);
// The supplies get a switch of their own: one click, and it says which way
// it is. Found on a real v3 — the only control used to be a checkbox that did
// nothing until a separate "Set the pins" button was pressed.
const switchButton = () =>
  $("panel").querySelector('[data-action="supplies"] button');
const actionOrder = [...$("panel").querySelectorAll("[data-action]")].map((a) => a.dataset.action);
check("the supplies switch comes first on Pins & power", actionOrder[0] === "supplies", actionOrder.join(","));
const vregLit = () => $("leds").querySelector('[data-led="VREG"]').classList.contains("led--on");
const saysOn = () => /^On — switch off$/.test(switchButton().textContent);
const saysOff = () => /^Off — switch on$/.test(switchButton().textContent);
check("the switch says which way the supplies are, and agrees with VREG",
  (saysOn() && vregLit()) || (saysOff() && !vregLit()), switchButton().textContent);
const wasOn = saysOn();
switchButton().click();
await settle(600);
check("one click flips the supplies, and the switch and VREG both follow",
  wasOn ? saysOff() && !vregLit() : saysOn() && vregLit(), switchButton().textContent);
if (!saysOn()) {
  switchButton().click();
  await settle(600);
}
check("the switch can turn the supplies on", saysOn() && vregLit(), switchButton().textContent);

// HiZ, under Connection in the left column on every page: one click lets go of
// the target and stays connected. The button is also the indicator: "Live",
// highlighted, while something holds the target; "HiZ" once released.
const hizButton = () => $("nav").querySelector(".nav__hiz-btn");
const isLive = () => hizButton().classList.contains("nav__hiz-btn--live");
check("the top bar shows the app version", /^v\d+\.\d+\.\d+$/.test($("app-version").textContent), $("app-version").textContent);
check("the HiZ button is in the left column once connected", !!hizButton());
check("HiZ sits straight under the Connection tab",
  hizButton().closest(".nav__hiz").previousElementSibling?.textContent === "Connection",
  hizButton().closest(".nav__hiz").previousElementSibling?.textContent);
check("with the supplies on, the button reads Live and is highlighted",
  hizButton().textContent === "Live" && isLive(), hizButton().textContent);
check("its tooltip says what is live", /supplies on/.test(hizButton().title), hizButton().title);
hizButton().click();
check("the click shows at once", hizButton().textContent === "Releasing…", hizButton().textContent);
await settle(300);
check("Releasing… is held long enough to be seen, even on a fast board",
  hizButton().textContent === "Releasing…", hizButton().textContent);
await settle(600);
check("then it confirms, filled green",
  hizButton().textContent === "Released ✓" && hizButton().classList.contains("nav__hiz-btn--released"),
  hizButton().textContent);
await settle(1600);
check("HiZ switches the supplies off, and the switch and VREG follow", saysOff() && !vregLit(),
  switchButton().textContent);
check("released, the button reads HiZ and is not highlighted",
  hizButton().textContent === "HiZ" && !isLive(), hizButton().textContent);
check("HiZ stays connected", !$("panel").hidden && /SIMULATED/.test($("status-text").textContent),
  $("status-text").textContent);
switchButton().click();
await settle(600);
check("the supplies come back on after HiZ", saysOn() && vregLit(), switchButton().textContent);
check("and the button goes back to Live without a page change",
  hizButton().textContent === "Live" && isLive(), hizButton().textContent);

const setPins = $("panel").querySelector('[data-action="set_pins"]');
check("the pin card has no supplies box — the switch owns them",
  setPins.querySelector('[name="power"]') === null);
check("the pin card's button says what it does",
  setPins.querySelector("button").textContent === "Apply to the board",
  setPins.querySelector("button").textContent);
check("the pin card says nothing happens until Apply",
  /nothing changes/i.test(setPins.textContent));
setPins.querySelector("button").click();
await settle(600);
const pinTiles = setPins.querySelectorAll(".pin");
check("pins render as tiles", pinTiles.length === 7, `${pinTiles.length}`);
check("applying the pins leaves the supplies on",
  [...pinTiles].some((p) => p.textContent === "power high"));

switchButton().click();
await settle(600);
check("and one more click switches them off", saysOff() && !vregLit(), switchButton().textContent);

// --- a live sniffer takes the port and streams decoded events
navButtons.find((b) => b.textContent === "I2C").click();
await settle(200);
const sniff = $("panel").querySelector('[data-action="sniff"]');
sniff.querySelector("button").click();
await settle(1200);
const pane = sniff.querySelector(".stream");
check("sniffer opens a live pane", pane !== null);
check("sniffer pane explains the notation", /START|start/.test(pane.textContent), pane.textContent.slice(0, 60));
check("sniffer decodes events", pane.querySelectorAll(".tok").length > 0, `${pane ? pane.querySelectorAll(".tok").length : 0}`);
check("decoded tokens include a START", [...pane.querySelectorAll(".tok")].some((t) => t.textContent === "START"));
check("header says a sniffer is running", /sniffer running/.test($("status-text").textContent), $("status-text").textContent);

// other actions must be refused while it holds the port
const scanAgain = $("panel").querySelector('[data-action="scan"]');
scanAgain.querySelector("button").click();
await settle(600);
check("other actions are refused while sniffing",
  /has the port/.test(scanAgain.querySelector(".result").textContent),
  scanAgain.querySelector(".result").textContent.slice(0, 60));

pane.querySelector("button").click();
await settle(1500);
check("stopping reports the totals", /events in/.test(pane.textContent), pane.textContent.slice(0, 80));
check("header clears after stopping", !/sniffer running/.test($("status-text").textContent));
scanAgain.querySelector("button").click();
await settle(900);
check("the device works again after a sniff",
  scanAgain.querySelector(".result").textContent.includes("0x50"),
  scanAgain.querySelector(".result").textContent.slice(0, 60));

// --- the board's own terminal, opened as an input-carrying stream, now on
// its own Terminal panel (moved off Connection so open/type/stop are one
// group in one place)
navButtons.find((b) => b.textContent === "Terminal").click();
await settle(200);
check("send_keys has no automatic form on the Terminal panel — only the "
  + "console's typing surface drives it",
  $("panel").querySelector('[data-action="send_keys"]') === null);
const term = $("panel").querySelector('[data-action="open_terminal"]');
term.querySelector("button").click();
await settle(900);
// Opening it re-renders the whole panel from state (see app.js renderPanel):
// the pane is the panel's only content now, so re-query from #panel rather
// than the (possibly now-detached) `term` node.
const termPane = $("panel").querySelector(".stream");
check("opening the terminal starts a live pane", termPane !== null);
check("the terminal pane offers an input line",
  termPane && termPane.querySelector(".stream__input") !== null);
check("the terminal is ready to type into the moment it opens",
  termPane && window.document.activeElement === termPane.querySelector(".stream__input"));
check("you type into the console itself: the field is inside it, and it shows a cursor",
  termPane && termPane.querySelector(".stream__term .stream__input") !== null
    && termPane.querySelector(".stream__console .stream__cursor") !== null);
check("Stop is the first control in the pane — nothing else on this panel",
  termPane && termPane.querySelector("button").textContent === "Stop");

// While the board's own terminal is open its commands drive MODE and VREG,
// which the dashboard cannot see: the strip must say "unknown", not guess.
const stripLed = (name) => $("leds").querySelector(`[data-led="${name}"]`);
check("MODE and VREG read as unknown while the terminal is open",
  ["MODE", "VREG"].every((n) => stripLed(n).classList.contains("led--unknown")
    && !stripLed(n).classList.contains("led--on")
    && /unknown/.test(stripLed(n).title)),
  ["MODE", "VREG"].map((n) => `${n}: ${stripLed(n).className} / ${stripLed(n).title}`).join(" | "));
check("PWR is still shown as known and lit",
  stripLed("PWR").classList.contains("led--on") && !stripLed("PWR").classList.contains("led--unknown"));

// A panel with no wiring card used to hand `null` to replaceChildren(), which,
// unlike el(), prints it: the Terminal panel read "null" under its blurb.
const strayNull = () =>
  [...$("panel").childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === "null");
check("nothing on the Terminal panel reads a stray 'null'", !strayNull());

const line = termPane.querySelector(".stream__input");
const consoleText = () => {
  const out = $("panel").querySelector(".stream__console");
  return out ? out.textContent : "";
};
const prompts = () => (consoleText().match(/HiZ>/g) || []).length;

// Every key goes to the board as it is typed, the way `screen` does it —
// nothing is batched into a line and nothing is appended. Record what the
// page sends so each check can see the exact keys.
const sent = [];
const realFetch = window.fetch;
window.fetch = (path, options) => {
  if (options && options.body && options.body.includes('"send_keys"')) {
    sent.push(JSON.parse(options.body).params.keys);
  }
  return realFetch(path, options);
};
const sentSince = (mark) => sent.slice(mark).join("");
// What typing a printable key does to a text field: the character lands,
// then an input event says so.
const typeKeys = (field, text) => {
  for (const ch of text) {
    field.value += ch;
    field.dispatchEvent(new window.InputEvent("input", { data: ch, inputType: "insertText", bubbles: true }));
  }
};
const pressKey = (field, init) =>
  field.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
const enter = (field) => pressKey(field, { key: "Enter", code: "Enter" });

check("there is no Send button — keys go as they are typed",
  ![...termPane.querySelectorAll("button")].some((b) => b.textContent === "Send"));

let mark = sent.length;
typeKeys(line, "?");
enter(line);
await settle(900);
check("typing ? then Return sends exactly those two keys",
  sentSince(mark) === "?\r", JSON.stringify(sentSince(mark)));
check("the board's reply is shown as text, the way a terminal shows it",
  consoleText().includes("General commands"), JSON.stringify(consoleText().slice(0, 120)));
check("what you type appears through the board's own echo",
  consoleText().includes("?\nGeneral commands"), JSON.stringify(consoleText().slice(0, 120)));
check("the console shows no hex tokens",
  termPane.querySelectorAll(".tok").length === 0, `${termPane.querySelectorAll(".tok").length}`);
check("the typing surface stays empty — the console is the display",
  line.value === "", JSON.stringify(line.value));
check("the field is not disabled while idle", !line.disabled);

// Found on a real v3: a line-based input answered "Space to continue" AND
// "Any key to exit" with one line, because Enter was appended. A lone key
// must go alone.
mark = sent.length;
typeKeys(line, " ");
await settle(600);
check("a single space goes out as a single space, with no Enter after it",
  sentSince(mark) === " ", JSON.stringify(sentSince(mark)));

// Return on its own is how you ask a Bus Pirate for a fresh prompt.
const promptsBefore = prompts();
mark = sent.length;
enter(line);
await settle(900);
check("Return alone sends a CR and gets a fresh prompt",
  sentSince(mark) === "\r" && prompts() > promptsBefore,
  `${JSON.stringify(sentSince(mark))}, prompts ${promptsBefore} -> ${prompts()}`);

// Backspace goes to the board, whose BS-space-BS echo the pane applies.
mark = sent.length;
typeKeys(line, "ab");
pressKey(line, { key: "Backspace", code: "Backspace" });
await settle(900);
check("Backspace is sent as a backspace",
  sentSince(mark) === "ab\b", JSON.stringify(sentSince(mark)));
check("the pane applies the board's backspace echo",
  consoleText().endsWith("a") && !consoleText().includes("\b"),
  JSON.stringify(consoleText().slice(-20)));
enter(line);  // finish the half-typed line on the board
await settle(600);

// ⌘ shortcuts belong to the window — copy must never type into the board.
mark = sent.length;
pressKey(line, { key: "c", code: "KeyC", metaKey: true });
await settle(300);
check("⌘C sends nothing to the board", sentSince(mark) === "", JSON.stringify(sentSince(mark)));

// A dead key (the ~ on a Swiss or German layout) is composed: nothing may go
// out until the character lands, and one Return must then send it and the
// CR. WebKit's order — the app's own window, recorded on a Swiss layout
// (⌥N, then Return): the composing input events, compositionend, then a
// Return whose `key` is the committed text glued to a CR ("~\r"), keyCode
// 192. Only `code` still says Enter.
mark = sent.length;
line.dispatchEvent(new window.CompositionEvent("compositionstart", { data: "", bubbles: true }));
line.value = "~";
line.dispatchEvent(new window.InputEvent("input",
  { data: "~", inputType: "insertCompositionText", isComposing: true, bubbles: true }));
check("nothing is sent while the dead key is still composing",
  sentSince(mark) === "", JSON.stringify(sentSince(mark)));
line.dispatchEvent(new window.InputEvent("input",
  { data: "~", inputType: "insertFromComposition", isComposing: true, bubbles: true }));
line.dispatchEvent(new window.CompositionEvent("compositionend", { data: "~", bubbles: true }));
pressKey(line, { key: "~\r", code: "Enter", keyCode: 192 });
await settle(900);
check("⌥N then one Return sends ~ and a CR (WebKit's order)",
  sentSince(mark) === "~\r", JSON.stringify(sentSince(mark)));
check("the field is empty again after the composed key", line.value === "", JSON.stringify(line.value));

// Chrome's order: the Return arrives while still composing, then the
// composition ends.
mark = sent.length;
line.dispatchEvent(new window.CompositionEvent("compositionstart", { data: "", bubbles: true }));
line.value = "~";
line.dispatchEvent(new window.InputEvent("input",
  { data: "~", inputType: "insertCompositionText", isComposing: true, bubbles: true }));
pressKey(line, { key: "Enter", code: "Enter", isComposing: true });
check("a Return during composition sends nothing yet",
  sentSince(mark) === "", JSON.stringify(sentSince(mark)));
line.dispatchEvent(new window.CompositionEvent("compositionend", { data: "~", bubbles: true }));
await settle(900);
check("once the ~ lands, it and the CR go out (Chrome's order)",
  sentSince(mark) === "~\r", JSON.stringify(sentSince(mark)));

// Keys typed faster than the board is written to must arrive in order.
mark = sent.length;
typeKeys(line, "abc");
enter(line);
await settle(900);
check("keys typed in a burst arrive in order", sentSince(mark) === "abc\r", JSON.stringify(sentSince(mark)));

check("the field does not autocorrect, autocapitalise or spellcheck commands",
  line.getAttribute("autocapitalize") === "off"
    && line.getAttribute("autocorrect") === "off"
    && line.getAttribute("spellcheck") === "false",
  `${line.getAttribute("autocapitalize")}/${line.getAttribute("autocorrect")}/${line.getAttribute("spellcheck")}`);

// --- the regression this fix exists for: leaving the Terminal panel used to
// destroy the live pane outright — the header still said "running", but the
// Stop button and console were gone with no way back. The pane must be
// derivable from state, not just from the action result that first created
// it.
navButtons.find((b) => b.textContent === "I2C").click();
await settle(200);
check("navigating away leaves the stream running (header still says so)",
  /Board terminal running/.test($("status-text").textContent), $("status-text").textContent);
check("the pane is gone from the DOM while looking at another panel",
  $("panel").querySelector(".stream") === null);
navButtons.find((b) => b.textContent === "Terminal").click();
await settle(200);
const revivedPane = $("panel").querySelector(".stream");
check("returning to the Terminal panel shows the live pane again", revivedPane !== null);
const revivedStop = revivedPane && revivedPane.querySelector("button");
check("the revived pane has a working Stop button",
  revivedStop !== null && revivedStop.textContent === "Stop" && !revivedStop.disabled);
check("the revived pane still offers the input line",
  revivedPane && revivedPane.querySelector(".stream__input") !== null);

// The revived pane must be live, not a static leftover: typing into it
// still reaches the board.
const revivedLine = revivedPane.querySelector(".stream__input");
const revivedPromptsBefore = prompts();
typeKeys(revivedLine, "?");
enter(revivedLine);
await settle(900);
check("the revived pane keeps receiving output, as text",
  prompts() > revivedPromptsBefore, `${revivedPromptsBefore} -> ${prompts()}`);
check("the revived pane reads no stray 'null' either", !strayNull());

window.fetch = realFetch;
revivedPane.querySelector("button").click();  // Stop — first button, same as the sniffer pane
await settle(900);
check("the input line goes away when the stream stops",
  $("panel").querySelector(".stream__input") === null);
check("navigating back after stopping shows no stale pane",
  (() => {
    navButtons.find((b) => b.textContent === "I2C").click();
    navButtons.find((b) => b.textContent === "Terminal").click();
    return $("panel").querySelector(".stream") === null;
  })());

// --- the guide, rendered in the UI
// Open it from the I2C panel: the guide follows whichever panel you are on.
navButtons.find((b) => b.textContent === "I2C").click();
await settle(200);
const guideButton = [...$("nav").children].find((b) => b.textContent === "Guide");
guideButton.click();
await settle(700);
check("guide replaces the panel", !$("guide").hidden && $("panel").hidden);
check("guide renders a heading", $("guide").querySelector("h1") !== null);
check("no stray 'null' above the guide page",
  ![...$("guide").childNodes].some((n) => n.nodeType === 3 && n.textContent === "null"));
check("guide renders the I2C page for the I2C panel",
  /I2C/.test($("guide").querySelector("h1").textContent), $("guide").textContent.slice(0, 60));
check("guide renders tables", $("guide").querySelector("table") !== null);
check("guide shows the corrected cable colours",
  /grey/.test($("guide").textContent) && /purple/.test($("guide").textContent),
  $("guide").textContent.slice(0, 80));
// The guide's contents live in the left column, not a drop-down.
check("the guide has no drop-down", $("guide").querySelector("select") === null);
check("HiZ stays one click away while the guide is open",
  $("nav").querySelector(".nav__hiz-btn") !== null);
check("the column turns into the guide's contents",
  $("nav").querySelector(".nav__back") !== null && $("nav").querySelector(".nav__search") !== null &&
  $("nav").querySelectorAll("details.nav__group").length >= 2,
  $("nav").textContent.slice(0, 80));
{
  const current = $("nav").querySelector('button[aria-current="true"][data-doc]');
  check("the open page is marked in the column", current && current.dataset.doc === "i2c",
    current ? current.dataset.doc : "none marked");
  const spi = $("nav").querySelector('button[data-doc="spi"]');
  spi.click();
  await settle(500);
  check("a page in the column opens it", /SPI/.test($("guide").querySelector("h1").textContent),
    $("guide").querySelector("h1").textContent);
  check("and becomes the marked one",
    $("nav").querySelector('button[aria-current="true"][data-doc]').dataset.doc === "spi");
}
$("nav").querySelector(".nav__back").click();
await settle(300);
check("back returns to the panel it came from",
  $("guide").hidden && !$("panel").hidden && $("panel").querySelector("h1").textContent === "I2C",
  $("panel").querySelector("h1") ? $("panel").querySelector("h1").textContent : "no panel");

// --- the official manual: images, callouts, anchors, groups and search
{
  const md = window.markdownToHtml(
    "# Title\n\n## The `c` menu\n\n> **Warning:**\n> Mind the voltage.\n\n![chip](official/images/fw/a.png)\n\n[jump](official/command-reference.md#the-c-menu)"
  );
  check("heading ids are slugged like Hugo's", md.includes('id="the-c-menu"'), md);
  check("callouts are classed", md.includes('class="callout callout--warning"'), md);
  check("images go through the docs-file route", md.includes('src="/api/docs-file/official/images/fw/a.png"'), md);
  check("links keep their anchor",
    md.includes('data-doc="official/command-reference"') && md.includes('data-anchor="the-c-menu"'), md);
  const twice = window.markdownToHtml("## Bus commands\n\n## Bus commands\n\n## `:` Repeat (e.g. r:10) ");
  check("repeated headings are numbered like Hugo's",
    twice.includes('id="bus-commands"') && twice.includes('id="bus-commands-1"'), twice);
  check("a leading symbol leaves a leading dash, like Hugo", twice.includes('id="-repeat-eg-r10"'), twice);
  const inlineStart = window.markdownToHtml("```p``` and ```P``` toggle the pull-ups.\n\n## After");
  check("a line starting with inline code is a paragraph, not a code block",
    inlineStart.includes("<p><code>p</code> and <code>P</code> toggle") && inlineStart.includes('id="after"'), inlineStart);
  check("remote images are left alone",
    window.markdownToHtml("![x](https://e.com/a.png)").includes('src="https://e.com/a.png"'));
}
[...$("nav").children].find((b) => b.textContent === "Guide").click();
await settle(600);
check("the column groups the guide's pages, this app first",
  $("nav").querySelector("details.nav__group summary") !== null &&
  $("nav").querySelector("details.nav__group summary").textContent === "This app");
const searchBox = $("nav").querySelector(".nav__search");
check("the column has the guide's search box", searchBox !== null);
if (searchBox) {
  searchBox.value = "terminal";
  searchBox.dispatchEvent(new window.Event("input"));
  await settle(600);
  check("searching lists results in the column", $("nav").querySelectorAll(".nav__results .guide__result").length > 0);
  searchBox.value = "t";
  searchBox.dispatchEvent(new window.Event("input"));
  await settle(300);
  check("a one-letter search clears them", $("nav").querySelectorAll(".nav__results .guide__result").length === 0);
}
$("nav").querySelector(".nav__back").click();
await settle(300);

// --- a connection changed somewhere else. Found with a real v4: another
// client connected the board, and a window showing "Not connected" never
// looked again — its status check only ran while it thought it was connected,
// and only repainted the header.
const serverSide = (action, params = {}) =>
  fetch(`${BASE}/api/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ panel: "connection", action, params }),
  });
await serverSide("disconnect");
await settle(6000);
check("a window notices a disconnect made elsewhere",
  !$("welcome").hidden && $("panel").hidden, $("status-text").textContent);
await serverSide("connect", { port: "simulated-v4" });
await settle(6000);
check("a window showing Not connected notices a connect made elsewhere",
  $("welcome").hidden && !$("panel").hidden && /v4/.test($("status-text").textContent),
  $("status-text").textContent);

// --- an ESP32 Bit Pirate: no probe cable, no supplies, DevKit pins
[...$("nav").children].find((b) => b.textContent === "Guide").click();
await settle(600);
await serverSide("connect", { port: "simulated-bitpirate" });
await settle(6000);
check("switching board with the guide open rebuilds its contents",
  [...$("nav").querySelectorAll("details.nav__group summary")].some((x) => x.textContent === "ESP32 Bit Pirate wiki"),
  [...$("nav").querySelectorAll("details.nav__group summary")].map((x) => x.textContent).join("|"));
$("nav").querySelector(".nav__back").click();
await settle(300);
check("the Bit Pirate is named in the status",
  /ESP32 Bit Pirate/.test($("status-text").textContent), $("status-text").textContent);
const bitNav = [...$("nav").children].map((b) => b.textContent);
check("panels a Bit Pirate cannot drive are not in the nav",
  bitNav.includes("I2C") && !bitNav.includes("Pins & power") && !bitNav.includes("2-wire / 3-wire"),
  bitNav.join("|"));
{
  // Its own modes sit under headings, in the order the board lists them.
  const items = [...$("nav").children].map((c) =>
    c.classList.contains("nav__heading") ? `#${c.textContent}` : c.textContent);
  const at = (t) => items.indexOf(t);
  check("the Bit Pirate's menu has Buses and Wireless headings",
    at("#Buses") > at("UART") && at("#Wireless") > at("#Buses"), items.join("|"));
  check("1-Wire, DIO and JTAG sit under Buses",
    at("#Buses") < at("1-Wire") && at("1-Wire") < at("DIO") && at("DIO") < at("JTAG")
      && at("JTAG") < at("#Wireless"), items.join("|"));
  check("Wi-Fi and Bluetooth sit under Wireless",
    at("#Wireless") < at("Wi-Fi") && at("Wi-Fi") < at("Bluetooth"), items.join("|"));
}
[...$("nav").children].find((b) => b.textContent === "1-Wire").click();
await settle(300);
$("panel").querySelector('[data-action="temp"] button').click();
await settle(1200);
{
  const reply = $("panel").querySelector('[data-action="temp"] pre.console');
  check("1-Wire's temperature shows the board's own line",
    reply && reply.textContent.includes("Temperature: 23.50 °C"),
    reply ? reply.textContent.slice(0, 120) : $("panel").querySelector('[data-action="temp"]').textContent.slice(0, 160));
}
[...$("nav").children].find((b) => b.textContent === "Wi-Fi").click();
await settle(300);
$("panel").querySelector('[data-action="scan"] button').click();
await settle(1200);
{
  // The UI server's simulator has no Wi-Fi in reach (BUSPIRATE_SIM_WIFI=none).
  const reply = $("panel").querySelector('[data-action="scan"] pre.console');
  check("a Wi-Fi scan with nothing in reach says so in the board's words",
    reply && reply.textContent.includes("WiFi: No networks found."),
    reply ? reply.textContent.slice(0, 120) : $("panel").querySelector('[data-action="scan"]').textContent.slice(0, 160));
}
{
  const rows = [...$("log-lines").children].map((r) => r.textContent);
  check("its traffic reads as text, not hex", rows.some((t) => /HIZ>/.test(t)),
    rows.slice(-3).join(" / ").slice(0, 160));
}
[...$("nav").children].find((b) => b.textContent === "I2C").click();
await settle(300);
const bitBoard = $("panel").querySelector(".card-img--board");
check("the I2C diagram is the dock",
  bitBoard && bitBoard.querySelector("image").getAttribute("href") === "/static/img/board-bitpirate-dock.jpg",
  bitBoard ? bitBoard.querySelector("image").getAttribute("href") : "no board");
const bitCallouts = bitBoard ? [...bitBoard.querySelectorAll(".boardlabel")].map((t) => t.textContent) : [];
check("its callouts name the dock header pins", bitCallouts.includes("IO1 (GPIO12) → SCL") && bitCallouts.includes("IO0 (GPIO13) → SDA"),
  bitCallouts.join("|"));
check("no Bus Pirate reference cards or cable caveat for it",
  $("panel").querySelectorAll(".card-img").length === 1 && !$("panel").textContent.includes("SparkFun"),
  `${$("panel").querySelectorAll(".card-img").length}`);
check("its wiring table shows the Bus Pirate 6 loom colours", $("panel").querySelectorAll(".wiring td.band").length >= 4);
{
  // The LED strip's 5V comes from the DevKit, not the loom: a dashed slate
  // band, never IO6's light grey (owner, 2026-12-18).
  const led = [...$("nav").querySelectorAll("button")].find((b) => b.textContent === "LED strip");
  check("the Bit Pirate offers the LED strip", Boolean(led));
  if (led) {
    led.click();
    await settle(300);
    const off = $("panel").querySelector(".wiring td.band--off");
    check("its power wire is a dashed DevKit 5V band",
      off && off.textContent.includes("DevKit 5V") && /#37474f/i.test(off.getAttribute("style") || ""),
      off ? off.outerHTML.slice(0, 160) : "no off-loom band");
  }
  // DIO's "IO0–IO7" row is the loom's own wires with no single colour: a
  // plain cell, never the dashed "from the DevKit" band.
  const dio = [...$("nav").querySelectorAll("button")].find((b) => b.textContent === "DIO");
  check("the Bit Pirate offers DIO", Boolean(dio));
  if (dio) {
    dio.click();
    await settle(300);
    check("DIO's IO0–IO7 row is not drawn as off the loom",
      $("panel").querySelectorAll(".wiring td.band--off").length === 0,
      $("panel").querySelector(".wiring")?.outerHTML.slice(0, 200));
  }
  [...$("nav").children].find((b) => b.textContent === "I2C").click();
  await settle(300);
}
check("the scan form has no power switch",
  $("panel").querySelector('[data-action="scan"] [name="power"]') === null);

// Its terminal redraws the line on every key: "\r<prompt><line>ESC[K". Found
// in the simulator on 2026-09-28 — the pane printed each redraw after the
// last, with ESC as U+FFFD: "HIZ> m�[KHIZ> mo�[K…".
[...$("nav").children].find((b) => b.textContent === "Terminal").click();
await settle(300);
$("panel").querySelector('[data-action="open_terminal"] button').click();
await settle(900);
const bitLine = $("panel").querySelector(".stream__input");
typeKeys(bitLine, "mode");
enter(bitLine);
await settle(1200);
check("the Bit Pirate's line redraw shows as one clean line",
  // Whatever mode the checks above left it in: the prompt is the mode's name.
  /[A-Z0-9]+> mode\n/.test(consoleText()) && !/([A-Z0-9]+)> \1>/.test(consoleText())
    && !consoleText().includes("\ufffd") && !consoleText().includes("[K"),
  JSON.stringify(consoleText().slice(0, 160)));
check("mode on its own shows the numbered menu",
  consoleText().includes("Select mode:") && consoleText().trimEnd().endsWith("Mode Number >"),
  JSON.stringify(consoleText().slice(-80)));
check("the console scrolls to its end, where the cursor is",
  $("panel").querySelector(".stream__console").lastElementChild.classList.contains("stream__cursor"));
typeKeys(bitLine, "2");
enter(bitLine);
await settle(900);
$("panel").querySelector(".stream button").click();  // Stop
await settle(1500);

[...$("nav").children].find((b) => b.textContent === "Wi-Fi").click();
await settle(300);
{
  const pw = $("panel").querySelector('[data-action="connect"] input[name="password"]');
  check("the Wi-Fi password box shows dots", pw && pw.type === "password", pw ? pw.type : "no field");
  const ssid = $("panel").querySelector('[data-action="connect"] input[name="ssid"]');
  check("the network name box shows its text", ssid && ssid.type === "text", ssid ? ssid.type : "no field");
  const choice = $("panel").querySelector('[data-action="connect"] select[name="network"]');
  const box = (name) => $("panel").querySelector(`[data-action="connect"] input[name="${name}"]`).closest("label");
  check("Connect offers the saved network by default",
    choice && choice.value === "saved", choice ? choice.value : "no choice");
  check("with the saved network, no name or password boxes",
    box("ssid").hidden && box("password").hidden, `${box("ssid").hidden} ${box("password").hidden}`);
  choice.value = "new";
  choice.dispatchEvent(new window.Event("change", { bubbles: true }));
  check("a new network shows the name and password boxes",
    !box("ssid").hidden && !box("password").hidden, `${box("ssid").hidden} ${box("password").hidden}`);
}
// The Web CLI address: this demo's board has no Wi-Fi in reach, and a demo
// never shows a real one, so the remembered case is fed in as the server
// would send it (remembering is tested in tests/test_web_cli.py).
check("no Web CLI address before the board has given one", $("webcli").hidden, $("webcli").textContent);
window.renderWebCli({ connected: true, variant: "bitpirate",
  web_cli: { ip: "192.168.1.50", on_wifi: false, simulated: false, seen: Date.now() } });
check("a remembered Web CLI address shows at the top, marked last seen",
  !$("webcli").hidden && /last seen/.test($("webcli").textContent)
    && $("webcli").querySelector("a")?.href === "http://192.168.1.50/",
  $("webcli").textContent);
check("and says how to reach it", /short-press/.test($("webcli").title), $("webcli").title);
check("and to wait for the page to come up", /10 seconds/.test($("webcli").title), $("webcli").title);
// While the board is still on USB its Web CLI is not running: no link yet.
window.renderWebCli({ connected: true, variant: "bitpirate",
  web_cli: { ip: "192.168.1.77", on_wifi: true, simulated: true } });
check("on USB the address is plain text, to use after a reset",
  !$("webcli").querySelector("a") && /after a reset: 192\.168\.1\.77/.test($("webcli").textContent),
  $("webcli").innerHTML);
// Switch to Web CLI has restarted the board into it: no USB, page answering.
window.renderWebCli({ connected: false,
  web_cli: { ip: "192.168.1.77", on_wifi: false, simulated: false, serving: true } });
check("once the board serves its Web CLI, the address is a live link",
  /^Web CLI: /.test($("webcli").textContent) && !/last seen/.test($("webcli").textContent)
    && $("webcli").querySelector("a")?.href === "http://192.168.1.77/",
  $("webcli").textContent);
check("and says how to come back to USB", /Reset the board/.test($("webcli").title), $("webcli").title);
{
  const live = await (await fetch(`${BASE}/api/state`)).json();
  const wifi = live.panels.find((p) => p.id === "wifi");
  check("the Wi-Fi panel has a Switch to Web CLI button",
    !!wifi?.actions.find((a) => a.name === "web_cli" && a.label === "Switch to Web CLI"),
    JSON.stringify(wifi?.actions.map((a) => a.label)));
}
// The app remembers the address, not the page: the app's window keeps no
// browser storage, so a copy here would differ between the app and a browser.
window.renderWebCli({ connected: true, variant: "bitpirate", web_cli: null });
check("the page keeps no copy of its own", $("webcli").hidden, $("webcli").textContent);

// --- connecting a v4 from a window opened with nothing connected
// Reported on real hardware 2026-09-29: the I2C hook-up showed the v3 photo
// (10 pins) for a v4 (12 pins), because connecting refreshed only the status
// and the board stayed the default loaded before any board was attached.
await serverSide("disconnect");
await settle(6000);
$("port-select").value = "simulated-v4";
$("connect").click();
await settle(900);
[...$("nav").children].find((b) => b.textContent === "I2C").click();
await settle(300);
const v4Board = $("panel").querySelector(".card-img--board");
check("connecting a v4 shows the v4 photo, not the v3 loaded before",
  v4Board && v4Board.querySelector("image").getAttribute("href") === "/static/img/board-v4.jpg",
  v4Board ? v4Board.querySelector("image").getAttribute("href") : "no board");
check("and rings all twelve of its pins",
  v4Board && v4Board.querySelectorAll("circle").length === 12,
  v4Board ? `${v4Board.querySelectorAll("circle").length} rings` : "no board");

// --- a Bus Pirate 6: its header drawing and its supply in the status bar
await serverSide("disconnect");
await settle(6000);
$("port-select").value = "simulated-bp6";
$("connect").click();
await settle(1500);
[...$("nav").children].find((b) => b.textContent === "I2C").click();
await settle(300);
const bp6Board = $("panel").querySelector(".card-img--board");
check("connecting a BP6 shows its header drawing",
  bp6Board && bp6Board.querySelector("image").getAttribute("href") === "/static/img/board-bp6.svg",
  bp6Board ? bp6Board.querySelector("image").getAttribute("href") : "no board");
check("and rings its ten pins",
  bp6Board && bp6Board.querySelectorAll("circle").length === 10,
  bp6Board ? `${bp6Board.querySelectorAll("circle").length} rings` : "no board");
check("a Bus Pirate shows no Web CLI address", $("webcli").hidden, $("webcli").textContent);
check("the LED strip shows no v3/v4 LEDs on a BP6", $("leds").children.length === 0,
  [...$("leds").children].map((l) => l.textContent).join(","));
check("the status bar shows the BP6's measured supply",
  / V \/ \d+ mA/.test($("status-text").textContent), $("status-text").textContent);

// --- About: the last item in the column, this app and the board in use
{
  const navButtons = [...$("nav").querySelectorAll(":scope > button")];
  check("About is the last item in the column",
    navButtons.length && navButtons[navButtons.length - 1].textContent === "About",
    navButtons.map((b) => b.textContent).join("|"));
  let copied = null;
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true, value: { writeText: async (text) => { copied = text; } },
  });
  navButtons[navButtons.length - 1].click();
  await settle(300);
  const about = $("about");
  const text = about.textContent;
  check("About replaces the panel", !about.hidden && $("panel").hidden && $("guide").hidden,
    `about ${about.hidden} panel ${$("panel").hidden}`);
  check("About names the app, its version and Python",
    /busPirate/.test(text) && text.includes(probe.version)
      && [...about.querySelectorAll("tr")].some((r) => /^Python\d+\.\d+/.test(r.textContent)), text.slice(0, 200));
  check("About shows the connected board and its firmware",
    /Bus Pirate 6/.test(text) && /Firmware/.test(text) && /simulator/i.test(text)
      && !/Bus Pirate 6, firmware/.test(text), text.slice(0, 400));
  const links = [...about.querySelectorAll("a")].map((a) => a.href);
  check("About links the repo and credits both firmwares",
    links.includes("https://github.com/swissMack/busPirate")
      && links.includes("https://buspirate.com/")
      && links.includes("https://github.com/geo-tp/ESP32-Bit-Pirate"), links.join(" "));
  about.querySelector(".about__copy").click();
  await settle(100);
  check("Copy details copies the app and board as plain text",
    copied && copied.includes(probe.version) && /Bus Pirate 6/.test(copied) && !/<|>/.test(copied),
    String(copied));
  check("About is marked current in the column",
    [...$("nav").children].find((b) => b.textContent === "About").getAttribute("aria-current") === "true");
  [...$("nav").children].find((b) => b.textContent === "I2C").click();
  await settle(300);
  check("picking a panel leaves About", $("about").hidden && !$("panel").hidden);

  await serverSide("disconnect");
  await settle(6000);
  [...$("nav").children].find((b) => b.textContent === "About").click();
  await settle(300);
  check("About with nothing connected says so",
    !$("about").hidden && $("welcome").hidden && /No board connected/.test($("about").textContent),
    $("about").textContent.slice(0, 300));
}

console.log(failures.length ? `\n${failures.length} FAILED` : "\nall frontend checks passed");
process.exit(failures.length ? 1 : 0);
