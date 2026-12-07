# Sound Transit Seeker

An installable Progressive Web App (PWA) and web app for live multimodal commuting between **Whidbey Island** and **Seattle** (in both directions).

<p align="center">
  <img src="docs/screenshot.png" alt="Sound Transit Seeker mobile app screenshot" width="380" />
</p>

## What It Does
- **Top-of-Screen Leave-By & ETA Hero**: Immediately shows your **Leave By** time, live countdown (`LEAVE NOW!`, `Leave in X min`, etc.), **Arrive** time, and expected total duration (`Xh Ym`).
- **Taking Transit vs. Driving + Ferry**:
  - **Taking Transit**: Finds your nearest Whidbey Island Park & Rides (2-column grid, no side-scrolling) with live OSRM drive times, and plans **Island Transit Route 1** → **WSF Clinton–Mukilteo Ferry (walk-on)** → **Sounder N Line** or **Community Transit Route 117 + Link 1 Line** (with automatic Clinton P&R walk-on fallback when Route 1 is off-hours/Sundays).
  - **Driving + Ferry**: Pulls **real-time WSDOT drive-up vehicle spaces** per sailing and live vessel locations (`Tokitae`, `Suquamish`) for Clinton and Mukilteo, automatically skips full boats, adds live ferry backup wait times into your trip plan, includes 1-tap **WSDOT Line Camera** links, and offers quick **Outside-Tollbooth Backup** overrides (`Live Auto`, `+15m`, `+30m`, `+60m`).
- **Live 5-Minute Auto-Refresh & Delay Rerouting**: Automatically refreshes every 5 minutes, flags live delays and tight transfers across WSF, Sounder N Line, and CT 117, and suggests course corrections (e.g. switching from Sounder to CT 117 + Link, or walking on when vehicle lines back up).
- **Any Start & Destination**: Free address lookup combining **US Census Geocoder** (accurate rural Whidbey Island house numbers) and **OpenStreetMap Nominatim** (Seattle landmarks & transit hubs), plus local **Saved Places** stored on your device.
- **Bidirectional & Flexible Timing**: Supports **Whidbey ↔ Seattle** with 1-tap swap, plus **Leave Now**, **Depart At**, and **Arrive By**.

---

## Install on Your Phone (PWA)

Because Progressive Web Apps require HTTPS to install on mobile devices, first deploy the app to any HTTPS host (for example, [Vercel](https://vercel.com): `npx vercel` with `OBA_API_KEY` set in your project environment variables).

### Install on iPhone / iPad (iOS)
1. Open your deployed app URL in **Safari** *(iOS requires Safari for Home Screen PWA installation)*.
2. Tap the **Share** button (the square with an upward arrow at the bottom of Safari).
3. Scroll down and tap **Add to Home Screen**.
4. Confirm the name (**TransitSeeker**) and tap **Add** in the top-right corner.
5. Launch **TransitSeeker** from your Home Screen—it opens full-screen like a native iOS app.

### Install on Android
1. Open your deployed app URL in **Google Chrome** (or Edge / Samsung Internet).
2. Tap the **three-dot menu (⋮)** in the top-right corner (or tap the **Install app** banner if Chrome prompts you automatically).
3. Tap **Install app** (or **Add to Home screen** → **Install**).
4. Confirm **Install**—**TransitSeeker** will be added to your app drawer and Home Screen and launch in standalone full-screen mode.

---

## Local Development

### 1. Environment Variables
Copy `.env.example` to `.env`:
- `OBA_API_KEY` (**required**): OneBusAway Puget Sound API key (for live WSF, Sounder N Line, Community Transit 117, and Link 1 Line data).
- `WSF_API_ACCESS_CODE` (*optional*): Free WSDOT Traveler API code from [wsdot.wa.gov/traffic/api](https://wsdot.wa.gov/traffic/api/). Live WSDOT drive-up vehicle spaces and vessel locations already work out of the box via WSDOT's public REST feeds.

### 2. Run Locally
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.
