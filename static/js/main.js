const PALETTE = [
  '#63b3ed','#68d391','#f6e05e','#f6ad55',
  '#fc8181','#b794f4','#4fd1c5','#f687b3',
  '#76e4f7','#9ae6b4','#fbd38d','#feb2b2',
];

let charts = [];

function destroyCharts() {
  charts.forEach(c => c.destroy());
  charts = [];
}

// ── Drag & Drop ───────────────────────────────────────────────────────────────
const uploadCard = document.getElementById('uploadCard');
uploadCard.addEventListener('dragover', e => { e.preventDefault(); uploadCard.classList.add('dragover'); });
uploadCard.addEventListener('dragleave', () => uploadCard.classList.remove('dragover'));
uploadCard.addEventListener('drop', e => {
  e.preventDefault();
  uploadCard.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});
uploadCard.addEventListener('click', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON' || e.target.tagName === 'LABEL' || e.target.tagName === 'SPAN') return;
  document.getElementById('fileInput').click();
});
document.getElementById('fileInput').addEventListener('change', e => {
  if (e.target.files[0]) handleFile(e.target.files[0]);
});

// ── Upload Handler ────────────────────────────────────────────────────────────
function handleFile(file) {
  const allowed = ['.csv', '.xlsx', '.xls'];
  const ext = '.' + file.name.split('.').pop().toLowerCase();
  if (!allowed.includes(ext)) {
    showError('Only CSV (.csv) and Excel (.xlsx, .xls) files are supported.');
    return;
  }
  showLoading(true);
  hideError();

  const strategy = document.querySelector('input[name="missing_strategy"]:checked')?.value || 'none';

  const fd = new FormData();
  fd.append('file', file);
  fd.append('missing_strategy', strategy);

  fetch('/upload', { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
      showLoading(false);
      if (data.error) { showError(data.error); return; }
      renderResults(data);
    })
    .catch(() => {
      showLoading(false);
      showError('Something went wrong. Please try again.');
    });
}

function showLoading(show) {
  document.getElementById('loadingBox').style.display = show ? 'block' : 'none';
}
function showError(msg) {
  const el = document.getElementById('errorBox');
  el.style.display = 'block';
  el.textContent = '⚠ ' + msg;
}
function hideError() {
  document.getElementById('errorBox').style.display = 'none';
}

// ── Reset ────────────────────────────────────────────────────────────────────
function resetApp() {
  destroyCharts();
  document.getElementById('results').style.display = 'none';
  document.getElementById('uploadZone').style.display = 'block';
  document.getElementById('fileInput').value = '';
  hideError();
}

// ── Download Report ──────────────────────────────────────────────────────────
function downloadReport(type) {
  window.location.href = `/download/${type}`;
}

// ── Render All Results ────────────────────────────────────────────────────────
function renderResults(data) {
  document.getElementById('uploadZone').style.display = 'none';
  document.getElementById('results').style.display = 'block';
  destroyCharts();

  document.getElementById('resFilename').textContent = data.filename;
  document.getElementById('resInfo').textContent =
    `${data.overview.rows} rows × ${data.overview.cols} columns`;

  // Strategy banner
  const bannerLabels = {
    'none': null,
    'drop_rows': `✅ Missing value strategy applied: Rows with missing values were dropped. ${data.rows_removed} rows removed.`,
    'fill_mean': `✅ Missing value strategy applied: Numeric missing values filled with column mean.`,
    'fill_median': `✅ Missing value strategy applied: Numeric missing values filled with column median.`,
    'fill_mode': `✅ Missing value strategy applied: Missing values filled with most frequent value (mode).`,
    'fill_zero': `✅ Missing value strategy applied: Numeric → 0, Categorical → "Unknown".`,
  };
  const banner = document.getElementById('strategyBanner');
  const label = bannerLabels[data.missing_strategy];
  if (label) {
    banner.textContent = label;
    banner.style.display = 'block';
  } else {
    banner.style.display = 'none';
  }

  renderOverview(data);
  renderColInfo(data);
  renderNumStats(data);
  renderOutliers(data);
  renderFeatureImportance(data);
  renderNumCharts(data);
  renderCatCharts(data);
  renderSampleTable(data);
  renderCorr(data);
}

// ── 1. Overview ───────────────────────────────────────────────────────────────
function renderOverview(data) {
  const ov = data.overview;
  document.getElementById('ovRows').textContent    = ov.rows.toLocaleString();
  document.getElementById('ovCols').textContent    = ov.cols;
  document.getElementById('ovMissing').textContent = ov.total_missing.toLocaleString();
  document.getElementById('ovDupes').textContent   = ov.duplicate_rows;
  document.getElementById('ovOutliers').textContent = (data.total_outliers || 0).toLocaleString();

  // Quality score ring
  const q = data.quality;
  const scoreEl = document.getElementById('qualityScore');
  const gradeEl = document.getElementById('qualityGrade');
  const ringFill = document.getElementById('qualityRingFill');

  scoreEl.textContent = q.score;
  scoreEl.style.color = q.color;
  gradeEl.textContent = q.grade;
  gradeEl.style.color = q.color;
  ringFill.style.stroke = q.color;

  // Circumference = 2 * π * 32 ≈ 201
  const circumference = 201;
  const offset = circumference - (q.score / 100) * circumference;
  setTimeout(() => {
    ringFill.style.strokeDashoffset = offset;
  }, 100);
}

// ── 2. Column Info ────────────────────────────────────────────────────────────
function renderColInfo(data) {
  const tbody = document.getElementById('colInfoBody');
  tbody.innerHTML = '';
  data.col_details.forEach(col => {
    const pct  = col.missing_pct;
    const fill = Math.min(pct, 100);
    tbody.innerHTML += `
      <tr>
        <td style="font-weight:600;color:#63b3ed;">${col.name}</td>
        <td><span class="dtype-badge">${col.dtype}</span></td>
        <td>${col.unique}</td>
        <td>
          <div class="missing-bar-inline">
            <div class="bar-track"><div class="bar-fill" style="width:${fill}%;"></div></div>
            <span style="font-size:11px;color:#718096;white-space:nowrap;">${col.missing} (${pct}%)</span>
          </div>
        </td>
      </tr>`;
  });
}

// ── 3. Numeric Stats ──────────────────────────────────────────────────────────
function renderNumStats(data) {
  const sec   = document.getElementById('numStatsSection');
  const tbody = document.getElementById('numStatsBody');
  tbody.innerHTML = '';
  if (!data.num_stats.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';
  data.num_stats.forEach(s => {
    tbody.innerHTML += `
      <tr>
        <td>${s.name}</td>
        <td>${s.mean ?? '—'}</td>
        <td>${s.median ?? '—'}</td>
        <td>${s.std ?? '—'}</td>
        <td>${s.min ?? '—'}</td>
        <td>${s.max ?? '—'}</td>
      </tr>`;
  });
}

// ── 4. Outlier Detection ──────────────────────────────────────────────────────
function renderOutliers(data) {
  const sec   = document.getElementById('outlierSection');
  const tbody = document.getElementById('outlierBody');
  tbody.innerHTML = '';
  if (!data.outlier_info || !data.outlier_info.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  data.outlier_info.forEach(o => {
    let statusClass, statusText;
    if (o.pct === 0)       { statusClass = 'status-ok';   statusText = '✓ Clean'; }
    else if (o.pct <= 5)   { statusClass = 'status-warn';  statusText = '⚠ Low'; }
    else if (o.pct <= 15)  { statusClass = 'status-warn';  statusText = '⚠ Moderate'; }
    else                   { statusClass = 'status-high';  statusText = '✗ High'; }

    tbody.innerHTML += `
      <tr>
        <td>${o.name}</td>
        <td>${o.count}</td>
        <td>${o.pct}%</td>
        <td>${o.lower ?? '—'}</td>
        <td>${o.upper ?? '—'}</td>
        <td><span class="${statusClass}">${statusText}</span></td>
      </tr>`;
  });
}

// ── 5. Feature Importance ─────────────────────────────────────────────────────
function renderFeatureImportance(data) {
  const sec   = document.getElementById('featureSection');
  const tbody = document.getElementById('featureBody');
  const chartBox = document.getElementById('featureChartBox');
  tbody.innerHTML = '';
  chartBox.innerHTML = '';

  if (!data.feature_importance || !data.feature_importance.length) {
    sec.style.display = 'none'; return;
  }
  sec.style.display = 'block';

  // Sort by importance score descending
  const features = [...data.feature_importance].sort((a, b) => b.importance_score - a.importance_score);

  // Horizontal bar chart
  const canvasId = 'featureChart';
  const div = document.createElement('div');
  div.className = 'chart-card';
  div.innerHTML = `
    <div class="chart-card-title">Feature Importance (Variance-based)</div>
    <div style="position:relative;height:${Math.max(180, features.length * 36)}px;">
      <canvas id="${canvasId}"></canvas>
    </div>`;
  chartBox.appendChild(div);

  const c = new Chart(document.getElementById(canvasId), {
    type: 'bar',
    data: {
      labels: features.map(f => f.name),
      datasets: [{
        data: features.map(f => f.importance_score),
        backgroundColor: features.map((_, i) => PALETTE[i % PALETTE.length]),
        borderRadius: 5,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#718096' }, grid: { color: '#1e2a3a' }, beginAtZero: true, max: 100 },
        y: { ticks: { color: '#a0aec0', font: { size: 11 } }, grid: { color: '#1e2a3a' } },
      },
    },
  });
  charts.push(c);

  // Table
  features.forEach((f, i) => {
    const skewClass = f.skewness === null ? '' :
      Math.abs(f.skewness) < 0.5 ? 'skew-ok' :
      f.skewness > 0 ? 'skew-pos' : 'skew-neg';

    tbody.innerHTML += `
      <tr>
        <td>${f.name}</td>
        <td>
          <div class="importance-bar-wrap">
            <div class="imp-bar-track">
              <div class="imp-bar-fill" style="width:${f.importance_score}%;"></div>
            </div>
            <span style="font-size:12px;color:#a0aec0;">${f.importance_score}</span>
          </div>
        </td>
        <td>${f.variance ?? '—'}</td>
        <td>${f.std ?? '—'}</td>
        <td><span class="${skewClass}">${f.skewness ?? '—'}</span></td>
        <td>${f.kurtosis ?? '—'}</td>
        <td>${f.cv != null ? f.cv + '%' : '—'}</td>
      </tr>`;
  });
}

// ── 6. Numeric Charts ─────────────────────────────────────────────────────────
function renderNumCharts(data) {
  const sec = document.getElementById('numChartsSection');
  const box = document.getElementById('numChartsBox');
  box.innerHTML = '';
  if (!data.num_charts.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  data.num_charts.forEach((ch, i) => {
    const id  = 'numChart_' + i;
    const div = document.createElement('div');
    div.className = 'chart-card';
    div.innerHTML = `
      <div class="chart-card-title">${ch.col} — Distribution</div>
      <div style="position:relative;height:220px;"><canvas id="${id}"></canvas></div>`;
    box.appendChild(div);

    const c = new Chart(document.getElementById(id), {
      type: 'bar',
      data: {
        labels: ch.labels,
        datasets: [{ data: ch.counts, backgroundColor: PALETTE[i % PALETTE.length], borderRadius: 5 }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#718096', font: { size: 10 } }, grid: { color: '#1e2a3a' } },
          y: { ticks: { color: '#718096' }, grid: { color: '#1e2a3a' }, beginAtZero: true },
        },
      },
    });
    charts.push(c);
  });
}

// ── 7. Categorical Charts ─────────────────────────────────────────────────────
function renderCatCharts(data) {
  const sec = document.getElementById('catChartsSection');
  const box = document.getElementById('catChartsBox');
  box.innerHTML = '';
  if (!data.cat_charts.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  data.cat_charts.forEach((ch, i) => {
    const id  = 'catChart_' + i;
    const div = document.createElement('div');
    div.className = 'chart-card';
    div.innerHTML = `
      <div class="chart-card-title">${ch.col} — Value Counts</div>
      <div style="position:relative;height:220px;"><canvas id="${id}"></canvas></div>`;
    box.appendChild(div);

    const c = new Chart(document.getElementById(id), {
      type: 'bar',
      data: {
        labels: ch.labels,
        datasets: [{
          data: ch.counts,
          backgroundColor: ch.labels.map((_, j) => PALETTE[j % PALETTE.length]),
          borderRadius: 5,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#718096' }, grid: { color: '#1e2a3a' }, beginAtZero: true },
          y: { ticks: { color: '#718096', font: { size: 11 } }, grid: { color: '#1e2a3a' } },
        },
      },
    });
    charts.push(c);
  });
}

// ── 8. Sample Table ───────────────────────────────────────────────────────────
function renderSampleTable(data) {
  const thead = document.getElementById('sampleHead');
  const tbody = document.getElementById('sampleBody');
  thead.innerHTML = '';
  tbody.innerHTML = '';

  const tr = document.createElement('tr');
  data.sample_cols.forEach(col => {
    const th = document.createElement('th');
    th.textContent = col;
    tr.appendChild(th);
  });
  thead.appendChild(tr);

  data.sample_rows.forEach(row => {
    const tr = document.createElement('tr');
    data.sample_cols.forEach(col => {
      const td = document.createElement('td');
      td.textContent = row[col] ?? '';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

// ── 9. Correlation ────────────────────────────────────────────────────────────
function renderCorr(data) {
  const sec = document.getElementById('corrSection');
  const box = document.getElementById('corrBox');
  box.innerHTML = '';
  if (!data.corr_cols.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  const cols = data.corr_cols;
  const vals = data.corr_data;

  let html = '<div class="corr-wrap"><table class="corr-table"><thead><tr><th></th>';
  cols.forEach(c => { html += `<th>${c}</th>`; });
  html += '</tr></thead><tbody>';

  vals.forEach((row, i) => {
    html += `<tr><th>${cols[i]}</th>`;
    row.forEach(v => {
      if (v === null) { html += `<td style="color:#4a5568;">—</td>`; return; }
      const abs = Math.abs(v);
      const bg  = v >= 0
        ? `rgba(99,179,237,${abs.toFixed(2)})`
        : `rgba(252,129,129,${abs.toFixed(2)})`;
      const textColor = abs > 0.5 ? '#fff' : '#a0aec0';
      html += `<td style="background:${bg};color:${textColor};">${v.toFixed(2)}</td>`;
    });
    html += '</tr>';
  });

  html += '</tbody></table></div>';
  box.innerHTML = html;
}
