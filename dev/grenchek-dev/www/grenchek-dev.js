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
      const item = el(editing ? "div" : "button", "tab-item");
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
        item.type = "button";
        item.addEventListener("click", () => {
          tSetActive(tab.id);
          setSidebar(false);
        });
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
      row.append(item, button);
      list.append(row);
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
    if (!open && sEditing) { sEditing = null; sRender(); }
  }

  function showLogin(message) {
    appView.hidden = true;
    loginView.hidden = false;
    loginError.textContent = message || "";
    loginError.hidden = !message;
    loginPassword.value = "";
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    userLabel.textContent = state.user;
    setTool("translate");
    tLoadAll();
  }

  function signOut(message) {
    state.token = null;
    state.user = "";
    [KEY_TOKEN, KEY_USER, KEY_T_TAB].forEach(store.remove);
    Object.assign(tState, { modes: [], tabs: [], messages: {}, activeId: null, pending: null, busy: false });
    [tMessagesEl, tTabList, tModeSelect, tConvTitle, $("sideTabs")].forEach((node) => node.replaceChildren());
    tInputText.value = "";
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
    $("soon").hidden = translating;
    $("soon").textContent = `${label} is not built yet.`;
    closeMenus();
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
  async function handleLogin(event) {
    event.preventDefault();
    loginSubmit.disabled = true;
    loginError.hidden = true;
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: { username: loginUsername.value.trim(), password: loginPassword.value }
      });
      state.token = result.token;
      state.user = result.user.username;
      store.set(KEY_TOKEN, state.token);
      store.set(KEY_USER, state.user);
      loginPassword.value = "";
      showApp();   // also loads the data of the tool on screen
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

  /* ---------- Offline ---------- */

  let online = true;
  function setOnline(value) {
    const cameBack = value && !online;
    online = value;
    offline.hidden = value;
    document.body.classList.toggle("is-offline", !value);
    [loginView, sidebar, $("topEnd"), $("translateBar"), $("main")].forEach((node) => { node.inert = !value; });
    if (value) sidebar.inert = !sidebar.classList.contains("open");
    else { closeMenus(); document.activeElement.blur(); }
    if (cameBack && state.token && !tState.busy) { showError(""); tLoadAll(); }
  }

  const network = window.Capacitor?.Plugins?.Network;
  if (network) {
    network.addListener("networkStatusChange", (status) => setOnline(status.connected));
    network.getStatus().then((status) => setOnline(status.connected));
  } else {
    window.addEventListener("online", () => setOnline(true));
    window.addEventListener("offline", () => setOnline(false));
  }

  setSidebar(false);
  if (state.token) showApp();
  else showLogin("");
  if (!network) setOnline(navigator.onLine);
})();
