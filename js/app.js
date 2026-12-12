let LINT_RULES = null;
let CITY_RULES = null;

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

function runListingCheck() {
  if (!LINT_RULES) return;
  const text = document.getElementById("listing-input").value.trim();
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
  for (const rule of LINT_RULES.scam_rules) {
    const re = new RegExp(stripInlineFlags(rule.pattern), "i");
    const match = text.match(re);
    if (match) {
      findings.push({ id: rule.id, severity: rule.severity, title: rule.title, why: rule.why, match: match[0] });
    }
  }
  if (m.multiple != null && m.multiple > 6) {
    findings.push({
      id: "SC004",
      severity: "WARN",
      title: `High Deposit-to-Rent Multiple (${m.multiple}x)`,
      why: "Deposit exceeds 6x monthly rent (Model Tenancy Act recommends 2x).",
      match: `${fmtInr(m.deposit)} / ${fmtInr(m.rent)}`
    });
  }

  if (!findings.length) {
    resEl.innerHTML = '<div class="finding OK"><span class="sev">OK</span><strong>No obvious scam or extreme deposit flags detected.</strong> Always inspect the flat in person before paying any token.</div>';
    return;
  }
  resEl.innerHTML = findings.map((f) => `
    <div class="finding ${f.severity}">
      <div><span class="sev">${f.severity}</span><strong>${escapeHtml(f.id)}: ${escapeHtml(f.title)}</strong></div>
      <p class="muted" style="margin-top:6px;">${escapeHtml(f.why)}</p>
      ${f.match ? `<div class="counter-box">Matched: <code>${escapeHtml(f.match)}</code></div>` : ""}
    </div>
  `).join("");
}

function runLeaseLint() {
  if (!LINT_RULES) return;
  const text = document.getElementById("lease-input").value.trim();
  const sumEl = document.getElementById("lease-summary");
  const resEl = document.getElementById("lease-results");
  if (!text) {
    sumEl.innerHTML = "";
    resEl.innerHTML = '<div class="finding INFO"><span class="sev">INFO</span>Paste rental agreement text above to lint it.</div>';
    return;
  }

  const findings = [];
  for (const rule of LINT_RULES.lease_rules) {
    const re = new RegExp(stripInlineFlags(rule.pattern), "i");
    const match = text.match(re);
    const triggered = rule.invert ? !match : Boolean(match);
    if (triggered) {
      findings.push({
        id: rule.id,
        severity: rule.severity,
        title: rule.title,
        why: rule.why,
        counter: rule.counter_clause,
        match: match ? match[0] : null
      });
    }
  }

  const errors = findings.filter((f) => f.severity === "ERROR").length;
  const warns = findings.filter((f) => f.severity === "WARN").length;
  sumEl.innerHTML = `
    <div class="metric-card"><div class="metric-label">Critical Clauses</div><div class="metric-value" style="color:var(--err)">${errors}</div></div>
    <div class="metric-card"><div class="metric-label">Warnings</div><div class="metric-value" style="color:var(--warn)">${warns}</div></div>
    <div class="metric-card"><div class="metric-label">Total Findings</div><div class="metric-value">${findings.length}</div></div>
  `;

  if (!findings.length) {
    resEl.innerHTML = '<div class="finding OK"><span class="sev">OK</span><strong>Zero red-flag clauses detected.</strong></div>';
    return;
  }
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

function pdfEscape(str) {
  return String(str).replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildSimplePdf(lines) {
  const streamLines = ["BT", "/F1 14 Tf", "40 790 Td", `(${pdfEscape(lines[0])}) Tj`, "/F1 10 Tf", "0 -22 Td"];
  for (let i = 1; i < lines.length; i++) {
    streamLines.push(`(${pdfEscape(lines[i])}) Tj`, "0 -15 Td");
  }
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
  for (let i = 1; i <= objs.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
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
    const label = row.querySelector("span").textContent;
    const status = row.querySelector("select").value;
    lines.push(`${String(idx + 1).padStart(2, "0")}. [${status}] ${label.slice(0, 68)}`);
  });
  lines.push("--------------------------------------------------------------------------------");
  lines.push(`Defects / Notes: ${notes.slice(0, 85)}`);

  const blob = buildSimplePdf(lines);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "leaselint-move-in-evidence.pdf";
  a.click();
  URL.revokeObjectURL(url);
}

function renderChecklist() {
  const grid = document.getElementById("checklist-grid");
  grid.innerHTML = CHECKLIST_ITEMS.map((item) => `
    <div class="check-item">
      <span>${escapeHtml(item)}</span>
      <select>
        <option value="OK">OK</option>
        <option value="ISSUE">ISSUE</option>
        <option value="N/A">N/A</option>
      </select>
    </div>
  `).join("");
  document.getElementById("mi-date").value = new Date().toISOString().slice(0, 10);
}

function renderCities() {
  if (!CITY_RULES) return;
  document.getElementById("mta-note").textContent = CITY_RULES.model_tenancy_act_2021.note;
  document.getElementById("cities-grid").innerHTML = CITY_RULES.cities.map((c) => `
    <div class="city-card">
      <h3>${escapeHtml(c.city)} (${escapeHtml(c.state)})</h3>
      <div class="muted">Typical Deposit: <strong>${escapeHtml(c.typical_deposit_months)} months</strong> (Red flag &gt; ${c.red_flag_deposit_months}x)</div>
      <p class="muted" style="margin-top:6px;">${escapeHtml(c.stamp_duty_note)}</p>
      <ul>${c.local_risks.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
      <a href="${escapeHtml(c.rera_portal)}" target="_blank" rel="noopener">Official State RERA Portal &rarr;</a>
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

  renderChecklist();

  const [rulesRes, citiesRes] = await Promise.all([
    fetch("data/lint_rules.json"),
    fetch("data/city_rules.json")
  ]);
  LINT_RULES = await rulesRes.json();
  CITY_RULES = await citiesRes.json();
  const revEl = document.getElementById("rules-reviewed");
  if (revEl && LINT_RULES.last_reviewed) revEl.textContent = "Rules reviewed: " + LINT_RULES.last_reviewed;
  const cityRevEl = document.getElementById("city-reviewed");
  if (cityRevEl && CITY_RULES.last_reviewed) cityRevEl.textContent = "City benchmarks last reviewed: " + CITY_RULES.last_reviewed + " (report stale data via GitHub Issues)";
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
      "1. Painting and deep-cleaning charges of 1 month shall be deducted from the security deposit.\n" +
      "2. Lock-in period of 6 months: tenant must pay remaining months if vacating, while landlord may terminate on 1 month notice.\n" +
      "3. Annual rent shall be increased by 15% on renewal.\n" +
      "4. Landlord may enter and inspect the flat at any time without prior notice.";
    runLeaseLint();
  });
}

init();
