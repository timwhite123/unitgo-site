// Client pages: live job progress (live.html) and quote approval (quote.html).
// The link's token is in the URL fragment (#...), which browsers never send to this site's server. It goes only
// to the client-link Edge Function, in a POST body. Everything shown is built with textContent, never as HTML.
"use strict";

(function () {
  const PRODUCTION = "https://mbpskacxvonxivegigby.supabase.co/functions/v1/client-link";
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  // A local preview may point at a local stand-in. Never elsewhere: a link could otherwise send its token away.
  const override = local ? new URLSearchParams(location.search).get("api") : null;
  const ENDPOINT = override && /^http:\/\/(localhost|127\.0\.0\.1):8787\//.test(override) ? override : PRODUCTION;
  const REFRESH_MS = 60_000;

  const page = document.body.dataset.page;
  const main = document.getElementById("main");
  const companyEl = document.getElementById("company");
  const token = location.hash.replace(/^#(t=)?/, "");
  // Pasting a different link into the same tab only changes the fragment; start over with the new token.
  window.addEventListener("hashchange", () => location.reload());

  // ---------------------------------------------------------------- helpers
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const dateTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const dateOnly = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const when = (iso) => (iso ? dateTime.format(new Date(iso)) : "");
  const day = (iso) => (iso ? dateOnly.format(new Date(iso)) : "");
  const place = (u) => (u.building ? `${u.building} / ${u.unit}` : u.unit);

  async function ask(body) {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, token }),
      cache: "no-store",
      referrerPolicy: "no-referrer",
      credentials: "omit",
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function show(...nodes) {
    main.replaceChildren(...nodes);
  }

  function setCompany(name) {
    companyEl.textContent = name || " ";
  }

  function stateScreen(title, detail) {
    document.title = title;
    setCompany("");
    show(el("div", { class: "state" }, el("h1", { text: title }), detail ? el("p", { class: "muted", text: detail }) : null));
  }

  function problemScreen(retry) {
    show(el("div", { class: "state" },
      el("h1", { text: "Couldn’t load this page" }),
      el("p", { class: "muted", text: "Check your connection and try again." }),
      el("button", { class: "link", type: "button", onclick: retry, text: "Try again" })));
  }

  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    stateScreen(page === "quote" ? "This quote link is incomplete" : "This link is incomplete",
      "Open the whole link from the message you were sent.");
    return;
  }

  // ---------------------------------------------------------------- live progress
  const STATUS = {
    completed: "Completed", noAccess: "No access", needsFollowUp: "Needs follow-up", unvisited: "Not visited",
  };

  function sortUnits(units) {
    return [...units].sort((a, b) =>
      collator.compare(a.building || "", b.building || "") || collator.compare(a.floor || "", b.floor || "")
      || collator.compare(a.unit || "", b.unit || ""));
  }

  function statusLine(u) {
    const label = STATUS[u.status] || "";
    return el("span", { class: `status ${u.status}` }, label, u.reason && u.reason !== label ? ` · ${u.reason}` : "");
  }

  function unitRow(u, label) {
    return el("li", {},
      el("span", { class: "unit", text: label }),
      el("span", { class: "when", text: when(u.last_visit) }),
      el("span", { class: "detail" }, statusLine(u)),
      (u.notes || []).map((n) => el("span", { class: "note", text: n })));
  }

  let openAll = false;

  function renderProgress(data) {
    const units = sortUnits(data.units || []);
    const total = units.length;
    const done = units.filter((u) => u.status === "completed").length;
    const returns = units.filter((u) => u.status === "noAccess" || u.status === "needsFollowUp");
    const unvisited = units.filter((u) => u.status === "unvisited").length;
    const latest = units.map((u) => u.last_visit).filter(Boolean).sort().pop();
    const percent = total ? Math.round((done / total) * 100) : 0;

    document.title = `${data.property} · progress`;
    setCompany(data.company);

    const reasons = new Map();
    for (const u of returns) {
      const key = u.status === "noAccess" ? (u.reason || "No access") : "Needs follow-up";
      reasons.set(key, (reasons.get(key) || 0) + 1);
    }

    const heading = el("div", {},
      data.service ? el("p", { class: "eyebrow", text: data.service }) : null,
      el("h1", { text: data.property }),
      data.address ? el("p", { class: "muted", text: data.address }) : null);

    const progress = el("section", { class: "card dark", "aria-label": "Progress" },
      el("div", { class: "big" }, `${done} of ${total} `, el("small", { text: total === 1 ? "unit complete" : "units complete" })),
      el("div", { class: "bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": total, "aria-valuenow": done,
                  "aria-label": `${done} of ${total} units complete` },
        el("span")),
      el("ul", { class: "stats" },
        el("li", { text: returns.length === 1 ? "1 needs a return visit" : `${returns.length} need a return visit` }),
        el("li", { text: `${unvisited} not visited yet` })),
      latest ? el("p", { class: "muted last" }, `Last visit ${when(latest)}`) : null);
    progress.querySelector(".bar > span").style.width = `${percent}%`;

    const sections = [heading, el("section", {}, progress)];

    if (returns.length) {
      sections.push(el("section", {},
        el("h2", { text: "Exceptions" }),
        el("ul", { class: "chips" }, [...reasons].map(([reason, count]) => el("li", { class: "chip", text: `${reason} · ${count}` })))));
      sections.push(el("section", {},
        el("h2", { text: `Return list (${returns.length})` }),
        el("ul", { class: "rows" }, returns.map((u) => unitRow(u, place(u))))));
    }

    const photos = data.photos || [];
    if (photos.length) {
      sections.push(el("section", {},
        el("h2", { text: "Photos" }),
        el("ul", { class: "photos" }, photos.map((p) => {
          const label = p.building ? `${p.building} / ${p.unit}` : p.unit;
          const outcome = [STATUS[p.outcome] || "Visit", p.outcome === "noAccess" ? p.reason : null].filter(Boolean).join(" · ");
          return el("li", {}, el("figure", {},
            el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" },
              el("img", { src: p.url, alt: `Photo, ${label}, ${outcome}`, loading: "lazy", referrerpolicy: "no-referrer" })),
            el("figcaption", {}, el("b", { text: label }), `${outcome} · ${when(p.at)}`)));
        }))));
    }

    const grouped = units.some((u) => u.building);
    const list = [];
    let current = null;
    for (const u of units) {
      if (grouped && u.building !== current) {
        current = u.building;
        list.push(el("h3", { class: "group", text: current ? `Building ${current}` : "No building" }));
        list.push(el("ul", { class: "rows" }));
      } else if (!list.length) {
        list.push(el("ul", { class: "rows" }));
      }
      list[list.length - 1].append(unitRow(u, grouped ? u.unit : place(u)));
    }
    const all = el("details", { open: openAll },
      el("summary", { text: `All ${total} units` }), list);
    all.addEventListener("toggle", () => { openAll = all.open; });
    sections.push(el("section", {}, all));

    show(...sections);
  }

  async function loadProgress() {
    try {
      const data = await ask({ kind: "progress" });
      if (data.status !== "ok") {
        stateScreen("This link is off", "Ask the company that sent it for a new one.");
        return false;
      }
      renderProgress(data);
      return true;
    } catch {
      if (!main.querySelector("h1") || main.querySelector(".state")) problemScreen(loadProgress);
      return true; // keep trying on the timer; a refresh failure keeps the last good page
    }
  }

  // ---------------------------------------------------------------- quotes
  function drawnSVG(path) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 600 200");
    svg.setAttribute("role", "img");
    const line = document.createElementNS(ns, "path");
    line.setAttribute("d", path);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "#17262D");
    line.setAttribute("stroke-width", "3");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-linejoin", "round");
    svg.append(line);
    return svg;
  }

  function quoteSummary(q) {
    return el("section", { class: "card dark", "aria-label": "Quote" },
      el("dl", { class: "figures" },
        el("div", {}, el("dt", { text: "Units" }), el("dd", { text: q.unit_count.toLocaleString() })),
        el("div", {}, el("dt", { text: "Unit rate" }), el("dd", { text: money.format(q.rate_cents / 100) }))),
      el("dl", { class: "total" }, el("dt", { text: "Total" }), el("dd", { text: money.format(q.total_cents / 100) })));
  }

  function signaturePad(onChange) {
    const W = 600, H = 200, MAX = 19_000;
    const canvas = el("canvas", { width: W * 2, height: H * 2, "aria-label": "Signature pad" });
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#17262D";
    let path = "", last = null, drawing = false;
    const hint = el("span", { class: "hint", text: "Sign here with your finger or mouse" });

    function point(event) {
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(W - 1, Math.round(((event.clientX - rect.left) / rect.width) * W)));
      const y = Math.max(0, Math.min(H - 1, Math.round(((event.clientY - rect.top) / rect.height) * H)));
      return [x, y];
    }
    canvas.addEventListener("pointerdown", (event) => {
      if (path.length > MAX) return;
      canvas.setPointerCapture(event.pointerId);
      drawing = true;
      last = point(event);
      path += `${path ? " " : ""}M${last[0]} ${last[1]}`;
      ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(last[0] + 0.1, last[1]); ctx.stroke();
      hint.hidden = true;
      onChange(path);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drawing || path.length > MAX) return;
      const next = point(event);
      if (Math.abs(next[0] - last[0]) + Math.abs(next[1] - last[1]) < 3) return;
      ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(next[0], next[1]); ctx.stroke();
      path += ` L${next[0]} ${next[1]}`;
      last = next;
      onChange(path);
    });
    const stop = () => { drawing = false; };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);

    const node = el("div", { class: "pad" }, canvas, hint);
    return {
      node,
      clear() { ctx.clearRect(0, 0, W, H); path = ""; hint.hidden = false; onChange(path); },
    };
  }

  function approvalForm(q) {
    let mode = "typed", drawn = "";
    const name = el("input", { type: "text", id: "name", autocomplete: "name", maxlength: 120, required: true });
    const typedPreview = el("div", { class: "typed", "aria-hidden": "true" }, el("span", { class: "script" }));
    const pad = signaturePad((path) => { drawn = path; update(); });
    const clear = el("button", { class: "link", type: "button", text: "Clear", onclick: () => pad.clear() });
    const typeButton = el("button", { type: "button", "aria-pressed": "true", text: "Type" });
    const drawButton = el("button", { type: "button", "aria-pressed": "false", text: "Draw" });
    const message = el("p", { class: "message", role: "alert", hidden: true });
    const submit = el("button", { class: "primary", type: "submit", text: "Approve quote", disabled: true });
    // The server's wording, so what the client agrees to is exactly what gets stored with the approval.
    const consentText = q.consent || "I agree to sign this quote electronically, and that my typed or drawn signature "
      + "has the same effect as signing on paper. I accept this quote and its terms.";
    const consent = el("input", { type: "checkbox", id: "consent" });

    function setMode(next) {
      mode = next;
      typeButton.setAttribute("aria-pressed", String(mode === "typed"));
      drawButton.setAttribute("aria-pressed", String(mode === "drawn"));
      typedPreview.hidden = mode !== "typed";
      pad.node.hidden = mode !== "drawn";
      clear.hidden = mode !== "drawn";
      update();
    }
    function update() {
      typedPreview.firstChild.textContent = name.value.trim() || "Your name";
      typedPreview.firstChild.style.color = name.value.trim() ? "" : "#4F605F";
      const signed = mode === "typed" ? name.value.trim().length > 0 : drawn.length > 2;
      submit.disabled = !(name.value.trim() && signed && consent.checked);
    }
    typeButton.addEventListener("click", () => setMode("typed"));
    drawButton.addEventListener("click", () => setMode("drawn"));
    name.addEventListener("input", update);
    consent.addEventListener("change", update);

    const form = el("form", { novalidate: true },
      el("label", { class: "field", for: "name" }, "Your name", name),
      el("div", { class: "row" },
        el("b", { text: "Signature" }),
        el("div", { class: "segmented", role: "group", "aria-label": "Signature" }, typeButton, drawButton)),
      typedPreview, pad.node, el("div", {}, clear),
      el("label", { class: "consent", for: "consent" }, consent, el("span", { text: consentText })),
      message, submit);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = "Approving…";
      message.hidden = true;
      try {
        const result = await ask({ kind: "quote", approve: {
          name: name.value, signature_kind: mode, signature: mode === "typed" ? name.value : drawn,
          consent: consent.checked,
        } });
        if (result.problem === "invalidName") throw new Error("Enter your name.");
        if (result.problem === "noConsent") throw new Error("Tick the box to agree to sign electronically.");
        if (result.problem === "invalidSignature") throw new Error(mode === "drawn" ? "Sign in the box, or switch to Type." : "Type your name to sign.");
        renderQuote(result, { justSigned: true });
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error) {
        message.textContent = error instanceof Error && error.message.endsWith(".") ? error.message
          : "Couldn’t send your approval. Check your connection and try again.";
        message.hidden = false;
        submit.textContent = "Approve quote";
        update();
      }
    });
    setMode("typed");
    return form;
  }

  const fullTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" });

  // What a signed quote shows under the signature: enough to match it to the company's record later.
  function signingRecord(q, justSigned) {
    const rows = [
      ["Approved", q.approved_at ? fullTime.format(new Date(q.approved_at)) : ""],
      ["Record ID", q.record_id || ""],
      ["Fingerprint", q.fingerprint ? q.fingerprint.match(/.{1,8}/g).join(" ") : ""],
    ].filter(([, value]) => value);
    return el("section", { class: "card record" },
      el("h2", { text: "Signing record" }),
      q.consent ? el("p", { class: "muted", text: `Agreed: “${q.consent}”` }) : null,
      rows.length ? el("dl", { class: "facts" }, rows.map(([term, value]) =>
        el("div", {}, el("dt", { text: term }), el("dd", { class: term === "Fingerprint" ? "mono" : null, text: value })))) : null,
      el("p", { class: justSigned ? "saved-hint" : "muted no-print",
        text: justSigned ? "Approved. Save a copy for your records." : "Save a copy for your records." }),
      el("button", { class: "primary no-print", type: "button", text: "Save a copy", onclick: () => window.print() }),
      el("p", { class: "muted no-print small",
        text: "Opens your print options. Choose Save as PDF, or Save to Files on iPhone." }));
  }

  function renderQuote(q, options = {}) {
    if (q.status === "expired") {
      stateScreen("This quote has expired", `Ask ${q.company} for a new one.`);
      setCompany(q.company);
      return;
    }
    if (q.status !== "open" && q.status !== "approved") {
      stateScreen("This quote is no longer available", "Ask the company that sent it for a new one.");
      return;
    }
    document.title = `Quote · ${q.property}`;
    setCompany(q.company);
    const parts = [
      el("div", {},
        el("p", { class: "eyebrow", text: q.reference ? `Quote · ${q.reference}` : "Quote" }),
        el("h1", { text: q.property }),
        el("p", { class: "muted", text: q.scope })),
    ];
    if (q.status === "approved") {
      parts.push(el("section", { class: "card approved" },
        el("h2", { text: `Approved by ${q.approver_name}` }),
        el("p", { class: "muted", text: when(q.approved_at) }),
        el("div", { class: "sig", "aria-label": `Signature of ${q.approver_name}` },
          q.signature_kind === "drawn" ? drawnSVG(q.signature) : el("span", { class: "script", text: q.signature }))));
    }
    parts.push(el("section", {}, quoteSummary(q)));
    if (q.terms) parts.push(el("section", {}, el("h2", { text: "Terms" }), el("p", { class: "terms", text: q.terms })));
    parts.push(el("p", { class: "muted" },
      q.status === "open" ? `Sent ${day(q.sent_at)} · Valid until ${day(q.expires_at)}` : `Sent ${day(q.sent_at)}`));
    if (q.status === "open") {
      parts.push(el("section", { class: "card" }, el("h2", { text: "Approve this quote" }), approvalForm(q)));
    }
    if (q.status === "approved") parts.push(signingRecord(q, options.justSigned === true));
    show(...parts);
  }

  async function loadQuote() {
    try {
      renderQuote(await ask({ kind: "quote" }));
    } catch {
      problemScreen(loadQuote);
    }
  }

  // ---------------------------------------------------------------- start
  if (page === "quote") {
    loadQuote();
  } else {
    // Live: reloads every minute while the page is in view, and on coming back to it. Stops once the link is off.
    loadProgress().then((keepGoing) => {
      if (!keepGoing) return;
      const timer = setInterval(refresh, REFRESH_MS);
      document.addEventListener("visibilitychange", refresh);
      async function refresh() {
        if (document.visibilityState !== "visible") return;
        if (!(await loadProgress())) {
          clearInterval(timer);
          document.removeEventListener("visibilitychange", refresh);
        }
      }
    });
  }
})();
