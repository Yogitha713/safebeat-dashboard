# SafeBeat – Smart Heart Monitoring System

A modern, responsive public telemetry website for the **SafeBeat** IoT heart monitoring project, integrated securely with **Blynk Cloud** via a read-only Node.js backend.

Anyone with the public link can monitor live readings and history charts on laptop or mobile **without logging into Blynk**, while your `BLYNK_AUTH_TOKEN` remains hidden on the server.

## Tracked Blynk Virtual Pins

| Virtual Pin | Metric / Status | Expected Values |
| :--- | :--- | :--- |
| `V0` | **Heart Rate** | Numeric BPM (e.g. `72`) |
| `V1` | **SpO2** | Numeric percentage (e.g. `98`) |
| `V2` | **Fall Detection** | `0` / `Normal` / `Safe` or `1` / `FALL` / `Detected` |
| `V3` | **Emergency Status** | `0` / `Normal` / `Safe` or `1` / `SOS` / `Active` |
| `V4` | **Battery Status** | Numeric percentage `0–100` |

> **No Fake Data:** When `BLYNK_AUTH_TOKEN` is not set or the device has not reported values yet, the dashboard displays `--` placeholders and an awaiting-connection banner instead of simulated readings.

---

## Project Structure

```text
safebeat-dashboard/
├── public/
│   ├── index.html      # Responsive dashboard markup + setup guide modal
│   ├── styles.css      # Dark/light Blynk-inspired responsive styles
│   └── app.js          # Polling, gauges, status indicators, and Canvas history charts
├── tests/
│   └── server.test.js  # Node.js built-in test suite
├── server.js           # Zero-dependency Node.js backend & Blynk Cloud proxy
├── .env.example        # Environment variable template
├── .gitignore
└── package.json
```

---

## 1. Connect Your Existing Blynk Device Locally

1. **Find your Blynk Auth Token & Regional Server:**
   - Sign in to [Blynk Console](https://blynk.cloud/).
   - Go to **Devices → Select your SafeBeat device → Device Info**.
   - Copy your **Auth Token** (`BLYNK_AUTH_TOKEN`).
   - Check your regional server host in the URL or bottom-right corner of Blynk Console (for example: `blr1.blynk.cloud`, `sgp1.blynk.cloud`, `ny3.blynk.cloud`, `lon1.blynk.cloud`, `fra1.blynk.cloud`, or `blynk.cloud`).

2. **Create a `.env` file** in the project root (copy `.env.example`):
   ```env
   BLYNK_AUTH_TOKEN=your_real_blynk_auth_token_here
   BLYNK_SERVER=blr1.blynk.cloud
   PORT=3000
   ```
   *(Keep `.env` private — it is listed in `.gitignore` so it will never be committed to Git.)*

3. **Run the server:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

4. **Run automated tests:**
   ```bash
   npm test
   ```

---

## 2. Deploy Publicly (Without Requiring a Blynk Login)

Because this app uses a backend proxy (`server.js`), you can deploy it as a **Node.js Web Service** on platforms like **Render**, **Railway**, or **Fly.io** so anyone with the public URL can view live telemetry safely.

### Example: Deploy on Render (Free Tier / Web Service)
1. Push this `safebeat-dashboard` folder to a GitHub repository (verify `.env` is **not** committed).
2. In [Render](https://render.com/), click **New → Web Service** and connect your repository.
3. Configure:
   - **Runtime:** `Node`
   - **Build Command:** *(leave empty or `echo "No build step"` — zero external npm packages required)*
   - **Start Command:** `npm start`
4. Open **Environment Variables** in Render and add:
   - `BLYNK_AUTH_TOKEN` = your Blynk Device Auth Token
   - `BLYNK_SERVER` = your regional host (e.g. `blr1.blynk.cloud`)
5. Deploy. Render gives you a public `https://your-app.onrender.com` URL that works on phones and laptops without any Blynk login.

### Security Architecture
- Public visitors only call `GET /api/telemetry` and `GET /api/health` on your server.
- Your `BLYNK_AUTH_TOKEN` stays strictly in server environment variables and is never sent to the browser.
- The backend caches upstream Blynk responses (`CACHE_TTL_MS=3000` by default) so multiple public viewers do not overload your Blynk API rate limits.
- All write HTTP methods (`POST`, `PUT`, `DELETE`) are blocked with `405 Method Not Allowed`, making the public link strictly read-only.
