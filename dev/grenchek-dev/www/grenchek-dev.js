(() => {
  "use strict";

  const API_BASE_URL = "https://bookmark-manager-html.2022gladyslacia.workers.dev";
  const DELETE_PHRASE = "DELETE";
  const KEY_TOKEN = "bookmarkManagerToken";
  const KEY_USER = "bookmarkManagerUser";
  const KEY_T_TAB = "bookmarkTranslateActiveTab";

  const TOOLS = [["home","Home"],["task","Task"],["matrix","Eisenhower Matrix"],["calendar","Calendar"],["pomodoro","Pomodoro"],["countdown","Countdown"],["grocery","Grocery List"],["translate","Translate"],["teleprompter","Teleprompter"],["analytics","Analytics"]];
  const $ = (id) => document.getElementById(id);
  const loginView = $("loginView");
  const loginForm = $("loginForm");
  const loginUsername = $("loginUsername");
  const loginPassword = $("loginPassword");
  const loginSubmit = $("loginSubmit");
  const loginError = $("loginError");
  const appView = $("appView");
  const userLabel = $("userLabel");
  const logoutButton = $("logoutButton");
  const pageError = $("pageError");
  const toolButton = $("toolButton");
  const toolIcon = $("toolIcon");
  const toolMenu = $("toolMenu");
  const toolTitle = $("toolTitle");
  const sidebar = $("sidebar");
  const scrim = $("scrim");
  const tabButton = $("tabButton");
  const modeButton = $("modeButton");
  const modeMenu = $("modeMenu");
  const offline = $("offline");
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } }
  };
  const state = { token: store.get(KEY_TOKEN), user: store.get(KEY_USER) || "" };
  const tTabList = $("nav-translate");
  const tModeSelect = $("t-modeSelect");
  const tConvTitle = $("t-convTitle");
  const tMessagesEl = $("t-messages");
  const tComposer = $("t-composer");
  const tInputText = $("t-inputText");
  const tTranslateButton = $("t-translateButton");
  const tState = {
    modes: [],
    tabs: [],
    messages: {},
    activeId: null,
    pending: null,
    busy: false,
    editingTitle: false
  };
  const tActiveTab = () => tState.tabs.find((tab) => tab.id === tState.activeId);

  const tSetTitleEditing = () => {};
  function tRenderTitle() {
    const tab = tActiveTab();
    tConvTitle.textContent = tab ? tab.title : "";
    sRender();
  }

  /* ---------- Sidebar tab items ---------- */

  let sEditing = null;   // { id, title } while a title is being edited

  function sRender() {
    const list = $("sideTabs");
    list.replaceChildren();
    tState.tabs.forEach((tab) => {
      const editing = sEditing && sEditing.id === tab.id;
      const row = el("div", "tab-row");
      const item = el("div", "tab-item");
      if (tab.id === tState.activeId) item.setAttribute("aria-current", "true");
      let title;
      if (editing) {
        title = el("input", "conv-title-input");
        title.maxLength = 80;
        title.value = sEditing.title;
        title.setAttribute("aria-label", "Tab title");
        title.addEventListener("input", () => { sEditing.title = title.value; });
        title.addEventListener("keydown", (event) => {
          if (event.key === "Enter") { event.preventDefault(); sSave(tab); }
          else if (event.key === "Escape") { sEditing = null; sRender(); }
        });
      } else {
        title = el("span", "tab-title", tab.title);
      }
      item.append(title, el("span", "tab-mode", modeLabel(tab.mode_id)));

      const button = el("button", "ic tab-edit");
      button.type = "button";
      button.setAttribute("aria-label", editing ? "Save title" : "Edit title");
      button.innerHTML = `<svg aria-hidden="true"><use href="#i-${editing ? "check" : "edit"}"/></svg>`; // static markup only
      button.addEventListener("click", () => {
        if (editing) { sSave(tab); return; }
        sEditing = { id: tab.id, title: tab.title };
        sRender();
        list.querySelector("input").select();
      });
      const more = el("button", "ic tab-edit tab-more");
      more.type = "button";
      more.setAttribute("aria-label", "Tab options");
      more.setAttribute("aria-expanded", String(sMenu === tab.id));
      more.innerHTML = '<svg aria-hidden="true"><use href="#i-more"/></svg>'; // static markup only
      more.addEventListener("click", () => {
        sMenu = sMenu === tab.id ? null : tab.id;
        sRender();
      });
      row.append(more, item, button);
      list.append(row);

      if (sMenu === tab.id) {
        const menu = el("div", "settings-menu row-menu");
        [["Clear conversation", openClear], ["Delete tab", openDeleteTab]].forEach(([label, open]) => {
          const choice = el("button", "", label);
          choice.type = "button";
          choice.addEventListener("click", () => open(tab));
          menu.append(choice);
        });
        list.append(menu);
      }
    });
  }

  async function sSave(tab) {
    const title = sEditing.title.replace(/\s+/g, " ").trim();
    if (!title) return;
    try {
      if (title !== tab.title) {
        const data = await api(`/api/translate/tabs/${tab.id}`, { method: "PUT", body: { title } });
        tab.title = data.tab.title;
      }
      sEditing = null;
      showError("");
      tRenderTabs();
    } catch (error) {
      setSidebar(false);   // so the message can be seen
      showError(error.message);
    }
  }

  function closeMenus() {
    $("m-menu").hidden = true;
    $("m-button").setAttribute("aria-expanded", "false");
    $("c-menu").hidden = true;
    $("c-button").setAttribute("aria-expanded", "false");
    document.querySelectorAll(".c-date .drop").forEach((node) => { node.lastChild.hidden = true; node.firstChild.setAttribute("aria-expanded", "false"); });
    [[toolMenu, toolButton], [tTabList, tabButton], [modeMenu, modeButton]].forEach(([menu, button]) => {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
    });
  }
  const closeSidebarOnNarrow = () => closeMenus();

  function setSidebar(open) {
    sidebar.classList.toggle("open", open);
    sidebar.inert = !open;
    scrim.hidden = !open;
    if (!open && (sEditing || sMenu)) { sEditing = null; sMenu = null; sRender(); }
  }

  function showLogin(message) {
    appView.hidden = true;
    loginView.hidden = false;
    loginError.textContent = message || "";
    loginError.hidden = !message;
    loginPassword.value = "";
    applyOffline();
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    userLabel.textContent = state.user;
    setTool("home");
    gLoad();
    gLoadTimes();
    kLoad();
    nLoad();
    rLoad();
    cLoad();
    if (state.token) tLoadAll();
  }

  function signOut(message) {
    state.token = null;
    state.user = "";
    gReset();
    kReset();
    nReset();
    rReset();
    cReset();
    window.grenchekPomodoro.reset();
    [KEY_TOKEN, KEY_USER, KEY_T_TAB].forEach(store.remove);
    Object.assign(tState, { modes: [], tabs: [], messages: {}, activeId: null, pending: null, busy: false });
    [tMessagesEl, tTabList, tModeSelect, tConvTitle, $("sideTabs")].forEach((node) => node.replaceChildren());
    tInputText.value = "";
    popCloseAll();
    closeMenus();
    setSidebar(false);
    showError("");
    showLogin(message);
  }

  function setTool(id) {
    const label = TOOLS.find(([key]) => key === id)[1];
    toolTitle.textContent = label;
    toolIcon.setAttribute("href", `#i-${id}`);
    toolMenu.querySelectorAll("button").forEach((item) => item.setAttribute("aria-checked", String(item.dataset.tool === id)));
    const translating = id === "translate";
    $("tool-translate").hidden = !translating;
    $("translateBar").hidden = !translating;
    $("sideTabs").hidden = !translating;
    $("newButton").hidden = !translating;
    $("soon").hidden = translating;
    $("soon").textContent = `${label} is not built yet.`;
    gShow(id);
    mShow(id);
    kShow(id);
    pShow(id);
    rShow(id);
    nShow(id);
    cShow(id);
    if (id === "task" && rState.tab !== "task") toolTitle.textContent = rState.tab === "routine" ? "Task (Routine)" : "# Notes";
    closeMenus();
    applyOffline();
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function showError(message) {
    pageError.textContent = message || "";
    pageError.hidden = !message;
  }
  async function api(path, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (state.token) headers.Authorization = `Bearer ${state.token}`;

    let response;
    try {
      response = await fetch(`${API_BASE_URL.replace(/\/+$/, "")}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit"
      });
    } catch {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }

    const refreshed = response.headers.get("X-Refreshed-Token");
    if (refreshed && state.token) {
      state.token = refreshed;
      store.set(KEY_TOKEN, refreshed);
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== "/api/auth/login") {
      signOut("Your session expired. Log in again.");
      throw new Error("Your session expired. Log in again.");
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  function modeLabel(id) {
    const mode = tState.modes.find((item) => item.id === id);
    return mode ? mode.label : id || "";
  }
  function tRenderTabs() {
    tRenderTitle();
    tTabList.replaceChildren();
    tState.tabs.forEach((tab) => {
      const button = el("button", "tab-item");
      button.type = "button";
      if (tab.id === tState.activeId) button.setAttribute("aria-current", "true");
      button.append(el("span", "tab-title", tab.title), el("span", "tab-mode", modeLabel(tab.mode_id)));
      button.addEventListener("click", () => {
        tSetActive(tab.id);
        closeSidebarOnNarrow();
      });
      tTabList.appendChild(button);
    });
  }
  function tRenderHeader() {
    const tab = tActiveTab();
    tModeSelect.replaceChildren();
    tState.modes.forEach((mode) => {
      const option = el("option", "", mode.label);
      option.value = mode.id;
      tModeSelect.appendChild(option);
    });
    if (tab) tModeSelect.value = tab.mode_id;
  }
  function tMessageNode(message) {
    const wrap = el("div", `msg msg-${message.role}`);

    if (message.role === "assistant") {
      const head = el("div", "msg-head");
      head.appendChild(el("span", "msg-label", modeLabel(message.mode_id)));
      const copy = el("button", "", "Copy");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(message.content);
          copy.textContent = "Copied";
        } catch {
          copy.textContent = "Copy failed";
        }
        setTimeout(() => { copy.textContent = "Copy"; }, 1500);
      });
      head.appendChild(copy);
      wrap.appendChild(head);
    }

    wrap.appendChild(el("div", "msg-body", message.content));

    if (message.role === "user") {
      const actions = el("div", "msg-actions");
      const remove = el("button", "", "Delete");
      remove.type = "button";
      remove.addEventListener("click", () => tDeleteMessage(message));
      actions.appendChild(remove);
      wrap.appendChild(actions);
    }
    return wrap;
  }
  function tRenderMessages() {
    const list = tState.messages[tState.activeId];
    const pending = tState.pending && tState.pending.tabId === tState.activeId ? tState.pending : null;
    tMessagesEl.replaceChildren();

    if (!list) {
      tMessagesEl.appendChild(el("p", "empty", "Loading conversation..."));
      return;
    }
    if (!list.length && !pending) {
      tMessagesEl.appendChild(el("p", "empty", "Choose a mode, then paste the text you want translated below."));
      return;
    }
    list.forEach((message) => tMessagesEl.appendChild(tMessageNode(message)));
    if (pending) {
      tMessagesEl.appendChild(el("div", "msg msg-user")).appendChild(el("div", "msg-body", pending.text));
      const wait = el("div", "msg msg-assistant msg-pending");
      wait.appendChild(el("div", "msg-body", "Translating..."));
      tMessagesEl.appendChild(wait);
    }
    tMessagesEl.scrollTop = tMessagesEl.scrollHeight;
  }
  async function tSetActive(id) {
    tSetTitleEditing(false);
    tState.activeId = id;
    store.set(KEY_T_TAB, String(id));
    showError("");
    tRenderTabs();
    tRenderHeader();
    tRenderMessages();
    if (tState.messages[id]) return;
    try {
      const data = await api(`/api/translate/tabs/${id}/messages`);
      tState.messages[id] = data.messages;
    } catch (error) {
      showError(error.message);
      return;
    }
    if (tState.activeId === id) tRenderMessages();
  }
  async function tCreateTab() {
    showError("");
    try {
      const modeId = (tActiveTab() || {}).mode_id || tState.modes[0].id;
      const data = await api("/api/translate/tabs", { method: "POST", body: { mode_id: modeId } });
      tState.tabs.unshift(data.tab);
      tState.messages[data.tab.id] = [];
      await tSetActive(data.tab.id);
      tInputText.focus();
    } catch (error) {
      showError(error.message);
    }
  }
  async function tLoadAll() {
    try {
      const [modes, tabs] = await Promise.all([api("/api/translate/modes"), api("/api/translate/tabs")]);
      tState.modes = modes.modes;
      tState.tabs = tabs.tabs;
    } catch (error) {
      if (state.token) showError(error.message);
      return;
    }
    if (!tState.modes.length) {
      showError("No translation modes are configured in the Worker.");
      return;
    }
    if (!tState.tabs.length) {
      await tCreateTab();
      return;
    }
    const saved = Number(store.get(KEY_T_TAB));
    await tSetActive(tState.tabs.some((tab) => tab.id === saved) ? saved : tState.tabs[0].id);
  }
  async function tChangeMode() {
    const tab = tActiveTab();
    if (!tab) return;
    const previous = tab.mode_id;
    tab.mode_id = tModeSelect.value;
    tRenderTabs();
    try {
      await api(`/api/translate/tabs/${tab.id}`, { method: "PUT", body: { mode_id: tab.mode_id } });
    } catch (error) {
      tab.mode_id = previous;
      tRenderHeader();
      tRenderTabs();
      showError(error.message);
    }
  }
  async function tDeleteMessage(message) {
    if (!window.confirm("Delete this message and its translation? They will also be removed from the database.")) return;
    const tabId = tState.activeId;
    try {
      const data = await api(`/api/translate/messages/${message.id}`, { method: "DELETE" });
      const gone = Array.isArray(data.deleted_ids) ? data.deleted_ids : [message.id];
      tState.messages[tabId] = tState.messages[tabId].filter((item) => !gone.includes(item.id));
      if (tState.activeId === tabId) tRenderMessages();
    } catch (error) {
      showError(error.message);
    }
  }
  async function tTranslate(event) {
    event.preventDefault();
    const text = tInputText.value.trim();
    if (!text || tState.busy || !tActiveTab()) return;

    const tabId = tState.activeId;
    tState.busy = true;
    tTranslateButton.disabled = true;
    tState.pending = { tabId, text };
    tInputText.value = "";
    tAutoGrow();
    showError("");
    tRenderMessages();

    try {
      const data = await api(`/api/translate/tabs/${tabId}/translate`, { method: "POST", body: { text } });
      (tState.messages[tabId] ||= []).push(data.user, data.assistant);
      const tab = tState.tabs.find((item) => item.id === tabId);
      if (tab) tab.title = data.title;
    } catch (error) {
      if (tState.activeId === tabId) {
        tInputText.value = text;
        tAutoGrow();
      }
      showError(error.message);
    } finally {
      tState.pending = null;
      tState.busy = false;
      tTranslateButton.disabled = false;
      if (state.token) {
        tRenderTabs();
        tRenderMessages();
        tInputText.focus();
      }
    }
  }
  function tAutoGrow() {
    tInputText.style.height = "auto";
    tInputText.style.height = `${Math.min(tInputText.scrollHeight, 200)}px`;
  }
  async function saveLocalLogin(username, password) {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try {
      if (!(await local.hasFolder()).value) {
        if (!window.confirm("To log in offline later, choose or create the folder Internal storage > GDLC Apps > grenchek-app.")) return;
        await local.chooseFolder();
      }
      await local.save({ username, password });
    } catch (error) {
      window.alert(error.message);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    loginSubmit.disabled = true;
    loginError.hidden = true;
    const username = loginUsername.value.trim();
    const password = loginPassword.value;
    try {
      let result = null;
      if (online) {
        try {
          result = await api("/api/auth/login", { method: "POST", body: { username, password } });
        } catch (error) {
          if (!error.message.startsWith("Could not reach the server")) throw error;
        }
      }
      if (result) {
        state.token = result.token;
        state.user = result.user.username;
        store.set(KEY_TOKEN, state.token);
        store.set(KEY_USER, state.user);
        await saveLocalLogin(state.user, password);
      } else {
        const local = window.Capacitor?.Plugins?.LocalLogin;
        if (!local) throw new Error("Could not reach the server. Check your connection and try again.");
        state.token = null;
        state.user = (await local.verify({ username, password })).username;
      }
      loginPassword.value = "";
      showApp();
    } catch (error) {
      loginError.textContent = error.message;
      loginError.hidden = false;
    } finally {
      loginSubmit.disabled = false;
    }
  }

  TOOLS.forEach(([id, label]) => {
    const item = el("button");
    item.type = "button";
    item.dataset.tool = id;
    item.setAttribute("role", "menuitemradio");
    item.innerHTML = `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`; // static markup only
    item.append(el("span", "", label));
    item.addEventListener("click", () => setTool(id));
    toolMenu.append(item);
  });

  [[toolButton, toolMenu], [tabButton, tTabList], [modeButton, modeMenu]].forEach(([button, menu]) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = menu.hidden;
      closeMenus();
      menu.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    });
  });
  modeMenu.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", closeMenus);
  document.querySelector(".js-sidebar-toggle").addEventListener("click", () => setSidebar(true));
  scrim.addEventListener("click", () => setSidebar(false));

  loginForm.addEventListener("submit", handleLogin);
  logoutButton.addEventListener("click", () => signOut(""));
  tModeSelect.addEventListener("change", tChangeMode);
  tComposer.addEventListener("submit", tTranslate);
  tInputText.addEventListener("input", tAutoGrow);
  const T_DEFAULT_TITLE = "New translation";
  const CLEAR_PHRASE = "CLEAR";
  const tClearModal = $("t-clearModal");
  const tClearForm = $("t-clearForm");
  const tClearPhrase = $("t-clearPhrase");
  const tClearError = $("t-clearError");
  const tClearConfirm = $("t-clearConfirm");
  const tDeleteModal = $("t-deleteModal");
  const tDeleteForm = $("t-deleteForm");
  const tDeletePhrase = $("t-deletePhrase");
  const tDeleteError = $("t-deleteError");
  const tDeleteConfirm = $("t-deleteConfirm");
  const openModals = [];
  function syncModalStack() {
    openModals.forEach((modal, index) => { modal.inert = index !== openModals.length - 1; });
    appView.inert = openModals.length > 0;
  }
  function popOpen(modal, focusNode) {
    if (!modal.hidden) return;
    modal.hidden = false;
    modal.returnFocus = document.activeElement;
    openModals.push(modal);
    syncModalStack();
    const target = focusNode || modal.querySelector("input, textarea, select, button");
    if (target) target.focus();
  }
  function popClose(modal) {
    if (modal.hidden) return;
    modal.hidden = true;
    modal.inert = false;
    const index = openModals.indexOf(modal);
    if (index !== -1) openModals.splice(index, 1);
    syncModalStack();
    const back = modal.returnFocus;
    modal.returnFocus = null;
    if (back && document.contains(back) && typeof back.focus === "function") back.focus();
  }
  function popCloseAll() {
    [...openModals].reverse().forEach(popClose);
  }
  async function tDeleteTab(event) {
    event.preventDefault();
    if (tDeletePhrase.value.trim() !== DELETE_PHRASE) return;
    const tab = tActiveTab();
    if (!tab) return;
    tDeleteConfirm.disabled = true;
    try {
      await api(`/api/translate/tabs/${tab.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } });
    } catch (error) {
      tDeleteError.textContent = error.message;
      tDeleteError.hidden = false;
      tDeleteConfirm.disabled = tDeletePhrase.value.trim() !== DELETE_PHRASE;
      return;
    }
    popClose(tDeleteModal);
    tState.tabs = tState.tabs.filter((item) => item.id !== tab.id);
    delete tState.messages[tab.id];
    if (tState.tabs.length) await tSetActive(tState.tabs[0].id);
    else await tCreateTab();
  }
  async function tClearConversation(event) {
    event.preventDefault();
    if (tClearPhrase.value.trim() !== CLEAR_PHRASE) return;
    const tab = tActiveTab();
    if (!tab) return;
    tClearConfirm.disabled = true;
    try {
      await api(`/api/translate/tabs/${tab.id}/messages`, { method: "DELETE", body: { confirm: CLEAR_PHRASE } });
      tState.messages[tab.id] = [];
      tab.title = T_DEFAULT_TITLE;
      popClose(tClearModal);
      tRenderTabs();
      tRenderMessages();
    } catch (error) {
      tClearError.textContent = error.message;
      tClearError.hidden = false;
    } finally {
      tClearConfirm.disabled = tClearPhrase.value.trim() !== CLEAR_PHRASE;
    }
  }
  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close]");
    if (!closer) return;
    const modal = closer.closest(".modal");
    if (modal && openModals.includes(modal)) popClose(modal);
  });
  tClearPhrase.addEventListener("input", () => {
    tClearConfirm.disabled = tClearPhrase.value.trim() !== CLEAR_PHRASE;
  });
  tClearForm.addEventListener("submit", tClearConversation);
  tDeletePhrase.addEventListener("input", () => {
    tDeleteConfirm.disabled = tDeletePhrase.value.trim() !== DELETE_PHRASE;
  });
  tDeleteForm.addEventListener("submit", tDeleteTab);

  let sMenu = null;   // id of the tab item whose choices are showing

  function openClear(tab) {
    setSidebar(false);
    tSetActive(tab.id);
    tClearPhrase.value = "";
    tClearConfirm.disabled = true;
    tClearError.hidden = true;
    popOpen(tClearModal, tClearPhrase);
  }
  function openDeleteTab(tab) {
    setSidebar(false);
    tSetActive(tab.id);
    tDeletePhrase.value = "";
    tDeleteConfirm.disabled = true;
    tDeleteError.hidden = true;
    popOpen(tDeleteModal, tDeletePhrase);
  }
  $("sideClose").addEventListener("click", () => setSidebar(false));
  $("newButton").addEventListener("click", () => { tCreateTab(); setSidebar(false); });

  /* ---------- Offline ---------- */

  let online = true;
  // The offline screen covers only the Translate tool. An offline login has no token,
  // so Translate asks for an online login once the connection is back.
  function applyOffline() {
    gRender();
    gTimes();
    rRender();
    if (online && !appView.hidden && !$("tool-routine").hidden && !state.token) {
      setSidebar(false);
      showLogin("Log in again to use Routine.");
      return;
    }
    nRender();
    if (online && !appView.hidden && !$("tool-notes").hidden && !state.token) {
      setSidebar(false);
      showLogin("Log in again to use Notes.");
      return;
    }
    cRender();
    if (online && !appView.hidden && !$("tool-countdown").hidden && !state.token) {
      setSidebar(false);
      showLogin("Log in again to use Countdown.");
      return;
    }
    kRender();
    if (online && !appView.hidden && (!$("tool-task").hidden || !$("tool-pomodoro").hidden) && !state.token) {
      setSidebar(false);
      showLogin($("tool-task").hidden ? "Log in again to use Pomodoro." : "Log in again to use Task.");
      return;
    }
    if (online && !appView.hidden && !$("tool-grocery").hidden && !state.token) {
      setSidebar(false);
      showLogin("Log in again to use Grocery List.");
      return;
    }
    const onTranslate = !appView.hidden && !$("tool-translate").hidden;
    if (online && onTranslate && !state.token) {
      setSidebar(false);
      showLogin("Log in again to use Translate.");
      return;
    }
    const blocked = !online && onTranslate;
    offline.hidden = !blocked;
    document.body.classList.toggle("is-offline", blocked);
    [loginView, sidebar, $("topEnd"), $("translateBar"), $("main")].forEach((node) => { node.inert = blocked; });
    if (!blocked) sidebar.inert = !sidebar.classList.contains("open");
    else { popCloseAll(); closeMenus(); document.activeElement.blur(); }
    mRender();
    pRender();
  }

  function setOnline(value) {
    const cameBack = value && !online;
    online = value;
    applyOffline();
    if (cameBack && state.token && !tState.busy) { showError(""); tLoadAll(); }
    if (cameBack && state.token) gLoad();
    if (cameBack && state.token) kLoad();
    if (cameBack && state.token) rLoad();
    if (cameBack && state.token) nLoad();
    if (cameBack && state.token) cLoad();
  }

  const network = window.Capacitor?.Plugins?.Network;
  if (network) {
    network.addListener("networkStatusChange", (status) => setOnline(status.connected));
    network.getStatus().then((status) => setOnline(status.connected));
  } else {
    window.addEventListener("online", () => setOnline(true));
    window.addEventListener("offline", () => setOnline(false));
  }

  /* ---------- Grocery List ---------- */

  const G_API_BASE_URL = "https://grenchek-app.2022gladyslacia.workers.dev";
  const G_SECTIONS = ["A. Urgent and Important", "B. Not Urgent but Important", "C. Urgent but Not Important", "D. Not Urgent and Not Important"];
  // draft: { id, text } while an item is being written (id is null for a new item)
  const gState = { items: [], queue: [], others: {}, view: "sorted", draft: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", eta: 0, average: 1500, version: 0, busy: false, until: 0, timer: null, deleteId: null, session: 0 };
  const gUser = () => state.user.toLowerCase();

  async function gApi(path, { method = "GET", body } = {}) {
    const session = gState.session;
    const headers = { Accept: "application/json", Authorization: `Bearer ${state.token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(`${G_API_BASE_URL}/api/grocery${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit"
      });
    } catch {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }
    const data = await response.json().catch(() => ({}));
    if (session !== gState.session) throw new Error("");
    const refreshed = response.headers.get("X-Refreshed-Token");
    if (refreshed && state.token) {
      state.token = refreshed;
      store.set(KEY_TOKEN, refreshed);
    }
    if (response.status === 401) signOut("Your session expired. Log in again.");
    if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), { status: response.status });
    return data;
  }

  /* Copy of the list in the app's private storage, for offline use */
  async function gBackup() {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try {
      await local.saveGrocery({ data: JSON.stringify({ user: gUser(), items: gState.items }) });
    } catch (error) {
      showError(error.message);
    }
  }
  /* Changes not yet in D1 are kept in data2sync-grocerylist.json, listed by user */
  async function gKeep() {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try {
      await local.saveQueue({ data: JSON.stringify({ ...gState.others, [gUser()]: gState.queue }) });
    } catch (error) {
      showError(error.message);
    }
  }
  // Reads both files once per log in.
  function gRestore() {
    return gState.restoring ||= (async () => {
      const local = window.Capacitor?.Plugins?.LocalLogin;
      const session = gState.session;
      const read = async (name) => {
        try { return JSON.parse((await local[name]()).data); } catch { return null; /* no file yet */ }
      };
      const saved = local ? await read("readGrocery") : null;
      const waiting = local ? await read("readQueue") : null;
      if (session !== gState.session) return;
      if (saved?.user === gUser()) { gState.items = saved.items; gState.hasBackup = true; }
      gState.others = waiting || {};
      gState.queue = gState.others[gUser()] || [];
      if (gState.queue.length) { gState.offlineData = true; gState.note = "local"; }
      gState.restored = true;
      gRender();
    })();
  }
  function gApply(items) {
    gState.items = items;
    gState.version += 1;
    gState.hasBackup = true;
    gState.unreachable = false;
    gBackup();
  }
  // The list on screen: the copy from D1 with the waiting changes applied.
  function gView() {
    let items = gState.items.map((item) => ({ ...item }));
    gState.queue.forEach((op) => {
      if (op.type === "add") {
        if (!op.removed) items.push({ id: op.key, item: op.item, checked: op.checked, sorted_number: null });
      } else if (op.type === "delete") {
        items = items.filter((item) => item.id !== op.id);
      } else {
        const item = items.find((entry) => entry.id === op.id);
        if (!item) return;
        if (op.body.item !== undefined && op.body.item !== item.item) { item.item = op.body.item; item.sorted_number = null; }
        if (op.body.checked !== undefined) item.checked = Number(op.body.checked);
      }
    });
    return items.sort((a, b) => a.item.localeCompare(b.item, undefined, { sensitivity: "base" }));
  }
  // Every add, edit, check and delete goes through here, online or offline.
  function gChange(type, id, body) {
    const added = gState.queue.find((op) => op.type === "add" && op.key === id);
    if (type === "add") {
      gState.queue.push({ type, key: -(Date.now() + Math.random()), item: body.item, checked: 0 });
    } else if (added) {
      if (type === "update") {
        if (body.item !== undefined) added.item = body.item;
        if (body.checked !== undefined) added.checked = Number(body.checked);
      } else if (added === gState.inflight) added.removed = true;
      else gState.queue.splice(gState.queue.indexOf(added), 1);
    } else {
      gState.queue.push({ type, id, body });
    }
    if (!online || !state.token) { gState.offlineData = true; gState.note = "local"; }
    else if (!gState.offlineData) gState.note = "";
    gKeep();
    gRender();
    gSync();
  }
  async function gSend(op) {
    if (op.type === "delete") return gApply((await gApi(`/items/${op.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } })).items);
    if (op.type === "update") return gApply((await gApi(`/items/${op.id}`, { method: "PUT", body: op.body })).items);
    const text = op.item;
    const { items } = await gApi("/items", { method: "POST", body: { item: text } });
    // The newest matching row is the one just added. Later changes to it follow as their own steps.
    const id = Math.max(...items.filter((item) => item.item === text).map((item) => item.id));
    const body = {};
    if (op.item !== text) body.item = op.item;
    if (op.checked) body.checked = true;
    const next = op.removed ? { type: "delete", id } : Object.keys(body).length ? { type: "update", id, body } : null;
    if (next) gState.queue.splice(1, 0, next);
    gApply(items);
  }
  async function gSync() {
    await gRestore();
    if (gState.flushing || !online || !state.token || !gState.queue.length) return;
    const session = gState.session;
    gState.flushing = true;
    while (online && gState.queue.length && session === gState.session) {
      const op = gState.queue[0];
      gState.inflight = op;
      if (gState.offlineData) {
        gState.note = "sync";
        gState.eta = Math.max(1, Math.ceil((gState.queue.length * gState.average) / 1000));
        gRender();
      }
      const started = Date.now();
      try {
        await gSend(op);
      } catch (error) {
        if (session !== gState.session) return;
        // No connection or a server fault: keep the change and try again later.
        if (!error.status || error.status >= 500) {
          gState.offlineData = true;
          gState.note = "local";
          showError(error.message);
          break;
        }
        // The server refused this change (404 means the item is already gone).
        if (error.status !== 404) showError(op.item ? `${error.message} (${op.item})` : error.message);
      }
      if (session !== gState.session) return;
      gState.average = Date.now() - started;
      gState.queue.shift();
      gKeep();
      gRender();
    }
    if (session !== gState.session) return;
    gState.inflight = null;
    gState.flushing = false;
    if (!gState.queue.length && gState.offlineData) {
      gState.offlineData = false;
      gState.note = "synced";
    }
    gRender();
  }
  async function gLoad() {
    await gSync();
    gRender();
    const version = gState.version;
    if (!online || !state.token || gState.queue.length) return;
    try {
      const { items } = await gApi("/items");
      if (version !== gState.version) return;
      gApply(items);
      gRender();
    } catch (error) {
      if (error.message && !$("tool-grocery").hidden) showError(error.message);
      if (error.message && !error.status) { gState.unreachable = true; gRender(); }
    }
  }
  setInterval(() => { if (gState.queue.length) gSync(); }, 30000);
  function gShow(id) {
    const on = id === "grocery";
    $("tool-grocery").hidden = !on;
    $("groceryBar").hidden = !on;
    if (!on) return;
    $("soon").hidden = true;
    showError("");
    gLoad();
  }
  function gReset() {
    gState.session += 1;
    Object.assign(gState, { hasBackup: false, unreachable: false, items: [], queue: [], others: {}, view: "sorted", draft: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", busy: false, deleteId: null });
    gRender();
  }

  function gButton(icon, label, action, disabled) {
    const button = el("button", "ic");
    button.type = "button";
    button.disabled = disabled;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = `<svg aria-hidden="true"><use href="#i-${icon}"/></svg>`; // static markup only
    button.addEventListener("click", action);
    return button;
  }
  function gCheckbox(item) {
    const box = el("input");
    box.type = "checkbox";
    box.checked = Boolean(item.checked);
    box.setAttribute("aria-label", item.item);
    box.addEventListener("change", () => gCheck(item, box.checked));
    return box;
  }
  const gGrow = (node) => { node.style.height = "auto"; node.style.height = `${node.scrollHeight + 2}px`; };
  function gDraftRow(item) {
    const row = el("li", "g-row");
    const box = el("input");
    box.type = "checkbox";
    box.disabled = true;
    box.checked = Boolean(item && item.checked);
    const input = el("textarea", "g-input");
    input.rows = 1;
    input.maxLength = 200;
    input.value = gState.draft.text;
    input.setAttribute("aria-label", "Item");
    input.addEventListener("input", () => { gState.draft.text = input.value; gGrow(input); });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); gSave(); }
      else if (event.key === "Escape") gCancel();
    });
    const main = el("div", "g-main");
    main.append(input);
    const acts = el("div", "g-acts");
    acts.append(gButton("check", "Save", gSave, false), gButton("close", "Cancel", gCancel, false));
    row.append(box, main, acts);
    return row;
  }
  function gRow(item, sorted) {
    const row = el("li", item.checked ? "g-row done" : "g-row");
    const main = el("div", "g-main");
    main.append(el("span", "g-text", item.item));
    row.append(gCheckbox(item), main);
    if (!sorted) {
      if (item.sorted_number) main.append(el("span", "g-num", String(item.sorted_number)));
      const acts = el("div", "g-acts");
      acts.append(
        gButton("edit", "Edit", () => { gState.draft = { id: item.id, text: item.item }; gRender(true); }, false),
        gButton("trash", "Delete", () => gOpenDelete(item), false)
      );
      editGate(acts.firstChild, item);   // the edit button
      row.append(acts);
    }
    return row;
  }
  function gRender(focus) {
    const sorted = gState.view === "sorted";
    const list = $("g-unsorted");
    const wrap = $("g-sorted");
    $("g-sortedTab").setAttribute("aria-pressed", String(sorted));
    $("g-unsortedTab").setAttribute("aria-pressed", String(!sorted));
    list.hidden = sorted;
    wrap.hidden = !sorted;

    const items = gView();
    const typing = document.activeElement?.classList.contains("g-input");
    list.replaceChildren();
    if (gState.draft && gState.draft.id === null) list.append(gDraftRow());
    items.forEach((item) => list.append(gState.draft?.id === item.id ? gDraftRow(item) : gRow(item, false)));
    if (!list.children.length) list.append(el("li", "g-empty", "No items yet."));
    const input = list.querySelector(".g-input");
    if (input) {
      gGrow(input);
      if (focus || typing) input.focus();
    }

    const sections = $("g-sections");
    sections.replaceChildren();
    G_SECTIONS.forEach((name, index) => {
      const ul = el("ul", "g-list");
      items.filter((item) => item.sorted_number === index + 1).forEach((item) => ul.append(gRow(item, true)));
      sections.append(el("h2", "", name), ul);
    });
    const stale = items.some((item) => !item.sorted_number);
    wrap.classList.toggle("stale", stale);
    sections.inert = stale && online; // offline, checkboxes stay clickable
    $("g-watermark").hidden = !stale;

    const left = Math.max(0, Math.ceil((gState.until - Date.now()) / 1000));
    $("g-counter").textContent = String(left);
    $("g-counter").hidden = !sorted || !left;
    $("g-robot").hidden = !sorted || left > 0;
    $("g-robot").disabled = gState.busy || !online || !state.token || !items.length || gState.queue.length > 0;
    $("g-add").hidden = sorted;
    $("g-add").disabled = !gState.restored;
    $("g-copy").hidden = sorted;
    $("g-copy").disabled = online || !gState.restored;

    const note = $("g-note");
    const time = gState.eta < 60 ? `${gState.eta}s` : `${Math.floor(gState.eta / 60)}m ${gState.eta % 60}s`;
    note.textContent = { local: "Local Data Enabled", sync: time, synced: "Data Synced" }[gState.note] || "";
    note.className = `g-note ${gState.note}`;
    mRender();
  }

  function gCancel() {
    gState.draft = null;
    gRender();
  }
  function gSave() {
    const draft = gState.draft;
    const text = draft ? draft.text.replace(/\s+/g, " ").trim() : "";
    if (!text) return;
    showError("");
    gState.draft = null;
    gChange(draft.id === null ? "add" : "update", draft.id, { item: text });
  }
  function gCheck(item, checked) {
    gChange("update", item.id, { checked });
  }
  async function gSort() {
    if (gState.busy) return;
    gState.busy = true;
    gState.until = Date.now() + 60000;
    clearInterval(gState.timer);
    gState.timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((gState.until - Date.now()) / 1000));
      $("g-counter").textContent = String(left);
      if (!left) { clearInterval(gState.timer); gRender(); }
    }, 250);
    showError("");
    gRender();
    const session = gState.session;
    try {
      gApply((await gApi("/sort", { method: "POST", body: {} })).items);
    } catch (error) {
      showError(error.message);
    } finally {
      if (session === gState.session) gState.busy = false;
      gRender();
    }
  }
  function gOpenDelete(item) {
    gState.deleteId = item.id;
    $("g-deletePhrase").value = "";
    $("g-deleteConfirm").disabled = true;
    $("g-deleteError").hidden = true;
    popOpen($("g-deleteModal"), $("g-deletePhrase"));
  }
  $("g-deletePhrase").addEventListener("input", () => {
    $("g-deleteConfirm").disabled = $("g-deletePhrase").value.trim() !== DELETE_PHRASE;
  });
  $("g-deleteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("g-deletePhrase").value.trim() !== DELETE_PHRASE) return;
    popClose($("g-deleteModal"));
    gChange("delete", gState.deleteId);
  });
  $("g-sortedTab").addEventListener("click", () => { gState.view = "sorted"; gRender(); });
  $("g-unsortedTab").addEventListener("click", () => { gState.view = "unsorted"; gRender(); });
  $("g-add").addEventListener("click", () => {
    if (!gState.draft || gState.draft.id !== null) gState.draft = { id: null, text: "" };
    gRender(true);
    $("g-unsorted").scrollTop = 0;
  });
  $("g-robot").addEventListener("click", gSort);

  /* ---------- Eisenhower Matrix ---------- */

  const mState = { view: "eye", source: "task", blank: false };

  function mShow(id) {
    const on = id === "matrix";
    $("tool-matrix").hidden = !on;
    $("matrixBar").hidden = !on;
    if (!on) return;
    showError("");
    gLoad();
    kLoad();
  }
  function mList(tag, items) {
    const list = el(tag, "m-list");
    items.forEach((item) => list.append(el("li", item.checked ? "done" : "", item.item)));
    return list;
  }
  // Shows only what localdata-grocerylist.json (gState.items) or localdata-task.json (kState.items) holds.
  function mRender() {
    const on = !appView.hidden && !$("tool-matrix").hidden;
    const grocery = mState.source === "grocery";
    const source = grocery ? gState : kState;
    const blank = on && source.restored && !source.hasBackup && (!online || !state.token || source.unreachable);
    if (blank && online && !state.token) { showLogin("Log in again to use Eisenhower Matrix."); return; }
    if (blank || mState.blank) {
      mState.blank = blank;
      $("m-blank").hidden = !blank;
      document.body.classList.toggle("no-data", blank);
      // The list dropdown stays usable, so the other list can still be opened.
      [$("topEnd"), document.querySelector(".bar .js-sidebar-toggle"), ...document.querySelectorAll("#matrixBar [data-view]"), $("main")].forEach((node) => { node.inert = blank; });
      sidebar.inert = blank || !sidebar.classList.contains("open");
    }
    if (!on) return;

    $("soon").hidden = true;
    const box = $("tool-matrix");
    box.hidden = false;
    box.replaceChildren();
    document.querySelectorAll("#matrixBar [data-view]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.view === mState.view)));

    // A task is crossed out once it is done. Its checkbox only picks it for Pomodoro.
    const rows = grocery ? source.items : source.items.map((item) => ({ ...item, checked: item.done }));
    const items = [...rows].sort((a, b) => a.unsorted_order - b.unsorted_order);
    const groups = G_SECTIONS.map((name, index) => items.filter((item) => item.sorted_number === index + 1));
    if (mState.view === "eye") {
      const grid = el("div", "m-grid");
      let start = 1;
      groups.forEach((group, index) => {
        const card = el("section", "m-card");
        const list = mList("ol", group);
        list.start = start;
        start += group.length;
        card.append(el("h2", "", G_SECTIONS[index]), list);
        grid.append(card);
      });
      box.append(grid);
    } else {
      const index = Number(mState.view) - 1;
      const single = el("div", "m-single");
      single.append(el("h2", "", G_SECTIONS[index]), mList("ul", groups[index]));
      box.append(single);
    }
  }
  $("m-button").addEventListener("click", (event) => {
    event.stopPropagation();
    const open = $("m-menu").hidden;
    closeMenus();
    $("m-menu").hidden = !open;
    $("m-button").setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll("#m-menu button").forEach((choice) => {
    choice.addEventListener("click", () => {
      mState.source = choice.dataset.source;
      $("m-title").textContent = choice.textContent;
      document.querySelectorAll("#m-menu button").forEach((other) => other.toggleAttribute("aria-current", false));
      choice.setAttribute("aria-current", "true");
      mRender();
    });
  });
  document.querySelectorAll("#matrixBar [data-view]").forEach((button) => {
    button.addEventListener("click", () => { mState.view = button.dataset.view; mRender(); });
  });

  /* Copy the unchecked items (offline only) */
  function gCopyText() {
    const items = gView().filter((item) => !item.checked);
    return [["A.", 1], ["B.", 2], ["C.", 3], ["D.", 4], ["Unsorted Items", null]].map(([heading, number]) =>
      [heading, ...items.filter((item) => (item.sorted_number || null) === number).map((item) => `- ${item.item}`)].join("\n")
    ).join("\n");
  }
  $("g-copy").addEventListener("click", async () => {
    const icon = $("g-copy").querySelector("use");
    try {
      await navigator.clipboard.writeText(gCopyText());
      icon.setAttribute("href", "#i-check");
      setTimeout(() => icon.setAttribute("href", "#i-copy"), 1500);
    } catch {
      showError("Copy failed");
    }
  });

  /* Time left, beside the sidebar's close button */
  let gOfflineLogin = null;   // { username, until }
  async function gLoadTimes() {
    gOfflineLogin = null;
    gTimes();
    try {
      gOfflineLogin = await window.Capacitor?.Plugins?.LocalLogin?.offlineLogin();
    } catch { /* no offline login saved */ }
    gTimes();
  }
  function gTokenExpiry() {
    try {
      return JSON.parse(atob(state.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000;
    } catch {
      return null;
    }
  }
  function gDuration(until, days) {
    const minutes = Math.max(0, Math.floor((until - Date.now()) / 60000));
    const hours = Math.floor(minutes / 60);
    return days ? `${Math.floor(hours / 24)}d ${hours % 24}h ${minutes % 60}m` : `${hours}h ${minutes % 60}m`;
  }
  function gTimes() {
    const expiry = gTokenExpiry();
    $("g-sessionTime").hidden = !online || !expiry;
    if (expiry) $("g-sessionTime").textContent = `${gDuration(expiry, false)} session t left`;
    const saved = gOfflineLogin && gOfflineLogin.username.toLowerCase() === gUser() ? gOfflineLogin : null;
    $("g-offlineTime").hidden = !saved;
    if (saved) $("g-offlineTime").textContent = `${gDuration(saved.until, true)} offline login t left`;
  }
  setInterval(gTimes, 5000);

  /* ---------- Task ---------- */

  // draft: { id, text } while an item is being written (id is null for a new item)
  const kState = { items: [], queue: [], others: {}, view: "sorted", draft: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", eta: 0, average: 1500, version: 0, busy: false, until: 0, timer: null, deleteId: null, session: 0 };
  const kUser = () => state.user.toLowerCase();

  async function kApi(path, { method = "GET", body } = {}) {
    const session = kState.session;
    const headers = { Accept: "application/json", Authorization: `Bearer ${state.token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(`${G_API_BASE_URL}/api/task${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit"
      });
    } catch {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }
    const data = await response.json().catch(() => ({}));
    if (session !== kState.session) throw new Error("");
    const refreshed = response.headers.get("X-Refreshed-Token");
    if (refreshed && state.token) {
      state.token = refreshed;
      store.set(KEY_TOKEN, refreshed);
    }
    if (response.status === 401) signOut("Your session expired. Log in again.");
    if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), { status: response.status });
    return data;
  }

  /* Copy of the list in the app's private storage, for offline use */
  async function kBackup() {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try {
      await local.saveTask({ data: JSON.stringify({ user: kUser(), items: kState.items }) });
    } catch (error) {
      showError(error.message);
    }
  }
  /* Changes not yet in D1 are kept in data2sync-grocerylist.json, listed by user */
  async function kKeep() {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try {
      await local.saveTaskQueue({ data: JSON.stringify({ ...kState.others, [kUser()]: kState.queue }) });
    } catch (error) {
      showError(error.message);
    }
  }
  // Reads both files once per log in.
  function kRestore() {
    return kState.restoring ||= (async () => {
      const local = window.Capacitor?.Plugins?.LocalLogin;
      const session = kState.session;
      const read = async (name) => {
        try { return JSON.parse((await local[name]()).data); } catch { return null; /* no file yet */ }
      };
      const saved = local ? await read("readTask") : null;
      const waiting = local ? await read("readTaskQueue") : null;
      if (session !== kState.session) return;
      if (saved?.user === kUser()) { kState.items = saved.items; kState.hasBackup = true; }
      kState.others = waiting || {};
      kState.queue = kState.others[kUser()] || [];
      if (kState.queue.length) { kState.offlineData = true; kState.note = "local"; }
      kState.restored = true;
      kRender();
    })();
  }
  function kApply(items) {
    kState.items = items;
    kState.version += 1;
    kState.hasBackup = true;
    kState.unreachable = false;
    kBackup();
  }
  // The list on screen: the copy from D1 with the waiting changes applied.
  function kView() {
    let items = kState.items.map((item) => ({ ...item }));
    kState.queue.forEach((op) => {
      if (op.type === "add") {
        if (!op.removed) items.push({ id: op.key, item: op.item, checked: op.done ? 0 : op.checked, sorted_number: null, done: op.done, pomodoro_log: JSON.stringify(op.logs || []), pomodoro_state: JSON.stringify(op.state || null) });
      } else if (op.type === "delete") {
        items = items.filter((item) => item.id !== op.id);
      } else {
        const item = items.find((entry) => entry.id === op.id);
        if (!item) return;
        if (op.body.item !== undefined && op.body.item !== item.item) { item.item = op.body.item; item.sorted_number = null; }
        if (op.body.checked !== undefined) item.checked = Number(op.body.checked);
        if (op.body.log) item.pomodoro_log = JSON.stringify([...pLog(item), op.body.log]);
        if (op.body.done) { item.done = 1; item.checked = 0; }
        if (op.body.state) item.pomodoro_state = JSON.stringify(op.body.state);
      }
    });
    return items.sort((a, b) => a.item.localeCompare(b.item, undefined, { sensitivity: "base" }));
  }
  // Every add, edit, check and delete goes through here, online or offline.
  function kChange(type, id, body) {
    const added = kState.queue.find((op) => op.type === "add" && op.key === id);
    if (type === "add") {
      kState.queue.push({ type, key: -(Date.now() + Math.random()), item: body.item, checked: 0 });
    } else if (added) {
      if (type === "update") {
        if (body.log) (added.logs ||= []).push(body.log);
        if (body.done) added.done = 1;
        if (body.state) added.state = body.state;
        if (body.item !== undefined) added.item = body.item;
        if (body.checked !== undefined) added.checked = Number(body.checked);
      } else if (added === kState.inflight) added.removed = true;
      else kState.queue.splice(kState.queue.indexOf(added), 1);
    } else {
      // Only the newest waiting timer status is needed.
      if (body?.state) kState.queue = kState.queue.filter((op) => op === kState.inflight || !(op.id === id && op.body?.state));
      kState.queue.push({ type, id, body });
    }
    if (!online || !state.token) { kState.offlineData = true; kState.note = "local"; }
    else if (!kState.offlineData) kState.note = "";
    kKeep();
    kRender();
    kSync();
  }
  async function kSend(op) {
    if (op.type === "delete") return kApply((await kApi(`/items/${op.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } })).items);
    if (op.type === "update") return kApply((await kApi(`/items/${op.id}`, { method: "PUT", body: op.body })).items);
    const text = op.item;
    const { items } = await kApi("/items", { method: "POST", body: { item: text } });
    // The newest matching row is the one just added. Later changes to it follow as their own steps.
    const id = Math.max(...items.filter((item) => item.item === text).map((item) => item.id));
    const body = {};
    if (op.item !== text) body.item = op.item;
    if (op.checked) body.checked = true;
    const next = op.removed ? { type: "delete", id } : Object.keys(body).length ? { type: "update", id, body } : null;
    if (next) kState.queue.splice(1, 0, next);
    const logs = (op.logs || []).map((log) => ({ type: "update", id, body: { log, done: log.event === "end" } }));
    if (!op.removed) kState.queue.splice(next ? 2 : 1, 0, ...logs);
    if (!op.removed && op.state) kState.queue.push({ type: "update", id, body: { state: op.state } });
    kApply(items);
  }
  async function kSync() {
    await kRestore();
    if (kState.flushing || !online || !state.token || !kState.queue.length) return;
    const session = kState.session;
    kState.flushing = true;
    while (online && kState.queue.length && session === kState.session) {
      const op = kState.queue[0];
      kState.inflight = op;
      if (kState.offlineData) {
        kState.note = "sync";
        kState.eta = Math.max(1, Math.ceil((kState.queue.length * kState.average) / 1000));
        kRender();
      }
      const started = Date.now();
      try {
        await kSend(op);
      } catch (error) {
        if (session !== kState.session) return;
        // No connection or a server fault: keep the change and try again later.
        if (!error.status || error.status >= 500) {
          kState.offlineData = true;
          kState.note = "local";
          showError(error.message);
          break;
        }
        // The server refused this change (404 means the item is already gone).
        if (error.status !== 404) showError(op.item ? `${error.message} (${op.item})` : error.message);
      }
      if (session !== kState.session) return;
      kState.average = Date.now() - started;
      kState.queue.shift();
      kKeep();
      kRender();
    }
    if (session !== kState.session) return;
    kState.inflight = null;
    kState.flushing = false;
    if (!kState.queue.length && kState.offlineData) {
      kState.offlineData = false;
      kState.note = "synced";
    }
    kRender();
  }
  async function kLoad() {
    await kSync();
    kRender();
    const version = kState.version;
    if (!online || !state.token || kState.queue.length) return;
    try {
      const { items } = await kApi("/items");
      if (version !== kState.version) return;
      kApply(items);
      kRender();
    } catch (error) {
      if (error.message && !$("tool-task").hidden) showError(error.message);
      if (error.message && !error.status) { kState.unreachable = true; kRender(); }
    }
  }
  setInterval(() => { if (kState.queue.length) kSync(); }, 30000);
  function kShow(id) {
    const on = id === "task";
    $("tool-task").hidden = !on;
    $("taskBar").hidden = !on;
    if (!on) return;
    $("soon").hidden = true;
    showError("");
    kLoad();
  }
  function kReset() {
    kState.session += 1;
    Object.assign(kState, { hasBackup: false, unreachable: false, items: [], queue: [], others: {}, view: "sorted", draft: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", busy: false, deleteId: null });
    kRender();
  }

  function kButton(icon, label, action, disabled) {
    const button = el("button", "ic");
    button.type = "button";
    button.disabled = disabled;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = `<svg aria-hidden="true"><use href="#i-${icon}"/></svg>`; // static markup only
    button.addEventListener("click", action);
    return button;
  }
  function kCheckbox(item) {
    const box = el("input");
    box.type = "checkbox";
    box.checked = Boolean(item.checked);
    box.disabled = (!item.checked && kView().some((entry) => entry.checked)) || kView().some(pOpen);   // only one task can be checked
    box.setAttribute("aria-label", item.item);
    box.addEventListener("change", () => kCheck(item, box.checked));
    return box;
  }
  const kGrow = (node) => { node.style.height = "auto"; node.style.height = `${node.scrollHeight + 2}px`; };
  function kDraftRow(item) {
    const row = el("li", "g-row");
    const box = el("input");
    box.type = "checkbox";
    box.disabled = true;
    box.checked = Boolean(item && item.checked);
    const input = el("textarea", "g-input");
    input.rows = 1;
    input.maxLength = 200;
    input.value = kState.draft.text;
    input.setAttribute("aria-label", "Item");
    input.addEventListener("input", () => { kState.draft.text = input.value; kGrow(input); });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); kSave(); }
      else if (event.key === "Escape") kCancel();
    });
    const main = el("div", "g-main");
    main.append(input);
    const acts = el("div", "g-acts");
    acts.append(kButton("check", "Save", kSave, false), kButton("close", "Cancel", kCancel, false));
    row.append(box, main, acts);
    return row;
  }
  function kRow(item, sorted) {
    const row = el("li", item.done ? "g-row done" : "g-row");
    const main = el("div", "g-main");
    main.append(el("span", "g-text", item.item));
    if (!item.done) row.append(kCheckbox(item));
    row.append(main);
    if (!sorted) {
      if (item.sorted_number) main.append(el("span", "g-num", String(item.sorted_number)));
      const acts = el("div", "g-acts");
      acts.append(
        kButton("edit", "Edit", () => { kState.draft = { id: item.id, text: item.item }; kRender(true); }, Boolean(item.done)),
        kButton("trash", "Delete", () => kOpenDelete(item), pOpen(item))
      );
      editGate(acts.firstChild, item);   // the edit button
      row.append(acts);
    }
    return row;
  }
  function kRender(focus) {
    const sorted = kState.view === "sorted";
    const list = $("k-unsorted");
    const wrap = $("k-sorted");
    $("k-sortedTab").setAttribute("aria-pressed", String(sorted));
    $("k-unsortedTab").setAttribute("aria-pressed", String(!sorted));
    list.hidden = sorted;
    wrap.hidden = !sorted;

    const items = kView();
    const typing = document.activeElement?.classList.contains("g-input");
    list.replaceChildren();
    if (kState.draft && kState.draft.id === null) list.append(kDraftRow());
    items.forEach((item) => list.append(kState.draft?.id === item.id ? kDraftRow(item) : kRow(item, false)));
    if (!list.children.length) list.append(el("li", "g-empty", "No items yet."));
    const input = list.querySelector(".g-input");
    if (input) {
      kGrow(input);
      if (focus || typing) input.focus();
    }

    const sections = $("k-sections");
    sections.replaceChildren();
    G_SECTIONS.forEach((name, index) => {
      const ul = el("ul", "g-list");
      items.filter((item) => item.sorted_number === index + 1).forEach((item) => ul.append(kRow(item, true)));
      sections.append(el("h2", "", name), ul);
    });
    const stale = items.some((item) => !item.sorted_number);
    wrap.classList.toggle("stale", stale);
    sections.inert = stale && online; // offline, checkboxes stay clickable
    $("k-watermark").hidden = !stale;

    const left = Math.max(0, Math.ceil((kState.until - Date.now()) / 1000));
    $("k-counter").textContent = String(left);
    $("k-counter").hidden = !sorted || !left;
    $("k-robot").hidden = !sorted || left > 0;
    $("k-robot").disabled = kState.busy || !online || !state.token || !items.length || kState.queue.length > 0;
    $("k-add").hidden = sorted;
    $("k-add").disabled = !kState.restored;
    $("k-copy").hidden = sorted;
    $("k-copy").disabled = online || !kState.restored;

    const note = $("k-note");
    const time = kState.eta < 60 ? `${kState.eta}s` : `${Math.floor(kState.eta / 60)}m ${kState.eta % 60}s`;
    note.textContent = { local: "Local Data Enabled", sync: time, synced: "Data Synced" }[kState.note] || "";
    note.className = `g-note ${kState.note}`;
    mRender();
    pRender();
  }

  function kCancel() {
    kState.draft = null;
    kRender();
  }
  function kSave() {
    const draft = kState.draft;
    const text = draft ? draft.text.replace(/\s+/g, " ").trim() : "";
    if (!text) return;
    showError("");
    kState.draft = null;
    kChange(draft.id === null ? "add" : "update", draft.id, { item: text });
  }
  function kCheck(item, checked) {
    kChange("update", item.id, { checked });
  }
  async function kSort() {
    if (kState.busy) return;
    kState.busy = true;
    kState.until = Date.now() + 60000;
    clearInterval(kState.timer);
    kState.timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((kState.until - Date.now()) / 1000));
      $("k-counter").textContent = String(left);
      if (!left) { clearInterval(kState.timer); kRender(); }
    }, 250);
    showError("");
    kRender();
    const session = kState.session;
    try {
      kApply((await kApi("/sort", { method: "POST", body: {} })).items);
    } catch (error) {
      showError(error.message);
    } finally {
      if (session === kState.session) kState.busy = false;
      kRender();
    }
  }
  function kOpenDelete(item) {
    kState.deleteId = item.id;
    $("k-deletePhrase").value = "";
    $("k-deleteConfirm").disabled = true;
    $("k-deleteError").hidden = true;
    popOpen($("k-deleteModal"), $("k-deletePhrase"));
  }
  $("k-deletePhrase").addEventListener("input", () => {
    $("k-deleteConfirm").disabled = $("k-deletePhrase").value.trim() !== DELETE_PHRASE;
  });
  $("k-deleteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("k-deletePhrase").value.trim() !== DELETE_PHRASE) return;
    popClose($("k-deleteModal"));
    kChange("delete", kState.deleteId);
  });
  $("k-sortedTab").addEventListener("click", () => { kState.view = "sorted"; kRender(); });
  $("k-unsortedTab").addEventListener("click", () => { kState.view = "unsorted"; kRender(); });
  $("k-add").addEventListener("click", () => {
    if (!kState.draft || kState.draft.id !== null) kState.draft = { id: null, text: "" };
    kRender(true);
    $("k-unsorted").scrollTop = 0;
  });
  $("k-robot").addEventListener("click", kSort);

  /* Copy the unchecked items (offline only) */
  function kCopyText() {
    const items = kView().filter((item) => !item.checked && !item.done);
    return [["A.", 1], ["B.", 2], ["C.", 3], ["D.", 4], ["Unsorted Items", null]].map(([heading, number]) =>
      [heading, ...items.filter((item) => (item.sorted_number || null) === number).map((item) => `- ${item.item}`)].join("\n")
    ).join("\n");
  }
  $("k-copy").addEventListener("click", async () => {
    const icon = $("k-copy").querySelector("use");
    try {
      await navigator.clipboard.writeText(kCopyText());
      icon.setAttribute("href", "#i-check");
      setTimeout(() => icon.setAttribute("href", "#i-copy"), 1500);
    } catch {
      showError("Copy failed");
    }
  });

  /* ---------- Pomodoro ---------- */
  const END_PHRASE = "END POMODORO";
  const pLog = (item) => JSON.parse(item?.pomodoro_log || "[]");
  const pOpen = (item) => pLog(item).some((e) => e.event === "start") && !pLog(item).some((e) => e.event === "end");
  const pItem = () => kView().find((item) => item.checked);
  // Local date and time with the user's UTC offset.
  function pStamp() {
    const now = new Date();
    const offset = -now.getTimezoneOffset();
    const two = (n) => String(Math.floor(n)).padStart(2, "0");
    const local = new Date(now.getTime() + offset * 60000).toISOString().slice(0, 19);
    return `${local}${offset < 0 ? "-" : "+"}${two(Math.abs(offset) / 60)}:${two(Math.abs(offset) % 60)}`;
  }
  const pEntry = (event) => ({ event, at: pStamp(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  let pBlocked = false;
  // Blurs everything but the tool button and title until a task is checked.
  function pBlank() {
    const blank = !appView.hidden && !$("tool-pomodoro").hidden && kState.restored && !pItem();
    $("p-blank").hidden = !blank;
    document.body.classList.toggle("no-task", blank);
    if (blank || pBlocked) [$("topEnd"), document.querySelector(".bar"), $("main")].forEach((node) => { node.inert = blank; });
    pBlocked = blank;
  }
  // The timer status is kept in the task itself: grenchek-app-task when online, data2sync-task.json while offline.
  let pHeld = 0;      // when the status the timer now holds was saved
  let pSent = "";     // last change recorded with the task
  const pParse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const pSign = (s) => `${s.number}|${s.phase}|${s.paused}`;
  function pResume() {
    if (!kState.restored) { pHeld = 0; pSent = ""; return; }
    const item = pItem();
    if (!item || !pOpen(item)) return;
    store.remove(`grenchekPomodoro:${kUser()}`);   // clears the copy kept by the earlier version
    const best = pParse(item.pomodoro_state);
    if (!best || (best.saved || 1) <= pHeld) return;
    pHeld = best.saved || 1;
    pSent = pSign(best);
    window.grenchekPomodoro.restore(best);
  }
  function pKeep(force) {
    const item = pItem();
    if (!item || !pOpen(item)) return;
    const state = { ...window.grenchekPomodoro.get(), saved: Date.now() };
    pHeld = state.saved;
    if (!force && pSign(state) === pSent) return;
    pSent = pSign(state);
    kChange("update", item.id, { state });
  }
  // Records the time left just before logging out.
  logoutButton.addEventListener("click", () => pKeep(true), true);
  // Also records it when the app is sent to the background, before Android can close it.
  document.addEventListener("visibilitychange", () => { if (document.hidden) pKeep(true); });
  function pRender() {
    pResume();
    pBlank();
    const item = pItem();
    $("p-title").textContent = item ? item.item : "";
    $("p-end").hidden = !(pOpen(item) && window.grenchekPomodoro.ready());
  }
  function pShow(id) {
    const on = id === "pomodoro";
    $("tool-pomodoro").hidden = !on;
    $("pomodoroBar").hidden = !on;
    if (!on) { pBlank(); return; }
    $("soon").hidden = true;
    showError("");
    kLoad();
  }
  window.grenchekHasTask = () => Boolean(pItem());
  window.grenchekHook = (name) => {
    if (name === "render") { pKeep(); pRender(); return; }
    const item = pItem();
    if (!item || (name === "start" && pOpen(item))) return;
    kChange("update", item.id, { log: pEntry(name) });
  };
  $("p-end").addEventListener("click", () => {
    $("p-endPhrase").value = "";
    $("p-endConfirm").disabled = true;
    popOpen($("p-endModal"), $("p-endPhrase"));
  });
  $("p-endPhrase").addEventListener("input", () => {
    $("p-endConfirm").disabled = $("p-endPhrase").value.trim() !== END_PHRASE;
  });
  $("p-endForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const item = pItem();
    if (!item || $("p-endPhrase").value.trim() !== END_PHRASE) return;
    popClose($("p-endModal"));
    kChange("update", item.id, { log: pEntry("end"), done: true });
    window.grenchekPomodoro.reset();
  });

  /* ---------- Routine ---------- */
  const NO_QUEUE = "There are no queued items left to do right now.";
  const rState = { tab: "task" };
  const rClean = () => ({ items: [], queue: [], others: {}, draft: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", eta: 0, average: 1500, version: 0, deleteId: null });
  Object.assign(rState, rClean());
  // kApi adds "/api/task", so this reaches /api/taskroutine.
  const rApi = (path, options) => kApi(`routine${path}`, options);
  async function rFile(method, value) {
    const local = window.Capacitor?.Plugins?.LocalLogin;
    if (!local) return;
    try { await local[method]({ data: JSON.stringify(value) }); } catch (error) { showError(error.message); }
  }
  const rKeep = () => rFile("saveRoutineQueue", { ...rState.others, [kUser()]: rState.queue });
  function rRestore() {
    return rState.restoring ||= (async () => {
      const local = window.Capacitor?.Plugins?.LocalLogin;
      const session = kState.session;
      const read = async (name) => { try { return JSON.parse((await local[name]()).data); } catch { return null; } };
      const saved = local ? await read("readRoutine") : null;
      const waiting = local ? await read("readRoutineQueue") : null;
      if (session !== kState.session) return;
      if (saved?.user === kUser()) rState.items = saved.items;
      rState.others = waiting || {};
      rState.queue = rState.others[kUser()] || [];
      if (rState.queue.length) { rState.offlineData = true; rState.note = "local"; }
      rState.restored = true;
      rRender();
    })();
  }
  function rApply(items) {
    rState.items = items;
    rState.version += 1;
    rFile("saveRoutine", { user: kUser(), items });
  }
  function rView() {
    let items = rState.items.map((item) => ({ ...item }));
    rState.queue.forEach((op) => {
      if (op.type === "add") {
        if (!op.removed) items.push({ id: op.key, item: op.item, checked: Number(op.checks.at(-1)?.checked || false) });
      } else if (op.type === "delete") {
        items = items.filter((item) => item.id !== op.id);
      } else {
        const item = items.find((entry) => entry.id === op.id);
        if (!item) return;
        if (op.body.item !== undefined) item.item = op.body.item;
        if (op.body.checked !== undefined) item.checked = Number(op.body.checked);
      }
    });
    return items.sort((a, b) => a.item.localeCompare(b.item, undefined, { sensitivity: "base" }));
  }
  function rChange(type, id, body) {
    const added = rState.queue.find((op) => op.type === "add" && op.key === id);
    if (type === "add") rState.queue.push({ type, key: -(Date.now() + Math.random()), item: body.item, checks: [] });
    else if (added) {
      if (type === "update") {
        if (body.item !== undefined) added.item = body.item;
        if (body.checked !== undefined) added.checks.push(body);
      } else if (added === rState.inflight) added.removed = true;
      else rState.queue.splice(rState.queue.indexOf(added), 1);
    } else rState.queue.push({ type, id, body });
    if (!online || !state.token) { rState.offlineData = true; rState.note = "local"; }
    else if (!rState.offlineData) rState.note = "";
    rKeep();
    rRender();
    rSync();
  }
  async function rSend(op) {
    if (op.type === "delete") return rApply((await rApi(`/items/${op.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } })).items);
    if (op.type === "update") return rApply((await rApi(`/items/${op.id}`, { method: "PUT", body: op.body })).items);
    const text = op.item;
    const { items } = await rApi("/items", { method: "POST", body: { item: text } });
    const id = Math.max(...items.filter((item) => item.item === text).map((item) => item.id));
    const next = op.checks.map((body) => ({ type: "update", id, body }));
    if (op.item !== text) next.push({ type: "update", id, body: { item: op.item } });
    rState.queue.splice(1, 0, ...(op.removed ? [{ type: "delete", id }] : next));
    rApply(items);
  }
  async function rSync() {
    await rRestore();
    if (rState.flushing || !online || !state.token || !rState.queue.length) return;
    const session = kState.session;
    rState.flushing = true;
    while (online && rState.queue.length && session === kState.session) {
      const op = rState.queue[0];
      rState.inflight = op;
      if (rState.offlineData) {
        rState.note = "sync";
        rState.eta = Math.max(1, Math.ceil((rState.queue.length * rState.average) / 1000));
        rRender();
      }
      const started = Date.now();
      try {
        await rSend(op);
      } catch (error) {
        if (session !== kState.session) return;
        if (!error.status || error.status >= 500) {
          rState.offlineData = true;
          rState.note = "local";
          showError(error.message);
          break;
        }
        if (error.status !== 404) showError(error.message);
      }
      if (session !== kState.session) return;
      rState.average = Date.now() - started;
      rState.queue.shift();
      rKeep();
      rRender();
    }
    if (session !== kState.session) return;
    rState.inflight = null;
    rState.flushing = false;
    if (!rState.queue.length && rState.offlineData) { rState.offlineData = false; rState.note = "synced"; }
    rRender();
  }
  async function rLoad() {
    await rSync();
    rRender();
    const version = rState.version;
    if (!online || !state.token || rState.queue.length) return;
    try {
      const { items } = await rApi("/items");
      if (version !== rState.version) return;
      rApply(items);
      rRender();
    } catch (error) {
      if (error.message && !$("tool-routine").hidden) showError(error.message);
    }
  }
  setInterval(() => { if (rState.queue.length) rSync(); }, 30000);
  function rReset() {
    Object.assign(rState, rClean(), { tab: "task" });
    rMark();
    rRender();
  }
  function rRow(item) {
    const editing = rState.draft && rState.draft.id === (item ? item.id : null);
    const row = el("li", "g-row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = Boolean(item?.checked);
    box.disabled = editing;
    box.setAttribute("aria-label", item ? item.item : "New item");
    box.addEventListener("change", () => {
      const { at, tz } = pEntry("check");
      rChange("update", item.id, { checked: box.checked, at, tz });
    });
    const main = el("div", "g-main");
    const acts = el("div", "g-acts");
    if (editing) {
      const input = el("textarea", "g-input");
      input.rows = 1;
      input.maxLength = 200;
      input.value = rState.draft.text;
      input.setAttribute("aria-label", "Item");
      input.addEventListener("input", () => { rState.draft.text = input.value; kGrow(input); });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") { event.preventDefault(); rSave(); }
        else if (event.key === "Escape") rCancel();
      });
      main.append(input);
      acts.append(kButton("check", "Save", rSave, false), kButton("close", "Cancel", rCancel, false));
    } else {
      main.append(el("span", "g-text", item.item));
      acts.append(
        kButton("edit", "Edit", () => { rState.draft = { id: item.id, text: item.item }; rRender(true); }, false),
        kButton("trash", "Delete", () => {
          rState.deleteId = item.id;
          $("r-deletePhrase").value = "";
          $("r-deleteConfirm").disabled = true;
          popOpen($("r-deleteModal"), $("r-deletePhrase"));
        }, Boolean(item.checked))
      );
    }
    row.append(box, main, acts);
    return row;
  }
  function rRender(focus) {
    const list = $("r-list");
    const typing = list.contains(document.activeElement) && document.activeElement.classList.contains("g-input");
    list.replaceChildren();
    if (rState.draft && rState.draft.id === null) list.append(rRow());
    rView().forEach((item) => list.append(rRow(item)));
    if (!list.children.length) list.append(el("li", "g-empty", "No items yet."));
    const input = list.querySelector(".g-input");
    if (input) {
      kGrow(input);
      if (focus || typing) input.focus();
    }
    $("r-add").disabled = !rState.restored;
    $("r-copy").disabled = !rState.restored;
    const note = $("r-note");
    const time = rState.eta < 60 ? `${rState.eta}s` : `${Math.floor(rState.eta / 60)}m ${rState.eta % 60}s`;
    note.textContent = { local: "Local Data Enabled", sync: time, synced: "Data Synced" }[rState.note] || "";
    note.className = `g-note ${rState.note}`;
  }
  function rCancel() {
    rState.draft = null;
    rRender();
  }
  function rSave() {
    const draft = rState.draft;
    const text = draft ? draft.text.replace(/\s+/g, " ").trim() : "";
    if (!text) return;
    showError("");
    rState.draft = null;
    const old = rView().find((item) => item.id === draft.id);
    if (old?.checked && old.item !== text) {
      const { at, tz } = pEntry("check");
      rChange("update", draft.id, { checked: false, at, tz });
    }
    rChange(draft.id === null ? "add" : "update", draft.id, { item: text });
  }
  const rMark = () => document.querySelectorAll("#taskTabs button").forEach((button) => button.setAttribute("aria-current", String(button.dataset.taskTab === rState.tab)));
  function rShow(id) {
    const onTask = id === "task";
    const tab = onTask ? rState.tab : "";
    $("taskTabs").hidden = !onTask;
    $("tool-routine").hidden = tab !== "routine";
    $("routineBar").hidden = tab !== "routine";
    if (!onTask) return;
    $("tool-task").hidden = tab !== "task";
    $("taskBar").hidden = tab !== "task";
    $("soon").hidden = tab !== "notes";
    $("soon").textContent = "Notes is not built yet.";
    if (tab === "routine") { showError(""); rLoad(); }
  }
  document.querySelectorAll("#taskTabs button").forEach((button) => {
    button.addEventListener("click", () => {
      rState.tab = button.dataset.taskTab;
      rMark();
      setSidebar(false);
      setTool("task");
    });
  });
  $("r-add").addEventListener("click", () => {
    if (!rState.draft || rState.draft.id !== null) rState.draft = { id: null, text: "" };
    rRender(true);
    $("r-list").scrollTop = 0;
  });
  $("r-copy").addEventListener("click", async () => {
    const icon = $("r-copy").querySelector("use");
    const queued = rView().filter((item) => !item.checked).map((item) => `- ${item.item}`);
    try {
      await navigator.clipboard.writeText(queued.join("\n") || NO_QUEUE);
      icon.setAttribute("href", "#i-check");
      setTimeout(() => icon.setAttribute("href", "#i-copy"), 1500);
    } catch {
      showError("Copy failed");
    }
  });
  $("r-deletePhrase").addEventListener("input", () => {
    $("r-deleteConfirm").disabled = $("r-deletePhrase").value.trim() !== DELETE_PHRASE;
  });
  $("r-deleteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("r-deletePhrase").value.trim() !== DELETE_PHRASE) return;
    popClose($("r-deleteModal"));
    rChange("delete", rState.deleteId);
  });

  /* ---------- Notes ---------- */
  const N_TITLE = "Write what this note is about.";
  const N_CONTENT = "Write down the contents of this note.";
  const nClean = () => ({ view: "eye", items: [], queue: [], others: {}, draft: {}, draftId: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", eta: 0, average: 1500, version: 0, deleteId: null });
  const nState = nClean();
  // kApi adds "/api/task", so this reaches /api/tasknotes.
  const nApi = (path, options) => kApi(`notes${path}`, options);
  const nKeep = () => rFile("saveNotesQueue", { ...nState.others, [kUser()]: nState.queue });
  function nRestore() {
    return nState.restoring ||= (async () => {
      const local = window.Capacitor?.Plugins?.LocalLogin;
      const session = kState.session;
      const read = async (name) => { try { return JSON.parse((await local[name]()).data); } catch { return null; } };
      const saved = local ? await read("readNotes") : null;
      const waiting = local ? await read("readNotesQueue") : null;
      if (session !== kState.session) return;
      if (saved?.user === kUser()) nState.items = saved.items;
      nState.others = waiting || {};
      nState.queue = nState.others[kUser()] || [];
      if (nState.queue.length) { nState.offlineData = true; nState.note = "local"; }
      nState.restored = true;
      nRender();
    })();
  }
  function nApply(items) {
    nState.items = items;
    nState.version += 1;
    rFile("saveNotes", { user: kUser(), items });
  }
  // Newest first. Only one note can be checked.
  function nView() {
    let items = nState.items.map((item) => ({ ...item }));
    const only = (id) => items.forEach((item) => { if (item.id !== id) item.checked = 0; });
    nState.queue.forEach((op) => {
      if (op.type === "add") {
        if (op.removed) return;
        items.unshift({ id: op.key, title: op.title, content: op.content, checked: op.checked });
        if (op.checked) only(op.key);
      } else if (op.type === "delete") {
        items = items.filter((item) => item.id !== op.id);
      } else {
        const item = items.find((entry) => entry.id === op.id);
        if (!item) return;
        Object.assign(item, op.body);
        if (op.body.checked) only(op.id);
      }
    });
    return items;
  }
  function nChange(type, id, body) {
    const added = nState.queue.find((op) => op.type === "add" && op.key === id);
    if (type === "add") nState.queue.push({ type, key: -(Date.now() + Math.random()), title: "", content: "", checked: 0 });
    else if (added) {
      if (type === "update") Object.assign(added, body);
      else if (added === nState.inflight) added.removed = true;
      else nState.queue.splice(nState.queue.indexOf(added), 1);
    } else nState.queue.push({ type, id, body });
    if (!online || !state.token) { nState.offlineData = true; nState.note = "local"; }
    else if (!nState.offlineData) nState.note = "";
    nKeep();
    nRender();
    nSync();
  }
  async function nSend(op) {
    if (op.type === "delete") return nApply((await nApi(`/items/${op.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } })).items);
    if (op.type === "update") return nApply((await nApi(`/items/${op.id}`, { method: "PUT", body: op.body })).items);
    const sent = { title: op.title, content: op.content, checked: Boolean(op.checked) };
    const { items, id } = await nApi("/items", { method: "POST", body: sent });
    // Changes made while the note was being added follow as their own step.
    const body = {};
    if (op.title !== sent.title) body.title = op.title;
    if (op.content !== sent.content) body.content = op.content;
    if (Boolean(op.checked) !== sent.checked) body.checked = Boolean(op.checked);
    if (op.removed) nState.queue.splice(1, 0, { type: "delete", id });
    else if (Object.keys(body).length) nState.queue.splice(1, 0, { type: "update", id, body });
    if (nState.draftId === op.key) nState.draftId = id;
    nApply(items);
  }
  async function nSync() {
    await nRestore();
    if (nState.flushing || !online || !state.token || !nState.queue.length) return;
    const session = kState.session;
    nState.flushing = true;
    while (online && nState.queue.length && session === kState.session) {
      const op = nState.queue[0];
      nState.inflight = op;
      if (nState.offlineData) {
        nState.note = "sync";
        nState.eta = Math.max(1, Math.ceil((nState.queue.length * nState.average) / 1000));
        nRender();
      }
      const started = Date.now();
      try {
        await nSend(op);
      } catch (error) {
        if (session !== kState.session) return;
        if (!error.status || error.status >= 500) {
          nState.offlineData = true;
          nState.note = "local";
          showError(error.message);
          break;
        }
        if (error.status !== 404) showError(error.message);
      }
      if (session !== kState.session) return;
      nState.average = Date.now() - started;
      nState.queue.shift();
      nKeep();
      nRender();
    }
    if (session !== kState.session) return;
    nState.inflight = null;
    nState.flushing = false;
    if (!nState.queue.length && nState.offlineData) { nState.offlineData = false; nState.note = "synced"; }
    nRender();
  }
  async function nLoad() {
    await nSync();
    nRender();
    const version = nState.version;
    if (!online || !state.token || nState.queue.length) return;
    try {
      const { items } = await nApi("/items");
      if (version !== nState.version) return;
      nApply(items);
      nRender();
    } catch (error) {
      if (error.message && !$("tool-notes").hidden) showError(error.message);
    }
  }
  setInterval(() => { if (nState.queue.length) nSync(); }, 30000);
  function nReset() {
    Object.assign(nState, nClean());
    nRender();
  }
  function nRow(item, locked) {
    const row = el("li", "g-row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = Boolean(item.checked);
    box.disabled = locked && !item.checked;
    box.setAttribute("aria-label", item.title || N_TITLE);
    box.addEventListener("change", () => nChange("update", item.id, { checked: box.checked }));
    const main = el("div", "g-main");
    main.append(el("span", "n-title", item.title || N_TITLE), el("span", "n-content", item.content || N_CONTENT));
    const remove = kButton("trash", "Delete", () => {
      nState.deleteId = item.id;
      $("n-deletePhrase").value = "";
      $("n-deleteConfirm").disabled = true;
      popOpen($("n-deleteModal"), $("n-deletePhrase"));
    }, false);
    remove.classList.add("n-del");
    row.append(box, main, remove);
    return row;
  }
  // field is "title" or "content". The buttons sit outside the scrolling area, so they stay in place.
  function nPart(item, field) {
    const part = el("div", `n-part n-part-${field}`);
    const body = el("div", "n-body");
    const acts = el("div", "g-acts");
    const placeholder = field === "title" ? N_TITLE : N_CONTENT;
    if (nState.draft[field] === undefined) {
      body.append(el("div", "n-text", item[field] || placeholder));
      acts.append(kButton("edit", "Edit", () => {
        nState.draft[field] = item[field];
        nRender(field);
      }, false));
    } else {
      const input = el("textarea", "g-input");
      input.dataset.field = field;
      input.rows = 1;
      input.maxLength = field === "title" ? 200 : 20000;
      input.placeholder = placeholder;
      input.value = nState.draft[field];
      input.setAttribute("aria-label", placeholder);
      const cancel = () => { delete nState.draft[field]; nRender(); };
      const save = () => {
        const text = field === "title" ? input.value.replace(/\s+/g, " ").trim() : input.value.trim();
        delete nState.draft[field];
        showError("");
        if (text === item[field]) nRender();
        else nChange("update", item.id, { [field]: text });
      };
      input.addEventListener("input", () => { nState.draft[field] = input.value; if (field === "title") kGrow(input); });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && field === "title") { event.preventDefault(); save(); }
        else if (event.key === "Escape") cancel();
      });
      body.append(input);
      acts.append(kButton("check", "Save", save, false), kButton("close", "Cancel", cancel, false));
    }
    part.append(body, acts);
    return part;
  }
  function nRender(focus) {
    const items = nView();
    const item = items.find((entry) => entry.checked);
    if (!item) nState.view = "eye";
    if (nState.draftId !== (item?.id ?? null)) { nState.draft = {}; nState.draftId = item?.id ?? null; }
    const notes = nState.view === "notes";
    const list = $("n-list");
    const view = $("n-view");
    // Keeps the cursor and scroll position when a sync redraws the screen.
    const active = view.contains(document.activeElement) ? document.activeElement : null;
    const held = active?.dataset.field ? { field: active.dataset.field, start: active.selectionStart, end: active.selectionEnd, top: active.scrollTop } : null;
    const scrolled = view.querySelector(".n-part-content .n-body")?.scrollTop || 0;
    list.hidden = notes;
    view.hidden = !notes;
    list.replaceChildren(...items.map((entry) => nRow(entry, Boolean(item))));
    if (!items.length) list.append(el("li", "g-empty", "No items yet."));
    view.replaceChildren();
    if (notes) {
      view.append(nPart(item, "title"), nPart(item, "content"));
      view.querySelector(".n-part-content .n-body").scrollTop = scrolled;
      const title = view.querySelector('[data-field="title"]');
      if (title) kGrow(title);
      const input = view.querySelector(`[data-field="${focus || held?.field}"]`);
      if (input) {
        input.focus();
        if (held && !focus) { input.setSelectionRange(held.start, held.end); input.scrollTop = held.top; }
      }
    }
    $("n-eye").setAttribute("aria-pressed", String(!notes));
    $("n-notes").setAttribute("aria-pressed", String(notes));
    $("n-notes").disabled = !item;
    $("n-add").hidden = notes;
    $("n-add").disabled = !nState.restored;
    $("n-copy").hidden = !notes;
    const note = $("n-note");
    const time = nState.eta < 60 ? `${nState.eta}s` : `${Math.floor(nState.eta / 60)}m ${nState.eta % 60}s`;
    note.textContent = { local: "Local Data Enabled", sync: time, synced: "Data Synced" }[nState.note] || "";
    note.className = `g-note ${nState.note}`;
  }
  function nShow(id) {
    const on = id === "task" && rState.tab === "notes";
    $("tool-notes").hidden = !on;
    $("notesBar").hidden = !on;
    if (!on) return;
    $("soon").hidden = true;
    showError("");
    nLoad();
  }
  $("n-eye").addEventListener("click", () => { nState.view = "eye"; nRender(); });
  $("n-notes").addEventListener("click", () => { nState.view = "notes"; nRender(); });
  $("n-add").addEventListener("click", () => {
    nChange("add");
    $("n-list").scrollTop = 0;
  });
  $("n-copy").addEventListener("click", async () => {
    const icon = $("n-copy").querySelector("use");
    const item = nView().find((entry) => entry.checked);
    if (!item) return;
    try {
      await navigator.clipboard.writeText(`# ${item.title || N_TITLE}\n${item.content || N_CONTENT}`);
      icon.setAttribute("href", "#i-check");
      setTimeout(() => icon.setAttribute("href", "#i-copy"), 1500);
    } catch {
      showError("Copy failed");
    }
  });
  $("n-deletePhrase").addEventListener("input", () => {
    $("n-deleteConfirm").disabled = $("n-deletePhrase").value.trim() !== DELETE_PHRASE;
  });
  $("n-deleteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("n-deletePhrase").value.trim() !== DELETE_PHRASE) return;
    popClose($("n-deleteModal"));
    nChange("delete", nState.deleteId);
  });

  /* ---------- Countdown ---------- */
  const C_TITLE = "Write down what this is about.";
  const C_CONTENT = "Write the notes here.";
  // skew: Worker server time minus device time, so "today" follows the server in UTC+0.
  const cClean = () => ({ view: "eye", unit: "Years", skew: 0, items: [], queue: [], others: {}, draft: {}, draftId: null, restoring: null, restored: false, flushing: false, inflight: null, offlineData: false, note: "", eta: 0, average: 1500, version: 0, deleteId: null });
  const cState = cClean();
  // kApi adds "/api/task", so this reaches /api/taskcountdown.
  const cApi = (path, options) => kApi(`countdown${path}`, options);
  const cKeep = () => rFile("saveCountdownQueue", { ...cState.others, [kUser()]: cState.queue });
  const cSaveLocal = () => rFile("saveCountdown", { user: kUser(), items: cState.items, skew: cState.skew });
  function cRestore() {
    return cState.restoring ||= (async () => {
      const local = window.Capacitor?.Plugins?.LocalLogin;
      const session = kState.session;
      const read = async (name) => { try { return JSON.parse((await local[name]()).data); } catch { return null; } };
      const saved = local ? await read("readCountdown") : null;
      const waiting = local ? await read("readCountdownQueue") : null;
      if (session !== kState.session) return;
      if (saved?.user === kUser()) { cState.items = saved.items; cState.skew = saved.skew || 0; }
      cState.others = waiting || {};
      cState.queue = cState.others[kUser()] || [];
      if (cState.queue.length) { cState.offlineData = true; cState.note = "local"; }
      cState.restored = true;
      cRender();
    })();
  }
  function cApply(data) {
    cState.items = data.items;
    cState.skew = data.now - Date.now();
    cState.version += 1;
    cSaveLocal();
  }
  // Newest first. Only one item can be checked.
  function cView() {
    let items = cState.items.map((item) => ({ ...item }));
    const only = (id) => items.forEach((item) => { if (item.id !== id) item.checked = 0; });
    cState.queue.forEach((op) => {
      if (op.type === "add") {
        if (op.removed) return;
        items.unshift({ id: op.key, title: op.title, date: op.date, content: op.content, checked: op.checked });
        if (op.checked) only(op.key);
      } else if (op.type === "delete") {
        items = items.filter((item) => item.id !== op.id);
      } else {
        const item = items.find((entry) => entry.id === op.id);
        if (!item) return;
        Object.assign(item, op.body);
        if (op.body.checked) only(op.id);
      }
    });
    return items;
  }
  function cChange(type, id, body) {
    const added = cState.queue.find((op) => op.type === "add" && op.key === id);
    if (type === "add") cState.queue.push({ type, key: -(Date.now() + Math.random()), title: "", date: "", content: "", checked: 0 });
    else if (added) {
      if (type === "update") Object.assign(added, body);
      else if (added === cState.inflight) added.removed = true;
      else cState.queue.splice(cState.queue.indexOf(added), 1);
    } else cState.queue.push({ type, id, body });
    if (!online || !state.token) { cState.offlineData = true; cState.note = "local"; }
    else if (!cState.offlineData) cState.note = "";
    cKeep();
    cRender();
    cSync();
  }
  async function cSend(op) {
    if (op.type === "delete") return cApply(await cApi(`/items/${op.id}`, { method: "DELETE", body: { confirm: DELETE_PHRASE } }));
    if (op.type === "update") return cApply(await cApi(`/items/${op.id}`, { method: "PUT", body: op.body }));
    const sent = { title: op.title, date: op.date, content: op.content, checked: Boolean(op.checked) };
    const data = await cApi("/items", { method: "POST", body: sent });
    const body = {};
    ["title", "date", "content"].forEach((key) => { if (op[key] !== sent[key]) body[key] = op[key]; });
    if (Boolean(op.checked) !== sent.checked) body.checked = Boolean(op.checked);
    if (op.removed) cState.queue.splice(1, 0, { type: "delete", id: data.id });
    else if (Object.keys(body).length) cState.queue.splice(1, 0, { type: "update", id: data.id, body });
    if (cState.draftId === op.key) cState.draftId = data.id;
    cApply(data);
  }
  async function cSync() {
    await cRestore();
    if (cState.flushing || !online || !state.token || !cState.queue.length) return;
    const session = kState.session;
    cState.flushing = true;
    while (online && cState.queue.length && session === kState.session) {
      const op = cState.queue[0];
      cState.inflight = op;
      if (cState.offlineData) {
        cState.note = "sync";
        cState.eta = Math.max(1, Math.ceil((cState.queue.length * cState.average) / 1000));
        cRender();
      }
      const started = Date.now();
      try {
        await cSend(op);
      } catch (error) {
        if (session !== kState.session) return;
        if (!error.status || error.status >= 500) {
          cState.offlineData = true;
          cState.note = "local";
          showError(error.message);
          break;
        }
        if (error.status !== 404) showError(error.message);
      }
      if (session !== kState.session) return;
      cState.average = Date.now() - started;
      cState.queue.shift();
      cKeep();
      cRender();
    }
    if (session !== kState.session) return;
    cState.inflight = null;
    cState.flushing = false;
    if (!cState.queue.length && cState.offlineData) { cState.offlineData = false; cState.note = "synced"; }
    cRender();
  }
  async function cLoad() {
    await cSync();
    cRender();
    const version = cState.version;
    if (!online || !state.token || cState.queue.length) return;
    try {
      const data = await cApi("/items");
      if (version !== cState.version) return;
      cApply(data);
      cRender();
    } catch (error) {
      if (error.message && !$("tool-countdown").hidden) showError(error.message);
    }
  }
  setInterval(() => { if (cState.queue.length) cSync(); }, 30000);
  function cReset() {
    Object.assign(cState, cClean());
    cPick("Years");
  }
  function cShow(id) {
    const on = id === "countdown";
    $("tool-countdown").hidden = !on;
    $("countdownBar").hidden = !on;
    if (!on) return;
    $("soon").hidden = true;
    showError("");
    cLoad();
  }
  // Adds months to a UTC date, keeping the day inside the target month.
  function cAdd(date, months) {
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth() + months;
    return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  }
  function cBetween(from, to, unit) {
    if (unit === "Days") return (to - from) / 86400000;
    const step = unit === "Years" ? 12 : 1;
    let n = 0;
    while (cAdd(from, (n + 1) * step) <= to) n += 1;
    const low = cAdd(from, n * step);
    return n + (to - low) / (cAdd(from, (n + 1) * step) - low);
  }
  const cToday = () => new Date(new Date(Date.now() + cState.skew).toISOString().slice(0, 10));
  // The next yearly anniversary, or the date itself if it is still ahead.
  function cNext(start, today) {
    let next = start;
    for (let years = 1; next < today; years += 1) next = cAdd(start, years * 12);
    return next;
  }
  // Time remaining, for sorting. Items without a date stay at the top, where they are added.
  const cWait = (value) => (value ? cNext(new Date(value), cToday()) - cToday() : -1);
  // Elapsed since the date, and left until its next yearly anniversary (or until the date, if it is still ahead).
  function cLines(value) {
    const unit = cState.unit;
    const name = unit.toLowerCase();
    if (!value) return [`() ${name}`, `() ${name} left`];
    const today = cToday();
    const start = new Date(value);
    const next = cNext(start, today);
    const show = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
    let left = cBetween(today, next, unit);
    // Years left is the share of the current anniversary year still to go.
    if (unit === "Years" && next > start && next > today) {
      const previous = cAdd(next, -12);
      if (today > previous) left = (next - today) / (next - previous);
    }
    return [`${show(start < today ? cBetween(start, today, unit) : 0)} ${name}`, `${show(left)} ${name} left`];
  }
  const cDateText = (value) => (value ? new Date(value).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : "Date");
  function cRow(item, locked) {
    const row = el("li", "g-row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = Boolean(item.checked);
    box.disabled = locked && !item.checked;
    box.setAttribute("aria-label", item.title || C_TITLE);
    box.addEventListener("change", () => cChange("update", item.id, { checked: box.checked }));
    const main = el("div", "g-main");
    const [passed, left] = cLines(item.date);
    main.append(el("span", "n-title", item.title || C_TITLE), el("span", "g-text", passed), el("span", "g-text", left));
    const remove = kButton("trash", "Delete", () => {
      cState.deleteId = item.id;
      $("c-deletePhrase").value = "";
      $("c-deleteConfirm").disabled = true;
      popOpen($("c-deleteModal"), $("c-deletePhrase"));
    }, false);
    remove.classList.add("n-del");
    row.append(box, main, remove);
    return row;
  }
  // Month and day selectors on the left, a four-digit year on the right. The draft is "year-month-day".
  function cDateFields(save, cancel, button) {
    const [year = "", month = "", day = ""] = cState.draft.date.split("-");
    const values = { month, day };
    // Built like the unit dropdown. Tapping the chosen option again clears it.
    const drop = (key, label, options) => {
      const node = el("div", `drop c-${key}`);
      const toggle = el("button");
      const menu = el("nav", "tab-menu");
      toggle.type = "button";
      toggle.setAttribute("aria-expanded", "false");
      menu.setAttribute("aria-label", label);
      menu.hidden = true;
      const text = el("span");
      toggle.append(text);
      const show = () => {
        const chosen = options.find(([value]) => value === values[key]);
        text.textContent = chosen ? chosen[1] : label;
        [...menu.children].forEach((option) => option.toggleAttribute("aria-current", option.dataset.value === values[key]));
      };
      options.forEach(([value, name]) => {
        const option = el("button", "tab-item");
        option.type = "button";
        option.dataset.value = value;
        option.append(el("span", "tab-title", name));
        option.addEventListener("click", () => {
          values[key] = values[key] === value ? "" : value;
          show();
          update();
        });
        menu.append(option);
      });
      toggle.addEventListener("click", (event) => {
        event.stopPropagation();
        const open = menu.hidden;
        closeMenus();
        menu.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
      });
      show();
      node.show = show;
      node.append(toggle, menu);
      return node;
    };
    const two = (n) => String(n).padStart(2, "0");
    const months = Array.from({ length: 12 }, (_, i) => [two(i + 1), new Date(Date.UTC(2000, i, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long" })]);
    const monthBox = drop("month", "Month", months);
    const dayBox = drop("day", "Day", Array.from({ length: 31 }, (_, i) => [two(i + 1), String(i + 1)]));
    const yearBox = el("input");
    yearBox.type = "text";
    yearBox.inputMode = "numeric";
    yearBox.maxLength = 4;
    yearBox.placeholder = "Year";
    yearBox.value = year;
    yearBox.dataset.field = "date";
    yearBox.setAttribute("aria-label", "Year");
    // Shows only the days in the chosen month. February has 29 until a non-leap year is typed.
    const fit = () => {
      const year = /^\d{4}$/.test(yearBox.value) ? Number(yearBox.value) : 2000;
      const limit = values.month ? new Date(Date.UTC(year, Number(values.month), 0)).getUTCDate() : 31;
      if (Number(values.day) > limit) { values.day = ""; dayBox.show(); }
      [...dayBox.lastChild.children].forEach((option) => { option.hidden = Number(option.dataset.value) > limit; });
    };
    const update = () => {
      yearBox.value = yearBox.value.replace(/\D/g, "");
      fit();
      const parts = [yearBox.value, values.month, values.day];
      cState.draft.date = parts.some(Boolean) ? parts.join("-") : "";
      button.disabled = !cValid(cState.draft.date);
    };
    yearBox.addEventListener("input", update);
    yearBox.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); if (!button.disabled) save(); }
    });
    [monthBox, dayBox, yearBox].forEach((node) => node.addEventListener("keydown", (event) => { if (event.key === "Escape") cancel(); }));
    button.disabled = !cValid(cState.draft.date);
    fit();
    const fields = el("div", "c-date");
    fields.append(monthBox, dayBox, yearBox);
    return fields;
  }
  // Empty, or a real date with a four-digit year.
  function cValid(value) {
    if (!value) return true;
    if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }
  // field is "title", "date" or "content".
  function cPart(item, field) {
    const part = el("div", `n-part n-part-${field}`);
    const body = el("div", "n-body");
    const acts = el("div", "g-acts");
    const placeholder = { title: C_TITLE, date: "Date", content: C_CONTENT }[field];
    if (cState.draft[field] === undefined) {
      body.append(el("div", "n-text", field === "date" ? cDateText(item.date) : item[field] || placeholder));
      acts.append(kButton("edit", "Edit", () => { cState.draft[field] = item[field]; cRender(field); }, false));
    } else {
      const input = el("textarea", "g-input");
      input.rows = 1;
      input.maxLength = field === "title" ? 200 : 20000;
      input.placeholder = placeholder;
      input.dataset.field = field;
      input.value = cState.draft[field];
      input.setAttribute("aria-label", placeholder);
      const cancel = () => { delete cState.draft[field]; cRender(); };
      const save = () => {
        const value = cState.draft[field];
        const text = field === "title" ? value.replace(/\s+/g, " ").trim() : value.trim();
        delete cState.draft[field];
        showError("");
        if (text === item[field]) cRender();
        else cChange("update", item.id, { [field]: text });
      };
      const button = kButton("check", "Save", save, false);
      if (field === "date") body.append(cDateFields(save, cancel, button));
      else {
        input.addEventListener("input", () => { cState.draft[field] = input.value; if (field === "title") kGrow(input); });
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter" && field === "title") { event.preventDefault(); save(); }
          else if (event.key === "Escape") cancel();
        });
        body.append(input);
      }
      acts.append(button, kButton("close", "Cancel", cancel, false));
    }
    part.append(body, acts);
    return part;
  }
  function cRender(focus) {
    const items = cView();
    const item = items.find((entry) => entry.checked);
    if (!item) cState.view = "eye";
    if (cState.draftId !== (item?.id ?? null)) { cState.draft = {}; cState.draftId = item?.id ?? null; }
    const notes = cState.view === "notes";
    const list = $("c-list");
    const view = $("c-view");
    const active = view.contains(document.activeElement) ? document.activeElement : null;
    const held = active?.dataset.field ? { field: active.dataset.field, start: active.selectionStart, end: active.selectionEnd, top: active.scrollTop } : null;
    const scrolled = view.querySelector(".n-part-content .n-body")?.scrollTop || 0;
    list.hidden = notes;
    view.hidden = !notes;
    list.replaceChildren(...[...items].sort((a, b) => cWait(a.date) - cWait(b.date)).map((entry) => cRow(entry, Boolean(item))));
    if (!items.length) list.append(el("li", "g-empty", "No items yet."));
    view.replaceChildren();
    if (notes) {
      view.append(cPart(item, "title"), cPart(item, "date"), cPart(item, "content"));
      view.querySelector(".n-part-content .n-body").scrollTop = scrolled;
      const title = view.querySelector('[data-field="title"]');
      if (title) kGrow(title);
      const input = view.querySelector(`[data-field="${focus || held?.field}"]`);
      if (input) {
        input.focus();
        if (held && !focus && held.field !== "date") { input.setSelectionRange(held.start, held.end); input.scrollTop = held.top; }
      }
    }
    $("c-eye").setAttribute("aria-pressed", String(!notes));
    $("c-notes").setAttribute("aria-pressed", String(notes));
    $("c-notes").disabled = !item;
    $("c-add").hidden = notes;
    $("c-add").disabled = !cState.restored;
    $("c-copy").hidden = !notes;
    const note = $("c-note");
    const time = cState.eta < 60 ? `${cState.eta}s` : `${Math.floor(cState.eta / 60)}m ${cState.eta % 60}s`;
    note.textContent = { local: "Local Data Enabled", sync: time, synced: "Data Synced" }[cState.note] || "";
    note.className = `g-note ${cState.note}`;
  }
  function cPick(unit) {
    cState.unit = unit;
    $("c-unit").textContent = unit;
    document.querySelectorAll("#c-menu button").forEach((button) => button.toggleAttribute("aria-current", button.dataset.unit === unit));
    cRender();
  }
  $("c-button").addEventListener("click", (event) => {
    event.stopPropagation();
    const open = $("c-menu").hidden;
    closeMenus();
    $("c-menu").hidden = !open;
    $("c-button").setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll("#c-menu button").forEach((button) => button.addEventListener("click", () => cPick(button.dataset.unit)));
  $("c-eye").addEventListener("click", () => { cState.view = "eye"; cRender(); });
  $("c-notes").addEventListener("click", () => { cState.view = "notes"; cRender(); });
  $("c-add").addEventListener("click", () => { cChange("add"); $("c-list").scrollTop = 0; });
  $("c-copy").addEventListener("click", async () => {
    const icon = $("c-copy").querySelector("use");
    const item = cView().find((entry) => entry.checked);
    if (!item) return;
    try {
      await navigator.clipboard.writeText(`# ${item.title || C_TITLE}\n${cDateText(item.date)}\n${item.content || C_CONTENT}`);
      icon.setAttribute("href", "#i-check");
      setTimeout(() => icon.setAttribute("href", "#i-copy"), 1500);
    } catch {
      showError("Copy failed");
    }
  });
  $("c-deletePhrase").addEventListener("input", () => {
    $("c-deleteConfirm").disabled = $("c-deletePhrase").value.trim() !== DELETE_PHRASE;
  });
  $("c-deleteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("c-deletePhrase").value.trim() !== DELETE_PHRASE) return;
    popClose($("c-deleteModal"));
    cChange("delete", cState.deleteId);
  });

  /* ---------- Type EDIT to confirm ---------- */
  const EDIT_PHRASE = "EDIT";
  let editAction = null;
  // Capture phase: runs before the edit button's own click listener, and holds it back until EDIT is confirmed.
  function editGate(button, item) {
    let confirmed = false;
    button.addEventListener("click", (event) => {
      if (confirmed || !item.sorted_number) { confirmed = false; return; }
      event.stopImmediatePropagation();
      closeMenus();
      editAction = () => { confirmed = true; button.click(); };
      $("editPhrase").value = "";
      $("editConfirm").disabled = true;
      popOpen($("editModal"), $("editPhrase"));
    }, true);
  }
  $("editPhrase").addEventListener("input", () => {
    $("editConfirm").disabled = $("editPhrase").value.trim() !== EDIT_PHRASE;
  });
  $("editForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("editPhrase").value.trim() !== EDIT_PHRASE) return;
    popClose($("editModal"));
    editAction();
  });

  setSidebar(false);
  if (state.token) showApp();
  else showLogin("");
  if (!network) setOnline(navigator.onLine);
})();
