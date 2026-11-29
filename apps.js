// apps.js: the list of apps on APP Vault. To add an app, copy one entry and change it.
// To publish a new version of an app, change its "version" and "date" (see README.md).
//
// "url" is where the Install button downloads from. {repo} becomes your GitHub name and repository
// automatically (for example yourname/app-vault), so the link below always points to the newest
// release that has a file named exactly like the one in the link.
window.APPS = [
  {
    id: "rian-dormitory",                      // used in the address: app.html?id=rian-dormitory
    name: "Rian Dormitory",
    icon: "rian-dormitory.svg",
    summary: "The Rian Dormitory app: monthly dues and receipts, announcements and messages for residents, and a management dashboard for the admin.",
    notes: [
      "New residents register with their Student ID, then wait for the admin to approve the account.",
    ],
    releases: [
      {
        os: "Android",
        version: "1.0.0",
        architecture: "arm64-v8a",
        date: "2026-11-29",                    // when this version came out (year-month-day), or "" to hide it
        size: "32.2MB",                              // for example "52 MB", or "" to hide it
        url: "https://github.com/andrianvillarosa36-max/app-vault/releases/download/v1.0.0/Rian-Dormitory.apk",
        button: "Download APK",
      },
      {
        os: "Android",
        version: "1.0.0",
        architecture: "armeabi-v7a",
        listOnly: true,
        date: "2026-11-29",
        size: "36.1MB",
        url: "https://github.com/andrianvillarosa36-max/app-vault/releases/download/v1.0.0armeabi-v7a/Rian-Dormitory.apk",
        button: "Download APK",
      },
    ],
  },
];

// Only if the site is on your own web address instead of github.io, write the repository here, for example:
// window.VAULT_REPO = "yourname/app-vault";
