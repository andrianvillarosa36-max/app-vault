# APP Vault

A small website that lists downloadable apps. It runs on GitHub Pages (free, no server).

Files (all in one folder, no sub-folders):

- `index.html` the app list (logo, "APP Vault", table of apps)
- `app.html` the install page of one app
- `apps.js` the list of apps and their versions: the only file you edit
- `vault.js`, `style.css` drawing and look
- `app-vault-logo.svg`, `rian-dormitory.svg` the logos

## 1. Put the site online (once)

1. On github.com create a new repository named `app-vault`. Make it **Public**.
2. Open the repository, tap **Add file > Upload files**, select all the files above and tap **Commit changes**.
3. Open **Settings > Pages**. Under "Build and deployment" choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute the site is at `https://YOURNAME.github.io/app-vault/`.

## 2. Publish the app (every version)

1. In Godot, Project > Export > Android: set **Version Code** higher than any build already installed on phones (if unsure, use 2 for the first public version) and **Version Name** `1.0.0`. Export the APK.
2. Rename the exported file to exactly `Rian-Dormitory.apk`.
3. On GitHub open **Releases > Create a new release**. Tag: `v1.0.0`. Attach `Rian-Dormitory.apk`. Tap **Publish release**.
4. Open `apps.js` on GitHub (pencil icon) and change `version` and `date` to match. Commit. The site updates by itself.

The Install button always downloads the newest release's `Rian-Dormitory.apk`, so the link never has to change.

## Rules that keep updates working

- Always export with the **same signing key** (keystore). If it changes, phones must uninstall the app first.
- **Never upload your keystore, its password or `export_presets.cfg`** to this public repository.
- Every new version needs a **higher Version Code** than the one before.

## Adding another app

Copy the whole `{ ... }` entry in `apps.js`, change `id`, `name`, `icon`, `summary`, the version and the file name in `url`, and upload the app's logo next to the other files.
