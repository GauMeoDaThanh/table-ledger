# Table Ledger

Table Ledger is an offline Android ledger for home cash-poker sessions in Vietnamese đồng. The app runs locally in an Android WebView and saves game data on the device.

## Features

- Track each player's initial buy-in and rebuys. The default is 20,000₫. Enter `15` to add 15,000₫, or leave the field blank and tap **+** to use the game's default. **Undo** reverses the latest rebuy, and **Edit** can correct older entries.
- Enter final chip value directly or count by denomination. Use **+10** for a stack of ten, reset an individual denomination or the entire draft, and press **Enter / Next** to select the next field's count for quick replacement.
- Reconcile the table before settling. The app reports missing or extra chip value and produces a copyable payment list once the counts balance.
- Settle through the host by default. Prepaid buy-ins and direct player-to-player settlement are also available. Select the host's player entry to exclude payments to themselves.
- Switch sessions from the header. History keeps the five most recent games and shows buy-in totals, rebuy counts, and the host player's profit or loss across balanced games.

## Scan chip stacks (beta)

1. Take a straight-on side photo of one or more stacks, with the sides and bases visible. Leave a little space between stacks and avoid strong reflections.
2. In **Count → Count chips → Scan photo (beta)**, choose the session's chip set and enter the value in k₫ for each chip color you use.
3. Choose your saved photo. For each stack, tap the upper-left and lower-right corners of its visible side. Exclude the top face and the reflection below the stack.
4. Review the colored layer markers and edit the proposed quantities before selecting **Save count**. Gray markers indicate a color the scanner could not classify.

The scanner estimates layer count from the shape of the selected stack and samples color in each layer. It runs offline and does not store the photo with the game. Color values are per session and can be edited separately from the counts.

## Develop in a browser

The Android UI is plain HTML, CSS, and JavaScript. Serve the assets locally and open http://127.0.0.1:8000 in a browser. The browser preview stores its own games in local storage.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory app/assets
```

Run the workflow tests with Node.js 20 or later and npm.

```sh
npm ci
npm test
```

## Build and install a development APK

Use Bash on Linux or macOS (or WSL), JDK 17 or later, `zip`, and the [Android SDK Command-Line Tools](https://developer.android.com/tools/sdkmanager). The build script uses Android SDK Platform 35 and Build Tools 35.0.1. The APK supports Android 7.0 (API 24) or later.

Set `ANDROID_HOME` to your SDK directory. The example uses the default Linux location. On macOS the default is usually `$HOME/Library/Android/sdk`.

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" \
  "platforms;android-35" "build-tools;35.0.1" "platform-tools"

export ANDROID_PLATFORM="$ANDROID_HOME/platforms/android-35"
export APK_BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.1"
./build-apk.sh
```

The script builds and verifies `dist/TableLedger.apk`. With an emulator running or an Android device connected with USB debugging enabled, install it with:

```sh
"$ANDROID_HOME/platform-tools/adb" install -r dist/TableLedger.apk
```

The first development build creates `signing/dev.jks` and later builds reuse it. Android requires the same signing key for in-place updates. A build with a new key cannot replace an APK signed with another key, and uninstalling clears its saved games.

To use an existing signing key, set `APK_KEYSTORE` to its absolute path, `APK_KEY_ALIAS` to its alias, and `APK_KEY_PASSWORD` to an apksigner password source such as `env:TABLE_LEDGER_KEY_PASSWORD`. Signing keys and generated APKs are ignored by Git.

## Source layout

| Path | Contents |
| --- | --- |
| `app/assets/` | App screens, styles, and ledger calculations |
| `app/java/` | Android WebView, local persistence, and clipboard integration |
| `app/res/` and `app/AndroidManifest.xml` | App icon, package metadata, and Android compatibility |
| `build-apk.sh` | Compile, package, sign, and verify the APK |
| `test-workflow.cjs` | Workflow tests for game entry, chip counts, settlement, and history |

## Automated APK releases

Every push to `main` runs the workflow tests, builds and verifies the APK, then attaches `TableLedger.apk` to a [GitHub Release](../../releases) tagged with the commit SHA. You can also run **Build and release APK** manually from the **Actions** tab on `main`. A successful release is kept when the workflow is rerun for the same commit.

For APKs that can update one another in place, add both repository secrets under **Settings → Secrets and variables → Actions**.

| Secret | Value |
| --- | --- |
| `APK_KEYSTORE_BASE64` | A single-line base64 encoding of the signing keystore |
| `APK_KEY_PASSWORD` | The keystore password, also used for the signing key if needed |

Set the optional repository variable `APK_KEY_ALIAS` if your signing alias differs from `tableledger`. Without signing secrets, the workflow still publishes a development APK, but each runner generates its own key. Android requires a matching key to install an APK over an existing copy.
