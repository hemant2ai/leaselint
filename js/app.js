let DATA = null;

const CHECKLIST_ITEMS = [
  "Wall seepage / dampness (ceilings & corners)",
  "Bathroom & kitchen water pressure",
  "Geyser heating & leak check",
  "AC cooling & remote/drainage",
  "Electrical sockets & MCB trip switch",
  "Main door lock & latch alignment",
  "Balcony / window grills & mesh",
  "Kitchen chimney & exhaust fan",
  "Wardrobe hinges & termite check",
  "Sink & floor drain flow",
  "DG power backup changeover",
  "Mobile network & fiber port",
  "Ceiling fans & light fixtures",
  "Number of keys handed over",
  "Fresh paint / wall nail marks"
];

const CITY_STATE_OPTIONS = [
  { label: "Bengaluru (Karnataka)", city: "Bengaluru", state: "Karnataka" },
  { label: "Mumbai (Maharashtra)", city: "Mumbai", state: "Maharashtra" },
  { label: "Pune (Maharashtra)", city: "Pune", state: "Maharashtra" },
  { label: "Delhi (Delhi)", city: "Delhi", state: "Delhi" },
  { label: "Noida / Lucknow (Uttar Pradesh)", city: "Delhi", state: "Uttar Pradesh" },
  { label: "Hyderabad (Telangana)", city: "Hyderabad", state: "Telangana" },
  { label: "Chennai (Tamil Nadu)", city: "Chennai", state: "Tamil Nadu" }
];

function stripInlineFlags(pattern) {
  return pattern.replace(/^\(\?i\)/, "");
}

function parseInr(numStr, suffix) {
  let val = parseFloat(numStr.replace(/,/g, ""));
  const s = (suffix || "").toLowerCase();
  if (s === "k") val *= 1000;
  else if (["l", "lac", "lakh", "lakhs"].includes(s)) val *= 100000;
  return Math.round(val);
}

function extractListingMetrics(text) {
  let rent = null;
  let deposit = null;
  const rMatch = text.match(/(?:rent|monthly)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(k|l|lac|lakh|lakhs)?\b/i);
  if (rMatch) rent = parseInr(rMatch[1], rMatch[2]);
  const dMatch = text.match(/(?:security\s*)?deposit\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(k|l|lac|lakh|lakhs)?\b/i);
  if (dMatch) deposit = parseInr(dMatch[1], dMatch[2]);
  const multiple = rent && deposit && rent > 0 ? Number((deposit / rent).toFixed(2)) : null;
  return { rent, deposit, multiple };
}

function fmtInr(n) {
  return n == null ? "Not detected" : "INR " + n.toLocaleString("en-IN");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function getContext() {
  const idx = Number(document.getElementById("global-city-select").value || 0);
  const loc = CITY_STATE_OPTIONS[idx] || CITY_STATE_OPTIONS[0];
  const housingType = document.getElementById("global-type-select").value || "flat";
  return { ...loc, housingType };
}

function calculateStampDuty(state, rentInr, depositInr, months) {
  const sd = DATA.stampDuty.states[state];
  if (!sd || !rentInr) return null;
  const regRequired = months > sd.registration_mandatory_above_months || state === "Tamil Nadu";
  let duty = sd.min_stamp_inr;
  if (state === "Maharashtra") {
    const rate = months <= 60 ? sd.total_rent_plus_deposit_rate_pct : sd.over_60_months_rate_pct;
    duty = Math.max(sd.min_stamp_inr, Math.round((rentInr * months + (depositInr || 0)) * (rate / 100)));
  } else if (months <= sd.short_term_max_months) {
    duty = sd.short_term_flat_inr;
  } else {
    const years = Math.max(1, months / 12);
    duty = Math.max(sd.min_stamp_inr, Math.round(rentInr * 12 * years * (sd.long_term_rate_pct_annual_rent / 100)));
  }
  return { duty, regRequired, portal: sd.e_stamp_portal, note: sd.note };
}

const SCAM_CHECKLIST_ITEMS = [
  "Asked to pay gate-pass / visit fee before seeing flat",
  "Owner claims urgent army / abroad transfer",
  "Rent is >25% below comparable flats in locality",
  "Pressured with 'another tenant is paying now'",
  "Only pre-recorded video call offered, no live visit"
];

let LAST_LEASE_FINDINGS = [];

function renderDueDiligence() {
  if (!DATA) return;
  const ctx = getContext();
  const landlord = (document.getElementById("dd-landlord").value || "").trim();
  const addr = (document.getElementById("dd-address").value || "").trim();
  const st = DATA.stateRules.states[ctx.state];
  const sd = DATA.stampDuty.states[ctx.state];
  const ecourtsUrl = "https://services.ecourts.gov.in/ecourtindia_v6/";
  const reraUrl = st ? st.rera_portal : "https://rera.karnataka.gov.in/";
  const estampUrl = sd ? sd.e_stamp_portal : "https://www.shcilestamp.com/";

  document.getElementById("dd-links").innerHTML = `
    <a class="btn-secondary" style="text-decoration:none;" href="${ecourtsUrl}" target="_blank" rel="noopener">Verify Landlord on eCourts India &rarr;</a>
    <a class="btn-secondary" style="text-decoration:none;" href="${escapeHtml(reraUrl)}" target="_blank" rel="noopener">Check ${escapeHtml(ctx.state)} RERA &rarr;</a>
    <a class="btn-secondary" style="text-decoration:none;" href="${escapeHtml(estampUrl)}" target="_blank" rel="noopener">Verify e-Stamp Serial &rarr;</a>
    ${landlord || addr ? `<span class="muted" style="align-self:center;">Search party: <strong>${escapeHtml(landlord || addr)}</strong></span>` : ""}
  `;
}

function renderScamChecklist() {
  const el = document.getElementById("scam-checklist");
  el.innerHTML = SCAM_CHECKLIST_ITEMS.map((item, i) => `
    <label class="check-item" style="flex-direction:row; cursor:pointer;">
      <span>${escapeHtml(item)}</span>
      <input type="checkbox" class="scam-cb" data-scam-idx="${i}" style="width:auto;" />
    </label>
  `).join("");
  el.querySelectorAll(".scam-cb").forEach((cb) => cb.addEventListener("change", updateScamScore));
  updateScamScore();
}

function updateScamScore() {
  const checked = Array.from(document.querySelectorAll(".scam-cb")).filter((c) => c.checked).length;
  const el = document.getElementById("scam-score-banner");
  if (checked === 0) {
    el.innerHTML = '<span style="color:var(--ok)">Scam Risk Score: LOW (0/5 signals checked). Always verify ownership via electricity bill / eCourts before paying.</span>';
  } else if (checked === 1) {
    el.innerHTML = `<span style="color:var(--warn)">Scam Risk Score: MEDIUM (${checked}/5 signals). Do not transfer UPI token before in-person inspection.</span>`;
  } else {
    el.innerHTML = `<span style="color:var(--err)">Scam Risk Score: CRITICAL (${checked}/5 signals). High likelihood of rental fraud—refuse advance payment.</span>`;
  }
}

async function handleLeaseFileUpload(evt) {
  const file = evt.target.files && evt.target.files[0];
  if (!file) return;
  if (file.name.toLowerCase().endsWith(".txt")) {
    document.getElementById("lease-input").value = await file.text();
    runLeaseLint();
    return;
  }
  if (typeof window.pdfjsLib === "undefined") {
    alert("PDF.js could not load (offline). Please paste the agreement text or upload a .txt file.");
    return;
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const buf = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
  let fullText = "";
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    fullText += tc.items.map((it) => it.str).join(" ") + "\n";
  }
  document.getElementById("lease-input").value = fullText.trim();
  runLeaseLint();
}

function generateNegotiationEmail() {
  const ctx = getContext();
  const box = document.getElementById("lease-email-box");
  if (!LAST_LEASE_FINDINGS.length) {
    box.style.display = "block";
    box.innerHTML = '<div class="muted">Run "Lint Agreement" first to generate a clause-by-clause negotiation email.</div>';
    return;
  }
  const bullets = LAST_LEASE_FINDINGS.map((f, i) => `${i + 1}. [${f.id}] ${f.title}\n   Proposed wording: ${f.counter}`).join("\n\n");
  const email = `Subject: Proposed Revisions to Draft Rental Agreement (${ctx.city}, ${ctx.state})\n\nDear Landlord / Broker,\n\nThank you for sharing the draft rental agreement. Before we proceed to e-stamp and signing, could we align on the following ${LAST_LEASE_FINDINGS.length} standard clarifications?\n\n${bullets}\n\nHappy to finalize immediately once these updates are included.\n\nRegards,\n[Your Name]`;
  box.style.display = "block";
  box.innerHTML = `
    <div class="calc-title">Copy-Ready Negotiation Email</div>
    <textarea rows="8" readonly>${escapeHtml(email)}</textarea>
    <button id="btn-copy-email" class="btn-copy">Copy Email to Clipboard</button>
  `;
  document.getElementById("btn-copy-email").addEventListener("click", () => {
    navigator.clipboard?.writeText(email);
    document.getElementById("btn-copy-email").textContent = "Copied!";
  });
}

async function sha256Hex(str) {
  if (!window.crypto || !window.crypto.subtle) return "unavailable";
  const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

async function saveVaultEntry() {
  const addr = document.getElementById("mi-address").value || "N/A";
  const tenant = document.getElementById("mi-tenant").value || "N/A";
  const date = document.getElementById("mi-date").value || new Date().toISOString().slice(0, 10);
  const meter = document.getElementById("mi-meter").value || "N/A";
  const deposit = document.getElementById("mi-deposit").value || "0";
  const notice = document.getElementById("mi-notice").value || "30";
  const notes = document.getElementById("mi-notes").value || "None";
  const issues = Array.from(document.querySelectorAll(".check-item select")).filter((s) => s.value === "ISSUE").length;

  const ts = new Date().toISOString();
  const raw = JSON.stringify({ ts, addr, tenant, date, meter, deposit, notice, issues, notes });
  const hash = await sha256Hex(raw);
  const entries = JSON.parse(localStorage.getItem("leaselint_vault") || "[]");
  entries.unshift({ ts, addr, deposit, notice, issues, notes, hash });
  localStorage.setItem("leaselint_vault", JSON.stringify(entries.slice(0, 15)));
  renderVault();
}

function renderVault() {
  const el = document.getElementById("vault-log");
  if (!el) return;
  const entries = JSON.parse(localStorage.getItem("leaselint_vault") || "[]");
  if (!entries.length) {
    el.innerHTML = '<div class="muted">No saved vault entries yet. Click "Save SHA-256 Timestamped Entry to Vault" to record local proof.</div>';
    return;
  }
  el.innerHTML = entries.map((e) => `
    <div class="finding OK">
      <div><span class="sev">VAULT</span><strong>${escapeHtml(e.addr)}</strong> • ${escapeHtml(e.ts)}</div>
      <div class="counter-box">Deposit: INR ${escapeHtml(e.deposit)} • Notice: ${escapeHtml(e.notice)}d • Issues: ${e.issues} • SHA-256: <code>${escapeHtml(e.hash)}</code></div>
    </div>
  `).join("");
}

function renderContextSnapshot() {
  if (!DATA) return;
  const ctx = getContext();
  const st = DATA.stateRules.states[ctx.state];
  const bm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === ctx.city.toLowerCase());
  const pg = DATA.pgRents.cities[ctx.city];
  const stamp = calculateStampDuty(ctx.state, 30000, 150000, 11);

  const chips = [];
  if (st) {
    const capTxt = st.deposit_cap_residential_months ? `${st.deposit_cap_residential_months}x statutory cap` : "No statutory cap";
    chips.push(`<span class="snap-chip"><strong>${escapeHtml(ctx.state)}:</strong> ${capTxt}</span>`);
  }
  if (ctx.housingType === "pg" && pg) {
    chips.push(`<span class="snap-chip"><strong>PG Double Sharing:</strong> INR ${pg.double_sharing_inr[0].toLocaleString("en-IN")}–${pg.double_sharing_inr[1].toLocaleString("en-IN")}</span>`);
  } else if (bm) {
    chips.push(`<span class="snap-chip"><strong>${escapeHtml(bm.city)} Norm:</strong> ${escapeHtml(bm.deposit_norm_months)}x deposit</span>`);
    if (bm.rental_yield_pct) chips.push(`<span class="snap-chip"><strong>Yield:</strong> ${bm.rental_yield_pct}% (${escapeHtml(bm.rent_trend_yoy)})</span>`);
  }
  if (stamp) {
    chips.push(`<span class="snap-chip"><strong>11m e-Stamp:</strong> INR ${stamp.duty}</span>`);
  }
  document.getElementById("context-snapshot").innerHTML = chips.join("");
}

function renderStampCalculator() {
  if (!DATA) return;
  const ctx = getContext();
  const rent = Math.max(0, Number(document.getElementById("calc-rent").value || 0));
  const deposit = Math.max(0, Number(document.getElementById("calc-deposit").value || 0));
  const months = Math.max(1, Number(document.getElementById("calc-months").value || 11));
  const stamp = calculateStampDuty(ctx.state, rent, deposit, months);
  const tax = DATA.stampDuty.tax_thresholds;
  const panNeeded = rent > tax.hra_pan_monthly_inr ? "Yes (> INR 8,333/mo)" : "No";
  const tdsNeeded = rent > tax.tds_194ib_monthly_inr ? `2% TDS (INR ${Math.round(rent * 0.02).toLocaleString("en-IN")}/mo)` : "Not required (<= 50k)";

  document.getElementById("calc-output").innerHTML = `
    <div class="metric-card"><div class="metric-label">${escapeHtml(ctx.state)} Stamp Duty (${months}m)</div><div class="metric-value">${stamp ? fmtInr(stamp.duty) : "Enter Rent"}</div></div>
    <div class="metric-card"><div class="metric-label">Registration Required?</div><div class="metric-value">${stamp ? (stamp.regRequired ? "Yes (Compulsory)" : "No (e-Stamp)") : "N/A"}</div></div>
    <div class="metric-card"><div class="metric-label">Landlord PAN (HRA)</div><div class="metric-value" style="font-size:15px;">${panNeeded}</div></div>
    <div class="metric-card"><div class="metric-label">Sec 194-IB TDS</div><div class="metric-value" style="font-size:15px;">${tdsNeeded}</div></div>
  `;
}

function runListingCheck() {
  if (!DATA) return;
  const ctx = getContext();
  const text = document.getElementById("listing-input").value.trim();
  const metricsEl = document.getElementById("listing-metrics");
  const pgEl = document.getElementById("listing-pg-panel");
  const resEl = document.getElementById("listing-results");

  const pg = DATA.pgRents.cities[ctx.city];
  if (ctx.housingType === "pg" && pg) {
    pgEl.innerHTML = `
      <div class="finding INFO">
        <div><span class="sev">PG BENCHMARK</span><strong>${escapeHtml(ctx.city)} PG / Shared Room Fairness Bands</strong></div>
        <p class="muted" style="margin-top:6px;">
          Single: <strong>INR ${pg.single_sharing_inr[0].toLocaleString("en-IN")}–${pg.single_sharing_inr[1].toLocaleString("en-IN")}</strong> •
          Double: <strong>INR ${pg.double_sharing_inr[0].toLocaleString("en-IN")}–${pg.double_sharing_inr[1].toLocaleString("en-IN")}</strong> •
          Triple: <strong>INR ${pg.triple_sharing_inr[0].toLocaleString("en-IN")}–${pg.triple_sharing_inr[1].toLocaleString("en-IN")}</strong> •
          Typical Deposit: <strong>INR ${pg.typical_deposit_inr[0].toLocaleString("en-IN")}–${pg.typical_deposit_inr[1].toLocaleString("en-IN")}</strong>
        </p>
        <div class="counter-box">${escapeHtml(pg.note)}</div>
      </div>
    `;
  } else {
    pgEl.innerHTML = "";
  }

  if (!text) {
    metricsEl.innerHTML = "";
    resEl.innerHTML = '<div class="finding INFO"><span class="sev">INFO</span>Paste a rental listing or Telegram message above to check for scams and deposit fairness.</div>';
    return;
  }

  const m = extractListingMetrics(text);
  metricsEl.innerHTML = `
    <div class="metric-card"><div class="metric-label">Monthly Rent</div><div class="metric-value">${fmtInr(m.rent)}</div></div>
    <div class="metric-card"><div class="metric-label">Security Deposit</div><div class="metric-value">${fmtInr(m.deposit)}</div></div>
    <div class="metric-card"><div class="metric-label">Deposit Multiple</div><div class="metric-value">${m.multiple != null ? m.multiple + "x" : "N/A"}</div></div>
  `;

  const findings = [];
  for (const rule of DATA.scamPatterns.stages) {
    const re = new RegExp(stripInlineFlags(rule.pattern), "i");
    const match = text.match(re);
    if (match) {
      findings.push({
        id: rule.id,
        stage: rule.stage,
        severity: rule.severity,
        title: rule.title,
        why: rule.why,
        citation: rule.citation,
        action: rule.action,
        match: match[0]
      });
    }
  }

  const stRule = DATA.stateRules.states[ctx.state];
  const cityBm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === ctx.city.toLowerCase());
  if (m.multiple != null) {
    const cap = stRule ? stRule.deposit_cap_residential_months : null;
    if (cap != null && m.multiple > cap) {
      findings.push({
        id: "SC005",
        stage: "agreement",
        severity: "ERROR",
        title: `Deposit (${m.multiple}x) Exceeds ${ctx.state} Cap (${cap}x)`,
        why: stRule.deposit_cap_note,
        citation: stRule.source_url,
        action: `Negotiate down to <= ${cap} months or cite ${ctx.state} tenancy rules.`,
        match: `${fmtInr(m.deposit)} / ${fmtInr(m.rent)}`
      });
    } else if (m.multiple > 6) {
      const norm = cityBm ? cityBm.deposit_norm_months : "2-6";
      findings.push({
        id: "SC005",
        stage: "agreement",
        severity: "WARN",
        title: `High Deposit Multiple (${m.multiple}x)`,
        why: `Market norm in ${ctx.city} is ${norm} months; Model Tenancy Act (2021) recommends 2 months.`,
        citation: DATA.stateRules.model_tenancy_act_2021.source_url,
        action: "Negotiate deposit before paying any token advance.",
        match: `${fmtInr(m.deposit)} / ${fmtInr(m.rent)}`
      });
    }
  }

  if (!findings.length) {
    resEl.innerHTML = '<div class="finding OK"><span class="sev">OK</span><strong>No obvious scam or extreme deposit flags detected.</strong> Always inspect the property in person before paying any token.</div>';
    return;
  }
  resEl.innerHTML = findings.map((f) => `
    <div class="finding ${f.severity}">
      <div><span class="sev">${f.severity}</span><span class="sev">${escapeHtml(f.stage || "check")}</span><strong>${escapeHtml(f.id)}: ${escapeHtml(f.title)}</strong></div>
      <p class="muted" style="margin-top:6px;">${escapeHtml(f.why)}</p>
      <div class="counter-box">
        <strong>Action:</strong> ${escapeHtml(f.action)}<br/>
        <strong>Citation:</strong> ${escapeHtml(f.citation)}
        ${f.match ? `<br/><strong>Matched:</strong> <code>${escapeHtml(f.match)}</code>` : ""}
      </div>
    </div>
  `).join("");
}

function runLeaseLint() {
  if (!DATA) return;
  const ctx = getContext();
  const text = document.getElementById("lease-input").value.trim();
  const months = Math.max(1, Number(document.getElementById("calc-months").value || 11));
  const sumEl = document.getElementById("lease-summary");
  const resEl = document.getElementById("lease-results");
  const escEl = document.getElementById("lease-escalations");
  if (!text) {
    sumEl.innerHTML = "";
    escEl.innerHTML = "";
    resEl.innerHTML = '<div class="finding INFO"><span class="sev">INFO</span>Paste rental agreement text above to lint it.</div>';
    return;
  }

  const m = extractListingMetrics(text);
  if (m.rent) document.getElementById("calc-rent").value = m.rent;
  if (m.deposit) document.getElementById("calc-deposit").value = m.deposit;
  renderStampCalculator();

  const tax = DATA.stampDuty.tax_thresholds;
  const findings = [];

  for (const rule of DATA.lintRules.lease_rules) {
    if (rule.id === "LL008" && m.rent != null && m.rent <= tax.hra_pan_monthly_inr) continue;
    const re = new RegExp(stripInlineFlags(rule.pattern), "i");
    const match = text.match(re);
    const triggered = rule.invert ? !match : Boolean(match);
    if (triggered) {
      findings.push({
        id: rule.id,
        severity: rule.severity,
        title: rule.title,
        why: rule.why,
        counter: rule.counter_clause
      });
    }
  }

  if (m.rent != null && m.rent > tax.tds_194ib_monthly_inr) {
    findings.push({
      id: "LL010",
      severity: "WARN",
      title: `Section 194-IB: Deduct ${tax.tds_194ib_rate_pct}% TDS on Rent`,
      why: `Monthly rent ${fmtInr(m.rent)} exceeds INR 50,000/mo. ${tax.tds_effective_note}`,
      counter: "Include Landlord PAN and note that 2% TDS under Section 194-IB will be deducted via Form 26QC."
    });
  }

  const stRule = DATA.stateRules.states[ctx.state];
  const cityBm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === ctx.city.toLowerCase());
  if (m.multiple != null && stRule) {
    const cap = stRule.deposit_cap_residential_months;
    if (cap != null && m.multiple > cap) {
      findings.push({
        id: "LL014",
        severity: "ERROR",
        title: `Deposit (${m.multiple}x) Exceeds ${ctx.state} Statutory Cap (${cap}x)`,
        why: stRule.deposit_cap_note,
        counter: `Cap residential security deposit at ${cap} months' rent per ${ctx.state} tenancy law.`
      });
    } else if (cityBm && m.multiple > cityBm.deposit_norm_mid * 1.5) {
      findings.push({
        id: "LL014",
        severity: "WARN",
        title: `Deposit (${m.multiple}x) Above ${cityBm.city} Norm (${cityBm.deposit_norm_months}x)`,
        why: `Market norm is ${cityBm.deposit_norm_months} months; Model Tenancy Act recommends 2 months.`,
        counter: `Negotiate deposit closer to ${cityBm.deposit_norm_mid} months or lower.`
      });
    }
  }

  const errors = findings.filter((f) => f.severity === "ERROR").length;
  const warns = findings.filter((f) => f.severity === "WARN").length;
  LAST_LEASE_FINDINGS = findings;
  sumEl.innerHTML = `
    <div class="metric-card"><div class="metric-label">Critical Clauses</div><div class="metric-value" style="color:var(--err)">${errors}</div></div>
    <div class="metric-card"><div class="metric-label">Warnings</div><div class="metric-value" style="color:var(--warn)">${warns}</div></div>
    <div class="metric-card"><div class="metric-label">Total Findings</div><div class="metric-value">${findings.length}</div></div>
  `;

  if (!findings.length) {
    resEl.innerHTML = '<div class="finding OK"><span class="sev">OK</span><strong>Zero red-flag clauses detected.</strong></div>';
  } else {
    resEl.innerHTML = findings.map((f, idx) => `
      <div class="finding ${f.severity}">
        <div><span class="sev">${f.severity}</span><strong>${escapeHtml(f.id)}: ${escapeHtml(f.title)}</strong></div>
        <p class="muted" style="margin-top:6px;">${escapeHtml(f.why)}</p>
        <div class="counter-box">
          <strong>Suggested Counter-Clause:</strong> ${escapeHtml(f.counter)}
          <br/><button class="btn-copy" data-copy-idx="${idx}">Copy Counter-Clause</button>
        </div>
      </div>
    `).join("");

    resEl.querySelectorAll(".btn-copy").forEach((btn) => {
      btn.addEventListener("click", () => {
        const f = findings[Number(btn.dataset.copyIdx)];
        navigator.clipboard?.writeText(f.counter);
        btn.textContent = "Copied!";
        setTimeout(() => (btn.textContent = "Copy Counter-Clause"), 1500);
      });
    });
  }

  const ids = new Set(findings.map((f) => f.id));
  const escList = [];
  if (ids.has("LL001") || ids.has("LL003") || ids.has("LL004")) {
    escList.push(DATA.escalationPaths.paths.find((p) => p.trigger === "deposit_withheld"));
  }
  if (ids.has("LL013")) {
    escList.push(DATA.escalationPaths.paths.find((p) => p.trigger === "essential_services_cutoff"));
  }
  escEl.innerHTML = escList.filter(Boolean).map((p) => `
    <div class="finding INFO">
      <div><span class="sev">NEXT STEPS</span><strong>${escapeHtml(p.title)}</strong></div>
      <p class="muted" style="margin-top:6px;"><strong>Authority:</strong> ${escapeHtml(p.authority)} | <strong>Fee:</strong> ${escapeHtml(p.fee)} | <strong>Timeline:</strong> ${escapeHtml(p.timeline)}</p>
      <div class="counter-box">${p.steps.map((s) => "• " + escapeHtml(s)).join("<br/>")}<br/><a href="${escapeHtml(p.source_url)}" target="_blank" rel="noopener" style="color:var(--ok);">Official Portal &rarr;</a></div>
    </div>
  `).join("");
}

function pdfEscape(str) {
  return String(str).replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildSimplePdf(lines) {
  const streamLines = ["BT", "/F1 14 Tf", "40 790 Td", `(${pdfEscape(lines[0])}) Tj`, "/F1 10 Tf", "0 -22 Td"];
  for (let i = 1; i < lines.length; i++) streamLines.push(`(${pdfEscape(lines[i])}) Tj`, "0 -15 Td");
  streamLines.push("ET");
  const stream = streamLines.join("\n");
  const objs = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(pdf.length);
    pdf += obj + "\n";
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function exportMoveInPdf() {
  const addr = document.getElementById("mi-address").value || "N/A";
  const tenant = document.getElementById("mi-tenant").value || "N/A";
  const date = document.getElementById("mi-date").value || new Date().toISOString().slice(0, 10);
  const meter = document.getElementById("mi-meter").value || "N/A";
  const notes = document.getElementById("mi-notes").value || "None";

  const lines = [
    "leaselint - Move-In Condition Evidence Report",
    `Generated: ${new Date().toISOString()}`,
    `Property: ${addr.slice(0, 82)}`,
    `Tenant: ${tenant.slice(0, 82)}  |  Move-In Date: ${date}`,
    `Electricity Meter: ${meter.slice(0, 70)}`,
    "--------------------------------------------------------------------------------"
  ];
  document.querySelectorAll(".check-item").forEach((row, idx) => {
    lines.push(`${String(idx + 1).padStart(2, "0")}. [${row.querySelector("select").value}] ${row.querySelector("span").textContent.slice(0, 68)}`);
  });
  lines.push("--------------------------------------------------------------------------------");
  lines.push(`Defects / Notes: ${notes.slice(0, 85)}`);

  const url = URL.createObjectURL(buildSimplePdf(lines));
  const a = document.createElement("a");
  a.href = url;
  a.download = "leaselint-move-in-evidence.pdf";
  a.click();
  URL.revokeObjectURL(url);
}

function updateChecklistCounter() {
  const issues = Array.from(document.querySelectorAll(".check-item select")).filter((s) => s.value === "ISSUE").length;
  const el = document.getElementById("checklist-counter");
  el.textContent = `${issues} Issue${issues === 1 ? "" : "s"} Flagged`;
  el.style.color = issues > 0 ? "var(--warn)" : "var(--ok)";
}

function renderChecklist() {
  document.getElementById("checklist-grid").innerHTML = CHECKLIST_ITEMS.map((item) => `
    <div class="check-item">
      <span>${escapeHtml(item)}</span>
      <select><option value="OK">OK</option><option value="ISSUE">ISSUE</option><option value="N/A">N/A</option></select>
    </div>
  `).join("");
  document.querySelectorAll(".check-item select").forEach((s) => s.addEventListener("change", updateChecklistCounter));
  document.getElementById("mi-date").value = new Date().toISOString().slice(0, 10);
  updateChecklistCounter();
}

function renderCities() {
  document.getElementById("mta-note").textContent =
    `Model Tenancy Act (2021): ${DATA.stateRules.model_tenancy_act_2021.residential_deposit_cap_months}-month residential deposit cap; adoption varies by state.`;
  document.getElementById("cities-grid").innerHTML = DATA.cityBenchmarks.cities.map((c) => {
    const st = DATA.stateRules.states[c.state];
    const pg = DATA.pgRents.cities[c.city];
    return `
      <div class="city-card">
        <h3>${escapeHtml(c.city)} (${escapeHtml(c.state)})</h3>
        <div class="muted">Market Deposit: <strong>${escapeHtml(c.deposit_norm_months)} months</strong>${c.rental_yield_pct ? ` • Yield: <strong>${c.rental_yield_pct}%</strong>` : ""}</div>
        <div class="muted">Rent Trend: ${escapeHtml(c.rent_trend_yoy)}</div>
        ${pg ? `<div class="muted">PG Double Sharing: <strong>INR ${pg.double_sharing_inr[0].toLocaleString("en-IN")}–${pg.double_sharing_inr[1].toLocaleString("en-IN")}</strong></div>` : ""}
        ${st ? `<p class="muted" style="margin-top:6px;"><strong>Law:</strong> ${escapeHtml(st.deposit_cap_note)}</p>` : ""}
        <ul>${c.local_risks.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
        <a href="${escapeHtml(c.rera_portal)}" target="_blank" rel="noopener">State RERA Portal &rarr;</a>
      </div>
    `;
  }).join("");

  document.getElementById("escalation-grid").innerHTML = DATA.escalationPaths.paths.map((p) => `
    <div class="city-card">
      <h3>${escapeHtml(p.title)}</h3>
      <div class="muted"><strong>Authority:</strong> ${escapeHtml(p.authority)}</div>
      <div class="muted"><strong>Fee:</strong> ${escapeHtml(p.fee)} • <strong>Timeline:</strong> ${escapeHtml(p.timeline)}</div>
      <ul>${p.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>
      <a href="${escapeHtml(p.source_url)}" target="_blank" rel="noopener">Official Portal &rarr;</a>
    </div>
  `).join("");
}

const CITY_CENTERS = {
  "All India": [21.15, 79.09, 5],
  Bengaluru: [12.955, 77.67, 12],
  Mumbai: [19.12, 72.87, 12],
  Delhi: [28.58, 77.28, 11],
  Pune: [18.57, 73.84, 12],
  Hyderabad: [17.45, 78.36, 12],
  Chennai: [12.94, 80.22, 12]
};

let MAP_INSTANCE = null;

function selectPinOnMap(pin) {
  const st = DATA.stateRules.states[pin.state];
  const bm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === pin.city.toLowerCase());
  const pg = DATA.pgRents.cities[pin.city];
  const stamp = calculateStampDuty(pin.state, pin.typical_2bhk_inr[0], pin.typical_2bhk_inr[0] * 4, 11);
  const riskColor = pin.risk_level === "high" ? "var(--err)" : pin.risk_level === "moderate" ? "var(--warn)" : "var(--ok)";

  const card = document.getElementById("map-detail-card");
  card.innerHTML = `
    <h3>${escapeHtml(pin.locality)} — ${escapeHtml(pin.city)} (${escapeHtml(pin.state)})</h3>
    <div style="margin-bottom:8px;"><span class="sev" style="color:${riskColor}">${escapeHtml(pin.risk_level.toUpperCase())} RISK</span></div>
    <p class="muted">${escapeHtml(pin.risk_summary)}</p>
    <ul>
      <li><strong>2BHK Rent Band:</strong> INR ${pin.typical_2bhk_inr[0].toLocaleString("en-IN")}–${pin.typical_2bhk_inr[1].toLocaleString("en-IN")}/mo</li>
      ${pg ? `<li><strong>PG Double Sharing:</strong> INR ${pg.double_sharing_inr[0].toLocaleString("en-IN")}–${pg.double_sharing_inr[1].toLocaleString("en-IN")}/mo</li>` : ""}
      ${bm ? `<li><strong>Market Deposit Norm:</strong> ${escapeHtml(bm.deposit_norm_months)} months</li>` : ""}
      ${st ? `<li><strong>Statutory Cap:</strong> ${st.deposit_cap_residential_months ? st.deposit_cap_residential_months + "x (MTA/State)" : "No statutory cap"}</li>` : ""}
      ${stamp ? `<li><strong>11m e-Stamp:</strong> INR ${stamp.duty}</li>` : ""}
      <li><strong>Water:</strong> ${escapeHtml(pin.water_note)}</li>
      <li><strong>Power / Terms:</strong> ${escapeHtml(pin.power_note)}</li>
    </ul>
    <div class="actions" style="margin-bottom:8px;">
      <button id="btn-map-audit-here" class="btn-primary">Audit a Listing Here &rarr;</button>
    </div>
    ${st ? `<a href="${escapeHtml(st.rera_portal)}" target="_blank" rel="noopener">Official ${escapeHtml(pin.state)} RERA Portal &rarr;</a>` : ""}
  `;

  document.getElementById("btn-map-audit-here").addEventListener("click", () => {
    const idx = CITY_STATE_OPTIONS.findIndex((o) => o.state === pin.state && o.city === pin.city);
    if (idx >= 0) document.getElementById("global-city-select").value = String(idx);
    renderContextSnapshot();
    renderStampCalculator();
    document.querySelector('.tab[data-tab="listing"]').click();
  });
}

function renderLocalityChips(cityFilter) {
  const chipsEl = document.getElementById("map-locality-chips");
  if (!chipsEl || !DATA || !DATA.localityPins) return;
  const list =
    cityFilter === "All India"
      ? DATA.localityPins.pins
      : DATA.localityPins.pins.filter((p) => p.city === cityFilter);
  chipsEl.innerHTML = list
    .map(
      (p) =>
        `<button class="snap-chip" style="cursor:pointer;" data-chip-loc="${escapeHtml(p.locality)}">${escapeHtml(p.locality)} <span class="muted">(INR ${Math.round(p.typical_2bhk_inr[0] / 1000)}k–${Math.round(p.typical_2bhk_inr[1] / 1000)}k)</span></button>`
    )
    .join("");
  chipsEl.querySelectorAll("[data-chip-loc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pin = DATA.localityPins.pins.find((p) => p.locality === btn.dataset.chipLoc);
      if (!pin) return;
      if (MAP_INSTANCE) MAP_INSTANCE.setView([pin.lat, pin.lng], 13);
      selectPinOnMap(pin);
    });
  });
}

function renderLocalityMap() {
  if (!DATA || !DATA.localityPins) return;
  const zoomBar = document.getElementById("map-zoom-bar");
  zoomBar.innerHTML = Object.keys(CITY_CENTERS)
    .map((k) => `<button class="btn-secondary" data-zoom-city="${escapeHtml(k)}">${escapeHtml(k)}</button>`)
    .join("");

  const mapEl = document.getElementById("locality-map");
  if (typeof window.L === "undefined") {
    mapEl.innerHTML = `<div style="padding:16px; overflow:auto; height:100%;"><strong>Offline Fallback (Map tiles unavailable):</strong><ul>${DATA.localityPins.pins.map((p) => `<li><a href="#" data-pin-loc="${escapeHtml(p.locality)}" style="color:var(--accent)">${escapeHtml(p.locality)} (${escapeHtml(p.city)})</a> — ${escapeHtml(p.risk_summary)}</li>`).join("")}</ul></div>`;
    mapEl.querySelectorAll("[data-pin-loc]").forEach((a, i) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        selectPinOnMap(DATA.localityPins.pins[i]);
      });
    });
    selectPinOnMap(DATA.localityPins.pins[0]);
    return;
  }

  MAP_INSTANCE = L.map("locality-map").setView(CITY_CENTERS["All India"].slice(0, 2), CITY_CENTERS["All India"][2]);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(MAP_INSTANCE);

  const colorMap = { high: "#f87171", moderate: "#fbbf24", low: "#34d399" };
  DATA.localityPins.pins.forEach((pin) => {
    const marker = L.circleMarker([pin.lat, pin.lng], {
      radius: 9,
      color: colorMap[pin.risk_level] || "#38bdf8",
      fillColor: colorMap[pin.risk_level] || "#38bdf8",
      fillOpacity: 0.75,
      weight: 2
    }).addTo(MAP_INSTANCE);
    marker.bindTooltip(`${pin.locality} (${pin.city})`);
    marker.on("click", () => selectPinOnMap(pin));
  });

  zoomBar.querySelectorAll("[data-zoom-city]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const city = btn.dataset.zoomCity;
      const c = CITY_CENTERS[city];
      if (c && MAP_INSTANCE) MAP_INSTANCE.setView([c[0], c[1]], c[2]);
      renderLocalityChips(city);
      const firstPin = DATA.localityPins.pins.find((p) => p.city === city);
      if (firstPin) selectPinOnMap(firstPin);
    });
  });

  renderLocalityChips("All India");
  selectPinOnMap(DATA.localityPins.pins[0]);
}

async function init() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "map" && MAP_INSTANCE) {
        setTimeout(() => MAP_INSTANCE.invalidateSize(), 60);
      }
    });
  });

  const optsHtml = CITY_STATE_OPTIONS.map((o, i) => `<option value="${i}">${escapeHtml(o.label)}</option>`).join("");
  document.getElementById("global-city-select").innerHTML = optsHtml;
  renderChecklist();
  renderScamChecklist();
  renderVault();

  const [lintRules, stateRules, stampDuty, cityBenchmarks, pgRents, scamPatterns, escalationPaths, localityPins] = await Promise.all([
    fetch("data/lint_rules.json?v=6").then((r) => r.json()),
    fetch("data/state_rules.json?v=6").then((r) => r.json()),
    fetch("data/stamp_duty.json?v=6").then((r) => r.json()),
    fetch("data/city_benchmarks.json?v=6").then((r) => r.json()),
    fetch("data/pg_rents.json?v=6").then((r) => r.json()),
    fetch("data/scam_patterns.json?v=6").then((r) => r.json()),
    fetch("data/escalation_paths.json?v=6").then((r) => r.json()),
    fetch("data/locality_pins.json?v=6").then((r) => r.json())
  ]);
  DATA = { lintRules, stateRules, stampDuty, cityBenchmarks, pgRents, scamPatterns, escalationPaths, localityPins };

  if (lintRules.last_reviewed) {
    document.getElementById("rules-reviewed").textContent = "Rules reviewed: " + lintRules.last_reviewed;
    document.getElementById("top-reviewed").textContent = "v6 • " + lintRules.last_reviewed;
  }
  if (cityBenchmarks.last_updated) {
    document.getElementById("city-reviewed").textContent = "Benchmarks & statutes last updated: " + cityBenchmarks.last_updated;
  }

  renderContextSnapshot();
  renderDueDiligence();
  renderStampCalculator();
  renderCities();
  renderLocalityMap();

  const onContextChange = () => {
    renderContextSnapshot();
    renderDueDiligence();
    renderStampCalculator();
    runListingCheck();
    if (document.getElementById("lease-input").value.trim()) runLeaseLint();
  };
  document.getElementById("global-city-select").addEventListener("change", onContextChange);
  document.getElementById("global-type-select").addEventListener("change", onContextChange);
  ["dd-landlord", "dd-address"].forEach((id) =>
    document.getElementById(id).addEventListener("input", renderDueDiligence)
  );
  ["calc-rent", "calc-deposit", "calc-months"].forEach((id) =>
    document.getElementById(id).addEventListener("input", renderStampCalculator)
  );

  document.getElementById("lease-file").addEventListener("change", handleLeaseFileUpload);
  document.getElementById("btn-gen-email").addEventListener("click", generateNegotiationEmail);
  document.getElementById("btn-save-vault").addEventListener("click", saveVaultEntry);
  document.getElementById("btn-run-listing").addEventListener("click", runListingCheck);
  document.getElementById("btn-run-lease").addEventListener("click", runLeaseLint);
  document.getElementById("btn-export-pdf").addEventListener("click", exportMoveInPdf);

  document.getElementById("btn-sample-listing").addEventListener("click", () => {
    document.getElementById("listing-input").value =
      "2BHK Semi-Furnished Indiranagar! Rent: 26k, Deposit: 2.6L. Zero brokerage (15 days service charge applies). Owner is army officer posted abroad, urgent transfer. Pay Rs 2000 refundable gate-pass visiting fee before viewing.";
    runListingCheck();
  });

  document.getElementById("btn-sample-lease").addEventListener("click", () => {
    document.getElementById("lease-input").value =
      "Monthly Rent: INR 55,000\nSecurity Deposit: INR 3,30,000\n" +
      "1. Customary repainting charge of 1 month shall be deducted from the security deposit.\n" +
      "2. Lock-in period of 6 months: tenant must pay remaining months if vacating, while landlord may terminate on 1 month notice.\n" +
      "3. Annual rent shall be increased by 15% on renewal.\n" +
      "4. Landlord may enter and inspect the flat at any time without prior notice.";
    runLeaseLint();
  });
}

init();
