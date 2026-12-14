# CurrenXchange

A single-page currency converter. Plain HTML, CSS and JavaScript, with no build step and no API key.

## Run it
Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000     # then visit http://localhost:8000

To publish, upload the whole folder to any static host (Netlify, Cloudflare Pages, GitHub Pages, cPanel).
Keep the folder structure.

## Files
| Path | Purpose |
|---|---|
| index.html | The page |
| style.css | Styling, light and dark themes, breakpoints |
| script.js | Converter, table, chart, cards, directory, navigation |
| js/api.js | API requests, caching, validation, fallbacks |
| js/picker.js | Searchable currency selector |
| js/currency-data.js | Countries and flags for each currency code |
| js/theme.js | Applies the saved theme before first paint |
| vendor/, assets/ | Chart.js, font, flags, icon (all self-hosted, licences included) |

## Before launch
1. In `script.js`, fill in `SITE.contactEmail` and `SITE.socials`. Empty values are not shown.
2. Review the Privacy Policy and Terms text in `index.html`. They are starting drafts, not legal advice.
3. Once you have a domain, add `<link rel="canonical">` and an `og:image`.

## Rates
Source: Frankfurter API v2 (https://frankfurter.dev).
- Daily reference rates blended from central banks. Not intraday or tradeable prices.
- The 24-hour figure compares the two most recent published rates.
- Cache: 15 minutes for latest rates, 1 hour for history, 24 hours for the currency list.
- Frankfurter's software is MIT licensed, but each data provider's own terms apply to the rates.
  Check them before commercial use.

## Check the numbers against the live API
Open this in a browser and compare `rate` with the converter (USD to GBP):

    https://api.frankfurter.dev/v2/rate/USD/GBP

The converted amount should equal amount x rate. A difference can occur for up to 15 minutes
while a cached rate is shown; press "Convert Currency" to fetch again.

## If you add a paid provider (for intraday rates)
Its API key must stay on a server. Add a small serverless function that reads the key from an
environment variable, point `BASE` in `js/api.js` at it, adapt the response parsing, and add its
address to `connect-src` in the Content-Security-Policy in `index.html`.

## Credits
Chart.js (MIT), flag-icons (MIT), Plus Jakarta Sans (OFL), country data from world-countries (ODbL).
