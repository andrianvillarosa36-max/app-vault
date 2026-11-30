// vault.js: what the home page (index.html) and an app's page (app.html) show, drawn from apps.json.
// The Manage page (admin.js) uses the helpers at the top as well.
(function () {
  "use strict";

  var V = (window.Vault = window.Vault || {});

  // Whether the app-name area of a card in the list shows the app's icon. Off keeps the list compact.
  V.SHOW_LIST_ICONS = false;

  // ---------------------------------------------------------------- helpers

  // Builds an element. Text is always inserted as text, never as HTML.
  V.h = function (tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else node.setAttribute(key, value === true ? "" : value);
    });
    (function add(list) {
      [].concat(list === undefined ? [] : list).forEach(function (child) {
        if (Array.isArray(child)) add(child);   // lists inside lists are fine
        else if (child !== null && child !== undefined) node.append(child);
      });
    })(children);
    return node;
  };
  var h = V.h;

  // The GitHub repository this site belongs to: yourname.github.io/app-vault -> yourname/app-vault
  V.repoFromAddress = function () {
    var host = window.location.hostname;
    if (host.slice(-10) !== ".github.io") return "";
    var user = host.split(".")[0];
    var first = window.location.pathname.split("/").filter(Boolean)[0];
    var isPage = !first || /\.html?$/.test(first);
    return user + "/" + (isPage ? host : first);
  };

  V.slug = function (text) {
    return String(text || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  };

  V.formatSize = function (bytes) {
    var mb = bytes / 1048576;
    return mb >= 1 ? mb.toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
  };

  V.prettyDate = function (text) {
    var date = new Date(String(text || "") + "T00:00:00");
    if (!text || isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
  };

  V.loadApps = function () {
    return fetch("apps.json?v=" + Date.now(), { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("Could not load the app list (" + response.status + ").");
        return response.json();
      })
      .then(function (data) { return Array.isArray(data.apps) ? data.apps : []; });
  };

  // An app's releases, newest first.
  V.releasesOf = function (app) {
    var list = Array.isArray(app.releases) ? app.releases.slice() : [];
    return list.map(function (release, index) { return { release: release, index: index }; })
      .sort(function (a, b) {
        var da = String(a.release.date || ""), db = String(b.release.date || "");
        return da === db ? a.index - b.index : (da < db ? 1 : -1);
      })
      .map(function (entry) { return entry.release; });
  };

  V.latest = function (app) { return V.releasesOf(app)[0] || null; };

  V.downloadUrl = function (release) {
    return String(release.url || "").split("{repo}").join(V.repoFromAddress());
  };

  V.fileType = function (release) {
    var match = /\.([A-Za-z0-9]+)(?:\?|$)/.exec(String(release.url || ""));
    return match ? match[1].toUpperCase() : "";
  };

  V.installPage = function (app) { return "app.html?id=" + encodeURIComponent(app.id); };

  // ---------------------------------------------------------------- download counts
  // GitHub counts the downloads of each file attached to a Release. Files saved inside the repository have no count.

  var COUNT_KEY = "vault.counts.";
  var COUNT_AGE = 5 * 60 * 1000;   // ask GitHub again after 5 minutes (it limits how often visitors can ask)

  function countsFor(repo) {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(COUNT_KEY + repo)); } catch (e) { /* storage is off */ }
    if (saved && Date.now() - saved.time < COUNT_AGE) return Promise.resolve(saved.counts);
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 4000);   // never hold the page up for long
    return fetch("https://api.github.com/repos/" + repo + "/releases?per_page=100", { signal: stop.signal })
      .then(function (response) {
        if (!response.ok) throw new Error("No counts.");
        return response.json();
      })
      .then(function (releases) {
        var counts = {};
        releases.forEach(function (release) {
          (release.assets || []).forEach(function (asset) {
            counts[String(asset.browser_download_url).toLowerCase()] = asset.download_count;
          });
        });
        try { localStorage.setItem(COUNT_KEY + repo, JSON.stringify({ time: Date.now(), counts: counts })); } catch (e) { /* storage is off */ }
        return counts;
      })
      .catch(function () { return saved ? saved.counts : {}; })   // offline or limit reached: use the last numbers
      .finally(function () { clearTimeout(timer); });
  }

  // Adds "downloads" to every build GitHub has a count for.
  V.addCounts = function (apps) {
    var repos = {};
    apps.forEach(function (app) {
      V.releasesOf(app).forEach(function (release) {
        var match = /^https:\/\/github\.com\/([^\/]+\/[^\/]+)\/releases\/download\//i.exec(V.downloadUrl(release));
        if (match) (repos[match[1]] = repos[match[1]] || []).push(release);
      });
    });
    return Promise.all(Object.keys(repos).map(function (repo) {
      return countsFor(repo).then(function (counts) {
        repos[repo].forEach(function (release) {
          var count = counts[V.downloadUrl(release).toLowerCase()];
          if (typeof count === "number") release.downloads = count;
        });
      });
    })).then(function () { return apps; });
  };

  // "12 downloads" for these builds together, or "" when there is no count.
  function downloadsText(releases) {
    var known = releases.filter(function (r) { return typeof r.downloads === "number"; });
    if (!known.length) return "";
    var total = known.reduce(function (sum, r) { return sum + r.downloads; }, 0);
    return total.toLocaleString("en") + (total === 1 ? " download" : " downloads");
  }

  function categoriesOf(apps) {
    var counts = {};
    apps.forEach(function (app) {
      var name = app.category || "Other";
      counts[name] = (counts[name] || 0) + 1;
    });
    return Object.keys(counts).sort().map(function (name) { return { name: name, count: counts[name] }; });
  }

  function archsOf(app) {
    var seen = [];
    V.releasesOf(app).forEach(function (release) {
      if (release.architecture && seen.indexOf(release.architecture) < 0) seen.push(release.architecture);
    });
    return seen;
  }

  // ---------------------------------------------------------------- the home page

  function renderHome(apps) {
    var grid = document.getElementById("grid");
    var chips = document.getElementById("chips");
    var search = document.getElementById("search");
    var count = document.getElementById("count");
    var state = { query: "", category: "" };

    // Newest release first.
    apps = apps.slice().sort(function (a, b) {
      var la = V.latest(a), lb = V.latest(b);
      var da = la ? String(la.date || "") : "", db = lb ? String(lb.date || "") : "";
      return da === db ? 0 : (da < db ? 1 : -1);
    });

    function matches(app) {
      if (state.category && (app.category || "Other") !== state.category) return false;
      if (!state.query) return true;
      var text = [app.name, app.category, app.description].join(" ").toLowerCase();
      return state.query.split(/\s+/).every(function (word) { return text.indexOf(word) >= 0; });
    }

    function card(app) {
      var release = V.latest(app);
      var tags = [h("li", { class: "tag accent", text: app.category || "Other" })];
      if (release) {
        tags.push(h("li", { class: "tag", text: "v" + release.version }));
        if (release.os) tags.push(h("li", { class: "tag", text: release.os }));
        if (release.size) tags.push(h("li", { class: "tag", text: release.size }));
      }
      var total = downloadsText(V.releasesOf(app));
      if (total) tags.push(h("li", { class: "tag", text: total }));
      var archs = archsOf(app);
      var main = h("a", { class: "card-main", href: V.installPage(app) }, [
        h("h3", { class: "card-name", text: app.name }),
        h("ul", { class: "meta" }, tags),
        app.description ? h("p", { class: "card-desc", text: app.description }) : null,
        archs.length > 1 ? h("p", { class: "card-desc", text: archs.length + " files: " + archs.join(", ") }) : null,
      ]);
      var parts = [];
      if (V.SHOW_LIST_ICONS && app.icon) {
        parts.push(h("img", { class: "card-icon", src: app.icon, alt: "", width: "52", height: "52", loading: "lazy" }));
      }
      parts.push(main);
      parts.push(h("a", { class: "btn", href: V.installPage(app), "aria-label": "Install " + app.name, text: "Install" }));
      return h("article", { class: "app-card" + (parts.length > 2 ? " with-icon" : "") }, parts);
    }

    function draw() {
      var shown = apps.filter(matches);
      grid.textContent = "";
      if (!shown.length) {
        grid.append(h("p", { class: "empty", text: apps.length ? "No apps match your search." : "No apps yet." }));
      } else {
        shown.forEach(function (app) { grid.append(card(app)); });
      }
      count.textContent = shown.length + (shown.length === 1 ? " app" : " apps");
    }

    function drawChips() {
      chips.textContent = "";
      var all = [{ name: "", label: "All" }].concat(categoriesOf(apps).map(function (c) { return { name: c.name, label: c.name }; }));
      if (all.length < 3) return;   // one category (or none): nothing to choose from
      all.forEach(function (entry) {
        var chip = h("button", { class: "chip", type: "button", "aria-pressed": state.category === entry.name ? "true" : "false", text: entry.label });
        chip.addEventListener("click", function () {
          state.category = entry.name;
          drawChips();
          draw();
        });
        chips.append(chip);
      });
    }

    search.addEventListener("input", function () {
      state.query = search.value.trim().toLowerCase();
      draw();
    });
    drawChips();
    draw();
  }

  // ---------------------------------------------------------------- an app's own page

  function stepsFor(os) {
    if (os === "Android") {
      return [
        "Tap Download next to the file you need and wait for it to finish.",
        "Open the downloaded file. If your phone asks, allow your browser to install apps from this source.",
        "Tap Install, then open the app.",
      ];
    }
    return null;
  }

  function stat(value, label) {
    return h("div", { class: "stat" }, [h("b", { text: value }), h("span", { text: label })]);
  }

  // The details of the build that is selected: four boxes, and the information table.
  function statsOf(release) {
    return h("div", { class: "stats" }, [
      stat(release.version, "Version"),
      stat(release.size || "-", "Size"),
      stat(release.os || "-", "OS"),
      stat(V.prettyDate(release.date) || "-", "Updated"),
    ]);
  }

  function infoOf(app, release) {
    var rows = [
      ["App name", app.name],
      ["Category", app.category || "Other"],
      ["Version", release.version],
      ["Size", release.size || "-"],
      ["OS", release.os || "-"],
      ["Architecture", release.architecture || "-"],
      ["Release date", V.prettyDate(release.date) || "-"],
      ["File type", V.fileType(release) || "-"],
    ];
    if (typeof release.downloads === "number") rows.push(["Downloads", release.downloads.toLocaleString("en")]);
    return h("section", { class: "panel" }, [
      h("h2", { text: "Information" }),
      h("table", { class: "info" }, h("tbody", {}, rows.map(function (row) {
        return h("tr", {}, [h("th", { scope: "row", text: row[0] }), h("td", { text: row[1] })]);
      }))),
    ]);
  }

  function renderApp(apps) {
    var view = document.getElementById("view");
    var id = new URLSearchParams(window.location.search).get("id");
    var app = apps.filter(function (item) { return item.id === id; })[0] || (!id && apps.length === 1 ? apps[0] : null);
    view.textContent = "";

    if (!app) {
      document.title = "App not found \u00b7 APP Vault";
      view.append(h("div", { class: "panel missing" }, [
        h("h1", { class: "app-title", text: "App not found" }),
        h("p", { class: "hint", text: "This app is not in APP Vault." }),
        h("a", { class: "btn", href: "index.html", text: "See all apps" }),
      ]));
      return;
    }

    document.title = app.name + " \u00b7 APP Vault";
    var releases = V.releasesOf(app);
    // With one build there is nothing to choose, so it is selected. With several, nothing is until one is tapped.
    var selected = releases.length === 1 ? releases[0] : null;

    view.append(h("p", { class: "crumbs" }, [
      h("a", { href: "index.html", text: "Apps" }),
      document.createTextNode(" / "),
      document.createTextNode(app.name),
    ]));

    var icon = app.icon
      ? h("img", { class: "icon", src: app.icon, alt: "", width: "96", height: "96" })
      : h("div", { class: "letter", "aria-hidden": "true", text: (app.name || "?").charAt(0).toUpperCase() });
    view.append(h("header", { class: "app-head" }, [
      icon,
      h("div", {}, [
        h("h1", { class: "app-title", text: app.name }),
        h("ul", { class: "meta" }, [
          h("li", { class: "tag accent", text: app.category || "Other" }),
          downloadsText(releases) ? h("li", { class: "tag", text: downloadsText(releases) }) : null,
        ]),
      ]),
    ]));

    // The download list. Tapping a build selects it; tapping it again clears the selection.
    var rows = [];
    var files = h("div", { class: "files" });
    releases.forEach(function (release) {
      var title = [release.os, release.architecture].filter(Boolean).join(" \u00b7 ") || "File";
      var detail = ["Version " + release.version, release.size, V.prettyDate(release.date), downloadsText([release])].filter(Boolean).join(" \u00b7 ");
      var url = V.downloadUrl(release);
      var pick = h("button", { class: "pick", type: "button", "aria-pressed": "false" }, [
        h("span", { class: "check", "aria-hidden": "true" }),
        h("span", { class: "file-text" }, [h("b", { text: title }), h("small", { text: detail })]),
      ]);
      var download = url
        ? h("a", { class: "btn", href: url, rel: "noopener", download: "", text: "Download" })
        : h("a", { class: "btn", "aria-disabled": "true", text: "Soon" });
      var row = h("div", { class: "file" }, [pick, download]);
      row.addEventListener("click", function (event) {
        if (event.target.closest && event.target.closest("a")) return;   // the Download button only downloads
        selected = selected === release ? null : release;
        refresh();
      });
      rows.push({ release: release, row: row, pick: pick });
      files.append(row);
    });

    var panel = h("section", { class: "panel", "aria-labelledby": "dl-title" }, [h("h2", { id: "dl-title", text: "Download" })]);
    panel.append(releases.length ? files : h("p", { class: "hint", text: "No files yet." }));
    var pickHint = releases.length > 1 ? h("p", { class: "hint", text: "Tap a file to see its details." }) : null;
    if (pickHint) panel.append(pickHint);
    var androidCount = releases.filter(function (r) { return r.os === "Android"; }).length;
    if (androidCount > 1) {
      panel.append(h("p", { class: "hint" }, [
        h("strong", { text: "Which one? " }),
        document.createTextNode("arm64-v8a fits most phones made after 2017. armeabi-v7a is for older 32-bit phones. If you are not sure, try arm64-v8a."),
      ]));
    }
    if (releases.some(function (r) { return r.os === "iOS"; })) {
      panel.append(h("p", { class: "hint", text: "iPhones cannot install an app straight from a website." }));
    }
    view.append(panel);

    var statsBox = h("div", {});
    view.append(statsBox);
    if (app.description) {
      view.append(h("section", { class: "panel" }, [h("h2", { text: "About" }), h("p", { class: "about", text: app.description })]));
    }
    var infoBox = h("div", {});
    view.append(infoBox);

    var steps = releases.some(function (r) { return r.os === "Android"; }) ? stepsFor("Android") : null;
    if (steps) {
      view.append(h("section", { class: "panel" }, [
        h("h2", { text: "How to install on Android" }),
        h("ol", { class: "steps" }, steps.map(function (text) { return h("li", { text: text }); })),
        h("p", { class: "hint", text: "Your phone may show a Google Play Protect notice, because the app does not come from the Play Store. That is normal for apps installed from a website. To update later, download the newest version and install it over the old one." }),
      ]));
    }

    // Shows the selection and the details of the selected build only.
    function refresh() {
      rows.forEach(function (entry) {
        var on = entry.release === selected;
        entry.row.classList.toggle("selected", on);
        entry.pick.setAttribute("aria-pressed", on ? "true" : "false");
      });
      statsBox.textContent = "";
      infoBox.textContent = "";
      if (pickHint) pickHint.hidden = !!selected;
      if (selected) {
        statsBox.append(statsOf(selected));
        infoBox.append(infoOf(app, selected));
      }
    }
    refresh();
  }

  // ---------------------------------------------------------------- start

  var page = document.body.getAttribute("data-page");
  if (page === "home" || page === "app") {
    V.loadApps().then(V.addCounts).then(function (apps) {
      if (page === "home") renderHome(apps);
      else renderApp(apps);
    }).catch(function (error) {
      var target = document.getElementById(page === "home" ? "grid" : "view");
      if (target) {
        target.textContent = "";
        target.append(h("p", { class: "empty", text: String(error && error.message ? error.message : error) }));
      }
    });
  }
})();
