// admin.js: the Manage page. It saves apps by changing the GitHub repository this site lives in:
//   - the details go into apps.json (a commit),
//   - the app file goes into a GitHub Release (or, if the browser blocks that, into the files/ folder),
//   - an icon goes into the icons/ folder.
// It talks only to api.github.com and uploads.github.com, with a token the person pastes in.
(function () {
  "use strict";

  var V = window.Vault;
  var h = V.h;

  var TOKEN_KEY = "vault.token";
  var REPO_KEY = "vault.repo";
  var MAX_REPO_FILE = 25 * 1024 * 1024;   // the biggest file the fallback (saving inside the repository) is asked to carry
  var DEFAULT_CATEGORIES = ["Education", "Lifestyle", "Productivity", "Social", "Tools", "Utilities", "Games", "Other"];
  var ARCHITECTURES = {
    Android: ["arm64-v8a", "armeabi-v7a", "x86_64", "x86", "universal"],
    iOS: ["arm64"],
    Windows: ["x64", "x86", "arm64"],
    macOS: ["Apple silicon", "Intel", "universal"],
    Linux: ["x64", "arm64"],
    Other: ["universal"],
  };

  // mode: "release" adds an app or a build, "edit" changes an app's details, "build" changes one build.
  var S = { repo: "", token: "", apps: [], busy: false, mode: "release", editId: "", editUrl: "" };
  var lastNote = "";   // something worth telling the person after a save (for example a file that could not be removed)

  function $(id) { return document.getElementById(id); }

  // ---------------------------------------------------------------- small helpers

  function utf8ToB64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function b64ToUtf8(base64) {
    var binary = atob(String(base64).replace(/\s/g, ""));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(",").pop()); };
      reader.onerror = function () { reject(new Error("The file could not be read.")); };
      reader.readAsDataURL(file);
    });
  }

  function clean(part) {
    return String(part || "").trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function extensionOf(name) {
    var match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ""));
    return match ? match[1].toLowerCase() : "bin";
  }

  function problem(message, status, network, json) {
    var error = new Error(message);
    error.status = status || 0;
    error.network = !!network;
    error.json = json || null;
    return error;
  }

  function explain(status, json) {
    var detail = json && json.message ? String(json.message) : "";
    if (status === 401) return "GitHub did not accept the token. It may have expired or been copied wrongly.";
    if (status === 403) return "GitHub refused. The token needs \"Contents: Read and write\" on this repository" + (detail ? " (" + detail + ")." : ".");
    if (status === 404) return "GitHub could not find that. Check the repository name, and that the token can see it.";
    if (status === 409) return "The data changed while saving. Please try again.";
    if (status === 422) return detail === "Validation Failed" && json.errors && json.errors[0] && json.errors[0].code === "already_exists"
      ? "A release with this name already exists. Change the version, or remove the old one first."
      : "GitHub did not accept this: " + (detail || "validation failed") + ".";
    return "GitHub answered with an error (" + status + ")" + (detail ? ": " + detail : "") + ".";
  }

  // ---------------------------------------------------------------- GitHub

  async function api(method, path, body) {
    var headers = { Authorization: "Bearer " + S.token, Accept: "application/vnd.github+json" };
    var init = { method: method, headers: headers };
    if (body !== undefined) {
      init.body = typeof Blob !== "undefined" && body instanceof Blob ? body : JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    var response;
    try {
      response = await fetch("https://api.github.com/repos/" + S.repo + path, init);
    } catch (e) {
      throw problem("Could not reach GitHub. Check your internet connection.", 0, true);
    }
    var json = null;
    if (response.status !== 204) {
      try { json = await response.json(); } catch (e) { json = null; }
    }
    if (!response.ok) throw problem(explain(response.status, json), response.status, false, json);
    return json;
  }

  async function readData() {
    try {
      var file = await api("GET", "/contents/apps.json?t=" + Date.now());
      var data = JSON.parse(b64ToUtf8(file.content));
      return { apps: Array.isArray(data.apps) ? data.apps : [], sha: file.sha };
    } catch (e) {
      if (e.status === 404) return { apps: [], sha: "" };
      throw e;
    }
  }

  async function writeData(apps, sha, message) {
    var body = { message: message, content: utf8ToB64(JSON.stringify({ apps: apps }, null, 2) + "\n") };
    if (sha) body.sha = sha;
    return api("PUT", "/contents/apps.json", body);
  }

  // Reads the newest apps.json, lets `change` edit it, and saves it again (trying again if someone saved in between).
  async function mutate(change, message) {
    for (var attempt = 0; attempt < 3; attempt++) {
      var data = await readData();
      change(data.apps);
      try {
        await writeData(data.apps, data.sha, message);
        S.apps = data.apps;
        return;
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt < 2) continue;
        throw e;
      }
    }
  }

  // Sends a file to GitHub's upload address. XMLHttpRequest, because it reports how far the upload is.
  function uploadAsset(uploadUrl, file, name, onProgress) {
    return new Promise(function (resolve, reject) {
      var request = new XMLHttpRequest();
      request.open("POST", String(uploadUrl).replace(/\{[^}]*\}$/, "") + "?name=" + encodeURIComponent(name));
      request.setRequestHeader("Authorization", "Bearer " + S.token);
      request.setRequestHeader("Accept", "application/vnd.github+json");
      request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      if (request.upload) {
        request.upload.onprogress = function (event) {
          if (event.lengthComputable) onProgress(event.loaded / event.total);
        };
      }
      request.onerror = function () { reject(problem("The browser blocked the upload to GitHub.", 0, true)); };
      request.ontimeout = request.onerror;
      request.onload = function () {
        var json = null;
        try { json = JSON.parse(request.responseText); } catch (e) { json = null; }
        if (request.status >= 200 && request.status < 300) resolve(json);
        else reject(problem(explain(request.status, json), request.status, false, json));
      };
      request.send(file);
    });
  }

  // First choice: a GitHub Release (no size worries, free downloads).
  async function storeViaRelease(file, filename, tag, title, onProgress) {
    var release = await api("POST", "/releases", { tag_name: tag, name: title, body: "Uploaded with APP Vault.", draft: true, prerelease: false });
    try {
      await uploadAsset(release.upload_url, file, filename, onProgress);
    } catch (e) {
      try { await api("DELETE", "/releases/" + release.id); } catch (ignored) { /* the half-made release is left for the person to remove */ }
      throw e;
    }
    await api("PATCH", "/releases/" + release.id, { draft: false });
    return { url: "https://github.com/" + S.repo + "/releases/download/" + tag + "/" + filename, tag: tag };
  }

  // Second choice, when the browser blocks the upload address: the file goes into the repository itself.
  async function storeInRepo(file, filename) {
    if (file.size > MAX_REPO_FILE) {
      throw problem("This file (" + V.formatSize(file.size) + ") is too big to upload from this page. " +
        "Upload it on the repository's Releases page, then paste its download link into the form.", 0, false);
    }
    var path = "files/" + filename;
    var base64 = await fileToBase64(file);
    var sha = "";
    try {
      var existing = await api("GET", "/contents/" + path + "?t=" + Date.now());
      sha = existing.sha;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    var parts = ['{"message":' + JSON.stringify("Add " + filename) + (sha ? ',"sha":"' + sha + '"' : "") + ',"content":"', base64, '"}'];
    await api("PUT", "/contents/" + path, new Blob(parts, { type: "application/json" }));
    return { url: path, path: path };
  }

  // A small square PNG made from the picked image.
  async function prepareIcon(file) {
    var url = URL.createObjectURL(file);
    try {
      var image = new Image();
      await new Promise(function (resolve, reject) {
        image.onload = resolve;
        image.onerror = function () { reject(new Error("That image could not be opened.")); };
        image.src = url;
      });
      var side = Math.min(image.naturalWidth || 256, image.naturalHeight || 256) || 256;
      var canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      var context = canvas.getContext("2d");
      context.drawImage(image, ((image.naturalWidth || side) - side) / 2, ((image.naturalHeight || side) - side) / 2, side, side, 0, 0, 256, 256);
      return await new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error("The icon could not be made.")); }, "image/png");
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function storeIcon(blob, id) {
    var path = "icons/" + id + "-" + Date.now().toString(36) + ".png";
    var parts = ['{"message":' + JSON.stringify("Add icon for " + id) + ',"content":"', await fileToBase64(blob), '"}'];
    await api("PUT", "/contents/" + path, new Blob(parts, { type: "application/json" }));
    return path;
  }

  // Removes what a release (or an icon) left on GitHub. Returns a short note when something could not be removed.
  async function removeStored(item) {
    if (item.external) return "";   // added by link: the person manages that file
    try {
      var tag = item.tag;
      if (!tag) {
        var match = /\/releases\/download\/([^/]+)\//.exec(String(item.url || ""));
        if (match) tag = decodeURIComponent(match[1]);
      }
      if (tag) {
        try {
          var release = await api("GET", "/releases/tags/" + encodeURIComponent(tag));
          await api("DELETE", "/releases/" + release.id);
        } catch (e) {
          if (e.status !== 404) throw e;
        }
        try { await api("DELETE", "/git/refs/tags/" + encodeURIComponent(tag)); } catch (e) { /* the tag may not exist */ }
        return "";
      }
      var path = item.path || (/^(files|icons)\//.test(String(item.url || "")) ? item.url : "");
      if (path) {
        var file = await api("GET", "/contents/" + path + "?t=" + Date.now());
        await api("DELETE", "/contents/" + path, { message: "Remove " + path, sha: file.sha });
      }
      return "";
    } catch (e) {
      return "A file on GitHub could not be removed (" + e.message + ") You can delete it from the repository by hand.";
    }
  }

  // ---------------------------------------------------------------- the form

  function readForm() {
    var file = $("f-file").files[0] || null;
    var icon = $("f-icon").files[0] || null;
    return {
      name: $("f-name").value.trim(),
      description: $("f-desc").value.trim(),
      category: $("f-cat").value.trim(),
      os: $("f-os").value,
      architecture: $("f-arch").value.trim(),
      version: $("f-version").value.trim(),
      date: $("f-date").value,
      size: $("f-size").value.trim(),
      file: file,
      link: $("f-link").value.trim(),
      icon: icon,
    };
  }

  function validate(v) {
    if (S.mode !== "build") {
      if (!v.name) return "Enter the app name.";
      if (!V.slug(v.name)) return "The app name needs some letters or numbers.";
    }
    if (S.mode === "edit") return "";
    if (!/^[0-9A-Za-z][0-9A-Za-z._+-]{0,19}$/.test(v.version)) return "Enter the app version, for example 1.0.0.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return "Pick the release date.";
    if (v.file && v.link) return "Use either an app file or a download link, not both.";
    if (v.link && !/^https:\/\/\S+$/.test(v.link)) return "The download link must start with https://";
    if (S.mode === "release" && !v.file && !v.link) return "Choose the app file or paste a download link.";
    return "";
  }

  function say(id, text, kind) {
    var box = $(id);
    box.hidden = !text;
    box.textContent = text || "";
    box.className = "notice" + (kind ? " " + kind : "");
  }

  function fillLists() {
    var names = $("dl-names");
    names.textContent = "";
    S.apps.forEach(function (app) { names.append(h("option", { value: app.name })); });
    var categories = DEFAULT_CATEGORIES.slice();
    S.apps.forEach(function (app) {
      if (app.category && categories.indexOf(app.category) < 0) categories.unshift(app.category);
    });
    var list = $("dl-cats");
    list.textContent = "";
    categories.forEach(function (name) { list.append(h("option", { value: name })); });
  }

  function fillArchitectures() {
    var list = $("dl-arch");
    list.textContent = "";
    (ARCHITECTURES[$("f-os").value] || []).forEach(function (name) { list.append(h("option", { value: name })); });
  }

  function existingFor(name) {
    var id = V.slug(name);
    return id ? S.apps.filter(function (app) { return app.id === id; })[0] || null : null;
  }

  function setMode(mode, app, release) {
    S.mode = mode;
    S.editId = mode !== "release" && app ? app.id : "";
    S.editUrl = mode === "build" && release ? release.url : "";
    $("app-fields").hidden = mode === "build";        // a build has no name, description or category of its own
    $("release-fields").hidden = mode === "edit";     // an app's details have no version, size or file
    $("f-file-note").hidden = mode !== "build";
    $("f-go").textContent = mode === "edit" ? "Save details" : (mode === "build" ? "Save changes" : "Upload and publish");
    $("f-cancel").hidden = mode === "release";
    $("f-cancel").textContent = mode === "build" ? "Cancel" : "Cancel editing";
    $("form-title").textContent = mode === "edit" ? "Edit app details" : (mode === "build" ? "Edit a build" : "Add an app or a new version");
    if (mode === "edit" && app) {
      say("mode-note", "Editing the details of " + app.name + ". Its builds are not changed.", "");
    } else if (mode === "build" && app && release) {
      say("mode-note", "Editing " + app.name + " \u00b7 " + [release.os, release.architecture, "v" + release.version].filter(Boolean).join(" \u00b7 ") + ". Only this build changes.", "");
    } else {
      say("mode-note", "", "");
    }
    if (app && mode === "edit") {
      $("f-name").value = app.name || "";
      $("f-desc").value = app.description || "";
      $("f-cat").value = app.category || "";
    }
    if (app && release && mode === "build") {
      $("f-os").value = ARCHITECTURES[release.os] ? release.os : "Other";
      fillArchitectures();
      $("f-arch").value = release.architecture || "";
      $("f-version").value = release.version || "";
      $("f-date").value = release.date || today();
      $("f-size").value = release.size || "";
    }
  }

  function resetForm() {
    $("form").reset();
    $("f-date").value = today();
    $("f-os").value = "Android";
    fillArchitectures();
    setMode("release");
    say("f-message", "");
  }

  function noteExisting() {
    if (S.mode !== "release") return;
    var app = existingFor($("f-name").value);
    if (app) {
      if (!$("f-desc").value) $("f-desc").value = app.description || "";
      if (!$("f-cat").value) $("f-cat").value = app.category || "";
      say("mode-note", "This app is already on the site. The upload is added as a new version of " + app.name + ".", "");
    } else {
      say("mode-note", "");
    }
  }

  // ---------------------------------------------------------------- saving

  var progressItems = [];

  function startProgress(labels) {
    var list = $("progress");
    list.textContent = "";
    progressItems = labels.map(function (label) {
      var item = h("li", { text: label });
      list.append(item);
      return item;
    });
    $("progress-panel").hidden = false;
    $("bar").hidden = true;
    $("progress-note").hidden = true;
    return { now: function (i) { progressItems[i].className = "now"; }, done: function (i) { progressItems[i].className = "done"; }, fail: function (i) { progressItems[i].className = "fail"; } };
  }

  function setBar(fraction) {
    var bar = $("bar");
    bar.hidden = false;
    bar.firstElementChild.style.width = Math.round(fraction * 100) + "%";
  }

  function setBusy(busy) {
    S.busy = busy;
    $("f-go").disabled = busy;
  }

  // Puts the file on GitHub: a Release first, the repository's files/ folder if the browser blocks that.
  async function storeFile(file, filename, tag, title) {
    try {
      return await storeViaRelease(file, filename, tag, title, setBar);
    } catch (e) {
      if (!e.network) throw e;
      var note = $("progress-note");
      note.hidden = false;
      note.textContent = "The browser blocked the direct upload, so the file is being saved inside the repository instead.";
      return await storeInRepo(file, filename);
    }
  }

  async function saveRelease(v) {
    var id = V.slug(v.name);
    var existing = existingFor(v.name);
    var architecture = v.architecture || "universal";
    if (existing && (existing.releases || []).some(function (r) { return r.os === v.os && r.architecture === architecture && r.version === v.version; })) {
      throw problem("This version already exists for " + v.os + " " + architecture + ". Change the version or remove the old one first.", 0, false);
    }
    var labels = [v.link ? "Using your link" : "Uploading the file"].concat(v.icon ? ["Saving the icon"] : [], ["Saving the app details"]);
    var steps = startProgress(labels);
    var step = 0;

    steps.now(step);
    var stored = { url: v.link, external: true };
    if (v.file) {
      var base = [id, v.version, v.os, architecture].map(clean).join("-").toLowerCase();
      var filename = base + "." + extensionOf(v.file.name);
      stored = await storeFile(v.file, filename, base, v.name + " " + v.version + " (" + v.os + " " + architecture + ")");
      setBar(1);
    }
    steps.done(step++);

    var iconPath = "";
    if (v.icon) {
      steps.now(step);
      iconPath = await storeIcon(await V.admin.prepareIcon(v.icon), id);
      steps.done(step++);
    }

    steps.now(step);
    var release = { os: v.os, architecture: architecture, version: v.version, size: v.size || (v.file ? V.formatSize(v.file.size) : ""), date: v.date, url: stored.url };
    if (v.file) release.sizeBytes = v.file.size;
    if (stored.external) release.external = true;
    if (stored.tag) release.tag = stored.tag;
    if (stored.path) release.path = stored.path;
    await mutate(function (apps) {
      var app = apps.filter(function (a) { return a.id === id; })[0];
      if (!app) {
        app = { id: id, name: v.name, description: "", category: "Other", releases: [] };
        apps.push(app);
      }
      app.name = v.name;
      app.description = v.description;
      app.category = v.category || "Other";
      if (iconPath) app.icon = iconPath;
      app.releases = (app.releases || []).filter(function (r) { return !(r.os === v.os && r.architecture === architecture && r.version === v.version); });
      app.releases.unshift(release);
    }, "Add " + v.name + " " + v.version + " (" + v.os + ")");
    steps.done(step);
    return id;
  }

  async function saveEdit(v) {
    var id = S.editId;
    var steps = startProgress(v.icon ? ["Saving the icon", "Saving the app details"] : ["Saving the app details"]);
    var step = 0;
    var iconPath = "";
    if (v.icon) {
      steps.now(step);
      iconPath = await storeIcon(await V.admin.prepareIcon(v.icon), id);
      steps.done(step++);
    }
    steps.now(step);
    await mutate(function (apps) {
      var app = apps.filter(function (a) { return a.id === id; })[0];
      if (!app) throw problem("That app is no longer on the site.", 0, false);
      app.name = v.name;
      app.description = v.description;
      app.category = v.category || "Other";
      if (iconPath) app.icon = iconPath;
    }, "Edit " + v.name);
    steps.done(step);
    return id;
  }

  // Changes one build: its OS, architecture, version, date and size, and (only if a file is chosen) its file.
  async function saveBuild(v) {
    var id = S.editId;
    var url = S.editUrl;
    var app = S.apps.filter(function (a) { return a.id === id; })[0];
    var old = app ? (app.releases || []).filter(function (r) { return r.url === url; })[0] : null;
    if (!old) throw problem("That build is no longer on the site.", 0, false);
    var architecture = v.architecture || "universal";
    var clash = app.releases.some(function (r) { return r !== old && r.os === v.os && r.architecture === architecture && r.version === v.version; });
    if (clash) throw problem("Another build of " + app.name + " already has this OS, architecture and version.", 0, false);

    var steps = startProgress(v.file ? ["Uploading the new file", "Saving the changes"] : ["Saving the changes"]);
    var step = 0;
    var stored = null;
    if (v.file) {
      steps.now(step);
      // a new name each time, so the new file never clashes with the old one
      var base = [id, v.version, v.os, architecture, Date.now().toString(36)].map(clean).join("-").toLowerCase();
      var filename = base + "." + extensionOf(v.file.name);
      stored = await storeFile(v.file, filename, base, app.name + " " + v.version + " (" + v.os + " " + architecture + ")");
      setBar(1);
      steps.done(step++);
    } else if (v.link && v.link !== old.url) {
      stored = { url: v.link, external: true };
    }

    steps.now(step);
    var size = v.size || (v.file ? V.formatSize(v.file.size) : old.size || "");
    await mutate(function (apps) {
      var found = apps.filter(function (a) { return a.id === id; })[0];
      var build = found ? (found.releases || []).filter(function (r) { return r.url === url; })[0] : null;
      if (!build) throw problem("That build is no longer on the site.", 0, false);
      build.os = v.os;
      build.architecture = architecture;
      build.version = v.version;
      build.date = v.date;
      build.size = size;
      if (stored) {
        build.url = stored.url;
        if (v.file) build.sizeBytes = v.file.size;
        else delete build.sizeBytes;
        delete build.external;
        if (stored.external) build.external = true;
        delete build.tag;
        delete build.path;
        if (stored.tag) build.tag = stored.tag;
        if (stored.path) build.path = stored.path;
      }
    }, "Edit " + app.name + " " + v.version + " (" + v.os + " " + architecture + ")");
    steps.done(step);
    if (stored) lastNote = await removeStored(old);   // the replaced file is deleted from GitHub
    return id;
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (S.busy) return;
    var v = readForm();
    var message = validate(v);
    if (message) {
      say("f-message", message, "bad");
      return;
    }
    say("f-message", "");
    setBusy(true);
    try {
      lastNote = "";
      var id = S.mode === "edit" ? await saveEdit(v) : (S.mode === "build" ? await saveBuild(v) : await saveRelease(v));
      resetForm();
      say("f-message", "Saved. The site shows it in about a minute." + (lastNote ? " " + lastNote : ""), lastNote ? "bad" : "good");
      $("f-message").append(h("a", { href: V.installPage({ id: id }), text: " Open its page" }));
      fillLists();
      drawList();
    } catch (e) {
      var failed = $("progress").querySelector(".now");
      if (failed) failed.className = "fail";
      say("f-message", e && e.message ? e.message : String(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------- the list of apps

  function drawList() {
    var box = $("manage-list");
    box.textContent = "";
    if (!S.apps.length) {
      box.append(h("p", { class: "hint", text: "No apps yet. Add the first one with the form above." }));
      return;
    }
    S.apps.forEach(function (app) {
      var actions = h("div", { class: "actions" }, [
        button("Add version", "ghost small", function () { startVersionFor(app); }),
        button("Edit details", "ghost small", function () { startEditing(app); }),
        button("Delete app", "danger small", function () { deleteApp(app); }),
      ]);
      var releases = V.releasesOf(app).map(function (release) {
        var label = [release.os, release.architecture, "v" + release.version, release.size].filter(Boolean).join(" \u00b7 ");
        return h("div", { class: "manage-rel" }, [
          h("span", { text: label }),
          h("div", { class: "actions" }, [
            button("Edit", "ghost small", function () { startEditingBuild(app, release); }),
            button("Remove", "danger small", function () { deleteRelease(app, release); }),
          ]),
        ]);
      });
      box.append(h("div", { class: "manage-app" }, [
        h("header", {}, [h("h3", { text: app.name + " \u00b7 " + (app.category || "Other") }), actions]),
        releases.length ? releases : h("p", { class: "hint", text: "No files yet." }),
      ]));
    });
  }

  function button(text, kind, onClick) {
    var node = h("button", { class: "btn " + kind, type: "button", text: text });
    node.addEventListener("click", onClick);
    return node;
  }

  function startVersionFor(app) {
    resetForm();
    $("f-name").value = app.name;
    $("f-desc").value = app.description || "";
    $("f-cat").value = app.category || "";
    noteExisting();
    $("form-panel").scrollIntoView({ behavior: "smooth" });
    $("f-version").focus();
  }

  function startEditing(app) {
    resetForm();
    setMode("edit", app);
    $("form-panel").scrollIntoView({ behavior: "smooth" });
  }

  function startEditingBuild(app, release) {
    resetForm();
    setMode("build", app, release);
    $("form-panel").scrollIntoView({ behavior: "smooth" });
  }

  async function deleteRelease(app, release) {
    if (S.busy || !window.confirm("Remove " + [release.os, release.architecture, "version " + release.version].filter(Boolean).join(" ") + " of " + app.name + (release.external ? "? The file stays on GitHub." : "? The file is deleted too."))) return;
    setBusy(true);
    try {
      await mutate(function (apps) {
        var found = apps.filter(function (a) { return a.id === app.id; })[0];
        if (!found) return;
        found.releases = (found.releases || []).filter(function (r) { return r.url !== release.url; });
      }, "Remove " + app.name + " " + release.version);
      var note = await removeStored(release);
      say("f-message", note || "Removed.", note ? "bad" : "good");
    } catch (e) {
      say("f-message", e.message, "bad");
    } finally {
      setBusy(false);
      fillLists();
      drawList();
    }
  }

  async function deleteApp(app) {
    if (S.busy || !window.confirm("Delete " + app.name + " and all its files? This cannot be undone.")) return;
    setBusy(true);
    try {
      await mutate(function (apps) {
        for (var i = apps.length - 1; i >= 0; i--) if (apps[i].id === app.id) apps.splice(i, 1);
      }, "Delete " + app.name);
      var notes = [];
      for (var i = 0; i < (app.releases || []).length; i++) {
        var result = await removeStored(app.releases[i]);
        if (result) notes.push(result);
      }
      if (/^icons\//.test(String(app.icon || ""))) {
        var iconNote = await removeStored({ path: app.icon });
        if (iconNote) notes.push(iconNote);
      }
      say("f-message", notes.length ? notes.join(" ") : "Deleted.", notes.length ? "bad" : "good");
    } catch (e) {
      say("f-message", e.message, "bad");
    } finally {
      setBusy(false);
      fillLists();
      drawList();
    }
  }

  // ---------------------------------------------------------------- connecting

  async function connect(repo, token, keep) {
    S.repo = repo;
    S.token = token;
    var info = await api("GET", "");
    if (info && info.permissions && info.permissions.push === false) {
      throw problem("The token can read this repository but not change it. Give it \"Contents: Read and write\".", 403, false);
    }
    var data = await readData();
    S.apps = data.apps;
    try {
      if (keep) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(REPO_KEY, repo);
      }
    } catch (e) { /* storage may be turned off: the person just connects again next time */ }
    $("connect-panel").hidden = true;
    $("manager").hidden = false;
    $("connected-note").textContent = "Connected to " + repo + ".";
    fillLists();
    fillArchitectures();
    resetForm();
    drawList();
  }

  function disconnect() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* nothing to remove */ }
    S.token = "";
    $("c-token").value = "";
    $("manager").hidden = true;
    $("connect-panel").hidden = false;
  }

  async function onConnect(event) {
    event.preventDefault();
    var repo = $("c-repo").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/+$/, "");
    var token = $("c-token").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      say("c-message", "Write the repository as yourname/app-vault.", "bad");
      return;
    }
    if (!token) {
      say("c-message", "Paste your GitHub token.", "bad");
      return;
    }
    $("c-go").disabled = true;
    say("c-message", "Connecting...", "");
    try {
      await connect(repo, token, $("c-keep").checked);
      say("c-message", "");
    } catch (e) {
      say("c-message", e.message, "bad");
    } finally {
      $("c-go").disabled = false;
    }
  }

  function start() {
    var select = $("f-os");
    Object.keys(ARCHITECTURES).forEach(function (name) { select.append(h("option", { value: name, text: name })); });
    $("c-repo").value = V.repoFromAddress();
    $("c-show").addEventListener("click", function () {
      var field = $("c-token");
      field.type = field.type === "password" ? "text" : "password";
      $("c-show").textContent = field.type === "password" ? "Show" : "Hide";
    });
    $("connect-form").addEventListener("submit", onConnect);
    $("form").addEventListener("submit", onSubmit);
    $("disconnect").addEventListener("click", disconnect);
    $("f-cancel").addEventListener("click", resetForm);
    $("f-os").addEventListener("change", fillArchitectures);
    $("f-name").addEventListener("input", noteExisting);
    $("f-file").addEventListener("change", function () {
      var file = $("f-file").files[0];
      if (file) $("f-size").value = V.formatSize(file.size);
    });

    var token = "";
    var repo = "";
    try {
      token = localStorage.getItem(TOKEN_KEY) || "";
      repo = localStorage.getItem(REPO_KEY) || "";
    } catch (e) { /* storage is off */ }
    if (repo) $("c-repo").value = repo;
    if (token && repo) {
      $("c-token").value = token;
      connect(repo, token, true).catch(function (e) {
        say("c-message", e.message, "bad");   // for example: the token has expired
        if (e.status === 401) disconnect();
      });
    }
  }

  // Exposed so the page can be tested without a real browser and GitHub.
  V.admin = { prepareIcon: prepareIcon, utf8ToB64: utf8ToB64, b64ToUtf8: b64ToUtf8, state: S };

  start();
})();
