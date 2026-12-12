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
  { label: "Noida / Lucknow (Uttar Pradesh)", city: "Noida", state: "Uttar Pradesh" },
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

function getSelectedLocation(selectId) {
  const idx = Number(document.getElementById(selectId).value || 0);
  return CITY_STATE_OPTIONS[idx] || CITY_STATE_OPTIONS[0];
}

function runListingCheck() {
  if (!DATA) return;
  const text = document.getElementById("listing-input").value.trim();
  const loc = getSelectedLocation("listing-city-select");
  const metricsEl = document.getElementById("listing-metrics");
  const resEl = document.getElementById("listing-results");
  if (!text) {
    metricsEl.innerHTML = "";
    resEl.innerHTML = '<div class="finding INFO"><span class="sev">INFO</span>Paste a rental post above to analyze it.</div>';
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

  const stRule = DATA.stateRules.states[loc.state];
  const cityBm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === loc.city.toLowerCase());
  if (m.multiple != null) {
    const cap = stRule ? stRule.deposit_cap_residential_months : null;
    if (cap != null && m.multiple > cap) {
      findings.push({
        id: "SC005",
        stage: "agreement",
        severity: "ERROR",
        title: `Deposit (${m.multiple}x) Exceeds ${loc.state} Cap (${cap}x)`,
        why: stRule.deposit_cap_note,
        citation: stRule.source_url,
        action: `Negotiate down to <= ${cap} months or cite ${loc.state} tenancy rules.`,
        match: `${fmtInr(m.deposit)} / ${fmtInr(m.rent)}`
      });
    } else if (m.multiple > 6) {
      const norm = cityBm ? cityBm.deposit_norm_months : "2-6";
      findings.push({
        id: "SC005",
        stage: "agreement",
        severity: "WARN",
        title: `High Deposit Multiple (${m.multiple}x)`,
        why: `Market norm in ${loc.city} is ${norm} months; Model Tenancy Act (2021) recommends 2 months.`,
        citation: DATA.stateRules.model_tenancy_act_2021.source_url,
        action: "Negotiate deposit before paying any token advance.",
        match: `${fmtInr(m.deposit)} / ${fmtInr(m.rent)}`
      });
    }
  }

  if (!findings.length) {
    resEl.innerHTML = '<div class="finding OK"><span class="sev">OK</span><strong>No obvious scam or extreme deposit flags detected.</strong> Always inspect the flat in person before paying any token.</div>';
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
  const text = document.getElementById("lease-input").value.trim();
  const loc = getSelectedLocation("lease-city-select");
  const months = Math.max(1, Number(document.getElementById("lease-months").value || 11));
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

  const stRule = DATA.stateRules.states[loc.state];
  const cityBm = DATA.cityBenchmarks.cities.find((c) => c.city.toLowerCase() === loc.city.toLowerCase());
  if (m.multiple != null && stRule) {
    const cap = stRule.deposit_cap_residential_months;
    if (cap != null && m.multiple > cap) {
      findings.push({
        id: "LL014",
        severity: "ERROR",
        title: `Deposit (${m.multiple}x) Exceeds ${loc.state} Statutory Cap (${cap}x)`,
        why: stRule.deposit_cap_note,
        counter: `Cap residential security deposit at ${cap} months' rent per ${loc.state} tenancy law.`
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

  const stamp = calculateStampDuty(loc.state, m.rent, m.deposit, months);
  const errors = findings.filter((f) => f.severity === "ERROR").length;
  const warns = findings.filter((f) => f.severity === "WARN").length;
  sumEl.innerHTML = `
    <div class="metric-card"><div class="metric-label">Critical Clauses</div><div class="metric-value" style="color:var(--err)">${errors}</div></div>
    <div class="metric-card"><div class="metric-label">Warnings</div><div class="metric-value" style="color:var(--warn)">${warns}</div></div>
    <div class="metric-card"><div class="metric-label">${escapeHtml(loc.state)} Stamp Duty (${months}m)</div><div class="metric-value">${stamp ? fmtInr(stamp.duty) : "Enter Rent"}</div></div>
    <div class="metric-card"><div class="metric-label">Registration Required?</div><div class="metric-value">${stamp ? (stamp.regRequired ? "Yes" : "No (e-Stamp)") : "N/A"}</div></div>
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

function renderChecklist() {
  document.getElementById("checklist-grid").innerHTML = CHECKLIST_ITEMS.map((item) => `
    <div class="check-item">
      <span>${escapeHtml(item)}</span>
      <select><option value="OK">OK</option><option value="ISSUE">ISSUE</option><option value="N/A">N/A</option></select>
    </div>
  `).join("");
  document.getElementById("mi-date").value = new Date().toISOString().slice(0, 10);
}

function renderCities() {
  document.getElementById("mta-note").textContent =
    `Model Tenancy Act (2021): ${DATA.stateRules.model_tenancy_act_2021.residential_deposit_cap_months}-month residential deposit cap; adoption varies by state.`;
  document.getElementById("cities-grid").innerHTML = DATA.cityBenchmarks.cities.map((c) => {
    const st = DATA.stateRules.states[c.state];
    return `
      <div class="city-card">
        <h3>${escapeHtml(c.city)} (${escapeHtml(c.state)})</h3>
        <div class="muted">Market Deposit: <strong>${escapeHtml(c.deposit_norm_months)} months</strong>${c.rental_yield_pct ? ` • Yield: <strong>${c.rental_yield_pct}%</strong>` : ""}</div>
        <div class="muted">Rent Trend: ${escapeHtml(c.rent_trend_yoy)}</div>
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

async function init() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
    });
  });

  const optsHtml = CITY_STATE_OPTIONS.map((o, i) => `<option value="${i}">${escapeHtml(o.label)}</option>`).join("");
  document.getElementById("listing-city-select").innerHTML = optsHtml;
  document.getElementById("lease-city-select").innerHTML = optsHtml;
  renderChecklist();

  const [lintRules, stateRules, stampDuty, cityBenchmarks, scamPatterns, escalationPaths] = await Promise.all([
    fetch("data/lint_rules.json").then((r) => r.json()),
    fetch("data/state_rules.json").then((r) => r.json()),
    fetch("data/stamp_duty.json").then((r) => r.json()),
    fetch("data/city_benchmarks.json").then((r) => r.json()),
    fetch("data/scam_patterns.json").then((r) => r.json()),
    fetch("data/escalation_paths.json").then((r) => r.json())
  ]);
  DATA = { lintRules, stateRules, stampDuty, cityBenchmarks, scamPatterns, escalationPaths };

  const revEl = document.getElementById("rules-reviewed");
  if (revEl && lintRules.last_reviewed) revEl.textContent = "Rules reviewed: " + lintRules.last_reviewed;
  const cityRevEl = document.getElementById("city-reviewed");
  if (cityRevEl && cityBenchmarks.last_updated) cityRevEl.textContent = "Benchmarks & statutes last updated: " + cityBenchmarks.last_updated;
  renderCities();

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
