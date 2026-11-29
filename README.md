# APP Vault

An app-store style website that lists downloadable apps. It runs on GitHub Pages (free, no server).

## Files (all in one folder, no sub-folders)

| File | What it is |
| --- | --- |
| `index.html` | home page: search, categories, list of apps |
| `app.html` | one app's page: tap a build to select it and see its details, download, description |
| `admin.html`, `admin.js` | the Manage page: form to add apps and upload files |
| `apps.json` | the list of apps (written by the Manage page) |
| `vault.js`, `style.css` | drawing and look |
| `app-vault-logo.svg`, `rian-dormitory.svg` | logos |

Folders `files/` and `icons/` are created by the Manage page when needed.

## Updating from the first version

1. On GitHub open the repository, tap **Add file > Upload files**, select every file above (the ones with the same name are replaced) and **Commit changes**.
2. If your repository still has `apps.js`, delete it (tap it, then the three dots, then **Delete file**). It is not used any more.
3. **Do not replace `apps.json`.** It holds your apps and is changed by the Manage page. Only a brand new site needs the `apps.json` from this folder.

## Using the Manage page

1. Open `https://YOURNAME.github.io/app-vault/admin.html` (or tap **Manage** at the bottom of the home page).
2. Paste a GitHub token (see below) and tap **Connect**.
3. Fill in the form and tap **Upload and publish**. The site shows the change about a minute later.

Typing the name of an app that is already on the site adds a **new build** (version, architecture or OS) to it. In **Apps on the site**:

- **Add version** adds another build to an app.
- **Edit details** changes the app's name, description, category and icon.
- **Edit** (next to a build) changes only that build: OS, architecture, version, date, size, and optionally its file. Leave the file empty to keep the current one.
- **Remove** (a build) and **Delete app** also delete the files on GitHub.

### The token

On github.com: profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens** > **Generate new token**. Pick an expiry, choose **Only select repositories** > `app-vault`, set **Repository permissions > Contents** to **Read and write**, generate and copy it.

The token stays in your browser (only if "Keep me connected" is ticked) and is sent only to GitHub. Anyone who has it can change your site, so never share it. Use **Disconnect this device** on the Manage page to forget it.

## Where files go

1. First choice: a **GitHub Release** (any size up to 2 GB, downloads are free).
2. If the browser blocks that upload, the file is saved in the `files/` folder of the repository instead (up to about 75 MB). Files saved this way stay in the repository's history.

## Rules that keep app updates working

- Always build the app with the **same signing key**. If it changes, phones must uninstall the app first.
- **Never upload your keystore, its password or `export_presets.cfg`** to this public repository.
- Every new version of an Android app needs a **higher Version Code** than the one before.
- Only share apps you have the right to distribute.

## Settings

In `vault.js`, `V.SHOW_LIST_ICONS = false` keeps the list compact. Change it to `true` to show each app's icon in the list.
