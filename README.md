# Stockroom

Stockroom is an offline-first sales and stock app for one mobile accessories shop. The owner opens the dashboard. Salespeople open checkout and can use the same username on multiple phones.

## Try the sample shop

Run `npm run demo` with Node.js 24 or newer and open [localhost:4173](http://127.0.0.1:4173/). The sign-in screen has shortcuts for the owner and counter accounts. The demo uses its own SQLite database in `data/demo.sqlite`.

## Set up an empty shop

In PowerShell, set an owner password for the first start, choose the owner username if desired, and run the server.

```powershell
$securePassword = Read-Host 'Choose an owner password' -AsSecureString
$env:SHOP_OWNER_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password
npm.cmd start
```

The owner username defaults to `owner`. The real shop database defaults to `data/shop.sqlite`. Use **Team & sync** to create salesperson accounts. Add products with verified opening quantities, enter the opening drawer cash, and record any existing customer khata and supplier balances.

The server binds to localhost by default. Use a persistent data volume and an HTTPS reverse proxy for a shared deployment. Configure `SHOP_DB`, `SHOP_HOST`, and `SHOP_PORT` as needed. Take SQLite-consistent backups of the shop database.

## Android wrapper

The Gradle project in `android/` bundles the same screens with a native SQLite outbox. It uses WorkManager to upload saved records when Android schedules a connected run. The app also syncs when opened and on reconnection while in use.

Build with JDK 17, Gradle 8.9, and Android SDK 35. Supply the HTTPS origin of the running shop server.

```powershell
gradle -p android :app:assembleDebug -PshopServerUrl=https://your-shop.example
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. Sign in once on each device while online. To check offline checkout, enable airplane mode, save a sale, relaunch the app, and then reconnect. Verify the receipt stays available and appears once in the owner’s dashboard for the original sale date.

## Checks

Run `npm test` to check offline uploads, repeat delivery of the same sale, concurrent sessions on two phones, khata, supplier dues, drawer totals, and recovery after a server restart.
