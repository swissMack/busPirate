/* The dashboard renders itself from /api/state. It knows nothing about any
   particular protocol: panels, actions, parameters and wiring all arrive as
   data, so adding a protocol to the Python side needs no change here. */

const $ = (id) => document.getElementById(id);

const state = {
  status: { connected: false },
  panels: [],
  cable: [],
  cableCaveat: "",
  refcard: null,
  cableCard: null,
  board: null,
  boardCaveat: "",
  wireBands: {},
  boardPinNotes: {},
  ledNote: "",
  /** What the last HiZ click said, shown under the button until you move on. */
  hizNote: "",
  /** "releasing" or "released" for a moment after a HiZ click, else null. */
  hizFlash: null,
  variant: null,
  variantDetected: null,
  variantSource: "default",
  variants: [],
  ledRules: {},
  current: localStorage.getItem("bp.panel") || null,
  // `from` is the panel the guide was opened from, which Back returns to.
  guide: { open: false, pages: [], page: null, from: null },
  /** The About page is showing (the guide, when open, wins). */
  about: false,
  /** /api/state's `about`: this app's name, version, Python, repo, credits. */
  aboutInfo: null,
  busy: false,
};

const SVG_NS = "http://www.w3.org/2000/svg";

function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(child));
  }
  return node;
}

/* ---------------------------------------------------------------- helpers */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(child));
  }
  return node;
}

async function api(path, options) {
  const response = await fetch(path, options);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`the server returned ${response.status}`);
  }
  if (body.ok === false) throw new Error(body.error || "something went wrong");
  return body;
}

/* ------------------------------------------------------------------ state */

async function loadState() {
  const data = await api("/api/state");
  applyState(data);
  data.traffic.forEach(addLogLine);
  render();
}

function connectionChanged(was, now) {
  return was.connected !== now.connected || was.port !== now.port
    || was.description !== now.description;
}

/* Take the board-specific state (photo, cable, variant, panels) without
   repainting the current panel, so an action's result stays on screen. */
async function reloadBoard() {
  applyState(await api("/api/state"));
  renderVariant();
  renderNav();
}

/* Everything /api/state describes except the traffic backlog, which is only
   replayed once, on first load. */
function applyState(data) {
  $("app-version").textContent = data.version ? `v${data.version}` : "";
  state.aboutInfo = data.about || null;
  state.status = data.status;
  state.panels = data.panels;
  state.cable = data.cable || [];
  state.cableCaveat = data.cable_caveat || "";
  state.refcard = data.refcard || null;
  state.cableCard = data.cable_card || null;
  state.board = data.board || null;
  state.boardCaveat = data.board_caveat || "";
  state.wireBands = data.wire_bands || {};
  state.boardPinNotes = data.board_pin_notes || {};
  state.ledNote = data.led_note || "";
  // The guide lists the manuals for the board in use: re-read it on a change.
  if (state.variant !== data.variant) {
    state.guide.pages = [];
    if (state.guide.open) {
      api("/api/docs").then((body) => {
        state.guide.pages = body.pages;
        renderNav();
        renderGuide();
      }).catch(() => {});
    }
  }
  state.variant = data.variant;
  state.variantDetected = data.variant_detected;
  state.variantSource = data.variant_source;
  state.variants = data.variants || [];
  // Board names, from buspirate.boards.
  state.variantLabels = data.variant_labels || {};
  state.ledRules = data.led_rules || {};
  if (!state.panels.some((p) => p.id === state.current)) {
    state.current = state.panels.length ? state.panels[0].id : null;
  }
}

function render() {
  renderStatus();
  renderNav();
  const connected = state.status.connected;
  const guiding = state.guide.open;
  const about = state.about && !guiding;
  $("welcome").hidden = connected || guiding || about;
  $("panel").hidden = !connected || guiding || about;
  $("guide").hidden = !guiding;
  $("about").hidden = !about;
  if (guiding) renderGuide();
  else if (about) renderAbout();
  else if (connected) renderPanel();
}

function renderStatus() {
  paintHiz();
  const box = $("status");
  const s = state.status;
  box.className =
    "status " + (s.connected ? (s.simulated ? "status--sim" : "status--on") : "status--off");
  // A Bus Pirate 6 measures its own supply; the others report none.
  const power = s.connected && s.power
    ? ` · ${(s.power.mv / 1000).toFixed(2)} V / ${s.power.ma} mA` +
      (s.power.tripped ? " · CURRENT LIMIT TRIPPED" : "")
    : "";
  $("status-text").textContent = s.connected
    ? `${s.simulated ? "SIMULATED " : ""}${s.description}` +
      (s.stream ? ` · ${s.stream.kind} running` : s.mode ? " · " + s.mode : "") +
      power
    : "Not connected";
  renderUsb(s.usb || { attached: false });
  renderWebCli(s);
  renderLeds(s.leds || {});
  renderVariant();
}

/* The four indicator LEDs along the top of the board. Inferred, not read —
   see state.ledNote, which the hook-up diagram prints in full. Their
   tooltips come from state.ledRules, which the server serves per variant —
   a v3 and a v4 do not mean the same thing by the same LED. */
const LED_ORDER = ["PWR", "USB", "MODE", "VREG"];

function ledMeans(name) {
  return (state.ledRules[name] || {}).means || "";
}


/* The board picture follows the Connection panel's "Follow the board"
   choice; the top bar only warns when that disagrees with what is plugged in. */
function renderVariant() {
  // Only a genuine disagreement is worth a warning: an override that matches
  // what is plugged in is harmless.
  const warning = $("variant-warning");
  const wrong =
    state.variantSource === "override" &&
    state.variantDetected &&
    state.variantDetected !== state.variant;
  warning.hidden = !wrong;
  warning.textContent = wrong
    ? `showing ${state.variant} — a ${state.variantDetected} is connected`
    : "";
}

/* LED4 is the FT232RL's RXLED# pin: a pulse on traffic, not a state — and
   only on a v3. A v4 holds USB steady once enumerated, so flashing it there
   would be a lie; state.ledRules says which behaviour applies. It is {}
   before the first state load, so guard rather than throw and break the
   live log. */
let usbFlashTimer = null;

function flashUsbLed() {
  const rule = (state.ledRules.USB || {}).inference;
  if (rule !== "flash_on_traffic") return;
  const marks = [...document.querySelectorAll('[data-led="USB"]')];
  if (!marks.length) return;
  for (const mark of marks) mark.classList.add("led--flash");
  clearTimeout(usbFlashTimer);
  usbFlashTimer = setTimeout(() => {
    for (const mark of marks) mark.classList.remove("led--flash");
  }, 120);
}

/* How one LED reads: lit, dark, or — null from the server — unknown, which
   is what MODE and VREG are while the board's own terminal is open and its
   commands drive them out of the dashboard's sight. */
function ledLook(name, value) {
  if (value === null) {
    return { cls: "led led--unknown",
      title: `${name}: unknown — the board's own terminal controls it — ${ledMeans(name)}` };
  }
  const on = value === true;
  return { cls: on ? "led led--on" : "led", title: `${name}: ${on ? "lit" : "dark"} — ${ledMeans(name)}` };
}

function renderLeds(leds) {
  // The board photo is drawn once per panel render, which does not happen on
  // every status push — so repaint its LEDs in place rather than leaving a
  // picture that disagrees with the strip beside it.
  for (const rect of document.querySelectorAll(".card-img--board rect.led")) {
    const name = rect.dataset.led;
    const look = ledLook(name, leds[name]);
    rect.setAttribute("class", look.cls);
    const title = rect.querySelector("title");
    if (title) title.textContent = look.title;
  }

  const box = $("leds");
  if (!box) return;
  // Only the LEDs this board has: a Bit Pirate shows PWR, a Bus Pirate 6 none.
  box.replaceChildren(
    ...LED_ORDER.filter((name) => name in state.ledRules).map((name) => {
      const look = ledLook(name, leds[name]);
      return el("span", { class: look.cls, "data-led": name, text: name, title: look.title });
    })
  );
}

function renderUsb(usb) {
  const box = $("usb");
  if (!usb.device) {
    box.className = "usb muted";
    box.textContent = "USB: no device";
    return;
  }
  const id = usb.usb_id ? ` [${usb.usb_id}]` : "";
  if (usb.attached) {
    box.className = "usb muted";
    box.textContent = `USB: ${usb.device}${id}`;
  } else {
    box.className = "usb usb--gone";
    box.textContent = `USB: ${usb.device} has gone away — unplugged?`;
  }
}

/* A Bit Pirate's Web CLI: the browser terminal it runs *instead of* USB, so
   its address is learned while on USB (the server reads it from the board's
   Wi-Fi replies) and shown on, marked "last seen", once the board has left
   USB or Wi-Fi — which is when it is wanted. The app remembers a real
   board's address across restarts (buspirate.web.webcli), not this page:
   the app's window keeps no browser storage. */
const WEB_CLI_HOW =
  "The Bit Pirate's browser terminal. It runs instead of USB: use Switch to Web CLI " +
  "in the Wi-Fi panel, or reset the board and short-press its button within 3 seconds, " +
  "wait for the green LED, then open this. " +
  "Give it about 10 seconds: until then it answers \"Nothing matches the given URI\"; reload.";

function renderWebCli(s) {
  const box = $("webcli");
  const info = s.web_cli;
  // Not on a Bus Pirate: its board has no Web CLI.
  const show = info && (!s.connected || s.variant === "bitpirate");
  box.hidden = !show;
  if (!show) return box.replaceChildren();
  const url = `http://${info.ip}`;
  const link = el("a", { href: url, target: "_blank", rel: "noopener", text: url });
  // Switch to Web CLI restarted the board into it and its page answered.
  if (info.serving && !s.connected) {
    box.title = "The Bit Pirate's browser terminal is running. Reset the board to come back to USB.";
    return box.replaceChildren("Web CLI: ", link);
  }
  const live = info.on_wifi && s.connected;
  const seen = info.seen ? ` (${new Date(info.seen).toLocaleString()})` : "";
  box.title = live ? WEB_CLI_HOW : `${WEB_CLI_HOW} Last seen over USB${seen}.`;
  // On USB the board's web page is not running yet, so a link would only
  // open an error page: plain text until the board has left USB.
  box.replaceChildren(...(live
    ? [`Web CLI after a reset: ${info.ip}`]
    : ["Web CLI (last seen): ", link]));
}

function renderNav() {
  const nav = $("nav");
  if (state.guide.open) return renderGuideNav(nav);
  nav.classList.remove("nav--guide");
  delete nav.dataset.key;
  // A board's own modes sit under headings ("Buses", "Wireless"): one before
  // the first panel of each group. The panels every board has have none.
  let group = "";
  nav.replaceChildren(
    ...state.panels.flatMap((panel) => [
      ...(panel.group && panel.group !== group
        ? [el("div", { class: "nav__heading", role: "heading", "aria-level": "2", text: (group = panel.group) })]
        : []),
      el("button", {
        text: panel.title,
        "aria-current": panel.id === state.current && !state.about ? "true" : "false",
        onclick: () => {
          state.current = panel.id;
          state.guide.open = false;
          state.about = false;
          state.hizNote = "";
          localStorage.setItem("bp.panel", panel.id);
          render();
        },
      }),
      // HiZ sits straight under Connection, where connecting happens.
      // replaceChildren() would print a null as the text "null".
      ...(panel.id === "connection" && state.status.connected ? [hizBox()] : []),
    ]),
    el("button", {
      text: "Guide",
      "aria-current": state.guide.open ? "true" : "false",
      onclick: () => {
        state.about = false;
        openGuide(panelDoc() || "user-guide");
      },
    }),
    el("button", {
      text: "About",
      "aria-current": state.about ? "true" : "false",
      onclick: () => {
        state.about = true;
        state.guide.open = false;
        state.hizNote = "";
        render();
      },
    })
  );
}

/* ------------------------------------------------------------------ about */

/* The About page as label/value rows: this app, then the board in use. The
   same rows are what Copy details puts on the clipboard, so a bug report
   says exactly what the page does. */
function aboutRows() {
  const info = state.aboutInfo || {};
  const s = state.status;
  const app = [
    ["App", `${info.name || "busPirate"} ${info.version ? "v" + info.version : ""}`.trim()],
    ["Python", info.python || "unknown"],
  ];
  if (!s.connected) return { app, board: [["Board", "No board connected"]] };
  const board = [
    // The plain name: the status description already has the firmware in it.
    ["Board", state.variantLabels[state.variant] || s.description || "unknown"],
    ["Firmware", s.firmware || "not reported"],
    ...(s.bootloader ? [["Bootloader", s.bootloader]] : []),
    ["Port", s.simulated ? `${s.port || "simulated"} (the simulator, not a real board)` : s.port || "unknown"],
  ];
  return { app, board };
}

function renderAbout() {
  const info = state.aboutInfo || {};
  const { app, board } = aboutRows();
  const table = (rows) => el("table", { class: "about__rows" },
    ...rows.map(([label, value]) => el("tr", {}, el("th", { text: label }), el("td", { text: value }))));
  const link = (url, text = url) => el("a", { href: url, target: "_blank", rel: "noopener", text });
  const note = el("span", { class: "about__note", role: "status" });
  const copy = el("button", {
    class: "btn about__copy",
    text: "Copy details",
    onclick: async () => {
      const text = [...app, ...board].map(([label, value]) => `${label}: ${value}`).join("\n");
      try {
        await navigator.clipboard.writeText(text);
        note.textContent = "Copied.";
      } catch (error) {
        note.textContent = "Could not copy. Select the rows above and copy them instead.";
      }
    },
  });
  $("about").replaceChildren(...[
    el("h1", { text: "About" }),
    el("div", { class: "card" },
      el("h2", { text: "This app" }), table(app),
      info.repo ? el("p", {}, "Source: ", link(info.repo)) : null),
    el("div", { class: "card" }, el("h2", { text: "Your board" }), table(board)),
    el("div", { class: "card" },
      el("h2", { text: "Credits" }),
      el("ul", { class: "about__credits" },
        ...(info.credits || []).map((c) =>
          el("li", {}, link(c.url, c.name), ` by ${c.by}: ${c.what}.`)))),
    el("p", {}, copy, note),
  ].filter(Boolean));
}

/* While the guide is open the column is its contents: Back, a search box,
   then the pages under collapsible headings (this app, then the connected
   board's manual), the open one marked. Built once per page list and only
   re-marked after that, so a status update never wipes what is being typed. */
function renderGuideNav(nav) {
  const current = state.guide.page ? state.guide.page.name : null;
  // Connection is part of the key: HiZ shows only while connected.
  const key = `${state.variant}:${state.guide.pages.length}:${state.status.connected}`;
  if (nav.dataset.key === key) {
    nav.querySelectorAll("button[data-doc]").forEach((b) =>
      b.setAttribute("aria-current", b.dataset.doc === current ? "true" : "false"));
    return;
  }
  nav.dataset.key = key;
  nav.classList.add("nav--guide");
  const results = el("div", { class: "nav__results" });
  const search = el("input", {
    type: "search",
    class: "nav__search",
    placeholder: "Search the guide…",
    oninput: async (event) => {
      const query = event.target.value.trim();
      if (query.length < 2) return results.replaceChildren();
      const found = (await api(`/api/docs-search?q=${encodeURIComponent(query)}`)).results;
      if (event.target.value.trim() !== query) return; // typed on meanwhile
      results.replaceChildren(
        ...found.map((r) =>
          el(
            "a",
            {
              href: "#",
              class: "guide__result",
              onclick: (e) => {
                e.preventDefault();
                openGuide(r.name);
              },
            },
            el("strong", { text: r.title }),
            el("div", { class: "muted", text: r.group })
          )
        )
      );
    },
  });
  const groups = [];
  for (const p of state.guide.pages) {
    let group = groups.find((g) => g.label === p.group);
    if (!group) groups.push((group = { label: p.group, pages: [] }));
    group.pages.push(p);
  }
  nav.replaceChildren(
    el("button", { class: "nav__back", text: "← Back", onclick: closeGuide }),
    // HiZ stays one click away from any page, the guide included.
    ...(state.status.connected ? [hizBox()] : []),
    search,
    results,
    ...groups.map((g) =>
      el(
        "details",
        { class: "nav__group", open: true },
        el("summary", { text: g.label }),
        ...g.pages.map((p) =>
          el("button", {
            text: p.title,
            "data-doc": p.name,
            "aria-current": p.name === current ? "true" : "false",
            onclick: () => openGuide(p.name),
          })
        )
      )
    )
  );
}

function closeGuide() {
  state.guide.open = false;
  if (state.guide.from && state.panels.some((p) => p.id === state.guide.from)) {
    state.current = state.guide.from;
  }
  render();
}

/* HiZ: one click, from any page, to let go of the target — every pin an
   input, supplies and pull-ups off, anything running stopped — while staying
   connected. The button is also the indicator: it reads "HiZ" while nothing
   holds the target, and "Live", highlighted, while something does (the
   server's status.live says what; the tooltip repeats it). Never disabled
   while something streams: that is when it is most wanted. */
function hizBox() {
  const note = el("p", { class: "nav__hiz-note", role: "status", text: state.hizNote || "" });
  const button = el("button", { class: "btn nav__hiz-btn" });
  button.addEventListener("click", async () => {
    if (state.hizFlash) return;
    const started = Date.now();
    state.hizFlash = "releasing";
    state.hizNote = "";
    paintHiz(button);
    let ok = true;
    try {
      const body = await api("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ panel: "connection", action: "hiz", params: {} }),
      });
      state.status = body.status;
      state.panels = body.panels;
    } catch (error) {
      state.hizNote = error.message;
      ok = false;
    }
    // A simulator answers in milliseconds: hold "Releasing…" long enough to
    // be seen, then confirm with "Released ✓" before settling on HiZ.
    await sleep(HIZ_RELEASING_MS - (Date.now() - started));
    state.hizFlash = ok ? "released" : null;
    render();
    if (!ok) return;
    await sleep(HIZ_RELEASED_MS);
    state.hizFlash = null;
    paintHiz();
  });
  const box = el("div", { class: "nav__hiz" }, button, note);
  paintHiz(button);
  return box;
}

const HIZ_RELEASING_MS = 600;
const HIZ_RELEASED_MS = 1500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/* Called on every status update (an action, the live feed), so the button
   follows the board on whatever page is open. */
function paintHiz(button = $("nav").querySelector(".nav__hiz-btn")) {
  if (!button) return;
  const live = state.status.live || [];
  const flash = state.hizFlash;
  button.disabled = flash === "releasing";
  button.classList.toggle("nav__hiz-btn--busy", flash === "releasing");
  button.classList.toggle("nav__hiz-btn--released", flash === "released");
  button.classList.toggle("nav__hiz-btn--live", !flash && live.length > 0);
  if (flash === "releasing") button.textContent = "Releasing…";
  else if (flash === "released") button.textContent = "Released ✓";
  else button.textContent = live.length ? "Live" : "HiZ";
  button.title = live.length
    ? `Live: ${live.join(", ")}. Click to release everything.`
    : "In HiZ: every pin released, supplies and pull-ups off.";
}

function panelDoc() {
  const panel = state.panels.find((p) => p.id === state.current);
  return panel ? panel.doc : null;
}

/* ------------------------------------------------------------------ panel */

function renderPanel() {
  const panel = state.panels.find((p) => p.id === state.current);
  if (!panel) return;
  const root = $("panel");
  // A live stream survives leaving its panel — it keeps running and the
  // header keeps saying so — so the pane has to be re-derivable from state,
  // not only ever built from a fresh action result. `stream.panel` names
  // the panel whose action started it; `stream.input` marks a console
  // rather than a plain transcript (never `stream.kind`, which is only a
  // display label). When both match here, this panel's job is just to show
  // that pane again, live — nothing else, so Stop sits right at the top.
  const revived = state.status.stream
    && state.status.stream.panel === panel.id
    && state.status.stream.input
    ? streamPane({ input: true })
    : null;
  // Filtered because, unlike el(), replaceChildren() prints a null child as
  // the text "null" — which a panel with no wiring card (the Terminal) used
  // to show under its blurb.
  root.replaceChildren(...[
    el("h1", { text: panel.title }),
    el("p", { class: "blurb", text: panel.blurb }),
    panel.wiring.length || panel.notes.length ? wiringCard(panel) : null,
    el(
      "div",
      { class: "card" },
      revived
        ? revived
        : panel.actions
            .filter((action) => !action.hidden)
            .map((action) => actionBlock(panel, action))
    ),
  ].filter(Boolean));
}

function wiringCard(panel) {
  // A panel whose wires have colours draws each one as a band in its colour,
  // as on the touch screen; a wire with none there (the LED strip's DevKit
  // 5V) is a dashed slate band. A panel with no colours at all stays plain.
  const banded = panel.wiring.some((wire) => wire.colour);
  const rows = panel.wiring.map((wire) =>
    el(
      "tr",
      {},
      banded ? bandCell(wire) : el("td", { class: "sig", text: wire.signal }),
      el("td", { class: "arrow", text: "→" }),
      el("td", { class: "sig", text: wire.target }),
      el("td", { class: "note", text: wire.note })
    )
  );
  return el(
    "div",
    { class: "card" },
    el("h2", { text: panel.wiring.length ? "How to hook it up" : "Before you start" }),
    panel.wiring.length ? hookupDiagram(panel) : null,
    rows.length ? el("table", { class: "wiring" }, ...rows) : null,
    panel.notes.length
      ? el("ul", { class: "notes" }, ...panel.notes.map((note) => el("li", { text: note })))
      : null,
    panel.doc
      ? el(
          "p",
          { class: "docslink" },
          el("button", { text: `Read the ${panel.title} guide`, onclick: () => openGuide(panel.doc) })
        )
      : null
  );
}

/* One wiring row's signal as a band: the server's shade for its colour
   (state.wireBands, shared with the touch screen), readable text on it, and
   an outline for dark wires. "devkit" is a wire not on the loom: dashed
   slate. A row with no colour ("IO0–IO7") or an unknown one stays plain. */
function bandCell(wire) {
  const band = state.wireBands[wire.colour || ""];
  if (!band) return el("td", { class: "sig", text: wire.signal });
  const off = band.outline === "dashed";
  let style = `background:${band.fill};`;
  if (band.text) style += `color:${band.text};`;
  if (band.outline && !off) style += `border-color:${band.outline};`;
  return el("td", { class: off ? "sig band band--off" : "sig band", style, text: wire.signal });
}

/* Inputs that only matter for one choice (Wi-Fi's name and password, for "A
   new network"): shown while the field they follow has that value. */
function showWhen(fields, params) {
  const follows = params.filter((p) => p.shown_when);
  if (!follows.length) return;
  const update = () => follows.forEach((p) => {
    const box = fields.querySelector(`[name="${p.name}"]`).closest("label");
    box.hidden = !Object.entries(p.shown_when).every(([name, value]) =>
      fields.querySelector(`[name="${name}"]`).value === value);
  });
  fields.addEventListener("change", update);
  update();
}

function actionBlock(panel, action) {
  if (action.switch) return switchBlock(panel, action);
  const fields = el("div", { class: "fields" }, ...action.params.map(fieldFor));
  showWhen(fields, action.params);
  const output = el("div", { class: "result" });
  const button = el("button", {
    class: action.primary ? "btn btn--primary" : "btn",
    text: action.button || action.label,
  });
  const block = el(
    "div",
    { class: "action", "data-action": action.name },
    el("div", { class: "action__head" }, el("h3", { text: action.label })),
    action.help ? el("p", { class: "action__help", text: action.help }) : null,
    action.params.length ? fields : null,
    button,
    output
  );

  button.addEventListener("click", async () => {
    if (action.confirm && !window.confirm(action.confirm)) return;
    const params = {};
    for (const param of action.params) {
      const input = fields.querySelector(`[name="${param.name}"]`);
      params[param.name] = param.type === "bool" ? input.checked : input.value;
    }
    button.disabled = true;
    output.replaceChildren(el("p", { class: "muted", text: "Working…" }));
    if (action.long_running) output.append(progressBar());
    try {
      const body = await api("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ panel: panel.id, action: action.name, params }),
      });
      const before = state.status;
      state.status = body.status;
      state.panels = body.panels;
      renderStatus();
      // Connecting changes which board this is. The reply carries only the
      // status, so without this the board photo, cable and variant stayed
      // whatever was loaded before connecting — a v3 by default — and the
      // poll below never noticed, because the status it compares against
      // had already been updated here.
      // So does "Follow the board", which changes which board is shown.
      if (connectionChanged(before, body.status) || action.name === "set_variant") {
        await reloadBoard();
      }
      if (body.result && body.result.render === "stream" && body.result.input) {
        // A console stream (never anything sniffer-shaped — that is what
        // `input` picks out, not `kind`) gets the same rendering the panel
        // would derive from state on its own: just the pane, nothing else
        // on the panel, Stop at the top from the very first click, not
        // only after leaving and coming back.
        renderPanel();
        return;
      }
      if (body.result && body.result.render === "fill") {
        // Hand the value to the other form, where it can be read and edited
        // before anything is sent.
        const target = $("panel").querySelector(
          `[data-action="${body.result.action}"] [name="${body.result.param}"]`);
        if (target) target.value = body.result.value;
      }
      output.replaceChildren(renderResult(body.result));
    } catch (error) {
      output.replaceChildren(el("p", { class: "msg msg--warn", text: error.message }));
    } finally {
      button.disabled = false;
    }
  });
  return block;
}

/* An action that flips one thing — the supplies — as a single button that
   says which way it is and changes it in one click. Found on a real v3: the
   supplies used to be a checkbox that did nothing until a separate "Set the
   pins" button was pressed, and switching them on needed explaining. The
   state comes from the server (`status[action.switch]`), so the button never
   claims what the board has not been told. */
function switchBlock(panel, action) {
  const button = el("button", { class: "btn" });
  const output = el("div", { class: "result" });
  const paint = () => {
    const on = state.status[action.switch];
    button.disabled = on === null || on === undefined;
    button.textContent = button.disabled
      ? "Unknown — the board's own terminal has them"
      : on ? "On — switch off" : "Off — switch on";
    button.className = on ? "btn switch switch--on" : "btn btn--primary switch";
  };
  paint();
  button.addEventListener("click", async () => {
    const on = !state.status[action.switch];
    button.disabled = true;
    output.replaceChildren();
    try {
      const body = await api("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ panel: panel.id, action: action.name, params: { on } }),
      });
      state.status = body.status;
      state.panels = body.panels;
      renderStatus();
    } catch (error) {
      output.replaceChildren(el("p", { class: "msg msg--warn", text: error.message }));
    } finally {
      paint();
    }
  });
  return el(
    "div",
    { class: "action action--switch", "data-action": action.name },
    el("div", { class: "action__head" }, el("h3", { text: action.label })),
    action.help ? el("p", { class: "action__help", text: action.help }) : null,
    button,
    output
  );
}

function fieldFor(param) {
  if (param.type === "bool") {
    return el(
      "label",
      { class: "field field--bool", title: param.help },
      el("input", { type: "checkbox", name: param.name, checked: !!param.default }),
      el("span", { text: param.label })
    );
  }
  let input;
  if (param.type === "multiline") {
    input = el("textarea", {
      name: param.name,
      rows: 8,
      cols: 48,
      placeholder: param.placeholder || "",
      spellcheck: "false",
    });
    input.value = formatDefault(param);
  } else if (param.type === "enum") {
    input = el(
      "select",
      { name: param.name },
      ...param.choices.map((choice) =>
        el("option", { value: choice.value, selected: choice.value === param.default }, choice.label)
      )
    );
  } else {
    const hex = param.type === "hex";
    input = el("input", {
      name: param.name,
      // A password shows as dots; the browser's password tools stay out.
      type: param.secret ? "password" : "text",
      autocomplete: param.secret ? "off" : null,
      value: formatDefault(param),
      placeholder: param.placeholder || (hex ? "0x00" : ""),
      "data-mono": param.type === "bytes" || hex ? true : null,
      size: param.type === "bytes" || param.type === "text" ? 24 : 10,
    });
  }
  return el("label", { class: "field", title: param.help }, el("span", { text: param.label }), input);
}

function formatDefault(param) {
  if (param.default === null || param.default === undefined) return "";
  if (param.type === "hex" && typeof param.default === "number") {
    return "0x" + param.default.toString(16).toUpperCase().padStart(2, "0");
  }
  return String(param.default);
}

/* ---------------------------------------------------------------- results */

function renderResult(result) {
  if (!result) return el("p", { class: "msg", text: "Done." });
  const caption = result.caption ? el("p", { class: "caption", text: result.caption }) : null;
  const body = {
    text: () => el("p", { class: "msg msg--" + (result.tone || "info"), text: result.text }),
    fill: () => el("p", { class: "msg msg--good", text: result.text }),
    hex: () => hexBlock(result.data, result.start || 0),
    table: () =>
      el(
        "table",
        { class: "data" },
        el("tr", {}, ...result.columns.map((c) => el("th", { text: c }))),
        ...result.rows.map((row) => el("tr", {}, ...row.map((cell) => el("td", { text: String(cell) }))))
      ),
    chips: () =>
      el(
        "div",
        { class: "chips" },
        ...result.items.map((item) =>
          el(
            "div",
            { class: "chip", title: item.detail || "" },
            el("b", { text: item.label }),
            item.sub ? el("div", { text: item.sub }) : null,
            item.detail ? el("div", { text: item.detail }) : null
          )
        )
      ),
    kv: () =>
      el(
        "table",
        { class: "data" },
        ...result.pairs.map(([k, v]) => el("tr", {}, el("th", { text: k }), el("td", { text: String(v) })))
      ),
    stream: () => streamPane(result),
    // What a board printed, as it printed it.
    lines: () => el("pre", { class: "console", text: result.lines.join("\n") || "(the board printed nothing)" }),
    pins: () =>
      el(
        "div",
        { class: "pinrow" },
        ...Object.entries(result.state).map(([name, on]) =>
          el("span", { class: "pin " + (on ? "pin--on" : ""), text: `${name} ${on ? "high" : "low"}` })
        )
      ),
  }[result.render];
  // A read from a chip the app recognises carries its translation, shown
  // under the raw bytes so both are on screen at once.
  const meaning = result.meaning
    ? el(
        "div",
        { class: "meaning" },
        el("p", { class: "caption", text: "What it means" }),
        el(
          "table",
          { class: "data" },
          ...result.meaning.map(([k, v]) => el("tr", {}, el("th", { text: k }), el("td", { text: String(v) })))
        )
      )
    : null;
  return el("div", {}, caption, body ? body() : el("pre", { text: JSON.stringify(result, null, 2) }), meaning);
}

function hexBlock(bytes, start) {
  const lines = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const row = bytes.slice(offset, offset + 16);
    const hex = row.map((b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47, " ");
    const ascii = row.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(
      el(
        "div",
        {},
        el("span", { class: "off", text: (start + offset).toString(16).padStart(6, "0") + "  " }),
        hex + "  ",
        el("span", { class: "asc", text: ascii })
      )
    );
  }
  if (!lines.length) lines.push(el("div", { class: "off", text: "(no data)" }));
  return el("pre", { class: "hexdump" }, ...lines);
}

/* ----------------------------------------------------------- live streams */

/* A sniffer owns the port until it is stopped, so the pane that started it
   becomes the place the events land and the only way back out. */
let activeStream = null;

function streamPane(result) {
  // A console shows the board's replies as text in one <pre>, the way a
  // serial terminal would; a sniffer shows decoded tokens.
  // The console is also where you type: the board's echo lands in `screen`
  // and the cursor sits after it, the way a terminal window works.
  const screen = result.input ? el("span", { class: "stream__screen" }) : null;
  const events = result.input
    ? el("pre", { class: "stream__console" }, screen, el("span", { class: "stream__cursor" }))
    : el("div", { class: "stream__events" });
  const counter = el("span", { class: "muted", text: "waiting for traffic…" });
  const stop = el("button", { class: "btn btn--primary", text: "Stop" });

  // A stream whose result carries `input: true` is a console, not just a
  // transcript — the Bus Pirate's own terminal is the one example today, but
  // this is driven by the flag, never by `result.kind` (a display label).
  const inputRow = result.input ? consoleInput() : null;
  // Clicking the console puts you back at the keyboard — unless the click
  // ended a text selection, which must survive so it can be copied.
  if (inputRow) {
    events.addEventListener("click", () => {
      if (window.getSelection().isCollapsed) inputRow.querySelector("input").focus();
    });
  }

  const pane = el(
    "div",
    { class: "stream" },
    result.warning ? el("p", { class: "msg msg--warn", text: result.warning }) : null,
    el("div", { class: "stream__bar" }, stop, counter),
    el("p", { class: "caption", text: result.legend || "" }),
    // The field sits inside the console, unseen: it only catches the keys.
    inputRow ? el("div", { class: "stream__term" }, events, inputRow) : events
  );

  stop.addEventListener("click", async () => {
    stop.disabled = true;
    stop.textContent = "Stopping…";
    try {
      const body = await api("/api/stream/stop", { method: "POST" });
      state.status = body.status;
      state.panels = body.panels;
      renderStatus();
    } catch (error) {
      counter.textContent = error.message;
    }
  });

  activeStream = { events, screen, counter, stop, inputRow, console: !!result.input };
  // Ready to type the moment it opens: no first keys lost to a field that
  // never had focus.
  if (inputRow) setTimeout(() => inputRow.querySelector("input").focus(), 0);
  return pane;
}

/* The typing surface that turns a console-carrying stream into something you
   can drive. It works the way `screen` does: every key goes to the board the
   moment it is typed, nothing is gathered into a line, and nothing is added.
   The firmware reads raw keys, and several prompts want exactly one ("Space to
   continue", "Any key to exit"); a line with Enter appended answered them
   before anyone had read them. What you type shows up in the console above
   through the board's own echo, so this field stays empty.

   `send_keys` lives on the Terminal panel and is `allow_while_streaming`, so
   it works for as long as this stream holds the port. The field is never
   disabled while a send is in flight: swallowing keystrokes would make the
   console worse than useless. Keys typed during a round trip are queued and
   go out together, in order. */
function consoleInput() {
  const field = el("input", {
    class: "stream__input",
    // Hidden inside the console; the console's cursor shows where keys go.
    // The field is the whole interaction surface of the terminal, and a
    // placeholder is not an accessible name.
    "aria-label": "Keys for the board's terminal",
    "data-mono": true,
    // Commands are case-sensitive and not words: `V` is a syntax error
    // where `v` is the pin table.
    autocapitalize: "off",
    autocorrect: "off",
    spellcheck: "false",
  });

  let queued = "";
  let inFlight = false;
  const flush = async () => {
    if (inFlight || !queued) return;
    inFlight = true;
    const keys = queued;
    queued = "";
    try {
      await api("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ panel: state.current, action: "send_keys", params: { keys } }),
      });
    } catch (error) {
      // The stream itself reports failures on the pane (e.g. it has already
      // stopped); nothing more to do with a failed send here.
    }
    inFlight = false;
    flush();
  };
  const send = (keys) => {
    queued += keys;
    flush();
  };
  // Whatever has landed in the field — a typed key, a composed ~, a paste —
  // goes to the board, and the field is cleared again.
  const takeField = () => {
    const text = field.value.replace(/\r?\n/g, "\r");
    field.value = "";
    if (text) send(text);
  };

  // A dead key (a Swiss or German layout's ~) is composed: nothing may go
  // until the character lands, which is compositionend. The Return that
  // commits it must still send a CR, and browsers disagree on the order:
  // Chrome sends that Return while composing and ends the composition after;
  // WebKit — this app's own window — ends it first, then sends a Return whose
  // `key` is the committed text glued to a CR ("~\r"). `code` is the one
  // field that says Enter in both.
  let enterWhenComposed = false;
  field.addEventListener("input", (event) => {
    if (!event.isComposing) takeField();
  });
  field.addEventListener("compositionend", () => {
    takeField();
    if (enterWhenComposed) {
      enterWhenComposed = false;
      send("\r");
    }
  });
  field.addEventListener("keydown", (event) => {
    // ⌘C, ⌘V and friends belong to the window, never to the board.
    if (event.metaKey || event.ctrlKey) return;
    const enter = event.key === "Enter" || event.code === "Enter" || event.code === "NumpadEnter";
    if (enter) {
      if (event.isComposing) {
        enterWhenComposed = true;
        return;
      }
      event.preventDefault();
      takeField();
      send("\r");
    } else if (event.key === "Backspace" && !event.isComposing) {
      // The field is always empty, so there is nothing local to delete: the
      // backspace is the board's, and its BS-space-BS echo does the rest.
      event.preventDefault();
      send("\b");
    }
  });

  return el("div", { class: "stream__inputrow" }, field);
}

function pushStreamEvents(message) {
  if (!activeStream) return;
  const { events, screen, counter } = activeStream;
  if (activeStream.console) {
    // A backspace from the board takes back the character before it — the
    // firmware answers one with BS, space, BS — but never a line break.
    // A carriage return on its own (the decoder turns CR LF into a newline)
    // goes back to the start of the line: the ESP32 Bit Pirate redraws its
    // whole line that way on every key, so what follows replaces the line.
    let text = screen.textContent;
    for (const event of message.events) {
      for (const ch of event.text) {
        if (ch === "\r") text = text.slice(0, text.lastIndexOf("\n") + 1);
        else if (ch !== "\b") text += ch;
        else if (text && !text.endsWith("\n")) text = text.slice(0, -1);
      }
    }
    // Keep the transcript bounded, trimming whole lines from the top.
    if (text.length > 200000) text = text.slice(text.indexOf("\n", text.length - 150000) + 1);
    screen.textContent = text;
    counter.textContent = "";
    events.scrollTop = events.scrollHeight;
    return;
  }
  for (const event of message.events) {
    events.append(
      el("span", { class: `tok tok--${event.kind}`, title: event.ascii || "" }, event.text)
    );
  }
  while (events.childElementCount > 2000) events.firstElementChild.remove();
  counter.textContent = `${message.total} events`;
  events.scrollTop = events.scrollHeight;
}

function endStream(message) {
  if (!activeStream) return;
  activeStream.stop.disabled = true;
  activeStream.stop.textContent = "Stopped";
  activeStream.counter.textContent =
    `${message.events} events in ${message.seconds}s` +
    (message.note ? ` — ${message.note}` : "");
  // A stopped stream no longer accepts typed lines — the port is gone —
  // so drop the input row rather than leave a field that quietly does
  // nothing, and so a normal dashboard is what later checks see.
  if (activeStream.inputRow) activeStream.inputRow.remove();
  activeStream = null;
}

function progressBar() {
  const fill = el("i");
  const bar = el("div", { class: "progress" }, fill);
  bar.dataset.progress = "1";
  progressFill = fill;
  return bar;
}
let progressFill = null;

/* -------------------------------------------------------------- live feed */

let logPaused = false;
let logCount = 0;

function addLogLine(event) {
  if (event.type !== "traffic") return;
  flashUsbLed();
  const lines = $("log-lines");
  lines.append(
    el(
      "div",
      {},
      el("span", { class: "muted", text: event.at + "  " }),
      el("span", { class: event.direction, text: (event.direction === "tx" ? "->" : "<-") + "  " }),
      event.summary ? el("span", { class: "summary", text: event.summary + "  " }) : null,
      // A board that talks text (the Bit Pirate) gets what was said; the
      // bytes stay one hover away.
      event.text !== undefined ? el("span", { class: "text", text: event.text, title: event.hex }) : event.hex
    )
  );
  while (lines.childElementCount > 500) lines.firstElementChild.remove();
  logCount += 1;
  $("log-count").textContent = `${logCount} frames`;
  if ($("log-follow").checked) lines.scrollTop = lines.scrollHeight;
}

function connectFeed() {
  const socket = new WebSocket(`ws://${location.host}/ws`);
  socket.onmessage = (message) => {
    const event = JSON.parse(message.data);
    if (event.type === "traffic") addLogLine(event);
    if (event.type === "stream") pushStreamEvents(event);
    if (event.type === "stream_stopped") endStream(event);
    if (event.type === "progress" && progressFill) {
      progressFill.style.width = `${(100 * event.done) / Math.max(1, event.total)}%`;
    }
  };
  socket.onclose = () => setTimeout(connectFeed, 1500);
}

/* ------------------------------------------------------------------ setup */

async function refreshPorts() {
  const select = $("port-select");
  try {
    const { ports } = await api("/api/ports");
    select.replaceChildren(el("option", { value: "" }, "Detect automatically"));
    for (const port of ports) {
      select.append(
        el("option", { value: port.device }, `${port.device}${port.note ? " — " + port.note : ""}${port.likely ? "  ✓" : ""}`)
      );
    }
  } catch (error) {
    $("welcome-error").hidden = false;
    $("welcome-error").textContent = error.message;
  }
}

async function connectTo(port) {
  const error = $("welcome-error");
  const buttons = [$("connect"), $("connect-simulated")];
  error.hidden = true;
  buttons.forEach((button) => (button.disabled = true));
  try {
    const body = await api("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        panel: "connection",
        action: "connect",
        params: { port },
      }),
    });
    state.status = body.status;
    state.panels = body.panels;
    // The board just changed from "none" to whatever answered: take its
    // photo, cable and variant too, not only the status.
    await reloadBoard();
    render();
  } catch (exception) {
    error.hidden = false;
    error.textContent = exception.message;
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}

$("connect").addEventListener("click", () => connectTo($("port-select").value));
$("connect-simulated").addEventListener("click", () => connectTo("simulated-v3"));

$("refresh-ports").addEventListener("click", refreshPorts);
$("log-clear").addEventListener("click", () => {
  $("log-lines").replaceChildren();
  logCount = 0;
  $("log-count").textContent = "";
});
$("log-toggle").addEventListener("click", (event) => {
  const log = document.querySelector(".log");
  log.classList.toggle("collapsed");
  event.target.textContent = log.classList.contains("collapsed") ? "Show" : "Hide";
});
refreshPorts();
loadState();
connectFeed();

/* ------------------------------------------------- hook-up diagram */

/* The two Dangerous Prototypes reference cards, with this panel's connections
   marked on them. Using the project's own artwork means the colours and the
   per-bus pin names are the authoritative ones rather than a redrawing, and
   the overlay is computed from the panel's wiring, so a new panel gets its
   diagram for free. Geometry comes from the server, measured from the files. */

const SUPPLY_SIGNALS = new Set(["+3.3V", "+5V", "+5.0V"]);

function highlightedRows(panel) {
  const rows = new Set(panel.refcard_rows || []);
  for (const wire of panel.wiring) {
    rows.add(SUPPLY_SIGNALS.has(wire.signal) ? "supplies" : wire.signal);
  }
  return rows;
}

function markRect(x, y, w, h, { strong = false, colour = null } = {}) {
  return svg("rect", {
    x, y, width: w, height: h, rx: 3,
    fill: colour || "var(--accent)",
    "fill-opacity": strong ? 0.22 : 0.13,
    stroke: colour || "var(--accent)",
    "stroke-width": strong ? 2 : 1.25,
    "stroke-opacity": strong ? 0.95 : 0.6,
  });
}

function refcardDiagram(panel) {
  const card = state.refcard;
  if (!card) return null;
  const column = panel.refcard_column && card.columns[panel.refcard_column];
  const rows = highlightedRows(panel);
  const marks = [];

  // The protocol's whole column, from the header down through the CS row.
  if (column) {
    const top = card.rows.header[0];
    const bottom = card.rows.CS[1];
    marks.push(markRect(column[0], top, column[1] - column[0], bottom - top, { strong: true }));
  }

  // The signal-name cell of every row this panel actually uses.
  const [nameLeft, nameRight] = card.columns.signal;
  for (const [name, [top, bottom]] of Object.entries(card.rows)) {
    if (name === "header" || !rows.has(name)) continue;
    const full = ["AUX", "VPU", "ADC", "supplies", "GND"].includes(name);
    const right = full ? card.width - 8 : nameRight;
    marks.push(markRect(nameLeft, top, right - nameLeft, bottom - top,
      { colour: full ? "var(--good)" : null }));
  }

  return svg(
    "svg",
    { viewBox: `0 0 ${card.width} ${card.height}`, width: card.width, height: card.height,
      class: "card-img", role: "img",
      "aria-label": `Bus Pirate reference card, ${panel.title} column highlighted` },
    svg("image", { href: card.image, x: 0, y: 0, width: card.width, height: card.height }),
    ...marks
  );
}

function cableDiagram(panel) {
  const card = state.cableCard;
  if (!card) return null;
  const rows = highlightedRows(panel);
  const [bandTop, bandBottom] = card.band;
  const marks = [];
  for (const [signal, [left, right]] of Object.entries(card.swatches)) {
    const used = rows.has(SUPPLY_SIGNALS.has(signal) ? "supplies" : signal);
    if (!used) continue;
    marks.push(markRect(left - 3, bandTop - 4, right - left + 6, bandBottom - bandTop + 8,
      { strong: true }));
  }
  return svg(
    "svg",
    { viewBox: `0 0 ${card.width} ${card.height}`, width: card.width, height: card.height,
      class: "card-img", role: "img",
      "aria-label": `Probe cable colours, the wires ${panel.title} uses highlighted` },
    svg("image", { href: card.image, x: 0, y: 0, width: card.width, height: card.height }),
    ...marks
  );
}

/* The board photo with the pins this panel uses ringed and named. The photo
   crops the right-hand silkscreen, so the labels are redrawn in a gutter
   beside it rather than relying on what the picture happens to show. */
function boardDiagram(panel) {
  const board = state.board;
  if (!board) return null;
  // Ring only the pins this panel actually names a target for, so the picture
  // never suggests connecting a rail the panel did not ask for.
  const byTarget = new Map(panel.wiring.map((w) => [w.signal, w]));
  const left = board.gutter_left || 0;
  const width = board.width + (board.gutter || 0) + left;
  const marks = [];

  for (const [signal, [x, y]] of Object.entries(board.pins)) {
    const wire = byTarget.get(signal);
    const onRight = board.side[signal] === "right";
    const colour = wire ? "var(--accent)" : "var(--muted)";
    // Pins the probe cable has no note for (the v4's AUX1/AUX2) still get one
    // here, so it reaches the user even when the pin renders unlabelled grey.
    const note = state.boardPinNotes[signal];

    marks.push(
      svg("circle", {
        cx: x, cy: y, r: wire ? 11 : 7,
        fill: "none", stroke: colour,
        "stroke-width": wire ? 3.5 : 1.5,
        "stroke-opacity": wire ? 1 : 0.4,
      }, note ? svg("title", {}, `${signal}: ${note}`) : null)
    );
    if (!wire) continue;

    // Callouts go into the gutters, never onto the board, where the
    // silkscreen would swallow them.
    const endX = onRight ? board.width + 16 : -16;
    marks.push(
      svg("line", {
        x1: onRight ? x + 12 : x - 12, y1: y, x2: endX, y2: y,
        stroke: colour, "stroke-width": 2.5, "stroke-opacity": 0.9,
      })
    );
    marks.push(
      svg("text", {
        x: onRight ? endX + 8 : endX - 8, y: y + 6,
        "text-anchor": onRight ? "start" : "end",
        class: "boardlabel",
      }, `${signal} → ${wire.target}`)
    );
  }

  // The indicator LEDs, drawn as the rectangles they physically are so the
  // ten round pin rings above stay the only circles on the picture.
  const lit = state.status.leds || {};
  for (const [name, [x, y]] of Object.entries(board.leds || {})) {
    const look = ledLook(name, lit[name]);
    marks.push(
      svg("rect", {
        x: x - 9, y: y - 6, width: 18, height: 12, rx: 2,
        class: look.cls,
        "data-led": name,
      }, svg("title", {}, look.title))
    );
  }

  return svg(
    "svg",
    { viewBox: `${-left} 0 ${width} ${board.height}`, width, height: board.height,
      class: "card-img card-img--board", role: "img",
      "aria-label": `${board.label} header, pins used by ${panel.title} marked` },
    svg("image", { href: board.image, x: 0, y: 0, width: board.width, height: board.height }),
    ...marks
  );
}

function hookupDiagram(panel) {
  // state.variant is the EFFECTIVE variant — override if one is set,
  // otherwise the detected board — which is what state.board and the rest of
  // this page are drawn from. state.status.variant is the raw detected
  // hardware and disagrees with the photo whenever an override is active or
  // nothing is connected, so it must not drive the caption.
  const board = state.variantLabels[state.variant] || "Bus Pirate v3";
  const pinsCaption = panel.wiring.length
    ? el("p", {
        class: "caption",
        text: `${state.board ? state.board.label : board} — the ringed pins are the ones this panel uses.`,
      })
    : null;
  const ledCaption = el("p", { class: "caption", text: `LEDs — ${state.ledNote}` });
  // No probe cable, so neither the Dangerous Prototypes reference cards nor
  // the cable caveat say anything true about this board.
  if (state.board && state.board.cable === false) {
    return el(
      "div",
      { class: "diagram" },
      panel.wiring.length ? boardDiagram(panel) : null,
      pinsCaption,
      el("p", { class: "caption", text: state.boardCaveat }),
      ledCaption
    );
  }
  const columnNote = panel.refcard_column
    ? `Highlighted: the ${panel.refcard_column} column — what each probe wire becomes on this bus.`
    : "Highlighted: the pins this panel drives.";
  return el(
    "div",
    { class: "diagram" },
    panel.wiring.length ? boardDiagram(panel) : null,
    pinsCaption,
    el("div", { class: "diagram__cards" }, refcardDiagram(panel), cableDiagram(panel)),
    el("p", { class: "caption", text: `${board} · ${columnNote}` }),
    el("p", { class: "caption", text: state.cableCaveat }),
    ledCaption,
    el("p", {
      class: "caption credit",
      text: "Reference cards: Dangerous Prototypes wiki (dangerousprototypes.com), CC BY-SA.",
    })
  );
}

/* ------------------------------------------------------------ guide */

async function openGuide(name, anchor = "") {
  if (!state.guide.open) state.guide.from = state.current;
  state.guide.open = true;
  render();
  try {
    if (!state.guide.pages.length) {
      state.guide.pages = (await api("/api/docs")).pages;
    }
    const body = await api(`/api/docs/${name}`);
    state.guide.page = { name, markdown: body.markdown };
  } catch (error) {
    state.guide.page = { name, markdown: `# Guide\n\n${error.message}` };
  }
  renderNav();
  renderGuide();
  if (anchor) {
    const target = document.getElementById(anchor);
    if (target) target.scrollIntoView();
  }
}

function renderGuide() {
  const root = $("guide");
  const page = state.guide.page;
  const banner =
    page && page.name.startsWith("official/")
      ? el("p", {
          class: "guide__banner",
          text:
            "This is the official manual for the Bus Pirate's built-in terminal. " +
            "You can type these commands in the Terminal panel.",
        })
      : null;
  const body = el("div", { class: "guide__body" });
  body.innerHTML = page ? markdownToHtml(page.markdown) : "Loading…";
  body.querySelectorAll("a[data-doc], a[data-anchor]").forEach((link) =>
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (link.dataset.doc) return openGuide(link.dataset.doc, link.dataset.anchor);
      const target = document.getElementById(link.dataset.anchor);
      if (target) target.scrollIntoView();
    })
  );
  // Filtered: replaceChildren() prints a null child as the text "null".
  root.replaceChildren(...[banner, body].filter(Boolean));
  root.scrollTop = 0;
}

/* Heading ids the way Hugo makes them, so the official manual's section
   links ("command-reference.md#c-configuration-options-menu") still land.
   Like Hugo, nothing is trimmed ("`:` Repeat" gives "-repeat"), and a
   repeated heading gets -1, -2, ... (see markdownToHtml). */
function slug(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/* A deliberately small Markdown renderer: everything is HTML-escaped first,
   so only the markup added here can reach the page. Image paths are relative
   to docs/ and served by /api/docs-file/. */
function markdownToHtml(markdown) {
  const escape = (s) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const blocks = [];
  const lines = escape(markdown).split("\n");
  const ids = {};
  const uniqueId = (text) => {
    const base = slug(text);
    const seen = ids[base] || 0;
    ids[base] = seen + 1;
    return seen ? `${base}-${seen}` : base;
  };
  let index = 0;

  // A fence is ``` plus at most a language name; the official manual also
  // starts lines with inline ```code```, which is not one.
  const isFence = (line) => /^```[\w-]*\s*$/.test(line);
  const inline = (text) =>
    text
      .replace(/```([^`]+)```/g, "<code>$1</code>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, src) =>
        /^https?:\/\//.test(src)
          ? `<img src="${src}" alt="${alt}" loading="lazy">`
          : `<img src="/api/docs-file/${src.replace(/^\/+/, "")}" alt="${alt}" loading="lazy">`
      )
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, href) => {
        const doc = href.match(/^([^#:]+)\.md(?:#(.*))?$/);
        if (doc) return `<a href="#" data-doc="${doc[1]}" data-anchor="${doc[2] || ""}">${label}</a>`;
        if (href.startsWith("#")) return `<a href="#" data-anchor="${href.slice(1)}">${label}</a>`;
        return `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>`;
      });

  const isTableRow = (line) => line.trim().startsWith("|") && line.trim().endsWith("|");
  const cells = (line) =>
    line.trim().slice(1, -1).split("|").map((cell) => cell.trim());

  while (index < lines.length) {
    const line = lines[index];

    if (isFence(line)) {
      const code = [];
      index += 1;
      while (index < lines.length && !isFence(lines[index])) code.push(lines[index++]);
      index += 1;
      blocks.push(`<pre><code>${code.join("\n")}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level} id="${uniqueId(heading[2].trim())}">${inline(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push("<hr>");
      index += 1;
      continue;
    }
    if (isTableRow(line) && isTableRow(lines[index + 1] || "") && /^[\s|:-]+$/.test(lines[index + 1])) {
      const head = cells(line);
      index += 2;
      const body = [];
      while (index < lines.length && isTableRow(lines[index])) body.push(cells(lines[index++]));
      blocks.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>` +
          `<tbody>${body
            .map((row) => `<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items = [];
      while (index < lines.length && (/^\s*[-*]\s+/.test(lines[index]) || /^\s*\d+\.\s+/.test(lines[index]))) {
        let item = lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, "");
        item = item.replace(/^\[([ x])\]\s*/, (m, mark) =>
          `<input type="checkbox" disabled ${mark === "x" ? "checked" : ""}>`
        );
        items.push(`<li>${inline(item)}</li>`);
        index += 1;
      }
      blocks.push(`<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    if (line.startsWith("&gt;")) {
      const quote = [];
      while (index < lines.length && lines[index].startsWith("&gt;")) {
        quote.push(lines[index++].replace(/^&gt;\s?/, ""));
      }
      // "> **Warning:**" and friends become a coloured callout.
      const kind = (quote[0] || "").match(/^\*\*(Note|Warning|Danger|Tip):\*\*/);
      const cls = kind ? ` class="callout callout--${kind[1].toLowerCase()}"` : "";
      blocks.push(`<blockquote${cls}>${quote.map(inline).join("<br>")}</blockquote>`);
      continue;
    }
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    const paragraph = [];
    while (index < lines.length && lines[index].trim() !== "" && !isFence(lines[index]) && !/^(#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|\|)/.test(lines[index])) {
      paragraph.push(lines[index++]);
    }
    if (paragraph.length === 0) {
      // A line that begins a block we did not recognise — a stray table row,
      // say. Emit it verbatim and move on; never leave index unchanged, or
      // this loop never ends.
      paragraph.push(lines[index++]);
    }
    blocks.push(`<p>${inline(paragraph.join(" "))}</p>`);
  }
  return blocks.join("\n");
}


/* Keep the window honest. Unplugging does not close the handle on macOS, so
   the only way to notice is to re-check — and the connection can change
   somewhere else entirely: another window, or a script against the API. A
   window that only checked while it believed it was connected sat on "Not
   connected" over a live board. So check always, and when the connection or
   the device changes, take the whole state (panels, board, variant) and
   re-render, not just the header. */
setInterval(async () => {
  // Also while the guide is open: it sits in the column now, so a board
  // changed elsewhere must rebuild its contents for that board's manual.
  try {
    const data = await api("/api/state");
    const was = state.status;
    const now = data.status;
    if (connectionChanged(was, now)) {
      applyState(data);
      render();
    } else if (JSON.stringify(now) !== JSON.stringify(was)) {
      state.status = now;
      renderStatus();
    }
  } catch {
    /* the server went away; the websocket reconnect will notice */
  }
}, 5000);
