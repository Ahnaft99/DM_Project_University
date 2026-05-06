# Auto EDA Tool — Enhanced Version

A web-based Exploratory Data Analysis tool built with Flask and Chart.js.

## Features

- **Dataset Overview** — Rows, columns, missing values, duplicates
- **Data Quality Score** — 0–100 score with grade (Excellent / Good / Fair / Poor)
- **Column Information** — Data types, unique counts, missing % with visual bar
- **Numeric Statistics** — Mean, Median, Std Dev, Min, Max
- **Outlier Detection** — IQR method with bounds and severity status
- **Feature Importance** — Variance-based ranking + Skewness + Kurtosis + CV
- **Numeric Distributions** — Histograms for up to 6 numeric columns
- **Categorical Value Counts** — Horizontal bar charts for text columns
- **Sample Data Preview** — First 8 rows of dataset
- **Correlation Matrix** — Color-coded heatmap
- **Missing Value Handling** — 5 strategies selectable before upload
- **Download Reports** — CSV summary and full JSON export

## Missing Value Strategies

| Strategy       | Description                                    |
|----------------|------------------------------------------------|
| Keep As-Is     | No changes (default)                           |
| Drop Rows      | Remove rows that have any missing value        |
| Fill Mean      | Replace numeric NaN with column mean           |
| Fill Median    | Replace numeric NaN with column median         |
| Fill Mode      | Replace all NaN with most frequent value       |
| Fill Zero/Unknown | Numeric → 0, Categorical → "Unknown"       |

## Setup

```bash
# Install dependencies
pip install flask pandas openpyxl scipy

# Run the app
python app.py

# Open browser
http://127.0.0.1:5000
```

## Project Structure

```
auto_eda/
├── app.py                   # Flask backend + EDA logic
├── templates/
│   └── index.html           # Main HTML template
└── static/
    ├── css/
    │   └── style.css        # Dark theme styling
    └── js/
        └── main.js          # Chart rendering + UI logic
```

## Supported File Formats

- CSV (`.csv`) — auto-detects encoding (UTF-8, Latin-1, CP1252)
- Excel (`.xlsx`, `.xls`)
- Max file size: 32 MB
