(function () {
  const state = {
    section: "notes",
    notes: [],
    folders: [],
    events: [],
    habits: [],
    settings: { theme: "dark", editor_mode: "split", font_size: 15, preview_font_size: 15, vault_path: "" },
    filter: { type: "all", value: null }, // type: all | pinned | favorites | trash | folder | label
    searchQuery: "",
    activeNoteId: null,
    editorMode: "split",
    zenMode: false,
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    calSelectedDate: toIsoDate(new Date()),
    editingEventId: null,
    habitWeekOffset: 0,
    editingHabitId: null,
    encryptedVault: { has_password: false, verifier: null, notes: [] },
    encUnlocked: false,
    encKey: null,
    encNotes: [],
    activeEncNoteId: null,
    encEditorMode: "split",
    chats: [],
    activeChatId: null,
    aiModels: [],
    chatBusy: false,
    pendingSaveContent: "",
    apps: [],
    editingAppId: null,
    runningAppId: null,
    runningTempApp: null,
    files: [],
    fileFolders: ["Root"],
    activeFileRelPath: null,
    fileSearchQuery: "",
    fileFolderFilter: "All",
    fileTagFilter: "All",
    pendingVaultFileTa: null,
  };

  let saveTimer = null;

  function toIsoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function api() {
    return window.pywebview && window.pywebview.api ? window.pywebview.api : null;
  }

  // ── Bootstrap ───────────────────────────────────────────────────────────────
  window.addEventListener("pywebviewready", async () => {
    const data = await api().get_initial_state();
    applyInitialData(data);
  });

  function applyInitialData(data) {
    state.notes = data.notes || [];
    state.folders = data.folders || ["General"];
    state.events = data.events || [];
    state.habits = data.habits || [];
    state.settings = data.settings || state.settings;
    state.editorMode = state.settings.editor_mode || "split";
    state.encryptedVault = data.encrypted_vault || { has_password: false, verifier: null, notes: [] };
    state.encUnlocked = false;
    state.encKey = null;
    state.encNotes = [];
    state.activeEncNoteId = null;
    state.chats = data.chats || [];
    state.activeChatId = state.chats.length ? state.chats[0].id : null;
    state.apps = data.apps || [];
    state.files = data.files || [];
    state.fileFolders = data.file_folders || ["Root"];

    applyThemeAndFont();
    applyTabsConfig();

    const visible = getFilteredNotes();
    state.activeNoteId = visible.length ? visible[0].id : null;
    renderAll();

    if (state.settings && state.settings.first_launch_done === false) {
      document.getElementById("firstLaunchPathInput").value = state.settings.vault_path || "";
      openModal("firstLaunchModal");
    }
  }

  function applyThemeAndFont() {
    document.documentElement.setAttribute("data-theme", state.settings.theme || "dark");
    document.documentElement.style.setProperty("--editor-font-size", `${state.settings.font_size || 15}px`);
    document.documentElement.style.setProperty("--preview-font-size", `${state.settings.preview_font_size || 15}px`);
    document.getElementById("settingThemeSelect").value = state.settings.theme || "dark";
    document.getElementById("settingFontSize").value = state.settings.font_size || 15;
    document.getElementById("settingPreviewFontSize").value = state.settings.preview_font_size || 15;
    document.getElementById("settingVaultPath").value = state.settings.vault_path || "";
    syncAiSettingsInputs();
  }

  function renderAll() {
    renderSidebar();
    renderNoteList();
    renderEditor();
    renderCalendar();
    renderHabits();
  }

  // ── Section Switching ───────────────────────────────────────────────────────
  function switchSection(section) {
    state.section = section;
    document.querySelectorAll(".rail-btn[data-section]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.section === section);
    });
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `section-${section}`);
    });
    if (section === "calendar") renderCalendar();
    if (section === "habits") renderHabits();
    if (section === "encrypted") renderEncryptedSection();
    if (section === "chat") renderChatSection();
    if (section === "apps") renderAppsSection();
    if (section === "files") renderFilesSection();
  }

  document.querySelectorAll(".rail-btn[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => switchSection(btn.dataset.section));
  });

  // ── Notes Filtering & Sidebar ───────────────────────────────────────────────
  function getFilteredNotes() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.notes.filter((n) => {
      if (state.filter.type === "trash") {
        if (!n.trashed) return false;
      } else {
        if (n.trashed) return false;
        if (state.filter.type === "pinned" && !n.pinned) return false;
        if (state.filter.type === "favorites" && !n.favorite) return false;
        if (state.filter.type === "folder" && n.folder !== state.filter.value) return false;
        if (state.filter.type === "label") {
          const target = state.filter.value;
          const match = (n.labels || []).some((l) => l === target || l.startsWith(`${target}/`));
          if (!match) return false;
        }
      }

      if (!q) return true;
      if (q.startsWith("#")) {
        const lq = q.slice(1);
        return (n.labels || []).some((l) => l.toLowerCase().includes(lq));
      }
      return (
        (n.title || "").toLowerCase().includes(q) ||
        (n.content || "").toLowerCase().includes(q) ||
        (n.labels || []).some((l) => l.toLowerCase().includes(q))
      );
    });
  }

  function renderSidebar() {
    const activeNotes = state.notes.filter((n) => !n.trashed);
    document.getElementById("countAll").textContent = activeNotes.length;
    document.getElementById("countPinned").textContent = activeNotes.filter((n) => n.pinned).length;
    document.getElementById("countFav").textContent = activeNotes.filter((n) => n.favorite).length;
    document.getElementById("countTrash").textContent = state.notes.filter((n) => n.trashed).length;

    document.querySelectorAll("#libraryNav .nav-item").forEach((btn) => {
      btn.classList.toggle("active", state.filter.type === btn.dataset.filterType);
    });

    // Folders
    const foldersNav = document.getElementById("foldersNav");
    foldersNav.innerHTML = "";
    state.folders.forEach((folder) => {
      const count = activeNotes.filter((n) => n.folder === folder).length;
      const btn = document.createElement("button");
      btn.className = "nav-item" + (state.filter.type === "folder" && state.filter.value === folder ? " active" : "");
      btn.innerHTML = `
        <span class="nav-item-left"><span>📁</span><span class="nav-item-label">${escapeHtml(folder)}</span></span>
        <span class="nav-count has-actions">${count}</span>
        <span class="folder-actions">
          <span class="folder-act-btn" data-import-folder="${escapeHtml(folder)}" title="Import .md / .txt into ${escapeHtml(folder)}">↓</span>
          ${
            folder !== "General"
              ? `<span class="folder-act-btn" data-rename="${escapeHtml(folder)}" title="Rename">✎</span>
                 <span class="folder-act-btn" data-delete="${escapeHtml(folder)}" title="Delete">✕</span>`
              : ""
          }
        </span>
      `;
      btn.addEventListener("click", (e) => {
        const imp = e.target.closest("[data-import-folder]");
        const ren = e.target.closest("[data-rename]");
        const del = e.target.closest("[data-delete]");
        if (imp) {
          e.stopPropagation();
          importIntoFolder(imp.dataset.importFolder);
          return;
        }
        if (ren) {
          e.stopPropagation();
          handleRenameFolder(ren.dataset.rename);
          return;
        }
        if (del) {
          e.stopPropagation();
          handleDeleteFolder(del.dataset.delete);
          return;
        }
        setFilter("folder", folder);
      });
      foldersNav.appendChild(btn);
    });

    // Labels
    const labelCounts = new Map();
    activeNotes.forEach((n) => {
      (n.labels || []).forEach((lbl) => {
        labelCounts.set(lbl, (labelCounts.get(lbl) || 0) + 1);
      });
    });

    const labelsNav = document.getElementById("labelsNav");
    const datalist = document.getElementById("allLabelsDatalist");
    labelsNav.innerHTML = "";
    datalist.innerHTML = "";

    const sortedLabels = Array.from(labelCounts.keys()).sort((a, b) => a.localeCompare(b));
    if (sortedLabels.length === 0) {
      labelsNav.innerHTML = `<div style="padding: 4px 10px; font-size: 12px; color: var(--text-muted);">No labels yet</div>`;
    } else {
      sortedLabels.forEach((lbl) => {
        const opt = document.createElement("option");
        opt.value = lbl;
        datalist.appendChild(opt);

        const btn = document.createElement("button");
        btn.className = "nav-item" + (state.filter.type === "label" && state.filter.value === lbl ? " active" : "");
        btn.innerHTML = `
          <span class="nav-item-left"><span style="color:var(--accent)">#</span><span class="nav-item-label">${escapeHtml(lbl)}</span></span>
          <span class="nav-count">${labelCounts.get(lbl)}</span>
        `;
        btn.addEventListener("click", () => setFilter("label", lbl));
        labelsNav.appendChild(btn);
      });
    }
  }

  function setFilter(type, value = null) {
    state.filter = { type, value };
    const titles = {
      all: "All Notes",
      pinned: "Pinned Notes",
      favorites: "Favorites",
      trash: "Trash",
      folder: `📁 ${value}`,
      label: `#${value}`,
    };
    document.getElementById("currentFilterTitle").textContent = titles[type] || "Notes";
    const visible = getFilteredNotes();
    if (!visible.some((n) => n.id === state.activeNoteId)) {
      state.activeNoteId = visible.length ? visible[0].id : null;
    }
    renderSidebar();
    renderNoteList();
    renderEditor();
  }

  document.querySelectorAll("#libraryNav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => setFilter(btn.dataset.filterType));
  });

  // ── Note List ───────────────────────────────────────────────────────────────
  function renderNoteList() {
    const container = document.getElementById("notesListContainer");
    const notes = getFilteredNotes();
    container.innerHTML = "";

    if (notes.length === 0) {
      container.innerHTML = `<div style="padding: 28px 14px; text-align: center; color: var(--text-muted); font-size: 13px;">No matching notes.</div>`;
      return;
    }

    notes.forEach((note) => {
      const card = document.createElement("div");
      card.className = "note-card" + (note.id === state.activeNoteId ? " active" : "");
      const snippet = (note.content || "").replace(/[#>*`\[\]\-_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 95) || "Empty note...";
      const dateStr = (note.updated || "").slice(0, 10);
      const tagsHtml = (note.labels || [])
        .slice(0, 3)
        .map((l) => `<span class="mini-tag">#${escapeHtml(l)}</span>`)
        .join("");

      card.innerHTML = `
        <div class="note-card-top">
          <span class="note-card-title">${escapeHtml(note.title || "Untitled Note")}</span>
          <span class="note-card-badges">
            ${note.pinned ? '<span title="Pinned">📌</span>' : ""}
            ${note.favorite ? '<span title="Favorite" style="color:var(--amber)">★</span>' : ""}
          </span>
        </div>
        <div class="note-card-snippet">${escapeHtml(snippet)}</div>
        <div class="note-card-meta">
          <div class="note-card-tags">${tagsHtml || `<span class="mini-tag">${escapeHtml(note.folder)}</span>`}</div>
          <span>${dateStr}</span>
        </div>
      `;
      card.addEventListener("click", () => {
        state.activeNoteId = note.id;
        renderNoteList();
        renderEditor();
      });
      container.appendChild(card);
    });
  }

  // ── Editor & Preview ────────────────────────────────────────────────────────
  function getActiveNote() {
    return state.notes.find((n) => n.id === state.activeNoteId) || null;
  }

  function renderEditor() {
    const note = getActiveNote();
    const emptyEl = document.getElementById("editorEmptyState");
    const activeEl = document.getElementById("editorActiveContainer");

    if (!note) {
      emptyEl.style.display = "flex";
      activeEl.style.display = "none";
      return;
    }
    emptyEl.style.display = "none";
    activeEl.style.display = "flex";

    // Folder select
    const folderSel = document.getElementById("noteFolderSelect");
    folderSel.innerHTML = "";
    state.folders.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f;
      opt.textContent = `📁 ${f}`;
      if (f === note.folder) opt.selected = true;
      folderSel.appendChild(opt);
    });

    document.getElementById("noteTitleInput").value = note.title || "";
    document.getElementById("noteContentTextarea").value = note.content || "";
    document.getElementById("fileNameText").textContent = note.filename || "";

    document.getElementById("btnPinNote").classList.toggle("is-pinned", !!note.pinned);
    document.getElementById("btnFavNote").classList.toggle("is-active", !!note.favorite);

    const trashBtn = document.getElementById("btnTrashNote");
    const restoreBtn = document.getElementById("btnRestoreNote");
    trashBtn.title = note.trashed ? "Delete Permanently" : "Move to Trash";
    restoreBtn.style.display = note.trashed ? "inline-flex" : "none";

    renderNoteLabels(note);
    applyEditorMode();
    renderPreviewAndStats(note.content || "");
  }

  function renderNoteLabels(note) {
    const bar = document.getElementById("noteLabelsBar");
    const input = document.getElementById("addLabelInput");
    bar.querySelectorAll(".label-chip").forEach((el) => el.remove());

    (note.labels || []).forEach((lbl) => {
      const chip = document.createElement("span");
      chip.className = "label-chip";
      chip.innerHTML = `#${escapeHtml(lbl)} <button title="Remove label">&times;</button>`;
      chip.querySelector("button").addEventListener("click", () => {
        note.labels = (note.labels || []).filter((x) => x !== lbl);
        persistNoteNow(note);
      });
      bar.insertBefore(chip, input);
    });
  }

  function applyEditorMode() {
    const body = document.getElementById("editorBody");
    body.className = `editor-body mode-${state.editorMode}`;
    document.querySelectorAll("#editorModeGroup .mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.editorMode);
    });
  }

  async function copyTextToClipboard(text) {
    if (api() && api().copy_to_clipboard) {
      const ok = await api().copy_to_clipboard(String(text || ""));
      if (ok) return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
  }

  function wireCodeCopyButtons(previewEl) {
    previewEl.querySelectorAll(".md-code-copy").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wrap = btn.closest(".md-code-wrap");
        const codeEl = wrap ? wrap.querySelector("pre code") : null;
        if (!codeEl) return;
        try {
          await copyTextToClipboard(codeEl.textContent || "");
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = "Copy"), 1400);
        } catch {
          showToast("Copy failed");
        }
      });
    });

    previewEl.querySelectorAll(".md-file-mention").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const target = link.dataset.folioFile || "";
        const found = state.files.find((f) => f.rel_path === target || f.name === target);
        if (!found) {
          showToast(`File not found in vault: ${target}`);
          return;
        }
        state.activeFileRelPath = found.rel_path;
        state.fileFolderFilter = "All";
        state.fileTagFilter = "All";
        switchSection("files");
      });
    });

    previewEl.querySelectorAll(".md-media, .md-media-audio").forEach((mediaEl) => {
      if (mediaEl.parentElement && mediaEl.parentElement.classList.contains("md-media-wrap")) return;
      const wrap = document.createElement("div");
      wrap.className = "md-media-wrap";
      mediaEl.replaceWith(wrap);
      wrap.appendChild(mediaEl);

      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.className = "md-media-dl";
      dlBtn.textContent = "↓ Save";
      dlBtn.title = "Download media";
      dlBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await downloadEmbeddedMedia(mediaEl);
      });
      wrap.appendChild(dlBtn);
    });
  }

  async function downloadEmbeddedMedia(mediaEl) {
    if (!api()) return;
    const src = mediaEl.getAttribute("src") || "";
    const altName = mediaEl.getAttribute("alt") || mediaEl.getAttribute("title") || "";
    const encId = mediaEl.dataset.encFile;

    if (encId && state.encUnlocked && state.encKey) {
      const stored = await api().load_encrypted_file(encId);
      if (!stored) return;
      const bytes = await decryptBytesWithKey(state.encKey, stored);
      const saved = await api().save_bytes_dialog(stored.name || altName || "media", bufToB64(bytes));
      if (saved) showToast("Media downloaded");
      return;
    }

    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      if (comma > 0) {
        const b64 = src.slice(comma + 1);
        const saved = await api().save_bytes_dialog(altName || "image.png", b64);
        if (saved) showToast("Media downloaded");
      }
      return;
    }

    if (src) {
      const guessName = altName || decodeURIComponent(src.split("/").pop().split("?")[0] || "media");
      const saved = await api().download_media_uri(src, guessName);
      if (saved) showToast("Media downloaded");
    }
  }

  function renderPreviewAndStats(content) {
    const preview = document.getElementById("notePreviewSurface");
    preview.innerHTML = window.FolioMarkdown.render(content);

    // Interactive task checkboxes
    preview.querySelectorAll(".md-task-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const idx = Number(cb.dataset.taskIndex);
        toggleTaskCheckboxInNote(idx, cb.checked);
      });
    });
    wireCodeCopyButtons(preview);

    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    const chars = content.length;
    const mins = Math.max(1, Math.ceil(words / 200));
    document.getElementById("editorStatsText").textContent = `${words} words · ${chars} chars · ~${mins} min read`;
  }

  function toggleTaskCheckboxInNote(targetIdx, checked) {
    const note = getActiveNote();
    if (!note) return;
    let count = 0;
    const lines = (note.content || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(lines[i])) {
        if (count === targetIdx) {
          lines[i] = lines[i].replace(/^(\s*[-*+]\s+\[)[ xX](\]\s+)/, `$1${checked ? "x" : " "}$2`);
          break;
        }
        count++;
      }
    }
    note.content = lines.join("\n");
    document.getElementById("noteContentTextarea").value = note.content;
    renderPreviewAndStats(note.content);
    persistNoteNow(note);
  }

  function scheduleSave() {
    const note = getActiveNote();
    if (!note) return;
    document.getElementById("saveStatusText").textContent = "Saving...";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistNoteNow(note), 320);
  }

  async function persistNoteNow(note) {
    clearTimeout(saveTimer);
    if (!api()) return;
    const res = await api().save_note(note);
    if (res && res.note) {
      const idx = state.notes.findIndex((n) => n.id === res.note.id);
      if (idx >= 0) state.notes[idx] = res.note;
      else state.notes.unshift(res.note);
      if (res.folders) state.folders = res.folders;
      document.getElementById("saveStatusText").textContent = "Saved locally";
      document.getElementById("fileNameText").textContent = res.note.filename || "";
      renderSidebar();
      renderNoteList();
      renderNoteLabels(res.note);
    }
  }

  // Editor Inputs
  document.getElementById("noteTitleInput").addEventListener("input", (e) => {
    const note = getActiveNote();
    if (!note) return;
    note.title = e.target.value;
    scheduleSave();
  });

  document.getElementById("noteContentTextarea").addEventListener("input", (e) => {
    const note = getActiveNote();
    if (!note) return;
    note.content = e.target.value;
    renderPreviewAndStats(note.content);
    scheduleSave();
  });

  document.getElementById("noteFolderSelect").addEventListener("change", (e) => {
    const note = getActiveNote();
    if (!note) return;
    note.folder = e.target.value;
    persistNoteNow(note);
  });

  document.getElementById("addLabelInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = e.target.value.trim().replace(/^#/, "");
      const note = getActiveNote();
      if (!val || !note) return;
      note.labels = note.labels || [];
      if (!note.labels.includes(val)) {
        note.labels.push(val);
        persistNoteNow(note);
      }
      e.target.value = "";
    }
  });

  document.querySelectorAll("#editorModeGroup .mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.editorMode = btn.dataset.mode;
      applyEditorMode();
      if (api()) api().update_settings({ editor_mode: state.editorMode });
    });
  });

  document.getElementById("btnPinNote").addEventListener("click", () => {
    const note = getActiveNote();
    if (!note) return;
    note.pinned = !note.pinned;
    document.getElementById("btnPinNote").classList.toggle("is-pinned", note.pinned);
    persistNoteNow(note);
  });

  document.getElementById("btnFavNote").addEventListener("click", () => {
    const note = getActiveNote();
    if (!note) return;
    note.favorite = !note.favorite;
    document.getElementById("btnFavNote").classList.toggle("is-active", note.favorite);
    persistNoteNow(note);
  });

  document.getElementById("btnCopyNote").addEventListener("click", async () => {
    const note = getActiveNote();
    if (!note) return;
    try {
      await copyTextToClipboard(note.content || "");
      showToast("Note copied to clipboard");
    } catch {
      showToast("Copy failed");
    }
  });

  document.getElementById("btnRestoreNote").addEventListener("click", async () => {
    const note = getActiveNote();
    if (!note || !note.trashed) return;
    note.trashed = false;
    await persistNoteNow(note);
    showToast("Note restored");
    const visible = getFilteredNotes();
    state.activeNoteId = visible.length ? visible[0].id : null;
    renderAll();
  });

  document.getElementById("btnTrashNote").addEventListener("click", async () => {
    const note = getActiveNote();
    if (!note) return;
    if (!note.trashed) {
      note.trashed = true;
      await persistNoteNow(note);
      showToast("Moved to Trash");
      const visible = getFilteredNotes();
      state.activeNoteId = visible.length ? visible[0].id : null;
      renderAll();
    } else {
      if (confirm(`Permanently delete "${note.title}"? This cannot be undone.`)) {
        await api().delete_note_permanently(note.id);
        state.notes = state.notes.filter((n) => n.id !== note.id);
        const visible = getFilteredNotes();
        state.activeNoteId = visible.length ? visible[0].id : null;
        renderAll();
        showToast("Note deleted permanently");
      }
    }
  });

  document.getElementById("btnZenMode").addEventListener("click", toggleZenMode);
  function toggleZenMode() {
    state.zenMode = !state.zenMode;
    document.body.classList.toggle("zen-mode", state.zenMode);
  }

  // Export
  document.getElementById("btnExportMd").addEventListener("click", async () => {
    const note = getActiveNote();
    if (!note || !api()) return;
    const saved = await api().export_file(note.title || "note", note.content || "", "md");
    if (saved) showToast("Exported Markdown file");
  });

  document.getElementById("btnExportHtml").addEventListener("click", async () => {
    const note = getActiveNote();
    if (!note || !api()) return;
    const html = window.FolioMarkdown.exportAsHtml(note.title || "Note", note.content || "");
    const saved = await api().export_file(note.title || "note", html, "html");
    if (saved) showToast("Exported HTML file");
  });

  // Import
  async function importIntoFolder(targetFolder) {
    if (!api()) return;
    const imported = await api().import_markdown_files(targetFolder || "General");
    if (imported && imported.length) {
      state.notes = [...imported, ...state.notes];
      state.activeNoteId = imported[0].id;
      if (targetFolder) state.filter = { type: "folder", value: targetFolder };
      switchSection("notes");
      renderAll();
      showToast(`Imported ${imported.length} note(s) into ${targetFolder || "General"}`);
    }
  }

  document.getElementById("btnImportMd").addEventListener("click", () => {
    const targetFolder = state.filter.type === "folder" ? state.filter.value : "General";
    importIntoFolder(targetFolder);
  });

  // New Note
  async function createNewNote(overrides = {}) {
    const defaultFolder = state.filter.type === "folder" ? state.filter.value : "General";
    const defaultLabels = state.filter.type === "label" ? [state.filter.value] : [];
    const payload = {
      title: overrides.title || "Untitled Note",
      folder: overrides.folder || defaultFolder,
      labels: overrides.labels || defaultLabels,
      content: overrides.content || "# Untitled Note\n\n",
      pinned: false,
      favorite: false,
      trashed: false,
    };
    const res = await api().save_note(payload);
    if (res && res.note) {
      state.notes.unshift(res.note);
      if (state.filter.type === "trash") state.filter = { type: "all", value: null };
      state.activeNoteId = res.note.id;
      switchSection("notes");
      renderAll();
      document.getElementById("noteTitleInput").focus();
      document.getElementById("noteTitleInput").select();
    }
  }

  document.getElementById("btnNewNote").addEventListener("click", () => createNewNote());
  document.getElementById("btnEmptyNewNote").addEventListener("click", () => createNewNote());

  // Search
  document.getElementById("noteSearchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderNoteList();
  });

  // Markdown Toolbar (Shared between Notes & Encrypted Notes)
  document.getElementById("mdToolbar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-md]");
    if (!btn) return;
    applyMarkdownSnippetTo(document.getElementById("noteContentTextarea"), btn.dataset.md);
  });

  document.getElementById("encMdToolbar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-md]");
    if (!btn) return;
    applyMarkdownSnippetTo(document.getElementById("encContentTextarea"), btn.dataset.md);
  });

  async function applyMarkdownSnippetTo(ta, type) {
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);
    let replacement = "";
    let cursorOffset = 0;

    if (type === "vaultfile") {
      openVaultFilePicker(ta);
      return;
    }

    if (type === "encfile") {
      await uploadAndInsertEncryptedMedia(ta);
      return;
    }

    if (type === "media") {
      if (api() && api().pick_media_file) {
        const picked = await api().pick_media_file();
        if (picked && picked.uri) {
          replacement = `![${picked.name || "media"}](${picked.uri})`;
        } else {
          return;
        }
      } else {
        replacement = `![media](https://example.com/file.mp4)`;
      }
      ta.setRangeText(replacement, start, end, "end");
      ta.focus();
      ta.dispatchEvent(new Event("input"));
      return;
    }

    switch (type) {
      case "bold":
        replacement = `**${sel || "bold text"}**`;
        cursorOffset = sel ? replacement.length : 2;
        break;
      case "italic":
        replacement = `*${sel || "italic text"}*`;
        cursorOffset = sel ? replacement.length : 1;
        break;
      case "strike":
        replacement = `~~${sel || "strikethrough"}~~`;
        break;
      case "highlight":
        replacement = `==${sel || "highlighted text"}==`;
        break;
      case "center":
        replacement = `<c>${sel || "![media](url)"}</c>`;
        break;
      case "h1":
        replacement = `# ${sel || "Heading 1"}`;
        break;
      case "h2":
        replacement = `## ${sel || "Heading 2"}`;
        break;
      case "h3":
        replacement = `### ${sel || "Heading 3"}`;
        break;
      case "code":
        replacement = `\`${sel || "code"}\``;
        break;
      case "codeblock":
        replacement = `\n\`\`\`\n${sel || "// code here"}\n\`\`\`\n`;
        break;
      case "quote":
        replacement = `> ${sel || "Quote"}`;
        break;
      case "ul":
        replacement = `- ${sel || "List item"}`;
        break;
      case "task":
        replacement = `- [ ] ${sel || "Task item"}`;
        break;
      case "link":
        replacement = `[${sel || "link text"}](https://example.com)`;
        break;
      case "table":
        replacement = `\n| Column 1 | Column 2 |\n| :--- | :--- |\n| Value 1 | Value 2 |\n`;
        break;
    }

    ta.setRangeText(replacement, start, end, "end");
    ta.focus();
    ta.dispatchEvent(new Event("input"));
  }

  // Folders CRUD
  document.getElementById("btnNewFolder").addEventListener("click", async () => {
    const name = prompt("New folder name:");
    if (!name || !name.trim()) return;
    state.folders = await api().create_folder(name.trim());
    setFilter("folder", name.trim());
  });

  async function handleRenameFolder(oldName) {
    const newName = prompt(`Rename folder "${oldName}" to:`, oldName);
    if (!newName || !newName.trim() || newName.trim() === oldName) return;
    const res = await api().rename_folder(oldName, newName.trim());
    state.folders = res.folders;
    state.notes = res.notes;
    if (state.filter.type === "folder" && state.filter.value === oldName) {
      state.filter.value = newName.trim();
    }
    renderAll();
  }

  async function handleDeleteFolder(name) {
    if (!confirm(`Delete folder "${name}"? Notes inside will move to General.`)) return;
    const res = await api().delete_folder(name);
    state.folders = res.folders;
    state.notes = res.notes;
    if (state.filter.type === "folder" && state.filter.value === name) {
      setFilter("all");
    } else {
      renderAll();
    }
  }

  // ── Calendar ────────────────────────────────────────────────────────────────
  function parseIsoDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function eventOccursOnDate(ev, iso) {
    if (!ev || !ev.date) return false;
    const rep = ev.repeat_type || "none";
    if (rep === "none") return ev.date === iso;
    if (iso < ev.date) return false;
    const d = parseIsoDate(iso);
    if (rep === "weekly") {
      const wd = (d.getDay() + 6) % 7; // Mon=0..Sun=6
      const days = Array.isArray(ev.repeat_days) && ev.repeat_days.length
        ? ev.repeat_days
        : [(parseIsoDate(ev.date).getDay() + 6) % 7];
      return days.includes(wd);
    }
    if (rep === "monthly") {
      const startDay = Number(ev.date.slice(8, 10));
      return d.getDate() === startDay;
    }
    return ev.date === iso;
  }

  function isEventDoneOnDate(ev, iso) {
    if ((ev.repeat_type || "none") === "none") return !!ev.done;
    return Array.isArray(ev.done_dates) && ev.done_dates.includes(iso);
  }

  function getEventsForDate(iso) {
    return state.events
      .filter((ev) => eventOccursOnDate(ev, iso))
      .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  }

  function renderCalendar() {
    const year = state.calYear;
    const month = state.calMonth;
    const monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    document.getElementById("calMonthTitle").textContent = `${monthNames[month]} ${year}`;

    const firstDay = new Date(year, month, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
    const startDate = new Date(year, month, 1 - startWeekday);
    const todayIso = toIsoDate(new Date());

    const grid = document.getElementById("calGrid");
    grid.innerHTML = "";

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(startDate);
      cellDate.setDate(startDate.getDate() + i);
      const iso = toIsoDate(cellDate);
      const isOther = cellDate.getMonth() !== month;

      const dayEvents = getEventsForDate(iso);
      const dayNotesCount = state.notes.filter((n) => !n.trashed && (n.updated || "").startsWith(iso)).length;

      const cell = document.createElement("div");
      cell.className = "cal-cell";
      if (isOther) cell.classList.add("other-month");
      if (iso === todayIso) cell.classList.add("is-today");
      if (iso === state.calSelectedDate) cell.classList.add("is-selected");

      const pills = dayEvents
        .slice(0, 3)
        .map((ev) => {
          const done = isEventDoneOnDate(ev, iso);
          const repTag = ev.repeat_type && ev.repeat_type !== "none" ? "↻ " : "";
          return `<div class="cal-ev-pill ${done ? "is-done" : ""}" style="border-left-color:${escapeHtml(ev.color)}">${repTag}${
            ev.time ? escapeHtml(ev.time) + " " : ""
          }${escapeHtml(ev.title)}</div>`;
        })
        .join("");

      cell.innerHTML = `
        <div class="cal-day-num">
          <span>${cellDate.getDate()}</span>
          ${dayNotesCount ? `<span style="font-size:10px; color:var(--text-muted);">📝${dayNotesCount}</span>` : ""}
        </div>
        ${pills}
        ${dayEvents.length > 3 ? `<div style="font-size:10px; color:var(--text-muted);">+${dayEvents.length - 3} more</div>` : ""}
      `;
      cell.addEventListener("click", () => {
        state.calSelectedDate = iso;
        renderCalendar();
      });
      grid.appendChild(cell);
    }

    renderCalSidePanel();
    renderUpcomingEvents();
  }

  function renderCalSidePanel() {
    const iso = state.calSelectedDate;
    document.getElementById("calSelectedDateTitle").textContent = iso;

    const evList = document.getElementById("calDayEventsList");
    const dayEvents = getEventsForDate(iso);
    evList.innerHTML = "";

    if (dayEvents.length === 0) {
      evList.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted);">No events scheduled.</div>`;
    } else {
      dayEvents.forEach((ev) => {
        const done = isEventDoneOnDate(ev, iso);
        const repLabel = ev.repeat_type === "weekly" ? " · Weekly" : ev.repeat_type === "monthly" ? " · Monthly" : "";
        const item = document.createElement("div");
        item.className = "event-item";
        item.innerHTML = `
          <div class="event-item-main">
            <input type="checkbox" ${done ? "checked" : ""} style="margin-top:3px; accent-color:var(--accent);" />
            <div>
              <div style="font-weight:600; font-size:13px; ${done ? "text-decoration:line-through; opacity:0.6;" : ""}">
                ${escapeHtml(ev.title)}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted);">
                ${ev.time ? escapeHtml(ev.time) : "All day"}${repLabel} ${ev.notes ? "· " + escapeHtml(ev.notes) : ""}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:4px;">
            <button class="folder-act-btn" title="Edit">✎</button>
            <button class="folder-act-btn" title="Delete">✕</button>
          </div>
        `;
        item.querySelector("input").addEventListener("change", async (e) => {
          if ((ev.repeat_type || "none") === "none") {
            ev.done = e.target.checked;
          } else {
            const set = new Set(ev.done_dates || []);
            if (e.target.checked) set.add(iso);
            else set.delete(iso);
            ev.done_dates = Array.from(set);
          }
          state.events = await api().save_event(ev);
          renderCalendar();
        });
        const [editBtn, delBtn] = item.querySelectorAll(".folder-act-btn");
        editBtn.addEventListener("click", () => openEventModal(ev));
        delBtn.addEventListener("click", async () => {
          state.events = await api().delete_event(ev.id);
          renderCalendar();
        });
        evList.appendChild(item);
      });
    }

    const notesList = document.getElementById("calDayNotesList");
    const dayNotes = state.notes.filter((n) => !n.trashed && (n.updated || "").startsWith(iso));
    notesList.innerHTML = "";

    if (dayNotes.length === 0) {
      notesList.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted);">No notes updated on this day.</div>`;
    } else {
      dayNotes.forEach((n) => {
        const card = document.createElement("button");
        card.className = "nav-item";
        card.style.background = "var(--bg-elevated)";
        card.innerHTML = `<span class="nav-item-left"><span>📝</span><span class="nav-item-label">${escapeHtml(n.title)}</span></span>`;
        card.addEventListener("click", () => {
          state.activeNoteId = n.id;
          switchSection("notes");
          renderAll();
        });
        notesList.appendChild(card);
      });
    }
  }

  function renderUpcomingEvents() {
    const list = document.getElementById("calUpcomingList");
    if (!list) return;
    list.innerHTML = "";

    const today = new Date();
    const upcoming = [];
    for (let offset = 0; offset <= 45; offset++) {
      const d = new Date(today);
      d.setDate(today.getDate() + offset);
      const iso = toIsoDate(d);
      const dayEvents = getEventsForDate(iso);
      dayEvents.forEach((ev) => {
        if (!isEventDoneOnDate(ev, iso)) {
          upcoming.push({ ev, iso, offset });
        }
      });
    }

    if (upcoming.length === 0) {
      list.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted);">No upcoming events in the next 45 days.</div>`;
      return;
    }

    upcoming.slice(0, 12).forEach(({ ev, iso, offset }) => {
      const rel = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : `In ${offset}d`;
      const btn = document.createElement("button");
      btn.className = "upcoming-item";
      btn.style.borderLeftColor = ev.color || "#7c85ff";
      btn.innerHTML = `
        <div style="min-width:0;">
          <div style="font-weight:600; font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(ev.title)}</div>
          <div style="font-size:11px; color:var(--text-muted);">${iso}${ev.time ? " · " + escapeHtml(ev.time) : ""}</div>
        </div>
        <span class="upcoming-badge">${rel}</span>
      `;
      btn.addEventListener("click", () => {
        const dt = parseIsoDate(iso);
        state.calYear = dt.getFullYear();
        state.calMonth = dt.getMonth();
        state.calSelectedDate = iso;
        renderCalendar();
      });
      list.appendChild(btn);
    });
  }

  document.getElementById("btnCalPrev").addEventListener("click", () => {
    state.calMonth--;
    if (state.calMonth < 0) {
      state.calMonth = 11;
      state.calYear--;
    }
    renderCalendar();
  });
  document.getElementById("btnCalNext").addEventListener("click", () => {
    state.calMonth++;
    if (state.calMonth > 11) {
      state.calMonth = 0;
      state.calYear++;
    }
    renderCalendar();
  });
  document.getElementById("btnCalToday").addEventListener("click", () => {
    const now = new Date();
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
    state.calSelectedDate = toIsoDate(now);
    renderCalendar();
  });

  document.getElementById("btnAddEvent").addEventListener("click", () => openEventModal(null));
  document.getElementById("btnNewDailyNote").addEventListener("click", () => {
    const iso = state.calSelectedDate;
    createNewNote({
      title: `Daily Note — ${iso}`,
      folder: "Personal",
      labels: ["daily"],
      content: `# Daily Note — ${iso}\n\n## Top Priorities\n- [ ] \n\n## Notes & Reflections\n\n`,
    });
  });

  function syncRepeatUi() {
    const rep = document.getElementById("evRepeatSelect").value;
    document.getElementById("evWeekdayGroup").style.display = rep === "weekly" ? "flex" : "none";
  }

  document.getElementById("evRepeatSelect").addEventListener("change", syncRepeatUi);
  document.querySelectorAll("#evWeekdayPicker .weekday-pill").forEach((btn) => {
    btn.addEventListener("click", () => btn.classList.toggle("active"));
  });

  function openEventModal(ev) {
    state.editingEventId = ev ? ev.id : null;
    document.getElementById("eventModalTitle").textContent = ev ? "Edit Event" : "New Event";
    document.getElementById("evTitleInput").value = ev ? ev.title : "";
    const evDate = ev ? ev.date : state.calSelectedDate;
    document.getElementById("evDateInput").value = evDate;
    document.getElementById("evTimeInput").value = ev ? ev.time || "" : "";
    document.getElementById("evColorInput").value = ev ? ev.color || "#7c85ff" : "#7c85ff";
    document.getElementById("evNotesInput").value = ev ? ev.notes || "" : "";
    const repType = ev ? ev.repeat_type || "none" : "none";
    document.getElementById("evRepeatSelect").value = repType;

    const defaultWd = (parseIsoDate(evDate).getDay() + 6) % 7;
    const activeDays = new Set(
      ev && Array.isArray(ev.repeat_days) && ev.repeat_days.length ? ev.repeat_days : [defaultWd]
    );
    document.querySelectorAll("#evWeekdayPicker .weekday-pill").forEach((btn) => {
      btn.classList.toggle("active", activeDays.has(Number(btn.dataset.wd)));
    });
    syncRepeatUi();
    openModal("eventModal");
    document.getElementById("evTitleInput").focus();
  }

  document.getElementById("btnSaveEvent").addEventListener("click", async () => {
    const title = document.getElementById("evTitleInput").value.trim();
    if (!title) return;
    const repeatType = document.getElementById("evRepeatSelect").value;
    const repeatDays = Array.from(document.querySelectorAll("#evWeekdayPicker .weekday-pill.active")).map((b) =>
      Number(b.dataset.wd)
    );
    const existing = state.editingEventId ? state.events.find((x) => x.id === state.editingEventId) : null;
    const payload = {
      id: state.editingEventId,
      title,
      date: document.getElementById("evDateInput").value || state.calSelectedDate,
      time: document.getElementById("evTimeInput").value,
      color: document.getElementById("evColorInput").value,
      notes: document.getElementById("evNotesInput").value.trim(),
      repeat_type: repeatType,
      repeat_days: repeatType === "weekly" ? repeatDays : [],
      done: existing ? !!existing.done : false,
      done_dates: existing && Array.isArray(existing.done_dates) ? existing.done_dates : [],
    };
    state.events = await api().save_event(payload);
    closeModal("eventModal");
    renderCalendar();
    showToast("Event saved");
  });

  // ── Habit Tracker ───────────────────────────────────────────────────────────
  function getWeekDates(offsetWeeks) {
    // Rolling 7-day window where Today is always at the right end (index 6) when offsetWeeks === 0
    const today = new Date();
    const endDay = new Date(today);
    endDay.setDate(today.getDate() + Math.min(0, offsetWeeks) * 7);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(endDay);
      d.setDate(endDay.getDate() - i);
      days.push(d);
    }
    return days;
  }

  function computeStreak(completions) {
    const set = new Set(completions || []);
    let streak = 0;
    const cur = new Date();
    if (!set.has(toIsoDate(cur))) {
      cur.setDate(cur.getDate() - 1);
    }
    while (set.has(toIsoDate(cur))) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    }
    return streak;
  }

  function renderHabits() {
    const todayIso = toIsoDate(new Date());
    const weekDays = getWeekDates(state.habitWeekOffset);
    const totalHabits = state.habits.length;
    const doneToday = state.habits.filter((h) => (h.completions || []).includes(todayIso)).length;
    const todayPct = totalHabits ? Math.round((doneToday / totalHabits) * 100) : 0;
    const bestStreak = state.habits.reduce((max, h) => Math.max(max, computeStreak(h.completions)), 0);
    const totalCheckins = state.habits.reduce((sum, h) => sum + (h.completions || []).length, 0);

    document.getElementById("habitStatsRow").innerHTML = `
      <div class="stat-card"><span class="stat-label">Active Habits</span><span class="stat-value">${totalHabits}</span></div>
      <div class="stat-card"><span class="stat-label">Today's Progress</span><span class="stat-value" style="color:var(--emerald)">${todayPct}% <span style="font-size:13px;color:var(--text-muted)">(${doneToday}/${totalHabits})</span></span></div>
      <div class="stat-card"><span class="stat-label">Best Active Streak</span><span class="stat-value" style="color:var(--amber)">🔥 ${bestStreak}d</span></div>
      <div class="stat-card"><span class="stat-label">Total Check-ins</span><span class="stat-value" style="color:var(--accent)">${totalCheckins}</span></div>
    `;

    const table = document.getElementById("habitTable");
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    let headHtml = "<thead><tr><th>Habit</th>";
    weekDays.forEach((d) => {
      const iso = toIsoDate(d);
      const isToday = iso === todayIso;
      headHtml += `<th style="${isToday ? "color:var(--accent);" : ""}">${dayNames[d.getDay()]}${
        isToday ? " · Today" : ""
      }<br/><span style="font-size:11px;font-weight:400;color:var(--text-muted)">${d.getDate()}/${d.getMonth() + 1}</span></th>`;
    });
    headHtml += "<th>Streak</th><th>Actions</th></tr></thead>";

    document.getElementById("btnHabitNextWeek").disabled = state.habitWeekOffset >= 0;

    let bodyHtml = "<tbody>";
    if (state.habits.length === 0) {
      bodyHtml += `<tr><td colspan="10" style="text-align:center;padding:32px;color:var(--text-muted);">No habits yet. Click "+ New Habit" to start tracking!</td></tr>`;
    } else {
      state.habits.forEach((h) => {
        const compSet = new Set(h.completions || []);
        const streak = computeStreak(h.completions);
        bodyHtml += `<tr>
          <td>
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:18px;">${escapeHtml(h.icon || "✨")}</span>
              <div>
                <div style="font-weight:600;">${escapeHtml(h.name)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">Goal: ${h.target_per_week || 7}x / week</div>
              </div>
            </div>
          </td>`;

        weekDays.forEach((d) => {
          const iso = toIsoDate(d);
          const done = compSet.has(iso);
          const isFuture = iso > todayIso;
          const doneColor = !h.color || h.color.toLowerCase() === "#818cf8" ? "#10b981" : h.color;
          bodyHtml += `<td>
            <button class="habit-day-btn ${done ? "done" : ""} ${isFuture ? "is-future" : ""}" data-habit-id="${escapeHtml(h.id)}" data-day="${iso}" ${
            isFuture ? 'disabled title="Future dates cannot be marked"' : ""
          } style="${done ? `background:${escapeHtml(doneColor)}` : ""}">✓</button>
          </td>`;
        });

        bodyHtml += `
          <td><span class="streak-pill">🔥 ${streak}d</span></td>
          <td>
            <button class="folder-act-btn" data-edit-habit="${escapeHtml(h.id)}" title="Edit">✎</button>
            <button class="folder-act-btn" data-del-habit="${escapeHtml(h.id)}" title="Delete">✕</button>
          </td>
        </tr>`;
      });
    }
    bodyHtml += "</tbody>";
    table.innerHTML = headHtml + bodyHtml;

    table.querySelectorAll(".habit-day-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state.habits = await api().toggle_habit_day(btn.dataset.habitId, btn.dataset.day);
        renderHabits();
      });
    });

    table.querySelectorAll("[data-edit-habit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const h = state.habits.find((x) => x.id === btn.dataset.editHabit);
        if (h) openHabitModal(h);
      });
    });

    table.querySelectorAll("[data-del-habit]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (confirm("Delete this habit and its history?")) {
          state.habits = await api().delete_habit(btn.dataset.delHabit);
          renderHabits();
        }
      });
    });
  }

  document.getElementById("btnHabitPrevWeek").addEventListener("click", () => {
    state.habitWeekOffset--;
    renderHabits();
  });
  document.getElementById("btnHabitThisWeek").addEventListener("click", () => {
    state.habitWeekOffset = 0;
    renderHabits();
  });
  document.getElementById("btnHabitNextWeek").addEventListener("click", () => {
    if (state.habitWeekOffset < 0) {
      state.habitWeekOffset++;
      renderHabits();
    }
  });
  document.getElementById("btnAddHabit").addEventListener("click", () => openHabitModal(null));

  function openHabitModal(h) {
    state.editingHabitId = h ? h.id : null;
    document.getElementById("habitModalTitle").textContent = h ? "Edit Habit" : "New Habit";
    document.getElementById("habitNameInput").value = h ? h.name : "";
    document.getElementById("habitIconInput").value = h ? h.icon : "✨";
    document.getElementById("habitTargetInput").value = h ? h.target_per_week : 7;
    document.getElementById("habitColorInput").value = h ? h.color : "#34d399";
    openModal("habitModal");
    document.getElementById("habitNameInput").focus();
  }

  document.getElementById("btnSaveHabit").addEventListener("click", async () => {
    const name = document.getElementById("habitNameInput").value.trim();
    if (!name) return;
    const payload = {
      id: state.editingHabitId,
      name,
      icon: document.getElementById("habitIconInput").value.trim() || "✨",
      target_per_week: Number(document.getElementById("habitTargetInput").value) || 7,
      color: document.getElementById("habitColorInput").value || "#34d399",
    };
    state.habits = await api().save_habit(payload);
    closeModal("habitModal");
    renderHabits();
    showToast("Habit saved");
  });

  // ── Quick Open (Ctrl+K) ─────────────────────────────────────────────────────
  function openQuickOpen() {
    openModal("quickOpenModal");
    const inp = document.getElementById("quickOpenInput");
    inp.value = "";
    renderQuickOpenResults("");
    inp.focus();
  }

  function renderQuickOpenResults(query) {
    const q = query.trim().toLowerCase();
    const list = document.getElementById("quickOpenResults");
    list.innerHTML = "";

    const items = [];
    state.notes
      .filter((n) => !n.trashed)
      .forEach((n) => {
        if (!q || n.title.toLowerCase().includes(q) || (n.labels || []).some((l) => l.toLowerCase().includes(q))) {
          items.push({
            label: `📝 ${n.title}`,
            sub: `📁 ${n.folder}`,
            action: () => {
              state.activeNoteId = n.id;
              switchSection("notes");
              renderAll();
            },
          });
        }
      });

    ["notes", "calendar", "habits"].forEach((sec) => {
      if (!q || sec.includes(q)) {
        items.push({
          label: `↗ Go to ${sec.charAt(0).toUpperCase() + sec.slice(1)}`,
          sub: "Section",
          action: () => switchSection(sec),
        });
      }
    });

    items.slice(0, 12).forEach((it) => {
      const btn = document.createElement("button");
      btn.className = "quick-item";
      btn.innerHTML = `<span>${escapeHtml(it.label)}</span><span style="font-size:11.5px;color:var(--text-muted)">${escapeHtml(it.sub)}</span>`;
      btn.addEventListener("click", () => {
        closeModal("quickOpenModal");
        it.action();
      });
      list.appendChild(btn);
    });
  }

  document.getElementById("btnQuickOpen").addEventListener("click", openQuickOpen);
  document.getElementById("quickOpenInput").addEventListener("input", (e) => renderQuickOpenResults(e.target.value));

  // ── Settings Modal ──────────────────────────────────────────────────────────
  document.getElementById("btnSettings").addEventListener("click", () => openModal("settingsModal"));

  document.getElementById("settingThemeSelect").addEventListener("change", async (e) => {
    state.settings.theme = e.target.value;
    applyThemeAndFont();
    await api().update_settings({ theme: state.settings.theme });
  });

  document.getElementById("settingFontSize").addEventListener("change", async (e) => {
    const val = Math.max(12, Math.min(24, Number(e.target.value) || 15));
    state.settings.font_size = val;
    applyThemeAndFont();
    await api().update_settings({ font_size: val });
  });

  document.getElementById("settingPreviewFontSize").addEventListener("change", async (e) => {
    const val = Math.max(12, Math.min(26, Number(e.target.value) || 15));
    state.settings.preview_font_size = val;
    applyThemeAndFont();
    await api().update_settings({ preview_font_size: val });
  });

  document.getElementById("btnOpenVaultExplorer").addEventListener("click", () => {
    if (api()) api().open_data_folder();
  });

  document.getElementById("btnChangeVault").addEventListener("click", async () => {
    if (!api()) return;
    const data = await api().choose_vault_folder();
    if (data) {
      applyInitialData(data);
      showToast("Vault folder updated");
    }
  });

  // ── Modals & Global Shortcuts ───────────────────────────────────────────────
  function openModal(id) {
    document.getElementById(id).classList.add("open");
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove("open");
  }

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.remove("open");
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openQuickOpen();
    } else if (e.ctrlKey && e.key.toLowerCase() === "n") {
      e.preventDefault();
      createNewNote();
    } else if (e.ctrlKey && e.key.toLowerCase() === "e") {
      e.preventDefault();
      const modes = ["split", "edit", "preview"];
      state.editorMode = modes[(modes.indexOf(state.editorMode) + 1) % modes.length];
      applyEditorMode();
    } else if (e.ctrlKey && e.key === "\\") {
      e.preventDefault();
      toggleZenMode();
    } else if (e.ctrlKey && e.key === "1") {
      e.preventDefault();
      switchSection("notes");
    } else if (e.ctrlKey && e.key === "2") {
      e.preventDefault();
      switchSection("calendar");
    } else if (e.ctrlKey && e.key === "3") {
      e.preventDefault();
      switchSection("habits");
    } else if (e.ctrlKey && e.key === "4") {
      e.preventDefault();
      switchSection("encrypted");
    } else if (e.ctrlKey && e.key === "5") {
      e.preventDefault();
      switchSection("chat");
    } else if (e.ctrlKey && e.key === "6") {
      e.preventDefault();
      switchSection("apps");
    } else if (e.ctrlKey && e.key === "7") {
      e.preventDefault();
      switchSection("files");
    } else if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      if (state.zenMode) toggleZenMode();
    }
  });

  // ── Encrypted Vault (AES-256-GCM + PBKDF2-SHA256) ─────────────────────────
  const VAULT_CHECK_TEXT = "FOLIONOTE_VAULT_OK_V1";
  let encSaveTimer = null;
  let resetCountdownTimer = null;

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBuf(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function deriveVaultKey(password, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return window.crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: 150000, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptWithKey(key, obj) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(obj));
    const ct = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
    return { iv: bufToB64(iv), ct: bufToB64(ct) };
  }

  async function decryptWithKey(key, payload) {
    const iv = b64ToBuf(payload.iv);
    const ct = b64ToBuf(payload.ct);
    const pt = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(pt));
  }

  function renderEncryptedSection() {
    const lockScreen = document.getElementById("vaultLockScreen");
    const unlockedView = document.getElementById("vaultUnlockedView");
    const setupBox = document.getElementById("vaultSetupBox");
    const unlockBox = document.getElementById("vaultUnlockBox");

    if (!state.encUnlocked) {
      lockScreen.style.display = "flex";
      unlockedView.style.display = "none";
      if (!state.encryptedVault.has_password) {
        document.getElementById("vaultLockTitle").textContent = "Set Up Encrypted Vault";
        document.getElementById("vaultLockSubtitle").textContent = "Create a password to encrypt private notes with AES-256-GCM.";
        setupBox.style.display = "flex";
        unlockBox.style.display = "none";
      } else {
        document.getElementById("vaultLockTitle").textContent = "Encrypted Vault Locked";
        document.getElementById("vaultLockSubtitle").textContent = "Enter your vault password to decrypt your notes.";
        setupBox.style.display = "none";
        unlockBox.style.display = "flex";
        document.getElementById("vaultUnlockPass").value = "";
        setTimeout(() => document.getElementById("vaultUnlockPass").focus(), 50);
      }
      return;
    }

    lockScreen.style.display = "none";
    unlockedView.style.display = "flex";
    renderEncNotesList();
    renderEncEditor();
  }

  async function setupVaultPassword(password) {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveVaultKey(password, salt);
    const check = await encryptWithKey(key, { check: VAULT_CHECK_TEXT });
    const verifier = { salt: bufToB64(salt), iv: check.iv, ct: check.ct };
    state.encKey = key;
    state.encUnlocked = true;
    state.encNotes = [];
    state.activeEncNoteId = null;
    state.encryptedVault = await api().save_encrypted_vault({ verifier, notes: [] });
    renderEncryptedSection();
    showToast("Encrypted Vault created & unlocked");
  }

  document.getElementById("btnVaultSetup").addEventListener("click", async () => {
    const p1 = document.getElementById("vaultSetupPass1").value;
    const p2 = document.getElementById("vaultSetupPass2").value;
    if (!p1 || p1.length < 4) {
      showToast("Password must be at least 4 characters");
      return;
    }
    if (p1 !== p2) {
      showToast("Passwords do not match");
      return;
    }
    await setupVaultPassword(p1);
  });

  async function unlockVaultWithPassword(password) {
    const verifier = state.encryptedVault.verifier;
    if (!verifier) return false;
    try {
      const salt = b64ToBuf(verifier.salt);
      const key = await deriveVaultKey(password, salt);
      const res = await decryptWithKey(key, verifier);
      if (!res || res.check !== VAULT_CHECK_TEXT) return false;

      const decryptedNotes = [];
      for (const item of state.encryptedVault.notes || []) {
        try {
          const noteObj = await decryptWithKey(key, item);
          decryptedNotes.push(noteObj);
        } catch {
          // skip corrupted entry
        }
      }
      state.encKey = key;
      state.encUnlocked = true;
      state.encNotes = decryptedNotes;
      state.activeEncNoteId = decryptedNotes.length ? decryptedNotes[0].id : null;
      renderEncryptedSection();
      showToast("Vault unlocked");
      return true;
    } catch {
      return false;
    }
  }

  document.getElementById("btnVaultUnlock").addEventListener("click", async () => {
    const pass = document.getElementById("vaultUnlockPass").value;
    const ok = await unlockVaultWithPassword(pass);
    if (!ok) showToast("Incorrect vault password");
  });

  document.getElementById("vaultUnlockPass").addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("btnVaultUnlock").click();
  });

  document.getElementById("btnVaultOpenSettings").addEventListener("click", () => openModal("settingsModal"));

  document.getElementById("btnLockVault").addEventListener("click", () => {
    state.encUnlocked = false;
    state.encKey = null;
    state.encNotes = [];
    state.activeEncNoteId = null;
    encBlobCache.forEach((url) => URL.revokeObjectURL(url));
    encBlobCache.clear();
    renderEncryptedSection();
    showToast("Vault locked");
  });

  async function persistEncryptedNotes() {
    if (!state.encUnlocked || !state.encKey || !api()) return;
    const encryptedList = [];
    for (const n of state.encNotes) {
      encryptedList.push(await encryptWithKey(state.encKey, n));
    }
    state.encryptedVault = await api().save_encrypted_vault({
      verifier: state.encryptedVault.verifier,
      notes: encryptedList,
    });
    document.getElementById("encSaveStatus").textContent = "Encrypted & saved (AES-256-GCM)";
  }

  function renderEncNotesList() {
    const list = document.getElementById("encNotesList");
    list.innerHTML = "";
    if (state.encNotes.length === 0) {
      list.innerHTML = `<div style="padding:24px 12px;text-align:center;color:var(--text-muted);font-size:13px;">No encrypted notes yet.</div>`;
      return;
    }
    state.encNotes.forEach((n) => {
      const card = document.createElement("div");
      card.className = "note-card" + (n.id === state.activeEncNoteId ? " active" : "");
      const snippet = (n.content || "").replace(/[#>*`\[\]\-_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Empty encrypted note...";
      card.innerHTML = `
        <div class="note-card-top">
          <span class="note-card-title">${escapeHtml(n.title || "Untitled Secret")}</span>
          <span class="note-card-badges">🔒</span>
        </div>
        <div class="note-card-snippet">${escapeHtml(snippet)}</div>
        <div class="note-card-meta"><span>AES-256</span><span>${(n.updated || "").slice(0, 10)}</span></div>
      `;
      card.addEventListener("click", () => {
        state.activeEncNoteId = n.id;
        renderEncNotesList();
        renderEncEditor();
      });
      list.appendChild(card);
    });
  }

  function getActiveEncNote() {
    return state.encNotes.find((n) => n.id === state.activeEncNoteId) || null;
  }

  function renderEncEditor() {
    const note = getActiveEncNote();
    const emptyEl = document.getElementById("encEmptyState");
    const activeEl = document.getElementById("encEditorActive");
    if (!note) {
      emptyEl.style.display = "flex";
      activeEl.style.display = "none";
      return;
    }
    emptyEl.style.display = "none";
    activeEl.style.display = "flex";
    document.getElementById("encTitleInput").value = note.title || "";
    document.getElementById("encContentTextarea").value = note.content || "";
    document.getElementById("encEditorBody").className = `editor-body mode-${state.encEditorMode}`;
    document.querySelectorAll("[data-enc-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.encMode === state.encEditorMode);
    });
    renderEncPreview(note.content || "");
  }

  function renderEncPreview(content) {
    const prev = document.getElementById("encPreviewSurface");
    prev.innerHTML = window.FolioMarkdown.render(content);
    wireCodeCopyButtons(prev);
    resolveEncryptedMedia(prev);
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    document.getElementById("encStatsText").textContent = `${words} words · ${content.length} chars`;
  }

  function createEncryptedNote() {
    if (!state.encUnlocked) return;
    const now = new Date().toISOString().slice(0, 19);
    const n = {
      id: "enc-" + Date.now().toString(36),
      title: "Private Note",
      content: "# Private Note\n\n",
      updated: now,
    };
    state.encNotes.unshift(n);
    state.activeEncNoteId = n.id;
    renderEncNotesList();
    renderEncEditor();
    persistEncryptedNotes();
    document.getElementById("encTitleInput").focus();
    document.getElementById("encTitleInput").select();
  }

  document.getElementById("btnNewEncNote").addEventListener("click", createEncryptedNote);
  document.getElementById("btnEncEmptyNew").addEventListener("click", createEncryptedNote);

  document.querySelectorAll("[data-enc-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.encEditorMode = btn.dataset.encMode;
      renderEncEditor();
    });
  });

  function scheduleEncSave() {
    document.getElementById("encSaveStatus").textContent = "Encrypting...";
    clearTimeout(encSaveTimer);
    encSaveTimer = setTimeout(persistEncryptedNotes, 320);
  }

  document.getElementById("encTitleInput").addEventListener("input", (e) => {
    const n = getActiveEncNote();
    if (!n) return;
    n.title = e.target.value;
    n.updated = new Date().toISOString().slice(0, 19);
    renderEncNotesList();
    scheduleEncSave();
  });

  document.getElementById("encContentTextarea").addEventListener("input", (e) => {
    const n = getActiveEncNote();
    if (!n) return;
    n.content = e.target.value;
    n.updated = new Date().toISOString().slice(0, 19);
    renderEncPreview(n.content);
    scheduleEncSave();
  });

  document.getElementById("btnCopyEncNote").addEventListener("click", async () => {
    const n = getActiveEncNote();
    if (!n) return;
    await copyTextToClipboard(n.content || "");
    showToast("Encrypted note copied");
  });

  document.getElementById("btnDeleteEncNote").addEventListener("click", async () => {
    const n = getActiveEncNote();
    if (!n) return;
    if (!confirm(`Delete encrypted note "${n.title}"?`)) return;
    state.encNotes = state.encNotes.filter((x) => x.id !== n.id);
    state.activeEncNoteId = state.encNotes.length ? state.encNotes[0].id : null;
    await persistEncryptedNotes();
    renderEncNotesList();
    renderEncEditor();
    showToast("Encrypted note deleted");
  });

  // Settings: Set / Change Password & 15s Countdown Reset
  document.getElementById("btnChangeVaultPass").addEventListener("click", async () => {
    if (!state.encryptedVault.has_password) {
      const p1 = prompt("Set new Encrypted Vault password (min 4 chars):");
      if (!p1 || p1.length < 4) return;
      await setupVaultPassword(p1);
      return;
    }
    if (!state.encUnlocked) {
      const cur = prompt("Enter current vault password to unlock first:");
      if (!cur || !(await unlockVaultWithPassword(cur))) {
        showToast("Incorrect current password");
        return;
      }
    }
    const nextPass = prompt("Enter new vault password (min 4 chars):");
    if (!nextPass || nextPass.length < 4) return;
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveVaultKey(nextPass, salt);
    const check = await encryptWithKey(key, { check: VAULT_CHECK_TEXT });
    state.encKey = key;
    state.encryptedVault.verifier = { salt: bufToB64(salt), iv: check.iv, ct: check.ct };
    await persistEncryptedNotes();
    showToast("Vault password updated");
  });

  document.getElementById("btnStartResetVault").addEventListener("click", () => {
    closeModal("settingsModal");
    openModal("resetVaultModal");
    clearInterval(resetCountdownTimer);
    let secs = 15;
    const btn = document.getElementById("btnConfirmResetVault");
    const box = document.getElementById("resetCountdownText");
    btn.disabled = true;
    btn.textContent = `Delete All Encrypted Notes (${secs}s)`;
    box.textContent = `Please wait ${secs}s before confirming...`;

    resetCountdownTimer = setInterval(() => {
      secs--;
      if (secs > 0) {
        btn.textContent = `Delete All Encrypted Notes (${secs}s)`;
        box.textContent = `Please wait ${secs}s before confirming...`;
      } else {
        clearInterval(resetCountdownTimer);
        btn.disabled = false;
        btn.textContent = "Delete All Encrypted Notes Now";
        box.textContent = "Countdown complete. Click below for final confirmation.";
      }
    }, 1000);
  });

  document.getElementById("btnConfirmResetVault").addEventListener("click", async () => {
    if (!confirm("FINAL CONFIRMATION: Permanently delete all encrypted notes and reset the vault password? This cannot be undone.")) {
      return;
    }
    clearInterval(resetCountdownTimer);
    state.encryptedVault = await api().reset_encrypted_vault();
    state.encUnlocked = false;
    state.encKey = null;
    state.encNotes = [];
    state.activeEncNoteId = null;
    closeModal("resetVaultModal");
    if (state.section === "encrypted") renderEncryptedSection();
    showToast("Encrypted vault has been reset");
  });

  // ── AI Settings Helpers ─────────────────────────────────────────────────────
  function syncAiSettingsInputs() {
    const p = state.settings.ai_provider || "ollama";
    document.getElementById("settingAiProvider").value = p;
    document.getElementById("settingOllamaUrl").value = state.settings.ollama_url || "http://localhost:11434";
    document.getElementById("settingSystemPrompt").value = state.settings.system_prompt || "";

    const extra = document.getElementById("aiExtraFields");
    const keyInp = document.getElementById("settingAiApiKey");
    const customUrl = document.getElementById("settingCustomAiUrl");
    const customModel = document.getElementById("settingCustomAiModel");

    if (p === "ollama") {
      extra.style.display = "none";
      document.getElementById("settingOllamaUrl").style.display = "block";
    } else {
      extra.style.display = "flex";
      document.getElementById("settingOllamaUrl").style.display = "none";
      customUrl.style.display = p === "custom" ? "block" : "none";
      customModel.style.display = p === "custom" ? "block" : "none";
      if (p === "openai") keyInp.value = state.settings.openai_api_key || "";
      else if (p === "anthropic") keyInp.value = state.settings.anthropic_api_key || "";
      else if (p === "gemini") keyInp.value = state.settings.gemini_api_key || "";
      else if (p === "custom") {
        keyInp.value = state.settings.custom_ai_key || "";
        customUrl.value = state.settings.custom_ai_url || "http://localhost:1234/v1";
        customModel.value = state.settings.custom_ai_model || "local-model";
      }
    }
  }

  document.getElementById("settingAiProvider").addEventListener("change", async (e) => {
    state.settings.ai_provider = e.target.value;
    syncAiSettingsInputs();
    await api().update_settings({ ai_provider: state.settings.ai_provider });
    refreshAiModels();
  });

  document.getElementById("settingOllamaUrl").addEventListener("change", async (e) => {
    state.settings.ollama_url = e.target.value.trim() || "http://localhost:11434";
    await api().update_settings({ ollama_url: state.settings.ollama_url });
  });

  document.getElementById("settingAiApiKey").addEventListener("change", async (e) => {
    const p = state.settings.ai_provider || "ollama";
    const val = e.target.value.trim();
    const fieldMap = {
      openai: "openai_api_key",
      anthropic: "anthropic_api_key",
      gemini: "gemini_api_key",
      custom: "custom_ai_key",
    };
    const keyName = fieldMap[p];
    if (keyName) {
      state.settings[keyName] = val;
      await api().update_settings({ [keyName]: val });
    }
  });

  document.getElementById("settingCustomAiUrl").addEventListener("change", async (e) => {
    state.settings.custom_ai_url = e.target.value.trim();
    await api().update_settings({ custom_ai_url: state.settings.custom_ai_url });
  });

  document.getElementById("settingCustomAiModel").addEventListener("change", async (e) => {
    state.settings.custom_ai_model = e.target.value.trim() || "local-model";
    await api().update_settings({ custom_ai_model: state.settings.custom_ai_model });
  });

  document.getElementById("settingSystemPrompt").addEventListener("change", async (e) => {
    state.settings.system_prompt = e.target.value;
    await api().update_settings({ system_prompt: state.settings.system_prompt });
  });

  document.getElementById("btnDeleteAllChats").addEventListener("click", async () => {
    if (!confirm("Delete ALL chat history? This cannot be undone.")) return;
    state.chats = await api().delete_all_chats();
    state.activeChatId = null;
    if (state.section === "chat") renderChatSection();
    showToast("All chats deleted");
  });

  // ── AI Chat Section ─────────────────────────────────────────────────────────
  async function refreshAiModels() {
    if (!api()) return;
    const provider = state.settings.ai_provider || "ollama";
    document.getElementById("chatProviderBadge").textContent = provider.toUpperCase();
    const sel = document.getElementById("chatModelSelect");
    const res = await api().list_ai_models();
    state.aiModels = res && res.models ? res.models : [];
    sel.innerHTML = "";
    if (state.aiModels.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = res && res.error ? "No connection (check Settings)" : "No models found";
      sel.appendChild(opt);
    } else {
      state.aiModels.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        sel.appendChild(opt);
      });
    }
  }

  function renderChatSection() {
    if (state.aiModels.length === 0) refreshAiModels();
    const ctxSel = document.getElementById("chatContextNoteSelect");
    const prevVal = ctxSel.value;
    ctxSel.innerHTML = '<option value="">None</option>';

    const activeNotes = state.notes.filter((n) => !n.trashed);
    if (state.folders.length) {
      const fg = document.createElement("optgroup");
      fg.label = "Folders";
      state.folders.forEach((f) => {
        const cnt = activeNotes.filter((n) => n.folder === f).length;
        const opt = document.createElement("option");
        opt.value = `folder:${f}`;
        opt.textContent = `📁 ${f} (${cnt} notes)`;
        if (opt.value === prevVal) opt.selected = true;
        fg.appendChild(opt);
      });
      ctxSel.appendChild(fg);
    }

    if (activeNotes.length) {
      const ng = document.createElement("optgroup");
      ng.label = "Notes";
      activeNotes.forEach((n) => {
        const opt = document.createElement("option");
        opt.value = `note:${n.id}`;
        opt.textContent = `📝 ${n.title} (${n.folder})`;
        if (opt.value === prevVal) opt.selected = true;
        ng.appendChild(opt);
      });
      ctxSel.appendChild(ng);
    }
    renderChatHistory();
    renderChatMessages();
  }

  function getActiveChat() {
    return state.chats.find((c) => c.id === state.activeChatId) || null;
  }

  function renderChatHistory() {
    const list = document.getElementById("chatHistoryList");
    list.innerHTML = "";
    if (state.chats.length === 0) {
      list.innerHTML = `<div style="padding:24px 12px;text-align:center;color:var(--text-muted);font-size:13px;">No chats yet. Start a conversation!</div>`;
      return;
    }
    state.chats.forEach((c) => {
      const card = document.createElement("div");
      card.className = "note-card" + (c.id === state.activeChatId ? " active" : "");
      card.innerHTML = `
        <div class="note-card-top">
          <span class="note-card-title">${escapeHtml(c.title || "New Chat")}</span>
          <button class="folder-act-btn" title="Delete chat">✕</button>
        </div>
        <div class="note-card-meta">
          <span class="mini-tag">${escapeHtml(c.model || c.provider || "ai")}</span>
          <span>${(c.updated || "").slice(0, 10)}</span>
        </div>
      `;
      card.querySelector(".folder-act-btn").addEventListener("click", async (e) => {
        e.stopPropagation();
        state.chats = await api().delete_chat(c.id);
        if (state.activeChatId === c.id) state.activeChatId = state.chats.length ? state.chats[0].id : null;
        renderChatHistory();
        renderChatMessages();
      });
      card.addEventListener("click", () => {
        state.activeChatId = c.id;
        renderChatHistory();
        renderChatMessages();
      });
      list.appendChild(card);
    });
  }

  function extractAppHtmlFromText(text) {
    const htmlMatch = text.match(/```html\s*([\s\S]*?)```/i);
    if (htmlMatch) return htmlMatch[1].trim();
    const cssMatch = text.match(/```css\s*([\s\S]*?)```/i);
    const jsMatch = text.match(/```(?:js|javascript)\s*([\s\S]*?)```/i);
    if (cssMatch || jsMatch) {
      return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${cssMatch ? cssMatch[1] : ""}</style></head><body><div id="app"></div><script>${jsMatch ? jsMatch[1] : ""}<\/script></body></html>`;
    }
    const anyMatch = text.match(/```\s*([\s\S]*?)```/);
    if (anyMatch && /<html|<body|<div|<script/i.test(anyMatch[1])) return anyMatch[1].trim();
    return null;
  }

  function renderChatMessages() {
    const container = document.getElementById("chatMessagesContainer");
    const chat = getActiveChat();
    container.innerHTML = "";
    if (!chat || !chat.messages || chat.messages.length === 0) {
      container.innerHTML = `<div class="empty-state"><h3>AI Workspace</h3><p>Chat with local Ollama (or an optional API), save answers to your Notes or Encrypted Vault, or generate runnable Mini Apps.</p></div>`;
      return;
    }

    chat.messages.forEach((m) => {
      const div = document.createElement("div");
      div.className = `chat-msg ${m.role === "user" ? "user" : "assistant"}`;
      const isAssistant = m.role !== "user";
      const extractedApp = isAssistant ? extractAppHtmlFromText(m.content || "") : null;
      div.innerHTML = `
        <div class="chat-msg-header">
          <span>${isAssistant ? `🤖 ${escapeHtml(chat.model || "Assistant")}` : "👤 You"}</span>
          ${
            isAssistant
              ? `<div class="chat-msg-actions">
                  <button class="chat-act-btn" data-act="copy">Copy</button>
                  <button class="chat-act-btn" data-act="save">Save to Notes</button>
                  ${extractedApp ? '<button class="chat-act-btn" data-act="app">Save as App</button>' : ""}
                </div>`
              : ""
          }
        </div>
        <div class="preview-surface" style="border:none;padding:0;height:auto;overflow:visible;">${
          isAssistant ? window.FolioMarkdown.render(m.content || "") : `<p>${escapeHtml(m.content || "").replace(/\n/g, "<br/>")}</p>`
        }</div>
      `;
      if (isAssistant) {
        wireCodeCopyButtons(div);
        // Add Run button on HTML/web code blocks to test immediately
        div.querySelectorAll(".md-code-wrap").forEach((wrap) => {
          const langEl = wrap.querySelector(".md-code-lang");
          const codeEl = wrap.querySelector("pre code");
          const header = wrap.querySelector(".md-code-header");
          const copyBtn = wrap.querySelector(".md-code-copy");
          if (!langEl || !codeEl || !header || !copyBtn) return;
          const lang = (langEl.textContent || "").trim().toLowerCase();
          const codeTxt = codeEl.textContent || "";
          const looksLikeHtml = lang === "html" || /<html|<body|<div|<script|<style|<canvas|<svg/i.test(codeTxt);
          if (looksLikeHtml) {
            const runBtn = document.createElement("button");
            runBtn.type = "button";
            runBtn.className = "md-code-run";
            runBtn.textContent = "▶ Run";
            runBtn.addEventListener("click", () => {
              runTempApp(codeTxt, (chat.title || "Test App").slice(0, 40));
            });
            const rightGroup = document.createElement("div");
            rightGroup.style.display = "flex";
            rightGroup.style.alignItems = "center";
            copyBtn.replaceWith(rightGroup);
            rightGroup.appendChild(runBtn);
            rightGroup.appendChild(copyBtn);
          }
        });

        div.querySelector('[data-act="copy"]').addEventListener("click", async () => {
          await copyTextToClipboard(m.content || "");
          showToast("Answer copied");
        });
        div.querySelector('[data-act="save"]').addEventListener("click", () => {
          openSaveToNotesModal(m.content || "", chat.title || "AI Note");
        });
        const appBtn = div.querySelector('[data-act="app"]');
        if (appBtn && extractedApp) {
          appBtn.addEventListener("click", () => {
            openAppModal({
              title: (chat.title || "AI Mini App").slice(0, 40),
              emoji: "✨",
              description: "Generated from AI Chat",
              html: extractedApp,
            });
          });
        }
      }
      container.appendChild(div);
    });
    container.scrollTop = container.scrollHeight;
  }

  function openSaveToNotesModal(content, defaultTitle) {
    state.pendingSaveContent = content;
    document.getElementById("saveToNoteTitle").value = defaultTitle || "AI Answer";
    const sel = document.getElementById("saveToNoteDest");
    sel.innerHTML = "";
    state.folders.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = `folder:${f}`;
      opt.textContent = `📁 Folder: ${f}`;
      sel.appendChild(opt);
    });
    if (state.encUnlocked) {
      const opt = document.createElement("option");
      opt.value = "encrypted";
      opt.textContent = "🔒 Encrypted Vault (Private Notes)";
      sel.appendChild(opt);
    } else {
      const opt = document.createElement("option");
      opt.value = "encrypted-locked";
      opt.textContent = "🔒 Encrypted Vault (Unlock vault first)";
      opt.disabled = true;
      sel.appendChild(opt);
    }
    openModal("saveToNotesModal");
  }

  document.getElementById("btnConfirmSaveToNote").addEventListener("click", async () => {
    const title = document.getElementById("saveToNoteTitle").value.trim() || "AI Answer";
    const dest = document.getElementById("saveToNoteDest").value;
    if (dest === "encrypted") {
      if (!state.encUnlocked) {
        showToast("Unlock Encrypted Vault first");
        return;
      }
      const n = {
        id: "enc-" + Date.now().toString(36),
        title,
        content: state.pendingSaveContent,
        updated: new Date().toISOString().slice(0, 19),
      };
      state.encNotes.unshift(n);
      state.activeEncNoteId = n.id;
      await persistEncryptedNotes();
      closeModal("saveToNotesModal");
      showToast("Saved to Encrypted Vault");
      return;
    }
    const folder = dest.startsWith("folder:") ? dest.slice(7) : "General";
    const res = await api().save_note({
      title,
      folder,
      labels: ["ai-chat"],
      content: state.pendingSaveContent,
    });
    if (res && res.note) {
      state.notes.unshift(res.note);
      renderSidebar();
      renderNoteList();
      closeModal("saveToNotesModal");
      showToast(`Saved to ${folder}`);
    }
  });

  async function sendChatPrompt() {
    if (state.chatBusy) return;
    const inp = document.getElementById("chatPromptInput");
    const text = inp.value.trim();
    if (!text) return;

    const model = document.getElementById("chatModelSelect").value;
    if (!model) {
      showToast("Select or refresh an AI model first");
      return;
    }

    let chat = getActiveChat();
    if (!chat) {
      chat = {
        id: "chat-" + Date.now().toString(36),
        title: text.slice(0, 42),
        model,
        provider: state.settings.ai_provider || "ollama",
        updated: new Date().toISOString().slice(0, 19),
        messages: [],
      };
      state.chats.unshift(chat);
      state.activeChatId = chat.id;
    }

    let userContent = text;
    const ctxVal = document.getElementById("chatContextNoteSelect").value;
    if (ctxVal.startsWith("folder:")) {
      const folderName = ctxVal.slice(7);
      const folderNotes = state.notes.filter((n) => !n.trashed && n.folder === folderName);
      if (folderNotes.length) {
        const joined = folderNotes
          .map((n) => `--- Note: ${n.title} ---\n${n.content || ""}`)
          .join("\n\n")
          .slice(0, 16000);
        userContent = `[Reference Folder: ${folderName}]\n${joined}\n\n[User Request]\n${text}`;
      }
    } else if (ctxVal.startsWith("note:")) {
      const noteId = ctxVal.slice(5);
      const ctxNote = state.notes.find((n) => n.id === noteId);
      if (ctxNote) {
        userContent = `[Reference Note: ${ctxNote.title}]\n${ctxNote.content}\n\n[User Request]\n${text}`;
      }
    }

    chat.messages.push({ role: "user", content: text });
    chat.model = model;
    inp.value = "";
    renderChatHistory();
    renderChatMessages();

    state.chatBusy = true;
    document.getElementById("chatStatusText").textContent = `Thinking (${model})...`;
    document.getElementById("btnSendChat").disabled = true;

    const apiMessages = chat.messages.slice(0, -1).concat([{ role: "user", content: userContent }]);
    const res = await api().send_chat_message({
      model,
      messages: apiMessages,
      system_prompt: state.settings.system_prompt || "",
    });

    state.chatBusy = false;
    document.getElementById("btnSendChat").disabled = false;

    if (res && res.ok) {
      chat.messages.push({ role: "assistant", content: res.reply || "" });
      document.getElementById("chatStatusText").textContent = "Ready";
    } else {
      const errMsg = (res && res.error) || "Failed to reach AI provider";
      chat.messages.push({ role: "assistant", content: `**Error:** ${errMsg}` });
      document.getElementById("chatStatusText").textContent = "Error";
    }
    state.chats = await api().save_chat(chat);
    renderChatHistory();
    renderChatMessages();
  }

  document.getElementById("btnNewChat").addEventListener("click", () => {
    state.activeChatId = null;
    renderChatHistory();
    renderChatMessages();
    document.getElementById("chatPromptInput").focus();
  });

  document.getElementById("btnRefreshModels").addEventListener("click", refreshAiModels);
  document.getElementById("btnOpenAiSettings").addEventListener("click", () => openModal("settingsModal"));
  document.getElementById("btnSendChat").addEventListener("click", sendChatPrompt);
  document.getElementById("chatPromptInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChatPrompt();
    }
  });

  document.getElementById("btnExportChatMd").addEventListener("click", async () => {
    const chat = getActiveChat();
    if (!chat) return;
    const md = (chat.messages || [])
      .map((m) => `### ${m.role === "user" ? "You" : chat.model || "Assistant"}\n\n${m.content}`)
      .join("\n\n---\n\n");
    const saved = await api().export_file(chat.title || "chat", md, "md");
    if (saved) showToast("Chat exported");
  });

  // ── Mini Apps Section ───────────────────────────────────────────────────────
  function wrapAppHtmlForDarkDesktop(rawHtml, appId = null, initialData = {}) {
    const html = String(rawHtml || "<p>Empty app</p>");
    const safeDataJson = JSON.stringify(initialData || {}).replace(/<\/script/gi, "<\\/script");
    const sdkScript =
      "<script>" +
      `window.FOLIO_APP_ID=${JSON.stringify(appId)};` +
      `window.FOLIO_INITIAL_DATA=${safeDataJson};` +
      "window.FolioApp={" +
      "_data:window.FOLIO_INITIAL_DATA||{}," +
      "getData:function(){return Promise.resolve(this._data);}," +
      "setData:function(obj){this._data=obj||{};if(window.FOLIO_APP_ID&&window.parent){window.parent.postMessage({type:'folio-app-set-data',appId:window.FOLIO_APP_ID,data:this._data},'*');}return Promise.resolve(this._data);}," +
      "getItem:function(k){return this._data?this._data[k]:undefined;}," +
      "setItem:function(k,v){this._data=this._data||{};this._data[k]=v;return this.setData(this._data);}," +
      "removeItem:function(k){if(this._data){delete this._data[k];}return this.setData(this._data);}," +
      "clear:function(){return this.setData({});}" +
      "};" +
      "<\/script>";

    const darkBase =
      "<style id='folionote-dark-base'>" +
      ":root{color-scheme:dark;}" +
      "html,body{background:#0d0f14;color:#eef1f7;font-family:'Segoe UI Variable','Segoe UI',system-ui,sans-serif;font-size:15px;margin:0;min-height:100vh;}" +
      "body{padding:24px;box-sizing:border-box;}" +
      "input,textarea,select,button{font-family:inherit;font-size:14px;}" +
      "input,textarea,select{background:#1e2330;color:#eef1f7;border:1px solid #242a38;border-radius:6px;padding:8px 10px;}" +
      "button{background:#6366f1;color:#fff;border:none;border-radius:6px;padding:8px 14px;cursor:pointer;}" +
      "a{color:#7c85ff;}" +
      "</style>" +
      sdkScript;
    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head[^>]*>/i, (m) => `${m}\n${darkBase}`);
    }
    if (/<html[^>]*>/i.test(html)) {
      return html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${darkBase}</head>`);
    }
    return `<!DOCTYPE html><html><head><meta charset="UTF-8">${darkBase}</head><body>${html}</body></html>`;
  }

  function renderAppsSection() {
    const gallery = document.getElementById("appsGalleryView");
    const runner = document.getElementById("appRunnerView");
    if (state.runningAppId || state.runningTempApp) {
      gallery.style.display = "none";
      runner.style.display = "flex";
      const isTemp = !!state.runningTempApp;
      document.getElementById("btnSaveRunningTempApp").style.display = isTemp ? "inline-flex" : "none";
      document.getElementById("btnEditRunningApp").style.display = isTemp ? "none" : "inline-flex";
      document.getElementById("btnBackToApps").textContent = isTemp ? "◀ Back to Chat" : "◀ Back to Apps";
      return;
    }
    gallery.style.display = "flex";
    runner.style.display = "none";

    const grid = document.getElementById("appsGrid");
    grid.innerHTML = "";
    if (state.apps.length === 0) {
      grid.innerHTML = `<div style="color:var(--text-muted);font-size:13px;">No apps saved yet. Create one, upload HTML/JS/CSS files, or generate one in AI Chat!</div>`;
      return;
    }

    const sortedApps = [...state.apps].sort((a, b) => (a.pinned ? 0 : 1) - (b.pinned ? 0 : 1));
    sortedApps.forEach((app) => {
      const card = document.createElement("div");
      card.className = "app-card" + (app.pinned ? " is-pinned" : "");
      card.innerHTML = `
        <div class="app-card-head">
          <div class="app-emoji">${escapeHtml(app.emoji || "🚀")}</div>
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;font-size:15.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${
              app.pinned ? "📌 " : ""
            }${escapeHtml(app.title)}</div>
            <div style="font-size:12.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escapeHtml(
              app.description || "Local Web App"
            )}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:auto;">
          <button class="primary-btn" data-run style="flex:1;justify-content:center;padding:8px 14px;">▶ Run</button>
          <button class="secondary-btn" data-pin title="${app.pinned ? "Unpin" : "Pin Favorite"}" style="${
        app.pinned ? "color:var(--accent);border-color:var(--accent);" : ""
      }">📌</button>
          <button class="secondary-btn" data-edit title="Edit Code">✎</button>
          <button class="danger-btn" data-del title="Delete App">✕</button>
        </div>
      `;
      card.querySelector("[data-run]").addEventListener("click", () => runApp(app));
      card.querySelector("[data-pin]").addEventListener("click", async () => {
        app.pinned = !app.pinned;
        state.apps = await api().save_app(app);
        renderAppsSection();
      });
      card.querySelector("[data-edit]").addEventListener("click", () => openAppModal(app));
      card.querySelector("[data-del]").addEventListener("click", async () => {
        if (confirm(`Delete app "${app.title}"?`)) {
          state.apps = await api().delete_app(app.id);
          renderAppsSection();
        }
      });
      grid.appendChild(card);
    });
  }

  async function runApp(app) {
    state.runningTempApp = null;
    state.runningAppId = app.id;
    document.getElementById("runningAppTitle").textContent = `${app.emoji || "🚀"} ${app.title}`;
    const frame = document.getElementById("appRunnerFrame");
    const runInfo = api() && api().get_app_run_url ? await api().get_app_run_url(app.id) : null;
    if (runInfo && runInfo.url) {
      frame.removeAttribute("srcdoc");
      frame.src = `${runInfo.url}?t=${Date.now()}`;
    } else {
      const initialData = api() && api().get_app_data ? await api().get_app_data(app.id) : {};
      frame.removeAttribute("src");
      frame.srcdoc = wrapAppHtmlForDarkDesktop(app.html, app.id, initialData);
    }
    renderAppsSection();
  }

  function runTempApp(html, title) {
    state.runningAppId = null;
    state.runningTempApp = { title: title || "Test App", html };
    document.getElementById("runningAppTitle").textContent = `🧪 Preview: ${state.runningTempApp.title}`;
    const frame = document.getElementById("appRunnerFrame");
    frame.removeAttribute("src");
    frame.srcdoc = wrapAppHtmlForDarkDesktop(html);
    switchSection("apps");
  }

  document.getElementById("btnBackToApps").addEventListener("click", () => {
    const wasTemp = !!state.runningTempApp;
    state.runningAppId = null;
    state.runningTempApp = null;
    const frame = document.getElementById("appRunnerFrame");
    frame.removeAttribute("src");
    frame.srcdoc = "";
    if (wasTemp) switchSection("chat");
    else renderAppsSection();
  });

  document.getElementById("btnSaveRunningTempApp").addEventListener("click", () => {
    if (!state.runningTempApp) return;
    openAppModal({
      title: state.runningTempApp.title,
      emoji: "✨",
      description: "Tested from AI Chat",
      html: state.runningTempApp.html,
    });
  });

  document.getElementById("btnReloadApp").addEventListener("click", async () => {
    const frame = document.getElementById("appRunnerFrame");
    if (state.runningTempApp) {
      frame.removeAttribute("src");
      frame.srcdoc = wrapAppHtmlForDarkDesktop(state.runningTempApp.html);
      return;
    }
    const app = state.apps.find((a) => a.id === state.runningAppId);
    if (app) await runApp(app);
  });

  document.getElementById("btnEditRunningApp").addEventListener("click", () => {
    const app = state.apps.find((a) => a.id === state.runningAppId);
    if (app) openAppModal(app);
  });

  async function renderAppFilesList(appId) {
    const sec = document.getElementById("appFilesSection");
    const list = document.getElementById("appFilesList");
    if (!appId) {
      sec.style.display = "none";
      return;
    }
    sec.style.display = "flex";
    const files = await api().list_app_files(appId);
    list.innerHTML = "";
    if (!files || files.length === 0) {
      list.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">No extra files yet. Click "Load from Files" to add JSON, images, .sw, CSS, JS, etc.</span>`;
      return;
    }
    files.forEach((f) => {
      const chip = document.createElement("span");
      chip.className = "label-chip";
      chip.innerHTML = `${escapeHtml(f.name)} <button type="button" title="Delete file">&times;</button>`;
      chip.querySelector("button").addEventListener("click", async () => {
        if (!confirm(`Delete "${f.name}" from app folder?`)) return;
        await api().delete_app_file(appId, f.name);
        renderAppFilesList(appId);
      });
      list.appendChild(chip);
    });
  }

  function openAppModal(app) {
    state.editingAppId = app && app.id ? app.id : null;
    document.getElementById("appModalTitle").textContent = state.editingAppId ? "Edit Mini App" : "New Mini App";
    document.getElementById("appEmojiInput").value = (app && app.emoji) || "🚀";
    document.getElementById("appTitleInput").value = (app && app.title) || "";
    document.getElementById("appDescInput").value = (app && app.description) || "";
    document.getElementById("appHtmlInput").value = (app && app.html) || "";
    renderAppFilesList(state.editingAppId);
    openModal("appEditorModal");
    document.getElementById("appTitleInput").focus();
  }

  async function uploadAppFilesIntoModal(createNewIfClosed) {
    if (createNewIfClosed) {
      const res = await api().upload_app_files(null);
      if (!res || !res.app_id) return;
      state.apps = res.apps || state.apps;
      const created = state.apps.find((a) => a.id === res.app_id);
      if (created) openAppModal(created);
      renderAppsSection();
      showToast("App uploaded");
      return;
    }

    if (!state.editingAppId) {
      const title = document.getElementById("appTitleInput").value.trim() || "New App";
      const newApps = await api().save_app({
        title,
        emoji: document.getElementById("appEmojiInput").value.trim() || "🚀",
        description: document.getElementById("appDescInput").value.trim(),
        html: document.getElementById("appHtmlInput").value,
      });
      state.editingAppId = newApps[0].id;
      state.apps = newApps;
    }
    const res = await api().upload_app_files(state.editingAppId);
    if (!res) return;
    state.apps = res.apps || state.apps;
    const cur = state.apps.find((a) => a.id === state.editingAppId);
    if (cur && cur.html) document.getElementById("appHtmlInput").value = cur.html;
    renderAppFilesList(state.editingAppId);
    showToast("Files added to app folder");
  }

  document.getElementById("btnNewApp").addEventListener("click", () => openAppModal(null));
  document.getElementById("btnUploadAppFiles").addEventListener("click", () => uploadAppFilesIntoModal(true));
  document.getElementById("btnModalUploadAppFiles").addEventListener("click", () => uploadAppFilesIntoModal(false));
  document.getElementById("btnUploadAppFolder").addEventListener("click", async () => {
    const res = await api().upload_app_folder();
    if (res && res.apps) {
      state.apps = res.apps;
      renderAppsSection();
      showToast(`Imported app "${res.app.title}"`);
    }
  });

  document.getElementById("btnSaveApp").addEventListener("click", async () => {
    const title = document.getElementById("appTitleInput").value.trim();
    if (!title) return;
    const payload = {
      id: state.editingAppId,
      title,
      emoji: document.getElementById("appEmojiInput").value.trim() || "🚀",
      description: document.getElementById("appDescInput").value.trim(),
      html: document.getElementById("appHtmlInput").value,
    };
    state.apps = await api().save_app(payload);
    closeModal("appEditorModal");
    if (state.runningTempApp && !payload.id && state.apps.length) {
      state.runningTempApp = null;
      state.runningAppId = state.apps[0].id;
    }
    if (state.runningAppId) {
      const running = state.apps.find((a) => a.id === state.runningAppId);
      if (running) {
        document.getElementById("appRunnerFrame").srcdoc = wrapAppHtmlForDarkDesktop(running.html);
        document.getElementById("runningAppTitle").textContent = `${running.emoji || "🚀"} ${running.title}`;
      }
    }
    renderAppsSection();
    showToast("App saved");
  });

  // ── Per-App Persistent Storage Bridge ───────────────────────────────────────
  window.addEventListener("message", async (e) => {
    if (!e.data || e.data.type !== "folio-app-set-data") return;
    const { appId, data } = e.data;
    if (appId && api() && api().set_app_data) {
      await api().set_app_data(appId, data || {});
    }
  });

  // ── Tab Sections Manager (Enable/Disable + Drag/Reorder) ────────────────────
  const TAB_LABELS = {
    notes: "📝 Notes",
    calendar: "📅 Calendar",
    habits: "✅ Habit Tracker",
    encrypted: "🔒 Encrypted Vault",
    chat: "💬 AI Chat",
    apps: "🚀 Mini Apps",
    files: "🗂️ Files Vault",
  };

  function getTabsConfig() {
    const cfg = Array.isArray(state.settings.tabs_config) ? state.settings.tabs_config : [];
    const seen = new Set();
    const clean = [];
    cfg.forEach((t) => {
      if (t && t.id && TAB_LABELS[t.id] && !seen.has(t.id)) {
        seen.add(t.id);
        clean.push({ id: t.id, enabled: t.enabled !== false });
      }
    });
    Object.keys(TAB_LABELS).forEach((id) => {
      if (!seen.has(id)) clean.push({ id, enabled: true });
    });
    return clean;
  }

  function applyTabsConfig() {
    const rail = document.getElementById("railTabsContainer");
    const cfg = getTabsConfig();
    state.settings.tabs_config = cfg;

    cfg.forEach((t) => {
      const btn = rail.querySelector(`.rail-btn[data-section="${t.id}"]`);
      if (btn) {
        btn.style.display = t.enabled ? "flex" : "none";
        rail.appendChild(btn);
      }
    });

    const activeCfg = cfg.find((t) => t.id === state.section);
    if (!activeCfg || !activeCfg.enabled) {
      const firstEnabled = cfg.find((t) => t.enabled);
      if (firstEnabled) switchSection(firstEnabled.id);
    }
    renderTabManager();
  }

  function renderTabManager() {
    const list = document.getElementById("tabManagerList");
    if (!list) return;
    const cfg = getTabsConfig();
    list.innerHTML = "";
    cfg.forEach((t, idx) => {
      const row = document.createElement("div");
      row.className = "tab-mgr-row";
      row.innerHTML = `
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" ${t.enabled ? "checked" : ""} style="accent-color:var(--accent);" />
          <span>${escapeHtml(TAB_LABELS[t.id] || t.id)}</span>
        </label>
        <div style="display:flex;gap:4px;">
          <button type="button" class="folder-act-btn" data-up ${idx === 0 ? "disabled" : ""} title="Move Up">↑</button>
          <button type="button" class="folder-act-btn" data-down ${idx === cfg.length - 1 ? "disabled" : ""} title="Move Down">↓</button>
        </div>
      `;
      row.querySelector("input").addEventListener("change", async (e) => {
        const enabledCount = cfg.filter((x) => x.enabled).length;
        if (!e.target.checked && enabledCount <= 1) {
          e.target.checked = true;
          showToast("At least one tab must remain enabled");
          return;
        }
        cfg[idx].enabled = e.target.checked;
        state.settings.tabs_config = cfg;
        applyTabsConfig();
        await api().update_settings({ tabs_config: cfg });
      });
      row.querySelector("[data-up]").addEventListener("click", async () => {
        if (idx === 0) return;
        [cfg[idx - 1], cfg[idx]] = [cfg[idx], cfg[idx - 1]];
        state.settings.tabs_config = cfg;
        applyTabsConfig();
        await api().update_settings({ tabs_config: cfg });
      });
      row.querySelector("[data-down]").addEventListener("click", async () => {
        if (idx >= cfg.length - 1) return;
        [cfg[idx + 1], cfg[idx]] = [cfg[idx], cfg[idx + 1]];
        state.settings.tabs_config = cfg;
        applyTabsConfig();
        await api().update_settings({ tabs_config: cfg });
      });
      list.appendChild(row);
    });
  }

  // Drag & Drop Reorder directly on Left App Rail
  let draggedTabId = null;
  document.querySelectorAll("#railTabsContainer .rail-btn[data-section]").forEach((btn) => {
    btn.addEventListener("dragstart", (e) => {
      draggedTabId = btn.dataset.section;
      btn.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    });
    btn.addEventListener("dragend", () => {
      btn.classList.remove("dragging");
      document.querySelectorAll("#railTabsContainer .rail-btn").forEach((b) => b.classList.remove("drag-over"));
      draggedTabId = null;
    });
    btn.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (draggedTabId && draggedTabId !== btn.dataset.section) {
        btn.classList.add("drag-over");
      }
    });
    btn.addEventListener("dragleave", () => btn.classList.remove("drag-over"));
    btn.addEventListener("drop", async (e) => {
      e.preventDefault();
      btn.classList.remove("drag-over");
      const targetId = btn.dataset.section;
      if (!draggedTabId || draggedTabId === targetId) return;
      const cfg = getTabsConfig();
      const fromIdx = cfg.findIndex((t) => t.id === draggedTabId);
      const toIdx = cfg.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return;
      const [moved] = cfg.splice(fromIdx, 1);
      cfg.splice(toIdx, 0, moved);
      state.settings.tabs_config = cfg;
      applyTabsConfig();
      await api().update_settings({ tabs_config: cfg });
    });
  });

  // ── Files Vault Section ─────────────────────────────────────────────────────
  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function fileIcon(ext) {
    if (ext === ".pdf") return "📕";
    if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"].includes(ext)) return "🖼️";
    if ([".mp4", ".webm", ".mov", ".m4v", ".ogv"].includes(ext)) return "🎬";
    if ([".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"].includes(ext)) return "🎵";
    if ([".md", ".txt", ".json", ".csv", ".log", ".py", ".js", ".css", ".html", ".xml"].includes(ext)) return "📄";
    return "📦";
  }

  function renderFilesSection() {
    // Populate Folder & Tag filters
    const fSel = document.getElementById("fileFolderFilter");
    const tSel = document.getElementById("fileTagFilter");
    fSel.innerHTML = '<option value="All">📁 All Folders</option>';
    (state.fileFolders || ["Root"]).forEach((fld) => {
      const opt = document.createElement("option");
      opt.value = fld;
      opt.textContent = `📁 ${fld}`;
      if (fld === state.fileFolderFilter) opt.selected = true;
      fSel.appendChild(opt);
    });

    const allTags = new Set();
    state.files.forEach((f) => (f.tags || []).forEach((t) => allTags.add(t)));
    tSel.innerHTML = '<option value="All"># All Tags</option>';
    Array.from(allTags)
      .sort()
      .forEach((tag) => {
        const opt = document.createElement("option");
        opt.value = tag;
        opt.textContent = `#${tag}`;
        if (tag === state.fileTagFilter) opt.selected = true;
        tSel.appendChild(opt);
      });

    const container = document.getElementById("filesListContainer");
    const q = (state.fileSearchQuery || "").trim().toLowerCase();
    const filtered = state.files.filter((f) => {
      if (state.fileFolderFilter !== "All" && f.folder !== state.fileFolderFilter) return false;
      if (state.fileTagFilter !== "All" && !(f.tags || []).includes(state.fileTagFilter)) return false;
      if (q && !f.name.toLowerCase().includes(q) && !(f.tags || []).some((t) => t.toLowerCase().includes(q))) return false;
      return true;
    });
    container.innerHTML = "";

    if (filtered.length === 0) {
      container.innerHTML = `<div style="padding:24px 12px;text-align:center;color:var(--text-muted);font-size:13px;">No files match filter.</div>`;
    } else {
      filtered.forEach((f) => {
        const card = document.createElement("div");
        card.className = "note-card" + (f.rel_path === state.activeFileRelPath ? " active" : "");
        const tagsHtml = (f.tags || [])
          .slice(0, 3)
          .map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`)
          .join("");
        card.innerHTML = `
          <div class="note-card-top">
            <span class="note-card-title">${fileIcon(f.ext)} ${escapeHtml(f.name)}</span>
          </div>
          <div class="note-card-meta">
            <div class="note-card-tags">${tagsHtml || `<span class="mini-tag">📁 ${escapeHtml(f.folder)}</span>`}</div>
            <span>${formatBytes(f.size)}</span>
          </div>
        `;
        card.addEventListener("click", () => {
          state.activeFileRelPath = f.rel_path;
          renderFilesSection();
        });
        container.appendChild(card);
      });
    }

    const active = state.files.find((f) => f.rel_path === state.activeFileRelPath) || null;
    const emptyEl = document.getElementById("fileEmptyState");
    const activeEl = document.getElementById("fileActiveView");
    if (!active) {
      emptyEl.style.display = "flex";
      activeEl.style.display = "none";
    } else {
      emptyEl.style.display = "none";
      activeEl.style.display = "flex";
      renderFileMetaControls(active);
      renderFilePreview(active);
    }
  }

  function renderFileMetaControls(file) {
    const moveSel = document.getElementById("activeFileFolderSelect");
    moveSel.innerHTML = "";
    (state.fileFolders || ["Root"]).forEach((fld) => {
      const opt = document.createElement("option");
      opt.value = fld;
      opt.textContent = `📁 ${fld}`;
      if (fld === file.folder) opt.selected = true;
      moveSel.appendChild(opt);
    });

    const bar = document.getElementById("activeFileTagsBar");
    const inp = document.getElementById("addFileTagInput");
    bar.querySelectorAll(".label-chip").forEach((el) => el.remove());
    (file.tags || []).forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "label-chip";
      chip.innerHTML = `#${escapeHtml(tag)} <button type="button">&times;</button>`;
      chip.querySelector("button").addEventListener("click", async () => {
        const nextTags = (file.tags || []).filter((t) => t !== tag);
        state.files = await api().set_file_tags(file.rel_path, nextTags);
        renderFilesSection();
      });
      bar.insertBefore(chip, inp);
    });
  }

  async function renderFilePreview(file) {
    document.getElementById("activeFileName").textContent = `${fileIcon(file.ext)} ${file.name}`;
    document.getElementById("activeFileMeta").textContent = `${formatBytes(file.size)} · ${(file.modified || "").replace("T", " ")}`;
    const body = document.getElementById("filePreviewBody");
    body.innerHTML = "";

    const ext = (file.ext || "").toLowerCase();
    if (ext === ".pdf") {
      body.innerHTML = `<iframe class="file-preview-frame" src="${escapeHtml(file.uri)}"></iframe>`;
    } else if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"].includes(ext)) {
      body.innerHTML = `<img src="${escapeHtml(file.uri)}" alt="${escapeHtml(file.name)}" style="max-width:100%;max-height:100%;border-radius:10px;object-fit:contain;" />`;
    } else if ([".mp4", ".webm", ".mov", ".m4v", ".ogv"].includes(ext)) {
      body.innerHTML = `<video controls src="${escapeHtml(file.uri)}" style="max-width:100%;max-height:100%;border-radius:10px;"></video>`;
    } else if ([".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"].includes(ext)) {
      body.innerHTML = `<div style="text-align:center;width:100%;max-width:480px;"><div style="font-size:42px;margin-bottom:14px;">🎵</div><audio controls src="${escapeHtml(file.uri)}" style="width:100%;"></audio></div>`;
    } else if (ext === ".md") {
      const txt = await api().read_file_text(file.rel_path);
      body.innerHTML = `<div class="preview-surface" style="border:none;width:100%;height:100%;">${window.FolioMarkdown.render(txt)}</div>`;
      wireCodeCopyButtons(body);
    } else if ([".txt", ".json", ".csv", ".log", ".py", ".js", ".ts", ".css", ".html", ".xml", ".yaml", ".yml", ".ini", ".toml"].includes(ext)) {
      const txt = await api().read_file_text(file.rel_path);
      body.innerHTML = `<pre class="file-preview-text">${escapeHtml(txt)}</pre>`;
    } else {
      body.innerHTML = `<div class="empty-state"><div style="font-size:48px;">📦</div><h3>${escapeHtml(file.name)}</h3><p>${formatBytes(file.size)} — Preview not available for this file type. Use Download to save a copy.</p></div>`;
    }
  }

  async function handleUploadFiles() {
    if (!api()) return;
    const targetFolder = state.fileFolderFilter !== "All" ? state.fileFolderFilter : "Root";
    const res = await api().upload_files(targetFolder);
    state.files = res.files || [];
    state.fileFolders = res.folders || state.fileFolders;
    if (state.files.length && !state.activeFileRelPath) {
      state.activeFileRelPath = state.files[0].rel_path;
    }
    renderFilesSection();
    showToast("Files updated");
  }

  document.getElementById("btnUploadFiles").addEventListener("click", handleUploadFiles);
  document.getElementById("btnEmptyUploadFiles").addEventListener("click", handleUploadFiles);
  document.getElementById("btnNewFileFolder").addEventListener("click", async () => {
    const name = prompt("New folder name inside Files Vault:");
    if (!name || !name.trim()) return;
    state.fileFolders = await api().create_file_folder(name.trim());
    state.fileFolderFilter = name.trim();
    renderFilesSection();
  });
  document.getElementById("fileFolderFilter").addEventListener("change", (e) => {
    state.fileFolderFilter = e.target.value;
    renderFilesSection();
  });
  document.getElementById("fileTagFilter").addEventListener("change", (e) => {
    state.fileTagFilter = e.target.value;
    renderFilesSection();
  });
  document.getElementById("fileSearchInput").addEventListener("input", (e) => {
    state.fileSearchQuery = e.target.value;
    renderFilesSection();
  });

  document.getElementById("activeFileFolderSelect").addEventListener("change", async (e) => {
    const active = state.files.find((f) => f.rel_path === state.activeFileRelPath);
    if (!active) return;
    state.files = await api().move_file(active.rel_path, e.target.value);
    const moved = state.files.find((f) => f.name === active.name && f.folder === e.target.value);
    if (moved) state.activeFileRelPath = moved.rel_path;
    renderFilesSection();
    showToast(`Moved to ${e.target.value}`);
  });

  document.getElementById("addFileTagInput").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const val = e.target.value.trim().replace(/^#/, "");
    const active = state.files.find((f) => f.rel_path === state.activeFileRelPath);
    if (!val || !active) return;
    const nextTags = Array.from(new Set([...(active.tags || []), val]));
    state.files = await api().set_file_tags(active.rel_path, nextTags);
    e.target.value = "";
    renderFilesSection();
  });

  document.getElementById("btnRenameFile").addEventListener("click", async () => {
    const active = state.files.find((f) => f.rel_path === state.activeFileRelPath);
    if (!active) return;
    const next = prompt(`Rename "${active.name}" to:`, active.name);
    if (!next || !next.trim() || next.trim() === active.name) return;
    state.files = await api().rename_file(active.rel_path, next.trim());
    const updated = state.files.find((f) => f.name === next.trim() && f.folder === active.folder);
    if (updated) state.activeFileRelPath = updated.rel_path;
    renderFilesSection();
    showToast("File renamed");
  });

  document.getElementById("btnDownloadFile").addEventListener("click", async () => {
    if (!state.activeFileRelPath) return;
    const saved = await api().download_file(state.activeFileRelPath);
    if (saved) showToast("File downloaded");
  });

  document.getElementById("btnDeleteFile").addEventListener("click", async () => {
    if (!state.activeFileRelPath) return;
    if (!confirm(`Delete "${state.activeFileRelPath}" permanently?`)) return;
    state.files = await api().delete_file(state.activeFileRelPath);
    state.activeFileRelPath = state.files.length ? state.files[0].rel_path : null;
    renderFilesSection();
    showToast("File deleted");
  });

  // ── Vault File Picker Modal (Embed Media or Mention File in Note) ───────────
  function openVaultFilePicker(ta) {
    state.pendingVaultFileTa = ta;
    document.getElementById("vaultFileSearchInput").value = "";
    renderVaultFilePicker("");
    openModal("pickVaultFileModal");
    document.getElementById("vaultFileSearchInput").focus();
  }

  function renderVaultFilePicker(query) {
    const list = document.getElementById("vaultFilePickerList");
    const q = query.trim().toLowerCase();
    const items = state.files.filter((f) => !q || f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q));
    list.innerHTML = "";
    if (items.length === 0) {
      list.innerHTML = `<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:13px;">No uploaded files found. Upload files in the Files tab first.</div>`;
      return;
    }
    items.forEach((f) => {
      const isMedia = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".mp4", ".webm", ".mov", ".m4v", ".ogv", ".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"].includes(f.ext);
      const row = document.createElement("div");
      row.className = "tab-mgr-row";
      row.innerHTML = `
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${fileIcon(f.ext)} ${escapeHtml(f.rel_path)}</span>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          ${isMedia ? '<button type="button" class="secondary-btn" data-embed style="padding:3px 8px;font-size:11.5px;">Embed Media</button>' : ""}
          <button type="button" class="primary-btn" data-mention style="padding:3px 8px;font-size:11.5px;">Mention</button>
        </div>
      `;
      const embedBtn = row.querySelector("[data-embed]");
      if (embedBtn) {
        embedBtn.addEventListener("click", () => {
          insertSnippetIntoPendingTa(`![${f.name}](${f.uri})`);
        });
      }
      row.querySelector("[data-mention]").addEventListener("click", () => {
        insertSnippetIntoPendingTa(`[[file:${f.rel_path}]]`);
      });
      list.appendChild(row);
    });
  }

  function insertSnippetIntoPendingTa(snippet) {
    const ta = state.pendingVaultFileTa;
    closeModal("pickVaultFileModal");
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    ta.setRangeText(snippet, start, end, "end");
    ta.focus();
    ta.dispatchEvent(new Event("input"));
  }

  document.getElementById("vaultFileSearchInput").addEventListener("input", (e) => renderVaultFilePicker(e.target.value));

  // ── First Launch & GitHub Link ──────────────────────────────────────────────
  document.getElementById("btnFirstLaunchDefault").addEventListener("click", async () => {
    state.settings.first_launch_done = true;
    await api().update_settings({ first_launch_done: true });
    closeModal("firstLaunchModal");
  });

  document.getElementById("btnFirstLaunchChoose").addEventListener("click", async () => {
    const data = await api().choose_vault_folder();
    if (data) {
      closeModal("firstLaunchModal");
      applyInitialData(data);
      showToast("Storage folder selected");
    }
  });

  document.getElementById("btnOpenGithub").addEventListener("click", () => {
    if (api() && api().open_external_url) {
      api().open_external_url("https://github.com/rooki-byte/Folio-Note");
    }
  });
  document.getElementById("btnOpenGithubFooter").addEventListener("click", () => {
    if (api() && api().open_external_url) {
      api().open_external_url("https://github.com/rooki-byte/Folio-Note");
    }
  });

  // ── Encrypted Media Upload & Decryption ─────────────────────────────────────
  const encBlobCache = new Map();

  async function encryptBytesWithKey(key, uint8Array) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const ct = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, uint8Array);
    return { iv: bufToB64(iv), ct: bufToB64(ct) };
  }

  async function decryptBytesWithKey(key, payload) {
    const iv = b64ToBuf(payload.iv);
    const ct = b64ToBuf(payload.ct);
    const pt = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new Uint8Array(pt);
  }

  async function uploadAndInsertEncryptedMedia(ta) {
    if (!state.encUnlocked || !state.encKey || !api()) {
      showToast("Unlock Encrypted Vault first");
      return;
    }
    const picked = await api().pick_any_file_bytes();
    if (!picked) return;
    if (picked.error) {
      showToast(picked.error);
      return;
    }
    const bytes = b64ToBuf(picked.b64);
    const enc = await encryptBytesWithKey(state.encKey, bytes);
    const fileId = "ef-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    await api().save_encrypted_file(fileId, {
      id: fileId,
      name: picked.name,
      mime: picked.mime || "application/octet-stream",
      iv: enc.iv,
      ct: enc.ct,
    });
    const snippet = `![${picked.name}](folio-enc://${fileId})`;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    ta.setRangeText(snippet, start, end, "end");
    ta.focus();
    ta.dispatchEvent(new Event("input"));
    showToast(`Encrypted & embedded ${picked.name}`);
  }

  async function resolveEncryptedMedia(previewEl) {
    if (!state.encUnlocked || !state.encKey || !api()) return;
    const els = previewEl.querySelectorAll(".md-enc-media[data-enc-file]");
    for (const el of els) {
      const fileId = el.dataset.encFile;
      if (!fileId) continue;
      let blobUrl = encBlobCache.get(fileId);
      if (!blobUrl) {
        const stored = await api().load_encrypted_file(fileId);
        if (!stored) continue;
        try {
          const bytes = await decryptBytesWithKey(state.encKey, stored);
          const blob = new Blob([bytes], { type: stored.mime || "application/octet-stream" });
          blobUrl = URL.createObjectURL(blob);
          encBlobCache.set(fileId, blobUrl);
        } catch {
          continue;
        }
      }
      el.src = blobUrl;
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
})();
