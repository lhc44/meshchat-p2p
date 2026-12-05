// MeshChat v2 - Multi-Mesh Serverless WebRTC P2P Channels
// Combines MQTT + Nostr + BitTorrent signaling simultaneously with automatic deduplication.

const APP_ID = 'meshchat-multimesh-p2p-v2';
const DIRECTORY_ROOM_ID = '__meshchat_public_directory__';
const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15MB
const MAX_HISTORY = 50; // 同步给新节点的条数
const MAX_LOCAL_CACHE = 200; // 每个频道本地持久化缓存条数

const NETWORKS = [
  { key: 'mqtt', url: 'https://esm.sh/trystero@0.20.0/mqtt' },
  { key: 'nostr', url: 'https://esm.sh/trystero@0.20.0/nostr' },
  { key: 'torrent', url: 'https://esm.sh/trystero@0.20.0/torrent' },
];

const DEFAULT_CHANNELS = [
  { id: 'general', name: '综合大厅', desc: '公共广场 · 随便聊聊', isPublic: true, builtin: true },
  { id: 'tech', name: '技术交流', desc: '开发、AI、P2P 与开源项目', isPublic: true, builtin: true },
  { id: 'acg-photo', name: '摄影与二次元', desc: '作品分享、约拍与同好交流', isPublic: true, builtin: true },
  { id: 'web3', name: '加密与 Web3', desc: '去中心化协议与链上观察', isPublic: true, builtin: true },
  { id: 'random', name: '摸鱼闲聊', desc: '轻松灌水 · 阅后即焚', isPublic: true, builtin: true },
];

// ===== DOM Elements =====
const lobbyView = document.getElementById('lobby-view');
const chatView = document.getElementById('chat-view');
const joinForm = document.getElementById('join-form');
const nicknameInput = document.getElementById('nickname-input');
const roomInput = document.getElementById('room-input');
const passwordInput = document.getElementById('password-input');
const randomRoomBtn = document.getElementById('random-room-btn');
const joinBtn = document.getElementById('join-btn');

const lobbyThemeBtn = document.getElementById('lobby-theme-btn');
const chatThemeBtn = document.getElementById('chat-theme-btn');

const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const openSidebarBtn = document.getElementById('open-sidebar-btn');
const channelSearchInput = document.getElementById('channel-search-input');
const mobilePeerCountEl = document.getElementById('mobile-peer-count');

const membersDrawer = document.getElementById('members-drawer');
const toggleMembersBtn = document.getElementById('toggle-members-btn');
const closeMembersBtn = document.getElementById('close-members-btn');
const clearCacheBtn = document.getElementById('clear-cache-btn');

const statusDot = document.getElementById('status-dot');
const meshPillsEl = document.getElementById('mesh-pills');
const metaSelfIdEl = document.getElementById('meta-self-id');
const channelListEl = document.getElementById('channel-list');
const peerCountEl = document.getElementById('peer-count');
const peerListEl = document.getElementById('peer-list');
const copyLinkBtn = document.getElementById('copy-link-btn');
const headerCopyBtn = document.getElementById('header-copy-btn');
const leaveBtn = document.getElementById('leave-btn');

const headerAvatarEl = document.getElementById('header-avatar');
const headerRoomNameEl = document.getElementById('header-room-name');
const headerCryptoTagEl = document.getElementById('header-crypto-tag');
const connectionStatusEl = document.getElementById('connection-status');

const dropZone = document.getElementById('drop-zone');
const dropOverlay = document.getElementById('drop-overlay');
const messagesEl = document.getElementById('messages');
const emptyStateEl = document.getElementById('empty-state');
const emptyTitleEl = document.getElementById('empty-title');
const emptyCopyBtn = document.getElementById('empty-copy-btn');
const emptyNewtabBtn = document.getElementById('empty-newtab-btn');

const typingBarEl = document.getElementById('typing-bar');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const attachBtn = document.getElementById('attach-btn');
const fileInput = document.getElementById('file-input');
const emojiToggleBtn = document.getElementById('emoji-toggle-btn');
const emojiPopover = document.getElementById('emoji-popover');

// Channel Modal
const openCreateChannelBtn = document.getElementById('open-create-channel-btn');
const channelModal = document.getElementById('channel-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const cancelModalBtn = document.getElementById('cancel-modal-btn');
const createChannelForm = document.getElementById('create-channel-form');
const newChannelNameInput = document.getElementById('new-channel-name');
const newChannelDescInput = document.getElementById('new-channel-desc');
const newChannelPassInput = document.getElementById('new-channel-pass');
const newChannelPublicInput = document.getElementById('new-channel-public');

const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const toastEl = document.getElementById('toast');

// ===== Persistent Client Identity =====
function getOrCreateClientId() {
  let id = localStorage.getItem('meshchat_client_id');
  if (!id) {
    id = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('meshchat_client_id', id);
  }
  return id;
}

const myClientId = getOrCreateClientId();
let myNickname = '';

// ===== Loaded Signaling Modules Cache =====
const loadedStrategies = new Map(); // key -> { joinRoom, selfId }
let strategiesReadyPromise = null;

function setMeshPillState(key, state) {
  const pill = meshPillsEl?.querySelector(`[data-net="${key}"]`);
  if (!pill) return;
  pill.classList.remove('ready', 'failed');
  if (state) pill.classList.add(state);
}

async function loadAllStrategies() {
  if (strategiesReadyPromise) return strategiesReadyPromise;
  strategiesReadyPromise = Promise.allSettled(
    NETWORKS.map(async ({ key, url }) => {
      try {
        const mod = await import(url);
        loadedStrategies.set(key, mod);
        setMeshPillState(key, 'ready');
      } catch (err) {
        console.warn(`[MeshChat] Strategy ${key} failed to load:`, err);
        setMeshPillState(key, 'failed');
      }
    })
  );
  return strategiesReadyPromise;
}

// ===== Multi-Mesh Room Wrapper =====
function createMultiMeshRoom(roomId, password) {
  const rooms = [];
  const config = { appId: APP_ID };
  if (password) config.password = password;

  for (const [netKey, mod] of loadedStrategies.entries()) {
    try {
      const r = mod.joinRoom(config, roomId);
      rooms.push({ netKey, room: r });
    } catch (err) {
      console.warn(`[MeshChat] joinRoom failed on ${netKey}:`, err);
    }
  }

  return {
    count: rooms.length,
    onPeerJoin(cb) {
      for (const { netKey, room } of rooms) {
        room.onPeerJoin((peerId) => cb(`${netKey}:${peerId}`, peerId, netKey));
      }
    },
    onPeerLeave(cb) {
      for (const { netKey, room } of rooms) {
        room.onPeerLeave((peerId) => cb(`${netKey}:${peerId}`, peerId, netKey));
      }
    },
    makeAction(name) {
      const bindings = rooms.map(({ netKey, room }) => {
        const [send, on] = room.makeAction(name);
        return { netKey, send, on };
      });

      const sendAll = async (data, targetLinkKey = null, metadata = null) => {
        const tasks = [];
        for (const b of bindings) {
          if (targetLinkKey) {
            const [tNet, tPeerId] = targetLinkKey.split(':');
            if (b.netKey === tNet) {
              tasks.push(b.send(data, tPeerId, metadata));
            }
          } else {
            tasks.push(b.send(data, null, metadata));
          }
        }
        return Promise.allSettled(tasks);
      };

      const onAll = (cb) => {
        for (const b of bindings) {
          b.on((data, peerId, metadata) => cb(data, `${b.netKey}:${peerId}`, metadata, b.netKey));
        }
      };

      return [sendAll, onAll];
    },
    leave() {
      for (const { room } of rooms) {
        try {
          room.leave();
        } catch {}
      }
      rooms.length = 0;
    },
  };
}

// ===== App State =====
const channels = new Map(); // channelId -> { id, name, desc, isPublic, password?, builtin? }
let activeChannelId = 'general';
let activeChannelPassword = '';
let activeMesh = null;
let directoryMesh = null;
let sendDirectoryAction = null;

let sendProfileAction = null;
let sendChatAction = null;
let sendFileAction = null;
let sendTypingAction = null;
let sendSyncAction = null;

// Multi-mesh deduplicated online users
const linkToClient = new Map(); // "mqtt:peerId" -> clientId
const onlineUsers = new Map(); // clientId -> { name, links: Set<string> }

const seenMessageIds = new Set();
const textHistory = [];
const typingUsers = new Map(); // clientId -> timeoutId
let lastTypingSentAt = 0;
let toastTimer = null;
let dragCounter = 0;

// ===== Theme & Drawer =====
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('meshchat_theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#17212b' : '#ffffff');
  }
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

function openSidebar() {
  sidebar.classList.add('open');
}

function closeSidebar() {
  sidebar.classList.remove('open');
}

// ===== Local Persistent Chat History Cache =====
function historyStorageKey(channelId) {
  return `meshchat_history_${channelId}`;
}

function loadChannelCache(channelId) {
  try {
    const raw = localStorage.getItem(historyStorageKey(channelId));
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveChannelCache(channelId, list) {
  try {
    localStorage.setItem(historyStorageKey(channelId), JSON.stringify(list.slice(-MAX_LOCAL_CACHE)));
  } catch {
    // 存储满时静默忽略
  }
}

function clearChannelCache(channelId) {
  localStorage.removeItem(historyStorageKey(channelId));
}

function toggleMembersDrawer() {
  const willOpen = membersDrawer.classList.contains('hidden');
  membersDrawer.classList.toggle('hidden', !willOpen);
  if (window.innerWidth <= 768) {
    sidebarBackdrop.classList.toggle('hidden', !willOpen && !sidebar.classList.contains('open'));
  }
}

function closeAllDrawers() {
  sidebar.classList.remove('open');
  if (window.innerWidth <= 768) {
    membersDrawer.classList.add('hidden');
  }
  sidebarBackdrop.classList.add('hidden');
}

// ===== Utils =====
function randomNickname() {
  const adj = ['量子', '霓虹', '赛博', '星际', '暗夜', '极光', '隐匿', '脉冲', '节点', '浮游'];
  const noun = ['旅人', '极客', '猫头鹰', '信使', '黑客', '漫游者', '信号', '行者', '狐狸', '观察者'];
  return adj[Math.floor(Math.random() * adj.length)] + noun[Math.floor(Math.random() * noun.length)] + Math.floor(10 + Math.random() * 89);
}

function randomRoomCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = 'ch-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function slugifyChannelId(name) {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\u4e00-\u9fa5a-z0-9_-]/g, '');
  return cleaned || randomRoomCode();
}

function hashColor(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 48%)`;
}

function shortId(id) {
  return id ? id.slice(0, 8) : '------';
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeMsgId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function hideEmptyState() {
  emptyStateEl?.classList.add('hidden');
}

// ===== Channel Storage & Directory Sync =====
function loadSavedChannels() {
  DEFAULT_CHANNELS.forEach((ch) => channels.set(ch.id, { ...ch }));
  try {
    const raw = localStorage.getItem('meshchat_custom_channels');
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const ch of list) {
          if (ch && ch.id && ch.name && !channels.has(ch.id)) {
            channels.set(ch.id, ch);
          }
        }
      }
    }
  } catch {}
}

function persistCustomChannels() {
  const custom = Array.from(channels.values())
    .filter((ch) => !ch.builtin)
    .map(({ id, name, desc, isPublic, hasPassword }) => ({
      id,
      name,
      desc,
      isPublic,
      hasPassword: Boolean(hasPassword),
    }));
  localStorage.setItem('meshchat_custom_channels', JSON.stringify(custom.slice(-30)));
}

function registerChannel(ch, shouldPersist = true) {
  if (!ch || !ch.id) return;
  const existing = channels.get(ch.id);
  channels.set(ch.id, {
    id: ch.id,
    name: String(ch.name || ch.id).slice(0, 24),
    desc: String(ch.desc || '').slice(0, 48),
    isPublic: ch.isPublic !== false,
    hasPassword: Boolean(ch.hasPassword || ch.password),
    builtin: existing?.builtin || Boolean(ch.builtin),
  });
  if (shouldPersist) persistCustomChannels();
  renderChannels();
}

function startDirectoryMesh() {
  if (directoryMesh) return;
  directoryMesh = createMultiMeshRoom(DIRECTORY_ROOM_ID, '');
  const [sendDir, onDir] = directoryMesh.makeAction('dir');
  sendDirectoryAction = sendDir;

  directoryMesh.onPeerJoin((linkKey) => {
    const publicCustom = Array.from(channels.values()).filter((ch) => !ch.builtin && ch.isPublic && !ch.hasPassword);
    if (publicCustom.length > 0) {
      sendDir({ channels: publicCustom }, linkKey);
    }
  });

  onDir((data) => {
    if (!data || !Array.isArray(data.channels)) return;
    let added = 0;
    for (const ch of data.channels) {
      if (ch && ch.id && ch.name && ch.isPublic && !ch.hasPassword && !channels.has(ch.id)) {
        registerChannel({ ...ch, builtin: false }, true);
        added++;
      }
    }
    if (added > 0) {
      showToast(`发现了 ${added} 个新的公共频道`);
    }
  });
}

// ===== UI Rendering =====
function renderChannels() {
  const keyword = (channelSearchInput?.value || '').trim().toLowerCase();
  channelListEl.innerHTML = '';

  for (const ch of channels.values()) {
    if (keyword && !ch.name.toLowerCase().includes(keyword) && !ch.id.toLowerCase().includes(keyword)) {
      continue;
    }

    const li = document.createElement('li');
    li.className = `channel-item${ch.id === activeChannelId ? ' active' : ''}`;

    const avatar = document.createElement('div');
    avatar.className = 'channel-avatar';
    avatar.style.background = hashColor(ch.id);
    avatar.textContent = ch.name.slice(0, 1).toUpperCase();

    const main = document.createElement('div');
    main.className = 'channel-main';

    const topRow = document.createElement('div');
    topRow.className = 'channel-top-row';

    const name = document.createElement('div');
    name.className = 'channel-name';
    name.textContent = ch.name;
    topRow.appendChild(name);

    if (ch.hasPassword) {
      const tag = document.createElement('span');
      tag.className = 'channel-tag';
      tag.textContent = '🔒';
      topRow.appendChild(tag);
    } else if (!ch.builtin) {
      const tag = document.createElement('span');
      tag.className = 'channel-tag';
      tag.textContent = ch.isPublic ? '公开' : '私密';
      topRow.appendChild(tag);
    }

    main.appendChild(topRow);

    if (ch.desc) {
      const desc = document.createElement('div');
      desc.className = 'channel-desc';
      desc.textContent = ch.desc;
      main.appendChild(desc);
    }

    li.appendChild(avatar);
    li.appendChild(main);

    li.addEventListener('click', () => {
      if (ch.id === activeChannelId) {
        closeSidebar();
        return;
      }
      let pass = '';
      if (ch.hasPassword) {
        pass = window.prompt(`频道「${ch.name}」需要加密暗号：`, '') || '';
      }
      switchChannel(ch.id, pass);
      closeSidebar();
    });

    channelListEl.appendChild(li);
  }
}

function renderPeers() {
  peerListEl.innerHTML = '';

  const all = [
    { id: myClientId, name: `${myNickname}（我）`, isSelf: true, linkCount: loadedStrategies.size },
    ...Array.from(onlineUsers.entries()).map(([cid, info]) => ({
      id: cid,
      name: info.name || `节点-${shortId(cid)}`,
      isSelf: false,
      linkCount: info.links.size,
    })),
  ];

  const countStr = String(all.length);
  peerCountEl.textContent = countStr;
  if (mobilePeerCountEl) mobilePeerCountEl.textContent = countStr;

  for (const item of all) {
    const li = document.createElement('li');
    li.className = `peer-item${item.isSelf ? ' is-self' : ''}`;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = hashColor(item.id || item.name);
    avatar.textContent = item.name.slice(0, 1).toUpperCase();

    const infoDiv = document.createElement('div');
    infoDiv.className = 'peer-info';

    const nameDiv = document.createElement('div');
    nameDiv.className = 'peer-name';
    nameDiv.textContent = item.name;

    const idDiv = document.createElement('div');
    idDiv.className = 'peer-id';
    idDiv.textContent = item.isSelf
      ? `ID: ${shortId(item.id)} · ${item.linkCount}网就绪`
      : `ID: ${shortId(item.id)} · ${item.linkCount}路直连`;

    infoDiv.appendChild(nameDiv);
    infoDiv.appendChild(idDiv);
    li.appendChild(avatar);
    li.appendChild(infoDiv);
    peerListEl.appendChild(li);
  }

  if (onlineUsers.size > 0) {
    statusDot.className = 'status-dot online';
    connectionStatusEl.textContent = `多网融合已连接 · 当前 ${onlineUsers.size + 1} 人在线`;
    hideEmptyState();
  } else {
    statusDot.className = 'status-dot connecting';
    connectionStatusEl.textContent = `已接入 ${loadedStrategies.size} 个信令网，等待同频道伙伴直连...`;
  }
}

function appendSystemMessage(text) {
  hideEmptyState();
  const div = document.createElement('div');
  div.className = 'sys-msg';
  div.textContent = text;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendTextMessage({ id, text, author, ts, isSelf, clientId }, persist = true) {
  if (seenMessageIds.has(id)) return;
  seenMessageIds.add(id);
  hideEmptyState();

  textHistory.push({ id, text, author, ts, clientId: clientId || (isSelf ? myClientId : '') });
  if (textHistory.length > MAX_LOCAL_CACHE) textHistory.shift();
  if (persist && activeChannelId) {
    saveChannelCache(activeChannelId, textHistory);
  }

  const row = document.createElement('div');
  row.className = `msg-row ${isSelf ? 'self' : 'peer'}`;

  if (!isSelf) {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.style.background = hashColor(author);
    avatar.textContent = author.slice(0, 1).toUpperCase();
    row.appendChild(avatar);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  if (!isSelf) {
    const sender = document.createElement('div');
    sender.className = 'msg-sender';
    sender.style.color = hashColor(author);
    sender.textContent = author;
    bubble.appendChild(sender);
  }

  const body = document.createElement('div');
  body.textContent = text;
  bubble.appendChild(body);

  const footer = document.createElement('div');
  footer.className = 'msg-footer';
  footer.textContent = formatTime(ts);
  bubble.appendChild(footer);

  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
}

function appendFileMessage({ id, blob, name, type, size, author, ts, isSelf }) {
  if (seenMessageIds.has(id)) return;
  seenMessageIds.add(id);
  hideEmptyState();

  const url = URL.createObjectURL(blob);

  const row = document.createElement('div');
  row.className = `msg-row ${isSelf ? 'self' : 'peer'}`;

  if (!isSelf) {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.style.background = hashColor(author);
    avatar.textContent = author.slice(0, 1).toUpperCase();
    row.appendChild(avatar);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  if (!isSelf) {
    const sender = document.createElement('div');
    sender.className = 'msg-sender';
    sender.style.color = hashColor(author);
    sender.textContent = author;
    bubble.appendChild(sender);
  }

  if (type && type.startsWith('image/')) {
    const img = document.createElement('img');
    img.className = 'msg-image';
    img.src = url;
    img.alt = name || '图片';
    img.addEventListener('click', () => {
      lightboxImg.src = url;
      lightbox.classList.remove('hidden');
    });
    bubble.appendChild(img);
  } else {
    const card = document.createElement('div');
    card.className = 'file-card';

    const icon = document.createElement('div');
    icon.className = 'file-icon';
    icon.textContent = '📎';

    const info = document.createElement('div');
    info.className = 'file-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.textContent = name || '未知文件';

    const sizeEl = document.createElement('div');
    sizeEl.className = 'file-size';
    sizeEl.textContent = `${formatSize(size)} · P2P 直传`;

    info.appendChild(nameEl);
    info.appendChild(sizeEl);

    const dl = document.createElement('a');
    dl.className = 'file-dl';
    dl.href = url;
    dl.download = name || 'file';
    dl.textContent = '下载';

    card.appendChild(icon);
    card.appendChild(info);
    card.appendChild(dl);
    bubble.appendChild(card);
  }

  const footer = document.createElement('div');
  footer.className = 'msg-footer';
  footer.textContent = formatTime(ts);
  bubble.appendChild(footer);

  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
}

function renderTypingBar() {
  const names = Array.from(typingUsers.keys()).map((cid) => onlineUsers.get(cid)?.name || `节点-${shortId(cid)}`);
  typingBarEl.textContent = names.length === 0 ? '' : `${names.join('、')} 正在输入...`;
}

// ===== Channel Switching (Multi-Mesh Core) =====
function switchChannel(channelId, password = '') {
  if (activeMesh) {
    activeMesh.leave();
    activeMesh = null;
  }

  linkToClient.clear();
  onlineUsers.clear();
  seenMessageIds.clear();
  textHistory.length = 0;
  typingUsers.forEach((t) => clearTimeout(t));
  typingUsers.clear();
  renderTypingBar();

  activeChannelId = channelId;
  activeChannelPassword = password;

  if (!channels.has(channelId)) {
    registerChannel(
      {
        id: channelId,
        name: channelId,
        desc: password ? '加密私密频道' : '自定义频道',
        isPublic: !password,
        hasPassword: Boolean(password),
      },
      true
    );
  }

  const chInfo = channels.get(channelId);

  // 重置消息区域并加载本机缓存的历史记录
  Array.from(messagesEl.children).forEach((child) => {
    if (child !== emptyStateEl) child.remove();
  });
  emptyStateEl.classList.remove('hidden');
  emptyTitleEl.textContent = `${chInfo.name} · 暂无消息`;

  const cached = loadChannelCache(channelId);
  if (cached.length > 0) {
    for (const msg of cached) {
      if (msg && msg.id && typeof msg.text === 'string') {
        appendTextMessage(
          {
            id: msg.id,
            text: msg.text,
            author: msg.author || '匿名节点',
            ts: msg.ts || Date.now(),
            isSelf: msg.clientId === myClientId,
            clientId: msg.clientId || '',
          },
          false
        );
      }
    }
  }

  headerAvatarEl.textContent = chInfo.name.slice(0, 1).toUpperCase();
  headerAvatarEl.style.background = hashColor(chInfo.id);
  headerRoomNameEl.textContent = chInfo.name;
  headerCryptoTagEl.classList.toggle('hidden', !password);
  metaSelfIdEl.textContent = shortId(myClientId);

  // 建立多网融合房间
  activeMesh = createMultiMeshRoom(`ch:${channelId}`, password);

  const [sendProfile, onProfile] = activeMesh.makeAction('profile');
  const [sendChat, onChat] = activeMesh.makeAction('chat');
  const [sendFile, onFile] = activeMesh.makeAction('file');
  const [sendTyping, onTyping] = activeMesh.makeAction('typing');
  const [sendSync, onSync] = activeMesh.makeAction('sync');

  sendProfileAction = sendProfile;
  sendChatAction = sendChat;
  sendFileAction = sendFile;
  sendTypingAction = sendTyping;
  sendSyncAction = sendSync;

  activeMesh.onPeerJoin((linkKey) => {
    sendProfile({ clientId: myClientId, name: myNickname }, linkKey);
    if (textHistory.length > 0) {
      sendSync({ history: textHistory.slice(-MAX_HISTORY) }, linkKey);
    }
  });

  activeMesh.onPeerLeave((linkKey) => {
    const cid = linkToClient.get(linkKey);
    if (!cid) return;
    linkToClient.delete(linkKey);

    const user = onlineUsers.get(cid);
    if (!user) return;
    user.links.delete(linkKey);

    if (user.links.size === 0) {
      onlineUsers.delete(cid);
      clearTimeout(typingUsers.get(cid));
      typingUsers.delete(cid);
      renderTypingBar();
      appendSystemMessage(`${user.name} 离开了频道`);
    }
    renderPeers();
  });

  onProfile((data, linkKey) => {
    const cid = data?.clientId || linkKey;
    if (cid === myClientId) return; // 忽略自身回环

    const name = String(data?.name || `节点-${shortId(cid)}`).slice(0, 24);
    linkToClient.set(linkKey, cid);

    const existing = onlineUsers.get(cid);
    if (!existing) {
      onlineUsers.set(cid, { name, links: new Set([linkKey]) });
      appendSystemMessage(`${name} 已通过多网融合直连进入频道`);
    } else {
      existing.name = name;
      existing.links.add(linkKey);
    }
    renderPeers();
  });

  onChat((data, linkKey) => {
    if (!data || typeof data.text !== 'string') return;
    const cid = data.clientId || linkToClient.get(linkKey);
    if (cid === myClientId) return;

    const author = onlineUsers.get(cid)?.name || data.author || `节点-${shortId(cid || linkKey)}`;
    appendTextMessage({
      id: data.id || makeMsgId(),
      text: data.text,
      author,
      ts: data.ts || Date.now(),
      isSelf: false,
      clientId: cid || '',
    });
    if (cid) {
      clearTimeout(typingUsers.get(cid));
      typingUsers.delete(cid);
      renderTypingBar();
    }
  });

  onSync((data) => {
    if (!data || !Array.isArray(data.history)) return;
    let added = 0;
    for (const msg of data.history) {
      if (msg && msg.id && !seenMessageIds.has(msg.id) && typeof msg.text === 'string') {
        appendTextMessage({
          id: msg.id,
          text: msg.text,
          author: msg.author || '匿名节点',
          ts: msg.ts || Date.now(),
          isSelf: msg.clientId === myClientId,
          clientId: msg.clientId || '',
        });
        added++;
      }
    }
    if (added > 0) {
      appendSystemMessage(`已从在线节点同步最近 ${added} 条消息`);
    }
  });

  onFile((buffer, linkKey, metadata) => {
    const meta = metadata || {};
    if (meta.clientId === myClientId) return;
    const cid = meta.clientId || linkToClient.get(linkKey);
    const author = onlineUsers.get(cid)?.name || meta.author || `节点-${shortId(cid || linkKey)}`;
    const blob = new Blob([buffer], { type: meta.type || 'application/octet-stream' });

    appendFileMessage({
      id: meta.id || makeMsgId(),
      blob,
      name: meta.name || 'file',
      type: meta.type || '',
      size: meta.size || blob.size,
      author,
      ts: meta.ts || Date.now(),
      isSelf: false,
    });
  });

  onTyping((data, linkKey) => {
    const cid = data?.clientId || linkToClient.get(linkKey);
    if (!cid || cid === myClientId) return;
    clearTimeout(typingUsers.get(cid));
    typingUsers.set(
      cid,
      setTimeout(() => {
        typingUsers.delete(cid);
        renderTypingBar();
      }, 2500)
    );
    renderTypingBar();
  });

  window.history.replaceState(null, '', `#channel=${encodeURIComponent(channelId)}`);
  renderChannels();
  renderPeers();
  messageInput.focus();
}

async function enterWorkspace({ nickname, channelId, password }) {
  joinBtn.disabled = true;
  const origHtml = joinBtn.innerHTML;
  joinBtn.textContent = '正在融合多路信令网络...';

  try {
    await loadAllStrategies();
    if (loadedStrategies.size === 0) {
      throw new Error('无法加载任何信令模块，请检查网络连接');
    }

    myNickname = nickname;
    localStorage.setItem('meshchat_nick', nickname);

    startDirectoryMesh();
    lobbyView.classList.add('hidden');
    chatView.classList.remove('hidden');

    switchChannel(channelId, password);
  } catch (err) {
    console.error(err);
    showToast(`启动失败：${err.message || '请稍后重试'}`);
  } finally {
    joinBtn.disabled = false;
    joinBtn.innerHTML = origHtml;
  }
}

function leaveWorkspace() {
  if (activeMesh) {
    activeMesh.leave();
    activeMesh = null;
  }
  if (directoryMesh) {
    directoryMesh.leave();
    directoryMesh = null;
    sendDirectoryAction = null;
  }
  onlineUsers.clear();
  linkToClient.clear();
  closeSidebar();
  emojiPopover.classList.add('hidden');
  chatView.classList.add('hidden');
  lobbyView.classList.remove('hidden');
}

// ===== Messaging =====
function handleSendText() {
  const text = messageInput.value.trim();
  if (!text || !activeMesh || !sendChatAction) return;

  const payload = {
    id: makeMsgId(),
    clientId: myClientId,
    text,
    author: myNickname,
    ts: Date.now(),
  };

  sendChatAction(payload);
  appendTextMessage({ ...payload, isSelf: true });

  messageInput.value = '';
  messageInput.style.height = 'auto';
  emojiPopover.classList.add('hidden');
}

async function handleSendFile(file) {
  if (!file || !activeMesh || !sendFileAction) return;
  if (file.size > MAX_FILE_BYTES) {
    showToast(`文件过大，P2P 直传建议控制在 ${formatSize(MAX_FILE_BYTES)} 以内`);
    return;
  }

  const meta = {
    id: makeMsgId(),
    clientId: myClientId,
    name: file.name || `image-${Date.now()}.png`,
    type: file.type || 'application/octet-stream',
    size: file.size,
    author: myNickname,
    ts: Date.now(),
  };

  const buffer = await file.arrayBuffer();
  appendFileMessage({ ...meta, blob: file, isSelf: true });

  if (onlineUsers.size === 0) {
    showToast('当前频道暂无其他在线节点，文件仅本地展示');
    return;
  }

  try {
    await sendFileAction(buffer, null, meta);
    showToast(`已通过 P2P 直传发送：${meta.name}`);
  } catch (err) {
    console.error(err);
    showToast('文件 P2P 传输失败，请重试');
  }
}

async function copyInviteLink() {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    showToast(activeChannelPassword ? '链接已复制（请另行告知好友频道暗号）' : '频道邀请链接已复制，发给好友即可直连！');
  } catch {
    showToast('复制失败，请直接复制浏览器地址栏链接');
  }
}

// ===== Modal Handlers =====
function openChannelModal() {
  newChannelNameInput.value = '';
  newChannelDescInput.value = '';
  newChannelPassInput.value = '';
  newChannelPublicInput.checked = true;
  channelModal.classList.remove('hidden');
  newChannelNameInput.focus();
}

function closeChannelModal() {
  channelModal.classList.add('hidden');
}

// ===== Event Listeners =====
lobbyThemeBtn.addEventListener('click', toggleTheme);
chatThemeBtn.addEventListener('click', toggleTheme);

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const nickname = nicknameInput.value.trim() || randomNickname();
  const channelId = slugifyChannelId(roomInput.value.trim() || 'general');
  const password = passwordInput.value;
  enterWorkspace({ nickname, channelId, password });
});

randomRoomBtn.addEventListener('click', () => {
  roomInput.value = randomRoomCode();
});

openCreateChannelBtn.addEventListener('click', openChannelModal);
closeModalBtn.addEventListener('click', closeChannelModal);
cancelModalBtn.addEventListener('click', closeChannelModal);
channelModal.addEventListener('click', (e) => {
  if (e.target === channelModal) closeChannelModal();
});

createChannelForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = newChannelNameInput.value.trim();
  if (!name) return;

  const desc = newChannelDescInput.value.trim() || '社区自建频道';
  const password = newChannelPassInput.value;
  const isPublic = newChannelPublicInput.checked && !password;
  const id = slugifyChannelId(name);

  const chObj = {
    id,
    name,
    desc,
    isPublic,
    hasPassword: Boolean(password),
    builtin: false,
  };

  registerChannel(chObj, true);

  if (isPublic && sendDirectoryAction) {
    sendDirectoryAction({ channels: [chObj] });
    showToast(`公共频道「${name}」已发布并广播到全网在线节点`);
  } else {
    showToast(`私密频道「${name}」已创建`);
  }

  closeChannelModal();
  closeSidebar();
  switchChannel(id, password);
});

sendBtn.addEventListener('click', handleSendText);

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSendText();
  }
});

messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;

  if (sendTypingAction && onlineUsers.size > 0 && Date.now() - lastTypingSentAt > 1500) {
    lastTypingSentAt = Date.now();
    sendTypingAction({ clientId: myClientId });
  }
});

messageInput.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        handleSendFile(file);
        return;
      }
    }
  }
});

dropZone.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove('hidden');
});

dropZone.addEventListener('dragover', (e) => e.preventDefault());

dropZone.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    dropOverlay.classList.add('hidden');
  }
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (file) handleSendFile(file);
});

attachBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) handleSendFile(file);
  fileInput.value = '';
});

emojiToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  emojiPopover.classList.toggle('hidden');
});

emojiPopover.addEventListener('click', (e) => {
  const btn = e.target.closest('.emoji-btn');
  if (!btn) return;
  messageInput.value += btn.textContent;
  messageInput.focus();
  emojiPopover.classList.add('hidden');
});

document.addEventListener('click', (e) => {
  if (!emojiPopover.contains(e.target) && e.target !== emojiToggleBtn) {
    emojiPopover.classList.add('hidden');
  }
});

copyLinkBtn.addEventListener('click', copyInviteLink);
headerCopyBtn.addEventListener('click', copyInviteLink);
emptyCopyBtn.addEventListener('click', copyInviteLink);
emptyNewtabBtn.addEventListener('click', () => {
  window.open(window.location.href, '_blank', 'noopener');
});

leaveBtn.addEventListener('click', leaveWorkspace);

openSidebarBtn.addEventListener('click', openSidebar);
toggleMembersBtn.addEventListener('click', toggleMembersDrawer);
closeMembersBtn.addEventListener('click', () => {
  membersDrawer.classList.add('hidden');
  sidebarBackdrop.classList.add('hidden');
});
clearCacheBtn.addEventListener('click', () => {
  if (!activeChannelId) return;
  clearChannelCache(activeChannelId);
  seenMessageIds.clear();
  textHistory.length = 0;
  Array.from(messagesEl.children).forEach((child) => {
    if (child !== emptyStateEl) child.remove();
  });
  emptyStateEl.classList.remove('hidden');
  showToast('已清空本频道的本地缓存记录');
});
sidebarBackdrop.addEventListener('click', closeAllDrawers);
channelSearchInput.addEventListener('input', renderChannels);

lightbox.addEventListener('click', () => lightbox.classList.add('hidden'));

// ===== Init =====
function initApp() {
  applyTheme(localStorage.getItem('meshchat_theme') || 'light');
  loadSavedChannels();
  nicknameInput.value = localStorage.getItem('meshchat_nick') || randomNickname();

  const hash = window.location.hash.replace(/^#/, '');
  if (hash) {
    const params = new URLSearchParams(hash);
    const chParam = params.get('channel') || params.get('room');
    if (chParam) roomInput.value = chParam;
  }

  if (!roomInput.value) {
    roomInput.value = 'general';
  }
}

initApp();
