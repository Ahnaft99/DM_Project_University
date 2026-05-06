# ================================================
#  app.py  —  Auto EDA Web App (Enhanced)
#
#  Step 1: pip install flask pandas openpyxl scipy
#  Step 2: python app.py
#  Step 3: Open browser → http://127.0.0.1:5000
# ================================================

import os
import json
import math
import io
import csv
import pandas as pd
import numpy as np
from flask import Flask, render_template, request, jsonify, send_file

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 32 * 1024 * 1024  # 32MB max upload


def safe_float(v):
    try:
        f = float(v)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 4)
    except (TypeError, ValueError):
        return None


def clean_corr(matrix):
    cleaned = []
    for row in matrix:
        cleaned.append([safe_float(v) for v in row])
    return cleaned


def detect_outliers_iqr(series):
    """IQR-based outlier detection. Returns count and bounds."""
    series = series.dropna()
    if len(series) < 4:
        return 0, None, None
    Q1 = series.quantile(0.25)
    Q3 = series.quantile(0.75)
    IQR = Q3 - Q1
    lower = Q1 - 1.5 * IQR
    upper = Q3 + 1.5 * IQR
    outliers = series[(series < lower) | (series > upper)]
    return int(len(outliers)), safe_float(lower), safe_float(upper)


def compute_data_quality_score(df, outlier_info):
    """
    Compute an overall data quality score (0–100).
    Factors: missing values, duplicate rows, outlier ratio.
    """
    total_cells = df.shape[0] * df.shape[1]
    missing_ratio = df.isnull().sum().sum() / total_cells if total_cells > 0 else 0
    dup_ratio = df.duplicated().sum() / len(df) if len(df) > 0 else 0

    # Average outlier ratio across numeric cols
    outlier_ratios = []
    for col_info in outlier_info:
        if col_info['count'] > 0 and df.shape[0] > 0:
            outlier_ratios.append(col_info['count'] / df.shape[0])
        else:
            outlier_ratios.append(0)
    avg_outlier_ratio = sum(outlier_ratios) / len(outlier_ratios) if outlier_ratios else 0

    # Weighted penalty
    penalty = (missing_ratio * 40) + (dup_ratio * 30) + (avg_outlier_ratio * 30)
    score = max(0, round(100 - penalty * 100, 1))

    if score >= 80:
        grade = 'Excellent'
        color = '#68d391'
    elif score >= 60:
        grade = 'Good'
        color = '#f6e05e'
    elif score >= 40:
        grade = 'Fair'
        color = '#f6ad55'
    else:
        grade = 'Poor'
        color = '#fc8181'

    return score, grade, color


def compute_feature_importance(df):
    """
    Feature importance via variance (normalized std dev) for numeric columns.
    Also returns skewness and kurtosis.
    """
    numeric_cols = df.select_dtypes(include='number').columns.tolist()
    features = []
    for col in numeric_cols:
        series = df[col].dropna()
        if series.empty or series.std() == 0:
            continue
        variance = safe_float(series.var())
        std       = safe_float(series.std())
        skew      = safe_float(series.skew())
        kurt      = safe_float(series.kurtosis())
        cv        = safe_float(series.std() / series.mean() * 100) if series.mean() != 0 else None
        features.append({
            'name':     col,
            'variance': variance,
            'std':      std,
            'skewness': skew,
            'kurtosis': kurt,
            'cv':       cv,  # Coefficient of Variation (%)
        })

    # Normalize variance to 0-100 for bar chart
    if features:
        max_var = max(f['variance'] for f in features if f['variance'] is not None) or 1
        for f in features:
            if f['variance'] is not None:
                f['importance_score'] = round(f['variance'] / max_var * 100, 1)
            else:
                f['importance_score'] = 0

    return features


def handle_missing_values(df, strategy):
    """
    Apply missing value handling strategy before analysis.
    strategies: 'none', 'drop_rows', 'fill_mean', 'fill_median', 'fill_mode', 'fill_zero'
    """
    df = df.copy()
    original_rows = len(df)

    if strategy == 'drop_rows':
        df = df.dropna()
    elif strategy == 'fill_mean':
        for col in df.select_dtypes(include='number').columns:
            df[col] = df[col].fillna(df[col].mean())
    elif strategy == 'fill_median':
        for col in df.select_dtypes(include='number').columns:
            df[col] = df[col].fillna(df[col].median())
    elif strategy == 'fill_mode':
        for col in df.columns:
            mode_val = df[col].mode()
            if not mode_val.empty:
                df[col] = df[col].fillna(mode_val[0])
    elif strategy == 'fill_zero':
        for col in df.select_dtypes(include='number').columns:
            df[col] = df[col].fillna(0)
        for col in df.select_dtypes(include=['object', 'category']).columns:
            df[col] = df[col].fillna('Unknown')
    # 'none' → do nothing

    rows_removed = original_rows - len(df)
    return df, rows_removed


def analyze_dataset(df, missing_strategy='none'):
    result = {}

    # Apply missing value strategy
    df, rows_removed = handle_missing_values(df, missing_strategy)
    result['rows_removed'] = rows_removed
    result['missing_strategy'] = missing_strategy

    # ── 1. Basic Overview ────────────────────────────────────────────
    result['overview'] = {
        'rows':            int(df.shape[0]),
        'cols':            int(df.shape[1]),
        'columns':         list(df.columns),
        'total_missing':   int(df.isnull().sum().sum()),
        'duplicate_rows':  int(df.duplicated().sum()),
    }

    # ── 2. Column Details ────────────────────────────────────────────
    col_details = []
    for col in df.columns:
        missing = int(df[col].isnull().sum())
        dtype   = str(df[col].dtype)
        unique  = int(df[col].nunique(dropna=False))
        col_details.append({
            'name':        col,
            'dtype':       dtype,
            'missing':     missing,
            'missing_pct': round(missing / len(df) * 100, 1) if len(df) > 0 else 0,
            'unique':      unique,
        })
    result['col_details'] = col_details

    # ── 3. Numeric Stats ─────────────────────────────────────────────
    numeric_cols = df.select_dtypes(include='number').columns.tolist()
    num_stats = []
    for col in numeric_cols:
        series = df[col].dropna()
        if series.empty:
            continue
        num_stats.append({
            'name':   col,
            'mean':   safe_float(df[col].mean()),
            'median': safe_float(df[col].median()),
            'std':    safe_float(df[col].std()),
            'min':    safe_float(df[col].min()),
            'max':    safe_float(df[col].max()),
        })
    result['num_stats'] = num_stats

    # ── 4. Outlier Detection ─────────────────────────────────────────
    outlier_info = []
    for col in numeric_cols:
        count, lower, upper = detect_outliers_iqr(df[col])
        outlier_info.append({
            'name':  col,
            'count': count,
            'pct':   round(count / len(df) * 100, 1) if len(df) > 0 else 0,
            'lower': lower,
            'upper': upper,
        })
    result['outlier_info'] = outlier_info
    result['total_outliers'] = sum(o['count'] for o in outlier_info)

    # ── 5. Data Quality Score ─────────────────────────────────────────
    score, grade, color = compute_data_quality_score(df, outlier_info)
    result['quality'] = {
        'score': score,
        'grade': grade,
        'color': color,
        'missing_ratio': round(df.isnull().sum().sum() / (df.shape[0] * df.shape[1]) * 100, 1) if df.shape[0] * df.shape[1] > 0 else 0,
        'dup_ratio': round(df.duplicated().sum() / len(df) * 100, 1) if len(df) > 0 else 0,
    }

    # ── 6. Feature Importance / Variance ────────────────────────────
    result['feature_importance'] = compute_feature_importance(df)

    # ── 7. Numeric Charts ─────────────────────────────────────────────
    num_charts = []
    for col in numeric_cols[:6]:
        cleaned = df[col].dropna()
        if len(cleaned) < 2 or cleaned.nunique() < 2:
            continue
        try:
            bins   = pd.cut(cleaned, bins=8)
            counts = bins.value_counts().sort_index()
            labels = [str(round(i.left, 1)) + '-' + str(round(i.right, 1)) for i in counts.index]
            num_charts.append({
                'col':    col,
                'labels': labels,
                'counts': [int(c) for c in counts.values],
            })
        except Exception:
            pass
    result['num_charts'] = num_charts

    # ── 8. Categorical Charts ─────────────────────────────────────────
    cat_cols = df.select_dtypes(include=['object', 'category']).columns.tolist()
    cat_charts = []
    for col in cat_cols[:4]:
        vc = df[col].dropna().value_counts().head(8)
        if vc.empty:
            continue
        cat_charts.append({
            'col':    col,
            'labels': list(vc.index.astype(str)),
            'counts': [int(v) for v in vc.values],
        })
    result['cat_charts'] = cat_charts

    # ── 9. Missing Values per Column ─────────────────────────────────
    missing_data = []
    for col in df.columns:
        m = int(df[col].isnull().sum())
        if m > 0:
            missing_data.append({
                'col':   col,
                'count': m,
                'pct':   round(m / len(df) * 100, 1) if len(df) > 0 else 0,
            })
    result['missing_data'] = missing_data

    # ── 10. Sample Rows ───────────────────────────────────────────────
    sample = df.head(8).copy()
    sample = sample.where(pd.notnull(sample), '')
    for col in sample.columns:
        sample[col] = sample[col].astype(str).replace('nan', '').replace('<NA>', '')
    result['sample_rows'] = sample.to_dict('records')
    result['sample_cols'] = list(sample.columns)

    # ── 11. Correlation ───────────────────────────────────────────────
    if len(numeric_cols) >= 2:
        corr = df[numeric_cols].corr().round(2)
        result['corr_cols'] = list(corr.columns)
        result['corr_data'] = clean_corr(corr.values.tolist())
    else:
        result['corr_cols'] = []
        result['corr_data'] = []

    return result


# ── Store last analysis result for CSV/report download ───────────────────────
_last_result = {}


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/upload', methods=['POST'])
def upload():
    global _last_result
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400

    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400

    filename        = file.filename.lower()
    missing_strategy = request.form.get('missing_strategy', 'none')

    try:
        if filename.endswith('.csv'):
            for encoding in ('utf-8-sig', 'utf-8', 'latin-1', 'cp1252'):
                try:
                    file.seek(0)
                    df = pd.read_csv(file, encoding=encoding, on_bad_lines='skip')
                    break
                except (UnicodeDecodeError, pd.errors.ParserError):
                    continue
            else:
                return jsonify({'error': 'Could not read CSV file. Please check encoding.'}), 400
        elif filename.endswith(('.xlsx', '.xls')):
            df = pd.read_excel(file)
        else:
            return jsonify({'error': 'Only CSV and Excel files are supported'}), 400

        if df.empty:
            return jsonify({'error': 'The file is empty'}), 400

        result = analyze_dataset(df, missing_strategy)
        result['filename'] = file.filename
        _last_result = result
        return jsonify(result)

    except Exception as e:
        return jsonify({'error': f'Error reading file: {str(e)}'}), 500


@app.route('/download/csv', methods=['GET'])
def download_csv():
    """Download EDA summary as CSV."""
    global _last_result
    if not _last_result:
        return jsonify({'error': 'No analysis available. Please upload a file first.'}), 400

    r = _last_result
    output = io.StringIO()
    writer = csv.writer(output)

    # Overview
    writer.writerow(['=== DATASET OVERVIEW ==='])
    writer.writerow(['Filename', r.get('filename', '')])
    writer.writerow(['Rows', r['overview']['rows']])
    writer.writerow(['Columns', r['overview']['cols']])
    writer.writerow(['Total Missing', r['overview']['total_missing']])
    writer.writerow(['Duplicate Rows', r['overview']['duplicate_rows']])
    writer.writerow(['Quality Score', r['quality']['score']])
    writer.writerow(['Quality Grade', r['quality']['grade']])
    writer.writerow([])

    # Column details
    writer.writerow(['=== COLUMN DETAILS ==='])
    writer.writerow(['Column', 'Data Type', 'Unique Values', 'Missing Count', 'Missing %'])
    for c in r['col_details']:
        writer.writerow([c['name'], c['dtype'], c['unique'], c['missing'], c['missing_pct']])
    writer.writerow([])

    # Numeric stats
    if r.get('num_stats'):
        writer.writerow(['=== NUMERIC STATISTICS ==='])
        writer.writerow(['Column', 'Mean', 'Median', 'Std Dev', 'Min', 'Max'])
        for s in r['num_stats']:
            writer.writerow([s['name'], s['mean'], s['median'], s['std'], s['min'], s['max']])
        writer.writerow([])

    # Outliers
    if r.get('outlier_info'):
        writer.writerow(['=== OUTLIER DETECTION (IQR Method) ==='])
        writer.writerow(['Column', 'Outlier Count', 'Outlier %', 'Lower Bound', 'Upper Bound'])
        for o in r['outlier_info']:
            writer.writerow([o['name'], o['count'], o['pct'], o['lower'], o['upper']])
        writer.writerow([])

    # Feature importance
    if r.get('feature_importance'):
        writer.writerow(['=== FEATURE IMPORTANCE / VARIANCE ==='])
        writer.writerow(['Column', 'Importance Score', 'Variance', 'Std Dev', 'Skewness', 'Kurtosis', 'CV (%)'])
        for f in r['feature_importance']:
            writer.writerow([f['name'], f['importance_score'], f['variance'], f['std'], f['skewness'], f['kurtosis'], f['cv']])

    output.seek(0)
    return send_file(
        io.BytesIO(output.getvalue().encode('utf-8-sig')),
        mimetype='text/csv',
        as_attachment=True,
        download_name=f"eda_report_{r.get('filename', 'dataset').replace('.', '_')}.csv"
    )


@app.route('/download/json', methods=['GET'])
def download_json():
    """Download full EDA result as JSON."""
    global _last_result
    if not _last_result:
        return jsonify({'error': 'No analysis available'}), 400
    output = json.dumps(_last_result, indent=2, default=str)
    return send_file(
        io.BytesIO(output.encode('utf-8')),
        mimetype='application/json',
        as_attachment=True,
        download_name=f"eda_full_{_last_result.get('filename', 'dataset').replace('.', '_')}.json"
    )


if __name__ == '__main__':
    print("\n" + "="*45)
    print("  Auto EDA Web App (Enhanced)")
    print("  Open browser: http://127.0.0.1:5000")
    print("="*45 + "\n")
    app.run(debug=True)
