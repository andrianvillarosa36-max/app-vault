// vault.js: draws the app list (index.html) and the install page (app.html) from apps.js.
(function () {
  "use strict";

  var apps = Array.isArray(window.APPS) ? window.APPS : [];

  // A tiny helper that builds an element. Text is always inserted as text, never as HTML.
  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else node.setAttribute(key, value === true ? "" : value);
    });
    [].concat(children || []).forEach(function (child) {
      if (child !== null && child !== undefined) node.append(child);
    });
    return node;
  }

  // The GitHub repository this site belongs to, worked out from the address of the site:
  // yourname.github.io/app-vault  ->  yourname/app-vault
  function repoName() {
    if (window.VAULT_REPO) return window.VAULT_REPO;
    var host = window.location.hostname;
    if (host.slice(-10) === ".github.io") {
      var user = host.split(".")[0];
      var first = window.location.pathname.split("/").filter(Boolean)[0];
      var isPage = !first || first === "index.html" || first === "app.html";
      return user + "/" + (isPage ? host : first);   // a project site, or the user's own site
    }
    return "YOUR-GITHUB-NAME/app-vault";
  }

  function downloadUrl(release) {
    return String(release.url || "").split("{repo}").join(repoName());
  }

  function installPage(app) {
    return "app.html?id=" + encodeURIComponent(app.id);
  }

  function firstRelease(app) {
    return Array.isArray(app.releases) && app.releases.length ? app.releases[0] : null;
  }

  function prettyDate(text) {
    var date = new Date(text + "T00:00:00");
    if (!text || isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
  }

  // ---------------------------------------------------------------- the list page

  function renderList() {
    var rows = document.getElementById("app-rows");
    if (!rows) return;
    rows.textContent = "";
    if (!apps.length) {
      rows.append(h("tr", {}, h("td", { colspan: "4", class: "empty", text: "No apps yet." })));
      return;
    }

    apps.forEach(function (app) {
      var releases = Array.isArray(app.releases) && app.releases.length ? app.releases : [null];

      releases.forEach(function (release, index) {
        var arch = release && release.architecture ? release.architecture : "-";
        var href = release && release.listOnly && release.url
          ? downloadUrl(release)
          : installPage(app) + (index > 0 ? "&rel=" + index : "");
        var targetAttrs = release && release.listOnly && release.url
          ? { href: href, rel: "noopener" }
          : { href: href };

        var name = h("a", Object.assign({ class: "app-link" }, targetAttrs), [
          h("img", { class: "app-icon", src: app.icon, alt: "", width: "52", height: "52", loading: "lazy" }),
          h("span", { class: "app-name", text: app.name }),
        ]);

        rows.append(h("tr", {}, [
          h("td", {}, name),
          h("td", {}, h("span", { class: "pill", text: release ? release.version : "-" })),
          h("td", {}, h("span", { class: "pill pill-arch", text: arch })),
          h("td", { class: "col-install" },
            h("a", Object.assign({
              class: "btn",
              "aria-label": "Install " + app.name + " (" + arch + ")",
              text: "Install",
            }, targetAttrs))),
        ]));
      });
    });
   }

  // ---------------------------------------------------------------- the install page

  function stepsFor(os) {
    if (os === "Android") {
      return [
        "Tap the download button and wait for the file to finish downloading.",
        "Open the downloaded file. If your phone asks, allow your browser to install apps from this source.",
        "Tap Install, then open the app.",
      ];
    }
    return ["Download the file and open it to install."];
  }

  function noteFor(os) {
    if (os === "Android") {
      return "Your phone may show a Google Play Protect notice, because the app does not come from the Play Store. " +
        "That is normal for apps installed from a website. To update later, download the newest version and install it over the old one.";
    }
    return "";
  }

  function releaseCard(app, release) {
    var meta = [prettyDate(release.date) ? "Updated " + prettyDate(release.date) : "", release.size || ""]
      .filter(Boolean).join(" \u00b7 ");
    var url = downloadUrl(release);
    var button = url
      ? h("a", { class: "btn btn-large", href: url, rel: "noopener", text: release.button || "Download" })
      : h("a", { class: "btn btn-large", "aria-disabled": "true", text: "Coming soon" });
    return h("section", { class: "card release", "aria-labelledby": "install-" + release.os }, [
      h("h2", { id: "install-" + release.os, text: "Install for " + release.os }),
      h("p", { class: "release-version" }, [
        document.createTextNode(release.os + " version "),
        h("strong", { text: release.version }),
      ]),
      button,
      meta ? h("p", { class: "release-meta", text: meta }) : null,
    ]);
  }

  function howCard(release) {
    var steps = Array.isArray(release.steps) && release.steps.length ? release.steps : stepsFor(release.os);
    var note = release.note || noteFor(release.os);
    return h("section", { class: "card how" }, [
      h("h2", { text: "How to install" }),
      h("ol", { class: "steps" }, steps.map(function (text) { return h("li", { text: text }); })),
      note ? h("p", { class: "note", text: note }) : null,
    ]);
  }

  function renderApp() {
    var view = document.getElementById("app-view");
    if (!view) return;
    var id = new URLSearchParams(window.location.search).get("id");
    var app = apps.filter(function (item) { return item.id === id; })[0] || (apps.length === 1 && !id ? apps[0] : null);
    view.textContent = "";

    if (!app) {
      document.title = "App not found \u00b7 APP Vault";
      view.append(h("div", { class: "card missing" }, [
        h("h1", { class: "app-title", text: "App not found" }),
        h("p", { class: "summary", text: "This app is not in APP Vault." }),
        h("a", { class: "btn", href: "index.html", text: "See all apps" }),
      ]));
      return;
    }

    document.title = app.name + " \u00b7 APP Vault";
    var allReleases = Array.isArray(app.releases) ? app.releases : [];
    var releases = allReleases.filter(function (release) { return !release.listOnly; });
    var main = releases[0] || allReleases[0];
    

    view.append(h("header", { class: "app-head" }, [
      h("img", { class: "app-icon", src: app.icon, alt: "", width: "96", height: "96" }),
      h("div", {}, [
        h("h1", { class: "app-title", text: app.name }),
        main ? h("span", { class: "pill", text: "Version " + main.version }) : null,
      ]),
    ]));
    if (app.summary) view.append(h("p", { class: "summary", text: app.summary }));

    releases.forEach(function (release) { view.append(releaseCard(app, release)); });
    if (main) view.append(howCard(main));
    (app.notes || []).forEach(function (text) { view.append(h("p", { class: "note", text: text })); });
  }

  var page = document.body.getAttribute("data-page");
  if (page === "list") renderList();
  else if (page === "app") renderApp();
})();
