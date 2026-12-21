# KavachAI — Dynamic Location-Driven AI Agents & ML Prediction Platform

*(Separate new project — your previous `kavach-mesh/` prototype remains untouched as a safety backup.)*

## Key Differences From `kavach-mesh`
- **Zero hardcoded cities, wards, or fake scenarios.** Grant GPS or search **any location worldwide** (Open-Meteo Geocoding API).
- **Real trained ML models (`ml-backend/ml_models.py`):**
  - 4 Logistic Regression hazard classifiers (**Flood**, **Heat Stress**, **Air Quality**, **Water Stress**) trained with holdout Accuracy, Precision, Recall, and F1 evaluation.
  - **Next-24h AQI Ridge Linear Regressor** with RMSE and R² metrics.
  - Exports identical weights to `web/src/lib/trainedWeights.json` so **offline browser Edge ML** runs the exact same trained math if the Python server is stopped!
- **Dynamic 5-Sector Transfer-Region Selection:** Automatically sweeps `Center`, `North`, `South`, `East`, and `West` grid points around your chosen coordinates and predicts which sectors need alerts transferred.
- **ML-Driven Forecasts & Alerts:** Hourly (24h) and 7-day charts use live multi-source APIs + ML hazard probabilities everywhere.

## Run Everything Locally
### 1. (Optional but Recommended) Train & Start Python ML Backend
```powershell
cd kavach-ai\ml-backend
python ml_models.py
python server.py
```
Serves `http://127.0.0.1:8000` (`GET /health`, `POST /train`, `POST /agents/analyze`). If stopped, the web app automatically switches to **In-Browser Edge ML Engine** using the exact same exported weights.

### 2. Run the React + Vite + TypeScript Web App
```powershell
cd kavach-ai\web
npm install
npm run dev
```

### Approval Gate Credentials (Demo)
- Default Coordinator ID: `admin`
- Default Password: `Kavach@2026`
- Override on backend with environment variables `KAVACH_ADMIN_ID` and `KAVACH_ADMIN_PASSWORD`.
- Offline fallback verifies only a salted PBKDF2-HMAC-SHA256 digest (`100,000` iterations) and enforces a 5-attempt lockout cooldown.

### 3. Flash ESP32 Relay Node (Optional)
Open `esp32/kavach_mesh_node/kavach_mesh_node.ino` in Arduino IDE (ESP32 core `2.0.14+`), select **ESP32 Dev Module**, and upload.
